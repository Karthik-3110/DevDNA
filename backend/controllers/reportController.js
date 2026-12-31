const { Worker } = require("node:worker_threads");
const { handle, fail } = require("../services/access");
let busy = false;
module.exports = handle(async (req, res) => {
  if (busy) throw fail(429, "REPORT_BUSY", "A report is being prepared. Please retry shortly.");
  const { kind, data } = req.body || {};
  if (!["analysis", "architecture"].includes(kind) || !data || typeof data !== "object")
    throw fail(400, "INVALID_REPORT", "Invalid report data.");
  const { owner, repo } = req.params;
  const worker = new Worker(require.resolve("../utils/reportWorker.mjs"), {
    workerData: { kind, data, owner, repo },
    resourceLimits: { maxOldGenerationSizeMb: 96 },
  });
  busy = true;
  const timeout = setTimeout(() => worker.terminate(), 20000);
  let bytes;
  try {
    bytes = await new Promise((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Worker stopped")));
    });
  } catch {
    throw fail(422, "REPORT_FAILED", "Could not prepare this report. Try a smaller selection.");
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
    busy = false;
  }
  res.attachment(repo + "-" + kind + ".pdf").send(Buffer.from(bytes));
});
