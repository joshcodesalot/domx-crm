-- V4 translator starting configuration: temperature 0.1.
-- Only rewrite the stored value when it is still the previous default of 0.3.

UPDATE app_settings
SET value = jsonb_set(value, '{temperature}', '0.1'::jsonb, true),
    "updatedAt" = NOW()
WHERE key = 'translator.settings'
  AND (value->>'temperature')::numeric = 0.3;
