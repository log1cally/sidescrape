// The footage recorder's local server (tools/footage/README.md): serves the game, and
// saves what the recorder page sends into media/footage/. Listens on 127.0.0.1 only.
//
//   node tools/footage/server.js [port]      (default 8765)
//
//   GET  /record             the game page with the recorder added (tools/footage/recorder.js)
//   GET  /<file>             any file under sidescrape/
//   POST /save/write?name=&pos=   bytes for media/footage/<name>.part at that position
//   POST /save/done?name=         renames <name>.part to <name>
//   POST /save/text?name=         a text file in media/footage/ (clip notes, logs)
//   POST /log                     a progress line, printed and added to media/footage/progress.log
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'media', 'footage');
const PORT = +process.argv[2] || 8765;
fs.mkdirSync(OUT, { recursive: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.css': 'text/css', '.mp4': 'video/mp4', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };

// A file name for media/footage/: letters, digits, dot, dash and underscore only.
const safeName = (n) => (typeof n === 'string' && /^[\w.-]{1,120}$/.test(n) && !n.startsWith('.') ? n : null);

function body(req) {
  return new Promise((ok, fail) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', fail);
  });
}

function recordPage() {
  // The game page as it is, with the recorder's scripts added. Before anything else runs,
  // the recorder takes over the frame loop (it draws each frame itself) and the screen size.
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const head = '<script src="tools/footage/takeover.js"></script>';
  const tail = '<script src="node_modules/mp4-muxer/build/mp4-muxer.js"></script>\n<script src="tools/footage/recorder.js"></script>\n<script src="tools/footage/shots.js"></script>\n<script src="tools/footage/edit.js"></script>\n';
  return html.replace('<head>', '<head>\n' + head).replace('</body>', tail + '</body>');
}

// A file sent to the browser, closed when the browser stops reading (a video player cancels
// requests when it seeks). Left open, Windows won't let the next render replace the file.
function send(stream, res) {
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// Replaces `to` with `from`, retrying for a moment if the old file is still in use.
function replace(from, to) {
  for (let i = 0; ; i++) {
    try {
      if (fs.existsSync(to)) fs.unlinkSync(to);
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (i >= 20) throw e;
      const until = Date.now() + 250;
      while (Date.now() < until) { /* wait */ }
    }
  }
}

const fds = new Map();
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const q = url.searchParams;
    if (req.method === 'POST') {
      const data = await body(req);
      if (url.pathname === '/log') {
        const line = `${new Date().toISOString().slice(11, 19)} ${data.toString('utf8')}`;
        console.log(line);
        fs.appendFileSync(path.join(OUT, 'progress.log'), line + '\n');
      } else if (url.pathname === '/save/write') {
        const name = safeName(q.get('name')), pos = Number(q.get('pos'));
        if (!name || !Number.isSafeInteger(pos) || pos < 0) throw new Error('bad write');
        const file = path.join(OUT, name + '.part');
        if (!fds.has(name)) fds.set(name, fs.openSync(file, pos === 0 || !fs.existsSync(file) ? 'w+' : 'r+'));
        fs.writeSync(fds.get(name), data, 0, data.length, pos);
      } else if (url.pathname === '/save/done') {
        const name = safeName(q.get('name'));
        if (!name) throw new Error('bad name');
        if (fds.has(name)) { fs.closeSync(fds.get(name)); fds.delete(name); }
        replace(path.join(OUT, name + '.part'), path.join(OUT, name));
        console.log(`saved media/footage/${name} (${(fs.statSync(path.join(OUT, name)).size / 1e6).toFixed(1)} MB)`);
      } else if (url.pathname === '/save/text') {
        const name = safeName(q.get('name'));
        if (!name) throw new Error('bad name');
        fs.writeFileSync(path.join(OUT, name), data);
      } else throw new Error('unknown');
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('ok');
    }
    let p = decodeURIComponent(url.pathname);
    if (p === '/record') {
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
      return res.end(recordPage());
    }
    if (p === '/') p = '/index.html';
    const file = path.resolve(ROOT, '.' + p);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end('not found');
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', size = fs.statSync(file).size;
    // Byte ranges, so a video can be played and seeked in the browser.
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      const a = m[1] ? +m[1] : Math.max(0, size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (a > b || a >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1, 'cache-control': 'no-store' });
      return send(fs.createReadStream(file, { start: a, end: b }), res);
    }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'cache-control': 'no-store' });
    send(fs.createReadStream(file), res);
  } catch (e) {
    res.writeHead(400, { 'content-type': 'text/plain' });
    res.end(String(e.message || e));
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`footage server: http://localhost:${PORT}/record (saving to media/footage/)`));
