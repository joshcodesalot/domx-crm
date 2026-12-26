const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { processTurn } = require('./aiWarmupRunner');

function baseDeps(overrides = {}) {
  const sent = [];
  const notesSaved = [];
  const escalations = [];
  const conversation = {
    id: 'conv-1',
    creatorId: 'creator-1',
    platform: 'telegram',
    chatId: 'fan-1',
    fanId: 'fan-1',
    fanLabel: 'fan',
    lastProcessedInboundId: null,
    paused: false,
    pauseReason: null,
    presetSent: false,
  };
  const thread = {
    messages: [
      { id: '1', role: 'assistant', content: 'hey' },
      { id: '2', role: 'user', content: 'how are you?' },
    ],
    fanId: 'fan-1',
    fanLabel: 'fan',
    nickname: '',
    notes: '',
    inboundIds: ['2'],
  };

  const deps = {
    store: {
      getCreatorAiState: async () => ({
        id: 'creator-1',
        displayName: 'Lucia',
        platform: 'telegram',
        connectionStatus: 'connected',
        aiEnabled: true,
      }),
      upsertConversation: async () => conversation,
      getConversation: async () => conversation,
      pauseConversation: async (_id, reason) => {
        conversation.paused = true;
        conversation.pauseReason = reason;
        return conversation;
      },
      markProcessed: async (_id, inboundId, extra = {}) => {
        conversation.lastProcessedInboundId = inboundId;
        if (extra.presetSent != null) conversation.presetSent = extra.presetSent;
        return conversation;
      },
      createEscalation: async (payload) => {
        const row = {
          id: 'esc-1',
          conversationId: conversation.id,
          creatorId: 'creator-1',
          creatorName: payload.creatorName,
          platform: 'telegram',
          chatId: 'fan-1',
          fanId: 'fan-1',
          fanLabel: 'fan',
          reason: payload.reason,
          fanMessage: payload.fanMessage,
        };
        escalations.push(row);
        return row;
      },
    },
    platformApi: {
      loadThread: async () => thread,
      sendText: async (_platform, _creatorId, _chatId, text) => {
        sent.push(text);
        thread.messages.push({
          id: `out-${sent.length}`,
          role: 'assistant',
          content: text,
        });
      },
      markRead: async () => {
        thread.markedRead = true;
      },
      saveNotes: async (_platform, _creatorId, _chatId, _thread, notes) => {
        notesSaved.push(notes);
      },
      showTyping: async () => undefined,
    },
    generateWarmupReply: async () => ({
      reply: 'im good, you?',
      followUp: '',
      notes: '🎂 Age: 29',
      readyToUpsell: false,
    }),
    mergeFanNotes: (existing, incoming) => `${existing}\n${incoming}`.trim(),
    getUserIdsWithCreatorAccess: async () => ['user-1'],
    emitToUsers: () => undefined,
    sleep: async () => undefined,
    random: () => 0,
    now: () => Date.now(),
    ...overrides,
  };

  return { deps, sent, notesSaved, escalations, conversation, thread };
}

describe('ai warmup runner', () => {
  it('skips when AI is off', async () => {
    const { deps } = baseDeps();
    deps.store.getCreatorAiState = async () => ({
      id: 'creator-1',
      aiEnabled: false,
      connectionStatus: 'connected',
    });
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'skip');
    assert.equal(result.reason, 'ai_off');
  });

  it('skips already replied threads', async () => {
    const { deps, thread } = baseDeps();
    thread.messages = [
      { id: '1', role: 'user', content: 'hey' },
      { id: '2', role: 'assistant', content: 'hi' },
    ];
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.reason, 'already_replied');
  });

  it('sends a preset for the first bot check and marks read', async () => {
    const { deps, sent, thread } = baseDeps();
    thread.messages = [{ id: '2', role: 'user', content: 'are you a bot?' }];
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'preset');
    assert.equal(sent.length, 1);
    assert.equal(thread.markedRead, true);
  });

  it('escalates a repeated bot check instead of sending another preset', async () => {
    const { deps, conversation, thread, escalations, sent } = baseDeps();
    conversation.presetSent = true;
    thread.messages = [{ id: '3', role: 'user', content: 'are you AI?' }];
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'escalate');
    assert.equal(result.reason, 'bot_check_repeat');
    assert.equal(sent.length, 0);
    assert.equal(escalations[0].reason, 'bot_check_repeat');
  });

  it('pauses and pops up when the fan is ready to upsell', async () => {
    const { deps, thread, sent, escalations } = baseDeps();
    thread.messages = [{ id: '4', role: 'user', content: 'how much to unlock?' }];
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.reason, 'ready_to_upsell');
    assert.equal(sent.length, 0);
    assert.equal(escalations[0].reason, 'ready_to_upsell');
  });

  it('sends a warmup reply, optional follow-up, notes, and marks read', async () => {
    const { deps, sent, notesSaved, thread } = baseDeps();
    deps.generateWarmupReply = async () => ({
      reply: 'im good',
      followUp: 'what are you up to?',
      notes: '🎂 Age: 29',
      readyToUpsell: false,
    });
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'sent');
    assert.deepEqual(sent, ['im good', 'what are you up to?']);
    assert.equal(thread.markedRead, true);
    assert.equal(notesSaved.length, 1);
  });

  it('aborts if a chatter replies during the delay', async () => {
    const { deps, thread, sent } = baseDeps();
    let loads = 0;
    deps.platformApi.loadThread = async () => {
      loads += 1;
      if (loads === 1) return thread;
      return {
        ...thread,
        messages: [
          ...thread.messages,
          { id: '9', role: 'assistant', content: 'human here' },
        ],
      };
    };
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.reason, 'human_replied');
    assert.equal(sent.length, 0);
  });
});
