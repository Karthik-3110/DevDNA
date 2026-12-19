// Keeps local development observable without printing cached payloads, source
// code, embeddings, prompts, tokens, or user chat messages.
function mongoWriteLog(collection, action, details = {}) {
  if (String(process.env.MONGO_WRITE_LOGGING || "true").toLowerCase() === "false") return;
  const labels = Object.entries(details)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key}=${String(value).slice(0, 120)}`)
    .join(" ");
  console.info(`[MongoDB] ${collection} ${action}${labels ? ` ${labels}` : ""}`);
}

module.exports = { mongoWriteLog };
