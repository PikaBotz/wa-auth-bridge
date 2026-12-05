import dns from "node:dns";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

try {
  dns.setDefaultResultOrder?.("ipv4first");
} catch {}

import { BRAND_NAME, PORT, SESSION_FETCH_ALIAS } from "./config.js";
import { connectDatabase, isDbConnected } from "./db/sessionModel.js";
import { log } from "./lib/logger.js";
import { corsMiddleware, securityHeaders } from "./lib/middleware.js";
import {
  cleanTempDirectoryOnBoot,
  getEngineMetrics,
  shutdownAllPairingJobs,
} from "./lib/pairing-engine.js";
import {
  createApiPairRouter,
  createLegacyCodeRouter,
  createLegacyQrRouter,
} from "./routes/pair.js";
import {
  createPublicConfigRouter,
  createSessionRouter,
  createStatsRouter,
} from "./routes/session.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(securityHeaders);
app.use(corsMiddleware());
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));

// Health check for Koyeb / Render / Docker / Uptime monitors
app.get("/health", (_req, res) => {
  const dbReady = isDbConnected();
  const metrics = getEngineMetrics();
  res.status(dbReady ? 200 : 503).json({
    ok: dbReady,
    service: BRAND_NAME,
    dbConnected: dbReady,
    ...metrics,
    uptimeSec: Math.floor(process.uptime()),
  });
});

// Core REST & SSE APIs
app.use("/api/pair", createApiPairRouter());
app.use("/api/stats", createStatsRouter());
app.use("/api/config", createPublicConfigRouter());

// Session retrieval route (+ optional custom alias via SESSION_FETCH_ALIAS)
const sessionRouter = createSessionRouter();
app.use("/getsession", sessionRouter);
if (SESSION_FETCH_ALIAS) {
  app.use(SESSION_FETCH_ALIAS, sessionRouter);
}

// Backward-compatible legacy pairing endpoints
app.use("/qr-code", createLegacyQrRouter());
app.use("/code", createLegacyCodeRouter());

// Standalone white-labeled Web UI pages
app.get("/", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
app.get("/qr", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "qr.html")));
app.get("/pair", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "pair.html")));

// 404 fallback
app.use((req, res) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/getsession")) {
    return res.status(404).json({ status: false, error: "Endpoint not found." });
  }
  return res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

// Express error handler
app.use((err, _req, res, _next) => {
  log.error(err?.message || String(err), "HTTP");
  if (!res.headersSent) {
    res.status(err?.statusCode || 500).json({ status: false, error: "Internal server error." });
  }
});

let server = null;

async function boot() {
  await cleanTempDirectoryOnBoot();

  server = app.listen(PORT, "0.0.0.0", () => {
    log.info(
      `${BRAND_NAME} listening on http://0.0.0.0:${PORT}${SESSION_FETCH_ALIAS ? ` (session alias: ${SESSION_FETCH_ALIAS})` : ""}`,
      "HTTP",
    );
  });

  try {
    await connectDatabase();
  } catch (err) {
    log.error(`Startup MongoDB connection failed: ${err?.message || err}`, "DB");
  }
}

const shutdown = async (signal) => {
  log.info(`${signal} received — shutting down cleanly...`, "BOOT");
  await shutdownAllPairingJobs();
  if (server) {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref?.();
  } else {
    process.exit(0);
  }
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  log.error(`Unhandled rejection: ${reason?.message || reason}`, "PROC");
});

void boot();

export default app;
