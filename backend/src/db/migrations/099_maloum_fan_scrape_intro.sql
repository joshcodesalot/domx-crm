-- Per-model personal intro sent once when the Maloum fan scraper adds a fan.

ALTER TABLE maloum_fan_scrape_jobs
  ADD COLUMN IF NOT EXISTS "introEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "introMedia" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "priceNet" NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE maloum_fan_scrape_jobs
  DROP CONSTRAINT IF EXISTS maloum_fan_scrape_jobs_pricenet_check;

ALTER TABLE maloum_fan_scrape_jobs
  ADD CONSTRAINT maloum_fan_scrape_jobs_pricenet_check
  CHECK ("priceNet" >= 0);

ALTER TABLE maloum_fan_scrape_fans
  ADD COLUMN IF NOT EXISTS "introStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "introMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "introError" TEXT,
  ADD COLUMN IF NOT EXISTS "introAttempts" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE maloum_fan_scrape_fans
  DROP CONSTRAINT IF EXISTS maloum_fan_scrape_fans_introstatus_check;

ALTER TABLE maloum_fan_scrape_fans
  ADD CONSTRAINT maloum_fan_scrape_fans_introstatus_check
  CHECK (
    "introStatus" IS NULL
    OR "introStatus" IN ('skipped', 'pending', 'sent', 'failed')
  );
