// Footage recorder (tools/footage/README.md). On /record (tools/footage/server.js) it draws
// replays frame by frame through the game's own renderer, at 1920 x 1080 and 60 fps, and
// saves them as MP4 (H.264 video, AAC sound) in media/footage/.
//
// Frame by frame: each video frame is exactly one battle step (1/60 s) at 1x, drawn and
// encoded before the next, so nothing is dropped however busy the computer is, and the page
// can be hidden. Sound: while a clip is drawn, every call the renderer makes to the sound
// code (shots, hits, engines, ambience, weather) is logged with its time instead of played;
// afterwards the same calls are replayed into an offline audio context, so the clip's sound
// is the game's own, in sync to the frame, and nothing plays through the speakers.
//
// REC.shoot(spec) records one clip; REC.run(list) records a list (tools/footage/shots.js).
(function () {
  'use strict';
  const SS = globalThis.SS, R = SS.replay, HL = SS.highlights;
  const D = SS.debug, rd = D.renderer, A = SS.audio;
  const FPS = 60, W = 1920, H = 1080, SR = 48000;
  const DT = SS.sim.DT, CD = SS.sim.COUNTDOWN;
  const REC = (globalThis.REC = { status: 'idle', done: [], failed: [], last: '' });
  // The renderer draws into an off-screen canvas: taking a frame from the page's own canvas
  // waits for the screen's next refresh (about 17 ms a frame); this takes about 1.5 ms.
  const off = new OffscreenCanvas(W, H);
  rd.canvas = off;
  rd.ctx = off.getContext('2d');
  rd.resize();

  const post = (url, body) => fetch(url, { method: 'POST', body });
  const log = (s) => { REC.last = s; post('/log', s).catch(() => {}); };
  const tickOf = (sec) => Math.max(0, Math.round((sec + CD) / DT));   // battle clock (s) -> step
  const clockOf = (tick) => tick * DT - CD;
  const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
  // A yield that hidden pages don't slow down (timers there run once a second at most).
  const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  REC.mmss = mmss;

  // ---- Sound: logged while drawing, mixed offline afterwards ---------------------------
  const AUDIO = ['play', 'setEngine', 'setAmbience', 'setWeather', 'setEngineStyle'];
  const real = Object.fromEntries(AUDIO.map((f) => [f, A[f]]));
  let alog = null, aT = 0;
  function logging() {
    // A stand-in context, so the renderer's sound code runs and calls us.
    A.ctx = { state: 'running', currentTime: 0, standIn: true };
    A.muted = false;
    for (const f of AUDIO) A[f] = (...args) => { if (alog) alog.push([aT, f, JSON.parse(JSON.stringify(args))]); };
    A.setIntensity = () => {};
    A.setMusic = () => {};
  }
  logging();

  // The clip's sound: the logged calls replayed into an offline context with the game's own
  // sound graph (SS.audio.build). `extra(oc)` can add more (the edit's music).
  async function mix(entries, seconds, { engineStyle = 'soft', extra = null, master = null, frames = null } = {}) {
    const oc = new OfflineAudioContext(2, frames != null ? frames : Math.max(1, Math.ceil(seconds * SR)), SR);
    let vt = 0;
    const px = new Proxy(oc, {
      get(t, p) {
        if (p === 'currentTime') return vt;
        if (p === 'state') return 'running';
        const v = Reflect.get(t, p);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    for (const f of AUDIO) A[f] = real[f];
    A.muted = false;
    // The sound code tidies up faded nodes on a timer; offline those timers would fire at
    // some point mid-render and cut sounds short, so they're skipped (faded nodes stay silent).
    const timer = globalThis.setTimeout;
    globalThis.setTimeout = () => 0;
    try {
      await A.build(px, { scheduler: false });
      if (master != null) A.master.gain.value = master;   // the edit: game sound a little louder against the music
      A.setEngineStyle(engineStyle);
      for (const [t, f, args] of entries || []) {
        vt = t;
        try { A[f](...args); } catch (e) { console.warn('sound', f, e); }
      }
      vt = 0;
      if (extra) await extra(oc);
      return await oc.startRendering();
    } finally {
      globalThis.setTimeout = timer;
      logging();
    }
  }
  REC.mix = mix;
  // For the edit (tools/footage/edit.js): one log across several pieces of battle and cards.
  REC.logStart = () => { alog = []; };
  REC.logPush = (t, f, args) => { if (alog) alog.push([t, f, args]); };
  REC.logTake = () => { const a = alog || []; alog = null; return a; };
  REC.setAudioTime = (t) => { aT = t; };

  async function encodeAudio(muxer, buf) {
    let err = null;
    const enc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { err = e; } });
    enc.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
    const L = buf.getChannelData(0), Rc = buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0), N = buf.length, step = 4800;
    for (let i = 0; i < N; i += step) {
      if (err) throw err;
      const n = Math.min(step, N - i), data = new Float32Array(n * 2);
      data.set(L.subarray(i, i + n), 0);
      data.set(Rc.subarray(i, i + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SR) * 1e6), data });
      enc.encode(ad);
      ad.close();
      if (enc.encodeQueueSize > 16) await new Promise((r) => enc.addEventListener('dequeue', r, { once: true }));
    }
    await enc.flush();
    enc.close();
    if (err) throw err;
  }

  // ---- An MP4 being written: video frames in, saved through the local server --------------
  class Clip {
    constructor(name, { sound = true } = {}) {
      this.name = name;
      this.file = name + '.mp4';
      this.q = Promise.resolve();
      this.err = null;
      this.frames = 0;
      this.muxer = new Mp4Muxer.Muxer({
        target: new Mp4Muxer.StreamTarget({ onData: (d, pos) => this.send(d, pos), chunked: true, chunkSize: 16 * 2 ** 20 }),
        video: { codec: 'avc', width: W, height: H, frameRate: FPS },
        audio: sound ? { codec: 'aac', numberOfChannels: 2, sampleRate: SR } : undefined,
        fastStart: false,
      });
      this.enc = new VideoEncoder({ output: (c, m) => this.muxer.addVideoChunk(c, m), error: (e) => { this.err = e; } });
      this.enc.configure({ codec: 'avc1.640032', width: W, height: H, bitrate: 12e6, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } });
    }
    send(d, pos) {
      const copy = d.slice();
      this.q = this.q.then(async () => {
        const r = await post(`/save/write?name=${encodeURIComponent(this.file)}&pos=${pos}`, copy);
        if (!r.ok) throw new Error(`saving ${this.file} failed: ${await r.text()}`);
      });
    }
    async frame(src) {
      if (this.err) throw this.err;
      // (Taking the bitmap clears the canvas; every frame is drawn in full.)
      const bm = src.transferToImageBitmap ? src.transferToImageBitmap() : await createImageBitmap(src);
      const vf = new VideoFrame(bm, { timestamp: Math.round((this.frames * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      bm.close();
      this.enc.encode(vf, { keyFrame: this.frames % (FPS * 2) === 0 });
      vf.close();
      this.frames++;
      if (this.enc.encodeQueueSize > 6) await new Promise((r) => this.enc.addEventListener('dequeue', r, { once: true }));
    }
    async finish(audioBuf, audioChunks) {
      await this.enc.flush();
      this.enc.close();
      if (this.err) throw this.err;
      if (audioBuf) await encodeAudio(this.muxer, audioBuf);
      if (audioChunks) for (const [c, m] of audioChunks) this.muxer.addAudioChunk(c, m);   // already encoded (the edit)
      this.muxer.finalize();
      await this.q;
      const r = await post(`/save/done?name=${encodeURIComponent(this.file)}`, '');
      if (!r.ok) throw new Error(`finishing ${this.file} failed`);
    }
  }
  REC.Clip = Clip;

  // ---- Battles ---------------------------------------------------------------------------
  let expected = null;   // tools/highlights.json: how each highlight battle ended when it was found
  async function expectFor(replay) {
    if (replay.kind === 'player') return replay.result ? { winner: replay.result.winner, reason: replay.result.reason, time: replay.result.time } : null;
    if (!expected) expected = await (await fetch('tools/highlights.json')).json();
    const o = replay.opts, b = expected.battles.find((x) => x.seed === o.seed && JSON.stringify(x.opts.teamDifficulty) === JSON.stringify(o.teamDifficulty));
    return b ? { winner: b.winner, reason: b.reason, time: b.time } : null;
  }

  // The renderer set up as the replay player sets it (src/watch.js), on a battle.
  function stage(g, { fog = 'off' } = {}) {
    rd.watch = null;
    rd.resize();
    const base = rd.cam.zoom;          // the game's own zoom at 1920 x 1080
    const view = { follow: null, fog, labels: false };
    rd.watch = view;
    rd.ordersOpen = false;
    rd.timeScale = 1;
    rd.speedLabel = '';
    rd.frozen = false;
    rd.quiet = false;
    rd.groundFor = null;   // the map's layers made afresh for every clip (a before-and-after shot changes them)
    rd.setGame(g);
    return { view, base };
  }

  function placeCamera(g, cam, view, base) {
    const m = g.map;
    if (cam.overview || !view.follow) {
      view.follow = null;
      rd.cam.x = cam.x != null ? cam.x : m.W / 2;
      rd.cam.y = cam.y != null ? cam.y : m.H / 2;
      rd.cam.zoom = cam.overview ? U_clamp(Math.min(W / m.W, H / m.H) * 0.95 * (cam.zoom || 1), 0.2, 1.4) : base * (cam.zoom || 1);
    } else {
      rd.cam.x = view.follow.x;
      rd.cam.y = view.follow.y;
      rd.cam.zoom = base * (cam.zoom || 1);
    }
  }
  const U_clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // The nearest living tank to `t` (its own team first), to follow once `t` is destroyed.
  function nextFollow(g, t) {
    const alive = g.tanks.filter((k) => k.alive && k !== t);
    const pool = alive.filter((k) => k.team === t.team).length ? alive.filter((k) => k.team === t.team) : alive;
    let best = null, bd = Infinity;
    for (const k of pool) { const d = Math.hypot(k.x - t.x, k.y - t.y); if (d < bd) { bd = d; best = k; } }
    return best;
  }

  // Load a replay: a path under sidescrape/ (a .json file) or a replay object.
  async function load(src) {
    if (typeof src !== 'string') return src;
    const r = await fetch(src);
    if (!r.ok) throw new Error(`no replay at ${src}`);
    return r.json();
  }
  REC.load = load;

  // Draws part of a battle into `clip` (or just steps it, with clip null). The spec:
  //   follow: a tank's name (or 'winner': the winning team's last tank standing), overview: true
  //   zoom (x the game's own), fog ('off', 'team0', 'team1', 'follow'), from / to (battle clock,
  //   s; to: 'end' plays to the result), tail (s after the result), speed (battle steps a frame),
  //   afterDeath: 'next' (follow the nearest teammate, default) or 'stop' (end the clip
  //   `afterTail` s after the followed tank is destroyed), overlay(ctx, info), onFrame(info)
  // Returns what happened: frames, the result, drift, highlight moments by clip time.
  async function drawBattle(clip, replay, s, t0 = 0) {
    const g = R.makeGame(replay, { recordEvents: true });
    if (s.setup) await s.setup(g);   // e.g. a bot in your seat (Last Stand ends a run you leave, so no takeover order)
    const { view, base } = stage(g, s);
    let follow = null;
    if (s.follow === 'player') {
      follow = g.player;
    } else if (s.follow === 'raidboss') {
      follow = g.vmode && g.vmode.boss;
    } else if (s.follow === 'winner') {
      const scan = new R.Scan(replay); scan.run();
      const w = scan.game.result && scan.game.result.winner;
      const last = scan.game.tanks.filter((k) => k.team === w && k.alive);
      follow = last.length ? g.tanks[last[0].id] : null;
    } else if (s.follow === 'boss') {
      follow = null;   // Harvest Night's boss, once it's up (below); until then a tank of your team
    } else if (s.follow) {
      follow = g.tanks.find((k) => k.name === s.follow) || null;
      if (!follow) throw new Error(`no tank called ${s.follow} in ${s.name}`);
    }
    view.follow = follow;
    // Up to the start, without drawing.
    rd.quiet = true;
    const start = s.from != null ? tickOf(s.from) : 0;
    while (g.tick < start && !g.result) { g.step(); rd.consume(g.events); g.events.length = 0; }
    if (view.follow && !view.follow.alive && s.afterDeath !== 'stop') view.follow = nextFollow(g, view.follow);
    const bossNow = () => g.tanks.find((k) => k.alive && k.yu && k.yu.role && k.yu.role.boss);
    if (s.follow === 'boss') view.follow = bossNow() || g.tanks.find((k) => k.alive && !k.yu) || null;
    placeCamera(g, s, view, base);
    const speed = s.speed || 1, tail = s.tail != null ? s.tail : 3;
    const endTick = s.to === 'end' || s.to == null ? Infinity : tickOf(s.to);
    let frames = 0, resultFrame = -1, deathFrame = -1, followed = view.follow;
    const ctx = rd.canvas.getContext('2d');
    for (;;) {
      if (!g.result && g.tick < endTick) for (let i = 0; i < speed && !g.result && g.tick < endTick; i++) g.step();
      if (g.result && resultFrame < 0) { resultFrame = frames; g.playback.checkEnd(g); }
      if (s.follow === 'boss') {
        const b = bossNow();
        if (b && view.follow !== b) { view.follow = b; followed = b; }
        else if (!b && followed && !followed.yu && !followed.alive) view.follow = followed = g.tanks.find((k) => k.alive && !k.yu) || followed;
      }
      if (followed && !followed.alive && deathFrame < 0 && !(s.follow === 'boss' && !followed.yu)) deathFrame = frames;
      if (deathFrame >= 0 && s.afterDeath !== 'stop' && frames - deathFrame === Math.round(FPS * 2.5) && view.follow === followed) {
        const named = s.next === 'player' ? g.player : s.next ? g.tanks.find((k) => k.name === s.next) : null;
        view.follow = named && named.alive ? named : nextFollow(g, followed);
        followed = view.follow;
        deathFrame = -1;
      }
      rd.quiet = speed > 2 || !clip;
      rd.frozen = !!g.result && frames - resultFrame > FPS * 1.5;
      rd.consume(g.events);
      g.events.length = 0;
      aT = t0 + frames / FPS;
      const info = { g, frame: frames, t: frames / FPS, clock: clockOf(g.tick), follow: view.follow, rd, view };
      if (s.onFrame) s.onFrame(info);   // before drawing: camera moves and sound changes land on this frame
      rd.render(1 / FPS, D.input, null);
      if (s.overlay) { ctx.setTransform(1, 0, 0, 1, 0, 0); s.overlay(ctx, info); }
      if (clip) await clip.frame(rd.canvas);
      frames++;
      if ((frames & 31) === 0) await breathe();
      if (s.afterDeath === 'stop' && deathFrame >= 0 && frames - deathFrame >= FPS * (s.afterTail != null ? s.afterTail : 4)) break;
      if (g.result && frames - resultFrame >= FPS * tail) break;
      if (!g.result && g.tick >= endTick) break;
      if (s.maxSeconds && frames >= s.maxSeconds * FPS) break;
    }
    // Highlight moments inside the clip (from a fresh scan of the whole battle; none for a
    // battle a setup changed, since the scan would play a different one).
    const from = clockOf(start);
    let moments = [];
    if (!s.setup && !s.noMoments) {
      const sc = new HL.Scan(replay); sc.run();
      const found = HL.find(sc), fid = follow ? follow.id : null;
      moments = HL.list(found, fid, 'time').map((m) => ({ at: +((m.time - from) / speed).toFixed(2), clock: mmss(m.time), label: m.label, text: m.text }))
        .filter((m) => m.at >= 0 && m.at <= frames / FPS);
    }
    return { g, frames, seconds: frames / FPS, result: g.result ? { winner: g.result.winner, reason: g.result.reason, time: +g.result.time.toFixed(2) } : null, drift: g.playback.driftAt, checked: g.playback.checked, moments, startClock: from };
  }
  REC.drawBattle = drawBattle;

  // One clip from a replay, with its sound, and a note beside it (name.json).
  REC.shoot = async function (s) {
    const replay = await load(s.src);
    const want = s.to === 'end' || s.to == null ? await expectFor(replay) : null;
    const clip = new Clip(s.name, { sound: s.sound !== false });
    alog = [];
    const t = performance.now();
    let out;
    try {
      out = await drawBattle(clip, replay, s);
    } catch (e) { alog = null; throw e; }
    const entries = alog;
    alog = null;
    const buf = s.sound !== false ? await mix(entries, out.seconds, { engineStyle: s.engineStyle || 'soft' }) : null;
    await clip.finish(buf);
    const problems = [];
    if (out.drift >= 0) problems.push(`drifted from the recording at ${mmss(clockOf(out.drift))}`);
    if (want && out.result && (want.winner !== out.result.winner || want.reason !== out.result.reason || Math.abs(want.time - out.result.time) > 0.051)) problems.push(`ended ${JSON.stringify(out.result)}, expected ${JSON.stringify(want)}`);
    const note = { name: s.name, file: clip.file, source: typeof s.src === 'string' ? s.src : '(made in the recorder)', follow: s.follow || (s.overview ? 'overview' : null), from: s.from != null ? s.from : -CD, seconds: +out.seconds.toFixed(2), result: out.result, expected: want, drift: out.drift, checksChecked: out.checked, moments: out.moments, problems, sounds: entries.length, took: Math.round((performance.now() - t) / 1000) };
    await post(`/save/text?name=${encodeURIComponent(s.name + '.json')}`, JSON.stringify(note, null, 1));
    log(`${problems.length ? 'PROBLEM' : 'done'} ${s.name}: ${mmss(out.seconds)} of footage in ${note.took} s, ${entries.length} sounds${problems.length ? ' — ' + problems.join('; ') : ''}`);
    return note;
  };

  // Records a list, one after another; a failure is logged and the list carries on.
  REC.run = async function (list) {
    REC.status = 'running';
    for (const s of list) {
      if (REC.stop) break;
      log(`start ${s.name}`);
      try {
        const note = s.shoot ? await s.shoot(s) : await REC.shoot(s);
        (note.problems && note.problems.length ? REC.failed : REC.done).push(s.name);
      } catch (e) {
        REC.failed.push(s.name);
        log(`FAILED ${s.name}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
      }
    }
    REC.status = 'finished';
    log(`finished: ${REC.done.length} clips done, ${REC.failed.length} with problems (${REC.failed.join(', ') || 'none'})`);
  };

  // Can this browser do it? (H.264 and AAC encoding, at 1080p60.)
  REC.check = async function () {
    const v = await VideoEncoder.isConfigSupported({ codec: 'avc1.640032', width: W, height: H, bitrate: 12e6, framerate: FPS });
    const a = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
    return { video: v.supported, audio: a.supported, canvas: [rd.canvas.width, rd.canvas.height], muxer: typeof Mp4Muxer };
  };
})();
