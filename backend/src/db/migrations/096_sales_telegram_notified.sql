-- Sales already in the ledger were not posted to Telegram. Stamp them so the
-- notifier only announces purchases that arrive after this migration.

ALTER TABLE messaging_dashboard_entries
  ADD COLUMN IF NOT EXISTS "salesTelegramNotifiedAt" TIMESTAMPTZ;

UPDATE messaging_dashboard_entries
SET "salesTelegramNotifiedAt" = NOW()
WHERE purchased = true
  AND "salesTelegramNotifiedAt" IS NULL;

CREATE INDEX IF NOT EXISTS idx_messaging_dashboard_sales_telegram_pending
  ON messaging_dashboard_entries ("sentAt")
  WHERE purchased = true
    AND "salesTelegramNotifiedAt" IS NULL
    AND "priceNet" > 0;
