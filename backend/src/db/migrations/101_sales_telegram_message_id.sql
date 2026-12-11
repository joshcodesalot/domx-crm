-- The payment log edits the original Telegram message when a sale changes.

ALTER TABLE messaging_dashboard_entries
  ADD COLUMN IF NOT EXISTS "salesTelegramMessageId" BIGINT;
