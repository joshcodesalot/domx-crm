const USERNAME_VISIBLE_ROLES = new Set([
  'owner',
  'manager',
  'backend',
  'team_leader',
]);

const OPEN_BY_USERNAME_ROLES = new Set(['owner', 'manager']);

const SERVICE_CHAT_ROLES = new Set(['owner', 'manager', 'backend']);

function canViewFanUsername(user) {
  return USERNAME_VISIBLE_ROLES.has(user?.role);
}

function canOpenChatByUsername(user) {
  return OPEN_BY_USERNAME_ROLES.has(user?.role);
}

function canSeeTelegramServiceChats(user) {
  return SERVICE_CHAT_ROLES.has(user?.role);
}

function normalizedFanKind(kind) {
  if (kind === 'group' || kind === 'channel') return kind;
  return 'dm';
}

function fanKindLabel(kind) {
  if (kind === 'group') return 'Group';
  if (kind === 'channel') return 'Channel';
  return 'Fan';
}

function publicCountry(fan, kind) {
  if (kind !== 'dm') return {};
  const countryCode =
    typeof fan.countryCode === 'string' ? fan.countryCode.trim().toUpperCase() : '';
  const countryName = typeof fan.countryName === 'string' ? fan.countryName.trim() : '';
  if (!/^[A-Z]{2}$/.test(countryCode) || !countryName) return {};
  return { countryCode, countryName };
}

function redactFan(fan, user) {
  if (!fan || typeof fan !== 'object') return fan;
  const kind = normalizedFanKind(fan.kind);
  const avatarUrl = fan.avatarUrl || null;
  const displayName = fan.displayName || fanKindLabel(kind);
  const country = publicCountry(fan, kind);
  if (canViewFanUsername(user)) {
    return {
      telegramUserId: fan.telegramUserId,
      kind,
      displayName,
      nickname: fan.nickname || '',
      notes: fan.notes || '',
      username: fan.username || null,
      hasUsername: Boolean(fan.username),
      avatarUrl,
      ...country,
    };
  }
  return {
    telegramUserId: fan.telegramUserId,
    kind,
    displayName,
    nickname: fan.nickname || '',
    notes: fan.notes || '',
    hasUsername: Boolean(fan.username),
    avatarUrl,
    ...country,
  };
}

function redactMember(member, user) {
  if (!member || typeof member !== 'object') return member;
  const base = {
    telegramUserId: member.telegramUserId,
    displayName: member.displayName || 'Fan',
    hasUsername: Boolean(member.username),
    isBot: Boolean(member.isBot),
    isSelf: Boolean(member.isSelf),
    status: member.status || 'member',
    title: member.title || null,
    avatarUrl: member.avatarUrl || null,
  };
  if (canViewFanUsername(user)) {
    return { ...base, username: member.username || null };
  }
  return base;
}

function redactMessage(msg, user) {
  if (!msg || typeof msg !== 'object') return msg;
  if (canViewFanUsername(user)) return msg;
  const { senderUsername, ...rest } = msg;
  void senderUsername;
  return rest;
}

function redactDialog(dialog, user) {
  if (!dialog) return dialog;
  const {
    username,
    user: nestedUser,
    lastMessage,
    phone,
    phoneNumber,
    ...rest
  } = dialog;
  void username;
  void nestedUser;
  void phone;
  void phoneNumber;
  return {
    ...rest,
    lastMessage: lastMessage ? redactMessage(lastMessage, user) : lastMessage,
    fan: redactFan(
      {
        telegramUserId: dialog.peerId,
        kind: dialog.kind,
        displayName: dialog.displayName,
        nickname: dialog.nickname,
        notes: dialog.notes,
        username: dialog.username,
        avatarUrl: dialog.avatarUrl,
        countryCode: dialog.countryCode,
        countryName: dialog.countryName,
      },
      user
    ),
  };
}

module.exports = {
  canViewFanUsername,
  canOpenChatByUsername,
  canSeeTelegramServiceChats,
  redactFan,
  redactDialog,
  redactMessage,
  redactMember,
};
