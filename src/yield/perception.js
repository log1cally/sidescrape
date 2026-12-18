// Perception: one shared Yield vision, and spotting for Harvest Night. The
// rules are the main battles' (view range times camouflage, line of sight,
// 110 px proximity, SS.sim.SPOT_LINGER's linger, firing reveal) plus three of the Yield's:
// a unit in the light is spotted for the player team whatever its camouflage,
// a Burrower underground can't be spotted at all, and fog cuts every view range.
// The Yield knows a tank only while some unit spots it, plus the 30 s memory.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  const D = SS.yieldData;
  const H = SS.yield.Harvest.prototype;
  // The linger follows the battles' (6 s since 20 Nov 2026). This copy had stayed at
  // 1.5 s. Nights won barely move with it (tools/harvest.js 8, 56 nights a level: Normal
  // 63% at 1.5 s and 65% at 6 s, Hard 23% and 31%, Insane 15% and 7%, inside the noise).
  const PROX = 110, LINGER = SS.sim.SPOT_LINGER, FIRE_REVEAL = 3, MAX_CAMO = 0.75, MEMORY = 30;

  // A Yield unit's camouflage: its role's, the bush value for a still Lurker, ruined by firing.
  H.unitCamo = function (t) {
    const r = t.yu.role, now = this.g.time;
    let camo = r.camo;
    if (r.bushCamo && t.inBush && t.stillTime > 0.5) camo = r.bushCamo;
    if (now - t.lastFired < FIRE_REVEAL) camo *= 0.25;
    return Math.min(camo, MAX_CAMO);
  };

  H.losTo = function (o, target) {
    const m = this.map;
    const c = FM.cos(target.angle) * target.def.len * 0.4, s = FM.sin(target.angle) * target.def.len * 0.4;
    return !m.segBlocked(o.x, o.y, target.x, target.y) || !m.segBlocked(o.x, o.y, target.x + c, target.y + s) ||
      !m.segBlocked(o.x, o.y, target.x - c, target.y - s);
  };

  H.markSeen = function (team, target, spotter, until) {
    const g = this.g, now = g.time;
    const fresh = target.spottedUntil[team] < now;
    if (fresh) g.emit('spotted', { team, target });
    if (!target.everSpotted[team]) { target.everSpotted[team] = true; if (spotter) spotter.stats.spots++; }
    if (spotter && (fresh || !target.spottedBy[team] || !target.spottedBy[team].alive)) target.spottedBy[team] = spotter;
    target.spottedUntil[team] = Math.max(target.spottedUntil[team], until);
    g.remember(team, target);
    if (team === 0 && target.yu && fresh) this.firstSighting(target);
  };

  // Replaces Game.updateSpotting for this mode (every 0.2 s).
  H.updateSpotting = function () {
    const g = this.g, now = g.time, vm = this.viewMul;
    const players = g.tanks.filter((t) => t.alive && t.team === 0);
    const units = this.live.filter((t) => !t.yu.burrowed);
    let any0 = false, any1 = false;
    for (const u of units) {
      let seen = u.yu.inLight, spotter = null;
      const camo = this.unitCamo(u);
      for (const o of players) {
        const d = U.dist(o.x, o.y, u.x, u.y);
        if (d < PROX) { seen = true; spotter = o; break; }
        if (d > o.def.view * vm * (1 - camo)) continue;
        if (this.losTo(o, u)) { seen = true; spotter = o; break; }
      }
      if (seen) { any0 = true; this.markSeen(0, u, spotter, now + LINGER); }
    }
    for (const p of players) {
      const camo = p.camoFactor(now);
      let spotter = null;
      for (const o of units) {
        const d = U.dist(o.x, o.y, p.x, p.y);
        if (d < PROX) { spotter = o; break; }
        if (d > o.def.view * vm * (1 - camo)) continue;
        if (this.losTo(o, p)) { spotter = o; break; }
      }
      if (spotter) { any1 = true; this.markSeen(1, p, spotter, now + LINGER); }
    }
    if (any0) g.teamLastSpot[0] = now;
    if (any1) g.teamLastSpot[1] = now;
  };

  // The first time the team spots a role this night: a field note in the HUD.
  H.firstSighting = function (u) {
    const id = u.yu.role.id;
    if (!this.met) this.met = new Set();
    if (this.met.has(id)) return;
    this.met.add(id);
    this.g.emit('ynote', { role: id, x: u.x, y: u.y });
  };

  // ---- The Yield's shared picture of the player team (10 Hz) -------------------------

  H.perceive = function () {
    const g = this.g, now = g.time;
    if (this.perTick === g.tick) return this.known;
    this.perTick = g.tick;
    const known = [];
    for (const t of g.tanks) {
      if (!t.alive || t.team !== 0) continue;
      if (t.spottedUntil[1] >= now) known.push({ tank: t, x: t.x, y: t.y, seen: true });
    }
    for (const gh of g.recall(1, MEMORY)) if (gh.tank.team === 0) known.push({ tank: gh.tank, x: gh.x, y: gh.y, seen: false });
    // Isolation: teammates within 250 px of each known tank, as far as the Yield can tell.
    for (const k of known) {
      let n = 0;
      for (const o of known) if (o !== k && U.dist(o.x, o.y, k.x, k.y) < 250) n++;
      k.mates = n;
    }
    this.known = known;
    return known;
  };

  H.knownOf = function (tank) {
    for (const k of this.perceive()) if (k.tank === tank) return k;
    return null;
  };

  // Queries the brain uses.
  H.nearestKnown = function (x, y, maxD = Infinity) {
    let best = null, bd = maxD;
    for (const k of this.perceive()) {
      const d = U.dist(x, y, k.x, k.y);
      if (d < bd) { bd = d; best = k; }
    }
    return best ? { k: best, d: bd } : null;
  };

  // Every live player tank (the Yield uses these only for touching and blasting, never to aim).
  H.playerTanks = function () {
    return this.g.tanks.filter((t) => t.alive && t.team === 0);
  };

  H.alliesNear = function (x, y, r, except) {
    let n = 0;
    for (const u of this.live) if (u !== except && U.dist(u.x, u.y, x, y) < r) n++;
    return n;
  };

  // Every Yield unit the player team can see (bots' and the player's targets).
  H.seenBy0 = function () {
    const now = this.g.time;
    return this.live.filter((u) => u.spottedUntil[0] >= now && !u.yu.burrowed);
  };

  SS.yield.MEMORY = MEMORY;
})();
