// lib/dl.js — Video downloader (yt-dlp par based). server.js isay mount karta hai.
const { spawn, execFile } = require('child_process');
const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const YTDLP = process.env.YTDLP || 'yt-dlp';
const ORIGIN = process.env.SITE_ORIGIN || '*';
const MAX_MB = parseInt(process.env.DL_MAX_MB || '200', 10);
const MAX_MIN = parseInt(process.env.DL_MAX_MIN || '30', 10);
const COOKIES = process.env.YT_COOKIES || ''; // optional: cookies.txt (Instagram/YouTube ke liye)
const CONC = parseInt(process.env.DL_CONC || '2', 10);
const PRIVATE = /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:(0\.|10\.|127\.|169\.254\.|192\.168\.))/i;

let active = 0;
const hits = new Map();
const tooMany = (ip, max, win) => {
  const now = Date.now(), a = (hits.get(ip) || []).filter((t) => now - t < win);
  a.push(now); hits.set(ip, a); return a.length > max;
};
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 600000)) hits.delete(k); }, 60000).unref();

// Sirf public http(s) links; localhost aur andruni network (SSRF) band
async function safeUrl(u) {
  let x; try { x = new URL(u); } catch (e) { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  if (process.env.ALLOW_PRIVATE !== '1') {
    const h = x.hostname.replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
    const addrs = net.isIP(h) ? [{ address: h }] : await dns.lookup(h, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((a) => PRIVATE.test(a.address))) return null;
  }
  return x.href;
}

function mount(app) {
  const cors = (req, res, next) => { res.set({ 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Expose-Headers': 'Content-Disposition' }); next(); };

  app.get('/dl/info', cors, async (req, res) => {
    if (tooMany(req.ip, 15, 600000)) return res.status(429).json({ error: 'Bohat requests. Thori der baad try karein' });
    const url = await safeUrl(String(req.query.url || ''));
    if (!url) return res.status(400).json({ error: 'Link theek nahi' });
    execFile(YTDLP, ['-J', '--no-playlist', '--no-warnings', '--socket-timeout', '15', '--extractor-retries', '2', ...(COOKIES ? ['--cookies', COOKIES] : []), url],
      { timeout: 60000, maxBuffer: 30 * 1024 * 1024 }, (err, out) => {
        if (err) return res.status(422).json({ error: 'Is link se video nahi mili (private, paid ya support nahi)' });
        let j; try { j = JSON.parse(out); } catch (e) { return res.status(422).json({ error: 'Jawab samajh nahi aaya' }); }
        if (j.is_live) return res.status(422).json({ error: 'Live stream support nahi' });
        if (j.duration && j.duration > MAX_MIN * 60) return res.status(413).json({ error: `Video ${MAX_MIN} minute se lambi hai` });
        const mx = Math.max(0, ...(j.formats || []).filter((f) => f.vcodec && f.vcodec !== 'none' && f.height).map((f) => f.height));
        const opts = [1080, 720, 480, 360].filter((h) => h <= mx).map((h) => ({ q: String(h), label: h + 'p MP4' }));
        if (!opts.length) opts.push({ q: 'best', label: 'Best quality' });
        opts.push({ q: 'audio', label: 'Audio MP3' });
        res.json({ title: j.title, thumb: j.thumbnail || '', by: j.uploader || j.channel || '', duration: Math.round(j.duration || 0), options: opts });
      });
  });

  app.get('/dl/get', cors, async (req, res) => {
    if (tooMany(req.ip, 6, 600000)) return res.status(429).send('Bohat requests. Thori der baad try karein');
    if (active >= CONC) return res.status(503).send('Server masroof hai, 1 minute baad try karein');
    const url = await safeUrl(String(req.query.url || ''));
    const q = String(req.query.q || 'best');
    if (!url || !/^(best|audio|1080|720|480|360)$/.test(q)) return res.status(400).send('Link ya quality theek nahi');
    const fmt = q === 'audio' ? 'bestaudio/best' : q === 'best' ? 'bv*+ba/b' : `bv*[height<=${q}]+ba/b[height<=${q}]`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    const clean = () => fs.rm(dir, { recursive: true, force: true }, () => {});
    const args = ['--no-playlist', '--no-warnings', '--socket-timeout', '15', '--extractor-retries', '2', ...(COOKIES ? ['--cookies', COOKIES] : []), '--max-filesize', MAX_MB + 'M',
      '--match-filter', `duration<=?${MAX_MIN * 60}`, '-f', fmt,
      ...(q === 'audio' ? ['-x', '--audio-format', 'mp3'] : ['--merge-output-format', 'mp4']),
      '-o', path.join(dir, '%(title).80B.%(ext)s'), '--print', 'after_move:filepath', url];
    active++;
    const p = spawn(YTDLP, args);
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => {});
    const kill = setTimeout(() => p.kill('SIGKILL'), 5 * 60 * 1000);
    res.on('close', () => { if (!res.writableFinished) p.kill('SIGKILL'); });
    p.on('close', (code) => {
      clearTimeout(kill); active--;
      const f = out.trim().split('\n').pop();
      if (code !== 0 || !f || !fs.existsSync(f)) { clean(); return res.status(422).send('Download nahi ho saka (file bohat bari, private ya support nahi)'); }
      res.download(f, path.basename(f), clean);
    });
  });
}
module.exports = { mount, safeUrl };
