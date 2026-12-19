// Structured stage timings for the refresh pipeline. Metadata only: owner,
// repo, branch, counts and durations — never tokens or source content.
function logTiming(stage, startedAt, meta = {}) {
  const ms = Math.max(0, Math.round(Date.now() - startedAt));
  const detail = Object.entries(meta)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  console.log(`[timing] stage=${stage} ms=${ms}${detail ? ` ${detail}` : ""}`);
  return ms;
}

module.exports = { logTiming };
