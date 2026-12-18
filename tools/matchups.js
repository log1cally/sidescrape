// Bot-vs-bot difficulty matchups. Each pairing is played with sides swapped
// half the time, so map side can't bias the result.
//   node tools/matchups.js [battlesPerPairing] [mapId]     (map: holloway, otterbrook, vellmarch)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS;

const N = parseInt(process.argv[2] || '100', 10);
const mapId = SS.map.teamMapId(process.argv[3] || 'holloway');
const levels = Object.keys(SS.DIFFICULTY);
const pairings = [['normal', 'normal'], ['normal', 'easy'], ['hard', 'normal'], ['hard', 'easy']];
if (levels.includes('insane')) pairings.push(['insane', 'hard'], ['insane', 'normal']);

console.log(`${N} battles per pairing on ${SS.data.MAPS[mapId].name}, sides swapped every other battle\n`);
console.log('Pairing (A vs B)      A wins   B wins   draws   A win rate (decisive)   median length');
for (const [a, b] of pairings) {
  let aw = 0, bw = 0, dr = 0;
  const lengths = [];
  for (let i = 0; i < N; i++) {
    const aSide = i % 2;                       // which team plays level A
    const teamDifficulty = aSide === 0 ? [a, b] : [b, a];
    const g = new SS.Game({ seed: 50000 + i, recordEvents: false, teamDifficulty, mapId });
    g.runToEnd();
    lengths.push(g.result.time);
    if (g.result.winner === -1) dr++;
    else if (g.result.winner === aSide) aw++;
    else bw++;
  }
  lengths.sort((x, y) => x - y);
  const rate = aw + bw ? ((aw / (aw + bw)) * 100).toFixed(0) + '%' : '-';
  const med = lengths[Math.floor(lengths.length / 2)];
  console.log(`${(a + ' vs ' + b).padEnd(20)} ${String(aw).padStart(6)} ${String(bw).padStart(8)} ${String(dr).padStart(7)} ${rate.padStart(18)} ${(Math.floor(med / 60) + ':' + String(Math.round(med % 60)).padStart(2, '0')).padStart(18)}`);
}
