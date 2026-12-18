// Detailed side-by-side comparison of two difficulty levels in all-bot battles.
// Sides swap every other battle so map side can't skew it.
//   node tools/compare.js <levelA> <levelB> [battles] [teamSize] [--csv file]
//   e.g. node tools/compare.js insane easy 200 5 --csv insane_easy.csv
// Battles are deterministic: battle i uses seed 70000 + i, and level A plays
// team 0 on even battles and team 1 on odd ones, so any match can be replayed
// with tools/replay.js.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode', 'version', 'replay'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;

const args = process.argv.slice(2);
const csvAt = args.indexOf('--csv');
const CSV = csvAt >= 0 ? args.splice(csvAt, 2)[1] : null;
const A = args[0] || 'insane', B = args[1] || 'easy';
const N = parseInt(args[2] || '200', 10);
const SIZE = parseInt(args[3] || '5', 10);
const matches = [];

const blank = () => ({
  wins: 0, byDestroy: 0, byCapture: 0, flawless: 0,
  shots: 0, hits: 0, pens: 0, ricochets: 0, nonpens: 0, blind: 0,
  dmg: 0, ramDmg: 0, blocked: 0, kills: 0, survivors: 0, hpLeft: 0, hpMax: 0,
  firstBlood: 0, survivorList: [], hpPctList: [], dmgByCls: { light: 0, medium: 0, heavy: 0, td: 0 },
});
const S = { [A]: blank(), [B]: blank() };
let draws = 0;
const lengths = [], firstBloodTimes = [];

for (let i = 0; i < N; i++) {
  const aSide = i % 2;
  const levels = aSide === 0 ? [A, B] : [B, A];
  const g = new SS.Game({ seed: 70000 + i, recordEvents: true, teamDifficulty: levels, teamSize: SIZE });
  let fb = null;
  while (!g.result) {
    g.step();
    if (fb === null) for (const e of g.events) if (e.type === 'kill' && e.killer) { fb = { time: e.time, team: e.killer.team }; break; }
    g.events.length = 0;
  }
  const r = g.result;
  lengths.push(r.time);
  const side = (team) => {
    const mine = g.tanks.filter((t) => t.team === team);
    const sum = (f) => mine.reduce((a, t) => a + f(t), 0);
    return {
      survivors: mine.filter((t) => t.alive).length, hp: sum((t) => t.hp), hpMax: sum((t) => t.def.hp),
      kills: sum((t) => t.stats.kills), dmg: sum((t) => t.stats.dmg), shots: sum((t) => t.stats.shots),
      hits: sum((t) => t.stats.hits), cap: g.cap[1 - team],
    };
  };
  matches.push({
    battle: i, seed: 70000 + i, teamDifficulty: levels.join('/'),
    winner: r.winner === -1 ? 'draw' : levels[r.winner], reason: r.reason, secs: Math.round(r.time),
    firstBlood: fb ? levels[fb.team] : '-', [A]: side(aSide), [B]: side(1 - aSide),
  });
  if (fb) { firstBloodTimes.push(fb.time); S[levels[fb.team]].firstBlood++; }
  if (r.winner === -1) draws++;
  for (let team = 0; team < 2; team++) {
    const s = S[levels[team]];
    const mine = g.tanks.filter((t) => t.team === team);
    if (r.winner === team) {
      s.wins++;
      if (r.reason === 'destroyed') s.byDestroy++;
      if (r.reason === 'captured') s.byCapture++;
    }
    let surv = 0, hp = 0, max = 0;
    for (const t of mine) {
      const st = t.stats;
      s.shots += st.shots; s.hits += st.hits; s.pens += st.pens;
      s.ricochets += st.ricochetsDealt; s.nonpens += st.nonPensDealt; s.blind += st.blindShots || 0;
      s.dmg += st.dmg; s.ramDmg += st.ramDmg; s.blocked += st.blocked; s.kills += st.kills;
      s.dmgByCls[t.def.cls] += st.dmg;
      if (t.alive) surv++;
      hp += t.hp; max += t.def.hp;
    }
    if (r.winner === team && surv === mine.length) s.flawless++;
    s.survivors += surv; s.hpLeft += hp; s.hpMax += max;
    s.survivorList.push(surv); s.hpPctList.push(hp / max);
  }
}

const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '-');
const per = (v) => (v / N).toFixed(1);
const med = (arr) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
const sa = S[A], sb = S[B];
const rows = [
  ['Wins', `${sa.wins} (${pct(sa.wins, N)})`, `${sb.wins} (${pct(sb.wins, N)})`],
  ['  by destroying the enemy', sa.byDestroy, sb.byDestroy],
  ['  by capturing the base', sa.byCapture, sb.byCapture],
  ['  flawless (no tank lost)', sa.flawless, sb.flawless],
  ['First blood', `${sa.firstBlood} (${pct(sa.firstBlood, firstBloodTimes.length)})`, `${sb.firstBlood} (${pct(sb.firstBlood, firstBloodTimes.length)})`],
  ['Shots fired per battle', per(sa.shots), per(sb.shots)],
  ['  of which blind shots', `${per(sa.blind)} (${pct(sa.blind, sa.shots)})`, `${per(sb.blind)} (${pct(sb.blind, sb.shots)})`],
  ['Hit rate', pct(sa.hits, sa.shots), pct(sb.hits, sb.shots)],
  ['Hits that penetrated', pct(sa.pens, sa.hits), pct(sb.pens, sb.hits)],
  ['Ricochets caused per battle', per(sa.ricochets), per(sb.ricochets)],
  ['Non-penetrations caused per battle', per(sa.nonpens), per(sb.nonpens)],
  ['Hits that bounced or failed', pct(sa.ricochets + sa.nonpens, sa.hits), pct(sb.ricochets + sb.nonpens, sb.hits)],
  ['Damage dealt per battle', per(sa.dmg), per(sb.dmg)],
  ['  of which ramming', per(sa.ramDmg), per(sb.ramDmg)],
  ['Damage blocked by own armour per battle', per(sa.blocked), per(sb.blocked)],
  ['Kills per battle', per(sa.kills), per(sb.kills)],
  ['Survivors at the end (average of ' + SIZE + ')', (sa.survivors / N).toFixed(2), (sb.survivors / N).toFixed(2)],
  ['Team HP left at the end (average)', `${per(sa.hpLeft)} of ${(sa.hpMax / N).toFixed(0)} (${pct(sa.hpLeft, sa.hpMax)})`, `${per(sb.hpLeft)} of ${(sb.hpMax / N).toFixed(0)} (${pct(sb.hpLeft, sb.hpMax)})`],
  ['Team HP left at the end (median battle)', pct(med(sa.hpPctList), 1), pct(med(sb.hpPctList), 1)],
];
console.log(`${A} vs ${B}: ${N} battles, ${SIZE}v${SIZE}, sides swapped every other battle. Draws: ${draws}.`);
console.log(`Median battle length ${mmss(med(lengths))}; median first kill at ${mmss(med(firstBloodTimes))}.\n`);
const w0 = Math.max(...rows.map((r) => r[0].length)) + 2;
console.log(''.padEnd(w0) + A.padEnd(26) + B);
for (const [k, a, b] of rows) console.log(k.padEnd(w0) + String(a).padEnd(26) + String(b));
const notA = matches.filter((m) => m.winner !== A);
console.log(`\nBattles ${A} did not win:`);
for (const m of notA) {
  console.log(`  battle ${m.battle} (seed ${m.seed}, team0/team1 = ${m.teamDifficulty}): ${m.winner} by ${m.reason} at ${mmss(m.secs)}; ` +
    `${A} ${m[A].survivors} left (${m[A].hp} HP), ${B} ${m[B].survivors} left (${m[B].hp} HP)`);
  const td = m.teamDifficulty.split('/');
  console.log('    watch: index.html' + SS.replay.linkFor({ seed: m.seed, mode: 'team', teamSize: SIZE, composition: 'balanced', teamDifficulty: td }, SS.VERSION.sim));
}
if (CSV) {
  const cols = ['battle', 'seed', 'teamDifficulty', 'winner', 'reason', 'secs', 'firstBlood'];
  const sideCols = ['survivors', 'hp', 'hpMax', 'kills', 'dmg', 'shots', 'hits', 'cap'];
  const head = [...cols, ...sideCols.map((c) => A + '_' + c), ...sideCols.map((c) => B + '_' + c)];
  const lines = [head.join(',')];
  for (const m of matches) lines.push([...cols.map((c) => m[c]), ...sideCols.map((c) => Math.round(m[A][c])), ...sideCols.map((c) => Math.round(m[B][c]))].join(','));
  fs.writeFileSync(CSV, lines.join('\n') + '\n');
  console.log(`\nPer-match results written to ${CSV}`);
}
console.log('\nDamage dealt by class per battle:');
for (const c of ['light', 'medium', 'heavy', 'td']) console.log('  ' + c.padEnd(w0 - 2) + per(sa.dmgByCls[c]).padEnd(26) + per(sb.dmgByCls[c]));
