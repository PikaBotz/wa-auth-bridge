# Architecture — wa-auth-bridge

## Module Layout

* **`index.js`** — Express server bootstrap: prefers IPv4 DNS, attaches security headers, configurable CORS, JSON body cap (`16kb`), `/health`, `/api/pair`, `/api/stats`, `/api/config`, `/getsession` (plus optional `SESSION_FETCH_ALIAS`), legacy `/qr-code` & `/code`, standalone white-labeled pages (`/`, `/qr`, `/pair`, `/privacy`, `/404`), and graceful `SIGINT`/`SIGTERM` shutdown.
* **`config.js`** — 100% environment-driven configuration (`MONGODB_URL` has zero hardcoded fallback; all UI text, session tags, CORS origins, and container limits are configurable via `.env`).
* **`db/sessionModel.js`** — Mongoose schemas (`Session`, `TotalSessions`, `LiveSessions`) isolated inside dedicated database `MONGODB_DB_NAME` (default `wa-auth-bridge`) with atomic counter helpers:
  * `Session.SessionID` enforces a `unique: true` index; `lastFetched` carries a MongoDB TTL index (`SESSION_TTL_DAYS`, default `15` days).
  * `reconcileCounterSingletons()` runs on boot to merge any legacy duplicate counter documents into a single canonical counter.
  * `savePairedSession()` uses an atomic `$setOnInsert` upsert and increments `TotalSessions` only when `lastErrorObject.upserted` is truthy (preventing double-counting on duplicate Baileys `open` events and eliminating `+1` off-by-one display drift).
  * `getSessionStats()` always derives `liveSessions` from `Session.countDocuments()` so TTL-expired documents are reflected immediately.
* **`lib/pairing-engine.js`** — Bounded `@whiskeysockets/baileys` pairing coordinator:
  * Enforces `MAX_ACTIVE_SOCKETS` and a hard `PAIR_TIMEOUT_MS` (`90s`) timer so unfinished pairing sessions never leak memory or temp files.
  * Serializes `creds.update` disk writes via `credsSaveQueue` and reconnects immediately (`0ms`) on `DisconnectReason.restartRequired` (`515`), capped at 2 reconnects.
  * Renders Baileys v7 QR codes with `errorCorrectionLevel: "L"` for reliable scanning.
  * Sends strictly **2 plain WhatsApp messages** upon `connection === "open"` (Message 1: Session ID; Message 2: quoted instructions + live stats — no ads, no images, no forced group/channel joins).
* **`lib/html.js`** — Safe server-side HTML hydration (`renderUiHtml`, `escapeHtml`, `safeJsonForScript`) injecting `.env` branding and `window.__WA_BRIDGE_CONFIG__` on first paint.
* **`lib/id.js`** — Cryptographically secure `makeId()` (`crypto.randomBytes`), `buildPublicSessionId()`, `parsePublicSessionId()`, and `sanitizePhoneNumber()`.
* **`lib/middleware.js`** — Zero-dependency security headers, `CORS_ORIGINS` allowlist, and bounded sliding-window IP rate limiter.
* **`routes/{pair,session}.js`** — REST, SSE, white-label config, and legacy compatibility routers.
* **`public/v1/{index,privacy,404}.html`** — Finalized responsive single-page UI (`v1`) dynamically hydrated via `GET /api/config` (with `BRAND_BADGE` as `<title>`). Future themes can be dropped into `public/v2/` and registered in `AVAILABLE_UI_VERSIONS` inside `config.js`.
