import { defaultModelForPrivacy, getModel, loadConversation, runAgent, saveTurn } from "./ai";
import { handleDiscordInteraction } from "./discord";
import type { AppEnv, ChatMessage, ModelRow } from "./types";

function apiError(message: string, status = 400): Response {
  return Response.json({ error: { message, type: "invalid_request_error" } }, { status });
}

async function safeSecretEqual(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

async function authorized(request: Request, env: AppEnv): Promise<boolean> {
  if (!env.API_BEARER_TOKEN) return false;
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  return !!match?.[1] && safeSecretEqual(match[1], env.API_BEARER_TOKEN);
}

function validMessages(value: unknown): value is ChatMessage[] {
  return Array.isArray(value) && value.length > 0 && value.every((message) => {
    if (!message || typeof message !== "object") return false;
    const row = message as Record<string, unknown>;
    return ["system", "user", "assistant", "tool"].includes(String(row.role)) &&
      (typeof row.content === "string" || row.content === null);
  });
}

function validConversationId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9:_-]{1,160}$/.test(value);
}

async function listModels(env: AppEnv): Promise<Response> {
  const result = await env.DB.prepare(
    "SELECT id, display_name, provider, privacy FROM models WHERE enabled = 1 ORDER BY sort_order, display_name",
  ).all<Pick<ModelRow, "id" | "display_name" | "provider" | "privacy">>();
  return Response.json({
    object: "list",
    data: result.results.map((model) => ({
      id: model.id,
      object: "model",
      owned_by: model.provider,
      name: model.display_name,
      privacy: model.privacy === 1,
    })),
  });
}

async function chatCompletions(request: Request, env: AppEnv): Promise<Response> {
  const body = await request.json() as Record<string, unknown>;
  if (body.stream === true) return apiError("Streaming is not supported yet.");
  if (!validMessages(body.messages)) return apiError("messages must be a non-empty chat message array.");
  const privacy = typeof body.privacy === "boolean" ? body.privacy : true;
  const model = typeof body.model === "string"
    ? await getModel(env, body.model, privacy)
    : await defaultModelForPrivacy(env, privacy);
  const requestedMax = typeof body.max_tokens === "number" ? Math.floor(body.max_tokens) : model.max_output_tokens;
  const maxTokens = Math.max(1, Math.min(requestedMax, model.max_output_tokens));
  const conversationId = body.conversation_id;
  if (conversationId !== undefined && !validConversationId(conversationId)) {
    return apiError("conversation_id may contain letters, numbers, colon, underscore, and hyphen only.");
  }
  let messages = body.messages;
  if (conversationId && body.use_stored_history === true) {
    messages = [...await loadConversation(env, conversationId), ...messages];
  }
  const answer = await runAgent(env, model, messages, maxTokens, body.use_mcp !== false);
  if (conversationId) {
    const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content;
    if (lastUser) await saveTurn(env, conversationId, "api", null, lastUser, answer, model.id);
  }
  return Response.json({
    id: `chatcmpl-${crypto.randomUUID()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: model.id,
    choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
  });
}

async function recordApiFailure(env: AppEnv, request: Request, error: unknown): Promise<Response> {
  const id = crypto.randomUUID();
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ event: "api_failed", id, path: new URL(request.url).pathname, message }));
  await env.DB.prepare("INSERT INTO failures(id, actor_id, route, message) VALUES (?, 'api', ?, ?)")
    .bind(id, new URL(request.url).pathname, message.slice(0, 4000))
    .run();
  return Response.json({ error: { message: `Request failed. Error ID: ${id}`, type: "server_error" } }, { status: 500 });
}

export default {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return Response.json({ ok: true });
    if (request.method === "POST" && url.pathname === "/discord/interactions") {
      return handleDiscordInteraction(request, env, ctx);
    }
    if (url.pathname.startsWith("/v1/")) {
      if (!await authorized(request, env)) return apiError("Unauthorized.", 401);
      try {
        if (request.method === "GET" && url.pathname === "/v1/models") return listModels(env);
        if (request.method === "POST" && url.pathname === "/v1/chat/completions") return chatCompletions(request, env);
        return apiError("Not found.", 404);
      } catch (error) {
        return recordApiFailure(env, request, error);
      }
    }
    return new Response("Not found", { status: 404 });
  },
};
