/**
 * Escapes HTML special characters for safe server-side injection into HTML text/attributes.
 */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Serializes a JSON object safely for embedding inside an inline `<script>` tag.
 */
export function safeJsonForScript(obj) {
  return JSON.stringify(obj ?? {})
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Server-side renders `public/v1/index.html` with `.env` white-label config values
 * (`BRAND_BADGE`, `BRAND_NAME`, `BRAND_TAGLINE`, `FOOTER_TEXT`, `PAIR_TIMEOUT_MS`)
 * so the browser receives the exact configured title, heading, subtitle, and footer
 * on the very first byte — completely eliminating client-side text flicker.
 */
export function renderUiHtml(templateHtml, uiConfig = {}) {
  const brandName = String(uiConfig.brandName || "WA Auth Bridge");
  const tabTitle = String(uiConfig.brandBadge || brandName);
  const brandTagline = String(
    uiConfig.brandTagline ||
      "Link your WhatsApp account via Pair Code or QR Scanner to generate a private Session ID.",
  );
  const footerText = String(uiConfig.footerText || "Powered by wa-auth-bridge");

  let html = String(templateHtml || "");

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(tabTitle)}</title>`);
  html = html.replace(
    /<h1 id="brand-name">[\s\S]*?<\/h1>/i,
    `<h1 id="brand-name">${escapeHtml(brandName)}</h1>`,
  );
  html = html.replace(
    /<p class="brand-desc" id="brand-tagline">[\s\S]*?<\/p>/i,
    `<p class="brand-desc" id="brand-tagline">${escapeHtml(brandTagline)}</p>`,
  );
  html = html.replace(
    /<span id="footer-text">[\s\S]*?<\/span>/i,
    `<span id="footer-text">${escapeHtml(footerText)}</span>`,
  );

  const inlineScript = `<script>window.__WA_BRIDGE_CONFIG__=${safeJsonForScript({
    status: true,
    ...uiConfig,
  })};</script>`;

  if (html.includes("</head>")) {
    html = html.replace("</head>", `  ${inlineScript}\n</head>`);
  } else {
    html = `${inlineScript}\n${html}`;
  }

  return html;
}

/**
 * Server-side renders `public/v1/privacy.html` with live `.env` branding, TTL,
 * pairing timeout, browser label, and session tag so transparency details
 * reflect the active deployment on first paint without exposing internal
 * rate-limit or server-logging configuration.
 */
export function renderPrivacyHtml(templateHtml, uiConfig = {}) {
  const brandName = String(uiConfig.brandName || "WA Auth Bridge");
  const tabTitle = `Privacy & Usage — ${String(uiConfig.brandBadge || brandName)}`;
  const footerText = String(uiConfig.footerText || "Powered by wa-auth-bridge");
  const ttlDays = Math.max(1, Number(uiConfig.sessionTtlDays) || 15);
  const ttlLabel = `${ttlDays} ${ttlDays === 1 ? "day" : "days"}`;
  const pairTimeoutSec = Math.max(1, Math.round((Number(uiConfig.pairTimeoutMs) || 90_000) / 1000));
  const browserName = String(uiConfig.browserName || "Chrome");
  const sessionTag = String(uiConfig.sessionTag || "_WA_AUTH_");

  const replacements = {
    "{{TAB_TITLE}}": escapeHtml(tabTitle),
    "{{BRAND_NAME}}": escapeHtml(brandName),
    "{{FOOTER_TEXT}}": escapeHtml(footerText),
    "{{TTL_DAYS}}": escapeHtml(String(ttlDays)),
    "{{TTL_LABEL}}": escapeHtml(ttlLabel),
    "{{PAIR_TIMEOUT_SEC}}": escapeHtml(String(pairTimeoutSec)),
    "{{BROWSER_NAME}}": escapeHtml(browserName),
    "{{SESSION_TAG}}": escapeHtml(sessionTag),
  };

  let html = String(templateHtml || "");
  for (const [token, val] of Object.entries(replacements)) {
    html = html.split(token).join(val);
  }

  const inlineScript = `<script>window.__WA_BRIDGE_CONFIG__=${safeJsonForScript({
    status: true,
    ...uiConfig,
  })};</script>`;

  if (html.includes("</head>")) {
    html = html.replace("</head>", `  ${inlineScript}
</head>`);
  } else {
    html = `${inlineScript}
${html}`;
  }

  return html;
}
