-- Per-creator AI warmup: auto-reply, note filling, escalations.

ALTER TABLE creators
  ADD COLUMN IF NOT EXISTS "aiEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS ai_warmup_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "creatorId" UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "fanId" TEXT NOT NULL DEFAULT '',
  "fanLabel" TEXT NOT NULL DEFAULT '',
  "lastProcessedInboundId" TEXT,
  paused BOOLEAN NOT NULL DEFAULT false,
  "pauseReason" TEXT,
  "presetSent" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("creatorId", platform, "chatId")
);

CREATE INDEX IF NOT EXISTS ai_warmup_conversations_creator_idx
  ON ai_warmup_conversations ("creatorId", paused);

CREATE TABLE IF NOT EXISTS ai_warmup_escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "conversationId" UUID NOT NULL REFERENCES ai_warmup_conversations(id) ON DELETE CASCADE,
  "creatorId" UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "fanId" TEXT NOT NULL DEFAULT '',
  "fanLabel" TEXT NOT NULL DEFAULT '',
  "creatorName" TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  "fanMessage" TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'resolved')),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "resolvedAt" TIMESTAMPTZ,
  "resolvedBy" UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ai_warmup_escalations_open_idx
  ON ai_warmup_escalations (status, "createdAt" DESC);
