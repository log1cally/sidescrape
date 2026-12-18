// Shared machinery for training and measuring the Impossible level:
//   - fair trial suites: both teams get the same class lineup (teamClasses), every
//     case is played twice with the same seed and the sides swapped, and the cases
//     cover opponents, lineups, team sizes, maps and tiers;
//   - a pool of worker threads that plays battles with a given set of Impossible
//     values (it overrides SS.squad.IMPOSSIBLE in the worker only);
//   - scoring: win = 1, draw = 0.5, plus 0.05 x the surviving-HP margin as a tie-break.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');

const SRC = path.join(__dirname, '..', 'src');
function loadSS() {
  if (globalThis.SS && globalThis.SS.Game) return globalThis.SS;
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics'])
    vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f });
  return globalThis.SS;
}

// ---- Parameters ---------------------------------------------------------------
// Flat keys: 'all.x', 'cls.heavy.x', 'tank.leviathan.x', 'team.x'.
const clone = (o) => JSON.parse(JSON.stringify(o));
function applyFlat(base, flat) {
  const imp = clone(base);
  for (const [k, v] of Object.entries(flat || {})) {
    const parts = k.split('.');
    let o = imp;
    for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = v;
  }
  return imp;
}
function flatten(imp, pre = '', out = {}) {
  for (const [k, v] of Object.entries(imp)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, pre + k + '.', out);
    else out[pre + k] = v;
  }
  return out;
}

// ---- Trial suites -------------------------------------------------------------
const LINEUPS5 = {
  balanced: ['light', 'medium', 'medium', 'heavy', 'td'],
  heavies: ['heavy', 'heavy', 'heavy', 'heavy', 'heavy'],
  mediums: ['medium', 'medium', 'medium', 'medium', 'medium'],
  lights: ['light', 'light', 'light', 'light', 'light'],
  tds: ['td', 'td', 'td', 'td', 'td'],
  '2L+3TD': ['light', 'light', 'td', 'td', 'td'],
  '3H+2TD': ['heavy', 'heavy', 'heavy', 'td', 'td'],
  '2M+2H+TD': ['medium', 'medium', 'heavy', 'heavy', 'td'],
  '2L+3M': ['light', 'light', 'medium', 'medium', 'medium'],
};
const LINEUPS3 = {
  balanced: ['light', 'medium', 'td'],
  heavies: ['heavy', 'heavy', 'heavy'],
  mediums: ['medium', 'medium', 'medium'],
  lights: ['light', 'light', 'light'],
  tds: ['td', 'td', 'td'],
  'H+M+TD': ['heavy', 'medium', 'td'],
  'L+2TD': ['light', 'td', 'td'],
};
const CLASSES = ['light', 'medium', 'heavy', 'td'];
const MAPS = ['holloway', 'otterbrook', 'vellmarch'];
const LEVELS = ['easy', 'normal', 'hard', 'insane'];
const WEIGHTS = { easy: 0.1, normal: 0.2, hard: 0.3, insane: 0.4 };

function rngOf(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickW = (r, w) => { let x = r() * Object.values(w).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(w)) { if ((x -= v) < 0) return k; } return Object.keys(w)[0]; };

// One case per seed: { seed, opp, size, lineup, classes, mapId, tier, tierMix }.
// opts: { opps: weights or a level name, sizes: { 5: 0.6, 3: 0.4 }, tiers: {1:..,2:..,mix:..} }
function makeCase(seed, o = {}) {
  const r = rngOf(seed * 2654435761);
  const opp = typeof o.opps === 'string' ? o.opps : pickW(r, o.opps || WEIGHTS);
  const size = +(o.size || pickW(r, o.sizes || { 5: 0.6, 3: 0.4 }));
  let lineup, classes;
  if (size === 1) { const c = CLASSES[Math.floor(r() * 4)]; lineup = c; classes = [c]; }
  else {
    const named = size === 5 ? LINEUPS5 : LINEUPS3;
    if (o.lineup) { lineup = o.lineup; classes = named[o.lineup]; }
    else if (r() < 0.6) { const keys = Object.keys(named); lineup = keys[Math.floor(r() * keys.length)]; classes = named[lineup]; }
    else { lineup = 'random'; classes = Array.from({ length: size }, () => CLASSES[Math.floor(r() * 4)]); }
  }
  const mapId = o.mapId || MAPS[Math.floor(r() * 3)];
  const tierKey = o.tier || pickW(r, o.tiers || { 1: 0.5, 2: 0.25, mix: 0.25 });
  const c = { seed, opp, size, lineup, classes, mapId, tierKey: String(tierKey) };
  if (size === 1 && tierKey === 'mix') c.tierKey = '1';
  return c;
}
// Both sides of a case.
function jobsFor(c, level = 'impossible') {
  return [0, 1].map((side) => ({ ...c, side, level }));
}
function suite(n, base, o = {}, level = 'impossible') {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...jobsFor(makeCase(base + i, o), level));
  return out;
}

// ---- Playing one battle ----------------------------------------------------------
function play(SS, j, extra) {
  if (j.mode === 'ffa') return playFfa(SS, j);
  const opts = { seed: j.seed, recordEvents: !!(extra && extra.events), teamSize: j.size, mapId: j.mapId };
  opts.teamDifficulty = j.side === 0 ? [j.level, j.opp] : [j.opp, j.level];
  opts.teamClasses = j.classes;
  if (j.tierKey === '2') opts.tier = 2;
  if (j.tierKey === 'mix') opts.tierMix = j.size === 5 ? 2 : 1;
  if (j.rules) opts.rules = j.rules;
  const g = new SS.Game(opts);
  const col = extra && extra.start ? extra.start(g, j.side) : null;
  if (col && col.step) { while (!g.result) { g.step(); col.step(g); } } else g.runToEnd();
  const me = j.side, r = g.result;
  const hpFrac = (team) => g.tanks.filter((t) => t.team === team).reduce((a, t) => a + t.hp, 0) / g.tanks.filter((t) => t.team === team).reduce((a, t) => a + t.def.hp, 0);
  const margin = hpFrac(me) - hpFrac(1 - me);
  const w = r.winner === me ? 1 : r.winner === -1 ? 0.5 : 0;
  const out = { w, margin, time: r.time, reason: r.reason, alive: g.tanks.filter((t) => t.team === me && t.alive).length, foes: g.tanks.filter((t) => t.team !== me && t.alive).length };
  if (extra && extra.stats) out.stats = extra.stats(g, me, col);
  return out;
}

// Profile fields that are hands, not decisions: never tuned (rule: no better mechanics than Insane).
const MECHANICS = ['aimBase', 'aimPerPx', 'reaction', 'angleErr', 'forgetAngle', 'preaim', 'label', 'fair'];

// Free-for-all: j.levels gives each tank's level (one entry per tank). Returns the
// winner's level and each level's average placing (1 = first).
function playFfa(SS, j) {
  const g = new SS.Game({ seed: j.seed, mode: 'ffa', ffaSize: j.levels.length, teamDifficulty: j.levels.slice(), recordEvents: false, rules: j.rules, tier: j.tierKey === '2' ? 2 : undefined });
  g.runToEnd();
  const rank = g.result.ranking.map((t) => j.levels[t.team]);
  const place = {};
  rank.forEach((lv, i) => { (place[lv] = place[lv] || []).push(i + 1); });
  const winner = rank[0];
  return { w: winner === j.level ? 1 : 0, margin: 0, time: g.result.time, reason: g.result.reason, winner, place };
}

// ---- Worker pool ------------------------------------------------------------------
if (!isMainThread && process.env.IMP_POOL_WORKER) {
  const SS = loadSS();
  // Every candidate is written relative to where training started: Insane's profile
  // (plus the fair-information rules) and an empty IMPOSSIBLE table. So the same
  // values mean the same bot before and after the final ones went into squad.js
  // (tools/impossible_final.json holds those, in this form).
  const BASE = { all: {}, cls: { light: {}, medium: {}, heavy: {}, td: {} }, tank: {}, team: {} };
  const PROF0 = clone({ ...SS.DIFFICULTY.insane, label: 'Impossible', fair: true, imp: null });
  let statsMod = null;
  parentPort.on('message', (m) => {
    if (m.statsModule) { statsMod = require(m.statsModule); return; }
    // 'prof.x' keys set the level's own profile fields (patience and the like);
    // the rest go into the IMPOSSIBLE table. Hands stay Insane's: never tuned.
    const prof = {}, rest = {};
    for (const [k, v] of Object.entries(m.flat || {})) {
      if (!k.startsWith('prof.')) { rest[k] = v; continue; }
      const f = k.slice(5);
      if (MECHANICS.includes(f)) throw new Error(`${f} is a mechanical skill: Impossible keeps Insane's value`);
      prof[f] = v;
    }
    Object.assign(SS.DIFFICULTY.impossible, clone(PROF0), prof);
    // Swap in the candidate's values (the profile object is shared by every bot).
    SS.DIFFICULTY.impossible.imp = m.imp ? m.imp : applyFlat(BASE, rest);
    if (m.levelOverrides) for (const [lv, o] of Object.entries(m.levelOverrides)) Object.assign(SS.DIFFICULTY[lv], o);
    const res = m.jobs.map((j) => {
      try { return play(SS, j, statsMod); } catch (e) { return { error: String(e.stack || e) }; }
    });
    parentPort.postMessage({ id: m.id, res });
  });
}

class Pool {
  constructor(n = Math.min(14, Math.max(1, os.cpus().length - 2)), statsModule = null) {
    this.n = n;
    this.workers = [];
    this.busy = new Map();
    this.seq = 0;
    for (let i = 0; i < n; i++) {
      const w = new Worker(__filename, { env: { ...process.env, IMP_POOL_WORKER: '1' } });
      if (statsModule) w.postMessage({ statsModule });
      this.workers.push(w);
    }
  }
  // Plays every job with the given flat overrides (or a whole imp object); results in job order.
  run(jobs, { flat = null, imp = null, chunk = 3 } = {}) {
    return new Promise((resolve, reject) => {
      const out = new Array(jobs.length);
      let next = 0, done = 0;
      const chunks = [];
      // Big battles first, so the stragglers at the end are small ones.
      const order = jobs.map((j, i) => i).sort((a, b) => (jobs[b].size || 5) - (jobs[a].size || 5));
      for (let i = 0; i < order.length; i += chunk) chunks.push(order.slice(i, i + chunk));
      if (!chunks.length) return resolve(out);
      const feed = (w) => {
        if (next >= chunks.length) return;
        const idx = chunks[next++], id = ++this.seq;
        const onMsg = (m) => {
          if (m.id !== id) return;
          w.off('message', onMsg);
          m.res.forEach((r, k) => { out[idx[k]] = r; });
          for (const r of m.res) if (r.error) return reject(new Error(r.error));
          done += idx.length;
          if (done === jobs.length) resolve(out); else feed(w);
        };
        w.on('message', onMsg);
        w.postMessage({ id, jobs: idx.map((i) => jobs[i]), flat, imp });
      };
      for (const w of this.workers) feed(w);
    });
  }
  close() { for (const w of this.workers) w.terminate(); }

  // run(), with the results kept on disk under a hash of the values and battles,
  // so an interrupted screen or tuning run picks up where it stopped.
  async cached(jobs, flat, dir = CACHE_DIR) {
    const key = hash(JSON.stringify(flat || {}) + '|' + JSON.stringify(jobs) + '|' + srcPrint());
    const f = path.join(dir, key + '.json');
    if (fs.existsSync(f)) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* rerun */ } }
    const res = await this.run(jobs, { flat });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f, JSON.stringify(res.map((r) => ({ ...r, stats: undefined, margin: +r.margin.toFixed(4), time: Math.round(r.time) }))));
    return res;
  }
}
// The battle code as it is now (not as last stamped), so a code change never reuses old results.
let SRC_PRINT = null;
const srcPrint = () => SRC_PRINT || (SRC_PRINT = require('./stamp_version.js').fingerprint(SRC));
const CACHE_DIR = process.env.IMP_CACHE || path.join(os.tmpdir(), 'sidescrape_impossible_cache');
function hash(s) {
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519) + i; }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

// ---- Scoring -------------------------------------------------------------------
const TIE = 0.05; // weight of the surviving-HP margin, only to cut noise
function score(jobs, res, by = (j) => j.opp) {
  const groups = {};
  jobs.forEach((j, i) => {
    const k = by(j), r = res[i];
    const g = groups[k] || (groups[k] = { n: 0, w: 0, d: 0, l: 0, s: 0, ss: 0, margin: 0 });
    const s = r.w + TIE * r.margin;
    g.n++; g.s += s; g.ss += s * s; g.margin += r.margin;
    if (r.w === 1) g.w++; else if (r.w === 0.5) g.d++; else g.l++;
  });
  for (const g of Object.values(groups)) {
    g.mean = g.s / g.n;
    g.se = Math.sqrt(Math.max(0, g.ss / g.n - g.mean * g.mean) / g.n);
    g.winRate = g.w / g.n;
    g.margin /= g.n;
  }
  return groups;
}
// The training objective: per-opponent scores weighted by WEIGHTS.
function objective(jobs, res) {
  const g = score(jobs, res);
  let J = 0, V = 0, wsum = 0;
  for (const lv of LEVELS) if (g[lv]) { J += WEIGHTS[lv] * g[lv].mean; V += (WEIGHTS[lv] * g[lv].se) ** 2; wsum += WEIGHTS[lv]; }
  return { J: J / wsum, se: Math.sqrt(V) / wsum, by: g };
}
// Paired difference between two candidates on the same jobs (same seeds and sides).
function paired(resA, resB) {
  const n = resA.length;
  let s = 0, ss = 0;
  for (let i = 0; i < n; i++) {
    const d = (resA[i].w + TIE * resA[i].margin) - (resB[i].w + TIE * resB[i].margin);
    s += d; ss += d * d;
  }
  const mean = s / n;
  return { mean, se: Math.sqrt(Math.max(0, ss / n - mean * mean) / n) };
}

module.exports = { loadSS, applyFlat, flatten, clone, makeCase, jobsFor, suite, play, Pool, score, objective, paired, LINEUPS5, LINEUPS3, LEVELS, WEIGHTS, MAPS, TIE };
