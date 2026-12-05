import { CORS_ORIGINS } from "../config.js";
import { log } from "./logger.js";

/**
 * Detects whether the incoming request expects a Server-Sent Events (SSE) stream.
 */
export function isSseRequest(req) {
  return String(req?.headers?.accept || "").toLowerCase().includes("text/event-stream");
}

/**
 * Sends a single structured SSE `error` event and closes the stream so browser
 * `EventSource` clients always receive the exact human-readable error reason
 * instead of an opaque blank `error` event.
 */
export function sendSseError(res, { message, reason = "error", statusCode = 500, retryAfterSec = null } = {}) {
  if (res.writableEnded) return;
  if (!res.headersSent) {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
  }
  const payload = {
    message: message || "Unable to establish QR stream. Please try again.",
    reason,
    statusCode,
    ...(retryAfterSec ? { retryAfterSec } : {}),
  };
  res.write(`event: error\ndata: ${JSON.stringify(payload)}\n\n`);
  res.end();
}

/**
 * Adds baseline HTTP security headers without extra npm dependencies.
 */
export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}

/**
 * Configurable CORS middleware for integrating external frontends or dashboards.
 */
export function corsMiddleware(allowedOrigins = CORS_ORIGINS) {
  const allowAll = allowedOrigins.includes("*");
  const allowedSet = new Set(allowedOrigins.map((o) => o.replace(/\/$/, "").toLowerCase()));

  return (req, res, next) => {
    const origin = String(req.headers.origin || "").replace(/\/$/, "");
    if (origin) {
      if (allowAll) {
        res.setHeader("Access-Control-Allow-Origin", "*");
      } else if (allowedSet.has(origin.toLowerCase())) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    }

    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  };
}

/**
 * Bounded in-memory sliding-window IP rate limiter.
 * Supports both JSON REST endpoints and SSE (`EventSource`) streams.
 */
export function createRateLimiter({ windowMs, max, label = "API" }) {
  const hits = new Map(); // ip -> number[]
  const MAX_TRACKED_IPS = 2000;

  const sweep = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(ip);
      else hits.set(ip, fresh);
    }
  }, Math.min(60_000, windowMs));
  sweep.unref?.();

  return (req, res, next) => {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const ip = forwarded || req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - windowMs;

    let list = hits.get(ip);
    if (!list) {
      if (hits.size >= MAX_TRACKED_IPS) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      list = [];
    } else {
      list = list.filter((t) => t > cutoff);
    }

    if (list.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
      const msg = `Rate limit reached (${max} ${label} requests). Please wait ${retryAfterSec}s before trying again.`;
      log.warn(`Rate-limited client on ${label} (retry in ${retryAfterSec}s)`, "RATE");
      res.setHeader("Retry-After", String(retryAfterSec));
      if (isSseRequest(req)) {
        return sendSseError(res, {
          message: msg,
          reason: "rate_limited",
          statusCode: 429,
          retryAfterSec,
        });
      }
      return res.status(429).json({
        status: false,
        error: msg,
        retryAfterSec,
      });
    }

    list.push(now);
    hits.set(ip, list);
    return next();
  };
}
