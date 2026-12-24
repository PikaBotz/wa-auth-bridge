# wa-auth-bridge

A self-hosted, 512 MB cloud-safe **WhatsApp QR Code & Phone Pairing Code** session server built with **Express**, **Mongoose (MongoDB TTL)**, and **`@whiskeysockets/baileys`**.

Use it out of the box as a standalone pairing web app, or call its CORS-ready REST & SSE APIs from your own frontend or WhatsApp bot. Every brand label, session prefix, route alias, and TTL is customizable purely via `.env` — no HTML or JS edits required.

---

## Features

* **Live QR & Phone Pairing:** Real-time Server-Sent Events (`/api/pair/qr`) auto-refreshing QR codes + 8-character Phone Pairing (`/api/pair/code`) with live status polling (`/api/pair/status/:token`).
* **Clean 2-Message WhatsApp Delivery:** Sends strictly two plain text messages to the user's WhatsApp after linking — **Message 1** contains only the copyable Session ID, and **Message 2** quotes it with usage instructions, inactivity expiry, and live stats (zero ad cards, zero thumbnails, zero auto-joined groups/channels).
* **Accurate Atomic MongoDB Counters:** Prevents off-by-one `+1` bugs, duplicate singleton counter docs, double-counting on Baileys reconnects, and stale active counts after MongoDB TTL expirations.
* **512 MB Container Hardening (Koyeb / Render Free):** Hard 90-second socket timeout, concurrent socket cap (`MAX_ACTIVE_SOCKETS`), immediate `515` (`restartRequired`) reconnect after awaiting `saveCreds()`, boot-time `./temp/` sweep, sliding-window IP rate limiting, and early `0.0.0.0` `/health` binding.
* **100% White-Label via `.env`:** Customize `BRAND_NAME`, `BRAND_BADGE`, `BRAND_TAGLINE`, `FOOTER_TEXT`, `REPO_URL`, `SESSION_NAME`, `ALLOWED_SESSION_NAMES`, and optional `SESSION_FETCH_ALIAS` without touching source code.

---

## Quick Start (Local)

```bash
git clone https://github.com/<your-username>/wa-auth-bridge.git
cd wa-auth-bridge
cp .env.example .env
# Edit .env and set MONGODB_URL (and any custom branding/prefix values)
npm install
npm start
```

Open **`http://localhost:8000`** in your browser:
* **`/`** or **`/pair`** — Single-page UI opened on Phone Pairing (searchable 242-country picker + 7-digit validation)
* **`/qr`** — Single-page UI opened directly on the live QR Scanner (synced 20s rotation bar)
* **`/privacy`** (also `/privacy-policy`) — Privacy Policy, data storage lifecycle, TTL rules, usage guide, and unofficial-tool disclaimer (linked from the top-right **Privacy** pill)

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `MONGODB_URL` | **Yes** | — | MongoDB Atlas / self-hosted URI (never commit real credentials) |
| `MONGODB_DB_NAME` | No | `wa-auth-bridge` | Dedicated MongoDB database name isolating session collections from other cluster data |
| `PORT` | No | `8000` | HTTP port (`0.0.0.0:$PORT`) |
| `BRAND_NAME` | No | `WA Auth Bridge` | Display name in UI titles, `/health`, and WhatsApp message |
| `UI_VERSION` | No | `v1` | Active UI theme under `public/<version>/` (falls back to `v1` with a terminal warning if unavailable) |
| `BRAND_BADGE` | No | `WhatsApp Session Server` | Browser tab title (`<title>`) shown on tabs and minimized windows |
| `BRAND_TAGLINE` | No | *(generic description)* | Subtitle shown on the dashboard |
| `FOOTER_TEXT` | No | `Powered by wa-auth-bridge` | Footer text across all pages |
| `API_CREATOR` | No | *(omitted)* | Optional `creator` string included in `/getsession` JSON |
| `SESSION_NAME` | No | `_WA_AUTH_` | Tag embedded at a random offset inside newly generated Session IDs |
| `ALLOWED_SESSION_NAMES` | No | `_WA_AUTH_` | Comma-separated session tags accepted by `/getsession` (useful when migrating old prefixes) |
| `SESSION_FETCH_ALIAS` | No | *(none)* | Optional extra alias path for `/getsession` (e.g. `/tools/session/get`) |
| `SESSION_TTL_DAYS` | No | `15` | Days of inactivity before MongoDB TTL automatically deletes a session |
| `CORS_ORIGINS` | No | `*` | Allowed origins for external frontends (restrict to your domain(s) in production) |
| `MAX_ACTIVE_SOCKETS` | No | `6` | Max concurrent WhatsApp pairing sockets (protects 512 MB RAM hosts) |
| `PAIR_TIMEOUT_MS` | No | `90000` | Hard timeout (ms) before an unfinished pairing socket is closed & cleaned up |
| `RATE_LIMIT_WINDOW_MS` | No | `600000` | Rate-limit window in ms (default 10 minutes) |
| `RATE_LIMIT_MAX_PAIR` | No | `8` | Max pairing requests per IP per window |
| `RATE_LIMIT_MAX_FETCH` | No | `60` | Max `/getsession` calls per IP per window |
| `LOG_MASK_SENSITIVE` | No | `true` | Masks phone numbers in terminal logs (`+91******3210`); set `false` to show full numbers |
| `BROWSER_NAME` | No | `Chrome` | Browser label reported to WhatsApp Linked Devices (`Browsers.ubuntu(BROWSER_NAME)`) |

---

## API Reference

| Method & Route | Purpose | Response |
| --- | --- | --- |
| `GET /health` | Container & DB health check | `{ ok, service, dbConnected, activeSockets, maxSockets, uptimeSec }` |
| `GET /api/config` | Public white-label branding config | `{ status: true, brandName, brandBadge, brandTagline, footerText, repoUrl, sessionTtlDays }` |
| `GET /api/stats` | Atomic global counters | `{ status: true, totalPaired, liveSessions }` |
| `GET /api/pair/qr` | Live QR SSE stream | Events: `init`, `qr` (`{ dataUrl, expiresAt }`), `connecting`, `paired` (`{ sessionId, stats }`), `expired`, `error` |
| `POST /api/pair/code` | Request 8-char WhatsApp pair code | Body `{ "number": "919876543210" }` → `{ status: true, code, token, expiresAt }` |
| `GET /api/pair/status/:token` | Poll pair-code linking progress | `{ status: true, status/state, code, sessionId, stats, error }` |
| `GET /getsession?id=<SESSION_ID>` | Fetch `creds.json` payload & refresh TTL | `{ status: true, creds }` *(add `&format=json` to receive parsed JSON)* |
| `GET /qr-code` | Legacy raw PNG QR image | `image/png` |
| `GET /code?number=<DIGITS>` | Legacy GET pair-code request | `{ status: true, code, token, expiresAt }` |

---

## How to Fetch & Use a Session in Your WhatsApp Bot

### 1. Node.js (ESM) + `@whiskeysockets/baileys` Drop-In Example

Drop this helper into any Baileys bot to fetch a paired Session ID from your `wa-auth-bridge` deployment, write `creds.json`, and connect:

```js
import fs from "node:fs/promises";
import path from "node:path";
import pino from "pino";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";

const AUTH_BRIDGE_URL = process.env.AUTH_BRIDGE_URL || "https://your-wa-auth-bridge.koyeb.app";
const SESSION_ID = process.env.SESSION_ID; // e.g. "ab12_WA_AUTH_cd34ef56gh78ij90"

/**
 * Fetches stored Baileys credentials from wa-auth-bridge and writes `creds.json`.
 */
export async function fetchSessionToFolder(sessionId, authDir = "./data/session") {
  if (!sessionId) throw new Error("SESSION_ID is required.");

  const base = AUTH_BRIDGE_URL.replace(/\/$/, "");
  const res = await fetch(`${base}/getsession?id=${encodeURIComponent(sessionId)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);

  if (res.status === 401) throw new Error("Invalid Session ID prefix or format.");
  if (res.status === 404) throw new Error("Session not found or expired.");
  if (!res.ok || !data?.status || !data?.creds) {
    throw new Error(data?.message || `Auth bridge returned HTTP ${res.status}`);
  }

  await fs.mkdir(authDir, { recursive: true });
  const credsText = typeof data.creds === "string" ? data.creds : JSON.stringify(data.creds, null, 2);
  await fs.writeFile(path.join(authDir, "creds.json"), credsText, "utf8");
  return authDir;
}

/**
 * Boots Baileys using the fetched session.
 */
async function startBot() {
  const authDir = "./data/session";
  const credsPath = path.join(authDir, "creds.json");

  // Fetch from wa-auth-bridge only when local creds.json does not exist yet
  try {
    await fs.access(credsPath);
  } catch {
    await fetchSessionToFolder(SESSION_ID, authDir);
  }

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: "silent" }),
    browser: Browsers.ubuntu("Chrome"),
  });

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection === "open") {
      console.log("✅ WhatsApp bot connected!");
    } else if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) startBot();
    }
  });
}

startBot();
```

### 2. cURL Testing Examples

```bash
# 1) Check server health & active sockets
curl https://your-wa-auth-bridge.koyeb.app/health

# 2) Check live session statistics
curl https://your-wa-auth-bridge.koyeb.app/api/stats

# 3) Request an 8-character Phone Pairing Code
curl -X POST https://your-wa-auth-bridge.koyeb.app/api/pair/code \
  -H "Content-Type: application/json" \
  -d '{"number":"919876543210"}'

# 4) Poll pairing progress using the returned `token`
curl https://your-wa-auth-bridge.koyeb.app/api/pair/status/<TOKEN>

# 5) Fetch creds.json for a paired Session ID (add &format=json for parsed JSON)
curl "https://your-wa-auth-bridge.koyeb.app/getsession?id=ab12_WA_AUTH_cd34ef56gh78ij90"
```

### 3. Integrating Into an External Frontend (React / Next.js / SPA)

Set `CORS_ORIGINS=https://your-site.com` in `.env`, then consume the SSE & REST endpoints directly from your browser app:

```js
const API = "https://your-wa-auth-bridge.koyeb.app";

// Option A: Live QR stream via SSE
const stream = new EventSource(`${API}/api/pair/qr`);
stream.addEventListener("qr", (e) => {
  const { dataUrl } = JSON.parse(e.data);
  document.querySelector("#qr-img").src = dataUrl;
});
stream.addEventListener("paired", (e) => {
  const { sessionId, stats } = JSON.parse(e.data);
  console.log("Paired Session ID:", sessionId, stats);
  stream.close();
});

// Option B: Phone Pairing Code + live status polling
const res = await fetch(`${API}/api/pair/code`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ number: "919876543210" }),
});
const { code, token } = await res.json();
console.log("Enter this code in WhatsApp:", code);

const poll = setInterval(async () => {
  const s = await (await fetch(`${API}/api/pair/status/${token}`)).json();
  if (s.status === "paired") {
    clearInterval(poll);
    console.log("Session ID:", s.sessionId);
  } else if (["failed", "expired", "cancelled"].includes(s.status)) {
    clearInterval(poll);
  }
}, 2500);
```

---

## Deploying on Koyeb Free / Render Free / Docker

1. Fork or push this repository to GitHub (never commit `.env`).
2. Create a new **Web Service** on **Koyeb** or **Render** using the **Dockerfile** builder (or run locally via `docker build -t wa-auth-bridge . && docker run -p 8000:8000 --env-file .env wa-auth-bridge`).
3. Set **`MONGODB_URL`** and your optional branding/session variables in your host's Environment Variables.
4. Configure the health check on port **`8000`**, path **`/health`**.

---

## Verification & Tests

```bash
npm run check   # Syntax verification across all JS modules
npm test        # Unit tests (ID embed/parse, atomic DB counter invariants, 2-msg WA output, rate limiter)
```

---

## License

MIT — built for open-source WhatsApp bot developers. Use responsibly and respect WhatsApp's Terms of Service.
