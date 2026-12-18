// The director: one per night. It plans each wave from a points budget, keeps
// a reserve for the Screamers' calls and for what it reads in the team, paces
// spawning by tension, and picks spawn points on unlit map edges out of sight.
// Every choice comes from its own seeded generator, so a seed replays the night.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  const D = SS.yieldData;
  const DR = D.DIRECTOR;
  const H = SS.yield.Harvest.prototype;
  const CELL = SS.map.CELL;

  // ---- Planning (pure: tests call it directly) ------------------------------------------
  // ctx: { n, budget, rng, available, newRoles, weights, size, packRange, elites,
  //        hardPlus, maxNests }. Returns the wave plan.

  function purchaseCost(roleId, n, elite) {
    const r = D.ROLES[roleId];
    return r.cost * n * (elite ? D.ELITE.cost : 1);
  }

  // The most points one role may take this wave: 40% of the budget, but always room
  // for one purchase (one pack or one unit), or small budgets could buy nothing.
  function roleCap(ctx, roleId) {
    const r = D.ROLES[roleId];
    const one = roleId === 'rusher' ? ctx.packRange[0] : r.cost;
    return Math.max(DR.maxShare * ctx.budget, one);
  }

  // Count caps: Lurkers and Screamers (small teams), Shieldbearers, Hive seeds.
  function countCap(ctx, roleId) {
    const small = ctx.size <= 2, large = ctx.size >= 6;
    if (roleId === 'shieldbearer') {
      if (small && !ctx.hardPlus) return 0;
      return (ctx.hardPlus ? 2 : 1) + (large ? 1 : 0);
    }
    if (roleId === 'lurker' || roleId === 'screamer') return small ? 1 : 99;
    if (roleId === 'hive') return ctx.maxNests;
    if (roleId === 'burrower' && small && ctx.n < 5) return 0;
    return 99;
  }

  function weightedPick(rng, items) {
    let sum = 0;
    for (const it of items) sum += it.w;
    if (sum <= 0) return null;
    let r = rng() * sum;
    for (const it of items) { r -= it.w; if (r <= 0) return it; }
    return items[items.length - 1];
  }

  // Buys within `left` points from `roles`, keeping every cap. Returns a purchase or null.
  function buyOne(ctx, tally, roles, weightOf, left) {
    const items = [];
    for (const id of roles) {
      const r = D.ROLES[id];
      if (!r || r.internal) continue;
      const pts = tally.points[id] || 0, cnt = tally.count[id] || 0;
      if (cnt >= countCap(ctx, id)) continue;
      let n = 1;
      if (id === 'rusher') {
        // Packs only: as big as the roll and the budget allow, never under the pack minimum.
        const [a, b] = ctx.packRange;
        n = Math.min(a + Math.floor(ctx.rng() * (b - a + 1)), Math.floor(left + 1e-9), Math.floor(roleCap(ctx, id) - pts + 1e-9));
        if (n < a) continue;
      }
      const cost = purchaseCost(id, n, false);
      if (cost > left + 1e-9) continue;
      if (pts + cost > roleCap(ctx, id) + 1e-9) continue;
      const w = weightOf(id);
      if (w > 0) items.push({ id, n, cost, w });
    }
    const it = weightedPick(ctx.rng, items);
    if (!it) return null;
    tally.points[it.id] = (tally.points[it.id] || 0) + it.cost;
    tally.count[it.id] = (tally.count[it.id] || 0) + (it.id === 'rusher' ? 1 : it.n);
    return { role: it.id, n: it.n, cost: it.cost, elites: 0 };
  }

  // Purchases into spawn groups of 3 to 8 points (a big unit may stand alone).
  function intoGroups(buys) {
    const groups = [];
    let cur = null;
    for (const b of buys) {
      if (!cur || cur.points + b.cost > DR.group[1] + 1e-9) { cur = { buys: [], points: 0 }; groups.push(cur); }
      cur.buys.push(b);
      cur.points += b.cost;
    }
    // Fold a group below 3 points into its neighbour where that stays within 8.
    for (let i = groups.length - 1; i > 0; i--) {
      const g = groups[i], p = groups[i - 1];
      if (g.points < DR.group[0] && p.points + g.points <= DR.group[1] + 1e-9) { p.buys.push(...g.buys); p.points += g.points; groups.splice(i, 1); }
    }
    return groups;
  }

  function planWave(ctx) {
    const rng = ctx.rng, budget = ctx.budget;
    const reserve = budget >= 10 ? Math.floor(budget * DR.reserveShare) : 0;
    let left = budget - reserve;
    const tally = { points: {}, count: {} };
    const avail = ctx.available.filter((id) => countCap(ctx, id) > 0);
    // The two biggest roles: weighted, with this wave's new roles likelier.
    const base = (id) => (ctx.weights[id] || 0) * (ctx.newRoles.includes(id) ? DR.newBoost : 1);
    const top = [];
    for (let k = 0; k < 2; k++) {
      const it = weightedPick(rng, avail.filter((id) => !top.includes(id)).map((id) => ({ id, w: base(id) })));
      if (it) top.push(it.id);
    }
    const buys = [];
    // A new role always shows up in its first wave (if it fits the budget at all).
    for (const id of ctx.newRoles) {
      if (!avail.includes(id)) continue;
      const b = buyOne(ctx, tally, [id], () => 1, left);
      if (b) { buys.push(b); left -= b.cost; }
    }
    const weightOf = (id) => base(id) * (top.includes(id) ? DR.topBoost : DR.otherWeight);
    const core = avail;
    // 20%: one surprise group of a third role.
    let surprise = null;
    if (rng() < DR.surprise) {
      const others = avail.filter((id) => !top.includes(id));
      const pick = weightedPick(rng, others.map((id) => ({ id, w: base(id) })));
      if (pick) {
        const b = buyOne(ctx, tally, [pick.id], () => 1, left);
        if (b) { b.surprise = true; buys.push(b); left -= b.cost; surprise = pick.id; }
      }
    }
    for (let guard = 0; guard < 200 && left > 0.999; guard++) {
      const b = buyOne(ctx, tally, core.filter((id) => id !== surprise), weightOf, left);
      if (!b) break;
      buys.push(b);
      left -= b.cost;
    }
    // Elites: upgrades bought from what is left (the reserve last).
    let spare = left + reserve, elitesLeft = ctx.elites;
    for (let k = 0; k < buys.length * 3 && elitesLeft > 0; k++) {
      const i = Math.floor(rng() * buys.length);
      const b = buys[i];
      const per = D.ROLES[b.role].cost * (D.ELITE.cost - 1);
      const n = b.role === 'rusher' ? 1 : b.n;
      if (b.elites >= n || per > spare + 1e-9 || tally.points[b.role] + per > roleCap(ctx, b.role) + 1e-9) continue;
      b.elites++;
      b.cost += per;
      tally.points[b.role] += per;
      spare -= per;
      elitesLeft--;
    }
    const reserveLeft = Math.min(reserve, spare);
    // Sort so the wave's two biggest roles come first, the surprise somewhere in the middle.
    const groups = intoGroups(buys.sort((a, b) => (top.includes(b.role) - top.includes(a.role))));
    const pts = {};
    for (const b of buys) pts[b.role] = (pts[b.role] || 0) + b.cost;
    const biggest = Object.keys(pts).sort((a, b) => pts[b] - pts[a]).slice(0, 2);
    const cost = buys.reduce((a, b) => a + b.cost, 0);
    return { groups, buys, reserve: reserveLeft, top: biggest.length ? biggest : top, surprise, cost, tally, budget };
  }

  // ---- The live director ----------------------------------------------------------------

  H.initDirector = function () {
    const g = this.g, o = this.opts;
    this.drng = U.makeRng(g.seed * 13 + 57);
    const ev = Object.keys(D.EVENTS);
    this.eventId = D.EVENTS[o.event] ? o.event : ev[Math.floor(this.drng() * ev.length)];
    const bossOpt = o.boss || 'reaper';
    this.bossId = bossOpt === 'bloat' ? 'bloat' : bossOpt === 'random' ? (this.drng() < 0.5 ? 'reaper' : 'bloat') : 'reaper';
    this.signals = { camping: false, spread: false, gunline: false, away: false, hurting: false };
    this.tension = 0;
    this.tensionHighFor = 0;
    this.tensionLowFor = 0;
    this.paused = false;
    this.speedLog = [];
    this.dmgTakenLog = [];
    this.dmgDealtLog = [];
    this.awayFor = 0;
    this.holdUntil = -99;
    this.readAt = 0;
    this.tensionAt = 0;
    this.lastTaken = 0;
    this.lastDealt = 0;
    this.packSeq = 0;
  };

  H.waveDef = function (n) { return D.WAVES[n - 1]; };

  H.waveBudget = function (n) {
    const w = this.waveDef(n);
    const b = w.budget * this.diff.budget * this.sizeRow.budget * (1 + D.WAVE_GROWTH * (n - 1)) * this.budgetTune();
    return Math.max(3, Math.round(b * 100) / 100);
  };

  H.availableRoles = function (n) {
    const out = [];
    for (let k = 0; k < n; k++) out.push(...D.WAVES[k].roles);
    return out;
  };

  H.roleWeights = function () {
    const w = { ...DR.weights };
    for (const [sig, roles] of Object.entries(DR.signals)) {
      if (sig === 'spread' && this.size === 1) continue;
      if (!this.signals[sig]) continue;
      for (const r of roles) if (w[r] != null) w[r] *= DR.signalBoost;
    }
    return w;
  };

  H.planContext = function (n, rng, budget) {
    const w = this.waveDef(n);
    let elites = 0;
    if (w.type !== 'probe') elites = Math.max(0, this.diff.elites + this.sizeRow.elites - (this.signals.hurting ? 1 : 0));
    return {
      n, budget, rng, available: this.availableRoles(n), newRoles: w.roles.slice(), weights: this.roleWeights(),
      size: this.size, packRange: this.sizeRow.pack, elites,
      hardPlus: this.enemyLevel === 'hard' || this.enemyLevel === 'insane' || this.enemyLevel === 'impossible',
      maxNests: Math.max(0, (this.size >= 6 ? DR.nestsLarge : DR.nests) - this.nestCount()),
    };
  };

  H.nestCount = function () {
    return this.live.filter((u) => u.yu.role.id === 'hive').length;
  };

  // Planned in the lull, so the forecast tells the truth.
  H.planNext = function (n) {
    const budget = n === 7 ? this.escortBudget() : this.waveBudget(n);
    const ctx = this.planContext(n, this.drng, budget);
    const plan = planWave(ctx);
    const w = this.waveDef(n);
    plan.n = n;
    plan.type = w.type;
    plan.label = w.label;
    plan.event = w.type === 'event' ? this.eventId : null;
    plan.boss = w.type === 'boss' ? this.bossId : null;
    plan.edge = this.pickEdge(plan.event === 'alledges');
    plan.ctx = ctx;
    this.nextPlan = plan;
    this.forecast = { n, type: w.type, label: w.label, top: plan.top, edge: plan.edge, event: plan.event, boss: plan.boss };
    this.sayForecast(plan);
    return plan;
  };

  H.escortBudget = function () {
    return this.waveBudget(7);
  };

  H.budgetTune = function () {
    return this.tune.budget * (D.TUNING.size[this.size] || 1);
  };

  H.pickEdge = function (all) {
    const edges = all ? this.layout.allEdges : this.layout.edges;
    return edges[Math.floor(this.drng() * edges.length)];
  };

  const EDGE_WORD = { north: 'from the north', south: 'from the south', east: 'from the east', west: 'from the west, behind us' };
  const plural = (id) => {
    const r = D.ROLES[id];
    if (!r) return id;
    return r.name === 'Hive seed' ? 'Hive seeds' : r.name + 's';
  };

  H.sayForecast = function (p) {
    const roles = p.top.map(plural);
    const list = roles.length === 2 ? `${roles[0]} and ${roles[1]}` : roles[0] || 'stragglers';
    let text;
    if (p.boss) text = `Boss wave: ${D.BOSSES[p.boss].name}, with ${list}.`;
    else if (p.event) text = `Event: ${D.EVENTS[p.event].name}. ${list}, ${EDGE_WORD[p.edge]}.`;
    else text = `${p.label}. ${list}, ${EDGE_WORD[p.edge]}.`;
    this.forecast.text = text;
    this.g.say(null, text);
  };

  // A wave starts: the planned groups queue up; survivors may come back as elites.
  H.beginWaveSpawns = function (plan) {
    const now = this.g.time;
    const w = this.wave;
    w.plan = plan;
    w.queue = plan.groups.map((gr) => ({ ...gr }));
    w.reserve = plan.reserve;
    w.spent = 0;
    w.budget = plan.budget;
    w.points = {};
    w.nextAt = now + 1;
    w.reserveAt = now + 45;
    w.spawnEnd = now + D.RULES.spawnWindow;
    this.stats.budgets[plan.n - 1] = plan.budget;
    // Mutation: each survivor of the last wave has a 50% chance to return as its elite.
    const back = [];
    for (const s of this.survivors || []) {
      if (back.length >= D.RULES.maxMutants) break;
      if (this.drng() < D.RULES.mutation) back.push(s);
    }
    this.survivors = [];
    if (back.length) {
      w.queue.unshift({ buys: back.map((s) => ({ role: s.role, n: 1, cost: 0, elites: 1, mutant: true })), points: 0, mutants: true });
      this.stats.mutants += back.length;
      this.g.say(null, `${back.length} that got away last wave ${back.length === 1 ? 'is' : 'are'} back, stronger.`);
    }
  };

  H.directorUpdate = function (dt) {
    const g = this.g, now = g.time, w = this.wave;
    this.sampleTeam(dt);
    if (now >= this.tensionAt) { this.tensionAt = now + DR.tensionEvery; this.updateTension(); }
    if (now >= this.readAt) { this.readAt = now + DR.readEvery; this.readTeam(); }
    if (!w || w.state !== 'wave') return;
    const open = now < w.spawnEnd;
    if (!open || !w.queue) return;
    if (this.paused || now < this.holdUntil) return;
    if (w.queue.length && now >= w.nextAt) {
      this.spawnGroup(w.queue.shift(), w.plan.edge);
      const n = Math.max(1, w.queue.length + (w.reserve >= 3 ? 1 : 0));
      const gap = U.clamp((w.spawnEnd - now - 10) / n, DR.every[0], DR.every[1]);
      w.nextAt = now + gap * (0.8 + this.drng() * 0.4);
    } else if (!w.queue.length && w.reserve >= 2 && now >= w.reserveAt && now >= w.nextAt) {
      // The reserve goes on whatever the team reading now favours.
      this.spendReserve(Math.min(w.reserve, 3 + this.drng() * 3));
      w.nextAt = now + DR.every[0] + this.drng() * (DR.every[1] - DR.every[0]);
    }
  };

  H.spendReserve = function (points) {
    const w = this.wave, ctx = w.plan.ctx;
    const tally = w.plan.tally;
    const live = { ...ctx, weights: this.roleWeights(), rng: this.drng, maxNests: Math.max(0, (this.size >= 6 ? DR.nestsLarge : DR.nests) - this.nestCount()) };
    const buys = [];
    let left = points;
    for (let guard = 0; guard < 10 && left >= 1; guard++) {
      const b = buyOne(live, tally, live.available, (id) => live.weights[id] || 0, left);
      if (!b) break;
      buys.push(b);
      left -= b.cost;
    }
    const spent = points - left;
    w.reserve -= spent;
    if (buys.length) this.spawnGroup({ buys, points: spent, reserve: true }, this.pickEdge(w.plan.event === 'alledges'));
  };

  // The Screamer's call: up to 6 points of Rushers and Bombers from the reserve, from
  // the nearest edge, heading for the scream.
  H.callPack = function (x, y, points, packs) {
    const w = this.wave;
    if (!w || w.state !== 'wave') return;
    for (let p = 0; p < packs; p++) {
      const pts = Math.min(points, w.reserve);
      if (pts < 2) break;
      const tally = w.plan.tally;
      const ctx = { ...w.plan.ctx, rng: this.drng, packRange: [2, Math.max(2, Math.min(6, Math.floor(pts)))] };
      const buys = [];
      let left = pts;
      for (let guard = 0; guard < 6 && left >= 2; guard++) {
        const b = buyOne(ctx, tally, ['rusher', 'bomber'].filter((r) => ctx.available.includes(r) || r === 'rusher'), () => 1, left);
        if (!b) break;
        buys.push(b);
        left -= b.cost;
      }
      const spent = pts - left;
      if (!spent) break;
      w.reserve -= spent;
      const edge = this.nearestEdge(x, y);
      this.spawnGroup({ buys, points: spent, call: true, towards: { x, y } }, edge);
    }
    this.g.say(null, 'Scream heard: more are coming to it!');
  };

  H.nearestEdge = function (x, y) {
    const m = this.map, edges = this.spawnEdges();
    let best = edges[0], bd = Infinity;
    for (const e of edges) {
      const d = e === 'north' ? y : e === 'south' ? m.H - y : e === 'east' ? m.W - x : x;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };

  H.spawnEdges = function () {
    return this.wave && this.wave.plan && this.wave.plan.event === 'alledges' ? this.layout.allEdges : this.layout.edges;
  };

  // Role-preferred edges: a Sapper's nearest a generator, a Burrower's nearest its silo,
  // a Screamer's nearest its weakest sector.
  H.edgeFor = function (roleId, fallback) {
    if (roleId === 'sapper') { const s = this.gens.find((k) => k.alive) || this.gens[0]; return this.nearestEdge(s.x, s.y); }
    if (roleId === 'burrower') { const s = this.silos.find((k) => k.alive) || this.silos[0]; return this.nearestEdge(s.x, s.y + (this.drng() < 0.5 ? -1 : 1)); }
    if (roleId === 'screamer') { const p = this.weakestSector(); return this.nearestEdge(p.x, p.y); }
    return fallback;
  };

  H.spawnGroup = function (group, edge) {
    const g = this.g, w = this.wave;
    const lead = group.buys[0] ? group.buys[0].role : 'rusher';
    const e = group.mutants ? edge : this.edgeFor(lead, this.drng() < 0.7 ? edge : this.pickEdge(w && w.plan && w.plan.event === 'alledges'));
    const pt = this.spawnPoint(e) || this.spawnPoint(this.pickEdge(true)) || null;
    if (!pt) { if (w) { w.queue && w.queue.unshift(group); w.nextAt = g.time + 2; } return false; }
    const units = [];
    let shield = null;
    for (const b of group.buys) {
      const role = D.ROLES[b.role];
      const n = b.n;
      let pack = null;
      if (b.role === 'rusher') pack = { id: ++this.packSeq, members: [], alpha: null };
      for (let i = 0; i < n; i++) {
        const a = (i / Math.max(1, n)) * U.TAU + this.drng();
        const r = n > 1 ? 26 + 8 * Math.sqrt(i) : 0;
        const p = this.openPoint(pt.x + FM.cos(a) * r, pt.y + FM.sin(a) * r);
        const elite = i < b.elites;
        let extra = null;
        if (elite) {
          if (b.role === 'rusher') extra = this.drng() < 0.5 ? 'alpha' : 'drummer';
          else if (b.role === 'brute') extra = 'bloated';
          else if (b.role === 'screamer') extra = 'matriarch';
        }
        const burrowed = b.role === 'burrower';
        const u = this.spawnUnit(b.role, p.x, p.y, { elite, extra, pack, mutant: !!b.mutant, burrowed, yu: { ring: role.slots || null } });
        if (pack) { pack.members.push(u); if (extra === 'alpha') pack.alpha = u; }
        if (b.role === 'shieldbearer') shield = u;
        units.push(u);
      }
      if (w && !b.mutant) w.points[b.role] = (w.points[b.role] || 0) + b.cost;
    }
    // Escorts: up to six Rushers, Spitters or Bombers take slots behind a Shieldbearer.
    if (shield) {
      let k = 0;
      for (const u of units) {
        if (u === shield || !D.ROLES.shieldbearer.escortRoles.includes(u.yu.role.id) || k >= D.ROLES.shieldbearer.escorts) continue;
        u.yu.escortOf = shield;
        u.yu.escortSlot = k++;
      }
    }
    if (group.towards) for (const u of units) u.yu.callPoint = group.towards;
    if (w && !group.mutants) w.spent += group.points;
    if (w) this.stats.spent[w.n - 1] = w.spent;
    g.emit('ygroup', { x: pt.x, y: pt.y, edge: e, n: units.length });
    return true;
  };

  // A spawn point on an edge: open ground, unlit, out of every player tank's view
  // and at least 900 px from each of them.
  H.spawnPoint = function (edge) {
    const m = this.map, g = this.g, inset = 45, players = this.playerTanks();
    const pts = [];
    const step = 50;
    if (edge === 'north' || edge === 'south') { for (let x = 80; x < m.W - 80; x += step) if (this.inSpan(edge, x)) pts.push({ x, y: edge === 'north' ? inset : m.H - inset }); }
    else for (let y = 80; y < m.H - 80; y += step) if (this.inSpan(edge, y)) pts.push({ x: edge === 'west' ? inset : m.W - inset, y });
    const ok = pts.filter((p) => {
      if (!m.walkable(p.x, p.y) || this.isLit(p.x, p.y)) return false;
      for (const t of players) {
        const d = U.dist(t.x, t.y, p.x, p.y);
        if (d < DR.spawnMinDist) return false;
        if (d < t.def.view * this.viewMul && !m.segBlocked(t.x, t.y, p.x, p.y)) return false;
      }
      return true;
    });
    if (!ok.length) return null;
    return ok[Math.floor(this.drng() * ok.length)];
  };

  // ---- Reading the team (every 10 s) and tension (every 1 s) ---------------------------

  H.sampleTeam = function (dt) {
    const g = this.g;
    this.sampleAcc = (this.sampleAcc || 0) + dt;
    if (this.sampleAcc < 1) return;
    this.sampleAcc -= 1;
    const tanks = this.playerTanks();
    let sp = 0;
    for (const t of tanks) sp += FM.hypot(t.vx, t.vy);
    this.speedLog.push(tanks.length ? sp / tanks.length : 0);
    if (this.speedLog.length > 30) this.speedLog.shift();
    let taken = 0, dealt = 0;
    for (const t of g.tanks) if (t.team === 0) { taken += t.stats.dmgTaken; dealt += t.stats.dmg; }
    this.dmgTakenLog.push(taken - this.lastTaken);
    this.dmgDealtLog.push(dealt - this.lastDealt);
    this.lastTaken = taken; this.lastDealt = dealt;
    if (this.dmgTakenLog.length > 20) this.dmgTakenLog.shift();
    if (this.dmgDealtLog.length > 60) this.dmgDealtLog.shift();
    const home = this.silos[0];
    this.awayFor = tanks.some((t) => U.dist(t.x, t.y, home.x, home.y + (this.silos.length > 2 ? 130 : 65)) < 500) ? 0 : this.awayFor + 1;
    // Per tank: how long it has crawled under 10 px/s, and how much damage it has dealt lately.
    for (const t of g.tanks) {
      if (t.team !== 0) continue;
      t.heat = (t.heat || 0) * FM.exp(-1 / 15) + (t.stats.dmg - (t.lastDmgSample || 0));
      t.lastDmgSample = t.stats.dmg;
    }
  };

  H.readTeam = function () {
    const g = this.g, S = this.signals, tanks = this.playerTanks();
    const avg = this.speedLog.length >= 10 ? this.speedLog.reduce((a, b) => a + b, 0) / this.speedLog.length : 99;
    S.camping = tanks.length > 0 && avg < 20;
    if (tanks.length >= 2 && this.size > 1) {
      let s = 0;
      for (const t of tanks) {
        let nd = Infinity;
        for (const o of tanks) if (o !== t) nd = Math.min(nd, U.dist(t.x, t.y, o.x, o.y));
        s += nd;
      }
      S.spread = s / tanks.length > 500;
    } else S.spread = false;
    let nominal = 0;
    for (const t of tanks) nominal += SS.data.dpm(t.def);
    const dealt = this.dmgDealtLog.reduce((a, b) => a + b, 0) * (60 / Math.max(1, this.dmgDealtLog.length));
    S.gunline = tanks.length > 0 && dealt > nominal * 0.5;
    S.away = this.awayFor >= 20;
    let hp = 0, max = 0;
    for (const t of g.tanks) if (t.team === 0) { hp += t.alive ? t.hp : 0; max += t.def.hp; }
    const hurting = hp < max * 0.4;
    if (hurting && !S.hurting) this.holdUntil = g.time + DR.hurtingHold;
    S.hurting = hurting;
  };

  H.updateTension = function () {
    const g = this.g;
    let max = 0;
    for (const t of g.tanks) if (t.team === 0) max += t.def.hp;
    const taken = this.dmgTakenLog.reduce((a, b) => a + b, 0);
    let s = (60 * taken) / Math.max(1, max * 0.25);
    const home = this.silos[0];
    for (const u of this.live) {
      if (U.dist(u.x, u.y, home.x, home.y) < 600) s += 5;
      if (u.yu.crate) s += 10;
    }
    this.tension = U.clamp(s, 0, 100);
    if (this.tension > DR.tensionHigh) this.tensionHighFor++; else this.tensionHighFor = 0;
    if (this.tension < DR.tensionLow) this.tensionLowFor++; else this.tensionLowFor = 0;
    if (!this.paused && this.tensionHighFor >= DR.tensionHighFor) { this.paused = true; this.stats.pauses = (this.stats.pauses || 0) + 1; }
    if (this.paused && this.tension < DR.tensionResume) this.paused = false;
    const w = this.wave;
    if (w && w.state === 'wave' && this.tensionLowFor >= DR.tensionLowFor && w.queue && w.queue.length) {
      w.nextAt = Math.min(w.nextAt, g.time);
      this.tensionLowFor = 0;
    }
  };

  // ---- Screamer sectors --------------------------------------------------------------
  // The ground round the base in 8 sectors; the weakest has the fewest tanks, the most
  // broken barricades, and is furthest from the team.

  H.weakestSector = function () {
    const b = this.map.bases[0], tanks = this.playerTanks();
    let best = null, bs = -Infinity;
    for (let k = 0; k < 8; k++) {
      const a = (k * U.TAU) / 8 + U.TAU / 16;
      const x = b.x + FM.cos(a) * 700, y = b.y + FM.sin(a) * 700;
      if (x < 60 || y < 60 || x > this.map.W - 60 || y > this.map.H - 60) continue;
      let near = 0, far = Infinity;
      for (const t of tanks) {
        const d = U.dist(t.x, t.y, x, y);
        if (d < 600) near++;
        far = Math.min(far, d);
      }
      const broken = this.barricades.filter((s) => !s.alive && U.dist(s.x, s.y, x, y) < 600).length;
      const sc = -near * 100 + broken * 40 + Math.min(far, 1500) * 0.1;
      if (sc > bs) { bs = sc; best = { x, y, k }; }
    }
    return best || { x: b.x + 700, y: b.y, k: 0 };
  };

  // Where a Screamer screams from: the edge of the weakest sector, away from every tank.
  H.screamPoint = function (t) {
    const sec = this.weakestSector();
    for (let tries = 0; tries < 8; tries++) {
      const j = (t.yu.rng() - 0.5) * 240;
      const p = this.openPoint(sec.x + j, sec.y - j);
      if (this.playerTanks().every((k) => U.dist(k.x, k.y, p.x, p.y) > 460)) return p;
    }
    return this.openPoint(sec.x, sec.y);
  };

  SS.yield.director = { planWave, buyOne, roleCap, countCap, intoGroups, purchaseCost };
})();
