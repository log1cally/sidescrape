// The Yield: every number for Harvest Night lives here (YIELD_SPEC.md sections
// 2 to 4). Roles, elites and bosses are data entries; the code in the other
// src/yield files is capabilities (abilities, considerations, actions) that
// these entries switch on. Units match src/data.js: px, px/s, deg/s, mm, tonnes.
(function () {
  'use strict';
  const SS = globalThis.SS;

  // ---- Roles --------------------------------------------------------------------
  // Each ability: kind (the capability class in abilities.js), type of damage,
  // wind-up / active / recovery / cooldown in seconds, and its telegraph shape.
  // Actions are scored by the brain: weight x the product of the considerations,
  // each [input, curve, a, b] (curves: step, rising, falling, bell).
  const ROLES = {
    rusher: {
      id: 'rusher', name: 'Rusher', family: 'machine', cost: 1, pack: [4, 6],
      hp: 180, armour: { front: 25, side: 20, rear: 15 }, shape: 'circle', len: 24, wid: 24, mass: 3,
      speed: 150, turn: 240, view: 450, camo: 0.35, carrier: true, soft: true, rammedDies: true,
      abilities: [
        { id: 'lunge', kind: 'lunge', type: 'contact', windup: 0.4, active: 0.35, recovery: 0.6, cooldown: 1.5,
          range: 80, damage: 40, telegraph: { shape: 'line', sound: 'rotor' } },
      ],
      targets: ['isolatedTank', 'silo'],
      slots: { ring: 55, count: 6, maxSimultaneous: 2 },
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'grabCrate', weight: 1.6, considerations: [['notCarrying', 'step'], ['crateDist', 'falling', 0, 160]] },
        { id: 'approach', considerations: [['hasTarget', 'step'], ['distToTarget', 'rising', 150, 400]] },
        { id: 'takeSlot', weight: 1.1, considerations: [['hasTarget', 'step'], ['distToTarget', 'falling', 150, 400]] },
        { id: 'lunge', weight: 2, considerations: [['inSlot', 'step'], ['abilityReady:lunge', 'step'], ['lungeBudget', 'step']] },
        { id: 'raid', weight: 0.5, considerations: [['notCarrying', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'The most isolated tank', counters: ['Stay within 250 px of a teammate', 'Machine guns, flame and ramming shred packs'] },
    },
    brute: {
      id: 'brute', name: 'Brute', family: 'machine', cost: 6,
      hp: 2200, armour: { front: 160, side: 90, rear: 50 }, len: 56, wid: 40, mass: 90,
      speed: 55, turn: 50, view: 420, camo: 0.05, carrier: true, big: true,
      abilities: [
        { id: 'charge', kind: 'charge', type: 'contact', windup: 1.2, recovery: 1.5, cooldown: 7,
          range: 500, speed: 260, damage: 300, ramScale: 0.1, knock: 120, track: 3.5, barricadeDamage: 1200, stun: 2.5, stunRear: 20,
          telegraph: { shape: 'line', sound: 'stamp' } },
        { id: 'slam', kind: 'slam', type: 'contact', windup: 0.6, active: 0.1, recovery: 0.6, cooldown: 4,
          radius: 60, damage: 120, telegraph: { shape: 'ring', sound: 'stamp' } },
      ],
      targets: ['barricade', 'frontTank', 'silo'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'slam', weight: 2.2, considerations: [['tankWithin:70', 'step'], ['abilityReady:slam', 'step']] },
        { id: 'charge', weight: 2, considerations: [['hasTarget', 'step'], ['chargeLine:charge', 'step'], ['abilityReady:charge', 'step']] },
        { id: 'approach', considerations: [['hasTarget', 'step']] },
        { id: 'raid', weight: 0.6, considerations: [['notCarrying', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'Barricades, then the front-line tank', counters: ['Dodge sideways off the red line', 'Bait it into rocks, then shoot its open rear'] },
    },
    spitter: {
      id: 'spitter', name: 'Spitter', family: 'machine', cost: 3,
      hp: 700, armour: { front: 40, side: 25, rear: 20 }, len: 40, wid: 28, mass: 12,
      speed: 95, turn: 90, view: 600, camo: 0.3, heistCarrier: true,
      abilities: [
        { id: 'lob', kind: 'lob', type: 'acid', windup: 0.8, flight: 0.9, recovery: 0.4, cooldown: 4, rangeMin: 250, range: 650,
          radius: 60, puddleTime: 5, dps: 30, siloHit: 150, telegraph: { shape: 'circle', sound: 'hiss' } },
      ],
      targets: ['clusterSpot', 'silo'],
      keep: [450, 600], kiteAt: 300,
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'kite', weight: 1.8, considerations: [['nearestTank', 'falling', 300, 420]] },
        { id: 'lob', weight: 2, considerations: [['abilityReady:lob', 'step'], ['lobInRange', 'step'], ['unlit', 'step']] },
        { id: 'holdRange', considerations: [['hasTarget', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'The silos, then clustered tanks', counters: ['Close the gap: its sides are thin', 'Drive out of the green circle'] },
    },
    bomber: {
      id: 'bomber', name: 'Bomber', family: 'machine', cost: 2,
      hp: 300, armour: { front: 15, side: 15, rear: 15 }, len: 26, wid: 20, mass: 4,
      speed: 165, turn: 200, view: 400, camo: 0.4, darkRoute: true, heistCarrier: true, rammedBlast: true,
      abilities: [
        { id: 'detonate', kind: 'detonate', type: 'blast', windup: 0.6, recovery: 0, cooldown: 99,
          trigger: 70, radius: 110, damage: 450, telegraph: { shape: 'ring', sound: 'beep' } },
      ],
      deathBlast: { chance: 0.5, power: 0.5, fuse: 0.4 },
      targets: ['campingTank', 'power', 'silo', 'barricade'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'detonate', weight: 3, considerations: [['distToTarget', 'falling', 60, 80], ['abilityReady:detonate', 'step']] },
        { id: 'approach', considerations: [['hasTarget', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'Tanks that sit still, then the power', counters: ['Shoot it early: one medium shell kills it', 'Keep moving and keep spread out'] },
    },
    screamer: {
      id: 'screamer', name: 'Screamer', family: 'machine', cost: 3,
      hp: 450, armour: { front: 20, side: 15, rear: 10 }, len: 30, wid: 22, mass: 6,
      speed: 135, turn: 160, view: 700, camo: 0.5, heistCarrier: true,
      abilities: [
        { id: 'scream', kind: 'scream', type: 'none', windup: 2.5, recovery: 0.5, cooldown: 20, radius: 700, reveal: 12, call: 6, packs: 1,
          stun: 1, telegraph: { shape: 'channel', sound: 'siren' } },
      ],
      targets: ['weakSector'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'flee', weight: 1.6, considerations: [['nearestTank', 'falling', 300, 450]] },
        { id: 'scream', weight: 2, considerations: [['atScreamPoint', 'step'], ['abilityReady:scream', 'step']] },
        { id: 'travel', considerations: [['always', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'The weakest side of the base', counters: ['Hit it during the scream to cancel it', 'A light tank on picket spots it early'] },
    },
    sapper: {
      id: 'sapper', name: 'Sapper', family: 'machine', cost: 4,
      hp: 800, armour: { front: 60, side: 40, rear: 30 }, len: 38, wid: 30, mass: 14,
      speed: 95, turn: 80, view: 400, camo: 0.6, darkRoute: true, heistCarrier: true,
      abilities: [
        { id: 'drill', kind: 'drill', type: 'contact', windup: 0.8, recovery: 0.3, cooldown: 0.5, structDps: 90, tankDps: 30,
          telegraph: { shape: 'ring', sound: 'grind' } },
      ],
      targets: ['generator', 'light', 'silo'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'hide', weight: 3, considerations: [['hiding', 'step']] },
        { id: 'drill', weight: 2, considerations: [['atStructure', 'step']] },
        { id: 'approach', considerations: [['hasTarget', 'step']] },
      ],
      retreatAt: 0.3, hideTime: 8,
      note: { wants: 'The generators, then the lights', counters: ['Leave one tank guarding the generators', 'Kill it on the way in: its route is predictable'] },
    },
    lurker: {
      id: 'lurker', name: 'Lurker', family: 'machine', cost: 5,
      hp: 1100, armour: { front: 90, side: 50, rear: 30 }, len: 44, wid: 30, mass: 20,
      speed: 110, turn: 120, view: 450, camo: 0.4, bushCamo: 0.75, darkRoute: true, avoidLight: true, heistCarrier: true,
      gun: { pen: 200, dmg: 380, reload: 9, shellSpeed: 1400, disp: 0.008, range: 300, arc: 12 },
      abilities: [
        { id: 'harpoon', kind: 'harpoon', type: 'shell', windup: 0.5, recovery: 0.2, cooldown: 9, range: 300, track: 3.5,
          burst: 1, burstSpeed: 200, telegraph: { shape: 'glint', sound: 'click' } },
      ],
      targets: ['loneTank'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'burst', weight: 3, considerations: [['bursting', 'step']] },
        { id: 'harpoon', weight: 2.5, considerations: [['inBush', 'step'], ['harpoonShot', 'step'], ['abilityReady:harpoon', 'step']] },
        { id: 'ambush', weight: 1.2, considerations: [['atAmbushBush', 'step']] },
        { id: 'gotoBush', considerations: [['always', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'A lone tank outside the light', counters: ['Move in pairs and stay in the light', 'Watch for the glint: turn your front to it'] },
    },
    shieldbearer: {
      id: 'shieldbearer', name: 'Shieldbearer', family: 'machine', cost: 7,
      hp: 1800, armour: { front: 320, side: 70, rear: 40 }, len: 52, wid: 44, mass: 70,
      speed: 45, turn: 40, view: 450, camo: 0.05, big: true,
      shield: { width: 70, offset: 8, arc: 100 },
      escorts: 6, escortRoles: ['rusher', 'spitter', 'bomber'],
      abilities: [
        { id: 'bash', kind: 'slam', type: 'contact', windup: 0.5, active: 0.1, recovery: 0.5, cooldown: 3,
          radius: 50, front: true, damage: 150, telegraph: { shape: 'ring', sound: 'clank' } },
      ],
      targets: ['gunline', 'silo'],
      actions: [
        { id: 'bash', weight: 2.2, considerations: [['tankInFront:60', 'step'], ['abilityReady:bash', 'step']] },
        { id: 'shieldWalk', considerations: [['always', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'The team\'s strongest gun', counters: ['Flank it: its 70 mm sides fall to any gun', 'Blast damage goes round the shield'] },
    },
    burrower: {
      id: 'burrower', name: 'Burrower', family: 'machine', cost: 5,
      hp: 1000, armour: { front: 80, side: 60, rear: 40 }, len: 40, wid: 32, mass: 18,
      speed: 85, burrowSpeed: 70, turn: 90, view: 350, camo: 0.2, carrier: true, darkRoute: true,
      abilities: [
        { id: 'surface', kind: 'surface', type: 'none', windup: 1.5, recovery: 0.5, cooldown: 99, telegraph: { shape: 'cracks', sound: 'rumble' } },
        { id: 'drill', kind: 'drill', type: 'contact', windup: 0.8, recovery: 0.3, cooldown: 0.5, structDps: 60, tankDps: 0,
          telegraph: { shape: 'ring', sound: 'grind' } },
      ],
      forceSurface: 150, tremorSeen: 400, surfaceStun: 1,
      targets: ['burrowSilo'],
      actions: [
        { id: 'carry', weight: 4, considerations: [['carrying', 'step']] },
        { id: 'burrow', weight: 3, considerations: [['burrowed', 'step']] },
        { id: 'drill', weight: 1.5, considerations: [['atStructure', 'step'], ['noExit', 'step']] },
        { id: 'raid', considerations: [['always', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'A silo, from underground', counters: ['Keep one tank at home', 'Drive over its tremor trail to force it up'] },
    },
    hive: {
      id: 'hive', name: 'Hive seed', family: 'grown', cost: 6,
      hp: 600, armour: { front: 20, side: 20, rear: 20 }, shape: 'circle', len: 30, wid: 30, mass: 8,
      speed: 120, turn: 180, view: 400, camo: 0.1, flies: true, flameDouble: true,
      nest: { hp: 2500, armour: 60, len: 70, wid: 70, rootTime: 8, every: 12, spawn: 2, maxAlive: 8, coreOpen: 1.5, coreArmour: 10, coreMult: 2 },
      rootRange: [600, 1000],
      abilities: [
        { id: 'root', kind: 'root', type: 'none', windup: 8, recovery: 0, cooldown: 99, telegraph: { shape: 'channel', sound: 'pulse' } },
        { id: 'spawn', kind: 'spawn', type: 'none', windup: 1.5, recovery: 0, cooldown: 10.5, telegraph: { shape: 'none', sound: 'pulse' } },
      ],
      targets: ['rootSpot'],
      actions: [
        { id: 'nest', weight: 3, considerations: [['rooted', 'step']] },
        { id: 'root', weight: 2, considerations: [['atRootSpot', 'step']] },
        { id: 'fly', considerations: [['always', 'step']] },
      ],
      retreatAt: 0,
      note: { wants: 'Open ground near the base', counters: ['Kill it in the 8 s before it roots', 'Burn it, or shoot the core while it opens'] },
    },
    // Not bought by the director: what the Reaper's seed pods hatch from.
    pod: {
      id: 'pod', name: 'Seed pod', family: 'grown', cost: 0, internal: true,
      hp: 100, armour: { front: 10, side: 10, rear: 10 }, shape: 'circle', len: 18, wid: 18, mass: 2,
      speed: 0, turn: 0, view: 200, camo: 0, flameDouble: true, hatch: { time: 6, rushers: 3 },
      abilities: [
        { id: 'hatch', kind: 'hatch', type: 'none', windup: 6, recovery: 0, cooldown: 99, telegraph: { shape: 'circle', sound: 'pulse' } },
      ],
      targets: [],
      actions: [{ id: 'hatch', considerations: [['always', 'step']] }],
      retreatAt: 0,
      note: { wants: 'To hatch', counters: ['Shoot the pods before they hatch', 'Each one becomes three Rushers'] },
    },
  };

  // ---- Elites -------------------------------------------------------------------
  // Any role can come as an elite: 1.25x scale, gold tint, +60% HP, +30 mm on
  // every face, 1.5x the points. These four also get an extra ability.
  const ELITE = { scale: 1.25, hp: 1.6, armour: 30, cost: 1.5 };
  const ELITE_EXTRAS = {
    alpha: { id: 'alpha', role: 'rusher', name: 'Alpha Rusher', packSpeed: 1.2, note: 'Leads a pack: faster, and they lunge together on its signal' },
    drummer: { id: 'drummer', role: 'rusher', name: 'Drummer', aura: 250, auraSpeed: 1.25, note: 'Yield near it move 25% faster' },
    bloated: { id: 'bloated', role: 'brute', name: 'Bloated Brute', trail: true, deathPuddle: 120, note: 'Its charge leaves acid; it bursts into acid on death' },
    matriarch: { id: 'matriarch', role: 'screamer', name: 'Screamer Matriarch', windup: 3.5, radius: 900, packs: 2, note: 'A longer scream that reveals to 900 px and calls two packs' },
  };

  // ---- Bosses -------------------------------------------------------------------
  const BOSSES = {
    reaper: {
      id: 'reaper', name: 'The Reaper', family: 'machine', boss: true,
      hp: 14000, armour: { front: 250, side: 110, rear: 70 }, len: 160, wid: 100, mass: 400,
      speed: 50, turn: 30, view: 700, camo: 0,
      abilities: [
        { id: 'charge', kind: 'charge', type: 'contact', windup: 1.5, recovery: 1, cooldown: 8, range: 900, speed: 300, damage: 600,
          ramScale: 0, knock: 150, track: 3.5, barricadeDamage: 99999, stun: 4, stall: true, reverseWindup: 0.8,
          telegraph: { shape: 'line', sound: 'reaper' } },
        { id: 'harvest', kind: 'drill', type: 'contact', windup: 1, recovery: 0.5, cooldown: 0.5, structDps: 150, tankDps: 60,
          telegraph: { shape: 'ring', sound: 'grind' } },
      ],
      seedLine: { pods: 6 },
      phases: [
        { from: 1.0, name: 'Phase 1', note: 'A charge every 8 s' },
        { from: 0.6, name: 'Phase 2', note: 'Double charge: it reverses straight back', double: true },
        { from: 0.3, name: 'Phase 3', note: 'Each charge drops seed pods', double: true, seeds: true },
      ],
      targets: ['chargeTank', 'bossSilo', 'anyTank'],
      actions: [
        { id: 'charge', weight: 2, considerations: [['hasTarget', 'step'], ['chargeLine:charge', 'step'], ['abilityReady:charge', 'step']] },
        { id: 'drill', weight: 1.5, considerations: [['atStructure', 'step']] },
        { id: 'approach', considerations: [['always', 'step']] },
      ],
      note: { wants: 'The harvest itself', counters: ['Stand in front of rocks so the charge stalls, then hit its sides', 'Dodge at right angles to the line'] },
    },
    bloat: {
      id: 'bloat', name: 'The Bloat', family: 'machine', boss: true,
      hp: 9000, armour: { front: 90, side: 70, rear: 50 }, len: 140, wid: 110, mass: 300,
      speed: 30, turn: 25, view: 600, camo: 0,
      sacs: { hp: 600, mult: 2, puddle: 100 },
      abilities: [
        { id: 'spray', kind: 'spray', type: 'acid', windup: 1, active: 0.4, recovery: 0.6, cooldown: 6, range: 250, cone: 30, damage: 120,
          telegraph: { shape: 'cone', sound: 'hiss' } },
        { id: 'slam', kind: 'slam', type: 'contact', windup: 0.6, active: 0.1, recovery: 0.6, cooldown: 3, radius: 80, damage: 200,
          telegraph: { shape: 'ring', sound: 'stamp' } },
        { id: 'harvest', kind: 'drill', type: 'contact', windup: 1, recovery: 0.5, cooldown: 0.5, structDps: 120, tankDps: 0,
          telegraph: { shape: 'ring', sound: 'grind' } },
      ],
      bombers: { every: 10, count: 2 },
      split: { at: 0.33, share: 0.25, speed: 45, scale: 0.72 },
      deathBurst: 300,
      phases: [
        { from: 1.0, name: 'Phase 1', note: 'Spray and slam' },
        { from: 0.66, name: 'Phase 2', note: 'Bombers burst from its back', bombers: true },
        { from: 0.33, name: 'Phase 3', note: 'It splits in two', bombers: true, split: true },
      ],
      targets: ['bossSilo', 'anyTank'],
      actions: [
        { id: 'slam', weight: 2.2, considerations: [['tankWithin:90', 'step'], ['abilityReady:slam', 'step']] },
        { id: 'spray', weight: 2, considerations: [['sprayTarget', 'step'], ['abilityReady:spray', 'step']] },
        { id: 'drill', weight: 1.5, considerations: [['atStructure', 'step']] },
        { id: 'approach', considerations: [['always', 'step']] },
      ],
      note: { wants: 'The silos, in a straight line', counters: ['Kill it away from the silos', 'Shoot the acid sacs on its sides and rear'] },
    },
  };

  // ---- The base ------------------------------------------------------------------
  // Holloway Crossing's west half. Top-left x, y, w, h for rects; posts are centres.
  // The silos stand on a concrete pad (Burrowers can't surface on paving).
  const LAYOUT = {
    map: 'holloway',
    yard: { x: 330, y: 1000, r: 150 },
    pad: { x: 40, y: 790, w: 200, h: 420 },
    silos: { 3: [[130, 870], [130, 1000], [130, 1130]], 2: [[130, 935], [130, 1065]] },
    siloSize: 58,
    gens: { 2: [[290, 690], [290, 1310]], 1: [[290, 690]] },
    genSize: [48, 38],
    // Four floodlights per generator, in generator order.
    lights: { 2: [[140, 620], [420, 560], [650, 760], [380, 860], [140, 1380], [420, 1440], [650, 1240], [380, 1140]],
      1: [[200, 600], [640, 800], [640, 1200], [200, 1400]] },
    lightSize: 16,
    barricades: [
      [240, 455, 150, 40], [575, 590, 40, 120], [740, 800, 40, 130],
      [740, 1070, 40, 130], [575, 1290, 40, 120], [240, 1505, 150, 40],
    ],
    // Player spawns in the repair yard, in slot order.
    spawns: [[365, 1000], [300, 915], [300, 1085], [430, 925], [430, 1075], [245, 1000], [480, 1000]],
    // Where the Yield come from and go to.
    edges: ['north', 'south', 'east'],
    allEdges: ['north', 'south', 'east', 'west'],
  };

  // A layout from a map's own Harvest Night anchors (`def.harvest` in src/data.js), in
  // the same format as LAYOUT above:
  // - the repair yard becomes `yard` (at least 120 px across, like Holloway's);
  // - the paved farmyard is the `pad`;
  // - two silos (a team of 1 or 2) sit midway between the three silo spots;
  // - one generator keeps four floodlights spread round the farm;
  // - barricade lines become 40 px rectangles, a diagonal one as two steps;
  // - `edgeSpan` keeps spawns and exits to the stretch of each edge the map allows.
  function layoutFromAnchors(def) {
    const A = def.harvest, P = (p) => [p.x, p.y];
    const s3 = A.silos.map(P);
    const s2 = [[s3[0][0], (s3[0][1] + s3[1][1]) / 2], [s3[2][0], (s3[1][1] + s3[2][1]) / 2]];
    const fl = A.floodlights.slice().sort((a, b) => a.gen - b.gen).map(P);
    const T = 40, bars = [];
    const bar = (x0, y0, x1, y1) => {
      if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) bars.push([Math.min(x0, x1), (y0 + y1) / 2 - T / 2, Math.abs(x1 - x0), T]);
      else bars.push([(x0 + x1) / 2 - T / 2, Math.min(y0, y1), T, Math.abs(y1 - y0)]);
    };
    for (const b of A.barricades) {
      if (b.x0 === b.x1 || b.y0 === b.y1) bar(b.x0, b.y0, b.x1, b.y1);
      else {
        const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        bar(b.x0, b.y0, mx, my);
        bar(mx, my, b.x1, b.y1);
      }
    }
    const pv = (def.paved || [])[0];
    const edgeSpan = {};
    for (const e of A.enemyEdges) edgeSpan[e.edge] = [e.from, e.to];
    const edges = A.enemyEdges.map((e) => e.edge);
    return {
      map: def.id,
      yard: { x: A.repairYard.x, y: A.repairYard.y, r: Math.max(120, A.repairYard.r) },
      pad: pv ? { x: pv.x, y: pv.y, w: pv.w, h: pv.h } : { x: s3[0][0] - 60, y: s3[0][1] - 60, w: 120, h: s3[2][1] - s3[0][1] + 120 },
      silos: { 3: s3, 2: s2 },
      siloSize: Math.round(A.silos[0].r * 2),
      gens: { 2: A.generators.map(P), 1: [P(A.generators[0])] },
      genSize: [48, 38],
      lights: { 2: fl, 1: [fl[0], fl[2], fl[4], fl[6]] },
      lightSize: 16,
      barricades: bars,
      spawns: A.spawns.map(P),
      edges,
      allEdges: edges.includes('west') ? edges : [...edges, 'west'],
      edgeSpan,
    };
  }

  // Layouts by map id: Harvest Night reads opts.harvestMap and falls back to Holloway.
  const LAYOUTS = { holloway: LAYOUT };
  for (const id of SS.data.HARVEST_MAPS || []) {
    const def = SS.data.MAPS[id];
    if (!LAYOUTS[id] && def && def.harvest) LAYOUTS[id] = layoutFromAnchors(def);
  }
  const layoutFor = (id) => LAYOUTS[id] || LAYOUTS.holloway;

  const STRUCTS = {
    silo: { hp: 3000, crates: 4 },
    gen: { hp: 2500, restoreTime: 6, restoreDist: 60, restoreTo: 0.4 },
    light: { hp: 400, radius: 300, restoreTime: 6, restoreDist: 60, restoreTo: 0.4 },
    barricade: { hp: 1200 },
  };

  // ---- Rules of the night ------------------------------------------------------------
  const RULES = {
    lightSlow: 0.7, lightDamage: 0.8,
    carrierSpeed: 0.8, crateGrab: 30, crateReturn: 1.5, crateReturnDist: 40, siloLoad: 1,
    contactFace: { front: 0.6, side: 1.0, rear: 1.4 },
    acidArmour: 0.7, acidLinger: 6,
    blastEdge: 0.3, blastArmour: 0.5, blastTrack: 0.5,
    respawns: 2, respawnHp: 0.5, lastWaveRespawn: 30,
    repair: 0.25, repairTime: 8,
    lull: 20, firstLull: 15, spawnWindow: 90, waveCap: 150, withdrawTime: 30,
    mutation: 0.5, maxMutants: 6, maxBrood: 24,
    nightCap: 2400,
  };

  // ---- The director ----------------------------------------------------------------
  const WAVES = [
    { type: 'probe', label: 'Probe', budget: 12, roles: ['rusher', 'spitter'] },
    { type: 'probe', label: 'Probe', budget: 14, roles: ['bomber'] },
    { type: 'raid', label: 'Raid', budget: 30, roles: ['brute', 'screamer'] },
    { type: 'event', label: 'Event', budget: 26, roles: ['hive'] },
    { type: 'raid', label: 'Raid', budget: 34, roles: ['sapper', 'lurker'] },
    { type: 'raid', label: 'Raid', budget: 38, roles: ['shieldbearer', 'burrower'] },
    { type: 'boss', label: 'Boss', budget: 14, roles: [] },
  ];
  const WAVE_GROWTH = 0.08;

  // Enemy level -> director multipliers. The ally level sets your bots.
  const DIFFICULTY = {
    easy: { budget: 0.7, elites: 0, windup: 1.3, bossHp: 0.7, react: 0.6 },
    normal: { budget: 1.0, elites: 1, windup: 1.0, bossHp: 1.0, react: 0.4 },
    hard: { budget: 1.3, elites: 2, windup: 1.0, bossHp: 1.3, react: 0.25 },
    insane: { budget: 1.6, elites: 3, windup: 0.85, bossHp: 1.6, react: 0.15 },
  };
  const MIN_WINDUP = 0.3;

  // Balance knobs found with tools/harvest.js (on top of the spec's multipliers above):
  // the Yield's damage and hit points (bosses excepted) and the wave budgets, by enemy
  // level, plus a budget factor by team size. 1 everywhere is the spec's first values.
  const TUNING = {
    level: {
      easy: { damage: 0.4, hp: 0.75, budget: 0.75 },
      normal: { damage: 0.55, hp: 0.85, budget: 0.8 },
      // Hard: damage 0.7 -> 0.6 and budget 0.78 -> 0.75 (22 Nov 2026). The 20 Nov rebalance
      // (quicker reloads, longer ranges, 6 s spots) and the 21 Nov bot changes had left Hard
      // at 29-35% of nights won, under its 35-55% band; this measured 46% (112 fresh nights).
      hard: { damage: 0.6, hp: 0.9, budget: 0.75 },
      insane: { damage: 0.75, hp: 0.95, budget: 0.75 },
    },
    size: { 1: 0.4, 2: 0.5, 3: 0.8, 4: 1, 5: 1.05, 6: 1.15, 7: 1.2 },
  };

  const TEAM_SIZE = {
    1: { budget: 0.35, bossHp: 0.3, silos: 2, gens: 1, elites: -1, pack: [3, 4] },
    2: { budget: 0.55, bossHp: 0.4, silos: 2, gens: 1, elites: -1, pack: [3, 4] },
    3: { budget: 0.7, bossHp: 0.6, silos: 3, gens: 2, elites: 0, pack: [4, 6] },
    4: { budget: 0.85, bossHp: 0.8, silos: 3, gens: 2, elites: 0, pack: [4, 6] },
    5: { budget: 1.0, bossHp: 1.0, silos: 3, gens: 2, elites: 0, pack: [4, 6] },
    6: { budget: 1.15, bossHp: 1.2, silos: 3, gens: 2, elites: 1, pack: [5, 7] },
    7: { budget: 1.3, bossHp: 1.4, silos: 3, gens: 2, elites: 1, pack: [5, 7] },
  };
  // AI fill order for the player's side; the human takes the first slot of its class.
  const FILL_ORDER = ['heavy', 'medium', 'light', 'td', 'medium', 'heavy', 'light'];

  const DIRECTOR = {
    reserveShare: 0.3,        // of each wave's budget, kept back for the scream calls and the team reading
    maxShare: 0.4,            // of a wave's points on one role
    group: [3, 8],            // points per spawn group
    every: [8, 15],           // seconds between spawn groups
    surprise: 0.2,
    topBoost: 3, otherWeight: 0.35, newBoost: 2,
    spawnMinDist: 900,
    readEvery: 10, tensionEvery: 1,
    tensionHigh: 75, tensionHighFor: 15, tensionResume: 50, tensionLow: 25, tensionLowFor: 20,
    hurtingHold: 15,
    nests: 2, nestsLarge: 3,
    weights: { rusher: 1, spitter: 1, bomber: 1, brute: 1, screamer: 0.7, hive: 0.8, sapper: 0.9, lurker: 0.8, shieldbearer: 0.8, burrower: 0.8 },
    signalBoost: 1.8,
    signals: {
      camping: ['bomber', 'spitter', 'lurker'],
      spread: ['rusher', 'screamer', 'lurker'],
      gunline: ['shieldbearer', 'brute'],
      away: ['burrower', 'sapper', 'rusher', 'brute'],
    },
  };

  const EVENTS = {
    blackout: { id: 'blackout', name: 'Blackout', note: 'Every floodlight is off for the wave' },
    fog: { id: 'fog', name: 'Fog', note: 'View ranges are 60% of normal', view: 0.6 },
    alledges: { id: 'alledges', name: 'All edges', note: 'They come from every side' },
    heist: { id: 'heist', name: 'Heist', note: 'Every unit goes for the crates' },
  };

  // Your bots against the Yield: telegraph reaction delay by their level.
  const ALLY = {
    react: { easy: 0.6, normal: 0.4, hard: 0.25, insane: 0.15 },
    engage: 900,
  };

  // Impossible (the team-battle level trained by self-play) isn't tuned for Harvest
  // Night: here it plays exactly as Insane, for the Yield's director and for your bots.
  DIFFICULTY.impossible = DIFFICULTY.insane;
  TUNING.level.impossible = TUNING.level.insane;
  ALLY.react.impossible = ALLY.react.insane;

  // Look: cream-and-rust machines with amber eyes, pale grown things with a green glow.
  const LOOK = {
    cream: '#e6d9b8', creamDark: '#bfae86', rust: '#a4532c', rustDark: '#6e3519', metal: '#5b5548', tyre: '#2b2826',
    eye: '#ffb12e', stencil: '#ffffff', gold: '#f2c14e',
    grown: '#e5e9cf', grownDark: '#a9b58a', glow: '#79f26a', acid: '#9be15a',
  };

  // Every role, elite and boss entry, for checks and the field notes.
  function entries() {
    return [...Object.values(ROLES), ...Object.values(BOSSES)];
  }

  SS.yieldData = {
    ROLES, ELITE, ELITE_EXTRAS, BOSSES, LAYOUT, LAYOUTS, layoutFor, STRUCTS, RULES, WAVES, WAVE_GROWTH, DIFFICULTY, MIN_WINDUP, TUNING,
    TEAM_SIZE, FILL_ORDER, DIRECTOR, EVENTS, ALLY, LOOK, entries,
  };
})();
