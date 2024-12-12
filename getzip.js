const express = require('express');
const router = express.Router();
const { google } = require('googleapis');
const simpleGit = require('simple-git');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { makeid } = require('./id');

const git = simpleGit();

const folderId = '1Sj055xL91lO2ua4iGw0EICeuHj4yJsr2';
const credentials = require('./assets/celtic-ego-396408-44fca25d5177.json');

let isProcessing = false;
let cachedDriveUrl = '';

async function authenticateGoogle() {
  const auth = new google.auth.GoogleAuth({
    credentials: credentials,
    scopes: ['https://www.googleapis.com/auth/drive.file'],
  });
  return google.drive({ version: 'v3', auth });
}

async function uploadToDrive(req, drive, zipFilePath) {
  const fileMetadata = { name: req.query.reponame || 'Anya_v2-MD.zip', parents: [folderId] };
  const media = { mimeType: 'application/zip', body: fs.createReadStream(zipFilePath) };
  const res = await drive.files.create({
    resource: fileMetadata,
    media: media,
    fields: 'id',
  });
  await drive.permissions.create({
    fileId: res.data.id,
    requestBody: { role: 'reader', type: 'anyone' },
  });
  return `https://drive.google.com/uc?id=${res.data.id}&export=download`;
}

async function cloneRepo(req) {
  const repoUrl = req.query.repo || 'https://github.com/PikaBotz/Anya_v2-MD.git';
  const repoFolder = `./temp-${makeid(20)}`;
  await git.clone(repoUrl, repoFolder);
  return repoFolder;
}

async function createZip(req, repoFolder) { console.log(repoFolder);
  const zipFilePath = path.join(__dirname, req.query.reponame || 'Anya_v2-MD.zip');
  const command = `zip -r ${zipFilePath} -j ${repoFolder}/*`;
  return new Promise((resolve, reject) => {
    exec(command, (err) => (err ? reject(err) : resolve(zipFilePath)));
  });
}

async function processRequest(req) {
  if (isProcessing) return { status: true, drive_zip: cachedDriveUrl, message: 'Returning cached URL.' };
  isProcessing = true;
  try {
    const drive = await authenticateGoogle();
    const repoFolder = await cloneRepo(req);
    const zipFilePath = await createZip(req, repoFolder);
    const driveUrl = await uploadToDrive(req, drive, zipFilePath);
    fs.rmSync(repoFolder, { recursive: true, force: true });
    fs.rmSync(zipFilePath);
    cachedDriveUrl = driveUrl;
    isProcessing = false;
    return { status: true, drive_zip: driveUrl, message: 'Process completed successfully.' };
  } catch (error) {
    isProcessing = false;
    console.error(error);
    return { status: false, message: 'An error occurred during processing.', error: error.message };
  }
}

router.get('/', async (req, res) => {
  const result = await processRequest(req);
  res.json(result);
});

module.exports = router;
