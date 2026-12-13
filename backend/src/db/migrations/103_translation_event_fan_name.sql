-- Fan label and an English reading of the German line.
-- Conversation transcripts are still not stored.

ALTER TABLE translation_events
  ADD COLUMN IF NOT EXISTS "fanName" TEXT,
  ADD COLUMN IF NOT EXISTS "contextEnglish" TEXT;
