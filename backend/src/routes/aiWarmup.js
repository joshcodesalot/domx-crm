const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/authorize');
const {
  userCanAccessCreator,
  userSeesAllCreators,
} = require('../services/creatorAccess');
const store = require('../services/aiWarmupStore');

const router = express.Router();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

router.get(
  '/conversation',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creatorId = String(req.query.creatorId || '');
      const platform = String(req.query.platform || '').trim().toLowerCase();
      const chatId = String(req.query.chatId || '').trim();
      if (!isUuid(creatorId) || !platform || !chatId) {
        return res.status(400).json({ error: 'creatorId, platform, and chatId are required' });
      }
      const allowed = await userCanAccessCreator(req.user, creatorId);
      if (!allowed) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      const creator = await store.getCreatorAiState(creatorId);
      const conversation = await store.getConversation(creatorId, platform, chatId);
      return res.json({
        aiEnabled: Boolean(creator?.aiEnabled),
        conversation,
      });
    } catch (error) {
      console.error('Get AI warmup conversation failed:', error);
      return res.status(500).json({ error: 'Failed to load AI conversation' });
    }
  }
);

router.post(
  '/resume',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creatorId = String(req.body?.creatorId || '');
      const platform = String(req.body?.platform || '').trim().toLowerCase();
      const chatId = String(req.body?.chatId || '').trim();
      if (!isUuid(creatorId) || !platform || !chatId) {
        return res.status(400).json({ error: 'creatorId, platform, and chatId are required' });
      }
      const allowed = await userCanAccessCreator(req.user, creatorId);
      if (!allowed) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      const conversation = await store.resumeConversation(creatorId, platform, chatId);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversation not found' });
      }
      return res.json({ conversation });
    } catch (error) {
      console.error('Resume AI warmup conversation failed:', error);
      return res.status(500).json({ error: 'Failed to resume AI conversation' });
    }
  }
);

router.get(
  '/escalations',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const escalations = await store.listOpenEscalationsForUser(
        req.user.id,
        userSeesAllCreators(req.user)
      );
      return res.json({ escalations });
    } catch (error) {
      console.error('List AI warmup escalations failed:', error);
      return res.status(500).json({ error: 'Failed to load escalations' });
    }
  }
);

router.post(
  '/escalations/:id/resolve',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const id = String(req.params.id || '');
      if (!isUuid(id)) {
        return res.status(400).json({ error: 'Invalid escalation' });
      }
      const existing = await store.getEscalation(id);
      if (!existing) {
        return res.status(404).json({ error: 'Escalation not found' });
      }
      const allowed = await userCanAccessCreator(req.user, existing.creatorId);
      if (!allowed) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      await store.resolveEscalation(id, req.user.id);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Resolve AI warmup escalation failed:', error);
      return res.status(500).json({ error: 'Failed to resolve escalation' });
    }
  }
);

module.exports = router;
