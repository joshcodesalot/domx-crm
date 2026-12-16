/** Dashboard key for a Telegram message. Ids restart in every chat, so the chat is part of the key. */
export function telegramDashboardMessageId(chatId: string, messageId: string): string {
  return `telegram:${chatId}:${messageId}`;
}

/** Older rows stored only the message id. Still valid when that row's chat has not been overwritten. */
export function telegramDashboardMessageIdLegacy(messageId: string): string {
  return `telegram:${messageId}`;
}
