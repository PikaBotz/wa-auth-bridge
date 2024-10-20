const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema({
    SessionID: String,
    creds: Object,
    lastFetched: {
        type: Date,
        default: Date.now,
        expires: 30 * 24 * 60 * 60 // 30 days in seconds
    }
});

const Session = mongoose.model('Session', sessionSchema);

const addNewSession = async (sessionID, creds) => {
    const newSession = new Session({
        SessionID: sessionID,
        creds: creds
    });
    await newSession.save();
    await TotalSessions.updateOne({}, { $inc: { count: 1 } }, { upsert: true });
    const liveCount = await Session.countDocuments();
    await LiveSessions.updateOne({}, { $set: { count: liveCount } }, { upsert: true });
};

const totalSessionsSchema = new mongoose.Schema({
    count: { type: Number, default: 0 }
});
const TotalSessions = mongoose.model('TotalSessions', totalSessionsSchema);

const liveSessionsSchema = new mongoose.Schema({
    count: { type: Number, default: 0 }
});
const LiveSessions = mongoose.model('LiveSessions', liveSessionsSchema);

module.exports = { addNewSession, Session, TotalSessions, LiveSessions };
