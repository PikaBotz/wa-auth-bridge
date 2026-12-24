#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AVAILABLE_UI_VERSIONS, MONGODB_DB_NAME, getPublicUiConfig, resolveUiVersion } from "../config.js";
import {
  buildPublicSessionId,
  formatCount,
  makeId,
  parsePublicSessionId,
  maskPhoneForLog,
  maskSessionIdForLog,
  sanitizePhoneNumber,
} from "../lib/id.js";
import { escapeHtml, renderPrivacyHtml, renderUiHtml } from "../lib/html.js";
import { createRateLimiter, isSseRequest, sendSseError } from "../lib/middleware.js";
import { buildPostPairMessages, normalizeDeviceJid } from "../lib/pairing-engine.js";
import { reconcileCounterSingletons, savePairedSession } from "../db/sessionModel.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

console.log("Running wa-auth-bridge unit tests...");

await test("makeId, buildPublicSessionId & parsePublicSessionId support custom and multi-prefix tags", async () => {
  const raw = makeId(20);
  assert.equal(raw.length, 20);
  assert.match(raw, /^[A-Za-z0-9]{20}$/);

  const pubDefault = buildPublicSessionId(raw, "_WA_AUTH_");
  assert.ok(pubDefault.includes("_WA_AUTH_"));
  const parsedDefault = parsePublicSessionId(pubDefault, ["_WA_AUTH_", "_LEGACY_TAG_"]);
  assert.equal(parsedDefault.valid, true);
  assert.equal(parsedDefault.rawId, raw);
  assert.equal(parsedDefault.matchedTag, "_WA_AUTH_");

  const pubLegacy = buildPublicSessionId(raw, "_LEGACY_TAG_");
  const parsedLegacy = parsePublicSessionId(pubLegacy, ["_WA_AUTH_", "_LEGACY_TAG_"]);
  assert.equal(parsedLegacy.valid, true);
  assert.equal(parsedLegacy.rawId, raw);
  assert.equal(parsedLegacy.matchedTag, "_LEGACY_TAG_");

  assert.equal(parsePublicSessionId("invalid_id_no_tag", ["_WA_AUTH_"]).valid, false);
  assert.equal(sanitizePhoneNumber("+91 98765-43210"), "919876543210");
  assert.equal(sanitizePhoneNumber("123"), null);
});

await test("getPublicUiConfig exposes clean white-label defaults", async () => {
  const cfg = getPublicUiConfig();
  assert.ok(typeof cfg.brandName === "string" && cfg.brandName.length > 0);
  assert.ok(typeof cfg.footerText === "string" && cfg.footerText.length > 0);
  assert.ok(Number.isFinite(cfg.sessionTtlDays) && cfg.sessionTtlDays >= 1);
});

await test("savePairedSession counts atomically once per unique SessionID (fixes +1 & duplicate-open bugs)", async () => {
  const sessions = new Map();
  let totalCount = 10;

  const MockSession = {
    async findOneAndUpdate(filter, update) {
      const id = filter.SessionID;
      const existed = sessions.has(id);
      if (!existed) {
        sessions.set(id, { ...update.$setOnInsert, ...update.$set });
      } else {
        sessions.set(id, { ...sessions.get(id), ...update.$set });
      }
      return {
        value: sessions.get(id),
        lastErrorObject: { upserted: existed ? null : id },
      };
    },
    async countDocuments() {
      return sessions.size;
    },
  };

  const MockTotal = {
    findOneAndUpdate(_filter, update) {
      totalCount += update.$inc?.count || 0;
      return { lean: async () => ({ count: totalCount }) };
    },
    findOne() {
      return { sort: () => ({ lean: async () => ({ count: totalCount }) }) };
    },
  };

  const MockLive = {
    findOneAndUpdate() {
      return { catch: () => Promise.resolve() };
    },
  };

  const creds = JSON.stringify({ noiseKey: { private: "x" } });

  const r1 = await savePairedSession("sess_abc12345", creds, {
    SessionModel: MockSession,
    TotalModel: MockTotal,
    LiveModel: MockLive,
  });
  assert.equal(r1.inserted, true);
  assert.equal(r1.totalPaired, 11);
  assert.equal(r1.liveSessions, 1);

  // Duplicate open event for same SessionID must NOT increment TotalSessions again
  const r1Dup = await savePairedSession("sess_abc12345", creds, {
    SessionModel: MockSession,
    TotalModel: MockTotal,
    LiveModel: MockLive,
  });
  assert.equal(r1Dup.inserted, false);
  assert.equal(r1Dup.totalPaired, 11);
  assert.equal(r1Dup.liveSessions, 1);

  const r2 = await savePairedSession("sess_def67890", creds, {
    SessionModel: MockSession,
    TotalModel: MockTotal,
    LiveModel: MockLive,
  });
  assert.equal(r2.inserted, true);
  assert.equal(r2.totalPaired, 12);
  assert.equal(r2.liveSessions, 2);
});

await test("reconcileCounterSingletons merges duplicate legacy TotalSessions documents", async () => {
  let totalDocs = [
    { _id: "1", count: 42 },
    { _id: "2", count: 8 },
  ];
  let liveDocs = [{ _id: "a", count: 999 }];

  const MockTotal = {
    find() { return { sort: () => ({ lean: async () => [...totalDocs] }) }; },
    findOne() { return { sort: () => ({ lean: async () => totalDocs[0] }) }; },
    async updateOne(filter, update) {
      totalDocs = totalDocs.map((d) => (d._id === filter._id ? { ...d, ...update.$set } : d));
    },
    async deleteMany(filter) {
      const del = new Set(filter._id.$in);
      totalDocs = totalDocs.filter((d) => !del.has(d._id));
    },
  };
  const MockLive = {
    find() { return { sort: () => ({ lean: async () => [...liveDocs] }) }; },
    async updateOne(filter, update) {
      liveDocs = liveDocs.map((d) => (d._id === filter._id ? { ...d, ...update.$set } : d));
    },
    async deleteMany() {},
  };
  const MockSession = {
    async countDocuments() { return 5; },
  };

  const res = await reconcileCounterSingletons({
    TotalModel: MockTotal,
    LiveModel: MockLive,
    SessionModel: MockSession,
  });
  assert.equal(totalDocs.length, 1);
  assert.equal(res.totalPaired, 50);
  assert.equal(res.liveSessions, 5);
  assert.equal(liveDocs[0].count, 5);
});

await test("buildPostPairMessages outputs strictly 2 clean text messages with exact counts and zero ads", async () => {
  const { message1, message2 } = buildPostPairMessages(
    "ab12_WA_AUTH_cd34",
    { totalPaired: 1250, liveSessions: 48 },
    { brandName: "WA Auth Bridge", ttlDays: 15 },
  );
  assert.equal(message1, "ab12_WA_AUTH_cd34");
  assert.ok(message2.includes("1,250"));
  assert.ok(message2.includes("48"));
  assert.ok(message2.includes("15 days"));
  assert.equal(normalizeDeviceJid("919876543210:42@s.whatsapp.net"), "919876543210@s.whatsapp.net");
  assert.equal(formatCount(1250), "1,250");
});

await test("createRateLimiter blocks excess requests per IP with HTTP 429", async () => {
  const mw = createRateLimiter({ windowMs: 60_000, max: 2, label: "test" });
  const req = { headers: {}, ip: "1.2.3.4" };
  let blockedStatus = null;
  let nextCount = 0;

  const makeRes = () => ({
    setHeader() {},
    status(c) {
      blockedStatus = c;
      return { json() {} };
    },
  });

  mw(req, makeRes(), () => { nextCount++; });
  mw(req, makeRes(), () => { nextCount++; });
  mw(req, makeRes(), () => { nextCount++; });

  assert.equal(nextCount, 2);
  assert.equal(blockedStatus, 429);
});

await test("resolveUiVersion selects v1 and falls back cleanly with terminal warning for unavailable versions", async () => {
  const __dir = path.dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dir, "..", "package.json"), "utf8"));
  assert.equal(pkg.version, "1.0.3");
  assert.equal(MONGODB_DB_NAME, "wa-auth-bridge");
  const smSrc = fs.readFileSync(path.join(__dir, "..", "db", "sessionModel.js"), "utf8");
  assert.ok(smSrc.includes("dbName: MONGODB_DB_NAME"), "mongoose.connect must isolate sessions in MONGODB_DB_NAME");
  assert.deepEqual([...AVAILABLE_UI_VERSIONS], ["v1"]);
  assert.equal(fs.existsSync(path.join(__dir, "..", "public", "v1", "index.html")), true);
  assert.equal(fs.existsSync(path.join(__dir, "..", "public", "v1", "404.html")), true);

  const def = resolveUiVersion("");
  assert.equal(def.active, "v1");
  assert.equal(def.fellBack, false);
  assert.equal(def.warning, null);

  const v1 = resolveUiVersion("v1");
  assert.equal(v1.active, "v1");
  assert.equal(v1.fellBack, false);

  const v2 = resolveUiVersion("v2");
  assert.equal(v2.active, "v1");
  assert.equal(v2.fellBack, true);
  assert.ok(v2.warning.includes("v2") && v2.warning.includes("not available"));

  const num3 = resolveUiVersion("3");
  assert.equal(num3.active, "v1");
  assert.equal(num3.fellBack, true);
  assert.ok(num3.warning.includes("v3"));
});

await test("v1.0.2 log masking, SSE error helper & v1 UI invariants (odometer, single-line QR meta, clean footer, QR error panel)", async () => {
  assert.equal(maskPhoneForLog("919876543210", { mask: true }), "+91******3210");
  assert.equal(maskPhoneForLog("919876543210:42@s.whatsapp.net", { mask: false }), "+919876543210");
  assert.equal(maskSessionIdForLog("ab12_WA_AUTH_cd34ef56"), "ab12...ef56");

  assert.equal(isSseRequest({ headers: { accept: "text/event-stream" } }), true);
  assert.equal(isSseRequest({ headers: { accept: "application/json" } }), false);

  let written = "";
  let ended = false;
  const mockRes = {
    writableEnded: false,
    headersSent: false,
    status() { return this; },
    setHeader() {},
    write(chunk) { written += chunk; },
    end() { ended = true; this.writableEnded = true; },
  };
  sendSseError(mockRes, { message: "Server busy", reason: "server_busy", statusCode: 503 });
  assert.equal(ended, true);
  assert.ok(written.includes("event: error") && written.includes("server_busy"));

  const __dir = path.dirname(fileURLToPath(import.meta.url));
  const html = fs.readFileSync(path.join(__dir, "..", "public", "v1", "index.html"), "utf8");
  assert.ok(html.includes("function createOdometer("), "Odometer roller must exist in v1 UI");
  assert.ok(html.includes("qr-error-box") && html.includes("qrReloadBtn"), "QR error state & reload button must exist");
  assert.ok(html.includes("flex-wrap: nowrap"), "QR meta line must not wrap");
  assert.ok(!html.includes("footer-repo-link"), "Footer must not render Repository link");
  assert.ok(!html.includes("digitBadge") && !html.includes("digitCountOdo"), "Phone digit counter must be removed");
  assert.ok(html.includes("renderAnimatedPhoneDigits(") && html.includes("phoneDigitOut"), "Phone input roll & fade-out animations must exist");
  assert.ok(html.includes("phoneCharsLayer") && html.includes("phoneGhostLayer") && !html.includes("phoneVisualInner.innerHTML"), "Phone ghosts must live in an untouched layer so rapid backspace never restarts/freezes exit animations");
  assert.ok(html.includes("selectedDialOdo") && html.includes("flagRollIn"), "Country code roll & fade animations must exist");
  assert.ok(html.includes("mountCountdownText(") && html.includes("qrRetryTimer"), "Animated rate-limit countdown & auto-refresh QR must exist");
  assert.ok(html.includes('wrap.className = "countdown-text"'), "mountCountdownText must wrap inline text so flex .status-line never splits into columns");
  assert.ok(html.includes("height: 100vh;\n      height: 100dvh;") && html.includes("overflow: hidden;"), "Viewport must set 100vh fallback BEFORE 100dvh with overflow:hidden to prevent mobile vertical scroll");

  // Server-side HTML hydration prevents first-paint flicker and escapes HTML safely
  const rendered = renderUiHtml(html, {
    brandName: "My Bot <Pro>",
    brandBadge: "My Tab Title",
    brandTagline: "Custom tagline & info",
    footerText: "Custom Footer",
    pairTimeoutMs: 90000,
  });
  assert.ok(rendered.includes("<title>My Tab Title</title>"));
  assert.ok(rendered.includes('<h1 id="brand-name">My Bot &lt;Pro&gt;</h1>'));
  assert.ok(rendered.includes('<p class="brand-desc" id="brand-tagline">Custom tagline &amp; info</p>'));
  assert.ok(rendered.includes('<span id="footer-text">Custom Footer</span>'));
  assert.ok(rendered.includes("window.__WA_BRIDGE_CONFIG__="));
  assert.ok(!rendered.includes("My Bot <Pro>"), "Raw unescaped HTML must never appear in rendered output");
  assert.equal(escapeHtml(`<script>"&'</script>`), "&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;");
});

await test("Privacy & Data Transparency page (/privacy), shiny top-right pill, disclaimer & sensitive-info redaction", async () => {
  const __dir = path.dirname(fileURLToPath(import.meta.url));
  const indexHtml = fs.readFileSync(path.join(__dir, "..", "public", "v1", "index.html"), "utf8");
  const privacyPath = path.join(__dir, "..", "public", "v1", "privacy.html");
  const serverSrc = fs.readFileSync(path.join(__dir, "..", "index.js"), "utf8");
  const cfg = getPublicUiConfig();

  assert.equal(fs.existsSync(privacyPath), true, "public/v1/privacy.html must exist");
  assert.ok(indexHtml.includes('id="privacyPill"') && indexHtml.includes('href="/privacy"'), "index.html must include top-right privacy pill linking to /privacy");
  assert.ok(indexHtml.includes("@keyframes privacyShine"), "index.html must animate shiny strip on privacy pill");
  assert.ok(serverSrc.includes('app.get("/privacy", servePrivacy)'), "index.js must serve /privacy");
  assert.ok(serverSrc.includes('app.get("/privacy-policy", servePrivacy)'), "index.js must serve /privacy-policy alias");

  // Ensure public UI config does not expose internal rate-limit or logging settings
  assert.equal("rateLimitWindowMs" in cfg, false);
  assert.equal("rateLimitMaxPair" in cfg, false);
  assert.equal("rateLimitMaxFetch" in cfg, false);
  assert.equal("logMaskSensitive" in cfg, false);

  const rawPrivacy = fs.readFileSync(privacyPath, "utf8");
  const renderedPrivacy = renderPrivacyHtml(rawPrivacy, {
    brandName: "Test <Bridge>",
    brandBadge: "Test Session Tab",
    footerText: "Powered by Test & Co",
    sessionTtlDays: 21,
    pairTimeoutMs: 75_000,
    browserName: "Firefox",
    sessionTag: "_CUSTOM_",
  });

  assert.ok(renderedPrivacy.includes("<title>Privacy &amp; Usage — Test Session Tab</title>"));
  assert.ok(renderedPrivacy.includes("How Test &lt;Bridge&gt; Handles Your Data"));
  assert.ok(renderedPrivacy.includes("21 days"));
  assert.ok(renderedPrivacy.includes("75s"));
  assert.ok(renderedPrivacy.includes("Ubuntu (Firefox)"));
  assert.ok(renderedPrivacy.includes("_CUSTOM_"));
  assert.ok(renderedPrivacy.includes("Powered by Test &amp; Co"));
  assert.ok(renderedPrivacy.includes("not affiliated with, endorsed by, connected to, or supported by WhatsApp"));
  assert.ok(renderedPrivacy.includes("entirely at your own risk"));
  assert.ok(renderedPrivacy.includes("not responsible or liable"));
  assert.ok(renderedPrivacy.includes("account suspension"));
  assert.ok(!renderedPrivacy.includes("{{"), "All template placeholders must be resolved");
  assert.ok(!renderedPrivacy.includes("Test <Bridge>"), "HTML must be escaped");
  assert.ok(!renderedPrivacy.includes("MONGODB_URL"), "Sensitive database URI must never appear in privacy HTML");
  assert.ok(!/rate[\s-]*limit/i.test(renderedPrivacy), "Privacy page must not expose rate-limit internals");
  assert.ok(!/LOG_MASK_SENSITIVE|stdout|stderr/i.test(renderedPrivacy), "Privacy page must not expose server log behavior");
});

console.log(`\nALL ${passed} wa-auth-bridge unit tests passed.`);
