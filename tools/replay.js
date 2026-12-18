// Replay one all-bot battle and print what happened: kills, captures, squad plans,
// Insane rotations and fake captures, and where every tank was at key moments.
//   node tools/replay.js <seed> <team0Level> <team1Level> [teamSize] [--save file.json]
//   e.g. node tools/replay.js 70011 easy insane --save battle.json
// --save writes a replay file (with checksums) to open in the game's replay
// player; it also prints a watch link that plays the same battle from its seed.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode', 'version', 'replay'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS, U = SS.util;

const args = process.argv.slice(2);
const saveAt = args.indexOf('--save');
const SAVE = saveAt >= 0 ? args.splice(saveAt, 2)[1] : null;
const seed = parseInt(args[0], 10);
const levels = [args[1] || 'insane', args[2] || 'easy'];
const size = parseInt(args[3] || '5', 10);
const gameOpts = { seed, mode: 'team', teamDifficulty: levels, teamSize: size, composition: 'balanced' };
const g = new SS.Game({ ...gameOpts, recordEvents: true });
const rec = SAVE ? new SS.replay.Recorder(g, gameOpts) : null;
const mmss = (t) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
const label = (t) => `${levels[t.team]}:${t.name}(${t.def.name})`;
const lane = (t) => (g.map.laneAt(t.x, t.y, 0) === 'north' ? 'N' : g.map.laneAt(t.x, t.y, 0) === 'south' ? 'S' : 'C');

console.log(`Seed ${seed}: team 0 = ${levels[0]}, team 1 = ${levels[1]}, ${size}v${size}`);
for (let team = 0; team < 2; team++) {
  console.log(`  ${levels[team]}: ` + g.tanks.filter((t) => t.team === team).map((t) => `${t.name}/${t.def.name} lane ${g.squads[team].orders.get(t).lane}${t.controller.trait ? ' ' + t.controller.trait : ''}`).join(', '));
}

const last = { posture: ['', ''], capBand: [0, 0], rotate: [-99, -99], fake: new Set() };
const snapshot = (why) => {
  console.log(`  ${mmss(g.time)}  -- ${why}`);
  for (const t of g.tanks) {
    if (!t.alive) continue;
    const c = t.controller;
    console.log(`        ${label(t).padEnd(34)} (${Math.round(t.x)},${Math.round(t.y)}) lane ${lane(t)} hp ${t.hp}/${t.def.hp} ${c.state}${c.holding ? '(hold)' : ''}${c.target ? ' -> ' + c.target.name : ''}`);
  }
};
let nextSnap = 60;
while (!g.result) {
  g.step();
  for (const e of g.events) {
    if (e.type === 'kill') console.log(`  ${mmss(e.time)}  KILL  ${e.killer ? label(e.killer) : 'zone'} destroyed ${label(e.victim)} at (${Math.round(e.victim.x)},${Math.round(e.victim.y)})`);
  }
  g.events.length = 0;
  for (let team = 0; team < 2; team++) {
    const sq = g.squads[team];
    if (sq.posture !== last.posture[team]) {
      if (last.posture[team]) console.log(`  ${mmss(g.time)}  ${levels[team]} squad plan: ${last.posture[team]} -> ${sq.posture}`);
      last.posture[team] = sq.posture;
    }
    if ((sq.lastRotate || -99) !== last.rotate[team]) {
      last.rotate[team] = sq.lastRotate;
      const lanes = [...new Set(sq.bots().filter((t) => t.def.cls !== 'td').map((t) => sq.orders.get(t).lane))];
      console.log(`  ${mmss(g.time)}  ${levels[team]} ROTATION: non-TD tanks ordered to ${lanes.join('/')} lane`);
    }
    for (const t of sq.bots()) {
      const o = sq.orders.get(t);
      if (o.fake && !last.fake.has(t)) { last.fake.add(t); console.log(`  ${mmss(g.time)}  ${levels[team]} FAKE CAPTURE: ${label(t)} sent to the enemy base`); }
      if (!o.fake && last.fake.has(t)) { last.fake.delete(t); console.log(`  ${mmss(g.time)}  ${levels[team]} fake capture over for ${t.name}`); }
    }
    // Capture progress on this team's base, in 25-point bands.
    const band = Math.floor(g.cap[team] / 25);
    if (band !== last.capBand[team]) {
      const cappers = g.tanks.filter((t) => t.alive && t.team !== team && U.dist(t.x, t.y, g.map.bases[team].x, g.map.bases[team].y) < g.map.bases[team].r);
      const defenders = sq.bots().filter((t) => sq.orders.get(t).defend).map((t) => t.name);
      console.log(`  ${mmss(g.time)}  ${levels[team]} base capture ${Math.floor(g.cap[team])}% by ${cappers.map(label).join(', ') || 'nobody'}; defenders ordered: ${defenders.join(', ') || 'none'}`);
      last.capBand[team] = band;
    }
  }
  if (g.time >= nextSnap) { snapshot('positions'); nextSnap += 60; }
}
snapshot('end');
const r = g.result;
console.log(`RESULT: ${r.winner === -1 ? 'draw' : levels[r.winner] + ' wins'} by ${r.reason} at ${mmss(r.time)}`);
console.log('Watch it: index.html' + SS.replay.linkFor(gameOpts, SS.VERSION.sim));
if (SAVE) {
  const rep = rec.finish({ title: SS.replay.describe({ kind: 'sim', opts: gameOpts }) });
  fs.writeFileSync(SAVE, JSON.stringify(rep));
  console.log(`Replay file written to ${SAVE} (${Math.round(fs.statSync(SAVE).size / 1024)} KB): open it from Replays in the garage.`);
}
