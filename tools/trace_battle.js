// Debug: print a timeline of one bot battle.  node tools/trace_battle.js [seed]
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;
const seed = parseInt(process.argv[2] || '1003', 10);
const g = new SS.Game({ seed, recordEvents: true });
let next = 0;
while (!g.result) {
  g.step();
  for (const e of g.events) {
    if (e.type === 'kill') console.log(`  ${e.time.toFixed(1)}s KILL ${e.killer.name}(${e.killer.def.name},T${e.killer.team}) -> ${e.victim.name}(${e.victim.def.name},T${e.victim.team})`);
  }
  g.events.length = 0;
  if (g.time >= next) {
    next += 15;
    console.log(`t=${g.time.toFixed(0)} cap=${g.cap.map((c) => c.toFixed(0))}`);
    for (const t of g.tanks) {
      if (!t.alive) continue;
      const c = t.controller;
      console.log(`   T${t.team} ${t.def.name.padEnd(8)} (${t.x.toFixed(0)},${t.y.toFixed(0)}) hp ${t.hp} ${c.state}${c.holding ? "(hold)" : ""} lane ${c.routeLane} node ${c.ri}/${c.route ? c.route.length - 1 : 0} tgt ${c.target ? c.target.name : "-"} shots ${t.stats.shots}`);
    }
  }
}
console.log('RESULT', g.result);
