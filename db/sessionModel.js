import mongoose from "mongoose";
import { MONGODB_DB_NAME, MONGODB_URL, SESSION_TTL_SECONDS } from "../config.js";
import { log } from "../lib/logger.js";

const sessionSchema = new mongoose.Schema(
  {
    SessionID: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    // Mixed preserves compatibility with both stringified creds and JSON objects
    creds: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    lastFetched: {
      type: Date,
      default: Date.now,
      expires: SESSION_TTL_SECONDS,
    },
  },
  { versionKey: false },
);

const totalSessionsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global" },
    count: { type: Number, default: 0 },
  },
  { versionKey: false },
);

const liveSessionsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global" },
    count: { type: Number, default: 0 },
  },
  { versionKey: false },
);

export const Session = mongoose.models.Session || mongoose.model("Session", sessionSchema);
export const TotalSessions = mongoose.models.TotalSessions || mongoose.model("TotalSessions", totalSessionsSchema);
export const LiveSessions = mongoose.models.LiveSessions || mongoose.model("LiveSessions", liveSessionsSchema);

export function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

/**
 * Consolidates any legacy duplicate counter documents inside `totalsessions` or `livesessions`
 * into a single canonical document so counts never drift across restarts or migrations.
 */
export async function reconcileCounterSingletons({
  TotalModel = TotalSessions,
  LiveModel = LiveSessions,
  SessionModel = Session,
} = {}) {
  const allTotals = await TotalModel.find({}).sort({ _id: 1 }).lean();
  const liveCount = await SessionModel.countDocuments();

  if (allTotals.length === 0) {
    await TotalModel.create({ key: "global", count: liveCount });
  } else if (allTotals.length > 1) {
    const canonical = allTotals[0];
    const mergedCount = allTotals.reduce((sum, doc) => sum + Math.max(0, Number(doc.count) || 0), 0);
    const safeTotal = Math.max(mergedCount, liveCount);
    await TotalModel.updateOne({ _id: canonical._id }, { $set: { key: "global", count: safeTotal } });
    const extraIds = allTotals.slice(1).map((d) => d._id);
    await TotalModel.deleteMany({ _id: { $in: extraIds } });
    log.info(`Merged ${allTotals.length} duplicate TotalSessions docs into canonical counter (${safeTotal}).`, "DB");
  } else {
    const canonical = allTotals[0];
    const safeTotal = Math.max(Number(canonical.count) || 0, liveCount);
    if (canonical.key !== "global" || safeTotal !== canonical.count) {
      await TotalModel.updateOne({ _id: canonical._id }, { $set: { key: "global", count: safeTotal } });
    }
  }

  const allLive = await LiveModel.find({}).sort({ _id: 1 }).lean();
  if (allLive.length === 0) {
    await LiveModel.create({ key: "global", count: liveCount });
  } else {
    await LiveModel.updateOne({ _id: allLive[0]._id }, { $set: { key: "global", count: liveCount } });
    if (allLive.length > 1) {
      await LiveModel.deleteMany({ _id: { $in: allLive.slice(1).map((d) => d._id) } });
    }
  }

  const latestTotal = (await TotalModel.findOne({}).sort({ _id: 1 }).lean())?.count || liveCount;
  return { totalPaired: latestTotal, liveSessions: liveCount };
}

/**
 * Connects Mongoose once at startup and reconciles singleton counters.
 */
export async function connectDatabase() {
  if (!MONGODB_URL) {
    throw new Error("MONGODB_URL is missing. Copy .env.example to .env and set MONGODB_URL.");
  }

  await mongoose.connect(MONGODB_URL, {
    dbName: MONGODB_DB_NAME,
    serverSelectionTimeoutMS: 8_000,
    maxPoolSize: 10,
  });

  const stats = await reconcileCounterSingletons();
  log.info(
    `MongoDB connected [db: ${MONGODB_DB_NAME}] (Total connected: ${stats.totalPaired}, Active sessions: ${stats.liveSessions}).`,
    "DB",
  );
  return stats;
}

/**
 * Atomically saves a newly paired session and increments `TotalSessions` exactly ONCE.
 *
 * Idempotency guarantee:
 *  - Uses `$setOnInsert` upsert with `includeResultMetadata: true` so duplicate `open`
 *    events for the same `SessionID` never create duplicates or double-increment totals.
 *  - Returns the exact post-increment `totalPaired` count and real-time `liveSessions`.
 */
export async function savePairedSession(
  rawSessionId,
  credsPayload,
  { SessionModel = Session, TotalModel = TotalSessions, LiveModel = LiveSessions } = {},
) {
  const id = String(rawSessionId || "").trim();
  if (!id) throw new Error("rawSessionId is required");

  const credsString = typeof credsPayload === "string" ? credsPayload : JSON.stringify(credsPayload);
  try {
    const parsed = JSON.parse(credsString);
    if (!parsed || typeof parsed !== "object") throw new Error("Credentials payload must be a JSON object");
  } catch (err) {
    throw new Error(`Invalid credentials JSON: ${err.message}`);
  }

  const now = new Date();
  const upsertRes = await SessionModel.findOneAndUpdate(
    { SessionID: id },
    {
      $setOnInsert: {
        SessionID: id,
        creds: credsString,
        createdAt: now,
      },
      $set: {
        lastFetched: now,
      },
    },
    { upsert: true, new: true, includeResultMetadata: true },
  );

  const wasInserted = Boolean(upsertRes?.lastErrorObject?.upserted);
  let totalDoc;

  if (wasInserted) {
    totalDoc = await TotalModel.findOneAndUpdate(
      {},
      { $inc: { count: 1 }, $setOnInsert: { key: "global" } },
      { upsert: true, new: true, sort: { _id: 1 } },
    ).lean();
  } else {
    totalDoc = await TotalModel.findOne({}).sort({ _id: 1 }).lean();
  }

  const liveSessions = await SessionModel.countDocuments();
  const totalPaired = Math.max(Number(totalDoc?.count) || 0, liveSessions);

  await LiveModel.findOneAndUpdate(
    {},
    { $set: { key: "global", count: liveSessions } },
    { upsert: true, sort: { _id: 1 } },
  ).catch(() => {});

  return {
    inserted: wasInserted,
    totalPaired,
    liveSessions,
  };
}

/**
 * Fetches stored session credentials by raw `SessionID` and refreshes its TTL.
 */
export async function fetchSessionByRawId(rawId, { SessionModel = Session } = {}) {
  const doc = await SessionModel.findOneAndUpdate(
    { SessionID: rawId },
    { $set: { lastFetched: new Date() } },
    { new: true },
  ).lean();
  return doc || null;
}

/**
 * Returns real-time session statistics (live count comes directly from `countDocuments()`).
 */
export async function getSessionStats({ SessionModel = Session, TotalModel = TotalSessions } = {}) {
  const [totalDoc, liveSessions] = await Promise.all([
    TotalModel.findOne({}).sort({ _id: 1 }).lean(),
    SessionModel.countDocuments(),
  ]);
  const totalPaired = Math.max(Number(totalDoc?.count) || 0, liveSessions);
  return { totalPaired, liveSessions };
}
