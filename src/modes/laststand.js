// Last Stand (22 Nov 2026): endless waves of bots from the enemy base, each one a level
// harder than the last. How many can you survive? A team battle underneath (see
// src/modes/modes.js for the hooks) on the garage's team map, with base capture off.
//
//   Your side: just you, or you and 2 or 4 teammates at the garage's level for your
//     team (opts.vopts.mates: 0, 2 or 4).
//   Waves drive out of the enemy base: wave 1 is Easy, then Normal, Hard, Insane and
//     Impossible, smaller than your team at first (RULES.first). After wave 5 every
//     wave is Impossible with one tank more (up to a cap), and from wave 7 (tier I
//     battles) one more of them is a tier II tank each wave. A wave that loses track of
//     your team comes looking for it, and one your team can't find gets marked.
//   Between waves: a 10 s break. Your team repairs three quarters of its missing hit
//     points (alone, all of them), teammates destroyed in the wave come back at your
//     base, and your teammates fall back to the start of their lanes, so the next wave
//     meets them mid-map instead of driving out on top of them. The old wave's wrecks go
//     when the next wave arrives (its tanks take their places and ids in game.tanks).
//   The run ends when you are destroyed (or leave, or after an hour). The score is
//     waves cleared, then kills, then damage; your best per map and team size is kept
//     in the save (store.lastStand). Credits are three quarters of the ordinary rates
//     plus a sum a wave, and only badges about a moment or your aim count.
//
// The battle code comes first: Node-safe and deterministic (game.rng, and bot and squad
// generators seeded from the battle's seed). The screens' hooks come after it.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  SS.modes = SS.modes || {};

  const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
  const MATES = [0, 2, 4];               // the garage's choice: teammates beside you
  // Tuned with a bot in your seat (see Last Stand in the README): a level a wave is a
  // steep climb (a Normal team beats a Hard one 5v5 about 8% of the time), so the first
  // waves are smaller than your team, and Impossible at wave 5 or 6 is the usual wall.
  const RULES = {
    breakTime: 10,          // seconds between waves
    repair: { 1: 1, 3: 0.75, 5: 0.75 },   // share of their missing hit points your tanks get back after a wave (alone: all)
    reviveHp: 1,            // destroyed teammates come back with this share of their hit points
    // Tanks in waves 1 to 5, by your team's size; after that one more a wave, up to the cap.
    first: { 1: [1, 1, 1, 1, 1], 3: [2, 2, 2, 2, 2], 5: [2, 3, 3, 3, 3] },
    cap: { 1: 4, 3: 7, 5: 10 },
    tier2From: 7,           // tier I battles: one tier II tank from this wave, one more each wave after
    seekAfter: 40,          // a wave out this long (s)...
    seekQuiet: 15,          // ...that hasn't seen your team for this long comes looking (see seek)
    markQuiet: 20, markEvery: 10, markFor: 3,   // your team blind this long: the wave is marked (see seek)
    hold: 0,                // battle time until which a wave's bots wait at hold points (see hurry)
    maxTime: 3600,          // a run stops after an hour (the battle's time limit)
  };
  // Credits: three quarters of an ordinary battle's rates, plus a sum for every wave
  // cleared, and no victory bonus (a run always ends in defeat). With a bot in your seat
  // that is about 600 a minute, under the 750 of an ordinary Normal 5v5 (1,070 against
  // Easy), so a run is never the quicker way to tier II.
  const PAY = { rate: 0.75, wave: 100 };
  // Badges that still mean something over a run: moments and aim, not totals.
  const BADGES = ['giant', 'ram', 'chain', 'aim', 'opener'];

  const levelOf = (n) => LEVELS[Math.min(Math.max(1, n), LEVELS.length) - 1];
  const capOf = (team) => RULES.cap[team] || team + 5;
  const repairOf = (team) => (typeof RULES.repair === 'number' ? RULES.repair : RULES.repair[team] != null ? RULES.repair[team] : 0.75);
  function sizeOf(n, team) {
    const f = RULES.first[team] || [team];
    return n <= f.length ? f[n - 1] : Math.min(capOf(team), f[f.length - 1] + n - f.length);
  }
  const tier2Of = (n, size, tier) => (tier >= 2 || n < RULES.tier2From ? 0 : Math.min(size, n - RULES.tier2From + 1));
  const matesOf = (v) => (MATES.includes(+v) ? +v : 4);
  const label = (lv) => (SS.DIFFICULTY && SS.DIFFICULTY[lv] ? SS.DIFFICULTY[lv].label : lv);
  const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

  // ---- The run (game.vmode) -------------------------------------------------------

  class Run {
    constructor(game) {
      this.game = game;
      this.wave = 1;
      this.state = 'wave';        // 'wave' (enemies out) or 'break' (between waves)
      this.breakEnd = 0;
      this.cleared = 0;           // waves cleared
      this.waveStart = 0;         // battle time the current wave began
      this.waveTimes = [];        // how long each cleared wave took (s)
      this.killed = 0;            // enemy tanks destroyed in the run
      this.lost = 0;              // teammates destroyed
      this.returned = 0;          // teammates back at your base after a wave
      this.repaired = 0;          // hit points repaired between waves (your team)
      this.markAt = 0;            // next time the wave may be marked for your team (see seek)
      this.marked = 0;            // the last wave the radio said so in
      this.biggest = 0;
      // Wave 1 takes the place of the enemy team the battle set up (its tanks are the
      // last in game.tanks, so any it doesn't need can simply go).
      this.startWave(1);
    }

    // A wave comes on: its bots don't wait at their lanes' hold points as they would at
    // the start of a battle (that wait is measured from the battle's start, so only
    // wave 1 would have it anyway).
    hurry() {
      for (const t of this.game.tanks) if (t.team === 1 && t.controller && t.controller.pushTime != null) t.controller.pushTime = RULES.hold;
    }

    enemiesLeft() {
      let n = 0;
      for (const t of this.game.tanks) if (t.team === 1 && t.alive) n++;
      return n;
    }

    update() {
      const g = this.game;
      if (this.state === 'wave') {
        if (!this.enemiesLeft()) this.startBreak();
        else if (g.tick % 120 === 0) this.seek();
      } else if (g.time >= this.breakEnd) this.startWave(this.wave + 1);
    }

    // With no base to capture, a wave that loses track of your team would sit in your
    // base (where its lanes end) while yours sits in theirs. So once a wave has been out
    // for RULES.seekAfter seconds and none of it has seen any of your team for
    // RULES.seekQuiet, every tank of it with nothing else to do heads for the nearest of
    // your tanks. Checked every 2 s; while it can see you its squad brain leads.
    // The other way round: once your team has seen none of the wave for RULES.markQuiet
    // seconds, its tanks are marked (spotted for your team) for RULES.markFor seconds
    // every RULES.markEvery, so a hidden or stuck straggler can't stall the run.
    seek() {
      const g = this.game, sq = g.squads && g.squads[1];
      if (!sq) return;
      const out = g.time - this.waveStart > RULES.seekAfter;
      if (out && g.time - g.teamLastSpot[0] > RULES.markQuiet && g.time >= this.markAt) {
        this.markAt = g.time + RULES.markEvery;
        for (const e of g.tanks) {
          if (e.team !== 1 || !e.alive) continue;
          e.spottedUntil[0] = Math.max(e.spottedUntil[0], g.time + RULES.markFor);
          g.remember(0, e);
        }
        if (this.marked !== this.wave) {
          this.marked = this.wave;
          g.say(null, "We've lost them. Marking the last enemies on the map.");
        }
      }
      const quiet = out && g.time - g.teamLastSpot[1] > RULES.seekQuiet;
      for (const t of sq.bots()) {
        const o = sq.orders.get(t);
        if (!o) continue;
        if (!quiet) { if (o.goal && o.goal.seek) o.goal = null; continue; }
        if (o.defend || (o.goal && !o.goal.seek)) continue;
        let best = null, bd = Infinity;
        for (const e of g.tanks) {
          if (e.team !== 0 || !e.alive) continue;
          const d = U.dist(t.x, t.y, e.x, e.y);
          if (d < bd) { bd = d; best = e; }
        }
        o.goal = best ? { x: best.x, y: best.y, seek: true } : null;
      }
    }

    onKill(victim) {
      if (victim.team === 1) this.killed++;
      else if (victim !== this.game.player) this.lost++;
    }

    checkEnd() {
      const g = this.game, me = g.player;
      const down = me ? !me.alive : !g.tanks.some((t) => t.team === 0 && t.alive);
      // Leaving hands your tank to a bot (main.js), which would play the run on for you.
      const why = down ? 'fallen' : g.playerBot ? 'left' : g.time >= g.battleTime ? 'time' : null;
      if (!why) return null;
      return { winner: why === 'time' ? 0 : 1, reason: why, time: Math.max(0, g.time), laststand: this.snapshot() };
    }

    // The replay timeline's last line (replay.js Scan).
    endText(r) {
      const lv = label(levelOf(this.wave)), done = `${this.cleared} ${this.cleared === 1 ? 'wave' : 'waves'} cleared`;
      if (r.reason === 'time') return `Held out for the hour: ${done}`;
      return `${r.reason === 'left' ? 'Left the run' : this.game.player ? 'You were destroyed' : 'Your team was destroyed'} in wave ${this.wave} (${lv}), ${done}`;
    }

    // What the results, the pause menu and saved replays show.
    snapshot() {
      const g = this.game;
      return {
        wave: this.wave, cleared: this.cleared, level: levelOf(this.wave), state: this.state,
        killed: this.killed, lost: this.lost, returned: this.returned, repaired: this.repaired,
        team: g.teamSize, mates: g.teamSize - 1, map: g.map.id, ally: g.difficulty[0], biggest: this.biggest,
        waveTimes: this.waveTimes.slice(),
      };
    }

    // ---- Between waves ----

    startBreak() {
      const g = this.game, sq = g.squads && g.squads[0];
      this.cleared = this.wave;
      this.waveTimes.push(Math.round((g.time - this.waveStart) * 10) / 10);
      this.state = 'break';
      this.breakEnd = g.time + RULES.breakTime;
      for (const t of g.tanks) {
        if (t.team !== 0) continue;
        if (t.alive) {
          const before = t.hp;
          g.heal(t, (t.def.hp - t.hp) * repairOf(g.teamSize), 'repair');
          this.repaired += t.hp - before;
        } else if (t !== g.player) this.revive(t);
      }
      this.rebuildNav();
      // Teammates fall back to the start of their lanes (not ones you have given orders to).
      // Your own tank's order counts only when a bot drives it (the tools' runs).
      if (sq) {
        for (const [t, o] of sq.orders) {
          if (!t.alive || t.team !== 0 || o.goal || o.byPlayer || o.mode !== 'auto') continue;
          if (t === g.player && !(SS.BotController && t.controller instanceof SS.BotController)) continue;
          const p = g.map.lanes[0][o.lane] && g.map.lanes[0][o.lane].points[0];
          if (p) o.goal = { x: p.x, y: p.y, ls: true };
        }
      }
      g.say(null, `Wave ${this.wave} cleared. Repairing. Next wave in ${RULES.breakTime} s.`);
      g.emit('vline', { kind: 'cap', team: 0, text: `Wave ${this.wave} cleared` });
    }

    // A destroyed teammate back at your base: a fresh tank of the same model, keeping
    // its name, lane and stats for the run.
    revive(t) {
      const g = this.game;
      const order = g.teamSize === 5 ? [0, 1, 2, 3, 4] : g.teamSize === 3 ? [3, 1, 2] : [3];
      const home = g.map.spawns[0], first = home[order[t.slot]] || home[0];
      const sp = this.freeSpot([first, ...home, ...this.rows(home, 1)], [t]) || first;
      const fresh = new SS.sim.Tank(g, t.def, 0, t.slot, { x: sp.x, y: sp.y, angle: sp.angle || 0 }, t.name, false);
      const keep = { id: t.id, stats: t.stats, lane: t.lane, buddyLeader: t.buddyLeader || null };
      delete t.cause; delete t.lastHitBy; delete t.flameHit;
      Object.assign(t, fresh, keep);
      t.hp = Math.max(1, Math.round(t.def.hp * RULES.reviveHp));
      if (SS.BotController) t.controller = new SS.BotController(t, g);
      this.returned++;
    }

    // ---- A new wave ----

    startWave(n) {
      const g = this.game, sq = g.squads && g.squads[0];
      this.wave = n;
      this.state = 'wave';
      this.waveStart = g.time;
      const size = sizeOf(n, g.teamSize);
      this.biggest = Math.max(this.biggest, size);
      // The last wave's tanks make way: their slots (and ids) go to the new wave's.
      const old = g.tanks.filter((t) => t.team === 1).map((t) => t.id);
      const gone = new Set(old);
      this.rebuildNav(gone);
      const spawns = this.enemySpawns(size, gone);
      const defs = this.roll(n, size);
      const used = new Set(g.tanks.filter((t) => !gone.has(t.id)).map((t) => t.name));
      const names = SS.data.BOT_NAMES.filter((x) => !used.has(x));
      for (let i = 0; i < size; i++) {
        const name = names.length ? names.splice(Math.floor(g.rng() * names.length), 1)[0] : `Raider ${i + 1}`;
        const t = new SS.sim.Tank(g, defs[i], 1, i, spawns[i], name, false);
        t.lane = 'centre';
        if (i < old.length) { t.id = old[i]; g.tanks[old[i]] = t; }
        else g.tanks.push(t);
      }
      // Only wave 1 can be smaller than the team before it (the battle's own enemy team).
      if (old.length > size && old.slice(size).every((id) => id >= g.tanks.length - (old.length - size))) g.tanks.length -= old.length - size;
      // What the team knew about the last wave (by tank id) is out of date.
      for (const m of g.memory) m.clear();
      if (sq) {
        sq.seen.clear();
        sq.huntGaveUp = null;
        if (!sq.focusByPlayer) sq.focus = null;
        for (const o of sq.orders.values()) if (o.goal && o.goal.ls) o.goal = null;
      }
      this.brief(n);
      const lv = label(levelOf(n)), t2 = tier2Of(n, size, g.tier);
      g.say(null, `Wave ${n}: ${lv}. ${size} ${size === 1 ? 'tank' : 'tanks'}${t2 ? `, ${t2} of them tier II` : ''}, from their base.`);
      g.emit('vline', { kind: 'plan', team: 1, text: `Wave ${n}: ${lv}, ${size} ${size === 1 ? 'tank' : 'tanks'}${t2 ? ` (${t2} tier II)` : ''}` });
    }

    // The enemy team's squad brain and bots at the wave's level. Each wave gets its own
    // personalities: the squad and the bots seed their generators from the battle's seed
    // (and the tank's id), so the seed is varied by the wave number while they're made.
    brief(n) {
      const g = this.game, seed = g.seed;
      g.difficulty[1] = levelOf(n);
      g.seed = (seed + n * 7919) >>> 0;
      try {
        if (g.squads && SS.Squad) g.squads[1] = new SS.Squad(g, 1);
        if (SS.BotController) for (const t of g.tanks) if (t.team === 1) t.controller = new SS.BotController(t, g);
      } finally { g.seed = seed; }
      this.hurry();
    }

    // The wave's tanks: classes in the team-battle mix (a heavy, two mediums, a light and
    // a tank destroyer, shuffled, then again for bigger waves), tier II in some slots.
    roll(n, size) {
      const g = this.game, D = SS.data, cls = [];
      while (cls.length < size) {
        const pool = D.COMPOSITION.slice();
        while (pool.length && cls.length < size) cls.push(pool.splice(Math.floor(g.rng() * pool.length), 1)[0]);
      }
      const t2 = new Set(), k = tier2Of(n, size, g.tier), slots = [...Array(size).keys()];
      while (t2.size < k) t2.add(slots.splice(Math.floor(g.rng() * slots.length), 1)[0]);
      return cls.map((c, i) => g.rng.pick(D.byTier[t2.has(i) ? 2 : g.tier][c]));
    }

    // Rows of spawn points further in from the edge of the map than `list`.
    rows(list, k) {
      const mid = this.game.map.W / 2, out = [];
      for (let r = 1; r <= k; r++) for (const p of list) out.push({ x: p.x + Math.sign(mid - p.x) * 105 * r, y: p.y, angle: p.angle });
      return out;
    }

    enemySpawns(size, gone) {
      const g = this.game, base = g.map.spawns[1];
      const order = [3, 1, 2, 0, 4, 5, 6].filter((i) => i < base.length).map((i) => base[i]);
      const all = [...order, ...this.rows(order, 2)], picked = [];
      for (let i = 0; i < size; i++) {
        const p = this.freeSpot(all.filter((c) => !picked.includes(c)), null, gone, picked) || all[i % all.length];
        picked.push(p);
      }
      return picked.map((p) => ({ x: p.x, y: p.y, angle: Math.PI }));
    }

    // The first open spot in the list: open ground, away from live tanks and spots
    // already taken. `skip`: tanks to ignore; `gone`: ids being replaced.
    freeSpot(list, skip, gone, taken = []) {
      const g = this.game;
      for (const p of list) {
        if (!g.map.walkable(p.x, p.y, g.navExtra)) continue;
        if (taken.some((q) => U.dist(q.x, q.y, p.x, p.y) < 70)) continue;
        if (g.tanks.some((t) => t.alive && !(skip && skip.includes(t)) && !(gone && gone.has(t.id)) && U.dist(t.x, t.y, p.x, p.y) < 75)) continue;
        return p;
      }
      return null;
    }

    // Wrecks block paths (game.navExtra): recount them after revives and replacements.
    rebuildNav(gone) {
      const g = this.game;
      g.navExtra.fill(0);
      for (const t of g.tanks) {
        if (t.alive || (gone && gone.has(t.id))) continue;
        g.map.blockAround(g.navExtra, t.x, t.y, FM.hypot(t.def.len, t.def.wid) / 2);
      }
    }
  }

  // Credits for a run (also for saved results, from their snapshot).
  function earnings(g, t) {
    const s = t.stats, E = SS.sim.EARN, r = g.result, S = runOf(g);
    const ours = t.team === 0;
    const k = PAY.rate;
    const items = [
      ['Taking part', E.base],
      ['Damage dealt', s.dmg * E.dmg * k],
      ['Damage to enemies you spotted', s.spotDmg * E.spotDmg * k],
      ['Damage blocked by armour', s.blocked * E.blocked * k],
      ['Kills', s.kills * E.kill * k],
      ['Enemies spotted', s.spots * E.spot * k],
      ['Waves cleared', ours && S ? S.cleared * PAY.wave : 0],
      ['Survived the hour', ours && t.alive && r && r.reason === 'time' ? E.survive : 0],
    ].map(([l, v]) => ({ label: l, value: Math.round(v) })).filter((x) => x.value > 0);
    return { items, total: items.reduce((a, x) => a + x.value, 0) };
  }

  // The run's numbers: live, from the result, or from saved results (ui.js snapshotOf).
  function runOf(g) {
    if (!g) return null;
    if (g.vmode && g.vmode.snapshot) return g.vmode.snapshot();
    if (g.result && g.result.laststand) return g.result.laststand;
    return g.vsnap || null;
  }

  // ---- Bests (store.lastStand) -----------------------------------------------------
  // One per map and team size: most waves cleared, then kills, then damage.
  const bestKey = (map, mates) => `${map}:${mates}`;
  const better = (a, b) => !b || a.cleared > b.cleared || (a.cleared === b.cleared && (a.kills > b.kills || (a.kills === b.kills && a.dmg > b.dmg)));
  function bestOf(store, map, mates) {
    const all = (store && store.lastStand) || {};
    if (map) return all[bestKey(map, mates)] || null;
    let top = null;
    for (const [k, v] of Object.entries(all)) if (k.endsWith(':' + mates) && better(v, top)) top = { ...v, map: k.split(':')[0] };
    return top;
  }
  // Records this run if it beats the best; true if it did.
  function recordBest(store, S, me) {
    const all = store.lastStand || (store.lastStand = {});
    const run = { wave: S.wave, cleared: S.cleared, kills: me.stats.kills, dmg: me.stats.dmg, tank: me.def.id, ally: S.mates ? S.ally : null, at: new Date().toISOString() };
    const key = bestKey(S.map, S.mates), prev = all[key] || null;
    if (!better(run, prev)) return false;
    all[key] = run;
    return true;
  }

  // ---- Screens (browser only) --------------------------------------------------------

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mapName = (id) => (SS.data.MAPS[id] ? SS.data.MAPS[id].name : id);
  const teamText = (mates) => (mates ? `with ${mates} teammates` : 'alone');
  const bestText = (b) => `wave ${b.wave} (${b.cleared} cleared, ${b.kills} ${b.kills === 1 ? 'kill' : 'kills'})`;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // The line under the top bar, and a banner as each wave arrives.
  function drawHud(ctx, R, g, cx) {
    const L = g.vmode;
    if (!L || g.time < 0) return;
    const left = L.enemiesLeft();
    const text = L.state === 'break'
      ? `Wave ${L.cleared} cleared · Next wave in ${Math.max(1, Math.ceil(L.breakEnd - g.time))} s`
      : `Wave ${L.wave} · ${label(levelOf(L.wave))} · ${left} left`;
    ctx.save();
    ctx.font = `800 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 26, y = 96;
    ctx.fillStyle = L.state === 'break' ? 'rgba(30,52,30,0.78)' : 'rgba(60,20,16,0.72)';
    if (SS.render && SS.render.roundRect) { SS.render.roundRect(ctx, cx - w / 2, y - 12, w, 24, 8); ctx.fill(); }
    ctx.fillStyle = L.state === 'break' ? '#bfeaa8' : '#ffd8c8';
    ctx.fillText(text, cx, y + 1);
    // The new wave's banner, for 3 s (not over the countdown at the start).
    const age = g.time - L.waveStart;
    if (L.state === 'wave' && L.wave > 1 && age < 3) {
      const H = (R && R.h) || 600;
      ctx.globalAlpha = U.clamp((3 - age) / 0.6, 0, 1);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.font = `900 40px ${FONT}`;
      const by = H * 0.3;
      ctx.strokeText(`WAVE ${L.wave}`, cx, by);
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText(`WAVE ${L.wave}`, cx, by);
      ctx.font = `700 16px ${FONT}`;
      ctx.lineWidth = 3;
      const size = left || sizeOf(L.wave, g.teamSize);
      const sub = `${label(levelOf(L.wave))} · ${size} ${size === 1 ? 'tank' : 'tanks'}`;
      ctx.strokeText(sub, cx, by + 34);
      ctx.fillStyle = '#f2ead8';
      ctx.fillText(sub, cx, by + 34);
    }
    ctx.restore();
  }

  // Between waves, a ring on the enemy base: where the next wave comes from.
  function drawWorld(ctx, R, g) {
    const L = g.vmode;
    if (!L || L.state !== 'break') return;
    const b = g.map.bases[1], z = (R && R.cam && R.cam.zoom) || 1;
    const k = U.clamp((L.breakEnd - g.time) / RULES.breakTime, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(238,93,74,${0.35 + 0.4 * (1 - k)})`;
    ctx.lineWidth = 4 / z;
    ctx.setLineDash([14 / z, 10 / z]);
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 40 + 30 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // The results screen. For a new run it records the best; for saved results (`view`
  // set) the game is a stand-in rebuilt from the replay's snapshot, with no live run:
  // the run's numbers come from its snapshot (game.vsnap), or failing that from playing
  // the replay through once, or the screen shows what the tanks' own stats can say.
  function results(game, ui, view) {
    const doc = globalThis.document, me = game.player;
    if (!doc || !me) return;
    const $ = (id) => doc.getElementById(id);
    const r = game.result || {};
    let S = runOf(game);
    if (!S && view && view.replay && SS.replay && SS.replay.Scan) {
      try { const sc = new SS.replay.Scan(view.replay); sc.run(); S = runOf(sc.game); } catch (e) { S = null; }
      if (S) game.vsnap = S;
    }
    // Saved results: the stand-in game pays with the ordinary rates, so put ours back.
    if (view) {
      game.earnings = (t) => earnings(game, t);
      ui.lastEarned = game.earnings(me);
      $('res-credits-note').textContent = `Earned ${ui.lastEarned.total.toLocaleString()} credits`;
      if (ui.showTankStats) ui.showTankStats(me);
    }
    if (!S) {
      // Nothing to say which wave it was: just the run's length and your part in it.
      $('res-title').textContent = 'LAST STAND';
      $('res-title').className = 'res-title res-draw';
      $('res-reason').textContent = `${r.reason === 'left' ? 'You left the run' : r.reason === 'time' ? 'You held out for the whole hour' : 'You were destroyed'} after ${clock(r.time || 0)}.`;
      return;
    }
    const store = ui.store || {};
    const prev = bestOf(store, S.map, S.mates);
    let fresh = false;
    if (!view) {
      fresh = recordBest(store, S, me);
      const last = store.log && store.log[store.log.length - 1];
      if (last) { last.mode = 'laststand'; last.team = S.team; last.wave = S.wave; last.cleared = S.cleared; }
      // The replay list says how far the run got, not "Defeat".
      if (ui.lastReplay && ui.replayList && ui.saveReplayList) {
        try {
          const list = ui.replayList(), it = list.find((x) => x.created === ui.lastReplay.created);
          if (it) { it.outcome = `Wave ${S.wave}`; ui.saveReplayList(list); }
        } catch (e) { /* storage blocked: the list keeps its old label */ }
      }
      if (SS.saveSettings) SS.saveSettings(ui);
    }
    const best = fresh ? null : bestOf(store, S.map, S.mates) || prev;
    $('res-title').textContent = `WAVE ${S.wave} REACHED`;
    $('res-title').className = 'res-title ' + (fresh ? 'res-win' : 'res-draw');
    const how = r.reason === 'left' ? 'You left the run' : r.reason === 'time' ? 'You held out for the whole hour' : 'You were destroyed';
    const where = `${mapName(S.map)}, ${teamText(S.mates)}`;
    const bestLine = fresh ? `New best on ${where}!` : best ? `Your best on ${where}: ${bestText(best)}.` : '';
    $('res-reason').textContent = `${how} in wave ${S.wave} (${label(S.level)}) after ${clock(r.time || game.time || 0)}. ` +
      `${S.cleared} ${S.cleared === 1 ? 'wave' : 'waves'} cleared.${S.mates ? ` ${label(S.ally)} teammates.` : ''} ${bestLine}`;
    const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
    const st = me.stats;
    $('res-tiles').innerHTML = [
      tile(S.cleared, S.cleared === 1 ? 'Wave cleared' : 'Waves cleared'),
      tile(st.kills, st.kills === 1 ? 'Kill' : 'Kills'),
      tile(st.dmg, 'Damage dealt'),
      tile(S.killed, 'Enemies destroyed (team)'),
      tile(`${st.hits}/${st.shots}`, 'Hits / shots'),
      tile(Math.round(st.blocked), 'Damage blocked by armour'),
      ...(S.mates ? [tile(S.returned, S.returned === 1 ? 'Teammate back after a wave' : 'Teammates back after a wave')] : []),
      tile(S.repaired, 'Hit points repaired (team)'),
      tile(best && !fresh ? `Wave ${best.wave}` : `Wave ${S.wave}`, fresh ? 'New best here' : 'Best here'),
    ].join('');
  }

  // The pause menu: the run so far.
  function summary(game, ui) {
    const S = runOf(game);
    if (!S) return '';
    const b = bestOf(ui && ui.store, S.map, S.mates);
    const now = S.state === 'break' ? `wave ${S.cleared} cleared, wave ${S.wave + 1} next` : `wave ${S.wave} (${esc(label(S.level))})`;
    return `<br><b>Last Stand</b>: ${now}. ${S.killed} ${S.killed === 1 ? 'enemy' : 'enemies'} destroyed so far.<br>${esc(rulesText(S.team))}` +
      (b ? `<br>Your best on ${esc(mapName(S.map))}, ${teamText(S.mates)}: ${esc(bestText(b))}.` : '');
  }

  // The rules in a few sentences, for a team of `team` (the garage and the pause menu).
  function rulesText(team) {
    const r = repairOf(team), part = r >= 1 ? 'all' : r >= 0.74 && r <= 0.76 ? 'three quarters' : `${Math.round(r * 100)}%`;
    const f = RULES.first[team] || [team];
    return `Each wave is a level harder: Easy, Normal, Hard, Insane, then Impossible.${f[0] < team ? ' The first waves are smaller than your team.' : ''} ` +
      `After wave 5 each wave has one tank more (up to ${capOf(team)}), and tier II tanks join from wave ${RULES.tier2From}. ` +
      `Between waves ${team > 1 ? 'your team repairs' : 'you repair'} ${part} of ${team > 1 ? 'its' : 'your'} damage${team > 1 ? ' and destroyed teammates come back' : ''}. ` +
      'The run ends when you are destroyed.';
  }

  // The garage: a Teammates choice next to Mode, and the line under Difficulty.
  function refreshGarage(ui) {
    const doc = globalThis.document;
    if (!doc || !doc.getElementById) return;
    let wrap = doc.getElementById('opt-lsmates-wrap');
    const mode = doc.getElementById('opt-mode');
    if (!wrap && mode && mode.parentNode && mode.parentNode.parentNode && doc.createElement) {
      wrap = doc.createElement('label');
      wrap.id = 'opt-lsmates-wrap';
      wrap.innerHTML = 'Teammates <select id="opt-lsmates" title="Last Stand: how many AI teammates fight beside you">' +
        '<option value="0">None (just you)</option><option value="2">2</option><option value="4">4</option></select>';
      mode.parentNode.parentNode.insertBefore(wrap, mode.parentNode.nextSibling);
      const sel = doc.getElementById('opt-lsmates');
      if (sel) sel.addEventListener('change', (e) => { ui.settings.lsMates = matesOf(e.target.value); if (SS.saveSettings) SS.saveSettings(ui); ui.refreshGarage(); });
      // The garage only asks this module to refresh while Last Stand is chosen: hide the choice when it isn't.
      mode.addEventListener('change', (e) => wrap.classList.toggle('hidden', e.target.value !== 'laststand'));
    }
    if (wrap) {
      wrap.classList.remove('hidden');
      const sel = doc.getElementById('opt-lsmates');
      if (sel) sel.value = String(matesOf(ui.settings.lsMates));
    }
    const comp = doc.getElementById('opt-comp-wrap');   // waves bring their own lineups
    if (comp) comp.classList.add('hidden');
  }

  // The replay list's name for a run (replay.js describe).
  function describe(r) {
    const o = r.opts || {}, RP = SS.replay, n = o.teamSize || 5;
    const t = SS.data.tankById[o.playerTankId], sky = RP && RP.weatherText ? RP.weatherText(o) : '';
    const ally = o.allyDifficulty || 'normal';
    const team = n > 1 ? `you + ${n - 1} ${label(ally)} teammates` : 'just you';
    return `${r.kind === 'player' ? (t ? t.name : 'Your tank') : 'Bot run'} · Last Stand · ${RP && RP.mapName ? RP.mapName(o) : ''}${sky ? ` · ${sky}` : ''} · ${team}` +
      (o.rules && o.rules !== 'standard' ? ` · ${SS.sim.RULE_LABEL[o.rules]}` : '') + (r.kind === 'player' ? '' : ` · seed ${o.seed}`);
  }

  function hint(ui, levels) {
    const s = ui.settings, mates = matesOf(s.lsMates);
    const map = s.map && s.map !== 'random' ? s.map : null;
    const b = bestOf(ui.store, map, mates);
    const team = mates ? `You and ${mates} ${esc(label(levels.ally))} teammates (your team's level sets theirs).` : "Just you, so your team's level doesn't count.";
    return `Last Stand: endless waves from the enemy base. ${team} ${esc(rulesText(mates + 1))}` +
      (b ? ` Your best${map ? ` on ${esc(mapName(map))}` : ` (on ${esc(mapName(b.map))})`}, ${teamText(mates)}: <b>${esc(bestText(b))}</b>.` : '');
  }

  SS.modes.laststand = {
    id: 'laststand', label: 'Last Stand', base: 'team',
    blurb: 'Endless waves of bots, one level harder each wave. How many can you survive?',
    badges: BADGES,          // awards.js: only these badges count in a run
    records: false,          // awards.js: a run doesn't set the career's battle records
    RULES, PAY, LEVELS, levelOf, sizeOf, tier2Of, repairOf, matesOf, earnings, bestOf, recordBest, better, rulesText,

    battleOptions(settings, opts) {
      const mates = matesOf(settings.lsMates);
      opts.mode = 'team';
      opts.variant = 'laststand';
      opts.teamSize = mates + 1;
      opts.vopts = { mates };
      opts.difficulty = levelOf(1);     // wave 1; each wave after sets its own
      opts.composition = 'balanced';
    },

    setup(game) {
      game.noCapture = true;
      game.battleTime = RULES.maxTime;
      game.earnings = (t) => earnings(game, t);
      return new Run(game);
    },

    clock: (g) => clock(g.time),       // render.js: the top bar shows how long the run has lasted
    drawHud, drawWorld, results, summary, refreshGarage, hint, describe,
  };
})();
