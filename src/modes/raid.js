// Boss Raid (a team-battle variant, 22 Nov 2026): you and four bots against one giant
// tank, the Brontide, on the garage's team map. Six minutes to destroy it; time running
// out, or losing your whole team, is a defeat. No base capture.
//
// The Brontide is a tank (not a Yield unit): twice a heavy's size, with a front plate
// that stops almost every gun and much thinner sides and rear, so flanking pays. Its
// hit points scale with your team's size and the garage's enemy level. Three phases,
// as Harvest Night's bosses have (src/yield/bosses.js):
//   1  main gun only; its hull turns to face whoever hurt it last
//   2  below 66%: a short-range machine-gun burst at tanks close by, and two escorts
//      (light tanks, bots at the enemy level) from its base
//   3  below 33%, enraged: faster reload, a little faster, and an artillery barrage of
//      circles on the ground that blow up 2 s after they appear (Harvest Night's
//      telegraph rule: the warning first, the damage after)
// It is loud: out of sight for 8 s, your team hears roughly where it is, and it hears you.
// Your bots get a little raid sense on top of their usual play: they head for the
// boss (round to its sides and rear) instead of capturing, try to flank its front,
// and step out of the barrage circles.
//
// Battle code (Node-safe, deterministic: the module's own generator is seeded from the
// battle's seed) is everything above "Drawing"; the drawing and screens use the DOM.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  const DEG = U.DEG, TAU = U.TAU;

  const NAME = 'Brontide';
  const RAID = {
    time: 360,          // seconds in the battle
    reach: 75,          // the battle's TANK_REACH (shells and sight lines): the boss's half-diagonal is 62 px
    hear: 8,            // seconds out of sight before your team hears where the boss is (and it hears you)
    escorts: 2,
    // Light tanks only: with mediums too, the escorts out-damaged the boss in phase 2 and
    // a Normal bot team's wins fell from 65% to 35% (60 battles each).
    escortClasses: ['light'],
  };
  // Tier I figures. hp is per tank on your team at Normal (times LEVEL.hp); tier II
  // battles multiply by TIER2. Kept out of SS.data.TANKS, so the garage and bots never pick it.
  // The rear plate is the same at both tiers (22 Nov 2026, late): thin enough that every
  // tank's gun gets through it for sure, square-on and up to 30 degrees off, even the
  // weakest, the Vespid's machine gun (85 mm since 25 Nov 2026, 70 mm before). It was 70 mm
  // (88 at tier II), which the Vespid could never get through; gate 28 checks every tank against it.
  const BOSS = {
    id: 'brontide', name: NAME, cls: 'heavy', tier: 1, boss: true,
    blurb: 'A siege tank twice the size of a heavy. Its front plate stops almost every gun; its sides and rear do not.',
    hp: 900, mass: 160, armour: { front: 220, side: 105, rear: 55, top: 55, bottom: 45 }, len: 104, wid: 66, gunLen: 84,
    speedF: 40, speedR: 20, hullTurn: 16, turretTurn: 30, turretArc: 0, turnLoss: 0.3,
    pen: 260, dmg: 220, reload: 9, shellSpeed: 1050, disp: 0.016, aimTime: 2.2,
    view: 620, camo: 0,
  };
  const TIER2 = { hp: 1.3, armour: 1.25, pen: 1.2, dmg: 1.2 };
  // The garage's enemy level. hp: hit points; reload: x; aim: px of aim error (standard
  // deviation); react: seconds before it fires at a new target; circles: barrage shells
  // a salvo; rounds: machine-gun rounds a burst.
  const LEVEL = {
    easy: { hp: 0.85, reload: 1.1, aim: 18, react: 0.8, circles: 3, rounds: 8 },
    normal: { hp: 1, reload: 1, aim: 14, react: 0.6, circles: 4, rounds: 10 },
    hard: { hp: 1.05, reload: 0.95, aim: 10, react: 0.45, circles: 4, rounds: 11 },
    insane: { hp: 1.2, reload: 0.9, aim: 7, react: 0.3, circles: 5, rounds: 12 },
    impossible: { hp: 1.3, reload: 0.85, aim: 5, react: 0.25, circles: 5, rounds: 13 },
  };
  const PHASES = [
    { from: 1, name: 'Main gun', note: 'it turns to face whoever hurt it last' },
    { from: 0.66, name: 'Escorts', note: 'a machine gun up close, and two escorts' },
    { from: 0.33, name: 'Enraged', note: 'a faster reload and an artillery barrage' },
  ];
  const RAGE = { reload: 0.8, speed: 1.15, turn: 1.25 };
  // Phase 2's machine gun: a burst at the nearest tank within `range`, every `every` s.
  const MG = { weapon: 'mg', pen: 95, dmg: 15, range: 300, shellSpeed: 1400, interval: 0.09, every: 3.5, spread: 0.05 };
  // Phase 3's barrage: a salvo every `every` s (the first `first` s into the phase), each
  // circle `r` px across its radius, landing `warn` s after it appears. Damage is full
  // at the centre and `edge` of it at the rim, less `armour` x the plate facing the blast
  // (Harvest Night's blast rule). Circles lead a moving tank by `lead` s, give or take `jitter` px.
  const BARRAGE = { first: 2, every: 9, warn: 2, r: 80, dmg: 200, edge: 0.3, armour: 0.5, lead: 0.5, jitter: 35 };
  // Your bots' raid sense, by their own level: the chance of noticing a barrage circle
  // they're in, and seconds between tries at flanking the boss's front.
  const DODGE = { easy: 0.45, normal: 0.75, hard: 0.9, insane: 1, impossible: 1 };
  const FLANK_CD = { easy: 14, normal: 7, hard: 5, insane: 4, impossible: 4 };
  // Where each of your bots heads for (by team slot): this many degrees round from the
  // boss's front, at a distance by class.
  const APPROACH = [180, 120, -120, 70, -70];
  const APPROACH_D = { light: 520, medium: 430, heavy: 340, td: 600 };
  // How often a bot team (a bot in your seat, Normal teammates) beats each boss level, tier I,
  // over Holloway Crossing, Otterbrook Fords and Vellmarch (120 to 240 battles a level, 22 Nov
  // 2026; the README's Boss Raid section has the table).
  const BOT_WIN = { easy: 92, normal: 66, hard: 45, insane: 19, impossible: 7 };

  const levelOf = (lv) => (LEVEL[lv] ? lv : 'normal');
  const clampMap = (map, x, y, m) => ({ x: U.clamp(x, m, map.W - m), y: U.clamp(y, m, map.H - m) });
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const faceToward = (t, x, y) => {
    const rel = Math.abs(U.wrapAngle(FM.atan2(y - t.y, x - t.x) - t.angle));
    return rel < 45 * DEG ? 'front' : rel > 135 * DEG ? 'rear' : 'side';
  };

  // The boss for a battle: its tier, level and the size of your team.
  function bossDef(tier, level, teamSize) {
    const L = LEVEL[levelOf(level)], t2 = tier === 2;
    const k = (v, m) => (t2 ? Math.round(v * m) : v);
    return {
      ...BOSS, tier: t2 ? 2 : 1,
      hp: Math.round((BOSS.hp * Math.max(1, teamSize) * L.hp * (t2 ? TIER2.hp : 1)) / 50) * 50,
      armour: { ...BOSS.armour, front: k(BOSS.armour.front, TIER2.armour), side: k(BOSS.armour.side, TIER2.armour), rear: BOSS.armour.rear },
      pen: k(BOSS.pen, TIER2.pen), dmg: k(BOSS.dmg, TIER2.dmg),
      reload: Math.round(BOSS.reload * L.reload * 100) / 100,
    };
  }
  // Saved results look tanks up by id (ui.js gameFromSnapshot): the boss is findable
  // there, but not listed (not enumerable), so nothing that goes through the tanks sees it.
  if (SS.data && SS.data.tankById && !SS.data.tankById[BOSS.id]) Object.defineProperty(SS.data.tankById, BOSS.id, { value: bossDef(1, 'normal', 5), enumerable: false });

  // ---- The boss's brain ----------------------------------------------------------------
  // Four or five thinks a second: what to shoot (the tank that hurt it last if it can
  // see it, else the best target in sight), what to face (whoever hurt it last, even
  // unseen: it knows where the shot came from), and where to go (towards them, or the
  // enemy it last knew of, or your base). It drives on a nav grid with extra clearance
  // for its size, stops to fight anything in sight within 700 px, and turns on the spot.
  const HOLD_D = 330, FIGHT_D = 700;

  class BossBrain {
    constructor(raid, tank) {
      this.raid = raid;
      this.game = raid.g;
      this.tank = tank;
      this.rng = raid.rng;
      this.L = LEVEL[raid.level];
      this.intent = { throttle: 0, steer: 0, aimX: tank.x + FM.cos(tank.angle) * 300, aimY: tank.y + FM.sin(tank.angle) * 300, fire: false };
      this.thinkAt = 0;
      this.target = null;
      this.aggressor = null;
      this.face = null;
      this.goal = null;
      this.acquiredAt = -99;
      this.readySince = 0;
      this.onTargetAt = 0;
      this.aimErr = { x: 0, y: 0 };
      this.path = null;
      this.pi = 0;
      this.pathGoal = null;
      this.repathAt = 0;
      this.fat = null;
      this.fatAt = -99;
      this.stuck = { x: tank.x, y: tank.y, t: 0 };
      this.wantMove = false;
      this.unstickUntil = -99;
      this.unstickSteer = 0;
      this.newAimErr();
    }

    update() {
      if (this.game.time >= this.thinkAt) {
        this.think();
        this.thinkAt = this.game.time + 0.2;
      }
      this.act();
      return this.intent;
    }

    newAimErr() {
      this.aimErr.x = this.rng.gauss() * this.L.aim;
      this.aimErr.y = this.rng.gauss() * this.L.aim;
    }

    think() {
      const g = this.game, t = this.tank, now = g.time;
      const seen = g.enemiesSeenBy(t.team);
      // Whoever did it damage most recently, in the last 10 s.
      let agg = null, aggT = -99;
      for (const [id, e] of t.dmgLog) {
        const k = g.tanks[id];
        if (k && k.alive && k.team !== t.team && e.t > aggT) { aggT = e.t; agg = k; }
      }
      if (agg && now - aggT > 10) agg = null;
      this.aggressor = agg;
      const shootable = (e) => U.dist(t.x, t.y, e.x, e.y) < 1150 && g.lineClear(t.x, t.y, e.x, e.y, t, e);
      let tgt = null;
      if (agg && seen.includes(agg) && shootable(agg)) tgt = agg;
      else {
        let bs = Infinity;
        for (const e of seen) {
          if (!shootable(e)) continue;
          const s = U.dist(t.x, t.y, e.x, e.y) + (e.hp / e.def.hp) * 300 - (e === this.target ? 150 : 0);
          if (s < bs) { bs = s; tgt = e; }
        }
      }
      if (tgt !== this.target) { this.target = tgt; this.acquiredAt = now; this.newAimErr(); }
      let face = null;
      if (agg) {
        if (seen.includes(agg)) face = agg;
        else { const m = g.memory[t.team].get(agg.id); if (m) face = { x: m.x, y: m.y }; }
      }
      if (!face && tgt) face = tgt;
      this.face = face;
      let goal = face ? { x: face.x, y: face.y } : null;
      if (!goal) {
        let bd = Infinity;
        for (const gh of g.recall(t.team, 30)) {
          const d = U.dist(t.x, t.y, gh.x, gh.y);
          if (d < bd) { bd = d; goal = { x: gh.x, y: gh.y }; }
        }
      }
      if (!goal) { const b = g.map.bases[1 - t.team]; goal = { x: b.x, y: b.y }; }
      this.goal = goal;
    }

    act() {
      const g = this.game, t = this.tank, it = this.intent, now = g.time;
      it.fire = false;
      if (now < this.unstickUntil) {
        it.throttle = -0.8;
        it.steer = this.unstickSteer;
        this.aim();
        return;
      }
      this.checkStuck();
      const f = this.face;
      if (f) {
        const d = U.dist(t.x, t.y, f.x, f.y);
        if (d < HOLD_D || (this.target && d < FIGHT_D)) this.orient(FM.atan2(f.y - t.y, f.x - t.x));
        else this.follow(f);
      } else if (this.goal) this.follow(this.goal);
      else { it.throttle = 0; it.steer = 0; }
      this.aim();
    }

    orient(a) {
      const it = this.intent, diff = U.angleDiff(a, this.tank.angle);
      it.throttle = 0;
      it.steer = Math.abs(diff) < 0.03 ? 0 : U.clamp(diff * 3, -1, 1);
    }

    driveTo(x, y) {
      const t = this.tank, it = this.intent;
      const diff = U.angleDiff(FM.atan2(y - t.y, x - t.x), t.angle), ad = Math.abs(diff);
      it.steer = U.clamp(diff * 3, -1, 1);
      it.throttle = ad < 0.4 ? 1 : ad < 0.9 ? 0.3 : 0;
      if (it.throttle > 0.5) this.wantMove = true;
    }

    // Drive along a path on the wide-clearance grid, repathing every 2.5 s or when
    // the goal moves on.
    follow(goal) {
      const g = this.game, t = this.tank, now = g.time;
      if (!this.path || !this.pathGoal || U.dist(this.pathGoal.x, this.pathGoal.y, goal.x, goal.y) > 80 || now >= this.repathAt) {
        this.path = this.findPath(goal.x, goal.y);
        this.pi = 0;
        this.pathGoal = { x: goal.x, y: goal.y };
        this.repathAt = now + 2.5;
      }
      if (!this.path) { this.driveTo(goal.x, goal.y); return; }
      let p = this.path[this.pi];
      while (U.dist(t.x, t.y, p.x, p.y) < 60 && this.pi < this.path.length - 1) p = this.path[++this.pi];
      if (this.pi === this.path.length - 1 && U.dist(t.x, t.y, p.x, p.y) < 40) { this.intent.throttle = 0; this.intent.steer = 0; return; }
      this.driveTo(p.x, p.y);
    }

    // The map's nav grid (and wrecks) widened by one cell, so paths keep the boss's
    // bulk off walls; cells a second cell would close cost more (like Harvest Night's
    // bosses, src/yield/world.js navFor). Rebuilt every 10 s, for wrecks and broken sheds.
    findPath(gx, gy) {
      const g = this.game, map = g.map, n = map.nav, now = g.time;
      if (!this.fat || now >= this.fatAt) {
        const src = new Uint8Array(n.blocked.length);
        for (let k = 0; k < src.length; k++) src[k] = n.blocked[k] || g.navExtra[k] ? 1 : 0;
        const erode = (a) => {
          const out = new Uint8Array(a.length);
          for (let j = 0; j < n.rows; j++) {
            for (let i = 0; i < n.cols; i++) {
              let b = 0;
              for (let dj = -1; dj <= 1 && !b; dj++) {
                for (let di = -1; di <= 1; di++) {
                  const ii = i + di, jj = j + dj;
                  if (ii < 0 || jj < 0 || ii >= n.cols || jj >= n.rows || a[jj * n.cols + ii]) { b = 1; break; }
                }
              }
              out[j * n.cols + i] = b;
            }
          }
          return out;
        };
        this.fat = erode(src);
        const tight = erode(this.fat), cost = new Float32Array(tight.length);
        for (let k = 0; k < cost.length; k++) cost[k] = tight[k] && !this.fat[k] ? 3 : 0;
        this.hazard = { grid: cost, cols: n.cols, cell: n.cell };
        this.fatMap = Object.create(map);
        this.fatMap.nav = { cols: n.cols, rows: n.rows, cell: n.cell, blocked: this.fat };
        this.fatAt = now + 10;
      }
      const t = this.tank;
      return this.fatMap.findPath(t.x, t.y, gx, gy, null, null, this.hazard);
    }

    checkStuck() {
      const g = this.game, t = this.tank, now = g.time;
      if (now - this.stuck.t < 2) return;
      if (this.wantMove && U.dist(t.x, t.y, this.stuck.x, this.stuck.y) < 10) {
        this.unstickUntil = now + 1.3;
        this.unstickSteer = this.rng() < 0.5 ? -0.7 : 0.7;
        this.path = null;
      }
      this.stuck = { x: t.x, y: t.y, t: now };
      this.wantMove = false;
    }

    aim() {
      const g = this.game, t = this.tank, it = this.intent, now = g.time, e = this.target;
      if (t.reloadLeft > 0) this.readySince = now;
      if (!e || !e.alive) {
        const f = this.face;
        if (f) { it.aimX = f.x; it.aimY = f.y; }
        else { it.aimX = t.x + FM.cos(t.angle) * 300; it.aimY = t.y + FM.sin(t.angle) * 300; }
        return;
      }
      const d = U.dist(t.x, t.y, e.x, e.y), flight = d / t.def.shellSpeed;
      const ax = e.x + e.vx * flight + this.aimErr.x, ay = e.y + e.vy * flight + this.aimErr.y;
      it.aimX = ax;
      it.aimY = ay;
      if (t.reloadLeft > 0 || now < 0 || now - this.acquiredAt < this.L.react) return;
      if (Math.abs(U.angleDiff(FM.atan2(ay - t.y, ax - t.x), t.turret)) > 0.03) { this.onTargetAt = now; return; }
      const aimed = t.disp < t.def.disp * 1.8 || d < 250 || now - Math.max(this.readySince, this.onTargetAt) > t.def.aimTime * 1.2;
      if (!aimed) return;
      const r = g.castRay(t.x, t.y, t.turret, d + 60, t);
      if (!r || r.wall || !r.tank.alive || r.tank.team === t.team) return; // never into a wall or an escort
      it.fire = true;
      this.newAimErr();
    }
  }

  // ---- The raid's live state (game.vmode) ------------------------------------------------

  class Raid {
    constructor(g) {
      this.g = g;
      this.rng = U.makeRng(g.seed * 7 + 4049);
      this.level = levelOf(g.difficulty[1]);
      // Team 1 is the boss alone, in place of the five tanks the battle rolled (your
      // team was made first, so its tanks keep ids 0..n-1).
      g.tanks = g.tanks.filter((t) => t.team === 0);
      this.team = g.tanks.slice();
      // Standard rules only (the garage offers no others; Mayhem's abilities know nothing of a boss).
      if (g.rules !== 'standard') { g.rules = 'standard'; g.lowgrav = false; for (const t of this.team) t.ab = null; }
      this.def = bossDef(g.tier, this.level, this.team.length);
      this.rageDef = { ...this.def, reload: Math.round(this.def.reload * RAGE.reload * 100) / 100, speedF: this.def.speedF * RAGE.speed, speedR: this.def.speedR * RAGE.speed, hullTurn: this.def.hullTurn * RAGE.turn };
      this.mgGun = { ...MG, pen: g.tier === 2 ? Math.round(MG.pen * TIER2.pen) : MG.pen };
      this.barrageDmg = g.tier === 2 ? Math.round(BARRAGE.dmg * TIER2.dmg) : BARRAGE.dmg;
      const b0 = g.map.bases[0], b1 = g.map.bases[1];
      const boss = new SS.sim.Tank(g, this.def, 1, 0, { x: b1.x, y: b1.y, angle: FM.atan2(b0.y - b1.y, b0.x - b1.x) }, NAME, false);
      boss.lane = 'centre';
      boss.boss = true;
      g.tanks.push(boss);
      this.boss = boss;
      this.max = this.def.hp;
      // Both squad brains stay (your bots' commander, lanes and orders), minus their
      // capture-the-base endings, which mean nothing here (see tameSquad).
      if (SS.Squad && g.squads) g.squads = [g.squads[0], new SS.Squad(g, 1)];
      if (g.squads) for (const sq of g.squads) this.tameSquad(sq);
      boss.controller = new BossBrain(this, boss);
      g.noCapture = true;
      g.battleTime = RAID.time;
      g.tankReach = RAID.reach;
      const earn = SS.Game.prototype.earnings;
      g.earnings = (t) => this.earnings(earn.call(g, t), t);
      this.phase = 0;
      this.phaseAt = [0, null, null];
      this.escorts = [];
      this.strikes = [];       // barrage circles on the ground: { id, x, y, r, t0, at, dmg }
      this.strikeSeq = 0;
      this.barrageAt = null;
      this.mg = { readyAt: 0, burst: null, shots: 0, lastAt: -99, angle: 0 };
      this.seekAt = 0;
      this.killTime = null;
      this.stats = { salvos: 0, circles: 0, threatened: 0, blastHits: 0, blastDmg: 0, dodges: 0, mgRounds: 0 };
      g.say(null, `The ${NAME} is rolling out. Its front plate stops almost everything: hit its sides and rear.`);
    }

    // The squad brains: your team always presses on (no regroup or stall: there is no
    // draw to play for), and nobody drives off to capture a base or hunt on its own;
    // seek() sends them after the boss instead.
    tameSquad(sq) {
      const posture = sq.team === 0 ? 'push' : 'normal';
      sq.posture = posture;
      sq.assess = function () { this.posture = posture; };
      sq.huntThink = function () {};
      sq.endgameSeek = function () {};
      sq.endgameCapture = function () {};
      sq.fakeCap = function () {};
    }

    update() {
      const g = this.g, b = this.boss;
      if (!b.alive) return;
      this.checkPhase();
      if (this.phase >= 1) this.updateMg();
      if (this.phase >= 2) this.updateBarrage();
      if (g.time >= this.seekAt) { this.seekAt = g.time + 1; this.seek(); }
      this.patchBots();
    }

    // ---- Phases ----

    checkPhase() {
      const f = this.boss.hp / this.max;
      while (this.phase + 1 < PHASES.length && f <= PHASES[this.phase + 1].from) {
        this.phase++;
        this.enterPhase(this.phase);
      }
    }

    enterPhase(p) {
      const g = this.g, b = this.boss;
      this.phaseAt[p] = g.time;
      g.emit('raidPhase', { phase: p, tank: b, x: b.x, y: b.y });
      if (p === 1) {
        this.mg.readyAt = g.time + 1;
        this.spawnEscorts();
        g.say(null, `The ${NAME} is calling escorts! Keep clear of its machine gun.`);
      } else if (p === 2) {
        b.def = this.rageDef;
        this.barrageAt = g.time + BARRAGE.first;
        g.say(null, `The ${NAME} is enraged: artillery incoming. Get out of the red circles!`);
      }
    }

    // Two escorts (RAID.escortClasses) at the enemy level, from the boss's base: each at a free
    // spawn point (none of them within reach of a tank), or beside the base.
    spawnEscorts() {
      const g = this.g, map = g.map, D = SS.data, base = map.bases[1];
      const spots = map.spawns[1].slice(0, 5);
      const taken = new Set(g.tanks.map((t) => t.name));
      for (let i = 0; i < RAID.escorts; i++) {
        const cls = this.rng.pick(RAID.escortClasses);
        const def = this.rng.pick(D.byTier[g.tier === 2 ? 2 : 1][cls]);
        const free = (p) => g.tanks.every((k) => !k.alive || U.dist(k.x, k.y, p.x, p.y) > FM.hypot(k.def.len, k.def.wid) / 2 + 40);
        let sp = null;
        for (let k = 0; k < spots.length && !sp; k++) { const p = spots[(i * 2 + k) % spots.length]; if (free(p)) sp = p; }
        if (!sp) {
          const p = clampMap(map, base.x, base.y + (i ? 170 : -170), 60);
          sp = { ...this.openPoint(p.x, p.y), angle: Math.PI };
        }
        const names = D.BOT_NAMES.filter((nm) => !taken.has(nm));
        const name = names.length ? this.rng.pick(names) : `Escort ${i + 1}`;
        taken.add(name);
        const t = new SS.sim.Tank(g, def, 1, 1 + i, { x: sp.x, y: sp.y, angle: sp.angle != null ? sp.angle : Math.PI }, name, false);
        t.lane = i ? 'south' : 'north';
        t.escort = true;
        g.tanks.push(t);
        if (g.squads) g.squads[1].orders.set(t, { lane: t.lane, homeLane: t.lane, mode: 'auto', goal: null, defend: false, flank: false, byPlayer: false });
        if (SS.BotController) t.controller = new SS.BotController(t, g);
        this.escorts.push(t);
        g.emit('raidEscort', { tank: t, x: t.x, y: t.y });
      }
    }

    // Open ground at or nearest (x, y), inside the map.
    snap(x, y) {
      const q = clampMap(this.g.map, x, y, 40);
      return this.openPoint(q.x, q.y);
    }

    openPoint(x, y) {
      const g = this.g, C = SS.map.CELL;
      const f = g.map.nearestFreeCell(Math.floor(x / C), Math.floor(y / C), g.navExtra);
      return f ? { x: (f[0] + 0.5) * C, y: (f[1] + 0.5) * C } : { x, y };
    }

    // ---- Phase 2: the machine gun ----

    updateMg() {
      const g = this.g, now = g.time, M = this.mg;
      if (!M.burst) {
        if (now < M.readyAt) return;
        const k = this.mgTarget();
        if (!k) { M.readyAt = now + 0.25; return; }
        M.burst = { left: LEVEL[this.level].rounds, next: now, target: k };
      }
      const B = M.burst;
      while (B.left > 0 && now >= B.next - 1e-9) {
        let k = B.target;
        if (!k.alive || U.dist(k.x, k.y, this.boss.x, this.boss.y) > MG.range + 40) { k = this.mgTarget(); B.target = k; }
        if (!k) { B.left = 0; break; }
        this.fireMg(k);
        B.left--;
        B.next += MG.interval;
      }
      if (B.left <= 0) { M.burst = null; M.readyAt = now + MG.every; }
    }

    // The nearest enemy within reach that no building or rock shields (seen or not: it's right there).
    mgTarget() {
      const g = this.g, b = this.boss;
      let best = null, bd = Infinity;
      for (const k of g.tanks) {
        if (!k.alive || k.team === b.team) continue;
        const d = U.dist(b.x, b.y, k.x, k.y);
        if (d > MG.range || d >= bd || g.map.segBlocked(b.x, b.y, k.x, k.y)) continue;
        best = k;
        bd = d;
      }
      return best;
    }

    // One round: a real shell (armour, ricochets and hit numbers as usual), from the hull.
    fireMg(k) {
      const g = this.g, b = this.boss, M = this.mg;
      const flight = U.dist(b.x, b.y, k.x, k.y) / MG.shellSpeed;
      const a = FM.atan2(k.y + k.vy * flight - b.y, k.x + k.vx * flight - b.x) + this.rng.gauss() * MG.spread;
      g.shells.push({ x: b.x, y: b.y, dx: FM.cos(a), dy: FM.sin(a), speed: MG.shellSpeed, owner: b, gun: this.mgGun, travelled: 0, z: b.z });
      b.stats.shots++;
      for (let team = 0; team < g.numTeams; team++) if (team !== b.team && b.spottedUntil[team] >= g.time) b.firedSeen[team] = g.time;
      M.shots++;
      M.lastAt = g.time;
      M.angle = a;
      this.stats.mgRounds++;
    }

    // ---- Phase 3: the barrage ----

    updateBarrage() {
      const g = this.g, now = g.time;
      if (this.barrageAt !== null && now >= this.barrageAt) this.barrageAt = now + (this.callBarrage() ? BARRAGE.every : 1);
      if (!this.strikes.length) return;
      const due = this.strikes.filter((s) => s.at <= now + 1e-9);
      if (!due.length) return;
      this.strikes = this.strikes.filter((s) => s.at > now + 1e-9);
      for (const s of due) this.blast(s);
    }

    // A salvo: one circle on each enemy its team can see (then those it saw in the last
    // 8 s), nearest first, up to the level's count; spare shells box in the first ones.
    // False if there was nothing to aim at.
    callBarrage() {
      const g = this.g, b = this.boss, B = BARRAGE, map = g.map, n = LEVEL[this.level].circles;
      const marks = [];
      for (const e of g.enemiesSeenBy(b.team)) marks.push({ x: e.x + e.vx * B.lead, y: e.y + e.vy * B.lead, d: U.dist(b.x, b.y, e.x, e.y) });
      for (const gh of g.recall(b.team, 8)) marks.push({ x: gh.x, y: gh.y, d: U.dist(b.x, b.y, gh.x, gh.y) });
      if (!marks.length) return false;
      marks.sort((p, q) => p.d - q.d);
      const out = [];
      const jit = (x, y, j) => { const a = this.rng() * TAU, r = this.rng() * j; return { x: x + FM.cos(a) * r, y: y + FM.sin(a) * r }; };
      for (const m of marks) { if (out.length >= n) break; out.push(jit(m.x, m.y, B.jitter)); }
      for (let i = 0; out.length < n; i++) {
        const m = marks[i % marks.length], a = this.rng() * TAU;
        out.push(jit(m.x + FM.cos(a) * B.r * 1.6, m.y + FM.sin(a) * B.r * 1.6, 20));
      }
      for (const p of out) {
        const q = clampMap(map, p.x, p.y, 30);
        this.strikes.push({ id: ++this.strikeSeq, x: q.x, y: q.y, r: B.r, t0: g.time, at: g.time + B.warn, dmg: this.barrageDmg });
        // Who was under it when it appeared (for the dodge count).
        for (const t of g.tanks) if (t.alive && t.team !== b.team && U.dist(q.x, q.y, t.x, t.y) - Math.min(t.def.len, t.def.wid) / 2 <= B.r) this.stats.threatened++;
      }
      this.stats.salvos++;
      this.stats.circles += out.length;
      g.emit('raidBarrage', { n: out.length, tank: b, x: b.x, y: b.y });
      return true;
    }

    // One shell lands: every tank of yours whose hull reaches into the circle takes
    // blast damage (Harvest Night's rule: full at the centre, 30% at the rim, less half
    // the armour facing it). The boss is credited, so hit numbers and kills show as usual.
    blast(s) {
      const g = this.g, b = this.boss, B = BARRAGE;
      g.emit('yblast', { x: s.x, y: s.y, r: s.r, power: s.dmg });
      for (const t of g.tanks) {
        if (!t.alive || t.team === b.team) continue;
        const d = Math.max(0, U.dist(s.x, s.y, t.x, t.y) - Math.min(t.def.len, t.def.wid) / 2);
        if (d > s.r) continue;
        const face = faceToward(t, s.x, s.y);
        const dmg = Math.round(Math.max(0, s.dmg * (1 - (1 - B.edge) * (d / s.r)) - B.armour * t.def.armour[face]));
        this.stats.blastHits++;
        if (dmg <= 0) continue;
        t.lastHitAt = g.time;
        t.lastHitBy = b;
        const a = FM.atan2(s.y - t.y, s.x - t.x);
        g.emit('hit', { shooter: b, target: t, x: t.x + FM.cos(a) * t.def.wid * 0.5, y: t.y + FM.sin(a) * t.def.wid * 0.5, res: { outcome: 'pen', damage: dmg, module: null, face }, blast: true });
        this.stats.blastDmg += Math.min(dmg, t.hp);
        g.applyDamage(t, dmg, b);
      }
    }

    inStrike(x, y, margin) {
      return this.strikes.some((s) => U.dist(x, y, s.x, s.y) < s.r + margin);
    }

    // ---- Your bots' raid sense (and the escorts' guard duty) ----

    // Once a second. Your bots: unless you've given one orders (or it's defending), it
    // heads for a point round the boss's sides and rear (where the team last knew it to
    // be), and once it can see the boss within 650 px it fights the usual way. Escorts
    // keep within 420 px of the boss.
    seek() {
      const g = this.g, b = this.boss, sq0 = g.squads && g.squads[0], sq1 = g.squads && g.squads[1];
      this.hear();
      if (sq0) {
        const seen = b.spottedUntil[0] >= g.time, m = g.memory[0].get(b.id), base = g.map.bases[1];
        const known = seen ? { x: b.x, y: b.y, angle: b.angle } : m ? { x: m.x, y: m.y, angle: null } : { x: base.x, y: base.y, angle: null };
        this.team.forEach((t, i) => {
          const o = sq0.orders.get(t);
          if (!t.alive || !o) return;
          const own = !!(o.goal && o.goal.raid);
          const bot = SS.BotController && t.controller instanceof SS.BotController;
          if (!bot || o.byPlayer || o.mode !== 'auto' || o.defend || (o.goal && !own)) { if (own) o.goal = null; return; }
          const d = U.dist(t.x, t.y, known.x, known.y);
          if (seen && d < 650) { if (own) o.goal = null; return; }
          let p = { x: known.x, y: known.y };
          if (known.angle !== null) {
            const a = known.angle + APPROACH[i % APPROACH.length] * DEG, r = APPROACH_D[t.def.cls] || 450;
            p = { x: known.x + FM.cos(a) * r, y: known.y + FM.sin(a) * r };
          }
          p = this.snap(p.x, p.y);
          if (!own || U.dist(o.goal.x, o.goal.y, p.x, p.y) > 120) o.goal = { x: p.x, y: p.y, raid: true };
        });
      }
      if (sq1) {
        this.escorts.forEach((t, i) => {
          const o = sq1.orders.get(t);
          if (!t.alive || !o) return;
          if (U.dist(t.x, t.y, b.x, b.y) > 420) {
            const a = b.angle + (i ? -1 : 1) * 70 * DEG;
            const p = this.snap(b.x + FM.cos(a) * 180, b.y + FM.sin(a) * 180);
            o.goal = { x: p.x, y: p.y, raid: true };
          } else if (o.goal && o.goal.raid) o.goal = null;
        });
      }
    }

    // The Brontide is loud. A team that hasn't seen it for RAID.hear seconds hears roughly
    // where it is (a rough sighting in the team's memory: your bots head there, and the map
    // marks it), and the boss, seeing nobody and with nothing newer to go on, hears the
    // nearest of your tanks. Without this, in a town the two sides could drive past each
    // other and sit in each other's bases until time ran out.
    hear() {
      const g = this.g, b = this.boss, now = g.time;
      if (b.spottedUntil[0] < now) {
        const m = g.memory[0].get(b.id);
        if (!m || now - m.t >= RAID.hear) g.remember(0, b, true);
      }
      if (g.enemiesSeenBy(b.team).length) return;
      if (g.recall(b.team, 30).some((gh) => gh.age < RAID.hear)) return;
      let near = null, bd = Infinity;
      for (const t of this.team) {
        const d = t.alive ? U.dist(t.x, t.y, b.x, b.y) : Infinity;
        if (d < bd) { bd = d; near = t; }
      }
      if (near) g.remember(b.team, near, true);
    }

    // Every bot on your team (yours from the start, a bot taking over your tank, a bot in
    // your seat in tests) gets the raid sense once: before it thinks, it steps out of a
    // barrage circle it notices; after, it tries to get off the boss's front.
    patchBots() {
      for (const t of this.team) {
        const c = t.controller;
        if (!t.alive || !c || c.raid || !(SS.BotController && c instanceof SS.BotController)) continue;
        c.raid = { flankAt: -99, noticed: new Map() };
        const think = c.think, raid = this;
        c.think = function () {
          if (raid.dodge(this)) return;
          think.call(this);
          raid.afterThink(this);
        };
      }
    }

    // In a barrage circle (its hull, with a margin) and noticed it: drive to the nearest
    // ground clear of every circle, along the hull where it can (no time lost turning),
    // still shooting on the way. True if dodging (the bot's own think is skipped).
    dodge(c) {
      if (!this.strikes.length || !this.boss.alive) return false;
      const g = this.g, t = c.tank, margin = Math.min(t.def.len, t.def.wid) / 2 + 18;
      const live = this.strikes.filter((s) => U.dist(t.x, t.y, s.x, s.y) < s.r + margin);
      if (!live.length) return false;
      const p = DODGE[g.difficulty[t.team]] != null ? DODGE[g.difficulty[t.team]] : 0.75;
      let noticed = false;
      for (const s of live) {
        if (!c.raid.noticed.has(s.id)) c.raid.noticed.set(s.id, this.rng() < p);
        if (c.raid.noticed.get(s.id)) noticed = true;
      }
      if (!noticed) return false;
      c.pickTarget(c.order && c.order.focus);
      if (c.state === 'move' && c.spotPurpose === 'escape' && c.spot && !this.inStrike(c.spot.x, c.spot.y, margin + 50)) return true;
      let best = null, bs = -Infinity;
      for (const r of [90, 140, 200, 270, 350]) {
        for (let k = 0; k < 16; k++) {
          const a = (k * TAU) / 16, x = t.x + FM.cos(a) * r, y = t.y + FM.sin(a) * r;
          if (!g.map.walkable(x, y, g.navExtra) || this.inStrike(x, y, margin + 50)) continue; // well clear: bots slow down as they arrive
          // Straight ahead is quickest (reversing is about half speed); no turning either way.
          const ahead = FM.cos(a - t.angle);
          let s = -r + (ahead > 0 ? 90 * ahead : -40 * ahead);
          if (!g.map.lineWalkable(t.x, t.y, x, y, g.navExtra)) s -= 80;
          if (s > bs) { bs = s; best = { x, y }; }
        }
      }
      if (!best) return false;
      c.spot = best;
      c.spotArrive = 24;
      c.spotPurpose = 'escape';
      c.spotTarget = c.target;
      c.path = null;
      c.pg = null;
      c.setState('move', 1);
      this.stats.dodges++;
      return true;
    }

    // Fighting the boss with its front towards us: every so often (by level), move to a
    // spot off its front: the bots' own flank scoring if a spot close by will do, else
    // (in a town, say) the far side of its nearer flank, round the block if need be (a
    // move gives up after 7 s; the next try carries on). Not on Hold or Follow me.
    afterThink(c) {
      const g = this.g, t = c.tank, b = this.boss, now = g.time;
      if (c.state !== 'fight' || c.target !== b || !b.alive) return;
      if (c.order && (c.order.stance === 'hold' || c.order.leader)) return;
      const cd = FLANK_CD[g.difficulty[t.team]] || 10;
      if (now - c.raid.flankAt < cd || now - c.lastReposition < 2) return;
      const rel = U.angleDiff(FM.atan2(t.y - b.y, t.x - b.x), b.angle);
      if (Math.abs(rel) > 55 * DEG) return;
      c.raid.flankAt = now;
      if (c.reposition('flank', b)) return;
      const a = b.angle + (rel < 0 ? -1 : 1) * 110 * DEG, r = APPROACH_D[t.def.cls] || 450;
      const p = this.snap(b.x + FM.cos(a) * r, b.y + FM.sin(a) * r);
      if (U.dist(p.x, p.y, t.x, t.y) < 120) return;
      c.spot = p;
      c.spotArrive = 50;
      c.spotPurpose = 'flank';
      c.spotTarget = b;
      c.path = null;
      c.pg = null;
      c.lastReposition = now;
      c.setState('move', 2);
    }

    // ---- Ending ----

    onKill(victim) {
      if (victim !== this.boss) return;
      this.killTime = this.g.time;
      this.strikes = [];
      this.g.say(null, `The ${NAME} is down!`);
    }

    // The boss destroyed: your win (reason 'destroyed', as when every enemy is gone).
    // Your team destroyed, or time up: a loss.
    checkEnd() {
      const g = this.g, time = Math.min(g.time, g.battleTime);
      if (!this.boss.alive) return { winner: 0, reason: 'destroyed', time };
      if (!this.team.some((t) => t.alive)) return { winner: 1, reason: 'destroyed', time };
      if (g.time >= g.battleTime) return { winner: 1, reason: 'time', time };
      return null;
    }

    // Credits: the boss has the hit points of ten tanks, so damage to it pays 40% (the
    // same damage to an ordinary tank pays in full).
    earnings(e, t) {
      const b = this.boss, log = t.team === 0 ? b.dmgLog.get(t.id) : null;
      if (!log || !log.dmg) return e;
      const won = this.g.result && this.g.result.winner === t.team;
      const items = e.items.filter((x) => !x.label.startsWith('Victory bonus')).map((x) => (x.label === 'Damage dealt' ? { ...x, value: Math.round(x.value - log.dmg * 0.6) } : x)).filter((x) => x.value > 0);
      const sub = items.reduce((a, x) => a + x.value, 0);
      const bonus = won ? Math.round(sub * (SS.sim.EARN.winMult - 1)) : 0;
      if (bonus) items.push({ label: 'Victory bonus (+50%)', value: bonus });
      return { items, total: sub + bonus };
    }

    // How it went, as plain data (saved results keep it: ui.js snapshotOf): the level, the
    // boss's hit points (full and left), when it died, the phase, and the damage it took
    // from each of your tanks (by id) and in all.
    report() {
      const b = this.boss, by = {};
      let total = 0;
      for (const t of this.team) {
        const e = b.dmgLog.get(t.id), v = e ? e.dmg : 0;
        by[t.id] = v;
        total += v;
      }
      return { level: this.level, max: this.max, left: b.hp, frac: b.hp / this.max, killTime: this.killTime, phase: this.phase, total, by };
    }
  }

  // ---- Drawing (render.js calls these; R is the renderer) ----------------------------------

  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const PHASE_COL = ['#f2c66a', '#ff9a4a', '#ff5a3c'];
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // The art packs draw tanks by id: the boss borrows the biggest hull and a thick gun.
  function registerArt() {
    const A = SS.art;
    if (!A || !A.KENNEY_TANKS) return;
    const look = { body: 'huge', barrel: 's4', thick: 1.7 };
    if (!A.KENNEY_TANKS[BOSS.id]) A.KENNEY_TANKS[BOSS.id] = look;
    const gp = A.packs && A.packs.gemini;
    if (gp && gp.ready && gp.tanks && !gp.tanks[BOSS.id]) gp.tanks[BOSS.id] = look;
  }

  // Per renderer: what it has already played a sound for.
  function cues(R, g) {
    if (!R.raidCues || R.raidCues.game !== g) R.raidCues = { game: g, strikeSeq: 0, mgShots: 0, mgAt: -99, phase: 0 };
    return R.raidCues;
  }

  function drawWorld(ctx, R, g) {
    const vm = g.vmode;
    if (!vm || !vm.boss) return;
    registerArt();
    const b = vm.boss, now = g.time, C = cues(R, g);
    // Barrage circles: every one shows (the warning is the point), filling in as it
    // closes, the ring brighter and the inner circle shrinking to the moment it lands.
    for (const s of vm.strikes) {
      const k = U.clamp((now - s.t0) / Math.max(0.05, s.at - s.t0), 0, 1);
      const pulse = 0.5 + 0.5 * FM.sin(R.now * (8 + k * 14));
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = `rgba(255,70,40,${(0.1 + 0.2 * k).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255,${Math.round(90 + 90 * pulse)},60,0.95)`;
      ctx.lineWidth = 2.5 + pulse * 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,230,200,0.9)';
      ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(3, s.r * (1 - k)), 0, TAU); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x - 14, s.y); ctx.lineTo(s.x + 14, s.y);
      ctx.moveTo(s.x, s.y - 14); ctx.lineTo(s.x, s.y + 14);
      ctx.stroke();
      ctx.restore();
    }
    if (vm.strikeSeq > C.strikeSeq) {
      const s = vm.strikes[vm.strikes.length - 1];
      if (s) R.sound('ybeep', s.x, s.y, 0.9);
      C.strikeSeq = vm.strikeSeq;
    }
    if (vm.phase > C.phase) { C.phase = vm.phase; R.sound('ysiren', R.cam.x, R.cam.y, 0.8); }
    if (!b.alive) return;
    if (!R.visible(b)) {
      // Out of sight: where your team last saw or heard it (see Raid.hear), fading over 12 s.
      const m = g.memory[0].get(b.id), age = m ? now - m.t : 99;
      if (age < 12 && (typeof R.seenBy !== 'function' || R.seenBy() === 0)) {
        ctx.save();
        ctx.globalAlpha = 0.75 * (1 - age / 12);
        ctx.strokeStyle = PHASE_COL[vm.phase];
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 8]);
        ctx.beginPath(); ctx.arc(m.x, m.y, 70, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = PHASE_COL[vm.phase];
        ctx.font = `800 14px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${NAME}?`, m.x, m.y);
        ctx.restore();
      }
      return;
    }
    // The boss: a glow round its hull in its phase's colour, brighter when enraged.
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    const glow = vm.phase === 2 ? 0.55 + 0.35 * FM.sin(R.now * 7) : 0.45;
    ctx.strokeStyle = PHASE_COL[vm.phase];
    ctx.globalAlpha = glow;
    ctx.lineWidth = 3;
    roundRect(ctx, -b.def.len / 2 - 6, -b.def.wid / 2 - 6, b.def.len + 12, b.def.wid + 12, 10);
    ctx.stroke();
    ctx.restore();
    // Machine-gun flashes, at the front of the hull on the side it fires to.
    const M = vm.mg;
    if (now - M.lastAt < 0.07) {
      const fx = b.x + FM.cos(M.angle) * b.def.wid * 0.6, fy = b.y + FM.sin(M.angle) * b.def.wid * 0.6;
      ctx.save();
      ctx.fillStyle = 'rgba(255,225,150,0.9)';
      ctx.beginPath(); ctx.arc(fx, fy, 5, 0, TAU); ctx.fill();
      ctx.restore();
    }
    if (M.shots > C.mgShots) {
      if (R.now - C.mgAt > 0.08) { R.sound('mg', b.x, b.y, 0.55); C.mgAt = R.now; }
      C.mgShots = M.shots;
    }
  }

  // The boss bar under the top bar: its name, the phase, its health with the phase
  // marks, and a warning line while a barrage is in the air.
  function drawHud(ctx, R, g, cx) {
    const vm = g.vmode;
    if (!vm || !vm.boss) return;
    const b = vm.boss, W = 400, y = 62, frac = U.clamp(b.hp / vm.max, 0, 1), ph = PHASES[vm.phase];
    ctx.save();
    ctx.fillStyle = 'rgba(12,16,14,0.72)';
    roundRect(ctx, cx - W / 2 - 10, y, W + 20, 44, 8);
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.font = `800 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffcf9a';
    ctx.fillText(NAME.toUpperCase(), cx - W / 2, y + 11);
    ctx.textAlign = 'right';
    ctx.font = `700 11px ${FONT}`;
    ctx.fillStyle = b.alive ? PHASE_COL[vm.phase] : '#9fe39a';
    ctx.fillText(b.alive ? `Phase ${vm.phase + 1}: ${ph.name}` : 'Destroyed', cx + W / 2, y + 11);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(cx - W / 2, y + 22, W, 13);
    ctx.fillStyle = vm.phase === 2 ? '#e2452a' : '#d8602e';
    ctx.fillRect(cx - W / 2, y + 22, W * frac, 13);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (const p of PHASES.slice(1)) {
      const x = cx - W / 2 + W * p.from;
      ctx.beginPath(); ctx.moveTo(x, y + 19); ctx.lineTo(x, y + 38); ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = `700 10px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.max(0, Math.round(b.hp)).toLocaleString()} / ${vm.max.toLocaleString()}`, cx, y + 29);
    if (b.alive && vm.strikes.length) {
      ctx.font = `800 12px ${FONT}`;
      ctx.fillStyle = `rgba(255,110,80,${(0.65 + 0.35 * FM.sin(R.now * 10)).toFixed(3)})`;
      ctx.fillText('ARTILLERY: GET OUT OF THE RED CIRCLES', cx, y + 54);
    } else if (b.alive && vm.phaseAt[vm.phase] !== null && vm.phase > 0 && g.time - vm.phaseAt[vm.phase] < 5) {
      ctx.font = `800 12px ${FONT}`;
      ctx.fillStyle = PHASE_COL[vm.phase];
      ctx.fillText(`${NAME}: ${ph.note}`, cx, y + 54);
    }
    ctx.restore();
  }

  // ---- Screens (ui.js calls these) ----------------------------------------------------

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const label = (v) => ((SS.DIFFICULTY && SS.DIFFICULTY[v]) || { label: v }).label;
  const BEST_KEY = 'sidescrape.raid';
  function readBest() {
    try { const v = JSON.parse(localStorage.getItem(BEST_KEY)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function writeBest(v) {
    try { localStorage.setItem(BEST_KEY, JSON.stringify(v)); } catch (e) { /* storage blocked: no bests */ }
  }
  const el = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

  function hint(ui, r) {
    const sel = SS.data.tankById[ui && ui.store ? ui.store.selected : null];
    const def = bossDef(sel ? sel.tier : 1, r.enemy, 5);
    const win = BOT_WIN[levelOf(r.enemy)];
    return esc(`Boss Raid: you and four ${label(r.ally)} bots against the ${NAME} at ${label(r.enemy)}: ${def.hp.toLocaleString()} hit points, ${Math.round(RAID.time / 60)} minutes.`) +
      (win != null ? ` With a bot in your seat and Normal teammates, your side wins about <b>${win}%</b>${def.tier === 2 ? ' at tier I (a little less at tier II)' : ''}.` : '');
  }

  function summary(game) {
    const vm = game.vmode;
    if (!vm || !vm.boss) return '';
    const d = vm.def, a = d.armour;
    return `<br><b>Boss Raid</b>: the ${NAME}, ${vm.max.toLocaleString()} hit points (${esc(label(vm.level))}). ` +
      `Front ${a.front} mm, sides ${a.side} mm, rear ${a.rear} mm: flank it. It turns to face whoever hurt it last.` +
      `<br>Below 66%: ${esc(PHASES[1].note)}. Below 33%: ${esc(PHASES[2].note)}. Get out of the red circles before they land.`;
  }

  // After the results screen is filled (ui.js). `game` is the live battle, or (results
  // opened from the replay list, `view` set) a snapshot of it: no vmode then, but the
  // report saved with it (ui.js snapshotOf keeps vmode.report() as vreport). An older
  // snapshot without one still gets the title and the time to kill. Bests are recorded
  // only for a battle just played.
  function results(game, ui, view) {
    const vm = game.vmode, me = game.player, r = game.result;
    if (!me || !r) return;
    let rp = vm && vm.report ? vm.report() : game.vreport || null;
    if (!rp) {
      const b = (game.tanks || []).find((k) => k.team === 1 && k.def && k.def.id === BOSS.id);
      if (!b) return;
      rp = { level: game.difficulty && game.difficulty[1], max: null, left: b.hp, frac: null, killTime: b.alive ? null : b.deathTime, total: 0, by: null };
    }
    const won = r.winner === me.team, lv = levelOf(rp.level);
    const t = el('res-title'), why = el('res-reason'), tiles = el('res-tiles');
    if (t) { t.textContent = won ? 'VICTORY' : 'DEFEAT'; t.className = 'res-title res-' + (won ? 'win' : 'loss'); }
    const kill = rp.killTime != null ? rp.killTime : won ? r.time : null;
    const pct = rp.frac != null ? ` (${Math.round(rp.frac * 100)}%)` : '';
    let line;
    if (won) line = `The ${NAME} is destroyed. Time to kill: ${fmtTime(kill)}.`;
    else if (r.reason === 'time') line = `Time ran out. The ${NAME} survived with ${Math.round(rp.left).toLocaleString()} hit points${pct}.`;
    else line = `Your team was destroyed. The ${NAME} had ${Math.round(rp.left).toLocaleString()} hit points left${pct}.`;
    const best = readBest(), prev = best[lv];
    let rec = '';
    if (won && !view && (prev == null || kill < prev)) {
      best[lv] = Math.round(kill * 10) / 10;
      writeBest(best);
      rec = prev == null ? ' Your first win at this level.' : ` A new best (was ${fmtTime(prev)}).`;
    } else if (prev != null) rec = ` Your best at this level: ${fmtTime(prev)}.`;
    if (why) why.textContent = `${line}${rec} ${label(game.difficulty[0])} teammates, ${label(lv)} boss.`;
    const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
    const add = [tile(won ? fmtTime(kill) : 'Not killed', 'Time to kill')];
    if (rp.by) {
      const mine = rp.by[me.id] || 0, share = rp.total ? Math.round((mine / rp.total) * 100) : 0;
      add.push(tile(mine.toLocaleString(), `Your damage to the ${NAME}`), tile(`${share}%`, "Your share of the team's damage to it"));
    }
    if (tiles) tiles.innerHTML = add.join('') + tiles.innerHTML;
  }

  function refreshGarage() {
    // Boss Raid always plays standard rules (no Mayhem or low gravity).
    for (const id of ['opt-rules-wrap', 'opt-jump-wrap']) { const e = el(id); if (e) e.classList.add('hidden'); }
  }

  SS.modes = SS.modes || {};
  SS.modes.raid = {
    id: 'raid', label: 'Boss Raid', base: 'team',
    blurb: `Your team of five against the ${NAME}, a giant tank with three phases. Six minutes to bring it down.`,
    battleOptions(settings, opts) {
      opts.mode = 'team';
      opts.variant = 'raid';
      opts.teamSize = 5;
      delete opts.rules;
      delete opts.jumpTime;
    },
    setup(game) { return game.mode === 'team' ? new Raid(game) : null; },
    drawWorld, drawHud, hint, summary, results, refreshGarage,
    // The boss bar takes the top bar's next 64 px, so the team-plan line goes below it (render.js).
    hudSpace(g) { return g.vmode && g.vmode.boss ? 64 : 0; },
    // For tests and tools.
    BOSS, LEVEL, PHASES, RAGE, MG, BARRAGE, RAID, DODGE, FLANK_CD, BOT_WIN, bossDef, Raid, BossBrain,
  };
})();
