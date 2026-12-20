export type SendResult =
  | { status: 'confirmed'; providerMessageId: string }
  | { status: 'uncertain'; reason: string }
  | { status: 'unavailable'; reason: string }
  | { status: 'rejected'; reason: string };

export type SendInput = {
  platform: string;
  tenantId: string;
  creatorAccountId: string;
  fanId: string;
  conversationId: string;
  text: string;
  idempotencyKey: string;
};

export interface MessagingAdapter {
  readonly platformGroup: 'telegram' | 'other';
  sendText(input: SendInput): Promise<SendResult>;
}

export class TelegramMessagingAdapter implements MessagingAdapter {
  readonly platformGroup = 'telegram' as const;

  async sendText(): Promise<SendResult> {
    return {
      status: 'unavailable',
      reason: 'Telegram messaging adapter is not connected to a live DomX send. No delivery was made.',
    };
  }
}

export class OtherPlatformMessagingAdapter implements MessagingAdapter {
  readonly platformGroup = 'other' as const;

  constructor(private readonly platform: string) {}

  async sendText(): Promise<SendResult> {
    return {
      status: 'unavailable',
      reason: `${this.platform} messaging adapter is not connected to a live DomX send. No delivery was made.`,
    };
  }
}

export function createDefaultAdapter(platform: string): MessagingAdapter {
  if (platform.trim().toLowerCase() === 'telegram') return new TelegramMessagingAdapter();
  return new OtherPlatformMessagingAdapter(platform.trim().toLowerCase());
}
