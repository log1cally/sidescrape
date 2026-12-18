// The YouTube cut (tools/footage/README.md): EDIT.render() makes media/footage/youtube-cut.mp4,
// following the "Making Sidescrape" doc's plan and script, brought up to date (25 Nov 2026).
//
// The battle footage is drawn again from the same battles the raw clips come from (it's the
// same renderer, frame for frame), with the game's own sound and the game's own music
// underneath. Where a part needs you (your face, the chat, an old screenshot), the cut has a
// magenta PLACEHOLDER slate saying what goes there, for as long as the line you say over it.
// Beside the video: youtube-cut-voiceover.srt (the lines to say, timed), youtube-cut-guide.srt
// (the placeholders and lines together) and youtube-cut-timeline.md (every piece, its time,
// and what to add).
(function () {
  'use strict';
  const SS = globalThis.SS, REC = globalThis.REC, SH = globalThis.SHOTS;
  const D = SS.debug, rd = D.renderer;
  const W = 1920, H = 1080, FPS = 60, SR = 48000, SPF = SR / FPS;   // 800 audio samples a frame
  const EDIT = (globalThis.EDIT = {});
  const post = (url, body) => fetch(url, { method: 'POST', body });
  const log = (s) => post('/log', s).catch(() => {});
  const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  const B = 'media/replays/bots/', M = 'media/replays/';
  // true once the game is online somewhere people can play it (itch.io, say): the outro then says
  // 'link in the description'. Until then it asks viewers whether they want to play it.
  const PLAY_LINK = false;

  // ---- Look ---------------------------------------------------------------------------------
  const C = { bg: '#0d110e', panel: 'rgba(14,18,15,0.82)', yellow: '#f2c94c', white: '#ffffff', grey: '#b4beb4', dim: '#6f7a70', red: '#ff6b5a', blue: '#62adff', green: '#7bd88f', magenta: '#ff3fa4' };
  const FONT = 'system-ui, "Segoe UI", sans-serif';
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const fade = (t, dur, a = 0.35) => Math.min(clamp01(t / a), clamp01((dur - t) / a));

  function reset(ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowBlur = 0;
    ctx.filter = 'none';
  }
  function setFont(ctx, size, weight = 700) { ctx.font = `${weight} ${size}px ${FONT}`; }
  function lines(ctx, s, maxW) {
    const out = [];
    for (const para of String(s).split('\n')) {
      let cur = '';
      for (const w of para.split(' ')) {
        const next = cur ? cur + ' ' + w : w;
        if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = w; } else cur = next;
      }
      out.push(cur);
    }
    return out;
  }
  function text(ctx, s, x, y, { size = 48, weight = 700, color = C.white, align = 'left', maxW = 1600, gap = 1.22, alpha = 1 } = {}) {
    setFont(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.globalAlpha = alpha;
    const L = lines(ctx, s, maxW);
    L.forEach((l, i) => ctx.fillText(l, x, y + i * size * gap));
    ctx.globalAlpha = 1;
    return L.length * size * gap;
  }
  function background(ctx, t) {
    reset(ctx);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 2;
    const o = (t * 24) % 64;
    for (let x = -H; x < W + 64; x += 64) { ctx.beginPath(); ctx.moveTo(x + o, H); ctx.lineTo(x + o + H, 0); ctx.stroke(); }
    const g = ctx.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, 1200);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  function darken(ctx, k) { reset(ctx); ctx.fillStyle = `rgba(6,8,6,${k})`; ctx.fillRect(0, 0, W, H); }
  // A card's backdrop: its own dark background, or (over: true, or a darkness 0-1) the battle
  // behind it, dimmed, so the picture keeps moving.
  function cardBg(ctx, t, over) { if (over) darken(ctx, typeof over === 'number' ? over : 0.62); else background(ctx, t); }

  // A lower-third caption (as in the raw clips), faded in and out.
  function caption(ctx, title, sub, a = 1) {
    reset(ctx);
    ctx.globalAlpha = a;
    SH.caption(ctx, title, sub);
    ctx.globalAlpha = 1;
  }

  // ---- Cards ---------------------------------------------------------------------------------
  const card = {
    title: ({ kicker, title, sub, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur, 0.5), s = 0.94 + 0.06 * ease(t / 0.8);
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
      if (kicker) text(ctx, kicker.toUpperCase(), W / 2, 380, { size: 34, weight: 600, color: C.yellow, align: 'center', alpha: a });
      text(ctx, title, W / 2, 520, { size: 150, weight: 900, align: 'center', alpha: a });
      if (sub) text(ctx, sub, W / 2, 640, { size: 46, weight: 500, color: C.grey, align: 'center', alpha: a, maxW: 1500 });
      ctx.restore();
    },
    // One big number and what it means.
    stat: ({ big, label, note, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur), s = 1 + 0.5 * (1 - ease(t / 0.25));
      ctx.save(); ctx.translate(W / 2, 470); ctx.scale(s, s);
      text(ctx, big, 0, 60, { size: 230, weight: 900, color: C.yellow, align: 'center', alpha: a });
      ctx.restore();
      text(ctx, label, W / 2, 680, { size: 60, weight: 700, align: 'center', alpha: a * ease((t - 0.3) / 0.4), maxW: 1500 });
      if (note) text(ctx, note, W / 2, 790, { size: 36, weight: 400, color: C.grey, align: 'center', alpha: a * ease((t - 0.7) / 0.4), maxW: 1400 });
    },
    // A part's opening: its number and name, over a dark band.
    part: ({ n, title, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur, 0.3), x = 160 + 60 * (1 - ease(t / 0.5));
      text(ctx, String(n).padStart(2, '0'), x, 470, { size: 170, weight: 900, color: C.yellow, alpha: a });
      text(ctx, title, x + 4, 600, { size: 90, weight: 800, alpha: a, maxW: 1600 });
    },
    // The playtest bugs: "3 · A squeal in the fog".
    bug: ({ n, title, sub, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur, 0.25), s = 1 + 0.25 * (1 - ease(t / 0.2));
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
      text(ctx, `BUG ${n}`, W / 2, 430, { size: 54, weight: 800, color: C.red, align: 'center', alpha: a });
      text(ctx, title, W / 2, 570, { size: 100, weight: 900, align: 'center', alpha: a, maxW: 1700 });
      if (sub) text(ctx, sub, W / 2, 680, { size: 48, weight: 700, color: C.green, align: 'center', alpha: a * ease((t - 0.8) / 0.4), maxW: 1600 });
      ctx.restore();
    },
    // Horizontal bars: [label, value, shown value, colour].
    bars: ({ title, sub, rows, note, max, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur);
      text(ctx, title, 140, 170, { size: 64, weight: 800, alpha: a });
      if (sub) text(ctx, sub, 140, 230, { size: 34, weight: 400, color: C.grey, alpha: a });
      const top = 300, rowH = Math.min(86, 640 / rows.length), M = max || Math.max(...rows.map((r) => r[1]));
      rows.forEach(([label, v, shown, col], i) => {
        const y = top + i * rowH, k = ease((t - 0.3 - i * 0.08) / 0.6);
        text(ctx, label, 140, y + rowH * 0.62, { size: 38, weight: 600, color: C.white, alpha: a });
        reset(ctx);
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(720, y + 10, 960, rowH - 24);
        ctx.fillStyle = col || C.yellow;
        ctx.fillRect(720, y + 10, 960 * (v / M) * k, rowH - 24);
        text(ctx, shown, 720 + 960 * (v / M) * k + 20, y + rowH * 0.62, { size: 38, weight: 800, color: col || C.yellow, alpha: a * k });
      });
      if (note) text(ctx, note, 140, 1000, { size: 30, weight: 400, color: C.grey, alpha: a, maxW: 1640 });
    },
    // A small table: columns and rows, a colour per row.
    table: ({ title, sub, cols, rows, widths, note, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur);
      text(ctx, title, 140, 170, { size: 64, weight: 800, alpha: a });
      if (sub) text(ctx, sub, 140, 232, { size: 32, weight: 400, color: C.grey, alpha: a, maxW: 1640 });
      let x = 140;
      const xs = widths.map((w) => { const v = x; x += w; return v; });
      cols.forEach((c, i) => text(ctx, c, xs[i], 330, { size: 30, weight: 700, color: C.dim, alpha: a }));
      rows.forEach((r, j) => {
        const k = ease((t - 0.3 - j * 0.12) / 0.5), y = 410 + j * 92;
        reset(ctx); ctx.globalAlpha = a * k; ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(120, y - 58, 1680, 80);
        r.cells.forEach((c, i) => text(ctx, c, xs[i], y, { size: 40, weight: i === 0 ? 800 : 600, color: i === r.hot ? r.color : C.white, alpha: a * k, maxW: widths[i] - 20 }));
      });
      if (note) text(ctx, note, 140, 1010, { size: 30, weight: 400, color: C.grey, alpha: a, maxW: 1640 });
    },
    bullets: ({ title, items, over }) => (ctx, t, dur) => {
      cardBg(ctx, t, over);
      const a = fade(t, dur);
      text(ctx, title, 160, 260, { size: 76, weight: 900, color: C.yellow, alpha: a });
      items.forEach((s, i) => {
        const k = ease((t - 0.5 - i * 1.4) / 0.5);
        text(ctx, '›', 160, 430 + i * 150, { size: 64, weight: 900, color: C.yellow, alpha: a * k });
        text(ctx, s, 230, 430 + i * 150, { size: 58, weight: 700, alpha: a * k, maxW: 1500 });
      });
    },
    // Where you add something: what goes here, and the line you say over it.
    filler: ({ what, how }) => (ctx, t, dur) => {
      reset(ctx);
      ctx.fillStyle = '#17060f';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = C.magenta;
      ctx.lineWidth = 14;
      ctx.setLineDash([46, 26]);
      ctx.lineDashOffset = -t * 40;
      ctx.strokeRect(40, 40, W - 80, H - 80);
      ctx.setLineDash([]);
      text(ctx, 'PLACEHOLDER: ADD THIS', 120, 190, { size: 40, weight: 800, color: C.magenta });
      text(ctx, what, 120, 330, { size: 70, weight: 800, maxW: 1680 });
      if (how) text(ctx, how, 120, 640, { size: 38, weight: 400, color: '#f1b9d6', maxW: 1680 });
      const s = (v) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
      text(ctx, `${s(t)} / ${s(dur)}`, W - 120, H - 100, { size: 34, weight: 700, color: C.magenta, align: 'right' });
    },
  };
  EDIT.card = card;

  // Counters slamming in over a frozen battle (the cold open and By the numbers).
  function counters(items, { every = 0.55, top = 250, size = 96 } = {}) {
    return (ctx, t) => {
      darken(ctx, Math.min(0.72, t * 1.5));
      items.forEach(([big, small], i) => {
        const k = t - 0.3 - i * every;
        if (k < 0) return;
        const s = 1 + 0.6 * (1 - ease(k / 0.18)), y = top + i * (size * 1.32);
        ctx.save(); ctx.translate(W / 2, y); ctx.scale(s, s);
        setFont(ctx, size, 900);
        const bw = ctx.measureText(big).width; setFont(ctx, size * 0.5, 600);
        const sw = ctx.measureText(small).width, x0 = -(bw + 28 + sw) / 2;
        text(ctx, big, x0, 0, { size, weight: 900, color: C.yellow, alpha: ease(k / 0.12) });
        text(ctx, small, x0 + bw + 28, 0, { size: size * 0.5, weight: 600, color: C.white, alpha: ease(k / 0.12) });
        ctx.restore();
      });
    };
  }

  // A camera on the action (2 Dec 2026: the whole-map view made the tanks too small to follow on
  // a phone). It frames one team's living tanks and the enemies near them, and eases there like
  // the game's own camera. `teamOf(g)`: which team. Use with follow: null, overview: false.
  // The team's main group only (stragglers more than `core` px from its middle are left out),
  // and only the enemies close to it, so the frame stays tight (the first version, framing
  // everyone, sat at its widest most of the time).
  function actionCam(teamOf, { pad = 200, zMin = 0.88, zMax = 1.25, reach = 550, core = 650, rate = 2.4 } = {}) {
    let cam = null;
    return (info) => {
      const g = info.g, k = teamOf(g), all = g.tanks.filter((t) => t.alive && t.team === k);
      if (!all.length) return;
      const mx = all.reduce((a, t) => a + t.x, 0) / all.length, my = all.reduce((a, t) => a + t.y, 0) / all.length;
      const close = all.filter((t) => Math.hypot(t.x - mx, t.y - my) < core), mine = close.length ? close : all;
      const near = g.tanks.filter((t) => t.alive && t.team !== k && mine.some((m) => Math.hypot(m.x - t.x, m.y - t.y) < reach));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of mine.concat(near)) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); }
      const z = Math.min(zMax, Math.max(zMin, Math.min(W / (x1 - x0 + 2 * pad), H / (y1 - y0 + 2 * pad))));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (!cam) cam = { x: cx, y: cy, z };
      const e = 1 - Math.exp(-rate / FPS);
      cam.x += (cx - cam.x) * e; cam.y += (cy - cam.y) * e; cam.z += (z - cam.z) * e;
      info.rd.cam.x = cam.x; info.rd.cam.y = cam.y; info.rd.cam.zoom = cam.z;
    };
  }
  const teamAt = (level) => (g) => Math.max(0, g.difficulty.indexOf(level));

  // The cold open's scoreboard: "my team" (the side losing to `level`), a light per tank going out.
  function myTeamBar(level) {
    return (ctx, t, info) => {
      const g = info.g, mine = 1 - teamAt(level)(g), team = g.tanks.filter((k) => k.team === mine), left = team.filter((k) => k.alive).length;
      const a = ease(t / 0.4);
      reset(ctx); ctx.globalAlpha = a; ctx.fillStyle = C.panel; ctx.fillRect(60, 56, 520, 128);
      text(ctx, 'MY TEAM', 92, 108, { size: 36, weight: 900, color: C.blue, alpha: a });
      text(ctx, `${left} of ${team.length} left`, 548, 108, { size: 30, weight: 700, color: left ? C.white : C.red, align: 'right', alpha: a });
      team.forEach((k, i) => {
        const x = 92 + i * 92, y = 128;
        reset(ctx); ctx.globalAlpha = a;
        ctx.fillStyle = k.alive ? C.blue : 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, 72, 34);
        if (!k.alive) { ctx.strokeStyle = C.red; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(x + 18, y + 4); ctx.lineTo(x + 54, y + 30); ctx.moveTo(x + 54, y + 4); ctx.lineTo(x + 18, y + 30); ctx.stroke(); }
      });
      reset(ctx); ctx.globalAlpha = a; ctx.fillStyle = C.panel; ctx.fillRect(W - 580, 56, 520, 128);
      text(ctx, "THE AI'S BOTS", W - 92, 108, { size: 36, weight: 900, color: C.red, align: 'right', alpha: a });
      text(ctx, `level: ${SS.DIFFICULTY[level].label}`, W - 92, 160, { size: 30, weight: 700, color: C.yellow, align: 'right', alpha: a });
    };
  }

  // ---- The game's music, under each part ---------------------------------------------------------
  const tracks = {};
  async function track(name) {
    if (!tracks[name]) {
      const ab = await (await fetch(`assets/music/${name}.mp3`)).arrayBuffer();
      tracks[name] = await new OfflineAudioContext(2, 1, SR).decodeAudioData(ab);
    }
    return tracks[name];
  }
  // m: { name, gain, offset (s into the track), in, out (fade lengths) }; `ducks`: [start, end, k]
  // stretches (part seconds) where the music drops to k of its level (for a sound to show).
  async function addMusic(oc, m, dur, ducks = []) {
    if (!m) return;
    const buf = await track(m.name), src = oc.createBufferSource(), g = oc.createGain();
    src.buffer = buf;
    src.loop = true;
    const fi = m.in != null ? m.in : 1.2, fo = m.out != null ? m.out : 1.6, v = m.gain;
    g.gain.setValueAtTime(0, 0);
    g.gain.linearRampToValueAtTime(v, Math.min(fi, dur / 2));
    for (const [a, b, k] of ducks) {
      if (b <= a || a >= dur) continue;
      g.gain.setValueAtTime(v, Math.max(0, a - 0.4));
      g.gain.linearRampToValueAtTime(v * k, a);
      g.gain.setValueAtTime(v * k, Math.max(a, b - 0.01));
      g.gain.linearRampToValueAtTime(v, Math.min(dur, b + 0.5));
    }
    g.gain.setValueAtTime(v, Math.max(0, dur - fo));
    g.gain.linearRampToValueAtTime(0, dur);
    src.connect(g).connect(oc.destination);
    src.start(0, (m.offset || 0) % buf.duration);
  }

  // ---- Finding moments in a battle ---------------------------------------------------------------
  const scans = new Map();
  async function scanOf(src) {
    const key = typeof src === 'string' ? src : JSON.stringify(src.opts);
    if (!scans.has(key)) { const rep = await REC.load(src); const sc = new SS.highlights.Scan(rep); sc.run(); scans.set(key, { rep, sc }); }
    return scans.get(key);
  }
  // Every kill in a battle: { t (battle clock), killer, victim, killerModel, victimModel }.
  async function kills(src) {
    const { rep } = await scanOf(src);
    const g = SS.replay.makeGame(rep, { recordEvents: true }), out = [];
    while (!g.result && g.tick < 60 * 60 * 20) {
      g.step();
      for (const e of g.events) if (e.type === 'kill') out.push({ t: g.time, killer: e.killer && e.killer.name, victim: e.victim.name, killerModel: e.killer && e.killer.def.name, victimModel: e.victim.def.name, killerTeam: e.killer && e.killer.team, victimTeam: e.victim.team });
      g.events.length = 0;
    }
    return { list: out, game: g };
  }
  EDIT.kills = kills;

  // ---- The voice-over lines' length --------------------------------------------------------------
  const voDur = (s) => (s ? s.split(/\s+/).length / 2.5 + 0.6 : 0);

  // ---- Rendering ----------------------------------------------------------------------------------
  // A part: { name, music, master, items }. An item is a card ({ draw, dur }), a placeholder
  // ({ filler: what, how, dur }) or battle footage ({ game: shot spec, captions: [[at, title,
  // sub, dur]], hold: { dur, draw }, sound: { engineStyle } }). Any item may have `vo`: the line
  // you say over it (the item lasts at least as long as the line).
  async function renderPart(part, clip, S) {
    const ctx = rd.canvas.getContext('2d');
    const partStart = S.frames;
    REC.logStart();
    const local = () => (S.frames - partStart) / FPS;
    for (const it of part.items) {
      const start = S.frames;
      const need = voDur(it.vo) + (it.vo ? 0.6 : 0);
      if (it.game) {
        const spec = { ...it.game, noMoments: true };
        const speed = spec.speed || 1;
        if (need && typeof spec.from === 'number' && typeof spec.to === 'number' && (spec.to - spec.from) / speed < need) spec.to = spec.from + need * speed;
        if (it.sound && it.sound.engineStyle) REC.logPush(local(), 'setEngineStyle', [it.sound.engineStyle]);
        const caps = it.captions || [];
        const extra = spec.overlay;
        spec.overlay = (c, info) => {
          if (extra) extra(c, info);
          for (const [at, title, sub, d = 4] of caps) {
            if (info.t >= at && info.t < at + d) caption(c, typeof title === 'function' ? title(info) : title, sub, fade(info.t - at, d, 0.3));
          }
          if (it.over) { reset(c); it.over(c, info.t, info); }
        };
        if (spec.tail == null) spec.tail = 0.6;
        const replay = await REC.load(spec.src);
        const out = await REC.drawBattle(S.dry ? null : clip, replay, spec, local());
        S.frames += out.frames;
        if (it.hold && S.dry) S.frames += Math.round(it.hold.dur * FPS);
        else if (it.hold) {
          rd.frozen = true;
          const n = Math.round(it.hold.dur * FPS);
          for (let f = 0; f < n; f++) {
            REC.setAudioTime(local());
            rd.render(0, D.input, null);
            reset(ctx);
            it.hold.draw(ctx, f / FPS, it.hold.dur);
            await clip.frame(rd.canvas);
            S.frames++;
            if ((f & 31) === 0) await breathe();
          }
          rd.frozen = false;
        }
        if (it.after) it.after();
        if (it.sound && it.sound.engineStyle) REC.logPush(local(), 'setEngineStyle', ['soft']);
        // The battle's own beds stop with it.
        const t = local();
        REC.logPush(t, 'setEngine', ['me', null]);
        REC.logPush(t, 'setEngine', ['near', null]);
        REC.logPush(t, 'setAmbience', [null]);
        REC.logPush(t, 'setWeather', [null]);
      } else {
        const draw = it.filler ? card.filler({ what: it.filler, how: it.how }) : it.draw;
        const dur = Math.max(it.dur || 3, need);
        const n = Math.round(dur * FPS);
        if (S.dry) S.frames += n;
        else for (let f = 0; f < n; f++) {
          reset(ctx);
          draw(ctx, f / FPS, dur);
          await clip.frame(rd.canvas);
          S.frames++;
          if ((f & 31) === 0) await breathe();
        }
      }
      const a = start / FPS, b = S.frames / FPS;
      S.timeline.push({ part: part.name, kind: it.game ? 'game' : it.filler ? 'PLACEHOLDER' : 'card', start: a, end: b, what: it.filler || it.label || (it.game ? it.game.name || '' : ''), how: it.how || '', vo: it.vo || '' });
      if (it.vo) S.vo.push({ start: a + 0.3, end: Math.min(b - 0.1, a + 0.3 + voDur(it.vo) + 0.4), text: it.vo });
      if (it.filler) S.guide.push({ start: a, end: b, text: `ADD: ${it.filler}` });
      log(`edit: ${part.name} / ${it.filler ? 'placeholder' : it.game ? it.game.name || 'battle' : it.label || 'card'} ${(b - a).toFixed(1)} s (at ${fmt(a)})`);
    }
    // The part's sound: the battle's logged sounds and its music, exactly its length.
    const frames = S.frames - partStart, entries = REC.logTake();
    if (S.dry) return;
    const buf = await REC.mix(entries, frames / FPS, { frames: frames * SPF, master: part.master != null ? part.master : 0.8, extra: (oc) => addMusic(oc, part.music, frames / FPS, part.ducks || []) });
    await S.encodeAudio(buf, partStart * SPF);
  }

  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const srtTime = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3.6e6), m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  const srt = (list) => list.map((x, i) => `${i + 1}\n${srtTime(x.start)} --> ${srtTime(x.end)}\n${x.text}\n`).join('\n');

  // The whole script, to read from while recording the voice-over: each part with its time,
  // what's on screen [in brackets] and the line to say. Placeholders say ADD.
  function scriptMd(S) {
    const out = ['# Sidescrape YouTube cut: the script', '', `${fmt(S.frames / FPS)} long. Read the lines; what's on screen is in [brackets]. ADD marks a placeholder: something you record and drop in. The same lines, timed, are in youtube-cut-voiceover.srt.`, ''];
    let part = null;
    for (const x of S.timeline) {
      if (x.part !== part) { part = x.part; out.push(`## ${part} (${fmt(x.start)})`, ''); }
      const what = x.kind === 'PLACEHOLDER' ? `ADD: ${x.what}${x.how ? ` (${x.how})` : ''}` : x.kind === 'game' ? x.what : `card: ${x.what}`;
      out.push(`**${fmt(x.start)}** [${what}]${x.vo ? `  \n${x.vo}` : ''}`, '');
    }
    return out.join('\n');
  }

  // What to paste into YouTube: titles to choose from, the description with chapters (one per
  // part, from the cut's own times), tags, a comment to pin, and what to check first.
  const CHAPTER = { 'Cold open': 'Intro', Title: null, 'Playtest pain': 'Playtest pain: seven bugs', Outro: 'Can you beat it?' };
  function descriptionMd(S) {
    const chapters = [];
    for (const x of S.timeline) {
      if (chapters.length && chapters[chapters.length - 1].part === x.part) continue;
      const label = x.part in CHAPTER ? CHAPTER[x.part] : x.part;
      if (label === null) { chapters.push({ part: x.part, skip: true }); continue; }
      chapters.push({ part: x.part, start: x.start, label });
    }
    const list = chapters.filter((c) => !c.skip).map((c) => `${fmt(c.start)} ${c.label}`);
    return ['# YouTube upload: title, description, chapters', '',
      '## Title (pick one)', '',
      "- I Told an AI to Make Bots I Can't Beat. It Did.",
      "- I Didn't Write a Single Line of Code. Here's My Tank Game.",
      '- 6 Days, 71 Messages, 1 Tank Game (and Bots I Can\'t Beat)', '',
      '## Thumbnail', '',
      'thumbnail-1.png ("1%") or thumbnail-2.png ("AI built this"), with your face in the clear space on the right (a surprised or annoyed look reads best). Make them with EDIT.thumbnails().', '',
      '## Description', '',
      "I asked an AI to build me a 2D tank game inspired by World of Tanks Blitz, and to make bots I couldn't beat. Six days and 71 messages later: 16 tanks, 5 maps, 5 bot levels, a boss raid, a battle royale and a lot of bugs. I didn't write the code: I described things, tested things and complained about things.",
      '',
      "With a bot in my seat, my team beats the Impossible bots 1% of the time. Could you do better?",
      '',
      PLAY_LINK ? 'Play it: [your link here]' : "(Not online yet. Tell me in the comments if you'd play it.)",
      '',
      'Chapters:', ...list, '',
      'Made with: the AI was Claude (Anthropic). Art: Kenney (kenney.nl, CC0). Music: made by me with Suno. Sound effects: made with ElevenLabs.', '',
      '## Tags', '',
      'tank game, AI made this game, vibe coding, made with AI, World of Tanks Blitz, indie game, game dev, bots, Claude', '',
      '## Comment to pin', '',
      'Should I nerf the Pyre? And what should the AI build next?', '',
      '## Before you publish', '',
      '- "0 lines written by me" (the cold open): only you know if it is true.',
      '- Your Suno and ElevenLabs plans: check they cover a monetised video.',
      '- YouTube asks about altered or synthetic content: that covers realistic footage of people and places. Game footage made with AI help is not that, so the answer is usually no.',
      "- Upload youtube-cut-voiceover.srt as subtitles once it matches what you actually said.",
      ''].join('\n');
  }

  // Two thumbnail backgrounds, 1280 x 720: a close frame of a big moment, the words on the left
  // and clear space on the right for your face. Writes thumbnail-1.png and thumbnail-2.png.
  EDIT.thumbnails = async function () {
    const make = async (file, src, spec, words) => {
      const replay = await REC.load(src);
      await REC.drawBattle(null, replay, { ...spec, noMoments: true, tail: 0 });
      const c = new OffscreenCanvas(1280, 720), x = c.getContext('2d');
      x.drawImage(rd.canvas, 0, 0, W, H, 0, 0, 1280, 720);
      const g = x.createLinearGradient(0, 0, 820, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.78)'); g.addColorStop(0.75, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
      x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.lineJoin = 'round';
      for (const [s, size, color, y] of words) {
        x.font = `900 ${size}px ${FONT}`;
        x.lineWidth = Math.max(6, size / 9); x.strokeStyle = '#000'; x.strokeText(s, 52, y);
        x.fillStyle = color; x.fillText(s, 52, y);
      }
      const blob = await c.convertToBlob({ type: 'image/png' });
      await post(`/save/text?name=${file}`, blob);
      log(`thumbnail: ${file}`);
    };
    // Nox's Bulwark at its second kill (1:11), close up.
    await make('thumbnail-1.png', B + 'ace-3-nox-seed300016.json', { follow: 'Nox', zoom: 1.7, from: 70.6, to: 71.45 },
      [['1%', 300, C.yellow, 330], ['MY ODDS', 92, C.white, 450], ['vs AI BOTS', 92, C.red, 560]]);
    // The Impossible team closing in, close up.
    await make('thumbnail-2.png', B + 'wipe-3-impossible-seed301895.json', { follow: null, overview: false, zoom: 1, from: 28, to: 30, onFrame: actionCam(teamAt('impossible'), { zMin: 1.1, zMax: 1.5, pad: 120 }) },
      [['AI BUILT', 150, C.yellow, 250], ['THIS GAME', 150, C.white, 400], ['0 lines by me', 70, C.green, 520]]);
  };

  // `dry`: work out every piece's timing (the battles are played, not drawn into a file) and
  // write only the subtitles and timeline, for a cut already rendered from the same plan.
  EDIT.render = async function (name = 'youtube-cut', only = null, { dry = false } = {}) {
    const t0 = performance.now();
    const parts = (await EDIT.plan()).filter((p) => !only || only.includes(p.name));
    const clip = dry ? null : new REC.Clip(name, { sound: true });
    const chunks = [];
    let aerr = null;
    const aenc = dry ? null : new AudioEncoder({ output: (c, m) => chunks.push([c, m]), error: (e) => { aerr = e; } });
    if (aenc) aenc.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
    const S = { dry, frames: 0, timeline: [], vo: [], guide: [], async encodeAudio(buf, at) {
      const L = buf.getChannelData(0), R = buf.getChannelData(1), N = buf.length, step = 4800;
      for (let i = 0; i < N; i += step) {
        if (aerr) throw aerr;
        const n = Math.min(step, N - i), data = new Float32Array(n * 2);
        for (let k = 0; k < n; k++) { data[k] = Math.tanh(L[i + k] * 1.1) / 1.1; data[n + k] = Math.tanh(R[i + k] * 1.1) / 1.1; }   // a soft ceiling, so nothing clips
        const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(((at + i) / SR) * 1e6), data });
        aenc.encode(ad);
        ad.close();
        if (aenc.encodeQueueSize > 16) await new Promise((r) => aenc.addEventListener('dequeue', r, { once: true }));
      }
    } };
    for (const p of parts) {
      log(`edit: part ${p.name}`);
      await renderPart(p, clip, S);
    }
    if (!dry) {
      await aenc.flush();
      aenc.close();
      if (aerr) throw aerr;
      await clip.finish(null, chunks);
    }
    const guide = [...S.guide, ...S.vo.map((v) => ({ ...v, text: `SAY: ${v.text}` }))].sort((a, b) => a.start - b.start);
    await post(`/save/text?name=${name}-voiceover.srt`, srt(S.vo));
    await post(`/save/text?name=${name}-guide.srt`, srt(guide));
    const md = ['# Sidescrape YouTube cut: timeline', '', `${fmt(S.frames / FPS)} long, rendered ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.`, '', '| Time | Part | What | Add / say |', '| --- | --- | --- | --- |',
      ...S.timeline.map((x) => `| ${fmt(x.start)}–${fmt(x.end)} | ${x.part} | ${x.kind === 'PLACEHOLDER' ? '**PLACEHOLDER**: ' + x.what : x.kind === 'game' ? 'Footage: ' + x.what : 'Card: ' + x.what} | ${[x.how, x.vo ? 'Say: “' + x.vo + '”' : ''].filter(Boolean).join(' ').replace(/\|/g, '/')} |`)];
    await post(`/save/text?name=${name}-timeline.md`, md.join('\n') + '\n');
    await post(`/save/text?name=${name}-script.md`, scriptMd(S));
    await post(`/save/text?name=${name}-description.md`, descriptionMd(S));
    log(dry ? `edit: timings written for ${name}, ${fmt(S.frames / FPS)} long` : `edit: finished ${name}.mp4, ${fmt(S.frames / FPS)} long, in ${Math.round((performance.now() - t0) / 1000)} s`);
    return { seconds: S.frames / FPS, placeholders: S.timeline.filter((x) => x.kind === 'PLACEHOLDER').length };
  };

  // ---- The plan --------------------------------------------------------------------------------
  // Built when the cut is rendered: some captions use numbers read from the battles themselves.
  // Reworked on 2 Dec 2026 after a review (youtube-cut-review.md): the camera on the action in
  // the cold open and the wipe, the 1% stakes up front, every card over moving gameplay, the
  // pitch's rules over a battle instead of a placeholder, bugs 4 and 6 over gameplay, the balance
  // pass as done, and an outro that only promises a link once there is one (PLAY_LINK).
  EDIT.plan = async function () {
    const shot = (name, over = {}) => ({ ...SH.all().find((s) => s.name === name), ...over, name });
    const music = { iron: 'iron_weather', dusk: 'workshop_at_dusk', night: 'the_yield_comes_at_night' };
    const T = SS.data.tankById;

    // Numbers from the battles, so the captions are right.
    const pyres = await kills(M + 'sidescrape-replay-2026-11-22-01-56-bulwark2pyrespawninandbeatmyteam.json');
    const pg = pyres.game, me = pg.player;
    const pyreTanks = pg.tanks.filter((t) => t.team !== me.team && t.def.id === 'pyre');
    const pyreDmg = pyreTanks.reduce((a, t) => a + t.stats.dmg, 0);
    const pk = pyres.list, killsBy = (n) => pk.filter((k) => k.killer === n), killOf = (n) => pk.find((k) => k.victim === n);
    const lark = pyreTanks.find((t) => t.name === 'Lark') || pyreTanks[0];
    const larkKills = killsBy(lark.name), pyreDeaths = pyreTanks.map((t) => killOf(t.name)).filter(Boolean).sort((a, b) => a.t - b.t);
    const myDeath = killOf(me.name), endT = pg.result ? pg.result.time : myDeath ? myDeath.t : 144;
    const rusk = await kills(M + 'sidescrape-replay-2026-11-22-04-22-vespidtwovespidsquicklykillnoobeasyplayerinopen.json');
    const ruskT = rusk.game.tanks.find((t) => t.name === 'Rusk'), ruskDeath = rusk.list.find((k) => k.victim === 'Rusk');
    const mm = (s) => fmt(s);

    // Shots to kill a Warden (a tier I medium), from today's numbers.
    const target = T.warden;
    const tier1 = SS.data.TANKS.filter((t) => t.tier === 1);
    const shotsRows = tier1.map((t) => [`${t.name} (${({ light: 'light', medium: 'medium', heavy: 'heavy', td: 'tank destroyer' })[t.cls]})`, Math.ceil(target.hp / t.dmg), `${Math.ceil(target.hp / t.dmg)} shots`, t.cls === 'light' ? C.blue : t.cls === 'medium' ? C.green : t.cls === 'heavy' ? C.yellow : C.red]);

    const sim = (opts) => ({ kind: 'sim', format: 1, app: 'sidescrape', rev: 1, opts, inputs: '', orders: [], check: null });
    const MAYHEM = sim({ seed: 5102, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], rules: 'mayhem', tier: 2 });
    const LOWGRAV = sim({ seed: 5109, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], rules: 'lowgrav', jumpTime: 2 });
    const FOG = sim({ seed: 5106, mode: 'team', teamSize: 5, composition: 'balanced', teamDifficulty: ['hard', 'hard'], weather: 'fog', timeOfDay: 'night', mapId: 'otterbrook' });

    const Z = 1.3;
    // A card over a battle (dimmed), so the picture never stops: the battles take turns, each a
    // different stretch, and the card lasts as long as its line.
    const BG = [['comeback-1-vane', 15], ['comeback-2-rusk', 20], ['ace-3-nox', 20], ['ace-2-vane', 10], ['comeback-1-vane', 60], ['comeback-2-rusk', 60],
      ['ace-3-nox', 60], ['comeback-1-vane', 100], ['comeback-2-rusk', 110], ['ace-3-nox', 100], ['comeback-1-vane', 140], ['comeback-2-rusk', 150], ['ace-2-vane', 60]];
    let bgi = 0;
    const onGame = (draw, dur, extra = {}) => {
      const [name, from] = BG[bgi++ % BG.length];
      const d = Math.max(dur, extra.vo ? voDur(extra.vo) + 0.6 : 0);
      return { game: shot(name, { from, to: from + d, zoom: 1.15 }), over: (ctx, t) => draw(ctx, t, d), ...extra };
    };

    // The cold open: the counters, then the stakes.
    const coldCounters = counters([['6', 'days'], ['71', 'messages from me'], ['6,234', 'AI actions'], ['35,000', 'lines of code'], ['0', 'written by me']], { top: 300, size: 92 });
    // The pitch's rules, over a battle, as the line says them.
    const rulesOver = (ctx, t) => {
      darken(ctx, 0.55 * ease(t / 0.5));
      text(ctx, 'THE RULES', 160, 300, { size: 44, weight: 900, color: C.yellow, alpha: ease(t / 0.5) });
      text(ctx, 'Me: describe, test, complain', 160, 420, { size: 72, weight: 800, alpha: ease((t - 0.8) / 0.4) });
      text(ctx, 'The AI: writes the code, runs the tests, fixes what I break', 160, 560, { size: 72, weight: 800, maxW: 1600, alpha: ease((t - 5) / 0.4) });
      text(ctx, '(a lot)', 160, 790, { size: 52, weight: 700, color: C.grey, alpha: ease((t - 10.4) / 0.4) });
    };

    return [
      // ---- Cold open ----
      { name: 'Cold open', music: { name: music.iron, gain: 0.6, in: 0.3 }, items: [
        { game: shot('wipe-3-impossible', { speed: 4, tail: 0.2, overview: false, follow: null, onFrame: actionCam(teamAt('impossible')) }), label: 'Impossible wipes an Easy team in 1:09, at 4x, the camera on the action',
          over: myTeamBar('impossible'),
          vo: "That's my team. Getting deleted. By bots. Bots that an AI built for me, because I asked it to make bots I couldn't beat. And to be fair, it listened.",
          hold: { dur: 6.5, draw: coldCounters } },
        onGame(card.stat({ big: '1%', label: "my team's odds against them", note: 'with a bot in my seat, over 400 battles', over: 0.78 }), 3, { label: 'Stat: the stakes', vo: 'My team wins one game in a hundred.' }),
      ] },
      { name: 'Title', music: { name: music.iron, gain: 0.5, offset: 30, in: 0.2 }, items: [
        { game: shot('ace-1-thorne', { overview: true, follow: null, zoom: 1, from: 40, to: 46 }), label: 'Title over a battle',
          vo: "I didn't write a single line of this game. I just talked to it. Sometimes in full sentences.",
          over: (ctx, t) => { darken(ctx, 0.55); text(ctx, 'SIDESCRAPE', W / 2, 520, { size: 170, weight: 900, align: 'center', alpha: ease(t / 0.6) }); text(ctx, 'a 2D tank game, built by talking to an AI', W / 2, 620, { size: 48, weight: 500, color: C.grey, align: 'center', alpha: ease((t - 0.4) / 0.6) }); } },
      ] },
      // ---- The pitch ----
      { name: 'The pitch', music: { name: music.dusk, gain: 0.22 }, items: [
        onGame(card.part({ n: 1, title: 'The pitch', over: true }), 2, { label: 'Part card' }),
        { filler: 'You at your desk (face cam), then the chat window with your first prompt', how: 'Blur personal details in the chat. The first message starts "think about the mobile WoT Blitz app...".',
          vo: "I play a lot of World of Tanks Blitz. So I asked an AI what's good about it, what's broken, and then the obvious question: could you make a better one? In 2D. From scratch. While I watch." },
        { game: shot('comeback-1-vane', { from: 30, to: 44, zoom: 1.15 }), label: 'The rules, over a battle', over: rulesOver,
          vo: 'The rules: I describe things, test things and complain about things. The AI writes the code, runs the tests, and fixes whatever I break. Which, as it turns out, is a lot.' },
      ] },
      // ---- Day one ----
      { name: 'Day one', music: { name: music.dusk, gain: 0.2, offset: 40 }, items: [
        onGame(card.part({ n: 2, title: 'Day one', over: true }), 2, { label: 'Part card' }),
        { filler: 'The concept doc scrolling, then a zoom on "Build prototype"', how: 'Screen-record the "2D Tank Battler: Concept and Market Brief" doc scrolling (about 8 s), then the two-word prompt.',
          vo: "First it wrote a whole concept brief: what Blitz players love, what they moan about. Then it gave me a button that said 'Build prototype'. So I pressed it. Half an hour later..." },
        { game: shot('ace-2-vane', { from: 30, to: 50, zoom: Z, setup: () => SS.art.set('classic') }), after: () => SS.art.set('kenney'), label: 'A battle in the Classic style',
          captions: [[0.5, "Today's game in its original style", 'everything drawn in code', 5]],
          vo: "...a playable tank game. Armour that bounces shells if you angle it. Fog of war. Bots. Bots that, for some reason, loved hiding behind dead tanks and rocking back and forth like they'd forgotten why they came into the room." },
        { filler: 'A bot rocking behind a wreck (a clip from the first night, if you have one)', how: "That bug is fixed, so today's game can't show it. No clip? Cut this line.", vo: "We've all been that bot." },
      ] },
      // ---- Making the bots smart ----
      { name: 'Making the bots smart', music: { name: music.iron, gain: 0.2, offset: 60 }, items: [
        onGame(card.part({ n: 3, title: 'Making the bots smart', over: true }), 2, { label: 'Part card' }),
        { filler: 'The garage: the Difficulty presets and levels', how: 'Screen-record the garage, opening Difficulty.', vo: 'So we made levels: Easy, Normal, Hard, Insane.' },
        onGame(card.stat({ big: '5 in 200', label: 'games Insane lost to Easy', note: 'the bot version of losing to your little brother', over: 0.78 }), 3, { label: 'Stat card',
          vo: 'Insane lost to Easy 5 times in 200 games, which is the bot version of losing to your little brother. So I asked why.' }),
        { game: shot('upset-3-easy', { from: 45, to: 82, zoom: Z }), label: 'Easy beats Insane without losing a tank',
          captions: [[0.5, 'Easy beats Insane', 'without losing a tank: one of 2,000 bot battles', 5]],
          vo: "It went back through all five games and found the same thing every time: Insane got so busy being clever it forgot to defend its own base. That's when I asked for replays, so I could watch the disasters myself." },
        { game: shot('comeback-2-rusk', { from: 90, to: 190, speed: 4, zoom: 1.15 }), label: 'The replay player at 4x: a Normal bot beats four Insane ones',
          captions: [[0.4, 'Replays: any battle, at any speed', '4x here: Rusk, a Normal bot, alone against four Insane ones', 6]],
          vo: 'Then I asked for a fifth level, Impossible, trained by playing battle after battle against the others and keeping whatever won. I went to bed. It trained all night.' },
        { filler: 'Your PC asleep: a photo or clip of the dark screen', vo: 'Except my PC also went to bed. Six hours of training, paused, because Windows decided it was sleepy. Relatable, honestly.' },
        { game: shot('ace-1-thorne', { from: 40, to: 56, zoom: Z }), label: "Impossible: Thorne's Pyre", captions: [[0.4, 'Impossible', "Thorne's Pyre: five kills, and it survives", 5]],
          vo: "Impossible doesn't cheat. It sees what its team sees. It just plays better." },
      ] },
      // ---- Feature avalanche ----
      { name: 'Feature avalanche', music: { name: music.iron, gain: 0.5, offset: 90 }, master: 0.8, items: [
        onGame(card.part({ n: 4, title: 'Feature avalanche', over: true }), 1.6, { label: 'Part card', vo: 'After that I lost all self-control.' }),
        { game: { name: 'mayhem', src: MAYHEM, follow: 'Tamsin', zoom: Z, from: 141, to: 147 }, label: 'Mayhem', captions: [[0, 'Mayhem', 'special abilities', 6]], vo: 'Special abilities.' },
        { game: { name: 'low gravity', src: LOWGRAV, follow: 'Ashby', zoom: 1.1, from: 190, to: 196 }, label: 'Low gravity', captions: [[0, 'Low gravity', 'tanks can jump', 6]], vo: 'Low gravity, so tanks can jump.' },
        { game: shot('storm-hurricane', { from: 17, to: 24 }), label: 'Hurricane', captions: [[0, 'Weather', 'hurricanes that wander across the map', 7]], vo: 'Weather, with hurricanes that wander across the map and chew up anything in their way.' },
        { game: shot('night-battle', { from: 140, to: 146 }), label: 'Night', captions: [[0, 'Night battles', 'your gun has a headlight', 6]], vo: 'Night battles where your gun has a headlight.' },
        { game: shot('harvest-reaper', { from: 720, to: 727, afterDeath: undefined }), label: 'Harvest Night: the Reaper', captions: [[0, 'Harvest Night', 'survive the night; the boss is called the Reaper', 7]], vo: 'A survival mode with a boss called the Reaper.' },
        { game: shot('ace-1-thorne', { from: 44, to: 49, zoom: Z }), label: 'Otterbrook Fords', captions: [[0, 'New maps', 'Otterbrook Fords, Vellmarch, Thistledown Farm', 5]], vo: 'New maps.' },
        { game: shot('mode-boss-raid', { from: 30, to: 36 }), label: 'Boss Raid', captions: [[0, 'Boss Raid', 'five tanks against the Brontide', 6]], vo: 'A boss raid,' },
        { game: shot('mode-battle-royale', { from: 20, to: 26 }), label: 'Battle Royale', captions: [[0, 'Battle Royale', 'eight tanks, crates, one winner', 6]], vo: 'a battle royale,' },
        { game: shot('mode-last-stand-2x', { from: 50, to: 66 }), label: 'Last Stand', captions: [[0, 'Last Stand', 'wave after wave, each one harder', 8]], vo: 'a last stand.' },
        { game: shot('art-styles'), label: 'Three art styles', vo: 'Three art styles.' },
        { filler: 'The Daily Challenge screen', how: 'Screen-record the garage: the Daily button, then its screen (3 s).', dur: 3, vo: 'A daily challenge.' },
        { game: shot('engine-sounds', { from: 20, to: 25, onFrame: undefined, overlay: undefined }), label: 'AI sound effects', sound: { engineStyle: 'recorded' }, captions: [[0, 'Sound', 'AI sound effects and music', 5]], vo: "I'd type a sentence and come back to a feature." },
      ] },
      // ---- Best moments (the highlight button) ----
      { name: 'Best moments', music: { name: music.iron, gain: 0.45, offset: 150 }, master: 0.8, items: [
        onGame(card.title({ kicker: 'then', title: '2,000 battles', sub: 'the AI played them all and picked the best moments', over: 0.72 }), 3, { label: 'Title card',
          vo: 'Then I had it play two thousand bot battles and pick out the best moments. There is a button for it now.' }),
        { game: shot('ace-3-nox', { from: 101, to: 116 }), label: 'Ace: Nox', captions: [[0.3, 'Ace', 'Nox, a Bulwark, destroys five tanks', 6]], vo: 'Aces,' },
        { game: shot('comeback-3-pike', { from: 96, to: 113 }), label: 'Comeback: Pike', captions: [[0.3, 'Comeback', 'Pike, alone against three, gets two in 11 seconds', 6]], vo: 'comebacks,' },
        { game: shot('wipe-2-insane', { from: 30, to: 68, speed: 2, overview: false, follow: null, onFrame: actionCam(teamAt('insane'), { zMin: 1.0 }) }), label: 'Wipe: Insane against Hard, the camera on the action', captions: [[0.3, 'Flawless wipe', 'Insane destroys five Hard tanks in 1:07', 6]], vo: 'flawless wipes,' },
        { game: shot('poor-1-sable', { from: 12, to: 26 }), label: 'Poor play: Sable', captions: [[0.3, 'And this', 'an Impossible Vespid, gone at 0:22 without firing a shot', 7]], vo: 'and the best bots in the game, driving straight into the open.' },
      ] },
      // ---- Playtest pain ----
      { name: 'Playtest pain', music: { name: music.dusk, gain: 0.2, offset: 80 }, items: [
        onGame(card.part({ n: 5, title: 'Playtest pain', over: true }), 2, { label: 'Part card', vo: 'Then I actually played it. And this is the bit where the AI earned its keep.' }),
        onGame(card.bug({ n: 1, title: 'The headlights pointed backwards', over: true }), 1.6, { label: 'Bug card' }),
        { filler: 'Your screenshot: the backwards headlight', vo: 'One: the headlights pointed backwards. The light was on the hull, the hull was facing away, and the gun was aiming at me.' },
        { game: shot('night-battle', { from: 62, to: 68 }), label: 'Night: the light follows the gun', captions: [[0.3, 'Fixed', 'the light follows the gun', 5]], vo: 'Now the light follows the gun.' },
        onGame(card.bug({ n: 2, title: 'The engine sounded "too brutal"', over: true }), 1.6, { label: 'Bug card' }),
        { game: shot('engine-sounds', { from: -1, to: 5, onFrame: undefined, overlay: undefined }), label: 'Engine: Classic', sound: { engineStyle: 'classic' }, captions: [[0, 'Classic', 'the old engine', 6]],
          vo: "Two: I said the engine sounded 'too brutal'. It gave me five engine sounds to choose from." },
        { game: shot('engine-sounds', { from: 5, to: 11, onFrame: undefined, overlay: undefined }), label: 'Engine: Soft hum', sound: { engineStyle: 'soft' }, captions: [[0, 'Soft hum', 'the one I kept', 6]], vo: "I'm keeping Soft hum. My ears thank me." },
        onGame(card.bug({ n: 3, title: 'A squeal in the fog', over: true }), 1.6, { label: 'Bug card' }),
        { game: { name: 'fog at night', src: FOG, follow: 'Pike', zoom: Z, from: 168, to: 176 }, label: 'Fog at night', captions: [[0.3, 'Fog at night', 'now without the crickets', 6]],
          vo: 'Three: a high-pitched squeal in fog. We hunted it down. It was crickets. 4,300 hertz of digital crickets, chirping all night.' },
        onGame(card.bug({ n: 4, title: 'Teammates shoving each other', sub: 'Fixed: they queue now', over: 0.55 }), 1.6, { label: 'Bug 4, over a battle', how: 'Optional: your own clip of the shoving, picture-in-picture.',
          vo: "Four: my own teammates shoving each other like it's the January sales. Fixed: they now queue politely, like proper British tanks." }),
        onGame(card.bug({ n: 5, title: 'Friendly fire', over: true }), 1.6, { label: 'Bug card' }),
        { filler: 'Your Harrier replay: Impossible shooting its own heavy tank', how: "The old replay won't play on today's code: use a screen recording or a screenshot you took then.",
          vo: 'Five, my favourite. The Impossible bots, the clever ones, shot their own heavy tank. Three times. One of those shells did 900 damage. Friendly fire is still fire.' },
        onGame(card.bug({ n: 6, title: 'Defending, apparently', sub: 'Fixed: defenders go home', over: 0.55 }), 1.6, { label: 'Bug 6, over a battle', how: 'Optional: your screenshot, picture-in-picture.',
          vo: "Six: in another game, four Impossible tanks were told to defend their base, and instead spent a full minute duelling a tank they couldn't hurt while two of mine quietly captured it. Defending, apparently, means 'near-ish'." }),
        onGame(card.bug({ n: 7, title: 'Following a ghost', over: true }), 1.6, { label: 'Bug card' }),
        { filler: "Your Sentinel replay: your team following its dead commander", how: 'A screen recording or screenshot from then.',
          vo: "Seven. I told my team 'Follow me'. Then I died. They followed my ghost for three minutes and the battle ended in a draw. Now when you die, your orders die with you." },
      ] },
      // ---- Your two clips ----
      { name: 'Bad luck', music: { name: music.dusk, gain: 0.16, offset: 120 }, items: [
        { game: shot('extra-two-pyres', { from: larkKills[0] ? larkKills[0].t - 6 : 46, to: (larkKills[1] ? larkKills[1].t : 62) + 3 }), label: 'Two Pyres: Lark burns your teammates',
          captions: [[0.3, 'Bad luck', `the enemy brings a Leviathan and two Pyres`, 5], ...larkKills.slice(0, 2).map((k, i) => [k.t - (larkKills[0].t - 6), `${k.victim} burned`, `${k.victimModel}, ${mm(k.t)}`, 3])],
          vo: 'Sometimes the game just hates you. Three against three, and the enemy turns up with a Leviathan and two Pyres. Two flamethrowers. Both my teammates, gone in about a minute. To be fair, I had put them on Easy.' },
        { game: shot('extra-two-pyres', { follow: 'player', next: undefined, from: pyreDeaths[0] ? pyreDeaths[0].t - 5 : 80, to: pyreDeaths[0] ? pyreDeaths[0].t + 2 : 88 }), label: 'Your Bulwark gets the first Pyre',
          captions: pyreDeaths[0] ? [[4, `Pyre ${pyreDeaths[0].victim} destroyed`, mm(pyreDeaths[0].t), 3]] : [], vo: 'I got both of them.' },
        { game: shot('extra-two-pyres', { follow: 'player', next: undefined, from: pyreDeaths[1] ? pyreDeaths[1].t - 4 : 123, to: endT + 0.5 }), label: 'The second Pyre, then the Leviathan',
          captions: [[0, `${pyreDeaths[1] ? 'Pyre ' + pyreDeaths[1].victim + ' destroyed' : 'The second Pyre'}`, pyreDeaths[1] ? mm(pyreDeaths[1].t) : '', 3]],
          hold: { dur: 4, draw: (ctx, t) => { darken(ctx, Math.min(0.7, t * 2)); text(ctx, `DEFEAT at ${mm(endT)}`, W / 2, 470, { size: 110, weight: 900, color: C.red, align: 'center', alpha: ease(t / 0.4) }); text(ctx, `The two Pyres did ${pyreDmg.toLocaleString('en-GB')} damage and burned two of my three tanks`, W / 2, 580, { size: 42, weight: 600, align: 'center', alpha: ease((t - 0.4) / 0.4), maxW: 1500 }); } },
          vo: 'Then the Leviathan finished me off. Are Pyres overpowered? Maybe. Two of them on one team definitely is. Tell me in the comments if I should nerf them.' },
        onGame(card.title({ kicker: 'every team has one', title: 'Meet Rusk', sub: 'a Harrier, on Easy', over: 0.72 }), 2.2, { label: 'Title card', vo: 'Every team has one. Meet Rusk.' }),
        { game: shot('extra-every-team-has-one', { to: ruskDeath ? ruskDeath.t + 6 : 24, afterTail: 4.5 }), label: 'Rusk drives into the open',
          captions: ruskDeath ? [[ruskDeath.t + 3 + 0.4, 'Rusk, Harrier', `${ruskT.stats.dmg} damage, ${ruskT.stats.shots} shots, destroyed at ${mm(ruskDeath.t)}`, 4]] : [],
          vo: `Rusk lasted ${ruskDeath ? Math.round(ruskDeath.t) : 18} seconds. In fairness, Rusk is a bot on Easy. In less fairness, I've played with people exactly like Rusk.` },
      ] },
      // ---- Real numbers ----
      { name: 'Real numbers', music: { name: music.dusk, gain: 0.2, offset: 10 }, items: [
        onGame(card.part({ n: 6, title: 'Real numbers', over: true }), 2, { label: 'Part card' }),
        { draw: card.bars({ title: `Shots to kill a ${target.name}`, sub: `a tier I medium, ${target.hp.toLocaleString('en-GB')} hit points: about as many as in WoT Blitz`, rows: shotsRows, note: 'Every tank rebuilt from typical Blitz hit points, damage and reloads (20 Nov 2026).' }), dur: 6, label: 'Chart: shots to kill',
          vo: "Then I asked for proper balance: the same number of shots to kill as Blitz. It looked up real Blitz tanks and rebuilt every tank's health, damage and reload." },
        { game: shot('edge-before-void'), label: 'The map edge, before', vo: 'It even fixed the edge of the world. The map used to just stop.' },
        { game: shot('edge-after-outskirts'), label: 'The map edge, after', vo: 'Now there are fields and roads out there.' },
        { filler: 'Aim help, before and after (two screenshots)', how: 'Optional: the aim line turning red when a building or teammate is in the way.', dur: 4 },
        // The balance pass of 25 Nov 2026 (README, "Balance pass"): edges in 8,000 bot battles, before and after.
        { draw: card.table({ title: "Who's too strong? Fixed.", sub: "each tank's team wins against what its bot level predicts, in points (8,000 bot battles a round, 25 Nov 2026)", cols: ['Tank', 'Class', 'Before', 'After', 'What changed'], widths: [260, 220, 200, 200, 800],
          rows: [{ cells: ['Bulwark', 'II heavy', '+7.7', '+1.6', 'thinner armour, slower reload'], hot: 3, color: C.green }, { cells: ['Vespid', 'II light', '−3.0', '−0.4', 'a harder-hitting machine gun'], hot: 3, color: C.green },
            { cells: ['Kestrel', 'I light', '−2.4', '−0.8', 'a better gun'], hot: 3, color: C.green }, { cells: ['Bastion', 'I heavy', '+2.0', '+1.0', 'less health'], hot: 3, color: C.green }, { cells: ['Harrier', 'II light', '−1.7', '−2.0', 'tougher, quicker to reload'], hot: 3, color: C.yellow }],
          note: 'Before: from −3.0 to +7.7 points. After: every tank within about two points of fair.' }), dur: 8, label: 'Table: the balance pass',
          vo: 'And it keeps checking. Two thousand bot battles found the Bulwark far too strong and the Vespid far too weak. So it fixed them: three rounds of eight thousand battles each, until every tank was within two points of fair.' },
        onGame(card.stat({ big: '21 s', label: 'one of its bots, stuck behind a wreck', note: 'caught by its own tests, and fixed', over: 0.78 }), 3, { label: 'Stat: the bot bug its tests caught',
          vo: 'On the way, its own tests caught one of its bots sitting behind a wreck for 21 seconds, picking the same spot over and over. It fixed that too.' }),
      ] },
      // ---- By the numbers ----
      { name: 'By the numbers', music: { name: music.iron, gain: 0.26, offset: 200 }, items: [
        onGame(card.part({ n: 7, title: 'By the numbers', over: true }), 2, { label: 'Part card' }),
        { game: shot('wipe-1-insane', { from: 10, to: 18 }), label: 'Numbers over a battle', hold: { dur: 7, draw: counters([['6', 'days'], ['71', 'messages from me'], ['6,234', 'AI actions'], ['1,761', 'automated checks, all passing'], ['16', 'tanks'], ['5', 'maps']], { top: 230, size: 84, every: 0.7 }) },
          vo: 'All in: six days. 71 messages from me, some of them two words long. 6,234 actions by the AI. 1,761 automated checks, all passing.' },
        { filler: 'The test run finishing', how: 'Run "npm test" in the sidescrape folder and screen-record the last lines ("1761/1761 checks passed"). It takes about 15 minutes; record just the end.', dur: 4 },
        onGame(card.bullets({ title: 'What I learned', items: ['Say what to keep, not just what to change.', 'Save a replay when something looks wrong.', "Don't let your PC go to sleep."], over: 0.8 }), 6, { label: 'Bullets',
          vo: "What I learned: say what to keep, not just what to change. Save a replay when something looks wrong. And don't let your PC go to sleep." }),
      ] },
      // ---- Outro ----
      { name: 'Outro', music: { name: music.iron, gain: 0.5, offset: 20 }, items: [
        { filler: 'The garage with the Impossible preset selected', how: 'Screen-record the garage: Difficulty, Presets, Impossible.', vo: 'With a bot in my seat, my team wins this matchup 1% of the time.' },
        { game: shot('wipe-3-impossible', { from: 20, to: 40, overview: false, follow: null, onFrame: actionCam(teamAt('impossible')) }), label: 'The challenge',
          over: (ctx, t) => {
            darken(ctx, 0.45 * ease(t / 0.6));
            text(ctx, 'Can you beat Impossible?', W / 2, 210, { size: 96, weight: 900, color: C.yellow, align: 'center', alpha: ease(t / 0.6) });
            text(ctx, "my team's odds: 1%", W / 2, 300, { size: 54, weight: 800, align: 'center', alpha: ease((t - 0.6) / 0.5) });
            if (PLAY_LINK) text(ctx, 'play it: link in the description', W / 2, 370, { size: 40, weight: 600, color: C.grey, align: 'center', alpha: ease((t - 1.2) / 0.6) });
          },
          vo: PLAY_LINK ? "So here's the challenge: can you beat it? Link in the description. And tell me in the comments what I should make it build next."
            : "So here's the challenge: could you beat it? Tell me in the comments if you want to play it, and what I should make it build next." },
        { game: shot('mode-last-stand-2x', { from: 120, to: 160 }), label: 'End screen', over: (ctx, t) => { darken(ctx, 0.5); text(ctx, 'SIDESCRAPE', 160, 220, { size: 90, weight: 900 }); text(ctx, 'thanks for watching', 164, 290, { size: 40, weight: 500, color: C.grey });
          reset(ctx); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; ctx.setLineDash([18, 12]); ctx.strokeRect(1000, 380, 760, 428); ctx.strokeRect(160, 470, 300, 300); ctx.setLineDash([]); text(ctx, 'end screen: next video', 1380, 610, { size: 34, weight: 600, color: C.grey, align: 'center' }); text(ctx, 'subscribe', 310, 630, { size: 34, weight: 600, color: C.grey, align: 'center' }); } },
      ] },
    ];
  };
})();
