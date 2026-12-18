// Art packs: how the tanks, the map and the effects look. Presentation only: nothing here
// touches the battle. The Art style setting (ui.js) picks one:
//   'kenney'  (the default since 22 Nov 2026) three of Kenney's free CC0 packs, copied into
//             assets/kenney/ with their licences: Top-down Tanks Remastered, Tower Defense
//             (Top-Down) and Smoke Particles. tools/prep_kenney.js made assets/kenney/game/
//             from them: every hull in each team's colour and as a wreck, and the props cut
//             to size.
//   'gemini'  AI art made by tools/gemini_art.js into assets/gemini/ (its list of finished
//             images is assets/gemini/manifest.js). Anything it hasn't made yet is drawn
//             from the Kenney packs.
//   'classic' the original look, all drawn in code (render.js).
// Hulls are stretched along their length to each tank's real size: the ends and the turret
// ring keep their shape and only the plates between them stretch. What no pack has stays
// drawn in code in a matching flat style: water and bridges (Kenney), roofs, hay, sheds,
// the tier II chevrons, Harvest Night's Yield and the interface.
// The game never reads pixels here (a page opened by double-click isn't allowed to): all
// the recolouring and cutting out was done ahead of time by the tools. Until the images
// have loaded, and in Node (the tests), everything draws classic.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const U = SS.util;
  const TAU = Math.PI * 2;
  const VARIANTS = ['blue', 'red', 'wreck'];

  // ---- What each pack holds -----------------------------------------------------------------
  // Each of the sixteen tanks in the Kenney packs: a hull design and a barrel. Tier I tanks
  // have the plain barrels in their team colour; tier II ones the dark "special" barrels with
  // a coloured tip, so the tier shows at a glance. `td`: a fixed gun set forward (tank
  // destroyers); `twin`: two barrels (the machine gun); `fuel`: a fuel drum on the back deck
  // (the flamethrower); `thick`: a wider barrel.
  const KENNEY_TANKS = {
    kestrel: { body: 'red', barrel: 'b3' },
    marten: { body: 'sand', barrel: 'b2' },
    warden: { body: 'blue', barrel: 'b1' },
    lancer: { body: 'green', barrel: 'b2' },
    bastion: { body: 'dark', barrel: 'b1' },
    ironside: { body: 'bigRed', barrel: 'b1', thick: 1.15 },
    stalker: { body: 'green', barrel: 'b1', td: true },
    hammer: { body: 'dark', barrel: 'b1', td: true, thick: 1.2 },
    harrier: { body: 'red', barrel: 's6' },
    vespid: { body: 'sand', barrel: 's7', twin: true },
    sentinel: { body: 'blue', barrel: 's5' },
    pyre: { body: 'green', barrel: 's1', fuel: true },
    monolith: { body: 'darkLarge', barrel: 's4' },
    bulwark: { body: 'huge', barrel: 's2', thick: 1.2 },
    tempest: { body: 'darkLarge', barrel: 's3', td: true },
    leviathan: { body: 'huge', barrel: 's4', td: true, thick: 1.4 },
  };
  const KENNEY = {};
  {
    const T = (n) => `tanks/${n}.png`, V = (n) => `terrain/towerDefense_tile${n}.png`, P = (n) => `smoke/${n}.png`, G = (n) => `game/${n}.png`;
    for (const d of ['blue', 'red', 'green', 'sand', 'dark', 'bigRed', 'darkLarge', 'huge']) for (const v of VARIANTS) KENNEY[`body_${d}_${v}`] = G(`body_${d}_${v}`);
    for (const b of ['b1', 'b2', 'b3', 's1', 's2', 's3', 's4', 's5', 's6', 's7']) for (const v of VARIANTS) KENNEY[`barrel_${b}_${v}`] = G(`barrel_${b}_${v}`);
    for (const k of ['crateWood', 'drumRust', 'fence', 'sandbag', 'treeGreen', 'treeGreenS', 'treeBrown', 'treeBrownS',
      'bush1', 'bush2', 'plant1', 'plant2', 'rock1', 'rock2', 'rock3', 'tracks']) KENNEY[k] = G(k);
    Object.assign(KENNEY, {
      bullet_blue: T('bulletBlue1'), bullet_red: T('bulletRed1'), bullet_dark: T('bulletDark1'),
      shotLarge: T('shotLarge'), shotOrange: T('shotOrange'), shotThin: T('shotThin'),
      grass1: T('tileGrass1'), grass2: T('tileGrass2'), sand1: T('tileSand1'), sand2: T('tileSand2'),
      dirt: V(158), stone: V(159), tdSand: V(160),
    });
    for (let i = 0; i <= 8; i++) { KENNEY['boom' + i] = P('explosion0' + i); KENNEY['flash' + i] = P('flash0' + i); }
    for (let i = 0; i <= 7; i++) { KENNEY['puffW' + i] = P('whitePuff0' + i); KENNEY['puffB' + i] = P('blackSmoke0' + i); }
  }

  const pack = (id, base, files, n, tanks) => ({ id, base, files, n, tanks, img: {}, ready: false, loading: false, failed: false });
  const packs = {
    kenney: pack('kenney', 'assets/kenney/', KENNEY, { boom: 9, flash: 9, puffW: 8, puffB: 8 }, KENNEY_TANKS),
    gemini: pack('gemini', 'assets/gemini/', {}, {}, {}),
  };
  // The Gemini pack: whatever tools/gemini_art.js has finished, listed in its manifest.
  const GM = globalThis.SS_GEMINI_ART || { keys: [] };
  for (const k of GM.keys || []) packs.gemini.files[k] = k + '.png';

  const art = {
    style: 'kenney',     // the setting (ui.js): 'kenney', 'gemini' or 'classic'
    packs, KENNEY_TANKS,
    geminiMade: (GM.keys || []).length,   // how many Gemini images exist (0: not made yet)
    listeners: [],
  };
  // The pack drawing now: Gemini once its images are in, else Kenney.
  const cur = () => (art.style === 'gemini' && packs.gemini.ready ? packs.gemini : packs.kenney);
  art.active = () => art.style !== 'classic' && packs.kenney.ready;
  art.pack = cur;
  art.onChange = (fn) => art.listeners.push(fn);
  const changed = () => { for (const fn of art.listeners) { try { fn(); } catch (e) { /* that listener's own problem */ } } };
  art.set = (style) => {
    const s = style === 'classic' || style === 'gemini' ? style : 'kenney';
    if (s === 'gemini') loadGemini();
    if (s === art.style) return;
    art.style = s;
    changed();
  };

  // ---- Loading ------------------------------------------------------------------------------
  function loadFiles(P, done) {
    const keys = Object.keys(P.files);
    let left = keys.length;
    if (!left) { done(); return; }
    for (const k of keys) {
      const im = new Image();
      im.onload = () => { P.img[k] = im; if (--left === 0) done(); };
      im.onerror = () => { P.failed = true; if (--left === 0) done(); };
      im.src = P.base + P.files[k];
    }
  }
  art.load = () => {
    const K = packs.kenney;
    if (K.loading || typeof Image === 'undefined' || typeof document === 'undefined') return;
    K.loading = true;
    loadFiles(K, () => {
      K.ready = !K.failed;   // a missing file: stay classic rather than draw half a pack
      if (art.style === 'gemini') loadGemini();
      changed();
    });
  };
  function loadGemini() {
    const Gp = packs.gemini, K = packs.kenney;
    if (Gp.loading || !K.ready || !art.geminiMade) return;
    Gp.loading = true;
    loadFiles(Gp, () => {
      const own = Gp.img;
      Gp.img = Object.assign({}, K.img, own);   // anything not made yet: Kenney's
      // Effects come in sets (explosions, flashes, puffs): use Gemini's set whole if it
      // made one, so the two styles never mix in one effect.
      for (const fam of Object.keys(K.n)) {
        let n = 0;
        while (own[fam + n]) n++;
        Gp.n[fam] = n || K.n[fam];
        if (n) for (let i = n; i < K.n[fam]; i++) delete Gp.img[fam + i];
      }
      // A tank uses its own Gemini hull and gun once both exist, else the Kenney ones.
      for (const id of Object.keys(KENNEY_TANKS)) {
        const k = KENNEY_TANKS[id];
        Gp.tanks[id] = own[`body_${id}_blue`] && own[`barrel_${id}_blue`] ? { body: id, barrel: id, td: k.td, gemini: true } : k;
      }
      Gp.ready = true;
      changed();
    });
  }

  // A random member of an effect set ('boom', 'flash', 'puffW', 'puffB'), as an image key.
  art.variant = (fam) => fam + Math.floor(Math.random() * (cur().n[fam] || 1));

  // ---- Tanks --------------------------------------------------------------------------------
  const VARIANT = (pal) => { const R = SS.render; return pal === R.PAL.enemy ? 'red' : pal === R.PAL.wreck ? 'wreck' : 'blue'; };
  art.canDraw = (def) => {
    const P = cur(), A = P.tanks[def.id];
    return !!(A && P.img[`body_${A.body}_blue`] && P.img[`barrel_${A.barrel}_blue`]);
  };

  // Draw a tank's hull and gun (render.js draws the shadow under it and any outline or
  // armour marks over it).
  art.drawTank = (ctx, def, x, y, angle, turret, pal) => {
    const P = cur(), A = P.tanks[def.id], v = VARIANT(pal);
    const body = P.img[`body_${A.body}_${v}`], bar = P.img[`barrel_${A.barrel}_${v}`];
    if (!body || !bar) return;
    const bw = body.naturalWidth, bh = body.naturalHeight;
    const Wd = def.wid * 1.18, s = Wd / bw;      // across: a little wider than the hit box, for the tracks
    const L = def.len * 1.06;                    // along: the tank's own length
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle - Math.PI / 2);             // the packs draw tanks facing down the screen
    // Five slices down the sprite: rear end, a stretch, the turret ring, a stretch, front end.
    // Ends and ring stay in proportion; the two stretches take up the rest of the length.
    const cuts = [0, 0.24, 0.36, 0.64, 0.76, 1].map((f) => f * bh);
    const kept = (cuts[1] + (cuts[3] - cuts[2]) + (bh - cuts[4])) * s;
    if (L - kept > 2) {
      const gap = (L - kept) / 2, dst = [cuts[1] * s, gap, (cuts[3] - cuts[2]) * s, gap, (bh - cuts[4]) * s];
      let yy = -L / 2;
      for (let i = 0; i < 5; i++) {
        ctx.drawImage(body, 0, cuts[i], bw, cuts[i + 1] - cuts[i], -Wd / 2, yy, Wd, dst[i] + 0.4);
        yy += dst[i];
      }
    } else ctx.drawImage(body, -Wd / 2, -L / 2, Wd, L);
    if (A.fuel && P.img.drumRust) {
      const d = Wd * 0.46;
      ctx.drawImage(P.img.drumRust, -d / 2, -L * 0.36 - d / 2, d, d);
    }
    if (def.tier === 2) {
      // Tier II: two rank chevrons on the back deck (drawn: the packs have none).
      ctx.strokeStyle = v === 'wreck' ? 'rgba(120,112,100,0.6)' : 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const dx of [-Wd * 0.14, Wd * 0.14]) { ctx.moveTo(dx - 2.5, -L / 2 + 5); ctx.lineTo(dx, -L / 2 + 8); ctx.lineTo(dx + 2.5, -L / 2 + 5); }
      ctx.stroke();
    }
    ctx.restore();
    // The gun: its base on the turret ring (or, for a tank destroyer, set forward on the hull),
    // reaching the gun's real length.
    ctx.save();
    const fwd = A.td ? L * 0.12 : 0;
    ctx.translate(x + Math.cos(angle) * fwd, y + Math.sin(angle) * fwd);
    ctx.rotate(turret - Math.PI / 2);
    if (A.gemini) {
      // A Gemini gun keeps its own shape: its width follows its length.
      const reach = def.gunLen - fwd + 3, w = U.clamp(reach * (bar.naturalWidth / bar.naturalHeight), Wd * 0.16, Wd * 0.45);
      ctx.drawImage(bar, -w / 2, -3, w, reach);
    } else {
      const k = A.thick || 1, bwD = bar.naturalWidth * s * k, py = bar.naturalWidth * 0.5 * s * k, reach = def.gunLen - fwd + py;
      if (A.twin) for (const dx of [-bwD * 0.3, bwD * 0.3]) ctx.drawImage(bar, dx - bwD * 0.35, -py, bwD * 0.7, reach);
      else ctx.drawImage(bar, -bwD / 2, -py, bwD, reach);
    }
    ctx.restore();
  };

  // ---- The map ------------------------------------------------------------------------------
  // Patterns belong to the context that made them: kept per context and pack.
  function pattern(ctx, key) {
    const P = cur(), cache = ctx.__artPat || (ctx.__artPat = {}), k = P.id + ':' + key;
    if (!cache[k] && ctx.createPattern && P.img[key]) cache[k] = ctx.createPattern(P.img[key], 'repeat');
    return cache[k];
  }
  const roundRect = (ctx, x, y, w, h, r) => SS.render.roundRect(ctx, x, y, w, h, r);
  const styleOf = (map) => (map.id === 'quarry' ? 'quarry' : (map.def.ground && map.def.ground.blots) || 'grass');
  const TILE = 128;   // world px a ground tile covers

  // The whole ground layer (render.js caches it per map, drawn at half size).
  art.paintGround = (g, map) => {
    const P = cur(), style = styleOf(map), sand = style === 'quarry', rng = U.makeRng(42);
    // Two tiles of the same ground mixed at random, so the repeat doesn't show.
    for (let y = 0; y < map.H; y += TILE) {
      for (let x = 0; x < map.W; x += TILE) {
        g.drawImage(P.img[sand ? (rng() < 0.5 ? 'sand1' : 'sand2') : rng() < 0.5 ? 'grass1' : 'grass2'], x, y, TILE + 1, TILE + 1);
      }
    }
    if (sand) {
      g.fillStyle = pattern(g, 'stone');   // stone patches in the quarry
      for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(rng() * map.W, rng() * map.H, rng.range(60, 170), 0, TAU); g.fill(); }
    }
    for (const f of map.def.fields || []) {
      g.fillStyle = pattern(g, 'dirt');
      roundRect(g, f.x, f.y, f.w, f.h, 18); g.fill();
      g.strokeStyle = 'rgba(64,56,40,0.35)';
      g.lineWidth = 4;
      g.beginPath();
      for (let y = f.y + 14; y < f.y + f.h - 6; y += 18) { g.moveTo(f.x + 10, y); g.lineTo(f.x + f.w - 10, y); }
      g.stroke();
    }
    g.fillStyle = pattern(g, 'stone');
    for (const a of map.def.paved || []) {
      if (a.circle) { g.beginPath(); g.arc(a.x, a.y, a.r, 0, TAU); g.fill(); }
      else { roundRect(g, a.x, a.y, a.w, a.h, a.r || 0); g.fill(); }
    }
    // Dirt roads: a darker edge, then the dirt.
    const roads = (stroke) => {
      for (const r of map.def.ringRoads || []) { g.beginPath(); g.arc(map.W / 2, map.H / 2, r, 0, TAU); stroke(); }
      for (let team = 0; team < map.lanes.length; team++) {
        const own = (map.harvestBase || map).bases[team];   // (Harvest Night's map copy keeps only the yard)
        for (const name of Object.keys(map.lanes[team])) {
          g.beginPath(); g.moveTo(own.x, own.y);
          for (const p of map.lanes[team][name].points) g.lineTo(p.x, p.y);
          stroke();
        }
      }
      for (const road of map.def.roads || []) { g.beginPath(); road.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); stroke(); }
    };
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(64,56,40,0.35)';
    g.lineWidth = 68;
    roads(() => g.stroke());
    g.strokeStyle = pattern(g, 'dirt');
    g.lineWidth = 60;
    roads(() => g.stroke());
    // A few small plants, for life.
    for (let i = 0; i < (map.W * map.H) / 90000; i++) {
      const im = P.img[rng() < 0.5 ? 'plant1' : 'plant2'], sz = rng.range(10, 18);
      g.save(); g.globalAlpha = 0.55; g.translate(rng() * map.W, rng() * map.H); g.rotate(rng() * TAU);
      g.drawImage(im, -sz / 2, -sz / 2, sz, sz); g.restore();
    }
    if (map.water || map.slow) paintWater(g, map, rng);
  };

  // Water: the pack's water texture if it has one (Gemini), else flat blue in Kenney's
  // colours; sandy banks; fords with the pack's rocks as stepping stones; plank bridges
  // (the pack's bridge if it has one).
  function paintWater(g, map, rng) {
    const P = cur();
    g.fillStyle = pattern(g, 'tdSand');
    for (const w of map.water || []) { roundRect(g, w.left - 10, w.top - 5, w.w + 20, w.h + 10, 14); g.fill(); }
    for (const w of map.slow || []) { roundRect(g, w.left - 6, w.top - 2, w.w + 12, w.h + 4, 30); g.fill(); }
    for (const w of map.slow || []) {
      g.fillStyle = '#7cc4e6';
      roundRect(g, w.left, w.top, w.w, w.h, 30); g.fill();
      for (let i = 0; i < (w.w * w.h) / 1800; i++) {
        const im = P.img['rock' + (1 + Math.floor(rng() * 3))], sz = rng.range(8, 16);
        g.drawImage(im, w.left + 10 + rng() * (w.w - 20) - sz / 2, w.top + 10 + rng() * (w.h - 20) - sz / 2, sz, sz);
      }
    }
    for (const w of map.water || []) {
      g.fillStyle = (P.img.water && pattern(g, 'water')) || '#4aa3d8';
      roundRect(g, w.left, w.top, w.w, w.h, 8); g.fill();
      g.fillStyle = 'rgba(30,90,150,0.25)';
      g.fillRect(w.left + w.w * 0.25, w.top, w.w * 0.5, w.h);
    }
    for (const b of map.bridges || []) {
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(b.left + 6, b.top + 8, b.w, b.h);
      if (P.img.bridge) { stretched(g, P.img.bridge, b.left, b.top, b.w, b.h); continue; }
      g.fillStyle = '#c89656';
      g.fillRect(b.left, b.top, b.w, b.h);
      g.strokeStyle = '#8a5a2e';
      g.lineWidth = 2;
      g.beginPath();
      for (let x = b.left + 12; x < b.left + b.w; x += 12) { g.moveTo(x, b.top + 8); g.lineTo(x, b.top + b.h - 8); }
      g.stroke();
      g.fillStyle = '#8a5a2e';
      g.fillRect(b.left, b.top, b.w, 8);
      g.fillRect(b.left, b.top + b.h - 8, b.w, 8);
      g.strokeStyle = '#403828';
      g.lineWidth = 2;
      g.strokeRect(b.left, b.top, b.w, b.h);
    }
  }

  // An image drawn into a box, turned a quarter if the box is the other way round (roofs,
  // bridges and sheds are drawn wider than tall).
  function stretched(ctx, im, left, top, w, h) {
    if (w >= h) { ctx.drawImage(im, left, top, w, h); return; }
    ctx.save(); ctx.translate(left + w / 2, top + h / 2); ctx.rotate(Math.PI / 2);
    ctx.drawImage(im, -h / 2, -w / 2, h, w); ctx.restore();
  }

  // Rocks, walls and buildings (drawn each frame, in view only).
  art.drawStatic = (ctx, map, v, R) => {
    for (let i = 0; i < map.rocks.length; i++) {
      const r = map.rocks[i];
      if (r.x + r.r < v.x0 || r.x - r.r > v.x1 || r.y + r.r < v.y0 || r.y - r.r > v.y1) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      R.shadowCircle(ctx, r.x, r.y, r.r * 0.95, 5, 6);
      art.drawRock(ctx, r, i);
    }
    for (const o of map.obstacles) {
      if (o.struct) continue;   // Harvest Night's structures draw themselves
      if (o.left > v.x1 || o.left + o.w < v.x0 || o.top > v.y1 || o.top + o.h < v.y0) continue;
      if (o.type === 'wall') sandbags(ctx, o, R);
      else roof(ctx, o, R);
    }
  };

  // A wall: a row of the pack's sandbags along it.
  function sandbags(ctx, o, R) {
    const im = cur().img.sandbag, horiz = o.w >= o.h, len = horiz ? o.w : o.h, th = horiz ? o.h : o.w;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    R.shadowRect(ctx, o.left, o.top, o.w, o.h, 5, 6);
    const h = th * 1.5, w = (im.naturalWidth / im.naturalHeight) * h, n = Math.max(1, Math.round(len / (w * 0.82)));
    ctx.save();
    ctx.translate(o.x, o.y);
    if (!horiz) ctx.rotate(Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const cx = -len / 2 + (len / n) * (i + 0.5);
      ctx.drawImage(im, cx - (len / n) * 0.62, -h / 2, (len / n) * 1.24, h);
    }
    ctx.restore();
  }

  // A roof: the pack's (Gemini), or flat colours with Kenney's dark outline, a ridge along
  // the long side and a lit half (Kenney has no buildings).
  const ROOFS = [['#d9c39a', '#b89e70'], ['#c9634a', '#a24c38'], ['#9aa7ad', '#7d8a90'], ['#c8a46a', '#a3834e']];
  function roof(ctx, o, R) {
    const P = cur(), pick = Math.abs(Math.round(o.x * 7 + o.y * 3));
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    R.shadowRect(ctx, o.left, o.top, o.w, o.h, 8, 9);
    const im = P.img['roof' + (1 + (pick % 3))];
    if (im) { stretched(ctx, im, o.left, o.top, o.w, o.h); return; }
    const [face, ridge] = ROOFS[pick % ROOFS.length];
    ctx.fillStyle = face;
    ctx.fillRect(o.left, o.top, o.w, o.h);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    if (o.w >= o.h) ctx.fillRect(o.left, o.top, o.w, o.h / 2);
    else ctx.fillRect(o.left, o.top, o.w / 2, o.h);
    ctx.strokeStyle = ridge;
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (o.w >= o.h) { ctx.moveTo(o.left + 6, o.y); ctx.lineTo(o.left + o.w - 6, o.y); }
    else { ctx.moveTo(o.x, o.top + 6); ctx.lineTo(o.x, o.top + o.h - 6); }
    ctx.stroke();
    ctx.strokeStyle = '#403828';
    ctx.lineWidth = 3;
    ctx.strokeRect(o.left, o.top, o.w, o.h);
  }

  // Bushes: the pack's round trees (some autumn ones on farm maps), see-through when the
  // focused tank is inside.
  art.drawBushes = (ctx, bushes, v, f, map) => {
    const P = cur(), autumn = styleOf(map) === 'farm';
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i].b;
      if (b.x + b.r < v.x0 || b.x - b.r > v.x1 || b.y + b.r < v.y0 || b.y - b.r > v.y1) continue;
      const inside = f && f.alive && U.dist(f.x, f.y, b.x, b.y) < b.r * 0.9;
      ctx.globalAlpha = inside ? 0.45 : 0.96;
      const brown = autumn && i % 4 === 0;
      const im = P.img[brown ? (b.r < 40 ? 'treeBrownS' : 'treeBrown') : b.r < 40 ? 'treeGreenS' : 'treeGreen'], d = b.r * 2.1;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate((i * 1.7) % TAU);
      ctx.drawImage(im, -d / 2, -d / 2, d, d); ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  // Props standing: fences and crates from the pack; hay and sheds too if it has them
  // (Gemini), else render.js draws them. Returns false to leave one to render.js.
  art.drawProp = (ctx, p, frac, R) => {
    const P = cur();
    const hurt = () => { if (frac < 1) { ctx.fillStyle = `rgba(30,20,10,${(0.5 * (1 - frac)).toFixed(2)})`; ctx.fillRect(p.left, p.top, p.w, p.h); } };
    if (p.type === 'fence') {
      const im = P.img.fence, horiz = p.w >= p.h, len = horiz ? p.w : p.h;
      const h = Math.max(8, (horiz ? p.h : p.w) * 2.2), w = (im.naturalWidth / im.naturalHeight) * h, n = Math.max(1, Math.round(len / w));
      ctx.save(); ctx.translate(p.x, p.y); if (!horiz) ctx.rotate(Math.PI / 2);
      for (let i = 0; i < n; i++) ctx.drawImage(im, -len / 2 + (len / n) * i, -h / 2, len / n + 0.5, h);
      ctx.restore();
      return true;
    }
    if (p.type === 'crate') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      R.shadowRect(ctx, p.left, p.top, p.w, p.h, 4, 5);
      ctx.drawImage(P.img.crateWood, p.left, p.top, p.w, p.h);
      hurt();
      return true;
    }
    if (p.type === 'hay' && P.img.hay) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      R.shadowCircle(ctx, p.x, p.y, p.r, 4, 5);
      ctx.drawImage(P.img.hay, p.x - p.r * 1.05, p.y - p.r * 1.05, p.r * 2.1, p.r * 2.1);
      return true;
    }
    if (p.type === 'shed' && P.img.shed) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      R.shadowRect(ctx, p.left, p.top, p.w, p.h, 7, 8);
      stretched(ctx, P.img.shed, p.left, p.top, p.w, p.h);
      hurt();
      return true;
    }
    return false;
  };

  // Beyond the border: a tile of the pack's ground for the pattern, then its fields, roads,
  // water, rocks, roofs and trees laid out by render.js buildOutskirts.
  art.outskirtsTile = (style) => {
    const P = cur(), c = document.createElement('canvas'), g = c.getContext('2d'), rng = U.makeRng(77), sand = style === 'quarry';
    c.width = c.height = 4 * TILE;
    for (let y = 0; y < c.height; y += TILE) for (let x = 0; x < c.width; x += TILE) {
      g.drawImage(P.img[sand ? (rng() < 0.5 ? 'sand1' : 'sand2') : rng() < 0.5 ? 'grass1' : 'grass2'], x, y, TILE, TILE);
    }
    return c;
  };
  art.drawTree = (ctx, t, i) => {
    const im = cur().img[i % 5 === 0 ? 'treeBrown' : 'treeGreen'], d = t.r * 2.2;
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate((i * 1.3) % TAU); ctx.drawImage(im, -d / 2, -d / 2, d, d); ctx.restore();
  };
  art.drawRock = (ctx, r, i) => {
    const im = cur().img['rock' + (1 + (i % 3))], d = r.r * 2.15;
    ctx.save(); ctx.translate(r.x, r.y); ctx.rotate((i * 2.399) % TAU); ctx.drawImage(im, -d / 2, -d / 2, d, d); ctx.restore();
  };
  art.drawOutskirts = (ctx, o, v, R) => {
    const inView = (x, y, r) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;
    for (const f of o.fields) {
      if (!inView(f.x + f.w / 2, f.y + f.h / 2, Math.max(f.w, f.h))) continue;
      ctx.fillStyle = pattern(ctx, 'dirt');
      R.roundRect(ctx, f.x, f.y, f.w, f.h, 18); ctx.fill();
      ctx.strokeStyle = 'rgba(64,56,40,0.35)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let y = f.y + 14; y < f.y + f.h - 6; y += 18) { ctx.moveTo(f.x + 10, y); ctx.lineTo(f.x + f.w - 10, y); }
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    for (const [col, wid] of [['rgba(64,56,40,0.35)', 68], [pattern(ctx, 'dirt'), 60]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = wid;
      for (const [a, b] of o.roads) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
    ctx.lineCap = 'butt';
    for (const w of o.water) {
      if (w.left > v.x1 || w.left + w.w < v.x0 || w.top > v.y1 || w.top + w.h < v.y0) continue;
      ctx.fillStyle = pattern(ctx, 'tdSand');
      ctx.fillRect(w.left - 10, w.top, w.w + 20, w.h);
      ctx.fillStyle = (cur().img.water && pattern(ctx, 'water')) || '#4aa3d8';
      ctx.fillRect(w.left, w.top, w.w, w.h);
      ctx.fillStyle = 'rgba(30,90,150,0.25)';
      ctx.fillRect(w.left + w.w * 0.25, w.top, w.w * 0.5, w.h);
    }
    o.rocks.forEach((r, i) => {
      if (!inView(r.x, r.y, r.r)) return;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      R.shadowCircle(ctx, r.x, r.y, r.r * 0.95, 5, 6);
      art.drawRock(ctx, r, i);
    });
    for (const h of o.houses) if (inView(h.x, h.y, Math.max(h.w, h.h))) roof(ctx, h, R);
    o.trees.forEach((t, i) => {
      if (!inView(t.x, t.y, t.r)) return;
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath(); ctx.arc(t.x + 7, t.y + 8, t.r * 0.85, 0, TAU); ctx.fill();
      art.drawTree(ctx, t, i);
    });
  };

  // ---- Effects ------------------------------------------------------------------------------
  // The smoke pack's explosions, flashes and puffs are separate shapes, not animation frames:
  // each effect picks one, then grows and fades it (render.js moves the particles).

  // Smoke: the pack's black smoke for dark smoke, and its white puff tinted to the smoke's
  // colour for the rest (dust, steam, acid), shrunk to 128 px and kept per pack and colour.
  // (Tinting draws with blend modes; it never reads the pixels back.)
  const tints = new Map();
  function tinted(P, color, i) {
    const key = P.id + '|' + color;
    let set = tints.get(key);
    if (!set) {
      set = [];
      const rgb = color.split(',').map((x) => Math.min(255, Math.round(+x * 1.15)));
      for (let k = 0; k < (P.n.puffW || 1); k++) {
        const im = P.img['puffW' + k], sc = 128 / Math.max(im.naturalWidth, im.naturalHeight);
        const c = document.createElement('canvas'), x = c.getContext('2d');
        c.width = Math.round(im.naturalWidth * sc); c.height = Math.round(im.naturalHeight * sc);
        x.drawImage(im, 0, 0, c.width, c.height);
        x.globalCompositeOperation = 'multiply';
        x.fillStyle = `rgb(${rgb.join(',')})`;
        x.fillRect(0, 0, c.width, c.height);
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(im, 0, 0, c.width, c.height);
        set.push(c);
      }
      if (tints.size < 60) tints.set(key, set);
    }
    return set[i % set.length];
  }
  const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  art.drawPuff = (ctx, p, a) => {
    const P = cur(), c = p.color.split(',').map(Number), dark = lum(c[0], c[1], c[2]) < 110, seed = p.seed || 0;
    const im = dark ? P.img['puffB' + (seed % (P.n.puffB || 1))] : tinted(P, p.color, seed % (P.n.puffW || 1)), d = Math.max(2, p.r) * 2.7;
    ctx.save();
    ctx.globalAlpha = Math.min(1, a * 1.25);
    ctx.translate(p.x, p.y);
    ctx.rotate((seed % 628) / 100);
    ctx.drawImage(im, -d / 2, -d / 2, d, d);
    ctx.restore();
  };
  // A flash particle (hits, kills): one of the pack's flashes, added on as light.
  art.drawFlash = (ctx, p, a) => {
    const P = cur(), seed = p.seed || 0, im = P.img['flash' + (seed % (P.n.flash || 1))], d = Math.max(2, p.r) * 3;
    ctx.save();
    ctx.globalAlpha = Math.min(1, a);
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y);
    ctx.rotate((seed % 628) / 100);
    ctx.drawImage(im, -d / 2, -d / 2, d, d);
    ctx.restore();
  };
  // A sprite particle (render.js addSprite): an explosion or a muzzle flash. `r` is half its
  // width; `anchorTop` hangs it from its top edge (a muzzle flash from the gun's tip).
  art.drawImgParticle = (ctx, p, a) => {
    const im = cur().img[p.key];
    if (!im) return;
    const w = p.r * 2, h = w * (im.naturalHeight / im.naturalWidth);
    ctx.save();
    ctx.globalAlpha = Math.min(1, a);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot || 0);
    ctx.drawImage(im, -w / 2, p.anchorTop ? 0 : -h / 2, w, h);
    ctx.restore();
  };
  // The muzzle flash for a tank's gun, sized to the tank (none for the flamethrower).
  art.muzzle = (def) => {
    if (def.weapon === 'flame') return null;
    if (def.weapon === 'mg') return { key: 'shotThin', r: def.wid * 0.13, life: 0.05 };
    return def.dmg >= 280 ? { key: 'shotLarge', r: def.wid * 0.39, life: 0.11 } : { key: 'shotOrange', r: def.wid * 0.31, life: 0.09 };
  };
  // A shell in flight: a faint tracer (drawn: the packs have none), then the pack's bullet
  // in the firing team's colour (the machine gun's dark).
  art.drawShell = (ctx, s) => {
    const P = cur(), mg = s.gun.weapon === 'mg';
    ctx.lineCap = 'round';
    ctx.strokeStyle = mg ? 'rgba(255,235,170,0.55)' : 'rgba(255,226,160,0.35)';
    ctx.lineWidth = mg ? 1.2 : 3;
    ctx.beginPath(); ctx.moveTo(s.x - s.dx * (mg ? 10 : 22), s.y - s.dy * (mg ? 10 : 22)); ctx.lineTo(s.x, s.y); ctx.stroke();
    const im = P.img[mg ? 'bullet_dark' : s.owner.team === 0 ? 'bullet_blue' : 'bullet_red'];
    const len = mg ? 7 : 13, wid = len * (im.naturalWidth / im.naturalHeight) * (mg ? 1.1 : 1);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.atan2(s.dy, s.dx) + Math.PI / 2);   // the packs' bullets point up the screen
    ctx.drawImage(im, -wid / 2, -len * 0.75, wid, len);
    ctx.restore();
  };
  // Track marks: a slice of the pack's tread print along each mark. The print's two treads
  // sit at its edges, 40% of its width out from the middle.
  art.drawTrackMark = (ctx, x, y, a, len, hw, k) => {
    const im = cur().img.tracks, sw = im.naturalWidth, sh = im.naturalHeight;
    const w = hw * 2.5, srcH = Math.max(1, Math.min(sh, (len / w) * sw)), sy = (k * 23) % Math.max(1, sh - srcH);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a - Math.PI / 2);
    ctx.drawImage(im, 0, sy, sw, srcH, -w / 2, -len / 2, w, len);
    ctx.restore();
  };

  SS.art = art;
})();
