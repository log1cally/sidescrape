// Replays: a battle saved as its starting options plus what the player did, and
// played back exactly. The battle code is deterministic (seeded random numbers,
// fixed 1/60 s steps), so a bot-only battle needs nothing but its options. A
// battle you played adds what your controls produced each step (only when it
// changed) and every order you gave, with the step it happened on.
//
// Each replay also stores a checksum of the battle every second. Playback
// compares them, so a replay that no longer matches (the battle code changed
// since it was recorded, or a different browser rounds maths differently) is
// caught at the second it drifts, instead of silently showing a different battle.
//
// No browser code here, so the tests run it in Node.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const FORMAT = 1;
  // Rule changes that old replays play back without (see legacyOf): 1, wrecks can be shoved
  // (22 Nov 2026, late); 2, the balance pass of 25 Nov 2026 (data.js STATS_BEFORE_REV2) and,
  // the same day, bots no longer picking a firing spot they're already at (bot.js reposition).
  const REV = 2;
  const CHECK_EVERY = 60;            // steps between checksums (one second of battle)
  const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

  // ---- Compact numbers: variable-length, 5 bits per character -----------------
  // A character holds 5 bits of the number plus a "more follows" bit, from a
  // URL-safe 64-letter alphabet. Small numbers (the usual step-to-step change)
  // take one character. Signed numbers are zigzagged first (0, -1, 1, -2 ...).
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const VAL = new Map([...ALPHA].map((c, i) => [c, i]));

  function putUint(out, n) {
    do {
      const c = n % 32;
      n = Math.floor(n / 32);
      out.push(ALPHA[n > 0 ? c + 32 : c]);
    } while (n > 0);
  }
  const putInt = (out, n) => putUint(out, n >= 0 ? n * 2 : -n * 2 - 1);

  function reader(s) {
    let i = 0;
    const uint = () => {
      let n = 0, mul = 1, c;
      do {
        c = VAL.get(s[i++]);
        if (c === undefined) throw new Error('Replay data is damaged');
        n += (c % 32) * mul;
        mul *= 32;
      } while (c >= 32);
      return n;
    };
    return {
      more: () => i < s.length,
      uint,
      int: () => { const z = uint(); return z % 2 === 0 ? z / 2 : -(z + 1) / 2; },
    };
  }

  // Inputs are rows of [tick, throttle, steer, aimX, aimY, fire] as whole numbers
  // (throttle and steer in hundredths). Each row is stored as the steps since the
  // last row, a 5-bit mask of what changed, and the change in each of those.
  function encodeInputs(rows) {
    const out = [];
    let pt = 0;
    const p = [0, 0, 0, 0, 0];
    for (let i = 0; i < rows.length; i += 6) {
      let mask = 0;
      for (let k = 0; k < 5; k++) if (rows[i + 1 + k] !== p[k]) mask |= 1 << k;
      putUint(out, rows[i] - pt);
      putUint(out, mask);
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) putInt(out, rows[i + 1 + k] - p[k]);
      pt = rows[i];
      for (let k = 0; k < 5; k++) p[k] = rows[i + 1 + k];
    }
    return out.join('');
  }

  function decodeInputs(s) {
    const r = reader(s || ''), rows = [];
    let pt = 0;
    const p = [0, 0, 0, 0, 0];
    while (r.more()) {
      pt += r.uint();
      const mask = r.uint();
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) p[k] += r.int();
      if (mask & 16) p[4] = 1 - p[4];
      rows.push(pt, p[0], p[1], p[2], p[3], p[4]);
    }
    return Int32Array.from(rows);
  }

  // ---- Checksum of the battle state -------------------------------------------
  // FNV-1a over every tank's position (to 0.01 px), angles, hit points and
  // whether it's alive (in low gravity its height too), plus shells in flight,
  // capture progress and (maps with props) what is left of each prop.
  function checksum(g) {
    let h = 0x811c9dc5;
    const mix = (n) => { h = Math.imul(h ^ (n | 0), 16777619); };
    for (const t of g.tanks) {
      mix(Math.round(t.x * 100)); mix(Math.round(t.y * 100));
      mix(Math.round(t.angle * 1000)); mix(Math.round(t.turret * 1000));
      mix(t.hp); mix(t.alive ? 1 : 0);
      if (g.lowgrav) mix(Math.round(t.z * 100));
    }
    mix(g.shells.length);
    for (const c of g.cap) mix(Math.round(c * 100));
    if (g.map.props) for (const p of g.map.props) mix(Math.round(p.hp));
    if (g.harvest) g.harvest.mixChecksum(mix);   // Harvest Night: structures, crates, the wave
    // Weather battles: the wind's strength and where the hurricanes are.
    if (g.weather) {
      const w = g.weather;
      if (w.wind) { mix(Math.round(w.wind.s * 1000)); mix(Math.round(w.wind.dir * 1000)); }
      if (w.storms) for (const s of w.storms) { mix(Math.round(s.x * 100)); mix(Math.round(s.y * 100)); }
    }
    return (h >>> 0).toString(36);
  }

  // The battle options a replay needs, as plain JSON (the seed filled in).
  // `mapId`: the team battle's map (none means Holloway Crossing); `harvestMap`:
  // the map a Harvest Night battle chose; `boss` and `event`: Harvest Night's boss and event wave.
  // `weather` and `timeOfDay`: the ones the battle had (the garage settles Random first);
  // none means the old clear day. `teamClasses`: both teams' class lineups, for fair
  // mirrored trials (tools only; the garage never sets it).
  const OPT_KEYS = ['mode', 'teamSize', 'ffaSize', 'composition', 'difficulty', 'allyDifficulty', 'teamDifficulty', 'playerTankId', 'playerName', 'tier', 'tierMix', 'rules', 'jumpTime', 'mapId', 'harvestMap', 'boss', 'event', 'weather', 'timeOfDay', 'teamClasses', 'variant', 'vopts'];
  function cleanOpts(opts, game) {
    const o = { seed: game ? game.seed : opts.seed };
    for (const k of OPT_KEYS) if (opts[k] !== undefined) o[k] = Array.isArray(opts[k]) ? opts[k].slice() : opts[k];
    if (opts.habits && opts.habits.length) o.habits = opts.habits.map((h) => ({ x: h.x, y: h.y, w: h.w }));
    return o;
  }

  // Order arguments: tanks are stored by id.
  const packArg = (a) => (a && typeof a === 'object' && a.def && typeof a.id === 'number' ? { tank: a.id } : a);
  const unpackArg = (a, g) => (a && typeof a === 'object' && typeof a.tank === 'number' ? g.tanks[a.tank] : a);

  // ---- Recording ----------------------------------------------------------------

  class Recorder {
    constructor(game, opts) {
      this.game = game;
      this.opts = cleanOpts(opts, game);
      this.rows = [];
      this.orders = [];
      this.sums = [];
      this.last = null;
      this.out = { throttle: 0, steer: 0, aimX: 0, aimY: 0, fire: false };
      game.recorder = this;
    }

    beforeStep(g) {
      if (g.tick % CHECK_EVERY === 0) this.sums.push(checksum(g));
    }

    // The player's controls for this step, rounded. The battle uses the rounded
    // values, so playing the rounded values back reproduces it exactly.
    capture(tick, it) {
      const T = Math.round(it.throttle * 100) || 0, S = Math.round(it.steer * 100) || 0;
      const X = Math.round(it.aimX) || 0, Y = Math.round(it.aimY) || 0, F = it.fire ? 1 : 0;
      const l = this.last;
      if (!l || l[0] !== T || l[1] !== S || l[2] !== X || l[3] !== Y || l[4] !== F) {
        this.rows.push(tick, T, S, X, Y, F);
        this.last = [T, S, X, Y, F];
      }
      const o = this.out;
      o.throttle = T / 100; o.steer = S / 100; o.aimX = X; o.aimY = Y; o.fire = F === 1;
      return o;
    }

    order(tick, op, args) {
      this.orders.push([tick, op, args.map(packArg)]);
    }

    finish(meta = {}) {
      const g = this.game;
      return {
        format: FORMAT,
        app: 'sidescrape',
        sim: SS.VERSION ? SS.VERSION.sim : null,
        fm: 1,             // recorded with the fixed maths (util.js FM): see legacyOf
        rev: REV,          // and with today's rules
        created: new Date().toISOString(),
        kind: g.player ? 'player' : 'sim',
        opts: this.opts,
        ticks: g.tick,
        result: g.result ? { winner: g.result.winner, reason: g.result.reason, time: Math.round(g.result.time * 1000) / 1000 } : null,
        meta,
        inputs: encodeInputs(this.rows),
        orders: this.orders,
        check: { every: CHECK_EVERY, sums: this.sums.join('.'), end: checksum(g) },
      };
    }
  }

  // ---- Playback -----------------------------------------------------------------

  // Feeds the player's recorded controls back in. It deliberately has no
  // `target`, `state`, `spot` or `peek` fields: bots read those on teammates'
  // controllers, and the live PlayerController doesn't have them either.
  class ReplayController {
    constructor(game, rows) {
      this.game = game;
      this.rows = rows;
      this.i = 0;
      this.intent = { throttle: 0, steer: 0, aimX: 0, aimY: 0, fire: false };
    }

    update() {
      const r = this.rows, k = this.game.tick, it = this.intent;
      while (this.i < r.length && r[this.i] <= k) {
        it.throttle = r[this.i + 1] / 100;
        it.steer = r[this.i + 2] / 100;
        it.aimX = r[this.i + 3];
        it.aimY = r[this.i + 4];
        it.fire = r[this.i + 5] === 1;
        this.i += 6;
      }
      return it;
    }
  }

  // Repeats the player's orders at their recorded steps and compares checksums.
  class Playback {
    constructor(replay, game) {
      this.game = game;
      this.orders = replay.orders || [];
      this.oi = 0;
      const c = replay.check;
      this.every = c && c.every ? c.every : 0;
      this.sums = c && c.sums ? c.sums.split('.') : [];
      this.end = c ? c.end : null;
      this.endTick = replay.ticks;
      this.checked = 0;
      this.driftAt = -1;   // first step whose checksum didn't match, -1 while it matches
    }

    beforeStep(g) {
      while (this.oi < this.orders.length && this.orders[this.oi][0] <= g.tick) {
        const [, op, args] = this.orders[this.oi++];
        g.applyCommand(op, (args || []).map((a) => unpackArg(a, g)));
      }
      if (this.every && this.driftAt < 0 && g.tick % this.every === 0) {
        const want = this.sums[g.tick / this.every];
        if (want !== undefined) {
          this.checked++;
          if (want !== checksum(g)) this.driftAt = g.tick;
        }
      }
    }

    // Once the battle has ended (or run past the recorded end): does the end match?
    checkEnd(g) {
      if (!this.end || this.driftAt >= 0) return;
      if (g.tick !== this.endTick || !g.result || checksum(g) !== this.end) this.driftAt = Math.min(g.tick, this.endTick || g.tick);
    }
  }

  const decoded = new WeakMap();
  function inputsOf(replay) {
    if (!decoded.has(replay)) decoded.set(replay, decodeInputs(replay.inputs));
    return decoded.get(replay);
  }

  // A fresh battle set up to play the replay from the start.
  // Your replays recorded before 22 Nov 2026 (late), when the battle code got its own
  // maths, used the recording browser's Math, so they play back with it (in the same
  // browser they match; in Node or another engine they may drift, as before). Ones from
  // before bots fired once the aim circle fits (fireFit, about 04:45 UTC that day) also
  // play with the old firing rule. Bot battles from a seed (kind 'sim') always use the
  // fixed maths, so they play out the same everywhere.
  // Replays (yours and bot battles) from before wrecks could be shoved keep solid wrecks, and
  // ones from before the 25 Nov 2026 balance pass keep the old tank figures.
  const FIREFIT_FROM = '2026-11-22T04:45:00.000Z';
  function legacyOf(replay) {
    if (!replay) return null;
    const out = {};
    if (replay.kind === 'player' && !replay.fm) { out.nativeMath = true; out.noFireFit = !replay.created || replay.created < FIREFIT_FROM; }
    if (!(replay.rev >= 1)) out.fixedWrecks = true;
    if (!(replay.rev >= 2)) { out.oldStats = true; out.nearSpots = true; }
    return Object.keys(out).length ? out : null;
  }

  function makeGame(replay, { recordEvents = true } = {}) {
    const legacy = legacyOf(replay);
    const g = new SS.Game({ ...replay.opts, recordEvents, ...(legacy ? { legacy } : {}) });
    if (g.player) g.player.controller = new ReplayController(g, inputsOf(replay));
    g.playback = new Playback(replay, g);
    return g;
  }

  // ---- Bot battles from a seed (no recording needed) -----------------------------

  const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
  function simReplay(o = {}) {
    const ffa = o.mode === 'ffa';
    const pick = (v, list, d) => (list.includes(v) ? v : d);
    const opts = { seed: Number.isFinite(+o.seed) && o.seed !== '' ? Math.floor(+o.seed) : (Math.random() * 1e9) | 0 };
    if (+o.tier === 2) opts.tier = 2;
    if (o.mode !== 'ffa' && +o.tierMix > 0) opts.tierMix = Math.floor(+o.tierMix);
    if (o.rules && o.rules !== 'standard' && SS.sim.RULES.includes(o.rules)) opts.rules = o.rules;
    if (opts.rules === 'lowgrav' && +o.jumpTime > 0) opts.jumpTime = +o.jumpTime;
    if (ffa) {
      opts.mode = 'ffa';
      opts.ffaSize = pick(+o.ffaSize, [4, 6, 8], 6);
      opts.difficulty = pick(o.level, LEVELS, 'normal');
    } else if (o.mode === 'harvest') {
      // Harvest Night: a bot team (first level) against the Yield's director (second).
      opts.mode = 'harvest';
      opts.teamSize = pick(+o.teamSize, [1, 2, 3, 4, 5, 6, 7], 5);
      const t = o.teams || ['normal', 'normal'];
      opts.teamDifficulty = [pick(t[0], LEVELS, 'normal'), pick(t[1], LEVELS, 'normal')];
      if (['reaper', 'bloat', 'random'].includes(o.boss)) opts.boss = o.boss;
    } else {
      opts.mode = 'team';
      opts.teamSize = pick(+o.teamSize, [1, 3, 5], 5);
      opts.composition = ['mixed', 'identical'].includes(o.composition) ? o.composition : 'balanced';
      const t = o.teams || ['normal', 'normal'];
      opts.teamDifficulty = [pick(t[0], LEVELS, 'normal'), pick(t[1], LEVELS, 'normal')];
      // Holloway Crossing is the default, so its battles keep the options they always had.
      if (o.map && o.map !== 'holloway' && SS.map.isTeamMap(o.map)) opts.mapId = o.map;
    }
    // Weather and time of day: only when chosen, so old links keep their old battles.
    if (SS.sim.WEATHERS.includes(o.weather)) opts.weather = o.weather;
    if (SS.sim.TIMES.includes(o.timeOfDay)) opts.timeOfDay = o.timeOfDay;
    return {
      format: FORMAT, app: 'sidescrape', sim: o.v || null, rev: REV, created: new Date().toISOString(), kind: 'sim',
      opts, ticks: null, result: null, meta: {}, inputs: '', orders: [], check: null,
    };
  }

  // Watch links: index.html#watch?seed=70004&teams=insane,easy&size=5&comp=balanced
  // or index.html#watch?seed=12&mode=ffa&ffa=6&level=hard. tools/compare.js prints them.
  function linkFor(opts, v) {
    const q = [`seed=${opts.seed}`];
    if (opts.mode === 'ffa') q.push('mode=ffa', `ffa=${opts.ffaSize}`, `level=${(opts.difficulty || 'normal')}`);
    else if (opts.mode === 'harvest') {
      const td = opts.teamDifficulty || [opts.allyDifficulty || 'normal', opts.difficulty || 'normal'];
      q.push('mode=harvest', `teams=${td.join(',')}`, `size=${opts.teamSize || 5}`);
      if (opts.boss) q.push(`boss=${opts.boss}`);
    } else {
      const td = opts.teamDifficulty || [opts.difficulty || 'normal', opts.difficulty || 'normal'];
      q.push(`teams=${td.join(',')}`, `size=${opts.teamSize || 5}`, `comp=${opts.composition || 'balanced'}`);
      if (opts.mapId && opts.mapId !== 'holloway') q.push(`map=${opts.mapId}`);
    }
    if (opts.tier === 2) q.push('tier=2');
    if (opts.tierMix) q.push(`mix=${opts.tierMix}`);
    if (opts.rules && opts.rules !== 'standard') q.push(`rules=${opts.rules}`);
    if (opts.rules === 'lowgrav' && opts.jumpTime) q.push(`jump=${opts.jumpTime}`);
    if (opts.weather) q.push(`weather=${opts.weather}`);
    if (opts.timeOfDay) q.push(`time=${opts.timeOfDay}`);
    if (v) q.push(`v=${v}`);
    return '#watch?' + q.join('&');
  }

  function fromHash(hash) {
    const m = /^#watch\?(.*)$/.exec(hash || '');
    if (!m) return null;
    const p = {};
    for (const part of m[1].split('&')) {
      const [k, v = ''] = part.split('=');
      p[decodeURIComponent(k)] = decodeURIComponent(v);
    }
    return simReplay({
      seed: p.seed, mode: p.mode, ffaSize: p.ffa, level: p.level, teamSize: p.size, composition: p.comp,
      teams: p.teams ? p.teams.split(',') : undefined, v: p.v, tier: p.tier, tierMix: p.mix, rules: p.rules, jumpTime: p.jump, map: p.map, boss: p.boss,
      weather: p.weather, timeOfDay: p.time,
    });
  }

  // What a replay file from elsewhere may say about itself. The replay list shows it, so
  // only short text and plain numbers get through, and the stored results are dropped:
  // Results then plays the battle through to get them, so they can't disagree with the
  // battle, or carry anything that isn't a battle result.
  function cleanMeta(meta) {
    const m = meta && typeof meta === 'object' ? meta : {};
    const text = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
    const num = (v) => (Number.isFinite(v) ? v : 0);
    const out = {};
    if (text(m.title, 200)) out.title = text(m.title, 200);
    if (text(m.outcome, 40)) out.outcome = text(m.outcome, 40);
    const y = m.you;
    if (y && typeof y === 'object' && text(y.tank, 40)) out.you = { tank: text(y.tank, 40), survived: y.survived === true, kills: num(y.kills), dmg: num(y.dmg) };
    return out;
  }

  // Is this something we can play? Returns an error message, or null if it's fine.
  function problem(r) {
    if (!r || typeof r !== 'object' || r.app !== 'sidescrape') return "That isn't a Sidescrape replay.";
    if (r.format !== FORMAT) return `That replay uses format ${r.format}; this version plays format ${FORMAT}.`;
    if (!r.opts || typeof r.opts !== 'object' || typeof r.inputs !== 'string' || !Array.isArray(r.orders)) return 'That replay file is incomplete.';
    if (r.opts.playerTankId && !SS.data.tankById[r.opts.playerTankId]) return 'That replay uses a tank this version doesn\'t have.';
    try { decodeInputs(r.inputs); } catch (e) { return 'That replay file is damaged.'; }
    return null;
  }

  // ---- Scan: play the whole replay once, fast, to build its timeline -------------

  const TEAM_NAMES = { player: ['Your team', 'Enemy'], sim: ['Blue', 'Red'] };
  const PLANS = { normal: 'holding lanes', push: 'pushing', regroup: 'regrouping', stall: 'holding for a draw', allin: 'all-in on their base' };
  const LANE_NAMES = { north: 'left', centre: 'centre', south: 'right' };

  class Scan {
    constructor(replay) {
      this.replay = replay;
      this.game = makeGame(replay, { recordEvents: true });
      this.events = [];
      this.posture = [];
      this.capBand = [];
      this.rotate = [];
      this.fakes = new Set();
      this.hunts = [];
      this.oi = 0;
      this.done = false;
      this.names = TEAM_NAMES[this.game.player ? 'player' : 'sim'];
      this.maxTicks = Math.ceil((this.game.battleTime + SS.sim.COUNTDOWN + 5) / SS.sim.DT);
    }

    who(t) {
      const g = this.game;
      if (t === g.player) return 'You';
      if (t.yu) return `a ${t.def.name}`;
      return `${t.name} (${t.def.name})`;
    }

    teamOf(team) {
      return this.game.mode === 'ffa' ? null : this.names[team];
    }

    add(kind, team, text) {
      this.events.push({ tick: this.game.tick, time: Math.max(0, this.game.time), kind, team, text });
    }

    collect() {
      const g = this.game;
      for (const e of g.events) {
        if (e.type === 'kill') this.add('kill', e.killer ? e.killer.team : -1, e.killer ? `${this.who(e.killer)} destroyed ${this.who(e.victim)}` : `${this.who(e.victim)} ${e.cause === 'storm' ? 'was destroyed by a hurricane' : 'was caught outside the zone'}`);
        else if (e.type === 'ability' && e.tank === g.player && !g.playerBot) this.add('order', e.tank.team, `You used ${orderText('ability', [e.name, e.target], g)}`);
        // Harvest Night: the waves, the boss and the crates.
        else if (e.type === 'ywave') this.add('plan', 0, `Wave ${e.n}: ${e.label}${e.event ? ` (${e.event})` : ''}`);
        else if (e.type === 'ywaveend') this.add('cap', 0, `Wave ${e.n} cleared`);
        else if (e.type === 'yboss') this.add('kill', 1, `The boss arrives`);
        else if (e.type === 'ycrate' && e.what === 'lost') this.add('cap', 1, 'A crate was hauled off the map');
        else if (e.type === 'vline') this.add(e.kind || 'plan', e.team != null ? e.team : 0, e.text);   // a variant's own line (src/modes/)
      }
      g.events.length = 0;
      if (g.squads) {
        for (const sq of g.squads) {
          const k = sq.team, tn = this.names[k];
          if (this.posture[k] !== sq.posture) {
            if (this.posture[k] !== undefined) this.add('plan', k, `${tn} plan: ${PLANS[sq.posture] || sq.posture}`);
            this.posture[k] = sq.posture;
          }
          if (sq.lastRotate !== undefined && sq.lastRotate !== this.rotate[k]) {
            if (sq.rotation) this.add('plan', k, `${tn} rotates to the ${LANE_NAMES[sq.rotation.lane] || sq.rotation.lane} lane`);
            this.rotate[k] = sq.lastRotate;
          }
          const hs = sq.huntStats, was = this.hunts[k] || { started: 0, gaveUp: 0, killed: 0 };
          if (hs.started > was.started && sq.hunt) this.add('plan', k, `${tn} hunts ${this.who(sq.hunt.target)}, last seen ${Math.round(g.time - sq.hunt.seenAt)} s ago`);
          if (hs.gaveUp > was.gaveUp) this.add('plan', k, `${tn} gives up the hunt and goes for the base`);
          this.hunts[k] = { started: hs.started, gaveUp: hs.gaveUp, killed: hs.killed };
          for (const t of sq.bots()) {
            const o = sq.orders.get(t);
            if (o && o.fake && !this.fakes.has(t)) { this.fakes.add(t); this.add('plan', k, `${this.who(t)} fakes a capture`); }
            if (o && !o.fake) this.fakes.delete(t);
          }
        }
      }
      if (g.mode === 'team') {
        for (let k = 0; k < 2; k++) {
          const band = Math.floor(g.cap[k] / 25);
          const was = this.capBand[k] || 0;
          if (band > was) this.add('cap', 1 - k, `${this.names[1 - k]} capturing ${k === 0 && this.game.player ? 'your' : this.names[k] + "'s"} base: ${band * 25}%`);
          else if (band === 0 && was > 0) this.add('cap', k, `${this.names[k]} base capture reset`);
          this.capBand[k] = band;
        }
      }
    }

    // Runs for up to `budgetMs` (all of it if omitted). True when finished.
    run(budgetMs = Infinity) {
      if (this.done) return true;
      const g = this.game, t0 = now();
      while (!g.result && g.tick < this.maxTicks) {
        const orders = this.replay.orders || [];
        while (this.oi < orders.length && orders[this.oi][0] <= g.tick) {
          const [, op, args] = orders[this.oi++];
          if (op === 'takeover') this.add('order', g.player ? g.player.team : 0, 'You left: a bot took over your tank');
          else if (op !== 'jump' && op !== 'ability') this.add('order', 0, `Your order: ${orderText(op, args, g)}`); // jumps aren't orders; abilities are listed when they fire
        }
        g.step();
        this.collect();
        if ((g.tick & 63) === 0 && now() - t0 > budgetMs) return false;
      }
      g.playback.checkEnd(g);
      this.ticks = g.tick;
      this.result = g.result;
      this.driftAt = g.playback.driftAt;
      this.checked = g.playback.checked;
      if (g.result) {
        const r = g.result;
        const text = g.vmode && g.vmode.endText ? g.vmode.endText(r) : g.harvest
          ? { night: 'The night is won', crates: 'The Yield hauled off every crate', destroyed: 'Every tank was destroyed', time: 'The night ran out of time' }[r.reason] || r.reason
          : g.mode === 'ffa'
          ? `${r.winner >= 0 ? this.who(g.tanks.find((t) => t.team === r.winner)) : 'Nobody'} wins (${r.reason === 'last' ? 'last tank standing' : 'time ran out'})`
          : r.winner === -1 ? `Draw (${r.reason})` : `${this.names[r.winner]} wins by ${r.reason === 'captured' ? 'capturing the base' : r.reason === 'destroyed' ? 'destroying every enemy' : r.reason}`;
        this.add('end', r.winner, text);
        this.resultText = text;
      }
      this.done = true;
      return true;
    }

    get progress() {
      const total = this.replay.ticks || this.maxTicks;
      return Math.min(1, this.game.tick / total);
    }
  }

  function orderText(op, args, g) {
    const a = (args || []).map((x) => unpackArg(x, g));
    const name = (t) => (t && t.name) || '?';
    switch (op) {
      case 'setStance': return `team ${SS.squad.STANCE_LABEL[a[0]] || a[0]}`;
      case 'setLane': return `${name(a[0])} to the ${LANE_NAMES[a[1]] || a[1]} lane`;
      case 'setMode': return `${name(a[0])} ${a[1]}`;
      case 'sendTo': return `send ${name(a[0])} to a marker`;
      case 'sendAll': return 'send everyone to a marker';
      case 'clearGoal': return `${name(a[0])} back to normal`;
      case 'clearAllGoals': return 'cancel all markers';
      case 'attack': return `attack ${name(a[0])}`;
      case 'ability': { const A = SS.data.ABILITIES[a[0]]; return `${A ? A.name : a[0]}${a[1] ? ` on ${name(a[1])}` : ''}`; }
      case 'guardGenerators': return 'guard the generators';
      case 'holdSilos': return 'hold the silos';
      case 'huntCarriers': return 'hunt carriers';
      default: return op;
    }
  }

  // The name of the map a battle's options play on.
  function mapName(o) {
    const M = SS.data.MAPS;
    if (o.mode === 'ffa') return M.quarry.name;
    if (o.mode === 'harvest') return (M[o.harvestMap] || M.holloway).name;
    return M[SS.map.teamMapId(o.mapId)].name;
  }

  // A battle's weather and time of day in words ("Storm, dusk"), or '' for a
  // battle that has neither (older ones, and Harvest Night).
  function weatherText(o) {
    if (!o || o.mode === 'harvest') return '';
    const S = SS.sim, w = S.WEATHER_LABEL[o.weather], t = S.TIME_LABEL[o.timeOfDay];
    return w && t ? `${w}, ${t.toLowerCase()}` : w || t || '';
  }

  // A one-line name for the replay list and the player.
  function describe(r) {
    const o = r.opts || {};
    const L = (d) => (SS.DIFFICULTY && SS.DIFFICULTY[d] ? SS.DIFFICULTY[d].label : d || 'Normal');
    const n = o.teamSize || 5;
    if (o.mode === 'harvest') {
      const td = o.teamDifficulty || [o.allyDifficulty || 'normal', o.difficulty || 'normal'];
      const t = SS.data.tankById[o.playerTankId];
      const who = r.kind === 'player' ? `${t ? t.name : 'Your tank'} · ` : 'Bot night · ';
      return `${who}Harvest Night · ${mapName(o)} · team of ${n} · ${L(td[0])} team, ${L(td[1])} Yield${r.kind === 'player' ? '' : ` · seed ${o.seed}`}`;
    }
    const VM = o.variant && SS.modes && SS.modes[o.variant];
    if (VM && VM.describe) return VM.describe(r);   // a variant names its own battles (src/modes/)
    const sky = weatherText(o);
    const variant = o.variant && SS.modes && SS.modes[o.variant] ? `${SS.modes[o.variant].label} · ` : '';   // a mode variant (src/modes/)
    const mode = variant + (o.mode === 'ffa' ? `free-for-all (${o.ffaSize || 6})` : `${n}v${n}${o.composition === 'mixed' || o.composition === 'identical' ? ' ' + o.composition : ''}`) + ` · ${mapName(o)}` + (sky ? ` · ${sky}` : '');
    if (r.kind === 'player') {
      const t = SS.data.tankById[o.playerTankId];
      const enemy = o.difficulty || 'normal';
      const ally = o.allyDifficulty || (enemy === 'insane' || enemy === 'impossible' ? 'hard' : 'normal');
      const levels = o.mode === 'ffa' || n === 1 ? `${L(enemy)} bots` : `${L(ally)} team vs ${L(enemy)}`;
      const rules = (o.rules && o.rules !== 'standard' ? ` · ${SS.sim.RULE_LABEL[o.rules]}` : '') + (o.tierMix ? ` · mixed tiers (${o.tierMix} tier II a team)` : '');
      return `${t ? t.name : 'Your tank'} · ${mode}${rules} · ${levels}`;
    }
    const tier = (o.tierMix ? ` · mixed tiers (${o.tierMix} tier II a team)` : o.tier === 2 ? ' · tier II' : '') + (o.rules && o.rules !== 'standard' ? ` · ${SS.sim.RULE_LABEL[o.rules]}` : '');
    if (o.mode === 'ffa') return `Bot battle · ${mode}${tier} · ${L(o.difficulty)} · seed ${o.seed}`;
    const td = o.teamDifficulty || [o.difficulty, o.difficulty];
    return `Bot battle · ${L(td[0])} (blue) vs ${L(td[1])} (red) · ${mode}${tier} · seed ${o.seed}`;
  }

  SS.replay = {
    FORMAT, REV, CHECK_EVERY, Recorder, ReplayController, Playback, Scan,
    encodeInputs, decodeInputs, checksum, cleanOpts, makeGame, legacyOf, simReplay, linkFor, fromHash, problem, describe, mapName, weatherText, cleanMeta,
  };
})();
