// Sound effects, engines, ambience and music, all synthesised with Web Audio, so
// the prototype ships no audio files. The music is original: short chord
// progressions played by a small step sequencer.
//
// Nothing here touches the battle: render.js and main.js call in with what is on
// screen. The audio context is only created by unlock() (after a click or key),
// never under index.html?silent, and Sound off mutes everything, music included.
//   play(name, vol)            one-shot effect (names in the switch in A.play)
//   setEngine(slot, o)         engine voice 'me' (your tank) or 'near' (nearest other)
//   setEngineStyle(style)      'soft' | 'rumble' | 'muffled' | 'classic' | 'tracks' | 'off'
//   previewEngine()            a short rev in the current style (the settings menu)
//   setAmbience(kind, water)   'fields' | 'river' | 'town' | 'quarry' | 'night' | null
//   setWeather(o)              { rain, wind, roar } each 0..1 (rain, storm wind, hurricane roar) or null
//   setMusic(theme)            'garage' | 'battle' | 'harvest' | null
//   setBattleStyle(style)      'iron' (the recorded Iron Weather) | 'action' | 'march' | 'synth' | 'calm' | 'random' (a different one each battle)
//   previewMusic()             ten seconds of the battle style, busy as in a fight (the garage's setting)
//   setIntensity(x)            0 calm .. 1 desperate: battle music adds layers as it rises
//   setMusicLevel(level)       'normal' | 'quiet' | 'off'
(function () {
  'use strict';
  const SS = (globalThis.SS = globalThis.SS || {});

  const A = { ctx: null, master: null, noise: null, muted: false, recent: {}, musicLevel: 'normal' };
  // index.html?silent: no sound at all (automated playtests). Nothing is saved,
  // so the Sound setting is untouched.
  A.silent = typeof location !== 'undefined' && /[?&]silent(=|&|$)/.test(location.search);

  const MASTER = 0.5;
  const MUSIC_LEVEL = { off: 0, quiet: 0.14, normal: 0.3 };

  A.unlock = function () {
    if (A.silent) return;
    if (A.ctx) {
      if (A.ctx.state === 'suspended') A.ctx.resume();
      return;
    }
    const C = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!C) return;
    A.build(new C());
  };

  // The sound graph on an audio context: the live one (unlock), or an offline one when the
  // footage recorder (tools/footage/) mixes a clip's sound after drawing it. `scheduler`:
  // false leaves out the music and ambience timer, which needs a context running in real
  // time. A.ready resolves once the recorded effects are decoded.
  A.build = function (c, { scheduler = true } = {}) {
    A.ctx = c;
    // A fresh context: nothing made on an earlier one is reused.
    for (const o of [engines, amb, wxs]) for (const k of Object.keys(o)) delete o[k];
    Object.assign(amb, { kind: null, water: 0 });
    Object.assign(wxs, { made: false, last: '' });
    A.recent = {};
    A.master = c.createGain();
    A.master.gain.value = A.muted ? 0 : MASTER;
    // A gentle limiter so a pile of explosions can't clip.
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    A.master.connect(comp).connect(c.destination);
    A.sfx = c.createGain();
    A.sfx.connect(A.master);
    A.amb = c.createGain();
    A.amb.gain.value = 0.5;
    A.amb.connect(A.master);
    A.music = c.createGain();
    A.music.gain.value = MUSIC_LEVEL[A.musicLevel] || 0;
    A.music.connect(A.master);
    const len = Math.floor(c.sampleRate * 2);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    A.noise = buf;
    A.ready = loadSamples();
    if (scheduler) startScheduler();
    return A.ready;
  };

  // ---- Recorded sound effects ----------------------------------------------------
  // assets/sounds/sounds.js (made by tools/elevenlabs_sfx.mjs) holds the chosen ElevenLabs
  // takes. With it there and Settings: Sound effects on 'recorded' (the default), effects,
  // Harvest Night's cues, ambience and weather play those; anything without a take, and the
  // music, stay synthesised, as does everything under 'synth'. The takes are MP3 inside a
  // script, because a double-clicked page can't fetch files; they're decoded when the
  // audio starts. Each has its silence trimmed (start, end) and a gain that brings it to its
  // kind's loudness; every play varies pitch and level a little, so repeats differ.
  A.sfxStyle = 'recorded';
  A.samples = {};            // name -> [{ buf, start, end, gain, loop }]: two takes for busy sounds
  A.hasSamples = !!globalThis.SS_SOUNDS;
  const SAMPLE_LEVEL = 1;    // recorded effects against the synthesised ones (by ear, later)
  function loadSamples() {
    const S = globalThis.SS_SOUNDS;
    if (!S || !A.ctx || !A.ctx.decodeAudioData) return Promise.resolve();
    A.samples = {};
    const waits = [];
    for (const [key, s] of Object.entries(S)) {
      const bin = atob(s.data), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const base = key.replace(/_\d+$/, '');
      const done = (buf) => {
        (A.samples[base] || (A.samples[base] = [])).push({ buf, start: s.start, end: s.end, gain: s.gain, loop: s.loop });
        amb.force = true;   // a bed (wind, rain, river) may have just arrived
        wxs.last = '';
      };
      try {
        waits.push(new Promise((ok) => {
          const p = A.ctx.decodeAudioData(bytes.buffer, (buf) => { done(buf); ok(); }, () => ok());
          if (p && p.catch) p.catch(() => ok());
        }));
      } catch (e) { /* an old browser: that sound stays synthesised */ }
    }
    return Promise.all(waits);
  }
  const recorded = (name) => A.sfxStyle === 'recorded' && A.samples[name] && A.samples[name].length;
  // One take of `name`: false if there's none (the caller synthesises it instead).
  function playSample(name, vol, out = A.sfx, at = 0) {
    if (!recorded(name)) return false;
    const set = A.samples[name], s = set[Math.floor(Math.random() * set.length)], c = A.ctx, t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = s.buf;
    src.playbackRate.value = jitter(0.06);
    const g = c.createGain();
    g.gain.value = vol * s.gain * SAMPLE_LEVEL * jitter(0.15);
    src.connect(g).connect(out);
    src.start(t, s.start, Math.max(0.05, s.end - s.start));
    return true;
  }
  // A looping take (wind, rain, river, engines), made once and kept; its level starts at 0.
  function sampleLoop(name, out, keep) {
    if (!recorded(name)) return null;
    const s = A.samples[name][0], c = A.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = s.buf;
    src.loop = true;
    g.gain.value = 0;
    src.connect(g).connect(out);
    src.start(0, Math.random() * s.buf.duration);
    if (keep) keep(src, g);
    return { src, g, gain: s.gain };
  }
  // Settings: Sound effects ('recorded' or 'synth'). Takes effect at once.
  A.setSfxStyle = function (style) {
    A.sfxStyle = style === 'synth' ? 'synth' : 'recorded';
    amb.force = true;
    wxs.last = '';
    if (A.ctx) for (const slot of Object.keys(engines)) dropEngine(slot);
  };

  A.setMuted = function (m) {
    A.muted = m;
    if (A.master) A.master.gain.value = m ? 0 : MASTER;
  };

  A.suspend = function () {
    pauseTracks();   // (the scheduler plays the wanted track again on resume)
    if (A.ctx && A.ctx.state === 'running') A.ctx.suspend();
  };

  A.resume = function () {
    if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume();
  };

  const live = () => A.ctx && !A.muted && A.ctx.state === 'running';
  const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
  const jitter = (k) => 1 + (Math.random() - 0.5) * k;

  // ---- One-shot building blocks ------------------------------------------------

  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // Filtered noise burst: `dur` seconds, filter sweeping f0 -> f1.
  function noise(dur, type, f0, f1, peak, q = 0.8, out = A.sfx, at = 0) {
    const c = A.ctx, t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = A.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    env(g, t, peak, 0.005, dur);
    src.connect(f).connect(g).connect(out);
    // The noise loops, so a sound longer than the 2 s buffer (explosion tails, thunder)
    // plays out in full instead of stopping dead where the buffer ends.
    src.loop = true;
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  // Oscillator blip sweeping f0 -> f1.
  function tone(type, f0, f1, dur, peak, out = A.sfx, at = 0, attack = 0.004) {
    const c = A.ctx, t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    env(g, t, peak, attack, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
  }

  // Gun reports by size: a sharp crack, a body and (bigger guns) a low thump and rumble.
  const GUNS = {
    small: { crack: 3200, body: 1800, bodyDur: 0.3, thump: 120, thumpDur: 0.16, tail: 0, vol: 0.75 },
    medium: { crack: 2600, body: 1400, bodyDur: 0.45, thump: 92, thumpDur: 0.32, tail: 0.6, vol: 0.9 },
    big: { crack: 2000, body: 1000, bodyDur: 0.8, thump: 70, thumpDur: 0.55, tail: 1.2, vol: 1 },
    huge: { crack: 1600, body: 800, bodyDur: 1.2, thump: 52, thumpDur: 0.9, tail: 2, vol: 1.15 },
  };
  function gun(kind, vol) {
    const G = GUNS[kind], v = vol * G.vol, p = jitter(0.08);
    noise(0.06, 'bandpass', G.crack * p, G.crack * 0.5, 0.55 * v, 1.2);
    noise(G.bodyDur, 'lowpass', G.body * p, 90, 0.85 * v);
    tone('sine', G.thump * p, G.thump * 0.4, G.thumpDur, 0.75 * v);
    if (G.tail) noise(G.tail, 'lowpass', 320, 50, 0.3 * v, 0.7, A.sfx, 0.05);
  }

  function explosion(vol) {
    noise(1.5, 'lowpass', 1000 * jitter(0.1), 55, 1.0 * vol);
    tone('sine', 72, 24, 1.0, 0.85 * vol);
    noise(2.4, 'lowpass', 220, 40, 0.4 * vol, 0.7, A.sfx, 0.08);
    // Debris and secondary pops rattling down for half a second.
    for (let i = 0; i < 5; i++) noise(0.05 + Math.random() * 0.05, 'bandpass', 1500 + Math.random() * 2500, 700, 0.18 * vol, 1.5, A.sfx, 0.12 + Math.random() * 0.5);
    noise(0.25, 'bandpass', 600, 200, 0.35 * vol, 1, A.sfx, 0.35 + Math.random() * 0.2);
  }

  // Splintering wood: a few cracks a few hundredths of a second apart, and a thump.
  function wood(vol, n) {
    for (let i = 0; i < n; i++) noise(0.04 + Math.random() * 0.05, 'bandpass', 900 + Math.random() * 1600, 500, 0.45 * vol, 2, A.sfx, i * (0.025 + Math.random() * 0.04));
    tone('triangle', 140, 70, 0.12, 0.25 * vol);
    noise(0.2, 'lowpass', 600, 150, 0.3 * vol);
  }

  function chime(notes, gap, vol, type = 'triangle') {
    notes.forEach((n, i) => tone(type, mtof(n), mtof(n) * 0.999, 0.9, 0.18 * vol, A.sfx, i * gap, 0.01));
  }

  A.play = function (name, vol = 1) {
    if (!live()) return;
    // Avoid stacking dozens of identical sounds in one frame.
    const now = A.ctx.currentTime;
    if (A.recent[name] && now - A.recent[name] < 0.03) return;
    A.recent[name] = now;
    if (playSample(name === 'fire' ? 'gun_medium' : name, vol)) return;
    switch (name) {
      case 'fire': case 'gun_medium': gun('medium', vol); break;
      case 'gun_small': gun('small', vol); break;
      case 'gun_big': gun('big', vol); break;
      case 'gun_huge': gun('huge', vol); break;
      case 'mg':
        noise(0.05, 'bandpass', 2200 * jitter(0.15), 700, 0.35 * vol, 1.3);
        tone('square', 190, 120, 0.03, 0.08 * vol);
        break;
      case 'flame':
        noise(0.32, 'bandpass', 700 * jitter(0.2), 350, 0.32 * vol, 0.6);
        noise(0.3, 'lowpass', 400, 150, 0.3 * vol);
        break;
      case 'pen': {
        noise(0.18, 'bandpass', 2400, 900, 0.7 * vol, 1.5);
        tone('square', 260, 120, 0.12, 0.12 * vol);
        const p = jitter(0.1);
        tone('triangle', 640 * p, 610 * p, 0.3, 0.12 * vol);
        tone('triangle', 955 * p, 930 * p, 0.25, 0.08 * vol);
        break;
      }
      case 'ricochet': {
        const p = jitter(0.3);
        tone('sine', 2600 * p, 850 * p, 0.42, 0.24 * vol);
        tone('sine', 3900 * p, 1500 * p, 0.2, 0.06 * vol);
        noise(0.08, 'highpass', 4000, 0, 0.3 * vol);
        break;
      }
      case 'nopen':
        noise(0.14, 'lowpass', 700, 200, 0.6 * vol);
        tone('triangle', 180, 90, 0.1, 0.2 * vol);
        tone('triangle', 330 * jitter(0.1), 300, 0.2, 0.07 * vol);
        break;
      case 'thud':
        noise(0.18, 'lowpass', 520 * jitter(0.2), 110, 0.42 * vol);
        break;
      case 'explode': explosion(vol); break;
      case 'crunch': wood(vol, 4); break;            // a fence or crate crushed
      case 'woodhit': wood(vol * 0.8, 2); break;     // a shell into a crate or shed
      case 'shedfall': wood(vol, 7); noise(0.9, 'lowpass', 700, 80, 0.5 * vol); break;
      case 'hay':
        noise(0.35, 'bandpass', 2600, 1200, 0.3 * vol, 0.7);
        noise(0.25, 'lowpass', 500, 150, 0.2 * vol);
        break;
      case 'splash':
        noise(0.6, 'bandpass', 1300, 350, 0.5 * vol, 0.8);
        noise(0.3, 'lowpass', 400, 100, 0.35 * vol);
        break;
      case 'lamp':
        tone('sine', 880, 880, 0.12, 0.25 * vol);
        break;
      case 'click':
        tone('triangle', 600, 400, 0.05, 0.15 * vol);
        break;
      // Mayhem abilities
      case 'ability':   // an active ability switching on: a rising whine
        tone('sawtooth', 220, 880, 0.35, 0.12 * vol);
        tone('sine', 440, 1320, 0.3, 0.15 * vol);
        break;
      case 'dash':
        noise(0.3, 'bandpass', 600, 3200, 0.5 * vol, 1.1);
        break;
      case 'shield':    // Deflector soaking a hit: a metallic ping
        tone('triangle', 1600, 1100, 0.4, 0.25 * vol);
        tone('sine', 2400, 2000, 0.25, 0.12 * vol);
        break;
      case 'mark':      // Bullseye: two quick beeps
        tone('square', 1200, 1200, 0.07, 0.08 * vol);
        tone('square', 1500, 1500, 0.14, 0.06 * vol);
        break;
      case 'thunder': {
        // Weather: a crack for a near strike (vol near 1), then a long low roll.
        if (vol > 0.6) noise(0.25, 'highpass', 2200, 900, 0.35 * vol, 0.7);
        noise(2.6, 'lowpass', 420 * jitter(0.2), 45, 0.75 * vol, 0.7, A.sfx, 0.05);
        noise(3.4, 'lowpass', 160, 35, 0.55 * vol, 0.6, A.sfx, 0.3 + Math.random() * 0.4);
        tone('sine', 48, 30, 2.2, 0.3 * vol, A.sfx, 0.1);
        break;
      }
      case 'win': chime([62, 66, 69, 74, 78], 0.11, vol); break;
      case 'lose': chime([62, 65, 69, 61, 62], 0.16, vol, 'sine'); break;
      default:
        // Extra cues registered by other files (Harvest Night's, in src/yield/render.js).
        if (A.cues[name]) A.cues[name](vol, noise, tone);
        break;
    }
  };
  A.cues = {};

  // ---- Engines -----------------------------------------------------------------
  // One voice per slot, made once and steered 20 times a second. Each voice has up to
  // three parts, all following throttle and speed: a tone (two oscillators through a
  // low-pass filter), a rumble (low noise chopped at the engine's firing rate) and the
  // track clatter (band-passed noise chopped faster as the tank speeds up). The style
  // (Settings: Engine sound) picks which parts play and how they sound:
  //   soft     a warm hum an octave up, rounded off, with quiet clatter (the default)
  //   rumble   a deep chugging rumble with a little hum under it
  //   muffled  the classic engine as if heard from inside the hull
  //   classic  the original raw buzz (saw and square, bright clatter)
  //   tracks   only the track clatter, no engine note
  //   recorded the ElevenLabs engine loop (light or heavy) and track loop, sped up and
  //            louder with throttle and speed (soft until the takes have loaded)
  //   off      no engine sound
  // tone: [oscillator 1, oscillator 2, their pitch (× the base note), filter base and range
  // in Hz, filter Q, gain at idle, + gain at full throttle, + gain at top speed].
  // rumble: [filter base and range, Q, gain at idle, + throttle, + speed, chop depth].
  // clat: [band centre Hz, Q, LFO shape, chop depth, gain at top speed].
  const ENGINE_STYLES = {
    soft: {
      tone: { o1: 'triangle', o2: 'sine', m1: 2, m2: 3, lp: [240, 420], q: 0.5, g: [0.05, 0.045, 0.035] },
      clat: { f: 650, q: 0.8, lfo: 'sine', depth: 0.35, g: 0.035 },
    },
    rumble: {
      tone: { o1: 'sine', o2: 'triangle', m1: 2, m2: 1, lp: [180, 260], q: 0.6, g: [0.025, 0.02, 0.02] },
      rumble: { lp: [150, 330], q: 1.1, g: [0.10, 0.10, 0.06], depth: 0.65 },
      clat: { f: 520, q: 0.7, lfo: 'sine', depth: 0.3, g: 0.025 },
    },
    muffled: {
      tone: { o1: 'sawtooth', o2: 'square', m1: 1, m2: 0.5, lp: [110, 200], q: 0.5, g: [0.05, 0.05, 0.04] },
      clat: { f: 420, q: 0.7, lfo: 'square', depth: 0.4, g: 0.03 },
    },
    classic: {
      tone: { o1: 'sawtooth', o2: 'square', m1: 1, m2: 0.5, lp: [160, 650], q: 3, g: [0.05, 0.07, 0.05] },
      clat: { f: 1500, q: 1.4, lfo: 'square', depth: 0.5, g: 0.09 },
    },
    recorded: { samples: true },
    tracks: {
      // Band-passed noise is quiet for its gain (a narrow slice of the noise), so the
      // clatter on its own needs about 10× the gain to sit near the other styles' level.
      clat: { f: 850, q: 0.9, lfo: 'sine', depth: 0.45, g: 0.5 },
    },
    off: null,
  };
  A.ENGINE_STYLES = Object.keys(ENGINE_STYLES);
  A.engineStyle = 'soft';
  const ENGINE_BASE = { light: 46, medium: 38, td: 36, heavy: 31 };
  const engines = {};

  const heavyClass = (cls) => cls === 'heavy' || cls === 'td';
  function makeEngine(style, cls) {
    const c = A.ctx, S = ENGINE_STYLES[style], e = { style, heavy: heavyClass(cls), nodes: [] };
    const keep = (...n) => { e.nodes.push(...n); return n[0]; };
    if (S.samples) {
      // Already started by sampleLoop, so not in the start list below.
      const kept = (src, g) => { e.nodes.push(src, g); };
      e.eng = sampleLoop(e.heavy ? 'engine_heavy' : 'engine_light', A.sfx, kept);
      e.trk = sampleLoop('tracks', A.sfx, kept);
    }
    if (S.tone) {
      e.o1 = keep(c.createOscillator()); e.o1.type = S.tone.o1;
      e.o2 = keep(c.createOscillator()); e.o2.type = S.tone.o2;
      e.lp = keep(c.createBiquadFilter()); e.lp.type = 'lowpass'; e.lp.frequency.value = S.tone.lp[0]; e.lp.Q.value = S.tone.q;
      e.g = keep(c.createGain()); e.g.gain.value = 0;
      e.o1.connect(e.lp); e.o2.connect(e.lp); e.lp.connect(e.g).connect(A.sfx);
    }
    if (S.rumble) {
      e.rs = keep(c.createBufferSource()); e.rs.buffer = A.noise; e.rs.loop = true;
      e.rlp = keep(c.createBiquadFilter()); e.rlp.type = 'lowpass'; e.rlp.frequency.value = S.rumble.lp[0]; e.rlp.Q.value = S.rumble.q;
      e.rchop = keep(c.createGain()); e.rchop.gain.value = 1 - S.rumble.depth;
      e.rlfo = keep(c.createOscillator()); e.rlfo.type = 'sine'; e.rlfo.frequency.value = 12;
      e.rdepth = keep(c.createGain()); e.rdepth.gain.value = S.rumble.depth;
      e.rlfo.connect(e.rdepth).connect(e.rchop.gain);
      e.rg = keep(c.createGain()); e.rg.gain.value = 0;
      e.rs.connect(e.rlp).connect(e.rchop).connect(e.rg).connect(A.sfx);
    }
    if (S.clat) {
      e.ns = keep(c.createBufferSource()); e.ns.buffer = A.noise; e.ns.loop = true;
      e.bp = keep(c.createBiquadFilter()); e.bp.type = 'bandpass'; e.bp.frequency.value = S.clat.f; e.bp.Q.value = S.clat.q;
      e.chop = keep(c.createGain()); e.chop.gain.value = 1 - S.clat.depth;
      e.lfo = keep(c.createOscillator()); e.lfo.type = S.clat.lfo; e.lfo.frequency.value = 6;
      e.depth = keep(c.createGain()); e.depth.gain.value = S.clat.depth;
      e.lfo.connect(e.depth).connect(e.chop.gain);
      e.cg = keep(c.createGain()); e.cg.gain.value = 0;
      e.ns.connect(e.bp).connect(e.chop).connect(e.cg).connect(A.sfx);
    }
    for (const n of [e.o1, e.o2, e.rs, e.rlfo, e.ns, e.lfo]) if (n) n.start();
    return e;
  }

  function dropEngine(slot) {
    const e = engines[slot];
    if (!e) return;
    delete engines[slot];
    const t = A.ctx.currentTime;
    for (const g of [e.g, e.rg, e.cg, e.eng && e.eng.g, e.trk && e.trk.g]) if (g) g.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => {
      for (const n of e.nodes) { try { if (n.stop) n.stop(); } catch (err) { /* already stopped */ } n.disconnect(); }
    }, 400);
  }

  // Settings: Engine sound. Takes effect at once (the voices are rebuilt next frame).
  A.setEngineStyle = function (style) {
    A.engineStyle = style in ENGINE_STYLES ? style : 'soft';
    if (A.ctx) for (const slot of Object.keys(engines)) if (engines[slot].style !== A.engineStyle) dropEngine(slot);
  };

  // o: { on, speed 0..1 (of top speed), throttle 0..1, cls, vol 0..1 }
  A.setEngine = function (slot, o) {
    if (!A.ctx) return;
    // Recorded: the soft hum until the takes are in (or if Sound effects is on synth).
    const style = A.engineStyle === 'recorded' && !(recorded('engine_light') && recorded('engine_heavy')) ? 'soft' : A.engineStyle;
    const S = ENGINE_STYLES[style];
    const off = !o || !o.on || A.muted || !S;
    if (off && !engines[slot]) return;
    if (engines[slot] && (engines[slot].style !== style || (S && S.samples && o && engines[slot].heavy !== heavyClass(o.cls)))) dropEngine(slot);
    if (off && !engines[slot]) return;
    const e = engines[slot] || (engines[slot] = makeEngine(style, o && o.cls));
    const t = A.ctx.currentTime, k = 0.08;
    if (off) {
      if (e.on) for (const g of [e.g, e.rg, e.cg, e.eng && e.eng.g, e.trk && e.trk.g]) if (g) g.gain.setTargetAtTime(0, t, k);
      e.on = false;
      return;
    }
    if (e.on && t - e.at < 0.05) return;   // steering it 20 times a second is plenty
    e.on = true;
    e.at = t;
    const sp = Math.min(1, o.speed), th = Math.min(1, o.throttle), v = o.vol;
    const f = (ENGINE_BASE[o.cls] || 38) * (1 + 1.2 * sp + 0.35 * th);
    const load = 0.35 * th + sp;
    if (S.tone) {
      const T = S.tone;
      e.o1.frequency.setTargetAtTime(f * T.m1, t, k);
      e.o2.frequency.setTargetAtTime(f * T.m2, t, k);
      e.lp.frequency.setTargetAtTime(T.lp[0] + T.lp[1] * load, t, k);
      e.g.gain.setTargetAtTime(v * (T.g[0] + T.g[1] * th + T.g[2] * sp), t, k);
    }
    if (S.rumble) {
      const Rm = S.rumble;
      e.rlp.frequency.setTargetAtTime(Rm.lp[0] + Rm.lp[1] * load, t, k);
      e.rlfo.frequency.setTargetAtTime(f * 0.5, t, k);            // the firing rate: a chug at idle, a growl flat out
      e.rg.gain.setTargetAtTime(v * (Rm.g[0] + Rm.g[1] * th + Rm.g[2] * sp), t, k);
    }
    if (S.clat) {
      e.lfo.frequency.setTargetAtTime(3 + 17 * sp, t, k);
      e.cg.gain.setTargetAtTime(v * S.clat.g * sp, t, k);
    }
    if (S.samples) {
      // The loops play faster and louder as the engine works: about a third up in pitch flat out.
      if (e.eng) {
        e.eng.src.playbackRate.setTargetAtTime(0.85 + 0.35 * sp + 0.12 * th, t, k);
        e.eng.g.gain.setTargetAtTime(v * e.eng.gain * ENGINE_SAMPLE * (0.45 + 0.35 * th + 0.2 * sp), t, k);
      }
      if (e.trk) {
        e.trk.src.playbackRate.setTargetAtTime(0.7 + 0.6 * sp, t, k);
        e.trk.g.gain.setTargetAtTime(v * e.trk.gain * ENGINE_SAMPLE * Math.min(1, sp * 1.4), t, k);
      }
    }
  };
  const ENGINE_SAMPLE = 0.6;   // the recorded engine sits under the guns and hits, as the others do

  // Settings preview: a 1.6 s rev of a medium tank's engine in the chosen style.
  A.previewEngine = function () {
    if (!A.ctx || A.muted) return;
    A.resume();
    const t0 = performance.now();
    clearInterval(A.previewTimer);
    A.previewTimer = setInterval(() => {
      const x = (performance.now() - t0) / 1600;
      if (x >= 1) { clearInterval(A.previewTimer); A.setEngine('preview', null); return; }
      const sp = Math.sin(Math.PI * x);
      A.setEngine('preview', { on: true, speed: sp, throttle: x < 0.6 ? 1 : 0, cls: 'medium', vol: 0.4 });
    }, 50);
  };

  // ---- Ambience ----------------------------------------------------------------
  // A quiet bed for the map: wind always, running water near a river, and the odd
  // bird, bell or owl from the scheduler below. (Night crickets were a steady 4.3 kHz
  // tone, chopped 28 times a second, that came across as a squeal: removed.)
  const amb = { kind: null, water: 0 };

  function makeAmbience() {
    const c = A.ctx;
    const loop = (type, f, q, gain) => {
      const s = c.createBufferSource(); s.buffer = A.noise; s.loop = true;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = gain;
      s.connect(fl).connect(g).connect(A.amb);
      s.start(0, Math.random() * 1.5);
      return g;
    };
    amb.wind = loop('lowpass', 380, 0.6, 0);
    // The wind gusts: a very slow wobble on its level.
    amb.gust = c.createOscillator(); amb.gust.frequency.value = 0.07;
    amb.gustDepth = c.createGain(); amb.gustDepth.gain.value = 0;
    amb.gust.connect(amb.gustDepth).connect(amb.wind.gain);
    amb.gust.start();
    amb.water = loop('bandpass', 900, 0.7, 0);
    amb.babble = loop('bandpass', 2600, 2.5, 0);
    amb.made = true;
  }

  const AMB_LEVELS = {
    fields: { wind: 0.08, gust: 0.04 }, river: { wind: 0.07, gust: 0.035 }, town: { wind: 0.05, gust: 0.025 },
    quarry: { wind: 0.12, gust: 0.06 }, night: { wind: 0.05, gust: 0.025 },
  };

  // A recorded bed (wind, river, rain, storm): made the first time it's wanted, if its take
  // has loaded; null means the synthesised bed plays instead.
  const beds = {};
  const bed = (name) => (A.sfxStyle !== 'recorded' ? null : beds[name] || (beds[name] = sampleLoop(name, A.amb)));

  A.setAmbience = function (kind, water = 0) {
    if (amb.made && !amb.force && kind === amb.kind && water === amb.level) return;
    amb.kind = kind;
    amb.level = water;
    if (!A.ctx) return;
    if (!amb.made) { if (!kind) return; makeAmbience(); }
    amb.force = false;
    const L = AMB_LEVELS[kind] || { wind: 0, gust: 0 }, t = A.ctx.currentTime, k = 0.6;
    const w = kind === 'river' ? Math.max(0, Math.min(1, water)) : 0;
    const sw = bed('wind'), sr = bed('river');
    // Recorded: the wind take at the map's wind level (it gusts on its own), the river take
    // as you near the water; the synthesised beds fall silent. Otherwise the reverse.
    amb.wind.gain.setTargetAtTime(sw ? 0 : L.wind, t, k);
    amb.gustDepth.gain.setTargetAtTime(sw ? 0 : L.gust, t, k);
    if (sw) sw.g.gain.setTargetAtTime(sw.gain * (L.wind / 0.08) * 0.2, t, k);
    amb.water.gain.setTargetAtTime(sr ? 0 : 0.12 * w, t, 0.3);
    amb.babble.gain.setTargetAtTime(sr ? 0 : 0.03 * w, t, 0.3);
    if (sr) sr.g.gain.setTargetAtTime(sr.gain * w * 0.35, t, 0.3);
    for (const [name, b] of Object.entries(beds)) if (b && A.sfxStyle !== 'recorded' && (name === 'wind' || name === 'river')) b.g.gain.setTargetAtTime(0, t, 0.3);
  };

  // ---- Weather -----------------------------------------------------------------
  // Looped noise beds, made on first use: rain (a hiss with a patter on top),
  // storm wind (low noise, its level following the gusts) and a hurricane's roar
  // (deep rumble plus a howl), steered by the renderer every frame:
  //   setWeather({ rain, wind, roar }) each 0..1, or null to fade them all out.
  // They play on the ambience bus, so Sound off silences them and ?silent never
  // makes them (there is no audio context to make them in).
  const wxs = { made: false, last: '' };

  function makeWeather() {
    const c = A.ctx;
    const loop = (type, f, q) => {
      const s = c.createBufferSource(); s.buffer = A.noise; s.loop = true;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(fl).connect(g).connect(A.amb);
      s.start(0, Math.random() * 1.5);
      return { g, fl };
    };
    wxs.rain = loop('highpass', 2600, 0.5);
    wxs.patter = loop('bandpass', 5200, 1.6);
    wxs.wind = loop('lowpass', 320, 0.9);
    wxs.howl = loop('bandpass', 520, 3);
    wxs.roar = loop('lowpass', 140, 0.8);
    wxs.made = true;
  }

  A.setWeather = function (o) {
    if (!A.ctx) return;
    const key = o ? `${o.rain.toFixed(2)} ${o.wind.toFixed(2)} ${o.roar.toFixed(2)}` : 'off';
    if (key === wxs.last) return;
    wxs.last = key;
    if (!wxs.made) { if (!o) return; makeWeather(); }
    const t = A.ctx.currentTime, k = 0.5, r = o ? o.rain : 0, w = o ? o.wind : 0, h = o ? o.roar : 0;
    // Recorded: the rain take, and the storm take for both the storm's wind and a
    // hurricane's roar; each replaces its synthesised beds.
    const br = o ? bed('rain') : beds.rain, bs = o ? bed('storm') : beds.storm, rec = A.sfxStyle === 'recorded';
    const useR = rec && br, useS = rec && bs;
    wxs.rain.g.gain.setTargetAtTime(useR ? 0 : 0.11 * r, t, k);     // 0.16 and 0.05 until the evening of 20 Nov 2026 (asked for quieter)
    wxs.patter.g.gain.setTargetAtTime(useR ? 0 : 0.035 * r, t, k);
    wxs.wind.g.gain.setTargetAtTime(useS ? 0 : 0.22 * w, t, 0.3);
    wxs.wind.fl.frequency.setTargetAtTime(220 + 380 * w, t, 0.3);
    wxs.howl.g.gain.setTargetAtTime(useS ? 0 : 0.03 * w * w + 0.08 * h, t, 0.3);
    wxs.howl.fl.frequency.setTargetAtTime(420 + 260 * w + 200 * h, t, 0.3);
    wxs.roar.g.gain.setTargetAtTime(useS ? 0 : 0.5 * h, t, 0.25);
    if (br) br.g.gain.setTargetAtTime(useR ? br.gain * r * 0.9 : 0, t, k);
    if (bs) {
      bs.g.gain.setTargetAtTime(useS ? bs.gain * Math.min(1.3, 0.35 * w + 0.9 * h) : 0, t, 0.3);
      bs.src.playbackRate.setTargetAtTime(0.85 + 0.2 * w + 0.15 * h, t, 0.5);   // stronger wind, higher howl
    }
  };

  // Occasional sounds on top of the bed (called by the scheduler).
  function ambienceEvents(now) {
    const k = amb.kind;
    if (!k || A.muted || Math.random() > 0.012) return;
    // Recorded: the bird, bell and owl takes (quietly, on the ambience bus), and now and
    // then a far-off battle at night.
    if (A.sfxStyle === 'recorded' && (recorded('bird') || recorded('bell') || recorded('owl'))) {
      const name = k === 'fields' || k === 'river' ? 'bird'
        : k === 'town' ? (Math.random() < 0.25 ? 'bell' : null)
        : k === 'night' ? (Math.random() < 0.3 ? 'owl' : Math.random() < 0.08 ? 'gun_distant' : null) : null;
      if (!name || playSample(name, name === 'gun_distant' ? 0.35 : name === 'bell' ? 0.45 : 0.5, A.amb)) return;
    }
    if (k === 'fields' || k === 'river') {
      // A bird: two to four quick rising chirps.
      const n = 2 + Math.floor(Math.random() * 3), f = 2200 + Math.random() * 1400;
      for (let i = 0; i < n; i++) tone('sine', f, f * 1.35, 0.07, 0.025, A.amb, i * 0.11, 0.01);
    } else if (k === 'town' && Math.random() < 0.25) {
      // A distant bell.
      const f = 520 + Math.random() * 80;
      tone('sine', f, f, 2.2, 0.03, A.amb, 0, 0.01);
      tone('sine', f * 2.4, f * 2.4, 1.2, 0.012, A.amb, 0, 0.01);
    } else if (k === 'night' && Math.random() < 0.3) {
      // An owl: two soft low hoots.
      tone('sine', 410, 380, 0.35, 0.03, A.amb, 0, 0.06);
      tone('sine', 400, 360, 0.5, 0.03, A.amb, 0.55, 0.06);
    }
    void now;
  }

  // ---- Music -------------------------------------------------------------------
  // A step sequencer: 16 steps a bar, scheduled a little ahead of the audio
  // clock so it loops cleanly. Each theme is a chord progression and a function
  // that plays one step. Battle themes have four layers that fade in as the
  // intensity rises (thresholds): layer 0 always, 1 when enemies are about, 2 in a
  // fight, 3 when it's desperate (low health, base falling). There are four battle
  // styles (BATTLE_STYLES, Settings: Battle music); the garage has its own theme.
  const mus = { theme: null, T: null, want: null, step: 0, next: 0, timer: null, intensity: 0.2, layers: null, bus: null, pick: null, previewUntil: 0 };

  // Instruments (time `t` on the audio clock, output node `out`).
  // Every instrument skips a note whose layer is silent (`out` null: see startScheduler).
  function voice(type, freq, t, attack, hold, release, peak, out, cutoff) {
    if (!out) return;
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    if (cutoff) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      o.connect(f).connect(g);
    } else o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + attack + hold + release + 0.05);
  }
  const pad = (notes, t, dur, vol, out) => {
    for (const n of notes) {
      voice('triangle', mtof(n), t, 0.35, dur * 0.6, dur * 0.6, vol, out, 1400);
      voice('sine', mtof(n) * 1.003, t, 0.5, dur * 0.5, dur * 0.7, vol * 0.7, out);
    }
  };
  const pluck = (n, t, vol, out) => voice('triangle', mtof(n), t, 0.005, 0.02, 0.45, vol, out, 2600);
  const bass = (n, t, dur, vol, out, type = 'sine') => voice(type, mtof(n), t, 0.01, dur * 0.5, dur * 0.5, vol, out, 420);
  function kick(t, vol, out) {
    if (!out) return;
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + 0.25);
  }
  function hiss(t, dur, type, f, vol, out) {
    if (!out) return;
    const c = A.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = A.noise;
    fl.type = type; fl.frequency.value = f; fl.Q.value = 0.9;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(out);
    s.start(t, Math.random() * Math.max(0, Math.min(1.5, (A.noise.duration || 2) - dur - 0.05)), dur + 0.02);
  }
  const snare = (t, vol, out) => { hiss(t, 0.16, 'bandpass', 1900, vol, out); voice('triangle', 190, t, 0.002, 0.01, 0.06, vol * 0.5, out); };
  const hat = (t, vol, out) => hiss(t, 0.035, 'highpass', 7500, vol, out);
  const tom = (n, t, vol, out) => voice('sine', mtof(n), t, 0.003, 0.02, 0.25, vol, out);
  const crash = (t, vol, out) => hiss(t, 1.1, 'highpass', 5200, vol, out);
  const openHat = (t, vol, out) => hiss(t, 0.16, 'highpass', 7000, vol, out);
  function clap(t, vol, out) {
    for (const d of [0, 0.011, 0.022]) hiss(t + d, 0.02, 'bandpass', 1300, vol, out);
    hiss(t + 0.033, 0.14, 'bandpass', 1300, vol * 0.8, out);
  }
  // A gritty drive (soft clipping) in front of a layer, made once per layer.
  function driveFor(out) {
    if (out.drive) return out.drive;
    const c = A.ctx, ws = c.createWaveShaper(), g = c.createGain(), n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * 3.5) / Math.tanh(3.5); }
    ws.curve = curve;
    ws.oversample = '2x';
    g.gain.value = 0.55;
    ws.connect(g).connect(out);
    out.drive = ws;
    return ws;
  }
  // A power chord (root, fifth, octave) on detuned saws through the drive: a guitar-ish chug.
  function power(root, t, dur, vol, out, cutoff = 2200) {
    if (!out) return;
    const d = driveFor(out);
    for (const iv of [0, 7, 12]) for (const det of [0.997, 1.003]) voice('sawtooth', mtof(root + iv) * det, t, 0.004, dur * 0.7, dur * 0.4, vol, d, cutoff);
  }
  // Brass: two saws through a filter that opens as the note speaks, then settles.
  function brass(n, t, dur, vol, out) {
    if (!out) return;
    const c = A.ctx, f = c.createBiquadFilter(), g = c.createGain(), end = t + dur + 0.12;
    f.type = 'lowpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(350, t);
    f.frequency.linearRampToValueAtTime(2600, t + 0.06);
    f.frequency.exponentialRampToValueAtTime(1100, t + 0.06 + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.035);
    g.gain.linearRampToValueAtTime(vol * 0.8, t + Math.max(0.04, dur * 0.8));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    f.connect(g).connect(out);
    for (const det of [1, 1.004]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(mtof(n) * det, t);
      o.connect(f);
      o.start(t);
      o.stop(end + 0.05);
    }
  }
  // Timpani: a sine that drops onto its note and rings, with a soft mallet thud.
  function timp(n, t, vol, out) {
    if (!out) return;
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(mtof(n) * 1.06, t);
    o.frequency.exponentialRampToValueAtTime(mtof(n), t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.95);
    hiss(t, 0.05, 'lowpass', 600, vol * 0.4, out);
  }
  const lead = (n, t, dur, vol, out) => {
    voice('square', mtof(n), t, 0.008, dur * 0.7, dur * 0.5, vol, out, 3200);
    voice('sawtooth', mtof(n) * 1.006, t, 0.008, dur * 0.7, dur * 0.5, vol * 0.7, out, 3200);
  };

  // Garage: unhurried, warm, D major. Dmaj9 - Bm7 - Gmaj7 - Asus4/A, a plucked
  // arpeggio over a pad and a soft bass, with a little tune every other bar.
  const GARAGE = {
    bpm: 84, bars: 8,
    chords: [[50, 57, 61, 64, 66], [47, 54, 57, 62, 64], [43, 50, 54, 59, 62], [45, 52, 55, 62, 64],
      [50, 57, 61, 64, 69], [47, 54, 57, 62, 66], [43, 50, 54, 57, 64], [45, 52, 57, 61, 64]],
    tune: { 2: 74, 6: 73, 10: 71, 14: 69 },
    play(step, t, sd, out) {
      const bar = Math.floor(step / 16), s = step % 16, ch = this.chords[bar];
      if (s === 0) { pad(ch.slice(1, 4).map((n) => n + 12), t, sd * 16, 0.05, out); bass(ch[0] - 12, t, sd * 7, 0.16, out); }
      if (s === 8) bass(ch[0] - 12 + (bar % 2 ? 7 : 0), t, sd * 7, 0.12, out);
      const arp = [0, 3, 6, 8, 11, 14].indexOf(s);
      if (arp >= 0) pluck(ch[1 + (arp % 4)] + 12, t, 0.05, out);
      if (bar % 2 === 1 && this.tune[s] && bar !== 7) pluck(this.tune[s] - (bar === 3 ? 2 : bar === 5 ? -1 : 0), t, 0.07, out);
      if (s === 4 || s === 12) hiss(t, 0.06, 'highpass', 6000, 0.015, out);
    },
  };

  // Calm (the first battle theme, the only one until 20 Nov 2026): D minor. Dm - Bb -
  // C - A, then Dm - F - Gm - A, in four layers: 0 always (pulsing bass, kick),
  // 1 enemies about (snare and hats), 2 a fight (brass-like stabs and toms),
  // 3 desperate (a racing arpeggio). Quiet until something happens.
  const CALM = {
    bpm: 112, bars: 8,
    chords: [[50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 61],
      [50, 57, 62, 65], [41, 48, 53, 57], [43, 50, 55, 58], [45, 52, 57, 61]],
    thresholds: [0, 0.3, 0.55, 0.82],
    play(step, t, sd, out, L) {
      const bar = Math.floor(step / 16), s = step % 16, ch = this.chords[bar], turn = bar % 4 === 3;
      if (s % 2 === 0) bass(ch[0] - 12 + (s === 6 || s === 14 ? 12 : 0), t, sd * 1.8, 0.14, L[0], 'sawtooth');
      if (s === 0 || s === 8 || (s === 11 && turn)) kick(t, 0.35, L[0]);
      if (s === 0) pad(ch.slice(1).map((n) => n + 12), t, sd * 16, 0.02, L[0]);
      if (s === 4 || s === 12) snare(t, 0.12, L[1]);
      if (s % 2 === 1) hat(t, s === 7 || s === 15 ? 0.05 : 0.03, L[1]);
      if (s === 6 || s === 14) kick(t, 0.25, L[1]);
      if (s === 0 || s === 3 || s === 6 || (s === 10 && bar % 2)) for (const n of ch.slice(1)) voice('sawtooth', mtof(n + 12), t, 0.01, sd * 0.6, sd * 1.2, 0.03, L[2], 1600);
      if (turn && s >= 12) tom(50 - (s - 12) * 3, t, 0.18, L[2]);
      const arp = [0, 1, 2, 3, 2, 1][s % 6];
      voice('square', mtof(ch[arp] + 24), t, 0.003, sd * 0.3, sd * 0.5, 0.025, L[3], 3000);
    },
  };
  // Action: E minor at 132, drums and a chugging bass from the first second.
  // Em - C - D - B, then Em - G - Am - B7. 1: power-chord stabs on a dotted
  // rhythm and 16th hats; 2: a brass tune and tom fills; 3: a racing arpeggio
  // and a double kick.
  const ACTION = {
    bpm: 132, bars: 8,
    roots: [40, 36, 38, 35, 40, 43, 45, 35],
    chords: [[52, 55, 59], [48, 52, 55], [50, 54, 57], [47, 51, 54], [52, 55, 59], [55, 59, 62], [57, 60, 64], [47, 51, 54, 57]],
    tune: [{ 0: 76, 3: 74, 6: 71, 8: 74, 10: 76, 12: 79, 14: 78 }, { 0: 76, 6: 72, 8: 71, 12: 72, 14: 74 },
      { 0: 74, 3: 76, 6: 78, 8: 81, 12: 78, 14: 76 }, { 0: 75, 6: 78, 8: 75, 12: 71 },
      { 0: 76, 3: 79, 6: 83, 8: 81, 10: 79, 12: 78, 14: 76 }, { 0: 74, 6: 71, 8: 74, 12: 79 },
      { 0: 76, 3: 72, 6: 69, 8: 72, 12: 76, 14: 74 }, { 0: 75, 4: 78, 8: 81, 12: 83 }],
    thresholds: [0, 0.3, 0.55, 0.82],
    play(step, t, sd, out, L) {
      const bar = Math.floor(step / 16), s = step % 16, r = this.roots[bar], ch = this.chords[bar], turn = bar % 4 === 3;
      if (s === 0 || s === 8 || s === 10 || (turn && s === 14)) kick(t, 0.4, L[0]);
      if (s === 4 || s === 12) snare(t, 0.15, L[0]);
      if (s % 2 === 0) { hat(t, s % 4 === 2 ? 0.045 : 0.03, L[0]); bass(r, t, sd * 1.6, 0.12, L[0], 'sawtooth'); }
      if (s === 0 && bar % 4 === 0) crash(t, 0.05, L[0]);
      if (s === 0 || s === 3 || s === 6 || s === 10 || (turn && s === 12)) power(r + 12, t, sd * (s === 10 ? 3 : 2), 0.035, L[1]);
      if (s % 2 === 1) hat(t, 0.022, L[1]);
      const n = this.tune[bar][s];
      if (n) brass(n, t, sd * 1.8, 0.045, L[2]);
      if (turn && s >= 12) tom(52 - (s - 12) * 3, t, 0.2, L[2]);
      voice('square', mtof(ch[[0, 1, 2, 1][s % 4]] + 24), t, 0.003, sd * 0.3, sd * 0.4, 0.02, L[3], 3500);
      if (s % 4 === 2) kick(t, 0.22, L[3]);
    },
  };

  // March: C minor at 108, a marching snare (accents and ghost notes), timpani and
  // a tuba from the start. Cm - Ab - Bb - G, then Cm - Fm - G - G7. 1: bass drum on
  // the beat, cymbals and brass chord hits; 2: a brass fanfare; 3: a snare roll and
  // the fanfare an octave up.
  const MARCH = {
    bpm: 108, bars: 8,
    roots: [48, 44, 46, 43, 48, 41, 43, 43],
    chords: [[60, 63, 67], [56, 60, 63], [58, 62, 65], [55, 59, 62], [60, 63, 67], [53, 56, 60], [55, 59, 62], [55, 59, 62, 65]],
    snare: { 0: 0.14, 2: 0.05, 3: 0.07, 4: 0.12, 6: 0.05, 7: 0.07, 8: 0.14, 10: 0.05, 11: 0.07, 12: 0.12, 14: 0.06, 15: 0.08 },
    tune: [{ 0: 67, 3: 67, 4: 72, 8: 70, 12: 67 }, { 0: 68, 4: 72, 8: 75, 12: 72 }, { 0: 70, 4: 74, 8: 77, 12: 74 },
      { 0: 71, 4: 74, 6: 74, 8: 79, 12: 74 }, { 0: 72, 2: 72, 4: 75, 8: 79, 12: 75 }, { 0: 77, 4: 75, 8: 72, 12: 68 },
      { 0: 74, 4: 71, 8: 67, 12: 71 }, { 0: 74, 6: 77, 8: 79, 12: 79 }],
    thresholds: [0, 0.3, 0.55, 0.82],
    play(step, t, sd, out, L) {
      const bar = Math.floor(step / 16), s = step % 16, r = this.roots[bar], ch = this.chords[bar];
      const sn = this.snare[s];
      if (sn) snare(t, sn, L[0]);
      if (s === 0) timp(r, t, 0.3, L[0]);
      if (s === 8) timp(r - 5, t, 0.26, L[0]);
      if (s === 0 || s === 8) brass(r - 12, t, sd * 3, 0.04, L[0]);
      if (s % 4 === 0) kick(t, 0.3, L[1]);
      if (s === 0 && bar % 2 === 0) crash(t, 0.045, L[1]);
      if (s === 0 || s === 6 || s === 8) for (const c of ch) brass(c, t, sd * (s === 8 ? 4 : s === 6 ? 2 : 3), 0.018, L[1]);
      const n = this.tune[bar][s];
      if (n) brass(n, t, sd * 2.5, 0.05, L[2]);
      if (!sn) snare(t, 0.05, L[3]);
      if (n) brass(n + 12, t, sd * 2.5, 0.022, L[3]);
      if (s % 4 === 0 && s) timp(r, t, 0.18, L[3]);
    },
  };

  // Synth: A minor at 124, electronic. Am - F - C - G, then Am - F - G - E. A
  // four-on-the-floor kick, a rolling off-beat bass and claps from the start.
  // 1: open hats on the off-beats and closed 16ths; 2: an arpeggio and a pad;
  // 3: a lead tune and a snare roll into each fourth bar.
  const SYNTH = {
    bpm: 124, bars: 8,
    roots: [45, 41, 48, 43, 45, 41, 43, 40],
    chords: [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62], [57, 60, 64], [53, 57, 60], [55, 59, 62], [56, 59, 64]],
    tune: [{ 0: 72, 2: 76, 6: 79, 8: 76, 12: 74, 14: 72 }, { 0: 72, 4: 69, 8: 72, 12: 77, 14: 76 },
      { 0: 76, 2: 79, 6: 84, 8: 79, 12: 76 }, { 0: 74, 4: 71, 8: 74, 12: 79, 14: 78 },
      { 0: 72, 2: 76, 6: 79, 8: 81, 12: 79, 14: 76 }, { 0: 77, 4: 76, 8: 72, 12: 69 },
      { 0: 74, 4: 79, 8: 83, 12: 79 }, { 0: 76, 4: 80, 8: 83, 12: 88 }],
    thresholds: [0, 0.3, 0.55, 0.82],
    play(step, t, sd, out, L) {
      const bar = Math.floor(step / 16), s = step % 16, r = this.roots[bar], ch = this.chords[bar], turn = bar % 4 === 3;
      if (s % 4 === 0) kick(t, 0.42, L[0]);
      else voice('sawtooth', mtof(r - 12 + (s % 4 === 3 ? 12 : 0)), t, 0.003, sd * 0.45, sd * 0.4, 0.09, L[0], 650);
      if (s === 4 || s === 12) clap(t, 0.09, L[0]);
      if (s % 4 === 2) openHat(t, 0.04, L[1]);
      else hat(t, 0.018, L[1]);
      voice('square', mtof(ch[[0, 1, 2, 1][s % 4]] + (s % 8 < 4 ? 12 : 24)), t, 0.003, sd * 0.35, sd * 0.5, 0.022, L[2], 2800);
      if (s === 0) pad(ch.map((n) => n + 12), t, sd * 16, 0.02, L[2]);
      const n = this.tune[bar][s];
      if (n) lead(n, t, sd * 1.8, 0.03, L[3]);
      if (turn && s >= 8) snare(t, 0.04 + (s - 8) * 0.012, L[3]);
    },
  };

  const THEMES = { garage: GARAGE };
  const BATTLE_STYLES = { action: ACTION, march: MARCH, synth: SYNTH, calm: CALM };

  // ---- Recorded music --------------------------------------------------------------
  // The Suno tracks (assets/music/music.js, from tools/music_convert.js), since 22 Nov 2026:
  // Workshop at Dusk in the garage, Iron Weather in battles (Battle music: Iron Weather, the
  // default), and The Yield Comes at Night in Harvest Night whatever the battle style. They
  // play through <audio> elements: a double-clicked page may load those, and they stream
  // rather than sit decoded in memory. Each loops at a volume from its measured loudness and
  // the Music setting; in battle it rises a little with the fight (75% calm, 100% in a fight).
  // Without music.js the synthesised themes play, as before.
  const TRACKS = globalThis.SS_MUSIC || {};
  A.tracks = Object.keys(TRACKS);
  const players = {};   // key -> { el, vol }
  function player(key) {
    if (players[key]) return players[key];
    if (typeof Audio === 'undefined' || !TRACKS[key]) return null;
    const el = new Audio(TRACKS[key].file);
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0;
    return (players[key] = { el, vol: 0 });
  }
  // Every 30 ms (the scheduler): fade the playing track to its level and the others out.
  function tickTracks(quiet) {
    const level = (MUSIC_LEVEL[A.musicLevel] || 0) / MUSIC_LEVEL.normal;
    for (const key of A.tracks) {
      const on = mus.track === key && !quiet, p = on ? player(key) : players[key];
      if (!p) continue;
      const fight = key === 'garage' ? 1 : 0.75 + 0.25 * mus.intensity;
      p.vol += ((on ? TRACKS[key].gain * level * fight : 0) - p.vol) * 0.06;
      if (on && p.el.paused && !p.starting) {
        p.starting = true;
        const pr = p.el.play();
        if (pr && pr.then) pr.then(() => { p.starting = false; }, () => { p.starting = false; });
        else p.starting = false;
      }
      if (!on && p.vol < 0.002) { p.vol = 0; if (!p.el.paused) p.el.pause(); }
      p.el.volume = Math.max(0, Math.min(1, p.vol));
    }
  }
  const pauseTracks = () => { for (const p of Object.values(players)) if (!p.el.paused) p.el.pause(); };

  A.BATTLE_STYLES = (TRACKS.battle ? ['iron'] : []).concat(Object.keys(BATTLE_STYLES));
  A.battleStyle = TRACKS.battle ? 'iron' : 'action';

  // Random: one of the four, not the last one picked.
  function pickStyle() {
    const opts = A.BATTLE_STYLES.filter((k) => k !== mus.pick);
    return opts[Math.floor(Math.random() * opts.length)];
  }
  const styleNow = () => (A.battleStyle === 'random' ? mus.pick || (mus.pick = pickStyle()) : A.battleStyle);

  A.setBattleStyle = function (style) {
    A.battleStyle = style === 'random' || BATTLE_STYLES[style] || (style === 'iron' && TRACKS.battle) ? style : TRACKS.battle ? 'iron' : 'action';
    if (A.battleStyle === 'random') mus.pick = pickStyle();
  };

  // Called every frame by main.js; Random picks again each time a battle starts.
  A.setMusic = function (theme) {
    if ((theme === 'battle' || theme === 'harvest') && mus.want !== theme && A.battleStyle === 'random') mus.pick = pickStyle();
    mus.want = theme || null;
  };

  // The garage's Battle music setting: ten seconds of the chosen style, busy as in a
  // fight, then back to the garage theme. Lives here because main.js asks for the
  // garage theme every frame.
  A.previewMusic = function () {
    if (!A.ctx || A.muted) return;
    A.resume();
    if (A.battleStyle === 'random') mus.pick = pickStyle();
    mus.previewUntil = A.ctx.currentTime + 10;
    mus.intensity = 0.7;
  };

  // What plays for what's wanted: a recorded track ('track:garage', 'track:battle',
  // 'track:harvest') where there is one, else a synthesised theme ('garage', 'battle:march').
  function musicKey(want) {
    if (want === 'garage') return TRACKS.garage ? 'track:garage' : 'garage';
    if (want === 'harvest' && TRACKS.harvest) return 'track:harvest';
    if (want === 'battle' || want === 'harvest') {
      const st = styleNow();
      if (st === 'iron') return TRACKS.battle ? 'track:battle' : 'battle:action';
      return 'battle:' + st;
    }
    return null;
  }

  // What's playing ('garage', 'battle:march', 'track:battle' ...), for the tests.
  A.musicTheme = () => mus.theme;

  A.setIntensity = function (x) {
    mus.intensity = Math.max(0, Math.min(1, x));
  };

  A.setMusicLevel = function (level) {
    A.musicLevel = MUSIC_LEVEL[level] !== undefined ? level : 'normal';
    if (A.music) A.music.gain.setTargetAtTime(MUSIC_LEVEL[A.musicLevel], A.ctx.currentTime, 0.2);
  };

  // Start the wanted theme ('garage', or 'battle:<style>'): fade out the old one's bus
  // and give the new one its own.
  function switchTheme(now, key) {
    const c = A.ctx;
    if (mus.bus) {
      const old = mus.bus;
      old.gain.setTargetAtTime(0, now, 0.4);
      setTimeout(() => old.disconnect(), 3000);
    }
    mus.theme = key;
    mus.track = key && key.startsWith('track:') ? key.slice(6) : null;
    // A battle or Harvest track starts from the top; the garage's carries on where it was.
    if (mus.track && mus.track !== 'garage') { const p = player(mus.track); if (p && p.el.paused) { try { p.el.currentTime = 0; } catch (e) { /* not loaded yet */ } } }
    mus.T = !key ? null : key.startsWith('battle:') ? BATTLE_STYLES[key.slice(7)] || ACTION : THEMES[key] || null;
    mus.bus = null;
    mus.layers = null;
    if (!mus.T) return;
    mus.bus = c.createGain();
    mus.bus.gain.setValueAtTime(0.0001, now);
    mus.bus.gain.setTargetAtTime(1, now, 0.6);
    mus.bus.connect(A.music);
    mus.layers = [0, 1, 2, 3].map(() => { const g = c.createGain(); g.gain.value = 0; g.connect(mus.bus); return g; });
    mus.layers[0].gain.value = 1;
    mus.step = 0;
    mus.next = now + 0.1;
  }

  function startScheduler() {
    if (mus.timer) return;
    mus.timer = setInterval(() => {
      const c = A.ctx;
      if (!c || c.state !== 'running') return;
      const now = c.currentTime;
      ambienceEvents(now);
      const quiet = A.muted || A.musicLevel === 'off';
      const want = mus.want === 'garage' && mus.previewUntil > now ? 'battle' : mus.want;
      const key = musicKey(want);
      if (key !== mus.theme && !quiet) switchTheme(now, key);
      tickTracks(quiet);
      if (!mus.T || quiet) return;
      const T = mus.T, sd = 60 / T.bpm / 4;
      // A layer that is off and has faded out gets no notes at all (null), rather than
      // playing hundreds of silent ones a second in a calm moment.
      let L = mus.layers;
      if (T.thresholds) {
        L = T.thresholds.map((th, i) => {
          const on = i === 0 ? 1 : Math.max(0, Math.min(1, (mus.intensity - th) / 0.12));
          const g = mus.layers[i];
          g.gain.setTargetAtTime(on, now, 1.2);
          return on === 0 && g.gain.value < 0.003 ? null : g;
        });
      }
      if (now > mus.next + 0.5) mus.next = now + 0.05;   // fell behind (tab was hidden): pick up again
      while (mus.next < now + 0.15) {
        T.play(mus.step, mus.next, sd, L[0], L);
        mus.next += sd;
        mus.step = (mus.step + 1) % (T.bars * 16);
      }
    }, 30);
  }

  SS.audio = A;
})();
