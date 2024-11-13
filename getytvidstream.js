const express = require('express');
const { exec } = require('child_process');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const { PassThrough } = require('stream');
const path = require('path');
const fs = require('fs');
const router = express.Router();

// Function to download audio using aria2
// Function to stream video directly
function getVideoStream(url) {
  return axios({
    url,
    method: 'GET',
    responseType: 'stream',
  }).then(response => response.data);
}

// Function to get audio stream and process it with ffmpeg
async function getProcessedAudioStream(url, outputPath) {
  const audioStream = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
  }).then(response => response.data);

  return new Promise((resolve, reject) => {
    ffmpeg(audioStream)
      .audioFrequency(44100)
      .audioChannels(2)
      .audioBitrate(128)
      .audioCodec('libmp3lame')
      .audioQuality(5)
      .toFormat('mp3')
      .save(outputPath)
      .on('end', () => {
        console.log('Audio processing complete!');
        resolve(outputPath);
      })
      .on('error', (err) => {
        reject(`Error processing audio: ${err}`);
      });
  });
}

// Function to merge audio and video, streaming output to the client
async function streamMergedMedia(req, res, videoUrl, audioUrl) {
  const audioFilePath = path.join(__dirname, 'processed_audio.mp3'); // Local path for processed audio

  try {
    // Step 1: Process the audio directly with ffmpeg
    await getProcessedAudioStream(audioUrl, audioFilePath);

    // Step 2: Get video stream from URL
    const videoStream = await getVideoStream(videoUrl);

    // Step 3: Merge and stream to the client
    const ffmpegProcess = ffmpeg()
      .input(videoStream)
      .input(audioFilePath)
      .audioCodec('aac')
      .videoCodec('copy')
      .format('mp4')
      .on('start', () => {
        console.log('Started merging and streaming...');
      })
      .on('end', () => {
        console.log('Streaming complete');
        fs.unlinkSync(audioFilePath); // Clean up processed audio file
      })
      .on('error', (err) => {
        console.error('Error during merging:', err);
        fs.unlinkSync(audioFilePath); // Clean up on error
        res.status(500).send('Error processing the media');
      });

    res.setHeader('Content-Type', 'video/mp4');
    const passThrough = new PassThrough();
    ffmpegProcess.pipe(passThrough);
    passThrough.pipe(res);

  } catch (error) {
    console.error('Error setting up streams:', error);
    res.status(500).send('Error initializing media streams');
  }
}


router.get('/', async (req, res) => {
const videoUrl = 'https://redirector.googlevideo.com/videoplayback?expire=1731504918&ei=tlY0Z8nwJurBsfIP0vvekQs&ip=209.141.44.95&id=o-AO9YxkgIE47Ytwjy7hwv4TFrRXbnSMGNzyUnb2zCBCrw&itag=397&aitags=133%2C134%2C135%2C136%2C137%2C160%2C242%2C243%2C244%2C247%2C248%2C278%2C394%2C395%2C396%2C397%2C398%2C399&source=youtube&requiressl=yes&xpc=EgVo2aDSNQ%3D%3D&met=1731483318%2C&mh=go&mm=31%2C29&mn=sn-a5msenes%2Csn-a5mekndz&ms=au%2Crdu&mv=m&mvi=5&pl=19&rms=au%2Cau&initcwndbps=1250000&siu=1&bui=AQn3pFQi7BPYJt5xE9Rde64FvAxBecLyHc9OP_QZMSR8oeUrwCM9W9v8yi6m6OxP11wngdyw-g&spc=qtApAYTw5fH8vqYCWw_Jxtk6P1XP7EEo74EQ2E37WXKb6_9avxxtroZ1iwRCTP0q_0XlBmSk8A&vprv=1&c=WEB&svpuc=1&mime=video%2Fmp4&ns=PRG2S-oubRViBRiQa9KGnygQ&rqh=1&gir=yes&clen=18260756&dur=289.960&lmt=1705845956835618&mt=1731482944&fvip=3&keepalive=yes&fexp=51299154%2C51312688%2C51326932&sefc=1&txp=4537434&n=FjlCzpa4GiKsqA&sparams=expire%2Cei%2Cip%2Cid%2Caitags%2Csource%2Crequiressl%2Cxpc%2Csiu%2Cbui%2Cspc%2Cvprv%2Cc%2Csvpuc%2Cmime%2Cns%2Crqh%2Cgir%2Cclen%2Cdur%2Clmt&lsparams=met%2Cmh%2Cmm%2Cmn%2Cms%2Cmv%2Cmvi%2Cpl%2Crms%2Cinitcwndbps&lsig=AGluJ3MwRQIhAO5QBq3N0dIZdWQ6VcX1DnvTInAAA0q46l_I6m0p6qCkAiBt31BPE-F7qqpeP3NMWlnOamr5gvl-sGHIzb2ANns-PQ%3D%3D&sig=AJfQdSswRAIgGKiZZVp8eUL4AKdGiUzqR3Jjt7nnl1qI3695PwwSiIkCIHMe1GGmHMTFm6vnwwZipaD768NmM6EX_f9mTJ5OAOZa&pot=MlsqoywalTtSZiqbFZYBO4phaxK1oV-rGBFW2IvPFSDkgBqhlJsDOgsc3IbLG3X9R4LP06kC_88ZOtd8ZiA4kLFYB7rG7z1XkDcBTWmV4m8XWl5spvw1aonttpuD&range=0-';  // Replace with actual video URL
const audioUrl = 'https://rr8---sn-gwpa-b506.googlevideo.com/videoplayback?expire=1731512135&ei=53I0Z9GCNpGE6dsPyZCZ2Aw&ip=84.158.115.125&id=o-AKKyIxuUSzUe2jgpIVZ9zYpBOBgDrAMu7N8Q6Jr9S2Sc&itag=140&source=youtube&requiressl=yes&xpc=EgVo2aDSNQ%3D%3D&rms=au%2Cau&bui=AQn3pFRt8udpzIPSomA34cVLLfGaIHtwb4HQ5hRL29Q2K8uvaPLoJMrRkmPzfK8o0t1B-0I9spnUMpvY&spc=qtApAW5QnWFqzcE-FzrTMm_MRMIHvmSh4q-N7ZT1lOIIpEImOgpWtb3HpRf8&vprv=1&svpuc=1&mime=audio%2Fmp4&ns=SneuGHH11mbcPn0LtmxlP8cQ&rqh=1&gir=yes&clen=4694736&dur=290.017&lmt=1705789927200494&keepalive=yes&fexp=24350590,24350655,24350675,24350705,24350737,24350784,51299154,51312688,51326932&c=MWEB&sefc=1&txp=4532434&n=JwUJKnUkthbNvA&sparams=expire%2Cei%2Cip%2Cid%2Citag%2Csource%2Crequiressl%2Cxpc%2Cbui%2Cspc%2Cvprv%2Csvpuc%2Cmime%2Cns%2Crqh%2Cgir%2Cclen%2Cdur%2Clmt&sig=AJfQdSswRQIgDJ6Rvxd5Zc7QHPt8Tp4LseQmjjd5EbNtLisPn5jlCZcCIQDeG8pKpsZ0d7ynZWI_zUrBrs5VeEeMSBes9TJw4usPNA%3D%3D&title=%22Raftaarein%22+Song+With+Lyrics+%7C+Ra.One+%7C+Shahrukh+Khan%2C+Kareena+Kapoor&redirect_counter=1&rm=sn-h0jer7l&rrc=104&req_id=282703f5d1a7a3ee&cms_redirect=yes&ipbypass=yes&met=1731494213,&mh=go&mip=2409:40e6:213:a0e5:8000::&mm=31&mn=sn-gwpa-b506&ms=au&mt=1731493746&mv=m&mvi=8&pl=36&lsparams=ipbypass,met,mh,mip,mm,mn,ms,mv,mvi,pl,rms&lsig=AGluJ3MwRgIhAMDeIbQ9I7XjeQUQY8sshurj4ywVW1zg_nANDAa3LYQQAiEA2Q0gmCZGBYJX9n1uQ79KqyDVTvn4J_ihNEmK6csdLYw%3D';  // Replace with actual audio URL
// Example usage in an Express route
  streamMergedMedia(req, res, videoUrl, audioUrl);
});

module.exports = router;
