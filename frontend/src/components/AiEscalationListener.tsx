import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConfirm } from '@/context/ConfirmDialogContext';
import { useStaffSync } from '@/context/StaffSyncContext';
import {
  listOpenAiWarmupEscalations,
  resolveAiWarmupEscalation,
  type AiWarmupEscalation,
} from '@/lib/api';
import type { StaffSyncEvent } from '@/types/electron';

function chatPath(event: {
  platform?: string | null;
  creatorId?: string | null;
  chatId?: string | null;
  fanId?: string | null;
}): string {
  const creatorId = event.creatorId || '';
  const chatId = event.chatId || '';
  const fanId = event.fanId || '';
  if (event.platform === 'telegram') {
    return `/chatter/telegram?creatorId=${encodeURIComponent(creatorId)}&peerId=${encodeURIComponent(chatId)}`;
  }
  if (event.platform === '4based') {
    return `/chatter/4based?creatorId=${encodeURIComponent(creatorId)}&chatId=${encodeURIComponent(chatId)}`;
  }
  if (event.platform === 'fansly') {
    const params = new URLSearchParams({ creatorId, groupId: chatId });
    if (fanId) params.set('fanAccountId', fanId);
    return `/chatter/fansly?${params.toString()}`;
  }
  return `/chatter?creatorId=${encodeURIComponent(creatorId)}&chatId=${encodeURIComponent(chatId)}`;
}

function popupCopy(event: {
  reason?: string | null;
  creatorName?: string | null;
  fanLabel?: string | null;
  fanMessage?: string | null;
}): { title: string; message: string } {
  const creator = event.creatorName || 'Creator';
  const fan = event.fanLabel || 'Fan';
  const snippet = (event.fanMessage || '').trim();
  if (event.reason === 'ready_to_upsell') {
    return {
      title: 'Fan ready for upselling',
      message: `${fan} on ${creator} looks ready to buy. AI paused this chat so you can take over and sell.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'bot_check_repeat' || event.reason === 'authenticity_question') {
    return {
      title: 'Fan asked if this is AI',
      message: `${fan} on ${creator} asked whether this is a bot or AI. Please take over.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'session_inquiry') {
    return {
      title: 'Fan asked about a session',
      message: `${fan} on ${creator} asked how a session works. AI paused this chat for you.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'task_request') {
    return {
      title: 'Fan asked for a task',
      message: `${fan} on ${creator} asked for an assignment or task. Please take over.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'offer_inquiry') {
    return {
      title: 'Fan asked what is offered',
      message: `${fan} on ${creator} asked about offerings or availability. Please take over.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'safety_or_verification') {
    return {
      title: 'Safety or age check needed',
      message: `${fan} on ${creator} needs a human review for safety or verification.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'privacy_request') {
    return {
      title: 'Fan asked about stored info',
      message: `${fan} on ${creator} asked to delete or correct stored information.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  if (event.reason === 'commercial_request') {
    return {
      title: 'Fan ready for upselling',
      message: `${fan} on ${creator} made a commercial request. AI paused this chat so you can take over.${
        snippet ? `\n\n"${snippet}"` : ''
      }`,
    };
  }
  return {
    title: 'AI needs a chatter',
    message: `${fan} on ${creator} needs a human reply.${
      snippet ? `\n\n"${snippet}"` : ''
    }`,
  };
}

function fromEscalation(row: AiWarmupEscalation) {
  return {
    escalationId: row.id,
    creatorId: row.creatorId,
    creatorName: row.creatorName,
    platform: row.platform,
    chatId: row.chatId,
    fanId: row.fanId,
    fanLabel: row.fanLabel,
    reason: row.reason,
    fanMessage: row.fanMessage,
  };
}

export default function AiEscalationListener() {
  const { onSyncEvent } = useStaffSync();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const seenRef = useRef(new Set<string>());
  const queueRef = useRef<Array<ReturnType<typeof fromEscalation>>>([]);
  const showingRef = useRef(false);

  useEffect(() => {
    async function showNext() {
      if (showingRef.current) return;
      const next = queueRef.current.shift();
      if (!next) return;
      showingRef.current = true;
      const copy = popupCopy(next);
      const openChat = await confirm({
        title: copy.title,
        message: copy.message,
        confirmLabel: 'Open chat',
        cancelLabel: 'Dismiss',
        variant: 'default',
      });
      if (next.escalationId) {
        try {
          await resolveAiWarmupEscalation(next.escalationId);
        } catch {
          // Keep the popup flow moving even if resolve fails.
        }
      }
      if (openChat) {
        navigate(chatPath(next));
      }
      showingRef.current = false;
      void showNext();
    }

    function enqueue(event: ReturnType<typeof fromEscalation>) {
      const key = event.escalationId || `${event.creatorId}:${event.chatId}:${event.reason}`;
      if (seenRef.current.has(key)) return;
      seenRef.current.add(key);
      queueRef.current.push(event);
      void showNext();
    }

    void listOpenAiWarmupEscalations()
      .then((result) => {
        for (const row of result.escalations || []) {
          enqueue(fromEscalation(row));
        }
      })
      .catch(() => undefined);

    return onSyncEvent((event: StaffSyncEvent) => {
      if (event.type !== 'ai:escalation') return;
      enqueue({
        escalationId: event.escalationId,
        creatorId: event.creatorId,
        creatorName: event.creatorName || '',
        platform: event.platform,
        chatId: event.chatId,
        fanId: event.fanId || '',
        fanLabel: event.fanLabel || '',
        reason: event.reason,
        fanMessage: event.fanMessage || '',
      });
    });
  }, [confirm, navigate, onSyncEvent]);

  return null;
}
