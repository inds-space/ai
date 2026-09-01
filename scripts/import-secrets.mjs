import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const accountId = "d1b62065303889e2be3ec1f42d652b95";
const project = "C:\\Users\\IND_is_Here\\Personal\\Programming\\Discord_Bots\\INDs_Space_AI_Agent";
const providerFile = "C:\\Users\\IND_is_Here\\Downloads\\inds-space-ai-agent-api-keys.txt";
const discordFile = "C:\\Users\\IND_is_Here\\Downloads\\dc-bots-creds.txt";
const apiTokenFile = "C:\\Users\\IND_is_Here\\Downloads\\inds-space-ai-agent-unified-api-token.txt";

function pairs(path) {
  const result = new Map();
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(":");
    if (at < 1) throw new Error(`Malformed credential line in ${path}`);
    result.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return result;
}

const wrangler = readFileSync("C:\\Users\\IND_is_Here\\.wrangler\\config\\default.toml", "utf8");
const oauthToken = /^oauth_token\s*=\s*"([^"]+)"/m.exec(wrangler)?.[1];
if (!oauthToken) throw new Error("Wrangler OAuth token unavailable.");

const cf = async (path, init = {}) => {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${oauthToken}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const body = await response.json();
  if (!response.ok || !body.success) throw new Error(body.errors?.[0]?.message ?? `Cloudflare returned ${response.status}`);
  return body.result;
};

const providers = pairs(providerFile);
const discord = pairs(discordFile);
const names = {
  "wandb.ai": "WANDB_API_KEY",
  "ollama.com": "OLLAMA_API_KEY",
  "z.ai": "ZAI_API_KEY",
  "cohere.com": "COHERE_API_KEY",
  "nvidia.com": "NVIDIA_API_KEY",
  "aistudio.google.com": "GEMINI_API_KEY",
  "groq.com": "GROQ_API_KEY",
  "mistral.ai": "MISTRAL_API_KEY",
};
const secrets = {};
for (const [label, name] of Object.entries(names)) {
  const value = providers.get(label);
  if (!value) throw new Error(`Missing provider credential: ${label}`);
  secrets[name] = value;
}
secrets.DISCORD_BOT_TOKEN = discord.get("IND's Space AI Agent");
if (!secrets.DISCORD_BOT_TOKEN) throw new Error("Discord bot token is missing.");

const apiBearer = existsSync(apiTokenFile)
  ? readFileSync(apiTokenFile, "utf8").trim().slice(readFileSync(apiTokenFile, "utf8").indexOf(":") + 1)
  : randomBytes(32).toString("base64url");
secrets.API_BEARER_TOKEN = apiBearer;
writeFileSync(apiTokenFile, `inds-space-ai-agent.workers.dev:${apiBearer}\r\n`, { mode: 0o600 });
try { chmodSync(apiTokenFile, 0o600); } catch {}

function bulk(values) {
  const imported = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "secret", "bulk"], {
    cwd: project,
    input: JSON.stringify(values),
    encoding: "utf8",
    windowsHide: true,
  });
  if (imported.status !== 0) {
    throw new Error((imported.error?.message || imported.stderr || imported.stdout || "Wrangler secret import failed.").trim());
  }
}

bulk(secrets);
if (process.argv.includes("--providers-only")) {
  console.log(`secrets_imported=${Object.keys(secrets).length}`);
  console.log(`api_token_file=${apiTokenFile}`);
  process.exit(0);
}

const existing = await cf("/access/service_tokens?per_page=100");
if (existing.some((token) => token.name === "inds-space-ai-agent-mcp")) {
  throw new Error("inds-space-ai-agent-mcp already exists; refusing to create a duplicate with a new secret.");
}

let service;
try {
  service = await cf("/access/service_tokens", {
    method: "POST",
    body: JSON.stringify({ name: "inds-space-ai-agent-mcp", duration: "8760h" }),
  });
  bulk({
    CF_ACCESS_CLIENT_ID: service.client_id,
    CF_ACCESS_CLIENT_SECRET: service.client_secret,
  });

  const access = await fetch("https://context.inds.space/health", {
    headers: {
      "CF-Access-Client-Id": service.client_id,
      "CF-Access-Client-Secret": service.client_secret,
    },
    redirect: "manual",
  });
  await access.body?.cancel();
  console.log(`service_token_name=${service.name}`);
  console.log(`service_token_id=${service.id}`);
  console.log(`access_health_status=${access.status}`);
  console.log(`secrets_imported=${Object.keys(secrets).length + 2}`);
  console.log(`api_token_file=${apiTokenFile}`);
} catch (error) {
  if (service?.id) {
    await cf(`/access/service_tokens/${service.id}`, { method: "DELETE" }).catch(() => undefined);
  }
  throw error;
}
