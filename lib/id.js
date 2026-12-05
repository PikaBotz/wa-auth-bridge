import crypto from "node:crypto";
import { ALLOWED_SESSION_NAMES, SESSION_NAME } from "../config.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Generates a cryptographically strong alphanumeric ID using `crypto.randomBytes`.
 * Uses rejection sampling to eliminate modulo bias.
 */
export function makeId(length = 20) {
  const targetLen = Math.max(4, Math.min(64, Number(length) || 20));
  const maxValid = Math.floor(256 / ALPHABET.length) * ALPHABET.length;
  let out = "";
  while (out.length < targetLen) {
    const bytes = crypto.randomBytes(targetLen * 2);
    for (let i = 0; i < bytes.length && out.length < targetLen; i++) {
      if (bytes[i] < maxValid) {
        out += ALPHABET[bytes[i] % ALPHABET.length];
      }
    }
  }
  return out;
}

/**
 * Embeds `tag` (default `SESSION_NAME`, e.g. `_WA_AUTH_`) at a random interior offset
 * inside the raw 20-char session ID so bots can validate the session format.
 */
export function buildPublicSessionId(rawId, tag = SESSION_NAME) {
  const clean = String(rawId || "").trim();
  if (clean.length <= 4) return `${tag}${clean}`;
  const minIdx = 2;
  const maxIdx = clean.length - 2;
  const idx = crypto.randomInt(minIdx, maxIdx + 1);
  return `${clean.slice(0, idx)}${tag}${clean.slice(idx)}`;
}

/**
 * Validates a public Session ID against allowed tags (`ALLOWED_SESSION_NAMES`)
 * and extracts the underlying raw MongoDB `SessionID`.
 *
 * @returns {{ valid: boolean, rawId: string | null, matchedTag: string | null }}
 */
export function parsePublicSessionId(publicId, allowedTags = ALLOWED_SESSION_NAMES) {
  const input = String(publicId || "").trim();
  if (!input || input.length > 128) {
    return { valid: false, rawId: null, matchedTag: null };
  }

  // Match longest tags first so more specific prefixes take precedence
  const sorted = [...allowedTags].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const tag of sorted) {
    const pos = input.indexOf(tag);
    if (pos !== -1) {
      const rawId = `${input.slice(0, pos)}${input.slice(pos + tag.length)}`.trim();
      if (/^[A-Za-z0-9_-]{8,64}$/.test(rawId)) {
        return { valid: true, rawId, matchedTag: tag };
      }
      return { valid: false, rawId: null, matchedTag: tag };
    }
  }

  return { valid: false, rawId: null, matchedTag: null };
}

/**
 * Strips non-digits and validates an international WhatsApp phone number (7–15 digits).
 */
export function sanitizePhoneNumber(input) {
  const digits = String(input || "").replace(/[^0-9]/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

/**
 * Formats integer counters cleanly (e.g. `1250` -> `1,250`).
 */
export function formatCount(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n < 0) return "0";
  return Math.floor(n).toLocaleString("en-US");
}
