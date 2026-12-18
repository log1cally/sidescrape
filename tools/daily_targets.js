// Measures the Daily Challenge's medal targets (src/daily.js): a bot plays in your seat on
// a run of dates (480 by default, from 1 Jan 2026), and the targets are percentiles of its scores.
//   node tools/daily_targets.js [dates] [--from 2026-01-01] [--workers 12] [--json]
// Bronze is the bots' median score, silver the 75th percentile, gold the 92nd, each rounded
// to 50. The bot in your seat plays at your team's level (Normal, or Hard on Insane days;
// Normal in a free-for-all), like the garage's "With a bot in your seat" figures. It also
// prints the score by mode, tier, enemy level and rules, to show the formula is fair across
// them. Paste the targets into TARGETS in src/daily.js.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { fork } = require('child_process');
const SRC = path.join(__dirname, '..', 'src');

function loadSS() {
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'modes/modes', 'version', 'replay', 'daily']) {
    vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f + '.js' });
  }
  return globalThis.SS;
}

function play(SS, date) {
  const DY = SS.daily, ch = DY.challengeFor(date);
  const g = new SS.Game({ ...DY.optionsFor(ch), recordEvents: false });
  g.player.controller = new SS.BotController(g.player, g);
  g.runToEnd();
  const s = DY.score(g);
  return { date, mode: ch.mode, tier: SS.data.tankById[ch.tank].tier, tank: ch.tank, enemy: ch.enemy, rules: ch.rules, weather: ch.weather,
    total: s.total, dmg: s.dmg, worth: +s.worth.toFixed(3), kills: s.kills, won: s.won, survived: s.survived, secs: Math.round(g.result.time) };
}

const pct = (sorted, p) => {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};
const r50 = (x) => Math.round(x / 50) * 50;

if (process.argv[2] === '--child') {
  const SS = loadSS();
  process.on('message', (dates) => { process.send(dates.map((d) => play(SS, d))); });
} else {
  const args = process.argv.slice(2);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const N = +(args.find((a) => /^\d+$/.test(a)) || 480), W = Math.min(+opt('workers', 12), os.cpus().length);
  const SS = loadSS(), DY = SS.daily, from = opt('from', '2026-01-01');
  const dates = Array.from({ length: N }, (_, k) => DY.addDays(from, k));
  const res = [];
  let next = 0;
  const t0 = Date.now();
  const workers = Array.from({ length: W }, () => fork(__filename, ['--child']));
  new Promise((resolve) => {
    for (const w of workers) {
      const feed = () => { if (next >= dates.length) return; w.send(dates.slice(next, next + 2)); next += 2; };
      w.on('message', (r) => { res.push(...r); if (res.length >= dates.length) resolve(); else feed(); });
      feed();
    }
  }).then(() => {
    for (const w of workers) w.kill();
    res.sort((a, b) => (a.date < b.date ? -1 : 1));
    const totals = res.map((r) => r.total).sort((a, b) => a - b);
    const line = (name, list) => {
      const t = list.map((r) => r.total).sort((a, b) => a - b);
      const mean = (k) => list.reduce((a, r) => a + +r[k], 0) / list.length;
      return `  ${name.padEnd(16)} ${String(list.length).padStart(4)}  median ${String(Math.round(pct(t, 0.5))).padStart(5)}  p75 ${String(Math.round(pct(t, 0.75))).padStart(5)}  p92 ${String(Math.round(pct(t, 0.92))).padStart(5)}` +
        `  · ${mean('worth').toFixed(2)} tanks' worth, ${mean('kills').toFixed(2)} kills, won ${Math.round(100 * mean('won'))}%, survived ${Math.round(100 * mean('survived'))}%`;
    };
    const group = (key, label) => {
      const by = {};
      for (const r of res) (by[r[key]] = by[r[key]] || []).push(r);
      console.log(label);
      for (const k of Object.keys(by).sort()) console.log(line(String(k), by[k]));
    };
    console.log(`${res.length} daily battles (${dates[0]} to ${dates[dates.length - 1]}), a bot in your seat, ${((Date.now() - t0) / 1000).toFixed(0)} s, code ${SS.VERSION.sim}.`);
    console.log(line('All', res));
    console.log(`  percentiles: ${[0.1, 0.25, 0.5, 0.75, 0.9, 0.92, 0.95].map((p) => `p${Math.round(p * 100)} ${Math.round(pct(totals, p))}`).join(', ')}; lowest ${totals[0]}, highest ${totals[totals.length - 1]}`);
    group('mode', 'By mode:');
    group('tier', 'By tier:');
    group('enemy', 'By enemy level:');
    group('rules', 'By rules:');
    const T = { bronze: r50(pct(totals, 0.5)), silver: r50(pct(totals, 0.75)), gold: r50(pct(totals, 0.92)) };
    const share = (x) => Math.round((100 * totals.filter((v) => v >= x).length) / totals.length);
    console.log(`Targets: bronze ${T.bronze} (${share(T.bronze)}% of bot battles reach it), silver ${T.silver} (${share(T.silver)}%), gold ${T.gold} (${share(T.gold)}%).`);
    console.log(`In src/daily.js now: bronze ${DY.TARGETS.bronze}, silver ${DY.TARGETS.silver}, gold ${DY.TARGETS.gold}.`);
    if (args.includes('--json')) fs.writeFileSync(path.join(__dirname, 'daily_targets.json'), JSON.stringify({ code: SS.VERSION.sim, targets: T, battles: res }, null, 1));
    process.exit(0);
  });
}
