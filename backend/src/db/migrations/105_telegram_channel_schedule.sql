-- Telegram channel posts can be scheduled, and each creator can save one posting channel.

ALTER TABLE scheduled_content_jobs
  DROP CONSTRAINT IF EXISTS scheduled_content_jobs_kind_check;

ALTER TABLE scheduled_content_jobs
  ADD CONSTRAINT scheduled_content_jobs_kind_check
  CHECK (kind IN ('mass_message', 'feed_post', 'channel_post'));

ALTER TABLE creator_schedule_settings
  ADD COLUMN IF NOT EXISTS "telegramChannelPeerId" TEXT;

ALTER TABLE creator_schedule_settings
  ADD COLUMN IF NOT EXISTS "telegramChannelTitle" TEXT;
