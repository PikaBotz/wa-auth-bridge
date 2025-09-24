import axios from 'axios';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import express from 'express';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const router = express.Router();

let owner = 'PikaBotz';
let repo = 'Anya_v2-MD';
let suffix = 'latest';
let isBusy = false;
const foldername = 'temp';

// ESM-compatible __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function fetchLatestCommit(req) {
  if (req.query.owner) owner = req.query.owner;
  if (req.query.repo) {
    const parsedRepo = req.query.repo.match(/\/([^/]+)(?:\.git)?$/);
    repo = parsedRepo ? parsedRepo[1] : req.query.repo;
  }
  if (req.query.suffix) suffix = req.query.suffix;

  try {
    const { data: branches } = await axios.get(`https://api.github.com/repos/${owner}/${repo}/branches`, {
      headers: { 'User-Agent': 'Node.js' },
    });

    const __latest = branches.find(branch => branch.name === 'master' || branch.name === 'main');
    if (!__latest) throw new Error('No suitable branch found (master or main).');

    const __brName = __latest.name;
    const __brCommit = __latest.commit.sha;
    const filename = `${repo}-${__brName}-${suffix}.zip`;
    const zipPath = path.join(__dirname, foldername, filename);

    if (fs.existsSync(zipPath)) {
      return { filepath: zipPath, __brCommit };
    }

    isBusy = true;

    // Clean temp folder
    fs.readdirSync(foldername).forEach(file => {
      const filePath = path.join(foldername, file);
      const stat = fs.lstatSync(filePath);
      if (stat.isDirectory()) {
        fs.rmSync(filePath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(filePath);
      }
    });

    // Download zip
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

    // Extract and repackage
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

    const newZipPath = path.join(__dirname, foldername, `${repo}-${__brName}-${suffix}.zip`);
    const newZip = new AdmZip();
    newZip.addLocalFolder(targetFolder);
    newZip.writeZip(newZipPath);

    isBusy = false;
    return { filepath: newZipPath, __brCommit };
  } catch (error) {
    isBusy = false;
    console.error(`Error fetching data: ${error.message}`);
    throw error;
  }
}

router.get('/', async (req, res) => {
  try {
    if (isBusy) {
      res.sendFile(path.join(__dirname, './public/zip_server_busy.html'));
      return;
    }

    if (res.headersSent) {
      const result = await fetchLatestCommit(req);
      console.log("Send Zip headers already sent, skipping response");
      return;
    }

    const result = await fetchLatestCommit(req);

    req.on('aborted', () => {
      console.log("Request aborted by the client for /getzip.");
    });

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
    isBusy = false;
    console.error("Error processing request:", error);
    if (!res.headersSent) {
      res.status(500).send("Error processing your request. Error: " + error.message);
    }
  }
});

export default router;
