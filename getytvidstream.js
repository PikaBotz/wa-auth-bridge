const express = require('express');
const { spawn } = require('child_process');
const router = express.Router();
const { makeid } = require('./id');

router.get('/', async (req, res) => {
    let id;
    if (req.query.id && req.query.quality) id = `${req.query.id}_${req.query.quality}_by_PikaBotz`;
    else id = `${makeid(20)}_by_PikaBotz`;

    // Get the video and audio URLs
    let videoUrl = req.query.vidurl;
    let audioUrl = req.query.audurl;

   // console.log('Original Video URL:', videoUrl);
  //  console.log('Original Audio URL:', audioUrl);

    // Check if both URLs are provided
    if (!videoUrl || !audioUrl) {
        return res.status(400).send('Video and audio URLs are required');
    }

    // URL encode the video and audio URLs
    //videoUrl = encodeURIComponent(videoUrl);
  //audioUrl = encodeURIComponent(audioUrl);

 //   console.log('Encoded Video URL:', videoUrl);
//    console.log('Encoded Audio URL:', audioUrl);

    res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Disposition': `attachment; filename="${id}.mp4"`
    });

    // Use ffmpeg to combine the video and audio
    const ffmpeg = spawn('ffmpeg', [
    '-protocol_whitelist', 'file,http,https,tcp,tls', // Whitelist required protocols
    '-i', videoUrl,        // Input video URL
    '-i', audioUrl,        // Input audio URL
    '-c:v', 'copy',        // Copy video codec without re-encoding
    '-c:a', 'aac',         // Set audio codec to AAC
    '-f', 'mp4',           // Output format
    '-movflags', 'frag_keyframe+empty_moov',
    'pipe:1'               // Output to stdout to stream directly to the response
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
