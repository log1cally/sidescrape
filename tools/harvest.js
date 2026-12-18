// Harvest Night balance runs: bot teams play whole nights against the Yield.
//   node tools/harvest.js N difficulty size [--boss reaper|bloat|random] [--ally level] [--seed S] [--quiet]
// difficulty: easy, normal, hard, insane or all; size: 1 to 7 or all.
// Reports nights won, crates saved, waves cleared, team deaths by Yield role and
// how often each telegraph was dodged. The ally level defaults to the garage
// preset that goes with each enemy level (Normal teammates, Hard against Insane).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const FILES = ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics',
  'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode',
  'version', 'replay'];
for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;

const args = process.argv.slice(2);
const flag = (name, d) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : d; };
const N = parseInt(args[0] || '10', 10);
const levels = !args[1] || args[1] === 'all' ? ['easy', 'normal', 'hard', 'insane'] : [args[1]];
const sizes = !args[2] || args[2] === 'all' ? [1, 2, 3, 4, 5, 6, 7] : [parseInt(args[2], 10)];
const boss = flag('boss', 'reaper');
const seed0 = parseInt(flag('seed', '9000'), 10);
const quiet = args.includes('--quiet');
const ALLY_FOR = { easy: 'normal', normal: 'normal', hard: 'normal', insane: 'hard' };

function night(seed, level, size) {
  const ally = flag('ally', ALLY_FOR[level]);
  const g = new SS.Game({ seed, mode: 'harvest', teamSize: size, teamDifficulty: [ally, level], boss, recordEvents: false });
  const t0 = Date.now();
  g.runToEnd();
  return { g, ms: Date.now() - t0 };
}

const fmt = (x) => (x * 100).toFixed(0) + '%';
const rows = [];
for (const level of levels) {
  for (const size of sizes) {
    let won = 0, saved = 0, total = 0, waves = 0, ms = 0, time = 0;
    const deaths = {}, reasons = {}, tg = {}, bossT = [], dmgBy = {}, kills = {}, spawned = {};
    let violations = 0;
    for (let i = 0; i < N; i++) {
      const { g, ms: m } = night(seed0 + i * 7 + size * 1000, level, size);
      const r = g.result, s = r.harvest || g.harvest.summary();
      if (r.winner === 0) won++;
      reasons[r.reason] = (reasons[r.reason] || 0) + 1;
      saved += s.saved; total += s.total; waves += s.waves; ms += m; time += r.time;
      for (const [k, v] of Object.entries(s.deaths)) deaths[k] = (deaths[k] || 0) + v;
      for (const [k, v] of Object.entries(s.dmgBy || {})) dmgBy[k] = (dmgBy[k] || 0) + v;
      for (const [k, v] of Object.entries(s.kills || {})) kills[k] = (kills[k] || 0) + v;
      for (const [k, v] of Object.entries(s.spawned || {})) spawned[k] = (spawned[k] || 0) + v;
      for (const [k, v] of Object.entries(s.telegraphs)) {
        const a = tg[k] || (tg[k] = { n: 0, threatened: 0, hit: 0 });
        a.n += v.n; a.threatened += v.threatened; a.hit += v.hit;
      }
      if (s.bossTime != null) bossT.push(s.bossTime);
      violations += g.harvest.violations.length;
    }
    const row = { level, size, won: won / N, saved: saved / total, waves: waves / N, secs: time / N, ms: ms / N, reasons, deaths, tg, violations, bossT };
    rows.push(row);
    const reasonText = Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(`${level.padEnd(7)} team ${size}: won ${fmt(row.won).padStart(4)}  crates saved ${fmt(row.saved).padStart(4)}  waves ${row.waves.toFixed(1)}  night ${(row.secs / 60).toFixed(1)} min  (${reasonText})  ${(row.ms / 1000).toFixed(1)} s/night${violations ? `  UNTELEGRAPHED ${violations}` : ''}`);
    if (!quiet) {
      const d = Object.entries(deaths).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
      if (d) console.log(`          team deaths by role: ${d}`);
      const t = Object.entries(tg).filter(([, v]) => v.threatened > 0).map(([k, v]) => `${k} ${fmt(1 - v.hit / v.threatened)} of ${v.threatened}`).join(', ');
      if (t) console.log(`          telegraphs dodged: ${t}`);
      if (bossT.length) console.log(`          boss killed in ${(bossT.reduce((a, b) => a + b, 0) / bossT.length).toFixed(0)} s on average (${bossT.length} kills)`);
      if (flag('detail', null) !== null || args.includes('--detail')) {
        const by = Object.entries(dmgBy).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v / N)}`).join(', ');
        console.log(`          damage to the team per night: ${by}`);
        console.log(`          killed / spawned: ${Object.keys(spawned).map((k) => `${k} ${kills[k] || 0}/${spawned[k]}`).join(', ')}`);
      }
    }
  }
}
if (rows.length > 1) {
  console.log('\nNights won (rows: difficulty, columns: team size)');
  console.log('         ' + sizes.map((s) => String(s).padStart(5)).join(''));
  for (const level of levels) console.log(level.padEnd(9) + sizes.map((s) => fmt(rows.find((r) => r.level === level && r.size === s).won).padStart(5)).join(''));
}
module.exports = { night };
