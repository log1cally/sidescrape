// The battle simulation. No rendering or input here, so it runs headless in Node.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom, A = SS.armour;
  const DEG = U.DEG;

  const DT = 1 / 60;
  const BATTLE_TIME = 300;       // seconds; a draw if nobody wins first
  const COUNTDOWN = 3;
  // Squad methods the player can call through Game.command (and a replay can repeat).
  // The last three are Harvest Night's (src/yield/allies.js).
  const COMMANDS = ['setStance', 'setLane', 'setMode', 'sendTo', 'clearGoal', 'sendAll', 'clearAllGoals', 'attack', 'guardGenerators', 'holdSilos', 'huntCarriers'];
  // Base capture: 100 points. One tank takes 90 s, two 60 s, three or more 45 s
  // (more than three add nothing). Slow on purpose: the base is there to stop the
  // last tanks hiding, not to replace the fight. The slowest tank, driving back from
  // the enemy base, has the cappers in sight in about 36 s, so it can always make a
  // fight of it; and any hit on a capper wipes that tank's points.
  const CAP_TIME = [Infinity, 90, 60, 45];
  const CAP_MAX_TANKS = 3;
  // A damaging hit on a capturing tank wipes its own points and halves those of its
  // teammates capturing with it, so defenders who are still fighting for the base
  // knock the capture well back (three at 60% drop to 20%, not 40%).
  const CAP_HIT_KEEP = 0.5;
  const capRate = (n) => (n <= 0 ? 0 : 100 / CAP_TIME[Math.min(n, CAP_MAX_TANKS)]); // points per second, all cappers together
  const SPOT_LINGER = 6;         // seconds a tank stays visible after line of sight breaks (1.5 until the evening of 20 Nov 2026)
  const TRACK_REPAIR = 2;        // seconds a tank can't drive after a hit breaks its tracks (3.5 until 21 Nov 2026: too long)
  const PROXIMITY_SPOT = 110;    // always spotted this close
  const FIRE_REVEAL = 3;         // seconds that firing ruins camouflage
  const SHELL_RANGE = 1265;     // how far a cannon shell flies (950 until 20 Nov 2026, then 1,150 until later that evening)
  const BUSH_CAMO = 0.3;
  const MAX_CAMO = 0.75;
  // Free-for-all
  const ZONE_START = 60, ZONE_END = 220, ZONE_MIN_R = 280, ZONE_DPS = 32;
  const HEAL_KILL = 0.25, HEAL_ASSIST = 0.10, ASSIST_SHARE = 0.25, ASSIST_WINDOW = 30;
  // Credits per battle: per point of damage, spot assist and blocked damage, per
  // kill and spot, per capture point earned or wiped, plus taking part and surviving.
  // Winning adds half again.
  const EARN = { base: 200, dmg: 1, spotDmg: 0.8, blocked: 0.25, kill: 100, spot: 60, capture: 2, defence: 3, survive: 100, winMult: 1.5 };
  const BATTLE_TIMES = { 1: 300, 2: 360 };  // seconds, by tier
  const RULES = ['standard', 'mayhem', 'lowgrav'];
  const COMPOSITIONS = ['balanced', 'mixed', 'identical']; // team battles' Teams option
  const RULE_LABEL = { standard: 'Standard', mayhem: 'Mayhem', lowgrav: 'Low gravity' };
  const DEFAULT_JUMP_TIME = 3;   // seconds in the air, low gravity (the garage offers 0.8-3 s)
  const MEMORY_MAX = 30;         // seconds a team remembers an enemy's last position
  const RAM_MIN_SPEED = 30;      // closing speed (px/s) below which a collision is just a bump
  const RAM_K = 0.35;            // ram damage per unit of (reduced mass x excess speed)
  // Low gravity ('lowgrav' rules): tanks drive faster and gain and lose speed
  // quicker, and every class but heavies can jump. Heights are in px, like
  // distances; how tall buildings, walls and rocks are is in map.js (SS.map.HEIGHT).
  const LOW = {
    speed: { light: 1.6, medium: 1.45, td: 1.35, heavy: 1.25 }, // top speed (forward and reverse) x standard
    accelUp: 1.6,        // top speeds gained per second (standard 1.2)
    accelDown: 3.5,      // top speeds lost per second braking or reversing (standard 2.5)
    turn: 1.2,           // hull turn rate x standard, so the faster tanks still get round corners
    peak: 60,            // height at the top of a jump, whatever the jump time
    cooldown: { light: 4, medium: 5, td: 6 }, // seconds from landing until the next jump
    hull: 18,            // a tank's height: shells and tanks only meet this close in height
    slide: 160,          // px/s sliding off a roof or a tank after landing on it
    landK: 0.12,         // landing on a tank: damage per (reduced mass x excess impact speed)
    landMin: 30,         // impact speed (px/s) below which landing on a tank does no damage
  };
  // How much of a landing's force gets through a plate: all of it through thin
  // armour, falling to a fifth at 60 mm and over.
  const plateFactor = (mm) => U.clamp(1.2 - mm / 60, 0.2, 1);
  // Driving through a fence, crate or hay bale (maps with props) breaks it and
  // costs speed: a light tank keeps about half, a super-heavy most of it; then a
  // short drag while the wreckage clears the tracks.
  const CRUSH_DRAG = 0.7, CRUSH_DRAG_TIME = 0.5;
  const crushKeep = (mass) => U.clamp(0.35 + mass / 120, 0.5, 0.9);
  const FLAME_PROP = 0.6;        // share of flame damage props take (they burn, then break)
  // Weather and time of day, for team battles and free-for-all (Harvest Night has
  // its own night). A battle without opts.weather has none of it: no weather
  // state and no extra random numbers, so it is exactly the battle it always was.
  // Time of day is lighting only (render.js): the battle just carries it. The
  // garage settles Random into one of these, so a replay records the real one.
  const WEATHERS = ['clear', 'rain', 'fog', 'storm', 'severe'];
  const WEATHER_LABEL = { clear: 'Clear', rain: 'Rain', fog: 'Fog', storm: 'Storm', severe: 'Severe storm' };
  const WEATHER_ODDS = { clear: 30, rain: 25, fog: 20, storm: 15, severe: 10 };   // Random's weights
  const TIMES = ['day', 'dawn', 'dusk', 'night'];
  const TIME_LABEL = { day: 'Day', dawn: 'Dawn', dusk: 'Dusk', night: 'Night' };
  const TIME_ODDS = { day: 40, dawn: 20, dusk: 20, night: 20 };
  // view: every tank's view range is multiplied by this (yours and the bots' alike).
  // wind: top speed gained driving straight downwind (lost upwind) at full strength;
  // push: px/s a stopped light tank drifts at full strength; air: px/s² on a
  // low-gravity jumper; lightning: seconds between flashes; storms: hurricanes.
  const WEATHER = {
    clear: { view: 1 },
    rain: { view: 0.9 },
    fog: { view: 0.6 },
    storm: { view: 0.85, wind: 0.12, push: 3, air: 12, lightning: [8, 20] },
    severe: { view: 0.8, wind: 0.2, push: 5, air: 18, lightning: [5, 12], storms: [1, 2] },
  };
  const PUSH_MASS = 18;          // tonnes: tanks this light feel the full push; heavier ones less (by mass, down to a fifth)
  const GUST_STEPS = 120;        // a new gust (55-100% strength) and a wobble (±8°) in the wind's direction every 2 s
  // Hurricanes (severe storms): radius (px), drift speed (px/s), damage per second
  // at the edge and the centre, swirl and outward fling (px/s, light tanks; less
  // by mass), hull spin (rad/s at the centre), sheds' damage per second, and how
  // far from a base (plus its radius and the storm's) they keep their centre.
  const STORM = { r: [70, 110], speed: [20, 35], dpsEdge: 20, dpsCore: 45, swirl: 32, fling: 10, spin: 0.5, shedDps: 60, keepOut: 220, spawnKeep: 700 };
  // Random settled into a real choice by its odds (the garage does this with
  // Math.random before the battle, so the replay records what was played).
  function settle(choice, list, odds, rand) {
    if (list.includes(choice)) return choice;
    let r = rand() * list.reduce((a, k) => a + odds[k], 0);
    for (const k of list) { r -= odds[k]; if (r < 0) return k; }
    return list[0];
  }
  const settleWeather = (choice, rand = Math.random) => settle(choice, WEATHERS, WEATHER_ODDS, rand);
  const settleTime = (choice, rand = Math.random) => settle(choice, TIMES, TIME_ODDS, rand);

  const ABI = SS.data.ABILITIES; // Mayhem abilities (numbers in data.js)
  // Broad-phase margin for shells and sight lines past tanks: the biggest tank's
  // half-diagonal and a little more, from the tank data, never under the 40 px it
  // always was (the biggest is 34.7 px today). A bigger tank added later still gets hit.
  const TANK_REACH = Math.max(40, Math.ceil(Math.max(...SS.data.TANKS.map((d) => FM.hypot(d.len, d.wid) / 2)) + 5));
  // Two touching tanks share a key: unique for any number of tanks (ids run 0..n-1;
  // the stride was 100, which would have mixed pairs up from 100 tanks).
  const PAIR_STRIDE = 100000;
  const WRECK_NAV_STEP = 12;     // px a shoved wreck moves before the bots' path cells are re-marked (half a nav cell)

  // Mayhem: a tank's ability state. Null under the other rules, so they never touch it.
  function makeAbilities(def) {
    const pair = SS.data.MAYHEM_PAIRS[def.id];
    if (!pair) return null;
    return {
      active: pair[0], passive: pair[1],
      on: false, until: -99, readyAt: 0, uses: 0,
      target: null,              // Bullseye: the enemy this tank marked
      markedBy: null,            // Bullseye: the enemy marking this tank
      loan: 0,                   // Berserk: hit points held back while it's on
      pack: 0,                   // Wolfpack: teammates in range right now
      shieldAt: ABI.deflector.first, deflected: 0,
      repairAt: 0, salvAcc: 0, salvShown: 0, salvShownAt: -99,
    };
  }

  // opts.teamClasses: ['heavy', 'td', ...] (both teams) or [[...], [...]] (one per
  // team), each teamSize classes long. Anything else means "roll as usual" (null).
  function parseTeamClasses(v, n) {
    if (!Array.isArray(v) || !v.length) return null;
    const lists = Array.isArray(v[0]) ? v : [v, v];
    if (lists.length !== 2) return null;
    const ok = (l) => Array.isArray(l) && l.length === n && l.every((c) => SS.data.CLASSES.includes(c));
    return ok(lists[0]) && ok(lists[1]) ? [lists[0].slice(), lists[1].slice()] : null;
  }

  class Tank {
    constructor(game, def, team, slot, spawn, name, isPlayer) {
      // A replay from before the 25 Nov 2026 balance pass plays with the old figures (data.js).
      if (game.oldStats) def = SS.data.statsBeforeRev2(def);
      this.id = game.tanks.length;
      this.game = game;
      this.def = def;
      this.team = team;
      this.slot = slot;
      this.name = name;
      this.isPlayer = isPlayer;
      this.x = spawn.x;
      this.y = spawn.y;
      this.angle = spawn.angle;
      this.turretRel = 0;
      this.vel = 0;
      this.turnRate = 0;
      this.vx = 0;
      this.vy = 0;
      this.hp = def.hp;
      this.alive = true;
      this.reloadLeft = 1;
      this.disp = def.disp * 3;
      this.trackedUntil = -99;
      this.engineUntil = -99;
      this.gunUntil = -99;
      this.lastFired = -99;
      this.lastHitAt = -99;
      this.crushUntil = -99;     // maps with props: slowed by wreckage until then
      this.stillTime = 0;
      this.inBush = false;
      this.spottedUntil = new Array(game.numTeams).fill(-99);
      this.firedSeen = new Array(game.numTeams).fill(-99); // when each team last saw (or felt) this tank fire
      this.dmgLog = new Map();   // attacker id -> { dmg, t }, for kill assists
      this.lastUnseenHit = null; // { x, y, t } of a shot from a shooter we couldn't see
      this.capPts = 0;
      this.ammo = def.magazine || 0;   // machine gun: rounds left in the belt (regrows when not firing)
      this.fuel = def.fuel || 0;       // flamethrower: seconds of flame left
      this.flaming = false;
      this.flameAcc = new Map();       // target -> fractional flame damage not yet applied
      this.deathTime = null;
      this.killer = null;
      this.controller = null;
      // Low gravity: height above the ground, the jump in progress ({ t0, vx, vy }),
      // a slide off something it landed on, and when it may jump again.
      this.z = 0;
      this.zPrev = 0;
      this.air = null;
      this.slide = null;
      this.jumpReadyAt = 0;
      this.jumps = 0;
      this.intent = {
        throttle: 0, steer: 0,
        aimX: spawn.x + FM.cos(spawn.angle) * 300, aimY: spawn.y + FM.sin(spawn.angle) * 300,
        fire: false,
      };
      this.stats = {
        dmg: 0, kills: 0, blocked: 0, shots: 0, hits: 0, pens: 0,
        ricochetsTaken: 0, nonPensTaken: 0, dmgTaken: 0, ricochetsDealt: 0, nonPensDealt: 0, ramDmg: 0,
        spots: 0,      // enemies this tank was first on its team to spot (once per enemy)
        spotDmg: 0,    // damage teammates did to enemies while this tank was spotting them
        capture: 0,    // base capture points earned
        defence: 0,    // enemy capture points wiped by this tank's hits
      };
      this.spottedBy = new Array(game.numTeams).fill(null); // team -> the tank of theirs spotting this one
      this.everSpotted = new Array(game.numTeams).fill(false); // a spot counts once per enemy per battle
      this.ab = game.rules === 'mayhem' ? makeAbilities(def) : null;
    }

    get turret() {
      return U.wrapAngle(this.angle + this.turretRel);
    }

    obb() {
      return { x: this.x, y: this.y, angle: this.angle, hw: this.def.len / 2, hh: this.def.wid / 2 };
    }

    camoFactor(time) {
      let camo = this.def.camo * (this.stillTime > 0.5 ? 1 : 0.5);
      if (this.inBush) camo += BUSH_CAMO;
      if (time - this.lastFired < FIRE_REVEAL) camo *= 0.25;
      return Math.min(camo, MAX_CAMO);
    }
  }

  class Game {
    constructor(opts = {}) {
      this.seed = opts.seed != null ? opts.seed : (Math.random() * 1e9) | 0;
      // An old replay (replay.js legacyOf) plays with the browser's own maths and, from
      // before bots fired once the aim circle fits, the old firing rule. Every other
      // battle uses the fixed maths (util.js FM) and today's rules.
      U.FM.native = !!(opts.legacy && opts.legacy.nativeMath);
      this.noFireFit = !!(opts.legacy && opts.legacy.noFireFit);
      // Before 22 Nov 2026 (late) wrecks didn't move: old replays keep them solid (shoveWrecks).
      this.fixedWrecks = !!(opts.legacy && opts.legacy.fixedWrecks);
      // Before the 25 Nov 2026 balance pass: four tanks had other figures (data.js STATS_BEFORE_REV2).
      this.oldStats = !!(opts.legacy && opts.legacy.oldStats);
      // Before then too, a bot could pick a firing spot it was already at (bot.js reposition).
      this.nearSpots = !!(opts.legacy && opts.legacy.nearSpots);
      this.rng = U.makeRng(this.seed);
      // Modes: 'team' (1v1, 3v3 or 5v5 with bases), 'ffa' (every tank for itself) or
      // 'harvest' (Harvest Night: a team of 1 to 7 against the Yield, src/yield/).
      this.mode = opts.mode === 'ffa' ? 'ffa' : opts.mode === 'harvest' && SS.yield ? 'harvest' : 'team';
      this.teamSize = this.mode === 'team' ? ([1, 3, 5].includes(opts.teamSize) ? opts.teamSize : 5)
        : this.mode === 'harvest' ? (Number.isInteger(opts.teamSize) && opts.teamSize >= 1 && opts.teamSize <= 7 ? opts.teamSize : 5) : 1;
      this.ffaSize = this.mode === 'ffa' ? ([4, 6, 8].includes(opts.ffaSize) ? opts.ffaSize : 6) : 0;
      this.numTeams = this.mode === 'ffa' ? this.ffaSize : 2;
      // Variants (src/modes/): Last Stand and Boss Raid are team battles, Battle Royale a
      // free-for-all, each with its own rules in a module, SS.modes[id] (see
      // src/modes/modes.js). Unset for every ordinary battle, which plays exactly as before.
      const VM = opts.variant && SS.modes && SS.modes[opts.variant];
      this.variant = VM && VM.base === this.mode ? opts.variant : null;
      this.vopts = this.variant && opts.vopts ? { ...opts.vopts } : {};  // the variant's own options
      this.vmode = null;               // the variant's live state (what its setup returned)
      this.noCapture = false;          // a variant can switch base capture off
      this.tankReach = 0;              // a variant with a bigger tank widens TANK_REACH (Boss Raid); 0 = TANK_REACH
      // Teams: 'balanced' (same classes), 'mixed' (any classes) or 'identical' (the
      // same tank models, slot for slot: a mirror match).
      this.composition = COMPOSITIONS.includes(opts.composition) ? opts.composition : 'balanced';
      // Optional fixed class lineups (team battles), for fair trials: one list of
      // teamSize classes that both teams get (a mirror), or [team 0's, team 1's].
      // Unset by default, so ordinary battles roll their teams exactly as before.
      this.fixedClasses = this.mode === 'team' ? parseTeamClasses(opts.teamClasses, this.teamSize) : null;
      // One tier per battle: the player's tank's, or opts.tier for bot battles.
      const pd = opts.playerTankId ? SS.data.tankById[opts.playerTankId] : null;
      this.tier = SS.data.TIERS.includes(opts.tier) ? opts.tier : pd ? pd.tier : 1;
      // Mixed tiers (team battles): tierMix tier II tanks a team, the rest tier I, in the
      // same slots on both sides. The player's tank counts towards its own tier.
      const mix = (this.mode === 'team' || this.mode === 'harvest') && this.teamSize > 1 && Number.isInteger(opts.tierMix) ? U.clamp(opts.tierMix, 1, this.teamSize - 1) : null;
      this.tierMix = mix;
      if (mix) this.tier = 2; // the battle's top tier
      // Any tier II tank makes the battle six minutes, not five: they're tougher and slower.
      this.battleTime = BATTLE_TIMES[this.tier] || BATTLE_TIME;
      // Battle rules on top of the mode: 'standard', 'mayhem' (every tank has one
      // active and one passive ability) or 'lowgrav' (low gravity: faster, jumps).
      // Harvest Night always plays standard rules (its own units know nothing of abilities or jumps).
      this.rules = this.mode !== 'harvest' && RULES.includes(opts.rules) ? opts.rules : 'standard';
      this.jumpTime = opts.jumpTime > 0 ? opts.jumpTime : DEFAULT_JUMP_TIME; // low gravity: seconds in the air
      this.lowgrav = this.rules === 'lowgrav';
      // Team battles pick their map by id (opts.mapId; Holloway Crossing unless told
      // otherwise); free-for-all is always Ashfall Quarry.
      this.map = opts.map || SS.map.forGame(this.mode === 'ffa' ? 'quarry' : SS.map.teamMapId(opts.mapId));
      this.mapId = this.map.id;
      this.refreshBlockers();
      this.recordEvents = opts.recordEvents !== false;
      this.time = -COUNTDOWN;
      this.tick = 0;                   // steps taken; replays key inputs and orders to it
      this.recorder = null;            // SS.replay.Recorder while a battle is being recorded
      this.playback = null;            // SS.replay.Playback while a replay is being watched
      this.playerBot = false;          // true once a bot has taken over the player's tank
      this.tanks = [];
      this.shells = [];
      this.events = [];
      this.result = null;
      this.cap = new Array(this.numTeams).fill(0);            // cap[team] = progress on that team's own base
      this.teamLastSpot = new Array(this.numTeams).fill(-99); // last time each team had an enemy in sight
      this.memory = Array.from({ length: this.numTeams }, () => new Map()); // team -> enemy id -> last sighting
      this.danger = new Array(this.numTeams).fill(null);       // team -> grid of ground known enemies cover
      this.dangerTimer = 0;
      this.deathOrder = [];
      this.habitLog = [];              // where the player fires from (for the Insane level's habit learning)
      this.habits = opts.habits || []; // hot spots learnt from earlier battles: { x, y, w }
      this.zone = this.mode === 'ffa'
        ? { x: this.map.W / 2, y: this.map.H / 2, r: FM.hypot(this.map.W, this.map.H) / 2 + 20, r0: FM.hypot(this.map.W, this.map.H) / 2 + 20, tick: 0 }
        : null;
      this.spotTimer = 0;
      this.player = null;
      this.contacts = new Set();       // tank pairs touching last step (ramming needs a fresh impact)
      this.navExtra = new Uint8Array(this.map.nav.cols * this.map.nav.rows); // wrecks, for pathfinding
      this.ramCooldown = new Map();
      // Difficulty per team. With a player, the enemy gets the chosen level and
      // your teammates play at Normal; in bot-only games both teams match.
      // Insane enemies get Hard teammates on your side.
      const d = opts.difficulty || 'normal';
      if (opts.teamDifficulty) this.difficulty = opts.teamDifficulty.slice();
      else if (this.mode === 'ffa') this.difficulty = new Array(this.numTeams).fill(d);
      else if (opts.playerTankId) this.difficulty = [opts.allyDifficulty || (d === 'insane' || d === 'impossible' ? 'hard' : 'normal'), d];
      else this.difficulty = [d, d];
      this.setupTeams(opts);
      // Weather and time of day (see WEATHER). Clear weather has no state at all.
      this.weatherId = null;     // 'clear', 'rain', 'fog', 'storm' or 'severe' when the options chose one
      this.timeOfDay = null;     // 'day', 'dawn', 'dusk' or 'night' (lighting only)
      this.weather = null;       // the live weather: view, wind, hurricanes
      this.storms = null;        // severe storms: the hurricanes (public: drawn for everyone)
      this.stormGrid = null;     // severe storms: path cost of ground a hurricane covers or soon will
      this.stormBlind = false;   // tests only: bots ignore hurricanes (the no-avoidance baseline)
      if (opts.mode !== 'harvest') {
        if (WEATHERS.includes(opts.weather)) this.weatherId = opts.weather;
        if (TIMES.includes(opts.timeOfDay)) this.timeOfDay = opts.timeOfDay;
        if (this.weatherId && this.weatherId !== 'clear') this.weather = this.makeWeather(this.weatherId);
      }
      if (this.variant) this.vmode = SS.modes[this.variant].setup(this, opts) || null;
    }

    setupTeams(opts) {
      if (this.mode === 'harvest') { SS.yield.setup(this, opts); return; }
      const playerDef = opts.playerTankId ? SS.data.tankById[opts.playerTankId] : null;
      const names = SS.data.BOT_NAMES.slice();
      const pickName = () => names.splice(Math.floor(this.rng() * names.length), 1)[0];
      const addTank = (def, team, slot, spawn, isPlayer) => {
        const tank = new Tank(this, def, team, slot, spawn, isPlayer ? opts.playerName || 'You' : pickName(), isPlayer);
        tank.lane = 'centre';
        this.tanks.push(tank);
        if (isPlayer) this.player = tank;
      };
      if (this.mode === 'ffa') {
        const spawns = this.map.ffaSpawns(this.ffaSize, this.rng);
        for (let i = 0; i < this.ffaSize; i++) {
          const isPlayer = i === 0 && !!playerDef;
          addTank(isPlayer ? playerDef : this.rng.pick(SS.data.tanksOfTier(this.tier)), i, 0, spawns[i], isPlayer);
        }
        this.squads = null;
      } else {
        const classes = this.teamClasses(playerDef);
        // 5v5 uses every spawn; smaller teams use the central ones.
        const spawnOrder = this.teamSize === 5 ? [0, 1, 2, 3, 4] : this.teamSize === 3 ? [3, 1, 2] : [3];
        const playerSlot = playerDef ? classes[0].indexOf(playerDef.cls) : -1;
        // Which slots are tier II (mixed tiers only; mirrored for both teams).
        let t2 = null;
        if (this.tierMix) {
          t2 = new Set(playerDef && playerDef.tier === 2 ? [playerSlot] : []);
          const rest = [...Array(this.teamSize).keys()].filter((s) => s !== playerSlot);
          while (t2.size < this.tierMix) t2.add(rest.splice(Math.floor(this.rng() * rest.length), 1)[0]);
        }
        const tierOf = (slot) => (t2 ? (t2.has(slot) ? 2 : 1) : this.tier);
        // Identical teams: the red tank in each slot is a copy of the blue one (your own
        // tank included), so only blue's models are rolled.
        const blue = [], copy = (slot) => this.composition === 'identical' && classes[1][slot] === classes[0][slot];
        for (let team = 0; team < 2; team++) {
          for (let slot = 0; slot < this.teamSize; slot++) {
            const isPlayer = team === 0 && slot === playerSlot;
            const def = isPlayer ? playerDef : team === 1 && copy(slot) ? blue[slot]
              : this.rng.pick(SS.data.byTier[tierOf(slot)][classes[team][slot]]);
            if (team === 0) blue[slot] = def;
            addTank(def, team, slot, this.map.spawns[team][spawnOrder[slot]], isPlayer);
          }
        }
        // Each team's commander assigns lanes and buddies before the bots start.
        this.squads = SS.Squad ? [new SS.Squad(this, 0), new SS.Squad(this, 1)] : null;
      }
      for (const t of this.tanks) {
        if (!t.isPlayer && SS.BotController) t.controller = new SS.BotController(t, this);
      }
    }

    // Tank classes for each team. Balanced (and Identical): both teams get the same
    // classes. Mixed: any classes at random, so teams can be lopsided.
    teamClasses(playerDef) {
      const n = this.teamSize, base = SS.data.COMPOSITION;
      if (this.fixedClasses) {
        const [a, b] = this.fixedClasses.map((l) => l.slice());
        if (playerDef && !a.includes(playerDef.cls)) a[0] = playerDef.cls;
        return [a, b];
      }
      if (this.composition === 'mixed') {
        const roll = () => Array.from({ length: n }, () => this.rng.pick(SS.data.CLASSES));
        const a = roll(), b = roll();
        if (playerDef) a[0] = playerDef.cls;
        return [a, b];
      }
      let list;
      if (n === 5) list = base.slice();
      else {
        const pool = base.slice();
        list = [];
        if (playerDef) { list.push(playerDef.cls); pool.splice(pool.indexOf(playerDef.cls), 1); }
        while (list.length < n) list.push(pool.splice(Math.floor(this.rng() * pool.length), 1)[0]);
      }
      return [list.slice(), list.slice()];
    }

    emit(type, data) {
      if (this.recordEvents) this.events.push({ type, time: this.time, ...data });
    }

    isSpotted(tank, team) {
      return tank.team === team || tank.spottedUntil[team] >= this.time;
    }

    enemiesSeenBy(team) {
      return this.tanks.filter((t) => t.alive && t.team !== team && t.spottedUntil[team] >= this.time);
    }

    // True if nothing blocks a shot from (x0,y0) to (x1,y1). Buildings and rocks
    // always block; `blockers` = 'wrecks' adds destroyed tanks, 'all' adds every tank.
    // `seenBy` (a team, optional): with 'all', count only the live tanks that team
    // can see (its own and spotted enemies), so a bot learns nothing from hidden ones.
    lineClear(x0, y0, x1, y1, ignoreA, ignoreB, blockers = 'wrecks', seenBy) {
      if (this.map.segBlocked(x0, y0, x1, y1)) return false;
      const REACH = this.tankReach || TANK_REACH;
      const minX = Math.min(x0, x1) - REACH, maxX = Math.max(x0, x1) + REACH, minY = Math.min(y0, y1) - REACH, maxY = Math.max(y0, y1) + REACH;
      for (const k of this.tanks) {
        if (k === ignoreA || k === ignoreB) continue;
        if (k.alive && blockers !== 'all') continue;
        if (k.alive && seenBy != null && !this.isSpotted(k, seenBy)) continue;
        if (k.x < minX || k.x > maxX || k.y < minY || k.y > maxY) continue;
        if (G.segVsObb(x0, y0, x1, y1, k.obb())) return false;
      }
      return true;
    }

    // Orders from the player (team stance, lanes, send-to, attack, a bot taking
    // over when you leave) come through here, so a recording can repeat them at
    // the same step.
    command(op, ...args) {
      if (this.result) return undefined;
      if (this.recorder) this.recorder.order(this.tick, op, args);
      return this.applyCommand(op, args);
    }

    applyCommand(op, args) {
      if (op === 'takeover') {
        if (this.player && this.player.alive && SS.BotController) this.player.controller = this.makeBot ? this.makeBot(this.player) : new SS.BotController(this.player, this);
        this.playerBot = true;
        return undefined;
      }
      if (op === 'jump') return this.player ? this.jump(this.player) : false; // low gravity
      if (op === 'ability') return this.playerAbility(args[0] || null);
      const sq = this.squads && this.squads[0];
      if (!sq || !COMMANDS.includes(op) || typeof sq[op] !== 'function') return undefined;
      return sq[op](...args);
    }

    // Radio chatter from the player's team, shown in the HUD.
    say(tank, text) {
      // Team-wide lines (tank = null) come only from the player's own squad.
      if (this.player && (!tank || tank.team === this.player.team)) this.emit('say', { tank, text });
    }

    // What a tank earned this battle, item by item (credits). The same for bots,
    // so the results can show anyone's.
    earnings(t) {
      const s = t.stats, r = this.result, E = EARN;
      const won = r && (this.mode === 'ffa' ? r.ranking && r.ranking[0] === t : r.winner === t.team);
      const items = [
        ['Taking part', E.base],
        ['Damage dealt', s.dmg * E.dmg],
        ['Damage to enemies you spotted', s.spotDmg * E.spotDmg],
        ['Damage blocked by armour', s.blocked * E.blocked],
        ['Kills', s.kills * E.kill],
        ['Enemies spotted', s.spots * E.spot],
        ['Base capture', s.capture * E.capture],
        ['Capture points reset', s.defence * E.defence],
        ['Survived', t.alive ? E.survive : 0],
      ].map(([label, v]) => ({ label, value: Math.round(v) })).filter((x) => x.value > 0);
      const sub = items.reduce((a, x) => a + x.value, 0);
      const bonus = won ? Math.round(sub * (E.winMult - 1)) : 0;
      if (bonus) items.push({ label: 'Victory bonus (+50%)', value: bonus });
      return { items, total: sub + bonus };
    }

    // ---- Main step ------------------------------------------------------

    step() {
      if (this.result) return;
      if (this.recorder) this.recorder.beforeStep(this);
      if (this.playback) this.playback.beforeStep(this);
      this.tick++;
      const dt = DT;
      this.time += dt;
      const live = this.time >= 0;
      if (this.weather) this.updateWeather(dt, live);
      if (this.rules === 'mayhem') this.updateAbilities();
      if (this.squads) for (const s of this.squads) s.update();
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (t.controller) {
          let it = t.controller.update(dt) || t.intent;
          // Recording: the player's controls are rounded (to 1/100 and whole pixels)
          // before the battle uses them, so the replay feeds back exactly the same numbers.
          if (this.recorder && t === this.player && !this.playerBot) it = this.recorder.capture(this.tick, it);
          t.intent = it;
        }
        this.updateTank(t, dt, live);
      }
      if (!live) return;
      this.resolveTankCollisions();
      this.updateShells(dt);
      this.spotTimer -= dt;
      if (this.spotTimer <= 0) {
        this.spotTimer = 0.2;
        this.updateSpotting();
      }
      if (this.mode === 'team') { if (!this.noCapture) this.updateCapture(dt); }
      else if (this.mode === 'ffa') this.updateZone(dt);
      else if (this.harvest) this.harvest.update(dt);
      if (this.vmode && this.vmode.update) this.vmode.update(dt);   // variants (src/modes/)
      this.dangerTimer -= dt;
      if (this.dangerTimer <= 0) {
        this.dangerTimer = 1;
        this.updateDanger();
      }
      this.checkEnd();
    }

    runToEnd(maxSeconds = this.battleTime + COUNTDOWN + 5) {
      const maxSteps = Math.ceil(maxSeconds / DT);
      for (let i = 0; i < maxSteps && !this.result; i++) this.step();
    }

    updateTank(t, dt, live) {
      const d = t.def, it = t.intent;
      const tracked = this.time < t.trackedUntil;
      const engineHit = this.time < t.engineUntil;
      const gunHit = this.time < t.gunUntil;
      let throttle = live ? U.clamp(it.throttle || 0, -1, 1) : 0;
      let steer = live ? U.clamp(it.steer || 0, -1, 1) : 0;
      if (tracked) { throttle = 0; steer = 0; }

      // Hull movement. Low gravity: faster, and quicker to speed up and slow down;
      // in the air (or sliding off something) the hull turns but the path doesn't.
      // Mayhem: Afterburner and Mirage double top speed and multiply engine power.
      const low = this.lowgrav, boost = t.ab && this.engineBoost(t);
      const sp = (low ? LOW.speed[d.cls] : 1) * (boost ? boost.speed : 1);
      const air = low && (t.air || t.slide);
      if (low) t.zPrev = t.z;
      let maxF = d.speedF * sp * (engineHit ? 0.5 : 1), maxR = d.speedR * sp * (engineHit ? 0.5 : 1);
      const ground = this.groundFactor(t);
      if (ground !== 1) { maxF *= ground; maxR *= ground; }
      // Storms: faster driving downwind, slower upwind (reversing, the other way round).
      if (this.weather && this.weather.wind) { const w = this.windAlong(t); maxF *= 1 + w; maxR *= 1 - w; }
      let targetVel = throttle >= 0 ? throttle * maxF : throttle * maxR;
      targetVel *= 1 - (d.turnLoss != null ? d.turnLoss : 0.3) * Math.abs(steer);
      const speedingUp = Math.abs(targetVel) > Math.abs(t.vel) && (t.vel === 0 || Math.sign(targetVel) === Math.sign(t.vel));
      const top = d.speedF * (low ? LOW.speed[d.cls] : 1);
      const accel = tracked ? top * 6 : speedingUp ? top * (low ? LOW.accelUp : 1.2) * (boost ? boost.accel : 1) : top * (low ? LOW.accelDown : 2.5);
      if (!air) t.vel = U.approach(t.vel, targetVel, accel * dt);
      const turnMax = d.hullTurn * DEG * (engineHit ? 0.7 : 1) * (low ? LOW.turn : 1);
      t.turnRate = U.approach(t.turnRate, steer * turnMax, turnMax * 6 * dt);
      t.angle = U.wrapAngle(t.angle + t.turnRate * dt);
      const ox = t.x, oy = t.y;
      if (air) this.moveAirborne(t, dt);
      else {
        t.x += FM.cos(t.angle) * t.vel * dt;
        t.y += FM.sin(t.angle) * t.vel * dt;
        if (this.weather && live) this.weatherPush(t, dt);
        this.resolveStatic(t);
      }
      t.vx = (t.x - ox) / dt;
      t.vy = (t.y - oy) / dt;
      if (Math.abs(t.vel) < 5 && Math.abs(t.turnRate) < 0.05) t.stillTime += dt;
      else t.stillTime = 0;
      t.inBush = (!low || t.z < LOW.hull) && !!this.map.inBush(t.x, t.y);

      // Turret (relative to hull; tank destroyers have a limited arc)
      const desiredAbs = FM.atan2(it.aimY - t.y, it.aimX - t.x);
      let desiredRel = U.wrapAngle(desiredAbs - t.angle);
      const arc = d.turretArc ? d.turretArc * DEG : 0;
      if (arc) desiredRel = U.clamp(desiredRel, -arc, arc);
      const tStep = d.turretTurn * DEG * dt * (gunHit ? 0.7 : 1);
      const prevRel = t.turretRel;
      t.turretRel = U.rotateToward(t.turretRel, desiredRel, tStep);
      if (arc) t.turretRel = U.clamp(t.turretRel, -arc, arc);
      const turretF = Math.min(1, Math.abs(U.wrapAngle(t.turretRel - prevRel)) / (tStep || 1));

      // Dispersion: blooms instantly when moving, shrinks over the aim time when still.
      // (Mayhem: Wolfpack aims and reloads faster with teammates close by.)
      const pack = t.ab ? this.packFactor(t) : 1;
      const moveF = Math.abs(t.vel) / top;
      const turnF = Math.abs(t.turnRate) / (d.hullTurn * DEG);
      const target = d.disp * (1 + 2.5 * moveF + 1.2 * turnF + 0.8 * turretF) * (gunHit ? 1.5 : 1);
      if (t.disp < target) t.disp = target;
      else t.disp = target + (t.disp - target) * FM.exp((-dt * 2.5) / (d.aimTime / pack));

      if (!live) return;
      t.reloadLeft = Math.max(0, t.reloadLeft - (dt * pack) / (gunHit ? 1.35 : 1));
      if (d.weapon === 'flame') { this.updateFlame(t, dt, it.fire); return; }
      if (d.weapon === 'mg' && !it.fire && t.reloadLeft <= 0 && t.ammo < d.magazine && this.time - t.lastFired > 1) {
        t.ammo = Math.min(d.magazine, t.ammo + (d.magazine / d.reload) * dt);
      }
      // (A machine gun allows for rounding, so ten rounds a second really is ten.)
      if (it.fire && (d.weapon === 'mg' ? t.reloadLeft <= 1e-6 && t.ammo >= 1 : t.reloadLeft <= 0)) this.fire(t);
    }

    // Top-speed factor from the ground under a tank: fords and other slow ground,
    // and the drag of wreckage it just drove through (maps with props).
    groundFactor(t) {
      let f = this.map.slow ? this.map.slowAt(t.x, t.y) : 1;
      if (t.crushUntil > this.time) f *= CRUSH_DRAG;
      return f;
    }

    resolveStatic(t) {
      const R = FM.hypot(t.def.len, t.def.wid) / 2;
      const extra = this.blockers; // water and standing solid props (maps that have them)
      let blocked = false;
      for (let iter = 0; iter < 2; iter++) {
        const o = t.obb();
        for (const r of this.map.obstacles) {
          if (Math.abs(r.x - t.x) > r.hw + R || Math.abs(r.y - t.y) > r.hh + R) continue;
          const p = G.obbVsObb(o, r);
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        }
        if (extra) {
          for (const r of extra) {
            if (Math.abs(r.x - t.x) > r.hw + R || Math.abs(r.y - t.y) > r.hh + R) continue;
            const p = G.obbVsObb(o, r);
            if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
          }
        }
        for (const k of this.map.rocks) {
          if (Math.abs(k.x - t.x) > k.r + R || Math.abs(k.y - t.y) > k.r + R) continue;
          const p = G.obbVsCircle(o, k.x, k.y, k.r);
          if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
        }
        // Wrecks are solid here only in old replays; otherwise they are shoved (shoveWrecks).
        if (this.fixedWrecks) {
          for (const w of this.tanks) {
            if (w.alive || w === t) continue;
            if (Math.abs(w.x - t.x) > 2 * R + 10 || Math.abs(w.y - t.y) > 2 * R + 10) continue;
            const p = G.obbVsObb(o, w.obb());
            if (p) { t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y; blocked = true; }
          }
        }
      }
      const ex = (t.def.len / 2) * Math.abs(FM.cos(t.angle)) + (t.def.wid / 2) * Math.abs(FM.sin(t.angle));
      const ey = (t.def.len / 2) * Math.abs(FM.sin(t.angle)) + (t.def.wid / 2) * Math.abs(FM.cos(t.angle));
      const cx = U.clamp(t.x, ex, this.map.W - ex), cy = U.clamp(t.y, ey, this.map.H - ey);
      if (cx !== t.x || cy !== t.y) { t.x = cx; t.y = cy; blocked = true; }
      if (blocked) t.vel *= 0.6;
      if (this.map.props) this.crushProps(t);
    }

    // ---- Props (maps that have them) -------------------------------------------

    // Water and standing solid props, which block tanks like buildings do.
    refreshBlockers() {
      const m = this.map, list = [...(m.water || []), ...(m.props || []).filter((p) => p.alive && SS.map.PROP[p.type].solid)];
      this.blockers = list.length ? list : null;
    }

    // A tank on the ground breaks every fence, crate and hay bale it touches, and
    // loses speed doing it (heavier tanks less).
    crushProps(t) {
      const R = FM.hypot(t.def.len, t.def.wid) / 2;
      let o = null;
      for (const p of this.map.props) {
        if (!p.alive || !SS.map.PROP[p.type].crush) continue;
        if (p.left > t.x + R || p.left + p.w < t.x - R || p.top > t.y + R || p.top + p.h < t.y - R) continue;
        o = o || t.obb();
        const hit = p.kind === 'circle' ? G.obbVsCircle(o, p.x, p.y, p.r) : G.obbVsObb(o, p);
        if (!hit) continue;
        if (Math.abs(t.vel) > 8) {
          t.vel *= crushKeep(t.def.mass);
          t.crushUntil = this.time + CRUSH_DRAG_TIME;
        }
        this.hitProp(p, p.hp, 'crush', t, p.x, p.y);
      }
    }

    // Damage a prop; it says 'prop' when it breaks and 'propHit' when it holds.
    hitProp(p, dmg, by, tank, x, y) {
      const broke = this.map.damageProp(p, dmg, this.time);
      if (broke && SS.map.PROP[p.type].solid) this.refreshBlockers();
      if (broke || by !== 'flame' || this.tick % 12 === 0) this.emit(broke ? 'prop' : 'propHit', { prop: p, by, tank, x, y });
    }

    // Shells and props: fences and hay bales in the way break as the shell passes
    // through them; a crate or shed that the shell struck (rather than a tank or
    // a building) takes its damage. True if the shell's hit was on a prop.
    shellProps(s, x1, y1, upTo, struckStatic) {
      let onProp = false;
      for (const c of this.map.propCrossings(s.x, s.y, x1, y1, this.lowgrav ? s.z : 0)) {
        if (c.t > upTo + 1e-9) break;
        const p = c.p, x = s.x + (x1 - s.x) * c.t, y = s.y + (y1 - s.y) * c.t;
        if (SS.map.PROP[p.type].shell) {
          if (struckStatic && c.t >= upTo - 1e-9) { this.hitProp(p, s.gun.dmg, 'shell', s.owner, x, y); onProp = true; }
          break;
        }
        this.hitProp(p, p.hp, 'shell', s.owner, x, y);
      }
      return onProp;
    }

    // Flames burn the props in their cone (out to their range) that nothing shields.
    flameProps(t, ang, cone, range, amount) {
      for (const p of this.map.props) {
        if (!p.alive) continue;
        const dx = p.x - t.x, dy = p.y - t.y, d = FM.hypot(dx, dy), size = Math.max(p.hw || p.r || 0, p.hh || p.r || 0);
        if (d > range + size || Math.abs(U.angleDiff(FM.atan2(dy, dx), ang)) > cone + FM.atan2(size, Math.max(d, 1))) continue;
        if (this.map.raycastStatic(t.x, t.y, p.x, p.y, 0, 'none') !== null) continue; // a building or rock shields it
        this.hitProp(p, amount, 'flame', t, p.x, p.y);
      }
    }

    resolveTankCollisions() {
      const live = this.tanks.filter((t) => t.alive);
      const touching = new Set();
      for (let i = 0; i < live.length; i++) {
        for (let j = i + 1; j < live.length; j++) {
          const a = live[i], b = live[j];
          if (this.lowgrav && this.airPair(a, b, touching)) continue;
          const p = G.obbVsObb(a.obb(), b.obb());
          if (!p) continue;
          a.x += p.x / 2; a.y += p.y / 2;
          b.x -= p.x / 2; b.y -= p.y / 2;
          const key = a.id * PAIR_STRIDE + b.id;
          touching.add(key);
          if (a.ab && a.team === b.team) this.repairTouch(a, b); // Mayhem: Scavenger
          if (this.contacts.has(key)) continue; // still pushing, not a new impact
          const len = FM.hypot(p.x, p.y) || 1, nx = p.x / len, ny = p.y / len; // points from b to a
          const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (closing > RAM_MIN_SPEED) {
            a.vel *= 0.5;
            b.vel *= 0.5;
            if (a.team !== b.team) this.ram(a, b, closing, nx, ny, key);
          }
        }
      }
      if (!this.fixedWrecks) this.shoveWrecks(live, touching, this.tanks, true);
      this.contacts = touching;
    }

    // Wrecks (22 Nov 2026, late): a tank that drives into one shoves it, just as it
    // shoves a tank that is standing still. The overlap is split between them, and the
    // first touch at speed halves the tank's speed, as between two tanks (no ram damage:
    // a wreck has nothing left to lose). A shoved wreck shoves the wrecks it runs into,
    // and stops at buildings, rocks, water and the map's edge; what it can't move, the
    // tank can't either, so a wreck against a wall is a wall. Old replays (replay.js
    // legacyOf) keep solid wrecks. `movers`: the live tanks; `wrecks`: the list the
    // dead ones are in; `nav`: keep game.navExtra (wrecks on the bots' paths) up to date.
    shoveWrecks(movers, touching, wrecks, nav) {
      const moved = new Map();   // wreck -> where it was before this step
      const shoves = [];         // tank, wreck, tank, wreck ...
      const reach = (t) => FM.hypot(t.def.len, t.def.wid) / 2;
      for (const w of wrecks) {
        if (w.alive) continue;
        const rw = reach(w);
        for (const a of movers) {
          if (this.lowgrav && (a.air || a.slide)) continue;   // off the ground: moveAirborne meets wrecks
          const r = rw + reach(a);
          if (Math.abs(a.x - w.x) > r || Math.abs(a.y - w.y) > r) continue;
          const p = G.obbVsObb(a.obb(), w.obb());
          if (!p) continue;
          if (!moved.has(w)) moved.set(w, { x: w.x, y: w.y });
          a.x += p.x / 2; a.y += p.y / 2;
          w.x -= p.x / 2; w.y -= p.y / 2;
          shoves.push(a, w);
          const key = Math.min(a.id, w.id) * PAIR_STRIDE + Math.max(a.id, w.id);
          touching.add(key);
          if (this.contacts.has(key)) continue;   // still pushing, not a new impact
          const len = FM.hypot(p.x, p.y) || 1;     // p points from the wreck to the tank
          if (-(a.vx * p.x + a.vy * p.y) / len > RAM_MIN_SPEED) a.vel *= 0.5;
        }
      }
      if (!moved.size) return;
      // Wreck into wreck: the same split. (A Map visits wrecks added while it runs, so a row of them passes it on.)
      for (const [w] of moved) {
        const rw = reach(w);
        for (const v of wrecks) {
          if (v.alive || v === w) continue;
          const r = rw + reach(v);
          if (Math.abs(v.x - w.x) > r || Math.abs(v.y - w.y) > r) continue;
          const p = G.obbVsObb(w.obb(), v.obb());
          if (!p) continue;
          if (!moved.has(v)) moved.set(v, { x: v.x, y: v.y });
          w.x += p.x / 2; w.y += p.y / 2;
          v.x -= p.x / 2; v.y -= p.y / 2;
        }
      }
      for (const [w] of moved) this.resolveStatic(w);   // buildings, rocks, water, the edge
      // Whatever a wreck couldn't move pushes the tank back; one that didn't move at all stops it like a wall.
      for (let i = 0; i < shoves.length; i += 2) {
        const a = shoves[i], w = shoves[i + 1], q = G.obbVsObb(a.obb(), w.obb());
        if (!q || q.depth < 0.01) continue;
        a.x += q.x; a.y += q.y;
        const was = moved.get(w);
        if (Math.abs(w.x - was.x) + Math.abs(w.y - was.y) < 0.01) a.vel *= 0.6;
      }
      if (!nav) return;
      for (const [w] of moved) {
        if (w.navX === undefined || Math.abs(w.x - w.navX) + Math.abs(w.y - w.navY) > WRECK_NAV_STEP) { this.rebuildWreckNav(); break; }
      }
    }

    // The cells wrecks block on the bots' paths, from where the wrecks are now.
    rebuildWreckNav() {
      this.navExtra.fill(0);
      for (const w of this.tanks) {
        if (w.alive) continue;
        this.map.blockAround(this.navExtra, w.x, w.y, FM.hypot(w.def.len, w.def.wid) / 2);
        w.navX = w.x; w.navY = w.y;
      }
    }

    // Ramming: damage grows with closing speed and the tanks' combined weight.
    // The lighter tank takes the larger share; the side hitting with its front plate takes 30% less.
    ram(a, b, closing, nx, ny, key) {
      if ((this.ramCooldown.get(key) || -99) > this.time) return;
      this.ramCooldown.set(key, this.time + 1);
      const ma = a.def.mass, mb = b.def.mass;
      const total = RAM_K * ((ma * mb) / (ma + mb)) * (closing - RAM_MIN_SPEED);
      let da = (total * mb) / (ma + mb), db = (total * ma) / (ma + mb);
      if (FM.cos(a.angle) * -nx + FM.sin(a.angle) * -ny > 0.7) da *= 0.7;
      if (FM.cos(b.angle) * nx + FM.sin(b.angle) * ny > 0.7) db *= 0.7;
      if (a.ab) { da = this.mayhemDamage(a, da, b, 'ram'); db = this.mayhemDamage(b, db, a, 'ram'); }
      da = Math.round(da);
      db = Math.round(db);
      if (da < 1 && db < 1) return;
      if (a.ab) { this.breakMirage(a); this.breakMirage(b); } // ramming ends Mirage, for both
      this.emit('ram', { a, b, da, db, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      if (db > 0) { a.stats.ramDmg += Math.min(db, b.hp); this.applyDamage(b, db, a); }
      if (da > 0 && a.alive) { b.stats.ramDmg += Math.min(da, a.hp); this.applyDamage(a, da, b); }
    }

    // ---- Low gravity: jumping -------------------------------------------------

    // Can this tank jump now? Not heavies, not in the air or sliding off something,
    // not with broken tracks, and not until its cooldown since landing has passed.
    canJump(t) {
      return this.lowgrav && this.time >= 0 && !this.result && t.alive && t.def.cls !== 'heavy' &&
        !t.air && !t.slide && this.time >= t.jumpReadyAt && this.time >= t.trackedUntil;
    }

    // Take off. The tank flies on at the velocity it had (a jump adds no speed) and
    // can't change it until it lands; its hull and turret still turn.
    jump(t) {
      if (!this.canJump(t)) return false;
      t.air = { t0: this.time, vx: t.vx, vy: t.vy };
      t.jumps++;
      this.emit('jump', { tank: t, x: t.x, y: t.y });
      return true;
    }

    // A tank's height at a time (now or soon), if its jump goes as planned:
    // a parabola peaking at LOW.peak halfway through.
    zAt(t, time) {
      if (t.slide) return t.z;
      if (!t.air) return 0;
      const f = (time - t.air.t0) / this.jumpTime;
      return f <= 0 || f >= 1 ? 0 : LOW.peak * 4 * f * (1 - f);
    }

    // Vertical speed in px/s (up is positive).
    vzOf(t) {
      if (!t.air) return 0;
      const f = (this.time - t.air.t0) / this.jumpTime;
      return (LOW.peak * 4 * (1 - 2 * f)) / this.jumpTime;
    }

    moveAirborne(t, dt) {
      if (t.slide) { this.moveSlide(t, dt); return; }
      const a = t.air;
      if (this.weather && this.weather.wind) this.windOnJumper(t, a, dt); // storms: the wind carries a jumper a little
      t.x += a.vx * dt;
      t.y += a.vy * dt;
      const f = (this.time - a.t0) / this.jumpTime;
      t.z = f >= 1 ? 0 : LOW.peak * 4 * f * (1 - f);
      if (!this.airObstacles(t) && f >= 1) {
        // Coming down in water (jumping a river that was too wide): wade to the bank.
        if (this.map.water && this.map.inWater(t.obb())) { this.emit('splash', { tank: t, x: t.x, y: t.y }); this.startSlide(t, 0, null); }
        else this.land(t);
      }
    }

    // In the air a tank passes over anything lower than itself. Something taller
    // stops it as on the ground (it hit the side), unless it came down onto it from
    // above: then it has landed on top and slides off. True if it landed on top.
    airObstacles(t) {
      const map = this.map, a = t.air, o = t.obb(), R = FM.hypot(t.def.len, t.def.wid) / 2;
      const hit = (p, h) => {
        if (t.zPrev >= h) { this.startSlide(t, h, null); return true; }
        t.x += p.x; t.y += p.y; o.x = t.x; o.y = t.y;
        const len = FM.hypot(p.x, p.y) || 1, nx = p.x / len, ny = p.y / len, vn = a.vx * nx + a.vy * ny;
        if (vn < 0) { a.vx -= vn * nx; a.vy -= vn * ny; } // no more flying into it
        return false;
      };
      for (const r of map.obstacles) {
        if (Math.abs(r.x - t.x) > r.hw + R || Math.abs(r.y - t.y) > r.hh + R) continue;
        const h = SS.map.heightOf(r), p = t.z < h && G.obbVsObb(o, r);
        if (p && hit(p, h)) return true;
      }
      for (const k of map.rocks) {
        if (Math.abs(k.x - t.x) > k.r + R || Math.abs(k.y - t.y) > k.r + R) continue;
        const h = SS.map.HEIGHT.rock, p = t.z < h && G.obbVsCircle(o, k.x, k.y, k.r);
        if (p && hit(p, h)) return true;
      }
      if (map.props) {
        for (const q of map.props) {
          const info = SS.map.PROP[q.type];
          if (!q.alive || !info.solid || Math.abs(q.x - t.x) > q.hw + R || Math.abs(q.y - t.y) > q.hh + R) continue;
          const p = t.z < info.height && G.obbVsObb(o, q);
          if (p && hit(p, info.height)) return true;
        }
      }
      for (const w of this.tanks) {
        if (w.alive || w === t || Math.abs(w.x - t.x) > 2 * R + 10 || Math.abs(w.y - t.y) > 2 * R + 10) continue;
        const p = t.z < LOW.hull && G.obbVsObb(o, w.obb());
        if (p && hit(p, LOW.hull)) return true;
      }
      // The edge of the map stops it.
      const ex = (t.def.len / 2) * Math.abs(FM.cos(t.angle)) + (t.def.wid / 2) * Math.abs(FM.sin(t.angle));
      const ey = (t.def.len / 2) * Math.abs(FM.sin(t.angle)) + (t.def.wid / 2) * Math.abs(FM.cos(t.angle));
      if (t.x < ex || t.x > map.W - ex) { t.x = U.clamp(t.x, ex, map.W - ex); a.vx = 0; }
      if (t.y < ey || t.y > map.H - ey) { t.y = U.clamp(t.y, ey, map.H - ey); a.vy = 0; }
      return false;
    }

    // Back on the ground. The hull keeps the part of the air velocity along its
    // own direction (tracks don't roll sideways), and the cooldown starts.
    land(t) {
      const a = t.air, d = t.def, sp = LOW.speed[d.cls];
      t.vel = a ? U.clamp(a.vx * FM.cos(t.angle) + a.vy * FM.sin(t.angle), -d.speedR * sp, d.speedF * sp) : 0;
      t.air = null;
      t.slide = null;
      t.z = 0;
      t.jumpReadyAt = this.time + LOW.cooldown[d.cls];
      this.emit('land', { tank: t, x: t.x, y: t.y });
    }

    // Landed on top of something (a roof, a rock, a wreck or another tank): slide
    // off to the nearest open ground, the way it was going if that isn't much
    // further, dropping from height z0 to the ground on the way.
    startSlide(t, z0, under) {
      const a = t.air || { vx: 0, vy: 0 };
      const goal = under ? this.slideOffTank(t, under, a) : this.map.freeGroundNear(t.x, t.y, a.vx, a.vy, this.navExtra);
      t.air = null;
      t.slide = { x: goal.x, y: goal.y, z0, dist: Math.max(1, U.dist(t.x, t.y, goal.x, goal.y)), under };
      t.z = z0;
      this.emit('perch', { tank: t, x: t.x, y: t.y, under });
    }

    moveSlide(t, dt) {
      const s = t.slide, dx = s.x - t.x, dy = s.y - t.y, d = FM.hypot(dx, dy), step = LOW.slide * dt;
      if (d <= step) { t.x = s.x; t.y = s.y; this.land(t); return; }
      t.x += (dx / d) * step;
      t.y += (dy / d) * step;
      t.z = s.z0 * Math.min(1, (d - step) / s.dist);
    }

    // Where a tank that landed on another slides to: just past it, in the direction
    // it was flying (or away from its centre), on open ground.
    slideOffTank(t, under, a) {
      const base = FM.hypot(a.vx, a.vy) > 20 ? FM.atan2(a.vy, a.vx) : FM.atan2(t.y - under.y, t.x - under.x);
      const r = (FM.hypot(t.def.len, t.def.wid) + FM.hypot(under.def.len, under.def.wid)) / 2 + 4;
      for (let k = 0; k < 16; k++) {
        const ang = base + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * (Math.PI / 8);
        const x = under.x + FM.cos(ang) * r, y = under.y + FM.sin(ang) * r;
        if (this.map.walkable(x, y, this.navExtra)) return { x, y };
      }
      return this.map.freeGroundNear(t.x, t.y, a.vx, a.vy, this.navExtra);
    }

    // A tank destroyed in the air comes straight down; if it would land on
    // something, the wreck ends up on the open ground next to it.
    dropWreck(t) {
      const a = t.air || { vx: 0, vy: 0 }, s = t.slide;
      t.air = null;
      t.slide = null;
      t.z = 0;
      if (s) { t.x = s.x; t.y = s.y; return; }
      const o = t.obb(), map = this.map;
      if (map.obstacles.some((r) => G.obbVsObb(o, r)) || map.rocks.some((k) => G.obbVsCircle(o, k.x, k.y, k.r)) ||
          (this.blockers && this.blockers.some((r) => G.obbVsObb(o, r)))) {
        const p = map.freeGroundNear(t.x, t.y, a.vx, a.vy, this.navExtra);
        t.x = p.x; t.y = p.y;
      }
      const under = this.tanks.find((k) => k !== t && G.obbVsObb(t.obb(), k.obb()));
      if (under) { const p = this.slideOffTank(t, under, a); t.x = p.x; t.y = p.y; }
    }

    // Low gravity collisions between two tanks, once either is off the ground. Far
    // apart in height, one passes over the other; one coming down onto another
    // lands on it; close in height they collide as on the ground. True if handled.
    airPair(a, b, touching) {
      if (!a.air && !a.slide && !b.air && !b.slide) return false;
      const p = G.obbVsObb(a.obb(), b.obb());
      if (!p) return true;
      const key = a.id * PAIR_STRIDE + b.id;
      if ((a.slide && a.slide.under === b) || (b.slide && b.slide.under === a)) { touching.add(key); return true; }
      const up = a.z >= b.z ? a : b, down = up === a ? b : a;
      if (up.z - down.z >= LOW.hull) return true;
      touching.add(key);
      if (up.air && up.zPrev - down.zPrev >= LOW.hull) this.stomp(up, down);
      else this.airBump(a, b, p, key);
      return true;
    }

    // Two tanks at about the same height bump: pushed apart, an airborne one's path
    // bent by the impact (they share momentum by weight), and a fresh hard impact
    // between enemies does ram damage exactly as on the ground.
    airBump(a, b, p, key) {
      a.x += p.x / 2; a.y += p.y / 2;
      b.x -= p.x / 2; b.y -= p.y / 2;
      if (this.contacts.has(key)) return;
      const len = FM.hypot(p.x, p.y) || 1, nx = p.x / len, ny = p.y / len; // points from b to a
      const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (closing <= RAM_MIN_SPEED) return;
      const ma = a.def.mass, mb = b.def.mass;
      const kick = (t, dv) => { if (t.air) { t.air.vx += dv * nx; t.air.vy += dv * ny; } else t.vel *= 0.5; };
      kick(a, (mb / (ma + mb)) * closing);
      kick(b, (-ma / (ma + mb)) * closing);
      this.emit('aircrash', { a, b, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      if (a.team !== b.team) this.ram(a, b, closing, nx, ny, key);
    }

    // Landing on a tank hurts both: the one underneath through its roof (top
    // armour), the one coming down through its belly (bottom armour). As with
    // ramming, it grows with both weights and the impact speed (the closing speed
    // in height, plus half the horizontal one), and the lighter tank takes the
    // bigger share. Then the faller slides off. Teammates take no damage.
    stomp(up, down) {
      const vz = this.vzOf(down) - this.vzOf(up);
      const speed = FM.hypot(vz, 0.5 * FM.hypot(up.vx - down.vx, up.vy - down.vy));
      let da = 0, db = 0;
      if (up.team !== down.team && speed > LOW.landMin) {
        const mu = up.def.mass, md = down.def.mass;
        const total = LOW.landK * ((mu * md) / (mu + md)) * (speed - LOW.landMin);
        db = Math.round(total * (mu / (mu + md)) * plateFactor(down.def.armour.top));
        da = Math.round(total * (md / (mu + md)) * plateFactor(up.def.armour.bottom));
      }
      this.emit('stomp', { a: up, b: down, da, db, speed, x: down.x, y: down.y });
      if (db > 0) { up.stats.ramDmg += Math.min(db, down.hp); this.applyDamage(down, db, up); }
      if (da > 0 && up.alive) { down.stats.ramDmg += Math.min(da, up.hp); this.applyDamage(up, da, down); }
      if (up.alive) this.startSlide(up, down.z + LOW.hull, down);
    }

    // Low gravity aim check: the first enemy along the gun's line, if the shell
    // would pass over or under it before reaching anything it can hit.
    heightMiss(t, angle, upTo) {
      const r = this.castRay(t.x, t.y, angle, upTo, t);
      if (!r || r.wall || r.dist >= upTo - 0.5) return null;
      const k = r.tank, kz = this.heightWhenHit(k, t.x, t.y, t.def.shellSpeed);
      if (!k.alive || k.team === t.team || !this.isSpotted(k, t.team) || Math.abs(kz - t.z) < LOW.hull) return null;
      return { verdict: 'height', tank: null, over: k, high: kz > t.z, dist: r.dist };
    }

    // How high a tank will be when a shell from (x, y) at `speed` reaches it
    // (now, for flames and for no speed given).
    heightWhenHit(k, x, y, speed) {
      return speed ? this.zAt(k, this.time + U.dist(x, y, k.x, k.y) / speed) : k.z;
    }

    // ---- Shooting -------------------------------------------------------

    fire(t) {
      const d = t.def, ang = t.turret;
      const dir = ang + U.clamp(this.rng.gauss() * 0.45, -1, 1) * t.disp;
      this.shells.push({
        x: t.x, y: t.y, dx: FM.cos(dir), dy: FM.sin(dir), speed: d.shellSpeed,
        owner: t, gun: d, travelled: 0, z: t.z, // low gravity: flies level at the height it was fired from
      });
      t.lastFired = this.time;
      if (t.ab) this.breakMirage(t);
      if (d.weapon === 'mg') {
        // Machine gun: the next round soon; an empty belt means a full belt reload.
        t.ammo -= 1;
        if (t.ammo < 1) { t.ammo = d.magazine; t.reloadLeft = d.reload; } else t.reloadLeft = d.fireInterval;
        t.disp = Math.min(t.disp + d.bloom, d.maxDisp);
      } else {
        t.reloadLeft = d.reload;
        t.disp = Math.min(t.disp * 1.6 + d.disp, 0.15);
      }
      t.stats.shots++;
      for (let team = 0; team < this.numTeams; team++) {
        if (team !== t.team && t.spottedUntil[team] >= this.time) t.firedSeen[team] = this.time;
      }
      if (t.isPlayer && (d.weapon !== 'mg' || Math.floor(t.ammo) % 8 === 0)) this.habitLog.push({ x: t.x, y: t.y });
      this.emit('fire', { tank: t, angle: dir });
    }

    // Flamethrower: while firing and fuelled, burns every enemy inside the cone
    // (range, +/- cone degrees from the gun) that no building or rock shields.
    // Flames never bounce. Armour cuts the damage: factor = 1.1 - armour/250
    // (between 0.25 and 1) on the face the flames reach, and it is hottest close up.
    // An empty tank refuels in `reload` seconds; let go early and fuel regrows.
    updateFlame(t, dt, want) {
      const d = t.def;
      if (!(want && t.reloadLeft <= 0 && t.fuel > 0)) {
        t.flaming = false;
        if (t.reloadLeft <= 0 && t.fuel < d.fuel) t.fuel = Math.min(d.fuel, t.fuel + (d.fuel / d.reload) * dt);
        return;
      }
      if (!t.flaming) { t.flaming = true; t.stats.shots++; t.flameHit = new Set(); }
      t.fuel -= dt;
      t.lastFired = this.time;
      if (t.ab) this.breakMirage(t);
      for (let team = 0; team < this.numTeams; team++) {
        if (team !== t.team && t.spottedUntil[team] >= this.time) t.firedSeen[team] = this.time;
      }
      const ang = t.turret, cone = d.cone * DEG, low = this.lowgrav;
      if (this.map.props && !(low && t.z >= LOW.hull)) this.flameProps(t, ang, cone, d.range, d.dps * dt * FLAME_PROP);
      for (const k of this.tanks) {
        if (!k.alive || k.team === t.team) continue;
        if (low && Math.abs(k.z - t.z) >= LOW.hull) continue; // flames reach only tanks at about the same height
        const dx = k.x - t.x, dy = k.y - t.y, dist = FM.hypot(dx, dy);
        if (dist > d.range + k.def.len * 0.4) continue;
        const off = Math.abs(U.angleDiff(FM.atan2(dy, dx), ang));
        if (off > cone + FM.atan2(k.def.wid * 0.5, Math.max(dist, 1))) continue;
        if (this.map.segBlocked(t.x, t.y, k.x, k.y, low ? t.z : 0)) continue;
        const rel = Math.abs(U.wrapAngle(FM.atan2(t.y - k.y, t.x - k.x) - k.angle));
        const face = rel < 45 * DEG ? 'front' : rel > 135 * DEG ? 'rear' : 'side';
        const factor = U.clamp(1.1 - k.def.armour[face] / 250, 0.25, 1) * (1 - 0.35 * Math.min(1, dist / d.range));
        const raw = d.dps * dt;
        k.stats.blocked += raw * (1 - factor);
        const acc = (t.flameAcc.get(k) || 0) + (k.ab ? this.mayhemDamage(k, raw * factor, t, 'flame') : raw * factor);
        const whole = Math.floor(acc);
        t.flameAcc.set(k, acc - whole);
        if (!t.flameHit.has(k)) { t.flameHit.add(k); t.stats.hits++; t.stats.pens++; }
        if (whole > 0) {
          k.lastHitAt = this.time;
          k.lastHitBy = t;
          if (this.recordEvents && this.tick % 12 === 0) this.emit('burn', { shooter: t, target: k, x: k.x, y: k.y, amount: Math.round(raw * factor * 12) });
          this.applyDamage(k, whole, t);
        }
      }
      if (t.fuel <= 0) { t.fuel = d.fuel; t.flaming = false; t.reloadLeft = d.reload; }
    }

    // First thing a ray from (x, y) hits: { t, dist, tank, hit } or { t, dist, wall }.
    // `z` (low gravity): the ray's height; it passes over and under anything else,
    // judged by where each tank will be in height when a shell at `speed` gets there.
    // `seenBy` (a team, optional): ignore live enemies that team can't see.
    castRay(x, y, angle, range, ignore, z, speed, seenBy) {
      const x1 = x + FM.cos(angle) * range, y1 = y + FM.sin(angle) * range;
      let best = null;
      const ts = this.map.raycastStatic(x, y, x1, y1, z || 0, 'shell');
      if (ts !== null) best = { t: ts, wall: true };
      for (const k of this.tanks) {
        if (k === ignore) continue;
        if (seenBy != null && k.alive && !this.isSpotted(k, seenBy)) continue;
        if (z != null && Math.abs(this.heightWhenHit(k, x, y, speed) - z) >= LOW.hull) continue;
        const h = G.segVsObb(x, y, x1, y1, k.obb());
        if (h && (!best || h.t < best.t)) best = { t: h.t, tank: k, hit: h };
      }
      if (best) best.dist = best.t * range;
      return best;
    }

    // What the gun is pointing at right now, with the aim marker colour. Low
    // gravity: verdict 'height' when the shell would pass over or under the enemy
    // in its path (`over` is that enemy). `anyHeight` ignores heights (bots that
    // work out heights for themselves, when the shell gets there).
    // `fair`: judge only by the tanks t's team can see (Impossible bots).
    predictShot(t, range = SHELL_RANGE, angle = t.turret, anyHeight = false, fair = false) {
      const z = this.lowgrav && !anyHeight ? t.z : null;
      const r = this.castRay(t.x, t.y, angle, range, t, z, t.def.shellSpeed, fair ? t.team : undefined);
      if (z !== null) {
        const miss = this.heightMiss(t, angle, r ? r.dist : range);
        if (miss) return miss;
      }
      if (!r) return { verdict: null, dist: range };
      if (r.wall) return { verdict: null, wall: true, dist: r.dist };
      const k = r.tank;
      if (!k.alive || k.team === t.team || !this.isSpotted(k, t.team)) return { verdict: null, tank: k, dist: r.dist };
      const face = A.faceOf(r.hit.nx, r.hit.ny);
      const impact = A.impactAngle(r.hit.ldx, r.hit.ldy, r.hit.nx, r.hit.ny);
      const nominal = k.def.armour[face];
      return {
        tank: k, dist: r.dist, face, angle: impact, nominal,
        eff: A.effectiveArmour(nominal, impact),
        verdict: A.verdict(t.def.pen, nominal, impact),
      };
    }

    updateShells(dt) {
      const keep = [];
      const low = this.lowgrav, props = !!this.map.props;
      for (const s of this.shells) {
        const step = s.speed * dt;
        const x1 = s.x + s.dx * step, y1 = s.y + s.dy * step;
        let bestT = Infinity, hitTank = null, hitInfo = null;
        const ts = this.map.raycastStatic(s.x, s.y, x1, y1, low ? s.z : 0, 'shell');
        if (ts !== null) bestT = ts;
        for (const k of this.tanks) {
          if (k === s.owner) continue;
          if (Math.abs(k.x - s.x) > step + (this.tankReach || TANK_REACH) || Math.abs(k.y - s.y) > step + (this.tankReach || TANK_REACH)) continue;
          if (low && Math.abs(k.z - s.z) >= LOW.hull) continue; // passes over or under it
          const h = G.segVsObb(s.x, s.y, x1, y1, k.obb());
          if (h && h.t < bestT) { bestT = h.t; hitTank = k; hitInfo = h; }
        }
        if (bestT <= 1) {
          const hx = s.x + (x1 - s.x) * bestT, hy = s.y + (y1 - s.y) * bestT;
          const onProp = props && this.shellProps(s, x1, y1, bestT, !hitTank);
          if (hitTank) this.onShellHitTank(s, hitTank, hitInfo, hx, hy);
          else if (!onProp) this.emit('impact', { x: hx, y: hy, owner: s.owner });
          continue;
        }
        if (props) this.shellProps(s, x1, y1, 1, false);
        s.x = x1; s.y = y1;
        s.travelled += step;
        if (s.travelled < (s.gun.range || SHELL_RANGE)) keep.push(s);
        else this.emit('fizzle', { x: s.x, y: s.y });
      }
      this.shells = keep;
    }

    onShellHitTank(s, k, hit, hx, hy) {
      const shooter = s.owner;
      if (!k.alive) { this.emit('impact', { x: hx, y: hy, owner: shooter, wreck: true }); return; }
      if (k.team === shooter.team) { this.emit('impact', { x: hx, y: hy, owner: shooter, ally: k }); return; }
      const res = A.resolveShot(s.gun, k, hit, this.rng);
      shooter.stats.hits++;
      if (res.outcome === 'pen') {
        shooter.stats.pens++;
      } else {
        k.stats.blocked += s.gun.dmg;
        if (res.outcome === 'ricochet') { k.stats.ricochetsTaken++; shooter.stats.ricochetsDealt++; }
        else { k.stats.nonPensTaken++; shooter.stats.nonPensDealt++; }
      }
      if (k.ab) this.mayhemShot(k, res, shooter);
      if (res.module === 'tracks') k.trackedUntil = this.time + TRACK_REPAIR;
      else if (res.module === 'engine') k.engineUntil = this.time + 8;
      else if (res.module === 'gun') k.gunUntil = this.time + 8;
      k.lastHitAt = this.time;
      k.lastHitBy = shooter;
      shooter.firedSeen[k.team] = this.time;
      if (shooter.spottedUntil[k.team] < this.time) {
        // Unseen shooter: its tracer gives the direction; remember it as a rough sighting.
        k.lastUnseenHit = { x: shooter.x, y: shooter.y, t: this.time };
        this.remember(k.team, shooter, true);
      }
      this.emit('hit', { shooter, target: k, x: hx, y: hy, res });
      if (res.damage > 0) this.applyDamage(k, res.damage, shooter);
    }

    // `cause` names damage from the battlefield itself ('storm': a hurricane). Like
    // the free-for-all zone it has no shooter, so nobody is credited with the kill.
    applyDamage(k, dmg, shooter, cause) {
      if (!k.alive) return;
      const real = Math.min(dmg, k.hp);
      k.hp -= real;
      if (cause) { k.stats.stormDmg = (k.stats.stormDmg || 0) + real; this.weather.dmg += real; }
      if (shooter) {
        shooter.stats.dmg += real;
        const e = k.dmgLog.get(shooter.id) || { dmg: 0, t: 0 };
        e.dmg += real;
        e.t = this.time;
        k.dmgLog.set(shooter.id, e);
      }
      k.stats.dmgTaken += real;
      if (shooter) {
        const sp = k.spottedBy[shooter.team];
        if (sp && sp !== shooter && k.spottedUntil[shooter.team] >= this.time) sp.stats.spotDmg += real;
      }
      if (k.ab && real > 0) this.afterDamage(k, real, shooter);
      if (k.capPts > 0) {
        let wiped = k.capPts;
        for (const t of this.tanks) {
          if (t !== k && t.team === k.team && t.capPts > 0) { wiped += t.capPts * (1 - CAP_HIT_KEEP); t.capPts *= CAP_HIT_KEEP; }
        }
        if (shooter && shooter.team !== k.team) shooter.stats.defence += wiped;
      }
      k.capPts = 0;
      if (k.hp <= 0) {
        k.hp = 0;
        k.alive = false;
        k.vel = 0;
        k.deathTime = this.time;
        k.killer = shooter;
        if (cause) { k.cause = cause; this.weather.kills++; }
        if (this.lowgrav && (k.air || k.slide)) this.dropWreck(k);
        this.deathOrder.push(k);
        if (k.ab) this.abilitiesOnDeath(k);
        if (shooter) shooter.stats.kills++;
        this.map.blockAround(this.navExtra, k.x, k.y, FM.hypot(k.def.len, k.def.wid) / 2);
        k.navX = k.x; k.navY = k.y;   // where its cells are marked (shoveWrecks re-marks them once it moves)
        this.emit('kill', cause ? { killer: shooter, victim: k, cause } : { killer: shooter, victim: k });
        if (this.mode === 'ffa') this.rewardKill(k, shooter);
        if (this.vmode && this.vmode.onKill) this.vmode.onKill(k, shooter);
      }
    }

    // Free-for-all: a kill heals the killer by a quarter of its hit points, and
    // anyone who did at least a quarter of the victim's hit points in the last 30 s
    // gets a tenth back. It rewards fighting over hiding.
    rewardKill(victim, killer) {
      if (killer && killer.alive) this.heal(killer, killer.def.hp * HEAL_KILL, 'kill');
      for (const [id, e] of victim.dmgLog) {
        const t = this.tanks[id];
        if (t === killer || !t.alive || this.time - e.t > ASSIST_WINDOW) continue;
        if (e.dmg >= victim.def.hp * ASSIST_SHARE) this.heal(t, t.def.hp * HEAL_ASSIST, 'assist');
      }
    }

    heal(t, amount, why) {
      const max = t.ab ? t.def.hp - t.ab.loan : t.def.hp; // Mayhem: Berserk holds some back
      const real = Math.min(Math.round(amount), max - t.hp);
      if (real <= 0) return;
      t.hp += real;
      t.stats.healed = (t.stats.healed || 0) + real;
      this.emit('heal', { tank: t, amount: real, why });
    }

    // Free-for-all: the safe circle shrinks from minute one to 3:40; outside it you burn.
    updateZone(dt) {
      const z = this.zone;
      const f = U.clamp((this.time - ZONE_START) / (ZONE_END - ZONE_START), 0, 1);
      z.r = z.r0 + (ZONE_MIN_R - z.r0) * f;
      z.tick -= dt;
      if (z.tick > 0) return;
      z.tick = 0.25;
      for (const t of this.tanks) {
        if (t.alive && U.dist(t.x, t.y, z.x, z.y) > z.r) this.applyDamage(t, Math.round(ZONE_DPS * 0.25), null);
      }
    }

    zoneRadiusAt(time) {
      if (!this.zone) return Infinity;
      const f = U.clamp((time - ZONE_START) / (ZONE_END - ZONE_START), 0, 1);
      return this.zone.r0 + (ZONE_MIN_R - this.zone.r0) * f;
    }

    // ---- Team memory and danger map -----------------------------------------------

    // Record where a team last knew an enemy to be (and how it was moving).
    remember(team, e, rough = false) {
      this.memory[team].set(e.id, { id: e.id, x: e.x, y: e.y, vx: rough ? 0 : e.vx, vy: rough ? 0 : e.vy, t: this.time, rough });
    }

    // Where a team thinks its unseen enemies are now: last sighting, slid along its
    // last heading for up to 2.5 s (stopping at walls). Visible enemies are skipped.
    recall(team, maxAge) {
      const out = [];
      for (const m of this.memory[team].values()) {
        const e = this.tanks[m.id];
        const age = this.time - m.t;
        if (!e.alive || age > maxAge || age > MEMORY_MAX) continue;
        if (e.spottedUntil[team] >= this.time) continue;
        const k = Math.min(age, 2.5);
        let x = m.x + m.vx * k, y = m.y + m.vy * k;
        if (!this.map.walkable(x, y)) { x = m.x; y = m.y; }
        out.push({ tank: e, x, y, age, rough: m.rough, firedAt: e.firedSeen[team] });
      }
      return out;
    }

    // A coarse grid per team of ground that remembered enemies can see. Routes
    // through it cost more, so bots stop driving across a known tank destroyer's view.
    updateDanger() {
      const C = 100, cols = Math.ceil(this.map.W / C), rows = Math.ceil(this.map.H / C);
      for (let team = 0; team < this.numTeams; team++) {
        const ghosts = [];
        for (const e of this.tanks) {
          if (!e.alive || e.team === team) continue;
          if (e.spottedUntil[team] >= this.time) ghosts.push({ x: e.x, y: e.y, tank: e });
        }
        for (const g of this.recall(team, 12)) ghosts.push(g);
        if (!ghosts.length) { this.danger[team] = null; continue; }
        const grid = new Float32Array(cols * rows);
        for (const gh of ghosts) {
          const w = gh.tank.def.cls === 'td' ? 1.5 : 1;
          const R = 700;
          const i0 = Math.max(0, Math.floor((gh.x - R) / C)), i1 = Math.min(cols - 1, Math.floor((gh.x + R) / C));
          const j0 = Math.max(0, Math.floor((gh.y - R) / C)), j1 = Math.min(rows - 1, Math.floor((gh.y + R) / C));
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const x = (i + 0.5) * C, y = (j + 0.5) * C;
              if (U.dist(x, y, gh.x, gh.y) > R) continue;
              if (!this.map.segBlocked(gh.x, gh.y, x, y)) grid[j * cols + i] += w;
            }
          }
        }
        this.danger[team] = { grid, cols, rows, cell: C };
      }
    }

    // ---- Mayhem abilities ---------------------------------------------------
    // Only battles with rules 'mayhem' give tanks an `ab`, so nothing here runs otherwise.

    // Afterburner or Mirage running: their speed and engine power, else null.
    engineBoost(t) {
      const ab = t.ab;
      return ab.on && (ab.active === 'afterburner' || ab.active === 'mirage') ? ABI[ab.active] : null;
    }

    // Wolfpack: reload, aim and view multiplier from teammates close by.
    packFactor(t) {
      return t.ab.passive === 'wolfpack' ? 1 + ABI.wolfpack.per * t.ab.pack : 1;
    }

    // A tank's view range. Every use that matters to the battle reads it here
    // (spotting, bots judging ranges, the fog of war), so weather changes it for
    // everyone alike. `pack` false leaves out Wolfpack's bonus: the range another
    // tank's bots assume, since they can't count its teammates.
    viewOf(t, pack = true) {
      const v = pack && t.ab ? t.def.view * this.packFactor(t) : t.def.view;
      return this.weather ? v * this.weather.view : v;
    }

    abilityOn(t, name) {
      return !!t.ab && t.ab.on && t.ab.active === name;
    }

    // Once a step: time running out, a lost Bullseye target, Wolfpack's count.
    updateAbilities() {
      for (const t of this.tanks) {
        const ab = t.ab;
        if (!ab || !t.alive) continue;
        if (ab.on && this.time >= ab.until) this.endAbility(t, 'time');
        if (ab.on && ab.active === 'bullseye') {
          const e = ab.target;
          if (!e.alive || e.spottedUntil[t.team] < this.time) this.endAbility(t, 'lost');
        }
        if (ab.passive === 'wolfpack') {
          const W = ABI.wolfpack;
          let n = 0;
          for (const a of this.tanks) {
            if (a !== t && a.alive && a.team === t.team && U.dist(a.x, a.y, t.x, t.y) <= W.radius) n++;
          }
          ab.pack = Math.min(n, W.max);
        }
      }
    }

    // The player's Q (through command, so replays repeat it). A reason string if it can't.
    playerAbility(target) {
      const p = this.player;
      if (!p || this.playerBot || !p.ab) return 'none';
      const res = this.useAbility(p, target, p.intent.throttle < -0.05 ? -1 : 1);
      if (res !== 'ok') this.emit('abilityFail', { tank: p, reason: res });
      return res;
    }

    // Why the active can't be used now (null if it can). Bullseye needs its target.
    abilityBlock(t, target) {
      const ab = t.ab;
      if (!ab || !t.alive) return 'none';
      if (this.time < 0) return 'countdown';
      if (ab.on) return 'active';
      if (this.time < ab.readyAt) return 'recharging';
      if (ab.active === 'berserk' && t.hp <= Math.round(t.def.hp * ABI.berserk.hpCost)) return 'hp';
      if (ab.active === 'dash' && (this.time < t.trackedUntil || this.time < t.engineUntil)) return 'damaged';
      if (ab.active === 'bullseye') {
        if (!target || !target.alive || target.team === t.team || target.spottedUntil[t.team] < this.time) return 'target';
        if (target.ab && target.ab.markedBy) return 'marked';
      }
      return null;
    }

    // Use a tank's active ability. dir: Dash direction (1 forwards, -1 backwards).
    useAbility(t, target = null, dir = 1) {
      const why = this.abilityBlock(t, target);
      if (why) return why;
      const ab = t.ab, A = ABI[ab.active];
      if (ab.active === 'dash') {
        if (!this.dash(t, dir < 0 ? -1 : 1)) return 'blocked';
        ab.readyAt = this.time + A.cd;
        ab.uses++;
        return 'ok';
      }
      ab.on = true;
      ab.until = this.time + A.dur;
      ab.uses++;
      if (ab.active === 'mirage') {
        // Gone from every enemy's sight (and minimap) straight away.
        for (let k = 0; k < this.numTeams; k++) if (k !== t.team) t.spottedUntil[k] = Math.min(t.spottedUntil[k], this.time - 1e-6);
      } else if (ab.active === 'bullseye') {
        ab.target = target;
        target.ab.markedBy = t;
      } else if (ab.active === 'berserk') {
        ab.loan = Math.round(t.def.hp * A.hpCost);
        t.hp -= ab.loan;
      }
      this.emit('ability', { tank: t, name: ab.active, target });
      return 'ok';
    }

    endAbility(t, why) {
      const ab = t.ab, A = ABI[ab.active];
      if (!ab.on) return;
      ab.on = false;
      ab.until = this.time;
      ab.readyAt = this.time + A.cd;
      if (ab.active === 'afterburner' && t.alive) t.engineUntil = Math.max(t.engineUntil, this.time + A.burnout);
      if (ab.active === 'berserk') { if (t.alive) t.hp += ab.loan; ab.loan = 0; }
      if (ab.active === 'bullseye') {
        if (ab.target && ab.target.ab.markedBy === t) ab.target.ab.markedBy = null;
        ab.target = null;
      }
      this.emit('abilityEnd', { tank: t, name: ab.active, why });
    }

    abilitiesOnDeath(k) {
      if (k.ab.on) this.endAbility(k, 'destroyed');
      const m = k.ab.markedBy;
      if (m && m.ab.on) this.endAbility(m, 'lost');
    }

    // Mirage ends on firing, ramming or taking damage.
    breakMirage(t) {
      if (t.ab && t.ab.on && t.ab.active === 'mirage') this.endAbility(t, 'revealed');
    }

    // Would the tank's hull at (x, y) overlap a building, rock, tank or the map edge?
    // Touching (under 2 px of overlap) doesn't count, so a tank can dash along a wall.
    solidAt(t, x, y, seenBy) {
      const o = { x, y, angle: t.angle, hw: t.def.len / 2, hh: t.def.wid / 2 };
      const R = FM.hypot(t.def.len, t.def.wid) / 2, SLOP = 2;
      const ex = o.hw * Math.abs(FM.cos(t.angle)) + o.hh * Math.abs(FM.sin(t.angle));
      const ey = o.hw * Math.abs(FM.sin(t.angle)) + o.hh * Math.abs(FM.cos(t.angle));
      if (x < ex || y < ey || x > this.map.W - ex || y > this.map.H - ey) return true;
      for (const r of this.map.obstacles) {
        if (Math.abs(r.x - x) > r.hw + R || Math.abs(r.y - y) > r.hh + R) continue;
        const p = G.obbVsObb(o, r);
        if (p && p.depth > SLOP) return true;
      }
      for (const k of this.map.rocks) {
        if (Math.abs(k.x - x) > k.r + R || Math.abs(k.y - y) > k.r + R) continue;
        const p = G.obbVsCircle(o, k.x, k.y, k.r);
        if (p && p.depth > SLOP) return true;
      }
      for (const w of this.tanks) {
        if (w === t || Math.abs(w.x - x) > 2 * R + 10 || Math.abs(w.y - y) > 2 * R + 10) continue;
        if (seenBy != null && w.alive && !this.isSpotted(w, seenBy)) continue; // a bot judging by what it can see
        const p = G.obbVsObb(o, w.obb());
        if (p && p.depth > SLOP) return true;
      }
      return false;
    }

    // How far a Dash in this direction would go before something solid (0 to 300 px).
    dashReach(t, dir, seenBy) {
      const D = ABI.dash.dist, STEP = 5;
      const fx = FM.cos(t.angle) * dir, fy = FM.sin(t.angle) * dir;
      let ok = 0;
      for (let s = STEP; s <= D; s += STEP) {
        if (this.solidAt(t, t.x + fx * s, t.y + fy * s, seenBy)) break;
        ok = s;
      }
      return ok;
    }

    // Dash: jump along the hull, stopping short of obstacles. False if it can't move.
    dash(t, dir) {
      const reach = this.dashReach(t, dir);
      if (reach < 20) return false;
      const x0 = t.x, y0 = t.y;
      t.x += FM.cos(t.angle) * dir * reach;
      t.y += FM.sin(t.angle) * dir * reach;
      t.stillTime = 0;
      t.inBush = !!this.map.inBush(t.x, t.y);
      this.emit('dash', { tank: t, x0, y0, x1: t.x, y1: t.y });
      this.emit('ability', { tank: t, name: 'dash', target: null });
      return true;
    }

    // Damage `by` does to `k` after both tanks' abilities (kind: 'shot', 'flame' or 'ram').
    // Berserk and a Bullseye mark multiply it, Bulldozer changes rams, then Deflector cuts big hits.
    mayhemDamage(k, dmg, by, kind) {
      let m = 1;
      if (by && by.ab) {
        if (this.abilityOn(by, 'berserk')) m *= ABI.berserk.dmg;
        if (kind === 'ram' && by.ab.passive === 'bulldozer') m *= ABI.bulldozer.dealt;
      }
      const mark = k.ab.markedBy;
      if (by && mark && mark.team === by.team) m *= ABI.bullseye.bonus;
      if (kind === 'ram' && k.ab.passive === 'bulldozer') m *= ABI.bulldozer.taken;
      let out = dmg * m;
      const D = ABI.deflector;
      if (kind !== 'flame' && k.ab.passive === 'deflector' && this.time >= k.ab.shieldAt && out > k.def.hp * D.over) {
        const cut = out * D.cut;
        out -= cut;
        k.ab.shieldAt = this.time + D.cd;
        k.ab.deflected += cut;
        this.emit('shield', { tank: k, amount: Math.round(cut) });
      }
      return out;
    }

    // A shell hit on a Mayhem tank: Afterburner's tough tracks, then the damage.
    mayhemShot(k, res, shooter) {
      if (res.module === 'tracks' && this.abilityOn(k, 'afterburner') && this.rng() * ABI.afterburner.trackGuard >= 1) res.module = null;
      if (res.damage > 0) res.damage = Math.round(this.mayhemDamage(k, res.damage, shooter, 'shot'));
    }

    // After `k` loses `real` hit points: Mirage breaks, a Scavenger shooter heals.
    afterDamage(k, real, shooter) {
      this.breakMirage(k);
      if (!shooter || !shooter.ab || shooter.ab.passive !== 'scavenger' || !shooter.alive || shooter.team === k.team) return;
      const ab = shooter.ab;
      ab.salvAcc += real * ABI.scavenger.share;
      const whole = Math.floor(ab.salvAcc);
      if (whole < 1) return;
      ab.salvAcc -= whole;
      const add = Math.min(whole, shooter.def.hp - ab.loan - shooter.hp);
      if (add <= 0) return;
      shooter.hp += add;
      shooter.stats.healed = (shooter.stats.healed || 0) + add;
      // Flames heal a little every step: show it twice a second, not sixty times.
      ab.salvShown += add;
      if (this.time - ab.salvShownAt >= 0.5) {
        this.emit('heal', { tank: shooter, amount: ab.salvShown, why: 'salvage' });
        ab.salvShown = 0;
        ab.salvShownAt = this.time;
      }
    }

    // Scavenger: touching a damaged teammate repairs it (each Scavenger once every 10 s).
    repairTouch(a, b) {
      const S = ABI.scavenger;
      for (const [x, y] of [[a, b], [b, a]]) {
        if (!x.ab || x.ab.passive !== 'scavenger' || this.time < x.ab.repairAt || this.time < 0) continue;
        if (y.hp >= y.def.hp - (y.ab ? y.ab.loan : 0)) continue;
        this.heal(y, SS.data.usualHit(x.def) * S.repair, 'repair');
        x.ab.repairAt = this.time + S.repairCd;
      }
    }

    // Spotting a Mayhem tank. True means the team can't see it at all (Mirage).
    // A tank using Bullseye shows on its enemies' minimap, so they know where it is.
    mayhemSpotting(target, team) {
      const ab = target.ab;
      if (!ab.on) return false;
      if (ab.active === 'mirage') return true;
      if (ab.active === 'bullseye' && target.spottedUntil[team] < this.time) this.remember(team, target);
      return false;
    }

    // ---- Weather -------------------------------------------------------------
    // Only battles whose options chose rain, fog or a storm have this.weather, so
    // none of this runs otherwise. Its random numbers come from a generator of its
    // own, seeded from the battle's seed and drawn at fixed steps: a weather battle
    // replays exactly, and gets the same tanks as the same seed without weather.
    // Shells are never blown off course: that would make aiming unreadable.

    makeWeather(id) {
      const W = WEATHER[id], rng = U.makeRng((this.seed * 7919 + 104729) >>> 0);
      const wx = { id, view: W.view, rng, wind: null, storms: null, lightningAt: Infinity, dmg: 0, kills: 0 };
      if (W.wind) {
        const dir = rng() * U.TAU;
        wx.wind = { k: W.wind, push: W.push, air: W.air, base: dir, dir, s: 0.8, x: FM.cos(dir), y: FM.sin(dir), from: [0.8, dir], to: [0.8, dir] };
      }
      if (W.lightning) wx.lightningAt = rng.range(0, W.lightning[1]);
      if (W.storms) {
        this.stormAvoid = this.tanks.map((t) => ({ x: t.x, y: t.y }));
        const n = W.storms[0] + Math.floor(rng() * (W.storms[1] - W.storms[0] + 1));
        wx.storms = [];
        for (let i = 0; i < n; i++) wx.storms.push(this.spawnStorm(rng, wx.storms));
        this.storms = wx.storms;
      }
      return wx;
    }

    // A hurricane forms in the middle of the map, as far as it can from every
    // tank's spawn, the bases and the other hurricane. On team maps it drifts
    // north or south, across the lanes, rather than at a base.
    spawnStorm(rng, others) {
      const m = this.map, r = rng.range(STORM.r[0], STORM.r[1]), speed = rng.range(STORM.speed[0], STORM.speed[1]);
      const keep = [...this.stormAvoid, ...m.bases];
      let best = null, bs = -Infinity;
      for (let k = 0; k < 24; k++) {
        const x = rng.range(m.W * 0.33, m.W * 0.67), y = rng.range(r + 160, m.H - r - 160);
        let s = Infinity;
        for (const p of keep) s = Math.min(s, U.dist(x, y, p.x, p.y));
        for (const o of others) s = Math.min(s, U.dist(x, y, o.x, o.y) * 0.8);
        if (s > bs) { bs = s; best = { x, y }; }
      }
      const heading = this.mode === 'team' ? (rng() < 0.5 ? -1 : 1) * (Math.PI / 2) + rng.range(-0.5, 0.5) : rng() * U.TAU;
      const spin = rng() < 0.5 ? -1 : 1;
      return { id: others.length, x: best.x, y: best.y, r, speed, heading, turn: 0, spin, vx: FM.cos(heading) * speed, vy: FM.sin(heading) * speed };
    }

    updateWeather(dt, live) {
      const wx = this.weather, w = wx.wind, rng = wx.rng;
      if (w) {
        // Gusts: every 2 s a new strength and a small swing in direction, eased in.
        if (this.tick % GUST_STEPS === 0) {
          w.from = [w.s, w.dir];
          w.to = [rng.range(0.55, 1), w.base + rng.range(-0.14, 0.14)];
        }
        const f = (this.tick % GUST_STEPS) / GUST_STEPS, e = f * f * (3 - 2 * f);
        w.s = w.from[0] + (w.to[0] - w.from[0]) * e;
        w.dir = w.from[1] + (w.to[1] - w.from[1]) * e;
        w.x = FM.cos(w.dir);
        w.y = FM.sin(w.dir);
      }
      if (live && this.time >= wx.lightningAt) {
        // Lightning is only light and thunder: no effect on the battle.
        const L = WEATHER[wx.id].lightning, x = rng() * this.map.W, y = rng() * this.map.H, power = rng.range(0.5, 1);
        this.emit('lightning', { x, y, power });
        wx.lightningAt = this.time + rng.range(L[0], L[1]);
      }
      if (wx.storms) {
        for (const h of wx.storms) this.moveStorm(h, dt);
        if (live && this.tick % 15 === 0) this.stormHits();
        if (this.tick % 30 === 0 || !this.stormGrid) this.updateStormGrid();
      }
    }

    // Wind along a tank's hull: + driving downwind, - upwind, up to the weather's
    // `wind` (a share of top speed) with the hull square to the wind at full strength.
    windAlong(t) {
      const w = this.weather.wind;
      return w.k * w.s * (FM.cos(t.angle) * w.x + FM.sin(t.angle) * w.y);
    }

    // How much the wind and hurricanes move a tank: light tanks fully, heavier ones less.
    pushFactor(t) {
      return U.clamp(PUSH_MASS / t.def.mass, 0.2, 1);
    }

    // On the ground: the wind nudges a slow or stopped tank downwind, and a
    // hurricane swirls it round, flings it outwards a little and turns its hull.
    // Only ever onto open ground, so it never shoves a tank into anything solid.
    weatherPush(t, dt) {
      const wx = this.weather, w = wx.wind, m = this.pushFactor(t);
      let px = 0, py = 0;
      if (w) {
        const slow = U.clamp(1 - Math.abs(t.vel) / (0.5 * t.def.speedF), 0, 1);
        if (slow > 0) { const v = w.push * w.s * m * slow; px += w.x * v; py += w.y * v; }
      }
      if (wx.storms) {
        for (const h of wx.storms) {
          const dx = t.x - h.x, dy = t.y - h.y, d = FM.hypot(dx, dy);
          if (d >= h.r || d < 1) continue;
          const f = 1 - d / h.r, nx = dx / d, ny = dy / d;
          const vt = STORM.swirl * m * (0.3 + 0.7 * f) * h.spin, vr = STORM.fling * m;
          px += -ny * vt + nx * vr;
          py += nx * vt + ny * vr;
          t.angle = U.wrapAngle(t.angle + STORM.spin * m * f * h.spin * dt);
        }
      }
      if (!px && !py) return;
      const x = t.x + px * dt, y = t.y + py * dt;
      if (this.map.walkable(x, y, this.navExtra)) { t.x = x; t.y = y; }
    }

    // Low gravity: the wind carries a tank in the air (light ones more).
    windOnJumper(t, a, dt) {
      const w = this.weather.wind, k = w.air * w.s * this.pushFactor(t) * dt;
      a.vx += w.x * k;
      a.vy += w.y * k;
    }

    // A hurricane drifts on its own seeded path: a gentle new turn every 4 s, and
    // steering (looking 5 s ahead) away from the map's edges and the bases, from
    // every spawn for the first minute, and in free-for-all out of the safe
    // circle once it's small.
    moveStorm(h, dt) {
      const m = this.map;
      if (this.tick % 240 === h.id * 60) h.turn = this.weather.rng.range(-0.12, 0.12);
      const look = h.speed * 5, lx = h.x + FM.cos(h.heading) * look, ly = h.y + FM.sin(h.heading) * look;
      let rx = 0, ry = 0;
      const edge = h.r + 90;
      if (lx < edge) rx += (edge - lx) / edge; else if (lx > m.W - edge) rx -= (lx - (m.W - edge)) / edge;
      if (ly < edge) ry += (edge - ly) / edge; else if (ly > m.H - edge) ry -= (ly - (m.H - edge)) / edge;
      const away = (cx, cy, K) => {
        const dx = lx - cx, dy = ly - cy, d = FM.hypot(dx, dy) || 1;
        if (d < K) { rx += (dx / d) * 2 * (K - d) / K; ry += (dy / d) * 2 * (K - d) / K; }
      };
      const early = this.time < 60;
      for (const b of m.bases) away(b.x, b.y, b.r + h.r + STORM.keepOut + (early ? 450 : 0));
      if (early) for (const p of this.stormAvoid) away(p.x, p.y, h.r + STORM.spawnKeep);
      if (this.zone) {
        const zr = this.zoneRadiusAt(this.time + 30);
        if (zr < 900) {
          const dx = lx - this.zone.x, dy = ly - this.zone.y, d = FM.hypot(dx, dy) || 1;
          if (d < zr + h.r + 40) { rx += (dx / d) * 2; ry += (dy / d) * 2; }
        }
      }
      if (rx || ry) h.heading = U.rotateToward(h.heading, FM.atan2(FM.sin(h.heading) + ry * 3, FM.cos(h.heading) + rx * 3), 0.6 * dt);
      else h.heading = U.wrapAngle(h.heading + h.turn * dt);
      h.vx = FM.cos(h.heading) * h.speed;
      h.vy = FM.sin(h.heading) * h.speed;
      h.x = U.clamp(h.x + h.vx * dt, h.r * 0.5, m.W - h.r * 0.5);
      h.y = U.clamp(h.y + h.vy * dt, h.r * 0.5, m.H - h.r * 0.5);
    }

    // Four times a second: damage to every tank inside a hurricane (more towards
    // the centre; environment damage, credited to nobody), and props torn apart.
    stormHits() {
      for (const h of this.weather.storms) {
        for (const t of this.tanks) {
          if (!t.alive) continue;
          const d = U.dist(t.x, t.y, h.x, h.y);
          if (d >= h.r) continue;
          const dmg = Math.round((STORM.dpsEdge + (STORM.dpsCore - STORM.dpsEdge) * (1 - d / h.r)) * 0.25);
          this.emit('stormHit', { tank: t, amount: dmg, x: t.x, y: t.y });
          this.applyDamage(t, dmg, null, 'storm');
        }
        if (!this.map.props) continue;
        for (const p of this.map.props) {
          if (!p.alive || U.dist(p.x, p.y, h.x, h.y) > h.r * 0.8) continue;
          this.hitProp(p, SS.map.PROP[p.type].crush ? p.hp : STORM.shedDps * 0.25, 'storm', null, p.x, p.y);
        }
      }
    }

    // Where hurricanes are or will be in the next few seconds, as a grid of path
    // costs (50 px cells): bots of every level route round them.
    updateStormGrid() {
      const C = 50, m = this.map, M = 70;
      if (!this.stormGrid) {
        const cols = Math.ceil(m.W / C), rows = Math.ceil(m.H / C);
        this.stormGrid = { grid: new Float32Array(cols * rows), cols, rows, cell: C };
      }
      const S = this.stormGrid, grid = S.grid;
      grid.fill(0);
      for (const h of this.weather.storms) {
        for (const tau of [0, 1.5, 3, 4.5]) {
          const hx = h.x + h.vx * tau, hy = h.y + h.vy * tau, R = h.r + M;
          const i0 = Math.max(0, Math.floor((hx - R) / C)), i1 = Math.min(S.cols - 1, Math.floor((hx + R) / C));
          const j0 = Math.max(0, Math.floor((hy - R) / C)), j1 = Math.min(S.rows - 1, Math.floor((hy + R) / C));
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const d = U.dist((i + 0.5) * C, (j + 0.5) * C, hx, hy);
              if (d > R) continue;
              const c = d < h.r ? 4 + 4 * (1 - d / h.r) : 3 * (1 - (d - h.r) / M);
              const k = j * S.cols + i;
              if (c > grid[k]) grid[k] = c;
            }
          }
        }
      }
    }

    // How dangerous a point is from hurricanes now and over the next `ahead`
    // seconds (where they're heading): 0 clear, up to 1 within `margin` of one's
    // edge, 1-2 inside (2 at the centre).
    stormRisk(x, y, ahead = 0, margin = 0) {
      let worst = 0;
      if (!this.storms) return 0;
      const n = ahead > 0 ? Math.ceil(ahead / 1.5) : 0;
      for (const h of this.storms) {
        for (let k = 0; k <= n; k++) {
          const tau = n ? (ahead * k) / n : 0, d = U.dist(x, y, h.x + h.vx * tau, h.y + h.vy * tau);
          const r = d < h.r ? 2 - d / h.r : d < h.r + margin ? 1 - (d - h.r) / margin : 0;
          if (r > worst) worst = r;
        }
      }
      return worst;
    }

    // ---- Vision, capture, victory ---------------------------------------

    updateSpotting() {
      for (let team = 0; team < this.numTeams; team++) {
        const observers = this.tanks.filter((t) => t.alive && t.team === team);
        let any = false;
        for (const target of this.tanks) {
          if (!target.alive || target.team === team) continue;
          const tab = target.ab;
          if (tab && this.mayhemSpotting(target, team)) continue;
          const camo = target.camoFactor(this.time);
          const c = FM.cos(target.angle) * target.def.len * 0.4, s = FM.sin(target.angle) * target.def.len * 0.4;
          let seen = false, spotter = null;
          for (const o of observers) {
            const d = U.dist(o.x, o.y, target.x, target.y);
            if (d < PROXIMITY_SPOT) { seen = true; spotter = o; break; }
            if (d > this.viewOf(o) * (1 - camo)) continue;
            if (!this.map.segBlocked(o.x, o.y, target.x, target.y) ||
                !this.map.segBlocked(o.x, o.y, target.x + c, target.y + s) ||
                !this.map.segBlocked(o.x, o.y, target.x - c, target.y - s)) {
              seen = true;
              spotter = o;
              break;
            }
          }
          if (seen) {
            any = true;
            // A fresh spot is credited to the tank that saw it; whoever is spotting it
            // now gets an assist for the damage their team does to it.
            const fresh = target.spottedUntil[team] < this.time;
            if (fresh) this.emit('spotted', { team, target });
            if (!target.everSpotted[team]) { target.everSpotted[team] = true; spotter.stats.spots++; }
            if (fresh || !target.spottedBy[team] || !target.spottedBy[team].alive) target.spottedBy[team] = spotter;
            // Mayhem: Phantom is only seen until the next look (no linger).
            target.spottedUntil[team] = this.time + (tab && tab.passive === 'phantom' ? ABI.phantom.linger : SPOT_LINGER);
            this.remember(team, target);
          } else if (tab && tab.passive === 'phantom' && target.spottedUntil[team] >= this.time) {
            target.spottedUntil[team] = this.time - 1e-6; // out of sight: Phantom vanishes at once
          }
        }
        if (any) this.teamLastSpot[team] = this.time;
      }
    }

    updateCapture(dt) {
      for (const base of this.map.bases) {
        const cappers = this.tanks.filter(
          (t) => t.alive && t.team !== base.team && U.dist(t.x, t.y, base.x, base.y) < base.r,
        );
        const n = cappers.length;
        const rate = n ? capRate(n) / n : 0;
        for (const t of this.tanks) {
          if (t.team === base.team) continue;
          if (cappers.includes(t)) { t.capPts += rate * dt; t.stats.capture += rate * dt; }
          else t.capPts = 0;
        }
        let sum = 0;
        for (const t of cappers) sum += t.capPts;
        this.cap[base.team] = Math.min(100, sum);
      }
    }

    checkEnd() {
      // A variant can decide the ending itself: its checkEnd returns a result, null (not
      // over yet), or undefined (use the usual rules below).
      if (this.vmode && this.vmode.checkEnd) {
        const r = this.vmode.checkEnd();
        if (r !== undefined) {
          if (r) {
            this.result = r;
            if (this.mode === 'ffa' && !r.ranking) this.result.ranking = this.ranking();
            this.emit('end', { result: this.result });
          }
          return;
        }
      }
      let winner = null, reason = null;
      if (this.mode === 'ffa') {
        const alive = this.tanks.filter((t) => t.alive);
        if (alive.length <= 1) { winner = alive.length ? alive[0].team : -1; reason = 'last'; }
        else if (this.time >= this.battleTime) { winner = this.ranking()[0].team; reason = 'time'; }
      } else {
        const alive = [0, 0];
        for (const t of this.tanks) if (t.alive) alive[t.team]++;
        if (alive[0] === 0 && alive[1] === 0) { winner = -1; reason = 'destroyed'; }
        else if (alive[1] === 0) { winner = 0; reason = 'destroyed'; }
        else if (alive[0] === 0) { winner = 1; reason = 'destroyed'; }
        else if (this.cap[1] >= 100) { winner = 0; reason = 'captured'; }
        else if (this.cap[0] >= 100) { winner = 1; reason = 'captured'; }
        else if (this.time >= this.battleTime) { winner = -1; reason = 'time'; }
      }
      if (winner !== null) {
        this.result = { winner, reason, time: Math.min(this.time, this.battleTime) };
        if (this.mode === 'ffa') this.result.ranking = this.ranking();
        this.emit('end', { result: this.result });
      }
    }

    // Free-for-all placings: survivors by kills then damage, then the dead, last to die first.
    ranking() {
      const alive = this.tanks.filter((t) => t.alive)
        .sort((a, b) => b.stats.kills - a.stats.kills || b.stats.dmg - a.stats.dmg);
      return [...alive, ...this.deathOrder.slice().reverse()];
    }
  }

  SS.sim = {
    EARN, RULES, RULE_LABEL, DEFAULT_JUMP_TIME, DT, BATTLE_TIME, BATTLE_TIMES, COUNTDOWN, SHELL_RANGE, SPOT_LINGER, TRACK_REPAIR, CAP_TIME, capRate, CAP_HIT_KEEP, RAM_MIN_SPEED, RAM_K, COMMANDS,
    ZONE_START, ZONE_END, ZONE_MIN_R, HEAL_KILL, HEAL_ASSIST, Game, Tank, LOW, plateFactor, makeAbilities,
    WEATHERS, WEATHER_LABEL, WEATHER_ODDS, WEATHER, TIMES, TIME_LABEL, TIME_ODDS, STORM, PUSH_MASS, GUST_STEPS, settleWeather, settleTime,
  };
  SS.Game = Game;
})();
