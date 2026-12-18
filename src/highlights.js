// Replay highlights (22 Nov 2026): the key moments of a battle, for the replay player's
// Highlights button and list, to find video footage quickly.
//
// The replay player already plays the whole battle once (SS.replay.Scan) to build its
// timeline. SS.highlights.Scan is that same scan keeping every kill as it happens: the
// step, the battle clock, who destroyed whom, and how many tanks each side had left. It
// only reads the battle, so it plays exactly the same battle (replays stay true).
//
// Key moments, each with the tank to follow:
//   multi-kill    2 or more kills by one tank, each within 10 s of the last (Double kill …)
//   alone         a tank left alone against 3 or more (team battles), and its kills after
//   ace           a tank's 4th kill (4 or more in the battle)
//   first kill    the battle's first kill
//   end           the final kill, or the base capture, that ends the battle
//   kill          the followed tank's kills (added for whichever tank the camera follows)
//   boss          Harvest Night: a boss destroyed
// Moments of one tank that overlap are merged into one, and each gets a weight: comebacks
// and aces at the top, then big multi-kills, the ending, the first kill, single kills.
//
// No browser code here, so the tests run it in Node.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const DT = SS.sim.DT, COUNTDOWN = SS.sim.COUNTDOWN;
  const MULTI_GAP = 10;      // s: the most between one kill and the next in a multi-kill
  const ACE = 4;             // kills in one battle
  const ALONE_VS = 3;        // a tank alone against this many or more
  const LEAD = 3;            // s: the player starts this long before a moment
  const MERGE_GAP = 3;       // s: one tank's moments this close together become one
  const MAX = 40;            // moments in the list at most (the lowest weights go first)
  // Harvest Night: the Yield come in swarms, so a multi-kill there is 4 or more within 6 s.
  const YIELD_MULTI = { gap: 6, min: 4 };
  const MULTI_NAMES = { 2: 'Double kill', 3: 'Triple kill', 4: 'Quadruple kill', 5: 'Quintuple kill' };
  const multiName = (n) => MULTI_NAMES[n] || `${n} kills in a row`;
  const stars = (w) => (w >= 75 ? 3 : w >= 50 ? 2 : 1);
  const tickOf = (time) => Math.round((time + COUNTDOWN) / DT);   // the step a battle-clock time falls on

  // The replay scan, keeping every kill. Two kills in one step share the counts after it.
  class Scan extends SS.replay.Scan {
    constructor(replay) {
      super(replay);
      this.kills = [];
    }

    collect() {
      const g = this.game;
      let alive = null;
      for (const e of g.events) {
        if (e.type !== 'kill' && e.type !== 'ykill') continue;
        if (!alive) {
          alive = new Array(g.numTeams).fill(0);
          for (const t of g.tanks) if (t.alive && t.team >= 0 && t.team < g.numTeams) alive[t.team]++;
        }
        const k = { tick: g.tick, time: Math.max(0, g.time), killer: e.killer || null, victim: e.type === 'kill' ? e.victim : e.unit, cause: e.cause || null, alive };
        if (e.type === 'ykill') { k.yield = true; k.boss = !!e.boss; k.elite = !!e.elite; }
        this.kills.push(k);
      }
      super.collect();
    }
  }

  // The battle's key moments from a finished highlights scan:
  //   { base: [moments], byTank: { id: [the tank's kills as moments] }, ticks }
  // A moment: { tick, end, time, lead, tank (id, or null for none), kind, label, text, weight }.
  function find(scan) {
    const g = scan.game, kills = scan.kills || [], r = scan.result || g.result;
    const idOf = (t) => (t && typeof t.id === 'number' && g.tanks[t.id] === t ? t.id : null);
    const you = (t) => !!t && t === g.player;
    // "a Rusher", but "The Reaper" (the bosses' names start with "The").
    const who = (t) => (!t ? 'Nobody' : t.yu && /^the /i.test(t.def.name) ? t.def.name : scan.who(t));
    const does = (t, one, you2) => (you(t) ? you2 : one);
    const base = [], byTank = {};
    const moment = (k, kind, weight, label, text, extra) => ({
      tick: k.tick, end: k.tick, time: k.time, lead: LEAD, tank: idOf(k.killer), kind, weight, label, text, ...(extra || {}),
    });
    // Kills that count: an enemy destroyed by a tank (not by a hurricane or the zone).
    const real = kills.filter((k) => k.killer && idOf(k.killer) !== null && k.victim && k.killer.team !== k.victim.team);
    const tankKills = real.filter((k) => !k.yield);
    const mine = new Map();
    for (const k of real) {
      const id = idOf(k.killer);
      if (!mine.has(id)) mine.set(id, []);
      mine.get(id).push(k);
    }

    // The followed tank's kills.
    for (const [id, list] of mine) {
      byTank[id] = list.filter((k) => !k.yield || k.boss || k.elite)
        .map((k) => moment(k, 'kill', 20, 'Kill', `${who(k.killer)} ${does(k.killer, 'destroys', 'destroy')} ${who(k.victim)}`));
    }

    // Multi-kills: chains of kills by one tank, each within MULTI_GAP s of the last.
    for (const [, list] of mine) {
      for (const yieldOnes of [false, true]) {
        const ks = list.filter((k) => !!k.yield === yieldOnes);
        const gap = yieldOnes ? YIELD_MULTI.gap : MULTI_GAP, min = yieldOnes ? YIELD_MULTI.min : 2;
        let run = [];
        const flush = () => {
          if (run.length >= min) {
            const a = run[0], b = run[run.length - 1], n = run.length;
            base.push(moment(a, 'multi', Math.min(92, 30 + 15 * (n - 1) + (yieldOnes ? -15 : 0)), multiName(n),
              `${who(a.killer)} ${does(a.killer, 'destroys', 'destroy')} ${n}${yieldOnes ? ' of the Yield' : ''} in ${Math.max(1, Math.round(b.time - a.time))} s`, { end: b.tick }));
          }
          run = [];
        };
        for (const k of ks) {
          if (run.length && k.time - run[run.length - 1].time > gap) flush();
          run.push(k);
        }
        flush();
      }
    }

    // Aces: a tank's 4th kill of the battle.
    for (const [, list] of mine) {
      const ks = list.filter((k) => !k.yield);
      if (ks.length >= ACE) {
        const k = ks[ACE - 1];
        base.push(moment(k, 'ace', 65 + 5 * ks.length, 'Ace', `${who(k.killer)} ${does(k.killer, 'gets', 'get')} a ${ACE}th kill (${ks.length} in all)`));
      }
    }

    // Alone against 3 or more (team battles): the moment a side is down to one tank, and
    // that tank's kills from then on.
    if (g.mode === 'team') {
      const flagged = new Set();
      for (const k of kills) {
        const tm = k.victim.team, other = 1 - tm;
        if (k.yield || flagged.has(tm) || !k.alive || k.alive[tm] !== 1 || k.alive[other] < ALONE_VS) continue;
        flagged.add(tm);
        const lone = g.tanks.find((t) => t.team === tm && (t.deathTime === null || tickOf(t.deathTime) > k.tick));
        if (!lone) continue;
        const won = !!r && r.winner === tm;
        const against = k.alive[other];
        const later = (mine.get(lone.id) || []).filter((x) => !x.yield && x.tick >= k.tick);
        // Most last tanks go down fighting (a side gets down to one against 3 or more in about
        // 4 battles in 5): one star unless it fights back, the top of the list if it wins.
        base.push({ tick: k.tick, end: k.tick, time: k.time, lead: LEAD, tank: lone.id, kind: 'alone', weight: 25 + 5 * against + 10 * later.length + (won ? 50 : 0),
          label: won ? 'Comeback win' : `Alone against ${against}`,
          text: `${who(lone)} ${you(lone) ? 'are' : 'is'} left alone against ${against}${won ? `, and ${does(lone, 'wins', 'win')} the battle` : ''}` });
        later.forEach((x, i) => {
          const left = x.alive ? x.alive[other] : 0;
          base.push(moment(x, 'comeback', 50 + 5 * (i + 1), 'Comeback kill',
            `${who(lone)}, alone, ${does(lone, 'destroys', 'destroy')} ${who(x.victim)} (${left === 0 ? 'the last one' : left + ' left'})`));
        });
      }
    }

    // The first kill.
    if (tankKills.length) {
      const k = tankKills[0];
      base.push(moment(k, 'first', 35, 'First kill', `${who(k.killer)} ${does(k.killer, 'destroys', 'destroy')} ${who(k.victim)}`));
    }

    // Harvest Night: bosses destroyed.
    for (const k of real) {
      if (k.yield && k.boss) base.push(moment(k, 'boss', 85, 'Boss destroyed', `${who(k.killer)} ${does(k.killer, 'destroys', 'destroy')} ${who(k.victim)}`));
    }

    // The ending: the final kill, or the base capture.
    if (r) {
      const endText = scan.resultText ? `${scan.resultText}.` : '';
      if (r.reason === 'captured' && g.mode === 'team' && r.winner >= 0) {
        const b = g.map.bases[1 - r.winner];
        let best = null, bd = Infinity;
        for (const t of g.tanks) {
          if (!t.alive || t.team !== r.winner) continue;
          const d = Math.hypot(t.x - b.x, t.y - b.y);
          if (d < bd) { bd = d; best = t; }
        }
        base.push({ tick: scan.ticks, end: scan.ticks, time: Math.max(0, scan.ticks * DT - COUNTDOWN), lead: 8, tank: best ? best.id : null, kind: 'end', weight: 55, label: 'Base captured', text: endText });
      } else if (g.harvest && r.reason === 'night') {
        base.push({ tick: scan.ticks, end: scan.ticks, time: Math.max(0, scan.ticks * DT - COUNTDOWN), lead: 5, tank: null, kind: 'end', weight: 45, label: 'Night won', text: endText });
      } else if ((r.reason === 'destroyed' || r.reason === 'last') && tankKills.length) {
        const k = tankKills[tankKills.length - 1];
        if (k.tick >= scan.ticks - 60) {
          base.push(moment(k, 'end', 55, 'Final kill', `${who(k.killer)} ${does(k.killer, 'destroys', 'destroy')} ${who(k.victim)}. ${endText}`.trim()));
        }
      }
    }
    return { base, byTank, ticks: scan.ticks };
  }

  // The list the player shows: the battle's moments plus the followed tank's kills, one
  // tank's overlapping moments merged into one, best first ('best') or in battle order ('time').
  function list(found, followId = null, order = 'best') {
    if (!found) return [];
    const all = found.base.concat(followId !== null && followId !== undefined ? found.byTank[followId] || [] : []);
    all.sort((a, b) => a.tick - b.tick || b.weight - a.weight);
    const out = [];
    const gap = MERGE_GAP / DT;
    for (const m of all) {
      const into = m.tank === null ? null : out.find((x) => x.tank === m.tank && m.tick <= x.end + gap && m.end >= x.tick - gap);
      if (!into) { out.push({ ...m, kinds: [m.kind], tags: [] }); continue; }
      into.kinds.push(m.kind);
      const top = m.weight > into.weight;
      if (m.kind !== 'kill') {
        // The heavier one names the moment; the other is listed after it.
        const other = top ? into.label : m.label;
        if (top) { into.label = m.label; into.text = m.text; into.lead = Math.max(into.lead, m.lead); }
        if (!into.tags.includes(other) && other !== into.label && other !== 'Kill') into.tags.push(other);
      }
      into.weight = Math.max(into.weight, m.weight) + (m.kind === 'kill' ? 0 : 4);
      if (m.tick < into.tick) { into.tick = m.tick; into.time = m.time; }
      into.end = Math.max(into.end, m.end);
    }
    for (const m of out) {
      m.stars = stars(m.weight);
      m.key = `${m.tick}:${m.tank}`;
      m.jump = Math.max(0, Math.round(m.tick - m.lead / DT));
    }
    out.sort((a, b) => b.weight - a.weight || a.tick - b.tick);
    const kept = out.slice(0, MAX);
    if (order === 'time') kept.sort((a, b) => a.tick - b.tick || b.weight - a.weight);
    return kept;
  }

  SS.highlights = { Scan, find, list, tickOf, LEAD, MULTI_GAP, ACE, ALONE_VS, MERGE_GAP, MAX, multiName };
})();
