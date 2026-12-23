# IND's Space AI Agent

Cloudflare Worker providing an OpenAI-compatible multi-provider AI API and a Discord slash-command bot, backed by D1 and connected to MCP tools.

## Features

- **Privacy-tiered model routing:** every request accepts `privacy: true | false`, filtering the D1 model catalog strictly between no-training providers (`provider.data_collection = "deny"` on OpenRouter) and free/trial tiers whose terms allow training.
- **Multi-provider catalog in D1:** routes across Workers AI, OpenRouter, Gemini, Groq, Mistral, Cohere, NVIDIA, Weights & Biases, Z.ai, and Ollama, with conversation storage, quota accounting, and private failure records in D1.
- **Zero-hop MCP tool calling:** connects to a sibling MCP Worker over a Cloudflare Service Binding (`CONTEXT_MCP`) with `INTERNAL_SERVICE_SECRET` so calls stay inside Cloudflare without round-tripping through Cloudflare Access, while keeping `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` as a fallback for local dev or external endpoints.
- **Discord slash command:** handles `/inds-space-ai-agent` interactions with model autocomplete and privacy toggle.
- **Bundled system prompt:** `SYSTEM_PROMPT.md` is imported directly as text at build time; edit and redeploy to update agent behavior.

## Routes

- `GET /health`
- `GET /v1/models`
- `POST /v1/chat/completions`
- `POST /discord/interactions`

`/v1/chat/completions` accepts standard non-streaming OpenAI Chat Completions fields plus:

```json
{
  "privacy": true,
  "conversation_id": "optional-server-history-id",
  "use_stored_history": false,
  "use_mcp": true
}
```

## Setup

1. Create a D1 database and fill in the placeholders in `wrangler.jsonc` (`database_id`, `MCP_URL`, optional `CONTEXT_MCP` service name, and Discord vars if using Discord).
2. Copy `.dev.vars.example` to `.dev.vars` for local development, or set production secrets via `npx wrangler secret put <NAME>`.
3. Apply migrations and run locally:

```bash
npm install
npm run db:migrate:local
npm test
npm run dev
```

To register the Discord slash command against a guild:

```bash
DISCORD_BOT_TOKEN=... DISCORD_APPLICATION_ID=... DISCORD_GUILD_ID=... node scripts/register-command.mjs
```

## License

[MIT](LICENSE)
