const { io } = require('socket.io-client');
const { HttpsProxyAgent } = require('https-proxy-agent');
const pool = require('../db/pool');
const { decryptJson, decryptSecret } = require('./crypto');
const { emitToUsers } = require('./userEventBus');
const { resolveFourBasedProxyUrl } = require('./fourBasedClient');
const { getUserIdsWithCreatorAccess } = require('./creatorAccess');
const { startHeartbeat, noteTickFailure } = require('./opsEvents');

const SOCKET_URL = 'https://socket.4based.com';
const connections = new Map();
const IDLE_MS = 30 * 60 * 1000;
const CHAT_EVENT_RE = /message|chat|conversation|inbox|unread|tip|sale|ppv|purchase/i;
let socketManagerTimer = null;

function loadCreatorAuth(row) {
  let session = {};
  try {
    if (row.encryptedSession) {
      session = decryptJson(row.encryptedSession) || {};
    }
  } catch (err) {
    console.warn('[4based-socket] Failed to decrypt session', row.id, err.message);
  }

  const token =
    decryptSecret(row.encryptedAccessToken) || session.token || null;
  const proxyUrl = decryptSecret(row.encryptedProxy) || null;
  const providerUserId = row.providerUserId || session.providerUserId || null;

  return { token, proxyUrl, providerUserId, session };
}

function disconnectCreator(creatorId) {
  const existing = connections.get(creatorId);
  if (!existing) {
    return;
  }
  try {
    existing.socket.removeAllListeners();
    existing.socket.disconnect();
  } catch {
    // ignore
  }
  connections.delete(creatorId);
}

function connectCreator(row) {
  const creatorId = row.id;
  const { token, proxyUrl: storedProxy, providerUserId } = loadCreatorAuth(row);

  if (!token || !providerUserId) {
    console.warn(
      `[4based-socket] Skipping creator ${creatorId}: missing token or providerUserId`
    );
    return null;
  }

  let proxyUrl;
  try {
    proxyUrl = resolveFourBasedProxyUrl(storedProxy);
  } catch (err) {
    console.warn(
      `[4based-socket] Skipping creator ${creatorId}: ${err.message || 'missing proxy'}`
    );
    return null;
  }

  disconnectCreator(creatorId);

  const options = {
    transports: ['websocket'],
    path: '/socket.io/',
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 15000,
    timeout: 20000,
    auth: {
      'x-auth-token': token,
    },
    extraHeaders: {
      Origin: 'https://4based.com',
    },
    agent: new HttpsProxyAgent(proxyUrl),
  };

  const socket = io(SOCKET_URL, options);

  socket.on('connect', () => {
    console.log(`[4based-socket] Connected creator ${creatorId}`);
    socket.emit('subscribe', providerUserId);
  });

  socket.on('disconnect', (reason) => {
    console.log(`[4based-socket] Disconnected creator ${creatorId}: ${reason}`);
  });

  socket.on('connect_error', (err) => {
    console.warn(
      `[4based-socket] Connect error creator ${creatorId}:`,
      err?.message || err
    );
  });

  const relay = async (eventName, payload) => {
    try {
      touchCreatorSocket(creatorId);
      const userIds = await getUserIdsWithCreatorAccess(creatorId);
      emitToUsers(userIds, {
        type: '4based:event',
        event: eventName,
        creatorId,
        providerUserId,
        payload,
      });
    } catch (err) {
      console.warn('[4based-socket] Relay failed', err.message);
    }
  };

  socket.onAny((eventName, ...args) => {
    if (eventName === 'connect' || eventName === 'disconnect') {
      return;
    }
    if (!isChatRelevantEvent(eventName)) {
      return;
    }
    const payload = args.length <= 1 ? args[0] : args;
    void relay(eventName, payload);
    try {
      const { handleFourBasedInbound } = require('./aiWarmupRunner');
      handleFourBasedInbound(creatorId, eventName, payload);
    } catch (err) {
      console.warn('[ai-warmup] 4based inbound hook failed:', err.message || err);
    }
  });

  connections.set(creatorId, { socket, providerUserId, lastUsed: Date.now() });
  return socket;
}

function touchCreatorSocket(creatorId) {
  const existing = connections.get(creatorId);
  if (existing) existing.lastUsed = Date.now();
}

function isChatRelevantEvent(eventName) {
  return typeof eventName === 'string' && CHAT_EVENT_RE.test(eventName);
}

async function connectCreatorById(creatorId) {
  const result = await pool.query(
    `SELECT id, platform, "providerUserId", "encryptedSession",
            "encryptedAccessToken", "encryptedProxy", "connectionStatus"
     FROM creators
     WHERE id = $1 AND platform = '4based'`,
    [creatorId]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return connectCreator(result.rows[0]);
}

async function ensureCreatorSocket(creatorId) {
  if (!creatorId) return null;
  const existing = connections.get(creatorId);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing.socket;
  }
  return connectCreatorById(creatorId);
}

async function startFourBasedSocketManager() {
  if (socketManagerTimer) return;
  socketManagerTimer = setInterval(() => {
    try {
      const now = Date.now();
      for (const [creatorId, conn] of connections) {
        if (now - (conn.lastUsed || 0) > IDLE_MS) {
          disconnectCreator(creatorId);
        }
      }
    } catch (err) {
      noteTickFailure('fourBasedSocket', err);
      throw err;
    }
  }, 60_000);
  if (typeof socketManagerTimer.unref === 'function') socketManagerTimer.unref();
  startHeartbeat('fourBasedSocket');
  console.log('[4based-socket] Started in lazy-connect mode');
}

function stopFourBasedSocketManager() {
  for (const creatorId of [...connections.keys()]) {
    disconnectCreator(creatorId);
  }
}

module.exports = {
  startFourBasedSocketManager,
  stopFourBasedSocketManager,
  connectCreatorById,
  ensureCreatorSocket,
  disconnectCreator,
  connectCreator,
};
