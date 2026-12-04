const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { mkdtemp, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { pipeline } = require('node:stream/promises');
const pages = new Map([
  ['/x-video-downloader', 'en.html'], ['/ar/x-video-downloader', 'ar.html'],
  ...['hero.webp','logo.webp','icon.webp','style.css','app.js','install.js'].map(name => ['/vooxor-x-assets/'+name, 'assets/'+name])
]);
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.webp':'image/webp'};
function error(res,status,message) {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end(message);
}
let working = 0;
async function download(req,res,query) {
  const ar = query.get('lang') === 'ar';
  let post;
  try { post = new URL(query.get('url')); } catch {}
  const match = post && /^\/(?:i\/web|i|[A-Za-z0-9_]+)\/status\/(\d{1,22})(?:\/video\/\d+)?\/?$/.exec(post.pathname);
  if (!match || !['https:','http:'].includes(post.protocol) || !/^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/.test(post.hostname) || post.port || post.username || post.password)
    return error(res,400,ar?'أدخل رابط منشور فيديو عام من إكس.':'Enter a public X video post URL.');
  if (working >= 2) return error(res,429,ar?'حاول مجددًا بعد قليل.':'Please try again shortly.');
  working++;
  let dir, child, timer;
  const kill = () => child?.kill('SIGKILL');
  res.once('close',kill);
  try {
    dir = await mkdtemp(path.join(tmpdir(),'vooxor-x-'));
    if(res.destroyed) return;
    const file = path.join(dir,'video.mp4');
    child = spawn(process.env.YT_DLP_BIN || 'yt-dlp',['--ignore-config','--no-playlist','--no-progress','--socket-timeout','15','--retries','1','--max-filesize','64M','-f','best[ext=mp4][vcodec!=none][acodec!=none][protocol^=http]/best*[ext=mp4][protocol^=http][height>0][vcodec!=?none][acodec!=?none]','-o',file,'--','https://x.com/i/status/'+match[1]],{stdio:'ignore'});
    timer = setTimeout(kill,90000);
    const code = await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    clearTimeout(timer);
    if(code !== 0) throw Error();
    const info = await stat(file);
    if (!info.size || info.size > 64*1024*1024) throw Error();
    res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':info.size,'Content-Disposition':'attachment; filename="vooxor-x-'+match[1]+'.mp4"','Cache-Control':'no-store'});
    await pipeline(fs.createReadStream(file),res);
  } catch(e) {
    error(res,502,e.code === 'ENOENT' && e.syscall?.startsWith('spawn') ? (ar?'أداة yt-dlp غير مثبتة على السيرفر.':'yt-dlp is missing on the server.') : (ar?'تعذّر تنزيل الفيديو. تأكد أن المنشور عام ويحتوي على فيديو MP4 متاح.':'Download failed. Check that the post has a public MP4 video.'));
  } finally {
    clearTimeout(timer);res.removeListener('close',kill);
    try { if(dir) await rm(dir,{recursive:true,force:true}); } finally { working--; }
  }
}

module.exports = function vooxorX(req, res, next) {
  const [raw, query] = req.url.split('?');
  const key = raw.replace(/\/$/, '');
  const file = pages.get(key);
  if (!file && key !== '/api/vooxor-x/download') return next();
  if (req.method !== 'GET' && !(file && req.method === 'HEAD')) {
    return error(res, 405, 'Method not allowed');
  }
  if (file) {
    return res.sendFile(path.join(__dirname, file), err => {
      if (err && !res.headersSent) error(res, err.statusCode || 500, 'File unavailable');
    });
  }
  download(req, res, new URLSearchParams(query))
    .catch(() => error(res, 500, 'Download unavailable'));
};
