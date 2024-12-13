const axios = require('axios');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const express = require('express');
let router = express.Router();

let process = 0;
let owner = 'PikaBotz';
let repo = 'Anya_v2-MD';
const foldername = 'temp';

async function fetchLatestCommit(req) {
  if (req.query.owner) owner = req.query.owner;
  if (req.query.repo) repo = req.query.repo;

  try {
    const { data: branches } = await axios.get(`https://api.github.com/repos/${owner}/${repo}/branches`, {
      headers: { 'User-Agent': 'Node.js' },
    });
    process = 5;
    const __latest = branches.find(branch => branch.name === 'master' || branch.name === 'main');
    if (!__latest) throw new Error('No suitable branch found (master or main).');
    const __brName = __latest.name;
    const __brCommit = __latest.commit.sha;
    const filename = `${repo}-${__brName}-${__brCommit}.zip`;
    const zipPath = path.join(__dirname, foldername, filename);
    if (fs.existsSync(zipPath)) {
      return { filepath: zipPath, __brCommit };
    }
    process = 8;
    fs.readdirSync(foldername).forEach(file => {
      const filePath = path.join(foldername, file);
      const stat = fs.lstatSync(filePath);
      if (stat.isDirectory()) {
        fs.rmSync(filePath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(filePath);
      }
    });
    process = 15;
    const zipDownloadUrl = `https://github.com/${owner}/${repo}/archive/refs/heads/${__brName}.zip`;
    const writer = fs.createWriteStream(zipPath);
    const response = await axios({
      url: zipDownloadUrl,
      method: 'GET',
      responseType: 'stream',
    });
    process = 30;
    response.data.pipe(writer);
    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
    process = 45;
    const extractPath = path.join(__dirname, foldername, 'extracted');
    if (fs.existsSync(extractPath)) {
      fs.rmSync(extractPath, { recursive: true, force: true });
    }
    fs.mkdirSync(extractPath);
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(extractPath, true);
    process = 65;
    const targetFolder = path.join(extractPath, `${repo}-${__brName}`);
    if (!fs.existsSync(targetFolder)) {
      throw new Error(`Target folder ${targetFolder} does not exist.`);
    }
    process = 78;
    const newZipPath = path.join(__dirname, foldername, `${repo}-${__brName}-latest.zip`);
    const newZip = new AdmZip();
    newZip.addLocalFolder(targetFolder);
    newZip.writeZip(newZipPath);
    process = 100;
    return { filepath: newZipPath, __brCommit };
  } catch (error) {
    console.error(`Error fetching data: ${error.message}`);
    throw error;
  }
}

router.get('/', async (req, res) => {
  try {
    if (res.headersSent) {
    const result = await fetchLatestCommit(req);
      console.log("Send Zip headers already sent, skipping response");
      return;
    }
    const result = await fetchLatestCommit(req);
    req.on('aborted', () => {
      console.log("Request aborted by the client for /getzip.");
    });
    process = 0;
    res.download(result.filepath, (err) => {
      if (err) {
        if (!res.headersSent) {
          console.error(`Error sending file: ${err}`);
          res.status(500).send("Error downloading the file. Error: " + err);
        } else {
          console.error("Error occurred after headers were sent:", err.message);
        }
      }
    });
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
  }
});

router.get('/check', async (req, res) => {
  try {
    return res.status(200).json({
      status: true,
      code: 200,
      creator: '@PikaBotz',
      process
    });
  } catch (err) {
    res.status(500).json({
      status: false,
      code: 500,
      creator:'@PikaBotz',
      process: 0
    });
  }
});

module.exports = router;
