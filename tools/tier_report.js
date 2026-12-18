// Tier II balance: plays bot battles at tier II and reports how each tank does.
//   node tools/tier_report.js [battles] [level] [tier]
// For every tank: battles played, damage dealt and taken per battle, kills,
// survival, how often its team won, and credits. Mixed teams, so every class
// pairing turns up; each battle swaps sides with the next.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;
const N = parseInt(process.argv[2] || '200', 10);
const level = process.argv[3] || 'normal';
const tier = parseInt(process.argv[4] || '2', 10);
const S = {};
const add = (t, g) => {
  const s = S[t.def.id] || (S[t.def.id] = { n: 0, dmg: 0, taken: 0, kills: 0, alive: 0, won: 0, credits: 0, shots: 0, hits: 0, blocked: 0, spotDmg: 0 });
  s.n++; s.dmg += t.stats.dmg; s.taken += t.stats.dmgTaken; s.kills += t.stats.kills; s.alive += t.alive ? 1 : 0;
  s.won += g.result.winner === t.team ? 1 : 0; s.credits += g.earnings(t).total; s.shots += t.stats.shots; s.hits += t.stats.hits;
  s.blocked += t.stats.blocked; s.spotDmg += t.stats.spotDmg;
};
let draws = 0;
for (let i = 0; i < N; i++) {
  const g = new SS.Game({ seed: 60000 + i, tier, composition: 'mixed', teamDifficulty: [level, level], recordEvents: false });
  g.runToEnd();
  if (g.result.winner === -1) draws++;
  for (const t of g.tanks) add(t, g);
}
console.log(`${N} tier ${tier} battles, ${level} bots, mixed 5v5 teams. Draws: ${draws}.`);
console.log('Tank       class   battles  dmg/battle  taken/battle  dmg/taken  kills  survived  team won  blocked  credits');
for (const t of SS.data.tanksOfTier(tier)) {
  const s = S[t.id];
  if (!s) continue;
  const f = (v) => (v / s.n).toFixed(0);
  console.log(`${t.name.padEnd(10)} ${t.cls.padEnd(7)} ${String(s.n).padStart(7)}  ${f(s.dmg).padStart(10)}  ${f(s.taken).padStart(12)}  ${(s.dmg / Math.max(1, s.taken)).toFixed(2).padStart(9)}  ${(s.kills / s.n).toFixed(2).padStart(5)}  ${((s.alive / s.n) * 100).toFixed(0).padStart(7)}%  ${((s.won / s.n) * 100).toFixed(0).padStart(7)}%  ${f(s.blocked).padStart(7)}  ${f(s.credits).padStart(7)}`);
}
