const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/authorize');
const { userCanAccessCreator } = require('../services/creatorAccess');
const { getTranslatorSettings, setTranslatorSettings } = require('../services/appSettings');
const {
  isUuid,
  emptyProfile,
  loadProfile,
  saveProfile,
  listTerms,
  createTerm,
  updateTerm,
  deleteTerm,
  clearTranslatorCache,
} = require('../services/translation/store');
const {
  canReadTranslationEvent,
  canSubmitTranslationFeedback,
} = require('../services/translation/access');
const {
  getTranslationEvent,
  listTranslationEvents,
  translationAnalytics,
  recordTranslationFeedback,
  glossGerman,
} = require('../services/translation/events');

const router = express.Router();

function sendError(res, error) {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: error.message || 'Request failed' });
}

router.get('/settings', authenticate, requirePermission('translator.manage'), async (_req, res) => {
  try {
    const settings = await getTranslatorSettings();
    return res.json({ settings });
  } catch (error) {
    return sendError(res, error);
  }
});

router.put('/settings', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    const settings = await setTranslatorSettings(req.body, req.user.id);
    clearTranslatorCache();
    return res.json({ settings });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/terms', authenticate, requirePermission('translator.manage'), async (_req, res) => {
  try {
    const terms = await listTerms();
    return res.json({ terms });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/terms', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    if (req.body?.creatorId && !(await userCanAccessCreator(req.user, req.body.creatorId))) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    const term = await createTerm(req.body, req.user.id);
    return res.status(201).json({ term });
  } catch (error) {
    return sendError(res, error);
  }
});

router.put('/terms/:id', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    if (req.body?.creatorId && !(await userCanAccessCreator(req.user, req.body.creatorId))) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    const term = await updateTerm(req.params.id, req.body, req.user.id);
    return res.json({ term });
  } catch (error) {
    return sendError(res, error);
  }
});

router.delete('/terms/:id', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    const deleted = await deleteTerm(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Term not found' });
    return res.json({ ok: true });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/profiles/:creatorId', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    if (!isUuid(req.params.creatorId)) return res.status(400).json({ error: 'Invalid creator' });
    if (!(await userCanAccessCreator(req.user, req.params.creatorId))) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    const profile = (await loadProfile(req.params.creatorId)) || emptyProfile(req.params.creatorId);
    return res.json({ profile });
  } catch (error) {
    return sendError(res, error);
  }
});

router.put('/profiles/:creatorId', authenticate, requirePermission('translator.manage'), async (req, res) => {
  try {
    if (!isUuid(req.params.creatorId)) return res.status(400).json({ error: 'Invalid creator' });
    if (!(await userCanAccessCreator(req.user, req.params.creatorId))) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    const profile = await saveProfile(req.params.creatorId, req.body, req.user.id);
    return res.json({ profile });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/analytics', authenticate, requirePermission('translator.review'), async (req, res) => {
  try {
    const analytics = await translationAnalytics(req.query);
    return res.json({ analytics });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/events', authenticate, requirePermission('translator.review'), async (req, res) => {
  try {
    const events = await listTranslationEvents(req.query);
    return res.json({ events });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/events/:id', authenticate, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const event = await getTranslationEvent(req.params.id);
    if (!event || !canReadTranslationEvent(req.user, event)) {
      return res.status(404).json({ error: 'Not found' });
    }
    return res.json({ event });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/events/:id/feedback', authenticate, async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const event = await getTranslationEvent(req.params.id);
    if (!event || !canSubmitTranslationFeedback(req.user, event)) {
      return res.status(404).json({ error: 'Not found' });
    }
    const decision = String(req.body?.decision || '').trim();
    if (!['accepted', 'rejected', 'edited'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid decision' });
    }
    const editedText = typeof req.body?.editedText === 'string' ? req.body.editedText.trim() : '';
    const contextEnglish = editedText ? await glossGerman(editedText) : null;
    await recordTranslationFeedback({
      eventId: event.id,
      decision,
      editedText,
      contextEnglish,
    });
    const updated = await getTranslationEvent(event.id);
    return res.json({ event: updated });
  } catch (error) {
    return sendError(res, error);
  }
});

module.exports = router;
