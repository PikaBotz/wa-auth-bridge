import "dotenv/config";

function parseCsvList(raw, fallback = []) {
  const list = String(raw || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  return list.length ? [...new Set(list)] : [...fallback];
}

function parseIntClamped(raw, fallback, min, max) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeRouteAlias(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  const cleaned = `/${val.replace(/^\/+|\/+$/g, "")}`;
  if (cleaned === "/" || cleaned === "/getsession") return "";
  return /^\/[A-Za-z0-9/_-]+$/.test(cleaned) ? cleaned : "";
}

function normalizeHttpUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.toString();
  } catch {}
  return "";
}

export const DEFAULT_UI_VERSION = "v1";
export const AVAILABLE_UI_VERSIONS = Object.freeze(["v1"]);

/**
 * Resolves `UI_VERSION` from environment variables against `AVAILABLE_UI_VERSIONS`.
 * Future UIs (e.g. `v2`, `v3`) can be registered by adding their directory under `public/v2/`
 * and appending `"v2"` to `AVAILABLE_UI_VERSIONS`.
 *
 * If an unavailable version is requested, returns `fellBack: true` with a clear terminal warning.
 */
export function resolveUiVersion(rawInput = process.env.UI_VERSION, available = AVAILABLE_UI_VERSIONS) {
  const raw = String(rawInput ?? "").trim();
  if (!raw) {
    return {
      active: DEFAULT_UI_VERSION,
      requested: null,
      fellBack: false,
      warning: null,
    };
  }

  const lower = raw.toLowerCase();
  const normalized = /^\d+$/.test(lower) ? `v${lower}` : lower;

  if (available.includes(normalized)) {
    return {
      active: normalized,
      requested: normalized,
      fellBack: false,
      warning: null,
    };
  }

  return {
    active: DEFAULT_UI_VERSION,
    requested: normalized,
    fellBack: true,
    warning: `UI version ${normalized} is not available right now; falling back to default UI (${DEFAULT_UI_VERSION}).`,
  };
}

export const UI_RESOLUTION = resolveUiVersion(process.env.UI_VERSION);
export const UI_VERSION = UI_RESOLUTION.active;

export const PORT = parseIntClamped(process.env.PORT, 8000, 1, 65535);
export const MONGODB_URL = String(process.env.MONGODB_URL || "").trim();
// Isolated MongoDB database container so session data stays separated from other cluster databases
const rawDbName = String(process.env.MONGODB_DB_NAME || "wa-auth-bridge").trim();
export const MONGODB_DB_NAME = /^[A-Za-z0-9_-]{1,63}$/.test(rawDbName) ? rawDbName : "wa-auth-bridge";

export const BRAND_NAME = String(process.env.BRAND_NAME || "WA Auth Bridge").trim();
export const BRAND_BADGE = String(process.env.BRAND_BADGE || "WhatsApp Session Server").trim();
export const BRAND_TAGLINE = String(
  process.env.BRAND_TAGLINE ||
    "Link your WhatsApp account via Pair Code or QR Scanner to generate a private Session ID.",
).trim();
export const FOOTER_TEXT = String(process.env.FOOTER_TEXT || "Powered by wa-auth-bridge").trim();
export const REPO_URL = normalizeHttpUrl(process.env.REPO_URL);
export const API_CREATOR = String(process.env.API_CREATOR || "").trim();
export const BROWSER_NAME = String(process.env.BROWSER_NAME || "Chrome").trim() || "Chrome";
export const LOG_MASK_SENSITIVE = String(process.env.LOG_MASK_SENSITIVE ?? "true").trim().toLowerCase() !== "false";

export const SESSION_NAME = String(process.env.SESSION_NAME || "_WA_AUTH_").trim() || "_WA_AUTH_";
export const ALLOWED_SESSION_NAMES = [
  ...new Set([
    SESSION_NAME,
    ...parseCsvList(process.env.ALLOWED_SESSION_NAMES, [SESSION_NAME]),
  ]),
];
export const SESSION_FETCH_ALIAS = normalizeRouteAlias(process.env.SESSION_FETCH_ALIAS);

export const SESSION_TTL_DAYS = parseIntClamped(process.env.SESSION_TTL_DAYS, 15, 1, 365);
export const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

export const CORS_ORIGINS = parseCsvList(process.env.CORS_ORIGINS, ["*"]);

export const MAX_ACTIVE_SOCKETS = parseIntClamped(process.env.MAX_ACTIVE_SOCKETS, 6, 1, 50);
export const PAIR_TIMEOUT_MS = parseIntClamped(process.env.PAIR_TIMEOUT_MS, 90_000, 30_000, 180_000);

export const RATE_LIMIT_WINDOW_MS = parseIntClamped(process.env.RATE_LIMIT_WINDOW_MS, 10 * 60_000, 10_000, 3_600_000);
export const RATE_LIMIT_MAX_PAIR = parseIntClamped(process.env.RATE_LIMIT_MAX_PAIR, 8, 1, 200);
export const RATE_LIMIT_MAX_FETCH = parseIntClamped(process.env.RATE_LIMIT_MAX_FETCH, 60, 5, 1000);

export function getPublicUiConfig() {
  return {
    uiVersion: UI_VERSION,
    brandName: BRAND_NAME,
    brandBadge: BRAND_BADGE,
    brandTagline: BRAND_TAGLINE,
    footerText: FOOTER_TEXT,
    repoUrl: REPO_URL || null,
    sessionTtlDays: SESSION_TTL_DAYS,
    pairTimeoutMs: PAIR_TIMEOUT_MS,
    browserName: BROWSER_NAME,
    sessionTag: SESSION_NAME,
  };
}
