const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const JOB_TIMEOUT_MS = 8 * 60 * 1000;
const TELEGRAM_MASS_TIMEOUT_MS = 3 * 60 * 60 * 1000;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function normalizeChannelPeerId(value) {
  const peerId = String(value || '').trim();
  if (!peerId || !/^-?\d+$/.test(peerId)) return '';
  return peerId;
}

function normalizeVaultIds(payload) {
  const source = payload && typeof payload === 'object' ? payload : {};
  const raw = Array.isArray(source.vaultIds)
    ? source.vaultIds
    : source.vaultId
      ? [source.vaultId]
      : [];
  const ids = [];
  const seen = new Set();
  for (const value of raw) {
    const id = String(value || '').trim();
    if (!isValidUuid(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function channelTitle(channel) {
  return (
    String(channel?.displayName || channel?.title || channel?.username || '').trim() ||
    'Channel'
  );
}

function findChannel(channels, peerId) {
  const wanted = normalizeChannelPeerId(peerId);
  if (!wanted) return null;
  const list = Array.isArray(channels) ? channels : [];
  return list.find((channel) => String(channel?.peerId || '') === wanted) || null;
}

function assertPostableChannel(channel) {
  if (!channel) {
    throw new Error('Select a Telegram channel for this creator first');
  }
  if (channel.kind && channel.kind !== 'channel') {
    throw new Error('Saved target is not a Telegram channel');
  }
  if (channel.canPost === false) {
    throw new Error('This account cannot post to the selected channel');
  }
  return channel;
}

function validateChannelPostContent({ bodyText, vaultIds }) {
  const text = String(bodyText || '').trim();
  const ids = Array.isArray(vaultIds) ? vaultIds : [];
  if (!text && ids.length === 0) {
    throw new Error('Channel post needs text or vault media');
  }
  return { bodyText: text, vaultIds: ids };
}

function snapshotChannelPayload(channel, vaultIds) {
  const peerId = normalizeChannelPeerId(channel?.peerId);
  if (!peerId) {
    throw new Error('Select a Telegram channel for this creator first');
  }
  return {
    peerId,
    channelTitle: channelTitle(channel),
    vaultIds: Array.isArray(vaultIds) ? vaultIds : [],
  };
}

function jobTimeoutMs(job) {
  if (job?.platform === 'telegram' && job?.kind !== 'channel_post') {
    return TELEGRAM_MASS_TIMEOUT_MS;
  }
  return JOB_TIMEOUT_MS;
}

function parseScheduledKind(value) {
  const kind = String(value || '').trim();
  if (kind === 'feed_post' || kind === 'channel_post' || kind === 'mass_message') {
    return kind;
  }
  return 'mass_message';
}

module.exports = {
  JOB_TIMEOUT_MS,
  TELEGRAM_MASS_TIMEOUT_MS,
  isValidUuid,
  normalizeChannelPeerId,
  normalizeVaultIds,
  channelTitle,
  findChannel,
  assertPostableChannel,
  validateChannelPostContent,
  snapshotChannelPayload,
  jobTimeoutMs,
  parseScheduledKind,
};
