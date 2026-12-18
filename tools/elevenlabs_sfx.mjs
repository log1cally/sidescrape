// Makes the game's sound effects with ElevenLabs (SFX v3), several takes of each, then picks
// the best take of each by measuring them. Run from the sidescrape folder:
//   node --env-file=.env.local tools/elevenlabs_sfx.mjs            make what's missing, then pick
//   node --env-file=.env.local tools/elevenlabs_sfx.mjs --only pen,mg --takes 4   redo these
//   node tools/elevenlabs_sfx.mjs --pick                         measure and pick again (free)
//   node tools/elevenlabs_sfx.mjs --list                         the sounds and their settings
// Options: --takes 4 (takes per sound), --budget 25000 (credits it may spend this run),
//          --jobs 3 (requests at once).
// The prompts, lengths and loops come from assets/sounds/ELEVENLABS_PROMPTS.md. The key comes
// from ELEVENLABS_API_KEY (the .env.local file `elevenlabs onboard` made); never put it here.
//
// Writes:
//   tools/sfx_takes/<name>_<n>.mp3   every take, as ElevenLabs sent it (not needed to play)
//   tools/sfx_takes/report.md        each take's measurements and why the pick won
//   assets/sounds/<name>.mp3         the chosen take (two for sounds heard all the time)
//   assets/sounds/sounds.js          the chosen takes for the game: the audio, where each starts
//                                    and ends after trimming silence, and a gain that brings it
//                                    to its kind's loudness
//
// Picking without ears: every take is measured (length, silence, clipping, loudness, how fast
// it hits, whether it dies away, how steady a loop is and whether its ends meet, brightness).
// Each sound has a profile of what it should be (a gunshot hits at once and dies away; a loop
// stays level) and takes lose points for faults. Takes that sound unlike the others for the
// same prompt also lose points: the odd one out is the likeliest to be off the brief. The
// report says what each lost points for. A human should still listen to the picks.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SHEET = path.join(ROOT, 'assets', 'sounds', 'ELEVENLABS_PROMPTS.md');
const TAKES = path.join(HERE, 'sfx_takes');
const OUT = path.join(ROOT, 'assets', 'sounds');
const MODEL = 'eleven_text_to_sound_v3';
const FORMAT = 'mp3_44100_128';

// ---- The sounds ----------------------------------------------------------------------------
function readSheet() {
  const md = fs.readFileSync(SHEET, 'utf8'), out = [];
  const re = /\*\*([a-z_0-9]+)\*\*: (LOOP, )?([\d.]+) s\.[^\n]*\n```\n([\s\S]*?)\n```/g;
  let m;
  while ((m = re.exec(md))) out.push({ name: m[1], loop: !!m[2], dur: +m[3], prompt: m[4].trim() });
  return out;
}
// What each should be, for the measuring. shot: hits at once and dies away; boom: a big hit
// with a long tail; swell: builds up (whines, sirens); tonal: interface and chimes; loop:
// steady all the way. dark/bright: where its weight should sit.
const PROFILE = {
  gun_small: 'shot', gun_medium: 'shot', gun_big: 'boom', gun_huge: 'boom', mg: 'shot', flame: 'swell',
  pen: 'shot', ricochet: 'shot', nopen: 'shot', thud: 'shot', explode: 'boom', splash: 'shot',
  crunch: 'shot', woodhit: 'shot', shedfall: 'swell', hay: 'swell',
  click: 'tonal', lamp: 'tonal', win: 'tonal', lose: 'tonal', ability: 'swell', dash: 'swell', shield: 'tonal', mark: 'tonal',
  thunder: 'boom', bird: 'tonal', bell: 'tonal', owl: 'tonal', gun_distant: 'boom',
  yrotor: 'swell', yrotordown: 'shot', ystamp: 'shot', yhiss: 'shot', ypop: 'shot', ybeep: 'swell', ysiren: 'swell',
  ygrind: 'swell', yclick: 'shot', yclank: 'shot', yrumble: 'boom', ypulse: 'shot', ydrum: 'shot', yreaper: 'swell',
  ypowerup: 'swell', ypowerdown: 'shot', ysting: 'tonal', ylost: 'tonal',
};
const DARK = new Set(['gun_big', 'gun_huge', 'explode', 'thunder', 'yrumble', 'ypulse', 'engine_heavy', 'storm', 'gun_distant', 'ystamp', 'shedfall']);
const BRIGHT = new Set(['ricochet', 'yhiss', 'bird', 'yclick', 'mark', 'click', 'lamp', 'shield', 'ybeep', 'rain']);
// Heard many times a battle: keep the two best takes, so repeats differ.
const BUSY = new Set(['gun_small', 'gun_medium', 'gun_big', 'mg', 'pen', 'ricochet', 'nopen', 'thud', 'woodhit']);
// How loud each kind should sit (active part, dB RMS) before the game's own volumes.
const LOUD = { shot: -16, boom: -17, swell: -20, tonal: -22, loop: -24 };
const LOUD_BY_NAME = { click: -26, bird: -26, owl: -26, bell: -24, wind: -26, river: -26, rain: -25, engine_light: -22, engine_heavy: -22, tracks: -24 };

// ---- Measuring ------------------------------------------------------------------------------
let decoder = null;
async function decode(buf) {
  if (!decoder) {
    const { MPEGDecoder } = await import('mpg123-decoder');
    decoder = new MPEGDecoder();
    await decoder.ready;
  }
  decoder.reset && (await decoder.reset());
  const { channelData, samplesDecoded, sampleRate } = decoder.decode(new Uint8Array(buf));
  const n = samplesDecoded, mono = new Float32Array(n);
  for (const ch of channelData) for (let i = 0; i < n; i++) mono[i] += ch[i] / channelData.length;
  return { x: mono, sr: sampleRate };
}
const db = (v) => 20 * Math.log10(Math.max(v, 1e-9));
function fftMag(re) {
  // In-place radix-2 FFT of a real frame; returns magnitudes of the first half.
  const n = re.length, im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const out = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}
function measure({ x, sr }, sound) {
  const n = x.length, W = Math.round(sr * 0.01), nw = Math.floor(n / W), env = [];
  let peak = 0, clip = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; if (a >= 0.995) clip++; }
  for (let w = 0; w < nw; w++) { let s = 0; for (let i = w * W; i < (w + 1) * W; i++) s += x[i] * x[i]; env.push(db(Math.sqrt(s / W))); }
  const top = Math.max(...env), on = Math.max(top - 30, -50), keep = Math.max(top - 45, -60);
  let first = env.findIndex((v) => v > on), last = env.length - 1;
  while (last > 0 && env[last] < keep) last--;
  if (first < 0) first = 0;
  const act = env.slice(first, last + 1);
  let peakW = first;
  for (let w = first; w <= last; w++) if (env[w] > env[peakW]) peakW = w;
  const powMean = act.reduce((a, v) => a + 10 ** (v / 10), 0) / Math.max(1, act.length);
  const rms = 10 * Math.log10(powMean || 1e-12);
  const q = Math.max(1, Math.floor(act.length / 4));
  const avg = (arr) => 10 * Math.log10(arr.reduce((a, v) => a + 10 ** (v / 10), 0) / Math.max(1, arr.length) || 1e-12);
  const decay = avg(act.slice(0, q)) - avg(act.slice(-q));
  // Loops: how steady (spread of the 100 ms level), dropouts, and whether the ends meet.
  const lv = [];
  for (let w = 0; w + 10 <= env.length; w += 10) lv.push(avg(env.slice(w, w + 10)));
  const mid = lv.slice(1, -1), mean = mid.reduce((a, v) => a + v, 0) / Math.max(1, mid.length);
  const spread = Math.sqrt(mid.reduce((a, v) => a + (v - mean) ** 2, 0) / Math.max(1, mid.length));
  const dropouts = mid.filter((v) => v < mean - 20).length;
  const seam = Math.abs(avg(env.slice(0, 5)) - avg(env.slice(-5)));
  // Brightness: the spectral centroid of the loud part.
  let cs = 0, ws = 0;
  for (let s = first * W; s + 2048 <= Math.min(n, (last + 1) * W); s += 2048) {
    const fr = new Float64Array(2048);
    for (let i = 0; i < 2048; i++) fr[i] = x[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 2047));
    const mag = fftMag(fr);
    let m = 0, mw = 0;
    for (let k = 1; k < mag.length; k++) { m += mag[k]; mw += mag[k] * ((k * sr) / 2048); }
    if (m > 0) { cs += mw; ws += m; }
  }
  return {
    len: +(n / sr).toFixed(2), peak: +db(peak).toFixed(1), clip, rms: +rms.toFixed(1), crest: +(db(peak) - rms).toFixed(1),
    lead: +(first * 0.01).toFixed(2), end: +((last + 1) * 0.01).toFixed(2), attack: Math.round((peakW - first) * 10),
    decay: +decay.toFixed(1), spread: +spread.toFixed(1), dropouts, seam: +seam.toFixed(1), centroid: Math.round(ws ? cs / ws : 0),
    profile: sound.loop ? 'loop' : PROFILE[sound.name] || 'shot',
  };
}
// Points lost, with reasons.
function faults(m, sound) {
  const f = [];
  const lose = (pts, why) => { if (pts > 0.5) f.push([Math.round(pts), why]); };
  lose(Math.min(30, m.clip / 8), `clips (${m.clip} samples)`);
  if (m.rms < -38 && m.peak < -12) lose((-38 - m.rms) * 2, `very quiet (${m.rms} dB, peak ${m.peak} dB)`);
  if (m.end - m.lead < Math.min(0.25, sound.dur * 0.3)) lose(25, `almost nothing in it (${(m.end - m.lead).toFixed(2)} s of sound)`);
  if (m.lead > 0.2) lose(Math.min(10, (m.lead - 0.2) * 20), `starts late (${m.lead} s of silence, trimmed anyway)`);
  if (m.profile === 'shot') {
    if (m.attack > 40) lose(Math.min(25, (m.attack - 40) / 4), `slow to hit (${m.attack} ms to its peak)`);
    if (m.decay < 6) lose(15, `doesn't die away (${m.decay} dB)`);
    if (m.crest < 8) lose(10, `flat, not punchy (crest ${m.crest} dB)`);
  } else if (m.profile === 'boom') {
    if (m.attack > 150) lose(Math.min(20, (m.attack - 150) / 10), `slow to hit (${m.attack} ms)`);
    if (m.decay < 6) lose(10, `doesn't die away (${m.decay} dB)`);
  } else if (m.profile === 'loop') {
    if (m.spread > 3) lose(Math.min(30, (m.spread - 3) * 6), `uneven level (${m.spread} dB spread)`);
    lose(Math.min(25, m.dropouts * 6), `dropouts (${m.dropouts})`);
    if (m.seam > 2) lose(Math.min(20, (m.seam - 2) * 4), `ends don't match (${m.seam} dB)`);
  } else if (m.profile === 'tonal' && !sound.name.startsWith('ys') && m.end - m.lead > sound.dur + 0.5) {
    lose(5, 'runs long');
  }
  if (DARK.has(sound.name) && m.centroid > 3000) lose(10, `too bright for it (${m.centroid} Hz)`);
  if (BRIGHT.has(sound.name) && m.centroid < 1200) lose(10, `too dull for it (${m.centroid} Hz)`);
  return f;
}
// The odd one out among a sound's takes (by brightness, loudness, punch and attack).
function oddness(ms) {
  const feat = (m) => [Math.log2(Math.max(m.centroid, 50)), m.rms / 6, m.crest / 6, Math.log2(m.attack + 10)];
  const F = ms.map(feat), med = F[0].map((_, j) => F.map((r) => r[j]).sort((a, b) => a - b)[Math.floor(F.length / 2)]);
  return F.map((r) => Math.sqrt(r.reduce((a, v, j) => a + (v - med[j]) ** 2, 0)));
}

// ---- Making ---------------------------------------------------------------------------------
const take = (name, k) => path.join(TAKES, `${name}_${k}.mp3`);
async function streamToBuffer(stream) {
  const chunks = [];
  if (stream[Symbol.asyncIterator]) for await (const c of stream) chunks.push(Buffer.from(c));
  else { const r = stream.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(Buffer.from(value)); } }
  return Buffer.concat(chunks);
}
async function generate(client, s) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const stream = await client.textToSoundEffects.convert({
        text: s.prompt, modelId: MODEL, outputFormat: FORMAT, durationSeconds: Math.max(0.5, Math.min(30, s.dur)), promptInfluence: 0.5, loop: s.loop,
      });
      return await streamToBuffer(stream);
    } catch (e) {
      const code = e.statusCode || (e.response && e.response.status);
      if (code === 429 || code >= 500) { await new Promise((r) => setTimeout(r, 8000 * (attempt + 1))); continue; }
      throw e;
    }
  }
  throw new Error('still busy after 4 tries');
}

async function pick(sounds) {
  const lines = ['# Sound effect takes, measured', '', `Picked ${new Date().toISOString().slice(0, 16).replace('T', ' ')}. Score = 100 minus faults minus 6 x how unlike the other takes it is (at most 12). Listen to the picks: this only measures.`, ''];
  const game = {};
  for (const s of sounds) {
    const files = fs.readdirSync(TAKES).filter((f) => new RegExp(`^${s.name}_\\d+\\.mp3$`).test(f)).sort();
    if (!files.length) continue;
    const ms = [];
    for (const f of files) ms.push({ f, m: measure(await decode(fs.readFileSync(path.join(TAKES, f))), s) });
    const odd = oddness(ms.map((t) => t.m));
    ms.forEach((t, i) => {
      t.faults = faults(t.m, s);
      t.odd = files.length > 2 ? Math.min(12, Math.round(odd[i] * 6)) : 0;
      t.score = 100 - t.faults.reduce((a, [p]) => a + p, 0) - t.odd;
    });
    const ranked = [...ms].sort((a, b) => b.score - a.score);
    const keep = [ranked[0]];
    if (BUSY.has(s.name) && ranked[1] && ranked[1].score >= ranked[0].score - 15 && ranked[1].score >= 60) keep.push(ranked[1]);
    lines.push(`## ${s.name}${s.loop ? ' (loop)' : ''}`, '', `${s.prompt}`, '', '| Take | Score | Length | Loudness | Attack | Dies away | Brightness | Lost points for |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const t of ms) {
      const why = [...t.faults.map(([p, w]) => `${w} (-${p})`), t.odd ? `unlike the others (-${t.odd})` : ''].filter(Boolean).join('; ') || 'nothing';
      lines.push(`| ${t.f}${keep.includes(t) ? ' **picked**' : ''} | ${t.score} | ${t.m.end - t.m.lead > 0 ? (t.m.end - t.m.lead).toFixed(2) : t.m.len} s | ${t.m.rms} dB | ${t.m.attack} ms | ${t.m.decay} dB | ${t.m.centroid} Hz | ${why} |`);
    }
    lines.push('');
    keep.forEach((t, i) => {
      const outName = i ? `${s.name}_${i + 1}` : s.name;
      fs.copyFileSync(path.join(TAKES, t.f), path.join(OUT, outName + '.mp3'));
      const target = LOUD_BY_NAME[s.name] ?? LOUD[t.m.profile];
      game[outName] = {
        start: s.loop ? 0 : Math.max(0, +(t.m.lead - 0.01).toFixed(3)),
        end: s.loop ? t.m.len : Math.min(t.m.len, +(t.m.end + 0.05).toFixed(3)),
        gain: +Math.min(10 ** ((target - t.m.rms) / 20), 10 ** ((-1 - t.m.peak) / 20)).toFixed(3),
        loop: s.loop, score: t.score,
        data: fs.readFileSync(path.join(TAKES, t.f)).toString('base64'),
      };
    });
  }
  fs.writeFileSync(path.join(TAKES, 'report.md'), lines.join('\n'));
  const js = '// Written by tools/elevenlabs_sfx.mjs: the chosen ElevenLabs takes (MP3, base64), where each\n' +
    '// starts and ends after trimming, and the gain that sets it to its kind\'s loudness. Don\'t edit by hand.\n' +
    `globalThis.SS_SOUNDS = ${JSON.stringify(game)};\n`;
  fs.writeFileSync(path.join(OUT, 'sounds.js'), js);
  return { n: Object.keys(game).length, kb: Math.round(js.length / 1024) };
}

(async () => {
  const args = process.argv.slice(2), has = (f) => args.includes('--' + f);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const sounds = readSheet();
  fs.mkdirSync(TAKES, { recursive: true });
  if (has('list')) {
    for (const s of sounds) console.log(`${s.name.padEnd(14)} ${s.loop ? 'loop ' : '     '}${String(s.dur).padStart(4)} s  ${s.prompt.slice(0, 80)}`);
    console.log(`${sounds.length} sounds.`);
    return;
  }
  if (!has('pick')) {
    if (!process.env.ELEVENLABS_API_KEY) { console.log('No ELEVENLABS_API_KEY: run with  node --env-file=.env.local tools/elevenlabs_sfx.mjs'); process.exit(1); }
    const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');
    const client = new ElevenLabsClient();
    const takes = +opt('takes', 4), budget = +opt('budget', 25000), jobs = +opt('jobs', 3);
    const only = opt('only', null) ? opt('only').split(',') : null;
    const todo = [];
    for (const s of sounds) {
      if (only && !only.includes(s.name)) continue;
      for (let k = 1; k <= takes; k++) if (only || !fs.existsSync(take(s.name, k))) todo.push({ s, k });
    }
    const credits = async () => { const u = await client.user.subscription.get(); return { used: u.characterCount, limit: u.characterLimit }; };
    const c0 = await credits();
    console.log(`${todo.length} takes to make. Credits: ${c0.used} of ${c0.limit} used.`);
    if (!todo.length) { /* nothing new */ } else {
      // One take first, to see what a take costs, then the rest if they fit the budget.
      const first = todo.shift();
      fs.writeFileSync(take(first.s.name, first.k), await generate(client, first.s));
      const c1 = await credits(), per = Math.max(1, c1.used - c0.used);
      const perSec = per / first.s.dur, need = Math.round(todo.reduce((a, t) => a + perSec * t.s.dur, 0));
      console.log(`One ${first.s.dur} s take cost ${per} credits (about ${perSec.toFixed(0)} a second if it's by length). The rest: about ${need} credits.`);
      if (need + per > budget) { console.log(`That's over this run's budget of ${budget}. Stopping; use --budget or fewer --takes.`); process.exit(2); }
      let done = 1, failed = 0, next = 0;
      const worker = async () => {
        while (next < todo.length) {
          const t = todo[next++];
          try { fs.writeFileSync(take(t.s.name, t.k), await generate(client, t.s)); done++; }
          catch (e) { failed++; console.log(`  ${t.s.name} take ${t.k} failed: ${e.message}`); }
          if ((done + failed) % 20 === 0) console.log(`  ${done + failed} of ${todo.length + 1}`);
        }
      };
      await Promise.all(Array.from({ length: jobs }, worker));
      const c2 = await credits();
      console.log(`Made ${done} takes, ${failed} failed. Credits used this run: ${c2.used - c0.used} (now ${c2.used} of ${c2.limit}).`);
    }
  }
  const r = await pick(sounds);
  console.log(`Picked takes for ${r.n} sound files: assets/sounds/sounds.js is ${r.kb} KB. Report: tools/sfx_takes/report.md`);
  if (decoder) decoder.free();
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
