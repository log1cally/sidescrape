// Picks battles for the footage's extra shots (tools/footage/README.md): bot battles from a
// seed, so the recorder can play them again exactly.
//   node tools/footage/find_shots.js harvest|storm|night <from seed> <count>
// Prints one JSON line per battle that qualifies, best first at the end.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
globalThis.SS = {};
const ROOT = path.resolve(__dirname, '..', '..');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode', 'modes/modes', 'modes/laststand', 'modes/royale', 'modes/raid', 'version', 'replay', 'awards', 'highlights']) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', f + '.js'), 'utf8'), { filename: f + '.js' });
}
const R = SS.replay, HL = SS.highlights, DT = SS.sim.DT, CD = SS.sim.COUNTDOWN;
const [kind, from = '1', count = '20'] = process.argv.slice(2);
const clock = (g) => g.tick * DT - CD;
const found = [];

for (let seed = +from; seed < +from + +count; seed++) {
  if (kind === 'harvest') {
    // A Normal bot team against a Normal night with the Reaper: when it arrives, how long
    // the fight lasts, and how the night ends.
    const rep = R.simReplay({ seed, mode: 'harvest', teamSize: 5, teams: ['normal', 'normal'], boss: 'reaper' });
    const g = R.makeGame(rep, { recordEvents: true });
    let bossAt = null, bossDead = null, bossId = null, phases = 0;
    while (!g.result && g.tick < 60 * 60 * 30) {
      g.step();
      for (const e of g.events) {
        if (e.type === 'yboss' && bossAt === null) { bossAt = clock(g); bossId = e.unit && e.unit.id; }
        if (e.type === 'yphase') phases++;
        if (e.type === 'ykill' && e.boss && bossDead === null) bossDead = clock(g);
      }
      g.events.length = 0;
    }
    const alive = g.tanks.filter((t) => !t.yu && t.alive).length;
    if (bossAt !== null) found.push({ seed, bossAt: +bossAt.toFixed(1), bossDead: bossDead && +bossDead.toFixed(1), fight: bossDead ? +(bossDead - bossAt).toFixed(1) : null, phases, result: g.result && g.result.reason, won: g.result && g.result.winner === 0, alive, opts: rep.opts });
  } else if (kind === 'storm') {
    // Severe storms: the 30 s with the most hurricane damage, and who took it.
    const rep = R.simReplay({ seed, teamSize: 5, teams: ['normal', 'normal'], weather: 'severe', timeOfDay: ['day', 'dusk'][seed % 2], map: ['holloway', 'otterbrook', 'vellmarch'][seed % 3] });
    const g = R.makeGame(rep, { recordEvents: false });
    const per = [];   // [second, tank id, storm damage that second]
    const last = new Map();
    while (!g.result) {
      g.step();
      if (g.tick % 60 === 0) {
        for (const t of g.tanks) {
          const s = t.stats.stormDmg || 0, d = s - (last.get(t.id) || 0);
          last.set(t.id, s);
          if (d > 0) per.push([Math.floor(clock(g)), t.id, d]);
        }
      }
    }
    let best = null;
    for (const [s0, id] of per) {
      const sum = per.filter(([s, i]) => i === id && s >= s0 && s < s0 + 30).reduce((a, x) => a + x[2], 0);
      if (!best || sum > best.dmg) best = { at: s0, id, dmg: Math.round(sum) };
    }
    if (best) {
      const t = g.tanks[best.id];
      found.push({ seed, at: best.at, tank: t.name, model: t.def.name, dmg: best.dmg, died: !t.alive && t.cause === 'storm', tod: rep.opts.timeOfDay, map: rep.opts.mapId || 'holloway', opts: rep.opts });
    }
  } else if (kind === 'hurricane') {
    // A camera on a hurricane: the 25 s where it passes the most tanks and breaks the most props.
    const rep = R.simReplay({ seed, teamSize: 5, teams: ['normal', 'normal'], weather: 'severe', timeOfDay: ['day', 'dusk'][seed % 2], map: ['otterbrook', 'vellmarch', 'holloway'][seed % 3] });
    const g = R.makeGame(rep, { recordEvents: false });
    const per = [];   // per second, per storm: [second, storm index, tanks near, props broken near]
    const wasAlive = new Map((g.map.props || []).map((p) => [p, p.alive]));
    while (!g.result) {
      g.step();
      if (g.tick % 60 !== 0 || !g.storms) continue;
      g.storms.forEach((h, i) => {
        const near = g.tanks.filter((t) => t.alive && Math.hypot(t.x - h.x, t.y - h.y) < h.r + 220).length;
        let broke = 0;
        for (const p of g.map.props || []) {
          if (wasAlive.get(p) && !p.alive && Math.hypot(p.x - h.x, p.y - h.y) < h.r + 60) broke++;
          wasAlive.set(p, p.alive);
        }
        per.push([Math.floor(clock(g)), i, near, broke]);
      });
    }
    let best = null;
    for (const [s0, i] of per) {
      if (s0 < 5) continue;
      const w = per.filter(([s, j]) => j === i && s >= s0 && s < s0 + 25);
      const score = w.reduce((a, x) => a + x[2] + 4 * x[3], 0);
      if (!best || score > best.score) best = { at: s0, storm: i, score, tanks: w.reduce((a, x) => a + x[2], 0), props: w.reduce((a, x) => a + x[3], 0) };
    }
    if (best) found.push({ seed, ...best, tod: rep.opts.timeOfDay, map: rep.opts.mapId || 'holloway', length: +g.result.time.toFixed(0), opts: rep.opts });
  } else if (kind === 'night') {
    // Night battles: the busiest stretch, a tank's kills close together.
    const rep = R.simReplay({ seed, teamSize: 5, teams: ['hard', 'hard'], timeOfDay: 'night', weather: 'clear', map: ['holloway', 'otterbrook', 'vellmarch'][seed % 3] });
    const sc = new HL.Scan(rep);
    sc.run();
    const top = HL.list(HL.find(sc), null, 'best')[0];
    if (top) found.push({ seed, label: top.label, text: top.text, time: +top.time.toFixed(1), tank: top.tank !== null ? sc.game.tanks[top.tank].name : null, stars: top.stars, weight: top.weight, length: +sc.game.result.time.toFixed(0), opts: rep.opts });
  } else {
    throw new Error('kind: harvest, storm or night');
  }
  console.log(JSON.stringify(found[found.length - 1] || { seed, none: true }));
}
const score = (x) => kind === 'harvest' ? (x.won ? 100 : 0) + (x.fight ? Math.min(x.fight, 90) : 0) + x.phases * 10 : kind === 'storm' ? x.dmg + (x.died ? 400 : 0) : kind === 'hurricane' ? x.score : x.weight;
found.sort((a, b) => score(b) - score(a));
console.log('BEST ' + JSON.stringify(found.slice(0, 3)));
