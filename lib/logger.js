function stamp() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

export const log = {
  info(msg, tag = "APP") {
    console.log(`[${stamp()}] [${tag}] ${msg}`);
  },
  warn(msg, tag = "APP") {
    console.warn(`[${stamp()}] [${tag}] WARNED: ${msg}`);
  },
  error(msg, tag = "APP") {
    console.error(`[${stamp()}] [${tag}] ERROR: ${msg}`);
  },
};
