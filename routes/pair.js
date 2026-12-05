import express from "express";
import { RATE_LIMIT_MAX_PAIR, RATE_LIMIT_WINDOW_MS } from "../config.js";
import { isDbConnected } from "../db/sessionModel.js";
import { sanitizePhoneNumber } from "../lib/id.js";
import { createRateLimiter, isSseRequest, sendSseError } from "../lib/middleware.js";
import { getPairingStatus, startPairingJob } from "../lib/pairing-engine.js";

const pairRateLimit = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_PAIR,
  label: "pairing",
});

function ensureDbReady(req, res) {
  if (!isDbConnected()) {
    const msg = "Database is temporarily unavailable. Please try again in a moment or reload the page.";
    if (isSseRequest(req)) {
      sendSseError(res, { message: msg, reason: "db_unavailable", statusCode: 503 });
    } else {
      res.status(503).json({ status: false, error: msg });
    }
    return false;
  }
  return true;
}

export function createApiPairRouter() {
  const router = express.Router();

  /**
   * GET /api/pair/qr
   * Server-Sent Events (SSE) stream for live QR pairing.
   */
  router.get("/qr", pairRateLimit, (req, res) => {
    if (!ensureDbReady(req, res)) return;

    let job;
    try {
      job = startPairingJob({ mode: "qr" });
    } catch (err) {
      if (isSseRequest(req)) {
        return sendSseError(res, {
          message: err.message,
          reason: err.reason || "server_busy",
          statusCode: err.statusCode || 503,
        });
      }
      return res.status(err.statusCode || 503).json({ status: false, error: err.message });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const sendEvent = (event, payload) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent("init", { token: job.token, expiresAt: job.expiresAt });

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) res.write(": keepalive\n\n");
    }, 15_000);

    const endStream = () => {
      clearInterval(keepAlive);
      if (!res.writableEnded) res.end();
    };

    job.events.on("qr", ({ dataUrl, rotation, expiresAt }) =>
      sendEvent("qr", { dataUrl, rotation, expiresAt }),
    );
    job.events.on("connecting", (p) => sendEvent("connecting", p));
    job.events.on("paired", (p) => {
      sendEvent("paired", p);
      endStream();
    });
    job.events.on("expired", (p) => {
      sendEvent("expired", p);
      endStream();
    });
    job.events.on("error", (p) => {
      sendEvent("error", p);
      endStream();
    });

    req.on("close", () => {
      clearInterval(keepAlive);
      if (!job.closed && !job.completing) {
        void job.cancel("Client disconnected before scanning QR.");
      }
    });
  });

  /**
   * POST /api/pair/code  (Body: { "number": "919876543210" })
   * Requests an 8-character WhatsApp pairing code and returns `{ status, code, token, expiresAt }`.
   */
  router.post("/code", pairRateLimit, async (req, res) => {
    if (!ensureDbReady(req, res)) return;

    const rawNum = req.body?.number ?? req.query?.number;
    const phone = sanitizePhoneNumber(rawNum);
    if (!phone) {
      return res.status(400).json({
        status: false,
        error: "Invalid phone number. Include country code and digits only (7–15 digits).",
      });
    }

    let job;
    try {
      job = startPairingJob({ mode: "pair", phoneNumber: phone });
    } catch (err) {
      return res.status(err.statusCode || 503).json({ status: false, error: err.message });
    }

    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      void job.cancel("Timed out waiting for WhatsApp pairing code.");
      if (!res.headersSent) {
        res.status(504).json({ status: false, error: "Timed out requesting pairing code. Please try again." });
      }
    }, 22_000);

    job.events.once("code", ({ code, expiresAt }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!res.headersSent) {
        res.status(200).json({
          status: true,
          code,
          token: job.token,
          expiresAt,
        });
      }
    });

    job.events.once("error", ({ message, statusCode }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!res.headersSent) {
        res.status(statusCode || 500).json({ status: false, error: message });
      }
    });
  });

  /**
   * GET /api/pair/status/:token
   * Polls real-time pairing status (`awaiting_pair` -> `connecting` -> `paired` | `failed` | `expired`).
   */
  router.get("/status/:token", (req, res) => {
    const info = getPairingStatus(String(req.params.token || "").trim());
    if (!info) {
      return res.status(404).json({ status: false, error: "Pairing session not found or expired." });
    }
    return res.status(200).json({ status: true, ...info });
  });

  return router;
}

/**
 * Legacy GET /qr-code route (returns raw PNG buffer).
 */
export function createLegacyQrRouter() {
  const router = express.Router();
  router.get("/", pairRateLimit, (req, res) => {
    if (!ensureDbReady(req, res)) return;

    let job;
    try {
      job = startPairingJob({ mode: "qr" });
    } catch (err) {
      return res.status(err.statusCode || 503).json({ status: false, error: err.message });
    }

    let responded = false;
    const timeout = setTimeout(() => {
      if (responded) return;
      responded = true;
      void job.cancel("Timed out generating QR PNG.");
      if (!res.headersSent) res.status(504).json({ status: false, error: "QR generation timed out." });
    }, 20_000);

    job.events.once("qr", ({ buffer }) => {
      if (responded) return;
      responded = true;
      clearTimeout(timeout);
      if (!res.headersSent) {
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-store");
        res.end(buffer);
      }
    });

    job.events.once("error", ({ message, statusCode }) => {
      if (responded) return;
      responded = true;
      clearTimeout(timeout);
      if (!res.headersSent) res.status(statusCode || 500).json({ status: false, error: message });
    });
  });
  return router;
}

/**
 * Legacy GET /code?number=... route.
 */
export function createLegacyCodeRouter() {
  const router = express.Router();
  router.get("/", pairRateLimit, (req, res) => {
    if (!ensureDbReady(req, res)) return;

    const phone = sanitizePhoneNumber(req.query?.number);
    if (!phone) {
      return res.status(400).json({ status: false, error: "Valid phone number is required." });
    }

    let job;
    try {
      job = startPairingJob({ mode: "pair", phoneNumber: phone });
    } catch (err) {
      return res.status(err.statusCode || 503).json({ status: false, error: err.message });
    }

    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      void job.cancel("Timed out requesting pairing code.");
      if (!res.headersSent) res.status(504).json({ status: false, error: "Timed out requesting code." });
    }, 22_000);

    job.events.once("code", ({ code, expiresAt }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!res.headersSent) res.status(200).json({ status: true, code, token: job.token, expiresAt });
    });

    job.events.once("error", ({ message, statusCode }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!res.headersSent) res.status(statusCode || 500).json({ status: false, error: message });
    });
  });
  return router;
}
