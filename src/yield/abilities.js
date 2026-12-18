// Abilities: one small class per capability (lunge, charge, slam, lob, detonate,
// scream, drill, harpoon, surface, root, spawn, spray, hatch). Each runs
// ready -> wind-up -> active -> recovery -> cooldown, and puts its telegraph
// on the ground at the start of the wind-up, before it can do any damage.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom;
  const D = SS.yieldData;
  const DEG = U.DEG, DT = SS.sim.DT;

  class Ability {
    constructor(h, u, spec) {
      this.h = h;
      this.u = u;
      this.s = spec;
      this.state = 'ready';
      this.until = 0;
      this.cdUntil = 0;
      this.tg = null;
      this.moves = false;    // true while it drives the body itself (dashes, charges)
      this.holds = false;    // true while the body must stand still
    }

    get id() { return this.s.id; }
    get now() { return this.h.g.time; }

    // Wind-ups scale with the enemy level (Easy 130%, Insane 85%) and never drop below 0.3 s.
    windup(base = this.s.windup) {
      return Math.max(D.MIN_WINDUP, base * this.h.diff.windup);
    }

    ready() {
      return this.state === 'ready' && this.now >= this.cdUntil && !this.u.yu.stunned && this.u.alive;
    }

    busy() {
      return this.state === 'windup' || this.state === 'active';
    }

    begin(target) {
      if (!this.ready()) return false;
      if (this.canBegin && !this.canBegin(target)) return false;
      this.target = target;
      this.t0 = this.now;
      this.state = 'windup';
      this.until = this.now + this.windup();
      this.tg = this.makeTelegraph(target);
      if (this.tg) { this.tg.windup = this.until - this.now; this.tg.unit = this.u; }
      this.holds = true;
      this.onBegin(target);
      return true;
    }

    telegraphBase(extra) {
      const t = this.s.telegraph || {};
      return this.h.telegraph({ shape: t.shape || 'none', sound: t.sound, ability: this.s.id, role: this.u.yu.role.id, owner: this.u, ...extra });
    }

    makeTelegraph() { return this.telegraphBase({ x: this.u.x, y: this.u.y, r: 20 }); }
    onBegin() {}
    duringWindup() {}
    onActive() { this.finish(); }
    duringActive() { return true; }

    update(dt) {
      if (this.state === 'windup') {
        if (!this.u.alive) { this.cancel(false); return; }
        this.duringWindup(dt);
        if (this.state === 'windup' && this.now >= this.until) {
          this.state = 'active';
          this.activeAt = this.now;
          this.onActive();
        }
      } else if (this.state === 'active') {
        if (this.duringActive(dt)) this.finish();
      } else if (this.state === 'recovery' && this.now >= this.until) {
        this.state = 'ready';
        this.holds = false;
        this.cdUntil = this.now + (this.s.cooldown || 0);
      }
    }

    finish() {
      if (this.state !== 'windup' && this.state !== 'active') return;
      this.h.endTelegraph(this.tg);
      this.moves = false;
      this.state = 'recovery';
      this.until = this.now + (this.s.recovery || 0);
      this.holds = (this.s.recovery || 0) > 0;
    }

    // Interrupted (a stun, a cancelled scream, death): no effect, back to cooldown.
    cancel(refundHalf) {
      if (this.state === 'ready' || this.state === 'recovery') return;
      this.h.endTelegraph(this.tg);
      this.moves = false;
      this.holds = false;
      this.state = 'ready';
      this.cdUntil = this.now + (refundHalf ? (this.s.cooldown || 0) / 2 : this.s.cooldown || 0);
    }
  }

  // ---- Lunge: a short dash at the target, claws on contact ------------------------------
  class Lunge extends Ability {
    makeTelegraph(t) {
      const u = this.u, a = FM.atan2(t.y - u.y, t.x - u.x), L = this.s.range;
      this.dir = a;
      return this.telegraphBase({ x: u.x, y: u.y, x2: u.x + FM.cos(a) * L, y2: u.y + FM.sin(a) * L, w: u.def.wid / 2 + 14 });
    }
    duringWindup() {
      // The rotor pitch rises; the drone turns onto the locked line.
      this.u.angle = U.rotateToward(this.u.angle, this.dir, 6 * DT);
    }
    onActive() {
      this.moves = true;
      this.hit = false;
      this.u.angle = this.dir;
      this.left = this.s.range;
    }
    duringActive(dt) {
      const u = this.u, h = this.h, sp = this.s.range / (this.s.active || 0.35);
      const step = Math.min(this.left, sp * dt);
      this.left -= step;
      u.x += FM.cos(this.dir) * step;
      u.y += FM.sin(this.dir) * step;
      u.vx = FM.cos(this.dir) * sp; u.vy = FM.sin(this.dir) * sp;
      h.g.resolveStatic(u);
      if (!this.hit) {
        for (const t of h.playerTanks()) {
          if (G.obbVsObb(u.obb(), t.obb()) || U.dist(u.x, u.y, t.x, t.y) < (u.def.len + t.def.wid) / 2 + 2) {
            this.hit = true;
            h.contact(t, this.s.damage, { unit: u, tg: this.tg, ability: 'lunge', x: u.x - FM.cos(this.dir) * 20, y: u.y - FM.sin(this.dir) * 20 });
            break;
          }
        }
      }
      return this.hit || this.left <= 0 || this.now - this.activeAt > (this.s.active || 0.35) + 0.05;
    }
  }

  // ---- Charge: a straight run along a locked line (Brute, Reaper) ------------------------
  class Charge extends Ability {
    // The path: from the unit through the target, up to the range, cut short by any
    // building, wall or rock (barricades are smashed through).
    pathTo(t, from = this.u) {
      const a = FM.atan2(t.y - from.y, t.x - from.x), L = this.s.range;
      return { a, x: from.x, y: from.y, x2: from.x + FM.cos(a) * L, y2: from.y + FM.sin(a) * L };
    }
    canBegin(t) {
      return U.dist(this.u.x, this.u.y, t.x, t.y) <= this.s.range;
    }
    makeTelegraph(t) {
      const p = this.pathTo(t);
      this.line = p;
      return this.telegraphBase({ x: p.x, y: p.y, x2: p.x2, y2: p.y2, w: this.u.def.wid / 2 + 22, angle: p.a });
    }
    onBegin() {
      this.reversed = false;
      this.hitSet = new Set();
    }
    duringWindup() {
      this.u.angle = U.rotateToward(this.u.angle, this.line.a, this.u.def.hullTurn * DEG * 3 * DT);
    }
    onActive() {
      const u = this.u, p = this.line;
      this.moves = true;
      u.angle = p.a;
      this.left = U.dist(p.x, p.y, p.x2, p.y2);
      this.trailAt = 0;
      const ex = u.yu.extra;
      this.trail = ex && ex.trail;
      if (this.h.onChargeStart) this.h.onChargeStart(u, this);
    }
    duringActive(dt) {
      const u = this.u, h = this.h, s = this.s, a = this.line.a;
      const step = Math.min(this.left, s.speed * dt);
      this.left -= step;
      u.x += FM.cos(a) * step;
      u.y += FM.sin(a) * step;
      u.vx = FM.cos(a) * s.speed; u.vy = FM.sin(a) * s.speed;
      u.vel = s.speed;
      const o = u.obb();
      // Barricades in the path take the hit; a building, wall or rock stops the charge.
      for (const ob of h.nearStatic(u.x, u.y)) {
        const hit = ob.kind === 'circle' ? G.obbVsCircle(o, ob.x, ob.y, ob.r) : (ob.inMap !== false && G.obbVsObb(o, ob));
        if (!hit) continue;
        if (ob.struct && ob.struct.kind === 'barricade' && ob.struct.alive) {
          h.damageStruct(ob.struct, s.barricadeDamage, { unit: u, tg: this.tg, ability: 'charge' });
          if (!ob.struct.alive) continue;
        }
        u.x -= FM.cos(a) * step; u.y -= FM.sin(a) * step;
        h.g.resolveStatic(u);
        this.stopAgainstWall();
        return true;
      }
      if (u.x < 20 || u.y < 20 || u.x > h.map.W - 20 || u.y > h.map.H - 20) { h.g.resolveStatic(u); return this.endRun(); }
      for (const t of h.playerTanks()) {
        if (this.hitSet.has(t) || !G.obbVsObb(o, t.obb())) continue;
        this.hitSet.add(t);
        this.strike(t, a);
      }
      if (this.trail && (this.trailAt -= step) <= 0) {
        this.trailAt = 45;
        h.addPuddle(u.x, u.y, 32, 20, 4, { unit: u, tg: this.tg, ability: 'charge' });
      }
      if (h.onChargeStep) h.onChargeStep(u, this, step);
      if (this.left <= 0) return this.endRun();
      return false;
    }
    // A tank in the path: contact damage plus (scaled) ram damage, knocked aside and tracked.
    strike(t, a) {
      const u = this.u, h = this.h, s = this.s, S = SS.sim;
      const ma = u.def.mass, mb = t.def.mass;
      const closing = s.speed;
      const ram = s.ramScale ? S.RAM_K * ((ma * mb) / (ma + mb)) * (closing - S.RAM_MIN_SPEED) * (ma / (ma + mb)) * s.ramScale : 0;
      h.contact(t, s.damage, { unit: u, tg: this.tg, ability: this.s.id, x: u.x - FM.cos(a) * 40, y: u.y - FM.sin(a) * 40 });
      if (ram > 0 && t.alive) h.deal(t, ram * h.yieldMul({ unit: u }), { unit: u, tg: this.tg, ability: this.s.id + 'Ram' });
      if (!t.alive) return;
      const side = Math.sign((t.x - u.x) * -FM.sin(a) + (t.y - u.y) * FM.cos(a)) || 1;
      h.knock(t, -FM.sin(a) * side * s.knock + FM.cos(a) * s.knock * 0.3, FM.cos(a) * side * s.knock + FM.sin(a) * s.knock * 0.3, 0.3);
      t.trackedUntil = Math.max(t.trackedUntil, h.g.time + s.track);
      h.g.emit('ycharge', { unit: u, target: t, x: t.x, y: t.y });
    }
    stopAgainstWall() {
      const u = this.u, h = this.h, s = this.s;
      u.vel = 0; u.vx = 0; u.vy = 0;
      this.moves = false;
      h.stun(u, s.stun, s.stall ? 'stall' : 'stun');
      h.g.emit('ystun', { unit: u, x: u.x, y: u.y, stall: !!s.stall });
      this.reversed = true; // no reverse run out of a wall
    }
    // Returns true when the charge is over, false when a reverse run has begun.
    endRun() {
      const u = this.u;
      u.vel = 0; u.vx = 0; u.vy = 0;
      this.moves = false;
      // The Reaper in phase 2 runs the line straight back after a short wind-up.
      if (!this.reversed && u.yu.doubleCharge) {
        this.reversed = true;
        this.h.endTelegraph(this.tg);
        const p = this.line;
        this.line = { a: U.wrapAngle(p.a + Math.PI), x: u.x, y: u.y, x2: u.x - FM.cos(p.a) * this.s.range, y2: u.y - FM.sin(p.a) * this.s.range };
        this.tg = this.telegraphBase({ x: this.line.x, y: this.line.y, x2: this.line.x2, y2: this.line.y2, w: u.def.wid / 2 + 22, angle: this.line.a });
        this.tg.unit = u;
        this.state = 'windup';
        this.t0 = this.now;
        this.until = this.now + this.windup(this.s.reverseWindup || 0.8);
        this.tg.windup = this.until - this.now;
        this.hitSet = new Set();
        return false;
      }
      return true;
    }
  }

  // ---- Slam: a ring of contact damage around (or in front of) the unit -------------------
  class Slam extends Ability {
    centre() {
      const u = this.u;
      if (!this.s.front) return { x: u.x, y: u.y };
      const k = u.def.len / 2 + this.s.radius * 0.5;
      return { x: u.x + FM.cos(u.angle) * k, y: u.y + FM.sin(u.angle) * k };
    }
    makeTelegraph() {
      const c = this.centre();
      const r = this.s.radius + (this.s.front ? 0 : Math.min(this.u.def.len, this.u.def.wid) / 2);
      return this.telegraphBase({ x: c.x, y: c.y, r, follow: !this.s.front });
    }
    onActive() {
      const h = this.h, u = this.u, c = this.centre(), r = this.tg ? this.tg.r : this.s.radius;
      for (const t of h.playerTanks()) {
        const d = U.dist(t.x, t.y, c.x, c.y) - Math.min(t.def.len, t.def.wid) / 2;
        if (d > r) continue;
        h.contact(t, this.s.damage, { unit: u, tg: this.tg, ability: this.s.id, x: u.x, y: u.y });
      }
      h.g.emit('yslam', { unit: u, x: c.x, y: c.y, r });
      this.finish();
    }
  }

  // ---- Lob: an arcing acid glob that lands where the circle was drawn ---------------------
  class Lob extends Ability {
    canBegin(t) {
      const d = U.dist(this.u.x, this.u.y, t.x, t.y);
      return d >= this.s.rangeMin && d <= this.s.range;
    }
    makeTelegraph(t) {
      this.spot = { x: t.x, y: t.y };
      return this.telegraphBase({ x: t.x, y: t.y, r: this.s.radius, land: this.now + this.windup() + this.s.flight });
    }
    duringWindup() {
      const u = this.u;
      u.angle = U.rotateToward(u.angle, FM.atan2(this.spot.y - u.y, this.spot.x - u.x), u.def.hullTurn * DEG * DT);
    }
    onActive() {
      this.h.g.emit('ylob', { unit: this.u, x: this.u.x, y: this.u.y, tx: this.spot.x, ty: this.spot.y, flight: this.s.flight });
      this.landAt = this.now + this.s.flight;
      this.holds = false;
    }
    duringActive() {
      if (this.now < this.landAt) return false;
      const h = this.h, s = this.s, src = { unit: this.u, tg: this.tg, ability: 'lob' };
      // Whoever is still inside the circle when it closes counts as hit (for the dodge counts).
      for (const t of h.playerTanks()) if (U.dist(t.x, t.y, this.spot.x, this.spot.y) < s.radius + 6) this.tg.hits.add(t);
      for (const silo of h.silos) {
        if (silo.alive && U.dist(silo.x, silo.y, this.spot.x, this.spot.y) < s.radius + silo.w / 2) {
          h.checkTelegraphed(src);
          h.damageStruct(silo, s.siloHit * h.yieldMul(src), src);
        }
      }
      h.addPuddle(this.spot.x, this.spot.y, s.radius, s.dps, s.puddleTime, src, s.dps);
      h.g.emit('ysplash', { x: this.spot.x, y: this.spot.y, r: s.radius });
      return true;
    }
  }

  // ---- Detonate: the Bomber stops, flashes, and blows itself up -------------------------
  class Detonate extends Ability {
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: this.s.radius });
    }
    onActive() {
      const h = this.h, u = this.u;
      h.blast(u.x, u.y, this.s.radius, this.s.damage, { unit: u, tg: this.tg, ability: 'detonate', role: 'bomber' });
      this.finish();
      if (u.alive) h.killUnit(u, null, 'detonate');
    }
  }

  // ---- Scream: a channel that reveals the team and calls a pack ---------------------------
  class Scream extends Ability {
    windup() {
      const ex = this.u.yu.extra;
      return super.windup(ex && ex.windup ? ex.windup : this.s.windup);
    }
    radius() {
      const ex = this.u.yu.extra;
      return ex && ex.radius ? ex.radius : this.s.radius;
    }
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: this.radius() });
    }
    onBegin() {
      this.u.yu.screaming = true;
      this.hurtAt = this.u.yu.hurtAt || -99;
    }
    duringWindup() {
      const u = this.u;
      // Any damage during the channel cancels it: stunned 1 s, half the cooldown back.
      if ((u.yu.hurtAt || -99) > this.hurtAt) {
        u.yu.screaming = false;
        this.cancel(true);
        this.h.stun(u, this.s.stun, 'stun');
        this.h.g.emit('yscreamcut', { unit: u, x: u.x, y: u.y });
        this.h.stats.screamsCut = (this.h.stats.screamsCut || 0) + 1;
      }
    }
    onActive() {
      const h = this.h, u = this.u, g = h.g, R = this.radius(), ex = u.yu.extra;
      u.yu.screaming = false;
      for (const t of h.playerTanks()) {
        if (U.dist(t.x, t.y, u.x, u.y) <= R) { t.spottedUntil[1] = Math.max(t.spottedUntil[1], g.time + this.s.reveal); g.remember(1, t); }
      }
      h.stats.screams = (h.stats.screams || 0) + 1;
      g.emit('yscream', { unit: u, x: u.x, y: u.y, r: R });
      if (h.callPack) h.callPack(u.x, u.y, this.s.call, ex && ex.packs ? ex.packs : this.s.packs);
      u.yu.screamedAt = g.time;
      this.finish();
    }
    cancel(refund) {
      this.u.yu.screaming = false;
      super.cancel(refund);
    }
  }

  // ---- Drill: grinds a structure (or a tank in the way) while in contact ------------------
  class Drill extends Ability {
    makeTelegraph(t) {
      const u = this.u, a = FM.atan2(t.y - u.y, t.x - u.x), k = u.def.len / 2 + 6;
      return this.telegraphBase({ x: u.x + FM.cos(a) * k, y: u.y + FM.sin(a) * k, r: 24 });
    }
    contactGap() {
      const t = this.target, h = this.h, u = this.u;
      if (t.struct) return h.gapTo(u, t.struct);
      return U.dist(u.x, u.y, t.tank.x, t.tank.y) - (u.def.len + t.tank.def.len) / 2;
    }
    onActive() {
      this.lost = 0;
      this.holds = true;
    }
    duringActive(dt) {
      const h = this.h, u = this.u, t = this.target, src = { unit: u, tg: this.tg, ability: this.s.id };
      if (t.struct ? !t.struct.alive : !t.tank.alive) return true;
      if (this.contactGap() > 14) { this.lost += dt; return this.lost > 0.5; }
      this.lost = 0;
      h.checkTelegraphed(src);
      if (t.struct) h.damageStruct(t.struct, this.s.structDps * dt * h.yieldMul(src), src);
      else if (this.s.tankDps) h.contact(t.tank, this.s.tankDps * dt, src);
      if (this.tg) { this.tg.x = u.x + FM.cos(u.angle) * (u.def.len / 2 + 6); this.tg.y = u.y + FM.sin(u.angle) * (u.def.len / 2 + 6); }
      u.yu.drilling = t.struct || null;
      return false;
    }
    finish() {
      this.u.yu.drilling = null;
      super.finish();
    }
    cancel(r) {
      this.u.yu.drilling = null;
      super.cancel(r);
    }
  }

  // ---- Harpoon: the Lurker's one shot, after a glint on its bush ---------------------------
  class Harpoon extends Ability {
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: 18 });
    }
    duringWindup() {
      const u = this.u, t = this.target.tank;
      if (!t.alive) { this.cancel(false); return; }
      u.intent.aimX = t.x; u.intent.aimY = t.y;
      u.angle = U.rotateToward(u.angle, FM.atan2(t.y - u.y, t.x - u.x), u.def.hullTurn * DEG * DT);
      u.turretRel = U.clamp(U.wrapAngle(FM.atan2(t.y - u.y, t.x - u.x) - u.angle), -u.def.turretArc * DEG, u.def.turretArc * DEG);
    }
    onActive() {
      const h = this.h, u = this.u, g = h.g;
      u.disp = u.def.disp;
      const n = g.shells.length;
      g.fire(u);
      for (let i = n; i < g.shells.length; i++) { g.shells[i].tg = this.tg; g.shells[i].harpoon = this.s; }
      u.yu.burstUntil = g.time + this.s.burst;
      u.yu.firedAt = g.time;
      if (this.tg) this.tg.fired = true;
      // The telegraph stays until the shell lands (or flies out of range).
      this.finishTg = g.time + 0.4;
      this.state = 'active';
    }
    duringActive() {
      return this.now >= this.finishTg;
    }
  }

  // ---- Surface: the Burrower's cracks spread, then it comes up ----------------------------
  class Surface extends Ability {
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: 34 });
    }
    onActive() {
      this.h.surfaceUnit(this.u, false);
      this.finish();
    }
  }

  // ---- Root: the Hive seed lands and grows a nest ----------------------------------------
  class Root extends Ability {
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: 46 });
    }
    onBegin() {
      this.u.yu.rooting = true;
      this.h.landUnit(this.u);
    }
    onActive() {
      this.u.yu.rooting = false;
      this.h.growNest(this.u);
      this.finish();
    }
    cancel(r) {
      this.u.yu.rooting = false;
      super.cancel(r);
    }
  }

  // ---- Spawn: the nest's core opens and two Rushers crawl out -----------------------------
  class Spawn extends Ability {
    makeTelegraph() { return null; }
    onBegin() { this.h.openCore(this.u, true); }
    onActive() {
      this.h.openCore(this.u, false);
      this.h.nestSpawn(this.u);
      this.finish();
    }
    cancel(r) { this.h.openCore(this.u, false); super.cancel(r); }
  }

  // ---- Spray: the Bloat's cone of acid ----------------------------------------------------
  class Spray extends Ability {
    makeTelegraph() {
      const u = this.u;
      return this.telegraphBase({ x: u.x + FM.cos(u.angle) * u.def.len * 0.45, y: u.y + FM.sin(u.angle) * u.def.len * 0.45, r: this.s.range, angle: u.angle, cone: this.s.cone * DEG });
    }
    onActive() {
      const h = this.h, u = this.u, tg = this.tg, src = { unit: u, tg, ability: 'spray' };
      for (const t of h.playerTanks()) if (h.inDanger(tg, t.x, t.y, Math.min(t.def.len, t.def.wid) * 0.4)) h.acid(t, this.s.damage, src);
      for (let k = 1; k <= 3; k++) {
        const d = (this.s.range * k) / 3.3;
        h.addPuddle(tg.x + FM.cos(tg.angle) * d, tg.y + FM.sin(tg.angle) * d, 26 + k * 8, 25, 4, src);
      }
      h.g.emit('yspray', { unit: u, x: tg.x, y: tg.y, angle: tg.angle, r: this.s.range });
      this.untilEnd = this.now + (this.s.active || 0.3);
    }
    duringActive() { return this.now >= this.untilEnd; }
  }

  // ---- Hatch: a seed pod's ring closes and three Rushers come out --------------------------
  class Hatch extends Ability {
    makeTelegraph() {
      return this.telegraphBase({ x: this.u.x, y: this.u.y, r: 28 });
    }
    onActive() {
      const h = this.h, u = this.u;
      this.finish();
      h.hatchPod(u);
    }
  }

  const KINDS = { lunge: Lunge, charge: Charge, slam: Slam, lob: Lob, detonate: Detonate, scream: Scream, drill: Drill, harpoon: Harpoon, surface: Surface, root: Root, spawn: Spawn, spray: Spray, hatch: Hatch };

  function make(h, u, spec) {
    const C = KINDS[spec.kind];
    if (!C) throw new Error('Unknown ability kind ' + spec.kind);
    return new C(h, u, spec);
  }

  SS.yield.abilities = { Ability, KINDS, make };
})();
