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
    horniness: null,
    readiness: null,
  };
  const scores = [];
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
        aiInfoSheet: 'Soft voice. Online sessions only.',
      }),
      upsertConversation: async () => conversation,
      getConversation: async () => conversation,
      updateScores: async (_id, next) => {
        scores.push(next);
        if (next.horniness != null) conversation.horniness = next.horniness;
        if (next.readiness != null) conversation.readiness = next.readiness;
        return conversation;
      },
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
      needsHumanHandoff: false,
      handoffReason: '',
      horniness: 2,
      readiness: 1,
    }),
    mergeFanNotes: (existing, incoming) => `${existing}\n${incoming}`.trim(),
    getUserIdsWithCreatorAccess: async () => ['user-1'],
    emitToUsers: () => undefined,
    sleep: async () => undefined,
    random: () => 0,
    now: () => Date.now(),
    ...overrides,
  };

  return { deps, sent, notesSaved, escalations, conversation, thread, scores };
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

  it('answers a bot check honestly, then pauses for a chatter', async () => {
    const { deps, sent, thread, escalations } = baseDeps();
    thread.messages = [{ id: '2', role: 'user', content: 'are you a bot?' }];
    deps.generateWarmupReply = async (payload) => {
      assert.equal(payload.infoSheet, 'Soft voice. Online sessions only.');
      return {
        reply: 'this chat is partly assisted. someone from the team can take over if you want.',
        followUp: '',
        notes: '',
        readyToUpsell: false,
        needsHumanHandoff: true,
        handoffReason: 'authenticity_question',
        horniness: 1,
        readiness: 1,
      };
    };
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'escalate');
    assert.equal(result.reason, 'authenticity_question');
    assert.equal(sent.length, 1);
    assert.match(sent[0], /partly assisted/);
    assert.equal(thread.markedRead, true);
    assert.equal(escalations[0].reason, 'authenticity_question');
  });

  it('pauses on a model handoff even when the reply is empty', async () => {
    const { deps, thread, sent, escalations } = baseDeps();
    thread.messages = [{ id: '3', role: 'user', content: 'how does a session work?' }];
    deps.generateWarmupReply = async () => ({
      reply: '',
      followUp: '',
      notes: '',
      readyToUpsell: false,
      needsHumanHandoff: true,
      handoffReason: 'session_inquiry',
      horniness: 3,
      readiness: 5,
    });
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'escalate');
    assert.equal(result.reason, 'session_inquiry');
    assert.equal(sent.length, 0);
    assert.equal(escalations[0].reason, 'session_inquiry');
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
    const { deps, sent, notesSaved, thread, scores, conversation } = baseDeps();
    deps.generateWarmupReply = async () => ({
      reply: 'im good',
      followUp: 'what are you up to?',
      notes: '🎂 Age: 29',
      readyToUpsell: false,
      needsHumanHandoff: false,
      horniness: 8,
      readiness: 7,
    });
    const result = await processTurn(
      { creatorId: 'creator-1', platform: 'telegram', chatId: 'fan-1' },
      deps
    );
    assert.equal(result.action, 'sent');
    assert.deepEqual(sent, ['im good', 'what are you up to?']);
    assert.equal(thread.markedRead, true);
    assert.equal(notesSaved.length, 1);
    assert.deepEqual(scores[0], { horniness: 8, readiness: 7 });
    assert.equal(conversation.paused, false);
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
