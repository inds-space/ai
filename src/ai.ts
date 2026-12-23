import { callMcpTool, listMcpTools, type McpTool } from "./mcp";
import type { AppEnv, ChatMessage, ModelRow, ProviderId, ToolCall } from "./types";
import systemPrompt from "../SYSTEM_PROMPT.md";

type SecretName =
  | "OPENROUTER_API_KEY"
  | "WANDB_API_KEY"
  | "GEMINI_API_KEY"
  | "GROQ_API_KEY"
  | "MISTRAL_API_KEY"
  | "ZAI_API_KEY"
  | "NVIDIA_API_KEY"
  | "COHERE_API_KEY"
  | "OLLAMA_API_KEY";

const PROVIDERS: Record<Exclude<ProviderId, "cloudflare">, {
  baseUrl: string;
  secret: SecretName;
  headers?: Record<string, string>;
}> = {
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", secret: "OPENROUTER_API_KEY" },
  wandb: {
    baseUrl: "https://api.inference.wandb.ai/v1",
    secret: "WANDB_API_KEY",
    headers: { "OpenAI-Project": "inds-space-hq/inds-space-ai-agent" },
  },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", secret: "GEMINI_API_KEY" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", secret: "GROQ_API_KEY" },
  mistral: { baseUrl: "https://api.mistral.ai/v1", secret: "MISTRAL_API_KEY" },
  zai: { baseUrl: "https://api.z.ai/api/paas/v4", secret: "ZAI_API_KEY" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1", secret: "NVIDIA_API_KEY" },
  cohere: { baseUrl: "https://api.cohere.ai/compatibility/v1", secret: "COHERE_API_KEY" },
  ollama: { baseUrl: "https://ollama.com/v1", secret: "OLLAMA_API_KEY" },
};

type ModelReply = {
  content: string | null;
  toolCalls: ToolCall[];
  usage?: { promptTokens: number; completionTokens: number };
};

export function modelMatchesPrivacy(modelPrivacy: number, requestedPrivacy: boolean): boolean {
  return modelPrivacy === Number(requestedPrivacy);
}

export async function getModel(env: AppEnv, modelId: string, privacy: boolean): Promise<ModelRow> {
  const model = await env.DB.prepare("SELECT * FROM models WHERE id = ? AND enabled = 1")
    .bind(modelId)
    .first<ModelRow>();
  if (!model) throw new Error(`Unknown or disabled model: ${modelId}`);
  if (!modelMatchesPrivacy(model.privacy, privacy)) {
    throw new Error(`${model.display_name} does not match privacy=${privacy}.`);
  }
  return model;
}

export async function defaultModelForPrivacy(env: AppEnv, privacy: boolean): Promise<ModelRow> {
  if (privacy) return getModel(env, env.DEFAULT_MODEL, true);
  const model = await env.DB.prepare(
    "SELECT * FROM models WHERE enabled = 1 AND privacy = 0 ORDER BY sort_order, display_name LIMIT 1",
  ).first<ModelRow>();
  if (!model) throw new Error("No enabled privacy=false model exists.");
  return model;
}

function openAiTools(tools: McpTool[]) {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

function cloudflareMessages(messages: ChatMessage[]): ChatCompletionMessageParam[] {
  return messages.map((message) => {
    switch (message.role) {
      case "system":
      case "user":
        return { role: message.role, content: message.content ?? "" };
      case "assistant":
        return {
          role: "assistant",
          content: message.content,
          ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
        };
      case "tool":
        return { role: "tool", content: message.content ?? "", tool_call_id: message.tool_call_id ?? "missing" };
    }
  });
}

function estimateTokens(value: unknown): number {
  return Math.ceil(JSON.stringify(value).length / 4);
}

async function reserveNeurons(
  env: AppEnv,
  model: ModelRow,
  input: unknown,
  maxTokens: number,
): Promise<{ day: string; amount: number } | null> {
  if (!model.daily_neuron_limit || !model.neuron_input_per_million || !model.neuron_output_per_million) return null;
  const amount =
    estimateTokens(input) * model.neuron_input_per_million / 1_000_000 +
    maxTokens * model.neuron_output_per_million / 1_000_000;
  const day = new Date().toISOString().slice(0, 10);
  await env.DB.prepare("INSERT OR IGNORE INTO daily_usage(model_id, utc_day, neurons) VALUES (?, ?, 0)")
    .bind(model.id, day)
    .run();
  const reserved = await env.DB.prepare(
    "UPDATE daily_usage SET neurons = neurons + ? WHERE model_id = ? AND utc_day = ? AND neurons + ? <= ? RETURNING neurons",
  ).bind(amount, model.id, day, amount, model.daily_neuron_limit).first<{ neurons: number }>();
  if (!reserved) throw new Error(`Daily ${model.display_name} budget is exhausted.`);
  return { day, amount };
}

async function reconcileNeurons(
  env: AppEnv,
  model: ModelRow,
  reservation: { day: string; amount: number } | null,
  usage?: { promptTokens: number; completionTokens: number },
): Promise<void> {
  if (!reservation) return;
  const actual = usage && model.neuron_input_per_million && model.neuron_output_per_million
    ? usage.promptTokens * model.neuron_input_per_million / 1_000_000 +
      usage.completionTokens * model.neuron_output_per_million / 1_000_000
    : reservation.amount;
  const delta = actual - reservation.amount;
  if (delta === 0) return;
  await env.DB.prepare(
    "UPDATE daily_usage SET neurons = MAX(0, neurons + ?) WHERE model_id = ? AND utc_day = ?",
  ).bind(delta, model.id, reservation.day).run();
}

async function releaseNeurons(
  env: AppEnv,
  model: ModelRow,
  reservation: { day: string; amount: number } | null,
): Promise<void> {
  if (!reservation) return;
  await env.DB.prepare(
    "UPDATE daily_usage SET neurons = MAX(0, neurons - ?) WHERE model_id = ? AND utc_day = ?",
  ).bind(reservation.amount, model.id, reservation.day).run();
}

function normalizeToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const call = item as Record<string, unknown>;
    const fn = call.function && typeof call.function === "object"
      ? call.function as Record<string, unknown>
      : call;
    const name = typeof fn.name === "string" ? fn.name : null;
    if (!name) return [];
    const rawArgs = fn.arguments ?? fn.parameters ?? {};
    return [{
      id: typeof call.id === "string" ? call.id : `call_${index}_${crypto.randomUUID()}`,
      type: "function" as const,
      function: {
        name,
        arguments: typeof rawArgs === "string" ? rawArgs : JSON.stringify(rawArgs),
      },
    }];
  });
}

async function invokeCloudflare(
  env: AppEnv,
  model: ModelRow,
  messages: ChatMessage[],
  tools: McpTool[],
  maxTokens: number,
): Promise<ModelReply> {
  if (model.upstream_model !== "@cf/zai-org/glm-5.3-flash") {
    throw new Error(`Unsupported Workers AI model: ${model.upstream_model}`);
  }
  const raw = await env.AI.run("@cf/zai-org/glm-5.3-flash", {
    messages: cloudflareMessages(messages),
    tools: openAiTools(tools),
    max_tokens: maxTokens,
  });
  const message = raw.choices[0]?.message;
  return {
    content: message?.content ?? null,
    toolCalls: normalizeToolCalls(message?.tool_calls),
    ...(raw.usage ? {
      usage: {
        promptTokens: raw.usage.prompt_tokens,
        completionTokens: raw.usage.completion_tokens,
      },
    } : {}),
  };
}

async function invokeCompatible(
  env: AppEnv,
  model: ModelRow,
  messages: ChatMessage[],
  tools: McpTool[],
  maxTokens: number,
): Promise<ModelReply> {
  if (model.provider === "cloudflare") throw new Error("Cloudflare uses its binding.");
  const provider = PROVIDERS[model.provider];
  const apiKey = env[provider.secret];
  if (!apiKey) throw new Error(`${provider.secret} is not configured.`);
  const body: Record<string, unknown> = {
    model: model.upstream_model,
    messages,
    max_tokens: maxTokens,
    stream: false,
    ...(tools.length ? { tools: openAiTools(tools) } : {}),
  };
  if (model.provider === "openrouter" && model.privacy === 1) {
    body.provider = { data_collection: "deny", require_parameters: tools.length > 0 };
  }
  const response = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...provider.headers,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 600);
    throw new Error(`${model.provider} returned ${response.status}: ${detail}`);
  }
  const result = await response.json() as Record<string, unknown>;
  const choices = Array.isArray(result.choices) ? result.choices : [];
  const first = choices[0] && typeof choices[0] === "object" ? choices[0] as Record<string, unknown> : {};
  const message = first.message && typeof first.message === "object" ? first.message as Record<string, unknown> : {};
  const usage = result.usage && typeof result.usage === "object" ? result.usage as Record<string, unknown> : null;
  return {
    content: typeof message.content === "string" ? message.content : null,
    toolCalls: normalizeToolCalls(message.tool_calls),
    ...(usage ? {
      usage: {
        promptTokens: Number(usage.prompt_tokens ?? 0),
        completionTokens: Number(usage.completion_tokens ?? 0),
      },
    } : {}),
  };
}

async function invokeModel(
  env: AppEnv,
  model: ModelRow,
  messages: ChatMessage[],
  tools: McpTool[],
  maxTokens: number,
): Promise<ModelReply> {
  const input = { messages, tools };
  const reservation = await reserveNeurons(env, model, input, maxTokens);
  try {
    const reply = model.provider === "cloudflare"
      ? await invokeCloudflare(env, model, messages, tools, maxTokens)
      : await invokeCompatible(env, model, messages, tools, maxTokens);
    await reconcileNeurons(env, model, reservation, reply.usage);
    return reply;
  } catch (error) {
    await releaseNeurons(env, model, reservation);
    throw error;
  }
}

function parseToolArguments(raw: string): Record<string, unknown> {
  const value = JSON.parse(raw || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Tool arguments must be an object.");
  return value as Record<string, unknown>;
}

export async function runAgent(
  env: AppEnv,
  model: ModelRow,
  history: ChatMessage[],
  maxTokens: number,
  useMcp = true,
): Promise<string> {
  const tools = useMcp ? await listMcpTools(env) : [];
  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt.trim() }, ...history];
  for (let round = 0; round < 4; round++) {
    const reply = await invokeModel(env, model, messages, tools, maxTokens);
    if (!reply.toolCalls.length) {
      if (!reply.content) throw new Error("The model returned no text.");
      return reply.content;
    }
    messages.push({ role: "assistant", content: reply.content, tool_calls: reply.toolCalls });
    for (const call of reply.toolCalls) {
      const content = await callMcpTool(env, call.function.name, parseToolArguments(call.function.arguments));
      messages.push({ role: "tool", content, tool_call_id: call.id, name: call.function.name });
    }
  }
  throw new Error("The MCP tool loop exceeded four rounds.");
}

export async function loadConversation(env: AppEnv, conversationId: string): Promise<ChatMessage[]> {
  const result = await env.DB.prepare(
    "SELECT role, content FROM (SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 20) ORDER BY id",
  ).bind(conversationId).all<{ role: "user" | "assistant"; content: string }>();
  return result.results.map((row) => ({ role: row.role, content: row.content }));
}

export async function saveTurn(
  env: AppEnv,
  conversationId: string,
  actorId: string,
  channelId: string | null,
  prompt: string,
  answer: string,
  modelId: string,
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO conversations(id, actor_id, channel_id) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP",
    ).bind(conversationId, actorId, channelId),
    env.DB.prepare(
      "INSERT INTO messages(conversation_id, role, content, model_id) VALUES (?, 'user', ?, ?)",
    ).bind(conversationId, prompt, modelId),
    env.DB.prepare(
      "INSERT INTO messages(conversation_id, role, content, model_id) VALUES (?, 'assistant', ?, ?)",
    ).bind(conversationId, answer, modelId),
  ]);
}
