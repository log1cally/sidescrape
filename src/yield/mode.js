// Harvest Night: the mode. Sets up the player team (1 to 7 tanks, fill order
// heavy, medium, light, TD, medium, heavy, light) at the repair yard, swaps in
// this mode's versions of a few Game methods (on the game object only, so 'team'
// and 'ffa' battles run exactly as before), and runs the night: lull, wave,
// lull ... seven waves, the boss, then the result.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom, A = SS.armour;
  const D = SS.yieldData;
  const H = SS.yield.Harvest.prototype;
  const P = SS.Game.prototype;
  const CELL = SS.map.CELL;

  // Called by Game.setupTeams when opts.mode is 'harvest'.
  function setup(g, opts) {
    const h = new SS.yield.Harvest(g, opts);
    g.harvest = h;
    g.battleTime = D.RULES.nightCap;
    h.install();
    h.setupTeam(opts);
    h.initDirector();
    h.startNight();
    return h;
  }

  H.setupTeam = function (opts) {
    const g = this.g, n = this.size, L = this.layout;
    const playerDef = opts.playerTankId ? SS.data.tankById[opts.playerTankId] : null;
    const names = SS.data.BOT_NAMES.slice();
    const pickName = () => names.splice(Math.floor(g.rng() * names.length), 1)[0];
    const classes = D.FILL_ORDER.slice(0, n);
    let playerSlot = -1;
    if (playerDef) {
      playerSlot = classes.indexOf(playerDef.cls);
      if (playerSlot < 0) { playerSlot = n - 1; classes[playerSlot] = playerDef.cls; }
    }
    let t2 = null;
    if (g.tierMix) {
      t2 = new Set(playerDef && playerDef.tier === 2 ? [playerSlot] : []);
      const rest = [...Array(n).keys()].filter((s) => s !== playerSlot);
      while (t2.size < g.tierMix && rest.length) t2.add(rest.splice(Math.floor(g.rng() * rest.length), 1)[0]);
    }
    const tierOf = (slot) => (t2 ? (t2.has(slot) ? 2 : 1) : g.tier);
    for (let slot = 0; slot < n; slot++) {
      const isPlayer = slot === playerSlot;
      const def = isPlayer ? playerDef : g.rng.pick(SS.data.byTier[tierOf(slot)][classes[slot]]);
      const [x, y] = L.spawns[slot];
      const t = new SS.sim.Tank(g, def, 0, slot, { x, y, angle: 0 }, isPlayer ? opts.playerName || 'You' : pickName(), isPlayer);
      t.lane = 'centre';
      t.spawnAt = { x, y };
      t.respawnsLeft = D.RULES.respawns;
      g.tanks.push(t);
      if (isPlayer) g.player = t;
    }
    g.squads = [new SS.yield.HarvestSquad(g, 0)];
    for (const t of g.tanks) if (!t.isPlayer) t.controller = new SS.yield.HarvestBot(t, g);
  };

  // ---- Game methods for this mode -------------------------------------------------------

  H.install = function () {
    const g = this.g, h = this;
    g.updateTank = function (t, dt, live) { if (t.yu) h.body(t, dt, live); else P.updateTank.call(this, t, dt, live); };
    g.resolveStatic = (t) => h.resolveStatic(t);
    g.resolveTankCollisions = () => h.collide();
    g.ram = (a, b, closing, nx, ny, key) => h.ram(a, b, closing, nx, ny, key);
    g.updateShells = (dt) => h.updateShells(dt);
    g.onShellHitTank = (s, k, hit, hx, hy) => h.onShellHitTank(s, k, hit, hx, hy);
    g.applyDamage = (k, dmg, shooter) => h.applyDamage(k, dmg, shooter);
    g.updateSpotting = () => h.updateSpotting();
    g.updateDanger = () => { g.danger[0] = null; g.danger[1] = null; };
    g.enemiesSeenBy = (team) => (team === 0 ? h.seenBy0() : g.tanks.filter((t) => t.alive && t.team === 0 && t.spottedUntil[1] >= g.time));
    // `seenBy` passes through (heights don't: Harvest Night has no low gravity), so a
    // fair (Impossible) bot learns nothing here from units its team can't see.
    g.castRay = (x, y, angle, range, ignore, z, speed, seenBy) => h.castRay(x, y, angle, range, ignore, seenBy);
    g.lineClear = (x0, y0, x1, y1, a, b, blockers, seenBy) => h.lineClear(x0, y0, x1, y1, a, b, blockers, seenBy);
    g.checkEnd = () => h.checkEnd();
    g.earnings = (t) => h.earnings(t);
    g.makeBot = (t) => new SS.yield.HarvestBot(t, g);
  };

  // Static collisions against the nearby buildings, rocks and structures, plus the
  // wrecks of destroyed player tanks (destroyed Yield units leave none).
  H.resolveStatic = function (t) {
    const R = FM.hypot(t.def.len, t.def.wid) / 2;
    let blocked = false;
    const near = this.nearStatic(t.x, t.y);
    for (let iter = 0; iter < 2; iter++) {
      const o = t.obb();
      for (const r of near) {
        if (r.kind === 'circle') {
          if (Math.abs(r.x - t.x) > r.r + R || Math.abs(r.y - t.y) > r.r + R) continue;
          const p = G.obbVsCircle(o, r.x, r.y, r.r);
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        } else {
          if (r.inMap === false || Math.abs(r.x - t.x) > r.hw + R || Math.abs(r.y - t.y) > r.hh + R) continue;
          const p = G.obbVsObb(o, r);
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        }
      }
      const extra = this.g.blockers;   // water and standing solid props (Thistledown)
      if (extra && !(t.yu && (t.yu.flying || t.yu.burrowed))) {
        for (const r of extra) {
          if (Math.abs(r.x - t.x) > r.hw + R || Math.abs(r.y - t.y) > r.hh + R) continue;
          const p = G.obbVsObb(o, r);
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        }
      }
      // Wrecks are solid here only in old replays; otherwise they are shoved (sim.js shoveWrecks).
      if (this.g.fixedWrecks) {
        for (const w of this.wrecks) {
          if (w === t || Math.abs(w.x - t.x) > 2 * R + 10 || Math.abs(w.y - t.y) > 2 * R + 10) continue;
          const p = G.obbVsObb(o, w.obb());
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        }
      }
    }
    const m = this.map;
    const ex = (t.def.len / 2) * Math.abs(FM.cos(t.angle)) + (t.def.wid / 2) * Math.abs(FM.sin(t.angle));
    const ey = (t.def.len / 2) * Math.abs(FM.sin(t.angle)) + (t.def.wid / 2) * Math.abs(FM.cos(t.angle));
    const cx = U.clamp(t.x, ex, m.W - ex), cy = U.clamp(t.y, ey, m.H - ey);
    if (cx !== t.x || cy !== t.y) { t.x = cx; t.y = cy; blocked = true; }
    if (blocked) t.vel *= 0.6;
    if (m.props && !t.yu) this.g.crushProps(t);
  };

  // Tank-to-tank pushes and rams, through a 120 px grid (there can be a hundred units).
  // Burrowers underground and flying seeds pass over; a rooted nest doesn't budge.
  H.collide = function () {
    const g = this.g, C = 120;
    const list = g.tanks.filter((t) => t.alive && !(t.yu && (t.yu.burrowed || t.yu.flying)));
    const grid = new Map();
    for (const t of list) {
      const k = Math.floor(t.x / C) + Math.floor(t.y / C) * 1000;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(t);
    }
    const touching = new Set();
    for (const a of list) {
      const ci = Math.floor(a.x / C), cj = Math.floor(a.y / C);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const cell = grid.get(ci + di + (cj + dj) * 1000);
          if (!cell) continue;
          for (const b of cell) {
            if (b.id <= a.id) continue;
            const p = G.obbVsObb(a.obb(), b.obb());
            if (!p) continue;
            const fa = a.yu && a.yu.rooted ? 0 : b.yu && b.yu.rooted ? 1 : 0.5;
            a.x += p.x * fa; a.y += p.y * fa;
            b.x -= p.x * (1 - fa); b.y -= p.y * (1 - fa);
            const key = a.id * 100000 + b.id;
            touching.add(key);
            if (g.contacts.has(key)) continue;
            const len = FM.hypot(p.x, p.y) || 1, nx = p.x / len, ny = p.y / len;
            const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (closing > SS.sim.RAM_MIN_SPEED) {
              if (!a.yu || !a.yu.rooted) a.vel *= 0.5;
              if (!b.yu || !b.yu.rooted) b.vel *= 0.5;
              if (a.team !== b.team) g.ram(a, b, closing, nx, ny, key);
            }
          }
        }
      }
    }
    // Tanks and units shove wrecks as they shove each other (a rooted nest doesn't).
    // Wrecks aren't on the Yield's paths here, so there are no path cells to re-mark.
    if (!g.fixedWrecks && this.wrecks.length) g.shoveWrecks(list.filter((t) => !(t.yu && t.yu.rooted)), touching, this.wrecks, false);
    g.contacts = touching;
  };

  // Ramming: a Rusher dies to any ram; a charging Brute or Reaper deals its own hit.
  H.ram = function (a, b, closing, nx, ny, key) {
    const g = this.g;
    const charging = (t) => t.yu && t.yu.ab.charge && t.yu.ab.charge.moves;
    if (charging(a) || charging(b)) return;
    const frail = a.yu && a.yu.role.rammedDies ? a : b.yu && b.yu.role.rammedDies ? b : null;
    const other = frail === a ? b : a;
    if (frail && other.team === 0) {
      // Only a tank driving into it counts: a drone bumping into a tank (or clawing it
      // in a lunge) doesn't kill itself.
      const d = FM.hypot(frail.x - other.x, frail.y - other.y) || 1;
      const push = (other.vx * (frail.x - other.x) + other.vy * (frail.y - other.y)) / d;
      if (push < SS.sim.RAM_MIN_SPEED || frail.yu.ab.lunge && frail.yu.ab.lunge.moves) return;
      if ((g.ramCooldown.get(key) || -99) > g.time) return;
      g.ramCooldown.set(key, g.time + 1);
      g.emit('ram', { a: other, b: frail, da: 0, db: frail.hp, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      other.stats.ramDmg += frail.hp;
      this.killUnit(frail, other, 'ram');
      return;
    }
    this.ramming = true;
    P.ram.call(g, a, b, closing, nx, ny, key);
    this.ramming = false;
  };

  // Everything a shell or a ray can hit: player tanks (and their wrecks) and live Yield
  // units above ground.
  H.hittable = function () {
    const out = [];
    for (const t of this.g.tanks) if (t.team === 0) out.push(t);
    for (const u of this.live) if (!u.yu.burrowed) out.push(u);
    return out;
  };

  // The Shieldbearer's blade: a thin box 70 px wide just in front of it.
  H.shieldBox = function (u) {
    const sh = u.yu.role.shield;
    const k = u.def.len / 2 + sh.offset;
    return { x: u.x + FM.cos(u.angle) * k, y: u.y + FM.sin(u.angle) * k, angle: u.angle, hw: 5, hh: (sh.width * (u.yu.elite ? D.ELITE.scale : 1)) / 2 };
  };

  H.updateShells = function (dt) {
    const g = this.g;
    if (!g.shells.length) return;
    const keep = [], targets = this.hittable();
    const shields = this.live.filter((u) => u.yu.role.shield && !u.yu.stunned);
    for (const s of g.shells) {
      const step = s.speed * dt;
      const x1 = s.x + s.dx * step, y1 = s.y + s.dy * step;
      let bestT = Infinity, hitTank = null, hitInfo = null, shield = null;
      const ts = this.map.raycastStatic(s.x, s.y, x1, y1);
      if (ts !== null) bestT = ts;
      for (const k of targets) {
        if (k === s.owner) continue;
        if (Math.abs(k.x - s.x) > step + 90 || Math.abs(k.y - s.y) > step + 90) continue;
        const h2 = G.segVsObb(s.x, s.y, x1, y1, k.obb());
        if (h2 && h2.t < bestT) { bestT = h2.t; hitTank = k; hitInfo = h2; }
      }
      if (s.owner.team === 0) {
        for (const u of shields) {
          if (Math.abs(u.x - s.x) > step + 120 || Math.abs(u.y - s.y) > step + 120) continue;
          const h2 = G.segVsObb(s.x, s.y, x1, y1, this.shieldBox(u));
          if (h2 && h2.t < bestT) { bestT = h2.t; hitTank = null; shield = u; }
        }
      }
      if (bestT <= 1) {
        const hx = s.x + (x1 - s.x) * bestT, hy = s.y + (y1 - s.y) * bestT;
        if (shield) this.onShield(s, shield, hx, hy);
        else if (hitTank) g.onShellHitTank(s, hitTank, hitInfo, hx, hy);
        else { this.onShellWall(s, hx, hy); g.emit('impact', { x: hx, y: hy, owner: s.owner }); }
        continue;
      }
      s.x = x1; s.y = y1;
      s.travelled += step;
      if (s.travelled < (s.gun.range || SS.sim.SHELL_RANGE)) keep.push(s);
      else g.emit('fizzle', { x: s.x, y: s.y });
    }
    g.shells = keep;
  };

  H.onShield = function (s, u, hx, hy) {
    const g = this.g;
    u.stats.blocked += s.gun.dmg;
    u.stats.ricochetsTaken++;
    s.owner.stats.hits++;
    s.owner.stats.ricochetsDealt++;
    u.yu.fireFrom.x += (s.owner.x - u.x) * 0.01 * s.gun.dmg / 100;
    u.yu.fireFrom.y += (s.owner.y - u.y) * 0.01 * s.gun.dmg / 100;
    u.yu.hurtAt = Math.max(u.yu.hurtAt, -99);
    g.emit('hit', { shooter: s.owner, target: u, x: hx, y: hy, res: { outcome: 'ricochet', damage: 0, module: null, face: 'front' }, shield: true });
    g.emit('yshield', { unit: u, x: hx, y: hy });
  };

  // A Lurker's harpoon hitting a structure damages it; your own shells just stop.
  H.onShellWall = function (s, hx, hy) {
    if (s.owner.team !== 1) return;
    for (const st of this.structs) {
      if (!st.alive) continue;
      const o = st.ob;
      if (hx > o.left - 3 && hx < o.left + o.w + 3 && hy > o.top - 3 && hy < o.top + o.h + 3) {
        this.damageStruct(st, s.gun.dmg * 0.5, { unit: s.owner, tg: s.tg, ability: 'harpoon' });
        return;
      }
    }
  };

  H.onShellHitTank = function (s, k, hit, hx, hy) {
    const g = this.g, shooter = s.owner;
    if (!k.alive) { g.emit('impact', { x: hx, y: hy, owner: shooter, wreck: true }); return; }
    if (k.team === shooter.team) { g.emit('impact', { x: hx, y: hy, owner: shooter, ally: k }); return; }
    // Acid leaves a player tank's armour 30% thinner; machine guns don't over-penetrate soft drones.
    let target = k, gun = s.gun;
    if (k.team === 0 && g.time < (k.acidUntil || -99)) {
      const a = k.def.armour, f = D.RULES.acidArmour;
      target = { def: { armour: { front: a.front * f, side: a.side * f, rear: a.rear * f } } };
    }
    if (k.def.soft && gun.weapon === 'mg') gun = { ...gun, weapon: null };
    const res = A.resolveShot(gun, target, hit, g.rng);
    if (k.yu) {
      res.damage = Math.round(res.damage * this.damageMult(k, res, hit, shooter));
      res.module = null;
      if (res.damage > 0) { k.yu.fireFrom.x += (shooter.x - k.x) * 0.01; k.yu.fireFrom.y += (shooter.y - k.y) * 0.01; }
    }
    if (shooter.yu) {
      this.checkTelegraphed({ unit: shooter, tg: s.tg, ability: 'harpoon' });
      res.damage = Math.round(res.damage * this.yieldMul({ unit: shooter }));
      if (s.tg) s.tg.hits.add(k);
      if (s.harpoon) k.trackedUntil = Math.max(k.trackedUntil, g.time + s.harpoon.track);
      k.lastYieldHit = { role: shooter.yu.role.id, t: g.time, x: shooter.x, y: shooter.y };
    }
    shooter.stats.hits++;
    if (res.outcome === 'pen') shooter.stats.pens++;
    else {
      k.stats.blocked += s.gun.dmg;
      if (res.outcome === 'ricochet') { k.stats.ricochetsTaken++; shooter.stats.ricochetsDealt++; }
      else { k.stats.nonPensTaken++; shooter.stats.nonPensDealt++; }
    }
    if (res.module === 'tracks') k.trackedUntil = g.time + SS.sim.TRACK_REPAIR;
    else if (res.module === 'engine') k.engineUntil = g.time + 8;
    else if (res.module === 'gun') k.gunUntil = g.time + 8;
    k.lastHitAt = g.time;
    k.lastHitBy = shooter;
    shooter.firedSeen[k.team] = g.time;
    if (shooter.spottedUntil[k.team] < g.time) {
      k.lastUnseenHit = { x: shooter.x, y: shooter.y, t: g.time };
      g.remember(k.team, shooter, true);
    }
    g.emit('hit', { shooter, target: k, x: hx, y: hy, res });
    if (res.damage > 0) g.applyDamage(k, res.damage, shooter);
  };

  H.castRay = function (x, y, angle, range, ignore, seenBy) {
    const x1 = x + FM.cos(angle) * range, y1 = y + FM.sin(angle) * range;
    let best = null;
    const ts = this.map.raycastStatic(x, y, x1, y1);
    if (ts !== null) best = { t: ts, wall: true };
    const minX = Math.min(x, x1) - 90, maxX = Math.max(x, x1) + 90, minY = Math.min(y, y1) - 90, maxY = Math.max(y, y1) + 90;
    for (const k of this.hittable()) {
      if (k === ignore || k.x < minX || k.x > maxX || k.y < minY || k.y > maxY) continue;
      if (seenBy != null && k.alive && !this.g.isSpotted(k, seenBy)) continue;
      const h2 = G.segVsObb(x, y, x1, y1, k.obb());
      if (h2 && (!best || h2.t < best.t)) best = { t: h2.t, tank: k, hit: h2 };
    }
    if (best) best.dist = best.t * range;
    return best;
  };

  H.lineClear = function (x0, y0, x1, y1, ignoreA, ignoreB, blockers = 'wrecks', seenBy) {
    if (this.map.segBlocked(x0, y0, x1, y1)) return false;
    const minX = Math.min(x0, x1) - 40, maxX = Math.max(x0, x1) + 40, minY = Math.min(y0, y1) - 40, maxY = Math.max(y0, y1) + 40;
    const list = blockers === 'all' ? this.hittable() : this.wrecks;
    for (const k of list) {
      if (k === ignoreA || k === ignoreB) continue;
      if (k.alive && seenBy != null && !this.g.isSpotted(k, seenBy)) continue;
      if (k.x < minX || k.x > maxX || k.y < minY || k.y > maxY) continue;
      if (G.segVsObb(x0, y0, x1, y1, k.obb())) return false;
    }
    return true;
  };

  H.applyDamage = function (k, dmg, shooter) {
    const g = this.g;
    if (!k.alive || dmg <= 0) return;
    if (this.ramming && shooter && shooter.yu && !k.yu) dmg = Math.max(1, Math.round(dmg * this.tune.damage));
    const real = Math.min(dmg, k.hp);
    k.hp -= real;
    if (shooter) {
      shooter.stats.dmg += real;
      if (!k.yu) {
        const e = k.dmgLog.get(shooter.id) || { dmg: 0, t: 0 };
        e.dmg += real; e.t = g.time;
        k.dmgLog.set(shooter.id, e);
      }
    }
    k.stats.dmgTaken += real;
    if (!k.yu && k.team === 0) {
      // What hurts the team, by role and ability (for tools/harvest.js).
      const key = this.curSrc || (shooter && shooter.yu ? shooter.yu.role.id + (this.ramming ? ':ram' : ':shell') : 'other');
      this.stats.dmgBy[key] = (this.stats.dmgBy[key] || 0) + real;
    }
    if (k.yu) {
      k.yu.hurtAt = g.time;
      if (shooter && shooter.team === 0) {
        const sp = k.spottedBy[0];
        if (sp && sp !== shooter && k.spottedUntil[0] >= g.time) sp.stats.spotDmg += real;
      }
      if (k.hp <= 0) this.killUnit(k, shooter, this.ramming ? 'ram' : 'shot');
      return;
    }
    if (k.hp <= 0) {
      k.hp = 0;
      k.alive = false;
      k.vel = 0;
      k.deathTime = g.time;
      k.killer = shooter;
      g.deathOrder.push(k);
      if (shooter) shooter.stats.kills++;
      this.wrecks.push(k);
      const role = shooter && shooter.yu ? shooter.yu.role.id : k.lastYieldHit && g.time - k.lastYieldHit.t < 3 ? k.lastYieldHit.role : 'other';
      this.stats.deaths[role] = (this.stats.deaths[role] || 0) + 1;
      g.emit('kill', { killer: shooter, victim: k });
      if (k.respawnsLeft > 0) g.say(k.isPlayer ? null : k, k.isPlayer ? 'You are down. You return at the start of the next wave.' : "I'm down! Back next wave.");
    }
  };

  // ---- The night ------------------------------------------------------------------

  H.startNight = function () {
    this.wave = { n: 0, state: 'lull', until: D.RULES.firstLull };
    this.lull = true;
    this.repairUsed = new Set();
    this.repairGiven = new Map();
    this.slotsAt = 0;
    this.planNext(1);
  };

  H.update = function (dt) {
    const g = this.g, now = g.time, w = this.wave;
    this.rebuildLight();
    this.updateKnocks(dt);
    this.updateCrates(dt);
    this.updateRestores(dt);
    this.updatePuddles(dt);
    this.updateFuses();
    this.markThreats();
    for (const t of g.tanks) {
      if (t.team !== 0 || !t.alive) continue;
      t.slowFor = FM.hypot(t.vx, t.vy) < 10 ? (t.slowFor || 0) + dt : 0;
    }
    this.slotsAt -= dt;
    if (this.slotsAt <= 0) { this.slotsAt = 0.5; this.updateSlots(); this.updatePacks(); }
    this.directorUpdate(dt);
    this.updateBoss();
    if (this.tremors.length && (g.tick & 31) === 0) this.tremors = this.tremors.filter((p) => now - p.t < 6);
    if (w.state === 'lull') {
      this.repairYard(dt);
      if (now >= w.until) this.startWave(w.n + 1);
    } else if (w.state === 'wave') {
      // The last wave has no next wave to come back in: a destroyed tank with a respawn
      // left returns 30 s after it went down instead.
      if (w.n >= D.WAVES.length && (g.tick & 15) === 0) {
        for (const t of g.tanks) if (t.team === 0 && !t.alive && t.respawnsLeft > 0 && now - t.deathTime >= D.RULES.lastWaveRespawn) this.respawn(t);
      }
      this.checkWaveEnd();
    }
  };

  // Packs: an Alpha speeds its pack up 20% and calls a lunge together; a Drummer
  // speeds up every Yield unit within 250 px by 25%.
  H.updatePacks = function () {
    const now = this.g.time, packs = new Set();
    for (const u of this.live) { u.yu.packSpeed = 0; if (u.yu.pack && u.yu.pack.alpha) packs.add(u.yu.pack); }
    for (const p of packs) {
      if (!p.alpha.alive) { p.alpha = null; continue; }
      const live = p.members.filter((m) => m.alive && !m.yu.crate);
      for (const m of live) m.yu.packSpeed = D.ELITE_EXTRAS.alpha.packSpeed;
      const ready = live.filter((m) => m.yu.slot && this.slotPoint(m) && U.dist(m.x, m.y, this.slotPoint(m).x, this.slotPoint(m).y) < 20);
      if (ready.length >= Math.min(3, live.length) && now - (p.signalAt || -99) > 3) {
        p.signalAt = now;
        for (const m of ready) m.yu.packLunge = true;
        this.g.emit('yalpha', { unit: p.alpha, x: p.alpha.x, y: p.alpha.y });
      }
    }
    for (const d of this.live) {
      if (!d.yu.extra || d.yu.extra.id !== 'drummer') continue;
      const R = D.ELITE_EXTRAS.drummer.aura;
      for (const u of this.live) if (U.dist(u.x, u.y, d.x, d.y) < R) u.yu.drumUntil = now + 0.6;
      if (now - (d.yu.drumAt || -99) > 1) { d.yu.drumAt = now; this.g.emit('ydrum', { unit: d, x: d.x, y: d.y }); }
    }
  };

  H.startWave = function (n) {
    const g = this.g, now = g.time;
    const plan = this.nextPlan && this.nextPlan.n === n ? this.nextPlan : this.planNext(n);
    for (const t of g.tanks) if (t.team === 0 && !t.alive && t.respawnsLeft > 0) this.respawn(t);
    this.lull = false;
    this.wave = { n, state: 'wave', start: now, type: plan.type, label: plan.label, event: plan.event };
    this.withdrawing = false;
    if (plan.event === 'blackout') { this.blackout = true; this.lightDirty = true; }
    if (plan.event === 'fog') this.viewMul = D.EVENTS.fog.view;
    if (plan.event === 'heist') this.heist = true;
    this.beginWaveSpawns(plan);
    if (plan.boss) this.startBoss(plan.boss);
    g.emit('ywave', { n, kind: plan.type, label: plan.label, event: plan.event });
    const ev = plan.event ? ` ${D.EVENTS[plan.event].name}: ${D.EVENTS[plan.event].note.toLowerCase()}.` : '';
    g.say(null, `Wave ${n} of ${D.WAVES.length}: ${plan.label}.${ev}`);
  };

  // A wave ends when spawning is over and every unit is dead or gone (the boss too).
  // Nests and what they hatch don't hold it open; anything still out at 150 s pulls back.
  H.checkWaveEnd = function () {
    const g = this.g, now = g.time, w = this.wave, R = D.RULES;
    // On a boss wave the rest pull back 20 s after the boss falls.
    let capAt = w.start + R.waveCap;
    if (w.plan.boss) {
      if (this.boss && this.boss.done) { if (w.bossDownAt == null) w.bossDownAt = now; capAt = w.bossDownAt + 20; }
      else capAt = Infinity;
    }
    if (!this.withdrawing && now > capAt) {
      this.withdrawing = true;
      this.withdrawAt = now;
      g.say(null, 'They are pulling back into the dark.');
    }
    if (this.withdrawing && now > this.withdrawAt + R.withdrawTime) {
      // Stragglers that never made it out vanish into the dark; a crate they hold drops.
      for (const u of this.live.slice()) {
        if (u.yu.rooted || u.yu.boss) continue;
        if (u.yu.crate) { this.dropCrate(u.yu.crate, u.x, u.y); u.yu.crate = null; }
        this.unitLeaves(u);
      }
    }
    const spawning = w.queue && w.queue.length && now < w.spawnEnd;
    if (spawning) return;
    if (w.plan.boss && !(this.boss && this.boss.done)) return;
    const holding = this.live.some((u) => !u.yu.rooted && !u.yu.brood);
    if (holding) return;
    this.endWave();
  };

  H.endWave = function () {
    const g = this.g, now = g.time, w = this.wave;
    for (const u of this.live.slice()) if (u.yu.brood && !u.yu.rooted) this.unitLeaves(u);
    this.stats.wavesCleared = w.n;
    if (this.blackout) { this.blackout = false; this.lightDirty = true; }
    this.viewMul = 1;
    this.heist = false;
    this.withdrawing = false;
    this.paused = false;
    for (const tg of this.tgs.slice()) if (!tg.owner || !tg.owner.alive) this.endTelegraph(tg);
    g.emit('ywaveend', { n: w.n });
    if (w.n >= D.WAVES.length) { this.won = true; return; }
    this.wave = { n: w.n, state: 'lull', until: now + D.RULES.lull, endedAt: now };
    this.lull = true;
    this.repairUsed = new Set();
    this.repairGiven = new Map();
    g.say(null, `Wave ${w.n} cleared. ${D.RULES.lull} s to repair in the yard.`);
    this.planNext(w.n + 1);
  };

  // A destroyed tank returns at the start of the next wave with half its HP, twice a night.
  H.respawn = function (t) {
    const g = this.g;
    t.respawnsLeft--;
    t.alive = true;
    t.hp = Math.round(t.def.hp * D.RULES.respawnHp);
    const p = this.openPoint(t.spawnAt.x, t.spawnAt.y);
    t.x = p.x; t.y = p.y; t.angle = 0; t.vel = 0; t.turnRate = 0; t.vx = 0; t.vy = 0; t.turretRel = 0;
    t.deathTime = null; t.killer = null;
    t.trackedUntil = t.engineUntil = t.gunUntil = -99;
    t.reloadLeft = 1; t.acidUntil = -99; t.slowFor = 0; t.stillTime = 0;
    t.spottedUntil.fill(-99);
    t.ammo = t.def.magazine || 0; t.fuel = t.def.fuel || 0; t.flaming = false;
    this.wrecks = this.wrecks.filter((w) => w !== t);
    g.deathOrder = g.deathOrder.filter((w) => w !== t);
    if (!t.isPlayer || g.playerBot) t.controller = new SS.yield.HarvestBot(t, g);
    this.stats.respawns = (this.stats.respawns || 0) + 1;
    g.emit('yrespawn', { tank: t, x: t.x, y: t.y });
  };

  // In the lull, tanks inside the repair yard get back up to 25% of their HP and their modules.
  H.repairYard = function (dt) {
    const g = this.g, b = this.map.bases[0], R = D.RULES;
    for (const t of g.tanks) {
      if (t.team !== 0 || !t.alive || U.dist(t.x, t.y, b.x, b.y) > b.r) continue;
      t.trackedUntil = Math.min(t.trackedUntil, g.time);
      t.engineUntil = Math.min(t.engineUntil, g.time);
      t.gunUntil = Math.min(t.gunUntil, g.time);
      const cap = t.def.hp * R.repair, given = this.repairGiven.get(t) || 0;
      if (given >= cap || t.hp >= t.def.hp) { this.repairUsed.add(t); continue; }
      const acc = (t.repairAcc || 0) + (cap / R.repairTime) * dt;
      const whole = Math.min(Math.floor(acc), Math.round(cap - given), t.def.hp - t.hp);
      t.repairAcc = acc - Math.floor(acc);
      if (whole > 0) { t.hp += whole; this.repairGiven.set(t, given + whole); t.stats.repaired = (t.stats.repaired || 0) + whole; }
    }
  };

  H.repairProgress = function (t) {
    if (!t || !this.repairGiven) return 0;
    return (this.repairGiven.get(t) || 0) / (t.def.hp * D.RULES.repair);
  };

  H.checkEnd = function () {
    const g = this.g;
    if (g.result) return;
    let winner = null, reason = null;
    const team = g.tanks.filter((t) => t.team === 0);
    if (this.cratesLeft() === 0) { winner = 1; reason = 'crates'; }
    else if (!team.some((t) => t.alive) && !team.some((t) => t.respawnsLeft > 0)) { winner = 1; reason = 'destroyed'; }
    else if (this.won) { winner = 0; reason = 'night'; }
    else if (g.time >= D.RULES.nightCap) { winner = -1; reason = 'time'; }
    if (winner === null) return;
    g.result = { winner, reason, time: g.time };
    g.result.harvest = this.summary();
    g.emit('end', { result: g.result });
  };

  // What the results screen and the balance tool show.
  H.summary = function () {
    const g = this.g, team = g.tanks.filter((t) => t.team === 0);
    let blocked = 0;
    for (const t of team) blocked += t.stats.blocked;
    return {
      size: this.size, level: this.enemyLevel, ally: this.allyLevel, total: this.totalCrates, saved: this.cratesLeft(),
      waves: this.stats.wavesCleared, wavesTotal: D.WAVES.length, kills: { ...this.stats.kills }, deaths: { ...this.stats.deaths },
      boss: this.bossId, bossTime: this.stats.bossTime, blocked: Math.round(blocked), event: this.eventId,
      telegraphs: JSON.parse(JSON.stringify(this.stats.telegraphs)), returned: this.stats.returned || 0,
      mutants: this.stats.mutants, elites: this.stats.elites, respawns: this.stats.respawns || 0, dmgBy: { ...this.stats.dmgBy },
      spawned: { ...this.stats.spawned },
    };
  };

  // Credits for a night: smaller per kill than a tank battle (there are many more kills),
  // plus every crate saved and every wave cleared.
  H.earnings = function (t) {
    const g = this.g, s = t.stats, r = g.result, E = SS.sim.EARN;
    const won = r && r.winner === t.team;
    const sum = r && r.harvest ? r.harvest : this.summary();
    const items = [
      ['Taking part', E.base],
      ['Damage dealt', s.dmg * 0.3],
      ['Damage blocked by armour', s.blocked * E.blocked],
      ['Kills', s.kills * 15],
      ['Enemies spotted', s.spots * 5],
      ['Crates saved', t.team === 0 ? sum.saved * 60 : 0],
      ['Waves cleared', t.team === 0 ? sum.waves * 80 : 0],
      ['Survived', t.alive ? E.survive : 0],
    ].map(([label, v]) => ({ label, value: Math.round(v) })).filter((x) => x.value > 0);
    const sub = items.reduce((a, x) => a + x.value, 0);
    const bonus = won ? Math.round(sub * (E.winMult - 1)) : 0;
    if (bonus) items.push({ label: 'Night survived (+50%)', value: bonus });
    return { items, total: sub + bonus };
  };

  // Replay checksums also cover the base and the crates in this mode.
  H.mixChecksum = function (mix) {
    for (const s of this.structs) { mix(Math.round(s.hp * 10)); mix(s.alive ? 1 : 0); }
    for (const c of this.crates) mix({ home: 0, carried: 1, dropped: 2, lost: 3 }[c.state]);
    mix(this.wave ? this.wave.n * 10 + (this.wave.state === 'wave' ? 1 : 0) : 0);
    mix(this.live.length);
  };

  // The touch auto-aim's preference (as the bots'): a screaming Screamer, a Bomber
  // coming for you, then a carrier.
  H.aimBonus = function (e, me) {
    const y = e.yu;
    if (!y) return 0;
    if (y.screaming) return 900;
    if (y.role.id === 'bomber' && U.dist(e.x, e.y, me.x, me.y) < 400) return 700;
    if (y.crate) return 500;
    return 0;
  };

  SS.yield.setup = setup;
})();
