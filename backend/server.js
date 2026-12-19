const SERVER_BOOT_STARTED_AT = Date.now();
require("dotenv").config();

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const { connectDB, cancelDatabaseRetry, isDatabaseConnected } = require("./config/db");
const userRoutes = require("./routes/userRoutes");
const repositoryRoutes = require("./routes/repositoryRoutes");
const webhookRoutes = require("./routes/webhookRoutes");
const { getGitHubDiagnostics, verifyGitHubToken } = require("./services/githubService");
const { startBackgroundWorker, stopBackgroundWorker } = require("./services/backgroundJobService");
const { logTiming } = require("./utils/timing");

const app = express();
app.disable("x-powered-by");
const PORT = process.env.PORT || 5000;

app.use((request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader("Referrer-Policy", "no-referrer");
  const requestId = crypto.randomUUID();
  request.requestId = requestId;
  response.setHeader("X-Request-Id", requestId);
  const startedAt = Date.now();
  response.on("finish", () => {
    if (request.path.startsWith("/api/")) {
      logTiming("http-request", startedAt, {
        id: requestId,
        method: request.method,
        path: request.path,
        status: response.statusCode,
      });
    }
  });
  next();
});

function normalizeOrigin(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function getAllowedOrigins() {
  const configuredOrigins =
    process.env.CLIENT_ORIGIN || "http://localhost:5173,https://devdna-r9c6.onrender.com";

  return configuredOrigins
    .split(",")
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);
}

const allowedOrigins = getAllowedOrigins();

connectDB();
startBackgroundWorker();

verifyGitHubToken().then((result) => {
  if (!result.configured) console.warn("GITHUB_TOKEN is not configured; GitHub API limits will be low.");
  else if (!result.valid) console.error("GITHUB_TOKEN was rejected by GitHub. Requests will not fall back to unauthenticated mode.");
  else console.log("GitHub token verified.");
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      const normalizedRequestOrigin = normalizeOrigin(origin);

      if (allowedOrigins.includes(normalizedRequestOrigin)) {
        return callback(null, true);
      }

      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
  }),
);
app.use(
  express.json({
    verify(request, _response, buffer) {
      request.rawBody = buffer;
    },
  }),
);
app.use((error, request, response, next) => {
  if (error?.message?.startsWith("CORS blocked")) return response.status(403).json({ message: "Request origin is not allowed." });
  return next(error);
});

app.get("/", (request, response) => {
  response.json({
    message: "DevDNA backend is running",
  });
});

// Safe for Render, load balancers, and local troubleshooting. It intentionally
// exposes no environment values, credentials, cached payloads, or job details.
app.get("/health", (request, response) => {
  const databaseConnected = isDatabaseConnected();
  const databaseRequired = process.env.NODE_ENV === "production" || Boolean(process.env.MONGO_URI);
  const healthy = !databaseRequired || databaseConnected;
  return response.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    service: "devdna-backend",
    database: databaseConnected ? "connected" : databaseRequired ? "unavailable" : "not-configured",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// Operational values only: never return tokens, request URLs, or cached data.
app.get("/api/github/diagnostics", (request, response) => {
  if (process.env.NODE_ENV === "production") return response.status(404).end();
  return response.json(getGitHubDiagnostics());
});

app.use("/api/users", userRoutes);
app.use("/api/repos", repositoryRoutes);
app.use("/api/webhooks", webhookRoutes);

const server = app.listen(PORT, () => {
  logTiming("server-startup", SERVER_BOOT_STARTED_AT, { port: PORT });
  console.log(`Server running on http://localhost:${PORT}`);
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down gracefully...`);
  cancelDatabaseRetry();
  stopBackgroundWorker();
  server.closeIdleConnections?.();
  server.close(async () => {
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close();
      }
    } finally {
      process.exit(0);
    }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
