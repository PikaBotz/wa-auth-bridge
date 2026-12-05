function stamp() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function fmtTag(tag = "APP") {
  const clean = `[${String(tag || "APP").toUpperCase()}]`;
  return clean.padEnd(9, " ");
}

export const log = {
  info(msg, tag = "APP") {
    console.log(`[${stamp()}] ${fmtTag(tag)} ${msg}`);
  },
  warn(msg, tag = "APP") {
    console.warn(`[${stamp()}] ${fmtTag(tag)} WARN: ${msg}`);
  },
  error(msg, tag = "APP") {
    console.error(`[${stamp()}] ${fmtTag(tag)} ERROR: ${msg}`);
  },
};
