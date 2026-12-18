// Bot brain. Each bot runs a small state machine:
//   advance   follow its lane route, holding at ambush/hold points
//   fight     shoot its target, armour angled, peeking from cover while reloading
//   move      go to a scored position (to get a shot, flank, retreat or overwatch)
//   defend / fallback / goto / holdhere / follow   carry out squad or player orders
// It thinks four times a second and commits to each decision for a moment so it
// doesn't dither. Where to stand is chosen by scoring nearby spots (position scoring).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom, A = SS.armour;
  const DEG = U.DEG, TAU = U.TAU;

  // Scaled up 20% (engagement) and 15% (preferred distances, like view ranges) with the
  // 20 Nov 2026 range increase: they were 780, 750 and light 380-620, medium 260-520,
  // heavy 170-420, tank destroyer 300-760.
  const ENGAGE_RANGE = 1035;     // later on 20 Nov 2026: 10% further again with the guns (was 940)
  const GUN_RANGE = 990;
  // AI distances that depend on how far tanks see and shoot. They were set when bots
  // engaged at 780 px (shells flew 950); on 20 Nov 2026 the ranges grew by a third and
  // these were left behind, so bots judged danger, cover and crossfire as if views were
  // still short. They now grow with the engage range, from the values they had then.
  const RANGE_SCALE = ENGAGE_RANGE / 780;
  // How wide a target looks from a shooter: half its hull box across the line of fire
  // (half its length side on, half its width head on).
  function visibleHalfWidth(t, e) {
    const rel = FM.atan2(e.y - t.y, e.x - t.x) - e.angle;
    return Math.abs((e.def.len / 2) * FM.sin(rel)) + Math.abs((e.def.wid / 2) * FM.cos(rel));
  }
  const AI_DIST = {
    sight: 760 * RANGE_SCALE,        // could a known enemy see this point (exposure, loaded guns on it)
    seenSpot: 800 * RANGE_SCALE,     // a retreat or scoot spot the enemy could see
    busy: 800 * RANGE_SCALE,         // free-for-all: an enemy busy shooting another tank
    aimedAt: 750 * RANGE_SCALE,      // a loaded enemy pointing its gun at us
    habit: 750 * RANGE_SCALE,        // Insane pre-aims a player's favourite square within this
    sneakMax: 740 * RANGE_SCALE,     // sneaking: the furthest from the target to sit
    pressure: 700 * RANGE_SCALE,     // our tanks that could shoot an enemy (crossfire)
    focusShot: 750 * RANGE_SCALE,    // squad focus fire: bots with a shot on a target
    abilityGun: 750 * RANGE_SCALE,   // Mayhem: a gun's reach for ability triggers
  };
  // Target choice weighs distance against health and focus in pixels, so those weights
  // grow with the ranges too (or longer fights would make bots chase the nearest tank).
  const TARGET_W = { focusD: 300 * RANGE_SCALE, hp: 250 * RANGE_SCALE, hpFfa: 350 * RANGE_SCALE, focus: 400 * RANGE_SCALE };
  const STYLE = {
    light: { minD: 435, maxD: 715, angle: 0, strafe: true, flanker: true },
    medium: { minD: 300, maxD: 600, angle: 22 * DEG, peek: true, flanker: true },
    heavy: { minD: 195, maxD: 485, angle: 30 * DEG, peek: true },
    td: { minD: 345, maxD: 875, angle: 8 * DEG, hold: true },
  };
  // Minimum seconds a bot sticks with a new state before reconsidering.
  // A new firing spot closer than this to where the bot stands isn't worth moving to: it
  // already counts as there (a close spot's arrival radius is 24 px). See reposition.
  const SPOT_MIN_MOVE = 30;
  const COMMIT = { fight: 1.5, move: 1.2, advance: 1, defend: 2, fallback: 2, goto: 1, holdhere: 1, follow: 0.5, roam: 1 };
  // Low gravity: how well each level jumps. dodge = chance of jumping over a shell
  // it sees coming; react = how long (s) a shell must have been flying before it
  // reacts; hop = chance, checked four times a second, of a jump when a loaded gun
  // is on it and it isn't about to fire; charge = extra chance while charging a
  // target; predict = times its shots for where a jumping target will be;
  // careful = only jumps (dodges aside) when it will come down on open ground.
  const JUMP = {
    easy: { dodge: 0.2, react: 0.4, hop: 0, charge: 0.05, predict: false, careful: false },
    normal: { dodge: 0.45, react: 0.25, hop: 0.05, charge: 0.1, predict: true, careful: true },
    hard: { dodge: 0.7, react: 0.15, hop: 0.1, charge: 0.2, predict: true, careful: true },
    insane: { dodge: 0.85, react: 0.08, hop: 0.15, charge: 0.25, predict: true, careful: true },
    impossible: { dodge: 0.85, react: 0.08, hop: 0.15, charge: 0.25, predict: true, careful: true }, // Insane's reflexes
  };

  class BotController {
    constructor(tank, game) {
      this.tank = tank;
      this.game = game;
      this.squad = game.squads ? game.squads[tank.team] : null;
      this.diff = SS.DIFFICULTY[game.difficulty[tank.team]] || SS.DIFFICULTY.normal;
      // Impossible: only what its team can see (fair), and its own values per class.
      this.fair = !!this.diff.fair;
      this.imp = this.diff.imp ? SS.squad.impParams(this.diff.imp, tank.def) : null;
      this.style = { ...STYLE[tank.def.cls], ...(tank.def.style || {}) };
      if (this.imp && this.imp.angle != null && STYLE[tank.def.cls].angle) this.style.angle = this.imp.angle * DEG; // hull angle to the target
      this.rng = U.makeRng(game.seed * 31 + tank.id * 977 + 13);
      this.state = 'advance';
      this.stateSince = -99;
      this.lockUntil = -99;
      this.lastWant = null;
      this.order = { lane: tank.lane, stance: 'auto' };
      this.route = null;
      this.routeLane = null;
      this.ri = 0;
      this.holding = false;
      this.holdStart = 0;
      this.parked = null;        // a spot we repositioned to and now hold
      this.pg = null;            // current path goal
      this.path = null;
      this.pathIdx = 0;
      this.repathAt = 0;
      this.spot = null;          // destination of a 'move'
      this.spotArrive = 40;
      this.spotPurpose = null;
      this.spotTarget = null;
      this.target = null;
      this.blockedTarget = null;
      this.known = [];
      this.acquiredAt = -99;
      this.lastOwnTarget = -99;
      this.blockedSince = null;
      this.lastKnown = null;
      this.targetSeenAt = -99;
      this.readySince = 0;
      this.redSince = null;
      this.angleSide = this.rng() < 0.5 ? -1 : 1;
      this.angleEff = this.style.angle;
      this.reaction = U.lerp(this.diff.reaction[0], this.diff.reaction[1], this.rng());
      this.pushTime = this.rng.range(this.diff.holdTime[0], this.diff.holdTime[1]) + (tank.def.cls === 'td' ? 10 : 0);
      this.aimErr = { x: 0, y: 0 };
      this.stuck = { x: tank.x, y: tank.y, t: -5, n: 0 };
      this.unstickUntil = -99;
      this.unstickDir = 1;
      this.unstickSteer = 0;
      this.strafeDir = this.rng() < 0.5 ? -1 : 1;
      this.strafeFlipAt = 0;
      this.peek = null;
      this.peekFor = null;
      this.lastReposition = -99;
      this.lastFlank = -99;
      this.ignore = new Map();   // enemies we couldn't get a shot at, ignored briefly
      this.frustration = 0;      // seconds spent sitting still wanting a shot we don't have
      this.intent = { throttle: 0, steer: 0, aimX: tank.intent.aimX, aimY: tank.intent.aimY, fire: false };
      this.jumpSkill = JUMP[game.difficulty[tank.team]] || JUMP.normal; // low gravity
      this.jumpThinkAt = 0;
      this.dodgeSeen = new WeakMap();  // shell -> whether we decided to jump over it
      this.dodges = 0;
      this.thinkAt = -5 + this.rng() * 0.25;
      this.newAimErr(400);
      if (this.initTactics) this.initTactics();
    }

    // Our base, or in free-for-all the safe zone's centre.
    homePoint() {
      const g = this.game;
      return g.mode === 'ffa' ? { x: g.zone.x, y: g.zone.y } : g.map.bases[this.tank.team];
    }

    // The enemy base, or in free-for-all the zone's centre.
    enemyPoint() {
      const g = this.game;
      return g.mode === 'ffa' ? { x: g.zone.x, y: g.zone.y } : g.map.bases[1 - this.tank.team];
    }

    // For debugging tools: 'engage' while fighting.
    get mode() {
      return this.state === 'fight' ? 'engage' : this.state;
    }

    update(dt) {
      if (this.game.time >= this.thinkAt) {
        this.think();
        this.thinkAt = this.game.time + 0.25;
      }
      this.act(dt);
      // Mayhem: don't throw away Mirage for a poor shot.
      if (this.tank.ab && this.intent.fire && this.abilityHoldFire && this.abilityHoldFire()) this.intent.fire = false;
      return this.intent;
    }

    setState(s, lock) {
      if (s !== this.state) {
        this.state = s;
        this.stateSince = this.game.time;
        this.path = null;
        this.pg = null;
        if (s !== 'fight') this.peek = null;
        if (s !== 'advance') this.parked = null;
        // Resume the route from where we are now, never from a point behind us.
        if (s === 'advance' && this.route) this.ri = Math.max(this.ri, this.firstRouteIndex());
      }
      this.lockUntil = this.game.time + (lock != null ? lock : COMMIT[s] || 1);
    }

    // ---- Route ------------------------------------------------------------------

    // Light tanks and tank destroyers leapfrog between bushes along their lane
    // (or the lane's own points where there are no bushes), then drive on to
    // the enemy base. Mediums and heavies use the lane points with one hold point.
    buildRoute(laneName) {
      const map = this.game.map, t = this.tank;
      const lane = map.lanes[t.team][laneName];
      const prog = (p) => map.laneProgress(t.team, laneName, p.x, p.y).s;
      const nodes = [];
      const cls = t.def.cls;
      if (cls === 'td' || cls === 'light') {
        let spots = map.chains[t.team][laneName].map((c) => ({ x: c.x, y: c.y, s: c.s }));
        if (!spots.length) spots = lane.points.slice(0, -1).map((p) => ({ x: p.x, y: p.y, s: prog(p) }));
        const pref = (cls === 'td' ? map.tdSpots : map.lightSpots)[t.team].find((s) => s.lane === laneName);
        if (pref) {
          const ps = prog(pref);
          spots = [{ x: pref.x, y: pref.y, s: ps }, ...spots.filter((c) => c.s > ps + 100 && U.dist(c.x, c.y, pref.x, pref.y) > 140)];
        }
        for (const s of spots) nodes.push({ x: s.x, y: s.y, s: s.s, hold: true });
        const lastS = nodes.length ? nodes[nodes.length - 1].s : 0;
        for (const p of lane.points) {
          const s = prog(p);
          if (s > lastS + 80) nodes.push({ x: p.x, y: p.y, s, hold: false });
        }
      } else {
        lane.points.forEach((p, i) => nodes.push({ x: p.x, y: p.y, s: prog(p), hold: i === lane.hold }));
      }
      const last = nodes[nodes.length - 1];
      last.hold = false;
      last.base = true;
      return nodes;
    }

    firstRouteIndex() {
      const t = this.tank;
      const mine = this.game.map.laneProgress(t.team, this.routeLane, t.x, t.y).s;
      const i = this.route.findIndex((n) => n.s >= mine - 60);
      return i < 0 ? this.route.length - 1 : i;
    }

    // ---- Thinking -----------------------------------------------------------------

    think() {
      const g = this.game, t = this.tank, now = g.time;
      const o = this.squad ? this.squad.orderFor(t) : { lane: t.lane, stance: 'auto' };
      this.order = o;
      if (g.mode !== 'ffa' && o.lane !== this.routeLane) {
        this.routeLane = o.lane;
        this.route = this.buildRoute(o.lane);
        this.ri = this.firstRouteIndex();
        this.holding = false;
      }
      this.pickTarget(o.focus);
      if (this.target) this.lastOwnTarget = now;
      if (g.storms && !g.stormBlind && this.stormThink()) return; // severe storms: out of a hurricane's way first
      if (t.ab && this.abilityThink && this.abilityThink(o)) return; // Mayhem: the active ability
      const want = this.baseState(o);
      if (g.mode === 'ffa') {
        const z = g.zone, out = U.dist(t.x, t.y, z.x, z.y) > z.r - 30;
        const goalIn = this.roamGoal && U.dist(this.roamGoal.x, this.roamGoal.y, z.x, z.y) < g.zoneRadiusAt(now + 15) - 80;
        if (out && (this.state !== 'roam' || !goalIn)) {
          this.roamGoal = this.pickRoamGoal(true);
          this.roamHoldUntil = 0;
          this.setState('roam', 2);
          return;
        }
      }

      // New orders take effect straight away (unless we're mid-fight).
      if (want !== this.lastWant) {
        const first = this.lastWant === null;
        this.lastWant = want;
        if (!first && this.state !== 'fight') { this.setState(want); return; }
      }
      // Safety net: never sit still for long wanting an enemy we can't shoot.
      const wanted = this.target || this.blockedTarget;
      if (wanted && want !== 'follow' && want !== 'holdhere' && this.state !== 'cover' && Math.abs(t.vel) < 8 &&
          !g.lineClear(t.x, t.y, wanted.x, wanted.y, t, wanted, 'all', this.fair ? t.team : undefined)) this.frustration += 0.25;
      else this.frustration = 0;
      if (this.frustration > 4) {
        this.frustration = 0;
        if (this.reposition(t.def.cls === 'td' ? 'overwatch' : 'fire', wanted, 0, this.blockedSpot())) return;
        this.ignore.set(wanted, now + 6);
        this.target = null;
        this.blockedTarget = null;
        this.parked = null;
        this.holding = false;
        if (this.route) this.ri = Math.min(Math.max(this.ri + 1, this.firstRouteIndex()), this.route.length - 1);
        this.setState(want, 0.5);
        return;
      }
      // Our base is being captured and we've been sent back: drive home, shooting on the
      // move, instead of stopping to fight whatever is on the way. (A defender that stops
      // to duel a heavy 1,200 px out never gets back: a replay showed four of them doing
      // that for a whole minute while two enemies took the base.) Near the base, normal
      // fighting takes over, so they take on the cappers.
      if (want === 'defend' && g.cap[t.team] > 0) {
        const base = g.map.bases[t.team];
        if (U.dist(t.x, t.y, base.x, base.y) > base.r + 300) {
          if (this.state !== 'defend') this.setState('defend');
          return;
        }
      }
      // Sent to capture the enemy base at the end of a battle we're winning (Easy, Normal
      // and Hard; squad endgameCapture): drive there shooting on the move, and fight
      // normally once within 250 px of the circle. (Driving all the way in regardless was
      // tried: it drew more often, because the cappers sat in the open and lost the fight.)
      if (want === 'goto' && o.goal && o.goal.cap) {
        const eb = g.map.bases[1 - t.team];
        if (U.dist(t.x, t.y, eb.x, eb.y) > eb.r + 250) {
          if (this.state !== 'goto') this.setState('goto');
          return;
        }
      }
      if (this.imp && this.impThink && this.impThink(o, want)) return;
      if (this.tacticsThink && this.tacticsThink()) return;
      if (want === 'follow' && this.state !== 'follow') { this.setState('follow'); return; }
      if (want === 'follow') return; // followers shoot on the move but keep formation
      if (want === 'defend' && !this.target && this.state !== 'defend' && this.state !== 'move') { this.setState('defend'); return; }
      if (now < this.lockUntil) return;

      if (this.state === 'move') {
        const arrived = this.spot && (U.dist(t.x, t.y, this.spot.x, this.spot.y) < this.spotArrive ||
          (this.path && this.pathIdx >= this.path.length));
        if (arrived || now - this.stateSince > 7) {
          if (this.target) this.setState('fight');
          else {
            this.setState(want);
            // Hold the new spot for a while instead of heading straight back to the route.
            if (want === 'advance') { this.parked = { x: t.x, y: t.y }; this.holding = true; this.holdStart = now; }
          }
        }
        return;
      }
      if (this.target) {
        if (this.state !== 'fight') { this.setState('fight'); return; }
        this.thinkFight();
        return;
      }
      // We can see an enemy but something is in the way: go and get a shot.
      // Tank destroyers pick bushes for this (overwatch).
      if (this.blockedTarget && now - this.lastReposition > 2.5) {
        if (this.reposition(t.def.cls === 'td' ? 'overwatch' : 'fire', this.blockedTarget, 12, this.blockedSpot())) return;
        this.ignore.set(this.blockedTarget, now + 4); // no spot gives a shot: stop staring at it
        // Holding a spot that can't see the fight: move on to the next one.
        if (this.state === 'advance' && this.holding && this.route && this.ri < this.route.length - 1) {
          this.ri = Math.max(this.ri + (this.parked ? 0 : 1), this.firstRouteIndex());
          this.parked = null;
          this.holding = false;
        }
      }
      if (this.state === 'fight' || this.state !== want) { this.setState(want); return; }
      if (this.state === 'advance') this.thinkAdvance(o);
      else if (this.state === 'roam') this.thinkRoam();
    }

    // ---- Hurricanes (severe storms) --------------------------------------------------
    // The environment, so every level does this alike: a bot inside a hurricane,
    // or where one will be in the next few seconds, drives to the nearest spot
    // clear of every hurricane's path (still shooting on the way). Routes cost
    // more through a hurricane's path (the battle's storm grid), spots in one
    // score badly, and a bot waits rather than drive into one (followPath).

    stormThink() {
      const g = this.game, t = this.tank;
      // Busy fighting, a bot only notices a hurricane once it's caught in one;
      // otherwise it gets out of the way of one coming.
      const busy = this.state === 'fight' && this.target;
      if (!(busy ? g.stormRisk(t.x, t.y, 0, 10) : g.stormRisk(t.x, t.y, 2.5, 45))) return false;
      // Already on the way out to a spot that's still clear.
      if (this.state === 'move' && this.spotPurpose === 'escape' && this.spot && g.time - this.stateSince < 6 &&
          !g.stormRisk(this.spot.x, this.spot.y, 3, 60)) return false;
      const map = g.map;
      let best = null, bs = -Infinity;
      for (const r of [120, 220, 340, 480]) {
        for (let k = 0; k < 16; k++) {
          const a = (k * TAU) / 16 + r * 0.01, x = t.x + FM.cos(a) * r, y = t.y + FM.sin(a) * r;
          if (!map.walkable(x, y, g.navExtra)) continue;
          let s = -g.stormRisk(x, y, 5, 80) * 400 - r * 0.3;
          s += 50 * Math.abs(FM.cos(a - t.angle));   // straight ahead or behind: no time lost turning
          if (!map.lineWalkable(t.x, t.y, x, y, g.navExtra)) s -= 40;
          if (g.zone && U.dist(x, y, g.zone.x, g.zone.y) > g.zoneRadiusAt(g.time + 10) - 40) s -= 200;
          if (this.diff.exposure) s -= this.exposure(x, y, null) * 15;
          if (s > bs) { bs = s; best = { x, y }; }
        }
      }
      if (!best) return false;
      this.spot = best;
      this.spotArrive = 40;
      this.spotPurpose = 'escape';
      this.spotTarget = this.target;
      this.path = null;
      this.pg = null;
      this.setState('move', 1.5);
      if (this.radio) this.radio('Hurricane! Getting clear.', 'storm');
      return true;
    }

    // About to drive into a hurricane (where we'll be in a second or two)? Then
    // wait outside it. Never while inside one, or while escaping.
    stormAhead(x, y) {
      const g = this.game, t = this.tank;
      if (!g.storms || g.stormBlind || (this.state === 'move' && this.spotPurpose === 'escape')) return false;
      if (g.stormRisk(t.x, t.y, 0, 0)) return false;
      const d = U.dist(t.x, t.y, x, y), k = Math.min(1, 140 / Math.max(d, 1));
      return g.stormRisk(t.x + (x - t.x) * k, t.y + (y - t.y) * k, 2, 30) > 0;
    }

    // ---- Free-for-all roaming ---------------------------------------------------------

    thinkRoam() {
      const g = this.game, t = this.tank, now = g.time;
      const z = g.zone, R = g.zoneRadiusAt(now + 20);
      const goal = this.roamGoal;
      const goalOut = goal && U.dist(goal.x, goal.y, z.x, z.y) > R - 80;
      if (goal && !this.roamHoldUntil && U.dist(t.x, t.y, goal.x, goal.y) < 60) this.roamHoldUntil = now + 3 + this.rng() * 4;
      const holdDone = this.roamHoldUntil && now > this.roamHoldUntil;
      if (!goal || goalOut || holdDone || now > (this.roamRepick || 0)) {
        this.roamGoal = this.pickRoamGoal(false);
        this.roamHoldUntil = 0;
        this.roamRepick = now + 18;
      }
    }

    // Hunt the freshest remembered enemy inside the zone (damaged ones first: a kill
    // heals you), otherwise move to a bush inside the shrinking circle.
    pickRoamGoal(urgent) {
      const g = this.game, t = this.tank, map = g.map, z = g.zone;
      const R = g.zoneRadiusAt(g.time + 20);
      if (!urgent) {
        const ghosts = g.recall(t.team, 20).filter((gh) => U.dist(gh.x, gh.y, z.x, z.y) < R - 60);
        if (ghosts.length && this.rng() < 0.75) {
          let best = null, bs = Infinity;
          for (const gh of ghosts) {
            const s = gh.age * 20 + U.dist(t.x, t.y, gh.x, gh.y) / 3 + (gh.tank.hp / gh.tank.def.hp) * 200;
            if (s < bs) { bs = s; best = gh; }
          }
          return { x: best.x, y: best.y };
        }
      }
      let best = null, bs = Infinity;
      for (const b of map.bushes) {
        const dz = U.dist(b.x, b.y, z.x, z.y);
        if (dz > R - 80 || !map.walkable(b.x, b.y, g.navExtra)) continue;
        const d = U.dist(t.x, t.y, b.x, b.y);
        let s = (urgent ? d : Math.abs(d - 550)) + dz * 0.3 + this.rng() * 150;
        if (g.storms && !g.stormBlind) s += g.stormRisk(b.x, b.y, 8, 80) * 600; // not where a hurricane is heading
        if (s < bs) { bs = s; best = b; }
      }
      if (best) return { x: best.x, y: best.y };
      const k = 0.4;
      return { x: t.x + (z.x - t.x) * k, y: t.y + (z.y - t.y) * k };
    }

    actRoam() {
      const t = this.tank, goal = this.roamGoal;
      if (!goal || (this.roamHoldUntil && U.dist(t.x, t.y, goal.x, goal.y) < 60)) { this.faceThreat(); return; }
      this.setGoal(goal.x, goal.y);
      this.followPath();
    }

    baseState(o) {
      if (this.game.mode === 'ffa') return 'roam';
      if (o.leader) return 'follow';
      if (o.defend) return 'defend';
      if (o.goal) return 'goto';
      if (o.stance === 'fallback') return 'fallback';
      if (o.stance === 'hold') return 'holdhere';
      return 'advance';
    }

    pickTarget(focus) {
      const g = this.game, t = this.tank;
      this.known = g.enemiesSeenBy(t.team);
      let best = null, bestScore = Infinity, blocked = null, blockedD = Infinity;
      for (const e of this.known) {
        if ((this.ignore.get(e) || -99) > g.time) continue;
        // In the all-in at the end, leave alone a tank whose sides this gun can't
        // get through (only its rear): capturing the base is the way past it.
        if (this.squad && this.squad.posture === 'allin' && t.def.weapon !== 'flame' && t.def.pen * 1.1 < e.def.armour.side) continue;
        const d = U.dist(t.x, t.y, e.x, e.y);
        if (d > ENGAGE_RANGE) continue;
        if (!g.lineClear(t.x, t.y, e.x, e.y, t, e)) {
          const bd = e === focus ? d - TARGET_W.focusD : d;
          if (d < GUN_RANGE && bd < blockedD) { blockedD = bd; blocked = e; }
          continue;
        }
        if (this.imp && this.imp.tgt && !t.def.weapon) {
          const s = this.impTargetScore(e, d, focus);
          if (s < bestScore) { bestScore = s; best = e; }
          continue;
        }
        let score = d + (e.hp / e.def.hp) * (g.mode === 'ffa' ? TARGET_W.hpFfa : TARGET_W.hp);
        if (e === this.target) score -= 120;
        if (g.mode === 'ffa' && (this.fair ? this.busyElsewhere(e) : e.controller && e.controller.target && e.controller.target !== t)) score -= 80;
        if (e === focus) score -= TARGET_W.focus;
        if (Math.abs(U.angleDiff(e.turret, FM.atan2(t.y - e.y, t.x - e.x))) < 0.15) score -= 60; // it's aiming at me
        const v = this.quickVerdict(e);
        if (v === 'red') score += 150;
        else if (v === 'green') score -= 60;
        if (this.diff.squad && e.hp / e.def.hp < 0.25) score -= 100;         // smell blood
        if (this.trait === 'opportunist') score -= (1 - e.hp / e.def.hp) * 150;
        if (score < bestScore) { bestScore = score; best = e; }
      }
      // Keep the current target for a moment when something gets in the way:
      // the fight logic then moves to a firing spot instead of flicking between states.
      const cur = this.target;
      if (!best && cur && cur.alive && this.known.includes(cur) && (this.ignore.get(cur) || -99) <= g.time &&
          U.dist(t.x, t.y, cur.x, cur.y) < ENGAGE_RANGE && (this.blockedSince === null || g.time - this.blockedSince < 1.5)) {
        best = cur;
        if (this.blockedSince === null) this.blockedSince = g.time;
      }
      if (best !== this.target) {
        this.target = best;
        this.acquiredAt = g.time;
        this.redSince = null;
        this.blockedSince = null;
        this.peek = null;
        this.peekFor = null;
        if (best) {
          const forget = this.rng() < this.diff.forgetAngle;
          this.angleEff = forget || !this.style.angle ? 0 : Math.max(0, this.style.angle + this.rng.gauss() * this.diff.angleErr * DEG);
          if (this.onAcquire) this.onAcquire(best);
        }
      }
      this.blockedTarget = best ? null : blocked;
      if (best) {
        this.targetSeenAt = g.time;
        this.lastKnown = { x: best.x, y: best.y };
      }
    }

    quickVerdict(e) {
      const t = this.tank;
      const h = G.segVsObb(t.x, t.y, e.x, e.y, e.obb());
      if (!h) return null;
      const face = A.faceOf(h.nx, h.ny);
      return A.verdict(t.def.pen, e.def.armour[face], A.impactAngle(h.ldx, h.ldy, h.nx, h.ny));
    }

    thinkFight() {
      const g = this.game, t = this.tank, e = this.target, st = this.style, now = g.time;
      const d = U.dist(t.x, t.y, e.x, e.y);
      // A teammate in the way counts as blocked too, and so does a shot held back for
      // over half a second because a teammate or wreck sits in its spread (move first,
      // then shoot from a cleaner line).
      const wasted = this.wastedOf === e && now - this.wastedSince > 0.6;
      if (!wasted && g.lineClear(t.x, t.y, e.x, e.y, t, e, 'all', this.fair ? t.team : undefined)) this.blockedSince = null;
      else if (this.blockedSince === null) this.blockedSince = now;

      // Your Push order (see fightRange): close in, don't back off because two enemies can
      // see you, skip the hide-while-reloading tricks, and only fall back hurt below 15%
      // health. (Push used to only skip the waits at hold points, so in a fight a pushed
      // teammate sat back exactly as on Auto.)
      const { minD, maxD } = this.fightRange();
      const pushed = !!(this.order && this.order.pushed);
      const retreatHP = pushed ? 0.15 : this.imp && this.imp.retreatHP != null ? this.imp.retreatHP : this.traitDef ? this.traitDef.retreatHP : 0.35;
      if (this.diff.retreat && !st.hold && t.hp / t.def.hp < retreatHP && now - this.lastReposition > 3 &&
          this.exposure(t.x, t.y, null) >= 1 && this.reposition('retreat', e)) {
        if (this.radio) this.radio("I'm hurt, falling back.", 'hurt');
        return;
      }
      if (this.blockedSince !== null && now - this.blockedSince > 0.8) {
        if (now - this.lastReposition > 1.5 && this.reposition(st.hold ? 'overwatch' : 'fire', e)) return;
        if (now - this.blockedSince > 2.5) {
          // Nowhere nearby gives a shot: give up on this target for a while.
          this.ignore.set(e, now + 4);
          this.target = null;
          this.blockedSince = null;
          this.setState(this.baseState(this.order), 0.5);
          return;
        }
      }
      if (!pushed && this.imp && this.impFight && this.impFight(e, d)) return;
      if (!pushed && this.tacticsFight && this.tacticsFight(e, d)) { this.lockUntil = now + 0.5; return; }
      if ((!st.hold || pushed) && (d > maxD + 60 || d < minD - 50) && now - this.lastReposition > 2 && this.reposition('fire', e)) return;
      if (st.hold && !pushed && d < minD - 60 && now - this.lastReposition > 2 && this.reposition('retreat', e)) return;
      if (this.diff.flank && st.flanker && now - this.lastFlank > 15 && this.facingMe(e)) {
        this.lastFlank = now;
        if (this.reposition('flank', e)) return;
      }
      if (this.diff.exposure && !st.hold && !pushed && now - this.lastReposition > 4 && this.exposure(t.x, t.y, e) >= 2 &&
          this.reposition('fire', e)) return;
      const I = this.imp, canPeek = I && I.peekAll ? !t.def.weapon : st.peek;
      if (this.diff.peek && canPeek && t.def.reload >= (I && I.peekMinReload != null ? I.peekMinReload : 3) && this.peekFor !== e) {
        this.peekFor = e;
        this.peek = this.findPeekPair ? this.findPeekPair(e) : null;
      }
      if (this.peek && U.dist(t.x, t.y, this.peek.fire.x, this.peek.fire.y) > 110) { this.peek = null; this.peekFor = null; }
      this.lockUntil = now + 0.5;
    }

    // Leave the hold point once there's been nothing to shoot for a while, the
    // timer runs out, or the squad says push. Followers stay level with their leader.
    thinkAdvance(o) {
      const g = this.game, t = this.tank, now = g.time;
      const nodes = this.route;
      if (!nodes || !nodes.length) return;
      const node = nodes[this.ri];
      const push = o.stance === 'push' || now > g.battleTime - 90;
      if (this.parked) {
        const quietFor = now - Math.max(this.lastOwnTarget, this.holdStart);
        const quietP = this.diff.quietSelf * (this.imp && this.imp.quietK ? this.imp.quietK : 1);
        if (!push && quietFor < quietP && now < this.pushTime + 30) { this.holding = true; return; }
        this.parked = null;
        this.holding = false;
        this.ri = Math.max(this.ri, this.firstRouteIndex());
        return;
      }
      if (U.dist(t.x, t.y, node.x, node.y) > (node.base ? 60 : 70)) { this.holding = false; return; }
      if (this.ri >= nodes.length - 1) { this.holding = true; return; } // in the enemy base: capture
      if (this.imp && (this.imp.cohesion || this.imp.leadHeavy) && !push && this.impTooFarAhead()) { this.holding = true; return; }
      if (o.buddy && !push) {
        const eb = this.enemyPoint();
        const lead = U.dist(o.buddy.x, o.buddy.y, eb.x, eb.y), mine = U.dist(t.x, t.y, eb.x, eb.y);
        if (mine < lead - 150) { this.holding = true; return; }                  // ahead of my leader: wait
        if (lead < mine - 350) { this.ri++; this.holding = false; return; }       // leader moved on: catch up
      }
      if (node.hold && !push) {
        if (!this.holding) { this.holding = true; this.holdStart = now; }
        const quietFor = now - Math.max(this.lastOwnTarget, this.holdStart);
        const quiet = this.diff.quietSelf * (this.diff.scout && t.def.cls === 'light' ? 0.6 : 1) * (this.imp && this.imp.quietK ? this.imp.quietK : 1);
        if (quietFor < quiet && now < this.pushTime) return;
      }
      this.ri++;
      this.holding = false;
    }

    facingMe(e) {
      const t = this.tank;
      return Math.abs(U.angleDiff(e.angle, FM.atan2(t.y - e.y, t.x - e.x))) < 45 * DEG;
    }

    // How many known enemies (other than `except`) could see a point.
    exposure(x, y, except) {
      const map = this.game.map;
      let n = 0;
      for (const k of this.known) {
        if (k === except) continue;
        if (U.dist(x, y, k.x, k.y) < AI_DIST.sight && !map.segBlocked(k.x, k.y, x, y)) n++;
      }
      return n;
    }

    // ---- Position scoring -----------------------------------------------------------

    candidates(purpose, e) {
      const t = this.tank, map = this.game.map, st = this.style;
      const out = [{ x: t.x, y: t.y, here: true }];
      const rings = purpose === 'retreat' ? [90, 180, 300] : [70, 150, 240, 340];
      for (const r of rings) {
        for (let k = 0; k < 12; k++) {
          const a = (k * TAU) / 12 + r * 0.013;
          out.push({ x: t.x + FM.cos(a) * r, y: t.y + FM.sin(a) * r });
        }
      }
      if (e && purpose !== 'retreat' && purpose !== 'scoot') {
        const R = purpose === 'sneak' ? this.game.viewOf(e, false) + 60 : (st.minD + st.maxD) / 2;
        for (let k = 0; k < 12; k++) {
          const a = e.angle + (k * TAU) / 12;
          const p = { x: e.x + FM.cos(a) * R, y: e.y + FM.sin(a) * R };
          if (U.dist(p.x, p.y, t.x, t.y) < 650) out.push(p);
        }
      }
      for (const b of map.bushes) if (U.dist(b.x, b.y, t.x, t.y) < 450) out.push({ x: b.x, y: b.y });
      const extra = this.game.navExtra;
      return out.filter((p) => p.here || map.walkable(p.x, p.y, extra));
    }

    // The distances to fight at. On your Push order: about two thirds of the usual (tank
    // destroyers too), so a pushed teammate moves up on its target instead of sitting back.
    fightRange() {
      const r = this.range ? this.range() : this.style;
      if (!(this.order && this.order.pushed)) return r;
      return { minD: r.minD * 0.8, maxD: Math.max(r.minD * 0.8 + 60, r.maxD * 0.65) };
    }

    scoreSpot(p, purpose, e) {
      const g = this.game, t = this.tank, st = this.style, map = g.map;
      let s = 0;
      const { minD, maxD } = this.fightRange();
      const pushed = !!(this.order && this.order.pushed);
      if (purpose === 'retreat' || purpose === 'scoot') {
        const seen = e && U.dist(e.x, e.y, p.x, p.y) < AI_DIST.seenSpot && !map.segBlocked(e.x, e.y, p.x, p.y);
        s += seen ? -50 : 40;
        if (this.diff.exposure) s -= this.exposure(p.x, p.y, e) * 25;
        const dn = e ? U.dist(p.x, p.y, e.x, e.y) : 600;
        if (dn < 350) s -= (350 - dn) * 0.2;
        const ob = this.homePoint();
        s -= U.dist(p.x, p.y, ob.x, ob.y) * 0.01;
      } else {
        const d = U.dist(p.x, p.y, e.x, e.y);
        s += g.lineClear(p.x, p.y, e.x, e.y, t, e) && d < GUN_RANGE ? 60 : -40;
        if (d < minD) s -= (minD - d) * 0.15;
        else if (d > maxD) s -= (d - maxD) * 0.15;
        else s += 15;
        if (this.diff.exposure) s -= this.exposure(p.x, p.y, e) * (pushed ? 6 : 18);
        if (purpose === 'flank') {
          const a = Math.abs(U.angleDiff(FM.atan2(p.y - e.y, p.x - e.x), e.angle));
          s += a > 110 * DEG ? 45 : a > 60 * DEG ? 25 : -20;
        }
      }
      if ((t.def.cls === 'td' || t.def.cls === 'light' || purpose === 'overwatch') && map.inBush(p.x, p.y)) s += 12;
      if (g.zone && U.dist(p.x, p.y, g.zone.x, g.zone.y) > g.zoneRadiusAt(g.time + 10) - 40) s -= 200;
      if (g.storms && !g.stormBlind) s -= g.stormRisk(p.x, p.y, 4, 60) * 150; // in or near a hurricane's path
      if (this.spotBonus) s += this.spotBonus(p, purpose, e);
      if (this.trait === 'sniper' && map.inBush(p.x, p.y)) s += 8;
      for (const a of g.tanks) {
        if (a === t || !a.alive || a.team !== t.team) continue;
        if (U.dist(a.x, a.y, p.x, p.y) < 70) s -= 25;
        const sp = a.controller && a.controller.spot;
        if (sp && a.controller.state === 'move' && U.dist(sp.x, sp.y, p.x, p.y) < 70) s -= 25;
      }
      s -= U.dist(t.x, t.y, p.x, p.y) / 8;
      if (!p.here && !map.lineWalkable(t.x, t.y, p.x, p.y, g.navExtra)) s -= 15;
      return s;
    }

    // Move to the best-scoring spot if it's clearly better than staying put.
    // Looking for a spot with a shot at an enemy something is in the way of: one this close
    // counts as reached without moving, so it changes nothing. The bot would sit there still
    // wanting the shot and pick it again, every time (a Stalker sat 21 s behind a wreck that
    // way, 25 Nov 2026), so such a spot counts as staying put and the caller gives up on that
    // target and moves on. Old replays keep the old rule (replay.js legacyOf).
    blockedSpot() {
      return this.game.nearSpots ? 0 : SPOT_MIN_MOVE;
    }

    // minMove: a spot closer than this counts as staying put (see blockedSpot).
    reposition(purpose, e, margin = 12, minMove = 0) {
      this.lastReposition = this.game.time;
      let best = null, bestS = -Infinity, hereS = -Infinity;
      for (const p of this.candidates(purpose, e)) {
        const s = this.scoreSpot(p, purpose, e);
        if (p.here) hereS = s;
        if (s > bestS) { bestS = s; best = p; }
      }
      if (!best || best.here || bestS < hereS + margin) return false;
      if (minMove && U.dist(this.tank.x, this.tank.y, best.x, best.y) < minMove) return false;
      this.spot = { x: best.x, y: best.y };
      if (best.side) this.angleSide = best.side;
      this.spotArrive = U.dist(this.tank.x, this.tank.y, best.x, best.y) < 90 ? 24 : 40;
      this.spotPurpose = purpose;
      this.spotTarget = e;
      this.path = null;
      this.pg = null;
      this.setState('move', purpose === 'retreat' || purpose === 'scoot' ? 1.5 : 1.2);
      return true;
    }

    // Peek: find a spot along the (angled) hull axis that the target can't see,
    // so the bot can reverse into cover while it reloads and roll out to fire.
    findPeek(e) {
      const t = this.tank, map = this.game.map;
      const hull = FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.angleEff;
      const fx = FM.cos(hull), fy = FM.sin(hull);
      for (const k of [-55, -80, 55, 80]) {
        const q = { x: t.x + fx * k, y: t.y + fy * k };
        const ex = this.game.navExtra;
        if (map.walkable(q.x, q.y, ex) && map.lineWalkable(t.x, t.y, q.x, q.y, ex) && map.segBlocked(e.x, e.y, q.x, q.y)) {
          return { cover: q, fire: { x: t.x, y: t.y } };
        }
      }
      return null;
    }

    // ---- Acting ---------------------------------------------------------------------

    // Fair levels, between thinks: forget what has dropped out of sight since, so
    // nothing below reads a hidden enemy's position.
    fairRefresh() {
      const g = this.game, team = this.tank.team, seen = (e) => e && e.alive && g.isSpotted(e, team);
      if (this.known.some((e) => !seen(e))) this.known = this.known.filter(seen);
      if (this.target && !seen(this.target)) this.target = null;
      if (this.blockedTarget && !seen(this.blockedTarget)) this.blockedTarget = null;
      if (this.spotTarget && !this.spotTarget.ghost && !seen(this.spotTarget)) this.spotTarget = this.ghostOf(this.spotTarget);
    }

    // Where the team last saw a hidden enemy, as a stand-in for it ({ x, y, def }).
    ghostOf(e, at) {
      const m = this.game.memory[this.tank.team].get(e.id);
      const p = at || m || this.lastKnown || { x: this.tank.x, y: this.tank.y };
      return { ghost: true, id: e.id, x: p.x, y: p.y, vx: 0, vy: 0, angle: 0, turretRel: 0, turret: 0, def: e.def, alive: e.alive, team: e.team };
    }

    // Free-for-all, fair levels: an enemy whose gun points at another tank it can see.
    busyElsewhere(e) {
      const g = this.game, t = this.tank;
      if (Math.abs(U.angleDiff(e.turret, FM.atan2(t.y - e.y, t.x - e.x))) < 0.2) return false;
      return g.tanks.some((k) => k !== t && k !== e && k.alive && g.isSpotted(k, t.team) && U.dist(k.x, k.y, e.x, e.y) < AI_DIST.busy &&
        Math.abs(U.angleDiff(e.turret, FM.atan2(k.y - e.y, k.x - e.x))) < 0.15);
    }

    act() {
      const g = this.game, it = this.intent, t = this.tank;
      it.fire = false;
      if (this.fair) this.fairRefresh();
      if (t.reloadLeft > 0) this.readySince = g.time;
      if (g.lowgrav) this.jumpThink();
      if (g.time < this.unstickUntil) {
        it.throttle = -0.9 * this.unstickDir;
        it.steer = this.unstickSteer;
        this.aimAndFire();
        return;
      }
      this.checkStuck();
      // Just hit from out of sight: stop and angle the front at the shooter.
      if (g.time < (this.braceUntil || -99) && !this.target && this.state !== 'move' && this.state !== 'fight') {
        this.faceThreat();
        this.aimAndFire();
        return;
      }
      switch (this.state) {
        case 'fight': this.actFight(); break;
        case 'move': this.actMove(); break;
        case 'follow': this.actFollow(); break;
        case 'defend': this.actGoTo(this.homePoint(), 60); break;
        case 'fallback': this.actGoTo(this.fallbackPoint(), 40); break;
        case 'goto': this.actGoTo(this.order.goal, 30); break;
        case 'holdhere': this.faceThreat(); break;
        case 'cover': this.actCover(); break; // Impossible: reloading out of sight
        case 'roam': this.actRoam(); break;
        default: this.actAdvance();
      }
      this.aimAndFire();
      this.avoidAllies();
    }

    actAdvance() {
      const node = this.route && this.route[this.ri];
      if (!node || this.holding) { this.faceThreat(); return; }
      this.setGoal(node.x, node.y);
      this.followPath();
    }

    actGoTo(p, r) {
      const t = this.tank;
      if (!p || U.dist(t.x, t.y, p.x, p.y) < r) { this.faceThreat(); return; }
      this.setGoal(p.x, p.y);
      this.followPath();
    }

    actMove() {
      const s = this.spot, t = this.tank;
      if (!s) { this.faceThreat(); return; }
      if (U.dist(t.x, t.y, s.x, s.y) < this.spotArrive) {
        const e = this.spotTarget;
        if (e && e.alive) this.orient(FM.atan2(e.y - t.y, e.x - t.x) + this.angleSide * this.angleEff);
        else this.faceThreat();
        return;
      }
      this.setGoal(s.x, s.y, 2);
      this.followPath(this.spotPurpose === 'retreat' || this.spotPurpose === 'scoot' || this.spotPurpose === 'escape');
    }

    actFight() {
      const g = this.game, t = this.tank, it = this.intent, e = this.target, st = this.style;
      if (!e || !e.alive) { this.faceThreat(); return; }
      if (this.tacticsActFight && this.tacticsActFight(e)) return;
      const toE = FM.atan2(e.y - t.y, e.x - t.x);
      if (st.hold) {
        this.orient(toE + this.angleSide * Math.min(this.angleEff, (t.def.turretArc || 10) * DEG * 0.6));
        return;
      }
      if (st.strafe) {
        if (g.time > this.strafeFlipAt) {
          this.strafeDir *= -1;
          this.strafeFlipAt = g.time + 1.5 + this.rng() * 2;
        }
        const side = (dir) => {
          const perp = toE + (dir * Math.PI) / 2;
          const p = { x: t.x + FM.cos(perp) * 120, y: t.y + FM.sin(perp) * 120 };
          return g.map.walkable(p.x, p.y, g.navExtra) && g.map.lineWalkable(t.x, t.y, p.x, p.y, g.navExtra) ? p : null;
        };
        let p = side(this.strafeDir);
        if (!p && g.time > this.strafeFlipAt - 1) {
          this.strafeDir *= -1;
          this.strafeFlipAt = g.time + 1.5;
          p = side(this.strafeDir);
        }
        if (!p) { this.orient(toE); return; } // boxed in: just face the target
        this.driveTo(p.x, p.y, false);
        it.throttle *= 0.8;
        return;
      }
      this.orient(toE + this.angleSide * this.angleEff);
    }

    actFollow() {
      const leader = this.order.leader, t = this.tank;
      if (!leader || !this.squad) { this.faceThreat(); return; }
      const slot = this.squad.slotFor(t, leader);
      const d = U.dist(t.x, t.y, slot.x, slot.y);
      if (d > 220) { this.setGoal(slot.x, slot.y, 1); this.followPath(); }
      else if (d > 24) this.driveTo(slot.x, slot.y, true);
      else if (this.target) this.orient(FM.atan2(this.target.y - t.y, this.target.x - t.x) + this.angleSide * this.angleEff);
      else this.orient(leader.angle);
    }

    fallbackPoint() {
      const map = this.game.map, t = this.tank;
      const lane = map.lanes[t.team][this.order.lane];
      const p0 = lane.points[0], base = map.bases[t.team];
      const mine = map.laneProgress(t.team, this.order.lane, t.x, t.y).s;
      const s0 = map.laneProgress(t.team, this.order.lane, p0.x, p0.y).s;
      return mine > s0 + 100 ? p0 : { x: (p0.x + base.x) / 2, y: (p0.y + base.y) / 2 };
    }

    // Which way trouble is coming from: the last enemy seen, else down the route.
    threatAngle() {
      const g = this.game, t = this.tank;
      const h = this.threatHint;
      if (h && g.time >= h.t && g.time - h.t < 4) return FM.atan2(h.y - t.y, h.x - t.x);
      if (this.lastKnown && g.time - this.targetSeenAt < 8) return FM.atan2(this.lastKnown.y - t.y, this.lastKnown.x - t.x);
      if (this.diff.memory) {
        let best = null, ba = Infinity;
        for (const gh of g.recall(t.team, this.diff.memory)) if (gh.age < ba && U.dist(t.x, t.y, gh.x, gh.y) < SS.sim.SHELL_RANGE) { ba = gh.age; best = gh; }
        if (best) return FM.atan2(best.y - t.y, best.x - t.x);
      }
      if (this.blockedTarget) return FM.atan2(this.blockedTarget.y - t.y, this.blockedTarget.x - t.x);
      const next = this.route && this.route[Math.min(this.ri + 1, this.route.length - 1)];
      if (next && this.state === 'advance' && U.dist(t.x, t.y, next.x, next.y) > 80) return FM.atan2(next.y - t.y, next.x - t.x);
      const eb = this.enemyPoint();
      return FM.atan2(eb.y - t.y, eb.x - t.x);
    }

    faceThreat() {
      this.orient(this.threatAngle() + this.angleSide * this.style.angle);
    }

    // ---- Driving primitives ------------------------------------------------------

    setGoal(x, y, every = 3) {
      const g = this.game, t = this.tank;
      const changed = !this.pg || U.dist(this.pg.x, this.pg.y, x, y) > 40;
      if (changed || g.time >= this.repathAt) {
        this.pg = { x, y };
        this.path = g.map.findPath(t.x, t.y, x, y, g.navExtra, this.diff.danger ? g.danger[t.team] : null, g.stormBlind ? null : g.stormGrid);
        this.pathIdx = 0;
        // A failed search (goal sealed off by wrecks) is retried later, not every frame.
        this.repathAt = g.time + (this.path ? every + this.rng() * 1.5 : 1.5);
      }
    }

    followPath(preferReverse = false) {
      const t = this.tank, it = this.intent;
      if (!this.path) {
        // No route found: head straight for the goal and let collisions sort it out.
        if (this.pg && U.dist(t.x, t.y, this.pg.x, this.pg.y) > 30) {
          if (this.game.storms && this.stormAhead(this.pg.x, this.pg.y)) { this.faceThreat(); return; }
          this.driveTo(this.pg.x, this.pg.y, true, preferReverse);
        } else { it.throttle = 0; it.steer = 0; }
        return;
      }
      if (this.pathIdx >= this.path.length) { it.throttle = 0; it.steer = 0; return; }
      let p = this.path[this.pathIdx];
      while (U.dist(t.x, t.y, p.x, p.y) < 45 && this.pathIdx < this.path.length - 1) {
        this.pathIdx++;
        p = this.path[this.pathIdx];
      }
      const last = this.pathIdx === this.path.length - 1;
      if (last && U.dist(t.x, t.y, p.x, p.y) < 22) { this.pathIdx++; it.throttle = 0; it.steer = 0; return; }
      if (this.game.storms && this.stormAhead(p.x, p.y)) { this.faceThreat(); return; } // wait for the hurricane to pass
      this.driveTo(p.x, p.y, last, preferReverse);
    }

    driveTo(x, y, arrive, preferReverse = false) {
      const t = this.tank, it = this.intent;
      const desired = FM.atan2(y - t.y, x - t.x);
      const diff = U.angleDiff(desired, t.angle);
      const back = U.angleDiff(desired + Math.PI, t.angle);
      const d = U.dist(t.x, t.y, x, y);
      if ((Math.abs(diff) > 2.2 && d < 160) || (preferReverse && d < 260 && Math.abs(back) < 1.4)) {
        it.steer = U.clamp(back * 3, -1, 1);
        it.throttle = Math.abs(back) < 0.6 ? -1 : -0.2;
      } else {
        it.steer = U.clamp(diff * 3, -1, 1);
        const ad = Math.abs(diff);
        it.throttle = ad < 0.6 ? 1 : ad < 1.2 ? 0.35 : 0;
        if (arrive && d < 120) it.throttle *= U.clamp(d / 120, 0.3, 1);
      }
    }

    // Move forwards/backwards along the hull to a point while holding a hull angle (peeking).
    driveAxis(p, hull) {
      const t = this.tank, it = this.intent;
      const f = (p.x - t.x) * FM.cos(t.angle) + (p.y - t.y) * FM.sin(t.angle);
      const diff = U.angleDiff(hull, t.angle);
      it.steer = Math.abs(diff) < 0.04 ? 0 : U.clamp(diff * 3, -1, 1);
      it.throttle = Math.abs(f) < 6 ? 0 : U.clamp(f / 25, -1, 1);
    }

    orient(angle) {
      const t = this.tank, it = this.intent;
      const diff = U.angleDiff(angle, t.angle);
      it.throttle = 0;
      it.steer = Math.abs(diff) < 0.04 ? 0 : U.clamp(diff * 3, -1, 1);
    }

    // ---- Shooting ----------------------------------------------------------------------

    newAimErr(d) {
      const sigma = this.diff.aimBase + d * this.diff.aimPerPx;
      this.aimErr.x = this.rng.gauss() * sigma;
      this.aimErr.y = this.rng.gauss() * sigma;
    }

    aimAndFire() {
      const g = this.game, t = this.tank, it = this.intent, e = this.target;
      if (!e || !e.alive) {
        if (this.blindFireAim && this.diff.memory && this.blindFireAim()) return;
        let ax, ay;
        if (this.lastKnown && g.time - this.targetSeenAt < 5) { ax = this.lastKnown.x; ay = this.lastKnown.y; }
        else if (this.blockedTarget) { ax = this.blockedTarget.x; ay = this.blockedTarget.y; }
        else {
          const a = Math.abs(t.vel) > 20 ? t.angle : this.threatAngle();
          ax = t.x + FM.cos(a) * 300;
          ay = t.y + FM.sin(a) * 300;
        }
        it.aimX = ax;
        it.aimY = ay;
        return;
      }
      const d = U.dist(t.x, t.y, e.x, e.y);
      if (t.def.weapon) { this.aimAndFireSpecial(e, d); return; }
      const flight = d / t.def.shellSpeed;
      const aimP = this.tacticsAim ? this.tacticsAim(e, flight) : { x: e.x + e.vx * flight, y: e.y + e.vy * flight };
      const ax = aimP.x + this.aimErr.x;
      const ay = aimP.y + this.aimErr.y;
      it.aimX = ax;
      it.aimY = ay;
      if (t.reloadLeft > 0 || g.time < 0 || g.time - this.acquiredAt < this.reaction) return;
      const turretErr = Math.abs(U.angleDiff(FM.atan2(ay - t.y, ax - t.x), t.turret));
      // The aim-time allowance counts from when the gun came onto this target, not from
      // when it reloaded: a bot that had been loaded for a while used to fire the moment
      // its gun swung round, with its aim still wide (shells into teammates and wrecks).
      if (turretErr > 0.05 || this.onTargetOf !== e) { this.onTargetOf = turretErr <= 0.05 ? e : null; this.onTargetAt = g.time; }
      const hasty = this.mistake === 'hasty' && g.time < this.mistakeUntil;
      // A sure shot (since 22 Nov 2026): fire once the aim circle fits the target, its radius
      // at the target no more than fireFit times the target's half-width across the line of
      // fire. A shell lands within the circle, so a bot no longer waits up to 1.5 s more for
      // the circle to shrink when a big tank already fills it. Easy (0) still waits; Normal
      // 0.75, Hard 1, Insane and Impossible 1.25 (a shot at the circle's edge still hits 9
      // times in 10).
      const fit = this.game.noFireFit ? 0 : this.diff.fireFit || 0;   // an old replay: the old rule (replay.js legacyOf)
      const sure = fit > 0 && t.disp * d <= fit * visibleHalfWidth(t, e);
      const aimed = hasty || sure || t.disp < t.def.disp * 1.8 || d < 220 || g.time - Math.max(this.readySince, this.onTargetAt) > t.def.aimTime * 1.5;
      if (turretErr > 0.05 || !aimed) return;
      if (this.tacticsHoldFire && this.tacticsHoldFire(e, d)) return;
      if (g.lowgrav && !this.heightOk(e, flight)) return; // the shell would pass over or under it
      const lead = FM.atan2(aimP.y - t.y, aimP.x - t.x);
      const pred = g.predictShot(t, d + 80, lead, g.lowgrav, this.fair);
      if (pred.tank !== e) {
        if (g.time - this.readySince > 2.5) this.newAimErr(d);
        return;
      }
      // The shell leaves along the gun, aim error and all, not along the ideal line just
      // checked. If cover stands in the first half of that line, hold fire and re-aim:
      // nobody fires into a wall in front of their own gun (all levels did, Easy in about
      // 1 shot in 20). Clipping cover beside the target is only a miss, so that stays.
      const gx = t.x + FM.cos(t.turret) * d * 0.5, gy = t.y + FM.sin(t.turret) * d * 0.5;
      if (g.map.raycastStatic(t.x, t.y, gx, gy, g.lowgrav ? t.z : 0, 'shell') !== null) {
        if (g.time - this.readySince > 2.5) this.newAimErr(d);
        return;
      }
      if (pred.verdict === 'red') {
        if (this.redSince === null) this.redSince = g.time;
        if (g.time - this.redSince < 4) return;
      }
      // Hold fire if the shell could land in a teammate or a wreck (see shotWasted); if
      // that lasts, thinkFight moves for a cleaner line.
      if (this.shotWasted(e, d)) {
        if (this.wastedOf !== e) { this.wastedOf = e; this.wastedSince = g.time; }
        return;
      }
      this.wastedOf = null;
      it.fire = true;
      this.lastShotTarget = e;
      this.redSince = null;
      this.newAimErr(d);
      if (this.peek && this.diff.peek === 'random') { this.peekSide++; this.peekJitter = this.rng() * 0.8; }
    }

    // Could this shot be wasted on something in front of the target? The shell leaves
    // along the gun (not the ideal line to the target), anywhere within the current
    // aim spread either side, so check the gun line and both edges of the spread: none
    // may meet a teammate or a wreck before the target. A shot that would only miss
    // into open ground is left alone (that's just a miss), and so are walls (corner
    // shots are part of peeking).
    shotWasted(e, d) {
      const g = this.game, t = this.tank;
      const z = g.lowgrav ? t.z : null, spread = t.disp * 0.9;
      const near = d - Math.max(e.def.len, e.def.wid) * 0.5;
      for (const a of [t.turret, t.turret - spread, t.turret + spread]) {
        const r = g.castRay(t.x, t.y, a, d + 40, t, z, t.def.shellSpeed, this.fair ? t.team : undefined);
        if (!r || r.wall || r.tank === e || r.dist >= near) continue;
        if (!r.tank.alive || r.tank.team === t.team) return true;
      }
      return false;
    }

    // Machine gun and flamethrower: no waiting for a perfect aim.
    aimAndFireSpecial(e, d) {
      const g = this.game, t = this.tank, it = this.intent, D = t.def;
      if (g.time < 0) return;
      if (D.weapon === 'flame') {
        it.aimX = e.x;
        it.aimY = e.y;
        if (g.time - this.acquiredAt < this.reaction) return;
        const err = Math.abs(U.angleDiff(FM.atan2(e.y - t.y, e.x - t.x), t.turret));
        const level = !g.lowgrav || Math.abs(e.z - t.z) < SS.sim.LOW.hull;
        if (d < D.range * 0.95 && err < D.cone * DEG * 0.8 && level) it.fire = true;
        return;
      }
      // Machine gun: lead the target and hose it while the belt lasts, but only
      // at targets it can hurt.
      if (!this.mgAimUntil || g.time > this.mgAimUntil) { this.newAimErr(d); this.mgAimUntil = g.time + 0.6; }
      const flight = d / D.shellSpeed;
      const ax = e.x + e.vx * flight + this.aimErr.x * 0.5, ay = e.y + e.vy * flight + this.aimErr.y * 0.5;
      it.aimX = ax;
      it.aimY = ay;
      if (t.reloadLeft > D.fireInterval + 0.01 || g.time - this.acquiredAt < this.reaction || d > D.range * 0.95) return;
      if (Math.abs(U.angleDiff(FM.atan2(ay - t.y, ax - t.x), t.turret)) > 0.06) return;
      const pred = g.predictShot(t, d + 60, t.turret, false, this.fair);
      if (pred.tank !== e || pred.verdict === 'red') return;
      it.fire = true;
    }

    // Don't drive into teammates. Looks along the way we're actually going (backwards
    // too: backing into cover after a shot), wider when a teammate is right beside us,
    // and with a right of way so two tanks converging at an angle don't both slow and
    // shove: the one with the lower id keeps going and the other gives way.
    avoidAllies() {
      const t = this.tank, it = this.intent;
      const dir = Math.sign(it.throttle);
      if (!dir) return;
      const fx = FM.cos(t.angle) * dir, fy = FM.sin(t.angle) * dir; // direction of travel
      for (const o of this.game.tanks) {
        if (o === t || !o.alive || o.team !== t.team) continue;
        const dx = o.x - t.x, dy = o.y - t.y;
        const d = FM.hypot(dx, dy);
        const gap = (t.def.len + o.def.len) / 2;   // centre to centre, nose to tail
        if (d > gap + 40 || d < 1) continue;
        const close = d < gap + 12;
        const ahead = (dx * fx + dy * fy) / d;     // 1 = dead ahead along our travel
        if (ahead < (close ? 0.05 : 0.45)) continue;
        const side = dx * -FM.sin(t.angle) + dy * FM.cos(t.angle); // > 0: it's on our right
        if (dir < 0) {
          // Reversing into a teammate: stop backing up (it's only ever a few metres to cover).
          it.throttle *= close ? 0 : 0.3;
          continue;
        }
        // Is it coming our way too? Then one of us has to give way.
        const ov = o.vel, ofx = FM.cos(o.angle) * Math.sign(ov), ofy = FM.sin(o.angle) * Math.sign(ov);
        const converging = Math.abs(ov) > 10 && (-dx * ofx - dy * ofy) / d > 0.3;
        const away = side > 0 ? -1 : 1;
        const now = this.game.time;
        if (Math.abs(ov) < 10 && ahead > 0.7) {
          // A stopped teammate in our way (often one holding for the team to catch up):
          // queue behind it rather than shove, and go round if it's still there after 2.5 s.
          if (!this.queueAt || now - this.queueLast > 0.5) this.queueAt = now;
          this.queueLast = now;
          if (now - this.queueAt < 2.5) { it.throttle = 0; continue; }
          it.throttle = Math.min(it.throttle, 0.6);
          it.steer = away; // go round: a full turn away (adding it to the turn we wanted could cancel out)
        } else if (Math.abs(ov) < 10) {
          // A stopped teammate ahead and to one side: ease past it, turning away. This used
          // to fall through to giving way below, which cut the throttle and added a turn away
          // that could exactly cancel the turn we wanted, so a bot froze beside a parked
          // teammate until its next decision (up to 14 s).
          it.throttle = Math.min(it.throttle, close ? 0.35 : 0.6);
          it.steer = away;
        } else if (converging && t.id < o.id) {
          it.throttle *= 0.7;                                           // right of way: carry on, edge away
          it.steer = U.clamp(it.steer + away * 0.35, -1, 1);
        } else {
          it.throttle *= close ? 0 : 0.3;                               // give way, or go round a slower one
          it.steer = U.clamp(it.steer + away * (close ? 1 : 0.8), -1, 1);
        }
      }
    }

    checkStuck() {
      const g = this.game, t = this.tank;
      if (g.lowgrav && (t.air || t.slide)) { this.stuck = { x: t.x, y: t.y, t: g.time, n: 0 }; return; } // not stuck, flying
      if (g.time - this.stuck.t < 1) return;
      const moved = U.dist(t.x, t.y, this.stuck.x, this.stuck.y);
      const wanted = Math.abs(this.intent.throttle) > 0.5 && g.time > 0.5;
      const tracked = g.time < t.trackedUntil;
      const n = wanted && !tracked && moved < 10 ? this.stuck.n + 1 : 0;
      this.stuck = { x: t.x, y: t.y, t: g.time, n };
      if (n >= 2) {
        this.unstickUntil = g.time + 0.9;
        this.unstickDir = Math.sign(this.intent.throttle) || 1;
        this.unstickSteer = this.rng() < 0.5 ? -1 : 1;
        this.stuck.n = 0;
        this.path = null;
        this.pg = null;
        if (this.state === 'move') { this.spot = null; this.setState(this.baseState(this.order), 0.5); }
      }
    }

    // ---- Low gravity: jumping -----------------------------------------------------------

    // Every step: jump over a shell about to hit us, if we saw it in time. Four
    // times a second: maybe hop while a loaded gun is on us and we aren't about to
    // fire ourselves (a jumper can't shoot tanks on the ground), more often while
    // charging a target. Heavies never jump (the battle says no).
    jumpThink() {
      const g = this.game, t = this.tank, J = this.jumpSkill;
      if (!g.canJump(t)) return;
      if (this.incomingShell()) {
        if (this.safeLanding(true)) { g.jump(t); this.dodges++; }
        return;
      }
      if (g.time < this.jumpThinkAt) return;
      this.jumpThinkAt = g.time + 0.25;
      const charging = this.charging();
      const p = (this.underAim() && t.reloadLeft > 0.5 ? J.hop : 0) + (charging ? J.charge : 0);
      if (p > 0 && this.rng() < p && this.safeLanding(false)) g.jump(t);
    }

    // Driving hard at our target, 120-450 px away: a jump keeps the speed and makes
    // us hard to hit on the way in.
    charging() {
      const t = this.tank, e = this.target;
      if (!e || !e.alive || (this.state !== 'fight' && this.state !== 'move')) return false;
      const dx = e.x - t.x, dy = e.y - t.y, d = FM.hypot(dx, dy), sp = FM.hypot(t.vx, t.vy);
      const top = t.def.speedF * SS.sim.LOW.speed[t.def.cls];
      return d > 120 && d < 450 && sp > top * 0.6 && (dx * t.vx + dy * t.vy) / (d * sp) > 0.8;
    }

    // An enemy shell at ground height that will hit us, seen long enough ago to
    // react to and close enough that a jump now still clears it. Each shell is
    // judged once (by skill), so a bot can't keep trying its luck on the same one.
    // Machine-gun rounds aren't worth a jump.
    incomingShell() {
      const g = this.game, t = this.tank, J = this.jumpSkill, LOW = SS.sim.LOW;
      const clear = (g.jumpTime * (1 - Math.sqrt(1 - LOW.hull / LOW.peak))) / 2; // seconds to rise above a shell
      const R = FM.hypot(t.def.len, t.def.wid) / 2 + 4;
      for (const s of g.shells) {
        if (s.owner.team === t.team || s.z >= LOW.hull || s.gun.weapon === 'mg') continue;
        if (s.travelled / s.speed < J.react || U.dist(t.x, t.y, s.x, s.y) > g.viewOf(t)) continue;
        const rx = t.x - s.x, ry = t.y - s.y, vx = t.vx - s.dx * s.speed, vy = t.vy - s.dy * s.speed;
        const tc = -(rx * vx + ry * vy) / (vx * vx + vy * vy || 1);   // seconds to closest approach
        if (tc < clear + 1 / 60 || tc > clear + 0.3) continue;          // too late, or no need to go yet
        const mx = rx + vx * tc, my = ry + vy * tc;
        if (mx * mx + my * my > R * R) continue;                         // it will miss anyway
        let go = this.dodgeSeen.get(s);
        if (go === undefined) { go = this.rng() < J.dodge; this.dodgeSeen.set(s, go); }
        if (go) return true;
      }
      return false;
    }

    // Where a jump now comes down, and whether we want to be there: on the map and
    // inside the zone, and for careful levels (unless dodging) on open ground, not
    // where another tank will be.
    safeLanding(dodge) {
      const g = this.game, t = this.tank, T = g.jumpTime;
      const x = t.x + t.vx * T, y = t.y + t.vy * T;
      if (x < 30 || y < 30 || x > g.map.W - 30 || y > g.map.H - 30) return false;
      if (g.zone && U.dist(x, y, g.zone.x, g.zone.y) > g.zoneRadiusAt(g.time + T) - 30) return false;
      if (dodge || !this.jumpSkill.careful) return true;
      if (!g.map.walkable(x, y, g.navExtra)) return false;
      return !g.tanks.some((k) => k !== t && k.alive && (!this.fair || g.isSpotted(k, t.team)) && U.dist(k.x + k.vx * T, k.y + k.vy * T, x, y) < 70);
    }

    // Will a shell fired now (at our height) meet the target at its height when it
    // gets there? Easy only looks at where the target is now.
    heightOk(e, flight) {
      const g = this.game, ez = this.jumpSkill.predict ? g.zAt(e, g.time + flight) : e.z;
      return Math.abs(ez - this.tank.z) < SS.sim.LOW.hull * 0.8;
    }
  }

  SS.BotController = BotController;
  SS.bot = { STYLE, ENGAGE_RANGE, GUN_RANGE, COMMIT, JUMP, AI_DIST, TARGET_W, RANGE_SCALE };
})();
