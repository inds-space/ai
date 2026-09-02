export type AppEnv = Env & {
  DEFAULT_MODEL: string;
  MCP_URL: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_APPLICATION_ID?: string;
  DISCORD_OWNER_USER_ID?: string;
  API_BEARER_TOKEN?: string;
  OPENROUTER_API_KEY?: string;
  WANDB_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  ZAI_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  COHERE_API_KEY?: string;
  OLLAMA_API_KEY?: string;
  CF_ACCESS_CLIENT_ID?: string;
  CF_ACCESS_CLIENT_SECRET?: string;
  /** IND's Space MCP, bound directly. Preferred over the Access service token. */
  CONTEXT_MCP?: Fetcher;
  /** What that Worker checks in place of an Access JWT. */
  INTERNAL_SERVICE_SECRET?: string;
};

export type Role = "system" | "user" | "assistant" | "tool";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage = {
  role: Role;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ModelRow = {
  id: string;
  display_name: string;
  provider: ProviderId;
  upstream_model: string;
  privacy: number;
  enabled: number;
  sort_order: number;
  max_output_tokens: number;
  daily_neuron_limit: number | null;
  neuron_input_per_million: number | null;
  neuron_cached_input_per_million: number | null;
  neuron_output_per_million: number | null;
};

export type ProviderId =
  | "cloudflare"
  | "openrouter"
  | "wandb"
  | "gemini"
  | "groq"
  | "mistral"
  | "zai"
  | "nvidia"
  | "cohere"
  | "ollama";
