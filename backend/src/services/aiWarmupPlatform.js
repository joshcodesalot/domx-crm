const pool = require('../db/pool');
const telegramWorker = require('./telegramWorker');
const maloumClient = require('./maloumClient');
const fanslyClient = require('./fanslyClient');
const fourBasedClient = require('./fourBasedClient');
const {
  loadMaloumCreator,
  loadFanslyCreator,
  loadFourBasedCreator,
} = require('./platformCreatorSession');
const fanCrmActivity = require('./fanCrmActivity');

function asArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.messages)) return payload.messages;
  if (Array.isArray(payload?.items)) return payload.items;
  return [];
}

function textFromMaloum(message) {
  if (typeof message?.content?.text === 'string') return message.content.text;
  if (typeof message?.text === 'string') return message.text;
  return '';
}

function normalizeHistory(platform, rawMessages, creatorSelfId) {
  const rows = asArray(rawMessages);
  const normalized = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    let id = '';
    let role = 'user';
    let content = '';

    if (platform === 'telegram') {
      id = row.id != null ? String(row.id) : '';
      role = row.isOutgoing ? 'assistant' : 'user';
      content = typeof row.text === 'string' ? row.text : row.placeholder || '';
    } else if (platform === 'maloum') {
      id = row._id != null ? String(row._id) : row.id != null ? String(row.id) : '';
      role =
        creatorSelfId && String(row.senderId || '') === String(creatorSelfId)
          ? 'assistant'
          : 'user';
      content = textFromMaloum(row);
    } else if (platform === 'fansly') {
      id = row.id != null ? String(row.id) : '';
      role =
        creatorSelfId && String(row.senderId || '') === String(creatorSelfId)
          ? 'assistant'
          : 'user';
      content = typeof row.content === 'string' ? row.content : '';
    } else if (platform === '4based') {
      id = row._id != null ? String(row._id) : row.id != null ? String(row.id) : '';
      role =
        creatorSelfId && String(row.user_id || '') === String(creatorSelfId)
          ? 'assistant'
          : 'user';
      content = typeof row.message === 'string' ? row.message : '';
    }

    content = String(content || '').trim();
    if (!content) continue;
    normalized.push({ id, role, content });
  }

  if (platform === 'telegram' || platform === 'fansly') {
    return normalized;
  }
  return normalized.reverse();
}

async function loadTelegramThread(creatorId, chatId) {
  const result = await telegramWorker.listMessages(creatorId, chatId, {
    limit: 20,
    markRead: false,
  });
  const profile = await telegramWorker.loadFanProfile(creatorId, chatId).catch(() => null);
  return {
    messages: normalizeHistory('telegram', result?.messages || [], null),
    fanId: String(chatId),
    fanLabel: profile?.nickname || profile?.displayName || profile?.username || '',
    nickname: profile?.nickname || '',
    notes: profile?.notes || '',
    inboundIds: (result?.messages || [])
      .filter((message) => message && !message.isOutgoing && message.id != null)
      .map((message) => String(message.id)),
  };
}

async function loadMaloumThread(creatorId, chatId) {
  const loaded = await loadMaloumCreator(creatorId);
  if (loaded.error) throw new Error(loaded.error.message);
  const [chat, raw] = await Promise.all([
    maloumClient.getChat(loaded.creator, chatId),
    maloumClient.getMessages(loaded.creator, chatId, { limit: 20 }),
  ]);
  const partner = chat?.chatPartner || chat?.data?.chatPartner || {};
  const messages = normalizeHistory(
    'maloum',
    raw,
    loaded.creator.providerUserId
  );
  return {
    creator: loaded.creator,
    messages,
    fanId: partner._id ? String(partner._id) : '',
    fanLabel: partner.nickname || partner.username || '',
    nickname: partner.nickname || '',
    notes: typeof partner.notes === 'string' ? partner.notes : '',
    inboundIds: messages.filter((row) => row.role === 'user' && row.id).map((row) => row.id),
  };
}

async function loadFanslyThread(creatorId, chatId) {
  const loaded = await loadFanslyCreator(creatorId);
  if (loaded.error) throw new Error(loaded.error.message);
  const session = fanslyClient.sessionFromCreator(loaded.creator);
  const [group, raw] = await Promise.all([
    fanslyClient.getGroup(session, chatId),
    fanslyClient.listMessages(session, chatId, { limit: 20 }),
  ]);
  const partnerAccountId =
    group?.partnerAccountId ||
    (Array.isArray(group?.users)
      ? group.users
          .map((user) => String(user.userId || user.id || ''))
          .find((id) => id && id !== String(loaded.creator.providerUserId))
      : '') ||
    '';
  const notesResult = partnerAccountId
    ? await pool.query(
        `SELECT notes FROM fansly_fan_notes WHERE "creatorId" = $1 AND "fanAccountId" = $2`,
        [creatorId, String(partnerAccountId)]
      )
    : { rows: [] };
  const ordered = Array.isArray(raw) ? [...raw].reverse() : raw;
  const messages = normalizeHistory(
    'fansly',
    ordered,
    loaded.creator.providerUserId
  );
  return {
    creator: loaded.creator,
    session,
    messages,
    fanId: partnerAccountId ? String(partnerAccountId) : '',
    fanLabel: group?.partnerUsername || '',
    nickname: '',
    notes: notesResult.rows[0]?.notes || '',
    inboundIds: messages.filter((row) => row.role === 'user' && row.id).map((row) => row.id),
  };
}

function fourBasedFanId(chat, providerUserId) {
  const users = Array.isArray(chat?.users) ? chat.users : [];
  for (const user of users) {
    const id = user?._id || user?.id || user?.user_id;
    if (id && String(id) !== String(providerUserId)) return String(id);
  }
  if (chat?.user_id && String(chat.user_id) !== String(providerUserId)) {
    return String(chat.user_id);
  }
  return '';
}

async function loadFourBasedThread(creatorId, chatId) {
  const loaded = await loadFourBasedCreator(creatorId);
  if (loaded.error) throw new Error(loaded.error.message);
  const [chat, raw] = await Promise.all([
    fourBasedClient.getChat(loaded.creator, chatId),
    fourBasedClient.getMessages(loaded.creator, chatId, { limit: 20, offset: 0 }),
  ]);
  const fanId = fourBasedFanId(chat, loaded.creator.providerUserId);
  let notes = '';
  let nickname = '';
  if (fanId) {
    try {
      const pivot = await fourBasedClient.getPivot(loaded.creator, fanId);
      notes = typeof pivot?.note === 'string' ? pivot.note : '';
      nickname = typeof pivot?.alias === 'string' ? pivot.alias : '';
    } catch {
      notes = '';
    }
  }
  const messages = normalizeHistory(
    '4based',
    raw,
    loaded.creator.providerUserId
  );
  return {
    creator: loaded.creator,
    messages,
    fanId,
    fanLabel: nickname || chat?.name || '',
    nickname,
    notes,
    inboundIds: messages.filter((row) => row.role === 'user' && row.id).map((row) => row.id),
  };
}

async function loadThread(platform, creatorId, chatId) {
  if (platform === 'telegram') return loadTelegramThread(creatorId, chatId);
  if (platform === 'maloum') return loadMaloumThread(creatorId, chatId);
  if (platform === 'fansly') return loadFanslyThread(creatorId, chatId);
  if (platform === '4based') return loadFourBasedThread(creatorId, chatId);
  throw new Error('Unsupported platform');
}

async function sendText(platform, creatorId, chatId, text, thread) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Message text is required');
  if (platform === 'telegram') {
    return telegramWorker.sendText(creatorId, chatId, trimmed);
  }
  if (platform === 'maloum') {
    const creator = thread?.creator || (await loadMaloumCreator(creatorId)).creator;
    return maloumClient.sendText(creator, chatId, { text: trimmed });
  }
  if (platform === 'fansly') {
    const session =
      thread?.session ||
      fanslyClient.sessionFromCreator((await loadFanslyCreator(creatorId)).creator);
    return fanslyClient.sendMessage(session, { groupId: chatId, content: trimmed });
  }
  if (platform === '4based') {
    const creator = thread?.creator || (await loadFourBasedCreator(creatorId)).creator;
    return fourBasedClient.sendText(creator, chatId, { message: trimmed });
  }
  throw new Error('Unsupported platform');
}

async function markRead(platform, creatorId, chatId, thread) {
  if (platform === 'telegram') {
    return;
  }
  if (platform === 'maloum') {
    const creator = thread?.creator || (await loadMaloumCreator(creatorId)).creator;
    await maloumClient.markRead(creator, chatId);
    return;
  }
  if (platform === 'fansly') {
    const session =
      thread?.session ||
      fanslyClient.sessionFromCreator((await loadFanslyCreator(creatorId)).creator);
    const ids = Array.isArray(thread?.inboundIds) ? thread.inboundIds : [];
    if (ids.length > 0) await fanslyClient.ackMessages(session, ids);
    return;
  }
  if (platform === '4based') {
    const creator = thread?.creator || (await loadFourBasedCreator(creatorId)).creator;
    await fourBasedClient.markReceived(creator, chatId);
  }
}

async function saveNotes(platform, creatorId, chatId, thread, notes) {
  const next = String(notes || '');
  if (platform === 'telegram') {
    const previous = thread?.notes || '';
    await telegramWorker.upsertFanNotes(chatId, next);
    const action = fanCrmActivity.noteAction(previous, next);
    if (action) {
      await fanCrmActivity.recordFanCrmEvents([
        {
          chatterId: null,
          chatterName: 'AI warmup',
          creatorId,
          platform: 'telegram',
          fanId: String(chatId),
          fanLabel: thread?.fanLabel || '',
          action,
          previousValue: previous,
          nextValue: next,
        },
      ]);
    }
    return;
  }
  if (platform === 'fansly') {
    if (!thread?.fanId) return;
    await pool.query(
      `INSERT INTO fansly_fan_notes ("creatorId", "fanAccountId", notes, "updatedAt")
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT ("creatorId", "fanAccountId")
       DO UPDATE SET notes = EXCLUDED.notes, "updatedAt" = NOW()`,
      [creatorId, thread.fanId, next]
    );
    return;
  }
  if (platform === 'maloum') {
    const creator = thread?.creator || (await loadMaloumCreator(creatorId)).creator;
    await maloumClient.updateFanNotes(creator, chatId, next);
    const action = fanCrmActivity.noteAction(thread?.notes || '', next);
    if (action) {
      await fanCrmActivity.recordFanCrmEvents([
        {
          chatterId: null,
          chatterName: 'AI warmup',
          creatorId,
          platform: 'maloum',
          fanId: thread?.fanId || '',
          fanLabel: thread?.fanLabel || '',
          action,
          previousValue: thread?.notes || '',
          nextValue: next,
        },
      ]);
    }
    return;
  }
  if (platform === '4based') {
    if (!thread?.fanId) return;
    const creator = thread?.creator || (await loadFourBasedCreator(creatorId)).creator;
    await fourBasedClient.updatePivot(creator, thread.fanId, { note: next });
    const action = fanCrmActivity.noteAction(thread?.notes || '', next);
    if (action) {
      await fanCrmActivity.recordFanCrmEvents([
        {
          chatterId: null,
          chatterName: 'AI warmup',
          creatorId,
          platform: '4based',
          fanId: thread.fanId,
          fanLabel: thread?.fanLabel || '',
          action,
          previousValue: thread?.notes || '',
          nextValue: next,
        },
      ]);
    }
  }
}

async function showTyping(platform, creatorId, chatId, active) {
  if (platform !== 'telegram') return;
  try {
    await telegramWorker.sendTypingAction(creatorId, chatId, active);
  } catch {
    // Typing is best-effort.
  }
}

async function listCandidateChats(creator) {
  if (creator.platform === 'telegram') {
    const dialogs = await telegramWorker.listDialogs(creator.id);
    return (Array.isArray(dialogs) ? dialogs : [])
      .filter((dialog) => dialog?.kind === 'dm' && dialog.lastMessage && !dialog.lastMessage.isOutgoing)
      .map((dialog) => ({
        chatId: String(dialog.peerId),
        fanId: String(dialog.peerId),
        fanLabel: dialog.user?.nickname || dialog.title || '',
      }));
  }

  if (creator.platform === 'maloum') {
    const loaded = await loadMaloumCreator(creator.id);
    if (loaded.error) return [];
    const unread = await maloumClient.listChats(loaded.creator, {
      limit: 20,
      filter: 'unread',
    });
    const fanLast = await maloumClient.listChats(loaded.creator, {
      limit: 20,
      lastMessageSender: 'sentByOther',
    });
    const rows = [...asArray(unread), ...asArray(fanLast)];
    const seen = new Set();
    const chats = [];
    for (const chat of rows) {
      const chatId = chat?._id ? String(chat._id) : '';
      if (!chatId || seen.has(chatId)) continue;
      seen.add(chatId);
      chats.push({
        chatId,
        fanId: chat?.chatPartner?._id ? String(chat.chatPartner._id) : '',
        fanLabel: chat?.chatPartner?.nickname || chat?.chatPartner?.username || '',
      });
    }
    return chats;
  }

  if (creator.platform === 'fansly') {
    const loaded = await loadFanslyCreator(creator.id);
    if (loaded.error) return [];
    const session = fanslyClient.sessionFromCreator(loaded.creator);
    const unread = await fanslyClient.listGroups(session, { flags: 2, limit: 20 });
    const recent = await fanslyClient.listGroups(session, { limit: 20 });
    const seen = new Set();
    const chats = [];
    for (const chat of [...(unread || []), ...(recent || [])]) {
      const chatId = chat?.groupId ? String(chat.groupId) : '';
      if (!chatId || seen.has(chatId)) continue;
      seen.add(chatId);
      chats.push({
        chatId,
        fanId: chat.partnerAccountId ? String(chat.partnerAccountId) : '',
        fanLabel: chat.partnerUsername || '',
      });
    }
    return chats;
  }

  if (creator.platform === '4based') {
    const loaded = await loadFourBasedCreator(creator.id);
    if (loaded.error) return [];
    const raw = await fourBasedClient.listChats(loaded.creator, {
      limit: 30,
      listName: 'unread',
    });
    return asArray(raw)
      .map((chat) => ({
        chatId: chat?._id ? String(chat._id) : '',
        fanId: fourBasedFanId(chat, loaded.creator.providerUserId),
        fanLabel: chat?.name || '',
      }))
      .filter((chat) => chat.chatId);
  }

  return [];
}

module.exports = {
  normalizeHistory,
  loadThread,
  sendText,
  markRead,
  saveNotes,
  showTyping,
  listCandidateChats,
};
