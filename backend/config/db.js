const mongoose = require("mongoose");

// The MongoDB driver heartbeats every topology server (each Atlas replica
// set member) on this interval even when the application issues no queries,
// and that traffic counts toward Render service-initiated bandwidth. The
// driver default is 10s; 60s cuts that idle traffic ~6x. The trade-off is
// slower detection of a dead server (~1 min), which this app's background
// retries absorb. Override with MONGO_HEARTBEAT_FREQUENCY_MS (e.g. 10000 to
// restore the driver default).
const DEFAULT_HEARTBEAT_FREQUENCY_MS = 60_000;

function mongoConnectOptions(env = process.env) {
  const value = Number(env.MONGO_HEARTBEAT_FREQUENCY_MS);
  return {
    heartbeatFrequencyMS:
      Number.isFinite(value) && value > 0 ? value : DEFAULT_HEARTBEAT_FREQUENCY_MS,
  };
}

async function connectDB() {
  if (!process.env.MONGO_URI) {
    return;
  }

  try {
    await mongoose.connect(process.env.MONGO_URI, mongoConnectOptions());
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
  }
}

function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

module.exports = {
  connectDB,
  isDatabaseConnected,
  mongoConnectOptions,
  DEFAULT_HEARTBEAT_FREQUENCY_MS,
};
