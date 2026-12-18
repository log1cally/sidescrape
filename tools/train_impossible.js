// Self-play training for the Impossible level: no neural networks, just a search
// over readable values (per class, per special tank and for the squad brain)
// scored in fair trials against Easy, Normal, Hard and Insane.
//
//   node tools/train_impossible.js eval     [--flat f.json] [--cases 300] [--opps easy,normal,hard,insane] [--seed 800000]
//   node tools/train_impossible.js screen   --round 5 [--cases 200] [--opps hard,insane]   (behaviour screens)
//   node tools/train_impossible.js tune     --space tools/impossible_space.json [--start f.json] [--rounds 4] [--patience 2]
//                                           [--cases 250] [--valcases 800] [--workers 12] [--pass B] [--state s.json] [--log csv]
//   node tools/train_impossible.js validate [--flat f.json] [--cases 800]
//   node tools/train_impossible.js report   [--flat f.json] [--cases 600]    (held-out, broken down; writes impossible_heldout.json)
//   node tools/train_impossible.js ablate   [--flat f.json] [--cases 300]    (each behaviour switched off in turn)
//   node tools/train_impossible.js presets  [--battles 200]                  (botWin for every pairing with Impossible)
//   node tools/train_impossible.js modes    [--flat f.json] [--cases 100]    (free-for-all, Mayhem, low gravity vs Insane)
// --flat takes a JSON file of values ({ "cls.heavy.angle": 25, ... }); without it the
// values in src/squad.js are used, so after training every command measures the final level.
//
// Fair trials (tools/imp_pool.js): both teams get the same class lineup; every case
// is played twice with the same seed, sides swapped; cases cover the four opponents
// (weighted 0.1 / 0.2 / 0.3 / 0.4), 5v5 and 3v3, named and random lineups, all three
// team maps, tier I, tier II and mixed tiers. Score per battle: win 1, draw 0.5, loss 0,
// plus 0.05 x the surviving-HP margin (a small tie-break against noise).
//
// Seeds: training cases come from 1,000,000 + round x 100,000 + parameter x 1,000
// (a fresh block for every comparison, so nothing is tuned to a few lucky seeds);
// held-out validation uses 9,000,000+ and is never used to pick a value.
//
// tune: coordinate search. Each round visits every parameter in the space (in a
// seeded random order). For each one it plays the current values and each
// alternative on the same fresh block of cases (a paired difference). The strict
// rule (--pass B, the default) keeps an alternative only if it is ahead by more than
// 1.5 standard errors there AND, replayed on a second fresh block (5,000,000+), is
// ahead again and by more than 2 standard errors over both blocks. (--pass A, the
// first pass, kept anything ahead by one standard error: with ~45 alternatives a
// round that accepted mostly noise, and the held-out score fell.) After each round
// the current values are scored on the held-out cases: that is the learning curve;
// a round that lowers it is undone. It stops when --patience rounds in a row fail
// to raise the held-out score by more than one standard error.
// Every comparison is appended to the CSV log and the state file is rewritten, so
// an interrupted run resumes (--state); every evaluation is also cached on disk.
'use strict';
const fs = require('fs'), path = require('path');
const P = require('./imp_pool.js');

const args = process.argv.slice(2);
const cmd = args[0] || 'eval';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const WORKERS = +opt('workers', 12);
const VAL_BASE = 9000000;
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
// The final values (the same as IMPOSSIBLE in src/squad.js), relative to the Insane copy.
const FINAL = path.join(__dirname, 'impossible_final.json');
const flatArg = () => { const f = opt('flat', fs.existsSync(FINAL) ? FINAL : null); return f ? readJSON(f) : {}; };

// Pass label for the log (A: the first, loose pass; B: strict acceptance) and the rule.
const PASS = opt('pass', 'B');
const STRICT = PASS !== 'A';
// Confirmation blocks for the strict rule: 5,000,000 + round x 100,000 + parameter x 1,000.
function confirmCases(round, k, n, oppsW, only) {
  return P.suite(n, 5000000 + round * 100000 + k * 1000, { ...(oppsW ? { opps: oppsW } : {}), ...(only || {}) });
}
// only: restrict a parameter's cases (e.g. { mapId: 'holloway' } for a per-map value).
function trainCases(round, k, n, oppsW, only) {
  const base = 1000000 + round * 100000 + k * 1000;
  return P.suite(n, base, { ...(oppsW ? { opps: oppsW } : {}), ...(only || {}) });
}
function valJobs(n) {
  // Held-out: equal numbers against each level (so every level is measured well).
  const out = [];
  P.LEVELS.forEach((lv, i) => out.push(...P.suite(Math.round(n / 4), VAL_BASE + i * 100000, { opps: lv })));
  return out;
}
const pct = (x) => (x * 100).toFixed(1);
function line(o) {
  return `J ${pct(o.J)}±${pct(o.se)}  ` + P.LEVELS.filter((l) => o.by[l]).map((l) => `${l} ${pct(o.by[l].mean)} (W${o.by[l].w}/D${o.by[l].d}/L${o.by[l].l})`).join('  ');
}

async function evalCmd(pool) {
  const flat = flatArg();
  const n = +opt('cases', 300), seed = +opt('seed', 800000);
  const opps = (opt('opps', P.LEVELS.join(','))).split(',');
  const jobs = [];
  opps.forEach((lv, i) => jobs.push(...P.suite(n, seed + i * 50000, { opps: lv })));
  const res = await pool.cached(jobs, flat);
  console.log(line(P.objective(jobs, res)));
}

async function validateCmd(pool) {
  const flat = flatArg();
  const jobs = valJobs(+opt('cases', 1000));
  const res = await pool.cached(jobs, flat);
  console.log('held-out ' + line(P.objective(jobs, res)));
  return { jobs, res };
}

// Held-out results broken down by opponent and by size, lineup, map and tier.
async function reportCmd(pool) {
  const flat = flatArg();
  const n = +opt('cases', 600);
  const level = opt('level', 'impossible');
  const jobs = [];
  P.LEVELS.forEach((lv, i) => {
    jobs.push(...P.suite(n, VAL_BASE + i * 100000, { opps: lv }, level));
    jobs.push(...P.suite(Math.round(n / 6), VAL_BASE + 50000 + i * 100000, { opps: lv, size: 1 }, level));
  });
  const res = await pool.cached(jobs, flat);
  const out = { level, flat, n, rows: [] };
  const add = (name, by) => {
    const g = P.score(jobs, res, by);
    for (const [k, v] of Object.entries(g)) out.rows.push({ group: name, key: k, n: v.n, w: v.w, d: v.d, l: v.l, score: v.mean, se: v.se, winRate: v.winRate });
  };
  const team = (j) => j.size !== 1;
  add('opponent', (j) => (team(j) ? j.opp : 'x'));
  add('opponent/size', (j) => `${j.opp}/${j.size === 1 ? '1v1' : j.size === 3 ? '3v3' : '5v5'}`);
  add('opponent/lineup', (j) => (team(j) ? `${j.opp}/${j.size}:${j.lineup}` : 'x'));
  add('opponent/map', (j) => (team(j) ? `${j.opp}/${j.mapId}` : 'x'));
  add('opponent/tier', (j) => (team(j) ? `${j.opp}/${j.tierKey === 'mix' ? 'mixed' : 'tier ' + j.tierKey}` : 'x'));
  add('opponent/1v1 class', (j) => (team(j) ? 'x' : `${j.opp}/${j.lineup}`));
  out.rows = out.rows.filter((r) => r.key !== 'x');
  const f = opt('out', path.join(__dirname, 'impossible_heldout.json'));
  fs.writeFileSync(f, JSON.stringify(out, null, 1));
  for (const r of out.rows) console.log(`${r.group.padEnd(20)} ${r.key.padEnd(28)} n ${String(r.n).padStart(4)}  win ${pct(r.winRate)}%  W${r.w} D${r.d} L${r.l}  score ${pct(r.score)}±${pct(r.se)}`);
}

// Behaviour screening: each variant (a set of values on top of the round's common
// ones) against the round's base, on the same cases; logs one CSV row per variant.
//   screen --round 3 [--file tools/impossible_screens.json] [--cases 200] [--opps hard,insane]
async function screenCmd(pool) {
  const all = readJSON(opt('file', path.join(__dirname, 'impossible_screens.json')));
  const round = opt('round', Object.keys(all).pop());
  const R = all[round];
  const n = +opt('cases', R.cases || 200), opps = (opt('opps', R.opps || 'hard,insane')).split(','), seed = +opt('seed', R.seed || 700000);
  const logFile = opt('log', path.join(__dirname, 'impossible_screening_log.csv'));
  if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, 'time,round,variant,values,cases,battles,score,se,per_opponent,diff_vs_base,diff_se\n');
  const jobs = [];
  opps.forEach((o, k) => jobs.push(...P.suite(n, seed + k * 5000, { opps: o, ...(R.only || {}) })));
  const names = Object.keys(R.variants);
  if (names[0] !== 'base') throw new Error('the first variant must be "base"');
  let baseRes = null;
  for (const name of names) {
    const flat = { ...(R.common || {}), ...R.variants[name] };
    const res = await pool.cached(jobs, flat);
    const g = P.score(jobs, res), all1 = P.score(jobs, res, () => 'all').all;
    const d = baseRes ? P.paired(res, baseRes) : { mean: 0, se: 0 };
    if (!baseRes) baseRes = res;
    console.log(`${name.padEnd(18)} ${pct(all1.mean)}±${pct(all1.se)}  ${opps.map((o) => `${o} ${pct(g[o].mean)}`).join('  ')}  diff ${d.mean >= 0 ? '+' : ''}${pct(d.mean)}±${pct(d.se)}`);
    fs.appendFileSync(logFile, [new Date().toISOString(), round, name, JSON.stringify(R.variants[name]).replace(/,/g, ';'), n, jobs.length, all1.mean.toFixed(4), all1.se.toFixed(4), opps.map((o) => `${o} ${g[o].mean.toFixed(4)}`).join(' '), d.mean.toFixed(4), d.se.toFixed(4)].join(',') + '\n');
  }
}

// Bot-only odds for difficulty pairings, measured as the presets' botWin always was
// (tools/matchups.js): 5v5, balanced teams, Holloway Crossing, seeds 50000+, the
// first level on team 0 in even battles and team 1 in odd ones; wins / decisive.
//   presets [--battles 200] [--pairs impossible/easy,normal/impossible,...]
async function presetsCmd(pool) {
  const N = +opt('battles', 200);
  const L = ['easy', 'normal', 'hard', 'insane', 'impossible'];
  const pairs = opt('pairs') ? opt('pairs').split(',').map((p) => p.split('/')) : L.flatMap((a) => L.map((b) => [a, b])).filter(([a, b]) => a === 'impossible' || b === 'impossible');
  for (const [a, b] of pairs) {
    const jobs = [];
    for (let i = 0; i < N; i++) jobs.push({ seed: 50000 + i, side: i % 2, level: a, opp: b, size: 5, classes: P.LINEUPS5.balanced, mapId: 'holloway', tierKey: '1' });
    const res = await pool.cached(jobs, flatArg());
    const w = res.filter((r) => r.w === 1).length, l = res.filter((r) => r.w === 0).length;
    console.log(`${a} team, ${b} enemy: won ${w}, lost ${l}, drew ${N - w - l}: botWin ${Math.round((100 * w) / Math.max(1, w + l))}%`);
  }
}

// Modes Impossible isn't trained on: it must run cleanly and do no worse than Insane.
//   modes [--flat f.json] [--cases 100]
// Free-for-all (6 tanks, 3 Impossible and 3 Insane, seats alternating by seed):
// who wins and average placing. Mayhem and low gravity: mirrored team battles
// against Insane, sides swapped.
async function modesCmd(pool) {
  const flat = flatArg();
  const n = +opt('cases', 100);
  for (const rules of ['standard', 'mayhem', 'lowgrav']) {
    const jobs = [];
    for (let i = 0; i < n; i++) {
      const a = i % 2 ? ['impossible', 'insane'] : ['insane', 'impossible'];
      jobs.push({ mode: 'ffa', seed: 9700000 + i, level: 'impossible', levels: [a[0], a[1], a[0], a[1], a[0], a[1]], rules: rules === 'standard' ? undefined : rules, tierKey: i % 3 === 2 ? '2' : '1' });
    }
    const res = await pool.cached(jobs, flat);
    const w = res.filter((r) => r.winner === 'impossible').length;
    const pl = { impossible: [], insane: [] };
    for (const r of res) for (const lv of Object.keys(pl)) pl[lv].push(...(r.place[lv] || []));
    const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
    console.log(`free-for-all ${rules}: Impossible won ${w} of ${n} (Insane ${n - w}); average place Impossible ${avg(pl.impossible)}, Insane ${avg(pl.insane)}`);
  }
  for (const rules of ['mayhem', 'lowgrav']) {
    const jobs = P.suite(n, 9800000 + (rules === 'mayhem' ? 0 : 50000), { opps: 'insane' }).map((j) => ({ ...j, rules }));
    const res = await pool.cached(jobs, flat);
    const o = P.score(jobs, res).insane;
    console.log(`${rules} team battles against Insane: won ${o.w}, drew ${o.d}, lost ${o.l} (${pct(o.winRate)}% of ${o.n})`);
  }
}

// What each behaviour is worth in the final Impossible: switch one thing off (or back
// to Insane's way) and compare, paired, on a block of cases never used in training
// (seeds 9,300,000+, all four opponents at the training weights).
//   ablate [--flat final.json] [--cases 300] [--file tools/impossible_ablations.json]
async function ablateCmd(pool) {
  const base = flatArg();
  const n = +opt('cases', 300);
  const A = readJSON(opt('file', path.join(__dirname, 'impossible_ablations.json')));
  const jobs = P.suite(n, 9300000);
  const baseRes = await pool.cached(jobs, base);
  const b = P.objective(jobs, baseRes);
  console.log(`final values: ${line(b)}`);
  const out = [];
  for (const [name, over] of Object.entries(A)) {
    const flat = { ...base, ...over };
    for (const k of Object.keys(over)) if (over[k] === null) delete flat[k];
    const res = await pool.cached(jobs, flat);
    const d = P.paired(res, baseRes), o = P.objective(jobs, res);
    out.push({ name, over, J: o.J, diff: d.mean, se: d.se, by: Object.fromEntries(P.LEVELS.map((l) => [l, o.by[l] ? o.by[l].winRate : null])) });
    console.log(`${name.padEnd(28)} ${pct(o.J)}  change ${d.mean >= 0 ? '+' : ''}${pct(d.mean)}±${pct(d.se)}  wins: ${P.LEVELS.map((l) => `${l} ${o.by[l] ? pct(o.by[l].winRate) : '-'}`).join(' ')}`);
  }
  fs.writeFileSync(opt('out', path.join(__dirname, 'impossible_ablations_result.json')), JSON.stringify({ base, n, battles: jobs.length, J: b.J, out }, null, 1));
}

async function tuneCmd(pool) {
  const space = readJSON(opt('space', path.join(__dirname, 'impossible_space.json')));
  const stateFile = opt('state', path.join(__dirname, 'impossible_train_state.json'));
  const logFile = opt('log', path.join(__dirname, 'impossible_training_log.csv'));
  const n = +opt('cases', 250), valN = +opt('valcases', 600), rounds = +opt('rounds', 3), patience = +opt('patience', 3);
  const oppsW = space.opps || null; // optional training mix override, e.g. { hard: 0.4, insane: 0.6 }
  let S = fs.existsSync(stateFile) && !args.includes('--fresh') ? readJSON(stateFile) : null;
  if (!S) {
    S = { flat: opt('start') ? readJSON(opt('start')) : (space.start || {}), round: 0, k: 0, curve: [], stale: 0, startedAt: new Date().toISOString() };
  }
  if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, 'time,round,step,param,value,current,battles,diff,se,accepted,J_candidate,J_current,confirmation\n');
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(S, null, 1));
  const vj = valJobs(valN);
  const validate = async (label) => {
    const res = await pool.cached(vj, S.flat);
    const o = P.objective(vj, res);
    console.log(`[held-out ${label}] ${line(o)}`);
    return { J: o.J, se: o.se, by: Object.fromEntries(P.LEVELS.map((l) => [l, o.by[l].mean])) };
  };
  if (!S.curve.length) { S.curve.push({ round: 0, ...(await validate('start')), flat: { ...S.flat } }); save(); }
  for (; S.round < rounds; S.round++, S.k = 0) {
    const order = space.params.map((p, i) => i);
    let r = P.makeCase(S.round + 77, {}).seed; // seeded shuffle
    for (let i = order.length - 1; i > 0; i--) { r = (r * 1103515245 + 12345) >>> 0; const j = r % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    for (; S.k < order.length; S.k++) {
      const p = space.params[order[S.k]];
      const cur = S.flat[p.key] !== undefined ? S.flat[p.key] : p.default;
      const alts = p.values.filter((v) => JSON.stringify(v) !== JSON.stringify(cur));
      const jobs = trainCases(S.round, S.k, p.cases || n, oppsW, p.only);
      const baseRes = await pool.cached(jobs, S.flat);
      const Jcur = P.objective(jobs, baseRes).J;
      let best = null;
      for (const v of alts) {
        const res = await pool.cached(jobs, { ...S.flat, [p.key]: v });
        const d = P.paired(res, baseRes), Jc = P.objective(jobs, res).J;
        // Strict rule (pass B on): promising on the first block (over 1.5 SE), then
        // confirmed on a second fresh block: positive there too, and over 2 SE combined.
        let ok, conf = '';
        if (STRICT) {
          ok = false;
          if (d.mean > 1.5 * d.se && d.mean > 0.003) {
            const jobs2 = confirmCases(S.round, S.k, p.cases || n, oppsW, p.only);
            const b2 = await pool.cached(jobs2, S.flat), r2 = await pool.cached(jobs2, { ...S.flat, [p.key]: v });
            const d2 = P.paired(r2, b2), m = (d.mean + d2.mean) / 2, se = Math.sqrt(d.se ** 2 + d2.se ** 2) / 2;
            ok = d2.mean > 0 && m > 2 * se && (!best || m > best.d.mean);
            conf = ` confirm ${d2.mean >= 0 ? '+' : ''}${pct(d2.mean)}±${pct(d2.se)}, combined ${pct(m)}±${pct(se)}`;
            if (ok) d.mean = m;
          }
        } else ok = d.mean > d.se && d.mean > 0.003 && (!best || d.mean > best.d.mean);
        fs.appendFileSync(logFile, [new Date().toISOString(), PASS + (S.round + 1), S.k + 1, p.key, JSON.stringify(v).replace(/,/g, ';'), JSON.stringify(cur).replace(/,/g, ';'), jobs.length, d.mean.toFixed(4), d.se.toFixed(4), ok ? 1 : 0, Jc.toFixed(4), Jcur.toFixed(4), conf.replace(/,/g, ';')].join(',') + '\n');
        console.log(`r${S.round + 1} ${S.k + 1}/${order.length} ${p.key} = ${JSON.stringify(v)} (now ${JSON.stringify(cur)}): ${d.mean >= 0 ? '+' : ''}${pct(d.mean)}±${pct(d.se)}${conf}${ok ? '  better' : ''}`);
        if (ok) best = { v, d };
      }
      if (best) { S.flat[p.key] = best.v; console.log(`   -> ${p.key} = ${JSON.stringify(best.v)}`); }
      save();
    }
    const v = await validate(`after round ${S.round + 1}`);
    const prev = S.curve[S.curve.length - 1];
    const bestC = S.curve.reduce((a, c) => (c.J > a.J ? c : a));
    const gain = v.J - bestC.J;
    S.stale = gain > Math.max(v.se, prev.se) ? 0 : S.stale + 1;
    S.curve.push({ round: S.round + 1, ...v, gain, flat: { ...S.flat } });
    // Keep the best: a round that lowered the held-out score is undone.
    if (STRICT && gain < 0) { S.flat = { ...bestC.flat }; console.log(`   held-out fell: back to the values after round ${bestC.round}`); }
    save();
    if (S.stale >= patience) { console.log(`converged: ${patience} rounds without a held-out gain above one standard error`); S.round++; break; }
  }
  save();
  console.log('final values:\n' + JSON.stringify(S.flat, null, 1));
}

(async () => {
  const pool = new P.Pool(WORKERS);
  try {
    if (cmd === 'eval') await evalCmd(pool);
    else if (cmd === 'validate') await validateCmd(pool);
    else if (cmd === 'report') await reportCmd(pool);
    else if (cmd === 'tune') await tuneCmd(pool);
    else if (cmd === 'screen') await screenCmd(pool);
    else if (cmd === 'presets') await presetsCmd(pool);
    else if (cmd === 'modes') await modesCmd(pool);
    else if (cmd === 'ablate') await ablateCmd(pool);
    else console.log('commands: screen, tune, eval, validate, report, presets');
  } finally { pool.close(); }
})();
