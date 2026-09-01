PRAGMA defer_foreign_keys = ON;

CREATE TABLE models_new (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN (
    'cloudflare', 'openrouter', 'wandb', 'gemini', 'groq', 'mistral',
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

INSERT INTO models_new SELECT * FROM models;
DROP TABLE models;
ALTER TABLE models_new RENAME TO models;

INSERT INTO models (
  id, display_name, provider, upstream_model, privacy, sort_order, max_output_tokens
) VALUES (
  'wandb/deepseek-v4-flash', 'DeepSeek V4 Flash (W&B)', 'wandb',
  'deepseek-ai/DeepSeek-V4-Flash', 0, 65, 1500
);
