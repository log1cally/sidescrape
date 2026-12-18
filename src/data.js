// Content: sixteen tanks in two tiers, and the maps. All names are invented.
// Tier II has two tanks per class; one of each pair has a mechanic of its own:
// weapon 'mg' (machine gun: fireInterval between rounds, a magazine belt, reload
// = time to reload the belt), weapon 'flame' (flamethrower: range, cone, dps,
// fuel seconds, reload = time to refuel when empty), super-heavy armour, or one
// huge shot with a very long reload. `style` overrides how bots use the tank.
// Units: distances in world pixels, speeds in px/s, turn rates in deg/s,
// turnLoss = share of top speed lost while turning at full lock, mass in tonnes (ramming),
// armour and penetration in mm, dispersion in radians at full aim. Armour `top` and
// `bottom` (about 35% and 30% of the side) only matter in low gravity, when a tank
// lands on another: the faller's belly plate and the roof of the one underneath.
(function () {
  'use strict';
  const SS = (globalThis.SS = globalThis.SS || {});

  // Ranges (20 Nov 2026): every tank's view range is 15% longer than at first (so
  // 420-600 became 485-690), the machine gun reaches 815 px (620, then 740) and the
  // flamethrower 260 (200, then 230); cannons fly 1,265 px (SS.sim.SHELL_RANGE: 950, then 1,150).
  // Then (later on 20 Nov 2026) every reload ×0.7 and every shot's damage ×0.8, for a quicker game
  // with about the same time to kill (the Pyre has its own figures).
  // Shots to kill and reloads (20 Nov 2026) follow WoT Blitz: tier I plays like Blitz
  // tier V and tier II like tier VI. Hit points and damage are Blitz's typical values for
  // the class and tier ×1.54 (so totals stay near what they were, for credits and badges),
  // and reloads are Blitz's, in seconds. Before this, guns hit for less and reloaded about
  // twice as fast, and heavies had far more health (see the README's Tanks section).
  const TANKS = [
    // Light tanks were all made 10% faster (top speed and reverse) to open a clear gap over
    // the mediums: Kestrel 140 -> 154, Marten 125 -> 138, Harrier 145 -> 160, Vespid 140 -> 154.
    {
      id: 'kestrel', name: 'Kestrel', cls: 'light',
      blurb: 'Fastest tank in the garage. Spots from bushes and hunts thin rear armour.',
      hp: 820, mass: 16, armour: { front: 30, side: 20, rear: 15, top: 7, bottom: 6 }, len: 40, wid: 26, gunLen: 30,
      speedF: 154, speedR: 66, hullTurn: 110, turretTurn: 120, turretArc: 0, turnLoss: 0.08,
      pen: 95, dmg: 135, reload: 2.5, shellSpeed: 1100, disp: 0.020, aimTime: 1.6,
      view: 665, camo: 0.45,
    },
    {
      id: 'marten', name: 'Marten', cls: 'light',
      blurb: 'A scout with a real gun. Slower than Kestrel but bites harder.',
      hp: 880, mass: 19, armour: { front: 35, side: 25, rear: 20, top: 9, bottom: 8 }, len: 42, wid: 27, gunLen: 32,
      speedF: 138, speedR: 60, hullTurn: 100, turretTurn: 100, turretArc: 0, turnLoss: 0.10,
      pen: 105, dmg: 170, reload: 3.4, shellSpeed: 1100, disp: 0.022, aimTime: 1.8,
      view: 645, camo: 0.40,
    },
    {
      id: 'warden', name: 'Warden', cls: 'medium',
      blurb: 'All-rounder. Decent front armour if you keep it angled.',
      hp: 1050, mass: 30, armour: { front: 70, side: 45, rear: 30, top: 16, bottom: 14 }, len: 46, wid: 30, gunLen: 36,
      speedF: 100, speedR: 45, hullTurn: 70, turretTurn: 70, turretArc: 0, turnLoss: 0.18,
      pen: 135, dmg: 195, reload: 4.8, shellSpeed: 1200, disp: 0.016, aimTime: 1.9,
      view: 565, camo: 0.25,
    },
    {
      id: 'lancer', name: 'Lancer', cls: 'medium',
      blurb: 'Accurate, quick-firing flanker. Thinner skin than Warden.',
      hp: 1000, mass: 28, armour: { front: 55, side: 40, rear: 30, top: 14, bottom: 12 }, len: 47, wid: 30, gunLen: 38,
      speedF: 110, speedR: 45, hullTurn: 75, turretTurn: 80, turretArc: 0, turnLoss: 0.16,
      pen: 150, dmg: 195, reload: 4.6, shellSpeed: 1300, disp: 0.013, aimTime: 1.7,
      view: 575, camo: 0.28,
    },
    {
      id: 'bastion', name: 'Bastion', cls: 'heavy',
      blurb: 'Thick front plate. Angle it and most guns bounce off.',
      hp: 1220, mass: 55, armour: { front: 130, side: 80, rear: 50, top: 28, bottom: 24 }, len: 54, wid: 34, gunLen: 42,
      speedF: 65, speedR: 30, hullTurn: 45, turretTurn: 45, turretArc: 0, turnLoss: 0.28,
      pen: 195, dmg: 250, reload: 6.6, shellSpeed: 1000, disp: 0.020, aimTime: 2.4,
      view: 505, camo: 0.12,
    },
    {
      id: 'ironside', name: 'Ironside', cls: 'heavy',
      blurb: 'Most hit points in the garage. Strong sides make it a sidescraper.',
      hp: 1350, mass: 60, armour: { front: 110, side: 90, rear: 60, top: 31, bottom: 27 }, len: 56, wid: 35, gunLen: 42,
      speedF: 60, speedR: 28, hullTurn: 40, turretTurn: 40, turretArc: 0, turnLoss: 0.30,
      pen: 205, dmg: 275, reload: 7.0, shellSpeed: 1000, disp: 0.021, aimTime: 2.5,
      view: 495, camo: 0.10,
    },
    {
      id: 'stalker', name: 'Stalker', cls: 'td',
      blurb: 'Tank destroyer. Fixed gun, superb accuracy, hides well in bushes.',
      hp: 900, mass: 32, armour: { front: 100, side: 40, rear: 30, top: 14, bottom: 12 }, len: 48, wid: 30, gunLen: 44,
      speedF: 85, speedR: 40, hullTurn: 60, turretTurn: 40, turretArc: 14, turnLoss: 0.22,
      pen: 210, dmg: 205, reload: 4.2, shellSpeed: 1350, disp: 0.010, aimTime: 2.0,
      view: 495, camo: 0.50,
    },
    {
      id: 'hammer', name: 'Hammer', cls: 'td',
      blurb: 'Heavy tank destroyer. The biggest gun and a thick front plate.',
      hp: 960, mass: 42, armour: { front: 140, side: 50, rear: 35, top: 18, bottom: 15 }, len: 52, wid: 33, gunLen: 46,
      speedF: 70, speedR: 32, hullTurn: 50, turretTurn: 35, turretArc: 10, turnLoss: 0.26,
      pen: 230, dmg: 275, reload: 5.7, shellSpeed: 1300, disp: 0.012, aimTime: 2.3,
      view: 485, camo: 0.38,
    },
    // ---- Tier II ---------------------------------------------------------------
    {
      id: 'harrier', name: 'Harrier', cls: 'light', tier: 2, price: 9000,
      blurb: 'Tier II scout. Fast, sharp-eyed, and its gun can hurt mediums from the side.',
      hp: 1200, mass: 21, armour: { front: 40, side: 28, rear: 20, top: 10, bottom: 8 }, len: 42, wid: 27, gunLen: 33,
      speedF: 160, speedR: 66, hullTurn: 110, turretTurn: 115, turretArc: 0, turnLoss: 0.08,
      pen: 125, dmg: 185, reload: 2.9, shellSpeed: 1150, disp: 0.018, aimTime: 1.5,
      view: 690, camo: 0.44,
    },
    {
      id: 'vespid', name: 'Vespid', cls: 'light', tier: 2, price: 12000, weapon: 'mg',
      blurb: 'Machine gun: a 40-round belt at 12 rounds a second, then 3.5 s to reload the belt. Shreds light tanks and the sides and rears of mediums; bounces off anything thick.',
      hp: 1080, mass: 18, armour: { front: 35, side: 25, rear: 18, top: 9, bottom: 8 }, len: 41, wid: 27, gunLen: 30,
      speedF: 154, speedR: 66, hullTurn: 115, turretTurn: 140, turretArc: 0, turnLoss: 0.08,
      pen: 85, dmg: 14, reload: 3.5, fireInterval: 0.08, magazine: 40, range: 815, bloom: 0.003, maxDisp: 0.06,
      shellSpeed: 1400, disp: 0.028, aimTime: 1.0,
      view: 680, camo: 0.42, style: { minD: 160, maxD: 420 },
    },
    {
      id: 'sentinel', name: 'Sentinel', cls: 'medium', tier: 2, price: 9000,
      blurb: 'Tier II all-rounder. Good gun, good armour if you angle it.',
      hp: 1350, mass: 34, armour: { front: 90, side: 60, rear: 40, top: 21, bottom: 18 }, len: 48, wid: 31, gunLen: 38,
      speedF: 105, speedR: 46, hullTurn: 72, turretTurn: 75, turretArc: 0, turnLoss: 0.17,
      pen: 180, dmg: 230, reload: 4.6, shellSpeed: 1250, disp: 0.014, aimTime: 1.8,
      view: 585, camo: 0.24,
    },
    {
      id: 'pyre', name: 'Pyre', cls: 'medium', tier: 2, price: 12000, weapon: 'flame',
      blurb: 'Flamethrower: 3.5 s of flame out to 260 px, then 7 s to refuel. Flames never bounce; thin armour burns fast, thick fronts much slower. Get close.',
      hp: 1350, mass: 36, armour: { front: 100, side: 65, rear: 40, top: 23, bottom: 20 }, len: 47, wid: 32, gunLen: 22,
      // Toned down (it was too fast and too strong in a player's hands): top speed
      // 110 -> 100, reverse 48 -> 44, burn 320 -> 275 a second (7,074 -> 6,079 a minute).
      speedF: 100, speedR: 44, hullTurn: 78, turretTurn: 90, turretArc: 0, turnLoss: 0.16,
      pen: 0, dmg: 0, reload: 7.0, range: 260, cone: 20, dps: 304, fuel: 3.5, shellSpeed: 0, disp: 0.02, aimTime: 0.5,
      view: 575, camo: 0.22, style: { minD: 60, maxD: 210, peek: false },
    },
    {
      id: 'monolith', name: 'Monolith', cls: 'heavy', tier: 2, price: 9000,
      blurb: 'Tier II heavy. Thick all round and a gun that punishes.',
      hp: 1650, mass: 62, armour: { front: 170, side: 105, rear: 60, top: 37, bottom: 32 }, len: 56, wid: 35, gunLen: 44,
      speedF: 62, speedR: 28, hullTurn: 42, turretTurn: 42, turretArc: 0, turnLoss: 0.28,
      pen: 225, dmg: 310, reload: 6.3, shellSpeed: 1050, disp: 0.019, aimTime: 2.3,
      view: 520, camo: 0.10,
    },
    {
      id: 'bulwark', name: 'Bulwark', cls: 'heavy', tier: 2, price: 12000,
      blurb: 'Super-heavy armour: 250 mm front and 150 mm sides. Light guns bounce off all but the 70 mm rear; medium and heavy guns get through the sides, and tank destroyers the front. Very slow.',
      hp: 1700, mass: 85, armour: { front: 250, side: 150, rear: 70, top: 53, bottom: 45 }, len: 58, wid: 38, gunLen: 40,
      speedF: 46, speedR: 22, hullTurn: 32, turretTurn: 34, turretArc: 0, turnLoss: 0.32,
      pen: 235, dmg: 310, reload: 8.0, shellSpeed: 1000, disp: 0.022, aimTime: 2.6,
      view: 495, camo: 0.05,
    },
    {
      id: 'tempest', name: 'Tempest', cls: 'td', tier: 2, price: 9000,
      blurb: 'Tier II tank destroyer. Accurate, hard-hitting and hard to spot.',
      hp: 1150, mass: 38, armour: { front: 150, side: 60, rear: 40, top: 21, bottom: 18 }, len: 50, wid: 31, gunLen: 46,
      speedF: 90, speedR: 42, hullTurn: 62, turretTurn: 42, turretArc: 14, turnLoss: 0.21,
      pen: 290, dmg: 335, reload: 5.5, shellSpeed: 1400, disp: 0.009, aimTime: 1.9,
      view: 520, camo: 0.48,
    },
    {
      id: 'leviathan', name: 'Leviathan', cls: 'td', tier: 2, price: 12000,
      blurb: 'One enormous shot: 720 damage and 380 mm penetration, then 14 s to reload. Make it count, and stay hidden while you wait.',
      hp: 1350, mass: 50, armour: { front: 180, side: 60, rear: 40, top: 21, bottom: 18 }, len: 56, wid: 34, gunLen: 54,
      speedF: 58, speedR: 26, hullTurn: 42, turretTurn: 25, turretArc: 8, turnLoss: 0.27,
      pen: 380, dmg: 720, reload: 14.0, shellSpeed: 1300, disp: 0.008, aimTime: 3.0,
      view: 495, camo: 0.30,
    },
  ];
  for (const t of TANKS) if (!t.tier) t.tier = 1;

  // Balance pass of 25 Nov 2026 (README, "Balance pass, 25 Nov 2026"): the tanks whose teams
  // won more or less than their bot levels predicted, in 8,000 bot battles a round
  // (tools/find_highlights.js), had these figures before it. Replays from before it (replay.js
  // legacyOf: rev under 2) play with them, so they still play out as recorded (sim.js Tank).
  const STATS_BEFORE_REV2 = {
    bulwark: { hp: 1800, reload: 7.3, armour: { front: 280, side: 220, rear: 70, top: 77, bottom: 66 } },
    harrier: { hp: 1120, reload: 3.1 },
    vespid: { pen: 70, dmg: 12 },
    kestrel: { pen: 80, reload: 2.7 },
    bastion: { hp: 1280 },
  };
  const oldDefs = {};
  // The tank as it was before that pass: a copy with the old figures, or the tank itself if
  // it didn't change (or isn't one of the garage's own, such as a mode's boss).
  function statsBeforeRev2(def) {
    const was = def && STATS_BEFORE_REV2[def.id];
    if (!was || tankById[def.id] !== def) return def;
    return oldDefs[def.id] || (oldDefs[def.id] = { ...def, ...was, armour: { ...def.armour, ...(was.armour || {}) } });
  }

  const CLASS_LABEL = { light: 'Light tank', medium: 'Medium tank', heavy: 'Heavy tank', td: 'Tank destroyer' };

  const BOT_NAMES = [
    'Rook', 'Badger', 'Ferris', 'Mallow', 'Quill', 'Tamsin', 'Brick', 'Juno', 'Hollis', 'Pike',
    'Vesper', 'Corin', 'Dunmore', 'Wren', 'Ashby', 'Kettle', 'Nox', 'Orrin', 'Sable', 'Thorne',
    'Gully', 'Marlow', 'Pippin', 'Rusk', 'Hale', 'Ivo', 'Lark', 'Moss', 'Tolly', 'Vane',
  ];

  // The map is defined for team A's half and mirrored through the centre
  // (x -> W - x, y -> H - y), so both teams get identical ground.
  // Rects are top-left x, y, width, height.
  const MAP = {
    id: 'holloway', name: 'Holloway Crossing', symmetry: 'point',
    W: 3000, H: 2000, baseR: 110,
    ground: { base: '#6b8a4b', mini: '#4f6a3a' },
    paved: [{ x: 840, y: 700, w: 1320, h: 600, r: 50 }],
    baseA: { x: 330, y: 1000 },
    // Slot order matches the team composition: light, medium (north), medium (south), heavy, td.
    spawnsA: [
      { x: 250, y: 690 }, { x: 210, y: 820 }, { x: 210, y: 1180 }, { x: 260, y: 1000 }, { x: 190, y: 1320 },
    ],
    rects: [
      // Town. Each half's main street is offset (y 880-1000 here, 1000-1120 on
      // the mirrored half), so the plaza in the middle breaks the sightline.
      { x: 880, y: 760, w: 110, h: 120, type: 'building' },
      { x: 1090, y: 740, w: 130, h: 140, type: 'building' },
      { x: 1320, y: 750, w: 120, h: 130, type: 'building' },
      { x: 900, y: 1000, w: 110, h: 120, type: 'building' },
      { x: 1110, y: 1000, w: 130, h: 140, type: 'building' },
      { x: 1340, y: 1000, w: 100, h: 110, type: 'building' },
      // Farmhouses by the base
      { x: 430, y: 740, w: 80, h: 60, type: 'building' },
      { x: 440, y: 1200, w: 70, h: 80, type: 'building' },
      // Stone walls in the north field
      { x: 700, y: 420, w: 180, h: 22, type: 'wall' },
      { x: 1180, y: 280, w: 22, h: 170, type: 'wall' },
      { x: 1380, y: 540, w: 22, h: 120, type: 'wall' },
    ],
    rocks: [
      { x: 900, y: 250, r: 30 }, { x: 1450, y: 300, r: 38 },
      { x: 700, y: 1550, r: 45 }, { x: 790, y: 1630, r: 35 }, { x: 870, y: 1480, r: 55 },
      { x: 1060, y: 1700, r: 50 }, { x: 1160, y: 1560, r: 40 }, { x: 1310, y: 1450, r: 45 },
      { x: 1260, y: 1800, r: 38 }, { x: 600, y: 1760, r: 40 }, { x: 1450, y: 1700, r: 42 },
    ],
    bushes: [
      { x: 640, y: 300, r: 38 }, { x: 700, y: 330, r: 32 }, { x: 1000, y: 520, r: 42 },
      { x: 1065, y: 490, r: 34 }, { x: 1260, y: 220, r: 40 }, { x: 1420, y: 420, r: 36 },
      { x: 800, y: 600, r: 40 }, { x: 560, y: 520, r: 34 }, { x: 1150, y: 650, r: 36 },
      { x: 1010, y: 760, r: 30 }, { x: 1250, y: 1230, r: 32 },
      { x: 950, y: 1590, r: 36 }, { x: 1400, y: 1600, r: 38 }, { x: 520, y: 1450, r: 40 },
      { x: 1130, y: 1850, r: 34 }, { x: 560, y: 900, r: 34 }, { x: 560, y: 1110, r: 34 },
    ],
    // Routes for team A. The enemy base centre is appended as the last point.
    // `hold` is the index where bots wait before pushing on.
    lanesA: {
      north: { hold: 1, points: [{ x: 950, y: 480 }, { x: 1300, y: 420 }, { x: 1750, y: 380 }, { x: 2300, y: 700 }] },
      centre: {
        hold: 2,
        points: [
          { x: 800, y: 940 }, { x: 1040, y: 940 }, { x: 1280, y: 940 }, { x: 1500, y: 990 },
          { x: 1720, y: 1060 }, { x: 1960, y: 1060 }, { x: 2200, y: 1060 },
        ],
      },
      south: { hold: 1, points: [{ x: 650, y: 1380 }, { x: 1050, y: 1370 }, { x: 1500, y: 1550 }, { x: 1800, y: 1440 }, { x: 2350, y: 1350 }] },
    },
    tdSpotsA: [
      { x: 800, y: 600, lane: 'north' }, { x: 950, y: 1590, lane: 'south' }, { x: 560, y: 1110, lane: 'centre' },
    ],
    lightSpotsA: [{ x: 1065, y: 490, lane: 'north' }, { x: 1400, y: 1600, lane: 'south' }],
  };

  // Free-for-all map: square, with four-fold rotational symmetry about the centre,
  // so every spawn on the ring is equally fair. Only the top-left quarter is
  // defined; it is rotated 90, 180 and 270 degrees. No bases or lanes.
  const QUARRY = {
    id: 'quarry', name: 'Ashfall Quarry', symmetry: 'rot4',
    W: 2400, H: 2400,
    ground: { base: '#857c62', mini: '#5f5a48' },
    paved: [{ circle: true, x: 1200, y: 1200, r: 330 }],
    ringRoads: [700],
    rects: [
      { x: 470, y: 690, w: 150, h: 110, type: 'building' },
      { x: 700, y: 430, w: 110, h: 150, type: 'building' },
      { x: 860, y: 830, w: 120, h: 90, type: 'building' },
      { x: 300, y: 1000, w: 22, h: 150, type: 'wall' },
      { x: 1030, y: 560, w: 150, h: 22, type: 'wall' },
    ],
    rocks: [
      { x: 1090, y: 1090, r: 55 }, { x: 330, y: 330, r: 55 }, { x: 640, y: 1000, r: 40 },
      { x: 1000, y: 650, r: 38 }, { x: 560, y: 260, r: 34 },
    ],
    bushes: [
      { x: 400, y: 520, r: 38 }, { x: 560, y: 400, r: 36 }, { x: 690, y: 1080, r: 34 }, { x: 900, y: 300, r: 40 },
      { x: 300, y: 780, r: 36 }, { x: 980, y: 980, r: 30 }, { x: 760, y: 700, r: 32 },
    ],
    // Free-for-all: spawns sit on a ring this far from the centre, facing in.
    spawnRing: 960,
  };

  // ---- More team maps --------------------------------------------------------
  // Same shape as Holloway: team A's side defined, mirrored through the centre.
  // Extra layers: `water` (rects tanks can't enter; shells and sight cross it),
  // `slow` (rects of slow ground: top speed x factor), `bridges` (decks drawn over
  // gaps in the water), `props` (destructible: fences, crates, hay bales, sheds;
  // see SS.map.PROP), `laneBands` (the y values splitting the left, centre and
  // right lanes for radio calls), and 7 spawns (slots 6 and 7 for 7-tank teams).

  // A river runs north to south through the middle. Shells and sight cross it,
  // tanks don't: two narrow stone bridges and two wide, slow fords. Each team's
  // centre lane crosses its own bridge, the flank lanes meet at the fords, and
  // the long stretches of open bank make for duels across the water.
  const OTTERBROOK = {
    id: 'otterbrook', name: 'Otterbrook Fords', symmetry: 'point',
    blurb: 'A river splits the map: two narrow bridges, two slow fords, and long duels across the water.',
    W: 3000, H: 2000, baseR: 110,
    ground: { base: '#5f8a4e', mini: '#46683a' },
    ambience: 'river',
    laneBands: [580, 1420],
    paved: [{ x: 1180, y: 660, w: 260, h: 110, r: 30 }, { x: 380, y: 920, w: 170, h: 160, r: 40 }],
    water: [
      { x: 1430, y: 0, w: 120, h: 270 },
      { x: 1440, y: 470, w: 120, h: 180 },
      { x: 1450, y: 780, w: 120, h: 220 },
    ],
    slow: [{ x: 1395, y: 270, w: 210, h: 200, factor: 0.55 }],
    bridges: [{ x: 1405, y: 650, w: 190, h: 130 }],
    baseA: { x: 330, y: 1000 },
    spawnsA: [
      { x: 250, y: 690 }, { x: 210, y: 820 }, { x: 210, y: 1180 }, { x: 260, y: 1000 }, { x: 190, y: 1320 },
      { x: 300, y: 560 }, { x: 300, y: 1440 },
    ],
    rects: [
      // The mill above the north bridge, a cottage below it, and a boathouse
      // covering the south ford (where the enemy's left lane comes over).
      { x: 1190, y: 500, w: 120, h: 120, type: 'building' },
      { x: 1225, y: 850, w: 105, h: 90, type: 'building' },
      { x: 1250, y: 1430, w: 110, h: 70, type: 'building' },
      // Farm by the base
      { x: 440, y: 730, w: 90, h: 70, type: 'building' },
      { x: 450, y: 1220, w: 80, h: 90, type: 'building' },
      // Field walls
      { x: 720, y: 420, w: 190, h: 22, type: 'wall' },
      { x: 990, y: 1660, w: 22, h: 170, type: 'wall' },
      { x: 860, y: 1090, w: 150, h: 22, type: 'wall' },
    ],
    rocks: [
      { x: 1060, y: 220, r: 42 }, { x: 880, y: 150, r: 30 }, { x: 640, y: 1590, r: 44 },
      { x: 1150, y: 1830, r: 38 }, { x: 790, y: 1240, r: 34 }, { x: 1320, y: 1150, r: 30 },
    ],
    bushes: [
      // Willows and reeds along the bank: spotting and ambush spots over the water
      { x: 1330, y: 360, r: 36 }, { x: 1360, y: 1000, r: 34 }, { x: 1370, y: 1290, r: 32 },
      { x: 1320, y: 1650, r: 36 }, { x: 1385, y: 860, r: 28 },
      // Fields and hedges
      { x: 900, y: 570, r: 40 }, { x: 975, y: 610, r: 30 }, { x: 1110, y: 410, r: 36 }, { x: 680, y: 300, r: 38 },
      { x: 560, y: 900, r: 34 }, { x: 560, y: 1100, r: 34 }, { x: 860, y: 1460, r: 40 }, { x: 1060, y: 1520, r: 36 },
      { x: 1190, y: 1720, r: 38 }, { x: 700, y: 1760, r: 36 }, { x: 1010, y: 950, r: 36 }, { x: 1140, y: 1250, r: 32 },
    ],
    props: [
      { type: 'crate', x: 1140, y: 620, w: 32, h: 32 }, { type: 'crate', x: 1140, y: 586, w: 32, h: 32 },
      { type: 'crate', x: 1370, y: 640, w: 30, h: 30 }, { type: 'crate', x: 1200, y: 1380, w: 30, h: 30 },
      { type: 'fence', x: 640, y: 620, w: 170, h: 8 }, { type: 'fence', x: 1170, y: 1040, w: 8, h: 140 },
      { type: 'fence', x: 760, y: 1390, w: 160, h: 8 }, { type: 'fence', x: 1240, y: 1530, w: 140, h: 8 },
      { type: 'hay', x: 800, y: 720, r: 18 }, { type: 'hay', x: 838, y: 734, r: 18 }, { type: 'hay', x: 960, y: 1340, r: 18 },
      { type: 'hay', x: 998, y: 1356, r: 18 }, { type: 'hay', x: 760, y: 470, r: 18 },
      { type: 'shed', x: 590, y: 1480, w: 70, h: 55 }, { type: 'shed', x: 1080, y: 1130, w: 60, h: 50 },
    ],
    lanesA: {
      north: { hold: 1, points: [{ x: 820, y: 520 }, { x: 1160, y: 340 }, { x: 1500, y: 370 }, { x: 1850, y: 430 }, { x: 2250, y: 680 }] },
      centre: {
        hold: 2,
        points: [
          { x: 780, y: 930 }, { x: 1040, y: 800 }, { x: 1300, y: 715 }, { x: 1500, y: 715 },
          { x: 1720, y: 760 }, { x: 2000, y: 830 }, { x: 2280, y: 990 },
        ],
      },
      south: { hold: 1, points: [{ x: 680, y: 1380 }, { x: 1000, y: 1580 }, { x: 1300, y: 1630 }, { x: 1500, y: 1630 }, { x: 1800, y: 1560 }, { x: 2300, y: 1330 }] },
    },
    tdSpotsA: [
      { x: 900, y: 570, lane: 'north' }, { x: 1010, y: 950, lane: 'centre' }, { x: 1060, y: 1520, lane: 'south' },
    ],
    lightSpotsA: [{ x: 1330, y: 360, lane: 'north' }, { x: 1320, y: 1650, lane: 'south' }],
  };

  // A dense market town: streets lined with houses, alleys, yards full of
  // fences, crates and sheds, and a plaza with a fountain in the middle. No long
  // sightlines: each half's main street is offset from the other's, and a hall
  // stands in the middle of each outer street. Corners and close-range brawls.
  const VELLMARCH = {
    id: 'vellmarch', name: 'Vellmarch', symmetry: 'point',
    blurb: 'A dense market town: short sightlines, alleys, yards and a plaza. Brawls round every corner.',
    W: 3000, H: 2000, baseR: 110,
    ground: { base: '#76805f', mini: '#565e46', blots: 'town' },
    ambience: 'town',
    laneBands: [640, 1360],
    paved: [
      { x: 600, y: 320, w: 1800, h: 150, r: 20 }, { x: 600, y: 1530, w: 1800, h: 150, r: 20 },
      { x: 600, y: 875, w: 800, h: 140, r: 20 }, { x: 1600, y: 985, w: 800, h: 140, r: 20 },
      { x: 1330, y: 800, w: 340, h: 400, r: 60 }, { x: 810, y: 150, w: 150, h: 1700, r: 20 },
      { x: 2040, y: 150, w: 150, h: 1700, r: 20 }, { x: 1150, y: 150, w: 150, h: 1700, r: 20 },
      { x: 1700, y: 150, w: 150, h: 1700, r: 20 },
    ],
    baseA: { x: 300, y: 1000 },
    spawnsA: [
      { x: 230, y: 690 }, { x: 190, y: 820 }, { x: 190, y: 1180 }, { x: 230, y: 1000 }, { x: 170, y: 1320 },
      { x: 280, y: 560 }, { x: 280, y: 1440 },
    ],
    rects: [
      // North outskirts
      { x: 640, y: 110, w: 150, h: 110, type: 'building' },
      { x: 975, y: 90, w: 160, h: 120, type: 'building' },
      { x: 1320, y: 110, w: 130, h: 110, type: 'building' },
      // Between the north street and the main street
      { x: 620, y: 480, w: 180, h: 150, type: 'building' },
      { x: 620, y: 730, w: 180, h: 135, type: 'building' },
      { x: 970, y: 480, w: 170, h: 170, type: 'building' },
      { x: 970, y: 750, w: 110, h: 115, type: 'building' },
      { x: 1310, y: 480, w: 140, h: 130, type: 'building' },
      { x: 1310, y: 700, w: 95, h: 90, type: 'building' },
      // Between the main street and the south street
      { x: 620, y: 1030, w: 180, h: 190, type: 'building' },
      { x: 620, y: 1320, w: 180, h: 200, type: 'building' },
      { x: 970, y: 1030, w: 170, h: 140, type: 'building' },
      { x: 970, y: 1270, w: 170, h: 120, type: 'building' },
      { x: 1310, y: 1215, w: 120, h: 120, type: 'building' },
      { x: 1310, y: 1420, w: 150, h: 100, type: 'building' },
      // South outskirts
      { x: 660, y: 1760, w: 130, h: 110, type: 'building' },
      { x: 985, y: 1720, w: 150, h: 120, type: 'building' },
      // The halls in the middle of the outer streets
      { x: 1445, y: 345, w: 110, h: 100, type: 'building' },
      // Garden walls
      { x: 380, y: 420, w: 160, h: 22, type: 'wall' },
      { x: 440, y: 1520, w: 22, h: 150, type: 'wall' },
    ],
    rocks: [
      { x: 1500, y: 1000, r: 46 },   // the fountain
      { x: 470, y: 260, r: 30 }, { x: 1250, y: 1840, r: 30 },
    ],
    bushes: [
      // The park by each base, trees in yards and gardens
      { x: 520, y: 860, r: 34 }, { x: 520, y: 1140, r: 34 }, { x: 430, y: 620, r: 36 }, { x: 430, y: 1380, r: 36 },
      { x: 1090, y: 270, r: 30 }, { x: 760, y: 280, r: 30 }, { x: 1110, y: 790, r: 26 }, { x: 1230, y: 1700, r: 30 },
      { x: 880, y: 1700, r: 32 }, { x: 1390, y: 1700, r: 28 }, { x: 1100, y: 1215, r: 28 }, { x: 1420, y: 640, r: 28 },
    ],
    props: [
      // Market stalls round the plaza
      { type: 'crate', x: 1360, y: 830, w: 30, h: 30 }, { type: 'crate', x: 1395, y: 830, w: 30, h: 30 },
      { type: 'crate', x: 1585, y: 1120, w: 30, h: 30 }, { type: 'crate', x: 1430, y: 1140, w: 30, h: 30 },
      { type: 'crate', x: 860, y: 1180, w: 30, h: 30 }, { type: 'crate', x: 1200, y: 600, w: 30, h: 30 },
      // Garden fences and yard sheds
      { type: 'fence', x: 640, y: 250, w: 150, h: 8 }, { type: 'fence', x: 975, y: 240, w: 160, h: 8 },
      { type: 'fence', x: 1090, y: 660, w: 8, h: 80 }, { type: 'fence', x: 660, y: 1700, w: 130, h: 8 },
      { type: 'fence', x: 1150, y: 1395, w: 8, h: 110 }, { type: 'fence', x: 1320, y: 260, w: 130, h: 8 },
      { type: 'shed', x: 1085, y: 745, w: 55, h: 45 }, { type: 'shed', x: 1240, y: 1220, w: 50, h: 45 },
      { type: 'shed', x: 520, y: 1760, w: 60, h: 45 },
      { type: 'hay', x: 300, y: 300, r: 18 }, { type: 'hay', x: 336, y: 316, r: 18 },
    ],
    lanesA: {
      north: { hold: 2, points: [{ x: 700, y: 395 }, { x: 1000, y: 395 }, { x: 1300, y: 395 }, { x: 1500, y: 285 }, { x: 1720, y: 400 }, { x: 2050, y: 400 }, { x: 2450, y: 520 }] },
      centre: {
        hold: 2,
        points: [
          { x: 700, y: 945 }, { x: 1000, y: 945 }, { x: 1250, y: 945 }, { x: 1500, y: 900 },
          { x: 1760, y: 1055 }, { x: 2050, y: 1055 }, { x: 2380, y: 1055 },
        ],
      },
      south: { hold: 2, points: [{ x: 700, y: 1605 }, { x: 1000, y: 1605 }, { x: 1300, y: 1605 }, { x: 1500, y: 1715 }, { x: 1720, y: 1605 }, { x: 2050, y: 1605 }, { x: 2450, y: 1480 }] },
    },
    tdSpotsA: [
      { x: 430, y: 620, lane: 'north' }, { x: 520, y: 860, lane: 'centre' }, { x: 430, y: 1380, lane: 'south' },
    ],
    lightSpotsA: [{ x: 1090, y: 270, lane: 'north' }, { x: 1230, y: 1700, lane: 'south' }],
  };

  // ---- Harvest Night ----------------------------------------------------------
  // Made for the Harvest Night mode only (harvestOnly): the player team holds a
  // farmstead on the west side while waves come in from the north, east and
  // south edges. Not mirrored. Everything the mode places sits in `harvest`
  // (all on open ground):
  //   silos       [{ x, y, r }]                3 grain silos to defend
  //   generators  [{ x, y }]                   2 generators
  //   floodlights [{ x, y, gen, aim }]         8 lights; `gen` = index of the generator
  //                                            that powers it, `aim` = facing (radians)
  //   barricades  [{ x0, y0, x1, y1 }]         barricade lines, with gaps between them
  //   repairYard  { x, y, r }                  the repair circle
  //   yard        { x, y, r }                  the farmyard as one circle: what the team defends
  //   spawns      [{ x, y, angle }]            up to 7 player-team spawns
  //   enemyEdges  [{ edge, from, to }]         stretches of map edge enemies come from
  //                                            ('north'/'south': x range; 'east': y range)
  //   enemySpawns [{ x, y, edge }]             points just inside those edges
  //   routes      { north|east|south: [{ x, y }] }  open approaches from each edge to the
  //                                            farm gate (bots can also just findPath)
  //   flyerZone   { x, y, w, h }               open ground kept clear for flyers to cross
  const THISTLEDOWN = {
    id: 'thistledown', name: 'Thistledown Farm', symmetry: 'none', harvestOnly: true,
    blurb: 'A farmstead to hold through the night: silos, floodlights and barricades, with fields and hedges all round.',
    W: 3000, H: 2000,
    ground: { base: '#5d7444', mini: '#43552f', blots: 'farm' },
    ambience: 'night',
    paved: [{ x: 220, y: 560, w: 900, h: 880, r: 70 }],   // the farmyard
    // Crop fields and farm tracks (drawn only)
    fields: [
      { x: 1250, y: 140, w: 650, h: 460 }, { x: 1250, y: 1400, w: 650, h: 460 },
      { x: 2110, y: 250, w: 540, h: 480 }, { x: 2110, y: 1270, w: 540, h: 480 },
    ],
    roads: [
      [{ x: 1120, y: 1000 }, { x: 1600, y: 1000 }, { x: 2400, y: 1000 }, { x: 3000, y: 1000 }],
      [{ x: 860, y: 560 }, { x: 1000, y: 330 }, { x: 1150, y: 0 }],
      [{ x: 860, y: 1440 }, { x: 1000, y: 1670 }, { x: 1150, y: 2000 }],
    ],
    water: [{ x: 1520, y: 740, w: 170, h: 110 }],   // the duck pond
    rects: [
      { x: 290, y: 760, w: 160, h: 110, type: 'building' },    // farmhouse
      { x: 290, y: 1140, w: 180, h: 120, type: 'building' },   // barn
      { x: 1730, y: 470, w: 80, h: 80, type: 'building' },     // windmill
      { x: 2330, y: 860, w: 120, h: 100, type: 'building' },   // pump house
      { x: 2350, y: 90, w: 130, h: 100, type: 'building' },    // cottage
      { x: 2380, y: 1820, w: 140, h: 100, type: 'building' },  // stone barn
      { x: 1760, y: 1230, w: 110, h: 90, type: 'building' },   // cart shed
      { x: 2700, y: 620, w: 110, h: 150, type: 'building' },   // chapel
      { x: 1250, y: 650, w: 22, h: 200, type: 'wall' },
      { x: 1250, y: 1150, w: 22, h: 200, type: 'wall' },
      { x: 2000, y: 600, w: 180, h: 22, type: 'wall' },
      { x: 2000, y: 1380, w: 180, h: 22, type: 'wall' },
    ],
    rocks: [
      { x: 2700, y: 1550, r: 44 }, { x: 2650, y: 400, r: 38 }, { x: 1150, y: 300, r: 34 }, { x: 1120, y: 1720, r: 30 },
    ],
    bushes: [
      // Hedges along the fields
      { x: 1200, y: 150, r: 34 }, { x: 1200, y: 260, r: 34 }, { x: 1200, y: 480, r: 34 }, { x: 1200, y: 590, r: 30 },
      { x: 1200, y: 1410, r: 30 }, { x: 1200, y: 1520, r: 34 }, { x: 1200, y: 1740, r: 34 }, { x: 1200, y: 1850, r: 34 },
      { x: 2060, y: 300, r: 32 }, { x: 2060, y: 420, r: 32 }, { x: 2060, y: 1580, r: 32 }, { x: 2060, y: 1700, r: 32 },
      { x: 2800, y: 900, r: 34 }, { x: 2800, y: 1100, r: 34 }, { x: 1640, y: 660, r: 30 }, { x: 1600, y: 1350, r: 30 },
      // The orchard behind the farm
      { x: 110, y: 380, r: 32 }, { x: 110, y: 560, r: 32 }, { x: 110, y: 1440, r: 32 }, { x: 110, y: 1620, r: 32 },
      { x: 260, y: 300, r: 30 }, { x: 260, y: 1700, r: 30 }, { x: 420, y: 380, r: 30 }, { x: 420, y: 1620, r: 30 },
    ],
    props: [
      { type: 'hay', x: 1400, y: 300, r: 20 }, { type: 'hay', x: 1600, y: 420, r: 20 }, { type: 'hay', x: 1760, y: 250, r: 20 },
      { type: 'hay', x: 1400, y: 1700, r: 20 }, { type: 'hay', x: 1600, y: 1580, r: 20 }, { type: 'hay', x: 1760, y: 1750, r: 20 },
      { type: 'hay', x: 2300, y: 500, r: 20 }, { type: 'hay', x: 2350, y: 1480, r: 20 }, { type: 'hay', x: 2480, y: 1560, r: 20 },
      { type: 'fence', x: 1250, y: 128, w: 650, h: 8 }, { type: 'fence', x: 1250, y: 1866, w: 650, h: 8 },
      { type: 'fence', x: 2096, y: 260, w: 8, h: 300 }, { type: 'fence', x: 2096, y: 1440, w: 8, h: 300 },
      { type: 'fence', x: 2110, y: 238, w: 540, h: 8 }, { type: 'fence', x: 2110, y: 1756, w: 540, h: 8 },
      { type: 'crate', x: 520, y: 700, w: 30, h: 30 }, { type: 'crate', x: 520, y: 1270, w: 30, h: 30 },
      { type: 'crate', x: 2470, y: 870, w: 30, h: 30 }, { type: 'crate', x: 2470, y: 904, w: 30, h: 30 },
      { type: 'shed', x: 2550, y: 1180, w: 70, h: 55 }, { type: 'shed', x: 1480, y: 1230, w: 60, h: 50 },
      { type: 'shed', x: 2200, y: 120, w: 60, h: 50 },
    ],
    harvest: {
      silos: [{ x: 680, y: 830, r: 36 }, { x: 680, y: 1000, r: 36 }, { x: 680, y: 1170, r: 36 }],
      generators: [{ x: 470, y: 640 }, { x: 470, y: 1360 }],
      floodlights: [
        { x: 640, y: 620, gen: 0, aim: -1.2 }, { x: 900, y: 640, gen: 0, aim: -0.7 },
        { x: 1060, y: 840, gen: 0, aim: -0.2 }, { x: 270, y: 620, gen: 0, aim: -2.2 },
        { x: 1060, y: 1160, gen: 1, aim: 0.2 }, { x: 900, y: 1360, gen: 1, aim: 0.7 },
        { x: 640, y: 1380, gen: 1, aim: 1.2 }, { x: 270, y: 1380, gen: 1, aim: 2.2 },
      ],
      // The yard's fence line: north and south sides with a gate gap each, the
      // east side with the main gate (where the road comes in) between two lines.
      barricades: [
        { x0: 280, y0: 580, x1: 760, y1: 580 }, { x0: 880, y0: 580, x1: 1100, y1: 680 },
        { x0: 1100, y0: 760, x1: 1100, y1: 920 }, { x0: 1100, y0: 1080, x1: 1100, y1: 1240 },
        { x0: 880, y0: 1420, x1: 1100, y1: 1320 }, { x0: 280, y0: 1420, x1: 760, y1: 1420 },
      ],
      repairYard: { x: 420, y: 1000, r: 90 },
      yard: { x: 670, y: 1000, r: 430 },
      spawns: [
        { x: 560, y: 1000, angle: 0 }, { x: 560, y: 900, angle: 0 }, { x: 560, y: 1100, angle: 0 },
        { x: 860, y: 1000, angle: 0 }, { x: 820, y: 880, angle: 0 }, { x: 820, y: 1120, angle: 0 }, { x: 960, y: 1000, angle: 0 },
      ],
      enemyEdges: [
        { edge: 'north', from: 1000, to: 2900 }, { edge: 'east', from: 100, to: 1900 }, { edge: 'south', from: 1000, to: 2900 },
      ],
      enemySpawns: [
        { x: 1400, y: 60, edge: 'north' }, { x: 2000, y: 60, edge: 'north' }, { x: 2750, y: 60, edge: 'north' },
        { x: 2940, y: 500, edge: 'east' }, { x: 2940, y: 1000, edge: 'east' }, { x: 2940, y: 1500, edge: 'east' },
        { x: 1400, y: 1940, edge: 'south' }, { x: 2000, y: 1940, edge: 'south' }, { x: 2750, y: 1940, edge: 'south' },
      ],
      routes: {
        north: [{ x: 2000, y: 80 }, { x: 1980, y: 700 }, { x: 1500, y: 960 }, { x: 1170, y: 1000 }],
        east: [{ x: 2920, y: 1000 }, { x: 2300, y: 1050 }, { x: 1500, y: 1000 }, { x: 1170, y: 1000 }],
        south: [{ x: 2000, y: 1920 }, { x: 1980, y: 1300 }, { x: 1500, y: 1040 }, { x: 1170, y: 1000 }],
      },
      flyerZone: { x: 1300, y: 640, w: 1000, h: 520 },
    },
  };

  const MAPS = { holloway: MAP, quarry: QUARRY, otterbrook: OTTERBROOK, vellmarch: VELLMARCH, thistledown: THISTLEDOWN };
  // Maps you can pick for team battles (in the garage's order), and for Harvest Night.
  const TEAM_MAPS = ['holloway', 'otterbrook', 'vellmarch'];
  const HARVEST_MAPS = ['holloway', 'thistledown'];

  // Team composition, mirrored for both sides.
  const COMPOSITION = ['light', 'medium', 'medium', 'heavy', 'td'];

  const tankById = {};
  // Tanks of each class, per tier. Battles use one tier (the player's tank's).
  const byTier = { 1: { light: [], medium: [], heavy: [], td: [] }, 2: { light: [], medium: [], heavy: [], td: [] } };
  for (const t of TANKS) {
    tankById[t.id] = t;
    byTier[t.tier][t.cls].push(t);
  }
  const tanksByClass = byTier[1];
  const tanksOfTier = (tier) => TANKS.filter((t) => t.tier === (tier || 1));
  const TIERS = [1, 2];
  const TIER_LABEL = { 1: 'Tier I', 2: 'Tier II' };

  // Damage a minute if every round hits and gets through: a machine gun's belt
  // cycle, a flamethrower's fuel cycle at full effect, or one shell per reload.
  function dpm(t) {
    if (t.weapon === 'mg') return (t.magazine * t.dmg * 60) / (t.magazine * t.fireInterval + t.reload);
    if (t.weapon === 'flame') return (t.dps * t.fuel * 60) / (t.fuel + t.reload);
    return (t.dmg / t.reload) * 60;
  }

  const CLASSES = ['light', 'medium', 'heavy', 'td'];

  // ---- Mayhem rules --------------------------------------------------------------
  // Every tank has one active ability (Q, or the button left of FIRE) and one
  // passive, fixed by its model. dur/cd: seconds active and seconds to recharge
  // after it ends. See the README's Mayhem section.
  const ABILITIES = {
    afterburner: {
      kind: 'active', name: 'Afterburner', dur: 15, cd: 30, speed: 2, accel: 5, trackGuard: 15, burnout: 4,
      desc: 'Engine power ×5 and top speed ×2 for 15 s. Tracks are 15 times tougher: a hit that would break them does so only 1 time in 15. When it ends the engine overheats (half speed for 4 s). Recharges in 30 s.',
    },
    mirage: {
      kind: 'active', name: 'Mirage', dur: 10, cd: 45, speed: 2, accel: 5,
      desc: 'Invisible to enemies for 10 s, even up close and on their minimap, with engine power ×5 and top speed ×2. Firing, ramming or taking damage ends it. Recharges in 45 s.',
    },
    bullseye: {
      kind: 'active', name: 'Bullseye', dur: 10, cd: 30, bonus: 1.5,
      desc: 'Marks one spotted enemy (your locked or aimed target, or the one nearest the cursor): it takes +50% damage from you and your team for 10 s. One mark per enemy. While it is on, enemies know where you are (you show on their minimap). Ends early if your team loses sight of the target. Recharges in 30 s.',
    },
    berserk: {
      kind: 'active', name: 'Berserk', dur: 20, cd: 30, dmg: 1.5, hpCost: 0.15,
      desc: '+50% to all damage you deal for 20 s, but 15% of your maximum HP is held back while it is on (you get it back at the end if you survive). Needs more HP than that. Recharges in 30 s.',
    },
    dash: {
      kind: 'active', name: 'Dash', dur: 0, cd: 15, dist: 300,
      desc: 'Instantly jumps 300 px along your hull: backwards while you reverse, otherwise forwards. Stops short of buildings, rocks and tanks. Not while your tracks or engine are damaged. Recharges in 15 s.',
    },
    wolfpack: {
      kind: 'passive', name: 'Wolfpack', radius: 300, max: 3, per: 0.2,
      desc: '+20% reload speed, aiming speed and view range for each living teammate within 300 px (up to three: +60%). Does nothing in free-for-all.',
    },
    scavenger: {
      kind: 'passive', name: 'Scavenger', share: 0.25, repair: 0.6, repairCd: 10,
      desc: 'Heals you by 25% of the damage you deal. Touching a damaged teammate repairs it by 60% of your usual hit, once every 10 s.',
    },
    phantom: {
      kind: 'passive', name: 'Phantom', linger: 0.25,
      desc: 'The moment enemies lose direct sight of you, you vanish for them (other tanks stay visible for 1.5 s). Your Spotted lamp stays lit exactly while you are seen.',
    },
    bulldozer: {
      kind: 'passive', name: 'Bulldozer', dealt: 1.75, taken: 0.35,
      desc: '+75% ramming damage dealt and -65% ramming damage taken.',
    },
    deflector: {
      kind: 'passive', name: 'Deflector', cut: 0.3, over: 0.05, cd: 15, first: 15,
      desc: 'Cuts the next shot or ram that would take more than 5% of your maximum HP by 30%, then recharges for 15 s. First ready 15 s into the battle.',
    },
  };
  // Each tank's [active, passive]. Every tank of a class has a different pair.
  const MAYHEM_PAIRS = {
    kestrel: ['afterburner', 'phantom'], marten: ['bullseye', 'wolfpack'],
    harrier: ['mirage', 'phantom'], vespid: ['dash', 'scavenger'],
    warden: ['berserk', 'wolfpack'], lancer: ['afterburner', 'deflector'],
    sentinel: ['mirage', 'wolfpack'], pyre: ['dash', 'scavenger'],
    bastion: ['bullseye', 'deflector'], ironside: ['afterburner', 'bulldozer'],
    monolith: ['berserk', 'bulldozer'], bulwark: ['dash', 'bulldozer'],
    stalker: ['dash', 'phantom'], hammer: ['berserk', 'deflector'],
    tempest: ['bullseye', 'scavenger'], leviathan: ['mirage', 'phantom'],
  };
  // A tank's usual hit, for Scavenger repairs: one shell, a ten-round burst, or a second of flame.
  const usualHit = (t) => (t.weapon === 'mg' ? t.dmg * 10 : t.weapon === 'flame' ? t.dps : t.dmg);

  SS.data = { TANKS, CLASS_LABEL, BOT_NAMES, MAP, QUARRY, MAPS, TEAM_MAPS, HARVEST_MAPS, COMPOSITION, CLASSES, tankById, tanksByClass, byTier, tanksOfTier, TIERS, TIER_LABEL, dpm, ABILITIES, MAYHEM_PAIRS, usualHit, STATS_BEFORE_REV2, statsBeforeRev2 };
})();
