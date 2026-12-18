// Badges (battle achievements) and the career record. No browser code, so the
// tests run it in Node. Badges are worked out after a battle from each tank's
// stats and the order tanks died in, so they work the same for bots and for a
// battle you left early. The career keeps running totals, records, badge counts
// and per-tank and per-mode summaries, because the battle log only keeps 60.
(function () {
  'use strict';
  const SS = globalThis.SS;

  const LEVEL_NAMES = ['', 'Bronze', 'Silver', 'Gold'];
  const GROUPS = [
    { id: 'epic', label: 'Epic' },
    { id: 'best', label: 'Best in the battle' },
    { id: 'fight', label: 'Fighting' },
    { id: 'base', label: 'The base' },
    { id: 'moment', label: 'Moments' },
    { id: 'ffa', label: 'Free-for-all' },
  ];

  // Thresholds, picked from about 4,300 tank-battles of bots across every mode.
  // In 5v5 a bot gets 3+ kills in 5% of battles, deals 2x its own hit points in 3%,
  // and hits 80% of 10+ shots in about 10%.
  const T = {
    kills: [3, 4, 5],              // Wrecking Crew
    bigGuns: [2, 2.5, 3],          // damage as a multiple of your own hit points
    hitterShare: 0.25,             // Heavy Hitter: of the enemies' combined hit points
    aimShots: 10, aim: [0.8, 0.9, 1],
    gate: [25, 50, 80],            // enemy capture points reset
    breaker: 30,                   // capture points in a winning capture
    watchShare: 0.6, watchMin: 3,  // Watchtower: share of the enemies spotted (3v3: all three)
    beaconShare: 0.2,              // Beacon: spot-assist damage, of the enemies' hit points
    skin: [0.5, 1, 2],             // Thick Skin: blocked damage as a multiple of your hit points
    thread: 0.1,                   // By a Thread: hit points left
    scratchDmg: 0.5,               // Not a Scratch: damage dealt, of your hit points
    stand: [2, 3, 4],              // Last Stand: enemies alive when you became the last of your team
    chain: [[2, 10], [3, 20], [4, 30]], // Chain Reaction: kills within seconds
    giant: 1.5,                    // Giant Slayer: victim's hit points over yours (2 until the 20 Nov 2026 rebalance narrowed health gaps)
    wind: 0.75,                    // Second Wind: hit points regained, of your maximum
    turn: 2,                       // Turnaround: tanks down
    king: [4, 6, 8],               // King of the Quarry: free-for-all size
    form: { min: 10, keep: 30, beat: [0.8, 0.9] }, // Top Form: battles needed, kept, share beaten
  };

  // ---- Helpers -----------------------------------------------------------------

  const num = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const pct = (v) => `${Math.round(v * 100)}%`;
  const times = (v) => `${(Math.round(v * 10) / 10).toString()}×`;
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const sumHp = (list) => list.reduce((a, k) => a + k.def.hp, 0);
  // Highest level whose threshold v reaches (0 if none).
  const levelOf = (v, steps) => steps.reduce((l, x, i) => (v >= x ? i + 1 : l), 0);
  const cannon = (def) => !def.weapon;   // machine guns and flamethrowers count shots differently

  // Everything the badge rules need about one tank's battle.
  function context(game, t) {
    const r = game.result;
    const ffa = game.mode === 'ffa';
    const enemies = game.tanks.filter((k) => k.team !== t.team);
    const mates = game.tanks.filter((k) => k !== t && k.team === t.team);
    const victims = game.deathOrder.filter((v) => v.killer === t && v.team !== t.team);
    return {
      game, t, s: t.stats, r, ffa, enemies, mates, victims,
      won: r.winner === t.team,                 // free-for-all: each tank is its own team
      bigTeams: !ffa && game.teamSize >= 3,
      big: ffa || game.teamSize >= 3,           // enough tanks for "best in the battle" to mean something
    };
  }

  // True if this tank did more of f than zero, and no other tank in the battle did more.
  const topOf = (c, f) => f(c.t) > 0 && c.game.tanks.every((k) => k === c.t || f(k) <= f(c.t));

  // A ramming kill leaves no shell or flame hit at the moment of death (both set
  // lastHitAt just before the damage). The killer must have rammed someone too.
  // A new kind of damage that doesn't set lastHitAt would need a check here.
  const rammed = (v) => v.killer && v.killer.stats.ramDmg > 0 && typeof v.lastHitAt === 'number' &&
    v.deathTime != null && v.lastHitAt < v.deathTime;

  // What a tank did in a battle, as one number: the credit rates without the flat
  // "taking part" amount or the victory bonus. Top Form and the best battle use it.
  function score(game, t) {
    const s = t.stats, E = SS.sim.EARN;
    return Math.round(s.dmg * E.dmg + s.spotDmg * E.spotDmg + s.blocked * E.blocked + s.kills * E.kill +
      s.spots * E.spot + s.capture * E.capture + s.defence * E.defence + (t.alive ? E.survive : 0));
  }
  // The same rates in words, for the career screen.
  function scoreText() {
    const E = SS.sim.EARN, x = (v) => (v === 1 ? '' : ` ×${v}`);
    return `Battle score: damage${x(E.dmg)}, ${E.kill} a kill, ${E.spot} an enemy spotted, damage teammates did to enemies you spotted${x(E.spotDmg)}, ` +
      `damage blocked${x(E.blocked)}, capture points${x(E.capture)}, capture points reset${x(E.defence)}, and ${E.survive} for surviving. It is what a battle earns without the flat ${E.base} and the victory bonus.`;
  }

  // ---- The badges --------------------------------------------------------------
  // check(c, history) returns { level, reason } or null. Single-level badges use level 1.
  // Reasons are written so they read the same for your tank and for a bot's.

  const BADGES = [
    {
      id: 'stand', name: 'Last Stand', group: 'epic', levels: 3, icon: 'stand',
      what: 'Win as the last tank of your team alive, facing 2 (bronze), 3 (silver) or 4+ (gold) enemies. Team battles, 3 or more a side.',
      check(c) {
        if (!c.bigTeams || !c.won || !c.t.alive || !c.mates.length || c.mates.some((m) => m.alive)) return null;
        const lastMate = Math.max(...c.mates.map((m) => m.deathTime));
        const facing = c.enemies.filter((e) => e.alive || e.deathTime > lastMate).length;
        const level = levelOf(facing, T.stand);
        return level ? { level, reason: `Last of its team alive against ${facing} enemies, and won` } : null;
      },
    },
    {
      id: 'sweep', name: 'Clean Sweep', group: 'epic', levels: 1, icon: 'sweep',
      what: 'Destroy every enemy tank yourself (3 or more enemies).',
      check(c) {
        const n = c.enemies.length;
        return n >= 3 && c.victims.length === n ? { level: 1, reason: `Destroyed all ${n} enemies alone` } : null;
      },
    },
    {
      id: 'turn', name: 'Turnaround', group: 'epic', levels: 1, icon: 'turn',
      what: 'Win a team battle after your team was 2 or more tanks down while you were still in it. 3 or more a side.',
      check(c) {
        if (!c.bigTeams || !c.won) return null;
        const alive = [0, 0];
        for (const k of c.game.tanks) alive[k.team]++;
        let worst = 0;
        for (const v of c.game.deathOrder) {
          if (v === c.t) break;               // after you're gone it isn't your comeback
          alive[v.team]--;
          worst = Math.max(worst, alive[1 - c.t.team] - alive[c.t.team]);
        }
        return worst >= T.turn ? { level: 1, reason: `Won after its team was ${worst} tanks down` } : null;
      },
    },
    {
      id: 'giant', name: 'Giant Slayer', group: 'epic', levels: 1, icon: 'giant',
      what: 'Destroy a tank with at least one and a half times your hit points.',
      check(c) {
        const v = c.victims.find((k) => k.def.hp >= T.giant * c.t.def.hp);
        return v ? { level: 1, reason: `Destroyed a ${v.def.name} (${num(v.def.hp)} HP) in a ${num(c.t.def.hp)} HP ${c.t.def.name}` } : null;
      },
    },
    {
      id: 'ram', name: 'Battering Ram', group: 'epic', levels: 1, icon: 'ram',
      what: 'Destroy an enemy by ramming it.',
      check(c) {
        const list = c.victims.filter(rammed);
        if (!list.length) return null;
        return { level: 1, reason: list.length === 1 ? `Rammed a ${list[0].def.name} to destruction` : `Rammed ${list.length} enemies to destruction` };
      },
    },
    {
      id: 'hitter', name: 'Heavy Hitter', group: 'best', levels: 1, icon: 'hitter',
      what: "Most damage in the battle, and at least a quarter of the enemies' combined hit points. 3 or more a side, or free-for-all.",
      check(c) {
        const hp = sumHp(c.enemies);
        if (!c.big || !topOf(c, (k) => k.stats.dmg) || c.s.dmg < T.hitterShare * hp) return null;
        return { level: 1, reason: `Most damage in the battle: ${num(c.s.dmg)}, ${pct(c.s.dmg / hp)} of the enemies' hit points` };
      },
    },
    {
      id: 'watch', name: 'Watchtower', group: 'best', levels: 1, icon: 'watch',
      what: 'Spot the most enemies in the battle, and at least 3 and 60% of them. Team battles, 3 or more a side.',
      check(c) {
        const need = Math.max(T.watchMin, Math.ceil(T.watchShare * c.enemies.length));
        if (!c.bigTeams || c.s.spots < need || !topOf(c, (k) => k.stats.spots)) return null;
        return { level: 1, reason: `Spotted ${c.s.spots} of ${c.enemies.length} enemies, the most in the battle` };
      },
    },
    {
      id: 'beacon', name: 'Beacon', group: 'best', levels: 1, icon: 'beacon',
      what: "Most damage done by teammates to enemies you spotted, and at least a fifth of the enemies' combined hit points. Team battles, 3 or more a side.",
      check(c) {
        if (!c.bigTeams || c.s.spotDmg < T.beaconShare * sumHp(c.enemies) || !topOf(c, (k) => k.stats.spotDmg)) return null;
        return { level: 1, reason: `Its spotting set up ${num(c.s.spotDmg)} damage for the team, the most in the battle` };
      },
    },
    {
      id: 'skin', name: 'Thick Skin', group: 'best', levels: 3, icon: 'skin',
      what: 'Most damage blocked by armour in the battle: at least half (bronze), all (silver) or twice (gold) your hit points. 3 or more a side, or free-for-all.',
      check(c) {
        const b = Math.round(c.s.blocked);
        const level = levelOf(b / c.t.def.hp, T.skin);
        if (!c.big || !level || !topOf(c, (k) => Math.round(k.stats.blocked))) return null;
        return { level, reason: `Armour blocked ${num(b)} damage (${times(b / c.t.def.hp)} its hit points), the most in the battle` };
      },
    },
    {
      id: 'wrecking', name: 'Wrecking Crew', group: 'fight', levels: 3, icon: 'wrecking',
      what: 'Destroy 3 (bronze), 4 (silver) or 5+ (gold) enemies.',
      check(c) {
        const level = levelOf(c.s.kills, T.kills);
        return level ? { level, reason: `Destroyed ${c.s.kills} enemies` } : null;
      },
    },
    {
      id: 'bigguns', name: 'Big Guns', group: 'fight', levels: 3, icon: 'bigguns',
      what: 'Deal 2× (bronze), 2.5× (silver) or 3× (gold) your own hit points in damage.',
      check(c) {
        const x = c.s.dmg / c.t.def.hp, level = levelOf(x, T.bigGuns);
        return level ? { level, reason: `${num(c.s.dmg)} damage, ${times(x)} its own hit points` } : null;
      },
    },
    {
      id: 'chain', name: 'Chain Reaction', group: 'fight', levels: 3, icon: 'chain',
      what: 'Quick kills: 2 within 10 s (bronze), 3 within 20 s (silver), 4 within 30 s (gold).',
      check(c) {
        const ts = c.victims.map((v) => v.deathTime);
        let got = null;
        T.chain.forEach(([n, secs], i) => {
          for (let j = 0; j + n - 1 < ts.length; j++) {
            const span = ts[j + n - 1] - ts[j];
            if (span <= secs) { got = { level: i + 1, n, span }; break; }
          }
        });
        if (!got) return null;
        return { level: got.level, reason: `${got.n} kills ${got.span < 1 ? 'within a second' : `within ${Math.ceil(got.span)} s`}` };
      },
    },
    {
      id: 'aim', name: 'Steady Aim', group: 'fight', levels: 3, icon: 'aim',
      what: 'With a cannon, fire at least 10 shots and hit with 80% (bronze), 90% (silver) or every one (gold).',
      check(c) {
        const { shots, hits } = c.s;
        if (!cannon(c.t.def) || shots < T.aimShots) return null;
        const level = levelOf(hits / shots, T.aim);
        return level ? { level, reason: `Hit with ${hits} of ${shots} shots (${pct(hits / shots)})` } : null;
      },
    },
    {
      id: 'form', name: 'Top Form', group: 'fight', levels: 3, icon: 'form',
      what: 'Beat your own recent battles in the same tank on battle score, once you have 10 there: 80% of them (bronze), 90% (silver) or your best ever (gold). Team battles and free-for-alls are compared separately.',
      check(c, history) {
        const h = formOf(history, c.t.def.id, c.game.variant || c.game.mode);
        if (!h || h.s.length < T.form.min) return null;
        const sc = score(c.game, c.t), name = c.t.def.name;
        if (sc > h.best) return { level: 3, reason: `Battle score ${num(sc)}, the best yet in the ${name} (was ${num(h.best)})` };
        const beaten = h.s.filter((x) => sc > x).length;
        const level = levelOf(beaten / h.s.length, T.form.beat);
        return level ? { level, reason: `Battle score ${num(sc)}, better than ${beaten} of the last ${h.s.length} battles in the ${name}` } : null;
      },
    },
    {
      id: 'gate', name: 'Gatekeeper', group: 'base', levels: 3, icon: 'gate',
      what: 'Reset 25 (bronze), 50 (silver) or 80 (gold) enemy capture points by hitting tanks capturing your base.',
      check(c) {
        const d = Math.round(c.s.defence), level = levelOf(d, T.gate);
        return level ? { level, reason: `Reset ${d} enemy capture points` } : null;
      },
    },
    {
      id: 'breaker', name: 'Base Breaker', group: 'base', levels: 1, icon: 'breaker',
      what: 'Earn 30 or more capture points in a battle your team wins by capturing.',
      check(c) {
        const p = Math.round(c.s.capture);
        if (c.ffa || !c.won || c.r.reason !== 'captured' || p < T.breaker) return null;
        return { level: 1, reason: `Earned ${p} capture points in the winning capture` };
      },
    },
    {
      id: 'opener', name: 'Opening Shot', group: 'moment', levels: 1, icon: 'opener',
      what: 'Make the first kill of the battle. 3 or more a side, or free-for-all.',
      check(c) {
        const v = c.game.deathOrder.find((k) => k.killer && k.killer.team !== k.team);
        return c.big && v && v.killer === c.t ? { level: 1, reason: `First kill of the battle: a ${v.def.name} at ${clock(v.deathTime)}` } : null;
      },
    },
    {
      id: 'lastword', name: 'Last Word', group: 'moment', levels: 1, icon: 'lastword',
      what: 'Destroy the last enemy tank to win a team battle. 3 or more a side.',
      check(c) {
        if (!c.bigTeams || !c.won || c.r.reason !== 'destroyed') return null;
        const last = c.game.deathOrder.filter((k) => k.team !== c.t.team).pop();
        return last && last.killer === c.t ? { level: 1, reason: `Destroyed the last enemy, a ${last.def.name}, to win` } : null;
      },
    },
    {
      id: 'thread', name: 'By a Thread', group: 'moment', levels: 1, icon: 'thread',
      what: 'Survive with 10% of your hit points or less.',
      check(c) {
        const t = c.t;
        return t.alive && t.hp > 0 && t.hp <= T.thread * t.def.hp ? { level: 1, reason: `Survived with ${num(t.hp)} of ${num(t.def.hp)} hit points` } : null;
      },
    },
    {
      id: 'scratch', name: 'Not a Scratch', group: 'moment', levels: 1, icon: 'scratch',
      what: 'Win and survive without losing a hit point, dealing at least half your hit points in damage.',
      check(c) {
        if (!c.won || !c.t.alive || c.s.dmgTaken > 0 || c.s.dmg < T.scratchDmg * c.t.def.hp) return null;
        return { level: 1, reason: `Won untouched, with ${num(c.s.dmg)} damage dealt` };
      },
    },
    {
      id: 'king', name: 'King of the Quarry', group: 'ffa', levels: 3, icon: 'king',
      what: 'Win a free-for-all of 4 (bronze), 6 (silver) or 8 (gold) tanks.',
      check(c) {
        const n = c.game.tanks.length, level = levelOf(n, T.king);
        if (!c.ffa || !c.won || !level) return null;
        return { level, reason: c.r.reason === 'last' ? `Last of ${n} tanks standing` : `Won a free-for-all of ${n} on kills and damage` };
      },
    },
    {
      id: 'wind', name: 'Second Wind', group: 'ffa', levels: 1, icon: 'wind',
      what: 'Regain at least three quarters of your hit points from kills and assists in a free-for-all.',
      check(c) {
        const h = c.s.healed || 0;
        return c.ffa && h >= T.wind * c.t.def.hp ? { level: 1, reason: `Regained ${num(h)} hit points (${pct(h / c.t.def.hp)} of its maximum)` } : null;
      },
    },
  ];
  const BADGE = Object.fromEntries(BADGES.map((b) => [b.id, b]));

  // The badges a tank earned in a finished battle, in display order. history is
  // your career (for Top Form and "first time" flags); bots pass null.
  function forBattle(game, t, history = null) {
    if (!game || !game.result || !t) return [];
    const c = context(game, t);
    const out = [], VM = variantOf(game);
    for (const b of BADGES) {
      if (VM && VM.badges && !VM.badges.includes(b.id)) continue;
      const got = b.check(c, history);
      if (!got) continue;
      const counts = history && history.badges && history.badges[b.id];
      out.push({
        id: b.id, name: b.name, group: b.group, icon: b.icon, level: got.level, levels: b.levels,
        levelName: b.levels > 1 ? LEVEL_NAMES[got.level] : '', reason: got.reason,
        first: !!history && !(counts && counts[got.level - 1] > 0),
      });
    }
    return out;
  }

  // ---- Career ------------------------------------------------------------------
  // Win/loss counts are all-time. Averages divide by `detailed` (battles with
  // per-battle stats); spotting and credits have their own counts because battles
  // logged before this existed didn't record them.

  const MODE_ORDER = ['5v5', '3v3', '1v1', 'ffa4', 'ffa6', 'ffa8'];
  // A variant (src/modes/) is its own mode in the career.
  const modeKey = (game) => (game.variant ? game.variant : game.mode === 'ffa' ? `ffa${game.ffaSize || game.tanks.length}` : `${game.teamSize}v${game.teamSize}`);
  const modeLabel = (k) => (SS.modes && SS.modes[k] ? SS.modes[k].label : /^ffa\d+$/.test(k) ? `Free-for-all (${k.slice(3)})` : /^\d+v\d+$/.test(k) ? k.replace('v', ' vs ') : k);
  // A variant can list the only badges that count in it, and keep its battles out of the
  // career's records (records: false), e.g. Last Stand's long runs.
  const variantOf = (game) => (game && game.variant && SS.modes && SS.modes[game.variant]) || null;

  function newCareer(since = null) {
    return {
      v: 1, since, seeded: 0, missed: 0,
      battles: 0, wins: 0, losses: 0, draws: 0,
      detailed: 0, survived: 0, dmg: 0, kills: 0, blocked: 0,
      shots: 0, hits: 0,                    // cannon tanks only
      spots: 0, spotDmg: 0, spotBattles: 0,
      credits: 0, creditBattles: 0,
      best: {}, badges: {}, tanks: {}, modes: {},
    };
  }

  // A saved career with any missing fields filled in, or null if it isn't one.
  function normaliseCareer(c) {
    if (!c || typeof c !== 'object' || c.v !== 1) return null;
    const d = newCareer();
    for (const k of Object.keys(d)) {
      if (typeof d[k] === 'number' && typeof c[k] !== 'number') c[k] = d[k];
      else if (d[k] && typeof d[k] === 'object' && (!c[k] || typeof c[k] !== 'object')) c[k] = d[k];
    }
    return c;
  }

  function tankRow(c, id) {
    return c.tanks[id] || (c.tanks[id] = { b: 0, w: 0, dmg: 0, best: 0, kills: 0, surv: 0 });
  }
  function modeRow(c, k) {
    return c.modes[k] || (c.modes[k] = { b: 0, w: 0, dmg: 0, kills: 0 });
  }
  // Keeps a record if v beats it (the first battle keeps a tie).
  function record(c, key, v, info) {
    if (!(v > 0)) return;
    if (!c.best[key] || v > c.best[key].v) c.best[key] = { v, ...info };
  }
  // Top Form's history for one tank: recent battle scores and the best ever.
  function formOf(c, id, mode) {
    const row = c && c.tanks && c.tanks[id];
    return row && row.form && row.form[mode] && Array.isArray(row.form[mode].s) ? row.form[mode] : null;
  }

  // Adds a finished battle (your tank's) to the career. earned = forBattle(...).
  function addToCareer(c, game, t, earned = [], at = new Date().toISOString()) {
    const s = t.stats, r = game.result;
    const outcome = r.winner === -1 ? 'draw' : r.winner === t.team ? 'win' : 'loss';
    const credits = game.earnings(t).total, sc = score(game, t), mode = modeKey(game), id = t.def.id;
    if (!c.since) c.since = at;
    c.battles++;
    c[{ win: 'wins', loss: 'losses', draw: 'draws' }[outcome]]++;
    c.detailed++;
    c.survived += t.alive ? 1 : 0;
    c.dmg += s.dmg;
    c.kills += s.kills;
    c.blocked += Math.round(s.blocked);
    if (cannon(t.def)) { c.shots += s.shots; c.hits += s.hits; }
    c.spots += s.spots; c.spotDmg += s.spotDmg; c.spotBattles++;
    c.credits += credits; c.creditBattles++;
    for (const b of earned) {
      const def = BADGE[b.id];
      if (!def) continue;
      const n = c.badges[b.id] || (c.badges[b.id] = new Array(def.levels).fill(0));
      n[Math.min(def.levels, Math.max(1, b.level)) - 1]++;
    }
    const place = game.mode === 'ffa' && r.ranking ? r.ranking.indexOf(t) + 1 : null;
    const info = { tank: id, at, mode, outcome, place };
    const VM = variantOf(game), records = !(VM && VM.records === false);
    if (records) {
      record(c, 'dmg', s.dmg, info);
      record(c, 'kills', s.kills, info);
      record(c, 'spots', s.spots, info);
      record(c, 'credits', credits, info);
      record(c, 'score', sc, { ...info, dmg: s.dmg, kills: s.kills, spots: s.spots, credits, badges: earned.length });
    }
    const row = tankRow(c, id);
    row.b++;
    if (outcome === 'win') row.w++;
    row.dmg += s.dmg;
    if (records) row.best = Math.max(row.best, s.dmg);
    row.kills += s.kills;
    row.surv += t.alive ? 1 : 0;
    const form = row.form || (row.form = {});
    const fk = game.variant || game.mode;   // a variant keeps its own Top Form history
    const f = form[fk] || (form[fk] = { s: [], best: 0 });
    f.s.push(sc);
    if (f.s.length > T.form.keep) f.s.splice(0, f.s.length - T.form.keep);
    f.best = Math.max(f.best, sc);
    const m = modeRow(c, mode);
    m.b++;
    if (outcome === 'win') m.w++;
    m.dmg += s.dmg;
    m.kills += s.kills;
    return c;
  }

  // A career for a save from before careers existed: win/loss counts from the
  // all-time record, everything else from the battle log (the last 60 battles).
  // Old log entries have no spotting, and the oldest no credits or mode, so those
  // averages only count the battles that have them. Badges and Top Form start at zero.
  function careerFromLog(stats = {}, log = []) {
    log = Array.isArray(log) ? log.filter((b) => b && typeof b === 'object') : [];
    const c = newCareer(log.length && log[0].at ? log[0].at : null);
    const byName = Object.fromEntries(SS.data.TANKS.map((d) => [d.name, d]));
    const n = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
    for (const b of log) {
      const def = byName[b.tank], outcome = ['win', 'loss', 'draw'].includes(b.outcome) ? b.outcome : 'loss';
      const mode = String(b.mode || '5v5').split(' ')[0];
      c[{ win: 'wins', loss: 'losses', draw: 'draws' }[outcome]]++;
      c.detailed++;
      c.survived += b.survived ? 1 : 0;
      c.dmg += n(b.dmg);
      c.kills += n(b.kills);
      c.blocked += Math.round(n(b.blocked));
      if (def && cannon(def)) { c.shots += n(b.shots); c.hits += n(b.hits); }
      if (typeof b.spots === 'number') { c.spots += b.spots; c.spotBattles++; }
      if (typeof b.credits === 'number') { c.credits += b.credits; c.creditBattles++; }
      const info = { tank: def ? def.id : null, name: b.tank, at: b.at || null, mode, outcome, place: b.place || null };
      record(c, 'dmg', n(b.dmg), info);
      record(c, 'kills', n(b.kills), info);
      if (typeof b.spots === 'number') record(c, 'spots', b.spots, info);
      if (typeof b.credits === 'number') record(c, 'credits', b.credits, info);
      if (def) {
        const row = tankRow(c, def.id);
        row.b++;
        if (outcome === 'win') row.w++;
        row.dmg += n(b.dmg);
        row.best = Math.max(row.best, n(b.dmg));
        row.kills += n(b.kills);
        row.surv += b.survived ? 1 : 0;
      }
      const m = modeRow(c, mode);
      m.b++;
      if (outcome === 'win') m.w++;
      m.dmg += n(b.dmg);
      m.kills += n(b.kills);
    }
    c.battles = c.detailed;
    c.seeded = log.length;
    // The all-time record may go back further than the log: keep its counts.
    const all = n(stats && stats.battles);
    if (all > log.length) {
      c.battles = all;
      c.wins = n(stats.wins); c.losses = n(stats.losses); c.draws = n(stats.draws);
      c.missed = all - log.length;
    }
    return c;
  }

  // What the career screen shows, worked out from a career (no rounding: the UI formats).
  function summary(c) {
    const per = (v, d) => (d ? v / d : null);
    const tankName = (id, fallback) => (SS.data.tankById[id] ? SS.data.tankById[id].name : fallback || id || '?');
    const rec = (k) => (c.best[k] ? { ...c.best[k], tankName: tankName(c.best[k].tank, c.best[k].name), modeLabel: modeLabel(c.best[k].mode) } : null);
    const modes = [...MODE_ORDER, ...Object.keys(c.modes).filter((k) => !MODE_ORDER.includes(k))].filter((k) => c.modes[k]);
    const badges = BADGES.map((b) => {
      const counts = (c.badges[b.id] || []).slice(0, b.levels);
      while (counts.length < b.levels) counts.push(0);
      return { badge: b, counts, total: counts.reduce((a, x) => a + x, 0) };
    });
    return {
      battles: c.battles, wins: c.wins, losses: c.losses, draws: c.draws, since: c.since,
      detailed: c.detailed, seeded: c.seeded, missed: c.missed, spotBattles: c.spotBattles, creditBattles: c.creditBattles,
      winRate: per(c.wins, c.battles),
      avg: {
        dmg: per(c.dmg, c.detailed), kills: per(c.kills, c.detailed), blocked: per(c.blocked, c.detailed),
        spots: per(c.spots, c.spotBattles), hitRate: per(c.hits, c.shots), survival: per(c.survived, c.detailed),
        credits: per(c.credits, c.creditBattles),
      },
      records: { dmg: rec('dmg'), kills: rec('kills'), spots: rec('spots'), credits: rec('credits'), score: rec('score') },
      tanks: Object.entries(c.tanks).map(([id, x]) => ({
        id, name: tankName(id), cls: SS.data.tankById[id] ? SS.data.tankById[id].cls : '',
        b: x.b, winRate: per(x.w, x.b), avgDmg: per(x.dmg, x.b), best: x.best, avgKills: per(x.kills, x.b), survival: per(x.surv, x.b),
      })).sort((a, b) => b.b - a.b || a.name.localeCompare(b.name)),
      modes: modes.map((k) => {
        const m = c.modes[k];
        return { key: k, label: modeLabel(k), b: m.b, winRate: per(m.w, m.b), avgDmg: per(m.dmg, m.b), avgKills: per(m.kills, m.b) };
      }),
      badges,
      badgeTotal: badges.reduce((a, x) => a + x.total, 0),
      badgeKinds: badges.filter((x) => x.total > 0).length,
    };
  }

  SS.awards = {
    BADGES, BADGE, GROUPS, LEVEL_NAMES, T, MODE_ORDER,
    forBattle, score, scoreText, newCareer, normaliseCareer, careerFromLog, addToCareer, summary, modeKey, modeLabel,
  };
})();
