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
