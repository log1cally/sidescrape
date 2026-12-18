// Your AI teammates against the Yield. The squad brain posts the bots round the
// base in buddy pairs (a home guard and a picket when there are enough of them),
// hands out jobs (return a crate, restore a generator, chase a carrier, follow a
// tremor, repair in the lull) and carries out the three new commander orders.
// The bot keeps the existing fight code, with the Yield target order from the
// spec and dodging of telegraphs after its level's reaction delay.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom;
  const D = SS.yieldData;
  const DEG = U.DEG;
  const CELL = SS.map.CELL;
  const LANE_ANGLE = { north: -Math.PI / 2, centre: 0, south: Math.PI / 2 };
  const ORDER_LABEL = { auto: 'Auto', generators: 'Guard generators', silos: 'Hold silos', carriers: 'Hunt carriers' };
  const DIR_WORD = (h, x, y) => {
    const b = h.map.bases[0], a = FM.atan2(y - b.y, x - b.x);
    if (Math.abs(a) < Math.PI / 4) return 'east';
    if (a > 0 && a < Math.PI * 0.75) return 'south';
    if (a < 0 && a > -Math.PI * 0.75) return 'north';
    return 'west';
  };

  class HarvestSquad extends SS.Squad {
    constructor(game, team) {
      super(game, team);
      this.h = game.harvest;
      this.order = 'auto';
      this.callouts = new Map();
    }

    update() {
      const g = this.game;
      this.pings = this.pings.filter((p) => p.until > g.time && (!p.target || p.target.alive));
      if (g.time < this.nextUpdate) return;
      this.nextUpdate = g.time + 1;
      this.callOut();
      if (this.diff.squad) this.pickFocus();
      this.assignPosts();
      this.assignJobs();
    }

    // First sightings of each role a wave, from the nearest teammate.
    callOut() {
      const g = this.game, h = this.h;
      if (!this.human) return;
      for (const e of h.seenBy0()) {
        const key = e.yu.role.id + ':' + (h.wave ? h.wave.n : 0);
        if (this.callouts.has(key)) continue;
        this.callouts.set(key, g.time);
        const caller = this.bots().sort((a, b) => U.dist(a.x, a.y, e.x, e.y) - U.dist(b.x, b.y, e.x, e.y))[0];
        if (caller) this.radio(caller, `${e.def.name} spotted, ${DIR_WORD(h, e.x, e.y)}!`, 'y' + key);
      }
    }

    // Where trouble comes from: the Yield we can see, else the forecast's edge.
    threatPoint() {
      const h = this.h, b = h.map.bases[0];
      let sx = 0, sy = 0, n = 0;
      for (const e of h.seenBy0()) {
        if (U.dist(e.x, e.y, b.x, b.y) > 1600) continue;
        sx += e.x; sy += e.y; n++;
      }
      if (n) return { x: sx / n, y: sy / n };
      const f = h.forecast, edge = f ? f.edge : 'east';
      return { north: { x: b.x + 250, y: 250 }, south: { x: b.x + 250, y: h.map.H - 250 }, east: { x: 1300, y: b.y }, west: { x: 60, y: b.y } }[edge] || { x: 1300, y: b.y };
    }

    // Open ground near (x, y), outside any acid puddle.
    snap(x, y) {
      const m = this.game.map;
      for (const p of this.h.puddles) {
        const d = U.dist(x, y, p.x, p.y);
        if (d < p.r + 30) { const a = d > 1 ? FM.atan2(y - p.y, x - p.x) : 0; x = p.x + FM.cos(a) * (p.r + 40); y = p.y + FM.sin(a) * (p.r + 40); }
      }
      x = U.clamp(x, 50, m.W - 50); y = U.clamp(y, 50, m.H - 50);
      const f = m.nearestFreeCell(Math.floor(x / CELL), Math.floor(y / CELL), this.game.navExtra);
      return f ? { x: (f[0] + 0.5) * CELL, y: (f[1] + 0.5) * CELL } : { x, y };
    }

    // Posts round the base: pairs across the threat's arc, one tank at home with the
    // silos, a light tank on picket further out. The new orders replace the arc.
    assignPosts() {
      const h = this.h, b = h.map.bases[0];
      const bots = this.bots().sort((x, y) => x.slot - y.slot);
      for (const t of bots) { const o = this.orders.get(t); o.post = null; o.role = null; }
      if (!bots.length) return;
      const thr = this.threatPoint();
      const ang = FM.atan2(thr.y - b.y, thr.x - b.x);
      const sc = this.siloCentre();
      if (this.order === 'generators') {
        const gens = h.gens.filter((s) => s.alive).length ? h.gens.filter((s) => s.alive) : h.gens;
        bots.forEach((t, i) => {
          const gen = gens[i % gens.length], k = Math.floor(i / gens.length);
          const out = FM.atan2(gen.y - b.y, gen.x - b.x) * 0.5 + ang * 0.5;
          const p = this.snap(gen.x + FM.cos(out + (k - 0.5) * 0.7) * 120, gen.y + FM.sin(out + (k - 0.5) * 0.7) * 120);
          this.setPost(t, p, 'guard');
        });
        return;
      }
      if (this.order === 'silos') {
        bots.forEach((t, i) => {
          const a = (i - (bots.length - 1) / 2) * 0.45;
          const p = this.snap(sc.x + 170 + FM.cos(a) * 60, sc.y + FM.sin(a) * 200);
          this.setPost(t, p, 'silos');
        });
        return;
      }
      const stance = this.stance;
      const R = stance === 'push' ? 620 : stance === 'fallback' ? 220 : 380;
      let rest = bots.slice();
      if (bots.length + (this.game.player ? 1 : 0) >= 3 && stance !== 'push') {
        const home = rest.find((t) => t.def.cls === 'td') || rest.find((t) => t.def.cls === 'heavy') || rest[rest.length - 1];
        this.setPost(home, this.snap(sc.x + 175, sc.y), 'home');
        rest = rest.filter((t) => t !== home);
      }
      if (bots.length >= 3) {
        const light = rest.find((t) => t.def.cls === 'light');
        if (light) {
          this.setPost(light, this.snap(b.x + FM.cos(ang) * 640, b.y + FM.sin(ang) * 640), 'picket');
          rest = rest.filter((t) => t !== light);
        }
      }
      // Buddy pairs stay together: each pair shares a post angle.
      const pairs = [];
      const used = new Set();
      for (const t of rest) {
        if (used.has(t)) continue;
        used.add(t);
        const mate = rest.find((k) => !used.has(k) && (k.buddyLeader === t || t.buddyLeader === k)) || rest.find((k) => !used.has(k));
        if (mate) used.add(mate);
        pairs.push(mate ? [t, mate] : [t]);
      }
      pairs.forEach((pair, i) => {
        let a = ang + (i - (pairs.length - 1) / 2) * 0.55;
        const lead = this.orders.get(pair[0]);
        if (lead.byPlayer) a = LANE_ANGLE[lead.lane] != null ? LANE_ANGLE[lead.lane] : a;
        const cx = b.x + FM.cos(a) * R, cy = b.y + FM.sin(a) * R;
        pair.forEach((t, k) => {
          const off = pair.length > 1 ? (k ? 40 : -40) : 0;
          this.setPost(t, this.snap(cx - FM.sin(a) * off, cy + FM.cos(a) * off), 'line');
        });
      });
    }

    setPost(t, p, role) {
      const o = this.orders.get(t);
      o.post = p;
      o.role = role;
    }

    siloCentre() {
      const s = this.h.silos;
      let x = 0, y = 0;
      for (const k of s) { x += k.x; y += k.y; }
      return { x: x / s.length, y: y / s.length };
    }

    // Jobs, nearest free bot first: crates on the ground, dead generators and lights,
    // carriers getting away, tremor trails near a tank, and repairs in the lull.
    assignJobs() {
      const g = this.game, h = this.h, now = g.time;
      const bots = this.bots();
      for (const t of bots) {
        const o = this.orders.get(t);
        if (o.job && (now > o.job.until || (o.job.unit && !o.job.unit.alive) || (o.job.crate && o.job.crate.state !== 'dropped'))) o.job = null;
        if (o.job && o.job.kind === 'restore' && o.job.struct.alive) o.job = null;
        if (o.job && o.job.kind === 'repair' && (!h.lull || t.hp >= t.def.hp * 0.98)) o.job = null;
        if (o.job && o.job.kind === 'tremor' && !o.job.unit.yu.burrowed) o.job = null;
        if (o.job && (o.job.kind === 'nest' || o.job.kind === 'boss') && (!o.job.unit.alive || h.lull)) o.job = null;
      }
      const free = (t) => { const o = this.orders.get(t); return !o.job && !o.goal && o.mode !== 'hold'; };
      const nearestFree = (x, y, maxD, filter) => {
        let best = null, bd = maxD;
        for (const t of bots) {
          if (!free(t) || (filter && !filter(t))) continue;
          const d = U.dist(t.x, t.y, x, y);
          if (d < bd) { bd = d; best = t; }
        }
        return best;
      };
      const give = (t, job) => { if (t) this.orders.get(t).job = { until: now + 20, ...job }; return t; };
      const hunting = this.order === 'carriers';
      // In the lull: hurt tanks go to the repair yard.
      if (h.lull) {
        for (const t of bots) {
          const hurt = t.hp < t.def.hp * 0.85 || now < t.trackedUntil || now < t.engineUntil || now < t.gunUntil;
          if (hurt && free(t) && !h.repairUsed.has(t)) give(t, { kind: 'repair', x: h.map.bases[0].x, y: h.map.bases[0].y, until: now + 25 });
        }
      }
      for (const c of h.crates) {
        if (c.state !== 'dropped' || bots.some((t) => { const j = this.orders.get(t).job; return j && j.crate === c; })) continue;
        give(nearestFree(c.x, c.y, hunting ? 2000 : 900), { kind: 'crate', crate: c, x: c.x, y: c.y });
      }
      for (const e of h.seenBy0()) {
        if (!e.yu.crate) continue;
        const chasers = bots.filter((t) => { const j = this.orders.get(t).job; return j && j.unit === e; }).length;
        const want = hunting ? 3 : 1;
        for (let k = chasers; k < want; k++) give(nearestFree(e.x, e.y, hunting ? 2400 : 1100), { kind: 'chase', unit: e, x: e.x, y: e.y, until: now + 12 });
      }
      for (const s of h.structs) {
        if (s.alive || (s.kind !== 'gen' && s.kind !== 'light')) continue;
        if (bots.some((t) => { const j = this.orders.get(t).job; return j && j.struct === s; })) continue;
        const near = h.seenBy0().some((e) => U.dist(e.x, e.y, s.x, s.y) < 350);
        if (near) continue;
        const p = this.snap(s.x + (s.x < h.map.bases[0].x ? 45 : -45), s.y + 40);
        give(nearestFree(s.x, s.y, s.kind === 'gen' ? 1400 : 700), { kind: 'restore', struct: s, x: p.x, y: p.y, until: now + 15 });
      }
      for (const u of h.live) {
        if (!u.yu.burrowed) continue;
        if (!bots.some((t) => U.dist(t.x, t.y, u.x, u.y) < (u.yu.role.tremorSeen || 400)) && !(g.player && g.player.alive && U.dist(g.player.x, g.player.y, u.x, u.y) < 400)) continue;
        if (bots.some((t) => { const j = this.orders.get(t).job; return j && j.unit === u; })) continue;
        give(nearestFree(u.x, u.y, 700), { kind: 'tremor', unit: u, x: u.x, y: u.y, until: now + 10 });
      }
      // A nest left alone fills the field with Rushers: once one has been seen, a pair
      // goes out to burn it (not in the lull, and not while carriers are loose).
      if (!this.nests) this.nests = new Set();
      for (const u of h.live) if (u.yu.rooted && u.spottedUntil[0] >= now) this.nests.add(u);
      for (const n of [...this.nests]) if (!n.alive) this.nests.delete(n);
      if (!h.lull && !h.live.some((u) => u.yu.crate)) {
        for (const n of this.nests) {
          const have = bots.filter((t) => { const j = this.orders.get(t).job; return j && j.unit === n; }).length;
          const want = bots.length >= 4 ? 2 : 1;
          for (let k = have; k < want; k++) {
            const t = nearestFree(n.x, n.y, 1600, (b) => this.orders.get(b).role !== 'home');
            if (!t) break;
            const a = FM.atan2(t.y - n.y, t.x - n.x), p = this.snap(n.x + FM.cos(a) * 260, n.y + FM.sin(a) * 260);
            give(t, { kind: 'nest', unit: n, x: p.x, y: p.y, until: now + 40 });
          }
        }
      }
      // The boss wave: once the boss has been seen, the free bots (not the home guard)
      // go out to fight it rather than wait at their posts.
      const boss = h.boss && !h.boss.done ? h.boss.units.find((u) => u.alive) : null;
      if (boss && boss.spottedUntil[0] >= now - 20) {
        for (const t of bots) {
          if (!free(t) || this.orders.get(t).role === 'home' || U.dist(t.x, t.y, boss.x, boss.y) < 650) continue;
          give(t, { kind: 'boss', unit: boss, x: boss.x, y: boss.y, until: now + 8 });
        }
      }
      for (const t of bots) {
        const j = this.orders.get(t).job;
        if (j && j.unit && (j.kind === 'chase' || j.kind === 'tremor')) { j.x = j.unit.x; j.y = j.unit.y; }
        if (j && j.kind === 'boss') {
          // Stand off 380 px from it, on our side.
          const a = FM.atan2(t.y - j.unit.y, t.x - j.unit.x), p = this.snap(j.unit.x + FM.cos(a) * 380, j.unit.y + FM.sin(a) * 380);
          j.x = p.x; j.y = p.y;
        }
      }
    }

    orderFor(t) {
      const o = super.orderFor(t), raw = this.orders.get(t);
      o.post = raw.post;
      o.job = raw.job || null;
      o.mode = raw.mode;
      return o;
    }

    tagFor(t) {
      const o = this.orders.get(t);
      if (!o || !t.alive) return '';
      if (o.job) return { crate: 'returning a crate', restore: 'restoring power', chase: 'chasing a carrier', tremor: 'following a tremor', repair: 'repairing', nest: 'burning a nest', boss: 'after the boss' }[o.job.kind] || '';
      if (o.goal) return 'to marker';
      const bits = [];
      if (o.role === 'home') bits.push('home guard');
      else if (o.role === 'picket') bits.push('picket');
      else if (o.role === 'guard') bits.push('guarding power');
      if (o.byPlayer) bits.push(SS.squad.LANE_LABEL[o.lane]);
      if (o.mode !== 'auto') bits.push(o.mode);
      return bits.join(' · ');
    }

    // ---- The three new commander orders (each toggles back to Auto) -------------------

    setHarvestOrder(order) {
      this.order = this.order === order ? 'auto' : order;
      for (const o of this.orders.values()) { o.goal = null; if (o.job && o.job.kind !== 'repair') o.job = null; }
      const msg = {
        auto: 'Orders: back to our posts.', generators: 'Orders: guard the generators!', silos: 'Orders: hold the silos!', carriers: 'Orders: hunt down every carrier!',
      }[this.order];
      this.game.say(null, msg);
      this.nextUpdate = 0;
    }

    guardGenerators() { this.setHarvestOrder('generators'); }
    holdSilos() { this.setHarvestOrder('silos'); }
    huntCarriers() { this.setHarvestOrder('carriers'); }
  }

  // ---- The bot -----------------------------------------------------------------------------

  const DODGE_SHAPES = new Set(['line', 'circle', 'ring', 'cone']);

  class HarvestBot extends SS.BotController {
    constructor(tank, game) {
      super(tank, game);
      this.h = game.harvest;
      this.react = D.ALLY.react[game.difficulty[tank.team]] || 0.4;
      this.dodge = null;
    }

    // Lane routes aren't used here (posts are), and a farm map may have no lanes at all.
    buildRoute(laneName) {
      const lanes = this.game.map.lanes && this.game.map.lanes[this.tank.team];
      if (lanes && lanes[laneName]) return SS.BotController.prototype.buildRoute.call(this, laneName);
      const b = this.homePoint();
      return [{ x: b.x, y: b.y, s: 0, hold: false, base: true }];
    }

    firstRouteIndex() {
      const lanes = this.game.map.lanes && this.game.map.lanes[this.tank.team];
      return lanes && lanes[this.routeLane] ? SS.BotController.prototype.firstRouteIndex.call(this) : 0;
    }

    homePoint() { return this.game.map.bases[0]; }
    enemyPoint() { return this.squad ? this.squad.threatPoint() : { x: 1300, y: 1000 }; }
    fallbackPoint() { const c = this.squad.siloCentre(); return { x: c.x + 200, y: c.y }; }

    baseState(o) {
      if (o.leader) return 'follow';
      if (o.goal) return 'goto';
      if (o.job) return 'job';
      if (o.stance === 'hold' || o.mode === 'hold') return 'holdhere';
      return 'post';
    }

    // Rushers die to any ram, so heavies and mediums that ram to finish will ram them.
    estRam(e) {
      if (e.yu && e.yu.role.rammedDies) return 1e9;
      return SS.BotController.prototype.estRam.call(this, e);
    }

    // The spec's order: a screaming Screamer, a Bomber near a teammate, a carrier, a
    // rooting Hive seed, a Sapper on a generator, whatever is hurting a silo, then
    // the nearest. Each bot takes the first it can shoot.
    pickTarget(focus) {
      const g = this.game, t = this.tank, h = this.h, now = g.time;
      const ENG = D.ALLY.engage;
      const known = h.seenBy0().filter((e) => U.dist(t.x, t.y, e.x, e.y) < ENG);
      this.known = known;
      const tiers = [[], [], [], [], [], [], []];
      const mates = h.playerTanks();
      for (const e of known) {
        if ((this.ignore.get(e) || -99) > now) continue;
        const y = e.yu, r = y.role.id;
        let k = 6;
        if (r === 'screamer' && y.screaming) k = 0;
        else if (r === 'bomber' && mates.some((m) => U.dist(m.x, m.y, e.x, e.y) < 300)) k = 1;
        else if (y.crate) k = 2;
        else if ((r === 'hive' && !y.rooted) || r === 'pod') k = 3;   // (pods: "shoot them quickly")
        else if (r === 'sapper' && y.drilling && y.drilling.kind === 'gen') k = 4;
        else if (now - (y.lastSiloHit || -99) < 2) k = 5;
        tiers[k].push(e);
      }
      let best = null, blocked = null;
      if (focus && focus.alive && known.includes(focus) && this.squad && this.squad.focusByPlayer &&
          U.dist(t.x, t.y, focus.x, focus.y) < SS.bot.GUN_RANGE && g.lineClear(t.x, t.y, focus.x, focus.y, t, focus)) best = focus;
      for (let k = 0; k < tiers.length && !best; k++) {
        let bs = Infinity;
        for (const e of tiers[k]) {
          const d = U.dist(t.x, t.y, e.x, e.y);
          if (d > SS.bot.GUN_RANGE) continue;
          if (!g.lineClear(t.x, t.y, e.x, e.y, t, e)) { if (!blocked) blocked = e; continue; }
          let s = d + (e.hp / e.def.hp) * 120;
          if (e === this.target) s -= 140;
          if (e === focus) s -= 250;
          if (this.order.job && this.order.job.unit === e) s -= 500;
          if (this.quickVerdict(e) === 'red') s += 200;
          if (s < bs) { bs = s; best = e; }
        }
      }
      const cur = this.target;
      if (!best && cur && cur.alive && known.includes(cur) && (this.blockedSince === null || now - this.blockedSince < 1.5)) {
        best = cur;
        if (this.blockedSince === null) this.blockedSince = now;
      }
      if (best !== this.target) {
        this.target = best;
        this.acquiredAt = now;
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
      if (best) { this.targetSeenAt = now; this.lastKnown = { x: best.x, y: best.y }; }
    }

    act() {
      const g = this.game, it = this.intent, t = this.tank;
      it.fire = false;
      if (t.reloadLeft > 0) this.readySince = g.time;
      if (this.updateDodge()) { this.aimAndFire(); return; }
      if (this.updateRam()) { this.aimAndFire(); return; }
      if (g.time < this.unstickUntil) {
        it.throttle = -0.9 * this.unstickDir;
        it.steer = this.unstickSteer;
        this.aimAndFire();
        return;
      }
      this.checkStuck();
      switch (this.state) {
        case 'fight': this.actFight(); break;
        case 'move': this.actMove(); break;
        case 'follow': this.actFollow(); break;
        case 'goto': this.actGoTo(this.order.goal, 30); break;
        case 'job': this.actJob(); break;
        case 'holdhere': this.faceThreat(); break;
        default: this.actPost();
      }
      this.aimAndFire();
      this.avoidAllies();
    }

    // Ramming kills a Rusher outright: while the gun reloads, drive into one that is
    // close ahead (or reverse into one close behind).
    updateRam() {
      const g = this.game, t = this.tank, it = this.intent, now = g.time;
      const r = this.ramAt;
      if (r && now < r.until && r.e.alive) {
        const a = FM.atan2(r.e.y - t.y, r.e.x - t.x);
        const diff = U.angleDiff(r.rev ? a + Math.PI : a, t.angle);
        it.steer = U.clamp(diff * 3, -1, 1);
        it.throttle = r.rev ? -1 : 1;
        return true;
      }
      this.ramAt = null;
      const busy = t.def.weapon === 'mg' ? t.ammo < 1 : t.def.weapon === 'flame' ? t.reloadLeft > 0 : t.reloadLeft > 0.8;
      if (!busy || now < t.trackedUntil || now - (this.lastRam || -99) < 1.5) return false;
      for (const e of this.known) {
        if (!e.yu.role.rammedDies) continue;
        const d = U.dist(t.x, t.y, e.x, e.y);
        if (d > 130) continue;
        const off = U.angleDiff(FM.atan2(e.y - t.y, e.x - t.x), t.angle);
        const rev = Math.abs(off) > Math.PI * 0.7;
        if (Math.abs(off) > 0.9 && !rev) continue;
        this.lastRam = now;
        this.ramAt = { e, rev, until: now + 1 };
        this.h.stats.rams = (this.h.stats.rams || 0) + 1;
        return this.updateRam();
      }
      return false;
    }

    actPost() {
      const p = this.order.post;
      if (!p) { this.faceThreat(); return; }
      this.actGoTo(p, 40);
    }

    actJob() {
      const j = this.order.job, t = this.tank;
      if (!j) { this.faceThreat(); return; }
      if (j.kind === 'crate') { this.actGoTo({ x: j.crate.x, y: j.crate.y }, 14); return; }
      if (j.kind === 'repair') {
        const b = this.homePoint();
        if (U.dist(t.x, t.y, b.x, b.y) < b.r * 0.7) { this.faceThreat(); return; }
        this.actGoTo(b, 30);
        return;
      }
      this.actGoTo({ x: j.x, y: j.y }, j.kind === 'restore' ? 20 : 30);
    }

    // Read the telegraphs on the ground (after this level's reaction delay) and drive
    // out of a charge line, an acid circle, a blast ring or a spray cone.
    updateDodge() {
      const g = this.game, t = this.tank, h = this.h, now = g.time;
      if (this.dodge) {
        if (now < this.dodge.until && this.dodge.tg.live) {
          this.driveTo(this.dodge.x, this.dodge.y, false, this.dodge.rev);
          return true;
        }
        this.dodge = null;
      }
      if (now < t.trackedUntil) return false;
      const half = Math.max(t.def.len, t.def.wid) / 2;
      for (const tg of h.tgs) {
        if (!DODGE_SHAPES.has(tg.shape) || now - tg.t0 < this.react) continue;
        if (!h.inDanger(tg, t.x, t.y, half + 8)) continue;
        const p = this.dodgePoint(tg, half);
        if (!p) continue;
        const end = tg.land || tg.t0 + (tg.windup || 1);
        this.dodge = { x: p.x, y: p.y, rev: p.rev, tg, until: Math.max(end, now + 0.4) + 0.3 };
        h.stats.dodgeTries = (h.stats.dodgeTries || 0) + 1;
        this.driveTo(p.x, p.y, false, p.rev);
        return true;
      }
      // Standing in acid: drive out of the puddle.
      for (const pd of h.puddles) {
        if (now - pd.born < this.react || U.dist(t.x, t.y, pd.x, pd.y) > pd.r + half * 0.5) continue;
        const zone = { shape: 'circle', x: pd.x, y: pd.y, r: pd.r, live: true };
        const p = this.dodgePoint(zone, half);
        if (!p) continue;
        this.dodge = { x: p.x, y: p.y, rev: p.rev, tg: zone, until: now + 1.2 };
        this.driveTo(p.x, p.y, false, p.rev);
        return true;
      }
      return false;
    }

    // The quickest safe spot: along the hull forwards or backwards (no turning), or
    // straight out of the danger zone.
    dodgePoint(tg, half) {
      const g = this.game, t = this.tank, h = this.h, m = g.map;
      const cands = [];
      for (const d of [70, 110, 160]) {
        cands.push({ a: t.angle, d, rev: false });
        cands.push({ a: t.angle + Math.PI, d, rev: true });
      }
      if (tg.shape === 'line') {
        const dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, L = FM.hypot(dx, dy) || 1;
        const nx = -dy / L, ny = dx / L, side = ((t.x - tg.x) * nx + (t.y - tg.y) * ny) >= 0 ? 1 : -1;
        const need = (tg.w || 30) + half + 30;
        cands.push({ a: FM.atan2(ny * side, nx * side), d: need, rev: false }, { a: FM.atan2(-ny * side, -nx * side), d: need * 2, rev: false });
      } else {
        const a = FM.atan2(t.y - tg.y, t.x - tg.x);
        const need = (tg.r || 60) + half + 30 - U.dist(t.x, t.y, tg.x, tg.y);
        for (const da of [0, 0.6, -0.6]) cands.push({ a: a + da, d: Math.max(40, need), rev: false });
      }
      const speed = Math.max(30, t.def.speedF * 0.8), turn = t.def.hullTurn * DEG;
      let best = null, bc = Infinity;
      for (const c of cands) {
        const x = t.x + FM.cos(c.a) * c.d, y = t.y + FM.sin(c.a) * c.d;
        if (!m.walkable(x, y, g.navExtra) || !m.lineWalkable(t.x, t.y, x, y, g.navExtra)) continue;
        if (h.inDanger(tg, x, y, half + 4)) continue;
        const face = c.rev ? U.wrapAngle(c.a + Math.PI) : c.a;
        const cost = Math.abs(U.angleDiff(face, t.angle)) / turn + c.d / (c.rev ? speed * 0.5 : speed);
        if (cost < bc) { bc = cost; best = { x, y, rev: c.rev }; }
      }
      return best;
    }
  }

  SS.yield.HarvestSquad = HarvestSquad;
  SS.yield.HarvestBot = HarvestBot;
  SS.yield.ORDER_LABEL = ORDER_LABEL;
})();
