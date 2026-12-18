// The raw clips (tools/footage/README.md): REC.run(SHOTS.all) records them all into
// media/footage/, each with a .json note beside it (what it shows, its highlight moments by
// clip time, and whether the battle ended exactly as it was found).
(function () {
  'use strict';
  const B = 'media/replays/bots/', M = 'media/replays/';
  const S = (globalThis.SHOTS = {});
  const Z = 1.3;   // follow shots: a little closer than the game's own camera, for video

  // A lower-third label, for clips that show a setting or a before-and-after.
  S.caption = function (ctx, title, sub) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.textAlign = 'left';            // (the game leaves its own alignment set)
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 1;
    ctx.font = '700 54px system-ui, Segoe UI, sans-serif';
    const w = Math.max(ctx.measureText(title).width, sub ? (ctx.font = '400 30px system-ui, Segoe UI, sans-serif', ctx.measureText(sub).width) : 0) + 64;
    ctx.fillStyle = 'rgba(12,14,12,0.78)';
    ctx.fillRect(60, 1080 - 190, w, sub ? 140 : 96);
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(60, 1080 - 190, 8, sub ? 140 : 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 54px system-ui, Segoe UI, sans-serif';
    ctx.fillText(title, 92, 1080 - 124);
    if (sub) { ctx.fillStyle = '#c9d1c9'; ctx.font = '400 30px system-ui, Segoe UI, sans-serif'; ctx.fillText(sub, 94, 1080 - 76); }
    ctx.restore();
  };

  // ---- The 18 highlight battles (the "highlights" doc), whole, at 1x ----------------------
  S.highlights = [
    { name: 'comeback-1-vane', src: B + 'comeback-1-vane-seed300929.json', follow: 'Vane', zoom: Z },
    { name: 'comeback-2-rusk', src: B + 'comeback-2-rusk-seed301747.json', follow: 'Rusk', zoom: Z },
    { name: 'comeback-3-pike', src: B + 'comeback-3-pike-seed301681.json', follow: 'Pike', zoom: Z },
    { name: 'ace-1-thorne', src: B + 'ace-1-thorne-seed300440.json', follow: 'Thorne', zoom: Z },
    { name: 'ace-2-vane', src: B + 'ace-2-vane-seed301254.json', follow: 'Vane', zoom: Z },
    { name: 'ace-3-nox', src: B + 'ace-3-nox-seed300016.json', follow: 'Nox', zoom: Z },
    // The wipes from above with the fog off, so the whole push shows.
    { name: 'wipe-1-insane', src: B + 'wipe-1-insane-seed301073.json', overview: true },
    { name: 'wipe-2-insane', src: B + 'wipe-2-insane-seed301696.json', overview: true },
    { name: 'wipe-3-impossible', src: B + 'wipe-3-impossible-seed301895.json', overview: true },
    // Upsets: the winning team's last tank standing.
    { name: 'upset-1-easy', src: B + 'upset-1-easy-seed300074.json', follow: 'winner', zoom: Z },
    { name: 'upset-2-easy', src: B + 'upset-2-easy-seed300095.json', follow: 'winner', zoom: Z },
    { name: 'upset-3-easy', src: B + 'upset-3-easy-seed300827.json', follow: 'winner', zoom: Z },
    { name: 'star-1-ashby', src: B + 'star-1-ashby-seed300565.json', follow: 'Ashby', zoom: Z },
    { name: 'star-2-rusk', src: B + 'star-2-rusk-seed301946.json', follow: 'Rusk', zoom: Z },
    { name: 'star-3-badger', src: B + 'star-3-badger-seed300573.json', follow: 'Badger', zoom: Z },
    // Poor play: the start, until 4 s after the tank is destroyed.
    { name: 'poor-1-sable', src: B + 'poor-1-sable-seed300471.json', follow: 'Sable', zoom: Z, afterDeath: 'stop', afterTail: 4 },
    { name: 'poor-2-ivo', src: B + 'poor-2-ivo-seed300162.json', follow: 'Ivo', zoom: Z, afterDeath: 'stop', afterTail: 4 },
    { name: 'poor-3-pike', src: B + 'poor-3-pike-seed301921.json', follow: 'Pike', zoom: Z, afterDeath: 'stop', afterTail: 4 },
  ];

  // ---- Your two clips (the video doc's optional extras) ---------------------------------
  S.yours = [
    // Two Pyres: follow the enemy Pyre Lark; once it's destroyed, your Bulwark to the end.
    { name: 'extra-two-pyres', src: M + 'sidescrape-replay-2026-11-22-01-56-bulwark2pyrespawninandbeatmyteam.json', follow: 'Lark', next: 'player', zoom: Z },
    // Every team has one: Rusk the Harrier, from the start until a few seconds after 0:18.
    { name: 'extra-every-team-has-one', src: M + 'sidescrape-replay-2026-11-22-04-22-vespidtwovespidsquicklykillnoobeasyplayerinopen.json', follow: 'Rusk', zoom: Z, afterDeath: 'stop', afterTail: 5 },
  ];

  // ---- The five engine sounds, back to back (Classic first) ------------------------------
  const ENGINES = [['classic', 'Classic', 'the old one'], ['rumble', 'Deep rumble', ''], ['muffled', 'Muffled', ''], ['recorded', 'Recorded', 'ElevenLabs'], ['soft', 'Soft hum', 'the one I kept']];
  const EACH = 7;   // seconds a sound
  S.engines = [{
    name: 'engine-sounds', src: B + 'ace-2-vane-seed301254.json', follow: 'Vane', zoom: 1.6, from: -1, to: -1 + ENGINES.length * EACH,
    engineStyle: 'classic',
    onFrame(info) {
      const i = Math.min(ENGINES.length - 1, Math.floor(info.t / EACH));
      if (info.frame % (EACH * 60) === 0) SS.audio.setEngineStyle(ENGINES[i][0]);   // logged with its time, replayed in the mix
    },
    overlay(ctx, info) {
      const i = Math.min(ENGINES.length - 1, Math.floor(info.t / EACH));
      S.caption(ctx, `Engine sound ${i + 1} of ${ENGINES.length}: ${ENGINES[i][1]}`, ENGINES[i][2]);
    },
  }];

  // ---- Before and after: the map's edge (a void, then the outskirts) ---------------------
  const edgePan = (before) => ({
    name: before ? 'edge-before-void' : 'edge-after-outskirts', src: B + 'ace-2-vane-seed301254.json', overview: false, follow: null, from: -3, to: 7,
    onFrame(info) {
      const rd = info.rd, m = info.g.map;
      if (info.frame === 0) rd.outskirtsSaved = rd.outskirts;
      rd.outskirts = before ? null : rd.outskirtsSaved || rd.outskirts;
      rd.cam.zoom = 0.8;
      rd.cam.x = 500 + (m.W - 1000) * (info.t / 10);
      rd.cam.y = 120;
    },
    overlay(ctx) { S.caption(ctx, before ? 'Before: the map just stopped' : 'After: the outskirts', before ? 'a void past the edge' : 'fields and roads past the edge'); },
  });
  S.edges = [edgePan(true), edgePan(false)];

  // ---- The video doc's footage list, picked with tools/footage/find_shots.js (25 Nov 2026) --
  S.extras = [
    // Harvest Night up to the Reaper: a Normal bot team on a Normal night (seed 1, of 16 the
    // quickest boss fight, all five tanks alive). From 20 s before the Reaper rises (11:52)
    // until 5 s after it falls (14:46), the camera on it once it's up.
    { name: 'harvest-reaper', src: { kind: 'sim', format: 1, app: 'sidescrape', rev: 1, opts: { seed: 1, mode: 'harvest', teamSize: 5, teamDifficulty: ['normal', 'normal'], boss: 'reaper' }, inputs: '', orders: [], check: null },
      follow: 'boss', zoom: 1.0, from: 692.4, to: 890.9, afterDeath: 'stop', afterTail: 5 },
    // A severe storm: the camera on the hurricane while it crosses Vellmarch (seed 22): from
    // 0:12 it passes about two tanks a second for 25 s and flattens three props.
    { name: 'storm-hurricane', src: { kind: 'sim', format: 1, app: 'sidescrape', rev: 1, opts: { seed: 22, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['normal', 'normal'], mapId: 'vellmarch', weather: 'severe', timeOfDay: 'day' }, inputs: '', orders: [], check: null },
      follow: null, from: 12, to: 46,
      onFrame(info) {
        const h = info.g.storms && info.g.storms[0], rd = info.rd;
        if (!h) return;
        rd.cam.zoom = 0.85;
        if (info.frame === 0) { rd.cam.x = h.x; rd.cam.y = h.y; }
        rd.cam.x += (h.x - rd.cam.x) * 0.08;
        rd.cam.y += (h.y - rd.cam.y) * 0.08;
      } },
    // A night battle: Hard against Hard on Vellmarch at night (seed 23), following Vane's
    // Warden, which gets four kills.
    { name: 'night-battle', src: { kind: 'sim', format: 1, app: 'sidescrape', rev: 1, opts: { seed: 23, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], mapId: 'vellmarch', weather: 'clear', timeOfDay: 'night' }, inputs: '', orders: [], check: null },
      follow: 'Vane', zoom: Z },
  ];

  // ---- What came after the video plan (22 Nov): the new modes and the art styles ----------
  const sim = (opts) => ({ kind: 'sim', format: 1, app: 'sidescrape', rev: 1, opts, inputs: '', orders: [], check: null });
  const botSeat = (g) => { g.player.controller = new SS.BotController(g.player, g); };
  S.modes = [
    // Boss Raid: a bot in your seat and four Normal bots against a Normal Brontide (seed 2803,
    // won in 1:53), the camera on the boss.
    { name: 'mode-boss-raid', src: sim({ seed: 2803, playerTankId: 'warden', difficulty: 'normal', allyDifficulty: 'normal', mode: 'team', variant: 'raid', teamSize: 5 }),
      setup: botSeat, follow: 'raidboss', zoom: 1.0 },
    // Battle Royale: eight Normal bots and the crates (seed 4102), following the winner, Hollis.
    { name: 'mode-battle-royale', src: sim({ seed: 4102, mode: 'ffa', ffaSize: 8, difficulty: 'normal', variant: 'royale' }), follow: 'Hollis', zoom: Z },
    // Last Stand: a bot in your seat with four Normal teammates (seed 2604): waves 1 to 4
    // (Easy, Normal, Hard, Insane) and the breaks between them, at 2x.
    { name: 'mode-last-stand-2x', src: sim({ playerTankId: 'warden', seed: 2604, allyDifficulty: 'normal', mode: 'team', variant: 'laststand', teamSize: 5, vopts: { mates: 4 }, difficulty: 'easy', composition: 'balanced' }),
      setup: botSeat, follow: 'player', zoom: 1.15, speed: 2 },
  ];

  // The three art styles, the same moment in each: Classic (drawn in code), Gemini (AI art),
  // Kenney (the art packs, the default). Gemini's pictures load first.
  const STYLES = [['classic', 'Classic', 'drawn in code'], ['gemini', 'Gemini', 'AI art'], ['kenney', 'Kenney', 'the art packs (the default)']];
  S.art = [{
    name: 'art-styles', src: B + 'ace-3-nox-seed300016.json', follow: 'Nox', zoom: 1.5, from: 28, to: 40,
    async setup() { SS.art.set('gemini'); await new Promise((r) => setTimeout(r, 4000)); SS.art.set('kenney'); },
    onFrame(info) { SS.art.set(STYLES[Math.min(2, Math.floor(info.t / 4))][0]); },
    overlay(ctx, info) { const s = STYLES[Math.min(2, Math.floor(info.t / 4))]; S.caption(ctx, `Art style: ${s[1]}`, s[2]); },
  }];

  // The montage's other rules: Hard bot battles picked for their best moment (an ace).
  S.montage = [
    { name: 'montage-mayhem', src: sim({ seed: 5102, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], rules: 'mayhem', tier: 2 }), follow: 'Tamsin', zoom: Z, from: 128, to: 158 },
    { name: 'montage-low-gravity', src: sim({ seed: 5109, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], rules: 'lowgrav', jumpTime: 2 }), follow: 'Ashby', zoom: 1.1, from: 176, to: 204 },
    { name: 'montage-fog-night', src: sim({ seed: 5106, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], weather: 'fog', timeOfDay: 'night', mapId: 'otterbrook' }), follow: 'Pike', zoom: Z, from: 158, to: 182 },
  ];

  S.all = () => [...S.highlights, ...S.yours, ...S.engines, ...S.edges, ...S.extras, ...S.modes, ...S.art];
})();
