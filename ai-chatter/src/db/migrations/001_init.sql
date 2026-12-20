CREATE TABLE creators (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  voice TEXT NOT NULL
);

CREATE TABLE conversations (
  id UUID PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES creators(id),
  phase TEXT NOT NULL DEFAULT 'kyc',
  version INTEGER NOT NULL DEFAULT 0,
  automation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL CHECK (role IN ('fan', 'assistant')),
  text TEXT NOT NULL,
  action_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX messages_conversation_created_idx
  ON messages (conversation_id, created_at);

CREATE TABLE notes (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  source_message_id UUID,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, field)
);

CREATE TABLE catalog_assets (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES creators(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}'
);

CREATE TABLE prices (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES catalog_assets(id),
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD'
);

CREATE TABLE offers (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  asset_id TEXT NOT NULL REFERENCES catalog_assets(id),
  price_id TEXT NOT NULL REFERENCES prices(id),
  status TEXT NOT NULL CHECK (status IN ('offered', 'purchased')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX offers_conversation_created_idx
  ON offers (conversation_id, created_at);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  message_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE actions (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  source_message_id UUID NOT NULL UNIQUE,
  phase_before TEXT NOT NULL,
  phase_after TEXT NOT NULL,
  action TEXT NOT NULL,
  proposal JSONB NOT NULL,
  verify_result TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO creators (id, name, voice) VALUES (
  'creator_demo',
  'Demo',
  'Confident, playful, and brief, like a real person texting. Flirt when the fan does. Stay warm on a normal greeting.'
);

INSERT INTO catalog_assets (id, creator_id, title, description, tags) VALUES
  ('asset_312', 'creator_demo', 'Cooking video', 'A short video of me cooking dinner at home.', ARRAY['cooking', 'video']),
  ('asset_118', 'creator_demo', 'Morning routine', 'A casual morning-routine video, getting ready at home.', ARRAY['routine', 'video']),
  ('asset_440', 'creator_demo', 'Voice note', 'A short voice note saying goodnight.', ARRAY['voice', 'audio']);

INSERT INTO prices (id, asset_id, amount_cents, currency) VALUES
  ('price_18', 'asset_312', 1500, 'USD'),
  ('price_19', 'asset_118', 1200, 'USD'),
  ('price_20', 'asset_440', 800, 'USD');
