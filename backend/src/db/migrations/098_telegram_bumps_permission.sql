-- Telegram bumps for chatters and team leaders, separate from mass messages.
INSERT INTO permissions (slug, name, category, description)
VALUES (
  'telegram.bumps',
  'Send Telegram Bumps',
  'App',
  'Start, stop, and delete Telegram bumps'
)
ON CONFLICT (slug) DO UPDATE
SET name = EXCLUDED.name,
    category = EXCLUDED.category,
    description = EXCLUDED.description;

INSERT INTO role_permissions ("roleId", "permissionId")
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.slug IN ('owner', 'manager', 'backend', 'team_leader', 'chatter')
  AND p.slug = 'telegram.bumps'
ON CONFLICT DO NOTHING;
