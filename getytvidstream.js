const express = require('express');
const { spawn } = require('child_process');
const axios = require('axios');
const router = express.Router();
const { makeid } = require('./id');

router.get('/', async (req, res) => {
    let id;
    if (req.query.id && req.query.quality) id = `${req.query.id}_${req.query.quality}_by_PikaBotz`;
    else id = `${makeid(20)}_by_PikaBotz`;
    
    const videoUrl = req.query.vidurl;
    const audioUrl = req.query.audurl;
    
    if (!videoUrl || !audioUrl) {
        return res.status(400).send('Video and audio URLs are required');
    }
    
    try {
        // Fetch video and audio streams as buffers
        const videoStream = await axios({
            url: videoUrl,
            method: 'get',
            responseType: 'stream'
        });
        
        const audioStream = await axios({
            url: audioUrl,
            method: 'get',
            responseType: 'stream'
        });

        // Set up response headers
        res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Disposition': `attachment; filename="${id}.mp4"`
        });
        
        // Spawn ffmpeg process
        const ffmpeg = spawn('ffmpeg', [
            '-protocol_whitelist', 'file,http,https,tcp,tls,pipe', // Added 'pipe' here
            '-i', 'pipe:3',        // Video input from stream
            '-i', 'pipe:4',        // Audio input from stream
            '-c:v', 'copy',        // Copy video codec without re-encoding
            '-c:a', 'aac',         // Set audio codec to AAC
            '-f', 'mp4',           // Output format
            '-movflags', 'frag_keyframe+empty_moov',
            'pipe:1'               // Output to stdout to stream directly to the response
        ], {
            stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe']
        });

        // Pipe the video and audio streams to ffmpeg
        videoStream.data.pipe(ffmpeg.stdio[3]);
        audioStream.data.pipe(ffmpeg.stdio[4]);

        // Pipe ffmpeg output to response
        ffmpeg.stdout.pipe(res);

        // Handle ffmpeg errors
        ffmpeg.stderr.on('data', (data) => {
            console.error('FFmpeg error:', data.toString());
        });

        ffmpeg.on('close', () => {
            res.end();
        });

        ffmpeg.on('error', (error) => {
            console.error('FFmpeg process error:', error);
            res.status(500).send('Error processing video');
        });
    } catch (error) {
        console.error('Error fetching streams:', error.message);
        res.status(500).send('Error fetching video or audio');
    }
});

module.exports = router;
