const { MONGODB_URL, SESSION_NAME } = require('./config');
const express = require('express');
const mongoose = require('mongoose');
const { Session } = require('./mongoose/sessionSchema');

let router = express.Router();

router.get('/', async (req, res) => {
    const id = req.query.id;
    if (!id) {
        return res.status(400).json({
            status: false,
            creator: "@PikaBotz",
            message: "Session ID not provided"
        });
    }
    if (!id.includes(SESSION_NAME)) {
        return res.status(401).json({
            status: false,
            creator: "@PikaBotz",
            message: "Unauthorised Session Id provided"
        });
    }
    try {
        await mongoose.connect(MONGODB_URL);
        const sessionId = id.replace(SESSION_NAME, '');
        const creds = await Session.findOneAndUpdate(
            { SessionID: sessionId },
            { $set: { lastFetched: Date.now() } },
            { new: true }
        );
        if (!creds) {
            return res.status(404).json({
                status: false,
                creator: "@PikaBotz",
                message: "Session not found in the database"
            });
        }
        return res.status(200).json({
            status: true,
            creator: "@PikaBotz",
            creds: creds.creds
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            status: false,
            creator: "@PikaBotz",
            message: "An error occurred while fetching the session"
        });
    }
});

module.exports = router;
