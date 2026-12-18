// What's inside an MP4 from the recorder (tools/footage/README.md): each track's codec,
// sample count, duration and frame sizes, so a clip can be checked without a video player.
//   node tools/footage/mp4info.js media/footage/<file>.mp4 [--sizes]
'use strict';
const fs = require('fs');

function boxes(buf, start, end) {
  const out = [];
  for (let p = start; p + 8 <= end;) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let head = 8;
    if (size === 1) { size = Number(buf.readBigUInt64BE(p + 8)); head = 16; }
    if (size === 0) size = end - p;
    out.push({ type, start: p, end: p + size, body: p + head });
    p += size;
  }
  return out;
}
const find = (buf, list, type) => list.find((b) => b.type === type);
const kids = (buf, b, skip = 0) => boxes(buf, b.body + skip, b.end);

function info(file, showSizes) {
  const buf = fs.readFileSync(file);
  const top = boxes(buf, 0, buf.length);
  const moov = find(buf, top, 'moov');
  if (!moov) throw new Error('no moov box: the file was not finished');
  const tracks = [];
  for (const trak of kids(buf, moov).filter((b) => b.type === 'trak')) {
    const mdia = find(buf, kids(buf, trak), 'mdia');
    const mk = kids(buf, mdia);
    const mdhd = find(buf, mk, 'mdhd'), hdlr = find(buf, mk, 'hdlr');
    const v = buf[mdhd.body];
    const timescale = v === 1 ? buf.readUInt32BE(mdhd.body + 20) : buf.readUInt32BE(mdhd.body + 12);
    const duration = v === 1 ? Number(buf.readBigUInt64BE(mdhd.body + 24)) : buf.readUInt32BE(mdhd.body + 16);
    const kind = buf.toString('latin1', hdlr.body + 8, hdlr.body + 12);
    const stbl = find(buf, kids(buf, find(buf, mk, 'minf')), 'stbl');
    const sk = kids(buf, stbl);
    const stsd = find(buf, sk, 'stsd');
    const codec = buf.toString('latin1', stsd.body + 12, stsd.body + 16);
    const stsz = find(buf, sk, 'stsz');
    const fixed = buf.readUInt32BE(stsz.body + 4), n = buf.readUInt32BE(stsz.body + 8);
    const sizes = [];
    for (let i = 0; i < n; i++) sizes.push(fixed || buf.readUInt32BE(stsz.body + 12 + i * 4));
    const stss = find(buf, sk, 'stss');
    const keys = stss ? buf.readUInt32BE(stss.body + 4) : n;
    tracks.push({ kind, codec, samples: n, seconds: +(duration / timescale).toFixed(3), keyframes: keys, bytes: sizes.reduce((a, b) => a + b, 0), sizes });
  }
  for (const t of tracks) {
    const s = t.sizes, sorted = [...s].sort((a, b) => a - b);
    console.log(`${t.kind} ${t.codec}: ${t.samples} samples, ${t.seconds} s, ${t.keyframes} keyframes, ${(t.bytes / 1e6).toFixed(1)} MB, sample bytes min ${sorted[0]} median ${sorted[sorted.length >> 1]} max ${sorted[sorted.length - 1]}`);
    if (showSizes) console.log('  ' + s.slice(0, 400).join(' '));
  }
  return tracks;
}

if (require.main === module) info(process.argv[2], process.argv.includes('--sizes'));
module.exports = { info };
