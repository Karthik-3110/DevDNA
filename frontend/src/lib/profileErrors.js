export function getProfileErrorMessage(error, fallbackMessage) {
  const payload = error.response?.data;
  if (payload?.rateLimited) {
    const retryAt = payload.retryAt ? new Date(payload.retryAt) : null;
    const retryText = retryAt && !Number.isNaN(retryAt.getTime()) ? ` Retry available at ${retryAt.toLocaleTimeString()}.` : "";
    return `GitHub API temporarily rate limited.${retryText}${payload.retryAt ? ` [[retryAt:${payload.retryAt}]]` : ""}`;
  }
  return error.response?.status === 404
    ? "User not found"
    : payload?.message || error.message || fallbackMessage;
}
