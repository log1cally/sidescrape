// Fair-information check for a bot level (Impossible above all): does anything a
// team's bots do depend on an enemy they can't see?
//
// Two copies of the same battle run in lock-step (same seed, so they are identical).
// At a snapshot time, every enemy hidden from the tested team (team 0) is altered in
// copy B only: moved somewhere else out of sight, given different health, a different
// reload, hull and turret angles. Then both copies step on, and on every step we compare
//   - what team 0 can observe (its own tanks in full; spotted enemies' position, angles,
//     speed, health, broken tracks; which enemies are spotted; when it saw each one fire;
//     its memory of last sightings; wrecks, props, shells in flight, capture bars), and
//   - every team-0 bot's intent (throttle, steer, aim point, fire).
// While the observations of the two copies match, the intents must match too; a
// difference is a leak. Once anything observable differs (a hidden enemy is spotted,
// one of its shells flies differently, it bumps into us), the copies may legitimately
// part and that snapshot ends.
//
//   node tools/fairness_check.js [level] [snapshots]     e.g. node tools/fairness_check.js impossible 40
// Exports run(opts) for the tests (gate 24).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function load() {
  if (globalThis.SS && globalThis.SS.Game) return globalThis.SS;
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics'])
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
  return globalThis.SS;
}

// Everything team T may legitimately know, as one string.
function observe(g, T) {
  const o = [g.tick, g.result ? 1 : 0];
  for (const c of g.cap) o.push(c);
  for (const k of g.tanks) {
    const own = k.team === T, vis = own || k.spottedUntil[T] >= g.time;
    o.push('|', k.id, k.alive ? 1 : 0, vis ? 1 : 0, k.firedSeen[T]);
    if (!k.alive) { o.push(k.x, k.y, k.angle); continue; } // wrecks are public
    if (!vis) continue;
    o.push(k.x, k.y, k.angle, k.turretRel, k.vel, k.vx, k.vy, k.hp, k.z, k.trackedUntil, k.inBush ? 1 : 0, k.air ? 1 : 0);
    if (own) {
      o.push(k.reloadLeft, k.disp, k.ammo, k.fuel, k.engineUntil, k.gunUntil, k.lastFired, k.lastHitAt, k.capPts, k.stillTime, k.jumpReadyAt);
      const h = k.lastUnseenHit;
      if (h) o.push('u', h.x, h.y, h.t);
      for (let team = 0; team < g.numTeams; team++) if (team !== T) o.push(k.spottedUntil[team]); // our Spotted lamp
    }
  }
  for (const m of g.memory[T].values()) o.push('m', m.id, m.x, m.y, m.vx, m.vy, m.t, m.rough ? 1 : 0);
  for (const s of g.shells) o.push('s', s.x, s.y, s.dx, s.dy, s.speed, s.z, s.travelled, s.owner.team, s.gun.weapon || '');
  if (g.map.props) for (const p of g.map.props) o.push(p.hp);
  return o.join(',');
}

// Hidden-enemy alterations in copy B. Moves keep the tank out of every team-T tank's
// possible sight (beyond 800 px or behind solid cover) on open ground.
function alter(SS, g, T, rng, kinds) {
  const U = SS.util, map = g.map;
  const watchers = g.tanks.filter((t) => t.alive && t.team === T);
  const hiddenAt = (x, y) => watchers.every((w) => U.dist(w.x, w.y, x, y) > 800 ||
    (map.segBlocked(w.x, w.y, x, y) && map.segBlocked(w.x, w.y, x + 30, y) && map.segBlocked(w.x, w.y, x - 30, y) &&
     map.segBlocked(w.x, w.y, x, y + 30) && map.segBlocked(w.x, w.y, x, y - 30)));
  const changed = [];
  for (const e of g.tanks) {
    if (!e.alive || e.team === T || e.spottedUntil[T] >= g.time) continue;
    if (kinds.includes('move')) {
      for (let k = 0; k < 40; k++) {
        const a = rng() * Math.PI * 2, r = 120 + rng() * 380;
        const x = e.x + Math.cos(a) * r, y = e.y + Math.sin(a) * r;
        if (x < 60 || y < 60 || x > map.W - 60 || y > map.H - 60 || !map.walkable(x, y, g.navExtra) || !hiddenAt(x, y)) continue;
        if (g.tanks.some((o) => o !== e && U.dist(o.x, o.y, x, y) < 70)) continue;
        e.x = x; e.y = y; e.vel = 0; e.vx = 0; e.vy = 0;
        break;
      }
      e.angle = U.wrapAngle(e.angle + (rng() - 0.5) * 3);
      e.turretRel = U.wrapAngle(e.turretRel + (rng() - 0.5) * 3);
    }
    if (kinds.includes('hp')) e.hp = Math.max(1, Math.round(e.hp * (0.15 + rng() * 0.6)));
    if (kinds.includes('reload')) e.reloadLeft = rng() * e.def.reload;
    changed.push(e.id);
  }
  return changed;
}

// One snapshot: returns { compared, leak, changed, reason }.
function snapshot(SS, opts, level, snapAt, kinds, steps, seedAlt) {
  const T = 0;
  const mk = () => {
    const g = new SS.Game({ ...opts, recordEvents: false });
    const rec = [];
    for (const t of g.tanks) {
      if (t.team !== T || !t.controller) continue;
      const c = t.controller, orig = c.update.bind(c);
      c.update = (dt) => { const it = orig(dt); rec.push(t.id, it.throttle, it.steer, it.aimX, it.aimY, it.fire ? 1 : 0); return it; };
    }
    return { g, rec };
  };
  const A = mk(), B = mk();
  while (A.g.time < snapAt && !A.g.result) { A.g.step(); B.g.step(); A.rec.length = 0; B.rec.length = 0; }
  if (A.g.result) return { compared: 0, leak: null, changed: [], reason: 'ended' };
  const changed = alter(SS, B.g, T, SS.util.makeRng(seedAlt), kinds);
  if (!changed.length) return { compared: 0, leak: null, changed, reason: 'nothing hidden' };
  let compared = 0;
  for (let i = 0; i < steps; i++) {
    if (A.g.result || B.g.result) return { compared, leak: null, changed, reason: 'ended' };
    if (observe(A.g, T) !== observe(B.g, T)) return { compared, leak: null, changed, reason: 'observed' };
    A.rec.length = 0; B.rec.length = 0;
    A.g.step(); B.g.step();
    compared++;
    if (A.rec.join(',') !== B.rec.join(',')) {
      // Which bot, and in what state.
      let who = null;
      for (let j = 0; j < Math.min(A.rec.length, B.rec.length); j += 6) {
        if (A.rec.slice(j, j + 6).join() !== B.rec.slice(j, j + 6).join()) { who = A.g.tanks[A.rec[j]]; break; }
      }
      return {
        compared, changed, reason: 'leak',
        leak: { tick: A.g.tick, time: +A.g.time.toFixed(2), tank: who ? `${who.def.id} (${who.def.cls})` : '?', state: who ? who.controller.state : '?',
          a: who ? A.rec.slice(A.rec.indexOf(who.id), A.rec.indexOf(who.id) + 6) : null, b: who ? B.rec.slice(B.rec.indexOf(who.id), B.rec.indexOf(who.id) + 6) : null },
      };
    }
  }
  return { compared, leak: null, changed, reason: 'steps' };
}

// A spread of battles: opponents, lineups, sizes, maps, tiers and rules.
function scenarios(level, n) {
  const opps = ['insane', 'hard', 'normal', 'easy'];
  const lineups5 = [null, ['heavy', 'heavy', 'heavy', 'heavy', 'heavy'], ['light', 'light', 'td', 'td', 'td'], ['medium', 'medium', 'medium', 'medium', 'medium'], ['light', 'medium', 'heavy', 'td', 'td']];
  const lineups3 = [null, ['heavy', 'td', 'light'], ['medium', 'medium', 'medium'], ['td', 'td', 'light']];
  const maps = ['holloway', 'otterbrook', 'vellmarch'];
  const out = [];
  for (let i = 0; i < n; i++) {
    const size = i % 3 === 2 ? 3 : 5;
    const lu = size === 5 ? lineups5[i % lineups5.length] : lineups3[i % lineups3.length];
    const o = { seed: 91000 + i * 17, teamSize: size, teamDifficulty: [level, opps[i % opps.length]], mapId: maps[i % maps.length] };
    if (lu) o.teamClasses = lu;
    if (i % 4 === 1) o.tier = 2;
    if (i % 4 === 3) o.tierMix = size === 5 ? 2 : 1;
    if (i % 10 === 7) o.rules = 'lowgrav';
    if (i % 10 === 9) o.rules = 'mayhem';
    out.push(o);
  }
  return out;
}

function run({ level = 'impossible', snapshots = 24, steps = 600, log = null } = {}) {
  const SS = load();
  const kindsList = [['move', 'hp', 'reload'], ['hp', 'reload'], ['move']];
  const res = { level, snapshots: 0, compared: 0, leaks: [], reasons: {} };
  const sc = scenarios(level, snapshots);
  sc.forEach((opts, i) => {
    const snapAt = [25, 55, 85, 40][i % 4];
    const kinds = kindsList[i % kindsList.length];
    const r = snapshot(SS, opts, level, snapAt, kinds, steps, 500 + i);
    res.snapshots++;
    res.compared += r.compared;
    res.reasons[r.reason] = (res.reasons[r.reason] || 0) + 1;
    if (r.leak) res.leaks.push({ opts, snapAt, kinds, ...r.leak });
    if (log) log(`  ${String(i).padStart(2)} ${JSON.stringify({ seed: opts.seed, size: opts.teamSize, vs: opts.teamDifficulty[1], map: opts.mapId, rules: opts.rules || 'standard' })} at ${snapAt}s ${kinds.join('+')}: ${r.changed.length} hidden altered, ${r.compared} steps compared, ${r.reason}${r.leak ? ' ' + JSON.stringify(r.leak) : ''}`);
  });
  return res;
}

if (require.main === module) {
  const argv = process.argv.slice(2), fi = argv.indexOf('--flat');
  if (fi >= 0) {
    // Try other Impossible values (e.g. every behaviour switched on): node tools/fairness_check.js impossible 40 --flat f.json
    const SS = load(), P = require('./imp_pool.js');
    const flat = JSON.parse(fs.readFileSync(argv.splice(fi, 2)[1], 'utf8')), rest = {};
    for (const [k, v] of Object.entries(flat)) { if (k.startsWith('prof.')) SS.DIFFICULTY.impossible[k.slice(5)] = v; else rest[k] = v; }
    SS.DIFFICULTY.impossible.imp = P.applyFlat(SS.squad.IMPOSSIBLE, rest);
  }
  const level = argv[0] || 'impossible';
  const n = parseInt(argv[1] || '24', 10);
  const r = run({ level, snapshots: n, log: console.log });
  console.log(`${level}: ${r.snapshots} snapshots, ${r.compared} steps compared, ${r.leaks.length} leaks; endings ${JSON.stringify(r.reasons)}`);
}

module.exports = { run, observe, alter, snapshot, scenarios };
