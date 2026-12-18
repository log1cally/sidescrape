// Bosses and the roles that change shape: the Burrower underground, the Hive
// seed that roots into a nest, the Reaper's seed pods, the Reaper and the
// Bloat. Boss phases are a list by HP threshold; crossing one fires its hooks
// (double charge, seed lines, Bombers from the back, the split).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  const D = SS.yieldData;
  const H = SS.yield.Harvest.prototype;
  const CELL = SS.map.CELL;

  // ---- Burrower ---------------------------------------------------------------------

  // A player tank within 150 px forces it up, stunned for a second.
  H.forcedUp = function (t) {
    const r = t.yu.role.forceSurface || 150;
    if (!this.playerTanks().some((p) => U.dist(p.x, p.y, t.x, t.y) < r)) return false;
    if (t.yu.ab.surface && t.yu.ab.surface.state === 'windup') t.yu.ab.surface.cancel(false);
    this.surfaceUnit(t, true);
    return true;
  };

  H.surfaceUnit = function (t, forced) {
    const u = t.yu;
    if (!u.burrowed) return;
    u.burrowed = false;
    t.noHit = false;
    t.x = U.clamp(t.x, 30, this.map.W - 30); t.y = U.clamp(t.y, 30, this.map.H - 30);
    this.g.resolveStatic(t);
    if (forced) { this.stun(t, u.role.surfaceStun || 1, 'stun'); this.stats.forcedUp = (this.stats.forcedUp || 0) + 1; }
    this.g.emit('ysurface', { unit: t, x: t.x, y: t.y, forced: !!forced });
  };

  // Beside the target silo, or at the edge of the paving nearest it.
  H.surfacePoint = function (t, silo) {
    const s = silo || this.silos[0];
    let best = null, bd = Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (k * U.TAU) / 24;
      for (let r = s.w / 2 + 40; r < 420; r += 20) {
        const x = s.x + FM.cos(a) * r, y = s.y + FM.sin(a) * r;
        if (this.isPaved(x, y) || !this.map.walkable(x, y) || x < 40 || y < 40 || x > this.map.W - 40 || y > this.map.H - 40) continue;
        if (r < bd) { bd = r; best = { x, y }; }
        break;
      }
    }
    return best || { x: s.x + 200, y: s.y };
  };

  // ---- Hive seed and nest --------------------------------------------------------------

  // Open, unlit, unpaved ground 600 to 1000 px from the base, away from other nests.
  H.pickRootSpot = function (t) {
    const b = this.map.bases[0], R = t.yu.role.rootRange;
    const cands = [];
    for (let k = 0; k < 36; k++) {
      const a = (k * U.TAU) / 36;
      for (const r of [R[0], (R[0] + R[1]) / 2, R[1]]) {
        const x = b.x + FM.cos(a) * r, y = b.y + FM.sin(a) * r;
        if (x < 60 || y < 60 || x > this.map.W - 60 || y > this.map.H - 60) continue;
        if (!this.map.walkable(x, y) || this.isLit(x, y) || this.isPaved(x, y) || this.map.inBush(x, y)) continue;
        if (this.live.some((o) => o !== t && o.yu.rootSpot && U.dist(o.yu.rootSpot.x, o.yu.rootSpot.y, x, y) < 220)) continue;
        cands.push({ x, y, d: U.dist(t.x, t.y, x, y) });
      }
    }
    if (!cands.length) return { x: b.x + 800, y: b.y };
    cands.sort((p, q) => p.d - q.d);
    const k = Math.floor(t.yu.rng() * Math.min(5, cands.length));
    return cands[k];
  };

  H.landUnit = function (t) {
    t.yu.flying = false;
    t.vel = 0;
  };

  H.growNest = function (t) {
    const n = t.yu.role.nest;
    t.def = this.variant(t.def, 'nest', { hp: n.hp, len: n.len, wid: n.wid, mass: 9999, armour: { front: n.armour, side: n.armour, rear: n.armour }, speedF: 0 });
    t.hp = n.hp;
    t.yu.rooted = true;
    t.yu.nestDef = t.def;
    this.g.emit('ynest', { unit: t, x: t.x, y: t.y });
    this.g.say(null, 'A Hive seed has rooted. Burn the nest before it fills the field!');
  };

  H.openCore = function (t, on) {
    const n = t.yu.role.nest;
    if (!t.yu.nestDef) return;
    t.yu.coreOpen = on;
    t.def = on ? this.variant(t.yu.nestDef, 'core', { armour: { front: n.coreArmour, side: n.coreArmour, rear: n.coreArmour } }) : t.yu.nestDef;
  };

  H.nestAlive = function (t) {
    let n = 0;
    for (const u of this.live) if (u.yu.nest === t) n++;
    return n;
  };

  H.nestSpawn = function (t) {
    const n = t.yu.role.nest;
    if (!this.wave || this.wave.state !== 'wave') return;
    for (let i = 0; i < this.addCount(n.spawn) && this.nestAlive(t) < n.maxAlive && this.broodRoom(); i++) {
      const a = t.yu.rng() * U.TAU;
      const p = this.openPoint(t.x + FM.cos(a) * 55, t.y + FM.sin(a) * 55);
      const r = this.spawnUnit('rusher', p.x, p.y, { yu: { ring: D.ROLES.rusher.slots, nest: t, brood: true } });
      r.yu.brood = true;
      this.stats.brood = (this.stats.brood || 0) + 1;
    }
  };

  // Hatched and spawned units (nests, pods, the Bloat's Bombers) have a ceiling, so a
  // neglected field fills up but never without limit.
  H.broodRoom = function () {
    let n = 0;
    for (const u of this.live) if (u.yu.brood) n++;
    return n < D.RULES.maxBrood;
  };

  // Boss adds (and what nests and pods hatch) scale with the team-size budget row, as the
  // spec scales boss adds: a lone tank faces one Rusher a spawn, a team of 7 three.
  H.addCount = function (base) {
    return Math.max(1, Math.round(base * this.sizeRow.budget));
  };

  // ---- Seed pods ------------------------------------------------------------------------

  H.dropPod = function (x, y) {
    if (!this.broodRoom()) return null;
    const p = this.openPoint(x, y);
    const pod = this.spawnUnit('pod', p.x, p.y, { yu: { brood: true } });
    pod.yu.brood = true;
    return pod;
  };

  H.hatchPod = function (pod) {
    if (!pod.alive) return;
    const n = this.addCount(pod.yu.role.hatch.rushers);
    pod.alive = false;
    pod.hp = 0;
    pod.yu.left = true;
    this.removeLive(pod);
    for (let i = 0; i < n && this.broodRoom(); i++) {
      const a = (i / n) * U.TAU;
      const p = this.openPoint(pod.x + FM.cos(a) * 26, pod.y + FM.sin(a) * 26);
      const r = this.spawnUnit('rusher', p.x, p.y, { yu: { ring: D.ROLES.rusher.slots, brood: true } });
      r.yu.brood = true;
    }
    this.g.emit('yhatch', { x: pod.x, y: pod.y });
  };

  // ---- Bosses --------------------------------------------------------------------------

  H.startBoss = function (id) {
    const role = D.BOSSES[id];
    const edge = 'east';
    let pt = this.spawnPoint(edge) || this.spawnPoint('north') || this.spawnPoint('south') || { x: this.map.W - 120, y: this.map.H / 2 };
    // Big bodies need room: step in from the edge onto the eroded grid.
    const fat = this.navFor(true), n = this.map.nav;
    pt = { x: U.clamp(pt.x, 140, this.map.W - 140), y: U.clamp(pt.y, 140, this.map.H - 140) };
    const f = this.freeCellNear(Math.floor(pt.x / CELL), Math.floor(pt.y / CELL), fat, 12);
    if (fat[Math.floor(pt.y / CELL) * n.cols + Math.floor(pt.x / CELL)] && f) pt = { x: (f[0] + 0.5) * CELL, y: (f[1] + 0.5) * CELL };
    const u = this.spawnUnit(id, pt.x, pt.y, {});
    u.yu.boss = true;
    if (id === 'bloat') u.yu.sacs = { left: role.sacs.hp, right: role.sacs.hp, rear: role.sacs.hp };
    this.boss = { id, role, units: [u], max: u.def.hp, phase: 0, start: this.g.time, bomberAt: 0, done: false, split: false };
    this.stats.bossStart = this.g.time;
    this.g.emit('yboss', { unit: u, id, x: u.x, y: u.y });
    this.g.say(null, `${role.name} is here. ${role.note.counters[0]}.`);
    return u;
  };

  H.bossHp = function () {
    const b = this.boss;
    if (!b) return 0;
    let hp = 0;
    for (const u of b.units) if (u.alive) hp += u.hp;
    return hp;
  };

  H.bossAlive = function () {
    return !!(this.boss && this.boss.units.some((u) => u.alive));
  };

  H.updateBoss = function () {
    const b = this.boss;
    if (!b || b.done) return;
    if (!this.bossAlive() && !b.splitting) {
      b.done = true;
      this.stats.bossTime = this.g.time - b.start;
      this.g.say(null, `${b.role.name} is down!`);
      return;
    }
    const frac = this.bossHp() / b.max;
    const phases = b.role.phases;
    let p = b.phase;
    while (p + 1 < phases.length && frac <= phases[p + 1].from) p++;
    if (p !== b.phase) {
      b.phase = p;
      this.g.emit('yphase', { id: b.id, phase: p, name: phases[p].name, note: phases[p].note });
      this.g.say(null, `${b.role.name}, ${phases[p].name.toLowerCase()}: ${phases[p].note}.`);
      for (const u of b.units) this.applyPhase(u, phases[p]);
      if (phases[p].split && !b.split) this.splitBloat();
    }
    const ph = phases[b.phase];
    if (ph.bombers && this.g.time >= b.bomberAt) {
      b.bomberAt = this.g.time + b.role.bombers.every;
      for (const u of b.units) {
        if (!u.alive) continue;
        for (let i = 0; i < this.addCount(b.role.bombers.count) && this.broodRoom(); i++) {
          const a = u.angle + Math.PI + (i ? 0.5 : -0.5);
          const p2 = this.openPoint(u.x + FM.cos(a) * (u.def.len / 2 + 25), u.y + FM.sin(a) * (u.def.len / 2 + 25));
          const bm = this.spawnUnit('bomber', p2.x, p2.y, { angle: a, yu: { brood: true } });
          bm.yu.brood = true;
        }
      }
    }
  };

  H.applyPhase = function (u, ph) {
    u.yu.doubleCharge = !!ph.double;
    u.yu.seeds = !!ph.seeds;
  };

  // Reaper, phase 3: each charge drops a line of six seed pods along its path.
  H.onChargeStart = function (u, ab) {
    if (!u.yu.seeds) { ab.podsLeft = 0; return; }
    const L = U.dist(ab.line.x, ab.line.y, ab.line.x2, ab.line.y2);
    ab.podsLeft = u.yu.role.seedLine.pods;
    ab.podGap = L / (ab.podsLeft + 1);
    ab.podAt = ab.podGap;
  };

  H.onChargeStep = function (u, ab, step) {
    if (!ab.podsLeft) return;
    ab.podAt -= step;
    if (ab.podAt > 0) return;
    ab.podAt = ab.podGap;
    ab.podsLeft--;
    const a = ab.line.a + Math.PI / 2 * (ab.podsLeft % 2 ? 1 : -1);
    this.dropPod(u.x - FM.cos(ab.line.a) * u.def.len * 0.6 + FM.cos(a) * 30, u.y - FM.sin(ab.line.a) * u.def.len * 0.6 + FM.sin(a) * 30);
  };

  // Bloat, phase 3: two half-Bloats, each with 25% of the full HP, faster.
  H.splitBloat = function () {
    const b = this.boss, main = b.units.find((u) => u.alive);
    if (!main) return;
    b.split = true;
    b.splitting = true;
    const sp = b.role.split;
    const def = this.variant(main.def, 'half', { hp: Math.round(b.max * sp.share), len: Math.round(main.def.len * sp.scale), wid: Math.round(main.def.wid * sp.scale), mass: main.def.mass / 2 });
    const x = main.x, y = main.y, a = main.angle;
    main.alive = false;
    main.yu.left = true;
    this.removeLive(main);
    const halves = [];
    for (const side of [-1, 1]) {
      const px = x - FM.sin(a) * side * 55, py = y + FM.cos(a) * side * 55;
      const p = this.openPoint(px, py);
      const h = this.spawnUnit('bloat', p.x, p.y, { def, angle: a + side * 0.4 });
      h.yu.boss = true;
      h.yu.half = true;
      h.yu.splitSpeed = sp.speed;
      h.yu.sacs = { left: 0, right: 0, rear: 0 };
      this.applyPhase(h, b.role.phases[b.phase]);
      halves.push(h);
    }
    b.units = halves;
    b.splitting = false;
    this.g.emit('ysplit', { x, y });
  };

  H.onBossDeath = function (t) {
    const role = t.yu.role;
    if (role.id === 'bloat') {
      const r = t.yu.half ? role.deathBurst * 0.66 : role.deathBurst;
      this.addFuse('acid', t.x, t.y, r, 160, 0.6, { unit: t, ability: 'burst', role: 'bloat' }, { siloDamage: 400 });
    }
  };

  // Extra damage a shell does to a Yield unit: open weak points, stalls, open cores.
  H.damageMult = function (k, res, hit, shooter) {
    const u = k.yu;
    if (!u) return 1;
    let m = 1;
    if (u.coreOpen) m *= u.role.nest.coreMult;
    if (u.stalled && res.face === 'side') m *= 2;
    if (u.sacs) {
      const which = res.face === 'rear' ? 'rear' : res.face === 'side' ? (hit.ny > 0 ? 'right' : 'left') : null;
      if (which && u.sacs[which] > 0) {
        m *= u.role.sacs.mult;
        u.sacs[which] -= res.damage * m;
        if (u.sacs[which] <= 0) {
          u.sacs[which] = 0;
          this.addFuse('acid', k.x, k.y, u.role.sacs.puddle, 80, 0.5, { unit: k, ability: 'burst', role: 'bloat' }, { siloDamage: 150 });
          this.g.emit('ysac', { unit: k, which, x: k.x, y: k.y });
        }
      }
    }
    if (shooter && shooter.def.weapon === 'flame' && u.role.flameDouble) m *= 2;
    return m;
  };
})();
