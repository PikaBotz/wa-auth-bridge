import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

try {
  dns.setDefaultResultOrder?.("ipv4first");
} catch {}

import {
  BRAND_NAME,
  DEFAULT_UI_VERSION,
  PORT,
  SESSION_FETCH_ALIAS,
  UI_RESOLUTION,
  UI_VERSION,
  getPublicUiConfig,
} from "./config.js";
import { connectDatabase, isDbConnected } from "./db/sessionModel.js";
import { renderPrivacyHtml, renderUiHtml } from "./lib/html.js";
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

const candidateUiDir = path.join(PUBLIC_DIR, UI_VERSION);
const activeUiDir = fs.existsSync(path.join(candidateUiDir, "index.html"))
  ? candidateUiDir
  : path.join(PUBLIC_DIR, DEFAULT_UI_VERSION);

// Pre-render the active UI HTML once at boot with `.env` branding so first paint never flickers
const publicUiConfig = getPublicUiConfig();
const rawIndexTemplate = fs.readFileSync(path.join(activeUiDir, "index.html"), "utf8");
const renderedIndexHtml = renderUiHtml(rawIndexTemplate, publicUiConfig);
const privacyFilePath = path.join(activeUiDir, "privacy.html");
const renderedPrivacyHtml = fs.existsSync(privacyFilePath)
  ? renderPrivacyHtml(fs.readFileSync(privacyFilePath, "utf8"), publicUiConfig)
  : null;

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
    uiVersion: UI_VERSION,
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

// Versioned Single-Page Web UI (`/`, `/pair`, and `/qr` auto-open the matching mode)
const serveSpa = (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.status(200).send(renderedIndexHtml);
};
app.get("/", serveSpa);
app.get("/pair", serveSpa);
app.get("/qr", serveSpa);

// Privacy Policy, Data Lifecycle & Usage Transparency page
const servePrivacy = (_req, res) => {
  if (!renderedPrivacyHtml) {
    return res.status(404).sendFile(path.join(activeUiDir, "404.html"));
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  return res.status(200).send(renderedPrivacyHtml);
};
app.get("/privacy", servePrivacy);
app.get("/privacy-policy", servePrivacy);

// 404 fallback
app.use((req, res) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/getsession")) {
    return res.status(404).json({ status: false, error: "Endpoint not found." });
  }
  return res.status(404).sendFile(path.join(activeUiDir, "404.html"));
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
  if (UI_RESOLUTION.fellBack && UI_RESOLUTION.warning) {
    log.warn(UI_RESOLUTION.warning, "UI");
  }

  await cleanTempDirectoryOnBoot();

  server = app.listen(PORT, "0.0.0.0", () => {
    log.info(
      `${BRAND_NAME} listening on http://0.0.0.0:${PORT} (UI: ${UI_VERSION}${SESSION_FETCH_ALIAS ? `, session alias: ${SESSION_FETCH_ALIAS}` : ""})`,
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
