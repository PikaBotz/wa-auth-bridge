import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import pino from "pino";
import QRCode from "qrcode";
import makeWASocketExport, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";

import {
  BRAND_NAME,
  BROWSER_NAME,
  MAX_ACTIVE_SOCKETS,
  PAIR_TIMEOUT_MS,
  SESSION_TTL_DAYS,
} from "../config.js";
import { savePairedSession } from "../db/sessionModel.js";
import { buildPublicSessionId, formatCount, makeId } from "./id.js";
import { log } from "./logger.js";

// Compatible with both native ESM default export (Baileys v7) and CJS interop (v6)
const createWASocket =
  typeof makeWASocketExport === "function"
    ? makeWASocketExport
    : makeWASocketExport?.default || makeWASocketExport?.makeWASocket;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TEMP_ROOT = path.resolve(__dirname, "..", "temp");

const STATUS_TTL_MS = 3 * 60_000;
const MAX_STATUS_CACHE = 200;
const MAX_RECONNECTS = 2;

const activeJobs = new Map(); // jobToken -> job
const completedStatuses = new Map(); // jobToken -> { expiresAt, payload }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function normalizeDeviceJid(jid) {
  if (!jid) return "";
  return String(jid).replace(/:\d+@/, "@");
}

/**
 * Builds the TWO clean, ad-free WhatsApp messages sent after pairing succeeds:
 *  1) Main session message: ONLY the raw Session ID (1-tap copy on WhatsApp).
 *  2) Follow-up info message: plain formatted text quoting Message 1 with accurate stats
 *     (zero images, zero link/ad preview cards, zero newsletter forwarding).
 */
export function buildPostPairMessages(sessionId, stats, { brandName = BRAND_NAME, ttlDays = SESSION_TTL_DAYS } = {}) {
  const totalStr = formatCount(stats?.totalPaired ?? 1);
  const liveStr = formatCount(stats?.liveSessions ?? 1);

  const message1 = String(sessionId);
  const message2 = [
    `*✅ ${brandName} Session Connected!*`,
    "",
    "• *Keep this private:* Never share your Session ID with anyone.",
    "• *How to use:* Paste the Session ID above into `SESSION_ID` in your `.env` or host Environment Variables.",
    `• *Auto-expiry:* Unused sessions expire after *${ttlDays} days* of inactivity.`,
    "",
    `> *Total Connected :* ${totalStr}`,
    `> *Active Sessions :* ${liveStr}`,
  ].join("\n");

  return { message1, message2 };
}

export function getEngineMetrics() {
  return {
    activeSockets: activeJobs.size,
    maxSockets: MAX_ACTIVE_SOCKETS,
  };
}

export function getPairingStatus(jobToken) {
  const live = activeJobs.get(jobToken);
  if (live) {
    return {
      status: live.state,
      mode: live.mode,
      code: live.pairingCode || null,
      sessionId: live.publicSessionId || null,
      stats: live.stats || null,
      error: live.error || null,
      expiresAt: live.expiresAt,
    };
  }
  const cached = completedStatuses.get(jobToken);
  if (cached && Date.now() <= cached.expiresAt) {
    return cached.payload;
  }
  if (cached) completedStatuses.delete(jobToken);
  return null;
}

function rememberCompletedStatus(jobToken, payload) {
  const now = Date.now();
  for (const [k, v] of completedStatuses.entries()) {
    if (now > v.expiresAt) completedStatuses.delete(k);
  }
  while (completedStatuses.size >= MAX_STATUS_CACHE) {
    const first = completedStatuses.keys().next().value;
    if (first === undefined) break;
    completedStatuses.delete(first);
  }
  completedStatuses.set(jobToken, { expiresAt: now + STATUS_TTL_MS, payload });
}

async function safeRemoveDir(dirPath) {
  try {
    if (dirPath && fs.existsSync(dirPath)) {
      await fs.promises.rm(dirPath, { recursive: true, force: true });
    }
  } catch (err) {
    log.warn(`Temp cleanup failed for ${path.basename(dirPath)}: ${err?.message || err}`, "PAIR");
  }
}

/**
 * Cleans up leftover `./temp/*` folders on server boot so unexpected crashes
 * never leave stale credential files on disk.
 */
export async function cleanTempDirectoryOnBoot() {
  try {
    await fs.promises.mkdir(TEMP_ROOT, { recursive: true });
    const entries = await fs.promises.readdir(TEMP_ROOT);
    await Promise.all(entries.map((entry) => safeRemoveDir(path.join(TEMP_ROOT, entry))));
    if (entries.length > 0) {
      log.info(`Cleaned ${entries.length} leftover temp folder(s) on boot.`, "BOOT");
    }
  } catch (err) {
    log.warn(`Boot temp sweep failed: ${err?.message || err}`, "BOOT");
  }
}

async function resolveWaVersion() {
  try {
    const res = await Promise.race([
      fetchLatestBaileysVersion(),
      sleep(6_000).then(() => {
        throw new Error("WA version lookup timed out");
      }),
    ]);
    if (Array.isArray(res?.version)) return res.version;
  } catch {}
  return undefined;
}

/**
 * Starts a bounded, leak-proof WhatsApp pairing job (`mode: "qr" | "pair"`).
 *
 * Events emitted on `job.events`:
 *  - `qr`         -> `{ dataUrl, buffer, expiresAt }`
 *  - `code`       -> `{ code, expiresAt }`
 *  - `connecting` -> `{ message }`
 *  - `paired`     -> `{ sessionId, stats }`
 *  - `error`      -> `{ message, statusCode }`
 *  - `expired`    -> `{ message }`
 */
export function startPairingJob({ mode = "qr", phoneNumber = null } = {}) {
  if (typeof createWASocket !== "function") {
    const err = new Error("Baileys makeWASocket export could not be resolved.");
    err.statusCode = 500;
    throw err;
  }

  if (activeJobs.size >= MAX_ACTIVE_SOCKETS) {
    const err = new Error(
      `Server busy (${activeJobs.size}/${MAX_ACTIVE_SOCKETS} active pairings). Please try again in a few seconds.`,
    );
    err.statusCode = 503;
    throw err;
  }

  const jobToken = makeId(16);
  const rawSessionId = makeId(20);
  const tempDir = path.join(TEMP_ROOT, rawSessionId);
  const events = new EventEmitter();

  const job = {
    token: jobToken,
    rawSessionId,
    mode,
    phoneNumber,
    tempDir,
    events,
    state: "starting",
    pairingCode: null,
    publicSessionId: null,
    stats: null,
    error: null,
    expiresAt: Date.now() + PAIR_TIMEOUT_MS,
    sock: null,
    timer: null,
    closed: false,
    completing: false,
    reconnects: 0,
    codeRequested: false,
    cancel: null,
  };

  const finalize = async (finalState, extra = {}) => {
    if (job.closed) return;
    job.closed = true;
    job.state = finalState;
    if (extra.sessionId) job.publicSessionId = extra.sessionId;
    if (extra.stats) job.stats = extra.stats;
    if (extra.error) job.error = extra.error;

    if (job.timer) {
      clearTimeout(job.timer);
      job.timer = null;
    }

    try {
      job.sock?.ev?.removeAllListeners?.();
    } catch {}
    try {
      job.sock?.end?.(undefined);
    } catch {}
    try {
      job.sock?.ws?.close?.();
    } catch {}
    job.sock = null;

    activeJobs.delete(jobToken);
    rememberCompletedStatus(jobToken, {
      status: job.state,
      mode: job.mode,
      code: job.pairingCode,
      sessionId: job.publicSessionId,
      stats: job.stats,
      error: job.error,
      expiresAt: job.expiresAt,
    });

    await safeRemoveDir(tempDir);
  };

  job.cancel = async (reason = "Pairing cancelled.") => {
    if (job.closed) return;
    events.emit("expired", { message: reason });
    await finalize("cancelled", { error: reason });
  };

  activeJobs.set(jobToken, job);

  // Hard timeout guarantees no zombie Baileys sockets can ever outlive PAIR_TIMEOUT_MS
  job.timer = setTimeout(() => {
    if (job.closed || job.completing) return;
    const msg = "Pairing session expired. Please generate a new QR / Pair code.";
    events.emit("expired", { message: msg });
    void finalize("expired", { error: msg });
  }, PAIR_TIMEOUT_MS);
  job.timer.unref?.();

  let credsSaveQueue = Promise.resolve();

  const openSocket = async () => {
    if (job.closed) return;

    try {
      await fs.promises.mkdir(tempDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(tempDir);
      const version = await resolveWaVersion();

      if (job.closed) return;

      const sock = createWASocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: pino({ level: "silent" }),
        browser: Browsers.ubuntu(BROWSER_NAME),
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 25_000,
      });

      job.sock = sock;

      // Serialize creds writes so creds.json is guaranteed flushed before reconnect or read
      sock.ev.on("creds.update", () => {
        credsSaveQueue = credsSaveQueue
          .then(() => saveCreds())
          .catch((err) => log.warn(`saveCreds error: ${err?.message || err}`, "PAIR"));
      });

      if (mode === "pair" && !job.codeRequested && !sock.authState?.creds?.registered) {
        job.codeRequested = true;
        setTimeout(async () => {
          if (job.closed || job.sock !== sock) return;
          try {
            const rawCode = await sock.requestPairingCode(phoneNumber);
            if (job.closed) return;
            const formatted = String(rawCode || "").trim();
            job.pairingCode = formatted;
            job.state = "awaiting_pair";
            events.emit("code", { code: formatted, expiresAt: job.expiresAt });
          } catch (err) {
            const message = err?.message || "Failed to request WhatsApp pairing code.";
            log.warn(`Pairing code request failed: ${message}`, "PAIR");
            events.emit("error", { message, statusCode: 502 });
            await finalize("failed", { error: message });
          }
        }, 1800);
      }

      sock.ev.on("connection.update", async (update) => {
        if (job.closed || job.sock !== sock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr && mode === "qr" && !job.completing) {
          try {
            // errorCorrectionLevel: "L" keeps Baileys v7 Companion QR codes crisp & scannable
            const qrOpts = { width: 320, margin: 2, errorCorrectionLevel: "L" };
            const [buffer, dataUrl] = await Promise.all([
              QRCode.toBuffer(qr, { ...qrOpts, type: "png" }),
              QRCode.toDataURL(qr, qrOpts),
            ]);
            if (job.closed) return;
            job.state = "awaiting_scan";
            events.emit("qr", { buffer, dataUrl, expiresAt: job.expiresAt });
          } catch (err) {
            log.warn(`QR render error: ${err?.message || err}`, "PAIR");
          }
        }

        if (connection === "connecting") {
          job.state = "connecting";
          events.emit("connecting", { message: "Handshaking with WhatsApp..." });
        }

        if (connection === "open") {
          if (job.completing) return;
          job.completing = true;
          job.state = "saving";
          events.emit("connecting", { message: "Linked! Saving session & sending to WhatsApp..." });

          try {
            await sleep(2500);
            await credsSaveQueue;

            const credsPath = path.join(tempDir, "creds.json");
            const credsRaw = await fs.promises.readFile(credsPath, "utf8");

            const publicSessionId = buildPublicSessionId(rawSessionId);
            const stats = await savePairedSession(rawSessionId, credsRaw);

            const userJid = normalizeDeviceJid(sock.user?.id);
            if (userJid) {
              const { message1, message2 } = buildPostPairMessages(publicSessionId, stats);
              // Message 1: Plain Session ID only (1-tap copy)
              const sentMain = await sock.sendMessage(userJid, { text: message1 });
              // Message 2: Clean, ad-free info message quoting Message 1
              await sock.sendMessage(userJid, { text: message2 }, { quoted: sentMain });
              await sleep(1500);
            }

            log.info(
              `Paired (${mode.toUpperCase()}) -> Total: ${stats.totalPaired}, Active: ${stats.liveSessions}`,
              "PAIR",
            );
            events.emit("paired", { sessionId: publicSessionId, stats });
            await finalize("paired", { sessionId: publicSessionId, stats });
          } catch (err) {
            const message = err?.message || "Failed to save WhatsApp session.";
            log.error(`Post-open pairing error: ${message}`, "PAIR");
            events.emit("error", { message, statusCode: 500 });
            await finalize("failed", { error: message });
          }
          return;
        }

        if (connection === "close") {
          if (job.completing || job.closed) return;
          const statusCode = Number(lastDisconnect?.error?.output?.statusCode || 0);

          // 515 (restartRequired) occurs normally right after QR scan / pair code entry:
          // flush creds and reconnect immediately (0ms delay) so linking completes cleanly.
          if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
            if (job.reconnects < MAX_RECONNECTS) {
              job.reconnects += 1;
              job.state = "connecting";
              events.emit("connecting", { message: "Completing WhatsApp handshake..." });
              await credsSaveQueue;
              try {
                sock.ev.removeAllListeners();
                sock.ws?.close?.();
              } catch {}
              await openSocket();
              return;
            }
          }

          const reason =
            statusCode === DisconnectReason.loggedOut || statusCode === 401
              ? "Device logged out or rejected by WhatsApp. Please try again."
              : statusCode === DisconnectReason.timedOut || statusCode === 408
                ? "Pairing timed out before completion. Please generate a fresh code."
                : `WhatsApp closed the pairing connection (code ${statusCode || "unknown"}). Please try again.`;

          events.emit("error", { message: reason, statusCode: 410 });
          await finalize("failed", { error: reason });
        }
      });
    } catch (err) {
      const message = err?.message || "Unable to start WhatsApp pairing socket.";
      log.error(`Socket init failed: ${message}`, "PAIR");
      events.emit("error", { message, statusCode: 503 });
      await finalize("failed", { error: message });
    }
  };

  void openSocket();
  return job;
}

/**
 * Gracefully terminates all active pairing sockets on SIGINT/SIGTERM.
 */
export async function shutdownAllPairingJobs() {
  const jobs = [...activeJobs.values()];
  await Promise.all(jobs.map((j) => j.cancel("Server shutting down.")));
}
