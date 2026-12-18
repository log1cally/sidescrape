// Squad brain: one per team. Every 2 seconds it reads the battle (numbers,
// health, where enemies were seen, captures, time left) and gives each bot an
// order: a lane, a stance, defend the base, a focus target, a buddy to stay with.
// On the player's team the player can override any of it (commander controls).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;

  // Difficulty profiles. Enemy bots use the chosen level; your teammates use Normal.
  const DIFFICULTY = {
    easy: {
      label: 'Easy', aimBase: 15, aimPerPx: 0.065, reaction: [0.7, 1.2], angleErr: 16, forgetAngle: 0.35,
      peek: false, retreat: false, exposure: false, flank: false, focus: 0, squad: false, quietSelf: 30, holdTime: [40, 60], allinTime: 150,
      memory: 5, blindFire: false, preaim: false, unseen: 'slow', reloadAware: false, scoot: false, circle: false,
      sneaky: false, scout: false, sidescrape: false, weakspot: false, crossfire: 0, ramFinish: false, danger: false,
      mistakes: 0.35, hunt: false,
      fireFit: 0,   // fires only once its aim circle has shrunk (fireFit: see aimAndFire in bot.js)
    },
    normal: {
      label: 'Normal', aimBase: 9, aimPerPx: 0.04, reaction: [0.3, 0.7], angleErr: 7, forgetAngle: 0.05,
      peek: 'steady', retreat: true, exposure: true, flank: false, focus: 0.5, squad: true, quietSelf: 22, holdTime: [40, 60],
      memory: 15, blindFire: 'fired', preaim: false, unseen: 'angle', reloadAware: 'wait', scoot: true, circle: false,
      sneaky: false, scout: true, sidescrape: true, weakspot: false, crossfire: 0.5, ramFinish: false, danger: true,
      mistakes: 0.15, hunt: 'direct', huntSearch: 12,
      fireFit: 0.75,
    },
    hard: {
      label: 'Hard', aimBase: 6, aimPerPx: 0.028, reaction: [0.15, 0.4], angleErr: 3, forgetAngle: 0,
      peek: 'random', retreat: true, exposure: true, flank: true, focus: 1, squad: true, quietSelf: 18, holdTime: [35, 55],
      memory: 25, blindFire: 'yes', preaim: true, unseen: 'hide', reloadAware: 'bait', scoot: 'quick', circle: true,
      sneaky: true, scout: true, sidescrape: true, weakspot: true, crossfire: 1, ramFinish: true, danger: true,
      mistakes: 0.05, hunt: 'pincer', huntSearch: 15,
      fireFit: 1,
    },
    // Insane: everything Hard does, sharper, plus behaviours only it uses. It never
    // cheats: same vision, and it only knows your reload by watching you fire.
    insane: {
      label: 'Insane', aimBase: 3.5, aimPerPx: 0.016, reaction: [0.08, 0.2], angleErr: 2, forgetAngle: 0,
      peek: 'random', retreat: true, exposure: true, flank: true, focus: 1, squad: true, quietSelf: 15, holdTime: [30, 45],
      memory: 30, blindFire: 'yes', preaim: true, unseen: 'hide', reloadAware: 'bait', scoot: 'quick', circle: true,
      sneaky: true, scout: true, sidescrape: true, weakspot: true, crossfire: 1, ramFinish: true, danger: true,
      mistakes: 0, hunt: 'predict', huntSearch: 18, fireFit: 1.25,
      insane: { habits: true, doublePeek: true, stagger: true, rotations: true, tradeHP: true, wiggle: true, fakeCaps: true, predictive: true },
    },
    // Impossible: Insane's hands exactly (aim error, reactions, angling precision,
    // dodging), so it can only win on decisions. `fair` closes every way an
    // inherited behaviour could read a hidden enemy (see "Impossible" in the
    // README); `imp` holds the behaviours and values found by self-play.
    impossible: {
      label: 'Impossible', aimBase: 3.5, aimPerPx: 0.016, reaction: [0.08, 0.2], angleErr: 2, forgetAngle: 0,
      peek: 'random', retreat: true, exposure: true, flank: true, focus: 1, squad: true, quietSelf: 15, holdTime: [30, 45],
      // circle: false: Impossible doesn't circle slow targets (that alone was worth +0.8 points).
      memory: 30, blindFire: 'yes', preaim: true, unseen: 'hide', reloadAware: 'bait', scoot: 'quick', circle: false,
      sneaky: true, scout: true, sidescrape: true, weakspot: true, crossfire: 1, ramFinish: true, danger: true,
      mistakes: 0, hunt: 'predict', huntSearch: 18, fireFit: 1.25,
      insane: { habits: true, doublePeek: true, stagger: true, rotations: true, tradeHP: true, wiggle: true, fakeCaps: true, predictive: true },
      fair: true,
      imp: null, // IMPOSSIBLE, below
    },
  };


  // ---- Impossible: behaviours and values found by self-play ---------------------
  // `cls` per class (light, medium, heavy, td), `all` for anything every class
  // shares, `tank` per special tank (applied last), `team` for the squad brain.
  // A value of 0 / false / unset switches a behaviour off. Trained with
  // tools/train_impossible.js (see "Impossible" in the README): five rounds of
  // behaviour screens, then coordinate search over 25 per-class and per-tank values
  // (retreat health, cohesion, patience, range, hull angle, cover, map flank), in
  // which no change beat these values reliably on fresh battles, so every class
  // keeps the same ones. tools/impossible_final.json holds them in the trainer's form.
  const IMPOSSIBLE = {
    all: { noTraits: true },  // no random personality: every tank plays its class's values
    cls: {
      // scootAll: after a shot with a reload of this many seconds or more, while
      //   spotted, move to the best hidden spot within ~220 px (shoot, then take
      //   cover). Light tanks (2-3 s reloads) already scoot when sneaky, like Insane's.
      // retreatHP: back off only below this share of health (Insane: 20-45% by personality).
      // cohesion: hold at the next route point while more than this many px ahead of
      //   the team's middle tank (light tanks aren't counted when finding the middle).
      light: { scootAll: 3, retreatHP: 0.15, cohesion: 200 },
      medium: { scootAll: 3, retreatHP: 0.15, cohesion: 200 },
      heavy: { scootAll: 3, retreatHP: 0.15, cohesion: 200 },
      td: { scootAll: 3, retreatHP: 0.15, cohesion: 200 },
    },
    tank: {},
    // plan 'mass-flank': the whole team goes down one flank lane together (a coin toss
    // which), tank destroyers following the front tank; Insane's lane rotations,
    // base defence and hunting carry on from there.
    // flank_otterbrook: on Otterbrook Fords always the south flank (found by the 21 Nov
    // 2026 retrain after the AI distances were rescaled; the other maps stay a coin toss).
    team: { plan: 'mass-flank', flank_otterbrook: 'south' },
  };
  DIFFICULTY.impossible.imp = IMPOSSIBLE;
  // One bot's values: everyone's, then its class's, then its own tank's.
  function impParams(imp, def) {
    return Object.assign({}, imp.all, imp.cls[def.cls] || {}, (imp.tank && imp.tank[def.id]) || {});
  }

  // The side ahead goes all-in on the enemy base this long before time runs out
  // (a time-out is a draw): long enough to drive there and capture with two or three tanks.
  const ALLIN_TIME = 105;

  const LANES = ['north', 'centre', 'south'];
  const LANE_LABEL = { north: 'left', centre: 'centre', south: 'right' };
  const STANCE_LABEL = { auto: 'Auto', push: 'Push', hold: 'Hold', fallback: 'Fall back', follow: 'Follow me' };
  // Formation slots behind a leader: (behind, sideways) in px, a wedge.
  const WEDGE = [[-95, -75], [-95, 75], [-185, -150], [-185, 150]];

  class Squad {
    constructor(game, team) {
      this.game = game;
      this.team = team;
      this.diffName = game.difficulty[team];
      this.diff = DIFFICULTY[this.diffName] || DIFFICULTY.normal;
      this.rng = U.makeRng(game.seed * 13 + team * 7919 + 5);
      this.human = !!(game.player && game.player.team === team);
      this.stance = 'auto';            // player's team-wide order ('auto' = let the squad brain decide)
      this.posture = 'normal';         // squad brain's reading: normal, push, regroup, stall, allin
      this.focus = null;
      this.focusUntil = -99;
      this.focusByPlayer = false;
      this.nextUpdate = 0;
      this.seen = new Map();           // enemy id -> { x, y, t, lane }
      this.laneLastSeen = { north: -99, centre: -99, south: -99 };
      this.lastFlankOrder = -99;
      this.pings = [];                 // { kind: 'move'|'attack', x, y, target, until }
      this.orders = new Map();
      this.hunt = null;                // the current search for a hidden enemy (see huntThink)
      this.huntGaveUp = null;          // { id, t }: don't hunt that tank again on the same old sighting
      this.huntStats = { started: 0, found: 0, killed: 0, gaveUp: 0 };
      this.assignInitial();
    }

    members() {
      return this.game.tanks.filter((t) => t.team === this.team);
    }

    bots(alive = true) {
      return this.game.tanks.filter((t) => t.team === this.team && !t.isPlayer && (!alive || t.alive));
    }

    // Opening plan for any team size or mix: heavies take the centre, the first
    // medium pairs with the first heavy, light tanks scout a side lane, and tank
    // destroyers set up behind a light tank (their spotter) when there is one.
    assignInitial() {
      const m = this.members().sort((a, b) => a.slot - b.slot);
      const load = { north: 0, centre: 0, south: 0 };
      const pickLane = (prefer) => {
        let best = null, bestScore = Infinity;
        for (const l of LANES) {
          const score = load[l] + (prefer && !prefer.includes(l) ? 0.5 : 0) + this.rng() * 0.3;
          if (score < bestScore) { bestScore = score; best = l; }
        }
        return best;
      };
      const set = (t, lane, leader) => {
        load[lane]++;
        t.lane = lane;
        t.buddyLeader = leader || null;
        this.orders.set(t, { lane, homeLane: lane, mode: 'auto', goal: null, defend: false, flank: false, byPlayer: false });
      };
      const of = (cls) => m.filter((t) => t.def.cls === cls);
      const heavies = of('heavy'), mediums = of('medium'), lights = of('light'), tds = of('td');
      heavies.forEach((h, i) => {
        const lane = i === 0 ? (this.rng() < 0.6 ? 'centre' : this.rng.pick(['north', 'south'])) : pickLane();
        set(h, lane, null);
      });
      mediums.forEach((md, i) => {
        if (i === 0 && heavies.length) set(md, heavies[0].lane, heavies[0]);
        else set(md, pickLane(), null);
      });
      lights.forEach((l) => set(l, pickLane(['north', 'south']), null));
      tds.forEach((td, i) => {
        const spotter = lights[i] || null;
        if (spotter) set(td, spotter.lane, spotter);
        else set(td, pickLane(), null);
      });
      if (this.diff.imp && this.diff.imp.team.plan) this.impPlan(m);
    }

    // Impossible's opening plan: concentrate instead of covering every lane.
    //   'mass': the whole team on one lane (the centre, or a flank when the team
    //     has no heavy), tank destroyers following the front tank.
    //   'two': heavies and mediums on the centre, light tanks and tank destroyers
    //     together on one flank.
    impPlan(m) {
      const T = this.diff.imp.team;
      // A slow team (average top speed under team.slowBelow px/s, e.g. all heavies)
      // can't get back from a far flank in time: it uses team.slowPlan instead
      // ('insane' = Insane's lanes, or 'two' / 'mass').
      const avg = m.reduce((a, t) => a + t.def.speedF, 0) / Math.max(1, m.length);
      const plan = T.slowBelow && avg < T.slowBelow ? T.slowPlan || 'insane' : T.plan;
      if (plan === 'insane') { this.impLane = null; return; }
      // Which flank: a trained preference per map (lane names are each team's own,
      // and the maps are mirrored, so it means the same ground for either side), or a coin toss.
      const pref = T['flank_' + this.game.mapId];
      const coin = this.rng() < 0.5 ? 'north' : 'south';
      const flank = pref === 'north' || pref === 'south' ? pref : coin;
      const front = m.find((t) => t.def.cls === 'heavy') || m.find((t) => t.def.cls === 'medium') || null;
      const main = plan === 'mass-flank' ? flank : 'centre';
      this.impLane = plan === 'two' || plan === 'twoB' ? null : main;
      // 'twoB': heavies and tank destroyers on the centre, lights and mediums on a flank.
      const flankCls = plan === 'two' ? ['light', 'td'] : plan === 'twoB' ? ['light', 'medium'] : [];
      for (const t of m) {
        let lane = main;
        if (flankCls.includes(t.def.cls)) lane = flank;
        const o = this.orders.get(t);
        o.lane = lane; o.homeLane = lane;
        t.lane = lane;
        t.buddyLeader = t.def.cls === 'td' && front && front !== t && front.lane === lane ? front : (t.def.cls !== 'light' && t !== front && front && front.lane === lane ? front : null);
      }
      // A home guard (team.guard): one tank stays back on the centre approach to
      // our base while the rest mass: a tank destroyer if there is one, else the
      // slowest tank (it would be last back anyway). Released once we're pushing.
      if (T.guard && m.length >= 3 && (plan === 'mass-flank' || plan === 'mass')) {
        const g = m.find((t) => t.def.cls === 'td') || m.slice().sort((a, b) => a.def.speedF - b.def.speedF)[0];
        const map = this.game.map, spot = map.tdSpots[this.team].find((s) => s.lane === 'centre');
        const lane = map.lanes[this.team].centre.points;
        const p = spot || { x: (map.bases[this.team].x + lane[0].x) / 2, y: (map.bases[this.team].y + lane[0].y) / 2 };
        const o = this.orders.get(g);
        o.goal = { x: p.x, y: p.y }; o.guard = true;
        g.buddyLeader = null;
      }
    }

    // Release the home guard once the team is pushing or the enemy is down to
    // team.guard tanks or fewer (it then joins the main group's lane).
    impGuard() {
      const T = this.diff.imp.team;
      for (const t of this.bots()) {
        const o = this.orders.get(t);
        if (!o.guard) continue;
        const { them } = this.teamState();
        if (this.posture === 'push' || this.posture === 'allin' || them <= (T.guardRelease || 2)) {
          o.guard = false;
          if (o.goal && !o.hunt && !o.fake) o.goal = null;
          if (this.impLane) { o.lane = this.impLane; o.homeLane = this.impLane; }
        }
      }
    }

    // The order a bot acts on, combining the player's commands with the squad brain.
    orderFor(t) {
      const o = this.orders.get(t);
      let stance;
      if (o.mode === 'push' || o.mode === 'hold') stance = o.mode;
      else if (this.human && this.stance !== 'auto') stance = this.stance;
      else stance = { normal: 'auto', push: 'push', regroup: 'fallback', stall: 'fallback', allin: 'push' }[this.posture];
      if (o.flank && stance === 'auto') stance = 'push';
      const leader = stance === 'follow' ? this.game.player : null;
      return {
        lane: o.lane, stance, goal: o.goal, defend: o.defend,
        // You ordered this tank (or the team) to push: it presses on in a fight too (see
        // the bot's thinkFight). A push the squad brain decides on by itself doesn't.
        pushed: o.mode === 'push' || (this.human && this.stance === 'push' && o.mode === 'auto'),
        focus: this.focus && this.focus.alive ? this.focus : null,
        leader: leader && leader.alive ? leader : null,
        buddy: t.buddyLeader && t.buddyLeader.alive && stance === 'auto' ? t.buddyLeader : null,
      };
    }

    // ---- Squad brain --------------------------------------------------------

    update() {
      const g = this.game;
      this.pings = this.pings.filter((p) => p.until > g.time && (!p.target || p.target.alive));
      const T = this.diff.imp && this.diff.imp.team;
      if (T && T.focusEvery && this.diff.squad && g.time >= (this.nextFocusAt || 0)) {
        this.nextFocusAt = g.time + T.focusEvery;
        this.impPickFocus();
      }
      if (g.time < this.nextUpdate) return;
      this.nextUpdate = g.time + 2;
      this.ordersLapse();
      this.remember();
      this.assignDefenders();
      this.assess();
      if (this.diff.hunt) this.huntThink();
      else if (this.posture === 'allin') this.endgameSeek();
      if (!this.diff.insane && g.mode === 'team') this.endgameCapture();
      if (this.diff.squad) {
        if (!(T && T.focusEvery)) this.pickFocus();
        this.reinforce();
      }
      if (T && T.sweep) this.impSweep();
      if (T && T.guard) this.impGuard();
      if (this.diff.insane) {
        if (this.diff.insane.rotations) this.rotate();
        if (this.diff.insane.fakeCaps) this.fakeCap();
      }
    }

    remember() {
      const g = this.game;
      for (const e of g.enemiesSeenBy(this.team)) {
        const lane = g.map.laneAt(e.x, e.y, this.team);
        const prev = this.seen.get(e.id);
        if (this.human && (!prev || g.time - prev.t > 15)) {
          // Call out a fresh sighting, from the teammate nearest to it.
          const caller = this.bots().sort((a, b) => U.dist(a.x, a.y, e.x, e.y) - U.dist(b.x, b.y, e.x, e.y))[0];
          if (caller) {
            const name = SS.tactics ? SS.tactics.CLASS_SHORT[e.def.cls] : e.def.cls;
            this.radio(caller, `${name} spotted, ${LANE_LABEL[lane]} lane!`, 'spot' + e.id);
            this.pings.push({ kind: 'spot', target: e, x: e.x, y: e.y, until: g.time + 3 });
          }
        }
        this.seen.set(e.id, { id: e.id, x: e.x, y: e.y, t: g.time, lane, hp: e.hp });
        this.laneLastSeen[lane] = g.time;
      }
    }

    teamState() {
      const g = this.game;
      let us = 0, them = 0, hpUs = 0, maxUs = 0, hpThem = 0, maxThem = 0;
      for (const t of g.tanks) {
        if (t.team === this.team) { if (t.alive) us++; hpUs += t.hp; maxUs += t.def.hp; }
        else { if (t.alive) them++; hpThem += this.enemyHp(t); maxThem += t.def.hp; }
      }
      return { us, them, hpUs: hpUs / maxUs, hpThem: hpThem / maxThem };
    }

    // An enemy's health as this team knows it. Fair levels (Impossible) see it only
    // while the enemy is spotted, and otherwise remember the last value seen (full
    // health before the first sighting; a wreck is public). Others read it directly.
    enemyHp(e) {
      if (!e.alive) return 0;
      if (!this.diff.fair || e.spottedUntil[this.team] >= this.game.time) return e.hp;
      const s = this.seen.get(e.id);
      return s && s.hp != null ? s.hp : e.def.hp;
    }

    assess() {
      const g = this.game;
      const { us, them, hpUs, hpThem } = this.teamState();
      const left = g.battleTime - g.time;
      const lead = us - them + (hpUs - hpThem) * 2;
      let posture = 'normal';
      // Easy goes all-in earlier: its fights over the base drag on, so it needs the extra time to finish.
      // ...and never later than the slowest of our tanks needs to drive to their
      // base and capture it with a couple of tanks (slow tier II heavies).
      const eb = g.mode === 'team' ? g.map.bases[1 - this.team] : null;
      const drive = eb ? Math.max(0, ...this.bots().map((t) => U.dist(t.x, t.y, eb.x, eb.y) / (t.def.speedF * 0.8))) : 0;
      if (left < Math.max(this.diff.allinTime || ALLIN_TIME, drive + SS.sim.CAP_TIME[2])) {
        // A time-out is a draw: the side ahead must finish it, the side behind should hang on.
        posture = lead < -0.3 && this.diff.squad ? 'stall' : 'allin';
      } else if (this.diff.squad) {
        // Impossible's thresholds are trained (team.pushLead, pushHp, regroupLead).
        const T = this.diff.imp ? this.diff.imp.team : {};
        const pushLead = T.pushLead != null ? T.pushLead : 2, pushHp = T.pushHp != null ? T.pushHp : 1.4, regroupLead = T.regroupLead != null ? T.regroupLead : 2;
        if (us === 1 && them >= 2) posture = 'stall';
        else if (us - them >= pushLead || (us > them && hpUs > hpThem * pushHp)) posture = 'push';
        else if (them - us >= regroupLead) posture = 'regroup';
      }
      if (posture !== this.posture) {
        this.posture = posture;
        if (this.human && this.stance === 'auto') {
          const msg = {
            normal: 'Holding our lanes.', push: "We're ahead. Pushing!", regroup: 'Outnumbered. Falling back to regroup.',
            stall: 'Hold out for a draw!', allin: "Time's short. Go for their base!",
          }[posture];
          g.say(null, msg);
        }
      }
    }

    // Base defence. With a squad brain (Normal and up), it works out the capture
    // race: how long the enemy needs to finish capturing our base against how long
    // we need to finish theirs. It calls back every tank that can arrive in time
    // (never fewer than the number of cappers or two, from any distance), everyone once we'd lose the race
    // past 50%, and one or two early when enemies are seen near the base. Our own
    // cappers keep going only if we'd win the race. Easy keeps the simple rule.
    assignDefenders() {
      const g = this.game, now = g.time, base = g.map.bases[this.team], ebase = g.map.bases[1 - this.team];
      const cap = g.cap[this.team];
      const bots = this.bots();
      for (const t of bots) this.orders.get(t).defend = false;
      const free = (t) => { const o = this.orders.get(t); return o.mode !== 'hold' && !(o.goal && !o.fake && !o.hunt && !o.guard); };
      const send = (t) => {
        const o = this.orders.get(t);
        if (o.fake || o.hunt) { o.fake = 0; o.hunt = false; o.goal = null; o.huntGoal = null; }
        o.defend = true;
      };
      if (!this.diff.squad) {
        // Easy: the nearest two within 1600 px, or everyone once capture passes 50%.
        // Past 50%, if our own capture of their base is further behind, even our
        // cappers turn back (late, but they don't just race and lose).
        if (cap <= 0) return;
        const losing = cap > 50 && g.cap[1 - this.team] < cap;
        const near = bots.map((t) => ({ t, d: U.dist(t.x, t.y, base.x, base.y) }))
          .filter((k) => k.d < 1600 || losing).sort((a, b) => a.d - b.d);
        near.slice(0, cap > 50 ? near.length : 2).forEach(({ t }) => { if (free(t)) send(t); });
        return;
      }
      const inside = (b, team) => g.tanks.filter((t) => t.alive && t.team === team && U.dist(t.x, t.y, b.x, b.y) < b.r);
      const rate = SS.sim.capRate;
      const theirCappers = this.diff.fair ? this.cappersSeen(base, cap) : inside(base, 1 - this.team), ourCappers = inside(ebase, this.team);
      const tEnemy = theirCappers.length ? (100 - cap) / rate(theirCappers.length) : Infinity;
      const tUs = ourCappers.length ? (100 - g.cap[1 - this.team]) / rate(ourCappers.length) : Infinity;
      const weWinRace = tUs < tEnemy - 3;
      const threat = this.baseThreat();
      if (cap <= 0 && !threat) return;
      const candidates = bots
        .filter((t) => free(t) && !(weWinRace && ourCappers.includes(t)))
        .map((t) => ({ t, eta: (U.dist(t.x, t.y, base.x, base.y) * 1.2) / (t.def.speedF * 0.8) }))
        .sort((a, b) => a.eta - b.eta);
      let n;
      if (cap > 0) {
        // A hit on a capper wipes its points, so a defender still helps if it only
        // gets into range in time: always match the number of cappers, at least two.
        const match = Math.max(2, theirCappers.length);
        n = Math.max(Math.min(match, candidates.length), candidates.filter((c) => c.eta < tEnemy + 4).length);
        if (cap > 50 && !weWinRace) n = candidates.length;
      } else {
        n = Math.min(candidates.length, threat >= 2 ? 2 : 1);
      }
      candidates.slice(0, n).forEach(({ t }) => send(t));
    }

    // Fair levels: the enemies capturing our base as far as we can tell: those we
    // can see in the circle, or as many as the capture bar's speed since the last
    // look implies (1-3), whichever is more. Only the count is used.
    cappersSeen(base, cap) {
      const g = this.game, prev = this.capSeen || { cap: 0, t: g.time, n: 0 };
      const seen = g.tanks.filter((t) => t.alive && t.team !== this.team && t.spottedUntil[this.team] >= g.time && U.dist(t.x, t.y, base.x, base.y) < base.r);
      let n = 0;
      const dt = g.time - prev.t;
      if (cap > 0 && cap > prev.cap && dt > 0.5) {
        const r = (cap - prev.cap) / dt;
        let bd = Infinity;
        for (let k = 1; k <= 3; k++) { const d = Math.abs(SS.sim.capRate(k) - r); if (d < bd) { bd = d; n = k; } }
      } else if (cap > 0) n = Math.max(1, prev.n);
      this.capSeen = { cap, t: g.time, n };
      return seen.length >= n ? seen : seen.concat(new Array(n - seen.length).fill(null));
    }

    // How many enemies have been seen near our base in the last 10 seconds.
    baseThreat() {
      const g = this.game, now = g.time, base = g.map.bases[this.team];
      let n = 0;
      for (const sgt of this.seen.values()) {
        if (now - sgt.t < 10 && g.tanks[sgt.id].alive && U.dist(sgt.x, sgt.y, base.x, base.y) < 800) n++;
      }
      return n;
    }

    // Focus fire: the weakest enemy that two or more of us can shoot.
    pickFocus() {
      const g = this.game;
      if (this.focusByPlayer && this.focus && this.focus.alive && g.time < this.focusUntil) return;
      this.focusByPlayer = false;
      if (this.diff.focus <= 0 || this.rng() > this.diff.focus) { this.focus = null; return; }
      let best = null, bestScore = Infinity;
      for (const e of g.enemiesSeenBy(this.team)) {
        let n = 0;
        for (const t of this.bots()) {
          if (U.dist(t.x, t.y, e.x, e.y) < SS.bot.AI_DIST.focusShot && g.lineClear(t.x, t.y, e.x, e.y, t, e)) n++;
        }
        if (n < 2) continue;
        const score = e.hp - 150 * (n - 2);
        if (score < bestScore) { bestScore = score; best = e; }
      }
      this.focus = best;
      this.focusUntil = g.time + 4;
    }

    // Impossible's focus fire, several times a second: the spotted enemy our bots
    // can kill fastest: its health (as seen) over the damage per second of every
    // bot of ours with a clear shot at it in range, each counted by how likely its
    // shells are to get through. Needs team.focusMin shooters; light tanks (the
    // enemy's eyes) get team.focusLight seconds off.
    impPickFocus() {
      const g = this.game, T = this.diff.imp.team, A = SS.armour, G = SS.geom;
      if (this.focusByPlayer && this.focus && this.focus.alive && g.time < this.focusUntil) return;
      this.focusByPlayer = false;
      let best = null, bestS = Infinity;
      for (const e of g.enemiesSeenBy(this.team)) {
        let dps = 0, n = 0;
        for (const t of this.bots()) {
          const d = U.dist(t.x, t.y, e.x, e.y);
          if (d > SS.bot.AI_DIST.focusShot || !g.lineClear(t.x, t.y, e.x, e.y, t, e)) continue;
          n++;
          if (t.def.weapon) { dps += (SS.data.dpm(t.def) || 1000) / 60 * 0.5; continue; }
          const h = G.segVsObb(t.x, t.y, e.x, e.y, e.obb());
          const v = h ? A.verdict(t.def.pen, e.def.armour[A.faceOf(h.nx, h.ny)], A.impactAngle(h.ldx, h.ldy, h.nx, h.ny)) : null;
          dps += (t.def.dmg * (v === 'green' ? 0.95 : v === 'amber' ? 0.55 : v === 'red' ? 0.08 : 0.7)) / t.def.reload;
        }
        if (n < (T.focusMin || 2) || dps <= 0) continue;
        const s = e.hp / dps - (e.def.cls === 'light' ? T.focusLight || 0 : 0) - (e === this.focus ? T.focusKeep || 0 : 0);
        if (s < bestS) { bestS = s; best = e; }
      }
      this.focus = best;
      this.focusUntil = g.time + 4;
    }

    // Impossible's sweep: once the lane the team massed on has been quiet for
    // team.sweep seconds (its enemies dead or gone), the whole group turns onto the
    // lane where the most enemies were seen in the last 20 s, hitting them from the
    // side. Base defence, hunts and the player's orders come first.
    impSweep() {
      const g = this.game, now = g.time, T = this.diff.imp.team, lane = this.impLane;
      if (!lane || now < 30 || this.posture === 'allin' || this.hunt) return;
      if (now - this.laneLastSeen[lane] < T.sweep || now - (this.lastSweep || -99) < T.sweep) return;
      const recent = { north: 0, centre: 0, south: 0 };
      for (const s of this.seen.values()) if (now - s.t < 20 && g.tanks[s.id].alive) recent[s.lane]++;
      let best = null;
      for (const L of LANES) if (L !== lane && recent[L] > 0 && (!best || recent[L] > recent[best])) best = L;
      if (!best) return;
      const movers = this.bots().filter((t) => { const o = this.orders.get(t); return o.lane === lane && !o.byPlayer && !o.defend && o.mode === 'auto'; });
      if (!movers.length) return;
      for (const t of movers) { const o = this.orders.get(t); o.lane = best; o.homeLane = best; }
      this.impLane = best;
      this.lastSweep = now;
      if (this.human) g.say(null, `The ${LANE_LABEL[lane]} lane is ours. Swinging onto the ${LANE_LABEL[best]} lane!`);
    }

    // Send help to a lane that's being overrun; on Hard, push a quiet lane to flank.
    reinforce() {
      const g = this.game;
      const recent = { north: 0, centre: 0, south: 0 };
      for (const [id, s] of this.seen) {
        if (!g.tanks[id].alive) { this.seen.delete(id); continue; }
        if (g.time - s.t < 15) recent[s.lane]++;
      }
      const ours = { north: [], centre: [], south: [] };
      for (const t of this.bots()) {
        const o = this.orders.get(t);
        if (!o.defend) ours[o.lane].push(t);
      }
      for (const L of LANES) {
        if (recent[L] - ours[L].length < 2) continue;
        const donor = LANES.find((M) => M !== L && recent[M] === 0 && ours[M].some((t) => t.def.cls !== 'td' && !this.orders.get(t).byPlayer));
        if (!donor) continue;
        const t = ours[donor].find((k) => k.def.cls !== 'td' && !this.orders.get(k).byPlayer);
        this.orders.get(t).lane = L;
        g.say(t, `Moving to help the ${LANE_LABEL[L]} lane.`);
        return;
      }
      if (this.diff.flank && g.time > 60 && g.time - this.lastFlankOrder > 30) {
        for (const M of LANES) {
          if (g.time - this.laneLastSeen[M] < 40) continue;
          const t = ours[M].find((k) => (k.def.cls === 'light' || k.def.cls === 'medium') && !this.orders.get(k).byPlayer);
          if (!t) continue;
          this.orders.get(t).flank = true;
          this.lastFlankOrder = g.time;
          g.say(t, `The ${LANE_LABEL[M]} lane is empty. Flanking!`);
          return;
        }
      }
    }

    // Team radio, rate-limited: one line per tank per 6 s, one per topic per 8 s,
    // and a short gap between any two lines.
    radio(tank, text, key) {
      const g = this.game, now = g.time;
      if (!this.human) return;
      if (!this.radioLog) this.radioLog = new Map();
      if (now - (this.lastRadio || -99) < 1.2) return;
      const k1 = 't' + tank.id, k2 = 'k' + key;
      if (now - (this.radioLog.get(k1) || -99) < 6 || now - (this.radioLog.get(k2) || -99) < 8) return;
      this.radioLog.set(k1, now);
      this.radioLog.set(k2, now);
      this.lastRadio = now;
      g.say(tank, text);
    }

    // Insane: mass the team on the lane where the enemy is thinnest, win it, then rotate.
    // Insane: shift the team onto the lane where the enemy is thinnest, but only
    // with a clear advantage (two tanks more than they have there). One tank stays
    // on every other lane as a picket, the team stays until that lane is clear,
    // rotations are at least 45 s apart, and any threat to our base calls it off.
    rotate() {
      const g = this.game, now = g.time, base = g.map.bases[this.team];
      const threatened = g.cap[this.team] > 0 || [...this.seen.values()].some(
        (sgt) => now - sgt.t < 10 && g.tanks[sgt.id].alive && U.dist(sgt.x, sgt.y, base.x, base.y) < 1300);
      const allowed = (this.posture === 'normal' || this.posture === 'push') && !(this.human && this.stance !== 'auto') && !this.hunt;
      if (this.rotation && (threatened || !allowed)) { this.endRotation(); return; }
      if (threatened || !allowed || now < 40) return;
      const recent = { north: 0, centre: 0, south: 0 };
      for (const sgt of this.seen.values()) if (now - sgt.t < 15 && g.tanks[sgt.id].alive) recent[sgt.lane]++;
      if (this.rotation) {
        if (recent[this.rotation.lane] === 0 && now - this.rotation.start > 15) this.endRotation();
        return;
      }
      if (now - (this.lastRotate || -99) < 45) return;
      const movable = this.bots().filter((t) => {
        const o = this.orders.get(t);
        return t.def.cls !== 'td' && !o.byPlayer && !o.defend && !o.fake && !o.hunt && o.mode === 'auto';
      });
      const tdLanes = new Set(this.bots().filter((t) => t.def.cls === 'td').map((t) => this.orders.get(t).lane));
      const pickRank = { light: 0, medium: 1, heavy: 2 };
      let best = null;
      for (const L of LANES) {
        if (!recent[L]) continue;
        // Keep a picket on each other lane that has no tank destroyer watching it.
        const movers = movable.slice();
        for (const M of LANES) {
          if (M === L || tdLanes.has(M)) continue;
          const there = movers.filter((t) => this.orders.get(t).lane === M).sort((a, b) => pickRank[a.def.cls] - pickRank[b.def.cls]);
          if (there.length) movers.splice(movers.indexOf(there[0]), 1);
        }
        const already = this.bots().filter((t) => this.orders.get(t).lane === L).length;
        const strength = movers.filter((t) => this.orders.get(t).lane !== L).length + already;
        if (strength >= recent[L] + 2 && (!best || recent[L] < recent[best.lane])) best = { lane: L, movers };
      }
      if (!best) return;
      this.lastRotate = now;
      this.rotation = { lane: best.lane, start: now, moved: best.movers.filter((t) => this.orders.get(t).lane !== best.lane) };
      for (const t of this.rotation.moved) this.orders.get(t).lane = best.lane;
      if (this.human) g.say(null, `Massing on the ${LANE_LABEL[best.lane]} lane: we outnumber them there.`);
    }

    endRotation() {
      for (const t of this.rotation.moved) {
        const o = this.orders.get(t);
        if (t.alive && !o.byPlayer) o.lane = o.homeLane;
      }
      this.rotation = null;
      this.lastRotate = this.game.time;
    }

    // Insane: when the enemy is busy far from home, one fast tank caps their base to
    // pull defenders back, and leaves as soon as one gets close.
    // Insane: when the enemy is busy far from home, one fast tank caps their base to
    // pull defenders back. Never while our own base is threatened or being captured,
    // never when we're behind on tanks, and never using a defender. The runner
    // leaves as soon as an enemy gets close or our base comes under threat.
    fakeCap() {
      const g = this.game, now = g.time;
      const unsafe = g.cap[this.team] > 0 || this.baseThreat() > 0;
      for (const t of this.bots()) {
        const o = this.orders.get(t);
        if (!o.fake) continue;
        const near = g.enemiesSeenBy(this.team).some((e) => U.dist(e.x, e.y, t.x, t.y) < 450);
        if (now > o.fake || near || unsafe) { o.fake = 0; o.goal = null; }
      }
      if (unsafe || this.hunt || now < 60 || now > 200 || now - (this.lastFake || -99) < 40) return;
      if (this.posture === 'regroup' || this.posture === 'stall') return;
      const { us, them } = this.teamState();
      if (us < them) return;
      const eb = g.map.bases[1 - this.team];
      const enemies = g.tanks.filter((e) => e.alive && e.team !== this.team);
      for (const e of enemies) {
        const sgt = this.seen.get(e.id);
        if (!sgt || now - sgt.t > 20 || U.dist(sgt.x, sgt.y, eb.x, eb.y) < 900) return;
      }
      const runner = this.bots()
        .filter((t) => {
          const o = this.orders.get(t);
          return (t.def.cls === 'light' || t.def.cls === 'medium') && t.hp / t.def.hp > 0.6 && !o.byPlayer && !o.defend && !o.hunt && o.mode === 'auto';
        })
        .sort((a, b) => b.def.speedF - a.def.speedF)[0];
      if (!runner) return;
      const o = this.orders.get(runner);
      o.goal = { x: eb.x, y: eb.y };
      o.fake = now + 14;
      this.lastFake = now;
    }

    // ---- Formations -----------------------------------------------------------

    // Where a follower should sit behind the leader: a wedge in the open,
    // a single-file column where the wedge won't fit.
    slotFor(t, leader) {
      const g = this.game, map = g.map;
      const followers = this.bots().filter((k) => this.orderFor(k).leader === leader).sort((a, b) => a.slot - b.slot);
      const k = Math.max(0, followers.indexOf(t));
      const fx = FM.cos(leader.angle), fy = FM.sin(leader.angle), rx = -fy, ry = fx;
      const [back, side] = WEDGE[k % WEDGE.length];
      let x = leader.x + fx * back + rx * side, y = leader.y + fy * back + ry * side;
      if (!map.walkable(x, y, g.navExtra) || !map.lineWalkable(leader.x, leader.y, x, y, g.navExtra)) {
        x = leader.x - fx * 85 * (k + 1);
        y = leader.y - fy * 85 * (k + 1);
      }
      return { x, y };
    }

    // ---- Commander controls (player's team) -----------------------------------

    // ---- Hunting a hidden enemy (Normal and up) ------------------------------------
    // When clearly ahead and an enemy has slipped out of sight recently, go and find
    // it instead of everyone driving off to capture: a tank left hiding keeps its
    // team in the game.
    //   Normal ('direct'): every free tank drives to where it was last seen.
    //   Hard ('pincer'): comes at it from two sides, and with three or more free
    //     tanks one keeps going for the base, since capturing forces a hider out.
    //   Insane ('predict'): as Hard, and also guesses where it went: further along
    //     its last heading, and the player's favourite firing spots.
    // Hunters then check the bushes nearby. If nothing turns up they give up and
    // go for the base. Base defence, your orders and the last minute override it.
    huntThink() {
      const g = this.game, now = g.time, D = this.diff;
      const { us, them } = this.teamState();
      const ahead = them > 0 && us >= 2 && (us - them >= 2 || them === 1);
      const threatened = g.cap[this.team] > 0 || this.baseThreat() > 0;
      const late = g.battleTime - now < 60 || this.posture === 'allin';
      const H = this.hunt;
      if (H) {
        if (!H.target.alive) { this.huntStats.killed++; this.endHunt(false); return; }
        if (!ahead || threatened || late || (this.human && this.stance !== 'auto')) { this.endHunt(false); return; }
        if (now > H.endAt) { this.endHunt(true); return; }
        // Seen again (or felt firing): the search moves to where it is now.
        if (H.target.spottedUntil[this.team] >= now) {
          if (!H.found) { H.found = true; this.huntStats.found++; }
          this.aimHunt(H, H.target.x, H.target.y, now, true);
        } else {
          const m = g.memory[this.team].get(H.target.id);
          if (m && m.t > H.seenAt + 0.5) this.aimHunt(H, m.x, m.y, m.t, true);
        }
        for (const t of H.hunters) {
          const o = this.orders.get(t);
          if (!t.alive || !o.hunt) continue;
          if (o.goal !== o.huntGoal) { o.hunt = false; continue; } // the player gave it other orders
          if (U.dist(t.x, t.y, o.goal.x, o.goal.y) < 90) {
            const next = this.nextSpot(H, t);
            if (next) this.setHuntGoal(t, next);
          }
        }
        return;
      }
      if (!ahead || threatened || late || g.enemiesSeenBy(this.team).length) return;
      if (this.human && this.stance !== 'auto') return;
      // The freshest remembered enemy, weak ones first.
      let best = null, bs = Infinity;
      for (const gh of g.recall(this.team, D.memory)) {
        if (this.huntGaveUp && this.huntGaveUp.id === gh.tank.id && now - gh.age <= this.huntGaveUp.t) continue;
        const s = gh.age + (this.enemyHp(gh.tank) / gh.tank.def.hp) * 8;
        if (s < bs) { bs = s; best = gh; }
      }
      if (!best) return;
      const free = this.bots().filter((t) => {
        const o = this.orders.get(t);
        return o.mode === 'auto' && !o.byPlayer && !o.defend && !o.goal;
      });
      if (!free.length) return;
      let hunters = free;
      if (D.hunt !== 'direct' && free.length >= 3) {
        const eb = g.map.bases[1 - this.team];
        const capper = free.slice().sort((a, b) => U.dist(a.x, a.y, eb.x, eb.y) - U.dist(b.x, b.y, eb.x, eb.y))[0];
        hunters = free.filter((t) => t !== capper);
      }
      const hunt = { target: best.tank, hunters, found: false, start: now, endAt: 0, spots: [], searched: new Set(), approach: [] };
      this.hunt = hunt;
      this.huntStats.started++;
      for (const t of hunters) this.orders.get(t).hunt = true;
      this.aimHunt(hunt, best.x, best.y, now - best.age, false);
      if (this.human) this.radio(hunters[0], `Lost sight of ${best.tank.name}. Hunting them down!`, 'hunt');
    }

    // Point the hunt at a sighting: approach points for the hunters and the spots
    // to search, and a deadline (travel time plus searching).
    aimHunt(H, x, y, seenAt, moved) {
      const g = this.game, D = this.diff, map = g.map, C = SS.map.CELL, e = H.target;
      const snap = (px, py) => {
        px = U.clamp(px, 40, map.W - 40); py = U.clamp(py, 40, map.H - 40);
        const f = map.nearestFreeCell(Math.floor(px / C), Math.floor(py / C), g.navExtra);
        return f ? { x: (f[0] + 0.5) * C, y: (f[1] + 0.5) * C } : { x: px, y: py };
      };
      H.seenAt = seenAt;
      let px = x, py = y;
      const extra = [];
      if (D.hunt === 'predict') {
        // Further along its last known heading, if that's open ground.
        const m = g.memory[this.team].get(e.id);
        if (m && (m.vx || m.vy)) {
          const k = Math.min(g.time - m.t + 1.5, 4);
          const fx = m.x + m.vx * k, fy = m.y + m.vy * k;
          if (map.walkable(fx, fy)) { px = fx; py = fy; }
        }
        if (e === g.player) for (const h of g.habits) if (U.dist(h.x, h.y, px, py) < 500) extra.push(snap(h.x, h.y));
      }
      // Search spots: the point itself, then the nearest bushes (tank destroyers hide in them).
      const bushes = map.bushes.filter((b) => U.dist(b.x, b.y, px, py) < 380)
        .sort((a, b) => U.dist(a.x, a.y, px, py) - U.dist(b.x, b.y, px, py)).slice(0, 6);
      H.spots = [snap(px, py), ...bushes.map((b) => snap(b.x, b.y)), ...extra];
      H.searched = new Set([0]);
      // Approach: Normal straight in; Hard and Insane from both sides.
      const live = H.hunters.filter((t) => t.alive);
      let cx = 0, cy = 0;
      for (const t of live) { cx += t.x; cy += t.y; }
      cx /= live.length || 1; cy /= live.length || 1;
      const a = FM.atan2(py - cy, px - cx), side = a + Math.PI / 2;
      H.approach = D.hunt === 'direct'
        ? [H.spots[0]]
        : [snap(px + FM.cos(side) * 170, py + FM.sin(side) * 170), snap(px - FM.cos(side) * 170, py - FM.sin(side) * 170), H.spots[0]];
      live.forEach((t, i) => {
        const o = this.orders.get(t);
        if (!o.hunt || (moved && o.goal !== o.huntGoal)) return;
        this.setHuntGoal(t, H.approach[i % H.approach.length]);
      });
      const travel = Math.max(0, ...live.map((t) => U.dist(t.x, t.y, px, py) / (t.def.speedF * 0.7)));
      H.endAt = Math.max(H.endAt, g.time + Math.min(45, travel) + D.huntSearch);
    }

    // Easy has no hunt, but in its all-in at the end, a bot that can see no enemy
    // drives to the freshest sighting from the last 30 s (else on to the base) rather
    // than idle, so the last few tanks find each other before time runs out.
    // Your orders lapse when you're destroyed: the team order goes back to Auto and each
    // tank's lane, hold or push and marker are cleared, so the squad brain plans again
    // (all-in when time is short). A "Follow me" or "Hold" from a dead commander used to
    // stay in force to the end, and could turn a won battle into a time-out draw.
    ordersLapse() {
      const g = this.game;
      if (!this.human || !g.player || g.player.alive || this.lapsed || g.harvest) return;
      this.lapsed = true;
      const any = this.stance !== 'auto' || [...this.orders.values()].some((o) => o.byPlayer || o.mode !== 'auto');
      this.stance = 'auto';
      for (const o of this.orders.values()) {
        if (o.byPlayer || o.mode !== 'auto') { o.lane = o.homeLane; o.goal = null; }
        o.byPlayer = false; o.mode = 'auto'; o.flank = false;
      }
      if (any) g.say(null, "Commander down. We'll take it from here.");
    }

    // Easy, Normal and Hard, ahead in tanks with time running out (all-in): up to two
    // tanks drive straight for the enemy base to capture it, shooting on the move and
    // fighting properly only once they're close (see the bot's think), so the last
    // enemies have to come and stop them. A time-out is only a draw, and these levels
    // used to keep trading shots with a tank they couldn't finish. Insane and Impossible
    // keep their own end-game (hunting and their capture races).
    endgameCapture() {
      const g = this.game, eb = g.map.bases[1 - this.team];
      const { us, them } = this.teamState();
      const want = this.posture === 'allin' && us > them && them > 0;
      const bots = this.bots();
      for (const t of bots) {
        const o = this.orders.get(t);
        if (o.capGoal && (!want || o.defend)) { o.capGoal = false; if (o.goal && o.goal.cap) o.goal = null; }
      }
      if (!want) return;
      const free = bots.filter((t) => {
        const o = this.orders.get(t);
        return !o.defend && !o.byPlayer && o.mode === 'auto' && (!o.goal || o.goal.cap || o.hunt);
      });
      const eta = (t) => U.dist(t.x, t.y, eb.x, eb.y) / (t.def.speedF * 0.8);
      const already = free.filter((t) => this.orders.get(t).capGoal);
      const pick = free.filter((t) => !this.orders.get(t).capGoal).sort((a, b) => eta(a) - eta(b));
      for (const t of pick.slice(0, Math.max(0, 2 - already.length))) {
        const o = this.orders.get(t);
        if (o.hunt) { o.hunt = false; o.huntGoal = null; }
        o.capGoal = true;
        o.goal = { x: eb.x, y: eb.y, cap: true };
      }
    }

    endgameSeek() {
      const g = this.game, now = g.time, map = g.map, C = SS.map.CELL;
      const seen = g.enemiesSeenBy(this.team).length > 0;
      const ghosts = seen ? [] : g.recall(this.team, 30);
      for (const t of this.bots()) {
        const o = this.orders.get(t);
        if (o.defend || o.byPlayer || o.mode !== 'auto' || (o.goal && !o.hunt) || o.capGoal) continue;
        if (t.capPts > 0) continue; // already capturing: stay and finish it
        let best = null, bd = Infinity;
        for (const gh of ghosts) { const d = U.dist(t.x, t.y, gh.x, gh.y); if (d < bd) { bd = d; best = gh; } }
        if (!best || bd < 120) {
          if (o.hunt) { o.hunt = false; if (o.goal === o.huntGoal) o.goal = null; o.huntGoal = null; }
          continue;
        }
        const f = map.nearestFreeCell(Math.floor(best.x / C), Math.floor(best.y / C), g.navExtra);
        o.hunt = true;
        this.setHuntGoal(t, f ? { x: (f[0] + 0.5) * C, y: (f[1] + 0.5) * C } : { x: best.x, y: best.y });
      }
    }

    setHuntGoal(t, p) {
      const o = this.orders.get(t);
      o.goal = p;
      o.huntGoal = p;
    }

    // The unsearched spot nearest this hunter.
    nextSpot(H, t) {
      let best = -1, bd = Infinity;
      H.spots.forEach((p, i) => {
        if (H.searched.has(i)) return;
        const d = U.dist(t.x, t.y, p.x, p.y);
        if (d < bd) { bd = d; best = i; }
      });
      if (best < 0) return null;
      H.searched.add(best);
      return H.spots[best];
    }

    endHunt(gaveUp) {
      const H = this.hunt, now = this.game.time;
      for (const t of this.bots(false)) {
        const o = this.orders.get(t);
        if (!o || !o.hunt) continue;
        o.hunt = false;
        if (o.goal === o.huntGoal) o.goal = null;
        o.huntGoal = null;
      }
      if (gaveUp) {
        this.huntStats.gaveUp++;
        this.huntGaveUp = { id: H.target.id, t: now };
        const caller = H.hunters.find((t) => t.alive);
        if (this.human && caller) this.radio(caller, 'No sign of them. Going for their base.', 'hunt');
      }
      this.hunt = null;
    }

    setStance(s) {
      if (!STANCE_LABEL[s]) return;
      this.stance = s;
      for (const o of this.orders.values()) { o.flank = false; if (s !== 'auto') o.goal = null; }
      const msg = { auto: 'Orders: use your judgement.', push: 'Orders: push!', hold: 'Orders: hold your positions.', fallback: 'Orders: fall back and defend.', follow: 'Orders: form up on me.' }[s];
      this.game.say(null, msg);
    }

    setLane(t, lane) {
      const o = this.orders.get(t);
      if (!o) return;
      o.flank = false;
      o.goal = null;
      if (lane === 'auto') { o.lane = o.homeLane; o.byPlayer = false; this.game.say(t, 'Back to my own route.'); return; }
      o.lane = lane;
      o.byPlayer = true;
      this.game.say(t, `Heading ${LANE_LABEL[lane]}.`);
    }

    setMode(t, mode) {
      const o = this.orders.get(t);
      if (!o) return;
      o.mode = mode;
      if (mode !== 'auto') o.goal = null;
      this.game.say(t, { auto: 'Using my judgement.', push: 'Pushing!', hold: 'Holding here.' }[mode]);
    }

    sendTo(t, x, y) {
      const o = this.orders.get(t);
      if (!o) return;
      o.goal = { x, y };
      o.mode = 'auto';
      o.flank = false;
      this.pings.push({ kind: 'move', x, y, until: this.game.time + 4 });
      this.game.say(t, 'Moving to your marker.');
    }

    clearGoal(t) {
      const o = this.orders.get(t);
      if (o) o.goal = null;
    }

    // Send every teammate to one marker. They spread round it in a small
    // cluster (snapped to open ground) instead of piling onto one point.
    sendAll(x, y) {
      const g = this.game, map = g.map, C = SS.map.CELL;
      const bots = this.bots().sort((a, b) => a.slot - b.slot);
      if (!bots.length) return;
      if (this.stance === 'follow') this.stance = 'auto';
      const offsets = [[0, 0], [75, 0], [-75, 0], [0, 75], [0, -75], [60, 60], [-60, -60]];
      bots.forEach((t, i) => {
        const o = this.orders.get(t);
        let gx = x + offsets[i % offsets.length][0], gy = y + offsets[i % offsets.length][1];
        const free = map.nearestFreeCell(Math.floor(gx / C), Math.floor(gy / C), g.navExtra);
        if (free) { gx = (free[0] + 0.5) * C; gy = (free[1] + 0.5) * C; }
        o.goal = { x: gx, y: gy };
        o.mode = 'auto';
        o.flank = false;
      });
      this.pings.push({ kind: 'move', x, y, until: g.time + 4 });
      g.say(null, 'All units: move to the marker!');
    }

    clearAllGoals() {
      let any = false;
      for (const o of this.orders.values()) { if (o.goal) any = true; o.goal = null; }
      if (any) this.game.say(null, 'Markers cleared. Back to your routes.');
    }

    attack(e) {
      if (!e || !e.alive) return;
      this.focus = e;
      this.focusByPlayer = true;
      this.focusUntil = this.game.time + 20;
      this.pings.push({ kind: 'attack', target: e, x: e.x, y: e.y, until: this.game.time + 4 });
      this.game.say(null, `Focus fire on ${e.name} (${e.def.name})!`);
    }

    // Short tag for an ally's label, when its orders aren't on Auto.
    tagFor(t) {
      const o = this.orders.get(t);
      if (!o || !t.alive) return '';
      if (o.defend) return 'defending';
      if (o.hunt && o.goal === o.huntGoal) return 'hunting';
      if (o.goal) return 'to marker';
      // Only per-tank overrides: the team-wide order is shown under the top bar.
      const parts = [];
      if (o.byPlayer) parts.push(LANE_LABEL[o.lane]);
      if (o.mode !== 'auto') parts.push(o.mode);
      else if (o.flank && this.stance === 'auto') parts.push('flanking');
      return parts.join(' · ');
    }
  }

  // ---- Difficulty presets -------------------------------------------------------
  // Your team's bots and the enemy's, chosen together, from easiest to hardest.
  // botWin: how often your side wins with a bot in your seat (5v5 bot battles on
  // Holloway Crossing, balanced teams, tier I, 400 a pairing, sides swapped; measured
  // with train_impossible.js presets on 25 Nov 2026, after the balance pass; mirrors are
  // 50 by symmetry). Your job is to beat that number. Ordered by it, and at about equal
  // odds (within the ~2% noise of 400 battles) the stronger enemy comes later, because
  // those are the bots you fight yourself. Impossible stays last whatever its number:
  // it's the special level, and you fight Impossible bots yourself (1%, about Hero's odds).
  // On 21 Nov 2026 (200 a pairing) the odds were closer to even (Impossible 11%,
  // Challenging 35%). Bots firing once the aim circle fits (22 Nov) widened the gaps
  // between levels: Impossible was down to 2% before the balance pass.
  const PRESETS = [
    { id: 'easiest', label: 'Easiest', ally: 'insane', enemy: 'easy', botWin: 100, note: 'Your teammates win almost every fight for you.' },
    { id: 'very-easy', label: 'Very easy', ally: 'hard', enemy: 'easy', botWin: 100, note: 'Relaxed: your team holds the line while you try things out.' },
    { id: 'easy', label: 'Easy', ally: 'normal', enemy: 'easy', botWin: 90, note: 'A gentle start against the weakest bots.' },
    { id: 'comfortable', label: 'Comfortable', ally: 'hard', enemy: 'normal', botWin: 79, note: 'Your team is a level better than the enemy.' },
    { id: 'normal', label: 'Normal', ally: 'normal', enemy: 'normal', botWin: 50, note: 'Even teams: you tip the balance.' },
    { id: 'challenging', label: 'Challenging', ally: 'normal', enemy: 'hard', botWin: 21, note: 'The enemy is a level better and punishes bad positioning.' },
    { id: 'tough', label: 'Tough', ally: 'hard', enemy: 'insane', botWin: 20, note: 'Fast, lethal battles against Insane bots that learn your habits. Stay with your team.' },
    { id: 'very-hard', label: 'Very hard', ally: 'normal', enemy: 'insane', botWin: 4, note: 'Your team usually loses its trades: expect to finish the battle yourself.' },
    { id: 'hero', label: 'Hero', ally: 'easy', enemy: 'hard', botWin: 1, note: 'The weakest teammates against Hard bots: you have to carry them.' },
    { id: 'hardest', label: 'Hardest', ally: 'easy', enemy: 'insane', botWin: 1, note: 'Easy teammates against Insane bots: close to you against five.' },
    // Impossible: botWin measured as above.
    { id: 'impossible', label: 'Impossible', ally: 'normal', enemy: 'impossible', botWin: 1, note: 'Impossible bots: Insane\'s hands, better decisions. They move as one, hit and hide, and never read what they can\'t see.' },
  ];
  // The other 14 of the 25 pairings, selectable for developer testing only.
  const DEV_PRESETS = [
    { id: 'dev-easy-easy', ally: 'easy', enemy: 'easy', botWin: 50 },
    { id: 'dev-easy-normal', ally: 'easy', enemy: 'normal', botWin: 8 },
    { id: 'dev-hard-hard', ally: 'hard', enemy: 'hard', botWin: 50 },
    { id: 'dev-insane-normal', ally: 'insane', enemy: 'normal', botWin: 97 },
    { id: 'dev-insane-hard', ally: 'insane', enemy: 'hard', botWin: 84 },
    { id: 'dev-insane-insane', ally: 'insane', enemy: 'insane', botWin: 50 },
    // Impossible's other pairings (400 battles each, 25 Nov 2026; the mirror is 50 by symmetry).
    { id: 'dev-easy-impossible', ally: 'easy', enemy: 'impossible', botWin: 0 },
    { id: 'dev-hard-impossible', ally: 'hard', enemy: 'impossible', botWin: 17 },
    { id: 'dev-insane-impossible', ally: 'insane', enemy: 'impossible', botWin: 42 },
    { id: 'dev-impossible-easy', ally: 'impossible', enemy: 'easy', botWin: 100 },
    { id: 'dev-impossible-normal', ally: 'impossible', enemy: 'normal', botWin: 98 },
    { id: 'dev-impossible-hard', ally: 'impossible', enemy: 'hard', botWin: 86 },
    { id: 'dev-impossible-insane', ally: 'impossible', enemy: 'insane', botWin: 63 },
    { id: 'dev-impossible-impossible', ally: 'impossible', enemy: 'impossible', botWin: 50 },
  ].map((p) => ({ ...p, dev: true, label: `Dev: ${DIFFICULTY[p.ally].label} team, ${DIFFICULTY[p.enemy].label} enemy`, note: 'Developer testing only: not one of the main game\'s presets.' }));
  const ALL_PRESETS = [...PRESETS, ...DEV_PRESETS];
  const level = (v) => (DIFFICULTY[v] ? v : 'normal');

  // The two levels the garage settings ask for: a preset, or Manual (each side set by hand).
  function resolveDifficulty(settings) {
    if (settings.diffMode === 'manual') return { ally: level(settings.allyDifficulty), enemy: level(settings.difficulty), preset: null };
    const p = ALL_PRESETS.find((x) => x.id === settings.preset) || PRESETS.find((x) => x.id === 'normal');
    return { ally: p.ally, enemy: p.enemy, preset: p };
  }

  // Before presets the garage had one "Enemy bots" level, and your team played
  // Normal (Hard against Insane). This preset keeps exactly that pairing.
  function presetForOldLevel(enemy) {
    return { easy: 'easy', normal: 'normal', hard: 'challenging', insane: 'tough' }[enemy] || 'normal';
  }

  SS.DIFFICULTY = DIFFICULTY;
  SS.DIFFICULTY_PRESETS = PRESETS;
  SS.DIFFICULTY_DEV_PRESETS = DEV_PRESETS;
  SS.Squad = Squad;
  SS.squad = { LANES, LANE_LABEL, STANCE_LABEL, WEDGE, resolveDifficulty, presetForOldLevel, IMPOSSIBLE, impParams };
})();
