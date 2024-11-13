const express = require('express');
const { spawn } = require('child_process');
const router = express.Router();
const { makeid } = require('./id');

router.get('/', async (req, res) => {
    let id;
    if (req.query.id && req.query.quality) id = `${req.query.id}_${req.query.quality}_by_PikaBotz`;
    else id = `${makeid(20)}_by_PikaBotz`;
    const videoUrl = req.query.vidurl;
    const audioUrl = req.query.audurl;
console.log(videoUrl);
    console.log(audioUrl);
    if (!videoUrl || !audioUrl) {
        return res.status(400).send('Video and audio URLs are required');
    }
    res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Disposition': 'attachment; filename="combined_video.mp4"'
    });
    const ffmpeg = spawn('ffmpeg', [
        '-i', videoUrl,       // Input video URL
        '-i', audioUrl,       // Input audio URL
        '-c:v', 'copy',       // Copy video codec without re-encoding
        '-c:a', 'aac',        // Set audio codec to AAC
        '-f', 'mp4',          // Output format
        '-movflags', 'frag_keyframe+empty_moov',
        'pipe:1'              // Output to stdout to stream directly to the response
    ]);

ffmpeg.stdout.pipe(res);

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
});

module.exports = router;
