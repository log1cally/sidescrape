// Advanced bot tactics, mixed into BotController. Each is switched on per
// difficulty in SS.DIFFICULTY (squad.js):
//   memory, blind fire and pre-aimed corners; reacting to unseen fire;
//   peek-a-boo timed to the enemy's reload, with baiting; shoot and scoot;
//   circling slow targets; sneaky shots from beyond view range; scout fire
//   discipline; sidescraping at corners; weak-spot aim; crossfire; ramming to
//   finish; radio call-outs; personalities and deliberate mistakes; and the
//   Insane-only behaviours (habits, double peeks, staggered fire, wiggling,
//   predictive aim, trading HP).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom, A = SS.armour;
  const DEG = U.DEG, TAU = U.TAU;
  const P = SS.BotController.prototype;

  // Personalities shift ranges, patience and when to back off.
  const TRAITS = {
    aggressive: { range: 0.8, hold: 0.7, retreatHP: 0.2 },
    cautious: { range: 1.15, hold: 1.3, retreatHP: 0.45 },
    sniper: { range: 1.25, hold: 1.1, retreatHP: 0.35 },
    opportunist: { range: 1, hold: 0.9, retreatHP: 0.35 },
  };
  const CLASS_SHORT = { light: 'Light tank', medium: 'Medium', heavy: 'Heavy', td: 'Tank destroyer' };

  P.initTactics = function () {
    this.trait = this.rng.pick(Object.keys(TRAITS));
    this.traitDef = TRAITS[this.trait];
    // Impossible plays every tank to its class's values, with no random personality.
    if (this.imp && this.imp.noTraits) { this.trait = 'opportunist'; this.traitDef = TRAITS.opportunist; }
    this.pushTime *= this.traitDef.hold;
    if (this.imp && this.imp.pushK) this.pushTime *= this.imp.pushK; // how long this class holds before pushing on
    this.lastBlind = -99;
    this.threatHint = null;
    this.scootSeen = this.tank.lastFired;
    this.scootFrom = null;
    this.scootDelay = 0;
    this.circling = null;
    this.ramUntil = -99;
    this.lastCross = -99;
    this.crossMate = null;
    this.lastScoutRetreat = -99;
    this.mistake = null;
    this.mistakeUntil = -99;
    this.peekSide = 0;
    this.peekJitter = 0;
    this.peekWaitStart = null;
    this.baitUntil = -99;
    this.dpWait = null;
    this.staggerStart = null;
    this.aimOffset = { x: 0, y: 0 };
    this.velHist = new Map();
    this.lastShotTarget = null;
    this.killsSeen = 0;
    this.trackCalled = false;
    this.braceUntil = -99;
  };

  // Engagement ranges after personality and any momentary mistake.
  P.range = function () {
    const st = this.style;
    const over = this.mistake === 'overextend' && this.game.time < this.mistakeUntil;
    const k = this.traitDef.range * (over ? 0.55 : 1);
    if (this.imp && this.imp.rangeK) return { minD: st.minD * k * this.imp.rangeK, maxD: st.maxD * k * this.imp.rangeK };
    return { minD: st.minD * k, maxD: st.maxD * k };
  };

  P.radio = function (text, key) {
    if (this.squad && this.squad.human) this.squad.radio(this.tank, text, key);
  };

  P.dirWord = function (p) {
    const g = this.game;
    if (g.mode === 'ffa') return 'flank';
    return { north: 'left', centre: 'centre', south: 'right' }[g.map.laneAt(p.x, p.y, this.tank.team)] + ' lane';
  };

  P.spottedByEnemy = function () {
    const t = this.tank, g = this.game;
    for (let k = 0; k < g.numTeams; k++) if (k !== t.team && t.spottedUntil[k] >= g.time) return true;
    return false;
  };

  // Seconds of reload an enemy has left, as far as we know from seeing (or
  // feeling) it fire. Null means we don't know, so assume it's loaded.
  P.enemyReloadLeft = function (e) {
    const seen = e.firedSeen[this.tank.team];
    if (seen < 0) return null;
    const left = e.def.reload - (this.game.time - seen);
    return left > -4 ? Math.max(0, left) : null;
  };

  P.clearOfFriends = function (x0, y0, x1, y1) {
    const t = this.tank;
    for (const a of this.game.tanks) {
      if (a === t || !a.alive || a.team !== t.team) continue;
      if (G.segVsObb(x0, y0, x1, y1, a.obb())) return false;
    }
    return true;
  };

  // Is a loaded enemy we can see pointing its gun at us?
  P.underAim = function () {
    const t = this.tank;
    for (const e of this.known) {
      if (U.dist(t.x, t.y, e.x, e.y) > SS.bot.AI_DIST.aimedAt) continue;
      if (Math.abs(U.angleDiff(e.turret, FM.atan2(t.y - e.y, t.x - e.x))) > 0.1) continue;
      const r = this.enemyReloadLeft(e);
      if (r === null || r < 0.5) return true;
    }
    return false;
  };

  // ---- Thinking ------------------------------------------------------------------

  // Called every think, before the decision lock. Returns true if it changed state.
  P.tacticsThink = function () {
    const g = this.game, t = this.tank, now = g.time, D = this.diff;

    // Radio: kills and broken tracks.
    if (t.stats.kills > this.killsSeen) { this.killsSeen = t.stats.kills; this.radio(this.rng.pick(['Got one!', 'Target destroyed!', 'Scratch one.']), 'kill'); }
    if (now < t.trackedUntil) { if (!this.trackCalled) { this.trackCalled = true; this.radio("I'm tracked!", 'tracked'); } }
    else this.trackCalled = false;

    // Fire from someone we can't see: turn to face it, or (Hard+) get out of its sight.
    const h = t.lastUnseenHit;
    if (h && !h.handled && now - h.t < 0.6) {
      h.handled = true;
      if (D.unseen === 'slow') this.threatHint = { x: h.x, y: h.y, t: now + 0.8 };
      else {
        this.threatHint = { x: h.x, y: h.y, t: now };
        this.braceUntil = now + 2.5; // stop and turn the front plate towards it
        this.radio(`Taking fire from the ${this.dirWord(h)}!`, 'unseen');
        // Fair levels hide from where the tracer came from, not from the shooter itself.
        const from = t.lastHitBy && this.fair ? this.ghostOf(t.lastHitBy, h) : t.lastHitBy;
        if (D.unseen === 'hide' && !this.target && this.state !== 'move' && from && this.reposition('retreat', from)) return true;
      }
    }

    // Scouts break contact once they've been seen.
    if (D.scout && t.def.cls === 'light' && now - this.lastScoutRetreat > 6 && !this.circling &&
        t.hp / t.def.hp < 0.8 && this.spottedByEnemy() && this.state !== 'move') {
      const near = this.known.find((e) => U.dist(t.x, t.y, e.x, e.y) < 450);
      if (near) {
        this.lastScoutRetreat = now;
        if (this.reposition('retreat', near)) { this.radio("I've been spotted, pulling back.", 'scout'); return true; }
      }
    }

    // Shoot and scoot: after firing, tank destroyers (and sneaky light tanks) slip away.
    if (t.lastFired > this.scootSeen) {
      this.scootSeen = t.lastFired;
      const scooter = (t.def.cls === 'td' && D.scoot) || (t.def.cls === 'light' && D.sneaky) ||
        (this.imp && this.imp.scootAll && !t.def.weapon && t.def.reload >= this.imp.scootAll && (this.imp.scootAny || this.spottedByEnemy()));
      const e = this.lastShotTarget;
      if (scooter && e && e.alive && !this.circling) {
        this.scootFrom = e;
        this.scootDelay = now + (D.scoot === 'quick' ? 0.15 : 0.5);
      }
    }
    if (this.scootFrom && now >= this.scootDelay) {
      let e = this.scootFrom;
      this.scootFrom = null;
      if (this.fair && !e.ghost && !g.isSpotted(e, t.team)) e = this.ghostOf(e); // gone from sight: its last known spot
      if (e.alive && this.reposition('scoot', e, 0)) {
        // Impossible: then wait in that cover until the gun is nearly loaded again.
        if (this.imp && this.imp.coverWait) this.impCover = { until: now + t.reloadLeft + 2, from: e };
        return true;
      }
    }
    return false;
  };

  // When a new target is picked.
  P.onAcquire = function (e) {
    const t = this.tank, D = this.diff, now = this.game.time;
    // Pre-aimed: the gun is already on the spot where it appeared, so no reaction delay.
    if (D.preaim && Math.abs(U.angleDiff(FM.atan2(e.y - t.y, e.x - t.x), t.turret)) < 0.15) this.acquiredAt = now - 5;
    this.mistake = null;
    if (this.rng() < D.mistakes) {
      this.mistake = this.rng.pick(['overextend', 'noAngle', 'hasty']);
      this.mistakeUntil = now + 5;
      if (this.mistake === 'noAngle') this.angleEff = 0;
    }
    this.circling = null;
    if (D.weakspot) this.chooseWeakSpot(e);
  };

  // Called from thinkFight. Returns true if it took a decision.
  P.tacticsFight = function (e, d) {
    const g = this.game, t = this.tank, now = g.time, D = this.diff, st = this.style;
    if (D.weakspot) this.chooseWeakSpot(e);

    // Ram a nearly dead enemy when the ram alone would finish it.
    if (D.ramFinish && (t.def.cls === 'heavy' || t.def.cls === 'medium') && d < 170 && t.hp > e.hp && this.estRam(e) >= e.hp) {
      if (now > this.ramUntil) this.radio('Ramming!', 'ram');
      this.ramUntil = now + 2.5;
      return true;
    }
    // Circle a target that can't turn fast enough to follow.
    const c = this.circling;
    if (c && (c.e !== e || !e.alive || now > c.until || !this.canCircle(e))) this.circling = null;
    if (!this.circling && D.circle && (t.def.cls === 'light' || t.def.cls === 'medium') && d < 500 &&
        t.hp / t.def.hp > 0.35 && this.canCircle(e)) {
      const bearing = FM.atan2(t.y - e.y, t.x - e.x);
      this.circling = { e, dir: U.angleDiff(bearing, e.turret) >= 0 ? 1 : -1, until: now + 10 };
      this.radio('Circling him!', 'circle');
    }
    if (this.circling) return true;

    // Sneaky shots: a light tank fights from just beyond the target's view range.
    if (D.sneaky && t.def.cls === 'light' && d < g.viewOf(e, false) + 20 && now - this.lastReposition > 2 && this.reposition('sneak', e)) return true;

    // Crossfire: a teammate is already shooting this target from our side, so swing round.
    if (D.crossfire && st.flanker && now - this.lastCross > 10) {
      this.lastCross = now;
      if (this.rng() < D.crossfire) {
        const mate = g.tanks.find((a) => a !== t && a.alive && a.team === t.team && a.controller && a.controller.target === e);
        if (mate) {
          const b1 = FM.atan2(t.y - e.y, t.x - e.x), b2 = FM.atan2(mate.y - e.y, mate.x - e.x);
          if (Math.abs(U.angleDiff(b1, b2)) < 45 * DEG) {
            this.crossMate = mate;
            if (this.reposition('crossfire', e)) { this.radio('Moving for a crossfire.', 'cross'); return true; }
          }
        }
      }
    }
    return false;
  };

  // How fast we can swing round a target at 100 px, against how fast it can follow.
  P.canCircle = function (e) {
    const t = this.tank, g = this.game;
    const myV = t.def.speedF * (1 - (t.def.turnLoss || 0.3) * 0.7);
    const w = myV / 100;
    const tracked = g.time < e.trackedUntil;
    const follow = e.def.cls === 'td'
      ? (tracked ? 0.2 : e.def.hullTurn * DEG)
      : ((tracked ? 0 : e.def.hullTurn) + e.def.turretTurn) * DEG;
    if (w < follow * 1.2) return false;
    for (const k of this.known) if (k !== e && U.dist(k.x, k.y, e.x, e.y) < 450) return false;
    return true;
  };

  P.estRam = function (e) {
    const t = this.tank, S = SS.sim;
    const closing = t.def.speedF * 0.85;
    if (closing <= S.RAM_MIN_SPEED) return 0;
    const ma = t.def.mass, mb = e.def.mass;
    return (S.RAM_K * ((ma * mb) / (ma + mb)) * (closing - S.RAM_MIN_SPEED) * ma) / (ma + mb);
  };

  // ---- Acting in a fight -------------------------------------------------------------

  // Called at the start of actFight. Returns true if it set the intent.
  P.tacticsActFight = function (e) {
    const g = this.game, t = this.tank, it = this.intent, now = g.time, D = this.diff;
    if (now < this.ramUntil) {
      const a = FM.atan2(e.y - t.y, e.x - t.x), diff = U.angleDiff(a, t.angle);
      it.steer = U.clamp(diff * 3, -1, 1);
      it.throttle = Math.abs(diff) < 0.7 ? 1 : 0.3;
      return true;
    }
    if (this.circling) {
      const c = this.circling;
      const point = (dir) => {
        const a = FM.atan2(t.y - e.y, t.x - e.x) + dir * 0.5;
        return { x: e.x + FM.cos(a) * 100, y: e.y + FM.sin(a) * 100 };
      };
      let p = point(c.dir);
      if (!g.map.walkable(p.x, p.y, g.navExtra)) { c.dir *= -1; p = point(c.dir); }
      this.driveTo(p.x, p.y, false);
      return true;
    }
    if (this.peek) { this.actPeek(e); return true; }
    // Insane: wiggle the hull while a loaded gun is on us, to spoil the aim.
    if (D.insane && D.insane.wiggle && this.underAim() && !this.style.hold && !this.style.strafe) {
      this.orient(FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.angleEff);
      it.steer = U.clamp(it.steer + FM.sin(now * 9) * 0.6, -1, 1);
      return true;
    }
    return false;
  };

  // Peek-a-boo: cover spots the target can't see, within reach. Hard and Insane
  // find two (one each side) and alternate between them.
  P.findPeekPair = function (e) {
    const g = this.game, t = this.tank, map = g.map, ex = g.navExtra;
    const hull = FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.angleEff;
    const fx = FM.cos(hull), fy = FM.sin(hull);
    const cands = [];
    for (const k of [-55, -80, -110]) cands.push({ x: t.x + fx * k, y: t.y + fy * k, axis: true });
    for (const r of [70, 100, 130]) {
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12;
        cands.push({ x: t.x + FM.cos(a) * r, y: t.y + FM.sin(a) * r, axis: false });
      }
    }
    const good = [];
    for (const c of cands) {
      if (!map.walkable(c.x, c.y, ex) || !map.lineWalkable(t.x, t.y, c.x, c.y, ex)) continue;
      if (!map.segBlocked(e.x, e.y, c.x, c.y)) continue;
      let s = -U.dist(t.x, t.y, c.x, c.y) * 0.2 + (c.axis ? 25 : 0);
      for (const k of this.known) if (k !== e && !map.segBlocked(k.x, k.y, c.x, c.y)) s -= 15;
      good.push({ ...c, s });
    }
    if (!good.length) return null;
    good.sort((a, b) => b.s - a.s);
    const covers = [good[0]];
    if (this.diff.peek === 'random') {
      const b0 = FM.atan2(good[0].y - t.y, good[0].x - t.x);
      const alt = good.find((c) => Math.abs(U.angleDiff(FM.atan2(c.y - t.y, c.x - t.x), b0)) > 80 * DEG);
      if (alt) covers.push(alt);
    }
    return { fire: { x: t.x, y: t.y }, covers };
  };

  // Roll out to fire when nearly reloaded; hide while reloading. With reload
  // awareness, punish the target's reload and wait out a loaded gun aimed at the
  // peek spot (Hard and Insane sometimes poke out to bait the shot).
  P.actPeek = function (e) {
    const g = this.game, t = this.tank, now = g.time, D = this.diff, pk = this.peek;
    const hull = FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.angleEff;
    if (t.reloadLeft > 1) this.peekWaitStart = null;
    let out = t.reloadLeft < 0.6 + this.peekJitter;
    if (D.reloadAware) {
      const er = this.enemyReloadLeft(e);
      const aimed = Math.abs(U.angleDiff(e.turret, FM.atan2(pk.fire.y - e.y, pk.fire.x - e.x))) < 0.15;
      if (er !== null && er > 1.2 && t.reloadLeft < 0.4) out = true;
      else if (out && aimed && (er === null || er < 0.4)) {
        if (this.peekWaitStart === null) this.peekWaitStart = now;
        const patience = t.hp / t.def.hp < 0.4 || (D.insane && D.insane.tradeHP && t.hp / t.def.hp < 0.6) ? 5 : 3;
        if (now - this.peekWaitStart < patience) {
          out = false;
          if (D.reloadAware === 'bait' && now - this.peekWaitStart > 1.2 && now > this.baitUntil + 2.5) this.baitUntil = now + 0.5;
        }
      }
    }
    // Impossible: don't roll out into two or more loaded guns covering the peek spot.
    if (out && this.imp && this.imp.peekSafe && this.loadedGunsOn(pk.fire.x, pk.fire.y) >= this.imp.peekSafe) {
      if (this.peekWaitStart === null) this.peekWaitStart = now;
      if (now - this.peekWaitStart < (this.imp.peekPatience || 3)) out = false;
    }
    if (out && D.insane && D.insane.doublePeek) {
      const mate = g.tanks.find((a) => a !== t && a.alive && a.team === t.team && a.controller && a.controller.peek && a.controller.target === e);
      if (mate && mate.reloadLeft > 0.6) {
        if (this.dpWait === null) this.dpWait = now;
        if (now - this.dpWait < 1.2) out = false;
      } else this.dpWait = null;
    }
    const cover = pk.covers[this.peekSide % pk.covers.length];
    let dest = out ? pk.fire : cover;
    if (!out && now < this.baitUntil) dest = { x: cover.x + (pk.fire.x - cover.x) * 0.6, y: cover.y + (pk.fire.y - cover.y) * 0.6 };
    if (cover.axis) { this.driveAxis(dest, hull); return; }
    if (U.dist(t.x, t.y, dest.x, dest.y) < 10) { this.orient(hull); return; }
    this.driveTo(dest.x, dest.y, true, !out);
  };

  // ---- Aiming and firing ----------------------------------------------------------

  // Hard+: test a few points on the target's hull and aim where a hit is likeliest to go through.
  P.chooseWeakSpot = function (e) {
    const t = this.tank, L = e.def.len, W = e.def.wid;
    const offs = [[0, 0], [L * 0.3, 0], [-L * 0.3, 0], [0, W * 0.3], [0, -W * 0.3], [L * 0.32, W * 0.3], [L * 0.32, -W * 0.3], [-L * 0.35, 0]];
    const c = FM.cos(e.angle), s = FM.sin(e.angle);
    const val = { green: 3, amber: 2, red: 0 };
    let best = null, bs = -Infinity;
    for (const [lx, ly] of offs) {
      const px = e.x + lx * c - ly * s, py = e.y + lx * s + ly * c;
      const h = G.segVsObb(t.x, t.y, px + (px - t.x) * 0.1, py + (py - t.y) * 0.1, e.obb());
      if (!h) continue;
      const face = A.faceOf(h.nx, h.ny);
      const v = A.verdict(t.def.pen, e.def.armour[face], A.impactAngle(h.ldx, h.ldy, h.nx, h.ny));
      const sc = val[v] - FM.hypot(lx, ly) / (L * 2);
      if (sc > bs) { bs = sc; best = { x: lx, y: ly }; }
    }
    this.aimOffset = best || { x: 0, y: 0 };
  };

  // Where to aim at a target: lead (with acceleration on Insane) plus the weak-spot offset.
  P.tacticsAim = function (e, flight) {
    const D = this.diff, g = this.game;
    let ax = 0, ay = 0;
    if (D.insane && D.insane.predictive) {
      const h = this.velHist.get(e.id);
      if (h && g.time - h.t > 0.05 && g.time - h.t < 0.6) {
        ax = (e.vx - h.vx) / (g.time - h.t);
        ay = (e.vy - h.vy) / (g.time - h.t);
        const m = FM.hypot(ax, ay);
        if (m > 250) { ax *= 250 / m; ay *= 250 / m; }
      }
      if (!h || g.time - h.t > 0.3) this.velHist.set(e.id, { vx: e.vx, vy: e.vy, t: g.time });
    }
    let x = e.x + e.vx * flight + 0.5 * ax * flight * flight;
    let y = e.y + e.vy * flight + 0.5 * ay * flight * flight;
    if (D.weakspot) {
      const o = this.aimOffset, c = FM.cos(e.angle), s = FM.sin(e.angle);
      x += o.x * c - o.y * s;
      y += o.x * s + o.y * c;
    }
    return { x, y };
  };

  // Reasons to hold a ready shot.
  P.tacticsHoldFire = function (e, d) {
    const t = this.tank, g = this.game, D = this.diff, now = g.time;
    if (this.imp && this.impHoldFire(e, d)) return true;
    // Scout discipline: an unseen light tank doesn't give itself away for a poke,
    // unless it's beyond the target's view, the shot kills, or the target is reloading.
    if (D.scout && t.def.cls === 'light' && !this.spottedByEnemy() && (t.inBush || D.sneaky)) {
      const beyond = d > g.viewOf(e, false) + 20;
      const kill = e.hp <= t.def.dmg * 0.9;
      const er = this.enemyReloadLeft(e);
      if (!beyond && !kill && !(er !== null && er > 1)) return true;
    }
    // Insane: stagger shots with teammates on the same target.
    if (D.insane && D.insane.stagger) {
      for (const a of g.tanks) {
        if (a === t || !a.alive || a.team !== t.team || !a.controller || a.controller.target !== e) continue;
        if (now - a.lastFired < 0.6) {
          if (this.staggerStart === null) this.staggerStart = now;
          if (now - this.staggerStart < 0.8) return true;
        }
      }
      this.staggerStart = null;
    }
    return false;
  };

  // No visible target: aim at the freshest remembered enemy (pre-aiming its corner),
  // and blind-fire at it if allowed. Insane also watches the player's favourite spots.
  P.blindFireAim = function () {
    const g = this.game, t = this.tank, it = this.intent, D = this.diff, now = g.time;
    let best = null, bs = Infinity;
    for (const gh of g.recall(t.team, D.memory)) {
      const d = U.dist(t.x, t.y, gh.x, gh.y);
      if (d > 1190) continue;
      const s = gh.age * 60 + d * 0.2;
      if (s < bs) { bs = s; best = gh; }
    }
    if (!best && D.insane && D.insane.habits && g.habits.length && g.player && g.player.alive &&
        g.player.team !== t.team && g.player.spottedUntil[t.team] < now - 6) {
      let hs = -Infinity;
      for (const h of g.habits) {
        const d = U.dist(t.x, t.y, h.x, h.y);
        if (d > SS.bot.AI_DIST.habit || d < 150 || g.map.segBlocked(t.x, t.y, h.x, h.y)) continue;
        const s = h.w - d * 0.004;
        if (s > hs) { hs = s; best = { x: h.x, y: h.y, age: 10, habit: true, w: h.w }; }
      }
    }
    if (!best) return false;
    it.aimX = best.x;
    it.aimY = best.y;
    if (t.reloadLeft > 0 || now < 0) return true;
    let allowed;
    if (best.habit) allowed = now - this.lastBlind > 15 && best.w >= 3;
    else {
      const recentFire = best.firedAt > -99 && now - best.firedAt < 8;
      allowed = best.age < 6 && now - this.lastBlind > 6 && (D.blindFire === 'yes' || (D.blindFire === 'fired' && recentFire));
    }
    if (!allowed || (g.lowgrav && t.z > 0)) return true; // low gravity: a shot from the air flies over ground tanks
    const d = U.dist(t.x, t.y, best.x, best.y);
    const err = Math.abs(U.angleDiff(FM.atan2(best.y - t.y, best.x - t.x), t.turret));
    if (t.def.weapon !== 'flame' && d > 120 && d < Math.min(970, (t.def.range || SS.sim.SHELL_RANGE) - 30) && err < 0.04 && t.disp < t.def.disp * 2.2 &&
        g.lineClear(t.x, t.y, best.x, best.y, t, best.tank || null, 'wrecks') && this.clearOfFriends(t.x, t.y, best.x, best.y)) {
      it.fire = true;
      this.lastBlind = now;
      t.stats.blindShots = (t.stats.blindShots || 0) + 1;
    }
    return true;
  };

  // ---- Position scoring extras -------------------------------------------------------

  P.spotBonus = function (p, purpose, e) {
    const g = this.game, t = this.tank, map = g.map, D = this.diff;
    if (!e) return 0;
    let s = this.imp ? this.impSpotBonus(p, purpose, e) : 0;
    if (purpose === 'scoot') {
      const moved = U.dist(t.x, t.y, p.x, p.y);
      if (moved < 60) s -= 60;
      else if (moved > 220) s -= (moved - 220) * 0.3;
      if (map.inBush(p.x, p.y)) s += 20;
    }
    if (purpose === 'sneak') {
      const d = U.dist(p.x, p.y, e.x, e.y);
      const lo = g.viewOf(e, false) + 30, hi = Math.min(g.viewOf(t, false) - 15, SS.bot.AI_DIST.sneakMax);
      s += d >= lo && d <= hi ? 40 : -Math.min(80, (d < lo ? lo - d : d - hi) * 0.5);
    }
    if (purpose === 'crossfire' && this.crossMate) {
      const b1 = FM.atan2(p.y - e.y, p.x - e.x), b2 = FM.atan2(this.crossMate.y - e.y, this.crossMate.x - e.x);
      s += 35 * Math.min(1, Math.abs(U.angleDiff(b1, b2)) / (60 * DEG));
    }
    if (D.sidescrape && (purpose === 'fire' || purpose === 'crossfire') && (t.def.cls === 'heavy' || t.def.cls === 'medium')) {
      const side = this.sidescrapeSide(p, e);
      if (side) { s += 20; p.side = side; }
    }
    if (D.insane && D.insane.tradeHP && D.exposure && purpose !== 'retreat' && purpose !== 'scoot') {
      const frac = t.hp / t.def.hp, n = this.exposure(p.x, p.y, e);
      if (frac > 0.6) s += n * 9;
      else if (frac < 0.4) s -= n * 9;
    }
    return s;
  };

  // A spot where a wall covers the hull side that would face the enemy, with the
  // angled nose still out: classic sidescraping at a building corner.
  P.sidescrapeSide = function (p, e) {
    const map = this.game.map, t = this.tank, L = t.def.len, W = t.def.wid;
    const toE = FM.atan2(e.y - p.y, e.x - p.x);
    for (const side of [1, -1]) {
      const hull = toE + side * 35 * DEG;
      const fx = FM.cos(hull), fy = FM.sin(hull);
      let nx = -fy, ny = fx;
      if (nx * (e.x - p.x) + ny * (e.y - p.y) < 0) { nx = -nx; ny = -ny; }
      const sx = p.x + nx * (W / 2 + 6) - fx * L * 0.15, sy = p.y + ny * (W / 2 + 6) - fy * L * 0.15;
      const ox = p.x + fx * (L / 2 + 4), oy = p.y + fy * (L / 2 + 4);
      if (map.segBlocked(e.x, e.y, sx, sy) && !map.segBlocked(e.x, e.y, ox, oy)) return side;
    }
    return 0;
  };

  // ---- Mayhem: when to use the active ability ------------------------------------------
  // Boost or cloak to escape, flank or race home; mark the team's focus; go berserk
  // as the gun comes ready; dash into flame range, behind cover or along the road.
  // Easy only knows the obvious uses and hesitates; Hard and Insane use them all.
  const AB_SKILL = { easy: 0, normal: 1, hard: 2, insane: 3, impossible: 3 };

  // Called every think in Mayhem. True if it changed state (think stops there).
  P.abilityThink = function (o) {
    const g = this.game, t = this.tank;
    if (this.abSkill === undefined) { const s = AB_SKILL[g.difficulty[t.team]]; this.abSkill = s === undefined ? 1 : s; }
    const skill = this.abSkill;
    // Hard+: marked by an enemy Bullseye and in its team's sights: get out of view.
    if (skill >= 2 && t.ab.markedBy && this.state === 'fight' && this.target && g.time - this.lastReposition > 3 &&
        this.exposure(t.x, t.y, null) >= 2 && this.reposition('retreat', this.target)) {
      this.radio("I'm marked, backing off!", 'marked');
      return true;
    }
    const block = g.abilityBlock(t, null);
    if (block && block !== 'target') return false;
    const plan = this['ab_' + t.ab.active](skill, o);
    if (!plan) return false;
    if (skill === 0 && this.rng() < 0.6) return false; // Easy hesitates and often misses the moment
    if (g.useAbility(t, plan.target || null, plan.dir || 1) !== 'ok') return false;
    if (plan.say) this.radio(plan.say, 'ability');
    return plan.after ? plan.after() === true : false;
  };

  // Distance to wherever we're driving (0 if nowhere).
  P.goalDist = function () {
    const t = this.tank, p = this.state === 'move' ? this.spot : this.pg;
    return p ? U.dist(t.x, t.y, p.x, p.y) : 0;
  };

  // No known enemy can see this point.
  P.hiddenAt = function (x, y) {
    const map = this.game.map;
    for (const e of this.known) if (U.dist(x, y, e.x, e.y) < 1040 && !map.segBlocked(e.x, e.y, x, y)) return false;
    return true;
  };

  // How many of our tanks (us included) could shoot this enemy now.
  P.allyPressure = function (e) {
    const g = this.game, t = this.tank;
    let n = 0;
    for (const a of g.tanks) {
      if (a.alive && a.team === t.team && U.dist(a.x, a.y, e.x, e.y) < SS.bot.AI_DIST.pressure && !g.map.segBlocked(a.x, a.y, e.x, e.y)) n++;
    }
    return n;
  };

  // Our path runs straight on along the hull for `reach` px (so a dash doesn't skip a bend).
  P.straightAhead = function (reach) {
    const t = this.tank, path = this.path;
    if (!path || this.pathIdx >= path.length) return false;
    let px = t.x, py = t.y, left = reach;
    for (let i = this.pathIdx; i < path.length && left > 0; i++) {
      const q = path[i], seg = U.dist(px, py, q.x, q.y);
      if (seg >= left) { px += ((q.x - px) * left) / seg; py += ((q.y - py) * left) / seg; left = 0; }
      else { left -= seg; px = q.x; py = q.y; }
    }
    if (left > 0) return false; // the goal is nearer than the dash
    return U.dist(px, py, t.x + FM.cos(t.angle) * reach, t.y + FM.sin(t.angle) * reach) < 45;
  };

  const repath = (bot) => () => { bot.path = null; bot.pg = null; };

  P.ab_afterburner = function (skill, o) {
    const g = this.game, t = this.tank, st = this.state, far = this.goalDist();
    if (g.time < t.trackedUntil) return null;
    if (st === 'move' && this.spotPurpose === 'retreat' && far > 120) return { say: 'Afterburner: getting out!' };
    if ((st === 'defend' || st === 'goto' || st === 'fallback') && far > 600) return { say: 'Afterburner on, coming!' };
    if (st === 'roam' && g.zone && U.dist(t.x, t.y, g.zone.x, g.zone.y) > g.zone.r - 40) return {};
    if (skill >= 1 && st === 'advance' && o.stance === 'push' && !this.known.length && !this.holding && far > 500) return {};
    if (skill >= 1 && st === 'move' && (this.spotPurpose === 'flank' || this.spotPurpose === 'crossfire') && far > 220) return { say: 'Flanking at full burn!' };
    const e = this.target, d = e ? U.dist(t.x, t.y, e.x, e.y) : Infinity;
    // A light tank under fire is far harder to hit at double speed.
    if (skill >= 1 && st === 'fight' && t.def.cls === 'light' && d < 650 && this.spottedByEnemy()) return {};
    // A Bulldozer charges: at double speed its ram can cripple a medium.
    if (skill >= 1 && st === 'fight' && t.ab.passive === 'bulldozer' && d > 80 && d < 380 && t.hp > e.hp * 0.6) {
      return { say: 'Full-speed ram!', after: () => { this.ramUntil = g.time + 3; } };
    }
    if (skill >= 2 && g.time < this.ramUntil && d < 320) return { say: 'Full-speed ram!' };
    if (skill === 0 && st === 'move' && far > 200) return {};
    return null;
  };

  P.ab_mirage = function (skill, o) {
    const g = this.game, t = this.tank, st = this.state, far = this.goalDist();
    const seen = this.spottedByEnemy();
    // Just fired with enemies watching: vanish while the gun reloads, then fire from hiding.
    if (skill >= 1 && seen && st === 'fight' && this.target && t.reloadLeft > Math.min(2, t.def.reload * 0.5) &&
        this.exposure(t.x, t.y, null) >= 1) return { say: 'Going dark while I reload.' };
    if (seen && st === 'move' && (this.spotPurpose === 'retreat' || this.spotPurpose === 'scoot') && far > 80) return { say: 'Going dark.' };
    if (seen && skill >= 1 && t.hp / t.def.hp < 0.45 && this.target && st !== 'move') {
      const e = this.target;
      return { say: 'Going dark, pulling back.', after: () => this.reposition('retreat', e, 0) };
    }
    if (skill >= 2 && seen && t.capPts > 5) return { say: 'Capturing unseen!' };
    if (skill >= 2 && st === 'move' && ['flank', 'crossfire', 'sneak'].includes(this.spotPurpose) && far > 200) return {};
    if (skill >= 1 && (st === 'defend' || st === 'goto') && far > 700) return {};
    if (st === 'roam' && seen && g.zone && U.dist(t.x, t.y, g.zone.x, g.zone.y) > g.zone.r - 40) return {};
    if (skill === 0 && seen && this.known.length) return {};
    return null;
  };

  P.ab_bullseye = function (skill, o) {
    const g = this.game, t = this.tank, ffa = g.mode === 'ffa';
    const can = (e) => e && e.alive && !g.abilityBlock(t, e);
    let e = null;
    if (skill >= 1 && can(o.focus) && this.allyPressure(o.focus) >= (skill >= 2 ? 2 : 1)) e = o.focus;
    else if (this.state === 'fight' && can(this.target)) {
      const p = this.allyPressure(this.target), weak = this.target.hp / this.target.def.hp < 0.5;
      if (skill === 0 || p >= (ffa ? 1 : 2) || (weak && p >= 1)) e = this.target;
      if (e && skill >= 2 && ffa && t.reloadLeft > 1.5) e = null; // alone: mark just before our own shot
    }
    if (!e) return null;
    return { target: e, say: `Marked the ${CLASS_SHORT[e.def.cls].toLowerCase()}: hit it!` };
  };

  P.ab_berserk = function (skill) {
    const g = this.game, t = this.tank, e = this.target, D = t.def;
    const cost = Math.round(D.hp * SS.data.ABILITIES.berserk.hpCost);
    if (t.hp - cost < D.hp * (skill >= 1 ? 0.25 : 0.02)) return null; // don't gamble the last hit points
    if (skill >= 2 && g.time < this.ramUntil) return { say: 'Berserk ram!' };
    if (this.state !== 'fight' || !e || !e.alive) return null;
    const d = U.dist(t.x, t.y, e.x, e.y);
    if (d > (D.weapon === 'flame' ? D.range * 1.6 : D.range || SS.bot.AI_DIST.abilityGun)) return null;
    if (skill >= 2 && (t.reloadLeft > 1.5 || !g.lineClear(t.x, t.y, e.x, e.y, t, e))) return null;
    if (skill === 1 && t.reloadLeft > 3) return null;
    return { say: 'Going berserk!' };
  };

  P.ab_dash = function (skill) {
    const g = this.game, t = this.tank, e = this.target, D = t.def, now = g.time;
    // Close in: a flamethrower into flame range, a machine gun into belt range.
    const seenBy = this.fair ? t.team : undefined; // fair levels judge the dash by the tanks they can see
    if (e && e.alive && this.state === 'fight' && D.weapon) {
      const d = U.dist(t.x, t.y, e.x, e.y);
      const want = D.weapon === 'flame' ? D.range * 0.7 : this.style.maxD * 0.8;
      const facing = Math.abs(U.angleDiff(FM.atan2(e.y - t.y, e.x - t.x), t.angle)) < 0.45;
      if (facing && d > want + 120 && d < want + 380) {
        const reach = g.dashReach(t, 1, seenBy);
        if (reach > 150 && reach < d - 50) return { dir: 1, say: 'Closing in!' };
      }
    }
    // Hide: jump behind cover when spotted and in trouble (hurt, a loaded gun on us,
    // or a tank destroyer that has just fired).
    if (skill >= 1 && this.known.length && this.spottedByEnemy()) {
      const trouble = t.hp / t.def.hp < 0.4 ||
        (skill >= 2 && (this.underAim() || (D.cls === 'td' && t.reloadLeft > 2 && now - t.lastFired < 1)));
      if (trouble) {
        for (const dir of [-1, 1]) {
          const reach = g.dashReach(t, dir, seenBy);
          if (reach < 120) continue;
          const x = t.x + FM.cos(t.angle) * dir * reach, y = t.y + FM.sin(t.angle) * dir * reach;
          if (this.hiddenAt(x, y)) return { dir, say: 'Dashing into cover!', after: repath(this) };
        }
        // A light tank side-on to the shooter: any dash dodges the shell.
        if (skill >= 2 && this.style.strafe && this.underAim()) {
          const dir = Math.sign(this.intent.throttle) || 1;
          if (g.dashReach(t, dir, seenBy) > 150) return { dir, after: repath(this) };
        }
      }
    }
    // Slow tanks: jump ahead along a straight stretch of road.
    if (skill >= 1 && D.speedF < 90 && !e && !this.holding && ['advance', 'defend', 'goto', 'fallback', 'move'].includes(this.state)) {
      const reach = g.dashReach(t, 1, seenBy);
      if (reach >= 240 && this.straightAhead(reach)) return { dir: 1, after: repath(this) };
    }
    if (skill === 0 && this.state === 'fight' && e && this.rng() < 0.1) return { dir: this.rng() < 0.5 ? -1 : 1 };
    return null;
  };

  // Under Mirage: shoot from hiding in a fight, but don't give away a getaway or a
  // flank for anything less than a killing shot; and no blind shots at all.
  P.abilityHoldFire = function () {
    const t = this.tank, ab = t.ab, e = this.target;
    if (!ab.on || ab.active !== 'mirage') return false;
    if (!e || !e.alive) return true;
    if (this.state === 'fight') return false;
    const kill = e.hp <= (t.def.weapon ? 150 : t.def.dmg * 0.9);
    return !kill && ab.until - this.game.time > 1.5;
  };

  // ---- Impossible -------------------------------------------------------------------
  // Decisions only: every input here is something its team can see or remember
  // (the fair-information rules), and its aim and reactions are Insane's.
  // Each behaviour reads its values from this.imp (squad.js, IMPOSSIBLE) and is
  // off when its value is 0 / false / unset.

  // Chance a shot gets through, from the aim marker's colour.
  const PEN_P = { green: 0.95, amber: 0.55, red: 0.08 };
  P.penChance = function (e) {
    const v = this.quickVerdict(e);
    return PEN_P[v] != null ? PEN_P[v] : 0.7;
  };

  // Target choice: how fast this gun kills it (shots needed x reload, from health
  // and whether the shot gets through), how far it is, whether it's the team's
  // focus, and whether it's a threat (loaded and aiming at us) or defenceless
  // (reloading, as seen from its last shot). Lower is better.
  P.impTargetScore = function (e, d, focus) {
    const I = this.imp, t = this.tank;
    const p = this.penChance(e);
    const shots = Math.ceil(e.hp / Math.max(1, t.def.dmg * p));
    let s = d * (I.tDist != null ? I.tDist : 1) + shots * t.def.reload * (I.tTTK != null ? I.tTTK : 25);
    if (e === this.target) s -= I.tKeep != null ? I.tKeep : 120;
    if (e === focus) s -= I.tFocus != null ? I.tFocus : 400;
    if (p < 0.2) s += I.tRed != null ? I.tRed : 150;
    const er = this.enemyReloadLeft(e);
    if ((er === null || er < 0.5) && Math.abs(U.angleDiff(e.turret, FM.atan2(t.y - e.y, t.x - e.x))) < 0.15) s -= I.tThreat != null ? I.tThreat : 60;
    if (er !== null && er > 1.5 && I.tFree) s -= I.tFree;
    if (e.def.cls === 'light' && I.tLight) s -= I.tLight;
    if (I.tDpm) s -= (I.tDpm * (SS.data.dpm(e.def) || 0)) / 1000; // the guns that hurt most, first
    if (I.tKill && shots <= 1) s -= I.tKill;                       // one shot finishes it
    return s;
  };

  // Would a shot from here give us away: a known enemy in sight that could spot
  // us once firing has cut our camouflage to a quarter?
  P.wouldBeSpotted = function (x, y) {
    const t = this.tank, map = this.game.map;
    const camo = Math.min(t.def.camo * (t.stillTime > 0.5 ? 1 : 0.5) + (t.inBush ? 0.3 : 0), 0.75) * 0.25;
    for (const k of this.known) {
      if (U.dist(x, y, k.x, k.y) < this.game.viewOf(k) * (1 - camo) && !map.segBlocked(k.x, k.y, x, y)) return true;
    }
    return false;
  };

  // Fire discipline (fireDiscipline: seconds): while hidden, hold a shot that would
  // give us away, unless it kills, the target is reloading, or we've waited that long.
  P.impHoldFire = function (e, d) {
    const I = this.imp, t = this.tank, now = this.game.time;
    if (!I.fireDiscipline || this.spottedByEnemy()) { this.discSince = null; return false; }
    if (e.hp <= t.def.dmg * 0.9) return false;
    const er = this.enemyReloadLeft(e);
    if (er !== null && er > 1.5) return false;
    if (!this.wouldBeSpotted(t.x, t.y)) { this.discSince = null; return false; }
    if (this.discSince == null) this.discSince = now;
    return now - this.discSince < I.fireDiscipline;
  };

  // Known enemies with a loaded gun (as far as we know) that could fire on (x, y)
  // and are pointing roughly that way.
  P.loadedGunsOn = function (x, y) {
    const map = this.game.map;
    let n = 0;
    for (const k of this.known) {
      if (U.dist(x, y, k.x, k.y) > SS.bot.AI_DIST.sight || map.segBlocked(k.x, k.y, x, y)) continue;
      const r = this.enemyReloadLeft(k);
      if (r !== null && r > 0.5) continue;
      if (Math.abs(U.angleDiff(k.turret, FM.atan2(y - k.y, x - k.x))) < 0.35) n++;
    }
    return n;
  };

  // Cohesion: hold at the next route point while we're well ahead of the team
  // (cohesion: px ahead of the team's middle tank), or ahead of our leading heavy
  // (leadHeavy: px; heavies go first and take the hits).
  P.impTooFarAhead = function () {
    const g = this.game, t = this.tank, eb = this.enemyPoint(), I = this.imp;
    const mine = U.dist(t.x, t.y, eb.x, eb.y);
    const ds = [];
    let heavy = Infinity;
    for (const a of g.tanks) {
      if (a === t || !a.alive || a.team !== t.team) continue;
      const o = this.squad && this.squad.orders.get(a);
      if (o && o.defend) continue;
      const da = U.dist(a.x, a.y, eb.x, eb.y);
      if (a.def.cls === 'heavy') heavy = Math.min(heavy, da);
      if (a.def.cls === 'light' && !I.cohesionLights) continue; // scouts run ahead
      ds.push(da);
    }
    if (I.leadHeavy && t.def.cls !== 'heavy' && heavy < Infinity && mine < heavy - I.leadHeavy) return true;
    if (!I.cohesion || !ds.length) return false;
    ds.sort((a, b) => a - b);
    return mine < ds[Math.floor((ds.length - 1) / 2)] - I.cohesion;
  };

  // Called every think (before the other tactics). True if it took the decision.
  // Reloading in cover (coverWait): after shooting and scooting, stay hidden until
  // the gun is within returnLead seconds of loaded, then go back to the fight.
  // Base defence and orders end it at once.
  P.impThink = function (o, want) {
    const I = this.imp, t = this.tank, g = this.game, now = g.time;
    const c = this.impCover;
    if (c) {
      const done = t.reloadLeft <= (I.returnLead != null ? I.returnLead : 1) || now > c.until || want === 'defend' || want === 'goto' || want === 'follow';
      if (done) {
        this.impCover = null;
        if (this.state === 'cover') { this.setState(this.target ? 'fight' : want, 0.3); return true; }
        return false;
      }
      if (this.state === 'move') return false; // still on the way there
      if (this.state !== 'cover') this.setState('cover', 0.5);
      return true;
    }
    return false;
  };

  // In cover: hull angled at where the threat was, gun on it.
  P.actCover = function () {
    const c = this.impCover, t = this.tank;
    let e = c && c.from;
    if (e && !e.ghost && !this.game.isSpotted(e, t.team)) e = this.ghostOf(e); // out of sight: where it was last seen
    if (e) this.orient(FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.style.angle);
    else this.faceThreat();
  };

  // Called from thinkFight. Outnumbered where we stand (more known enemies can see
  // us than we have friends close by): pull back, towards the team.
  P.impFight = function (e, d) {
    const I = this.imp, g = this.game, t = this.tank, now = g.time;
    if (I.outnumber && now - this.lastReposition > 3) {
      const foes = this.exposure(t.x, t.y, null);
      let mates = 0;
      for (const a of g.tanks) if (a !== t && a.alive && a.team === t.team && U.dist(a.x, a.y, t.x, t.y) < 320) mates++;
      if (foes - mates >= I.outnumber && this.reposition('retreat', e)) {
        this.radio('Outnumbered here, pulling back to the team.', 'outnumbered');
        return true;
      }
    }
    return false;
  };

  // Position scoring extras: back towards friends when retreating, fight near
  // friends, and (stand-off) prefer spots no known enemy could spot us from after
  // we fire (beyond its view range as cut by our camouflage, or out of its sight).
  P.impSpotBonus = function (p, purpose, e) {
    const I = this.imp, g = this.game, t = this.tank, map = g.map;
    let s = 0;
    const friends = (r) => {
      let n = 0;
      for (const a of g.tanks) if (a !== t && a.alive && a.team === t.team && U.dist(a.x, a.y, p.x, p.y) < r) n++;
      return Math.min(n, 2);
    };
    if (purpose === 'retreat') { if (I.regroupW) s += I.regroupW * friends(260); return s; }
    if (purpose === 'scoot') return s;
    if (I.supportW) s += I.supportW * friends(300);
    if (I.standoff) {
      const camo = Math.min(t.def.camo + (map.inBush(p.x, p.y) ? 0.3 : 0), 0.75) * 0.25; // just after firing
      let seen = 0;
      for (const k of this.known) {
        if (U.dist(p.x, p.y, k.x, k.y) < g.viewOf(k) * (1 - camo) && !map.segBlocked(k.x, k.y, p.x, p.y)) seen++;
      }
      s -= I.standoff * seen;
    }
    return s;
  };

  SS.tactics = { TRAITS, CLASS_SHORT };
})();
