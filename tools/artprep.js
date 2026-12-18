// Image tools for preparing art packs: PNG reading and writing, and the edits the game's
// art needs (recolouring hulls to team colours, cropping, resizing, cutting out
// backgrounds, seamless tiles). Plain Node, no packages: used by tools/prep_kenney.js and
// tools/gemini_art.js. The game itself never reads pixels (a page opened by double-click
// isn't allowed to), so every edit happens here, ahead of time.
'use strict';
const fs = require('fs');
const zlib = require('zlib');

// ---- PNG ------------------------------------------------------------------------------------
// An image is { w, h, data }: data holds RGBA bytes, row by row.
const make = (w, h) => ({ w, h, data: Buffer.alloc(w * h * 4) });

function decodePNG(buf) {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG file');
  let pos = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12]; }
    else if (type === 'PLTE') palette = d;
    else if (type === 'tRNS') trns = d;
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8) throw new Error(`PNG not supported (bit depth ${depth})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!ch) throw new Error('PNG colour type ' + ctype + ' not supported');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const img = make(w, h), out = img.data;
  let at = 0;
  // One (sub-)image of pw x ph pixels, each placed at (x0 + x*dx, y0 + y*dy).
  const pass = (pw, ph, x0, y0, dx, dy) => {
    if (!pw || !ph) return;
    const stride = pw * ch;
    let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[at];
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
        let v = raw[at + 1 + i];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[i] = v & 255;
      }
      at += stride + 1;
      for (let x = 0; x < pw; x++) {
        const o = ((y0 + y * dy) * w + x0 + x * dx) * 4, s = x * ch;
        if (ctype === 6) { out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2]; out[o + 3] = cur[s + 3]; }
        else if (ctype === 2) { out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2]; out[o + 3] = 255; }
        else if (ctype === 0) { out[o] = out[o + 1] = out[o + 2] = cur[s]; out[o + 3] = 255; }
        else if (ctype === 4) { out[o] = out[o + 1] = out[o + 2] = cur[s]; out[o + 3] = cur[s + 1]; }
        else { const k = cur[s]; out[o] = palette[k * 3]; out[o + 1] = palette[k * 3 + 1]; out[o + 2] = palette[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
      }
      [prev, cur] = [cur, prev];
    }
  };
  if (!interlace) pass(w, h, 0, 0, 1, 1);
  else {
    // Adam7: seven passes over a repeating 8 x 8 grid.
    for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) {
      pass(Math.ceil((w - x0) / dx), Math.ceil((h - y0) / dy), x0, y0, dx, dy);
    }
  }
  return img;
}

const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(img) {
  const { w, h, data } = img, stride = w * 4, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const at = y * (stride + 1);
    raw[at] = 1;   // "Sub" filter: smaller files for smooth art
    for (let i = 0; i < stride; i++) raw[at + 1 + i] = (data[y * stride + i] - (i >= 4 ? data[y * stride + i - 4] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// PNG, or JPEG (what Gemini sends back, whatever was asked for) through the jpeg-js package.
function decodeAny(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const j = require('jpeg-js').decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    return { w: j.width, h: j.height, data: Buffer.from(j.data.buffer, j.data.byteOffset, j.data.length) };
  }
  return decodePNG(buf);
}
const read = (file) => decodeAny(fs.readFileSync(file));
const write = (file, img) => fs.writeFileSync(file, encodePNG(img));

// ---- Edits ----------------------------------------------------------------------------------
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// A copy with each visible pixel's colour from fn(r, g, b, a) -> [r, g, b] (or [r, g, b, a]).
function recolour(img, fn) {
  const o = make(img.w, img.h), s = img.data, d = o.data;
  for (let i = 0; i < s.length; i += 4) {
    d[i + 3] = s[i + 3];
    if (!s[i + 3]) continue;
    const c = fn(s[i], s[i + 1], s[i + 2], s[i + 3]);
    d[i] = clamp255(c[0]); d[i + 1] = clamp255(c[1]); d[i + 2] = clamp255(c[2]);
    if (c.length > 3) d[i + 3] = clamp255(c[3]);
  }
  return o;
}

// A hull's tracks: the dark browns and greys (every channel under 80) keep their colour.
const isTrack = (r, g, b) => r < 80 && g < 80 && b < 80;
// The main paint's brightness: the most common non-track one.
function paintLum(img) {
  const s = img.data, hist = new Map();
  for (let i = 0; i < s.length; i += 4) {
    if (s[i + 3] < 200 || isTrack(s[i], s[i + 1], s[i + 2])) continue;
    const k = Math.round(lum(s[i], s[i + 1], s[i + 2]) / 4);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  let best = 30, n = -1;
  for (const [k, v] of hist) if (v > n) { n = v; best = k; }
  return best * 4 || 120;
}
// Team colour by brightness (shading kept); `keep` of the old colour stays (steel designs).
function teamPaint(team, ref, keep = 0) {
  return (r, g, b) => {
    if (isTrack(r, g, b)) return [r, g, b];
    const k = lum(r, g, b) / ref;
    return [0, 1, 2].map((i) => team[i] * k * (1 - keep) + [r, g, b][i] * keep);
  };
}
// Wrecks: charred grey, tracks darker still.
const wreckPaint = (r, g, b) => { const l = lum(r, g, b) * (isTrack(r, g, b) ? 0.6 : 0.42); return [l + 20, l + 17, l + 14]; };

// Crop to the pixels with alpha above `min`.
function trim(img, min = 24) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.data[(y * img.w + x) * 4 + 3] > min) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return img;
  return crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}
function crop(img, x0, y0, w, h) {
  const o = make(w, h);
  for (let y = 0; y < h; y++) img.data.copy(o.data, y * w * 4, ((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4);
  return o;
}
function rotate180(img) {
  const o = make(img.w, img.h), n = img.w * img.h;
  for (let i = 0; i < n; i++) img.data.copy(o.data, (n - 1 - i) * 4, i * 4, i * 4 + 4);
  return o;
}
// Resize by averaging the area each new pixel covers (alpha-weighted, so no dark fringes).
function resize(img, tw, th) {
  tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
  const o = make(tw, th), sx = img.w / tw, sy = img.h / th, s = img.data;
  for (let y = 0; y < th; y++) {
    const fy0 = y * sy, fy1 = fy0 + sy;
    for (let x = 0; x < tw; x++) {
      const fx0 = x * sx, fx1 = fx0 + sx;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let yy = Math.floor(fy0); yy < Math.min(img.h, Math.ceil(fy1)); yy++) {
        const wy = Math.min(yy + 1, fy1) - Math.max(yy, fy0);
        for (let xx = Math.floor(fx0); xx < Math.min(img.w, Math.ceil(fx1)); xx++) {
          const wgt = wy * (Math.min(xx + 1, fx1) - Math.max(xx, fx0)), i = (yy * img.w + xx) * 4, al = s[i + 3] * wgt;
          r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; wsum += wgt;
        }
      }
      const i = (y * tw + x) * 4;
      if (a > 0) { o.data[i] = clamp255(r / a); o.data[i + 1] = clamp255(g / a); o.data[i + 2] = clamp255(b / a); }
      o.data[i + 3] = clamp255(a / (wsum || 1));
    }
  }
  return o;
}
// Shrink (never enlarge) to fit inside maxW x maxH, keeping the shape.
function fit(img, maxW, maxH) {
  const k = Math.min(1, maxW / img.w, maxH / img.h);
  return k >= 1 ? img : resize(img, img.w * k, img.h * k);
}

// Backgrounds. AI image models can't make transparent pictures, so the prompts ask for a
// flat background that these cut out:
//   magenta  solid things on #FF00FF: magenta becomes transparent, and the pink fringe
//            along the edges is taken out of the colours that stay
//   glow     fire, flashes and white smoke on black: brightness becomes opacity
//   ink      dark smoke and tread prints on white: darkness becomes opacity
function keyMagenta(img) {
  return recolour(img, (r, g, b, a) => {
    const m = Math.min(r, b) - g;                       // how magenta: 255 for #FF00FF
    const keep = m <= 60 ? 1 : m >= 150 ? 0 : 1 - (m - 60) / 90;
    const spill = Math.max(0, m) * (1 - keep * 0.6);
    return [r - spill, g, b - spill, a * keep];
  });
}
function keyGlow(img) {
  return recolour(img, (r, g, b, a) => {
    const k = Math.max(r, g, b) / 255;
    return k < 0.03 ? [0, 0, 0, 0] : [r / k, g / k, b / k, a * k];
  });
}
function keyInk(img) {
  return recolour(img, (r, g, b, a) => {
    const k = 1 - Math.min(r, g, b) / 255;
    if (k < 0.03) return [0, 0, 0, 0];
    const un = (c) => (c - 255 * (1 - k)) / k;   // the colour before it was laid over white
    return [un(r), un(g), un(b), a * k];
  });
}
// Make a ground texture repeat without a seam: its middle stays, and its edges fade into a
// copy shifted half a tile (whose edges already line up all round).
function seamless(img) {
  const { w, h } = img, o = make(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.abs(x / w - 0.5) * 2, dy = Math.abs(y / h - 0.5) * 2;
    const t = Math.min(1, Math.max(0, (Math.max(dx, dy) - 0.55) / 0.4));   // 0 inside, 1 at the edge
    const i = (y * w + x) * 4, j = (((y + h / 2) % h) * w + ((x + w / 2) % w)) * 4;
    for (let c = 0; c < 4; c++) o.data[i + c] = clamp255(img.data[i + c] * (1 - t) + img.data[j + c] * t);
  }
  return o;
}

// Keep the main shape: the largest patch of solid pixels, and any other patch at least `share`
// of its size (a cluster of rocks); drop specks and stray lines left round a cut-out.
function keepLargest(img, share = 0.15, min = 40) {
  const { w, h, data } = img, n = w * h, label = new Int32Array(n).fill(-1), sizes = [];
  const stack = [];
  for (let i = 0; i < n; i++) {
    if (label[i] !== -1 || data[i * 4 + 3] <= min) continue;
    const id = sizes.length;
    let size = 0;
    label[i] = id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      size++;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && label[q] === -1 && data[q * 4 + 3] > min) { label[q] = id; stack.push(q); }
      }
    }
    sizes.push(size);
  }
  if (sizes.length < 2) return img;
  const big = Math.max(...sizes), keep = sizes.map((s) => s >= big * share);
  const o = { w, h, data: Buffer.from(data) };
  // Faint pixels (alpha at or under `min`) go with the nearest kept shape: keep them only
  // next to a kept solid pixel, so soft edges stay and faint specks go.
  for (let i = 0; i < n; i++) {
    const l = label[i];
    if (l >= 0) { if (!keep[l]) o.data[i * 4 + 3] = 0; continue; }
    if (!data[i * 4 + 3]) continue;
    const x = i % w, y = (i - x) / w;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { const m = label[yy * w + xx]; if (m >= 0 && keep[m]) near = true; }
    }
    if (!near) o.data[i * 4 + 3] = 0;
  }
  return o;
}

module.exports = { make, decodePNG, decodeAny, keepLargest, encodePNG, read, write, lum, recolour, isTrack, paintLum, teamPaint, wreckPaint, trim, crop, rotate180, resize, fit, keyMagenta, keyGlow, keyInk, seamless };
