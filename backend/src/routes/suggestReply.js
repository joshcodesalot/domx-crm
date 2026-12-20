const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/authorize');
const { userCanAccessCreator } = require('../services/creatorAccess');
const { cleanPlatform, suggestReply } = require('../services/suggestReply');

const router = express.Router();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

router.post('/', authenticate, requirePermission('creators.view'), async (req, res) => {
  try {
    const creatorId = req.body?.creatorId;
    if (!isUuid(creatorId)) {
      return res.status(400).json({ error: 'Invalid creator' });
    }

    const allowed = await userCanAccessCreator(req.user, creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    const platform = cleanPlatform(req.body?.platform);
    if (!platform) {
      return res.status(400).json({ error: 'Invalid platform' });
    }

    const { messages, fanNotes, fanNickname } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: 'messages array with at least one message is required',
      });
    }

    const result = await suggestReply({
      messages,
      fanNotes: typeof fanNotes === 'string' ? fanNotes : '',
      fanNickname: typeof fanNickname === 'string' ? fanNickname : '',
      platform,
    });

    return res.json(result);
  } catch (error) {
    console.error('Suggest reply failed:', error);
    return res.status(500).json({
      error: error?.message || 'Suggest reply failed',
    });
  }
});

module.exports = router;
