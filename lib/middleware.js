import { CORS_ORIGINS } from "../config.js";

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
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        status: false,
        error: `Too many ${label} requests. Please try again in ${retryAfterSec}s.`,
        retryAfterSec,
      });
    }

    list.push(now);
    hits.set(ip, list);
    return next();
  };
}
