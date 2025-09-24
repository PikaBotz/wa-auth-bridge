import express from 'express';
import path from 'path';
import bodyParser from 'body-parser';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

// ESM equivalents for __dirname and __path
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const __path = process.cwd();

const app = express();
const PORT = process.env.PORT || 8000;

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Uncomment this if you want to serve static files
// app.use(express.static(path.join(__path, 'public')));

app.get('/pair', (req, res) => {
    res.sendFile(path.join(__path, '/public/pair.html'));
});

app.get('/qr', (req, res) => {
    res.sendFile(path.join(__path, '/public/qr.html'));
});

app.get('/zip', (req, res) => {
    res.sendFile(path.join(__path, '/public/zip.html'));
});

app.get('/showcase/nsfw-images', (req, res) => {
    res.sendFile(path.join(__path, '/public/showcase/rule34xxx.html'));
});

app.get('/showcase/xvidtags', (req, res) => {
    res.sendFile(path.join(__path, '/public/showcase/xvidtags.html'));
});

app.get('/showcase/xnxxtags', (req, res) => {
    res.sendFile(path.join(__path, '/public/showcase/xnxxtags.html'));
});

// Import routes using dynamic import paths
import qrCode from './qr.js';
app.use('/qr-code', qrCode);

import pair from './pair.js';
app.use('/code', pair);

import getsession from './getsession.js';
app.use('/getsession', getsession);

import getzip from './getzip.js';
app.use('/getzip', getzip);

app.get('/', (req, res) => {
    const indexFiles = ['index.html', 'index2.html'];
    const randomIndex = Math.floor(Math.random() * indexFiles.length);
    const selectedFile = indexFiles[randomIndex];
    res.sendFile(path.join(__dirname, '/public', selectedFile));
});

app.use((req, res) => {
    res.status(404).sendFile(path.join(__path, '/public/404.html'));
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

export default app;
