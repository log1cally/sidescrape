// Canvas renderer: world, fog of war, effects, aim marker, HUD and touch controls.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const U = SS.util;
  const TAU = U.TAU;

  const PAL = {
    ally: { hull: '#557a96', turret: '#6189a6', light: '#86aac4', edge: '#2c4253', gun: '#2f3d47', track: '#232526' },
    enemy: { hull: '#a85a44', turret: '#b9654d', light: '#d58a70', edge: '#55271d', gun: '#3f2a24', track: '#232526' },
    wreck: { hull: '#3d3934', turret: '#46413b', light: '#4f4943', edge: '#1f1d1a', gun: '#2a2724', track: '#1b1a19' },
  };
  const COL = {
    hpAlly: '#7ad36b', hpEnemy: '#ee5d4a', hpMe: '#f4d36b', me: '#f4d36b',
    green: '#6be07a', amber: '#f4b84a', red: '#f0584a', neutral: 'rgba(255,255,255,0.85)',
    allyIcon: '#7ab8e8', enemyIcon: '#ee6a55',
    height: '#9ec3ff', // low gravity: the shell would pass over or under the target
    blocked: '#ff7a55', // aim help: a building, wreck or teammate stops the shell first
  };
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  // The Kenney art pack (src/artpack.js) is chosen and its images are in: draw with it.
  const ART = () => !!(SS.art && SS.art.active());

  // The armour-held icon: a grey shield with a centre ridge (no penetration), or a blue one
  // with an arrow glancing off it (ricochet). S is its height in screen pixels.
  function shieldIcon(ctx, x, y, S, kind) {
    ctx.beginPath();
    ctx.moveTo(x - S * 0.45, y - S * 0.5);
    ctx.lineTo(x + S * 0.45, y - S * 0.5);
    ctx.lineTo(x + S * 0.45, y - S * 0.05);
    ctx.quadraticCurveTo(x + S * 0.42, y + S * 0.33, x, y + S * 0.56);
    ctx.quadraticCurveTo(x - S * 0.42, y + S * 0.33, x - S * 0.45, y - S * 0.05);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.stroke();
    ctx.fillStyle = kind === 'ricochet' ? '#9fdcff' : '#d8d8d0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,24,26,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (kind === 'ricochet') {
      ctx.moveTo(x - S * 0.22, y + S * 0.2); ctx.lineTo(x + S * 0.2, y - S * 0.24);
      ctx.moveTo(x + S * 0.2, y - S * 0.24); ctx.lineTo(x + S * 0.2, y - S * 0.02);
      ctx.moveTo(x + S * 0.2, y - S * 0.24); ctx.lineTo(x - S * 0.02, y - S * 0.24);
    } else {
      ctx.moveTo(x, y - S * 0.38); ctx.lineTo(x, y + S * 0.4);
    }
    ctx.stroke();
  }
  // Engine loudness: your own tank, and the nearest other tank you can see (at its
  // loudest, right next to the camera). Your engine was 1 and the nearest 0.5: both cut
  // to 40%, about 8 dB quieter, so the rest of the mix keeps its balance.
  const ENGINE_ME = 0.4, ENGINE_NEAR = 0.2;

  // ---- How far you can see ------------------------------------------------------
  // What you can see decides what you can shoot. Bots engage anything their team
  // has spotted up to 1,035 px away and shells fly 1,265 px, so with the mouse the
  // camera can show that far in any direction, however the screen is shaped.
  // (Before the 20 Nov 2026 range increase: 780, 950, REACH 1000 and zoom w/1250, h/860;
  // then 940, 1,150, REACH 1200 and zoom w/1450, h/1040 later that evening.)
  const REACH = 1320;      // the furthest the camera shows past your tank
  const EDGE_KEEP = 64;    // your tank always stays this far (screen px) inside the edge

  // Zoom for a screen. Mouse play fits a little more in up and down (1,140 rather
  // than 1,010 world px of screen height), so leaning reaches gun range on a 16:9 screen.
  function baseZoom(w, h, touch) {
    return U.clamp(Math.min(w / 1600, h / (touch ? 1010 : 1140)), 0.32, 1.25);
  }
  // The mouse wheel (in battle) zooms the camera from 65% to 135% of that: out to see
  // more of the map, in for a closer look. Saved with your settings.
  const ZOOM_MIN = 0.65, ZOOM_MAX = 1.35;
  // Locked on: the target is kept this far (screen px) inside the edges, and the camera may
  // zoom out to this share of your zoom to keep it in view (lockLean).
  const LOCK_MARGIN = 90, LOCK_ZOOM_MIN = 0.55;

  // The most the camera may lean along one axis: keep the tank on screen and don't
  // show more than REACH past it. `half` is half the screen size in screen px.
  function maxLean(half, zoom) {
    return Math.max(0, Math.min((half - EDGE_KEEP) / zoom, REACH - half / zoom));
  }

  const smooth = (x) => { const c = U.clamp(x, 0, 1); return c * c * (3 - 2 * c); };

  // Mouse: how far the camera leans towards the cursor. Returns the lean in world px.
  // 'edge' (the default since 20 Nov 2026, Settings: Camera): the view stays put while
  //   the cursor is in the middle 70% of the screen each way, so looking round near your
  //   tank never moves it, and leans only as the cursor nears an edge.
  // 'follow' (the first way): gently near the middle and strongly towards the edge.
  // Either way the lean is full (maxLean) with the cursor at the edge, and each axis is
  // on its own: moving the cursor up and down never slides the view sideways.
  const EDGE_ZONE = 0.7;
  function mouseLean(w, h, zoom, mx, my, style = 'edge') {
    const axis = (m, half) => {
      const n = U.clamp((m - half) / half, -1, 1), a = Math.abs(n);
      const g = style === 'follow' ? 0.3 * a + 0.7 * smooth((a - 0.4) / 0.6) : smooth((a - EDGE_ZONE) / (1 - EDGE_ZONE));
      return Math.sign(n) * g * maxLean(half, zoom);
    };
    return { x: axis(mx, w / 2), y: axis(my, h / 2) };
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---- Time of day and weather: drawing only ----------------------------------
  // SKY[time]: shadows (sx, sy stretch the usual day offsets; alpha fades them),
  // the colour grade (multiplied over the world) and a glow from the low sun's
  // side of the screen at dawn and dusk; at night, the ambient light the
  // light map starts from, and the weather's fog colour. Day is null: the
  // battle looks exactly as it always did.
  const SKY = {
    day: null,
    dawn: { sx: -2.6, sy: 0.55, alpha: 1, grade: '255,216,184', glow: '255,178,104', glowA: 0.2, sunX: 1, fog: '232,212,196' },
    dusk: { sx: 2.6, sy: 0.6, alpha: 1, grade: '250,196,168', glow: '255,124,74', glowA: 0.22, sunX: -1, fog: '214,190,182' },
    night: { sx: 0.5, sy: 0.7, alpha: 0.5, ambient: [84, 98, 150], fog: '64,74,100' },
  };
  const FOG_DAY = '204,210,214';
  // The shadow settings for the frame being drawn: null (day, and the garage's
  // tank pictures) keeps every shadow exactly where it always was.
  let SUN = null;
  const sunOff = (dx, dy) => (SUN ? [dx * SUN.sx, dy * SUN.sy] : [dx, dy]);

  // What the art pack (src/artpack.js) borrows to draw shadows and rounded boxes.
  const ART_HELP = { shadowRect: (...a) => shadowRect(...a), shadowCircle: (...a) => shadowCircle(...a), roundRect: (...a) => roundRect(...a) };

  // Fill the convex hull of points [x0, y0, x1, y1, ...]: a shape and its shadow swept out.
  function hullPath(ctx, flat) {
    const P = [];
    for (let i = 0; i < flat.length; i += 2) P.push([flat[i], flat[i + 1]]);
    P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const h = lo.slice(0, -1).concat(up.slice(0, -1));
    ctx.beginPath();
    h.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  }

  // A box's shadow (the caller sets the colour): offset by (dx, dy) by day,
  // swept out long and away from a low sun at dawn and dusk.
  function shadowRect(ctx, l, t, w, h, dx, dy) {
    if (!SUN) { ctx.fillRect(l + dx, t + dy, w, h); return; }
    const ox = dx * SUN.sx, oy = dy * SUN.sy, a = ctx.globalAlpha;
    ctx.globalAlpha = a * SUN.alpha;
    hullPath(ctx, [l, t, l + w, t, l + w, t + h, l, t + h, l + ox, t + oy, l + w + ox, t + oy, l + w + ox, t + h + oy, l + ox, t + h + oy]);
    ctx.fill();
    ctx.globalAlpha = a;
  }

  function shadowCircle(ctx, x, y, r, dx, dy) {
    if (!SUN) { ctx.beginPath(); ctx.arc(x + dx, y + dy, r, 0, TAU); ctx.fill(); return; }
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * SUN.alpha;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = r * 2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * SUN.sx, y + dy * SUN.sy); ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = a;
  }

  // A weather icon for the HUD (about 16 px across, centred on x, y).
  function drawSkyIcon(ctx, weather, tod, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const cloud = (col) => {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(-3, 0, 4.5, 0, TAU); ctx.arc(2.5, -1.5, 5.5, 0, TAU); ctx.arc(6, 1.5, 3.5, 0, TAU); ctx.rect(-6, 0, 12, 4.5); ctx.fill();
    };
    if (!weather || weather === 'clear') {
      if (tod === 'night') {
        ctx.fillStyle = '#dfe6ff';
        ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath(); ctx.arc(3, -2.5, 5.5, 0, TAU); ctx.fill();
      } else {
        const low = tod === 'dawn' || tod === 'dusk';
        ctx.fillStyle = low ? '#ffb15e' : '#ffd84a';
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, low ? 2 : 0, 4.5, low ? Math.PI : 0, TAU); ctx.fill();
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * TAU) / 8;
          if (low && Math.sin(a) > 0.1) continue;
          ctx.moveTo(Math.cos(a) * 6.5, (low ? 2 : 0) + Math.sin(a) * 6.5); ctx.lineTo(Math.cos(a) * 8.5, (low ? 2 : 0) + Math.sin(a) * 8.5);
        }
        if (low) { ctx.moveTo(-8, 2.5); ctx.lineTo(8, 2.5); }
        ctx.stroke();
      }
    } else if (weather === 'fog') {
      ctx.strokeStyle = '#d6dde2';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const yy of [-4, 0, 4]) { ctx.moveTo(-7, yy); ctx.quadraticCurveTo(-3, yy - 2, 0, yy); ctx.quadraticCurveTo(3, yy + 2, 7, yy); }
      ctx.stroke();
    } else if (weather === 'severe') {
      ctx.strokeStyle = '#ff9a7a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) { const a = k * 0.42, r = 1 + k * 0.3; (k ? ctx.lineTo : ctx.moveTo).call(ctx, Math.cos(a) * r, Math.sin(a) * r); }
      ctx.stroke();
    } else {
      cloud(weather === 'storm' ? '#9aa3b2' : '#c3cbd6');
      ctx.translate(0, 2);
      if (weather === 'storm') {
        ctx.fillStyle = '#ffe36a';
        ctx.beginPath(); ctx.moveTo(1, 2); ctx.lineTo(-2.5, 7.5); ctx.lineTo(0.5, 7.5); ctx.lineTo(-1.5, 11); ctx.lineTo(3.5, 5.5); ctx.lineTo(0.5, 5.5); ctx.lineTo(2.5, 2); ctx.closePath(); ctx.fill();
      } else {
        ctx.strokeStyle = '#8fc3ff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (const xx of [-3, 1, 5]) { ctx.moveTo(xx, 4); ctx.lineTo(xx - 1.5, 8); }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Low gravity: a tank's jump for the HUD. frac = how far the cooldown has got.
  function jumpStatus(g, t, touch) {
    if (t.def.cls === 'heavy') return { frac: 0, ready: false, text: "Heavy tanks can't jump", short: '' };
    if (t.air || t.slide) return { frac: 0, ready: false, text: 'In the air', short: 'AIR' };
    if (g.time < t.trackedUntil) return { frac: 0, ready: false, text: 'Tracks broken: no jumping', short: '—' };
    const left = t.jumpReadyAt - g.time, cd = SS.sim.LOW.cooldown[t.def.cls];
    if (left > 0) return { frac: 1 - left / cd, ready: false, text: `Jump in ${left.toFixed(1)}s`, short: left.toFixed(1) };
    return { frac: 1, ready: true, text: touch ? 'Jump ready' : 'Jump ready (Shift)', short: 'JUMP' };
  }

  function armourColour(mm) {
    if (mm < 40) return '#e2604f';
    if (mm < 80) return '#e8b24a';
    if (mm < 110) return '#a9d05a';
    return '#5fc46a';
  }

  // Over a tank's hull, in its own frame (x along the hull): the armour thickness round
  // its edges (the garage's diagram) and the outline on your own tank. Both art styles.
  function tankMarks(ctx, def, opts) {
    const L = def.len, W = def.wid;
    if (opts.armour) {
      const a = def.armour;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      const seg = (x1, y1, x2, y2, mm) => {
        ctx.strokeStyle = armourColour(mm);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      };
      seg(L / 2 + 1, -W / 2 + 2, L / 2 + 1, W / 2 - 2, a.front);
      seg(-L / 2 - 1, -W / 2 + 2, -L / 2 - 1, W / 2 - 2, a.rear);
      seg(-L / 2 + 3, -W / 2 - 1, L / 2 - 3, -W / 2 - 1, a.side);
      seg(-L / 2 + 3, W / 2 + 1, L / 2 - 3, W / 2 + 1, a.side);
    }
    if (opts.outline) {
      ctx.strokeStyle = opts.outline;
      ctx.lineWidth = 2;
      roundRect(ctx, -L / 2 - 3, -W / 2 - 3, L + 6, W + 6, 6);
      ctx.stroke();
    }
  }

  // Draws a tank at (x, y). Used in battle and in the garage.
  function drawTank(ctx, def, x, y, angle, turret, pal, opts = {}) {
    const L = def.len, W = def.wid, tw = W * 0.24;
    const ga = opts.alpha != null ? opts.alpha : 1; // see-through (Mayhem: Mirage)
    ctx.save();
    if (opts.alpha != null) ctx.globalAlpha = ga;
    if (!opts.noShadow && SUN) {
      // Dawn, dusk and night: the shadow falls away from the sun (in world space).
      const a = ctx.globalAlpha, c = Math.cos(angle), s = Math.sin(angle), ox = 3 * SUN.sx, oy = 4 * SUN.sy, pts = [];
      for (const [u, v] of [[L / 2, W / 2], [-L / 2, W / 2], [-L / 2, -W / 2], [L / 2, -W / 2]]) {
        const px = x + u * c - v * s, py = y + u * s + v * c;
        pts.push(px, py, px + ox, py + oy);
      }
      ctx.globalAlpha = a * SUN.alpha;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      hullPath(ctx, pts);
      ctx.fill();
      ctx.globalAlpha = a;
    }
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (!opts.noShadow && !SUN) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      roundRect(ctx, -L / 2 + 3, -W / 2 + 4, L, W, 4);
      ctx.fill();
    }
    if (ART() && SS.art.canDraw(def)) {
      // The art pack's hull and gun, with the same armour marks and outline on top.
      ctx.restore();
      ctx.save();
      if (opts.alpha != null) ctx.globalAlpha = ga;
      SS.art.drawTank(ctx, def, x, y, angle, turret, pal, opts);
      ctx.translate(x, y);
      ctx.rotate(angle);
      tankMarks(ctx, def, opts);
      ctx.restore();
      return;
    }
    ctx.fillStyle = pal.track;
    roundRect(ctx, -L / 2, -W / 2, L, tw, 3); ctx.fill();
    roundRect(ctx, -L / 2, W / 2 - tw, L, tw, 3); ctx.fill();
    if (opts.tread != null) {
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const off = ((opts.tread % 6) + 6) % 6;
      for (let i = -L / 2 + off; i < L / 2; i += 6) {
        ctx.moveTo(i, -W / 2); ctx.lineTo(i, -W / 2 + tw);
        ctx.moveTo(i, W / 2 - tw); ctx.lineTo(i, W / 2);
      }
      ctx.stroke();
    }
    ctx.fillStyle = pal.hull;
    ctx.strokeStyle = pal.edge;
    ctx.lineWidth = 1.5;
    roundRect(ctx, -L / 2 + 2, -W / 2 + tw * 0.7, L - 4, W - tw * 1.4, 3);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.light;
    ctx.fillRect(L / 2 - 7, -W / 2 + tw, 4, W - tw * 2);
    ctx.globalAlpha = 0.5 * ga;
    ctx.fillStyle = pal.edge;
    ctx.fillRect(-L / 2 + 4, -W * 0.18, 6, W * 0.36);
    ctx.globalAlpha = ga;
    if (def.tier === 2) {
      // Tier II: two rank marks on the back deck.
      ctx.strokeStyle = pal.light;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const dy of [-W * 0.16, W * 0.16]) { ctx.moveTo(-L / 2 + 12, dy - 2.5); ctx.lineTo(-L / 2 + 15, dy); ctx.lineTo(-L / 2 + 12, dy + 2.5); }
      ctx.stroke();
    }
    if (def.armour.front >= 250) {
      // Super-heavy: a thick bolted plate across the front.
      ctx.fillStyle = pal.edge;
      ctx.fillRect(L / 2 - 6, -W / 2 + tw * 0.7, 5, W - tw * 1.4);
    }
    if (def.weapon === 'flame') {
      // Fuel tank on the back deck.
      ctx.fillStyle = pal.turret;
      ctx.strokeStyle = pal.edge;
      ctx.beginPath(); ctx.arc(-L / 2 + 9, 0, W * 0.16, 0, TAU); ctx.fill(); ctx.stroke();
    }
    tankMarks(ctx, def, opts);
    ctx.restore();

    ctx.save();
    if (opts.alpha != null) ctx.globalAlpha = ga;
    ctx.translate(x, y);
    if (def.cls === 'td') {
      ctx.save();
      ctx.rotate(angle);
      ctx.fillStyle = pal.turret;
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = 1.5;
      roundRect(ctx, -L * 0.36, -W * 0.3, L * 0.52, W * 0.6, 3);
      ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.translate(Math.cos(angle) * L * 0.12, Math.sin(angle) * L * 0.12);
      ctx.rotate(turret);
      ctx.fillStyle = pal.gun;
      ctx.fillRect(0, -2.6, def.gunLen - L * 0.12, 5.2);
      ctx.fillRect(def.gunLen - L * 0.12 - 4, -3.6, 4, 7.2);
      ctx.fillStyle = pal.edge;
      roundRect(ctx, -5, -5.5, 9, 11, 2);
      ctx.fill();
    } else {
      ctx.rotate(turret);
      const tr = W * 0.34;
      const gw = def.cls === 'heavy' ? 5.6 : def.cls === 'medium' ? 4.6 : 3.8;
      ctx.fillStyle = pal.gun;
      if (def.weapon === 'mg') {
        // Twin machine-gun barrels.
        ctx.fillRect(0, -3.2, def.gunLen, 1.8);
        ctx.fillRect(0, 1.4, def.gunLen, 1.8);
      } else if (def.weapon === 'flame') {
        // Short, wide flame projector.
        ctx.fillRect(0, -3.4, def.gunLen, 6.8);
        ctx.beginPath(); ctx.moveTo(def.gunLen, -4.6); ctx.lineTo(def.gunLen + 4, -2); ctx.lineTo(def.gunLen + 4, 2); ctx.lineTo(def.gunLen, 4.6); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillRect(0, -gw / 2, def.gunLen, gw);
        ctx.fillRect(def.gunLen - 4, -gw / 2 - 1.2, 4, gw + 2.4);
      }
      ctx.fillStyle = pal.turret;
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = 1.5;
      roundRect(ctx, -tr * 1.15, -tr, tr * 2.15, tr * 2, tr * 0.6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.edge;
      ctx.globalAlpha = 0.6 * ga;
      ctx.beginPath(); ctx.arc(-tr * 0.35, tr * 0.3, tr * 0.28, 0, TAU); ctx.fill();
      ctx.globalAlpha = ga;
    }
    ctx.restore();
  }

  function drawClassIcon(ctx, cls, x, y, s, fill, stroke) {
    ctx.beginPath();
    if (cls === 'light') { ctx.moveTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.55, y); ctx.lineTo(x, y + s * 0.7); ctx.lineTo(x - s * 0.55, y); }
    else if (cls === 'medium') { ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.8, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.8, y); }
    else if (cls === 'heavy') { ctx.rect(x - s * 0.75, y - s * 0.75, s * 1.5, s * 1.5); }
    else { ctx.moveTo(x - s * 0.8, y - s * 0.6); ctx.lineTo(x + s * 0.8, y - s * 0.6); ctx.lineTo(x, y + s * 0.8); }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }

  function buildGround(map) {
    const s = 0.5;
    const c = document.createElement('canvas');
    c.width = Math.ceil(map.W * s);
    c.height = Math.ceil(map.H * s);
    const g = c.getContext('2d');
    g.scale(s, s);
    if (ART()) { SS.art.paintGround(g, map); return c; }
    const style = map.def.ground || { base: '#6b8a4b' };
    g.fillStyle = style.base;
    g.fillRect(0, 0, map.W, map.H);
    const rng = U.makeRng(42);
    const greens = map.id === 'quarry' ? BLOTS.quarry : BLOTS[style.blots] || BLOTS.grass;
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = rng.pick(greens);
      g.beginPath();
      g.arc(rng() * map.W, rng() * map.H, rng.range(18, 90), 0, TAU);
      g.fill();
    }
    if (map.def.fields) drawFields(g, map);
    paveAreas(g, map, 'rgba(146,138,118,0.6)');
    g.strokeStyle = 'rgba(178,152,106,0.5)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 62;
    for (const r of map.def.ringRoads || []) { g.beginPath(); g.arc(map.W / 2, map.H / 2, r, 0, TAU); g.stroke(); }
    for (let team = 0; team < map.lanes.length; team++) {
      const own = (map.harvestBase || map).bases[team]; // (Harvest Night's map copy keeps only the yard)
      for (const name of Object.keys(map.lanes[team])) {
        g.beginPath();
        g.moveTo(own.x, own.y);
        for (const p of map.lanes[team][name].points) g.lineTo(p.x, p.y);
        g.stroke();
      }
    }
    for (const road of map.def.roads || []) {
      g.beginPath();
      road.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(60,50,30,0.16)' : 'rgba(200,210,150,0.12)';
      g.fillRect(rng() * map.W, rng() * map.H, 3, 3);
    }
    if (map.water || map.slow) drawWater(g, map);
    return c;
  }

  // Extra ground blots for each map's style (Holloway keeps 'grass').
  const BLOTS = {
    grass: ['rgba(96,126,64,0.5)', 'rgba(122,150,86,0.45)', 'rgba(88,116,58,0.5)', 'rgba(134,158,94,0.35)'],
    quarry: ['rgba(120,110,86,0.45)', 'rgba(150,140,112,0.4)', 'rgba(108,100,80,0.45)', 'rgba(96,120,70,0.3)'],
    town: ['rgba(128,124,102,0.4)', 'rgba(104,116,82,0.4)', 'rgba(146,138,114,0.3)', 'rgba(92,104,74,0.4)'],
    farm: ['rgba(84,108,56,0.5)', 'rgba(106,126,70,0.45)', 'rgba(74,96,50,0.5)', 'rgba(118,132,80,0.35)'],
  };

  // Crop fields: a golden patch with furrows (drawn only).
  function drawFields(g, map) {
    const rng = U.makeRng(11);
    for (const f of map.def.fields) {
      g.fillStyle = 'rgba(176,156,84,0.55)';
      roundRect(g, f.x, f.y, f.w, f.h, 18);
      g.fill();
      g.strokeStyle = 'rgba(120,100,50,0.35)';
      g.lineWidth = 4;
      g.beginPath();
      for (let y = f.y + 14; y < f.y + f.h - 6; y += 18) { g.moveTo(f.x + 10, y); g.lineTo(f.x + f.w - 10, y); }
      g.stroke();
      for (let i = 0; i < f.w * f.h / 900; i++) {
        g.fillStyle = rng() < 0.5 ? 'rgba(220,200,120,0.3)' : 'rgba(110,96,50,0.25)';
        g.fillRect(f.x + rng() * f.w, f.y + rng() * f.h, 4, 4);
      }
    }
  }

  // Rivers and ponds: muddy banks, deep water, shallow fords with stepping
  // stones, and stone bridges over the gaps.
  function drawWater(g, map) {
    const rng = U.makeRng(5);
    g.fillStyle = '#5d5638';
    for (const w of map.water || []) { roundRect(g, w.left - 9, w.top - 4, w.w + 18, w.h + 8, 14); g.fill(); }
    for (const w of map.slow || []) { roundRect(g, w.left - 4, w.top, w.w + 8, w.h, 30); g.fill(); }
    for (const w of map.slow || []) {
      g.fillStyle = 'rgba(96,146,170,0.85)';
      roundRect(g, w.left, w.top, w.w, w.h, 30); g.fill();
      g.fillStyle = 'rgba(150,145,130,0.8)';
      for (let i = 0; i < w.w * w.h / 1500; i++) { g.beginPath(); g.arc(w.left + 10 + rng() * (w.w - 20), w.top + 10 + rng() * (w.h - 20), rng.range(3, 8), 0, TAU); g.fill(); }
    }
    for (const w of map.water || []) {
      g.fillStyle = '#376a8c';
      roundRect(g, w.left, w.top, w.w, w.h, 8); g.fill();
      g.fillStyle = 'rgba(30,70,100,0.6)';
      g.fillRect(w.left + w.w * 0.25, w.top, w.w * 0.5, w.h);
    }
    for (const b of map.bridges || []) {
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(b.left + 6, b.top + 8, b.w, b.h);
      g.fillStyle = '#9a8f7c';
      g.fillRect(b.left, b.top, b.w, b.h);
      g.strokeStyle = 'rgba(70,62,50,0.45)';
      g.lineWidth = 2;
      g.beginPath();
      for (let x = b.left + 16; x < b.left + b.w; x += 16) { g.moveTo(x, b.top + 10); g.lineTo(x, b.top + b.h - 10); }
      g.stroke();
      g.fillStyle = '#7c7162';   // parapets
      g.fillRect(b.left, b.top, b.w, 8);
      g.fillRect(b.left, b.top + b.h - 8, b.w, 8);
    }
  }

  // ---- Props: fences, crates, hay bales and sheds, standing or broken ------------
  const PROP_ART = {
    fence(ctx, p) {
      const horiz = p.w >= p.h, len = horiz ? p.w : p.h;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (!horiz) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-len / 2 + 3, -1, len, 6);
      ctx.strokeStyle = '#8c6c45';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-len / 2, -2); ctx.lineTo(len / 2, -2);
      ctx.moveTo(-len / 2, 2); ctx.lineTo(len / 2, 2);
      ctx.stroke();
      ctx.fillStyle = '#5c452c';
      for (let x = -len / 2; x <= len / 2 + 0.1; x += len / Math.max(1, Math.round(len / 24))) ctx.fillRect(x - 2.5, -4, 5, 8);
      ctx.restore();
    },
    crate(ctx, p) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      shadowRect(ctx, p.left, p.top, p.w, p.h, 4, 5);
      ctx.fillStyle = '#a77b47';
      ctx.strokeStyle = '#5e4122';
      ctx.lineWidth = 2;
      ctx.fillRect(p.left, p.top, p.w, p.h);
      ctx.strokeRect(p.left, p.top, p.w, p.h);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.left + 3, p.top + 3); ctx.lineTo(p.left + p.w - 3, p.top + p.h - 3);
      ctx.moveTo(p.left + p.w - 3, p.top + 3); ctx.lineTo(p.left + 3, p.top + p.h - 3);
      ctx.stroke();
    },
    hay(ctx, p) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      shadowCircle(ctx, p.x, p.y, p.r, 4, 5);
      ctx.fillStyle = '#d6b85a';
      ctx.strokeStyle = '#9c7f33';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.62, 0.4, 5.2); ctx.arc(p.x, p.y, p.r * 0.3, 5.2, 0.4, true); ctx.stroke();
    },
    shed(ctx, p, frac) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      shadowRect(ctx, p.left, p.top, p.w, p.h, 7, 8);
      ctx.fillStyle = '#7b5738';
      ctx.strokeStyle = '#3f2c1b';
      ctx.lineWidth = 2.5;
      ctx.fillRect(p.left, p.top, p.w, p.h);
      ctx.strokeRect(p.left, p.top, p.w, p.h);
      ctx.strokeStyle = 'rgba(50,34,20,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = p.left + 8; x < p.left + p.w; x += 8) { ctx.moveTo(x, p.top + 2); ctx.lineTo(x, p.top + p.h - 2); }
      ctx.stroke();
      ctx.strokeStyle = '#5c3f26';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(p.left + 4, p.y); ctx.lineTo(p.left + p.w - 4, p.y); ctx.stroke();
      if (frac < 1) {
        // Shell damage: scorching and holes as it weakens.
        ctx.fillStyle = `rgba(25,18,12,${(0.55 * (1 - frac)).toFixed(2)})`;
        ctx.fillRect(p.left, p.top, p.w, p.h);
        ctx.fillStyle = 'rgba(15,10,6,0.8)';
        const holes = Math.ceil((1 - frac) * 4);
        for (let i = 0; i < holes; i++) ctx.fillRect(p.left + ((i * 37 + p.id * 13) % (p.w - 12)) + 3, p.top + ((i * 23 + p.id * 7) % (p.h - 12)) + 3, 7, 6);
      }
    },
  };

  // Broken props leave splinters (or loose straw) scattered where they stood.
  function debrisFor(p) {
    const rng = U.makeRng(p.id * 7919 + 13);
    const n = p.type === 'shed' ? 22 : p.type === 'fence' ? Math.max(4, Math.round(Math.max(p.w, p.h) / 18)) : 8;
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push({
        x: p.left + rng() * p.w + rng.range(-8, 8), y: p.top + rng() * p.h + rng.range(-8, 8),
        a: rng() * TAU, l: p.type === 'hay' ? rng.range(2, 5) : rng.range(6, p.type === 'shed' ? 22 : 14),
      });
    }
    return out;
  }
  const DEBRIS_COL = { fence: '#6a5236', crate: '#7d5c36', hay: '#c2a650', shed: '#4a3522' };

  // Track marks: a capped ring buffer of short tread prints laid behind moving
  // tanks, fading out over TRACK_LIFE seconds (render only).
  const TRACK_MAX = 1600, TRACK_LIFE = 14, TRACK_STEP = 9;

  // Which gun report a tank's shot makes.
  function gunSound(def) {
    if (def.weapon === 'mg') return 'mg';
    if (def.weapon === 'flame') return 'flame';
    if (def.dmg >= 800) return 'gun_huge';
    if (def.dmg >= 280) return 'gun_big';
    if (def.dmg >= 140) return 'gun_medium';
    return 'gun_small';
  }

  function paveAreas(g, map, colour) {
    g.fillStyle = colour;
    for (const a of map.def.paved || []) {
      if (a.circle) { g.beginPath(); g.arc(a.x, a.y, a.r, 0, TAU); g.fill(); }
      else { roundRect(g, a.x, a.y, a.w, a.h, a.r || 0); g.fill(); }
    }
  }

  function buildMini(map, w) {
    const h = (w * map.H) / map.W;
    const c = document.createElement('canvas');
    c.width = w * 2;
    c.height = h * 2;
    const g = c.getContext('2d');
    const s = (w * 2) / map.W;
    g.scale(s, s);
    g.fillStyle = (map.def.ground && map.def.ground.mini) || '#4f6a3a';
    g.fillRect(0, 0, map.W, map.H);
    g.fillStyle = '#7d7444';
    for (const f of map.def.fields || []) g.fillRect(f.x, f.y, f.w, f.h);
    paveAreas(g, map, '#6a6658');
    g.fillStyle = '#4f7f9a';
    for (const w of map.slow || []) g.fillRect(w.left, w.top, w.w, w.h);
    g.fillStyle = '#2f5d7c';
    for (const w of map.water || []) g.fillRect(w.left, w.top, w.w, w.h);
    g.fillStyle = '#8a806e';
    for (const b of map.bridges || []) g.fillRect(b.left, b.top, b.w, b.h);
    g.fillStyle = '#3e5c2d';
    for (const b of map.bushes) { g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fill(); }
    g.fillStyle = '#2d2c29';
    for (const o of map.obstacles) if (!o.struct) g.fillRect(o.left, o.top, o.w, o.h);
    g.fillStyle = '#5a5850';
    for (const r of map.rocks) { g.beginPath(); g.arc(r.x, r.y, r.r, 0, TAU); g.fill(); }
    return c;
  }

  // ---- Beyond the border ----------------------------------------------------------
  // Scenery past the playable edge, so a map doesn't end in a void: the same ground,
  // roads and rivers carrying on, and trees, rocks, crop fields and buildings to suit
  // the map, out to OUT px past each edge, dimmed a little, with a red line on the real
  // border (drawBorder). Built once per map from its own seeded numbers. Purely
  // visual: nothing out here touches the battle, and tanks still stop at the edge.
  const OUT = 1700, OUT_CLEAR = 70;   // how far it reaches; a clear strip along the border
  // Per million px² of outskirts.
  const OUT_MIX = {
    grass: { trees: 7, rocks: 1.2, houses: 0.35, fields: 0.45 },
    town: { trees: 3.5, rocks: 0.5, houses: 3.4, fields: 0.15 },
    farm: { trees: 5, rocks: 0.6, houses: 0.6, fields: 1.1 },
    quarry: { trees: 2.5, rocks: 7, houses: 0.12, fields: 0 },
  };

  function buildOutskirts(map) {
    const W = map.W, H = map.H;
    const style = map.id === 'quarry' ? 'quarry' : (map.def.ground && map.def.ground.blots) || 'grass';
    const mix = OUT_MIX[style] || OUT_MIX.grass;
    let seed = 9173;
    for (const ch of map.id) seed = (seed * 31 + ch.charCodeAt(0)) % 1000003;
    const rng = U.makeRng(seed);
    const base = (map.def.ground && map.def.ground.base) || '#6b8a4b';
    // Ground: a 512 px tile in the map's own colours, repeated (blots wrap round the
    // tile's edges so the repeat doesn't show).
    const tile = document.createElement('canvas');
    tile.width = tile.height = 512;
    const tg = tile.getContext('2d');
    tg.fillStyle = base;
    tg.fillRect(0, 0, 512, 512);
    const greens = BLOTS[style] || BLOTS.grass;
    for (let i = 0; i < 40; i++) {
      tg.fillStyle = rng.pick(greens);
      const x = rng() * 512, y = rng() * 512, r = rng.range(18, 70);
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) { tg.beginPath(); tg.arc(x + ox, y + oy, r, 0, TAU); tg.fill(); }
    }
    for (let i = 0; i < 120; i++) {
      tg.fillStyle = rng() < 0.5 ? 'rgba(60,50,30,0.16)' : 'rgba(200,210,150,0.12)';
      tg.fillRect(rng() * 512, rng() * 512, 3, 3);
    }
    // Roads carry on outwards: the map's own roads that reach an edge, a road out behind
    // each team's base, and the quarry's four roads off its ring.
    const roads = [];
    const far = OUT + 300;
    const outward = (a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      roads.push([b, { x: b.x + (dx / d) * far, y: b.y + (dy / d) * far }]);
    };
    const nearEdge = (q) => q.x < 40 || q.y < 40 || q.x > W - 40 || q.y > H - 40;
    for (const r of map.def.roads || []) {
      if (r.length < 2) continue;
      if (nearEdge(r[r.length - 1])) outward(r[r.length - 2], r[r.length - 1]);
      if (nearEdge(r[0])) outward(r[1], r[0]);
    }
    if (!(map.def.roads || []).length && map.def.ringRoads) {
      const rr = map.def.ringRoads[0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) outward({ x: W / 2, y: H / 2 }, { x: W / 2 + dx * rr, y: H / 2 + dy * rr });
    } else if (!(map.def.roads || []).length && map.bases && map.lanes && map.lanes.length) {
      for (const b of map.bases) {
        const d = [[b.x, -1, 0], [W - b.x, 1, 0], [b.y, 0, -1], [H - b.y, 0, 1]].sort((p, q) => p[0] - q[0])[0];
        outward({ x: b.x - d[1], y: b.y - d[2] }, { x: b.x, y: b.y });
      }
    }
    // Rivers that run off the map carry on.
    const water = [];
    for (const w of map.water || []) {
      if (w.top < 40) water.push({ left: w.left, top: -far, w: w.w, h: w.top + far + 20 });
      if (w.top + w.h > H - 40) water.push({ left: w.left, top: w.top + w.h - 20, w: w.w, h: H - (w.top + w.h) + far + 20 });
      if (w.left < 40) water.push({ left: -far, top: w.top, w: w.left + far + 20, h: w.h });
      if (w.left + w.w > W - 40) water.push({ left: w.left + w.w - 20, top: w.top, w: W - (w.left + w.w) + far + 20, h: w.h });
    }
    // Scatter scenery, never on a road or river, never overlapping, and leaving a clear
    // strip along the border so the red line reads.
    const taken = [];
    const segDist = (x, y, a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
      const t = U.clamp(((x - a.x) * dx + (y - a.y) * dy) / L, 0, 1);
      return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
    };
    const free = (x, y, r) => {
      if (x > -OUT_CLEAR - r && x < W + OUT_CLEAR + r && y > -OUT_CLEAR - r && y < H + OUT_CLEAR + r) return false;
      for (const rd of roads) if (segDist(x, y, rd[0], rd[1]) < r + 45) return false;
      for (const w of water) if (x > w.left - r - 40 && x < w.left + w.w + r + 40 && y > w.top - r - 40 && y < w.top + w.h + r + 40) return false;
      for (const t of taken) if (Math.hypot(t.x - x, t.y - y) < t.r + r + 14) return false;
      return true;
    };
    const area = ((W + 2 * OUT) * (H + 2 * OUT) - W * H) / 1e6;
    const place = (per, rMin, rMax, make) => {
      const n = Math.round(per * area), out = [];
      for (let tries = 0; out.length < n && tries < n * 40; tries++) {
        const r = rng.range(rMin, rMax), x = rng.range(-OUT + r, W + OUT - r), y = rng.range(-OUT + r, H + OUT - r);
        if (!free(x, y, r)) continue;
        taken.push({ x, y, r });
        out.push(make(x, y, r));
      }
      return out;
    };
    const fields = place(mix.fields, 150, 260, (x, y, r) => {
      const wide = rng() < 0.5, w = r * (wide ? 1.7 : 1.1), h = r * (wide ? 1.1 : 1.7);
      return { x: x - w / 2, y: y - h / 2, w, h };
    });
    const houses = place(mix.houses, 38, 72, (x, y, r) => {
      const wide = rng() < 0.5, w = r * (wide ? 1.6 : 1.05), h = r * (wide ? 1.05 : 1.6);
      return { left: x - w / 2, top: y - h / 2, w, h, x, y };
    });
    const rocks = place(mix.rocks, 12, 38, (x, y, r) => ({ x, y, r }));
    const trees = place(mix.trees, 30, 75, (x, y, r) => {
      const blobs = [];
      const n = 5 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const a = rng() * TAU, d = rng() * r * 0.5;
        blobs.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r: r * rng.range(0.45, 0.65) });
      }
      return { x, y, r, blobs };
    });
    return { tile, base, roads, water, fields, houses, rocks, trees, style };
  }

  function bushShapes(map) {
    const rng = U.makeRng(7);
    return map.bushes.map((b) => {
      const blobs = [];
      const n = 5 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const a = rng() * TAU, d = rng() * b.r * 0.5;
        blobs.push({ x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, r: b.r * rng.range(0.45, 0.65) });
      }
      return { b, blobs };
    });
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.fog = document.createElement('canvas');
      this.fctx = this.fog.getContext('2d');
      this.cam = { x: 1500, y: 1000, zoom: 1 };
      this.now = 0;          // effects clock: runs at game speed
      this.uiNow = 0;        // on-screen text clock: real time, so messages stay readable at any game speed
      this.timeScale = 1;    // game speed (settings) times the spectator fast-forward
      this.speedLabel = '';  // shown under the timer when the game speed isn't 1x
      this.game = null;
      this.groundFor = null;
      this.focus = null;
      this.spectate = null;
      this.touch = false;
      // Watching a replay: { follow: tank or null (free camera), fog: 'off' | 'team0' |
      // 'team1' | 'follow', labels: bool }. Null in a live battle.
      this.watch = null;
      this.quiet = false;   // no sound (fast playback, seeking)
      this.frozen = false;  // effects stand still (paused replay)
      this.miniRect = null;
      this.combatAt = -99;  // last shot or hit near the camera (battle music)
      this.clearTracks();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      if (SS.art) SS.art.onChange(() => this.refreshArt());
    }

    // The Art style changed, or the art pack's images finished loading: rebuild the cached
    // ground and let the outskirts make their pattern again.
    refreshArt() {
      this.outPattern = null;
      this.groundFor = null;
      if (!this.game) return;
      this.ground = buildGround(this.game.map);
      this.groundFor = this.game.map.def;
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      // The canvas's own size on screen (SS.viewport), which the touch controls use too.
      const v = SS.viewport ? SS.viewport(this.canvas) : { w: window.innerWidth, h: window.innerHeight, safe: undefined };
      this.w = v.w;
      this.h = v.h;
      this.safe = v.safe;
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.fog.width = this.canvas.width;
      this.fog.height = this.canvas.height;
      if (!this.watch) this.cam.zoom = baseZoom(this.w, this.h, this.touch);
    }

    setGame(game, keepCamera = false) {
      this.game = game;
      // Keyed by the map's definition: maps with props give each battle its own copy.
      if (this.groundFor !== game.map.def) {
        this.ground = buildGround(game.map);
        this.mini = buildMini(game.map, 200);
        this.bushes = bushShapes(game.map);
        this.outskirts = buildOutskirts(game.map);
        this.outPattern = null;
        this.groundFor = game.map.def;
      }
      this.debris = new Map();
      this.clearTracks();
      this.particles = [];
      this.texts = [];
      this.icons = [];
      this.feed = [];
      this.chat = [];
      this.hitDirs = [];
      this.lampUntil = -1;
      this.shake = 0;
      this.spectate = null;
      this.treads = new Map();
      // Weather and time of day: drawing only (and sound), none of it touches the battle.
      this.tod = game.timeOfDay || 'day';
      this.wxId = game.weatherId || 'clear';
      this.rainK = { rain: 0.55, storm: 0.85, severe: 1 }[this.wxId] || 0;   // how hard it rains
      this.drops = null;      // rain streaks (screen space, pooled)
      this.splashes = null;   // rain splashes (pooled)
      this.lights = [];       // night: short-lived lights from muzzle flashes, hits and explosions
      this.flash = 0;         // lightning: how bright the sky is right now (0..1)
      this.thunders = [];     // thunder still on its way: { at, vol }
      this.stormArt = null;   // hurricanes: debris orbiting each one
      this.stormTextAt = -99;
      this.camPrev = null;
      if (this.resetYield) this.resetYield();
      if (keepCamera) return;
      const p = game.player;
      this.cam.x = p ? p.x + 200 : game.map.W / 2;
      this.cam.y = p ? p.y : game.map.H / 2;
    }

    // The tank the HUD is about: yours in a battle, the followed one in a replay.
    subject() {
      return this.watch ? this.watch.follow : this.game.player;
    }

    // Whose eyes the fog uses: a team number, or null for no fog (replays only).
    seenBy() {
      const w = this.watch;
      if (!w) {
        // Free-for-all has no teammates, so once you're out the fog would hide
        // everyone: lift it and let you watch the rest of the fight.
        const g = this.game;
        return g.mode === 'ffa' && g.player && !g.player.alive ? null : 0;
      }
      if (w.fog === 'team0') return 0;
      if (w.fog === 'team1') return 1;
      if (w.fog === 'follow') return w.follow ? w.follow.team : null;
      return null;
    }

    visible(t) {
      const v = this.seenBy();
      return v === null || t.team === v || this.game.isSpotted(t, v);
    }

    teamName(k) {
      if (this.game.mode === 'ffa') return '';
      if (this.game.player) return k === this.game.player.team ? 'Your team' : 'Enemy';
      return k === 0 ? 'Blue' : 'Red';
    }

    // Drop effects (after jumping to another point in a replay).
    clearEffects() {
      this.particles = [];
      this.texts = [];
      this.icons = [];
      this.feed = [];
      this.chat = [];
      this.hitDirs = [];
      this.shake = 0;
      this.lights = [];
      this.flash = 0;
      this.thunders = [];
      if (this.resetYield) this.resetYield();
      this.clearTracks();
    }

    // ---- Track marks ----------------------------------------------------------

    clearTracks() {
      this.tracks = {
        x: new Float32Array(TRACK_MAX), y: new Float32Array(TRACK_MAX), a: new Float32Array(TRACK_MAX),
        len: new Float32Array(TRACK_MAX), hw: new Float32Array(TRACK_MAX), t: new Float32Array(TRACK_MAX), n: 0, head: 0,
      };
      this.trackLast = new Map();
    }

    // Lay a print every few pixels behind each tank on the ground that you can see
    // (so hidden enemies leave no trail).
    recordTracks() {
      const T = this.tracks, me = this.subject();
      for (const t of this.game.tanks) {
        if (!t.alive || t.z > 0.5 || !(t === me || this.visible(t))) { this.trackLast.delete(t); continue; }
        const last = this.trackLast.get(t);
        if (!last) { this.trackLast.set(t, { x: t.x, y: t.y }); continue; }
        const dx = t.x - last.x, dy = t.y - last.y, d = Math.hypot(dx, dy);
        if (d < TRACK_STEP) continue;
        if (d < 60) {   // longer means it jumped (a replay seek, a landing): no streak
          const k = T.head;
          T.x[k] = (t.x + last.x) / 2; T.y[k] = (t.y + last.y) / 2;
          T.a[k] = Math.atan2(dy, dx); T.len[k] = d + 1; T.hw[k] = t.def.wid * 0.38; T.t[k] = this.now;
          T.head = (k + 1) % TRACK_MAX;
          T.n = Math.min(TRACK_MAX, T.n + 1);
        }
        last.x = t.x; last.y = t.y;
      }
    }

    // Two short dark strokes per print, batched into a few paths by age.
    drawTracks(ctx) {
      const T = this.tracks;
      if (!T.n) return;
      const v = this.viewRect(40), B = 4;
      if (ART()) {
        // The pack's tread print, one slice per mark, fading with age.
        for (let k = 0; k < T.n; k++) {
          const age = this.now - T.t[k], x = T.x[k], y = T.y[k];
          if (age >= TRACK_LIFE || x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
          ctx.globalAlpha = 0.42 * (1 - age / TRACK_LIFE);
          SS.art.drawTrackMark(ctx, x, y, T.a[k], T.len[k], T.hw[k], k);
        }
        ctx.globalAlpha = 1;
        return;
      }
      ctx.lineCap = 'butt';
      ctx.lineWidth = 5;
      for (let b = 0; b < B; b++) {
        ctx.beginPath();
        let any = false;
        for (let k = 0; k < T.n; k++) {
          const age = this.now - T.t[k];
          if (age < (b * TRACK_LIFE) / B || age >= ((b + 1) * TRACK_LIFE) / B) continue;
          const x = T.x[k], y = T.y[k];
          if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
          const c = Math.cos(T.a[k]), s = Math.sin(T.a[k]), h = T.len[k] / 2, w = T.hw[k];
          ctx.moveTo(x - c * h - s * w, y - s * h + c * w); ctx.lineTo(x + c * h - s * w, y + s * h + c * w);
          ctx.moveTo(x - c * h + s * w, y - s * h - c * w); ctx.lineTo(x + c * h + s * w, y + s * h - c * w);
          any = true;
        }
        if (any) {
          ctx.strokeStyle = `rgba(48,38,24,${(0.2 * (1 - (b + 0.5) / B)).toFixed(3)})`;
          ctx.stroke();
        }
      }
    }

    // ---- Props and water ---------------------------------------------------------

    drawProps(ctx) {
      const v = this.viewRect(), PROP = SS.map.PROP, kenney = ART();
      for (const p of this.game.map.props) {
        if (p.left > v.x1 || p.left + p.w < v.x0 || p.top > v.y1 || p.top + p.h < v.y0) continue;
        if (p.alive) {
          const frac = p.hp / PROP[p.type].hp;
          if (!(kenney && SS.art.drawProp(ctx, p, frac, ART_HELP))) PROP_ART[p.type](ctx, p, frac);
          continue;
        }
        let d = this.debris.get(p);
        if (!d) { d = debrisFor(p); this.debris.set(p, d); }
        ctx.strokeStyle = DEBRIS_COL[p.type];
        ctx.lineWidth = p.type === 'hay' ? 2 : 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const q of d) { const c = Math.cos(q.a) * q.l / 2, s = Math.sin(q.a) * q.l / 2; ctx.moveTo(q.x - c, q.y - s); ctx.lineTo(q.x + c, q.y + s); }
        ctx.stroke();
      }
    }

    // Light glints drifting down the river.
    drawWaterFx(ctx) {
      const v = this.viewRect();
      ctx.strokeStyle = 'rgba(200,228,245,0.22)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const w of this.game.map.water) {
        if (w.left > v.x1 || w.left + w.w < v.x0 || w.top > v.y1 || w.top + w.h < v.y0) continue;
        const n = Math.ceil(w.h / 45);
        for (let i = 0; i < n; i++) {
          const x = w.left + 12 + ((i * 53 + w.left) % (w.w - 24));
          const y = w.top + ((i * 45 + this.now * 22) % w.h);
          ctx.moveTo(x, y); ctx.lineTo(x, Math.min(w.top + w.h - 2, y + 12));
        }
      }
      ctx.stroke();
    }

    screenToWorld(sx, sy) {
      return { x: (sx - this.w / 2) / this.cam.zoom + this.cam.x, y: (sy - this.h / 2) / this.cam.zoom + this.cam.y };
    }

    worldToScreen(x, y) {
      return { x: (x - this.cam.x) * this.cam.zoom + this.w / 2, y: (y - this.cam.y) * this.cam.zoom + this.h / 2 };
    }

    // ---- Events -> effects and sound ----------------------------------------

    sound(name, x, y, vol = 1) {
      if (!SS.audio || this.quiet) return;
      const d = U.dist(x, y, this.cam.x, this.cam.y);
      const v = vol * U.clamp(1 - d / 1400, 0, 1);
      if (v > 0.02) SS.audio.play(name, v);
    }

    addParticles(x, y, n, o) {
      for (let i = 0; i < n; i++) {
        const a = o.angle != null ? o.angle + (Math.random() - 0.5) * (o.spread || 1) : Math.random() * TAU;
        const life = (o.life || 0.6) * (0.6 + Math.random() * 0.6);
        // `reach`: travel a random distance from reachMin to all of `reach` px in its life
        // (speed decays at 3 a second, so distance = speed × (1 − e^(−3 × life)) ÷ 3).
        const sp = o.reach ? (3 * o.reach * ((o.reachMin || 0.3) + Math.random() * (1 - (o.reachMin || 0.3)))) / (1 - Math.exp(-3 * life))
          : (o.speed || 60) * (0.4 + Math.random() * 0.8);
        this.particles.push({
          kind: o.kind || 'smoke', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life, max: life, r: (o.r || 6) * (0.6 + Math.random() * 0.8), grow: o.grow || 0, color: o.color || '120,120,120',
          alpha: o.alpha || 0.5, seed: (Math.random() * 1e9) | 0,
        });
      }
    }

    // One art-pack sprite as a particle (an explosion, a muzzle flash): `key` is its image
    // (SS.art.FILES), r half its width, rot its turn; it fades over its life as it grows.
    addSprite(key, x, y, o = {}) {
      if (this.particles.length > 900) return;
      this.particles.push({ kind: 'img', key, x, y, vx: o.vx || 0, vy: o.vy || 0, life: o.life || 0.5, max: o.life || 0.5,
        r: o.r || 20, grow: o.grow || 0, alpha: o.alpha || 1, rot: o.rot || 0, anchorTop: !!o.anchorTop, seed: 0, color: '0,0,0' });
    }

    addText(x, y, text, color, size = 16, sub = null) {
      this.texts.push({ x, y, text, color, size, life: 1.4, max: 1.4, sub });
    }

    // Hit feedback on a tank goes above its name and health bar (above the hull for your own
    // tank, which has neither), never over the tank itself, so you can still see which way it
    // faces. Damage (add > 0) tots up while hits keep coming within 0.8 s: one number for a
    // machine gun's burst or a flamethrower's ticks, not a stack of them.
    addTankText(tank, text, color, size, sub = null, add = 0) {
      if (add) {
        const old = this.texts.find((t) => t.tank === tank && t.color === color && t.total != null && this.uiNow - t.at < 0.8);
        if (old) {
          old.total += add;
          old.text = '-' + old.total;
          old.life = old.max;
          old.at = this.uiNow;
          old.pop = 1;
          if (sub) old.sub = sub;
          return;
        }
      }
      this.texts.push({ tank, x: tank.x, y: tank.y, text: add ? '-' + add : text, total: add || null, color, size, sub,
        life: 1.2, max: 1.2, rise: 0, pop: 0, at: this.uiNow });
    }

    // A shell that didn't get through: a small shield pops out of the armour where it struck,
    // one per hit (grey: no penetration; blue with an arrow: ricochet).
    addHitIcon(e, kind) {
      const t = e.target;
      let dx = e.x - t.x, dy = e.y - t.y;
      const d = Math.hypot(dx, dy);
      if (d < 1) { dx = 0; dy = -1; } else { dx /= d; dy /= d; }
      const j = (Math.random() - 0.5) * 0.9, c = Math.cos(j), sn = Math.sin(j);
      const sp = 75 + Math.random() * 25;
      this.icons.push({ x: e.x, y: e.y, ox: 0, oy: 0, vx: (dx * c - dy * sn) * sp, vy: (dx * sn + dy * c) * sp - 12, kind, life: 0.9, max: 0.9 });
      if (this.icons.length > 40) this.icons.shift();
    }

    consume(events) {
      const g = this.game, me = this.subject(), W = this.watch;
      for (const e of events) {
        if (e.type === 'fire') {
          const t = e.tank;
          const mx = t.x + Math.cos(e.angle) * t.def.gunLen, my = t.y + Math.sin(e.angle) * t.def.gunLen;
          const mg = t.def.weapon === 'mg';
          if (t === me || this.visible(t)) {
            const mz = ART() && SS.art.muzzle(t.def);
            if (mz) this.addSprite(mz.key, mx - Math.cos(e.angle) * 2, my - Math.sin(e.angle) * 2, { r: mz.r, life: mz.life, rot: e.angle - Math.PI / 2, anchorTop: true });
            else this.addParticles(mx, my, mg ? 2 : 6, { kind: 'flash', angle: e.angle, spread: 0.6, speed: 160, life: mg ? 0.06 : 0.12, r: mg ? 3 : 7, color: '255,220,140', alpha: 0.95 });
            if (!mg) this.addParticles(mx, my, 5, { kind: 'smoke', angle: e.angle, spread: 1.2, speed: 50, life: 0.9, r: 8, grow: 14, color: '190,190,180', alpha: 0.35 });
            if (this.tod === 'night') this.addLight(mx, my, mg ? 70 : 180, mg ? 0.06 : 0.16, '255,206,140', 0.95);
          }
          this.sound(gunSound(t.def), mx, my, mg ? 0.5 : 0.85);
          if (t === me || U.dist(t.x, t.y, this.cam.x, this.cam.y) < 700) this.combatAt = this.now;
          if (t === me && !W && !mg) this.shake = Math.max(this.shake, t.def.dmg >= 800 ? 0.35 : 0.18);
        } else if (e.type === 'impact') {
          this.addParticles(e.x, e.y, 6, { kind: 'smoke', speed: 40, life: 0.7, r: 6, grow: 10, color: '150,135,110', alpha: 0.45 });
          this.sound('thud', e.x, e.y, 0.35);
          if (e.ally && e.owner === me) this.addText(e.x, e.y, 'Ally in the way', COL.neutral, 13);
        } else if (e.type === 'prop' || e.type === 'propHit') {
          this.propFx(e);
        } else if (e.type === 'splash') {
          this.addParticles(e.x, e.y, 16, { kind: 'smoke', speed: 90, life: 0.7, r: 7, grow: 12, color: '190,220,240', alpha: 0.6 });
          this.sound('splash', e.x, e.y, 0.9);
        } else if (e.type === 'end') {
          // A short chime for your own result (not in replays).
          const r = e.result;
          if (!W && g.player && SS.audio && !this.quiet && r.winner !== -1) SS.audio.play(r.winner === g.player.team ? 'win' : 'lose', 0.8);
        } else if (e.type === 'hit') {
          if (e.target === me || e.shooter === me || U.dist(e.x, e.y, this.cam.x, this.cam.y) < 700) this.combatAt = this.now;
          const r = e.res;
          if (r.outcome === 'pen') {
            this.addParticles(e.x, e.y, 10, { kind: 'spark', speed: 220, life: 0.35, r: 2, color: '255,170,80', alpha: 1 });
            if (ART()) this.addParticles(e.x, e.y, 1, { kind: 'flash', speed: 0, life: 0.16, r: 7, color: '255,200,120', alpha: 0.9 });
            this.addParticles(e.x, e.y, 4, { kind: 'smoke', speed: 30, life: 1.1, r: 7, grow: 12, color: '70,65,60', alpha: 0.5 });
            if (this.tod === 'night') this.addLight(e.x, e.y, 110, 0.22, '255,170,90', 0.75);
            this.sound('pen', e.x, e.y, 0.9);
          } else if (r.outcome === 'ricochet') {
            this.addParticles(e.x, e.y, 9, { kind: 'spark', speed: 260, life: 0.3, r: 2, color: '220,240,255', alpha: 1 });
            this.sound('ricochet', e.x, e.y, 0.8);
          } else {
            this.addParticles(e.x, e.y, 7, { kind: 'spark', speed: 140, life: 0.25, r: 2, color: '200,200,190', alpha: 1 });
            this.sound('nopen', e.x, e.y, 0.8);
          }
          const modText = { tracks: 'Tracks hit', engine: 'Engine hit', gun: 'Gun damaged' }[r.module] || null;
          if (e.shooter === me) {
            if (r.outcome === 'pen') this.addTankText(e.target, null, '#ffcf5a', 15, modText, r.damage);
            else {
              this.addHitIcon(e, r.outcome === 'ricochet' ? 'ricochet' : 'nopen');
              if (modText) this.addTankText(e.target, modText, '#ffe9a8', 12);
            }
          }
          if (e.target === me) {
            const ownMod = { tracks: 'Tracks broken!', engine: 'Engine damaged!', gun: 'Gun damaged!' }[r.module] || null;
            if (r.outcome === 'pen') this.addTankText(me, null, '#ff7a66', 16, ownMod, r.damage);
            else {
              this.addHitIcon(e, r.outcome === 'ricochet' ? 'ricochet' : 'nopen');
              if (ownMod) this.addTankText(me, ownMod, '#ffe9a8', 13);
            }
            this.hitDirs.push({ angle: Math.atan2(e.shooter.y - me.y, e.shooter.x - me.x), until: this.now + 1.6, pen: r.outcome === 'pen' });
          }
        } else if (e.type === 'kill') {
          const v = e.victim;
          if (!ART()) this.addParticles(v.x, v.y, 18, { kind: 'flash', speed: 120, life: 0.35, r: 12, color: '255,170,70', alpha: 0.9 });
          this.addParticles(v.x, v.y, 14, { kind: 'smoke', speed: 45, life: 2.2, r: 12, grow: 22, color: '50,48,45', alpha: 0.55 });
          if (ART()) {
            // The smoke pack's explosions, over the smoke: three of its shapes, growing and
            // fading, the later ones a little smaller and longer-lived.
            for (let i = 0; i < 3; i++) {
              const a = Math.random() * TAU, d = i ? 10 + Math.random() * 12 : 0;
              this.addSprite(SS.art.variant('boom'), v.x + Math.cos(a) * d, v.y + Math.sin(a) * d,
                { r: 30 - i * 6, grow: 46 - i * 8, life: 0.55 + i * 0.12, rot: Math.random() * TAU });
            }
          }
          this.sound('explode', v.x, v.y, 1);
          this.feed.push({ killer: e.killer, victim: v, at: this.uiNow, cause: e.cause });
          if (!e.killer) this.addText(v.x, v.y - 30, e.cause === 'storm' ? 'Lost to the hurricane' : 'Lost to the zone', '#ff8a6a', 14);
          if (this.tod === 'night') this.addLight(v.x, v.y, 360, 1, '255,150,70', 1);
          if (v === me && !W) this.shake = 0.4;
        } else if (e.type === 'ram') {
          this.addParticles(e.x, e.y, 10, { kind: 'spark', speed: 180, life: 0.35, r: 2.5, color: '255,200,120', alpha: 1 });
          this.addParticles(e.x, e.y, 5, { kind: 'smoke', speed: 30, life: 0.9, r: 8, grow: 12, color: '120,110,95', alpha: 0.45 });
          this.sound('nopen', e.x, e.y, 1);
          this.sound('thud', e.x, e.y, 1);
          const show = (t) => t === me || this.visible(t);
          if (e.db > 0 && show(e.b)) this.addText(e.b.x, e.b.y - 26, `Ram -${e.db}`, e.a === me ? '#ffcf5a' : e.b === me ? '#ff7a66' : '#e8d8b8', 15);
          if (e.da > 0 && show(e.a)) this.addText(e.a.x, e.a.y - 26, `-${e.da}`, e.a === me ? '#ff7a66' : '#e8d8b8', 13);
          if ((e.a === me || e.b === me) && !W) this.shake = Math.max(this.shake, 0.25);
        } else if (e.type === 'jump' || e.type === 'land' || e.type === 'perch' || e.type === 'stomp' || e.type === 'aircrash') {
          this.lowgravFx(e, me);
        } else if (e.type === 'burn') {
          // Flame damage, totalled a few times a second.
          if (e.shooter === me) this.addTankText(e.target, null, '#ffb35a', 15, null, e.amount);
          if (e.target === me) {
            this.addTankText(me, null, '#ff7a66', 15, 'Burning!', e.amount);
            this.hitDirs.push({ angle: Math.atan2(e.shooter.y - me.y, e.shooter.x - me.x), until: this.now + 1, pen: true });
          }
        } else if (e.type === 'heal') {
          if (e.tank === me || this.visible(e.tank)) {
            const why = { kill: 'Kill heal', salvage: 'Scavenger', repair: 'Repaired' }[e.why] || 'Assist heal';
            this.addText(e.tank.x, e.tank.y - 40, `+${e.amount}`, '#7ad36b', e.tank === me ? 18 : 14, e.tank === me ? why : null);
          }
        } else if (e.type === 'ability' || e.type === 'abilityEnd' || e.type === 'abilityFail' || e.type === 'dash' || e.type === 'shield') {
          this.abilityEvent(e, me);
        } else if (e.type === 'say') {
          this.chat.push({ who: e.tank ? e.tank.name : 'Team', text: e.text, at: this.uiNow });
          if (this.chat.length > 6) this.chat.shift();
        } else if (e.type === 'spotted') {
          if (me && !W && e.target === me && e.team === 1 && me.alive) {
            this.lampUntil = this.now + 3.5;
            if (SS.audio && !this.quiet) SS.audio.play('lamp', 0.6);
          }
        } else if (e.type === 'lightning') {
          // A flash for everyone; the thunder arrives later the further off it struck.
          this.flash = Math.max(this.flash, e.power);
          const d = U.dist(e.x, e.y, this.cam.x, this.cam.y);
          this.thunders.push({ at: this.now + 0.15 + d / 1400, vol: e.power * U.clamp(1.15 - d / 2600, 0.3, 1) });
        } else if (e.type === 'stormHit') {
          if (e.tank === me && me.alive && this.now - this.stormTextAt > 0.6) {
            this.stormTextAt = this.now;
            this.addText(me.x, me.y - 30, '-' + e.amount, '#ff7a66', 15, 'Hurricane!');
            if (!W) this.shake = Math.max(this.shake, 0.12);
          }
        } else if (this.consumeYield) this.consumeYield(e);
      }
    }

    // ---- Weather and time of day (drawing only) ----------------------------------

    // Night: a short-lived light (muzzle flash, hit, explosion) for the light map.
    addLight(x, y, r, life, col, a) {
      if (this.lights.length < 40) this.lights.push({ x, y, r, life, max: life, col, a });
    }

    // The world transform for this frame (camera, zoom and shake).
    worldTransform(ctx) {
      const z = this.cam.zoom, dpr = this.dpr, k = this.shk || { x: 0, y: 0 };
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (this.w / 2 - this.cam.x * z + k.x), dpr * (this.h / 2 - this.cam.y * z + k.y));
    }

    // Rain darkens and wets the ground (under the tanks, so they stay clear).
    drawWet(ctx) {
      const v = this.viewRect(0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = this.wxId === 'rain' ? 'rgb(184,190,198)' : 'rgb(166,173,186)';
      ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Dawn and dusk: a warm grade and a glow from the low sun's side. Night: the
    // light map (dark blue, with headlights, base lamps, flashes and fires).
    drawSky(ctx) {
      const S = SKY[this.tod];
      if (!S) return;
      if (this.tod === 'night') { this.drawNight(ctx); return; }
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${S.grade})`;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalCompositeOperation = 'screen';
      const key = `${this.tod} ${this.w} ${this.h}`;
      if (this.glowKey !== key) {
        // One gradient per screen size, reused every frame.
        const x0 = S.sunX > 0 ? this.w : 0, gr = ctx.createLinearGradient(x0, 0, this.w - x0, this.h * 0.4);
        gr.addColorStop(0, `rgba(${S.glow},${S.glowA})`);
        gr.addColorStop(0.7, `rgba(${S.glow},0)`);
        this.glow = gr;
        this.glowKey = key;
      }
      ctx.fillStyle = this.glow;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalCompositeOperation = 'source-over';
      if (this.flash > 0.02) this.drawFlash(ctx);
    }

    // The night light map, drawn at half resolution and multiplied over the world.
    // Lights: headlights and a pool round every tank you can see (so tanks stay
    // readable), lamps at the bases, burning wrecks, flamethrowers, and the
    // short-lived lights from muzzle flashes, hits and explosions. Lightning lifts
    // the whole sky for a moment.
    drawNight(ctx) {
      const g = this.game, Q = 0.5, cw = Math.max(1, Math.round(this.canvas.width * Q)), ch = Math.max(1, Math.round(this.canvas.height * Q));
      if (!this.lightCanvas) { this.lightCanvas = document.createElement('canvas'); this.lctx = this.lightCanvas.getContext('2d'); }
      const L = this.lightCanvas, lc = this.lctx;
      if (L.width !== cw || L.height !== ch) { L.width = cw; L.height = ch; }
      const amb = SKY.night.ambient, f = Math.min(1, this.flash);
      lc.globalCompositeOperation = 'source-over';
      lc.setTransform(1, 0, 0, 1, 0, 0);
      lc.fillStyle = `rgb(${amb.map((c) => Math.round(c + (235 - c) * f * 0.8)).join(',')})`;
      lc.fillRect(0, 0, cw, ch);
      lc.globalCompositeOperation = 'lighter';
      const z = this.cam.zoom, dpr = this.dpr, k = this.shk || { x: 0, y: 0 };
      lc.setTransform(dpr * z * Q, 0, 0, dpr * z * Q, dpr * Q * (this.w / 2 - this.cam.x * z + k.x), dpr * Q * (this.h / 2 - this.cam.y * z + k.y));
      const v = this.viewRect(300);
      const pool = (x, y, r, col, a) => {
        if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) return;
        const gr = lc.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${col},${a})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        lc.fillStyle = gr;
        lc.beginPath(); lc.arc(x, y, r, 0, TAU); lc.fill();
      };
      for (const b of g.map.bases) pool(b.x, b.y, b.r * 1.35, '255,226,170', 0.55);
      const me = this.subject();
      for (const t of g.tanks) {
        if (!t.alive) {
          // A burning wreck flickers for a while.
          const age = g.time - t.deathTime;
          if (age < 25) pool(t.x, t.y, 120, '255,140,60', (0.55 + 0.15 * Math.sin(this.now * 17 + t.id * 3)) * (1 - age / 25));
          continue;
        }
        if (t !== me && !this.visible(t)) continue;   // a hidden enemy's lights don't give it away
        pool(t.x, t.y, t.def.len * 0.95, '235,238,255', 0.85);
        // The beam follows the gun, from the turret (a tank destroyer's sits forward on the
        // hull). On the hull it pointed backwards whenever a tank reversed or its turret
        // was turned round, and looked broken.
        const L = t.def.len, td = t.def.cls === 'td' ? L * 0.12 : 0, a = t.turret;
        const bx = t.x + Math.cos(t.angle) * td, by = t.y + Math.sin(t.angle) * td;
        const fx = bx + Math.cos(a) * L * 0.45, fy = by + Math.sin(a) * L * 0.45, R = 240;
        if (fx < v.x0 || fx > v.x1 || fy < v.y0 || fy > v.y1) continue;
        const gr = lc.createRadialGradient(fx, fy, 6, fx, fy, R);
        gr.addColorStop(0, 'rgba(255,240,200,0.8)');
        gr.addColorStop(1, 'rgba(255,240,200,0)');
        lc.fillStyle = gr;
        lc.beginPath(); lc.moveTo(fx, fy); lc.arc(fx, fy, R, a - 0.42, a + 0.42); lc.closePath(); lc.fill();
        if (t.flaming) pool(t.x + Math.cos(t.turret) * 80, t.y + Math.sin(t.turret) * 80, 210, '255,150,60', 0.8);
      }
      for (const l of this.lights) pool(l.x, l.y, l.r, l.col, l.a * (l.life / l.max));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(L, 0, 0, this.canvas.width, this.canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Lightning by day: a white flash over everything, flickering once.
    drawFlash(ctx) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const flick = this.flash > 0.5 ? 1 : 0.55 + 0.45 * Math.sin(this.now * 60);
      ctx.fillStyle = `rgba(235,240,255,${(0.42 * this.flash * flick).toFixed(3)})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // Fog: a haze, two drifting fog banks (one small tiled texture, made once)
    // and a thickening round whoever we're watching, out to their view range.
    drawFogWeather(ctx) {
      const g = this.game, S = SKY[this.tod], col = S ? S.fog : FOG_DAY, dpr = this.dpr, z = this.cam.zoom;
      if (!this.fogPattern) {
        const c = document.createElement('canvas'), N = 256;
        c.width = c.height = N;
        const fc = c.getContext('2d'), rng = U.makeRng(23);
        for (let i = 0; i < 46; i++) {
          const x = rng() * N, y = rng() * N, r = rng.range(20, 64), a = rng.range(0.10, 0.28);
          for (const ox of [-N, 0, N]) {
            for (const oy of [-N, 0, N]) {
              const gr = fc.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
              gr.addColorStop(0, `rgba(255,255,255,${a})`);
              gr.addColorStop(1, 'rgba(255,255,255,0)');
              fc.fillStyle = gr;
              fc.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
            }
          }
        }
        this.fogTex = c;
        this.fogPattern = ctx.createPattern(c, 'repeat');
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = `rgba(${col},0.18)`;
      ctx.fillRect(0, 0, this.w, this.h);
      // The banks drift in world space (with any wind), at two sizes.
      const v = this.viewRect(0), w = g.weather && g.weather.wind;
      for (const [scale, sp, a] of [[3, 14, 0.42], [5.5, 8, 0.3]]) {
        const dx = this.now * sp * (w ? w.x : 0.8), dy = this.now * sp * (w ? w.y : 0.3);
        this.worldTransform(ctx);
        ctx.translate(dx, dy);
        ctx.scale(scale, scale);
        ctx.globalAlpha = a;
        ctx.fillStyle = this.fogPattern;
        ctx.fillRect((v.x0 - dx) / scale, (v.y0 - dy) / scale, (v.x1 - v.x0) / scale, (v.y1 - v.y0) / scale);
        ctx.globalAlpha = 1;
      }
      const f = this.focus || this.subject();
      if (f) {
        const s = this.worldToScreen(f.x, f.y), r = g.viewOf(f) * z;
        const gr = ctx.createRadialGradient(s.x, s.y, r * 0.45, s.x, s.y, r * 1.1);
        gr.addColorStop(0, `rgba(${col},0)`);
        gr.addColorStop(1, `rgba(${col},0.5)`);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, this.w, this.h);
      }
    }

    // Rain: pooled streaks in screen space, slanted by the wind and drifting
    // with the camera, all drawn as one path; and small splashes, one path too.
    drawRain(ctx, dt) {
      const k = this.rainK, g = this.game, w = g.weather && g.weather.wind;
      const n = Math.round(k * U.clamp((this.w * this.h) / 3600, 120, 440));
      if (!this.drops || this.drops.n !== n) {
        const d = { n, x: new Float32Array(n), y: new Float32Array(n), s: new Float32Array(n), l: new Float32Array(n) };
        for (let i = 0; i < n; i++) { d.x[i] = Math.random() * this.w; d.y[i] = Math.random() * this.h; d.s[i] = 0.75 + Math.random() * 0.5; d.l[i] = 10 + Math.random() * 12; }
        this.drops = d;
        this.splashes = { x: new Float32Array(60), y: new Float32Array(60), t: new Float32Array(60).fill(-9), head: 0 };
      }
      const D = this.drops, P = this.splashes, z = this.cam.zoom;
      const vx = -60 + (w ? w.x * w.s * 520 : 0), vy = 560 + (w ? w.y * w.s * 520 : 0);
      const sp = Math.hypot(vx, vy), ux = vx / sp, uy = vy / sp;
      // Drift with the camera a little, so the rain belongs to the world.
      const cp = this.camPrev, cdx = cp ? (this.cam.x - cp.x) * z * 0.7 : 0, cdy = cp ? (this.cam.y - cp.y) * z * 0.7 : 0;
      this.camPrev = { x: this.cam.x, y: this.cam.y };
      const W = this.w + 40, H = this.h + 40;
      ctx.strokeStyle = this.tod === 'night' ? 'rgba(170,190,230,0.32)' : 'rgba(205,220,240,0.38)';
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < D.n; i++) {
        let x = D.x[i] + vx * D.s[i] * dt - cdx, y = D.y[i] + vy * D.s[i] * dt - cdy;
        x = ((x + 20) % W + W) % W - 20;
        y = ((y + 20) % H + H) % H - 20;
        D.x[i] = x; D.y[i] = y;
        ctx.moveTo(x, y); ctx.lineTo(x - ux * D.l[i], y - uy * D.l[i]);
      }
      ctx.stroke();
      if (dt > 0) {
        let m = k * 70 * dt;
        while (m > 0) {
          if (m >= 1 || Math.random() < m) { const h = P.head; P.x[h] = Math.random() * this.w; P.y[h] = Math.random() * this.h; P.t[h] = this.now; P.head = (h + 1) % P.x.length; }
          m -= 1;
        }
      }
      ctx.strokeStyle = this.tod === 'night' ? 'rgba(170,190,230,0.3)' : 'rgba(215,228,245,0.35)';
      ctx.beginPath();
      for (let i = 0; i < P.x.length; i++) {
        const a = this.now - P.t[i];
        if (a < 0 || a > 0.3) continue;
        const r = 1 + a * 14;
        ctx.moveTo(P.x[i] + r, P.y[i]);
        ctx.ellipse(P.x[i], P.y[i], r, r * 0.6, 0, 0, TAU);
      }
      ctx.stroke();
    }

    // Hurricanes: public, so drawn for everyone over the fog: a dark swirl with
    // spiral arms turning, debris orbiting, a dashed danger ring and an arrow
    // for the way it's drifting.
    drawStorms(ctx) {
      const g = this.game, z = this.cam.zoom, v = this.viewRect(260);
      if (!this.stormArt) {
        this.stormArt = g.storms.map(() => Array.from({ length: 26 }, () => ({ a: Math.random() * TAU, r: 0.15 + Math.random() * 0.9, w: 0.7 + Math.random() * 1.2, l: 2 + Math.random() * 5 })));
      }
      g.storms.forEach((h, i) => {
        if (h.x + h.r < v.x0 || h.x - h.r > v.x1 || h.y + h.r < v.y0 || h.y - h.r > v.y1) return;
        const night = this.tod === 'night', spin = h.spin, turn = this.now * 1.1 * spin;
        const body = ctx.createRadialGradient(h.x, h.y, h.r * 0.08, h.x, h.y, h.r * 1.08);
        body.addColorStop(0, night ? 'rgba(20,24,34,0.15)' : 'rgba(60,64,72,0.12)');
        body.addColorStop(0.35, night ? 'rgba(70,78,98,0.5)' : 'rgba(120,124,132,0.5)');
        body.addColorStop(1, 'rgba(120,124,132,0)');
        ctx.fillStyle = body;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r * 1.08, 0, TAU); ctx.fill();
        // Spiral arms.
        ctx.strokeStyle = night ? 'rgba(170,180,205,0.45)' : 'rgba(225,228,232,0.55)';
        ctx.lineWidth = 3 / Math.max(z, 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let arm = 0; arm < 4; arm++) {
          for (let k = 0; k <= 14; k++) {
            const f = k / 14, a = turn + (arm * TAU) / 4 + spin * f * 2.6, r = h.r * (0.12 + 0.95 * f);
            const x = h.x + Math.cos(a) * r, y = h.y + Math.sin(a) * r;
            if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          }
        }
        ctx.stroke();
        // Debris: faster near the eye.
        ctx.strokeStyle = night ? 'rgba(150,135,110,0.75)' : 'rgba(110,92,66,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const d of this.stormArt[i] || []) {
          const a = d.a + spin * this.now * d.w * (1.4 / (0.3 + d.r)), r = h.r * d.r;
          const x = h.x + Math.cos(a) * r, y = h.y + Math.sin(a) * r;
          ctx.moveTo(x, y); ctx.lineTo(x - Math.sin(a) * d.l * spin, y + Math.cos(a) * d.l * spin);
        }
        ctx.stroke();
        // The danger ring and the drift arrow.
        ctx.strokeStyle = 'rgba(255,120,90,0.75)';
        ctx.lineWidth = 2.5 / z;
        ctx.setLineDash([14 / z, 10 / z]);
        ctx.lineDashOffset = -this.now * 20 * spin / z;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        const hd = Math.atan2(h.vy, h.vx), ax = h.x + Math.cos(hd) * (h.r + 18), ay = h.y + Math.sin(hd) * (h.r + 18);
        ctx.fillStyle = 'rgba(255,140,110,0.8)';
        ctx.beginPath();
        ctx.moveTo(ax + Math.cos(hd) * 14, ay + Math.sin(hd) * 14);
        ctx.lineTo(ax + Math.cos(hd + 2.4) * 10, ay + Math.sin(hd + 2.4) * 10);
        ctx.lineTo(ax + Math.cos(hd - 2.4) * 10, ay + Math.sin(hd - 2.4) * 10);
        ctx.closePath(); ctx.fill();
      });
    }

    // The HUD's weather badge: an icon, and in a storm the wind (an arrow the way
    // it blows, and how much it changes top speed right now).
    drawSkyBadge(ctx, x, y) {
      const g = this.game, w = g.weather && g.weather.wind;
      const pct = w ? Math.round(w.k * w.s * 100) : 0;
      const label = w ? `${pct}%` : '';
      ctx.font = `700 11px ${FONT}`;
      const tw = w ? 18 + ctx.measureText(label).width : 0, total = 18 + tw;
      let cx = x - total / 2 + 9;
      drawSkyIcon(ctx, g.weatherId, g.timeOfDay, cx, y);
      if (!w) return;
      cx += 16;
      ctx.save();
      ctx.translate(cx, y);
      ctx.rotate(w.dir);
      ctx.strokeStyle = '#cfe3ff';
      ctx.fillStyle = '#cfe3ff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(3, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(1.5, -4); ctx.lineTo(1.5, 4); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#cfe3ff';
      ctx.fillText(label, cx + 10, y + 1);
    }

    // A prop broken (or a shed hit): splinters, dust or straw, and a crunch.
    propFx(e) {
      const p = e.prop, broke = e.type === 'prop';
      if (p.type === 'hay') {
        this.addParticles(e.x, e.y, broke ? 14 : 4, { kind: 'spark', speed: 110, life: 0.6, r: 2.5, color: '226,200,110', alpha: 0.9 });
        this.sound('hay', e.x, e.y, 0.8);
        return;
      }
      const big = p.type === 'shed' && broke;
      this.addParticles(e.x, e.y, big ? 22 : broke ? 10 : 5, { kind: 'spark', speed: big ? 170 : 120, life: 0.5, r: 3, color: '150,110,70', alpha: 1 });
      this.addParticles(e.x, e.y, big ? 12 : 4, { kind: 'smoke', speed: 35, life: big ? 1.6 : 0.8, r: 9, grow: 16, color: '140,125,100', alpha: 0.4 });
      if (big) this.sound('shedfall', e.x, e.y, 1);
      else if (e.by === 'flame') this.sound('flame', e.x, e.y, 0.4);
      else this.sound(broke && e.by === 'crush' ? 'crunch' : 'woodhit', e.x, e.y, 0.75);
    }

    // Low gravity effects: a puff of dust at take-off, a ring of dust on landing
    // (and a thud), sparks and damage numbers when one tank lands on another, and
    // sparks when two collide in the air.
    lowgravFx(e, me) {
      const W = this.watch, seen = (t) => t === me || this.visible(t);
      const dust = (n, sp) => this.addParticles(e.x, e.y, n, { kind: 'smoke', speed: sp, life: 0.8, r: 8, grow: 16, color: '165,152,124', alpha: 0.42 });
      if (e.type === 'jump') {
        if (seen(e.tank)) dust(7, 60);
      } else if (e.type === 'land' || e.type === 'perch') {
        if (seen(e.tank)) { dust(14, 95); this.sound('thud', e.x, e.y, 0.45); }
        if (e.tank === me && !W) this.shake = Math.max(this.shake, 0.1);
      } else if (e.type === 'stomp') {
        this.addParticles(e.x, e.y, 12, { kind: 'spark', speed: 200, life: 0.35, r: 2.5, color: '255,200,120', alpha: 1 });
        dust(10, 80);
        this.sound('nopen', e.x, e.y, 1);
        this.sound('thud', e.x, e.y, 1);
        if (e.db > 0 && seen(e.b)) this.addText(e.b.x, e.b.y - 26, `Crushed -${e.db}`, e.a === me ? '#ffcf5a' : e.b === me ? '#ff7a66' : '#e8d8b8', 15);
        if (e.da > 0 && seen(e.a)) this.addText(e.a.x, e.a.y - 44, `-${e.da}`, e.a === me ? '#ff7a66' : '#e8d8b8', 13);
        if ((e.a === me || e.b === me) && !W) this.shake = Math.max(this.shake, 0.3);
      } else if (e.type === 'aircrash') {
        this.addParticles(e.x, e.y, 16, { kind: 'spark', speed: 240, life: 0.4, r: 2.5, color: '255,225,150', alpha: 1 });
      }
    }

    // ---- Mayhem abilities ----------------------------------------------------

    // Ability events: a burst and a word over the tank, sounds, and your own feedback.
    abilityEvent(e, me) {
      const t = e.tank, ABI = SS.data.ABILITIES, mine = t === me && !this.watch;
      const seen = t === me || this.visible(t);
      if (e.type === 'ability') {
        if (!seen) return;
        const A = ABI[e.name];
        if (e.name !== 'dash') {
          this.addText(t.x, t.y - 34, A.name + '!', '#9fe8ff', t === me ? 16 : 13);
          this.addParticles(t.x, t.y, 12, { kind: 'spark', speed: 160, life: 0.35, r: 2, color: '150,230,255', alpha: 0.9 });
        }
        this.sound(e.name === 'bullseye' ? 'mark' : e.name === 'dash' ? 'dash' : 'ability', t.x, t.y, t === me ? 0.9 : 0.5);
        if (e.name === 'bullseye' && e.target === me && !this.watch) this.addText(me.x, me.y - 52, 'You are marked!', '#ff7a66', 15, '+50% damage to you');
      } else if (e.type === 'abilityEnd') {
        if (!mine) return;
        const text = e.why === 'revealed' ? 'Mirage broken' : e.why === 'lost' ? 'Mark lost' : e.name === 'afterburner' ? 'Engine overheated' : null;
        if (text) this.addText(t.x, t.y - 34, text, '#d8d8d0', 14);
      } else if (e.type === 'abilityFail') {
        if (!mine) return;
        const left = Math.max(0, t.ab.readyAt - this.game.time);
        const text = {
          recharging: `Recharging: ${Math.ceil(left)} s`, hp: 'Not enough HP', damaged: 'Tracks or engine damaged',
          target: 'No spotted enemy to mark', marked: 'Already marked', blocked: 'No room to dash', active: 'Already on',
          countdown: 'Wait for the start',
        }[e.reason];
        if (text) { this.addText(t.x, t.y - 34, text, '#d8d8d0', 14); this.sound('click', t.x, t.y, 0.6); }
      } else if (e.type === 'dash') {
        if (!seen) return;
        // A streak along the jump.
        const n = 16;
        for (let i = 0; i <= n; i++) {
          const k = i / n;
          this.addParticles(e.x0 + (e.x1 - e.x0) * k, e.y0 + (e.y1 - e.y0) * k, 1, { kind: 'smoke', speed: 8, life: 0.25 + k * 0.35, r: t.def.wid * 0.35, grow: 6, color: '170,225,255', alpha: 0.35 });
        }
      } else if (e.type === 'shield') {
        if (!seen) return;
        this.particles.push({ kind: 'ring', x: t.x, y: t.y, vx: 0, vy: 0, life: 0.45, max: 0.45, r: t.def.len * 0.6, grow: 70, color: '140,220,255', alpha: 0.95 });
        this.sound('shield', t.x, t.y, 0.8);
        if (t === me) this.addText(me.x, me.y - 52, `Deflected ${e.amount}`, '#9fdcff', 15);
      }
    }

    // An active ability's state for the HUD: on (time left), recharging, or ready.
    abilityState(t) {
      const g = this.game, ab = t.ab, A = SS.data.ABILITIES[ab.active];
      if (ab.on) return { state: 'on', left: ab.until - g.time, frac: (ab.until - g.time) / A.dur };
      if (g.time < ab.readyAt) return { state: 'recharge', left: ab.readyAt - g.time, frac: U.clamp(1 - (ab.readyAt - g.time) / A.cd, 0, 1) };
      return { state: 'ready', left: 0, frac: 1 };
    }

    // Afterburner and Mirage exhaust from every tank you can see using them.
    abilityFx(dt) {
      for (const t of this.game.tanks) {
        const ab = t.ab;
        if (!ab || !ab.on || !t.alive || (ab.active !== 'afterburner' && ab.active !== 'mirage')) continue;
        if (!(t === this.subject() || this.visible(t))) continue;
        const n = Math.random() < dt * 40 ? 1 : 0;
        if (!n) continue;
        const bx = t.x - Math.cos(t.angle) * t.def.len * 0.5, by = t.y - Math.sin(t.angle) * t.def.len * 0.5;
        const hot = ab.active === 'afterburner';
        this.addParticles(bx, by, 1, {
          kind: hot ? 'flash' : 'smoke', angle: t.angle + Math.PI, spread: 0.5, speed: 90, life: hot ? 0.3 : 0.5, r: hot ? 5 : 6, grow: 10,
          color: hot ? '255,170,80' : '190,220,255', alpha: hot ? 0.8 : 0.25,
        });
      }
    }

    // Under a tank: Berserk's red glow.
    drawAbilityUnder(ctx, t) {
      const ab = t.ab;
      if (!ab.on || ab.active !== 'berserk') return;
      const r = t.def.len * (0.85 + 0.08 * Math.sin(this.now * 8));
      const gr = ctx.createRadialGradient(t.x, t.y, r * 0.3, t.x, t.y, r);
      gr.addColorStop(0, 'rgba(255,60,40,0.5)');
      gr.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, TAU); ctx.fill();
    }

    // Over a tank: a Bullseye mark, for the marking team (everyone in a fog-free replay).
    drawAbilityOver(ctx, t) {
      const m = t.ab.markedBy, v = this.seenBy();
      if (!m || (v !== null && v !== m.team)) return;
      const r = t.def.len * 0.75 + 4 * Math.sin(this.now * 6), z = this.cam.zoom;
      ctx.strokeStyle = 'rgba(255,80,60,0.9)';
      ctx.lineWidth = 2.5 / z;
      ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, TAU); ctx.stroke();
      ctx.beginPath();
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        ctx.moveTo(t.x + Math.cos(a) * (r - 7), t.y + Math.sin(a) * (r - 7));
        ctx.lineTo(t.x + Math.cos(a) * (r + 9), t.y + Math.sin(a) * (r + 9));
      }
      ctx.stroke();
    }

    // Own panel: the active (name, a bar for time left or recharge) and the passive.
    drawAbilityRows(ctx, me, x, y, w) {
      const g = this.game, ab = me.ab, ABI = SS.data.ABILITIES, A = ABI[ab.active], P = ABI[ab.passive];
      const st = this.abilityState(me);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `800 11px ${FONT}`;
      const label = (this.watch || this.touch ? '' : 'Q · ') + A.name.toUpperCase();
      ctx.fillStyle = st.state === 'on' ? '#9fe8ff' : st.state === 'ready' ? '#f4f0e0' : '#8f988c';
      ctx.fillText(label, x, y + 6);
      const bx = x + 112, bw = w - 112 - 44;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(bx, y + 2, bw, 8);
      ctx.fillStyle = st.state === 'on' ? '#7fe3ff' : st.state === 'ready' ? '#8fd0ff' : '#4f6678';
      ctx.fillRect(bx, y + 2, bw * st.frac, 8);
      ctx.textAlign = 'right';
      ctx.font = `700 11px ${FONT}`;
      ctx.fillText(st.state === 'ready' ? 'ready' : `${Math.ceil(st.left)} s`, x + w, y + 6);
      // Passive, with what it's doing now.
      let note = '';
      if (ab.passive === 'wolfpack') note = ab.pack ? `+${Math.round(ab.pack * P.per * 100)}% (${ab.pack} near)` : 'no one near';
      else if (ab.passive === 'deflector') note = g.time >= ab.shieldAt ? 'ready' : `${Math.ceil(ab.shieldAt - g.time)} s`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#a8b0a4';
      ctx.font = `600 11px ${FONT}`;
      ctx.fillText(`Passive: ${P.name}${note ? ' · ' + note : ''}`, x, y + 24);
      if (ab.markedBy && me.alive) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ff7a66';
        ctx.font = `800 11px ${FONT}`;
        ctx.fillText('MARKED', x + w, y + 24);
      }
    }

    // Touch: the ability button left of FIRE, with its recharge ring.
    drawSpecialButton(ctx, L, me) {
      const b = L.special, st = this.abilityState(me), A = SS.data.ABILITIES[me.ab.active];
      ctx.fillStyle = st.state === 'on' ? 'rgba(120,230,255,0.7)' : st.state === 'ready' ? 'rgba(70,170,230,0.5)' : 'rgba(60,75,90,0.45)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      if (st.state !== 'ready') {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 4, -Math.PI / 2, -Math.PI / 2 + st.frac * TAU); ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Shrink long names (AFTERBURNER) to fit the button.
      ctx.font = `800 ${Math.round(Math.min(9 * L.s, (b.r * 2 - 6) / (A.name.length * 0.64)))}px ${FONT}`;
      ctx.fillText(A.name.toUpperCase(), b.x, b.y - (st.state === 'ready' ? 0 : 6 * L.s));
      if (st.state !== 'ready') ctx.fillText(`${Math.ceil(st.left)}`, b.x, b.y + 7 * L.s);
    }

    // ---- Frame ----------------------------------------------------------------

    render(dt, input, ctl) {
      const g = this.game;
      if (!g || this.w < 2 || this.h < 2 || !this.canvas.width) return; // minimised or hidden window
      // Paused replays keep the camera moving but freeze the effects.
      const fx = this.frozen ? 0 : dt * (this.timeScale || 1), uiDt = this.frozen ? 0 : dt;
      this.now += fx;
      this.fxDt = fx;       // this frame's game time (0 while paused), for anything that moves per frame
      this.uiNow += uiDt;
      this.touch = input.touchMode;
      const ctx = this.ctx, dpr = this.dpr;
      const W = this.watch;
      const me = this.subject();
      // Dead: watch whoever was chosen, even if they have since died too.
      // Replays: the followed tank, or nobody (free camera).
      this.focus = W ? W.follow : me.alive ? me : this.spectate || me;
      if (!W) {
        // Locked on to an enemy the furthest lean can't fit: zoom out a little (lockLean).
        const want = this.lockZoomWant || 1;
        this.lockZoom = (this.lockZoom || 1) + (want - (this.lockZoom || 1)) * (1 - Math.exp(-uiDt * 3));
        this.cam.zoom = baseZoom(this.w, this.h, this.touch) * U.clamp(this.userZoom || 1, ZOOM_MIN, ZOOM_MAX) * this.lockZoom;
      }
      this.updateCamera(dt * (this.timeScale || 1), input, ctl);
      this.updateEffects(fx, uiDt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#1b1f19';
      ctx.fillRect(0, 0, this.w, this.h);

      const z = this.cam.zoom;
      let sx = 0, sy = 0;
      if (this.shake > 0) { sx = (Math.random() - 0.5) * this.shake * 22; sy = (Math.random() - 0.5) * this.shake * 22; }
      this.shk = { x: sx, y: sy };
      SUN = SKY[this.tod] || null;   // dawn, dusk and night shadows (day: as always)
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (this.w / 2 - this.cam.x * z + sx), dpr * (this.h / 2 - this.cam.y * z + sy));
      this.drawOutskirts(ctx);
      ctx.drawImage(this.ground, 0, 0, g.map.W, g.map.H);
      if (g.map.water) this.drawWaterFx(ctx);
      if (fx > 0) this.recordTracks();
      this.drawTracks(ctx);
      // Harvest Night (src/yield/render.js): the yard, light, acid and telegraphs on the
      // ground, the base's structures, then the Yield over the tanks.
      if (g.harvest && this.drawHarvestUnder) this.drawHarvestUnder(ctx);
      else this.drawBases(ctx);
      this.drawZone(ctx);
      this.drawStatic(ctx);
      if (g.map.props) this.drawProps(ctx);
      if (g.harvest && this.drawHarvestStatic) this.drawHarvestStatic(ctx);
      if (this.rainK) this.drawWet(ctx);
      this.drawTanks(ctx);
      if (g.harvest && this.drawYield) this.drawYield(ctx);
      this.drawShells(ctx);
      this.drawBushes(ctx);
      if (g.lowgrav) this.drawAir(ctx);
      if (fx > 0) this.flameFx(fx);
      if (fx > 0 && g.rules === 'mayhem') this.abilityFx(fx);
      this.drawBorder(ctx);
      this.drawParticles(ctx);
      if (this.tutorial) this.tutorial.drawWorld(ctx, this);   // the tutorial's markers (src/tutorial.js)
      const VMW = g.variant && SS.modes[g.variant];
      if (VMW && VMW.drawWorld) VMW.drawWorld(ctx, this, g);     // a variant's own things on the map (src/modes/)
      SUN = null;   // the garage's tank pictures always get day shadows
      if (this.tod !== 'day' || this.wxId === 'fog') {
        // Light and fog over the world, but not over your markers and gun line.
        this.drawSky(ctx);
        if (this.wxId === 'fog') this.drawFogWeather(ctx);
        this.worldTransform(ctx);
      }
      this.drawPings(ctx);
      if (!W && me.alive && this.focus === me) this.drawGunLine(ctx, me);

      if (this.seenBy() !== null) this.drawFog();
      if (g.storms) { this.worldTransform(ctx); this.drawStorms(ctx); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.rainK) this.drawRain(ctx, fx);
      if (this.flash > 0.02 && this.tod === 'day') this.drawFlash(ctx); // (dawn and dusk flash in drawSky, night in its light map)
      this.drawLabels(ctx, ctl);
      this.drawTexts(ctx);
      if (!W && me.alive && this.focus === me) this.drawReticle(ctx, me, input);
      if (me) this.drawHitDirs(ctx, me);
      this.drawHud(ctx, ctl);
      if (!W && me.alive) this.drawOffscreen(ctx, me, ctl);
      if (!W && input.touchMode && me.alive) this.drawTouch(ctx, input, me);
      this.audioFrame(dt);
    }

    // ---- Sound that follows the battle: engines, ambience, music intensity ---------

    audioFrame(dt) {
      const A = SS.audio;
      // Thunder rolls in once its delay is up (dropped, unheard, with no audio).
      if (this.thunders.length) {
        for (const th of this.thunders) {
          if (th.at > this.now) continue;
          th.done = true;
          if (A && A.ctx && !this.quiet) A.play('thunder', th.vol);
        }
        this.thunders = this.thunders.filter((th) => !th.done);
      }
      if (!A || !A.ctx) return;
      const g = this.game, me = this.subject(), cam = this.cam;
      const running = dt > 0 && !this.quiet && !this.frozen && g.time > -0.5 && !g.result;
      const engine = (t, vol) => ({
        on: running && t.alive && t.z < 1, speed: Math.abs(t.vel) / t.def.speedF,
        throttle: Math.abs((t.intent && t.intent.throttle) || 0), cls: t.def.cls, vol,
      });
      // Your own engine sits well under the guns and hits (it was loud enough to grate).
      A.setEngine('me', me && me.alive ? engine(me, ENGINE_ME) : null);
      // The nearest other tank you can see gets a quieter voice of its own.
      let near = null, nd = 650;
      for (const t of g.tanks) {
        if (t === me || !t.alive || !this.visible(t)) continue;
        const d = U.dist(t.x, t.y, cam.x, cam.y);
        if (d < nd) { nd = d; near = t; }
      }
      A.setEngine('near', near ? engine(near, ENGINE_NEAR * (1 - nd / 650)) : null);
      const kind = g.map.def.ambience || (g.map.id === 'quarry' ? 'quarry' : 'fields');
      let water = 0;
      for (const w of g.map.water || []) {
        const dx = Math.max(w.left - cam.x, 0, cam.x - w.left - w.w), dy = Math.max(w.top - cam.y, 0, cam.y - w.top - w.h);
        water = Math.max(water, 1 - Math.hypot(dx, dy) / 650);
      }
      // At night the fields and towns get owls instead of birds.
      const night = this.tod === 'night' && (kind === 'fields' || kind === 'town' || kind === 'quarry');
      A.setAmbience(night ? 'night' : kind, Math.round(water * 20) / 20);
      A.setIntensity(this.intensity());
      // Weather: rain, the storm's gusting wind, and each hurricane's roar, louder
      // the closer it is to the camera.
      const w = g.weather && g.weather.wind;
      let roar = 0;
      for (const h of g.storms || []) roar = Math.max(roar, U.clamp(1 - (U.dist(h.x, h.y, cam.x, cam.y) - h.r) / 900, 0, 1) ** 2);
      const quiet = this.quiet || this.frozen;
      A.setWeather(this.rainK || w || roar ? {
        rain: quiet ? 0 : this.rainK,
        wind: quiet || !w ? 0 : Math.round(w.s * (this.wxId === 'severe' ? 1 : 0.7) * 20) / 20,
        roar: quiet ? 0 : Math.round(roar * 20) / 20,
      } : null);
    }

    // How tense the battle is for whoever we're watching, 0..1: calm, enemies
    // about, shooting nearby, or in real trouble (low health, base being taken).
    intensity() {
      const g = this.game, me = this.subject();
      if (g.time < 0 || g.result) return 0.15;
      const team = me ? me.team : this.seenBy();
      const f = this.focus || me;
      let level = 0.15;
      if (f && team !== null) {
        for (const e of g.tanks) {
          if (e.alive && e.team !== team && g.isSpotted(e, team) && U.dist(e.x, e.y, f.x, f.y) < 1000) { level = 0.42; break; }
        }
      }
      if (this.now - this.combatAt < 6) level = Math.max(level, 0.68);
      if (g.mode === 'team' && team !== null && g.cap[team] > 0) level = Math.max(level, 0.9);
      if (me && me.alive && me.hp < me.def.hp * 0.35) level = 1;
      return level;
    }

    updateCamera(dt, input, ctl) {
      const f = this.focus;
      if (!f) return;
      let tx = f.x, ty = f.y;
      if (!this.watch && f === this.game.player && f.alive) {
        const lean = this.leanFor(f, input, ctl);
        tx += lean.x;
        ty += lean.y;
      } else {
        this.locked = null;
        this.lockZoomWant = 1;
      }
      const k = 1 - Math.exp(-dt * 5);
      this.cam.x += (tx - this.cam.x) * k;
      this.cam.y += (ty - this.cam.y) * k;
      this.shake = Math.max(0, this.shake - dt);
    }

    // Where the camera sits relative to your tank. Mouse: it leans towards the
    // cursor (this.camStyle: see mouseLean), or towards the enemy you've locked onto. Touch: a short way along your aim.
    leanFor(me, input, ctl) {
      const z = this.cam.zoom, lt = ctl && ctl.lockTarget;
      if (!input.touchMode && lt && lt.alive) return this.lockLean(me, lt, z);
      this.locked = null;
      this.lockZoomWant = 1;
      if (!input.touchMode && input.mouse.seen) return mouseLean(this.w, this.h, z, input.mouse.x, input.mouse.y, this.camStyle);
      const ax = me.intent.aimX - me.x, ay = me.intent.aimY - me.y;
      const d = Math.hypot(ax, ay) || 1;
      const k = Math.min(d * 0.25, input.touchMode ? 140 : 220);
      return { x: (ax / d) * k, y: (ay / d) * k };
    }

    // Locked on (E or a right click), since 22 Nov 2026: the camera keeps the lean it had
    // when you locked, so locking onto a tank already on screen moves nothing. It moves only
    // when the target would cross the edge margin, and then only as far as it must, never
    // past the furthest lean (maxLean). If even that can't fit the target, it zooms out
    // smoothly, to 55% of your zoom at most, and back in as the target comes closer.
    // (It used to swing straight to 55% of the way to the target.)
    lockLean(me, lt, z) {
      if (!this.locked || this.locked.target !== lt) this.locked = { target: lt, x: this.cam.x - me.x, y: this.cam.y - me.y };
      const L = this.locked;
      const axis = (lean, d, half) => {
        const room = Math.max(0, (half - LOCK_MARGIN) / z), max = maxLean(half, z);
        return U.clamp(U.clamp(lean, d - room, d + room), -max, max);
      };
      L.x = axis(L.x, lt.x - me.x, this.w / 2);
      L.y = axis(L.y, lt.y - me.y, this.h / 2);
      // The zoom at which the target would sit just inside the margin with this lean.
      const fit = (d, lean, half) => { const off = Math.abs(d - lean); return off > 1 ? (half - LOCK_MARGIN) / off : Infinity; };
      const zFit = Math.min(fit(lt.x - me.x, L.x, this.w / 2), fit(lt.y - me.y, L.y, this.h / 2));
      const own = z / (this.lockZoom || 1);   // your zoom without the lock's
      this.lockZoomWant = U.clamp(zFit / own, LOCK_ZOOM_MIN, 1);
      return { x: L.x, y: L.y };
    }

    // Flames from every visible flamethrower that is firing.
    flameFx(dt) {
      for (const t of this.game.tanks) {
        if (!t.alive || !t.flaming || !(t === this.subject() || this.visible(t))) continue;
        const d = t.def, a = t.turret;
        const mx = t.x + Math.cos(a) * d.gunLen, my = t.y + Math.sin(a) * d.gunLen;
        const n = Math.max(1, Math.round(dt * 220));
        // The flames reach as far as they burn: out to the range from the tank's centre (the
        // cone drawn round your aim), less a little for each puff's own size at the end.
        const reach = Math.max(20, d.range - d.gunLen - 10);
        this.addParticles(mx, my, n, { kind: 'smoke', angle: a, spread: d.cone * U.DEG * 2, reach, reachMin: 0.3, life: 0.42, r: 7, grow: 24, color: '255,150,50', alpha: 0.55 });
        this.addParticles(mx, my, Math.ceil(n / 2), { kind: 'flash', angle: a, spread: d.cone * U.DEG, reach: reach * 0.9, reachMin: 0.2, life: 0.3, r: 5, grow: 14, color: '255,220,120', alpha: 0.8 });
        if ((this.flameSound || 0) < this.now) { this.flameSound = this.now + 0.22; this.sound('flame', mx, my, 0.8); }
      }
    }

    updateEffects(dt, uiDt = dt) {
      for (const p of this.particles) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 1 - dt * 3;
        p.vy *= 1 - dt * 3;
        p.r += p.grow * dt;
      }
      this.particles = this.particles.filter((p) => p.life > 0);
      const subj = this.texts.length && this.subject();
      for (const t of this.texts) {
        t.life -= uiDt;
        if (!t.tank) { t.y -= 26 * uiDt; continue; }
        if (t.tank === subj || this.visible(t.tank)) { t.x = t.tank.x; t.y = t.tank.y; }
        t.rise += (16 - t.rise) * Math.min(1, uiDt * 4);
        t.pop = Math.max(0, t.pop - uiDt * 6);
      }
      this.texts = this.texts.filter((t) => t.life > 0);
      for (const i of this.icons) {
        i.life -= uiDt;
        i.ox += i.vx * uiDt;
        i.oy += i.vy * uiDt;
        const k = 1 - Math.min(1, uiDt * 3.5);
        i.vx *= k;
        i.vy *= k;
      }
      this.icons = this.icons.filter((i) => i.life > 0);
      if (this.lights.length) {
        for (const l of this.lights) l.life -= dt;
        this.lights = this.lights.filter((l) => l.life > 0);
      }
      this.flash = Math.max(0, this.flash - dt * 3.2);
      this.hitDirs = this.hitDirs.filter((h) => h.until > this.now);
      this.feed = this.feed.filter((f) => this.uiNow - f.at < 8);
      this.chat = this.chat.filter((c) => this.uiNow - c.at < 7);
      // Smoke from wrecks
      if (Math.random() < dt * 6) {
        const wrecks = this.game.tanks.filter((t) => !t.alive && !t.yu && this.game.time - t.deathTime < 25);
        if (wrecks.length) {
          const w = wrecks[Math.floor(Math.random() * wrecks.length)];
          this.addParticles(w.x, w.y, 1, { kind: 'smoke', speed: 12, life: 2.5, r: 8, grow: 14, color: '45,43,40', alpha: 0.4 });
        }
      }
    }

    viewRect(pad = 120) {
      const z = this.cam.zoom;
      return {
        x0: this.cam.x - this.w / 2 / z - pad, x1: this.cam.x + this.w / 2 / z + pad,
        y0: this.cam.y - this.h / 2 / z - pad, y1: this.cam.y + this.h / 2 / z + pad,
      };
    }

    // The scenery past the border (buildOutskirts), only when the view reaches it.
    drawOutskirts(ctx) {
      const o = this.outskirts, map = this.game.map;
      if (!o) return;
      const v = this.viewRect(60);
      if (v.x0 >= 0 && v.y0 >= 0 && v.x1 <= map.W && v.y1 <= map.H) return;
      const inView = (x, y, r) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;
      const kenney = ART();
      if (!this.outPattern && ctx.createPattern) this.outPattern = ctx.createPattern(kenney ? SS.art.outskirtsTile(o.style) : o.tile, 'repeat');
      ctx.fillStyle = this.outPattern || o.base;
      ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);   // (the map's own ground covers its part)
      if (kenney) {
        SS.art.drawOutskirts(ctx, o, v, ART_HELP);
        ctx.fillStyle = 'rgba(10,14,10,0.15)';
        ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        return;
      }
      for (const f of o.fields) {
        if (!inView(f.x + f.w / 2, f.y + f.h / 2, Math.max(f.w, f.h))) continue;
        ctx.fillStyle = 'rgba(176,156,84,0.55)';
        roundRect(ctx, f.x, f.y, f.w, f.h, 18);
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,100,50,0.35)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let y = f.y + 14; y < f.y + f.h - 6; y += 18) { ctx.moveTo(f.x + 10, y); ctx.lineTo(f.x + f.w - 10, y); }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(178,152,106,0.5)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 62;
      for (const [a, b] of o.roads) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      ctx.lineCap = 'butt';
      for (const w of o.water) {
        if (w.left > v.x1 || w.left + w.w < v.x0 || w.top > v.y1 || w.top + w.h < v.y0) continue;
        ctx.fillStyle = '#5d5638';
        ctx.fillRect(w.left - 9, w.top, w.w + 18, w.h);
        ctx.fillStyle = '#376a8c';
        ctx.fillRect(w.left, w.top, w.w, w.h);
        ctx.fillStyle = 'rgba(30,70,100,0.6)';
        ctx.fillRect(w.left + w.w * 0.25, w.top, w.w * 0.5, w.h);
      }
      for (const r of o.rocks) {
        if (!inView(r.x, r.y, r.r)) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        shadowCircle(ctx, r.x, r.y, r.r, 6, 7);
        ctx.fillStyle = '#7d786e';
        ctx.strokeStyle = '#4a463f';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(200,195,180,0.25)';
        ctx.beginPath(); ctx.arc(r.x - r.r * 0.3, r.y - r.r * 0.35, r.r * 0.45, 0, TAU); ctx.fill();
      }
      for (const h of o.houses) {
        if (!inView(h.x, h.y, Math.max(h.w, h.h))) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        shadowRect(ctx, h.left, h.top, h.w, h.h, 8, 9);
        ctx.fillStyle = '#8f7f6d';
        ctx.strokeStyle = '#4f453b';
        ctx.lineWidth = 2.5;
        ctx.fillRect(h.left, h.top, h.w, h.h);
        ctx.strokeRect(h.left, h.top, h.w, h.h);
        ctx.strokeStyle = '#6d5f51';
        ctx.lineWidth = 3;
        ctx.beginPath();
        if (h.w >= h.h) { ctx.moveTo(h.left + 8, h.y); ctx.lineTo(h.left + h.w - 8, h.y); }
        else { ctx.moveTo(h.x, h.top + 8); ctx.lineTo(h.x, h.top + h.h - 8); }
        ctx.stroke();
      }
      for (const t of o.trees) {
        if (!inView(t.x, t.y, t.r)) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath(); ctx.arc(t.x + 7, t.y + 8, t.r * 0.8, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2f5025';
        for (const k of t.blobs) { ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#41702f';
        for (const k of t.blobs) { ctx.beginPath(); ctx.arc(k.x - k.r * 0.2, k.y - k.r * 0.25, k.r * 0.7, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#558540';
        for (const k of t.blobs) { ctx.beginPath(); ctx.arc(k.x - k.r * 0.35, k.y - k.r * 0.4, k.r * 0.3, 0, TAU); ctx.fill(); }
      }
      // Dimmed a little, so the battlefield reads first.
      ctx.fillStyle = 'rgba(10,14,10,0.15)';
      ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
    }

    // A red line on the playable border, when it's in view.
    drawBorder(ctx) {
      const map = this.game.map, z = this.cam.zoom, v = this.viewRect(0);
      if (v.x0 > 30 && v.y0 > 30 && v.x1 < map.W - 30 && v.y1 < map.H - 30) return;
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 8 / z;
      ctx.strokeRect(0, 0, map.W, map.H);
      ctx.strokeStyle = 'rgba(232,70,56,0.95)';
      ctx.lineWidth = 4 / z;
      ctx.strokeRect(0, 0, map.W, map.H);
    }

    drawBases(ctx) {
      const g = this.game;
      for (const b of g.map.bases) {
        const own = b.team === 0;
        const col = own ? '122,184,232' : '238,106,85';
        ctx.fillStyle = `rgba(${col},0.10)`;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        const prog = g.cap[b.team] / 100;
        if (prog > 0) {
          ctx.fillStyle = `rgba(${own ? '238,106,85' : '122,214,107'},0.28)`;
          ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + prog * TAU); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = `rgba(${col},0.75)`;
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${col},0.55)`;
        ctx.font = `bold 22px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = g.player ? (own ? 'YOUR BASE' : 'ENEMY BASE') : own ? 'BLUE BASE' : 'RED BASE';
        ctx.fillText(label, b.x, b.y);
      }
    }

    drawZone(ctx) {
      const g = this.game, z = g.zone;
      if (!z) return;
      const m = g.map;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-500, -500, m.W + 1000, m.H + 1000);
      ctx.arc(z.x, z.y, z.r, 0, TAU, true);
      ctx.fillStyle = 'rgba(150,30,15,0.28)';
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(255,120,90,0.9)';
      ctx.lineWidth = 4 / this.cam.zoom;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, TAU); ctx.stroke();
      const next = g.zoneRadiusAt(g.time + 20);
      if (next < z.r - 5) {
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.setLineDash([16 / this.cam.zoom, 12 / this.cam.zoom]);
        ctx.lineWidth = 2 / this.cam.zoom;
        ctx.beginPath(); ctx.arc(z.x, z.y, next, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    drawStatic(ctx) {
      const v = this.viewRect();
      const map = this.game.map;
      if (ART()) { SS.art.drawStatic(ctx, map, v, ART_HELP); return; }
      for (const r of map.rocks) {
        if (r.x + r.r < v.x0 || r.x - r.r > v.x1 || r.y + r.r < v.y0 || r.y - r.r > v.y1) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        shadowCircle(ctx, r.x, r.y, r.r, 6, 7);
        const gr = ctx.createRadialGradient(r.x - r.r * 0.35, r.y - r.r * 0.4, r.r * 0.1, r.x, r.y, r.r);
        gr.addColorStop(0, '#a29d92');
        gr.addColorStop(1, '#6a655c');
        ctx.fillStyle = gr;
        ctx.strokeStyle = '#4a463f';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.fill(); ctx.stroke();
      }
      for (const o of map.obstacles) {
        if (o.struct) continue; // Harvest Night's structures draw themselves
        if (o.left > v.x1 || o.left + o.w < v.x0 || o.top > v.y1 || o.top + o.h < v.y0) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        shadowRect(ctx, o.left, o.top, o.w, o.h, 8, 9);
        if (o.type === 'wall') {
          ctx.fillStyle = '#a49e90';
          ctx.strokeStyle = '#6b665c';
          ctx.lineWidth = 2;
          ctx.fillRect(o.left, o.top, o.w, o.h);
          ctx.strokeRect(o.left, o.top, o.w, o.h);
          ctx.strokeStyle = 'rgba(80,75,68,0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          const horiz = o.w > o.h;
          for (let s = 16; s < (horiz ? o.w : o.h); s += 16) {
            if (horiz) { ctx.moveTo(o.left + s, o.top); ctx.lineTo(o.left + s, o.top + o.h); }
            else { ctx.moveTo(o.left, o.top + s); ctx.lineTo(o.left + o.w, o.top + s); }
          }
          ctx.stroke();
        } else {
          ctx.fillStyle = '#8f7f6d';
          ctx.strokeStyle = '#4f453b';
          ctx.lineWidth = 2.5;
          ctx.fillRect(o.left, o.top, o.w, o.h);
          ctx.strokeRect(o.left, o.top, o.w, o.h);
          // Roof ridge along the long side
          ctx.strokeStyle = '#6d5f51';
          ctx.lineWidth = 3;
          ctx.beginPath();
          if (o.w >= o.h) { ctx.moveTo(o.left + 8, o.y); ctx.lineTo(o.left + o.w - 8, o.y); }
          else { ctx.moveTo(o.x, o.top + 8); ctx.lineTo(o.x, o.top + o.h - 8); }
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          if (o.w >= o.h) ctx.fillRect(o.left + 2, o.top + 2, o.w - 4, o.h / 2 - 2);
          else ctx.fillRect(o.left + 2, o.top + 2, o.w / 2 - 2, o.h - 4);
        }
      }
    }

    drawTanks(ctx) {
      const g = this.game, v = this.viewRect();
      for (const t of g.tanks) {
        if (t.yu || t.x < v.x0 || t.x > v.x1 || t.y < v.y0 || t.y > v.y1) continue;
        if (!t.alive) drawTank(ctx, t.def, t.x, t.y, t.angle, t.turret + 0.4, PAL.wreck, {});
      }
      for (const t of g.tanks) {
        if (!t.alive || t.yu || t.x < v.x0 || t.x > v.x1 || t.y < v.y0 || t.y > v.y1) continue;
        if (!this.visible(t) || t.z > 0.5) continue; // off the ground: drawn by drawAir
        const prev = this.treads.get(t) || 0;
        // Treads scroll with the game time this frame (they used to step a 60th of a
        // second per drawn frame: 2.4x too fast at 144 Hz, and still moving when paused).
        const tread = prev + t.vel * (this.fxDt || 0);
        this.treads.set(t, tread);
        if (t.ab) this.drawAbilityUnder(ctx, t);
        // Mayhem: a tank under Mirage is see-through to the team that can still see it.
        const cloaked = t.ab && t.ab.on && t.ab.active === 'mirage';
        drawTank(ctx, t.def, t.x, t.y, t.angle, t.turret, t.team === 0 ? PAL.ally : PAL.enemy, {
          tread, outline: t === this.subject() ? COL.me : null, alpha: cloaked ? 0.38 + 0.08 * Math.sin(this.now * 5) : null,
        });
        if (t.ab) this.drawAbilityOver(ctx, t);
      }
    }

    // Shells in flight. `air` (low gravity): only those fired from the air, with a
    // faint shadow streak on the ground below; otherwise only those at ground level.
    drawShells(ctx, air = false) {
      ctx.lineCap = 'round';
      const kenney = ART();
      for (const s of this.game.shells) {
        if (s.travelled < s.owner.def.gunLen - 6 || (s.z > 0.5) !== air) continue;
        if (air) {
          const [ox, oy] = sunOff(s.z * 0.3, s.z * 0.34);
          ctx.strokeStyle = 'rgba(0,0,0,0.25)';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(s.x + ox - s.dx * 20, s.y + oy - s.dy * 20); ctx.lineTo(s.x + ox, s.y + oy); ctx.stroke();
        }
        if (kenney) { SS.art.drawShell(ctx, s); continue; }
        if (s.gun.weapon === 'mg') {
          ctx.strokeStyle = 'rgba(255,235,170,0.9)';
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(s.x - s.dx * 9, s.y - s.dy * 9); ctx.lineTo(s.x, s.y); ctx.stroke();
          continue;
        }
        ctx.strokeStyle = 'rgba(255,200,120,0.35)';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(s.x - s.dx * 26, s.y - s.dy * 26); ctx.lineTo(s.x, s.y); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,245,210,0.95)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(s.x - s.dx * 16, s.y - s.dy * 16); ctx.lineTo(s.x, s.y); ctx.stroke();
      }
    }

    // Low gravity: tanks off the ground (in a jump, or on top of something they
    // landed on), above the bushes and drawn bigger the higher they are, lowest
    // first, each with its shadow on the ground offset the way buildings' are.
    // Then shells fired from the air.
    drawAir(ctx) {
      const v = this.viewRect();
      const up = this.game.tanks.filter((t) => t.alive && t.z > 0.5 && this.visible(t) &&
        t.x > v.x0 && t.x < v.x1 && t.y > v.y0 && t.y < v.y1).sort((a, b) => a.z - b.z);
      for (const t of up) {
        const L = t.def.len, W = t.def.wid, s = 1 + t.z / 150, [sox, soy] = sunOff(t.z * 0.3, t.z * 0.34);
        ctx.save();
        ctx.translate(t.x + sox, t.y + soy);
        ctx.rotate(t.angle);
        ctx.fillStyle = `rgba(0,0,0,${Math.max(0.12, 0.32 - t.z / 300).toFixed(3)})`;
        roundRect(ctx, -L / 2, -W / 2, L, W, 5);
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.scale(s, s);
        drawTank(ctx, t.def, 0, 0, t.angle, t.turret, t.team === 0 ? PAL.ally : PAL.enemy, {
          noShadow: true, outline: t === this.subject() ? COL.me : null,
        });
        ctx.restore();
      }
      this.drawShells(ctx, true);
    }

    drawBushes(ctx) {
      const v = this.viewRect();
      const f = this.focus;
      if (ART()) { SS.art.drawBushes(ctx, this.bushes, v, f, this.game.map); return; }
      for (const { b, blobs } of this.bushes) {
        if (b.x + b.r < v.x0 || b.x - b.r > v.x1 || b.y + b.r < v.y0 || b.y - b.r > v.y1) continue;
        const inside = f && f.alive && U.dist(f.x, f.y, b.x, b.y) < b.r * 0.9;
        ctx.globalAlpha = inside ? 0.45 : 0.93;
        ctx.fillStyle = '#35592a';
        for (const k of blobs) { ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#4b7a37';
        for (const k of blobs) { ctx.beginPath(); ctx.arc(k.x - k.r * 0.2, k.y - k.r * 0.25, k.r * 0.7, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#5f9045';
        for (const k of blobs) { ctx.beginPath(); ctx.arc(k.x - k.r * 0.35, k.y - k.r * 0.4, k.r * 0.3, 0, TAU); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }

    drawParticles(ctx) {
      const kenney = ART();
      for (const p of this.particles) {
        const a = p.alpha * (p.life / p.max);
        if (p.kind === 'img') { if (kenney) SS.art.drawImgParticle(ctx, p, a); continue; }
        if (kenney && p.kind === 'smoke') { SS.art.drawPuff(ctx, p, a); continue; }
        if (kenney && p.kind === 'flash') { SS.art.drawFlash(ctx, p, a); continue; }
        if (p.kind === 'spark') {
          ctx.strokeStyle = `rgba(${p.color},${a})`;
          ctx.lineWidth = p.r;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
        } else if (p.kind === 'ring') {
          ctx.strokeStyle = `rgba(${p.color},${a})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${p.color},${a})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, p.r), 0, TAU); ctx.fill();
        }
      }
    }

    drawGunLine(ctx, me) {
      // Worked out every frame for the aim marker too (flames included: walls stop them).
      this.shot = this.shotPreview(me);
      if (me.def.weapon === 'flame') {
        const a = me.turret, c = me.def.cone * U.DEG, R = me.def.range;
        ctx.strokeStyle = 'rgba(255,170,80,0.35)';
        ctx.lineWidth = 1.5 / this.cam.zoom;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(me.x, me.y); ctx.lineTo(me.x + Math.cos(a - c) * R, me.y + Math.sin(a - c) * R);
        ctx.arc(me.x, me.y, R, a - c, a + c);
        ctx.lineTo(me.x, me.y);
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      // The shot line: where a shell fired now would go. Up to the first building, rock,
      // wreck or teammate in the way it's red, with a cross where the shell would stop,
      // then faint dots on to where you're aiming; a clear line is plain white.
      const sh = this.shot;
      const a = me.turret, c = Math.cos(a), sn = Math.sin(a), z = this.cam.zoom;
      const x0 = me.x + c * me.def.gunLen, y0 = me.y + sn * me.def.gunLen;
      const end = U.clamp(sh.aim, 60, sh.range), ex = me.x + c * end, ey = me.y + sn * end;
      if (sh.blocked) {
        const bx = me.x + c * sh.at, by = me.y + sn * sh.at, k = 9 / z;
        ctx.strokeStyle = 'rgba(255,122,85,0.8)';
        ctx.lineWidth = 2 / z;
        ctx.setLineDash([10 / z, 6 / z]);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(bx, by); ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 3 / z;
        ctx.beginPath();
        ctx.moveTo(bx - k, by - k); ctx.lineTo(bx + k, by + k);
        ctx.moveTo(bx - k, by + k); ctx.lineTo(bx + k, by - k);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1.5 / z;
        ctx.setLineDash([2 / z, 9 / z]);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1.5 / z;
        ctx.setLineDash([8 / z, 8 / z]);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Aim help: the first thing a shell fired now would meet along the gun, judged only
    // by what your team can see (a hidden enemy never shows up here), and whether it
    // comes before the point you're aiming at. `kind`: 'building' (or rock), 'wreck',
    // 'teammate', 'enemy' or null (open ground to the end of the range).
    shotPreview(me) {
      const g = this.game, it = me.intent;
      const range = me.def.range || SS.sim.SHELL_RANGE;
      const aim = U.dist(me.x, me.y, it.aimX, it.aimY);
      const pred = g.predictShot(me, range, me.turret, false, true);
      let kind = null;
      if (pred.wall) kind = 'building';
      else if (pred.tank) kind = !pred.tank.alive ? 'wreck' : pred.tank.team === me.team ? 'teammate' : 'enemy';
      const at = pred.dist != null ? pred.dist : range;
      const blocked = (kind === 'building' || kind === 'wreck' || kind === 'teammate') && at < Math.min(aim, range) - 25;
      return { pred, kind, at, aim, range, blocked, outOfRange: aim > range + 10 };
    }

    drawFog() {
      const f = this.fctx, dpr = this.dpr, z = this.cam.zoom;
      f.setTransform(1, 0, 0, 1, 0, 0);
      f.globalCompositeOperation = 'source-over';
      f.clearRect(0, 0, this.fog.width, this.fog.height);
      f.fillStyle = 'rgba(10,14,12,0.5)';
      f.fillRect(0, 0, this.fog.width, this.fog.height);
      f.globalCompositeOperation = 'destination-out';
      const team = this.seenBy();
      for (const t of this.game.tanks) {
        if (!t.alive || t.team !== team) continue;
        const s = this.worldToScreen(t.x, t.y);
        const r = this.game.viewOf(t) * z * dpr;
        const gr = f.createRadialGradient(s.x * dpr, s.y * dpr, r * 0.82, s.x * dpr, s.y * dpr, r);
        gr.addColorStop(0, 'rgba(0,0,0,1)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        f.fillStyle = gr;
        f.beginPath(); f.arc(s.x * dpr, s.y * dpr, r, 0, TAU); f.fill();
      }
      if (this.fogHoles) this.fogHoles(f, dpr, z);
      f.globalCompositeOperation = 'source-over';
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.drawImage(this.fog, 0, 0);
    }

    drawLabels(ctx, ctl) {
      const g = this.game, W = this.watch, me = W ? null : g.player;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const t of g.tanks) {
        if (!t.alive || t === me || t.yu) continue;
        if (!this.visible(t)) continue;
        const s = this.worldToScreen(t.x, t.y);
        if (s.x < -60 || s.x > this.w + 60 || s.y < -60 || s.y > this.h + 60) continue;
        const y = s.y - ((t.def.wid / 2) * (1 + t.z / 150) + 16) * this.cam.zoom - 6; // higher over a jumping tank
        const bw = 46, frac = t.hp / t.def.hp;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(s.x - bw / 2 - 1, y - 1, bw + 2, 7);
        ctx.fillStyle = t.team === 0 ? COL.hpAlly : COL.hpEnemy;
        ctx.fillRect(s.x - bw / 2, y, bw * frac, 5);
        ctx.font = `600 11px ${FONT}`;
        ctx.fillStyle = t.team === 0 ? '#cfe6ff' : '#ffd2c8';
        const sq = g.squads && g.squads[0];
        const own = W && g.squads ? g.squads[t.team] : t.team === 0 ? sq : null;
        const tag = own ? own.tagFor(t) : '';
        const who = t === g.player ? 'You' : t.name;
        const on = t.ab && t.ab.on ? ' · ' + SS.data.ABILITIES[t.ab.active].name.toUpperCase() : ''; // Mayhem
        // Developer option (Settings: Dev: show bot levels): each bot's level.
        const lvl = this.showLevels && t !== g.player && t.controller && t.controller.diff ? ' · ' + t.controller.diff.label.toUpperCase() : '';
        ctx.fillText(`${who} · ${t.def.name}${tag ? ' · ' + tag : ''}${on}${lvl}`, s.x, y - 2);
        if (W && W.labels) this.drawBotLabel(ctx, t, s, y);
        // Focus-fire target: a red marker over it
        if (!W && sq && t === sq.focus && t.team !== 0) {
          const cy = y - 18;
          ctx.fillStyle = sq.focusByPlayer ? '#ff5a46' : 'rgba(255,90,70,0.7)';
          ctx.beginPath(); ctx.moveTo(s.x - 8, cy - 8); ctx.lineTo(s.x + 8, cy - 8); ctx.lineTo(s.x, cy); ctx.closePath(); ctx.fill();
        }
      }
      if (g.harvest && this.drawYieldLabels) this.drawYieldLabels(ctx);
      // Target brackets for a locked or auto-aimed enemy
      const tgt = ctl && (ctl.lockTarget || ctl.autoTarget);
      if (tgt && tgt.alive && me.alive) {
        const s = this.worldToScreen(tgt.x, tgt.y);
        const r = (tgt.def.len / 2 + 10) * this.cam.zoom;
        ctx.strokeStyle = ctl.lockTarget ? '#ffd45a' : 'rgba(255,212,90,0.7)';
        ctx.lineWidth = 2;
        const k = r * 0.45;
        ctx.beginPath();
        for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ctx.moveTo(s.x + dx * r, s.y + dy * r - dy * k);
          ctx.lineTo(s.x + dx * r, s.y + dy * r);
          ctx.lineTo(s.x + dx * r - dx * k, s.y + dy * r);
        }
        ctx.stroke();
      }
    }

    // Replays with AI labels on: what each bot is doing and who it's aiming at.
    drawBotLabel(ctx, t, s, y) {
      const g = this.game, c = t.controller;
      const bits = [];
      if (t === g.player && !g.playerBot) bits.push('player');
      else if (c && c.state) bits.push(c.state + (c.holding ? ' (holding)' : ''));
      const sq = g.squads && g.squads[t.team];
      const o = sq && sq.orders.get(t);
      if (o) {
        bits.push(({ north: 'left', centre: 'centre', south: 'right' })[o.lane] || o.lane);
        if (o.fake) bits.push('fake capture');
        if (o.hunt && o.goal === o.huntGoal) bits.push('hunting');
      }
      ctx.font = `600 10px ${FONT}`;
      ctx.fillStyle = 'rgba(255,240,200,0.85)';
      ctx.fillText(bits.join(' · '), s.x, y - 15);
      const tg = c && c.target;
      if (tg && tg.alive && this.visible(tg)) {
        const e = this.worldToScreen(tg.x, tg.y);
        ctx.strokeStyle = t.team === 0 ? 'rgba(122,184,232,0.45)' : 'rgba(238,106,85,0.45)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Arrows at the screen edge for enemies your team has spotted that are off
    // screen but within reach of your gun (faded when just beyond it), with their
    // class and distance. A locked target's arrow is outlined in yellow.
    drawOffscreen(ctx, me, ctl) {
      const g = this.game, RANGE = SS.sim.SHELL_RANGE;
      const lock = ctl && ctl.lockTarget;
      const o = this.worldToScreen(me.x, me.y);
      const L = 26, Rt = this.w - 26, T = 70, B = this.h - 26; // keep clear of the top bar
      for (const e of g.tanks) {
        if (!e.alive || e.team === me.team || !g.isSpotted(e, me.team)) continue;
        const d = U.dist(me.x, me.y, e.x, e.y);
        if (d > RANGE * 1.25) continue;
        const s = this.worldToScreen(e.x, e.y);
        if (s.x >= 0 && s.x <= this.w && s.y >= 0 && s.y <= this.h) continue;
        const dx = s.x - o.x, dy = s.y - o.y;
        const kx = dx > 0 ? (Rt - o.x) / dx : dx < 0 ? (L - o.x) / dx : Infinity;
        const ky = dy > 0 ? (B - o.y) / dy : dy < 0 ? (T - o.y) / dy : Infinity;
        const k = Math.max(0, Math.min(kx, ky));
        const ax = o.x + dx * k, ay = o.y + dy * k, ang = Math.atan2(dy, dx);
        const inRange = d <= RANGE;
        ctx.save();
        ctx.globalAlpha = (inRange ? 0.95 : 0.5) * (e.yu && this.yieldPulse ? this.yieldPulse(e, me) : 1);
        ctx.translate(ax, ay);
        // Bubble with the class icon (a Yield unit's role icon), and a tip pointing at the enemy
        ctx.fillStyle = 'rgba(12,16,14,0.72)';
        ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill();
        if (e.yu && this.drawYieldIcon) this.drawYieldIcon(ctx, e.yu.role.id, 0, 0, 7, e.yu.elite);
        else drawClassIcon(ctx, e.def.cls, 0, 0, 6, COL.enemyIcon, null);
        ctx.rotate(ang);
        ctx.fillStyle = COL.enemyIcon;
        ctx.beginPath(); ctx.moveTo(23, 0); ctx.lineTo(14, -7); ctx.lineTo(14, 7); ctx.closePath(); ctx.fill();
        if (e === lock) {
          ctx.strokeStyle = '#ffd45a';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.stroke();
        }
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = inRange ? 0.95 : 0.5;
        ctx.font = `700 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tx = ax - Math.cos(ang) * 30, ty = ay - Math.sin(ang) * 22;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(String(Math.round(d / 10) * 10), tx, ty);
        ctx.fillStyle = '#ffd2c8';
        ctx.fillText(String(Math.round(d / 10) * 10), tx, ty);
        ctx.restore();
      }
    }

    drawTexts(ctx) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const g = this.game;
      // Several lines on one tank stack, the newest nearest the tank.
      const stack = new Map();
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        if (!t.tank) continue;
        const want = stack.get(t.tank) || 0;
        stack.set(t.tank, want + t.size + 4 + (t.sub ? 13 : 0));
        t.sy = t.sy == null ? want : t.sy + (want - t.sy) * 0.25;
      }
      for (const t of this.texts) {
        let s = this.worldToScreen(t.x, t.y), size = t.size;
        if (t.tank) {
          // Clear of the hull, and of the name and health bar over it (which your own tank
          // doesn't have outside replays).
          const tk = t.tank, half = (((tk.def && (tk.def.wid || tk.def.len)) || 40) / 2) * (1 + (tk.z || 0) / 150);
          const labelled = tk !== g.player || this.watch;
          s = { x: s.x, y: s.y - (half + 16) * this.cam.zoom - 6 - (labelled ? 24 : 6) - t.rise - t.sy };
          size = Math.round(size * (1 + 0.3 * t.pop));
        }
        const a = Math.min(1, t.life / (t.max * 0.4));
        ctx.globalAlpha = a;
        ctx.font = `800 ${size}px ${FONT}`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText(t.text, s.x, s.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, s.x, s.y);
        if (t.sub) {
          // Under the number, except on a tank, where the line under it is the name: there it goes above.
          const sy = t.tank ? s.y - size * 0.95 : s.y + size * 0.9;
          ctx.font = `700 ${t.tank ? 11 : 12}px ${FONT}`;
          ctx.strokeText(t.sub, s.x, sy);
          ctx.fillStyle = '#ffe9a8';
          ctx.fillText(t.sub, s.x, sy);
        }
      }
      for (const i of this.icons) {
        const p = this.worldToScreen(i.x, i.y);
        ctx.globalAlpha = Math.min(1, i.life / (i.max * 0.5));
        shieldIcon(ctx, p.x + i.ox, p.y + i.oy, 14, i.kind);
      }
      ctx.globalAlpha = 1;
    }

    drawReticle(ctx, me, input) {
      const g = this.game, it = me.intent;
      const d = U.clamp(U.dist(me.x, me.y, it.aimX, it.aimY), 60, SS.sim.SHELL_RANGE);
      const a = me.turret;
      const s = this.worldToScreen(me.x + Math.cos(a) * d, me.y + Math.sin(a) * d);
      const r = Math.max(6, d * Math.tan(me.disp) * this.cam.zoom);
      const sh = this.shot || this.shotPreview(me), pred = sh.pred;
      const col = sh.blocked ? COL.blocked : pred.verdict === 'green' ? COL.green : pred.verdict === 'amber' ? COL.amber : pred.verdict === 'red' ? COL.red
        : pred.verdict === 'height' ? COL.height : COL.neutral;
      // Your own tank, ringed while the camera leans far towards the cursor, so you don't
      // lose it when you look across the map.
      const ms = this.worldToScreen(me.x, me.y);
      const off = Math.hypot(ms.x - this.w / 2, ms.y - this.h / 2) / (Math.min(this.w, this.h) / 2);
      if (off > 0.35) {
        ctx.strokeStyle = `rgba(244,211,107,${Math.min(0.75, (off - 0.35) * 2.5)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ms.x, ms.y, me.def.len * 0.75 * this.cam.zoom + 10, 0, TAU); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(s.x + dx * (r + 3), s.y + dy * (r + 3));
        ctx.lineTo(s.x + dx * (r + 9), s.y + dy * (r + 9));
      }
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(s.x, s.y, 2, 0, TAU); ctx.fill();
      // Reload ring (a machine gun's: only while the belt reloads)
      if (me.reloadLeft > (me.def.fireInterval || 0) + 0.01) {
        const frac = 1 - me.reloadLeft / me.def.reload;
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r + 14, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
        ctx.stroke();
        ctx.font = `700 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText(me.reloadLeft.toFixed(1), s.x, s.y + r + 18);
      }
      // Next to the aim marker, where your eyes are: the armour the shot would meet. (Low
      // gravity: the shell would fly over or under the target.) A blocked shot has no words
      // since 22 Nov 2026: the red marker and the red cross on the gun line say it.
      const label = sh.blocked ? null
        : pred.verdict && (pred.tank || pred.over) ? (pred.verdict === 'height' ? `Can't hit: too ${pred.high ? 'high' : 'low'}` : `${Math.round(pred.eff)} mm`)
        : sh.outOfRange ? 'Out of range' : null;
      if (label) {
        ctx.font = `700 12px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 3;
        ctx.strokeText(label, s.x + r + 14, s.y - 10);
        ctx.fillStyle = sh.outOfRange && !sh.blocked && !pred.verdict ? 'rgba(255,255,255,0.7)' : col;
        ctx.fillText(label, s.x + r + 14, s.y - 10);
      }
      // Mouse cursor
      if (!input.touchMode && input.mouse.seen) {
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(input.mouse.x - 6, input.mouse.y); ctx.lineTo(input.mouse.x + 6, input.mouse.y);
        ctx.moveTo(input.mouse.x, input.mouse.y - 6); ctx.lineTo(input.mouse.x, input.mouse.y + 6);
        ctx.stroke();
      }
    }

    drawHitDirs(ctx, me) {
      if (!me.alive || !this.hitDirs.length) return;
      const s = this.worldToScreen(me.x, me.y);
      const R = 70;
      for (const h of this.hitDirs) {
        const a = U.clamp((h.until - this.now) / 1.6, 0, 1);
        ctx.strokeStyle = h.pen ? `rgba(255,80,60,${a})` : `rgba(150,220,255,${a})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(s.x, s.y, R, h.angle - 0.4, h.angle + 0.4);
        ctx.stroke();
      }
    }

    // ---- HUD ------------------------------------------------------------------

    drawHud(ctx, ctl) {
      const g = this.game, W = this.watch, me = this.subject();
      const touch = this.touch;
      const cx = this.w / 2;
      // Shrink the HUD on small screens so the top bar, panel and minimap never collide.
      const k = U.clamp(Math.min(this.w / 1000, this.h / 560), 0.68, 1);

      ctx.save();
      ctx.translate(cx, 0);
      ctx.scale(k, k);
      ctx.translate(-cx, 0);
      if (g.harvest && this.drawHarvestTop) this.drawHarvestTop(ctx, g, me, cx);
      else this.drawTopBar(ctx, g, me, cx);
      ctx.restore();

      // Countdown
      if (g.time < 1) {
        ctx.font = `900 ${Math.round(64 * k)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        const txt = g.time < 0 ? String(Math.ceil(-g.time)) : 'BATTLE!';
        ctx.strokeText(txt, cx, this.h * 0.36);
        ctx.fillStyle = '#ffe9a8';
        ctx.fillText(txt, cx, this.h * 0.36);
      }

      // Menu button
      const mb = SS.touchLayout(this.w, this.h, this.safe).menu;
      if (!W) {
      ctx.fillStyle = 'rgba(12,16,14,0.62)';
      roundRect(ctx, mb.x, mb.y, mb.w, mb.h, 8);
      ctx.fill();
      ctx.fillStyle = '#e8e8e0';
      for (let i = 0; i < 3; i++) ctx.fillRect(mb.x + 11, mb.y + 12 + i * 7, 18, 3);
      const ob = SS.touchLayout(this.w, this.h, this.safe).orders;
      if (g.squads && g.squads[0].bots(false).length && me && me.alive) {
      ctx.fillStyle = this.ordersOpen ? 'rgba(244,201,93,0.9)' : 'rgba(12,16,14,0.62)';
      roundRect(ctx, ob.x, ob.y, ob.w, ob.h, 8);
      ctx.fill();
      ctx.font = `800 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = this.ordersOpen ? '#2a2008' : '#e8e8e0';
      ctx.fillText(touch ? 'ORDERS' : 'ORDERS (C)', ob.x + ob.w / 2, ob.y + ob.h / 2 + 1);
      }
      }

      // What the team is doing: your standing order, or the squad brain's plan.
      const sq = g.squads && g.squads[0];
      if (sq && !g.harvest) {
        const plans = { normal: 'holding lanes', push: 'pushing', regroup: 'regrouping', stall: 'holding for a draw', allin: 'all-in on their base' };
        const planOf = (q) => (q.human && q.stance !== 'auto' ? `order: ${SS.squad.STANCE_LABEL[q.stance]}` : plans[q.posture]);
        const planText = W
          ? g.squads.map((q) => `${this.teamName(q.team)}: ${planOf(q)}`).join('   ·   ')
          : sq.stance !== 'auto' ? `Team order: ${SS.squad.STANCE_LABEL[sq.stance]}` : `Team plan: ${plans[sq.posture]}`;
        const bars = (g.cap[0] > 0 ? 1 : 0) + (g.cap[1] > 0 ? 1 : 0);
        ctx.save();
        ctx.translate(cx, 0);
        ctx.scale(k, k);
        ctx.font = `700 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = sq.stance !== 'auto' ? '#f4d36b' : 'rgba(230,230,220,0.75)';
        const VMS = g.variant && SS.modes[g.variant];   // a variant's own block under the top bar (Boss Raid's boss bar)
        ctx.fillText(planText, 0, 74 + bars * 26 + (VMS && VMS.hudSpace ? VMS.hudSpace(g) : 0));
        ctx.restore();
      }

      // Own tank panel (in a replay: the followed tank, top left)
      const panelW = 250, panelH = me && me.ab ? 128 : g.lowgrav ? 110 : 92; // Mayhem adds the ability rows, low gravity a jump row
      const px = touch ? 10 : 14;
      const py = W ? 12 : touch ? mb.y + mb.h + 8 : this.h - panelH * k - 14;
      // Where the panel ends when it sits top left, so the team list can go below it.
      this.panelBottom = me && (W || touch) ? py + panelH * k : 0;
      if (me) {
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(k, k);
        this.drawOwnPanel(ctx, me, 0, 0, panelW, panelH);
        ctx.restore();
      }

      // Minimap and kill feed
      const mw = Math.round((touch ? 150 : 200) * Math.max(k, 0.85)), mh = (mw * g.map.H) / g.map.W;
      const mx = this.w - mw - 12, my = touch || W ? 10 : this.h - mh - 14;
      this.miniRect = { x: mx, y: my, w: mw, h: mh };
      this.drawMinimap(ctx, mx, my, mw, mh);
      ctx.save();
      const fr = this.w - 12, ft = touch || W ? my + mh + 10 : 12;
      ctx.translate(fr, ft);
      ctx.scale(k, k);
      this.drawFeed(ctx, 0, 0);
      this.drawChat(ctx, 0, Math.min(this.feed.length, 5) * 22 + 8);
      ctx.restore();
      if (g.harvest && this.drawHarvestHud) this.drawHarvestHud(ctx, k, { panelY: py, panelH: panelH * k });
    }

    drawChat(ctx, right, top) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${FONT}`;
      this.chat.forEach((c, i) => {
        const y = top + 10 + i * 20;
        const text = `${c.who}: ${c.text}`;
        const w = ctx.measureText(text).width + 14;
        ctx.globalAlpha = Math.min(1, (7 - (this.uiNow - c.at)) / 1.5);
        ctx.fillStyle = 'rgba(20,32,44,0.7)';
        roundRect(ctx, right - w, y - 9, w, 18, 6);
        ctx.fill();
        ctx.fillStyle = c.who === 'Team' ? '#f4d36b' : '#bfe0ff';
        ctx.fillText(text, right - 7, y);
      });
      ctx.globalAlpha = 1;
    }

    drawPings(ctx) {
      const sq = this.game.squads && this.game.squads[0];
      if (!sq) return;
      const z = this.cam.zoom;
      for (const p of sq.pings) {
        const x = p.target ? p.target.x : p.x, y = p.target ? p.target.y : p.y;
        const pulse = (this.now * 2) % 1;
        const col = p.kind === 'attack' ? '255,90,70' : p.kind === 'spot' ? '244,211,107' : '122,184,232';
        ctx.strokeStyle = `rgba(${col},${1 - pulse})`;
        ctx.lineWidth = 3 / z;
        ctx.beginPath(); ctx.arc(x, y, 20 + pulse * 40, 0, TAU); ctx.stroke();
        ctx.strokeStyle = `rgba(${col},0.95)`;
        ctx.lineWidth = 2.5 / z;
        ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + 14, y); ctx.lineTo(x, y + 14); ctx.lineTo(x - 14, y); ctx.closePath(); ctx.stroke();
      }
      // Standing move markers for allies sent somewhere
      for (const [t, o] of sq.orders) {
        if (!o.goal || !t.alive || t.team !== 0) continue;
        ctx.strokeStyle = 'rgba(122,184,232,0.55)';
        ctx.lineWidth = 2 / z;
        ctx.setLineDash([6 / z, 6 / z]);
        ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(o.goal.x, o.goal.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(o.goal.x, o.goal.y, 10, 0, TAU); ctx.stroke();
      }
    }

    drawTopBar(ctx, g, me, cx) {
      // Top bar: timer, team rosters, team health
      const remain = Math.max(0, g.battleTime - Math.max(0, g.time));
      const mm = Math.floor(remain / 60), ss = Math.floor(remain % 60);
      ctx.fillStyle = 'rgba(12,16,14,0.62)';
      roundRect(ctx, cx - 214, 8, 428, 50, 10);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 20px ${FONT}`;
      const VMC = g.variant && SS.modes[g.variant], vclock = VMC && VMC.clock ? VMC.clock(g) : null;   // a variant's own clock (src/modes/)
      ctx.fillStyle = !vclock && remain < 30 ? '#ff8a6a' : '#f2f2ea';
      ctx.fillText(vclock || `${mm}:${String(ss).padStart(2, '0')}`, cx, 28);
      if (this.speedLabel) {   // game speed, between the two health bars
        ctx.font = `800 10px ${FONT}`;
        ctx.fillStyle = '#f4c95d';
        ctx.fillText(this.speedLabel, cx, 49);
      }
      const team = (k) => g.tanks.filter((t) => t.team === k).sort((a, b) => a.slot - b.slot);
      const hpFrac = (k) => {
        let h = 0, m = 0;
        for (const t of team(k)) { h += t.hp; m += t.def.hp; }
        return h / m;
      };
      if (g.mode === 'ffa') {
        // You on the left; everyone else on the right; how many are still in it.
        if (me) {
          drawClassIcon(ctx, me.def.cls, cx - 70, 28, 9, me.alive ? COL.allyIcon : '#3b4148', COL.me);
          if (!me.alive) this.cross(ctx, cx - 70, 28, 8);
        }
        const others = g.tanks.filter((t) => t !== me);
        others.forEach((t, i) => {
          const x = cx + 52 + i * 22, y = 28;
          drawClassIcon(ctx, t.def.cls, x, y, 7, t.alive ? COL.enemyIcon : '#4a3b38', null);
          if (!t.alive) this.cross(ctx, x, y, 6);
        });
        const left = g.tanks.filter((t) => t.alive).length;
        ctx.font = `700 11px ${FONT}`;
        ctx.fillStyle = 'rgba(230,230,220,0.85)';
        ctx.fillText(`${left} left`, cx - 150, 28);
        const zr = g.zoneRadiusAt(g.time), zNext = g.zoneRadiusAt(g.time + 5);
        const zoneText = g.time < SS.sim.ZONE_START ? `Zone shrinks in ${Math.ceil(SS.sim.ZONE_START - Math.max(0, g.time))}s`
          : zNext < zr - 0.5 ? 'Zone shrinking' : 'Zone closed';
        ctx.fillText(zoneText, cx, 48);
      } else {
        const n0 = team(0).length, n1 = team(1).length;
        team(0).forEach((t, i) => {
          const x = cx - 52 - (n0 - 1 - i) * 30, y = 28;
          drawClassIcon(ctx, t.def.cls, x, y, 9, t.alive ? COL.allyIcon : '#3b4148', t === me ? COL.me : null);
          if (!t.alive) this.cross(ctx, x, y, 8);
        });
        team(1).forEach((t, i) => {
          const x = cx + 52 + i * (n1 > 6 ? 150 / (n1 - 1) : 30), y = 28;   // bigger teams (Last Stand's waves) squeeze in
          drawClassIcon(ctx, t.def.cls, x, y, 9, t.alive ? COL.enemyIcon : '#4a3b38', null);
          if (!t.alive) this.cross(ctx, x, y, 8);
        });
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(cx - 200, 47, 150, 5);
        ctx.fillRect(cx + 50, 47, 150, 5);
        ctx.fillStyle = COL.hpAlly;
        ctx.fillRect(cx - 50 - 150 * hpFrac(0), 47, 150 * hpFrac(0), 5);
        ctx.fillStyle = COL.hpEnemy;
        ctx.fillRect(cx + 50, 47, 150 * hpFrac(1), 5);
      }
      // Weather badge: under the timer in team battles, left of the zone line in free-for-all.
      if (g.weatherId || g.timeOfDay) this.drawSkyBadge(ctx, g.mode === 'ffa' ? cx - 150 : cx, 48);
      const VMH = g.variant && SS.modes[g.variant];
      if (VMH && VMH.drawHud) VMH.drawHud(ctx, this, g, cx);     // a variant's own line in the top bar (src/modes/)

      // Capture bars
      let y = 66;
      if (g.mode !== 'team') return;
      const bot = !g.player;
      if (g.cap[0] > 0) { this.capBar(ctx, cx, y, g.cap[0], '#ee5d4a', bot ? 'Red capturing Blue base' : 'Enemy capturing your base'); y += 26; }
      if (g.cap[1] > 0) this.capBar(ctx, cx, y, g.cap[1], '#7ad36b', bot ? 'Blue capturing Red base' : 'Capturing enemy base');
    }

    cross(ctx, x, y, s) {
      ctx.strokeStyle = '#d8d8d0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.6, y - s * 0.6); ctx.lineTo(x + s * 0.6, y + s * 0.6);
      ctx.moveTo(x + s * 0.6, y - s * 0.6); ctx.lineTo(x - s * 0.6, y + s * 0.6);
      ctx.stroke();
    }

    capBar(ctx, cx, y, val, col, label) {
      ctx.fillStyle = 'rgba(12,16,14,0.62)';
      roundRect(ctx, cx - 150, y, 300, 22, 6);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.fillRect(cx - 146, y + 4, 292 * (val / 100), 14);
      ctx.font = `700 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${label}  ${Math.floor(val)}%`, cx, y + 11);
    }

    drawOwnPanel(ctx, me, x, y, w, h) {
      const g = this.game;
      ctx.fillStyle = 'rgba(12,16,14,0.66)';
      roundRect(ctx, x, y, w, h, 10);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `800 14px ${FONT}`;
      ctx.fillStyle = '#f4f0e0';
      const title = this.watch ? `${me === g.player ? 'You' : me.name} · ${me.def.name}` : me.def.name;
      ctx.fillText(title, x + 12, y + 16);
      const nameW = ctx.measureText(title).width;
      ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = '#a8b0a4';
      ctx.fillText(SS.data.CLASS_LABEL[me.def.cls], x + 20 + nameW, y + 17);
      // Spotted lamp (Mayhem's Phantom: lit exactly while an enemy sees you)
      const phantom = me.ab && me.ab.passive === 'phantom' && !this.watch;
      const lit = phantom ? g.tanks.some((e) => e.team !== me.team && me.spottedUntil[e.team] >= g.time) : this.now < this.lampUntil;
      if (me.alive && lit) {
        const pulse = 0.6 + 0.4 * Math.sin(this.now * 12);
        ctx.fillStyle = `rgba(255,190,60,${pulse})`;
        ctx.beginPath(); ctx.arc(x + w - 20, y + 17, 9, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2a1d05';
        ctx.font = `900 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('!', x + w - 20, y + 17);
        ctx.textAlign = 'right';
        ctx.font = `700 11px ${FONT}`;
        ctx.fillStyle = '#ffd36a';
        ctx.fillText('Spotted', x + w - 34, y + 17);
        ctx.textAlign = 'left';
      }
      // HP
      const frac = me.hp / me.def.hp;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(x + 12, y + 32, w - 24, 14);
      ctx.fillStyle = frac > 0.5 ? COL.hpAlly : frac > 0.25 ? COL.amber : COL.hpEnemy;
      ctx.fillRect(x + 12, y + 32, (w - 24) * frac, 14);
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(me.alive ? `${me.hp} / ${me.def.hp}` : 'DESTROYED', x + w / 2, y + 39);
      // Reload
      const W = me.def.weapon, reloading = me.reloadLeft > (me.def.fireInterval || 0) + 0.01;
      const rf = reloading ? 1 - me.reloadLeft / me.def.reload
        : W === 'mg' ? me.ammo / me.def.magazine : W === 'flame' ? me.fuel / me.def.fuel : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(x + 12, y + 52, w - 24, 8);
      ctx.fillStyle = rf >= 1 ? '#8fd0ff' : '#5a7f9c';
      ctx.fillRect(x + 12, y + 52, (w - 24) * rf, 8);
      // Module status
      ctx.textAlign = 'left';
      ctx.font = `700 11px ${FONT}`;
      let mx = x + 12;
      const chip = (label, until, col) => {
        const left = until - g.time;
        if (left <= 0) return;
        const text = `${label} ${left.toFixed(1)}s`;
        const tw = ctx.measureText(text).width + 12;
        ctx.fillStyle = col;
        roundRect(ctx, mx, y + 66, tw, 18, 5);
        ctx.fill();
        ctx.fillStyle = '#1a1a1a';
        ctx.fillText(text, mx + 6, y + 75);
        mx += tw + 6;
      };
      chip('TRACKS', me.trackedUntil, '#ffb35a');
      chip('ENGINE', me.engineUntil, '#ff8a6a');
      chip('GUN', me.gunUntil, '#ffd36a');
      if (mx === x + 12) {
        ctx.fillStyle = '#8f988c';
        const state = reloading ? `${W === 'mg' ? 'Reloading belt' : W === 'flame' ? 'Refuelling' : 'Reloading'} ${me.reloadLeft.toFixed(1)}s`
          : W === 'mg' ? `Belt ${Math.floor(me.ammo)}/${me.def.magazine}` : W === 'flame' ? `Fuel ${me.fuel.toFixed(1)}s` : 'Loaded';
        ctx.fillText(state, x + 12, y + 75);
      }
      if (me.ab) this.drawAbilityRows(ctx, me, x + 12, y + 90, w - 24);
      if (g.lowgrav && me.alive) this.drawJumpRow(ctx, me, x, y + 90, w);
    }

    // Low gravity: the jump, ready or cooling down, under the module row.
    drawJumpRow(ctx, me, x, y, w) {
      const st = jumpStatus(this.game, me, this.touch || !!this.watch); // no key hint for touch or replays
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(x + 12, y, w - 24, 5);
      ctx.fillStyle = st.ready ? '#a6e388' : '#62805a';
      ctx.fillRect(x + 12, y, (w - 24) * U.clamp(st.frac, 0, 1), 5);
      ctx.textAlign = 'left';
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = st.ready ? '#cdf2b8' : '#8f988c';
      ctx.fillText(st.text, x + 12, y + 13);
    }

    drawMinimap(ctx, x, y, w, h) {
      const g = this.game, me = this.subject();
      const s = w / g.map.W;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
      ctx.drawImage(this.mini, x, y, w, h);
      for (const b of g.map.bases) {
        ctx.strokeStyle = b.team === 0 ? COL.allyIcon : COL.enemyIcon;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x + b.x * s, y + b.y * s, b.r * s, 0, TAU); ctx.stroke();
      }
      if (me && me.alive) {
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.arc(x + me.x * s, y + me.y * s, g.viewOf(me) * s, 0, TAU); ctx.stroke();
      }
      if (g.harvest && this.drawYieldMini) this.drawYieldMini(ctx, x, y, w, h, s);
      const VMM = g.variant && SS.modes[g.variant];
      if (VMM && VMM.drawMini) VMM.drawMini(ctx, this, g, x, y, s);   // a variant's own things on the minimap (src/modes/)
      for (const t of g.tanks) {
        if (t.yu) continue;
        const tx = x + t.x * s, ty = y + t.y * s;
        if (!t.alive) {
          ctx.strokeStyle = 'rgba(200,200,200,0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(tx - 2, ty - 2); ctx.lineTo(tx + 2, ty + 2); ctx.moveTo(tx + 2, ty - 2); ctx.lineTo(tx - 2, ty + 2); ctx.stroke();
          continue;
        }
        if (!this.visible(t)) {
          // Mayhem: an enemy using Bullseye shows on your minimap.
          if (t.ab && t.ab.on && t.ab.active === 'bullseye') {
            ctx.strokeStyle = '#ff5a46';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(tx, ty, 4 + ((this.now * 2) % 1) * 4, 0, TAU); ctx.stroke();
            drawClassIcon(ctx, t.def.cls, tx, ty, 4, COL.enemyIcon, 'rgba(0,0,0,0.6)');
          }
          continue;
        }
        if (t === me) {
          ctx.save();
          ctx.translate(tx, ty); ctx.rotate(t.angle);
          ctx.fillStyle = COL.me;
          ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
          ctx.restore();
        } else {
          drawClassIcon(ctx, t.def.cls, tx, ty, 4, t.team === 0 ? COL.allyIcon : COL.enemyIcon, 'rgba(0,0,0,0.6)');
        }
      }
      const sq = g.squads && g.squads[0];
      if (sq) {
        for (const p of sq.pings) {
          const px = x + (p.target ? p.target.x : p.x) * s, py = y + (p.target ? p.target.y : p.y) * s;
          ctx.strokeStyle = p.kind === 'attack' ? '#ff5a46' : p.kind === 'spot' ? '#f4d36b' : '#7ab8e8';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(px, py, 5 + ((this.now * 2) % 1) * 6, 0, TAU); ctx.stroke();
        }
        for (const [t, o] of sq.orders) {
          if (!o.goal || !t.alive || t.team !== 0) continue;
          ctx.strokeStyle = 'rgba(122,184,232,0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x + t.x * s, y + t.y * s); ctx.lineTo(x + o.goal.x * s, y + o.goal.y * s); ctx.stroke();
        }
      }
      if (g.zone) {
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        ctx.strokeStyle = 'rgba(255,120,90,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x + g.zone.x * s, y + g.zone.y * s, g.zone.r * s, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      // Hurricanes are public: everyone sees them, with the way they're drifting.
      for (const hc of g.storms || []) {
        const hx = x + hc.x * s, hy = y + hc.y * s, hr = Math.max(4, hc.r * s), hd = Math.atan2(hc.vy, hc.vx);
        ctx.fillStyle = 'rgba(255,120,90,0.22)';
        ctx.strokeStyle = 'rgba(255,140,110,0.95)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath();
        const a0 = this.now * 2 * hc.spin;
        for (let k = 0; k <= 10; k++) { const a = a0 + k * 0.55 * hc.spin, r = (hr * k) / 10; (k ? ctx.lineTo : ctx.moveTo).call(ctx, hx + Math.cos(a) * r, hy + Math.sin(a) * r); }
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(hx + Math.cos(hd) * hr, hy + Math.sin(hd) * hr); ctx.lineTo(hx + Math.cos(hd) * (hr + 6), hy + Math.sin(hd) * (hr + 6)); ctx.stroke();
      }
      // Camera view box
      const v = this.viewRect(0);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + Math.max(0, v.x0) * s, y + Math.max(0, v.y0) * s,
        (Math.min(g.map.W, v.x1) - Math.max(0, v.x0)) * s, (Math.min(g.map.H, v.y1) - Math.max(0, v.y0)) * s);
    }

    drawFeed(ctx, right, top) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${FONT}`;
      const items = this.feed.slice(-5);
      items.forEach((f, i) => {
        const y = top + 10 + i * 22;
        const kName = !f.killer ? 'Zone' : f.killer === this.game.player ? 'You' : f.killer.name;
        const vName = f.victim === this.game.player ? 'You' : f.victim.name;
        const killer = f.killer && f.killer.yu ? f.killer.def.name : `${kName} (${f.killer ? f.killer.def.name : ''})`;
        const text = f.killer ? `${killer}  ✕  ${vName} (${f.victim.def.name})`
          : this.game.harvest ? `${vName} (${f.victim.def.name}) was destroyed`
          : `${vName} (${f.victim.def.name}) ${f.cause === 'storm' ? 'was destroyed by a hurricane' : 'was caught outside the zone'}`;
        const w = ctx.measureText(text).width + 16;
        ctx.fillStyle = 'rgba(12,16,14,0.6)';
        roundRect(ctx, right - w, y - 10, w, 20, 6);
        ctx.fill();
        // Colour the killer half by team
        const side = this.game.player ? this.game.player.team : 0;
        ctx.fillStyle = f.killer && f.killer.team === side ? '#bfe0ff' : '#ffc4b8';
        ctx.fillText(text, right - 8, y);
      });
    }

    drawTouch(ctx, input, me) {
      const L = SS.touchLayout(this.w, this.h, this.safe);
      const stick = (s, hint, label) => {
        const ox = s ? s.ox : hint.x, oy = s ? s.oy : hint.y;
        ctx.fillStyle = s ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.05)';
        ctx.strokeStyle = s ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ox, oy, L.stickR, 0, TAU); ctx.fill(); ctx.stroke();
        let kx = ox, ky = oy;
        if (s) {
          const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
          const k = Math.min(d, L.stickR) / (d || 1);
          kx = ox + dx * k; ky = oy + dy * k;
        }
        ctx.fillStyle = s ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.14)';
        ctx.beginPath(); ctx.arc(kx, ky, L.stickR * 0.42, 0, TAU); ctx.fill();
        if (!s) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.font = `700 11px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, ox, oy + L.stickR + 14);
        }
      };
      stick(input.move, L.moveHint, 'DRIVE');
      stick(input.aim, L.aimHint, 'AIM');
      const ab = L.attack;
      const sqa = this.game.squads && this.game.squads[0];
      if (sqa && sqa.bots(false).length) {
      ctx.fillStyle = 'rgba(255,90,70,0.32)';
      ctx.strokeStyle = 'rgba(255,140,120,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ab.x, ab.y, ab.r, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `800 ${Math.round(10 * L.s)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ATTACK', ab.x, ab.y);
      }
      const f = L.fire;
      const ready = me.reloadLeft <= 0;
      ctx.fillStyle = input.fireId !== null ? 'rgba(240,90,70,0.75)' : ready ? 'rgba(220,80,60,0.55)' : 'rgba(120,70,60,0.45)';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill();
      if (!ready) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r + 5, -Math.PI / 2, -Math.PI / 2 + (1 - me.reloadLeft / me.def.reload) * TAU);
        ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${Math.round(15 * L.s)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ready ? 'FIRE' : me.reloadLeft.toFixed(1), f.x, f.y);
      if (me.ab && input.special === 'ability') this.drawSpecialButton(ctx, L, me);
      if (this.game.lowgrav && me.def.cls !== 'heavy') this.drawJumpButton(ctx, L.special, me, L.s);
    }

    // Low gravity: the JUMP button left of FIRE, with the cooldown as a ring.
    drawJumpButton(ctx, b, me, s) {
      const st = jumpStatus(this.game, me, true);
      ctx.fillStyle = st.ready ? 'rgba(120,200,110,0.55)' : 'rgba(80,110,75,0.4)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      if (!st.ready && st.frac > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 4, -Math.PI / 2, -Math.PI / 2 + st.frac * TAU); ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${Math.round(11 * s)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.short, b.x, b.y);
    }
  }

  SS.Renderer = Renderer;
  SS.render = { drawTank, drawClassIcon, roundRect, armourColour, PAL, baseZoom, maxLean, mouseLean, EDGE_ZONE, REACH, EDGE_KEEP, jumpStatus, ZOOM_MIN, ZOOM_MAX };
})();
