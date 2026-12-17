const mongoose = require("mongoose");
const { logTiming } = require("../utils/timing");

// The MongoDB driver heartbeats every topology server (each Atlas replica
// set member) on this interval even when the application issues no queries,
// and that traffic counts toward Render service-initiated bandwidth. The
// driver default is 10s; 60s cuts that idle traffic ~6x. The trade-off is
// slower detection of a dead server (~1 min), which this app's background
// retries absorb. Override with MONGO_HEARTBEAT_FREQUENCY_MS (e.g. 10000 to
// restore the driver default).
const DEFAULT_HEARTBEAT_FREQUENCY_MS = 60_000;
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000];
let retryTimer = null;

function mongoConnectOptions(env = process.env) {
  const value = Number(env.MONGO_HEARTBEAT_FREQUENCY_MS);
  return {
    heartbeatFrequencyMS:
      Number.isFinite(value) && value > 0 ? value : DEFAULT_HEARTBEAT_FREQUENCY_MS,
  };
}

function cancelDatabaseRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

async function connectDB(attempt = 0) {
  if (!process.env.MONGO_URI) {
    return;
  }

  cancelDatabaseRetry();

  try {
    const startedAt = Date.now();
    await mongoose.connect(process.env.MONGO_URI, mongoConnectOptions());
    logTiming("mongodb-connect", startedAt, { attempt });
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    if (attempt < RETRY_DELAYS_MS.length) {
      const delayMs = RETRY_DELAYS_MS[attempt];
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connectDB(attempt + 1);
      }, delayMs);
      retryTimer.unref();
    }
  }
}

function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

module.exports = {
  connectDB,
  cancelDatabaseRetry,
  isDatabaseConnected,
  mongoConnectOptions,
  DEFAULT_HEARTBEAT_FREQUENCY_MS,
};
