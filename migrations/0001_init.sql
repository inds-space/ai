CREATE TABLE models (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN (
    'cloudflare', 'openrouter', 'gemini', 'groq', 'mistral',
    'zai', 'nvidia', 'cohere', 'ollama'
  )),
  upstream_model TEXT NOT NULL,
  privacy INTEGER NOT NULL CHECK (privacy IN (0, 1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 100,
  max_output_tokens INTEGER NOT NULL DEFAULT 1500,
  daily_neuron_limit REAL,
  neuron_input_per_million REAL,
  neuron_cached_input_per_million REAL,
  neuron_output_per_million REAL
);

INSERT INTO models (
  id, display_name, provider, upstream_model, privacy, sort_order,
  max_output_tokens, daily_neuron_limit, neuron_input_per_million,
  neuron_cached_input_per_million, neuron_output_per_million
) VALUES
  ('cf/glm-5.3-flash', 'GLM-5.3 Flash (Cloudflare)', 'cloudflare', '@cf/zai-org/glm-5.3-flash', 1, 10, 1500, 9867, 13636, 2727, 45455),
  ('openrouter/free', 'OpenRouter Free Router', 'openrouter', 'openrouter/free', 1, 20, 1500, NULL, NULL, NULL, NULL),
  ('groq/gpt-oss-120b', 'GPT-OSS 120B (Groq)', 'groq', 'openai/gpt-oss-120b', 1, 30, 1500, NULL, NULL, NULL, NULL),
  ('mistral/small', 'Mistral Small (Free)', 'mistral', 'mistral-small-latest', 1, 40, 1500, NULL, NULL, NULL, NULL),
  ('zai/glm-4.7-flash', 'GLM-4.7 Flash (Z.AI)', 'zai', 'glm-4.7-flash', 1, 50, 1500, NULL, NULL, NULL, NULL),
  ('ollama/gpt-oss-20b', 'GPT-OSS 20B (Ollama Cloud)', 'ollama', 'gpt-oss:20b', 1, 60, 1500, NULL, NULL, NULL, NULL),
  ('gemini/3.7-flash', 'Gemini 3.7 Flash (Free)', 'gemini', 'gemini-3.7-flash', 0, 70, 1500, NULL, NULL, NULL, NULL),
  ('nvidia/deepseek-v4-flash', 'DeepSeek V4 Flash (NVIDIA NIM)', 'nvidia', 'deepseek-ai/deepseek-v4-flash', 0, 80, 1500, NULL, NULL, NULL, NULL),
  ('cohere/command-a-plus', 'Command A+ (Cohere Trial)', 'cohere', 'command-a-plus-05-2026', 0, 90, 1500, NULL, NULL, NULL, NULL);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  channel_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX messages_conversation_recent
  ON messages(conversation_id, id DESC);

CREATE TABLE daily_usage (
  model_id TEXT NOT NULL REFERENCES models(id),
  utc_day TEXT NOT NULL,
  neurons REAL NOT NULL DEFAULT 0 CHECK (neurons >= 0),
  PRIMARY KEY (model_id, utc_day)
);

CREATE TABLE failures (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  route TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
