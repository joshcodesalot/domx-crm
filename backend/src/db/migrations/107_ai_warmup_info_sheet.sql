-- Per-creator AI info sheet and per-chat warmup scores.

ALTER TABLE creators
  ADD COLUMN IF NOT EXISTS "aiInfoSheet" TEXT NOT NULL DEFAULT '';

ALTER TABLE ai_warmup_conversations
  ADD COLUMN IF NOT EXISTS horniness SMALLINT,
  ADD COLUMN IF NOT EXISTS readiness SMALLINT,
  ADD COLUMN IF NOT EXISTS "scoresUpdatedAt" TIMESTAMPTZ;
