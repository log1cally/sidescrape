// Puts the Suno tracks into the game: copies each MP3 as it is (or encodes the WAV at 128 kbps
// if there's no MP3), measures its loudness, and writes assets/music/music.js (the
// list the game reads: which track plays where, and its volume). Plain Node plus the lamejs
// encoder (npm install; only this tool uses it, the game doesn't).
//   node tools/music_convert.js [folder with the WAVs, default your Downloads]
// The tracks and where they play are in TRACKS below; add a line for a new one.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');

const TRACKS = [
  { file: 'Workshop at Dusk.wav', key: 'garage', name: 'workshop_at_dusk', title: 'Workshop at Dusk' },
  { file: 'Iron Weather.wav', key: 'battle', name: 'iron_weather', title: 'Iron Weather' },
  { file: 'The Yield Comes at Night.wav', key: 'harvest', name: 'the_yield_comes_at_night', title: 'The Yield Comes at Night' },
];
const KBPS = 128;
// The music's loudness at the Music: Normal setting (dB RMS), under the effects (shots sit
// near -16 dB before the game's volumes), like the synthesised music was.
const TARGET = -30;

const SRC = path.resolve(process.argv[2] || path.join(os.homedir(), 'Downloads'));
const OUT = path.join(__dirname, '..', 'assets', 'music');
fs.mkdirSync(OUT, { recursive: true });

// lamejs's own Node entry is broken (MPEGMode is not defined); its one-file build works.
const box = {};
box.window = box;
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'lamejs', 'lame.all.js'), 'utf8'), box);
const lamejs = box.lamejs;

function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), len = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') { data = b.subarray(p + 8, p + 8 + Math.min(len, b.length - p - 8)); break; }
    p += 8 + len + (len & 1);
  }
  if (!fmt || !data) throw new Error('no audio in it');
  const bytes = fmt.bits / 8, n = Math.floor(data.length / (bytes * fmt.ch)), chans = [];
  for (let c = 0; c < fmt.ch; c++) chans.push(new Float32Array(n));
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < fmt.ch; c++) {
      const o = (i * fmt.ch + c) * bytes;
      let v;
      if (fmt.tag === 3 && fmt.bits === 32) v = data.readFloatLE(o);
      else if (fmt.bits === 16) v = data.readInt16LE(o) / 32768;
      else if (fmt.bits === 24) v = data.readIntLE(o, 3) / 8388608;
      else if (fmt.bits === 32) v = data.readInt32LE(o) / 2147483648;
      else throw new Error(`${fmt.bits}-bit audio not supported`);
      chans[c][i] = v;
    }
  }
  if (chans.length === 1) chans.push(chans[0]);
  return { sr: fmt.sr, L: chans[0], R: chans[1], n };
}

// Where the sound starts and ends (10 ms windows above -55 dBFS), its loudness and peak.
function measure({ L, R, sr, n }) {
  const W = Math.round(sr / 100), lv = [];
  let peak = 0, sum = 0;
  for (let w = 0; w * W < n; w++) {
    let s = 0;
    for (let i = w * W; i < Math.min(n, (w + 1) * W); i++) {
      const m = (L[i] + R[i]) / 2;
      s += m * m;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    }
    lv.push(10 * Math.log10(s / W + 1e-12));
  }
  let a = lv.findIndex((v) => v > -55), z = lv.length - 1;
  while (z > 0 && lv[z] < -55) z--;
  if (a < 0) a = 0;
  const start = a * W, end = Math.min(n, (z + 1) * W);
  for (let i = start; i < end; i++) { const m = (L[i] + R[i]) / 2; sum += m * m; }
  return { start, end, rms: 10 * Math.log10(sum / Math.max(1, end - start)), peak: 20 * Math.log10(peak || 1e-9) };
}

function encode({ L, R, sr }, start, end) {
  const enc = new lamejs.Mp3Encoder(2, sr, KBPS), out = [], BLOCK = 1152;
  const toI16 = (x) => { const v = Math.max(-1, Math.min(1, x)); return v < 0 ? v * 32768 : v * 32767; };
  const fade = Math.round(sr * 0.02);   // 20 ms in and out, so the loop point doesn't click
  for (let i = start; i < end; i += BLOCK) {
    const m = Math.min(BLOCK, end - i), l = new Int16Array(m), r = new Int16Array(m);
    for (let k = 0; k < m; k++) {
      const j = i + k, g = Math.min(1, (j - start) / fade, (end - 1 - j) / fade);
      l[k] = toI16(L[j] * g); r[k] = toI16(R[j] * g);
    }
    const buf = enc.encodeBuffer(l, r);
    if (buf.length) out.push(Buffer.from(buf));
  }
  const last = enc.flush();
  if (last.length) out.push(Buffer.from(last));
  return Buffer.concat(out);
}

// Suno's own MP3 download is used as it is (no second encoding); the WAV is encoded only if
// there's no MP3. Either way the track is decoded to measure its loudness.
async function decodeMp3(buf) {
  const { MPEGDecoder } = await import('mpg123-decoder');
  const d = new MPEGDecoder();
  await d.ready;
  const r = d.decode(new Uint8Array(buf));
  d.free();
  const L = r.channelData[0], R = r.channelData[1] || r.channelData[0];
  return { sr: r.sampleRate, L, R, n: r.samplesDecoded };
}

(async () => {
  const list = {};
  for (const t of TRACKS) {
    const mp3File = path.join(SRC, t.file.replace(/\.wav$/i, '.mp3')), wavFile = path.join(SRC, t.file);
    let audio, mp3, from;
    if (fs.existsSync(mp3File)) { mp3 = fs.readFileSync(mp3File); audio = await decodeMp3(mp3); from = 'Suno MP3, as it is'; }
    else if (fs.existsSync(wavFile)) { audio = readWav(wavFile); from = `WAV, encoded at ${KBPS} kbps`; }
    else { console.log(`  ${t.title}: not found in ${SRC}, skipped`); continue; }
    const m = measure(audio);
    if (!mp3) mp3 = encode(audio, m.start, m.end);
    fs.writeFileSync(path.join(OUT, t.name + '.mp3'), mp3);
    const seconds = audio.n / audio.sr;
    list[t.key] = { title: t.title, file: `assets/music/${t.name}.mp3`, seconds: +seconds.toFixed(1), rms: +m.rms.toFixed(1), gain: +Math.min(1, 10 ** ((TARGET - m.rms) / 20)).toFixed(3) };
    console.log(`  ${t.title.padEnd(26)} ${seconds.toFixed(1)} s, ${m.rms.toFixed(1)} dB RMS, peak ${m.peak.toFixed(1)} dB, silence ${(m.start / audio.sr).toFixed(2)} s at the start and ${((audio.n - m.end) / audio.sr).toFixed(2)} s at the end; ${from} -> ${(mp3.length / 1048576).toFixed(1)} MB`);
  }
  fs.writeFileSync(path.join(OUT, 'music.js'),
    '// Written by tools/music_convert.js: the recorded music (Suno), where each track plays and its\n' +
    '// volume at Music: Normal. The MP3s play through <audio> elements, which a double-clicked page\n// may load. Don\'t edit by hand.\n' +
    `globalThis.SS_MUSIC = ${JSON.stringify(list, null, 1)};\n`);
  console.log(`Wrote ${Object.keys(list).length} tracks and assets/music/music.js.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
