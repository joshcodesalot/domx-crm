ALTER TABLE chatter_stage_runs
  ADD COLUMN model TEXT,
  ADD COLUMN request_messages JSONB,
  ADD COLUMN response_text TEXT;

CREATE TABLE chatter_debug_events (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL,
  source_message_id UUID,
  kind TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX chatter_debug_events_conversation_idx
  ON chatter_debug_events (conversation_id, created_at DESC);
