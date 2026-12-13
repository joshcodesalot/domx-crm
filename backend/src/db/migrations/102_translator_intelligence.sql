-- Translation profiles, terminology, and correction history.
-- Conversation transcripts are not stored here.

CREATE TABLE IF NOT EXISTS creator_translation_profiles (
  "creatorId" UUID PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE,
  "languageStyle" TEXT NOT NULL DEFAULT '',
  "messageLength" TEXT NOT NULL DEFAULT 'short'
    CHECK ("messageLength" IN ('short', 'medium', 'long')),
  formality SMALLINT NOT NULL DEFAULT 1 CHECK (formality BETWEEN 0 AND 5),
  casualness SMALLINT NOT NULL DEFAULT 3 CHECK (casualness BETWEEN 0 AND 5),
  playfulness SMALLINT NOT NULL DEFAULT 3 CHECK (playfulness BETWEEN 0 AND 5),
  dominance SMALLINT NOT NULL DEFAULT 2 CHECK (dominance BETWEEN 0 AND 5),
  "emojiPreference" SMALLINT NOT NULL DEFAULT 0 CHECK ("emojiPreference" BETWEEN 0 AND 5),
  "preferredExpressions" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "prohibitedExpressions" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "preferredVocabulary" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "customTerminology" TEXT NOT NULL DEFAULT '',
  capitalization TEXT NOT NULL DEFAULT 'normal'
    CHECK (capitalization IN ('normal', 'lowercase', 'sentence')),
  punctuation TEXT NOT NULL DEFAULT 'light'
    CHECK (punctuation IN ('light', 'standard', 'expressive')),
  "regionalPreference" TEXT NOT NULL DEFAULT 'standard'
    CHECK ("regionalPreference" IN ('standard', 'northern', 'southern', 'austrian', 'swiss')),
  "additionalInstructions" TEXT NOT NULL DEFAULT '',
  "modeOverride" TEXT
    CHECK ("modeOverride" IS NULL OR "modeOverride" IN ('strict', 'contextual', 'protected')),
  "contextWindowOverride" SMALLINT
    CHECK (
      "contextWindowOverride" IS NULL
      OR "contextWindowOverride" IN (8, 12, 20, 30, 50)
    ),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedByUserId" UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS translation_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope TEXT NOT NULL CHECK (scope IN ('global', 'platform', 'creator')),
  platform TEXT
    CHECK (platform IS NULL OR platform IN ('maloum', '4based', 'telegram', 'fansly')),
  "creatorId" UUID REFERENCES creators(id) ON DELETE CASCADE,
  "sourceTerm" TEXT NOT NULL,
  "preferredGerman" TEXT NOT NULL,
  alternatives JSONB NOT NULL DEFAULT '[]'::jsonb,
  "prohibitedTranslations" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "usageContext" TEXT NOT NULL DEFAULT '',
  "inflectionNotes" TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedByUserId" UUID REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT translation_terms_scope_target CHECK (
    (scope = 'global' AND platform IS NULL AND "creatorId" IS NULL)
    OR (scope = 'platform' AND platform IS NOT NULL AND "creatorId" IS NULL)
    OR (scope = 'creator' AND "creatorId" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS translation_terms_global_source
  ON translation_terms (lower("sourceTerm"))
  WHERE scope = 'global';

CREATE UNIQUE INDEX IF NOT EXISTS translation_terms_platform_source
  ON translation_terms (platform, lower("sourceTerm"))
  WHERE scope = 'platform';

CREATE UNIQUE INDEX IF NOT EXISTS translation_terms_creator_source
  ON translation_terms ("creatorId", lower("sourceTerm"))
  WHERE scope = 'creator';

CREATE INDEX IF NOT EXISTS translation_terms_enabled
  ON translation_terms (enabled, priority DESC);

CREATE TABLE IF NOT EXISTS translation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "chatterId" UUID REFERENCES users(id) ON DELETE SET NULL,
  "creatorId" UUID REFERENCES creators(id) ON DELETE SET NULL,
  platform TEXT,
  mode TEXT NOT NULL,
  "contextWindow" SMALLINT,
  "proposedText" TEXT NOT NULL,
  "translatedText" TEXT NOT NULL,
  classification TEXT NOT NULL,
  "correctionSeverity" TEXT NOT NULL,
  "riskLevel" TEXT NOT NULL,
  "intentChanged" BOOLEAN NOT NULL DEFAULT FALSE,
  "correctionReason" TEXT,
  "chatterDecision" TEXT
    CHECK (
      "chatterDecision" IS NULL
      OR "chatterDecision" IN ('accepted', 'rejected', 'edited')
    ),
  "manuallyEdited" BOOLEAN NOT NULL DEFAULT FALSE,
  "editedText" TEXT,
  "requiresReview" BOOLEAN NOT NULL DEFAULT FALSE,
  significant BOOLEAN NOT NULL DEFAULT FALSE,
  "formalPronounDetected" BOOLEAN NOT NULL DEFAULT FALSE,
  "commercialIssueDetected" BOOLEAN NOT NULL DEFAULT FALSE,
  "unsupportedPromiseDetected" BOOLEAN NOT NULL DEFAULT FALSE,
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  validation JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  "processingMs" INTEGER,
  model TEXT,
  "promptVersion" TEXT,
  "promptTokens" INTEGER,
  "completionTokens" INTEGER,
  "estimatedCostUsd" NUMERIC(12, 6),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "decidedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS translation_events_created
  ON translation_events ("createdAt" DESC);

CREATE INDEX IF NOT EXISTS translation_events_chatter
  ON translation_events ("chatterId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS translation_events_creator
  ON translation_events ("creatorId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS translation_events_filters
  ON translation_events (platform, mode, "riskLevel", classification, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS translation_events_significant
  ON translation_events (significant, "createdAt" DESC);

INSERT INTO translation_terms (
  scope,
  "sourceTerm",
  "preferredGerman",
  alternatives,
  "prohibitedTranslations",
  "usageContext",
  "inflectionNotes",
  priority
)
SELECT
  'global',
  seed."sourceTerm",
  seed."preferredGerman",
  seed.alternatives::jsonb,
  seed."prohibitedTranslations"::jsonb,
  seed."usageContext",
  seed."inflectionNotes",
  seed.priority
FROM (
  VALUES
    (
      'toy',
      'Toy',
      '["Toys"]',
      '["Sexspielzeug"]',
      'Adult toy. Keep the English loanword.',
      'Toy and Toys stay untranslated. Inflect surrounding German, not the loanword.',
      100
    ),
    (
      'chastity cage',
      'Schwanzkäfig',
      '["KG","Käfig"]',
      '[]',
      'Chastity device worn by the fan.',
      'Use Schwanzkäfig, KG, or Käfig. Inflect Käfig for case and number.',
      90
    ),
    (
      'unlock content',
      'freischalten',
      '[]',
      '["aufschließen"]',
      'Unlocking paid content on the platform.',
      'Use freischalten and its inflections. Never aufschließen for content.',
      80
    ),
    (
      'open a cage',
      'öffnen',
      '[]',
      '["aufschließen"]',
      'Physically opening a chastity cage.',
      'Use öffnen. Do not use aufschließen.',
      80
    ),
    (
      'remove a cage',
      'abmachen',
      '["abnehmen"]',
      '["aufschließen"]',
      'Taking a chastity cage off.',
      'Use abmachen or abnehmen.',
      80
    )
) AS seed (
  "sourceTerm",
  "preferredGerman",
  alternatives,
  "prohibitedTranslations",
  "usageContext",
  "inflectionNotes",
  priority
)
WHERE NOT EXISTS (
  SELECT 1
  FROM translation_terms existing
  WHERE existing.scope = 'global'
    AND lower(existing."sourceTerm") = lower(seed."sourceTerm")
);

INSERT INTO app_settings (key, value)
VALUES (
  'translator.settings',
  '{
    "defaultMode": "contextual",
    "defaultContextWindow": 20,
    "temperature": 0.3,
    "model": "",
    "retentionDays": 180,
    "promptUsdPerMillion": 0,
    "completionUsdPerMillion": 0,
    "requestTimeoutMs": 45000
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO permissions (slug, name, category, description)
VALUES
  (
    'translator.manage',
    'Manage Translator',
    'App',
    'Edit translator settings, terminology, and creator translation profiles'
  ),
  (
    'translator.review',
    'Review Translator',
    'App',
    'View translator analytics and flagged corrections'
  )
ON CONFLICT (slug) DO UPDATE
SET name = EXCLUDED.name,
    category = EXCLUDED.category,
    description = EXCLUDED.description;

INSERT INTO role_permissions ("roleId", "permissionId")
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.slug IN ('owner', 'manager')
  AND p.slug IN ('translator.manage', 'translator.review')
ON CONFLICT DO NOTHING;
