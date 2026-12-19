// dl-server.js — sirf Video Downloader ka server (WhatsApp bot ke bina)
const express = require('express');
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
require('./lib/dl').mount(app);
app.get('/health', (req, res) => res.json({ ok: true }));
app.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Downloader server chal raha hai, port', process.env.PORT || 3000));
