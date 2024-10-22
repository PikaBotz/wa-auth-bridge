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

//app.get('/update-session', (req, res) => {
//    res.sendFile(path.join(__path, '/public/updateSession.html'));
//});

//let updateSession = require('./updateSession');
//app.use('/sid', updateSession);

let qrCode = require('./qr');
app.use('/qr-code', qrCode);

let pair = require('./pair');
app.use('/code', pair);

let getsession = require('./getsession');
app.use('/getsession', getsession);

app.get('/', (req, res) => { console.log('workinh');
    const indexFiles = ['index.html', 'index2.html', 'index3.html', 'index4.html'];
    const randomIndex = Math.floor(Math.random() * indexFiles.length);
    const selectedFile = indexFiles[randomIndex]; console.log(selectedFile);
    res.sendFile(path.join(__dirname, '/public', selectedFile));
});

app.listen(PORT, () => {
    console.log('Server running on http://localhost:' + PORT);
});

module.exports = app;
