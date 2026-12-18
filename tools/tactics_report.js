// How often each bot tactic actually happens, per difficulty (all-bot battles).
//   node tools/tactics_report.js [battlesPerLevel]
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;
const P = SS.BotController.prototype;
const N = parseInt(process.argv[2] || '20', 10);

let C;
const bump = (k) => { C[k] = (C[k] || 0) + 1; };
const origRepo = P.reposition;
P.reposition = function (purpose, e, margin) {
  const ok = origRepo.call(this, purpose, e, margin);
  if (ok) bump('move:' + purpose);
  return ok;
};
const origTF = P.tacticsFight;
P.tacticsFight = function (e, d) {
  const before = { c: this.circling, r: this.ramUntil };
  const ok = origTF.call(this, e, d);
  if (this.circling && this.circling !== before.c) bump('circle start');
  if (this.ramUntil !== before.r) bump('ram finish');
  return ok;
};
const origPeek = P.findPeekPair;
P.findPeekPair = function (e) {
  const pk = origPeek.call(this, e);
  if (pk) bump(pk.covers.length > 1 ? 'peek (two exits)' : 'peek (one exit)');
  return pk;
};

for (const level of Object.keys(SS.DIFFICULTY)) {
  C = {};
  let shots = 0, blind = 0, radio = 0, side = 0, sidePicked = 0;
  for (let i = 0; i < N; i++) {
    const g = new SS.Game({ seed: 4000 + i, recordEvents: true, difficulty: level, playerTankId: null });
    while (!g.result) {
      g.step();
      for (const ev of g.events) if (ev.type === 'say') radio++;
      g.events.length = 0;
    }
    for (const t of g.tanks) { shots += t.stats.shots; blind += t.stats.blindShots || 0; }
  }
  console.log(`\n${SS.DIFFICULTY[level].label} (${N} battles): ${shots} shots, ${blind} blind (${((blind / shots) * 100).toFixed(1)}%)`);
  console.log('   ' + Object.entries(C).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
}
