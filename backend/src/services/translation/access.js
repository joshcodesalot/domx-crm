function hasReviewAccess(user) {
  return Boolean(user?.permissions?.includes('translator.review'));
}

function hasManageAccess(user) {
  return Boolean(user?.permissions?.includes('translator.manage'));
}

function canReadTranslationEvent(user, event) {
  if (!user || !event) return false;
  if (hasReviewAccess(user)) return true;
  return Boolean(event.chatterId) && event.chatterId === user.id;
}

function canSubmitTranslationFeedback(user, event) {
  return canReadTranslationEvent(user, event);
}

module.exports = {
  hasReviewAccess,
  hasManageAccess,
  canReadTranslationEvent,
  canSubmitTranslationFeedback,
};
