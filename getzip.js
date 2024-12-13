const axios = require('axios');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const express = require('express');
let router = express.Router();

let owner = 'PikaBotz';
let repo = 'Anya_v2-MD';
const foldername = 'temp';

let isProcessing = false;
let waitingQueue = [];

async function fetchLatestCommit(req) {
  if (req.query.owner) owner = req.query.owner;
  if (req.query.repo) repo = req.query.repo;

  try {
    const { data: branches } = await axios.get(`https://api.github.com/repos/${owner}/${repo}/branches`, {
      headers: { 'User-Agent': 'Node.js' },
    });
    const __latest = branches.find(branch => branch.name === 'master' || branch.name === 'main');
    if (!__latest) throw new Error('No suitable branch found (master or main).');
    const __brName = __latest.name;
    const __brCommit = __latest.commit.sha;
    const filename = `${repo}-${__brName}-${__brCommit}.zip`;
    const zipPath = path.join(__dirname, foldername, filename);

    if (fs.existsSync(zipPath)) {
      return { filepath: zipPath, __brCommit };
    }

    fs.readdirSync(foldername).forEach(file => {
      const filePath = path.join(foldername, file);
      const stat = fs.lstatSync(filePath);
      if (stat.isDirectory()) {
        fs.rmSync(filePath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(filePath);
      }
    });

    const zipDownloadUrl = `https://github.com/${owner}/${repo}/archive/refs/heads/${__brName}.zip`;
    const writer = fs.createWriteStream(zipPath);
    const response = await axios({
      url: zipDownloadUrl,
      method: 'GET',
      responseType: 'stream',
    });

    response.data.pipe(writer);
    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    const extractPath = path.join(__dirname, foldername, 'extracted');
    if (fs.existsSync(extractPath)) {
      fs.rmSync(extractPath, { recursive: true, force: true });
    }
    fs.mkdirSync(extractPath);

    const zip = new AdmZip(zipPath);
    zip.extractAllTo(extractPath, true);

    const targetFolder = path.join(extractPath, `${repo}-${__brName}`);
    if (!fs.existsSync(targetFolder)) {
      throw new Error(`Target folder ${targetFolder} does not exist.`);
    }

    const newZipPath = path.join(__dirname, foldername, `${repo}-${__brName}-latest.zip`);
    const newZip = new AdmZip();
    newZip.addLocalFolder(targetFolder);
    newZip.writeZip(newZipPath);

    return { filepath: newZipPath, __brCommit };
  } catch (error) {
    console.error(`Error fetching data: ${error.message}`);
    throw error;
  }
}

router.get('/', async (req, res) => {
  try {
    if (isProcessing) {
      console.log("Process ongoing. User is in queue.");
      res.setHeader('Content-Type', 'text/plain');
      res.write("Processing is ongoing. Please wait...\n");
      const notifyCompletion = () => {
        res.end("The zip is ready. Downloading now...");
      };
      waitingQueue.push(notifyCompletion);
      return;
    }
    isProcessing = true;
    res.setHeader('Content-Type', 'text/plain');
    res.write("Creating the zip file. Please wait...\n");
    const result = await fetchLatestCommit(req);
    res.write("The zip is ready. Downloading now...\n");
    res.download(result.filepath);
  } catch (error) {
    console.error("Error processing request:", error);
    if (!res.headersSent) {
      return res.status(500).json({
        status: false,
        code: 500,
        creator: '@PikaBotz',
        message: "Error processing your request. Error: " + error.message
      });
    }
  } finally {
    isProcessing = false;
    if (waitingQueue.length > 0) {
      const nextNotify = waitingQueue.shift();
      nextNotify();
    }
  }
});

module.exports = router;
