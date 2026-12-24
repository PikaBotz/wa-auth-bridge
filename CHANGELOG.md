# Changelog

All notable changes to **wa-auth-bridge** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.3] - 2026-12-24

### Added
- **Isolated MongoDB Database (`MONGODB_DB_NAME`, `config.js`, `db/sessionModel.js`):** Automatically targets the dedicated **`wa-auth-bridge`** MongoDB database via Mongoose's `dbName` option (overridable via `MONGODB_DB_NAME`) so WhatsApp session collections stay cleanly isolated from unrelated databases on the same cluster.
- **Database Name Boot Log (`db/sessionModel.js`):** Prints the active database container (`MongoDB connected [db: wa-auth-bridge]`) on startup alongside accurate session counts.
- **Privacy & Usage Transparency Page (`/privacy`, `/privacy-policy`, `public/v1/privacy.html`, `lib/html.js`, `index.js`):** Added a server-side hydrated transparency page detailing what data is saved vs. never saved, `./temp/` disk cleanup, MongoDB `SESSION_TTL_DAYS` inactivity expiry, step-by-step linking flow, instant revocation steps, and an explicit WhatsApp non-affiliation / use-at-your-own-risk / no-liability disclaimer.
- **Tappable Top-Right Privacy Pill (`public/v1/index.html`):** Added a fixed frosted **Privacy** button with a gentle periodic left-to-right shiny strip animation (`privacyShine`) and chevron indicator linking directly to `/privacy`.

### Fixed
- **Public Privacy Docs Redaction (`public/v1/privacy.html`, `lib/html.js`, `config.js`):** Removed internal rate-limit storage/window mechanics and server terminal logging behavior from the user-facing privacy page and public UI config so operational internals remain private.

---

## [1.0.2] - 2026-12-06

### Added
- **Odometer Rolling Digit & Input Animations (`public/v1/index.html`):** Added a zero-dependency GPU-accelerated vertical digit-reel controller (`createOdometer`) for `Total Connected`, `Active Sessions`, QR countdown timers (`Refreshing QR in XXs` & `Session M:SS left`), the selected country dial code (`+91` → `+1` with flag roll/fade), and live rate-limit wait countdowns; added smooth rolling fade-in/fade-out animations when typing or deleting digits in the phone number input, and removed the inline digit counter badge while keeping the 7-digit safety gate.
- **Live Rate-Limit Countdown & Auto-QR Refresh (`public/v1/index.html`):** Animates the `retryAfterSec` countdown numbers in-place inside both the rate-limit error card and status line without changing layout/wording, and automatically refreshes the QR stream the moment the timer reaches `0s`.
- **Traceable Terminal Lifecycle Logging (`lib/logger.js`, `lib/id.js`, `lib/pairing-engine.js`, `routes/session.js`, `lib/middleware.js`, `config.js`):** Added aligned `[PAIR]`, `[QR]`, `[SESSION]`, and `[RATE]` logs showing short job IDs (`#a4f9`), masked phone numbers (`LOG_MASK_SENSITIVE=true` by default, set `false` for full numbers), QR rotations, `515` handshakes, successful links, expirations, session fetches, and rate-limit events — without logging noisy `/health` or status polls.
- **QR Error Recovery Panel & SSE Error Propagation (`routes/pair.js`, `lib/middleware.js`, `lib/pairing-engine.js`, `public/v1/index.html`):** When a QR stream fails to load, hits rate limits (`429`), encounters a busy server/offline DB (`503`), times out (22s server / 24s client watchdog), or loses connection, the server sends structured SSE `error` events and the UI displays an explicit error state with the exact reason plus **Refresh QR** and **Reload Page** actions.

### Fixed
- **Single-Line QR Timers (`public/v1/index.html`):** Expanded `.qr-progress-wrap` to full container width and locked `.qr-meta` to `white-space: nowrap; flex-wrap: nowrap` so `Refreshing QR in XXs • Session M:SS left` stays cleanly on one line across all mobile, tablet, and desktop screens.
- **Zero First-Paint Branding & Footer Flicker (`lib/html.js`, `index.js`, `public/v1/index.html`):** Server-side renders `<title>`, `#brand-name`, `#brand-tagline`, `#footer-text`, and `window.__WA_BRIDGE_CONFIG__` on boot (`Cache-Control: no-cache`) so custom `.env` branding appears immediately on the very first byte with zero fallback flash on fresh restarts or reloads.
- **Viewport Scroll Lock & Inline Countdown Text Flow (`public/v1/index.html`, `public/v1/404.html`):** Fixed `min-height: 100vh` overriding `100dvh` on mobile browsers by locking `html`/`body` to `height: 100vh; height: 100dvh; overflow: hidden` (with a `<= 540px` landscape-height scroll fallback), and wrapped `mountCountdownText()` output inside a single inline `<span class="countdown-text">` so flexbox `.status-line` error messages never split into broken columns around the rolling countdown number.
- **Clean Footer (`public/v1/index.html`):** Removed the trailing `• Repository` link from the footer so only `FOOTER_TEXT` renders cleanly at the bottom.

---

## [1.0.1] - 2026-12-06

### Added
- **Versioned UI System (`UI_VERSION`, `public/v1/`):** Moved the web interface into versioned folders (`public/v1/index.html`, `public/v1/404.html`) with a clean slot for future `v2`/`v3` themes. If an unavailable version is set in `.env` (e.g. `UI_VERSION=v2` or `v3`), the server logs a clear terminal warning (`UI version v2 is not available right now; falling back to default UI (v1).`) and serves `v1` cleanly.
- **Finalized Single-Page Root UI (`v1`):**
  - Built with the `#0A0A0B` / `#087F8C` / `#5AAA95` dark-teal palette directly on the root viewport (zero floating card boxes, zero footer divider, centered vertical rhythm).
  - Added a custom **searchable 242-country dropdown** (filter by country name, ISO code, or dial code with keyboard navigation) and automatic country-code stripping on paste.
  - Added a strict **7-digit minimum gate** (up to 15 E.164 digits) keeping the **Generate Pair Code** button locked until a safe phone number length is entered.
  - Added dark-teal **shimmer skeleton loaders** for live stats, QR loading, and 1:1 aligned 4+4 pairing code generation.
  - Added smooth upward transitions (`240ms`) across Pair Code, QR Scanner, and Linked Success views, plus auto-tab selection when visiting `/qr` or `/pair` directly.
- **Dynamic Browser Tab Title (`BRAND_BADGE`):** Hydrates `<title>` (`document.title`) from `BRAND_BADGE` via `/api/config` (falling back to `BRAND_NAME`).

### Fixed
- **QR Progress Bar Sync & Timer Visibility:** Synced the QR progress bar to WhatsApp's actual ~20-second QR rotation cycle so it reaches `0%` right on refresh instead of refreshing early, and highlighted the 20s countdown (`#5AAA95`, full opacity) while keeping the surrounding label and total session countdown subtle.
- **1:1 Skeleton Alignment:** Replaced overlapping placeholder elements with mutually exclusive skeleton and loaded blocks sharing identical row and tile heights so pairing-code skeletons match the rendered layout pixel-for-pixel.
- **Responsive Multi-Device Fit (`100dvh`):** Fixed unnecessary vertical scrolling on phones, tablets, and desktops while keeping `overflow-y: auto` safety for tiny landscape viewports and browser zoom.

---

## [1.0.0] - 2026-12-05

### Added
- **Open-Source Public Release (`wa-auth-bridge`):** Rebuilt from the ground up as a generic, 100% `.env` white-labeled WhatsApp QR & Pair-Code session bridge ready for any Baileys bot or external frontend.
- **Live Pairing & Session APIs:** Added real-time SSE QR streaming (`GET /api/pair/qr`), Phone Pairing (`POST /api/pair/code`), live status polling (`GET /api/pair/status/:token`), white-label config (`GET /api/config`), live stats (`GET /api/stats`), health checks (`GET /health`), optional `SESSION_FETCH_ALIAS` support, and backward-compatible `/qr-code` & `/code` routes.
- **512 MB Cloud Container Hardening:** Added `MAX_ACTIVE_SOCKETS` concurrency cap, hard `PAIR_TIMEOUT_MS` (`90s`) socket cleanup, immediate `515` (`restartRequired`) reconnect after awaiting `saveCreds()`, boot-time `./temp/` sweep, sliding-window IP rate limiting, security headers, configurable `CORS_ORIGINS`, slim `node:22-slim` `Dockerfile`, and graceful `SIGINT`/`SIGTERM` shutdown.
- **Documentation & Unit Tests:** Authored complete `README.md` (with Node.js ESM + Baileys session-fetching code, cURL, and external frontend examples), `ARCHITECTURE.md`, `.env.example`, and automated unit tests (`scripts/test.js`).

### Changed
- **Upgraded to Official `@whiskeysockets/baileys` (`^7.0.2`):** Switched to official Baileys v7 with ESM-safe socket resolution and `errorCorrectionLevel: "L"` Companion QR rendering.
- **Clean 2-Message WhatsApp Delivery:** Removed WhatsApp ad preview cards, thumbnails, forwarded newsletter headers, and auto-joined groups/channels; now sends strictly two plain text messages (Message 1: copyable Session ID; Message 2: quoted instructions + live stats).

### Fixed
- **MongoDB Atomic Session Counter Bug:** Fixed `+1` double-counting, duplicate `TotalSessions` singleton documents, duplicate increments on Baileys double `open` events (via `$setOnInsert` upsert), and stale `LiveSessions` counts after 15-day MongoDB TTL expirations.
- **Security & Bloat Cleanup:** Removed hardcoded MongoDB credentials, arbitrary GitHub ZIP proxy (`getzip.js`), `2.94 MB` of unrelated showcase/preview bloat, unused/fake npm dependencies, and DOM XSS vectors.

---

## [0.0.1] - 2024-12-14

### Added
- **Initial Commit:** Original `qr-pair` prototype featuring basic Express QR PNG & Pair Code routes, Mongoose session persistence with 15-day TTL, `/getsession` endpoint, and static multi-page HTML dashboards.
