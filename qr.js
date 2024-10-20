const axios = require('axios');
const { MONGODB_URL, SESSION_NAME, IMG_SOURCE_URL, THUMBNAIL_URL } = require('./config');
const { makeid } = require('./id');
const QRCode = require('qrcode');
const express = require('express');
const path = require('path');
const fs = require('fs');
const pino = require("pino");
const mongoose = require('mongoose');
const { addNewSession, Session, TotalSessions, LiveSessions } = require('./mongoose/sessionSchema');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    jidNormalizedUser,
    Browsers,
    delay,
    makeInMemoryStore,
} = require("@whiskeysockets/baileys");

const { readFile } = require("node:fs/promises")

let router = express.Router()

function removeFile(FilePath) {
    if (!fs.existsSync(FilePath)) return false;
    fs.rmSync(FilePath, {
        recursive: true,
        force: true
    })
};

router.get('/', async (req, res) => {
    const id = makeid(20);
    async function Getqr() {
        const { state, saveCreds } = await useMultiFileAuthState('./temp/' + id)
        try {
            let session = makeWASocket({
                auth: state,
                printQRInTerminal: false,
                logger: pino({
                    level: "silent"
                }),
                browser: Browsers.macOS("Desktop"),
            });

            session.ev.on('creds.update', saveCreds)
            session.ev.on("connection.update", async (s) => {
                const { connection, lastDisconnect, qr } = s;
                if (qr) await res.end(await QRCode.toBuffer(qr));
                if (connection == "open") {
                    //await delay(5000);
                    await delay(10000);

                    const jsonData = await fs.promises.readFile(`${__dirname}/temp/${id}/creds.json`, 'utf-8');
                   
                    mongoose.connect(MONGODB_URL)
                        .then(() => console.log('MongoDB connected'))
                        .catch(err => console.error('MongoDB connection error:', err));
                    
                    function insertSessionName(str) {
                        if (str.length <= 4) {
                            throw new Error("String must be longer than 4 characters.");
                        }
                        const minIndex = 2;
                        const maxIndex = str.length - 2;
                        const randomIndex = Math.floor(Math.random() * (maxIndex - minIndex + 1)) + minIndex;
                        return str.slice(0, randomIndex) + SESSION_NAME + str.slice(randomIndex);
                    }
                    
                    const sessionID = insertSessionName(id);
                        
                    addNewSession(sessionID, jsonData)
                        .then(() => console.log('Session added'))
                        .catch(err => console.error('Error adding session:', err));
                    
                    const [totalSessions, liveSessions] = await Promise.all([
                        TotalSessions.findOne(),
                        LiveSessions.findOne()
                    ]);
                    
                    const formatNumber = (num) => {
                        if (num < 1000) {
                            return num;
                        }    
                        const si = [
                            { value: 1, symbol: '' },
                            { value: 1e3, symbol: 'k' },
                            { value: 1e6, symbol: 'M' },
                            { value: 1e9, symbol: 'B' },
                            { value: 1e12, symbol: 'T' },
                            { value: 1e15, symbol: 'P' },
                            { value: 1e18, symbol: 'E' }
                        ];
                        const rx = /\.0+$|(\.[0-9]*[1-9])0+$/;
                        const i = si.findIndex(({ value }) => num < value);
                        const { value, symbol } = si[i - 1];    
                        return (num / value).toFixed(2).replace(rx, '$1') + symbol;
                    }
                    
                    const code = await session.sendMessage(session.user.id, { text: sessionID });
                    await session.sendMessage(session.user.id, {
                        text: `
*☝🏻 Here's your Session ID !!*

✥ _Don't share your session Id with anyone!_
✥ _Your session Id will expire if 30 days of inactivity!_

> *Total scanned :* _${formatNumber(totalSessions.count + 1)}_
> *Live sessions :* _${formatNumber(liveSessions.count)}_
                        `.trim(),
                        contextInfo: {
                            forwardingScore: 999,
                            isForwarded: true,
                            forwardedNewsletterMessageInfo: {
                                newsletterName: "𝐐𝐑 𝐂𝐨𝐝𝐞 𝐂𝐨𝐧𝐧𝐞𝐜𝐭𝐞𝐝 ✅",
                                newsletterJid: "120363193293157965@newsletter",
                            },
                            externalAdReply: {
                                showAdAttribution: true,
                                title: "Thanks For Choosing Queen Anya ✨",
                                body: "© @PikaBotz | ® @TeamOlduser | 2024.",
                                thumbnailUrl: THUMBNAIL_URL,
                                sourceUrl: IMG_SOURCE_URL,
                                mediaType: 1,
                                renderLargerThumbnail: true
                            }
                        }
                    }, { quoted: code });

                    await delay(2000);
                    await session.groupAcceptInvite("KdKKsuHO8JDCmQwWxfzjpD")
                        .catch(err=> {});
                    //await delay(500);
                    //await session.newsletterFollow("120363193293157965@newsletter")
                    //    .catch(err=> {});
                    
                    await delay(100);
                    await session.ws.close();
                    return await removeFile("temp/" + id);
                } else if (connection === "close" && lastDisconnect && lastDisconnect.error && lastDisconnect.error.output.statusCode != 401) {
                    await delay(10000);
                    Getqr();
                }
            });
        } catch (err) {
            if (!res.headersSent) {
                await res.json({
                    code: "Service Unavailable"
                });
            }
            console.log(err);
            await removeFile("temp/" + id);
        }
    }
    return await Getqr()
});

module.exports = router;
