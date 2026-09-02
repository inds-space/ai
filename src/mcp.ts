import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { AppEnv } from "./types";

const MCP_PROTOCOL = "2026-07-28";

export type McpTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

/**
 * Two ways to reach IND's Space MCP, and the binding is the good one.
 *
 * `context.inds.space` is behind Cloudflare Access, and Access is an edge
 * product: it inspects traffic entering Cloudflare. A service binding never
 * enters, so a sibling Worker in this account cannot obtain an Access JWT no
 * matter what it does. The documented workaround is an Access service token —
 * a credential a human creates in a dashboard, stores, and rotates.
 *
 * A service binding needs none of that. The call never leaves Cloudflare, there
 * is no third credential to leak, and it is faster. The shared secret is what
 * the MCP Worker checks in place of an Access JWT.
 *
 * The public URL stays as a fallback, so this still works from anywhere the
 * binding does not exist — local `wrangler dev`, or another account.
 */
function mcpHeaders(env: AppEnv): Record<string, string> {
  if (env.CONTEXT_MCP && env.INTERNAL_SERVICE_SECRET) {
    return { Authorization: `Bearer ${env.INTERNAL_SERVICE_SECRET}` };
  }
  if (!env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    throw new Error(
      "No way to reach IND's Space MCP: bind CONTEXT_MCP with INTERNAL_SERVICE_SECRET, "
      + "or set the CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET service token.",
    );
  }
  return {
    "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID,
    "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET,
  };
}

async function withMcp<T>(env: AppEnv, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client(
    { name: "inds-space-ai-agent", version: "0.1.0" },
    { versionNegotiation: { mode: { pin: MCP_PROTOCOL } } },
  );
  const binding = env.CONTEXT_MCP && env.INTERNAL_SERVICE_SECRET ? env.CONTEXT_MCP : undefined;
  const transport = new StreamableHTTPClientTransport(new URL(env.MCP_URL), {
    requestInit: { headers: mcpHeaders(env) },
    // Worker to Worker when bound: same URL, but the request is handed straight
    // to the other Worker instead of going out to the internet and back.
    //
    // The Host header is set by hand because the MCP server validates it
    // against its allowed hostnames, and a request that never crossed the edge
    // does not necessarily carry one — a missing Host is a 403 that looks
    // exactly like a permission problem and is not one.
    ...(binding
      ? {
        fetch: (input: string | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          const headers = new Headers(init?.headers);
          headers.set("Host", url.host);
          return binding.fetch(url.toString(), { ...init, headers });
        },
      }
      : {}),
  });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

export function listMcpTools(env: AppEnv): Promise<McpTool[]> {
  return withMcp(env, async (client) => {
    const result = await client.listTools();
    return result.tools.map((tool) => ({
      name: tool.name,
      ...(tool.description ? { description: tool.description } : {}),
      inputSchema: (tool.inputSchema ?? { type: "object" }) as Record<string, unknown>,
    }));
  });
}

export function callMcpTool(env: AppEnv, name: string, args: Record<string, unknown>): Promise<string> {
  return withMcp(env, async (client) => {
    const result = await client.callTool({ name, arguments: args });
    return JSON.stringify(result).slice(0, 24_000);
  });
}
