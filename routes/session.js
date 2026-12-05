import express from "express";
import {
  API_CREATOR,
  RATE_LIMIT_MAX_FETCH,
  RATE_LIMIT_WINDOW_MS,
  getPublicUiConfig,
} from "../config.js";
import { fetchSessionByRawId, getSessionStats, isDbConnected } from "../db/sessionModel.js";
import { maskSessionIdForLog, parsePublicSessionId } from "../lib/id.js";
import { createRateLimiter } from "../lib/middleware.js";
import { log } from "../lib/logger.js";

const fetchRateLimit = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_FETCH,
  label: "session fetch",
});

function withCreator(payload) {
  return API_CREATOR ? { ...payload, creator: API_CREATOR } : payload;
}

/**
 * GET /getsession?id=<SESSION_ID>[&format=json]
 * Also optionally mounted at `SESSION_FETCH_ALIAS` if configured in `.env`.
 */
export function createSessionRouter() {
  const router = express.Router();

  router.get("/", fetchRateLimit, async (req, res) => {
    const publicId = String(req.query?.id || "").trim();
    if (!publicId) {
      return res.status(400).json(
        withCreator({
          status: false,
          message: "Session ID not provided. Pass ?id=<YOUR_SESSION_ID>.",
        }),
      );
    }

    const parsed = parsePublicSessionId(publicId);
    if (!parsed.valid || !parsed.rawId) {
      log.warn(`Rejected malformed/unauthorized session fetch (${maskSessionIdForLog(publicId)}) — 401`, "SESSION");
      return res.status(401).json(
        withCreator({
          status: false,
          message: "Unauthorized or malformed Session ID.",
        }),
      );
    }

    if (!isDbConnected()) {
      return res.status(503).json(
        withCreator({
          status: false,
          message: "Database temporarily unavailable. Please retry shortly.",
        }),
      );
    }

    try {
      const doc = await fetchSessionByRawId(parsed.rawId);
      if (!doc || !doc.creds) {
        log.info(`Session lookup miss (${maskSessionIdForLog(publicId)}) — 404 Not Found / Expired`, "SESSION");
        return res.status(404).json(
          withCreator({
            status: false,
            message: "Session not found or expired.",
          }),
        );
      }

      let credsOut = doc.creds;
      if (String(req.query?.format || "").toLowerCase() === "json" && typeof credsOut === "string") {
        try {
          credsOut = JSON.parse(credsOut);
        } catch {}
      }

      log.info(`Session fetched (${maskSessionIdForLog(publicId)}) — 200 OK (TTL refreshed)`, "SESSION");
      return res.status(200).json(
        withCreator({
          status: true,
          creds: credsOut,
        }),
      );
    } catch (err) {
      log.error(`Failed fetching session: ${err?.message || err}`, "SESSION");
      return res.status(500).json(
        withCreator({
          status: false,
          message: "An internal error occurred while fetching the session.",
        }),
      );
    }
  });

  return router;
}

/**
 * GET /api/stats — Accurate atomic Total Connected & real-time Active Sessions counts.
 */
export function createStatsRouter() {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    if (!isDbConnected()) {
      return res.status(503).json({ status: false, error: "Database unavailable." });
    }
    try {
      const stats = await getSessionStats();
      return res.status(200).json({ status: true, ...stats });
    } catch (err) {
      log.error(`Stats error: ${err?.message || err}`, "STATS");
      return res.status(500).json({ status: false, error: "Failed to load stats." });
    }
  });

  return router;
}

/**
 * GET /api/config — Public white-label branding metadata read from `.env`.
 */
export function createPublicConfigRouter() {
  const router = express.Router();
  router.get("/", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    return res.status(200).json({ status: true, ...getPublicUiConfig() });
  });
  return router;
}
