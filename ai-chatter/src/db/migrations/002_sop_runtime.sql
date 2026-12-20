-- SOP conversation runtime. Scoped separately from the original demo tables.

CREATE TABLE chatter_accounts (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  creator_account_id TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  profile_approval TEXT NOT NULL,
  profile_version TEXT,
  capabilities JSONB NOT NULL DEFAULT '{}',
  catalog JSONB NOT NULL DEFAULT '[]',
  adult_access_status TEXT NOT NULL,
  eligibility_conflict BOOLEAN NOT NULL DEFAULT FALSE,
  trusted JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, platform, creator_account_id)
);

CREATE TABLE chatter_conversations (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES chatter_accounts(id),
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  creator_account_id TEXT NOT NULL,
  fan_id TEXT NOT NULL,
  display_name TEXT,
  phase TEXT NOT NULL DEFAULT 'Connect',
  version INTEGER NOT NULL DEFAULT 0,
  proposed_draft TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, platform, creator_account_id, fan_id)
);

CREATE TABLE chatter_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES chatter_conversations(id),
  kind TEXT NOT NULL CHECK (kind IN ('fan', 'creator_sent', 'draft')),
  text TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  provider_message_id TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX chatter_messages_conversation_idx
  ON chatter_messages (conversation_id, created_at, id);

CREATE TABLE chatter_events (
  id TEXT PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES chatter_conversations(id),
  message_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE chatter_memory (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  creator_account_id TEXT NOT NULL,
  fan_id TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  source TEXT NOT NULL,
  verification_status TEXT NOT NULL,
  source_message_id UUID,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, platform, creator_account_id, fan_id, field)
);

CREATE TABLE chatter_actions (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES chatter_conversations(id),
  source_message_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  proposed JSONB NOT NULL DEFAULT '{}',
  attempted JSONB,
  confirmed JSONB,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE chatter_stage_runs (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL,
  source_message_id UUID,
  stage INTEGER NOT NULL,
  sop_version TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  profile_version TEXT,
  latency_ms INTEGER NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  provider_cost NUMERIC,
  estimated_prompt_tokens INTEGER NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
