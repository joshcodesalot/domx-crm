const express = require('express');
const { authenticate } = require('../middleware/auth');
const { translateProposedMessage } = require('../services/germanTranslator');
const { skipsGermanTranslation } = require('../services/germanTranslationPolicy');
const { userCanAccessCreator } = require('../services/creatorAccess');
const { isUuid } = require('../services/translation/store');

const router = express.Router();

router.post('/', authenticate, async (req, res) => {
  try {
    const { text, history } = req.body || {};

    if (!text || !String(text).trim()) {
      return res.status(400).json({
        error: 'Missing text',
      });
    }

    if (skipsGermanTranslation(req.body.platform)) {
      return res.json({
        translatedText: String(text).trim(),
        eventId: null,
        meta: { skipped: true, requiresReview: false, riskLevel: 'LOW' },
      });
    }

    const creatorId = req.body.creatorId;
    if (creatorId) {
      if (!isUuid(creatorId)) {
        return res.status(400).json({ error: 'Invalid creator' });
      }
      const allowed = await userCanAccessCreator(req.user, creatorId);
      if (!allowed) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
    }

    const result = await translateProposedMessage({
      text,
      history,
      platform: req.body.platform,
      mode: req.body.mode,
      contextWindow: req.body.contextWindow,
      creatorId,
      fanId: req.body.fanId,
      fanContext: req.body.fanContext,
      userId: req.user.id,
    });

    if (!result.translatedText) {
      return res.status(500).json({
        error: 'Translation returned empty text',
      });
    }

    return res.json({
      translatedText: result.translatedText,
      eventId: result.eventId,
      meta: result.meta,
    });
  } catch (error) {
    console.error('OpenRouter German translation failed:', error);
    return res.status(500).json({
      error: 'Translation failed',
    });
  }
});

module.exports = router;
