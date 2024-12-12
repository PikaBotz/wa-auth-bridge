const express = require('express');
const router = express.Router();
const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { exec } = require('child_process');
const unzipper = require('unzipper'); // For extracting the zip
const { makeid } = require('./id');
const { Readable } = require('stream');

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

async function downloadRepoZip(repoUrl) {
  const repoName = path.basename(repoUrl, '.git'); // Use repo name as a unique identifier
  const zipUrl = `https://github.com/${repoName}/archive/refs/heads/master.zip`; // Direct GitHub zip download URL
  const zipPath = `./temp-${makeid(20)}.zip`;

  const response = await axios({
    method: 'get',
    url: zipUrl,
    responseType: 'stream',
  });
  
  const writer = fs.createWriteStream(zipPath);
  response.data.pipe(writer);
  
  return new Promise((resolve, reject) => {
    writer.on('finish', () => resolve(zipPath));
    writer.on('error', reject);
  });
}

async function extractAndRezip(zipFilePath) {
  const tempFolder = `./temp-${makeid(20)}`;
  const zip = fs.createReadStream(zipFilePath).pipe(unzipper.Extract({ path: tempFolder }));
  
  return new Promise((resolve, reject) => {
    zip.on('close', () => {
      const mainFolder = fs.readdirSync(tempFolder)[0]; // Get the main folder name from the extracted contents
      const folderToZip = path.join(tempFolder, mainFolder);

      const newZipFilePath = path.join(__dirname, 'Anya_v2-MD.zip');
      const command = `zip -r ${newZipFilePath} ${folderToZip}/*`;
      exec(command, (err) => (err ? reject(err) : resolve(newZipFilePath)));
    });
    zip.on('error', reject);
  });
}

async function processRequest(req) {
  if (isProcessing) return { status: true, drive_zip: cachedDriveUrl, message: 'Returning cached URL.' };
  isProcessing = true;
  try {
    const drive = await authenticateGoogle();
    const zipFilePath = await downloadRepoZip(req.query.repo);
    const newZipFilePath = await extractAndRezip(zipFilePath);
    const driveUrl = await uploadToDrive(req, drive, newZipFilePath);
    
    fs.rmSync(zipFilePath); // Remove the downloaded zip
    fs.rmSync(newZipFilePath); // Remove the re-zipped file
    fs.rmSync(path.dirname(zipFilePath), { recursive: true }); // Clean up extracted files
    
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






/*const express = require('express');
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
*/
