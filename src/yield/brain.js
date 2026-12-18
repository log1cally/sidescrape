// The Yield's bodies and brains. A unit is a Tank (team 1) with a role def, so
// armour, spotting, ramming and shells work as for any tank. Its body moves only
// as its command says (a goal, a flow field, a speed, stop); its brain is one
// utility brain at 10 Hz (unit id mod 6 picks its step) that scores the role's
// actions and issues that command. Also here: attack-ring slots and spawning.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom;
  const D = SS.yieldData;
  const AB = SS.yield.abilities;
  const H = SS.yield.Harvest.prototype;
  const DEG = U.DEG, DT = SS.sim.DT;
  const FAR = SS.yield.FAR;

  // ---- Unit defs ---------------------------------------------------------------------

  // A tank-style def for a role (elite or not), cached per battle.
  H.defFor = function (role, elite, extra) {
    const key = role.id + (elite ? '*' : '') + (extra ? ':' + extra.id : '');
    if (!this.defs) this.defs = new Map();
    if (this.defs.has(key)) return this.defs.get(key);
    const E = D.ELITE, k = elite ? E.scale : 1, gun = role.gun || null;
    let hp = role.hp * (elite ? E.hp : 1);
    if (role.boss) hp = Math.round(hp * this.bossHpMul());
    else hp *= this.tune.hp;
    const add = elite ? E.armour : 0;
    const def = {
      id: 'yield-' + key, name: extra ? extra.name : (elite ? 'Elite ' : '') + role.name, cls: 'yield', yrole: role.id, elite: !!elite,
      hp: Math.round(hp), mass: role.mass * (elite ? 1.4 : 1),
      armour: { front: role.armour.front + add, side: role.armour.side + add, rear: role.armour.rear + add },
      len: Math.round(role.len * k), wid: Math.round(role.wid * k), gunLen: Math.round((role.len * k) / 2),
      speedF: role.speed, speedR: role.speed * 0.5, hullTurn: role.turn, turretTurn: 360, turretArc: gun ? gun.arc : 0, turnLoss: 0,
      pen: gun ? gun.pen : 0, dmg: gun ? gun.dmg : 0, reload: gun ? gun.reload : 99, shellSpeed: gun ? gun.shellSpeed : 1000,
      disp: gun ? gun.disp : 0.02, aimTime: 0.5, range: gun ? gun.range : undefined,
      view: role.view, camo: role.camo, soft: !!role.soft, tier: 1,
    };
    this.defs.set(key, def);
    return def;
  };

  // Variants of a def (a stunned Brute's open rear vent, a nest, an open core).
  H.variant = function (def, key, patch) {
    if (!this.defs) this.defs = new Map();
    const k = def.id + '#' + key;
    if (!this.defs.has(k)) this.defs.set(k, { ...def, ...patch, id: k, armour: { ...def.armour, ...(patch.armour || {}) } });
    return this.defs.get(k);
  };

  H.bossHpMul = function () {
    return this.diff.bossHp * this.sizeRow.bossHp;
  };

  // ---- Spawning and death -------------------------------------------------------------

  H.spawnUnit = function (roleId, x, y, o = {}) {
    const g = this.g, role = D.ROLES[roleId] || D.BOSSES[roleId];
    const extra = o.extra ? D.ELITE_EXTRAS[o.extra] : null;
    const def = o.def || this.defFor(role, !!o.elite, extra);
    const angle = o.angle != null ? o.angle : FM.atan2(this.map.bases[0].y - y, this.map.bases[0].x - x);
    const t = new SS.sim.Tank(g, def, 1, 0, { x, y, angle }, def.name, false);
    t.lane = 'centre';
    g.tanks.push(t);
    this.live.push(t);
    const yu = {
      role, elite: !!o.elite, extra, rng: U.makeRng(g.seed * 977 + t.id * 131 + 7),
      abList: [], ab: {}, cmd: { goal: null }, action: null, actionSince: -99, target: null,
      wave: this.wave ? this.wave.n : 0, born: g.time, hurtAt: -99, stunUntil: -99, crate: null,
      pack: o.pack || null, group: o.group || null, escortOf: null, mutant: !!o.mutant,
      flying: !!role.flies, burrowed: !!o.burrowed, rooted: false, inLight: false, fireFrom: { x: 0, y: 0 },
      canCarry: !!role.carrier, ...o.yu,
    };
    t.yu = yu;
    for (const spec of role.abilities || []) {
      const ab = AB.make(this, t, spec);
      yu.abList.push(ab);
      yu.ab[spec.id] = ab;
    }
    yu.actions = role.actions;
    t.controller = { update: () => { if ((g.tick + t.id) % 6 === 0) this.think(t); return t.intent; } };
    t.reloadLeft = 0;
    if (role.gun) { t.disp = def.disp; }
    this.stats.spawned[role.id] = (this.stats.spawned[role.id] || 0) + 1;
    if (o.elite) this.stats.elites++;
    g.emit('yspawn', { unit: t, role: role.id, x, y, elite: !!o.elite });
    return t;
  };

  H.canCarry = function (t) {
    const r = t.yu.role;
    if (r.boss || r.internal || r.id === 'hive' || r.id === 'shieldbearer') return false;
    return r.carrier || (this.heist && r.heistCarrier);
  };

  // A unit leaves play: killed (death effects, crate dropped) or off the map.
  H.removeLive = function (t) {
    const i = this.live.indexOf(t);
    if (i >= 0) this.live.splice(i, 1);
    for (const ab of t.yu.abList) if (ab.state === 'windup' || ab.state === 'active') ab.cancel(false);
    this.g.memory[0].delete(t.id);
    const c = this.g.player && this.g.player.controller;
    if (c && c.lockTarget === t) c.lockTarget = null;
  };

  H.killUnit = function (t, killer, how) {
    if (!t.alive) return;
    const g = this.g, u = t.yu, role = u.role;
    t.hp = 0;
    t.alive = false;
    t.vel = 0;
    t.deathTime = g.time;
    t.killer = killer || null;
    if (u.crate) { this.dropCrate(u.crate, t.x, t.y); u.crate = null; g.emit('ycrate', { x: t.x, y: t.y, what: 'dropped' }); }
    this.removeLive(t);
    if (killer && killer.team === 0) {
      killer.stats.kills++;
      this.stats.kills[role.id] = (this.stats.kills[role.id] || 0) + 1;
    }
    // Death effects that hurt come with their own short telegraph.
    const db = role.deathBlast;
    if (db && how !== 'detonate' && (how === 'ram' || this.rng() < db.chance)) {
      const det = role.abilities.find((a) => a.kind === 'detonate');
      this.addFuse('blast', t.x, t.y, det.radius, det.damage * db.power, db.fuse, { unit: t, ability: 'deathBlast', role: role.id });
    }
    if (u.extra && u.extra.deathPuddle) this.addFuse('acid', t.x, t.y, u.extra.deathPuddle, 60, 0.5, { unit: t, ability: 'burst', role: role.id });
    if (role.boss && this.onBossDeath) this.onBossDeath(t);
    g.emit('ykill', { unit: t, role: role.id, x: t.x, y: t.y, angle: t.angle, elite: u.elite, killer, how, boss: !!role.boss, nest: !!u.rooted });
  };

  // Off the map at an edge: a survivor (it may come back next wave as an elite).
  H.unitLeaves = function (t) {
    const u = t.yu;
    if (u.crate) { this.loseCrate(u.crate); u.crate = null; }
    t.alive = false;
    u.left = true;
    this.removeLive(t);
    this.stats.escaped++;
    if (!u.role.internal && !u.role.boss && u.role.id !== 'hive') (this.survivors || (this.survivors = [])).push({ role: u.role.id, elite: u.elite, extra: u.extra ? u.extra.id : null });
    this.g.emit('yleave', { unit: t, x: t.x, y: t.y });
  };

  H.stun = function (t, secs, kind) {
    const u = t.yu;
    u.stunUntil = Math.max(u.stunUntil, this.g.time + secs);
    u.stunKind = kind;
    for (const ab of u.abList) if (ab.state === 'windup') ab.cancel(false);
    if (kind === 'stun' && u.role.id === 'brute' && !u.baseDef) {
      // Stunned against a wall: the rear vent opens.
      u.baseDef = t.def;
      const spec = u.role.abilities.find((a) => a.kind === 'charge');
      t.def = this.variant(t.def, 'vent', { armour: { rear: spec.stunRear } });
    }
    if (kind === 'stall') u.stalled = true;
  };

  // ---- Body -------------------------------------------------------------------------

  H.maxSpeed = function (t) {
    const u = t.yu, R = D.RULES;
    let v = u.burrowed ? u.role.burrowSpeed || t.def.speedF : t.def.speedF;
    if (u.splitSpeed) v = u.splitSpeed;
    if (u.inLight) v *= R.lightSlow;
    if (u.crate) v *= R.carrierSpeed;
    if (u.burstUntil > this.g.time) v = u.role.abilities.find((a) => a.kind === 'harpoon').burstSpeed;
    if (u.packSpeed) v *= u.packSpeed;
    if (u.drumUntil > this.g.time) v *= D.ELITE_EXTRAS.drummer.auraSpeed;
    return v;
  };

  // Replaces Game.updateTank for Yield units.
  H.body = function (t, dt, live) {
    if (!live) return;
    const g = this.g, u = t.yu, now = g.time;
    u.inLight = !u.burrowed && this.isLit(t.x, t.y);
    let moving = false, holding = false;
    for (const ab of u.abList) {
      ab.update(dt);
      if (ab.moves) moving = true;
      if (ab.holds && ab.state !== 'ready') holding = true;
    }
    if (!t.alive) return;
    u.stunned = now < u.stunUntil;
    if (!u.stunned && u.baseDef) { t.def = u.baseDef; u.baseDef = null; }
    if (!u.stunned) u.stalled = false;
    const ox = t.x, oy = t.y;
    const c = u.cmd;
    if (moving) {
      // The ability (dash, charge) moved the body this step.
    } else if (u.stunned || holding || u.rooted || c.stop || !c.goal || t.def.speedF <= 0) {
      t.vel = U.approach(t.vel, 0, t.def.speedF * 5 * dt);
      if (c.face != null && !u.stunned && !u.rooted) t.angle = U.rotateToward(t.angle, c.face, t.def.hullTurn * DEG * dt);
      if (t.vel) { t.x += FM.cos(t.angle) * t.vel * dt; t.y += FM.sin(t.angle) * t.vel * dt; this.keepIn(t); }
    } else {
      const sp = this.maxSpeed(t) * (c.speed || 1);
      const wp = this.waypoint(t);
      const desired = FM.atan2(wp.y - t.y, wp.x - t.x);
      const diff = U.angleDiff(desired, t.angle);
      const turn = t.def.hullTurn * DEG * dt;
      t.angle = U.wrapAngle(t.angle + U.clamp(diff, -turn, turn));
      const toGoal = U.dist(t.x, t.y, c.goal.x, c.goal.y);
      let want = sp * (Math.abs(diff) > 1.5 ? 0.15 : Math.max(0.25, FM.cos(diff)));
      if (c.arrive && toGoal < 60) want *= U.clamp(toGoal / 60, 0.1, 1);
      if (toGoal < (c.near || 6)) want = 0;
      t.vel = U.approach(t.vel, want, Math.max(sp, 40) * 4 * dt);
      t.x += FM.cos(t.angle) * t.vel * dt;
      t.y += FM.sin(t.angle) * t.vel * dt;
      this.keepIn(t);
    }
    if (!moving) { t.vx = (t.x - ox) / dt; t.vy = (t.y - oy) / dt; }
    if (Math.abs(t.vel) < 5) t.stillTime += dt; else t.stillTime = 0;
    t.inBush = !u.burrowed && !u.flying && !!this.map.inBush(t.x, t.y);
    if (u.role.gun && !(u.ab.harpoon && u.ab.harpoon.state === 'windup')) t.turretRel = U.approach(t.turretRel, 0, 3 * dt);
    t.reloadLeft = Math.max(0, t.reloadLeft - dt);
    if (u.burrowed && (g.tick + t.id) % 12 === 0) this.tremors.push({ x: t.x, y: t.y, t: now, unit: t });
  };

  // Static collisions for walkers; flyers and burrowers just stay on the map.
  H.keepIn = function (t) {
    const u = t.yu;
    if (u.flying || u.burrowed) {
      t.x = U.clamp(t.x, 15, this.map.W - 15);
      t.y = U.clamp(t.y, 15, this.map.H - 15);
      return;
    }
    this.g.resolveStatic(t);
  };

  H.waypoint = function (t) {
    const c = t.yu.cmd;
    if (c.direct || !c.field || t.yu.flying || t.yu.burrowed) return c.goal;
    const p = this.descend(c.field, t.x, t.y, c.fat);
    if (!p || p.d >= FAR) return c.goal;
    if (p.d === 0) return c.goal;
    return p;
  };

  // Sets the body's command toward a point, choosing a straight line or a flow field.
  H.goTo = function (t, x, y, o = {}) {
    const u = t.yu, c = u.cmd;
    c.goal = { x, y };
    c.stop = false;
    c.speed = o.speed || 1;
    c.arrive = !!o.arrive;
    c.near = o.near || 6;
    c.face = o.face != null ? o.face : null;
    const d = U.dist(t.x, t.y, x, y);
    if (u.flying || u.burrowed) { c.direct = true; c.field = null; return; }
    const big = !!(u.role.boss);
    c.fat = big;
    c.direct = d < 380 && this.map.lineWalkable(t.x, t.y, x, y);
    if (c.direct) { c.field = null; return; }
    const dark = !!(u.role.darkRoute);
    c.field = this.fieldFor(o.key || null, x, y, dark, big);
  };

  // Flow fields by target: structures and exits are static; moving targets are
  // re-keyed by their cell and a one-second slot so the field follows them.
  H.fieldFor = function (key, x, y, dark, fat) {
    if (key) {
      if (key === 'exit') return this.field('exit', () => this.exitGoals(), { dark, fat, stamp: (this.exitEdges || []).join() });
      if (key.startsWith('struct:')) {
        const s = this.structs[+key.slice(7)];
        return this.field(key, () => this.goalsAround(s), { dark, fat });
      }
    }
    const ci = Math.floor(x / 50), cj = Math.floor(y / 50);
    const slot = Math.floor(this.g.time);
    return this.field(`pt:${ci},${cj}`, () => [[x, y]], { dark, fat, stamp: key && key.startsWith('tank:') ? slot : '' });
  };

  H.stop = function (t, face) {
    const c = t.yu.cmd;
    c.stop = true;
    c.face = face != null ? face : null;
  };

  // ---- Attack-ring slots (every 0.5 s) -------------------------------------------------
  // Six slots in a ring 55 px from each targeted tank; each Rusher holds the nearest
  // free one, so a pack surrounds its target. Slots in walls are skipped: a tank in
  // a gap leaves only two to fill.

  H.updateSlots = function () {
    const g = this.g;
    if (!this.slots) this.slots = new Map();
    const claim = new Map();
    for (const u of this.live) {
      const tg = u.yu.target;
      if (!u.yu.ring || !tg || tg.kind !== 'tank' || u.yu.crate) continue;
      if (U.dist(u.x, u.y, tg.tank.x, tg.tank.y) > 420) continue;
      if (!claim.has(tg.tank)) claim.set(tg.tank, []);
      claim.get(tg.tank).push(u);
    }
    this.slots = new Map();
    for (const [tank, units] of claim) {
      const pts = this.ringFor(tank, units[0].yu.ring);
      units.sort((a, b) => U.dist(a.x, a.y, tank.x, tank.y) - U.dist(b.x, b.y, tank.x, tank.y) || a.id - b.id);
      for (const u of units) {
        let best = null, bd = Infinity;
        for (const p of pts) {
          if (p.owner) continue;
          const d = U.dist(u.x, u.y, p.x, p.y);
          if (d < bd) { bd = d; best = p; }
        }
        u.yu.slot = best;
        if (best) best.owner = u;
      }
      this.slots.set(tank, pts);
    }
    for (const u of this.live) {
      const tg = u.yu.target;
      if (u.yu.ring && (!tg || tg.kind !== 'tank' || !this.slots.has(tg.tank))) u.yu.slot = null;
    }
  };

  // The open slots round a tank: those not inside or behind a building, wall or rock.
  H.ringFor = function (tank, ring) {
    const pts = [];
    for (let k = 0; k < ring.count; k++) {
      const a = tank.angle + (k * U.TAU) / ring.count + Math.PI / ring.count;
      const x = tank.x + FM.cos(a) * ring.ring, y = tank.y + FM.sin(a) * ring.ring;
      if (this.map.pointBlocked(x, y, 10)) continue;
      if (this.map.segBlocked(tank.x, tank.y, x, y)) continue;
      pts.push({ k, x, y, owner: null });
    }
    return pts;
  };

  // Slot positions follow their tank between updates.
  H.slotPoint = function (u) {
    const s = u.yu.slot, tg = u.yu.target;
    if (!s || !tg || !tg.tank) return null;
    const ring = u.yu.ring;
    const a = tg.tank.angle + (s.k * U.TAU) / ring.count + Math.PI / ring.count;
    return { x: tg.tank.x + FM.cos(a) * ring.ring, y: tg.tank.y + FM.sin(a) * ring.ring };
  };

  // Never more than two lunges on one tank in the same half second (an Alpha's pack excepted).
  H.lungeAllowed = function (u, tank) {
    if (!this.lunges) this.lunges = new Map();
    const now = this.g.time;
    const list = (this.lunges.get(tank) || []).filter((t) => now - t < 0.5);
    this.lunges.set(tank, list);
    const max = u.yu.ring ? u.yu.ring.maxSimultaneous : 2;
    return list.length < max;
  };

  H.noteLunge = function (tank) {
    if (!this.lunges) this.lunges = new Map();
    const list = this.lunges.get(tank) || [];
    list.push(this.g.time);
    this.lunges.set(tank, list);
  };

  // ---- Targets ------------------------------------------------------------------------
  // Each role lists target kinds in priority order; the first that finds one wins.

  const tankTarget = (k) => (k ? { kind: 'tank', tank: k.tank, x: k.x, y: k.y, seen: k.seen } : null);
  const structTarget = (s) => (s ? { kind: 'struct', struct: s, x: s.x, y: s.y } : null);
  const nearestStruct = (list, x, y) => {
    let best = null, bd = Infinity;
    for (const s of list) {
      if (!s.alive) continue;
      const d = U.dist(x, y, s.x, s.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  };

  const TARGETS = {
    // Rusher: the player tank with the fewest teammates within 250 px; ties to the lowest HP.
    isolatedTank(h, t) {
      let best = null, bs = Infinity;
      const cur = t.yu.target && t.yu.target.tank;
      for (const k of h.perceive()) {
        const d = U.dist(t.x, t.y, k.x, k.y);
        if (d > 1600) continue;
        const s = k.mates * 1000 + (k.tank.hp / k.tank.def.hp) * 300 + d * 0.15 - (k.tank === cur ? 250 : 0);
        if (s < bs) { bs = s; best = k; }
      }
      return tankTarget(best);
    },
    // The silo with the most crates still in it (a carrier loads on touching it).
    silo(h, t) {
      let best = null, bs = -Infinity;
      for (const s of h.silos) {
        if (!s.alive) continue;
        const n = h.homeCrates(s);
        const sc = n * 1000 - U.dist(t.x, t.y, s.x, s.y);
        if (sc > bs) { bs = sc; best = s; }
      }
      if (best && h.homeCrates(best) > 0) return structTarget(best);
      const c = h.nearestCrate(t.x, t.y, 5000);
      if (c) return { kind: 'crate', crate: c, x: c.x, y: c.y };
      return structTarget(best || nearestStruct(h.silos, t.x, t.y));
    },
    // Brute: a barricade between it and the silos.
    barricade(h, t) {
      const silo = nearestStruct(h.silos, t.x, t.y) || h.silos[0];
      const dS = U.dist(t.x, t.y, silo.x, silo.y);
      let best = null, bs = Infinity;
      for (const b of h.barricades) {
        if (!b.alive) continue;
        const dB = U.dist(t.x, t.y, b.x, b.y);
        if (dB > dS || dB > 900) continue;
        const off = segDist(b.x, b.y, t.x, t.y, silo.x, silo.y);
        if (off > 260) continue;
        const s = off + dB * 0.3;
        if (s < bs) { bs = s; best = b; }
      }
      return structTarget(best);
    },
    // Brute: the tank holding the front, the most armoured one closest to its path in.
    frontTank(h, t) {
      const silo = h.silos[0];
      let best = null, bs = Infinity;
      for (const k of h.perceive()) {
        const d = U.dist(t.x, t.y, k.x, k.y);
        if (d > 1300) continue;
        const s = segDist(k.x, k.y, t.x, t.y, silo.x, silo.y) + d * 0.4 - k.tank.def.armour.front * 1.5;
        if (s < bs) { bs = s; best = k; }
      }
      return tankTarget(best);
    },
    // Spitter: a spot where two or more tanks sit within 80 px of each other.
    clusterSpot(h, t) {
      const ks = h.perceive().filter((k) => U.dist(t.x, t.y, k.x, k.y) < 900);
      for (let i = 0; i < ks.length; i++) {
        for (let j = i + 1; j < ks.length; j++) {
          if (U.dist(ks[i].x, ks[i].y, ks[j].x, ks[j].y) <= 160) return { kind: 'point', x: (ks[i].x + ks[j].x) / 2, y: (ks[i].y + ks[j].y) / 2, cluster: true };
        }
      }
      return null;
    },
    // Bomber: a tank that has moved slower than 10 px/s for over 3 s.
    campingTank(h, t) {
      let best = null, bd = Infinity;
      for (const k of h.perceive()) {
        if ((k.tank.slowFor || 0) < 3) continue;
        const d = U.dist(t.x, t.y, k.x, k.y);
        if (d < bd) { bd = d; best = k; }
      }
      return tankTarget(best);
    },
    power(h, t) {
      return structTarget(nearestStruct(h.gens, t.x, t.y) || nearestStruct(h.lights, t.x, t.y));
    },
    generator(h, t) { return structTarget(nearestStruct(h.gens, t.x, t.y)); },
    light(h, t) { return structTarget(nearestStruct(h.lights, t.x, t.y)); },
    // Screamer: the edge of the weakest sector around the base.
    weakSector(h, t) {
      if (!t.yu.screamPoint || (t.yu.screamedAt && t.yu.screamedAt > (t.yu.screamPointAt || -99))) {
        t.yu.screamPoint = h.screamPoint(t);
        t.yu.screamPointAt = h.g.time;
      }
      return { kind: 'point', x: t.yu.screamPoint.x, y: t.yu.screamPoint.y };
    },
    // Lurker: whoever wanders alone near its bush (checked by the harpoon itself).
    loneTank(h, t) {
      let best = null, bd = Infinity;
      for (const k of h.perceive()) {
        if (!k.seen) continue;
        const d = U.dist(t.x, t.y, k.x, k.y);
        if (d < bd) { bd = d; best = k; }
      }
      return tankTarget(best);
    },
    // Shieldbearer: the tank that has dealt the most damage in the last 30 s.
    gunline(h, t) {
      let best = null, bs = 300;
      for (const k of h.perceive()) {
        const s = k.tank.heat || 0;
        if (s > bs) { bs = s; best = k; }
      }
      return tankTarget(best);
    },
    burrowSilo(h, t) {
      if (t.yu.siloPick && t.yu.siloPick.alive) return structTarget(t.yu.siloPick);
      let best = null, bs = -Infinity;
      for (const s of h.silos) {
        if (!s.alive) continue;
        const guards = h.playerTanks().filter((p) => U.dist(p.x, p.y, s.x, s.y) < 400).length;
        const sc = h.homeCrates(s) * 10 - guards * 25;
        if (sc > bs) { bs = sc; best = s; }
      }
      t.yu.siloPick = best;
      return structTarget(best || h.silos[0]);
    },
    rootSpot(h, t) {
      if (!t.yu.rootSpot) t.yu.rootSpot = h.pickRootSpot(t);
      return { kind: 'point', x: t.yu.rootSpot.x, y: t.yu.rootSpot.y };
    },
    // Bosses: the nearest standing silo (crates or not), and with none left the nearest
    // tank, seen or not, so a night can't stall with the boss wandering.
    bossSilo(h, t) { return structTarget(nearestStruct(h.silos, t.x, t.y)); },
    anyTank(h, t) {
      let best = null, bd = Infinity;
      for (const p of h.playerTanks()) {
        const d = U.dist(t.x, t.y, p.x, p.y);
        if (d < bd) { bd = d; best = p; }
      }
      return best ? { kind: 'tank', tank: best, x: best.x, y: best.y, seen: best.spottedUntil[1] >= h.g.time } : null;
    },
    chargeTank(h, t) {
      let best = null, bd = Infinity;
      for (const k of h.perceive()) {
        if (!k.seen) continue;
        const d = U.dist(t.x, t.y, k.x, k.y);
        if (d < bd) { bd = d; best = k; }
      }
      return tankTarget(best);
    },
  };

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = U.clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
    return U.dist(px, py, ax + dx * t, ay + dy * t);
  }

  H.nearestCrate = function (x, y, maxD) {
    let best = null, bd = maxD;
    for (const c of this.crates) {
      if (c.state !== 'dropped') continue;
      const d = U.dist(x, y, c.x, c.y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };

  H.pickTarget = function (t) {
    const u = t.yu;
    if (this.heist && this.canCarry(t) && !u.crate) {
      const s = TARGETS.silo(this, t);
      if (s) return s;
    }
    for (const kind of u.role.targets) {
      const f = TARGETS[kind];
      const tg = f ? f(this, t) : null;
      if (tg) return tg;
    }
    return null;
  };

  // ---- Considerations ------------------------------------------------------------------

  const curve = (v, kind, a, b) => {
    switch (kind) {
      case 'step': return v >= (a != null ? a : 0.5) ? 1 : 0;
      case 'rising': return U.clamp((v - a) / (b - a), 0, 1);
      case 'falling': return U.clamp((b - v) / (b - a), 0, 1);
      case 'bell': { const m = (a + b) / 2, w = (b - a) / 2; return U.clamp(1 - Math.abs(v - m) / w, 0, 1); }
      default: return 0;
    }
  };

  const INPUTS = {
    always: () => 1,
    hasTarget: (h, t, c) => (c.target ? 1 : 0),
    noTarget: (h, t, c) => (c.target ? 0 : 1),
    distToTarget: (h, t, c) => (c.target ? U.dist(t.x, t.y, c.target.x, c.target.y) : Infinity),
    carrying: (h, t) => (t.yu.crate ? 1 : 0),
    notCarrying: (h, t) => (t.yu.crate || !h.canCarry(t) ? 0 : 1),
    crateDist: (h, t) => {
      if (!h.canCarry(t) || t.yu.crate) return Infinity;
      const c = h.nearestCrate(t.x, t.y, 400);
      return c ? U.dist(t.x, t.y, c.x, c.y) : Infinity;
    },
    inSlot: (h, t) => {
      const p = h.slotPoint(t);
      return p && U.dist(t.x, t.y, p.x, p.y) < 18 ? 1 : 0;
    },
    lungeBudget: (h, t, c) => (c.target && c.target.tank && (t.yu.packLunge || h.lungeAllowed(t, c.target.tank)) ? 1 : 0),
    unlit: (h, t) => (t.yu.inLight ? 0 : 1),
    lobInRange: (h, t, c) => {
      if (!c.target) return 0;
      const d = U.dist(t.x, t.y, c.target.x, c.target.y), ab = t.yu.ab.lob;
      return d >= ab.s.rangeMin && d <= ab.s.range ? 1 : 0;
    },
    nearestTank: (h, t) => {
      const n = h.nearestKnown(t.x, t.y);
      return n ? n.d : Infinity;
    },
    hiding: (h, t) => (t.yu.hideUntil > h.g.time ? 1 : 0),
    atStructure: (h, t, c) => (c.target && c.target.struct && h.gapTo(t, c.target.struct) <= 12 ? 1 : 0),
    noExit: (h, t) => (t.yu.noExit ? 1 : 0),
    atScreamPoint: (h, t, c) => (c.target && U.dist(t.x, t.y, c.target.x, c.target.y) < 70 ? 1 : 0),
    bursting: (h, t) => (t.yu.burstUntil > h.g.time ? 1 : 0),
    inBush: (h, t) => (t.inBush ? 1 : 0),
    harpoonShot: (h, t) => (h.harpoonTarget(t) ? 1 : 0),
    atAmbushBush: (h, t) => (t.yu.bush && U.dist(t.x, t.y, t.yu.bush.x, t.yu.bush.y) < 26 ? 1 : 0),
    rooted: (h, t) => (t.yu.rooted ? 1 : 0),
    atRootSpot: (h, t, c) => (c.target && U.dist(t.x, t.y, c.target.x, c.target.y) < 30 ? 1 : 0),
    burrowed: (h, t) => (t.yu.burrowed ? 1 : 0),
    sprayTarget: (h, t) => {
      for (const p of h.playerTanks()) {
        const d = U.dist(t.x, t.y, p.x, p.y);
        if (d < 260 && Math.abs(U.angleDiff(FM.atan2(p.y - t.y, p.x - t.x), t.angle)) < 0.45) return 1;
      }
      return 0;
    },
  };

  // Inputs with an argument: 'abilityReady:charge', 'tankWithin:70', 'chargeLine:charge', ...
  function input(h, t, c, name) {
    const i = name.indexOf(':');
    if (i < 0) return INPUTS[name] ? INPUTS[name](h, t, c) : 0;
    const base = name.slice(0, i), arg = name.slice(i + 1);
    if (base === 'abilityReady') { const ab = t.yu.ab[arg]; return ab && ab.ready() ? 1 : 0; }
    if (base === 'tankWithin') {
      const r = +arg;
      for (const p of h.playerTanks()) if (U.dist(t.x, t.y, p.x, p.y) - (t.def.len + p.def.len) / 4 < r) return 1;
      return 0;
    }
    if (base === 'tankInFront') {
      const r = +arg;
      for (const p of h.playerTanks()) {
        const d = U.dist(t.x, t.y, p.x, p.y) - t.def.len / 2 - p.def.wid / 2;
        if (d < r && Math.abs(U.angleDiff(FM.atan2(p.y - t.y, p.x - t.x), t.angle)) < 0.6) return 1;
      }
      return 0;
    }
    if (base === 'chargeLine') return h.chargeLineClear(t, c.target, t.yu.ab[arg]) ? 1 : 0;
    return 0;
  }

  H.consider = function (t, c, k) {
    return curve(input(this, t, c, k[0]), k[1], k[2], k[3]);
  };

  // A clear straight line to the target within the charge's range (a barricade on
  // the way is fine: the Brute smashes it).
  H.chargeLineClear = function (t, target, ab) {
    if (!target || !ab) return false;
    const d = U.dist(t.x, t.y, target.x, target.y);
    if (d > ab.s.range || d < 60) return false;
    if (target.kind === 'tank' && !target.seen) return false;
    let tx = target.x, ty = target.y;
    if (target.struct) {
      const a = FM.atan2(ty - t.y, tx - t.x), k = Math.max(target.struct.w, target.struct.h) / 2 + 8;
      tx -= FM.cos(a) * k; ty -= FM.sin(a) * k;
    }
    const hit = this.map.raycastStatic(t.x, t.y, tx, ty);
    if (hit === null) return true;
    // Only barricades in the way?
    for (const o of this.map.obstacles) {
      if (o.struct && o.struct.kind === 'barricade') continue;
      if (G.segVsObb(t.x, t.y, tx, ty, o)) return false;
    }
    for (const r of this.map.rocks) if (G.segVsCircle(t.x, t.y, tx, ty, r.x, r.y, r.r) !== null) return false;
    return true;
  };

  // ---- Thinking ---------------------------------------------------------------------

  // A boss that hasn't got anywhere for 2 s shoves off at an angle for a moment, and
  // crushes the barricades, lights and generators it is pressed against.
  H.bossUnstick = function (t) {
    const u = t.yu, now = this.g.time;
    if (!u.stuck) u.stuck = { x: t.x, y: t.y, t: now };
    if (now < (u.shoveUntil || -99)) return true;
    if (now - u.stuck.t < 2) return false;
    const moved = U.dist(t.x, t.y, u.stuck.x, u.stuck.y);
    u.stuck = { x: t.x, y: t.y, t: now };
    if (moved > 15 || !u.cmd.goal || u.cmd.stop) return false;
    for (const s of this.structs) {
      if (s.alive && s.kind !== 'silo' && this.gapTo(t, s) < 10) this.damageStruct(s, 400, { unit: t, ability: 'crush' });
    }
    const a = FM.atan2(u.cmd.goal.y - t.y, u.cmd.goal.x - t.x) + (u.rng() < 0.5 ? -1 : 1) * 1.1;
    u.shoveUntil = now + 1.4;
    u.cmd = { goal: { x: t.x + FM.cos(a) * 160, y: t.y + FM.sin(a) * 160 }, direct: true, speed: 1, stop: false };
    return true;
  };

  H.think = function (t) {
    const g = this.g, u = t.yu, now = g.time;
    if (!t.alive || g.time < 0) return;
    if (u.stunned) return;
    if (u.role.boss && this.bossUnstick(t)) return;
    if (u.burrowed && this.forcedUp(t)) return;
    // Carriers load on touch: a loose crate within 30 px, or a silo with crates in it.
    if (this.canCarry(t) && !u.crate && !u.burrowed && !u.flying && this.tryLoad(t)) return;
    if (u.crate && this.atExit(t.x, t.y)) { this.unitLeaves(t); return; }
    if (this.withdrawing && !u.role.boss && !u.rooted) {
      if (this.atExit(t.x, t.y)) { this.unitLeaves(t); return; }
      this.setAction(t, 'withdraw');
      this.goTo(t, ...this.exitPoint(t), { key: 'exit' });
      return;
    }
    if (u.role.retreatAt && t.hp / t.def.hp < u.role.retreatAt && !u.hidDone) {
      u.hidDone = true;
      u.hideUntil = now + (u.role.hideTime || 8);
      u.hideSpot = this.hideSpot(t);
    }
    const c = { target: this.pickTarget(t) };
    u.target = c.target;
    if (u.escortOf && u.escortOf.alive && !u.crate) {
      const own = c.target ? U.dist(t.x, t.y, c.target.x, c.target.y) : Infinity;
      if (own > 200) { this.setAction(t, 'escort'); ACTS.escort(this, t, c); return; }
    }
    let best = null, bs = 0, cur = 0;
    for (const a of u.actions) {
      let s = a.weight != null ? a.weight : 1;
      for (const k of a.considerations) {
        if (s <= 0) break;
        s *= this.consider(t, c, k);
      }
      if (a.id === u.action) { s *= 1.15; cur = s; }
      if (s > bs) { bs = s; best = a; }
    }
    // No dithering: a running action keeps going for at least 0.5 s while it still scores.
    if (best && u.action && best.id !== u.action && cur > 0 && now - u.actionSince < 0.5) best = u.actions.find((a) => a.id === u.action);
    if (!best) { this.stop(t); return; }
    this.setAction(t, best.id);
    const f = ACTS[best.id];
    if (f) f(this, t, c);
  };

  H.setAction = function (t, id) {
    const u = t.yu;
    if (u.action !== id) { u.action = id; u.actionSince = this.g.time; }
  };

  // A loose crate is grabbed on the way past; taking one out of a silo means standing
  // at it for a second (a window to shoot the thief). Returns true while loading.
  H.tryLoad = function (t) {
    const R = D.RULES, u = t.yu, now = this.g.time;
    const c = this.nearestCrate(t.x, t.y, R.crateGrab + t.def.len / 2);
    if (c) { u.loading = null; this.loadCrate(t, c); return false; }
    if (u.loading) {
      const s = u.loading.silo;
      const home = s.alive && s.crates.find((k) => k.state === 'home');
      if (!home || this.gapTo(t, s) > 14) { u.loading = null; return false; }
      if (now - u.loading.t >= R.siloLoad) { u.loading = null; this.loadCrate(t, home); return false; }
      this.stop(t, FM.atan2(s.y - t.y, s.x - t.x));
      return true;
    }
    for (const s of this.silos) {
      if (!s.alive || this.gapTo(t, s) > 8) continue;
      if (s.crates.some((k) => k.state === 'home')) { u.loading = { silo: s, t: now }; this.stop(t, FM.atan2(s.y - t.y, s.x - t.x)); return true; }
    }
    return false;
  };

  // The nearest exit point (for the field's goal and the straight-line fallback).
  H.exitPoint = function (t) {
    const m = this.map, edges = this.exitEdges || this.layout.edges;
    let best = null, bd = Infinity;
    for (const e of edges) {
      const p = e === 'north' ? [this.clampSpan(e, t.x), 30] : e === 'south' ? [this.clampSpan(e, t.x), m.H - 30] : e === 'east' ? [m.W - 30, this.clampSpan(e, t.y)] : [30, this.clampSpan(e, t.y)];
      const d = U.dist(t.x, t.y, p[0], p[1]);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };

  H.hideSpot = function (t) {
    const n = this.nearestKnown(t.x, t.y);
    let best = null, bs = -Infinity;
    for (const b of this.map.bushes) {
      const d = U.dist(t.x, t.y, b.x, b.y);
      if (d > 900) continue;
      const away = n ? U.dist(b.x, b.y, n.k.x, n.k.y) : 500;
      const s = away - d * 0.6 - (this.isLit(b.x, b.y) ? 800 : 0);
      if (s > bs) { bs = s; best = b; }
    }
    return best ? { x: best.x, y: best.y } : { x: t.x, y: t.y };
  };

  // Lurker: a lone tank, outside the light, within 300 px, showing its side or rear.
  H.harpoonTarget = function (t) {
    const ab = t.yu.ab.harpoon;
    for (const k of this.perceive()) {
      if (!k.seen) continue;
      const p = k.tank;
      const d = U.dist(t.x, t.y, p.x, p.y);
      if (d > ab.s.range - 10) continue;
      if (this.isLit(p.x, p.y)) continue;
      if (k.mates > 0) continue;
      const rel = Math.abs(U.wrapAngle(FM.atan2(t.y - p.y, t.x - p.x) - p.angle));
      if (rel < 45 * DEG) continue;
      if (this.map.segBlocked(t.x, t.y, p.x, p.y)) continue;
      return { kind: 'tank', tank: p, x: p.x, y: p.y, seen: true };
    }
    return null;
  };

  // ---- Actions ------------------------------------------------------------------------

  const ACTS = {
    carry(h, t) {
      const p = h.exitPoint(t);
      h.goTo(t, p[0], p[1], { key: 'exit' });
    },
    withdraw(h, t) {
      const p = h.exitPoint(t);
      h.goTo(t, p[0], p[1], { key: 'exit' });
    },
    grabCrate(h, t) {
      const c = h.nearestCrate(t.x, t.y, 400);
      if (c) h.goTo(t, c.x, c.y);
    },
    raid(h, t, c) {
      let tg = c.target;
      if (!tg || (tg.kind !== 'struct' && tg.kind !== 'crate') || (tg.struct && tg.struct.kind !== 'silo')) tg = TARGETS.silo(h, t);
      if (!tg) { h.stop(t); return; }
      if (tg.kind === 'crate') h.goTo(t, tg.x, tg.y);
      else h.goTo(t, tg.x, tg.y, { key: 'struct:' + tg.struct.id });
    },
    approach(h, t, c) {
      const tg = c.target;
      if (!tg) { h.stop(t); return; }
      if (tg.kind === 'struct') h.goTo(t, tg.x, tg.y, { key: 'struct:' + tg.struct.id });
      else if (tg.kind === 'tank') h.goTo(t, tg.x, tg.y, { key: 'tank:' + tg.tank.id });
      else h.goTo(t, tg.x, tg.y);
    },
    takeSlot(h, t, c) {
      const p = h.slotPoint(t);
      if (!p) { ACTS.approach(h, t, c); return; }
      const tank = c.target.tank;
      if (U.dist(t.x, t.y, p.x, p.y) < 18) { h.stop(t, FM.atan2(tank.y - t.y, tank.x - t.x)); return; }
      h.goTo(t, p.x, p.y, { arrive: true, near: 10 });
    },
    lunge(h, t, c) {
      const tank = c.target.tank;
      if (t.yu.ab.lunge.begin({ x: tank.x, y: tank.y, tank })) { h.noteLunge(tank); t.yu.packLunge = false; }
    },
    charge(h, t, c) {
      if (t.yu.ab.charge.begin({ x: c.target.x, y: c.target.y, tank: c.target.tank, struct: c.target.struct })) h.stop(t);
    },
    slam(h, t) {
      const ab = t.yu.ab.slam || t.yu.ab.bash;
      if (ab.begin({ x: t.x, y: t.y })) h.stop(t);
    },
    bash(h, t) {
      if (t.yu.ab.bash.begin({ x: t.x, y: t.y })) h.stop(t);
    },
    kite(h, t) {
      const n = h.nearestKnown(t.x, t.y);
      if (!n) { h.stop(t); return; }
      const a = FM.atan2(t.y - n.k.y, t.x - n.k.x);
      let best = null, bs = -Infinity;
      for (const da of [0, 0.5, -0.5, 1, -1]) {
        const x = t.x + FM.cos(a + da) * 220, y = t.y + FM.sin(a + da) * 220;
        if (!h.map.walkable(x, y)) continue;
        const s = U.dist(x, y, n.k.x, n.k.y) - (h.isLit(x, y) ? 200 : 0) - Math.abs(da) * 30;
        if (s > bs) { bs = s; best = { x, y }; }
      }
      if (best) h.goTo(t, best.x, best.y);
      else ACTS.flee(h, t);
    },
    flee(h, t) {
      const n = h.nearestKnown(t.x, t.y);
      if (!n) { h.stop(t); return; }
      const a = FM.atan2(t.y - n.k.y, t.x - n.k.x);
      const p = h.openPoint(t.x + FM.cos(a) * 260, t.y + FM.sin(a) * 260);
      h.goTo(t, p.x, p.y);
    },
    lob(h, t, c) {
      const tg = c.target;
      // Lead a moving tank a little; the circle is where the glob will land.
      if (t.yu.ab.lob.begin({ x: tg.x, y: tg.y })) h.stop(t);
    },
    // Spitter: stand 450 to 600 px from the nearest tank, unlit, within range of the target.
    holdRange(h, t, c) {
      const tg = c.target, keep = t.yu.role.keep;
      const ks = h.perceive();
      let best = null, bs = -Infinity;
      for (let k = 0; k < 12; k++) {
        const a = (k * U.TAU) / 12;
        const R = (tg.cluster ? 520 : 500);
        const x = tg.x + FM.cos(a) * R, y = tg.y + FM.sin(a) * R;
        if (x < 40 || y < 40 || x > h.map.W - 40 || y > h.map.H - 40 || !h.map.walkable(x, y)) continue;
        let nd = Infinity;
        for (const kk of ks) nd = Math.min(nd, U.dist(x, y, kk.x, kk.y));
        let s = -U.dist(t.x, t.y, x, y) * 0.5;
        if (nd < keep[0]) s -= (keep[0] - nd) * 3;
        if (h.isLit(x, y)) s -= 600;
        if (s > bs) { bs = s; best = { x, y }; }
      }
      if (best) h.goTo(t, best.x, best.y, { arrive: true, near: 20 });
      else h.stop(t);
    },
    detonate(h, t, c) {
      if (t.yu.ab.detonate.begin({ x: t.x, y: t.y })) h.stop(t);
    },
    scream(h, t) {
      if (t.yu.ab.scream.begin({ x: t.x, y: t.y })) h.stop(t);
    },
    travel(h, t, c) {
      if (c.target) h.goTo(t, c.target.x, c.target.y, { arrive: true });
    },
    drill(h, t, c) {
      const ab = t.yu.ab.drill || t.yu.ab.harvest;
      if (ab && ab.state === 'ready') ab.begin({ x: c.target.x, y: c.target.y, struct: c.target.struct });
      h.stop(t, FM.atan2(c.target.y - t.y, c.target.x - t.x));
    },
    hide(h, t) {
      const p = t.yu.hideSpot;
      if (!p) { h.stop(t); return; }
      if (U.dist(t.x, t.y, p.x, p.y) < 20) h.stop(t);
      else h.goTo(t, p.x, p.y, { arrive: true });
    },
    burst(h, t) {
      if (!t.yu.bush || U.dist(t.x, t.y, t.yu.bush.x, t.yu.bush.y) < 60) t.yu.bush = h.ambushBush(t, true);
      h.goTo(t, t.yu.bush.x, t.yu.bush.y);
    },
    harpoon(h, t) {
      const tg = h.harpoonTarget(t);
      if (tg && t.yu.ab.harpoon.begin(tg)) { h.stop(t); t.yu.bush = null; }
    },
    ambush(h, t) {
      const b = h.map.bases[0];
      h.stop(t, FM.atan2(b.y - t.y, b.x - t.x));
    },
    gotoBush(h, t) {
      if (!t.yu.bush) t.yu.bush = h.ambushBush(t, false);
      h.goTo(t, t.yu.bush.x, t.yu.bush.y, { arrive: true, near: 8 });
    },
    // Shieldbearer: walk at the gunline (or the silos), the blade toward the fire.
    shieldWalk(h, t, c) {
      const tg = c.target;
      if (!tg) { h.stop(t); return; }
      const d = U.dist(t.x, t.y, tg.x, tg.y);
      const fire = t.yu.fireFrom, fa = FM.hypot(fire.x, fire.y) > 50 ? FM.atan2(fire.y, fire.x) : null;
      if (tg.kind === 'tank' && d < 140) { h.stop(t, fa != null ? fa : FM.atan2(tg.y - t.y, tg.x - t.x)); return; }
      ACTS.approach(h, t, c);
    },
    escort(h, t) {
      const lead = t.yu.escortOf, k = t.yu.escortSlot || 0;
      const back = 70 + (k % 3) * 25, side = ((k % 2) * 2 - 1) * (30 + Math.floor(k / 2) * 22);
      const fx = FM.cos(lead.angle), fy = FM.sin(lead.angle);
      const x = lead.x - fx * back - fy * side, y = lead.y - fy * back + fx * side;
      h.goTo(t, x, y, { arrive: true, near: 12 });
    },
    // Burrower: straight underground to the surfacing point, then up through the cracks.
    burrow(h, t, c) {
      const u = t.yu;
      if (!u.surfacePoint) u.surfacePoint = h.surfacePoint(t, c.target && c.target.struct);
      const p = u.surfacePoint;
      if (U.dist(t.x, t.y, p.x, p.y) < 12) { if (u.ab.surface.begin({ x: p.x, y: p.y })) h.stop(t); return; }
      h.goTo(t, p.x, p.y, { arrive: true, near: 4 });
    },
    fly(h, t, c) {
      if (c.target) h.goTo(t, c.target.x, c.target.y, { arrive: true, near: 4 });
    },
    root(h, t) {
      if (t.yu.ab.root.begin({ x: t.x, y: t.y })) h.stop(t);
    },
    nest(h, t) {
      h.stop(t);
      const ab = t.yu.ab.spawn;
      if (ab.ready() && h.nestAlive(t) < t.yu.role.nest.maxAlive) ab.begin({ x: t.x, y: t.y });
    },
    hatch(h, t) {
      h.stop(t);
      t.yu.ab.hatch.begin({ x: t.x, y: t.y });
    },
    spray(h, t) {
      if (t.yu.ab.spray.begin({ x: t.x, y: t.y })) h.stop(t);
    },
  };

  H.ambushBush = function (t, next) {
    const b0 = this.map.bases[0];
    let best = null, bs = -Infinity;
    for (const b of this.map.bushes) {
      const d = U.dist(b.x, b.y, b0.x, b0.y);
      if (d < 300 || d > 1100 || this.isLit(b.x, b.y)) continue;
      if (next && t.yu.bush && U.dist(b.x, b.y, t.yu.bush.x, t.yu.bush.y) < 80) continue;
      const taken = this.live.some((o) => o !== t && o.yu.bush && o.yu.bush.x === b.x && o.yu.bush.y === b.y);
      const s = -U.dist(t.x, t.y, b.x, b.y) * (next ? 1 : 0.4) - Math.abs(d - 650) * 0.5 - (taken ? 600 : 0) + t.yu.rng() * 120;
      if (s > bs) { bs = s; best = b; }
    }
    return best ? { x: best.x, y: best.y } : { x: t.x, y: t.y };
  };

  SS.yield.brain = { TARGETS, INPUTS, ACTS, curve, input };
})();
