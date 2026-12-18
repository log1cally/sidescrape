// DOM screens: garage, how to play, pause menu, spectator bar, results and
// replays. Also keeps a small local record of battles for play-testers, and the
// replays of your last battles.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const R = SS.render;

  const KEY = 'sidescrape.v1';
  const DEFAULTS = () => ({
    selected: 'warden',
    // Difficulty: diffMode 'preset' (one choice sets both teams' bots) or 'manual'
    // (allyDifficulty for your team, difficulty for the enemy).
    settings: {
      driveMode: 'tank', muted: false, mode: 'team5', composition: 'balanced',
      diffMode: 'preset', preset: 'normal', difficulty: 'normal', allyDifficulty: 'normal',
      jumpV2: true,                       // saved after the jump-time default changed to 3 s
      rules: 'standard', jumpTime: 3,     // battle rules (Standard, Mayhem, Low gravity) and the low-gravity jump time
      tierMix: 'same',                    // 'same' (every tank your tank's tier), 'random', or tier II tanks per team (team battles)
      advOpen: false,                     // the garage's "More options" section is open
      map: 'holloway',                    // team battles: a map id from SS.data.TEAM_MAPS, or 'random'
      harvestMap: 'holloway',             // Harvest Night: 'holloway' or its own map, 'thistledown'
      music: 'normal',                    // 'normal', 'quiet' or 'off' (Sound off silences it too)
      engineSound: 'soft',                // engine voice style: SS.audio.ENGINE_STYLES (Settings: Engine sound)
      ffaBots: 'all:normal',              // free-for-all bots: 'all:<level>', 'each' (one of each level), 'upper' (Hard to Impossible) or 'lower' (Easy to Hard)
      devLevels: false,                   // developer option: each bot's level over its tank
      soundStyle: 'recorded',             // sound effects: 'recorded' (ElevenLabs takes, assets/sounds, the default since 22 Nov 2026) or 'synth' (Settings: Sound effects)
      battleMusic: 'iron',                // battle music: 'iron' (Iron Weather, the Suno track, the default since 22 Nov 2026), 'action', 'march', 'synth', 'calm' or 'random' (Settings: Battle music)
      musicV2: true,                      // saved after the battle music default became Iron Weather
      camLean: 'edge',                    // battle camera: 'edge' (leans near the screen edge) or 'follow' (the old lean) (Settings: Camera)
      artStyle: 'kenney',                 // 'kenney' (Kenney's art packs, the default since 22 Nov 2026), 'gemini' (AI art, tools/gemini_art.js) or 'classic' (all drawn in code) (Settings: Art style)
      gameSpeed: 1,                       // battle speed: 0.5 to 5 (the whole battle, effects included)
      camZoom: 1,                         // battle camera zoom from the mouse wheel: 0.75 (wide) to 1.35 (close)
      harvestSize: 5, boss: 'reaper',     // Harvest Night: your team's size (1 to 7) and the final boss
      weather: 'random',                  // team battles and free-for-all: 'random' or one of SS.sim.WEATHERS
      timeOfDay: 'random',                // 'random' or one of SS.sim.TIMES (lighting only)
    },
    habits: {},   // map id -> { 'i,j': count } of where you fire from (the Insane level learns these)
    stats: { battles: 0, wins: 0, losses: 0, draws: 0 },
    credits: 0,      // earned in battle; tier II tanks cost credits
    owned: [],       // tier II tanks bought (tier I tanks are always available)
    log: [],
    career: null,    // SS.awards career: all-time totals, records, badges (the log keeps only 60 battles)
    seenHelp: false,
  });

  function loadStore() {
    const d = DEFAULTS();
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === 'object') {
        // Saved before presets existed: keep the same pairing as before.
        if (s.settings && s.settings.diffMode === undefined && s.settings.difficulty) {
          s.settings.preset = SS.squad.presetForOldLevel(s.settings.difficulty);
        }
        // The default jump time went from 1.2 s to 3 s: saves still on the old default move
        // to the new one, once. Any other time the player picked is kept.
        // The battle music default became the recorded Iron Weather (22 Nov 2026): saves on
        // the old default (Action) move to it, once. A style the player picked is kept.
        if (s.settings && !s.settings.musicV2) {
          if (!s.settings.battleMusic || s.settings.battleMusic === 'action') s.settings.battleMusic = 'iron';
          s.settings.musicV2 = true;
        }
        if (s.settings && !s.settings.jumpV2) {
          if (s.settings.jumpTime === 1.2) s.settings.jumpTime = 3;
          s.settings.jumpV2 = true;
        }
        return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) }, stats: { ...d.stats, ...(s.stats || {}) } };
      }
    } catch (e) { /* storage blocked or corrupt: start fresh */ }
    return d;
  }

  // Battle speeds the settings offer; anything else (an old or hand-edited save) reads as 1.
  const GAME_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 3.5, 4, 5];
  const gameSpeedOf = (v) => (GAME_SPEEDS.includes(+v) ? +v : 1);

  function saveStore(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }

  // ---- Replays in browser storage ---------------------------------------------
  // Each replay is its own localStorage entry, listed in a small index. The last
  // KEEP_RECENT battles are kept; "Keep" stops one being replaced. A 3-minute
  // battle is about 50-80 KB, so twenty fit easily in the browser's ~5 MB.
  const RKEY = 'sidescrape.replays', RPRE = 'sidescrape.replay.';
  const KEEP_RECENT = 20;
  const MAX_FILE = 8 * 1024 * 1024;
  function readJSON(k, d) {
    try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; }
  }
  function writeRaw(k, v) {
    try { localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  function removeKey(k) {
    try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }
  const newest = (a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0);

  // ---- Saved results -------------------------------------------------------------
  // A battle's final results, small enough to keep with its replay, and a stand-in
  // game rebuilt from them so the results screen can show them again later.
  function snapshotOf(game) {
    const r = game.result;
    return {
      mode: game.mode, teamSize: game.teamSize, ffaSize: game.ffaSize, composition: game.composition, tier: game.tier,
      tierMix: game.tierMix, rules: game.rules, battleTime: game.battleTime, difficulty: game.difficulty.slice(),
      weatherId: game.weatherId || null, timeOfDay: game.timeOfDay || null,
      variant: game.variant || null,   // a variant (src/modes/), for its results hook
      vsnap: game.vmode && game.vmode.snapshot ? game.vmode.snapshot() : null,   // the variant's own summary (game.vsnap; Last Stand's waves)
      result: { winner: r.winner, reason: r.reason, time: r.time, ranking: r.ranking ? r.ranking.map((t) => t.id) : null },
      player: game.player ? game.player.id : null,
      deathOrder: (game.deathOrder || []).map((t) => t.id),
      vreport: game.vmode && game.vmode.report ? game.vmode.report() : null,   // a variant's own results (src/modes/)
      tanks: game.tanks.map((t) => ({
        id: t.id, name: t.name, team: t.team, slot: t.slot, def: t.def.id, alive: t.alive, hp: t.hp,
        deathTime: t.deathTime, lastHitAt: t.lastHitAt, killer: t.killer ? t.killer.id : null, cause: t.cause || null, stats: { ...t.stats },
      })),
    };
  }

  function gameFromSnapshot(s) {
    const g = { ...s, time: s.result.time };
    g.tanks = s.tanks.map((x) => ({ ...x, def: SS.data.tankById[x.def] || SS.data.TANKS[0], killer: null, stats: { ...x.stats } }));
    s.tanks.forEach((x) => { if (x.killer !== null && x.killer !== undefined) g.tanks[x.id].killer = g.tanks[x.killer]; });
    g.result = { ...s.result, ranking: s.result.ranking ? s.result.ranking.map((id) => g.tanks[id]) : undefined };
    g.player = s.player === null || s.player === undefined ? null : g.tanks[s.player];
    g.deathOrder = (s.deathOrder || []).map((id) => g.tanks[id]);
    g.earnings = (t) => SS.Game.prototype.earnings.call(g, t);
    return g;
  }

  // A battle's weather and time of day in a line ("Storm: view range 85%, wind
  // ±12% speed, blowing east · Dusk"), or '' for a battle without them.
  const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  function skyLine(g) {
    const S = SS.sim, w = g.weatherId, t = g.timeOfDay, bits = [];
    if (w) {
      const W = S.WEATHER[w], more = [];
      if (W.view < 1) more.push(`view range ${Math.round(W.view * 100)}%`);
      if (W.wind) {
        const dir = g.weather && g.weather.wind ? g.weather.wind.base : null;
        const way = dir === null ? '' : `, blowing ${COMPASS[((Math.round(dir / (Math.PI / 4)) % 8) + 8) % 8]}`;
        more.push(`wind ±${Math.round(W.wind * 100)}% speed${way}`);
      }
      if (W.storms) more.push('hurricanes');
      bits.push(S.WEATHER_LABEL[w] + (more.length ? `: ${more.join(', ')}` : ''));
    }
    if (t) bits.push(S.TIME_LABEL[t]);
    return bits.join(' · ');
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $ = (id) => document.getElementById(id);

  const STAT_ROWS = [
    { key: 'hp', label: 'Hit points', fmt: (t) => t.hp, val: (t) => t.hp },
    { key: 'dmg', label: 'Damage per shot', fmt: (t) => (t.weapon === 'flame' ? `${t.dps} a second` : t.weapon === 'mg' ? `${t.dmg} a round` : t.dmg), val: (t) => (t.weapon === 'flame' ? t.dps : t.dmg) },
    { key: 'pen', label: 'Penetration', fmt: (t) => (t.weapon === 'flame' ? 'flames: armour reduces' : `${t.pen} mm`), val: (t) => t.pen },
    { key: 'reload', label: 'Reload', fmt: (t) => (t.weapon === 'mg' ? `${t.magazine}-round belt, ${t.reload.toFixed(0)} s` : t.weapon === 'flame' ? `${t.fuel} s fuel, ${t.reload.toFixed(0)} s refuel` : `${t.reload.toFixed(1)} s`), val: (t) => 1 / t.reload },
    { key: 'dpm', label: 'Damage per minute', fmt: (t) => Math.round(SS.data.dpm(t)), val: (t) => SS.data.dpm(t) },
    { key: 'range', label: 'Range', fmt: (t) => `${t.range || SS.sim.SHELL_RANGE}`, val: (t) => t.range || SS.sim.SHELL_RANGE },
    { key: 'speed', label: 'Top speed', fmt: (t) => `${t.speedF}`, val: (t) => t.speedF },
    { key: 'turn', label: 'Hull traverse', fmt: (t) => `${t.hullTurn}°/s`, val: (t) => t.hullTurn },
    { key: 'acc', label: 'Accuracy', fmt: (t) => `${(t.disp * 1000).toFixed(0)}`, val: (t) => 1 / t.disp, note: 'lower is better' },
    { key: 'view', label: 'View range', fmt: (t) => `${t.view}`, val: (t) => t.view },
    { key: 'camo', label: 'Camouflage', fmt: (t) => `${Math.round(t.camo * 100)}%`, val: (t) => t.camo },
    { key: 'mass', label: 'Weight (ramming)', fmt: (t) => `${t.mass} t`, val: (t) => t.mass },
  ];
  // ---- Badge medals, drawn as small inline SVGs (no image files) ---------------
  // Levelled badges get a bronze, silver or gold face; single-level ones a face in
  // their group's colour. The ribbon is always the group's colour.
  const MEDAL_FACE = { 1: ['#e3a56c', '#8d5a2b'], 2: ['#e6edf1', '#8e9ba4'], 3: ['#ffd970', '#b3831a'] };
  const SINGLE_FACE = {
    epic: ['#dcc4ff', '#7d55b8'], best: ['#bfe0ff', '#4f86b3'], fight: ['#ffc2b8', '#b8513f'],
    base: ['#c4ecb8', '#4f9a43'], moment: ['#fbe7a8', '#a88a2c'], ffa: ['#ffd2b5', '#b8653a'],
  };
  const RIBBON = { epic: '#b98cf0', best: '#7ab8e8', fight: '#ee6a55', base: '#7ad36b', moment: '#f4c95d', ffa: '#ff9a6a' };
  // Each glyph fits a 12 x 12 box in the middle of the medal.
  const GLYPH = {
    stand: '<circle cx="6" cy="6" r="2.4"/><g stroke="none"><circle cx="1.2" cy="1.2" r="1.1"/><circle cx="10.8" cy="1.2" r="1.1"/><circle cx="1.2" cy="10.8" r="1.1"/><circle cx="10.8" cy="10.8" r="1.1"/></g>',
    sweep: '<path fill="none" d="M6 0.5V6M6 6L1.5 11.5M6 6L4 11.5M6 6V11.5M6 6L8 11.5M6 6L10.5 11.5"/>',
    turn: '<path fill="none" d="M2.5 11.5V5a3.5 3.5 0 0 1 7 0v4M7 7l2.5 2.5L12 7"/>',
    giant: '<path fill="none" d="M0.5 11.5L4.5 1.5L8.5 11.5Z"/><path stroke="none" d="M8.8 11.8L10.4 8L12 11.8Z"/>',
    ram: '<path fill="none" d="M0.5 6H7.5M5 3.2L7.8 6L5 8.8M10.5 0.5V11.5M10.5 6L12 4.5M10.5 6L12 7.5"/>',
    hitter: '<path stroke-width="0.8" d="M12 6L8.31 6.96L10.24 10.24L6.96 8.31L6 12L5.04 8.31L1.76 10.24L3.69 6.96L0 6L3.69 5.04L1.76 1.76L5.04 3.69L6 0L6.96 3.69L10.24 1.76L8.31 5.04Z"/>',
    watch: '<path fill="none" d="M0.5 6Q6 -0.5 11.5 6Q6 12.5 0.5 6Z"/><circle stroke="none" cx="6" cy="6" r="2"/>',
    beacon: '<circle stroke="none" cx="6" cy="4.5" r="1.5"/><path fill="none" d="M3 1.5a4.2 4.2 0 0 0 0 6M9 1.5a4.2 4.2 0 0 1 0 6M6 6.5L4 11.5M6 6.5L8 11.5"/>',
    skin: '<path stroke-width="0.8" d="M6 0.5L11 2.4V6C11 8.8 8.9 10.8 6 11.6C3.1 10.8 1 8.8 1 6V2.4Z"/>',
    wrecking: '<path fill="none" d="M1.5 1.5V10.5M4.3 1.5V10.5M7.1 1.5V10.5M9.9 1.5V10.5M0.5 9L11.5 3"/>',
    bigguns: '<path stroke-width="0.8" d="M3.8 10.5V5.2C3.8 2.6 4.9 1 6 0.5C7.1 1 8.2 2.6 8.2 5.2V10.5Z"/><path fill="none" d="M2.5 11.6H9.5"/>',
    chain: '<circle fill="none" cx="4" cy="6" r="3.2"/><circle fill="none" cx="8" cy="6" r="3.2"/>',
    aim: '<circle fill="none" cx="6" cy="6" r="4.2"/><path fill="none" d="M6 0V3M6 9V12M0 6H3M9 6H12"/><circle stroke="none" cx="6" cy="6" r="0.9"/>',
    form: '<path stroke-width="0.8" d="M6 0.3L7.47 4.28L11.71 4.45L8.38 7.07L9.53 11.15L6 8.8L2.47 11.15L3.62 7.07L0.29 4.45L4.53 4.28Z"/>',
    gate: '<path stroke-width="0.8" d="M0.5 11.5V2.5H2.5V0.8H4.3V2.5H7.7V0.8H9.5V2.5H11.5V11.5H8V8.2A2 2 0 0 0 4 8.2V11.5Z"/>',
    breaker: '<path fill="none" d="M2 11.8V0.6"/><path stroke-width="0.8" d="M2.6 1H10.8L8.8 3.8L10.8 6.6H2.6Z"/>',
    opener: '<path stroke-width="0.8" d="M7.5 0.3L1.8 7H5.6L4.5 11.7L10.2 4.8H6.4Z"/>',
    lastword: '<path fill="none" d="M1.5 11.8V0.6"/><path fill="none" stroke-width="1" d="M2 1H11V7H2"/><path stroke="none" d="M2 1H5V4H2ZM8 1H11V4H8ZM5 4H8V7H5Z"/>',
    thread: '<path fill="none" d="M6 11C1.5 7.8 0.6 5.4 0.6 3.8C0.6 2.1 1.9 1 3.3 1C4.6 1 5.5 1.9 6 2.8C6.5 1.9 7.4 1 8.7 1C10.1 1 11.4 2.1 11.4 3.8C11.4 5.4 10.5 7.8 6 11Z"/><path stroke="none" d="M3.6 8.2H8.4L6 10.1Z"/>',
    scratch: '<path stroke-width="0.6" d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8Z"/>',
    king: '<path stroke-width="0.8" d="M1 10L0.5 3.2L3.6 5.6L6 1.2L8.4 5.6L11.5 3.2L11 10Z"/><path fill="none" d="M1 11.6H11"/>',
    wind: '<path stroke-width="0.6" d="M4.6 1H7.4V4.6H11V7.4H7.4V11H4.6V7.4H1V4.6H4.6Z"/>',
  };
  function medalSvg(badge, level, size = 34) {
    const [face, rim] = badge.levels > 1 ? MEDAL_FACE[level] || MEDAL_FACE[1] : SINGLE_FACE[badge.group];
    return `<svg class="medal" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">` +
      `<path d="M9 0h14l-3.5 11h-7z" fill="${RIBBON[badge.group]}"/><path d="M14.3 0h3.4l-1 11h-1.4z" fill="rgba(0,0,0,0.28)"/>` +
      `<circle cx="16" cy="20.5" r="10.5" fill="${face}" stroke="${rim}" stroke-width="1.8"/>` +
      `<g transform="translate(10 14.5)" fill="#2a2008" stroke="#2a2008" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${GLYPH[badge.icon] || ''}</g></svg>`;
  }

  // Free-for-all bots (Settings: Bots): every bot one level, one of each level, or each at
  // random from the top three or the bottom three. Returns a level per tank (yours first).
  const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
  const FFA_BOTS = LEVELS.map((l) => 'all:' + l).concat(['each', 'upper', 'lower']);
  function ffaLevels(choice, size, rnd = Math.random) {
    const bots = size - 1, pick = (list) => list[Math.floor(rnd() * list.length)];
    let out;
    if (choice === 'each') {
      // Shuffled, then dealt round: every level once before any comes twice.
      const deck = LEVELS.slice();
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      out = Array.from({ length: bots }, (_, i) => deck[i % deck.length]);
    } else if (choice === 'upper') out = Array.from({ length: bots }, () => pick(['hard', 'insane', 'impossible']));
    else if (choice === 'lower') out = Array.from({ length: bots }, () => pick(['easy', 'normal', 'hard']));
    else {
      const lv = LEVELS.includes(String(choice).slice(4)) ? String(choice).slice(4) : 'normal';
      out = new Array(bots).fill(lv);
    }
    return ['normal'].concat(out);   // tank 0 is you (your level isn't used)
  }
  const CARD_TURRET = -0.42;   // the garage pictures' turret angle (radians, about 24° to the left of ahead)
  const LANE_BTNS = [['auto', 'Auto'], ['north', 'Left'], ['centre', 'Centre'], ['south', 'Right']];
  const MODE_BTNS = [['auto', 'Auto'], ['push', 'Push'], ['hold', 'Hold']];
  const STANCE_BTNS = [['auto', 'Auto'], ['push', 'Push'], ['hold', 'Hold'], ['fallback', 'Fall back'], ['follow', 'Follow me']];

  class UI {
    constructor(hooks) {
      this.hooks = hooks; // { startBattle(id), resume(), leave(), nextSpectate(), toggleSpeed(), watchReplay(replay, returnTo) }
      this.store = loadStore();
      // Saves from before the career existed start it from their battle log.
      this.store.career = SS.awards.normaliseCareer(this.store.career) || SS.awards.careerFromLog(this.store.stats, this.store.log);
      if (!SS.data.tankById[this.store.selected]) this.store.selected = 'warden';
      SS.audio.setMuted(this.store.settings.muted);
      if (SS.audio.setMusicLevel) SS.audio.setMusicLevel(this.store.settings.music);
      if (SS.audio.setEngineStyle) SS.audio.setEngineStyle(this.store.settings.engineSound);
      if (SS.audio.setBattleStyle) SS.audio.setBattleStyle(this.store.settings.battleMusic);
      if (this.store.settings.soundStyle !== 'synth') this.store.settings.soundStyle = 'recorded';
      if (SS.audio.setSfxStyle) SS.audio.setSfxStyle(this.store.settings.soundStyle);
      if (!['kenney', 'gemini', 'classic'].includes(this.store.settings.artStyle)) this.store.settings.artStyle = 'kenney';
      if (SS.art) {
        SS.art.set(this.store.settings.artStyle);
        // The tank pictures redraw once the art has loaded, and when the style changes.
        SS.art.onChange(() => this.redrawTankPictures());
      }
      this.buildPresetList();
      this.buildMapLists();
      this.buildGarage();
      this.bindStatic();
      this.bindRoster();
    }

    get settings() { return this.store.settings; }

    show(id) {
      for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
    }

    hideAll() {
      for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
    }

    bindStatic() {
      $('btn-battle').addEventListener('click', () => this.requestBattle());
      $('btn-help').addEventListener('click', () => this.showHelp(false));
      // The pause menu opens the same page; closing it goes back to the pause menu.
      $('btn-help-pause').addEventListener('click', () => this.showHelp('pause'));
      $('btn-help-close').addEventListener('click', () => {
        this.store.seenHelp = true;
        saveStore(this.store);
        if (this.helpFrom === 'pause') { this.helpFrom = null; this.show('pause'); return; }
        if (this.pendingBattle) { this.pendingBattle = false; this.hooks.startBattle(this.store.selected); }
        else this.show('garage');
      });
      // The tutorial (src/tutorial.js; main.js runs it).
      const tutorial = () => {
        this.store.seenHelp = true;
        saveStore(this.store);
        this.pendingBattle = false;
        this.helpFrom = null;
        if (this.hooks.startTutorial) this.hooks.startTutorial();
      };
      $('btn-tutorial').addEventListener('click', tutorial);
      $('btn-help-tutorial').addEventListener('click', tutorial);
      $('tut-again').addEventListener('click', tutorial);
      $('tut-garage').addEventListener('click', () => { if (this.hooks.endTutorial) this.hooks.endTutorial(); });
      $('tut-battle').addEventListener('click', () => { if (this.hooks.endTutorial) this.hooks.endTutorial(); this.requestBattle(); });
      $('tut-skip').addEventListener('click', () => { if (this.hooks.tutorialSkip) this.hooks.tutorialSkip(); });
      $('tut-leave').addEventListener('click', () => { if (this.hooks.endTutorial) this.hooks.endTutorial(); });
      $('btn-resume').addEventListener('click', () => this.hooks.resume());
      $('btn-leave').addEventListener('click', () => this.hooks.leave());
      $('btn-spec-next').addEventListener('click', () => this.hooks.nextSpectate());
      $('btn-spec-speed').addEventListener('click', () => {
        const fast = this.hooks.toggleSpeed();
        $('btn-spec-speed').textContent = fast ? 'Normal speed' : 'Speed ×4';
      });
      $('btn-spec-leave').addEventListener('click', () => this.hooks.leave());
      $('btn-again').addEventListener('click', () => this.hooks.startBattle(this.store.selected));
      $('btn-garage').addEventListener('click', () => this.showGarage());
      $('btn-copy').addEventListener('click', () => this.copyStats());
      $('btn-replays').addEventListener('click', () => this.showReplays());
      $('btn-res-back').addEventListener('click', () => this.showReplays());
      $('btn-career').addEventListener('click', () => this.showCareer());
      $('btn-daily').addEventListener('click', () => { if (SS.daily) SS.daily.show(this); });   // the Daily Challenge (src/daily.js)
      $('cr-close').addEventListener('click', () => this.showGarage());
      $('btn-dev-unlock').addEventListener('click', () => { this.store.devUnlock = !this.store.devUnlock; saveStore(this.store); this.refreshGarage(); });
      $('res-teams').addEventListener('click', (e) => {
        const tr = e.target.closest('tr[data-id]');
        if (tr && this.resultGame) this.showTankStats(this.resultGame.tanks[+tr.dataset.id]);
      });
      $('btn-watch').addEventListener('click', () => { if (this.lastReplay) this.hooks.watchReplay(this.lastReplay, 'results'); });
      $('rp-close').addEventListener('click', () => this.showGarage());
      $('rp-list').addEventListener('click', (e) => this.onReplayButton(e));
      $('rp-file').addEventListener('change', (e) => this.openReplayFile(e));
      $('rp-mode').addEventListener('change', () => this.refreshSimForm());
      $('rp-sim-go').addEventListener('click', () => this.watchSim());
      $('opt-drive').addEventListener('change', (e) => { this.settings.driveMode = e.target.value; saveStore(this.store); });
      $('opt-diff').addEventListener('change', (e) => { this.settings.difficulty = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-ally').addEventListener('change', (e) => { this.settings.allyDifficulty = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-preset').addEventListener('change', (e) => { this.settings.preset = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-diffmode').addEventListener('change', (e) => {
        const s = this.settings;
        // Switching to Manual starts from whatever the preset was, and back again.
        if (e.target.value === 'manual' && s.diffMode !== 'manual') {
          const r = SS.squad.resolveDifficulty(s);
          s.allyDifficulty = r.ally;
          s.difficulty = r.enemy;
        }
        s.diffMode = e.target.value;
        saveStore(this.store);
        this.refreshGarage();
      });

      $('opt-mode').addEventListener('change', (e) => { this.settings.mode = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-comp').addEventListener('change', (e) => { this.settings.composition = e.target.value; saveStore(this.store); });
      $('opt-ffabots').addEventListener('change', (e) => { this.settings.ffaBots = e.target.value; saveStore(this.store); this.refreshDifficulty(); });
      $('opt-dev-levels').addEventListener('change', (e) => { this.settings.devLevels = !!e.target.checked; saveStore(this.store); if (this.renderer) this.renderer.showLevels = this.settings.devLevels; });
      $('opt-rules').addEventListener('change', (e) => { this.settings.rules = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-tiers').addEventListener('change', (e) => { const v = e.target.value; this.settings.tierMix = v === 'same' || v === 'random' ? v : +v; saveStore(this.store); this.refreshGarage(); });
      this.bindOrders();
      $('btn-advanced').addEventListener('click', () => {
        this.settings.advOpen = !this.settings.advOpen;
        saveStore(this.store);
        this.showAdvanced();
        if (this.settings.advOpen) $('opts-adv').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      $('opt-jump').addEventListener('change', (e) => { this.settings.jumpTime = +e.target.value; saveStore(this.store); });
      $('btn-forget').addEventListener('click', () => {
        this.store.habits = {};
        saveStore(this.store);
        $('btn-forget').textContent = 'Forgotten';
        setTimeout(() => { $('btn-forget').textContent = 'Forget my habits'; }, 1500);
      });
      $('op-close').addEventListener('click', () => this.closeOrders());
      $('sm-cancel').addEventListener('click', () => this.closeSendMap());
      $('sm-canvas').addEventListener('pointerdown', (e) => this.onSendMapClick(e));
      $('opt-sound').addEventListener('change', (e) => {
        this.settings.muted = !e.target.checked;
        SS.audio.setMuted(this.settings.muted);
        saveStore(this.store);
      });
      $('opt-sound-pause').addEventListener('change', (e) => {
        this.settings.muted = !e.target.checked;
        SS.audio.setMuted(this.settings.muted);
        $('opt-sound').checked = e.target.checked;
        saveStore(this.store);
      });
      $('opt-map').addEventListener('change', (e) => { this.settings.map = e.target.value; saveStore(this.store); this.refreshGarage(); });
      $('opt-hmap').addEventListener('change', (e) => { this.settings.harvestMap = e.target.value; saveStore(this.store); this.refreshGarage(); });
      for (const id of ['opt-speed', 'opt-speed-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.gameSpeed = gameSpeedOf(e.target.value);
          $('opt-speed').value = $('opt-speed-pause').value = String(this.settings.gameSpeed);
          saveStore(this.store);
        });
      }
      $('opt-weather').addEventListener('change', (e) => { this.settings.weather = e.target.value; saveStore(this.store); });
      $('opt-time').addEventListener('change', (e) => { this.settings.timeOfDay = e.target.value; saveStore(this.store); });
      for (const id of ['opt-engine', 'opt-engine-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.engineSound = e.target.value;
          SS.audio.setEngineStyle(this.settings.engineSound);
          $('opt-engine').value = $('opt-engine-pause').value = this.settings.engineSound;
          saveStore(this.store);
          // In the garage, play a short rev so you can hear the choice (a battle has your own engine).
          if (id === 'opt-engine') SS.audio.previewEngine();
        });
      }
      for (const id of ['opt-music', 'opt-music-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.music = e.target.value;
          SS.audio.setMusicLevel(this.settings.music);
          $('opt-music').value = $('opt-music-pause').value = this.settings.music;
          saveStore(this.store);
        });
      }
      for (const id of ['opt-bmusic', 'opt-bmusic-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.battleMusic = e.target.value;
          if (SS.audio.setBattleStyle) SS.audio.setBattleStyle(this.settings.battleMusic);
          $('opt-bmusic').value = $('opt-bmusic-pause').value = this.settings.battleMusic;
          saveStore(this.store);
          // In the garage, play ten seconds of it, as in a fight (a battle plays it anyway).
          if (id === 'opt-bmusic' && SS.audio.previewMusic) SS.audio.previewMusic();
        });
      }
      for (const id of ['opt-sfx', 'opt-sfx-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.soundStyle = e.target.value === 'synth' ? 'synth' : 'recorded';
          $('opt-sfx').value = $('opt-sfx-pause').value = this.settings.soundStyle;
          saveStore(this.store);
          if (SS.audio.setSfxStyle) SS.audio.setSfxStyle(this.settings.soundStyle);
          // In the garage, a shot to hear it by.
          if (id === 'opt-sfx') { SS.audio.unlock(); setTimeout(() => SS.audio.play('gun_medium', 0.7), 150); }
        });
      }
      for (const id of ['opt-art', 'opt-art-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.artStyle = ['gemini', 'classic'].includes(e.target.value) ? e.target.value : 'kenney';
          $('opt-art').value = $('opt-art-pause').value = this.settings.artStyle;
          saveStore(this.store);
          if (SS.art) SS.art.set(this.settings.artStyle);
        });
      }
      for (const id of ['opt-cam', 'opt-cam-pause']) {
        $(id).addEventListener('change', (e) => {
          this.settings.camLean = e.target.value;
          $('opt-cam').value = $('opt-cam-pause').value = this.settings.camLean;
          saveStore(this.store);
        });
      }
    }

    // The map choices: team maps (plus Random) for the garage and the bot-battle
    // form, and the two Harvest Night maps.
    buildMapLists() {
      const M = SS.data.MAPS, opt = (id, label) => `<option value="${id}">${esc(label)}</option>`;
      const team = SS.data.TEAM_MAPS.map((id) => opt(id, M[id].name)).join('') + opt('random', 'Random');
      $('opt-map').innerHTML = team;
      $('rp-map').innerHTML = team;
      $('opt-hmap').innerHTML = SS.data.HARVEST_MAPS.map((id) => opt(id, M[id].harvestOnly ? `${M[id].name} (made for Harvest Night)` : M[id].name)).join('');
      if (!SS.data.TEAM_MAPS.includes(this.settings.map) && this.settings.map !== 'random') this.settings.map = 'holloway';
      if (!SS.data.HARVEST_MAPS.includes(this.settings.harvestMap)) this.settings.harvestMap = 'holloway';
      // Weather and time of day: Random (the default) or a fixed choice.
      const S = SS.sim, pct = (odds, k) => Math.round((100 * odds[k]) / Object.values(odds).reduce((a, v) => a + v, 0));
      const sky = opt('random', 'Random') + S.WEATHERS.map((id) => opt(id, S.WEATHER_LABEL[id])).join('');
      const time = opt('random', 'Random') + S.TIMES.map((id) => opt(id, S.TIME_LABEL[id])).join('');
      $('opt-weather').innerHTML = $('rp-weather').innerHTML = sky;
      $('opt-time').innerHTML = $('rp-time').innerHTML = time;
      $('opt-weather').querySelector('option[value="random"]').title = S.WEATHERS.map((id) => `${S.WEATHER_LABEL[id]} ${pct(S.WEATHER_ODDS, id)}%`).join(', ');
      $('opt-time').querySelector('option[value="random"]').title = S.TIMES.map((id) => `${S.TIME_LABEL[id]} ${pct(S.TIME_ODDS, id)}%`).join(', ');
      if (this.settings.weather !== 'random' && !S.WEATHERS.includes(this.settings.weather)) this.settings.weather = 'random';
      if (this.settings.timeOfDay !== 'random' && !S.TIMES.includes(this.settings.timeOfDay)) this.settings.timeOfDay = 'random';
    }

    // A map id for the next battle: the chosen one, or any team map for Random.
    pickMap(choice) {
      const list = SS.data.TEAM_MAPS;
      return choice === 'random' ? list[Math.floor(Math.random() * list.length)] : SS.map.teamMapId(choice);
    }

    requestBattle() {
      SS.audio.unlock();
      if (!this.owns(SS.data.tankById[this.store.selected])) return;
      if (!this.store.seenHelp) { this.showHelp(true); return; }
      this.hooks.startBattle(this.store.selected);
    }

    // `from`: true before a first battle, 'pause' from the pause menu, else from the garage.
    showHelp(from) {
      this.helpFrom = from === 'pause' ? 'pause' : null;
      this.pendingBattle = from === true;
      $('btn-help-close').textContent = from === true ? 'Start battle' : from === 'pause' ? 'Back to the battle' : 'Back to garage';
      $('btn-help-tutorial').classList.toggle('hidden', from === 'pause');   // not in the middle of a battle
      this.show('help');
    }

    // ---- Garage ---------------------------------------------------------------

    buildGarage() {
      const list = $('tank-list');
      list.innerHTML = '';
      for (const tier of SS.data.TIERS) {
        const head = document.createElement('div');
        head.className = 'tier-head';
        head.textContent = tier === 1 ? 'TIER I' : 'TIER II: buy with credits';
        list.appendChild(head);
      for (const t of SS.data.tanksOfTier(tier)) {
        const card = document.createElement('button');
        card.className = 'tank-card';
        card.dataset.id = t.id;
        card.innerHTML = `<canvas width="240" height="120"></canvas>
          <span class="tc-name">${esc(t.name)}</span>
          <span class="tc-class cls-${t.cls}">${esc(SS.data.CLASS_LABEL[t.cls])}</span>
          <span class="tc-price"></span>`;
        card.addEventListener('click', () => {
          this.store.selected = t.id;
          saveStore(this.store);
          this.refreshGarage();
          SS.audio.unlock();
          SS.audio.play('click', 0.6);
        });
        list.appendChild(card);
        this.drawCardTank(card.querySelector('canvas'), t);
      }
      }
      $('opt-drive').value = this.settings.driveMode;
      $('opt-diff').value = this.settings.difficulty;
      $('opt-mode').value = this.settings.mode;
      $('opt-comp').value = this.settings.composition;
      $('opt-rules').value = this.settings.rules;
      $('opt-jump').value = String(this.settings.jumpTime);
      $('opt-sound').checked = !this.settings.muted;
      $('opt-map').value = this.settings.map;
      $('opt-hmap').value = this.settings.harvestMap;
      $('opt-music').value = this.settings.music;
      $('opt-engine').value = this.settings.engineSound;
      $('opt-bmusic').value = this.settings.battleMusic;
      $('opt-cam').value = this.settings.camLean;
      $('opt-art').value = this.settings.artStyle;
      $('opt-dev-levels').checked = !!this.settings.devLevels;
      $('opt-sfx').value = this.settings.soundStyle;
      // No recorded music (tools/music_convert.js): Iron Weather plays the Action style instead.
      if (!(SS.audio.tracks || []).includes('battle')) {
        for (const id of ['opt-bmusic', 'opt-bmusic-pause']) {
          const o = $(id) && $(id).querySelector ? $(id).querySelector('option[value="iron"]') : null;
          if (o) o.textContent = 'Iron Weather: not added yet (plays Action)';
        }
      }
      // No recorded sounds made yet (tools/elevenlabs_sfx.mjs): say so; they play synthesised.
      if (!SS.audio.hasSamples) {
        for (const id of ['opt-sfx', 'opt-sfx-pause']) {
          const o = $(id) && $(id).querySelector ? $(id).querySelector('option[value="recorded"]') : null;
          if (o) o.textContent = 'Recorded: not made yet';
        }
      }
      // No Gemini art made yet (tools/gemini_art.js): say so, and that it shows the Kenney art.
      if (SS.art && !SS.art.geminiMade) {
        for (const id of ['opt-art', 'opt-art-pause']) {
          const o = $(id) && $(id).querySelector ? $(id).querySelector('option[value="gemini"]') : null;
          if (o) o.textContent = 'AI art (Gemini): not made yet';
        }
      }
      $('opt-speed').value = String(gameSpeedOf(this.settings.gameSpeed));
      $('opt-weather').value = this.settings.weather;
      $('opt-time').value = this.settings.timeOfDay;
      this.refreshGarage();
    }

    // A garage card's tank picture. A tank with a turret has it turned a little, as if
    // looking for a target (since 22 Nov 2026); a tank destroyer's gun is fixed, so it
    // points straight ahead. The tank sits a little lower to leave room for the gun.
    drawCardTank(cv, t) {
      const c = cv.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, cv.width, cv.height);
      c.setTransform(2, 0, 0, 2, 0, 0);
      const turned = t.cls !== 'td';
      R.drawTank(c, t, 58, turned ? 35 : 32, 0, turned ? CARD_TURRET : 0, R.PAL.ally, { noShadow: false });
    }

    // Every tank picture again: the art has loaded, or the Art style changed.
    redrawTankPictures() {
      for (const card of document.querySelectorAll('#tank-list .tank-card')) {
        const t = SS.data.tankById[card.dataset.id], cv = card.querySelector('canvas');
        if (t && cv) this.drawCardTank(cv, t);
      }
      this.refreshGarage();
    }

    // Tier I tanks are always yours; tier II ones once bought (or with the developer unlock).
    owns(t) {
      return t.tier === 1 || (this.store.owned || []).includes(t.id) || !!this.store.devUnlock;
    }

    buyTank(t) {
      if (this.owns(t) || (this.store.credits || 0) < t.price) return;
      this.store.credits -= t.price;
      this.store.owned = [...(this.store.owned || []), t.id];
      saveStore(this.store);
      SS.audio.play('click', 0.6);
      this.refreshGarage();
    }

    refreshGarage() {
      const t = SS.data.tankById[this.store.selected];
      for (const card of document.querySelectorAll('.tank-card')) {
        const ct = SS.data.tankById[card.dataset.id], own = this.owns(ct);
        card.classList.toggle('selected', card.dataset.id === t.id);
        card.classList.toggle('locked', !own);
        card.querySelector('.tc-price').textContent = own ? (ct.tier === 2 ? 'Tier II' : '') : `${ct.price.toLocaleString()} credits`;
      }
      const owned = this.owns(t), credits = this.store.credits || 0;
      $('detail-buy').innerHTML = owned ? (t.tier === 2 ? '<span style="color:var(--good)">Yours. Battles with it are tier II: every bot is tier II too, and battles last six minutes.</span>' : '')
        : `Tier II · ${t.price.toLocaleString()} credits. You have ${credits.toLocaleString()}.` +
          (credits >= t.price ? '<button class="btn primary" id="btn-buy">Buy</button>' : ` <span class="short">${(t.price - credits).toLocaleString()} more to go: credits come from every battle.</span>`);
      const buy = $('btn-buy');
      if (buy) buy.onclick = () => this.buyTank(t);
      $('btn-battle').disabled = !owned;
      $('btn-battle').title = owned ? '' : 'Buy this tank first (or use the developer unlock)';
      $('btn-dev-unlock').textContent = this.store.devUnlock ? 'Dev: tier II unlocked' : 'Dev: unlock tier II';
      $('detail-name').textContent = t.name;
      $('detail-class').textContent = SS.data.CLASS_LABEL[t.cls];
      $('detail-class').className = 'detail-class cls-' + t.cls;
      const pair = this.settings.rules === 'mayhem' && SS.data.MAYHEM_PAIRS[t.id];
      $('detail-blurb').textContent = t.blurb + (pair ? ` Mayhem: ${SS.data.ABILITIES[pair[0]].name} (active, Q) and ${SS.data.ABILITIES[pair[1]].name} (passive).` : '');

      const cv = $('detail-diagram');
      const c = cv.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, cv.width, cv.height);
      c.setTransform(2, 0, 0, 2, 0, 0);
      const W = cv.width / 2, H = cv.height / 2, sc = 2.2;
      c.save();
      c.translate(W / 2, H / 2 + 4);
      c.scale(sc, sc);
      R.drawTank(c, t, 0, 0, 0, 0, R.PAL.ally, { armour: true, noShadow: true });
      c.restore();
      c.font = '700 12px system-ui, sans-serif';
      c.textBaseline = 'middle';
      const label = (txt, mm, x, y, align) => {
        c.textAlign = align;
        c.fillStyle = R.armourColour(mm);
        c.fillText(`${txt} ${mm} mm`, x, y);
      };
      label('Front', t.armour.front, W / 2 + (t.len / 2) * sc + 8, H / 2 + 4 + (t.wid / 2) * sc - 4, 'left');
      label('Rear', t.armour.rear, W / 2 - (t.len / 2) * sc - 10, H / 2 + 4, 'right');
      label('Side', t.armour.side, W / 2, H / 2 + 4 - (t.wid / 2) * sc - 14, 'center');
      if (this.settings.rules === 'lowgrav') {
        // Low gravity: roof and belly plates matter when tanks land on each other.
        c.textAlign = 'center';
        c.fillStyle = '#a8b0a4';
        const jump = t.cls === 'heavy' ? "heavies can't jump" : `jump cooldown ${SS.sim.LOW.cooldown[t.cls]} s`;
        c.fillText(`Top ${t.armour.top} mm · bottom ${t.armour.bottom} mm · ${jump}`, W / 2, H / 2 + 4 + (t.wid / 2) * sc + 16);
      }

      const rows = STAT_ROWS.map((r) => {
        const vals = SS.data.TANKS.map(r.val);
        const max = Math.max(...vals), min = Math.min(...vals);
        const frac = 0.15 + (0.85 * (r.val(t) - min)) / (max - min || 1);
        return `<div class="stat"><span class="s-label">${esc(r.label)}${r.note ? ` <i>(${esc(r.note)})</i>` : ''}</span>
          <span class="s-bar"><span style="width:${(frac * 100).toFixed(0)}%"></span></span>
          <span class="s-val">${esc(r.fmt(t))}</span></div>`;
      }).join('');
      $('detail-stats').innerHTML = rows;

      // A variant (src/modes/) plays as a team battle or a free-for-all underneath.
      const VG = SS.modes && SS.modes[this.settings.mode];
      const ffa = this.settings.mode.startsWith('ffa') || !!(VG && VG.base === 'ffa');
      $('opt-comp-wrap').classList.toggle('hidden', ffa);
      // Team battles pick a map; free-for-all is always Ashfall Quarry; Harvest
      // Night has its own choice, and always plays standard rules.
      const M = SS.data.MAPS, team = this.settings.mode.startsWith('team') || !!(VG && VG.base === 'team'), harvest = this.settings.mode.startsWith('harvest');
      $('opt-rules-wrap').classList.toggle('hidden', harvest);
      $('opt-jump-wrap').classList.toggle('hidden', harvest || this.settings.rules !== 'lowgrav');
      $('opt-map-wrap').classList.toggle('hidden', !team);
      $('opt-hmap-wrap').classList.toggle('hidden', !harvest);
      // Harvest Night has its own night and lighting.
      $('opt-weather-wrap').classList.toggle('hidden', harvest);
      $('opt-time-wrap').classList.toggle('hidden', harvest);
      $('opt-map').title = M[this.settings.map] ? M[this.settings.map].blurb || '' : 'A different team map each battle';
      $('opt-hmap').title = (M[this.settings.harvestMap] && M[this.settings.harvestMap].blurb) || '';
      this.refreshTierOptions();
      this.refreshDifficulty();
      if (VG && VG.refreshGarage) VG.refreshGarage(this);
      this.showAdvanced();
      const s = this.store.stats;
      $('record').textContent = s.battles
        ? `${s.battles} battle${s.battles === 1 ? '' : 's'} · ${s.wins} won · ${s.losses} lost · ${s.draws} drawn`
        : 'No battles yet';
      $('btn-copy').classList.toggle('hidden', !s.battles);
      $('credits').textContent = `${(this.store.credits || 0).toLocaleString()} credits ·`;
    }

    // Tier mixes on offer for the chosen team size: all one tier, or k tier II and
    // the rest tier I on each team. 1v1 and free-for-all are always one tier.
    tierMixOptions() {
      const m = this.settings.mode, n = m.startsWith('team') ? parseInt(m.slice(4), 10) || 5 : m === 'harvest' ? this.settings.harvestSize || 5 : 1;
      const opts = [['same', "All your tank's tier"]];
      for (let k = 1; k < n; k++) opts.push([String(k), `${n - k}× tier I + ${k}× tier II a team`]);
      if (n > 1) opts.push(['random', 'Random (a different mix each battle)']);
      return opts;
    }

    // "More options": shown or folded away, and the bar pinned only while it's folded.
    showAdvanced() {
      const open = !!this.settings.advOpen;
      $('opts-adv').classList.toggle('hidden', !open);
      $('g-foot').classList.toggle('expanded', open);
      $('btn-advanced').setAttribute('aria-expanded', String(open));
      $('btn-advanced').textContent = open ? 'Fewer options ▴' : 'More options ▾';
    }

    refreshTierOptions() {
      const opts = this.tierMixOptions();
      const valid = opts.some(([v]) => v === String(this.settings.tierMix));
      if (!valid) this.settings.tierMix = 'same';
      const html = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
      if ($('opt-tiers').innerHTML !== html) $('opt-tiers').innerHTML = html;
      $('opt-tiers').value = String(this.settings.tierMix);
      $('opt-tiers-wrap').classList.toggle('hidden', opts.length === 1);
    }

    // The preset list: the main game's presets, then the other pairings marked for developer testing.
    buildPresetList() {
      // Each option ends with how often your side wins with a bot in your seat.
      const opt = (p) => `<option value="${p.id}">${esc(`${p.dev ? p.label : `${p.label}: ${SS.DIFFICULTY[p.ally].label} team, ${SS.DIFFICULTY[p.enemy].label} enemy`} (${p.botWin}%)`)}</option>`;
      $('opt-preset').innerHTML = `<optgroup label="Main game. % = how often your side wins with a bot in your seat (5v5)">${SS.DIFFICULTY_PRESETS.map(opt).join('')}</optgroup>` +
        `<optgroup label="Developer testing (not in the main game)">${SS.DIFFICULTY_DEV_PRESETS.map(opt).join('')}</optgroup>`;
    }

    // Presets show one choice; Manual shows a level for each side. Explains the
    // choice underneath, including when your team's level doesn't apply.
    refreshDifficulty() {
      const s = this.settings, r = SS.squad.resolveDifficulty(s), L = (v) => SS.DIFFICULTY[v].label;
      const manual = s.diffMode === 'manual';
      $('opt-diffmode').value = manual ? 'manual' : 'preset';
      $('opt-ally').value = r.ally;
      $('opt-diff').value = r.enemy;
      if (r.preset) $('opt-preset').value = r.preset.id;
      const VD = SS.modes && SS.modes[s.mode];
      const ffa = s.mode.startsWith('ffa') || !!(VD && VD.base === 'ffa'), solo = ffa || s.mode === 'team1';
      // Free-for-all has its own Bots choice in place of Difficulty.
      $('opt-diff-group').classList.toggle('hidden', ffa);
      $('opt-ffabots-wrap').classList.toggle('hidden', !ffa);
      if (!FFA_BOTS.includes(s.ffaBots)) s.ffaBots = 'all:normal';
      $('opt-ffabots').value = s.ffaBots;
      $('opt-preset-wrap').classList.toggle('hidden', manual);
      $('opt-ally-wrap').classList.toggle('hidden', !manual || solo);
      $('opt-diff-wrap').classList.toggle('hidden', !manual);
      let hint, win = '';
      if (ffa) hint = s.ffaBots.startsWith('all:') ? `Free-for-all: every bot plays at ${L(s.ffaBots.slice(4))}.`
        : s.ffaBots === 'each' ? 'Free-for-all: each bot a different level, Easy to Impossible.'
        : s.ffaBots === 'upper' ? 'Free-for-all: each bot Hard, Insane or Impossible, at random.'
        : 'Free-for-all: each bot Easy, Normal or Hard, at random.';
      else if (solo) hint = `1 vs 1: no teammates, so only the enemy level counts (${L(r.enemy)}).`;
      else hint = `Your team: ${L(r.ally)} bots. Enemy: ${L(r.enemy)} bots.`;
      const p = r.preset || [...SS.DIFFICULTY_PRESETS, ...SS.DIFFICULTY_DEV_PRESETS].find((x) => x.ally === r.ally && x.enemy === r.enemy);
      if (!solo && p) win = ` With a bot in your seat your side wins <b>${p.botWin}%</b> of 5v5 battles: beat that.`;
      const note = r.preset && !solo ? ' ' + esc(r.preset.note) : '';
      $('diff-hint').innerHTML = esc(hint) + win + note;
      if (VD && VD.hint) $('diff-hint').innerHTML = VD.hint(this, r);   // a variant explains its own levels
      $('btn-forget').classList.toggle('hidden', !(SS.DIFFICULTY[r.enemy] && SS.DIFFICULTY[r.enemy].insane && SS.DIFFICULTY[r.enemy].insane.habits));
    }

    showGarage() {
      this.refreshGarage();
      this.show('garage');
    }

    // ---- In battle --------------------------------------------------------------

    showPause(game) {
      $('opt-sound-pause').checked = !this.settings.muted;
      $('opt-music-pause').value = this.settings.music;
      $('opt-engine-pause').value = this.settings.engineSound;
      $('opt-bmusic-pause').value = this.settings.battleMusic;
      $('opt-cam-pause').value = this.settings.camLean;
      $('opt-art-pause').value = this.settings.artStyle;
      $('opt-sfx-pause').value = this.settings.soundStyle;
      $('opt-speed-pause').value = String(gameSpeedOf(this.settings.gameSpeed));
      const VMP = game && game.variant && SS.modes[game.variant];
      $('pause-info').innerHTML = game ? this.battleSummary(game) + (VMP && VMP.summary ? VMP.summary(game, this) : '') : '';
      this.show('pause');
    }

    // This battle's mode and difficulty, for the pause menu.
    battleSummary(game) {
      const L = (v) => (SS.DIFFICULTY[v] || { label: v }).label;
      const solo = game.mode === 'ffa' || game.teamSize === 1;
      const mode = game.mode === 'ffa' ? `Free-for-all (${game.ffaSize})`
        : `${game.teamSize} vs ${game.teamSize}${game.composition === 'identical' ? (game.teamSize > 1 ? ', identical teams' : ', same tank')
          : game.teamSize > 1 ? (game.composition === 'mixed' ? ', mixed teams' : ', balanced teams') : ''}`;
      const ally = game.difficulty[0], enemy = game.difficulty[1];
      const r = SS.squad.resolveDifficulty(this.settings);
      const preset = r.preset && r.preset.enemy === enemy && (solo || r.preset.ally === ally) ? r.preset : null;
      let name = preset ? (preset.dev ? 'Developer pairing' : preset.label) : 'Manual';
      let levels = solo ? `${L(enemy)} bots` : `${L(ally)} team, ${L(enemy)} enemy`;
      if (game.mode === 'ffa') {
        // Free-for-all: how many bots at each level (Settings: Bots).
        const n = {};
        for (const lv of game.difficulty.slice(game.player ? 1 : 0)) n[lv] = (n[lv] || 0) + 1;
        name = 'Bots';
        levels = LEVELS.filter((l) => n[l]).map((l) => `${n[l]} ${L(l)}`).join(', ');
      }
      const p = [...SS.DIFFICULTY_PRESETS, ...SS.DIFFICULTY_DEV_PRESETS].find((x) => x.ally === ally && x.enemy === enemy);
      const odds = !solo && p ? `<br>With a bot in your seat your side wins about ${p.botWin}% of 5v5 battles.` : '';
      const rules = game.rules !== 'standard' ? `, <b>${esc(SS.sim.RULE_LABEL[game.rules])}</b>${game.rules === 'lowgrav' ? ` (jumps last ${game.jumpTime} s)` : ''}` : '';
      const tiers = game.tierMix ? `, mixed tiers (${game.teamSize - game.tierMix}× tier I + ${game.tierMix}× tier II a team)` : game.tier === 2 ? ', tier II' : '';
      const me = game.player, ABI = SS.data.ABILITIES;
      const abilities = me && me.ab ? `<br>Your ability (<b>Q</b> or the button left of FIRE): <b>${esc(ABI[me.ab.active].name)}</b>. ${esc(ABI[me.ab.active].desc)}` +
        `<br>Passive: <b>${esc(ABI[me.ab.passive].name)}</b>. ${esc(ABI[me.ab.passive].desc)}` : '';
      const sky = skyLine(game);
      return `<b>${esc(mode)}</b> on <b>${esc(game.map.name)}</b>${rules}${tiers}, ${Math.round(game.battleTime / 60)} min<br>Difficulty: <b>${esc(name)}</b> (${esc(levels)})${odds}` +
        `${sky ? `<br>Weather: <b>${esc(sky)}</b>` : ''}${abilities}`;
    }

    showSpectate(killer, touch, watching = null, cause = null) {
      $('spec-text').textContent = killer ? `Destroyed by ${killer.name} (${killer.def.name}).` : cause === 'storm' ? 'Destroyed by a hurricane.' : 'Destroyed.';
      $('btn-spec-next').textContent = touch ? 'Next tank' : 'Next tank (Space)';
      $('btn-spec-speed').textContent = 'Speed ×4';
      this.setWatching(watching && watching.isPlayer ? null : watching);
      this.show('spectate');
    }

    setWatching(tank) {
      $('spec-watch').textContent = tank ? `Watching ${tank.name} (${tank.def.name})` : 'Watching your tank';
    }

    // ---- Orders (commanding your team) -----------------------------------------

    get ordersOpen() {
      return !$('orders-panel').classList.contains('hidden') || !$('send-map').classList.contains('hidden');
    }

    toggleOrders(game) {
      if (this.ordersOpen) this.closeOrders();
      else this.openOrders(game);
    }

    openOrders(game) {
      this.game = game;
      $('send-map').classList.add('hidden');
      $('orders-panel').classList.remove('hidden');
      this.refreshOrders();
    }

    closeOrders() {
      $('orders-panel').classList.add('hidden');
      $('send-map').classList.add('hidden');
    }

    refreshOrders() {
      const g = this.game;
      if (!g || $('orders-panel').classList.contains('hidden')) return;
      const sq = g.squads[0];
      const seg = (items, active, attr) => items
        .map(([v, label]) => `<button class="seg-btn${v === active ? ' on' : ''}" ${attr}="${v}">${esc(label)}</button>`).join('');
      // Each part is rewritten only when what it shows has changed. The panel refreshes
      // every 0.4 s while open, and rebuilding the buttons each time lost any click whose
      // press and release fell either side of a rebuild. Clicks are handled once, on the
      // parts themselves (bindOrders).
      const shown = this.ordersHtml || (this.ordersHtml = new Map());
      const set = (id, html) => { if (shown.get(id) !== html) { shown.set(id, html); $(id).innerHTML = html; } };
      set('op-stance', seg(STANCE_BTNS, sq.stance, 'data-stance'));
      const anyGoal = [...sq.orders.values()].some((o) => o.goal);
      set('op-team-send', `<button class="seg-btn send" data-sendall="1">Send all to…</button>` +
        (anyGoal ? ` <button class="seg-btn send" data-clearall="1">Cancel markers</button>` : ''));
      const allies = g.tanks.filter((t) => t.team === 0 && !t.isPlayer).sort((a, b) => a.slot - b.slot);
      set('op-allies', allies.map((t) => {
        const o = sq.orders.get(t);
        const lane = o.byPlayer ? o.lane : 'auto';
        const name = `<span class="op-name"><b>${esc(t.name)}</b> <span class="cls-${t.def.cls}">${esc(t.def.name)}</span>${o.goal ? ' <i>→ marker</i>' : ''}</span>`;
        if (!t.alive) return `<div class="op-row dead">${name}<span class="op-dead">Destroyed</span></div>`;
        return `<div class="op-row" data-id="${t.id}">${name}
          <span class="seg">${seg(LANE_BTNS, lane, 'data-lane')}</span>
          <span class="seg">${seg(MODE_BTNS, o.mode, 'data-mode')}</span>
          <button class="seg-btn send" data-send="1">${o.goal ? 'Cancel marker' : 'Send to…'}</button></div>`;
      }).join(''));
    }

    // The orders panel's clicks: one handler per part, set up once, that reads the
    // button clicked and the battle at that moment (refreshOrders never rebinds).
    bindOrders() {
      $('op-stance').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-stance]'), g = this.game;
        if (!b || !g) return;
        g.command('setStance', b.dataset.stance);
        this.refreshOrders();
      });
      $('op-team-send').addEventListener('click', (e) => {
        const b = e.target.closest('button'), g = this.game;
        if (!b || !g) return;
        if (b.dataset.sendall) this.openSendMap('all');
        else if (b.dataset.clearall) { g.command('clearAllGoals'); this.refreshOrders(); }
      });
      $('op-allies').addEventListener('click', (e) => {
        const b = e.target.closest('button'), row = b && b.closest('.op-row[data-id]'), g = this.game;
        if (!row || !g) return;
        const t = g.tanks[+row.dataset.id], sq = g.squads[0];
        if (!t || !t.alive) return;
        if (b.dataset.lane) g.command('setLane', t, b.dataset.lane);
        else if (b.dataset.mode) g.command('setMode', t, b.dataset.mode);
        else if (b.dataset.send) {
          if (sq.orders.get(t).goal) { g.command('clearGoal', t); g.say(t, 'Marker cancelled.'); }
          else { this.openSendMap(t); return; }
        }
        this.refreshOrders();
      });
    }

    openSendMap(t) {
      this.sendTank = t;
      $('orders-panel').classList.add('hidden');
      $('send-map').classList.remove('hidden');
      $('sm-name').textContent = t === 'all' ? 'your whole team' : `${t.name} (${t.def.name})`;
      this.drawSendMap();
    }

    closeSendMap() {
      $('send-map').classList.add('hidden');
      if (this.game) this.openOrders(this.game);
    }

    drawSendMap() {
      const g = this.game, cv = $('sm-canvas');
      if (!g || $('send-map').classList.contains('hidden')) return;
      const map = g.map;
      const cssW = Math.max(240, Math.min(640, window.innerWidth - 48, (window.innerHeight - 130) * (map.W / map.H)));
      const cssH = (cssW * map.H) / map.W;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.style.width = cssW + 'px';
      cv.style.height = cssH + 'px';
      cv.width = Math.round(cssW * dpr);
      cv.height = Math.round(cssH * dpr);
      const c = cv.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.renderer && this.renderer.mini) c.drawImage(this.renderer.mini, 0, 0, cssW, cssH);
      const k = cssW / map.W;
      for (const b of map.bases) {
        c.strokeStyle = b.team === 0 ? '#7ab8e8' : '#ee6a55';
        c.lineWidth = 2;
        c.beginPath(); c.arc(b.x * k, b.y * k, b.r * k, 0, Math.PI * 2); c.stroke();
      }
      for (const h of g.storms || []) {
        c.fillStyle = 'rgba(255,120,90,0.25)';
        c.strokeStyle = 'rgba(255,140,110,0.9)';
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(h.x * k, h.y * k, Math.max(4, h.r * k), 0, Math.PI * 2); c.fill(); c.stroke();
      }
      for (const t of g.tanks) {
        if (!t.alive || (t.team !== 0 && !g.isSpotted(t, 0))) continue;
        const picked = t === this.sendTank || (this.sendTank === 'all' && t.team === 0 && !t.isPlayer);
        const fill = picked ? '#f4d36b' : t.team === 0 ? '#7ab8e8' : '#ee6a55';
        R.drawClassIcon(c, t.def.cls, t.x * k, t.y * k, picked ? 7 : 5, fill, 'rgba(0,0,0,0.6)');
      }
      c.fillStyle = '#ffffff';
      c.font = '700 12px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText('Tap a spot', cssW / 2, 16);
    }

    onSendMapClick(e) {
      const g = this.game, cv = $('sm-canvas');
      if (!g || !this.sendTank) return;
      const r = cv.getBoundingClientRect();
      const k = g.map.W / r.width;
      let x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
      // Snap to open ground if they tapped a building or rock.
      const free = g.map.nearestFreeCell(Math.floor(x / SS.map.CELL), Math.floor(y / SS.map.CELL), g.navExtra);
      if (free) { x = (free[0] + 0.5) * SS.map.CELL; y = (free[1] + 0.5) * SS.map.CELL; }
      if (this.sendTank === 'all') g.command('sendAll', x, y);
      else if (this.sendTank.alive) g.command('sendTo', this.sendTank, x, y);
      this.closeSendMap();
    }

    // Options for the next battle, from the garage settings.
    battleOptions() {
      const m = this.settings.mode;
      const lv = SS.squad.resolveDifficulty(this.settings);
      const opts = { difficulty: lv.enemy, allyDifficulty: lv.ally, composition: this.settings.composition };
      if (this.settings.rules && this.settings.rules !== 'standard' && m !== 'harvest') opts.rules = this.settings.rules;
      if (opts.rules === 'lowgrav') opts.jumpTime = this.settings.jumpTime;
      const V = SS.modes && SS.modes[m];
      if (V) V.battleOptions(this.settings, opts, this);   // a variant (src/modes/) sets its own options
      else if (m.startsWith('ffa')) {
        opts.mode = 'ffa';
        opts.ffaSize = parseInt(m.slice(3), 10) || 6;
        // Each bot's level (settled here, so the replay records it); you are tank 0.
        opts.teamDifficulty = ffaLevels(this.settings.ffaBots, opts.ffaSize);
        opts.difficulty = opts.teamDifficulty.slice(1).sort((a, b) => LEVELS.indexOf(b) - LEVELS.indexOf(a))[0];
      }
      else if (m === 'harvest') {
        // Harvest Night (src/yield/): your team of 1 to 7 against the Yield.
        opts.mode = 'harvest';
        opts.teamSize = this.settings.harvestSize || 5;
        opts.boss = this.settings.boss || 'reaper';
      } else { opts.mode = 'team'; opts.teamSize = parseInt(m.slice(4), 10) || 5; }
      // The map (Random is settled here, so the replay records the real one).
      // Holloway Crossing is the default and isn't written into the options.
      // Harvest Night passes its own choice as opts.harvestMap.
      const harvest = opts.mode === 'harvest';
      const hmap = SS.data.HARVEST_MAPS.includes(this.settings.harvestMap) ? this.settings.harvestMap : 'holloway';
      const mapId = opts.mode === 'ffa' ? 'quarry' : harvest ? hmap : this.pickMap(this.settings.map);
      if (opts.mode === 'team' && mapId !== 'holloway') opts.mapId = mapId;
      if (harvest) opts.harvestMap = hmap;
      // Mixed tiers (team battles and Harvest Night): once the mode and team size are known.
      // Random: any of the mixes on offer, all one tier included, settled here so the replay records it.
      let mix = this.settings.tierMix;
      if (mix === 'random') { const k = Math.floor(Math.random() * Math.max(1, opts.teamSize || 1)); mix = k === 0 ? 'same' : k; }
      if ((opts.mode === 'team' || harvest) && mix !== 'same' && +mix < opts.teamSize) opts.tierMix = +mix;
      // Weather and time of day (not Harvest Night): Random is settled here, so the
      // replay records what was played.
      if (!harvest) {
        opts.weather = SS.sim.settleWeather(this.settings.weather);
        opts.timeOfDay = SS.sim.settleTime(this.settings.timeOfDay);
      }
      opts.habits = this.habitsFor(mapId);
      return opts;
    }

    // Habit learning (Insane): the 20 map squares you fire from most, 100 px each.
    habitsFor(mapId) {
      const cells = (this.store.habits && this.store.habits[mapId]) || {};
      return Object.entries(cells)
        .map(([k, w]) => { const [i, j] = k.split(',').map(Number); return { x: (i + 0.5) * 100, y: (j + 0.5) * 100, w }; })
        .sort((a, b) => b.w - a.w)
        .slice(0, 20);
    }

    learnHabits(game) {
      if (!this.store.habits) this.store.habits = {};
      const cells = this.store.habits[game.map.id] || (this.store.habits[game.map.id] = {});
      for (const p of game.habitLog) {
        const k = `${Math.floor(p.x / 100)},${Math.floor(p.y / 100)}`;
        cells[k] = (cells[k] || 0) + 1;
      }
      // Keep it small: the 60 busiest squares.
      const keep = Object.entries(cells).sort((a, b) => b[1] - a[1]).slice(0, 60);
      this.store.habits[game.map.id] = Object.fromEntries(keep);
    }

    // ---- Results ----------------------------------------------------------------

    recordBattle(game) {
      const me = game.player, r = game.result;
      const outcome = r.winner === -1 ? 'draw' : r.winner === me.team ? 'win' : 'loss';
      const at = new Date().toISOString();
      this.learnHabits(game);
      const s = this.store.stats;
      s.battles++;
      if (outcome === 'win') s.wins++;
      else if (outcome === 'loss') s.losses++;
      else s.draws++;
      // Badges are judged against the career before this battle (Top Form, "New").
      const career = this.store.career || (this.store.career = SS.awards.newCareer());
      this.lastBadges = SS.awards.forBattle(game, me, career);
      this.store.log.push({
        at, tank: me.def.name, outcome, reason: r.reason,
        secs: Math.round(r.time), survived: me.alive, dmg: me.stats.dmg, blocked: Math.round(me.stats.blocked),
        kills: me.stats.kills, shots: me.stats.shots, hits: me.stats.hits, pens: me.stats.pens, spots: me.stats.spots,
        badges: this.lastBadges.map((b) => (b.levels > 1 ? b.id + b.level : b.id)),
        bounced: me.stats.ricochetsTaken, blockedHits: me.stats.nonPensTaken,
        difficulty: game.difficulty[1], ally: game.mode === 'team' && game.teamSize > 1 ? game.difficulty[0] : null, ramDmg: me.stats.ramDmg,
        mode: game.mode === 'ffa' ? `ffa${game.ffaSize}` : `${game.teamSize}v${game.teamSize}${game.composition !== 'balanced' ? ' ' + game.composition : ''}`,
        place: game.mode === 'ffa' ? r.ranking.indexOf(me) + 1 : null,
        map: game.map.id,
        ...(game.weatherId ? { weather: game.weatherId } : {}),
        ...(game.timeOfDay ? { tod: game.timeOfDay } : {}),
      });
      if (this.store.log.length > 60) this.store.log.splice(0, this.store.log.length - 60);
      this.lastEarned = game.earnings(me);
      this.store.credits = (this.store.credits || 0) + this.lastEarned.total;
      this.store.log[this.store.log.length - 1].credits = this.lastEarned.total;
      SS.awards.addToCareer(career, game, me, this.lastBadges, at);
      saveStore(this.store);
      return outcome;
    }

    // After a battle: records it, pays credits and stores the replay. With `view`
    // ({ replay }), it only shows saved results (from the replay list).
    showResults(game, replay = null, view = null) {
      this.viewing = view;
      $('btn-again').classList.toggle('hidden', !!view);
      $('btn-res-back').classList.toggle('hidden', !view);
      if (SS.daily) SS.daily.results(game, this, view, replay);   // a Daily Challenge battle's score, or none (src/daily.js)
      if (!game.player) { this.showSpectatorResults(game, view); return; }
      const me = game.player, r = game.result, st = me.stats;
      const outcome = view ? (r.winner === -1 ? 'draw' : r.winner === me.team ? 'win' : 'loss') : this.recordBattle(game);
      if (view) this.lastEarned = game.earnings(me);
      const ffa = game.mode === 'ffa';
      const place = ffa ? r.ranking.indexOf(me) + 1 : 0;
      const title = ffa ? (place === 1 ? 'VICTORY' : `#${place} OF ${game.ffaSize}`) : { win: 'VICTORY', loss: 'DEFEAT', draw: 'DRAW' }[outcome];
      const reason = ffa
        ? (r.reason === 'last' ? (place === 1 ? 'Last tank standing.' : `${r.ranking[0] === me ? 'You' : r.ranking[0].name} was the last tank standing.`)
          : 'Time ran out: placed by kills, then damage.')
        : {
          destroyed: r.winner === -1 ? 'Both teams destroyed.' : r.winner === me.team ? 'Every enemy tank destroyed.' : 'Your team was destroyed.',
          captured: r.winner === me.team ? 'Your team captured the enemy base.' : 'The enemy captured your base.',
          time: 'Time ran out.',
        }[r.reason];
      const mins = Math.floor(r.time / 60), secs = Math.round(r.time % 60);
      $('res-title').textContent = title;
      $('res-title').className = 'res-title res-' + outcome;
      const lab = (k) => (SS.DIFFICULTY[game.difficulty[k]] || { label: '' }).label;
      const levels = !ffa && game.teamSize > 1 ? `${lab(0)} teammates, ${lab(1)} enemies.` : `${lab(1)} bots.`;
      const sky = skyLine(game);
      $('res-reason').textContent = `${reason} Battle lasted ${mins}:${String(secs).padStart(2, '0')}. ${levels}${sky ? ` Weather: ${sky}.` : ''}`;
      const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
      $('res-tiles').innerHTML = [
        tile(st.dmg, 'Damage dealt'),
        tile(Math.round(st.blocked), 'Damage blocked by armour'),
        tile(st.kills, st.kills === 1 ? 'Kill' : 'Kills'),
        tile(`${st.hits}/${st.shots}`, 'Hits / shots'),
        tile(st.pens, 'Penetrations'),
        tile(st.spots, st.spots === 1 ? 'Enemy spotted' : 'Enemies spotted'),
        tile(st.spotDmg, 'Damage to enemies you spotted'),
        tile(st.ricochetsTaken + st.nonPensTaken, 'Enemy shells stopped'),
        ...(st.ramDmg ? [tile(st.ramDmg, 'Ramming damage dealt')] : []),
        ...(st.healed ? [tile(st.healed, 'Hit points regained')] : []),
      ].join('');
      $('res-credits-note').textContent = view ? `Earned ${this.lastEarned.total.toLocaleString()} credits`
        : `+${this.lastEarned.total.toLocaleString()} credits (you have ${this.store.credits.toLocaleString()})`;
      const mine = view ? SS.awards.forBattle(game, me, null) : this.lastBadges || [];
      $('res-badges').innerHTML = '<h3 class="bd-h">Badges earned</h3>' + (mine.length
        ? `<div class="bd-list">${this.badgeList(mine)}</div>`
        : '<p class="bd-none">None this battle. Career, in the garage, lists every badge and what earns it.</p>');
      // Every tank's badges, for the detail panel (bots have no career, so no Top Form).
      this.resultBadges = new Map(game.tanks.map((t) => [t, t === me ? mine : SS.awards.forBattle(game, t, null)]));
      const row = (t) => `<tr data-id="${esc(t.id)}" class="${t === me ? 'me' : ''} ${t.alive ? '' : 'dead'}">
        <td>${esc(t === me ? 'You' : t.name)}</td><td>${esc(t.def.name)}</td>
        <td>${esc(t.stats.dmg)}</td><td>${esc(t.stats.kills)}</td><td>${esc(t.stats.spots)}</td><td>${t.alive ? 'Alive' : 'Destroyed'}</td></tr>`;
      const head = '<tr><td></td><td></td><td>Dmg</td><td>Kills</td><td>Spots</td><td></td></tr>';
      const table = (team) => game.tanks.filter((t) => t.team === team).sort((a, b) => b.stats.dmg - a.stats.dmg).map(row).join('');
      if (ffa) {
        $('res-allies-h').textContent = 'Standings';
        $('res-allies').innerHTML = head + r.ranking.map((t, i) => `<tr data-id="${esc(t.id)}" class="${t === me ? 'me' : ''} ${t.alive ? '' : 'dead'}">
          <td>${i + 1}. ${esc(t === me ? 'You' : t.name)}</td><td>${esc(t.def.name)}</td>
          <td>${esc(t.stats.dmg)}</td><td>${esc(t.stats.kills)}</td><td>${esc(t.stats.spots)}</td><td>${t.alive ? 'Alive' : 'Destroyed'}</td></tr>`).join('');
        $('res-enemies-wrap').classList.add('hidden');
        $('res-teams').classList.add('single');
      } else {
        $('res-allies-h').textContent = 'Your team';
        $('res-enemies-wrap').classList.remove('hidden');
        $('res-teams').classList.remove('single');
        $('res-allies').innerHTML = head + table(me.team);
        $('res-enemies').innerHTML = head + table(1 - me.team);
      }
      this.resultGame = game;
      this.showTankStats(me);
      this.lastReplay = view ? view.replay : replay;
      if (replay && !view) {
        const label = ffa ? (place === 1 ? 'Won' : `#${place} of ${game.ffaSize}`) : { win: 'Victory', loss: 'Defeat', draw: 'Draw' }[outcome];
        replay.meta = {
          title: SS.replay.describe(replay), outcome: label,
          you: { tank: me.def.name, survived: me.alive, kills: st.kills, dmg: st.dmg },
          results: snapshotOf(game),
        };
        const id = this.storeReplay(replay);
        $('res-replay-note').textContent = id ? '' : "This replay couldn't be stored: browser storage is full or blocked. Watch it now and use Save file in the player to keep it.";
        $('res-replay-note').classList.toggle('hidden', !!id);
      } else {
        $('res-replay-note').classList.add('hidden');
      }
      $('btn-watch').classList.toggle('hidden', !this.lastReplay);
      // A variant's own results: title, reason, tiles, bests (src/modes/).
      const VMR = game.variant && SS.modes[game.variant];
      if (VMR && VMR.results) VMR.results(game, this, view);
      this.refreshGarage();
      this.show('results');
    }

    // ---- Team lists (in battle and in replays) ----------------------------------------
    // Every tank on both teams by name. Your team's health always shows; an enemy's
    // only while your team can see it (otherwise the last health you saw), the same
    // rule as the fog. In the replay player, clicking a name follows that tank.

    bindRoster() {
      this.rosterOpen = this.settings.rosterOpen;     // null until you choose: open on desktop, closed on touch
      this.rosterRows = '';
      $('roster-toggle').addEventListener('click', (e) => { this.toggleRoster(); e.currentTarget.blur(); });
      $('roster-body').addEventListener('click', (e) => {
        const row = e.target.closest('.ro-row[data-id]');
        if (row && this.rosterPick) this.rosterPick(+row.dataset.id);
      });
      window.addEventListener('keydown', (e) => {
        if (e.code !== 'KeyT' || e.repeat || $('roster').classList.contains('hidden')) return;
        const tag = e.target && e.target.tagName;
        if (tag === 'SELECT' || (tag === 'INPUT' && e.target.type === 'text')) return;
        this.toggleRoster();
      });
    }

    toggleRoster() {
      this.rosterOpen = !$('roster').classList.contains('closed') ? false : true;
      this.settings.rosterOpen = this.rosterOpen;
      saveStore(this.store);
      $('roster').classList.toggle('closed', !this.rosterOpen);
    }

    showRoster(on, touch = false) {
      const el = $('roster');
      el.classList.toggle('hidden', !on);
      if (!on) return;
      this.rosterGame = null;
      this.rosterRows = '';
      const open = this.rosterOpen === null || this.rosterOpen === undefined ? !touch : this.rosterOpen;
      el.classList.toggle('closed', !open);
    }

    refreshRoster(game, renderer) {
      const el = $('roster');
      if (el.classList.contains('hidden') || !game) return;
      if (this.rosterGame !== game) { this.rosterGame = game; this.lastSeenHp = new Map(); }
      const W = renderer.watch, me = game.player;
      el.classList.toggle('watch', !!W);
      el.classList.toggle('touch', !W && renderer.touch);
      // In a replay (and on touch screens) the tank panel sits top left, above this list,
      // and low gravity's jump row or Mayhem's ability rows make it taller: keep clear of it.
      const below = renderer.panelBottom ? `${Math.ceil(renderer.panelBottom + 8)}px` : '0px';
      if (this.rosterBelow !== below) { this.rosterBelow = below; el.style.setProperty('--below-panel', below); }
      const ffa = game.mode === 'ffa';
      const own = me ? me.team : 0;
      const sees = (t) => (W ? renderer.visible(t) : t.team === own || game.isSpotted(t, own));
      const followed = W ? W.follow : null;
      const row = (t) => {
        const ally = !ffa && t.team === own;
        let hp = null, seen = true;
        if (sees(t)) { hp = t.hp; this.lastSeenHp.set(t, t.hp); }
        else { seen = false; hp = this.lastSeenHp.has(t) ? this.lastSeenHp.get(t) : null; }
        const cls = { light: 'L', medium: 'M', heavy: 'H', td: 'TD' }[t.def.cls];
        const name = t === me ? 'You' : t.name;
        const bar = !t.alive ? '<span class="ro-state">destroyed</span>'
          : hp === null ? '<span class="ro-state">not seen</span>'
          : `<span class="ro-hp ${ally ? '' : 'enemy'} ${seen ? '' : 'unseen'}" title="${seen ? '' : 'Last seen: '}${hp} / ${t.def.hp}"><i style="width:${Math.round((hp / t.def.hp) * 100)}%"></i></span>`;
        const classes = ['ro-row', t.alive ? '' : 'dead', t === me ? 'me' : '', W ? 'pick' : '', t === followed ? 'followed' : ''].join(' ');
        // Mayhem: each model's abilities are public, so the list shows them for everyone.
        const abs = t.ab ? ` · ${SS.data.ABILITIES[t.ab.active].name}, ${SS.data.ABILITIES[t.ab.passive].name}` : '';
        const tier = t.def.tier || 1;
        return `<div class="${classes}" data-id="${t.id}"><span class="ro-cls cls-${t.def.cls}">${cls}</span>` +
          `<span class="ro-tier t${tier}" title="${SS.data.TIER_LABEL[tier]}">${tier === 2 ? 'II' : 'I'}</span>` +
          `<span class="ro-name">${esc(name)}<small>${esc(t.def.name + abs)}</small></span>${bar}</div>`;
      };
      const alive = (list) => list.filter((t) => t.alive).length;
      let html, label;
      if (ffa) {
        const list = game.tanks.slice().sort((a, b) => (b === me) - (a === me) || b.alive - a.alive);
        html = `<div class="ro-head enemy"><span>Tanks</span><span>${alive(list)} left</span></div>` + list.map(row).join('');
        label = `${alive(list)} left`;
      } else {
        const team = (k) => game.tanks.filter((t) => t.team === k).sort((a, b) => (b === me) - (a === me) || a.slot - b.slot);
        const name = (k) => renderer.teamName(k) || (k === own ? 'Your team' : 'Enemy');
        const a = team(own), b = team(1 - own);
        html = `<div class="ro-head ally"><span>${esc(name(own))}</span><span>${alive(a)}/${a.length}</span></div>${a.map(row).join('')}` +
          `<div class="ro-head enemy"><span>${esc(name(1 - own))}</span><span>${alive(b)}/${b.length}</span></div>${b.map(row).join('')}`;
        label = `${alive(a)} v ${alive(b)}`;
      }
      const open = !el.classList.contains('closed');
      const toggle = `Teams ${open ? '▾' : '▸'} ${label}`;
      if ($('roster-toggle').textContent !== toggle) $('roster-toggle').textContent = toggle;
      if (html !== this.rosterRows) { this.rosterRows = html; $('roster-body').innerHTML = html; }
    }

    // Results of a bot battle (no player): who won, both teams, any tank's stats.
    showSpectatorResults(game, view) {
      const r = game.result, ffa = game.mode === 'ffa';
      const top = game.tanks.slice().sort((a, b) => b.stats.dmg - a.stats.dmg)[0];
      const winner = ffa ? r.ranking && r.ranking[0] : null;
      $('res-title').textContent = r.winner === -1 ? 'DRAW' : ffa ? `${winner.name.toUpperCase()} WINS` : `${r.winner === 0 ? 'BLUE' : 'RED'} WINS`;
      $('res-title').className = 'res-title ' + (r.winner === -1 ? 'res-draw' : 'res-win');
      const how = { destroyed: 'by destroying every enemy', captured: 'by capturing the base', time: 'on time', last: 'as the last tank standing' }[r.reason] || '';
      const mins = Math.floor(r.time / 60), secs = Math.round(r.time % 60);
      const sky = skyLine(game);
      $('res-reason').textContent = `${r.winner === -1 ? 'Time ran out.' : `Won ${how}.`} Battle lasted ${mins}:${String(secs).padStart(2, '0')}.${sky ? ` Weather: ${sky}.` : ''}`;
      $('res-tiles').innerHTML = '';
      $('res-credits-note').textContent = '';
      const row = (t, i) => `<tr data-id="${esc(t.id)}" class="${t.alive ? '' : 'dead'}">
        <td>${i !== undefined ? `${i + 1}. ` : ''}${esc(t.name)}</td><td>${esc(t.def.name)}</td>
        <td>${esc(t.stats.dmg)}</td><td>${esc(t.stats.kills)}</td><td>${esc(t.stats.spots)}</td><td>${t.alive ? 'Alive' : 'Destroyed'}</td></tr>`;
      const head = '<tr><td></td><td></td><td>Dmg</td><td>Kills</td><td>Spots</td><td></td></tr>';
      const table = (team) => game.tanks.filter((t) => t.team === team).sort((a, b) => b.stats.dmg - a.stats.dmg).map((t) => row(t)).join('');
      $('res-teams').classList.toggle('single', ffa);
      $('res-enemies-wrap').classList.toggle('hidden', ffa);
      if (ffa) {
        $('res-allies-h').textContent = 'Standings';
        $('res-allies').innerHTML = head + r.ranking.map((t, i) => row(t, i)).join('');
      } else {
        $('res-allies-h').textContent = 'Blue';
        $('res-allies').innerHTML = head + table(0);
        $('res-enemies').innerHTML = head + table(1);
      }
      this.resultGame = game;
      this.showTankStats(top);
      this.lastReplay = view ? view.replay : null;
      $('res-replay-note').classList.add('hidden');
      $('btn-watch').classList.toggle('hidden', !this.lastReplay);
      this.show('results');
    }

    // The end-of-battle results of a saved replay, without watching it. Battles you
    // played keep a snapshot; bot battles and older replays are played through
    // quickly (well under a second) to get them.
    showSavedResults(rep) {
      let snap = rep.meta && rep.meta.results;
      if (!snap) {
        const scan = new SS.replay.Scan(rep);
        scan.run();
        snap = snapshotOf(scan.game);
      }
      this.showResults(gameFromSnapshot(snap), null, { replay: rep });
    }

    // Any tank's battle in full, with what it earned (bots too).
    showTankStats(t) {
      const g = this.resultGame;
      if (!g || !t) return;
      const s = t.stats, e = g.earnings(t);
      const badges = (this.resultBadges && this.resultBadges.get(t)) || SS.awards.forBattle(g, t, null);
      for (const tr of document.querySelectorAll('#res-teams tr[data-id]')) tr.classList.toggle('sel', +tr.dataset.id === t.id);
      const who = t === g.player ? 'You' : t.name;
      const stat = (label, v) => `<div><span>${esc(label)}</span><b>${esc(v)}</b></div>`;
      const acc = s.shots ? `${s.hits}/${s.shots} (${Math.round((s.hits / s.shots) * 100)}%)` : '0/0';
      $('res-detail').innerHTML = `<h3>${esc(who)} <small>${esc(t.def.name)} · ${esc(SS.data.CLASS_LABEL[t.def.cls])}${t.def.tier > 1 ? ' · tier II' : ''} · ${t.alive ? 'survived' : 'destroyed' + (t.killer ? ' by ' + (t.killer === g.player ? 'you' : t.killer.name) : t.cause === 'storm' ? ' by a hurricane' : '')}</small></h3>
        <div class="rd-grid">
          ${stat('Damage dealt', s.dmg)}${stat('Kills', s.kills)}
          ${stat('Hits / shots', acc)}${stat('Penetrations', s.pens)}
          ${stat('Enemies spotted', s.spots)}${stat('Damage to enemies it spotted', s.spotDmg)}
          ${stat('Damage blocked by armour', Math.round(s.blocked))}${stat('Damage taken', s.dmgTaken)}
          ${stat('Ricochets caused', s.ricochetsDealt)}${stat('Non-penetrations caused', s.nonPensDealt)}
          ${stat('Ramming damage dealt', s.ramDmg)}${stat('Base capture points', Math.round(s.capture))}
          ${stat('Capture points reset', Math.round(s.defence))}${stat('Hit points left', `${t.hp} / ${t.def.hp}`)}
        </div>
        <div class="rd-badges">${badges.length ? this.badgeList(badges, true) : '<p class="bd-none">No badges this battle.</p>'}</div>
        <div class="rd-credits">${e.items.map((x) => stat(x.label, x.value.toLocaleString())).join('')}
          <div class="total"><span>${t === g.player ? 'Credits earned' : 'Credits it would earn'}</span><b>${e.total.toLocaleString()}</b></div></div>`;
    }

    // Badges from SS.awards.forBattle as medal, name, level and reason.
    badgeList(list, small = false) {
      return list.map((b) => {
        const def = SS.awards.BADGE[b.id];
        if (!def) return '';
        const lv = b.levelName ? ` <i class="lv${b.level}">${esc(b.levelName)}</i>` : '';
        return `<div class="bd${small ? ' small' : ''}" title="${esc(def.what)}">${medalSvg(def, b.level, small ? 28 : 36)}` +
          `<div><b>${esc(b.name)}${lv}${b.first ? ' <em>New</em>' : ''}</b><span>${esc(b.reason)}</span></div></div>`;
      }).join('');
    }

    // ---- Career ---------------------------------------------------------------------
    // Every badge (greyed until earned), records, averages, and per-tank and
    // per-mode tables, from store.career (SS.awards.summary does the sums).

    showCareer() {
      const S = SS.awards.summary(this.store.career || SS.awards.newCareer());
      const n0 = (v) => (v == null ? '–' : Math.round(v).toLocaleString());
      const n2 = (v) => (v == null ? '–' : v.toFixed(2));
      const pc = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
      const day = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
      const OUT = { win: 'victory', loss: 'defeat', draw: 'draw' };
      $('cr-summary').textContent = S.battles
        ? `${S.battles.toLocaleString()} battle${S.battles === 1 ? '' : 's'} · ${S.wins} won · ${S.losses} lost · ${S.draws} drawn${S.since ? ` · since ${day(S.since)}` : ''}`
        : 'No battles yet: your career starts with your first battle.';

      const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
      const A = S.avg;
      $('cr-avg').innerHTML = [
        tile(n0(A.dmg), 'Damage a battle'), tile(n2(A.kills), 'Kills a battle'), tile(n2(A.spots), 'Enemies spotted a battle'),
        tile(pc(A.hitRate), 'Hit rate (cannons)'), tile(pc(A.survival), 'Survived'), tile(pc(S.winRate), 'Won'),
        tile(n0(A.credits), 'Credits a battle'), tile(n0(A.blocked), 'Blocked a battle'),
      ].join('');

      // Free-for-all records show the placing rather than "defeat" for second place.
      const where = (r) => [r.tankName, r.modeLabel, day(r.at), r.place > 1 ? `#${r.place}` : OUT[r.outcome]].filter(Boolean).map(esc).join(' · ');
      const rec = (label, r, extra = '') => `<div class="cr-rec"><span>${esc(label)}</span><b>${r ? n0(r.v) : '–'}</b><small>${r ? where(r) + extra : 'Not yet'}</small></div>`;
      const R = S.records, B = R.score;
      $('cr-records').innerHTML = rec('Most damage', R.dmg) + rec('Most kills', R.kills) + rec('Most enemies spotted', R.spots) +
        rec('Most credits', R.credits) +
        rec('Best battle (battle score)', B, B ? esc(`: ${n0(B.dmg)} damage, ${B.kills} kill${B.kills === 1 ? '' : 's'}, ${B.spots} spotted, ${n0(B.credits)} credits`) : '');

      $('cr-badge-count').textContent = S.badgeTotal ? `${S.badgeTotal} earned, ${S.badgeKinds} of ${S.badges.length} kinds` : `none yet, ${S.badges.length} to earn`;
      $('cr-badges').innerHTML = SS.awards.GROUPS.map((gr) => {
        const items = S.badges.filter((x) => x.badge.group === gr.id).map(({ badge: b, counts, total }) => {
          const top = counts.reduce((l, c, i) => (c ? i + 1 : l), 0) || 1;
          const cnt = b.levels > 1
            ? counts.map((c, i) => `<span class="lv${i + 1}">${SS.awards.LEVEL_NAMES[i + 1]} ${c}</span>`).join(' · ')
            : total ? `Earned ${total} time${total === 1 ? '' : 's'}` : 'Not yet';
          return `<div class="cb${total ? '' : ' never'}">${medalSvg(b, top, 40)}<div><b>${esc(b.name)}</b><small>${esc(b.what)}</small><span class="cnt">${cnt}</span></div></div>`;
        }).join('');
        return `<div class="cr-group">${esc(gr.label)}</div><div class="cr-badges">${items}</div>`;
      }).join('');

      $('cr-tanks').innerHTML = S.tanks.length
        ? '<tr><th>Tank</th><th>Battles</th><th>Won</th><th>Avg damage</th><th>Best damage</th></tr>' + S.tanks.map((t) =>
          `<tr><td><span class="cls-${esc(t.cls)}">${esc(t.name)}</span></td><td>${t.b}</td><td>${pc(t.winRate)}</td><td>${n0(t.avgDmg)}</td><td>${n0(t.best)}</td></tr>`).join('')
        : '<tr><td>No battles yet.</td></tr>';
      $('cr-modes').innerHTML = S.modes.length
        ? '<tr><th>Mode</th><th>Battles</th><th>Won</th><th>Avg damage</th><th>Avg kills</th></tr>' + S.modes.map((m) =>
          `<tr><td>${esc(m.label)}</td><td>${m.b}</td><td>${pc(m.winRate)}</td><td>${n0(m.avgDmg)}</td><td>${n2(m.avgKills)}</td></tr>`).join('')
        : '<tr><td>No battles yet.</td></tr>';

      // Saves from before the career: say what the numbers cover.
      const notes = [];
      if (S.seeded) {
        notes.push(`Your career was started from the ${S.seeded} battle${S.seeded === 1 ? '' : 's'} in your saved log` +
          (S.missed ? `; ${S.missed} older battle${S.missed === 1 ? '' : 's'} count only towards won, lost and drawn` : '') +
          '. Badges and Top Form were not recorded before then, so they start from zero.');
      }
      if (S.spotBattles < S.detailed) notes.push(`Spotting covers the ${S.spotBattles} battle${S.spotBattles === 1 ? '' : 's'} that recorded it, and credits the ${S.creditBattles}.`);
      notes.push(`${SS.awards.scoreText()} Top Form and the best battle use it.`);
      $('cr-foot').innerHTML = notes.map((x) => `<p>${esc(x)}</p>`).join('');
      this.show('career');
    }

    // ---- Replays --------------------------------------------------------------------

    replayList() {
      const l = readJSON(RKEY, []);
      return Array.isArray(l) ? l.filter((r) => r && r.id) : [];
    }

    saveReplayList(list) {
      writeRaw(RKEY, JSON.stringify(list));
    }

    // Stores a replay, dropping the oldest unkept ones to make room. Returns its id, or null.
    storeReplay(rep, kept = false) {
      const id = Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
      const json = JSON.stringify(rep);
      let list = this.replayList();
      for (;;) {
        if (writeRaw(RPRE + id, json)) break;
        const victim = list.filter((r) => !r.kept).sort(newest).pop();
        if (!victim) return null;
        removeKey(RPRE + victim.id);
        list = list.filter((r) => r !== victim);
        this.saveReplayList(list);
      }
      list.push({
        id, created: rep.created || new Date().toISOString(), kind: rep.kind, kept,
        title: (rep.meta && rep.meta.title) || SS.replay.describe(rep),
        outcome: (rep.meta && rep.meta.outcome) || '',
        secs: rep.result ? Math.round(rep.result.time) : null,
        kb: Math.max(1, Math.round(json.length / 1024)),
        you: (rep.meta && rep.meta.you) || null,
      });
      for (const r of list.filter((x) => !x.kept).sort(newest).slice(KEEP_RECENT)) {
        removeKey(RPRE + r.id);
        list = list.filter((x) => x !== r);
      }
      this.saveReplayList(list);
      return id;
    }

    loadReplay(id) {
      return readJSON(RPRE + id, null);
    }

    showReplays() {
      const list = this.replayList().sort(newest);
      const when = (iso) => {
        const d = new Date(iso);
        return isNaN(d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      };
      const len = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
      $('rp-list').innerHTML = list.length
        ? list.map((r) => `<div class="rp-row" data-id="${esc(r.id)}">
            <div class="rp-main"><b>${esc(r.title)}</b><span>${esc([when(r.created), r.outcome,
              r.you ? `${r.you.survived ? 'survived' : 'destroyed'} · ${+r.you.kills || 0} kill${+r.you.kills === 1 ? '' : 's'} · ${(+r.you.dmg || 0).toLocaleString()} damage` : '',
              len(r.secs), r.kb + ' KB'].filter(Boolean).join(' · '))}</span></div>
            <div class="rp-btns">
              <button class="btn primary" data-act="watch">Watch</button>
              <button class="btn" data-act="results">Results</button>
              <button class="btn${r.kept ? ' on' : ''}" data-act="keep" title="Kept replays are never replaced by new ones">${r.kept ? 'Kept' : 'Keep'}</button>
              <button class="btn" data-act="save">Save file</button>
              <button class="btn" data-act="del">Delete</button>
            </div></div>`).join('')
        : '<p class="rp-empty">No replays yet. Every battle you play is saved here automatically.</p>';
      const kb = list.reduce((a, r) => a + (r.kb || 0), 0);
      $('rp-usage').textContent = list.length ? `${list.length} replay${list.length === 1 ? '' : 's'}, ${kb} KB of browser storage.` : '';
      $('rp-msg').textContent = '';
      this.refreshSimForm();
      this.show('replays');
    }

    onReplayButton(e) {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const id = b.closest('.rp-row').dataset.id, act = b.dataset.act;
      if (act === 'watch' || act === 'save' || act === 'results') {
        const r = this.loadReplay(id);
        if (!r) { $('rp-msg').textContent = 'That replay is missing from browser storage.'; return; }
        if (act === 'watch') this.hooks.watchReplay(r, 'replays');
        else if (act === 'results') this.showSavedResults(r);
        else this.downloadReplay(r);
      } else if (act === 'keep') {
        const list = this.replayList();
        const r = list.find((x) => x.id === id);
        if (r) r.kept = !r.kept;
        this.saveReplayList(list);
        this.showReplays();
      } else if (act === 'del') {
        if (!window.confirm('Delete this replay? This cannot be undone (unless you saved it as a file).')) return;
        removeKey(RPRE + id);
        this.saveReplayList(this.replayList().filter((x) => x.id !== id));
        this.showReplays();
      }
    }

    async openReplayFile(e) {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > MAX_FILE) { $('rp-msg').textContent = "That file is too big to be a replay."; return; }
      let rep;
      try { rep = JSON.parse(await f.text()); } catch (err) { $('rp-msg').textContent = "That file isn't a replay."; return; }
      const bad = SS.replay.problem(rep);
      if (bad) { $('rp-msg').textContent = bad; return; }
      // A file from elsewhere: keep only what we can check (SS.replay.cleanMeta).
      rep.meta = SS.replay.cleanMeta(rep.meta);
      if (typeof rep.created !== 'string') delete rep.created;
      if (rep.result && !(typeof rep.result === 'object' && Number.isFinite(rep.result.time))) rep.result = null;
      this.storeReplay(rep, true);
      this.hooks.watchReplay(rep, 'replays');
    }

    refreshSimForm() {
      const ffa = $('rp-mode').value.startsWith('ffa');
      $('rp-comp-wrap').classList.toggle('hidden', ffa);
      $('rp-map-wrap').classList.toggle('hidden', ffa);
      $('rp-l1-wrap').classList.toggle('hidden', ffa);
      $('rp-l0-label').textContent = ffa ? 'Bots' : 'Blue bots';
    }

    watchSim() {
      const m = $('rp-mode').value, seed = $('rp-seed').value.trim();
      if (seed !== '' && !/^\d{1,9}$/.test(seed)) { $('rp-msg').textContent = 'The seed is a whole number of up to 9 digits. Leave it blank for a random battle.'; return; }
      const tv = $('rp-tier').value;
      const o = { seed, tier: tv === '2' ? 2 : 1, tierMix: tv.startsWith('mix') ? +tv.slice(3) : 0, rules: $('rp-rules').value, jumpTime: this.settings.jumpTime };
      if (m.startsWith('ffa')) { o.mode = 'ffa'; o.ffaSize = +m.slice(3); o.level = $('rp-l0').value; }
      else { o.mode = 'team'; o.teamSize = +m.slice(4); o.composition = $('rp-comp').value; o.teams = [$('rp-l0').value, $('rp-l1').value]; o.map = this.pickMap($('rp-map').value); }
      o.weather = SS.sim.settleWeather($('rp-weather').value);
      o.timeOfDay = SS.sim.settleTime($('rp-time').value);
      const rep = SS.replay.simReplay(o);
      rep.sim = SS.VERSION ? SS.VERSION.sim : null;
      $('rp-seed').value = String(rep.opts.seed);
      this.hooks.watchReplay(rep, 'replays');
    }

    // Saves a replay as a .json file the player can open again (or send to someone).
    downloadReplay(rep) {
      const d = (rep.created || new Date().toISOString()).slice(0, 16).replace(/[T:]/g, '-');
      const who = rep.kind === 'player' ? rep.opts.playerTankId || 'tank' : `bots-seed${rep.opts.seed}`;
      const url = URL.createObjectURL(new Blob([JSON.stringify(rep)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `sidescrape-replay-${d}-${who}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    copyStats() {
      const s = this.store.stats;
      const lines = [`Sidescrape prototype: ${s.battles} battles, ${s.wins} won, ${s.losses} lost, ${s.draws} drawn`];
      for (const b of this.store.log) {
        lines.push(`${b.at.slice(0, 16).replace('T', ' ')}  ${b.mode || '5v5'}${b.map && b.map !== 'holloway' && b.map !== 'quarry' ? ' ' + b.map : ''}${b.weather ? ` ${b.weather}/${b.tod || 'day'}` : ''}  ${b.tank}${b.ally ? b.ally + '/' : ''}${b.difficulty || 'normal'}  ${b.place ? '#' + b.place : b.outcome} (${b.reason}, ${b.secs}s)  dmg ${b.dmg}  blocked ${Math.round(b.blocked || 0)}  kills ${b.kills}  hits ${b.hits}/${b.shots}  ${b.survived ? 'survived' : 'destroyed'}${b.badges && b.badges.length ? '  badges ' + b.badges.join(',') : ''}`);
      }
      const text = lines.join('\n');
      const done = () => { $('btn-copy').textContent = 'Copied'; setTimeout(() => { $('btn-copy').textContent = 'Copy my stats'; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy your stats:', text));
      else window.prompt('Copy your stats:', text);
    }
  }

  SS.UI = UI;
  SS.saveSettings = (ui) => saveStore(ui.store);
  SS.ffaLevels = ffaLevels;
  SS.GAME_SPEEDS = GAME_SPEEDS;
  SS.gameSpeedOf = gameSpeedOf;
})();
