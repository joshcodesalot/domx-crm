-- Broadcast channels use the same profile row as DMs and groups.

ALTER TABLE telegram_fan_profiles
  DROP CONSTRAINT IF EXISTS telegram_fan_profiles_kind_check;

ALTER TABLE telegram_fan_profiles
  ADD CONSTRAINT telegram_fan_profiles_kind_check
  CHECK (kind IN ('dm', 'group', 'channel'));
