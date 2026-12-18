// The replay player: watch any battle (one you played, or a bot battle from its
// seed) as a spectator. Play, pause, speed, a timeline you can jump around, a
// free or following camera, fog from either side or none, AI labels, and a list
// of what happened.
//
// Jumping backwards replays the battle from the start without drawing it (a
// whole battle takes well under a second), split across frames so the page
// never freezes.
(function () {
  'use strict';
  const SS = globalThis.SS;
  const U = SS.util, R = SS.replay;
  const DT = SS.sim.DT;
  const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];
  const SPEED_LABEL = { 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×', 8: '8×', 16: '16×' };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clock = (tick) => Math.max(0, tick * DT - SS.sim.COUNTDOWN);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const now = () => performance.now();

  class Watch {
    constructor({ canvas, renderer, input, save, onExit }) {
      this.canvas = canvas;
      this.renderer = renderer;
      this.input = input;
      this.save = save;
      this.onExit = onExit;
      this.active = false;
      this.phase = 'idle';
      this.view = { follow: null, fog: 'off', labels: false };
      this.speed = 1;
      this.paused = false;
      this.acc = 0;
      this.seekTo = null;
      this.keys = new Set();
      this.pointers = new Map();
      this.lastBar = 0;
      this.bindDom();
      this.bindInput();
    }

    // ---- Starting and stopping ------------------------------------------------

    start(replay, returnTo = 'garage') {
      this.active = true;
      this.returnTo = returnTo;
      this.replay = replay;
      this.title = (replay.meta && replay.meta.title) || R.describe(replay);
      this.scan = SS.highlights ? new SS.highlights.Scan(replay) : new R.Scan(replay);   // the highlights scan also keeps every kill
      this.phase = 'scan';
      this.game = null;
      this.seekTo = null;
      this.paused = false;
      this.speed = 1;
      this.acc = 0;
      this.driftShown = false;
      this.dragging = false;
      this.view.follow = null;
      this.view.fog = 'off';
      this.renderer.watch = this.view;
      this.renderer.ordersOpen = false;
      this.canvas.classList.add('watching');
      $('w-events').classList.add('hidden');
      $('w-hl').classList.add('hidden');
      this.hl = null;
      this.hlList = [];
      this.hlAt = -1;
      $('w-hl-now').textContent = '';
      $('w-title').textContent = this.title;
      $('w-status').textContent = 'Preparing the replay…';
      $('w-status').className = 'w-status';
      $('w-controls').classList.add('w-busy');
      $('watch').classList.remove('hidden');
    }

    stop() {
      this.active = false;
      this.phase = 'idle';
      this.game = null;
      this.scan = null;
      this.renderer.watch = null;
      this.renderer.quiet = false;
      this.renderer.frozen = false;
      this.canvas.classList.remove('watching');
      $('watch').classList.add('hidden');
      this.keys.clear();
      this.pointers.clear();
    }

    exit() {
      const to = this.returnTo;
      this.stop();
      this.onExit(to);
    }

    pause() {
      if (this.active) this.setPaused(true);
    }

    // The scan has played the whole battle once: now we know its length and events.
    ready() {
      const s = this.scan;
      this.ticks = s.ticks;
      this.events = s.events;
      this.game = R.makeGame(this.replay);
      this.renderer.setGame(this.game);
      this.view.follow = this.game.player || null;
      if (!this.view.follow) this.overview();
      this.phase = 'play';
      $('w-controls').classList.remove('w-busy');
      $('w-range').max = String(this.ticks);
      this.buildFollow();
      this.buildFog();
      this.buildEvents();
      this.buildMarks();
      this.hl = SS.highlights ? SS.highlights.find(this.scan) : null;
      this.buildHighlights();
      this.status();
      this.refreshBar(true);
    }

    // Verification line under the bar.
    status() {
      const r = this.replay, s = this.scan, el = $('w-status');
      const v = SS.VERSION ? SS.VERSION.sim : null;
      const parts = [];
      let cls = 'w-status';
      if (!r.check) {
        parts.push(`Played out from seed ${r.opts.seed}.`);
        if (r.sim && v && r.sim !== v) { parts.push('Made with older battle code, so it may play out differently now.'); cls += ' warn'; }
      } else if (s.driftAt >= 0) {
        parts.push(`Drifted from the recording at ${mmss(clock(s.driftAt))}: from there on it isn't the battle that was played.`);
        parts.push(r.sim && v && r.sim !== v ? 'It was recorded on older battle code.' : 'The file may have been changed, or it was recorded in a different browser.');
        cls += ' bad';
      } else {
        parts.push(`Matches the recording (${s.checked} checks).`);
        if (r.sim && v && r.sim !== v) parts.push('Recorded on older battle code, but it still plays the same.');
      }
      if (s.resultText) parts.push(s.resultText + '.');
      el.textContent = parts.join(' ');
      el.className = cls;
    }

    // ---- Per frame -------------------------------------------------------------

    frame(dt, t) {
      if (this.phase === 'scan') {
        if (this.scan.run(14)) this.ready();
        else $('w-status').textContent = `Preparing the replay… ${Math.round(this.scan.progress * 100)}%`;
        return;
      }
      if (this.phase !== 'play') return;
      const g = this.game, rd = this.renderer;
      if (this.seekTo !== null) this.runSeek();
      else if (!this.paused && !g.result) {
        this.acc += dt * this.speed;
        let steps = 0;
        while (this.acc >= DT && steps < 240 && !g.result) {
          g.step();
          this.acc -= DT;
          steps++;
        }
        if (steps >= 240) this.acc = 0;
        if (g.result) {
          g.playback.checkEnd(g);
          this.setPaused(true);
        }
      }
      rd.quiet = this.paused || this.seekTo !== null || this.speed > 2;
      rd.frozen = this.paused || this.seekTo !== null;
      rd.consume(this.game.events);
      this.game.events.length = 0;
      this.panKeys(dt);
      rd.render(dt, this.input, null);
      if (t - this.lastBar > 100) { this.lastBar = t; this.refreshBar(); }
    }

    setPaused(p) {
      this.paused = p;
      this.acc = 0;
      this.refreshBar(true);
    }

    togglePlay() {
      if (this.phase !== 'play') return;
      if (this.game.result && this.paused) { this.seek(0); this.setPaused(false); return; }
      this.setPaused(!this.paused);
    }

    setSpeed(v) {
      this.speed = v;
      this.refreshBar(true);
    }

    nudgeSpeed(dir) {
      const i = SPEEDS.indexOf(this.speed);
      this.setSpeed(SPEEDS[U.clamp(i + dir, 0, SPEEDS.length - 1)]);
    }

    // ---- Jumping around --------------------------------------------------------

    seek(tick) {
      if (this.phase !== 'play') return;
      tick = U.clamp(Math.round(tick), 0, this.ticks);
      const followId = this.view.follow ? this.view.follow.id : null;
      if (tick < this.game.tick) {
        this.game = R.makeGame(this.replay, { recordEvents: false });
        this.renderer.setGame(this.game, true);
        this.view.follow = followId !== null ? this.game.tanks[followId] : null;
      } else {
        this.game.recordEvents = false;
      }
      this.renderer.clearEffects();
      this.seekTo = tick;
      this.acc = 0;
    }

    runSeek() {
      const g = this.game, t0 = now();
      while (g.tick < this.seekTo && !g.result) {
        g.step();
        if ((g.tick & 63) === 0 && now() - t0 > 24) return;
      }
      if (g.result) g.playback.checkEnd(g);
      g.recordEvents = true;
      g.events.length = 0;
      this.seekTo = null;
      this.renderer.clearEffects();
      this.refreshBar(true);
    }

    stepFrame(dir) {
      if (this.phase !== 'play') return;
      this.setPaused(true);
      if (dir > 0) { if (!this.game.result) this.game.step(); this.game.events.length = 0; }
      else this.seek(this.game.tick - 1);
      this.refreshBar(true);
    }

    // ---- Camera ----------------------------------------------------------------

    follow(t) {
      this.view.follow = t;
      $('w-follow').value = t ? String(t.id) : '';
    }

    nextTank(dir = 1) {
      const g = this.game;
      if (!g) return;
      const alive = g.tanks.filter((t) => t.alive);
      const pool = alive.length ? alive : g.tanks;
      const i = pool.indexOf(this.view.follow);
      this.follow(pool[(i + dir + pool.length) % pool.length]);
    }

    // Free camera, zoomed out over the whole map.
    overview() {
      const rd = this.renderer, m = this.game.map;
      this.follow(null);
      rd.cam.x = m.W / 2;
      rd.cam.y = m.H / 2;
      rd.cam.zoom = U.clamp(Math.min(rd.w / m.W, rd.h / m.H) * 0.95, 0.2, 1);
    }

    panKeys(dt) {
      const k = this.keys;
      const dx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), dy = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
      if (!dx && !dy) return;
      if (this.view.follow) this.follow(null);
      const cam = this.renderer.cam, v = (900 / cam.zoom) * dt;
      cam.x += dx * v;
      cam.y += dy * v;
      this.clampCam();
    }

    clampCam() {
      const cam = this.renderer.cam, m = this.game.map;
      cam.x = U.clamp(cam.x, 0, m.W);
      cam.y = U.clamp(cam.y, 0, m.H);
    }

    zoom(f) {
      const cam = this.renderer.cam;
      cam.zoom = U.clamp(cam.zoom * f, 0.2, 2.2);
    }

    // A click (not a drag): the minimap moves the camera there; a tank gets followed.
    click(sx, sy) {
      const rd = this.renderer, g = this.game, mr = rd.miniRect;
      if (mr && sx >= mr.x && sx <= mr.x + mr.w && sy >= mr.y && sy <= mr.y + mr.h) {
        this.follow(null);
        rd.cam.x = ((sx - mr.x) / mr.w) * g.map.W;
        rd.cam.y = ((sy - mr.y) / mr.h) * g.map.H;
        return;
      }
      let best = null, bd = 34;
      for (const t of g.tanks) {
        if (!t.alive || !rd.visible(t)) continue;
        const s = rd.worldToScreen(t.x, t.y);
        const d = Math.hypot(s.x - sx, s.y - sy);
        if (d < bd) { bd = d; best = t; }
      }
      if (best) this.follow(best);
    }

    // ---- Input -----------------------------------------------------------------

    bindInput() {
      const c = this.canvas;
      const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      c.addEventListener('pointerdown', (e) => {
        if (!this.active || this.phase !== 'play') return;
        const p = pos(e);
        this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false });
        try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.renderer.cam.zoom };
        }
      });
      c.addEventListener('pointermove', (e) => {
        if (!this.active) return;
        const q = this.pointers.get(e.pointerId);
        if (!q) return;
        const p = pos(e), cam = this.renderer.cam;
        const dx = p.x - q.x, dy = p.y - q.y;
        q.x = p.x; q.y = p.y;
        if (Math.hypot(p.x - q.sx, p.y - q.sy) > 6) q.moved = true;
        if (this.pointers.size === 2 && this.pinch) {
          const [a, b] = [...this.pointers.values()];
          cam.zoom = U.clamp(this.pinch.zoom * ((Math.hypot(a.x - b.x, a.y - b.y) || 1) / this.pinch.d), 0.2, 2.2);
          return;
        }
        if (q.moved) {
          if (this.view.follow) this.follow(null);
          cam.x -= dx / cam.zoom;
          cam.y -= dy / cam.zoom;
          this.clampCam();
        }
      });
      const up = (e) => {
        const q = this.pointers.get(e.pointerId);
        if (!q) return;
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = null;
        if (!q.moved && this.active && this.phase === 'play' && e.type === 'pointerup') this.click(q.x, q.y);
      };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      c.addEventListener('wheel', (e) => {
        if (!this.active || this.phase !== 'play') return;
        e.preventDefault();
        this.zoom(Math.exp(-e.deltaY * 0.0015));
      }, { passive: false });

      window.addEventListener('keydown', (e) => {
        if (!this.active) return;
        const tag = e.target && e.target.tagName;
        if ((tag === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') || tag === 'SELECT' || tag === 'TEXTAREA') return;
        const k = e.code;
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(k)) { this.keys.add(k); e.preventDefault(); return; }
        if (e.repeat && !['ArrowLeft', 'ArrowRight', 'Comma', 'Period'].includes(k)) return;
        const g = this.game;
        let used = true;
        if (k === 'Escape') this.exit();
        else if (this.phase !== 'play') used = false;
        else if (k === 'Space' || k === 'KeyK') this.togglePlay();
        else if (k === 'ArrowLeft') this.seek(g.tick - 5 / DT);
        else if (k === 'ArrowRight') this.seek(g.tick + 5 / DT);
        else if (k === 'Comma') this.stepFrame(-1);
        else if (k === 'Period') this.stepFrame(1);
        else if (k === 'Minus' || k === 'BracketLeft') this.nudgeSpeed(-1);
        else if (k === 'Equal' || k === 'BracketRight') this.nudgeSpeed(1);
        else if (k === 'Tab' || k === 'KeyN') this.nextTank(e.shiftKey ? -1 : 1);
        else if (k === 'Digit0' || k === 'KeyM') this.overview();
        else if (k === 'KeyF') this.cycleFog();
        else if (k === 'KeyL') { this.view.labels = !this.view.labels; $('w-labels').checked = this.view.labels; }
        else if (k === 'KeyE') this.toggleEvents();
        else if (k === 'KeyH') this.nextHighlight(e.shiftKey ? -1 : 1);
        else if (k === 'Home') this.seek(0);
        else if (k === 'End') this.seek(this.ticks);
        else used = false;
        if (used) e.preventDefault();
      });
      window.addEventListener('keyup', (e) => this.keys.delete(e.code));
      window.addEventListener('blur', () => this.keys.clear());
    }

    // ---- The bar ---------------------------------------------------------------

    bindDom() {
      const on = (id, ev, fn) => $(id).addEventListener(ev, (e) => { fn(e); if (ev === 'click') e.currentTarget.blur(); });
      on('w-play', 'click', () => this.togglePlay());
      on('w-back', 'click', () => this.seek(this.game.tick - 10 / DT));
      on('w-fwd', 'click', () => this.seek(this.game.tick + 10 / DT));
      on('w-exit', 'click', () => this.exit());
      on('w-save', 'click', () => this.save(this.replay));
      on('w-events-btn', 'click', () => this.toggleEvents());
      on('w-events-close', 'click', () => this.toggleEvents(false));
      on('w-overview', 'click', () => this.overview());
      on('w-hl-next', 'click', () => this.nextHighlight(1));
      on('w-hl-btn', 'click', () => this.toggleHighlights());
      on('w-hl-close', 'click', () => this.toggleHighlights(false));
      on('w-hl-sort', 'click', () => { this.hlSort = this.hlSort === 'time' ? 'best' : 'time'; this.buildHighlights(); });
      for (const id of ['w-hl-list', 'w-hl-marks']) {
        $(id).addEventListener('click', (e) => { const el = e.target.closest('[data-hl]'); if (el) this.jumpHighlight(+el.dataset.hl); });
      }
      $('w-speed').innerHTML = SPEEDS.map((v) => `<button class="seg-btn" data-speed="${v}">${SPEED_LABEL[v]}</button>`).join('');
      for (const b of $('w-speed').querySelectorAll('button')) b.addEventListener('click', () => { this.setSpeed(+b.dataset.speed); b.blur(); });
      $('w-range').addEventListener('input', (e) => { this.dragging = true; $('w-time').textContent = `${mmss(clock(+e.target.value))} / ${mmss(clock(this.ticks))}`; });
      $('w-range').addEventListener('change', (e) => { this.dragging = false; this.seek(+e.target.value); });
      $('w-follow').addEventListener('change', (e) => {
        const id = e.target.value;
        this.view.follow = id === '' ? null : this.game.tanks[+id];
      });
      $('w-fog').addEventListener('change', (e) => { this.view.fog = e.target.value; });
      $('w-labels').addEventListener('change', (e) => { this.view.labels = e.target.checked; });
      $('w-events-list').addEventListener('click', (e) => {
        const li = e.target.closest('[data-tick]');
        if (!li) return;
        this.seek(+li.dataset.tick - 3 / DT);
        this.setPaused(false);
      });
    }

    tankLabel(t) {
      const g = this.game, side = g.mode === 'ffa' ? '' : `${this.renderer.teamName(t.team)} · `;
      return `${side}${t === g.player ? 'You' : t.name} (${t.def.name})`;
    }

    buildFollow() {
      const g = this.game;
      const order = g.tanks.slice().sort((a, b) => a.team - b.team || a.slot - b.slot);
      $('w-follow').innerHTML = '<option value="">Free camera</option>' +
        order.map((t) => `<option value="${t.id}">${esc(this.tankLabel(t))}</option>`).join('');
      $('w-follow').value = this.view.follow ? String(this.view.follow.id) : '';
    }

    buildFog() {
      const g = this.game, rd = this.renderer;
      const opts = g.mode === 'ffa'
        ? [['off', 'No fog'], ['follow', "Followed tank's view"]]
        : [['off', 'No fog'], ['team0', `${rd.teamName(0)}'s view`], ['team1', `${rd.teamName(1)}'s view`]];
      $('w-fog').innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
      $('w-fog').value = this.view.fog;
    }

    cycleFog() {
      const opts = [...$('w-fog').options].map((o) => o.value);
      this.view.fog = opts[(opts.indexOf(this.view.fog) + 1) % opts.length];
      $('w-fog').value = this.view.fog;
    }

    buildEvents() {
      const cls = (e) => (e.kind === 'kill' ? (e.team === 0 ? 'ev-blue' : e.team === 1 ? 'ev-red' : 'ev-zone') : 'ev-' + e.kind);
      $('w-events-list').innerHTML = this.events
        .map((e) => `<li class="${cls(e)}" data-tick="${e.tick}"><span>${mmss(e.time)}</span>${esc(e.text)}</li>`).join('');
    }

    buildMarks() {
      const T = Math.max(1, this.ticks);
      $('w-marks').innerHTML = this.events
        .filter((e) => e.kind === 'kill' || e.kind === 'cap' || e.kind === 'end' || e.kind === 'order')
        .map((e) => {
          const c = e.kind === 'kill' ? (e.team === 0 ? 'm-blue' : e.team === 1 ? 'm-red' : 'm-zone') : 'm-' + e.kind;
          return `<i class="${c}" style="left:${((e.tick / T) * 100).toFixed(2)}%" title="${esc(mmss(e.time) + ' ' + e.text)}"></i>`;
        }).join('');
    }

    toggleEvents(show) {
      const el = $('w-events');
      const want = show === undefined ? el.classList.contains('hidden') : show;
      el.classList.toggle('hidden', !want);
      if (want) $('w-hl').classList.add('hidden');   // one panel at a time: they share the spot
    }

    // ---- Highlights (src/highlights.js) -----------------------------------------
    // The key moments: a list (best first, or in battle order), marks under the
    // timeline, and H (the Highlight button) to jump to the next one, 3 s before it,
    // following the tank involved. The followed tank's own kills join the list.

    buildHighlights() {
      const H = SS.highlights;
      this.hlFollowId = this.view.follow ? this.view.follow.id : null;
      if (!H || !this.hl) return;
      const was = this.hlList[this.hlAt];
      this.hlSort = this.hlSort || 'best';
      this.hlList = H.list(this.hl, this.hlFollowId, this.hlSort);
      this.hlAt = was ? this.hlList.findIndex((m) => m.key === was.key) : -1;
      const T = Math.max(1, this.ticks);
      const star = (m) => '★'.repeat(m.stars);
      const tags = (m) => (m.tags.length ? ` <i>Also: ${esc(m.tags.join(', ').toLowerCase())}.</i>` : '');
      $('w-hl-list').innerHTML = this.hlList.length
        ? this.hlList.map((m, i) => `<li class="hl-s${m.stars}${i === this.hlAt ? ' on' : ''}" data-hl="${i}"><span>${mmss(m.time)}</span><b>${star(m)}</b><div><em>${esc(m.label)}</em> ${esc(m.text)}${tags(m)}</div></li>`).join('')
        : '<li class="hl-none">No highlights in this battle: nobody was destroyed.</li>';
      $('w-hl-marks').innerHTML = this.hlList
        .map((m, i) => `<b class="hl-s${m.stars}${i === this.hlAt ? ' on' : ''}" data-hl="${i}" style="left:${((m.tick / T) * 100).toFixed(2)}%" title="${esc(`${mmss(m.time)} ${m.label}: ${m.text}`)}"></b>`).join('');
      $('w-hl-sort').textContent = this.hlSort === 'time' ? 'Best first' : 'In order';
      $('w-hl-next').disabled = !this.hlList.length;
      const cur = this.hlList[this.hlAt];
      $('w-hl-now').textContent = cur ? `${this.hlAt + 1} of ${this.hlList.length}: ${cur.label} ${mmss(cur.time)}` : '';
    }

    // The next highlight in the list's order (dir -1: the one before). In battle order,
    // starting from the middle of the battle, it's the next one from here.
    nextHighlight(dir = 1) {
      if (this.phase !== 'play' || !this.hlList.length) return;
      const n = this.hlList.length;
      let i;
      if (this.hlAt >= 0) i = (this.hlAt + dir + n) % n;
      else if (this.hlSort === 'time') {
        const at = (this.seekTo !== null ? this.seekTo : this.game.tick) + Math.round(0.5 / DT);
        i = dir > 0 ? this.hlList.findIndex((m) => m.jump > at) : this.hlList.map((m) => m.jump < at - Math.round(1 / DT)).lastIndexOf(true);
        if (i < 0) i = dir > 0 ? 0 : n - 1;
      } else i = dir > 0 ? 0 : n - 1;
      this.jumpHighlight(i);
    }

    jumpHighlight(i) {
      const m = this.hlList[i];
      if (!m || this.phase !== 'play') return;
      this.hlAt = i;
      this.seek(m.jump);
      if (m.tank !== null && this.game.tanks[m.tank]) this.follow(this.game.tanks[m.tank]);
      this.setPaused(false);
      this.buildHighlights();
    }

    toggleHighlights(show) {
      const el = $('w-hl');
      const want = show === undefined ? el.classList.contains('hidden') : show;
      el.classList.toggle('hidden', !want);
      if (want) $('w-events').classList.add('hidden');
    }

    refreshBar(force = false) {
      if (this.phase !== 'play') return;
      const g = this.game;
      $('w-play').textContent = this.paused ? (g.result ? 'Replay' : 'Play') : 'Pause';
      if (!this.dragging) {
        $('w-range').value = String(this.seekTo !== null ? this.seekTo : g.tick);
        $('w-time').textContent = `${mmss(clock(g.tick))} / ${mmss(clock(this.ticks))}`;
      }
      if (force) {
        for (const b of $('w-speed').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.speed === this.speed);
      }
      // Mark destroyed tanks in the camera list.
      for (const o of $('w-follow').options) {
        if (o.value === '') continue;
        const t = g.tanks[+o.value];
        const text = this.tankLabel(t) + (t.alive ? '' : ' ✕');
        if (o.textContent !== text) o.textContent = text;
      }
      // A different tank followed: its kills join the highlights.
      if ((this.view.follow ? this.view.follow.id : null) !== this.hlFollowId) this.buildHighlights();
      if (g.playback.driftAt >= 0 && !this.driftShown) {
        this.driftShown = true;
        this.status();
      }
    }
  }

  SS.Watch = Watch;
})();
