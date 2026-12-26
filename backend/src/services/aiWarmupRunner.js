const { generateWarmupReply } = require('./suggestReply');
const { mergeFanNotes } = require('./aiWarmupNotes');
const {
  detectBotCheck,
  detectEscalation,
  detectReadyToUpsell,
  presetReply,
  replyDelayMs,
  followUpDelayMs,
  latestUnrepliedFanTurn,
} = require('./aiWarmupDetect');
const store = require('./aiWarmupStore');
const platformApi = require('./aiWarmupPlatform');
const { getUserIdsWithCreatorAccess } = require('./creatorAccess');
const { emitToUsers } = require('./userEventBus');
const { startHeartbeat, noteTickFailure } = require('./opsEvents');
const fourBasedSocket = require('./fourBasedSocket');

const POLL_MS = 12_000;
const pending = new Map();
let pollTimer = null;
let polling = false;
let started = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function turnKey(creatorId, platform, chatId) {
  return `${creatorId}:${platform}:${chatId}`;
}

function defaultDeps() {
  return {
    store,
    platformApi,
    generateWarmupReply,
    mergeFanNotes,
    getUserIdsWithCreatorAccess,
    emitToUsers,
    sleep,
    random: Math.random,
    now: () => Date.now(),
  };
}

async function emitEscalation(escalation, deps) {
  const userIds = await deps.getUserIdsWithCreatorAccess(escalation.creatorId);
  if (!userIds.length) return;
  deps.emitToUsers(userIds, {
    type: 'ai:escalation',
    escalationId: escalation.id,
    conversationId: escalation.conversationId,
    creatorId: escalation.creatorId,
    creatorName: escalation.creatorName,
    platform: escalation.platform,
    chatId: escalation.chatId,
    fanId: escalation.fanId,
    fanLabel: escalation.fanLabel,
    reason: escalation.reason,
    fanMessage: escalation.fanMessage,
  });
}

async function pauseAndEscalate({
  conversation,
  creator,
  reason,
  fanMessage,
  inboundId,
  deps,
}) {
  const paused = await deps.store.pauseConversation(conversation.id, reason);
  await deps.store.markProcessed(conversation.id, inboundId);
  const escalation = await deps.store.createEscalation({
    conversation: paused || conversation,
    creatorName: creator.displayName || '',
    reason,
    fanMessage,
  });
  await emitEscalation(escalation, deps);
  return { action: 'escalate', reason, escalation };
}

async function processTurn(job, deps = defaultDeps()) {
  const creator = await deps.store.getCreatorAiState(job.creatorId);
  if (!creator || !creator.aiEnabled || creator.connectionStatus !== 'connected') {
    return { action: 'skip', reason: 'ai_off' };
  }

  const thread = await deps.platformApi.loadThread(
    job.platform,
    job.creatorId,
    job.chatId
  );
  const conversation = await deps.store.upsertConversation({
    creatorId: job.creatorId,
    platform: job.platform,
    chatId: job.chatId,
    fanId: thread.fanId || job.fanId || '',
    fanLabel: thread.fanLabel || job.fanLabel || '',
  });

  if (conversation.paused) {
    return { action: 'skip', reason: 'paused' };
  }

  const turn = latestUnrepliedFanTurn(thread.messages);
  if (!turn) {
    return { action: 'skip', reason: 'already_replied' };
  }
  if (
    conversation.lastProcessedInboundId &&
    turn.inboundId &&
    conversation.lastProcessedInboundId === turn.inboundId
  ) {
    return { action: 'skip', reason: 'duplicate' };
  }

  const fanText = turn.text || job.text || '';

  if (detectBotCheck(fanText)) {
    if (conversation.presetSent) {
      return pauseAndEscalate({
        conversation,
        creator,
        reason: 'bot_check_repeat',
        fanMessage: fanText,
        inboundId: turn.inboundId,
        deps,
      });
    }
    const delay = replyDelayMs(fanText, deps.random);
    await deps.platformApi.showTyping(job.platform, job.creatorId, job.chatId, true);
    await deps.sleep(delay);
    const latest = await deps.platformApi.loadThread(job.platform, job.creatorId, job.chatId);
    if (!latestUnrepliedFanTurn(latest.messages)) {
      await deps.platformApi.showTyping(job.platform, job.creatorId, job.chatId, false);
      return { action: 'skip', reason: 'human_replied' };
    }
    const preset = presetReply(fanText, job.platform);
    await deps.platformApi.sendText(job.platform, job.creatorId, job.chatId, preset, latest);
    await deps.platformApi.markRead(job.platform, job.creatorId, job.chatId, latest);
    await deps.store.markProcessed(conversation.id, turn.inboundId, { presetSent: true });
    return { action: 'preset', text: preset };
  }

  if (detectReadyToUpsell(fanText)) {
    return pauseAndEscalate({
      conversation,
      creator,
      reason: 'ready_to_upsell',
      fanMessage: fanText,
      inboundId: turn.inboundId,
      deps,
    });
  }

  const escalationHit = detectEscalation(fanText);
  if (escalationHit) {
    return pauseAndEscalate({
      conversation,
      creator,
      reason: 'escalation',
      fanMessage: fanText,
      inboundId: turn.inboundId,
      deps,
    });
  }

  const generated = await deps.generateWarmupReply({
    messages: thread.messages,
    fanNotes: thread.notes,
    fanNickname: thread.nickname,
    platform: job.platform,
  });

  if (generated.readyToUpsell) {
    return pauseAndEscalate({
      conversation,
      creator,
      reason: 'ready_to_upsell',
      fanMessage: fanText,
      inboundId: turn.inboundId,
      deps,
    });
  }

  const delay = replyDelayMs(fanText, deps.random);
  await deps.platformApi.showTyping(job.platform, job.creatorId, job.chatId, true);
  await deps.sleep(delay);

  const latest = await deps.platformApi.loadThread(job.platform, job.creatorId, job.chatId);
  const latestTurn = latestUnrepliedFanTurn(latest.messages);
  if (!latestTurn) {
    await deps.platformApi.showTyping(job.platform, job.creatorId, job.chatId, false);
    return { action: 'skip', reason: 'human_replied' };
  }

  await deps.platformApi.sendText(
    job.platform,
    job.creatorId,
    job.chatId,
    generated.reply,
    latest
  );

  if (generated.followUp) {
    await deps.sleep(followUpDelayMs(deps.random));
    const current = await deps.store.getConversation(
      job.creatorId,
      job.platform,
      job.chatId
    );
    const afterFirst = await deps.platformApi.loadThread(
      job.platform,
      job.creatorId,
      job.chatId
    );
    const last = afterFirst.messages[afterFirst.messages.length - 1];
    if (!current?.paused && last?.role === 'assistant') {
      await deps.platformApi.sendText(
        job.platform,
        job.creatorId,
        job.chatId,
        generated.followUp,
        afterFirst
      );
    }
  }

  const afterSend = await deps.platformApi.loadThread(
    job.platform,
    job.creatorId,
    job.chatId
  );
  await deps.platformApi.markRead(job.platform, job.creatorId, job.chatId, afterSend);

  if (generated.notes) {
    const merged = deps.mergeFanNotes(latest.notes, generated.notes);
    if (merged && merged !== latest.notes) {
      try {
        await deps.platformApi.saveNotes(
          job.platform,
          job.creatorId,
          job.chatId,
          latest,
          merged
        );
      } catch (err) {
        console.warn('[ai-warmup] note save failed:', err.message || err);
      }
    }
  }

  await deps.store.markProcessed(conversation.id, latestTurn.inboundId || turn.inboundId);
  return {
    action: 'sent',
    reply: generated.reply,
    followUp: generated.followUp || '',
  };
}

function enqueueTurn(job) {
  if (!job?.creatorId || !job?.platform || !job?.chatId) return;
  const key = turnKey(job.creatorId, job.platform, job.chatId);
  const existing = pending.get(key);
  if (existing?.running) {
    existing.next = job;
    return;
  }
  const state = { running: true, next: null, job };
  pending.set(key, state);
  void (async () => {
    try {
      await processTurn(job);
    } catch (err) {
      console.error('[ai-warmup] turn failed:', job.creatorId, job.chatId, err.message || err);
    } finally {
      const current = pending.get(key);
      if (current?.next) {
        const nextJob = current.next;
        pending.delete(key);
        enqueueTurn(nextJob);
      } else {
        pending.delete(key);
      }
    }
  })();
}

async function pauseOnHumanSend(creatorId, platform, chatId) {
  if (!creatorId || !platform || !chatId) return;
  try {
    const creator = await store.getCreatorAiState(creatorId);
    if (!creator?.aiEnabled) return;
    await store.pauseByChat(creatorId, platform, chatId, 'chatter_takeover');
  } catch (err) {
    console.warn('[ai-warmup] pause on chatter send failed:', err.message || err);
  }
}

async function pollCreator(creator) {
  if (creator.platform === '4based') {
    try {
      await fourBasedSocket.ensureCreatorSocket(creator.id);
    } catch (err) {
      console.warn('[ai-warmup] 4based socket ensure failed:', err.message || err);
    }
  }
  const chats = await platformApi.listCandidateChats(creator);
  for (const chat of chats) {
    enqueueTurn({
      creatorId: creator.id,
      platform: creator.platform,
      chatId: chat.chatId,
      fanId: chat.fanId,
      fanLabel: chat.fanLabel,
    });
  }
}

async function pollOnce() {
  if (polling) return;
  polling = true;
  try {
    const creators = await store.listAiEnabledCreators();
    for (const creator of creators) {
      try {
        await pollCreator(creator);
      } catch (err) {
        console.error('[ai-warmup] poll creator failed:', creator.id, err.message || err);
      }
    }
  } catch (err) {
    noteTickFailure('aiWarmup', err);
    console.error('[ai-warmup] poll failed:', err.message || err);
  } finally {
    polling = false;
  }
}

function startAiWarmupRunner() {
  if (started) return;
  started = true;
  pollTimer = setInterval(() => {
    void pollOnce();
  }, POLL_MS);
  if (typeof pollTimer.unref === 'function') pollTimer.unref();
  startHeartbeat('aiWarmup');
  void pollOnce();
  console.log('[ai-warmup] Started');
}

function handleTelegramInbound(creatorId, msg) {
  if (!msg || msg.isOutgoing) return;
  const peer = msg.chat;
  if (!peer || peer.type !== 'user' || peer.isSelf || peer.isBot) return;
  enqueueTurn({
    creatorId,
    platform: 'telegram',
    chatId: String(peer.id),
    fanId: String(peer.id),
    inboundId: msg.id != null ? String(msg.id) : '',
    text: typeof msg.text === 'string' ? msg.text : '',
  });
}

function extractFourBasedInbound(payload) {
  const root = Array.isArray(payload) ? payload[0] : payload;
  if (!root || typeof root !== 'object') return null;
  const chatId =
    root.chat_id ||
    root.chatId ||
    root.chat?._id ||
    root.conversation_id ||
    root._id;
  const text =
    typeof root.message === 'string'
      ? root.message
      : typeof root.text === 'string'
        ? root.text
        : '';
  if (!chatId) return null;
  return {
    chatId: String(chatId),
    fanId: root.user_id ? String(root.user_id) : '',
    text,
    inboundId: root.message_id || root.id || '',
  };
}

function handleFourBasedInbound(creatorId, eventName, payload) {
  if (!/message/i.test(String(eventName || ''))) return;
  const inbound = extractFourBasedInbound(payload);
  if (!inbound) return;
  enqueueTurn({
    creatorId,
    platform: '4based',
    chatId: inbound.chatId,
    fanId: inbound.fanId,
    inboundId: inbound.inboundId ? String(inbound.inboundId) : '',
    text: inbound.text,
  });
}

module.exports = {
  processTurn,
  enqueueTurn,
  pauseOnHumanSend,
  startAiWarmupRunner,
  handleTelegramInbound,
  handleFourBasedInbound,
  pollOnce,
  defaultDeps,
};
