const express = require('express');
const path = require('path');
const bodyParser = require("body-parser");

const app = express();
const __path = process.cwd();
const PORT = process.env.PORT || 8000;

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

//app.use(express.static(path.join(__path, 'public')));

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

const qrCode = require('./qr');
app.use('/qr-code', qrCode);

const pair = require('./pair');
app.use('/code', pair);

const getsession = require('./getsession');
app.use('/getsession', getsession);

const getzip = require('./getzip');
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
    console.log('Server running on http://localhost:' + PORT);
});

module.exports = app;
