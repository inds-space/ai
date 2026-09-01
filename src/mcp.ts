import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { AppEnv } from "./types";

const MCP_PROTOCOL = "2026-07-28";

export type McpTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

function mcpHeaders(env: AppEnv): Record<string, string> {
  if (!env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    throw new Error("IND's Space MCP service-token credentials are not configured.");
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
  const transport = new StreamableHTTPClientTransport(new URL(env.MCP_URL), {
    requestInit: { headers: mcpHeaders(env) },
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
