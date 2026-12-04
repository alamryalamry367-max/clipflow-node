'use strict';
const path = require('node:path');
const {spawn} = require('node:child_process');
const {mkdtemp, rm, stat} = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const {tmpdir} = require('node:os');
const {pipeline} = require('node:stream/promises');
const cap = 64 * 1024 * 1024;
let active = 0;
function fail(res, code, message) {
  if (!res.headersSent && !res.destroyed) res.status(code).type('text').send(message);
}
function pinId(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !['pinterest.com','www.pinterest.com','br.pinterest.com'].includes(u.hostname)) return;
    return /^\/pin\/([0-9]{1,24})\/?$/.exec(u.pathname)?.[1];
  } catch {}
}
async function resolvePinId(value) {
  let url;
  try { url = new URL(value); } catch { return; }

  const readPin = u => {
    const clean = new URL(u.href);
    clean.pathname = clean.pathname.replace(/\/sent\/?$/, '/');
    return pinId(clean.href);
  };

  const direct = readPin(url);
  if (direct) return direct;

  if (url.origin !== 'https://pin.it' || url.username || url.password) return;
  const token = /^\/([A-Za-z0-9]{1,64})\/?$/.exec(url.pathname)?.[1];
  if (!token) return;

  const shortUrl = 'https://pin.it/' + token;
  const apiUrl = 'https://api.pinterest.com/url_shortener/' + token + '/redirect/';
  let target = shortUrl;

  for (let i = 0; i < 2; i++) {
    const response = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return;

    const next = new URL(location, target);
    const id = readPin(next);
    if (id) return id;
    if (i !== 0 || next.href !== apiUrl) return;
    target = apiUrl;
  }
}
async function download(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const link = new URLSearchParams(req.url.split('?')[1]).get('url');
  if (active >= 1) return fail(res, 429, 'Please try again shortly.');
  active++;
  let dir, child, timer;
  const stop = () => child?.kill('SIGKILL');
  res.once('close', stop);
  try {
    const id = await resolvePinId(link);
    if (res.destroyed) return;
    if (!id) return fail(res, 400, 'Could not resolve a public Pinterest Pin link.');
    dir = await mkdtemp(path.join(tmpdir(), 'vooxor-pin-'));
    if (res.destroyed) return;
    const output = path.join(dir, 'video.mp4');
    child = spawn(process.env.YT_DLP_BIN || 'yt-dlp', [
      '--ignore-config','--no-playlist','--no-progress','--socket-timeout','15','--retries','1',
      '--max-filesize','64M','-f','best*[ext=mp4][height>0][protocol^=http][vcodec!=?none]/bv*+ba/b','--merge-output-format','mp4','--remux-video','mp4',
      '-o',path.join(dir, 'video.%(ext)s'),'--','https://www.pinterest.com/pin/' + id + '/'
    ], {stdio:["ignore","ignore","inherit"]});
    timer = setTimeout(stop, 90000);
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (code !== 0) throw Error('Extractor failed');
    const {size} = await stat(output);
    if (!size || size > cap) throw Error('Invalid size');
    res.set({'Content-Type':'video/mp4','Content-Length':String(size),
      'Content-Disposition':'attachment; filename="pinterest-' + id + '.mp4"'});
    await pipeline(createReadStream(output), res);
  } catch {
    fail(res, 502, 'No compatible MP4 could be downloaded from this Pin.');
  } finally {
    clearTimeout(timer);
    res.removeListener('close', stop);
    try { if (dir) await rm(dir, {recursive:true,force:true}); } finally { active--; }
  }
}
module.exports = function pinterest(req, res, next) {
  const pathname = req.path.replace(/\/$/, '');
  if (pathname === '/pinterest-video-downloader' && ['GET','HEAD'].includes(req.method)) {
    return res.sendFile(path.join(__dirname,'index.html'));
  }
  if (pathname !== '/api/vooxor-pinterest/download') return next();
  if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
  download(req, res).catch(() => fail(res, 500, 'Download unavailable.'));
};
