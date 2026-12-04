const INTRO_ATTEMPT_CAP = 3;

function normalizeIntroMedia(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const mediaId = String(item.mediaId || item.uploadId || '').trim();
    if (!mediaId || seen.has(mediaId)) continue;
    seen.add(mediaId);
    const entry = {
      mediaId: mediaId.slice(0, 200),
      type: String(item.type || 'picture').trim().slice(0, 32) || 'picture',
    };
    const width = Number(item.width);
    const height = Number(item.height);
    if (Number.isFinite(width) && width > 0) entry.width = width;
    if (Number.isFinite(height) && height > 0) entry.height = height;
    out.push(entry);
    if (out.length >= 20) break;
  }
  return out;
}

function introPresetFromJob(job) {
  const price = Number(job?.priceNet);
  return {
    enabled: Boolean(job?.introEnabled),
    text: typeof job?.messageText === 'string' ? job.messageText : '',
    media: normalizeIntroMedia(job?.introMedia),
    priceNet: Number.isFinite(price) && price > 0 ? price : 0,
  };
}

function introIsSendable(preset) {
  if (!preset?.enabled) return false;
  const text = String(preset.text || '').trim();
  const media = Array.isArray(preset.media) ? preset.media : [];
  return Boolean(text) || media.length > 0;
}

function introAction(row, preset) {
  const sendable = introIsSendable(preset);
  if (!row) return sendable ? 'send' : 'mark_skipped';
  const status =
    row.introStatus == null || row.introStatus === ''
      ? null
      : String(row.introStatus);
  if (status == null || status === 'sent' || status === 'skipped') return 'skip';
  if (status === 'failed' || status === 'pending') {
    if (!sendable) return 'skip';
    const attempts = Number(row.introAttempts) || 0;
    if (attempts >= INTRO_ATTEMPT_CAP) return 'skip';
    return 'retry';
  }
  return 'skip';
}

function classifyIntroFailure(err, attemptsAfter) {
  const status = Number(err?.status);
  const clientError =
    Number.isFinite(status) &&
    status >= 400 &&
    status < 500 &&
    status !== 401 &&
    status !== 429;
  const attempts = Number(attemptsAfter) || 0;
  const final = clientError || attempts >= INTRO_ATTEMPT_CAP;
  return {
    final,
    attempts: clientError ? INTRO_ATTEMPT_CAP : attempts,
  };
}

function validateIntroSettings({ enabled, text, media, priceNet } = {}) {
  const normalizedMedia = normalizeIntroMedia(media);
  const price = Number(priceNet);
  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, error: 'Price must be 0 or greater' };
  }
  if (price > 0 && normalizedMedia.length === 0) {
    return { ok: false, error: 'Add vault media before setting a price' };
  }
  const rawText = typeof text === 'string' ? text : '';
  if (enabled && !rawText.trim() && normalizedMedia.length === 0) {
    return { ok: false, error: 'Add intro text or vault media' };
  }
  return {
    ok: true,
    enabled: Boolean(enabled),
    text: rawText,
    media: normalizedMedia,
    priceNet: price,
  };
}

function messageIdFromSendResult(data) {
  if (typeof data === 'string' && data.trim()) return data.trim();
  if (!data || typeof data !== 'object') return null;
  const id = data._id || data.id || data.messageId || data.message?._id || null;
  if (id == null) return null;
  const value = String(id).trim();
  return value || null;
}

module.exports = {
  INTRO_ATTEMPT_CAP,
  normalizeIntroMedia,
  introPresetFromJob,
  introIsSendable,
  introAction,
  classifyIntroFailure,
  validateIntroSettings,
  messageIdFromSendResult,
};
