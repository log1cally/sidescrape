// The tutorial (22 Nov 2026): you drive a Warden along Holloway Crossing's centre lane and
// learn the game one thing at a time, by doing it: driving, aiming and firing, reloading and
// the aim circle, armour (a front too thick to get through, so you find the side), hiding in
// a bush, locking on to a far enemy, hitting it on the move, and capturing a base.
//
// It's an ordinary 3 v 3 battle set up for teaching, with nothing in the battle code changed:
// every other tank's controller holds still and never fires (your two teammates wait at your
// base), the enemy tanks are targets that step out one at a time, no squad brains or radio,
// and an hour on the clock. Each step watches the battle (where you are, the hits, whether
// you're in a bush, your lock-on, the capture bar) and moves on when you've done it; Skip
// moves on anyway. Nothing is recorded: no replay, no stats, no credits.
//   SS.Tutorial.makeGame()          the battle
//   new SS.Tutorial(game, ctl)      the guide; main.js calls update(events) every frame
//   drawWorld(ctx, renderer)        its markers, drawn by render.js over the battle
(function () {
  'use strict';
  const SS = globalThis.SS;
  const U = SS.util;
  const TAU = Math.PI * 2;

  // Holloway Crossing (3000 x 2000): your base is on the left, the enemy's on the right, and
  // the centre lane runs between them.
  const PLACE = {
    start: { x: 430, y: 1000, angle: 0 },
    drive: { x: 800, y: 945 },
    a: { x: 1230, y: 940, angle: Math.PI / 2 },   // side on to you
    b: { x: 1530, y: 1000, angle: Math.PI },      // facing you
    c: { x: 2290, y: 700, angle: Math.PI },
    park: [{ x: 2950, y: 90 }, { x: 2950, y: 1910 }, { x: 2960, y: 1000 }],   // targets wait here, out of sight
  };
  const TARGETS = [
    { def: 'kestrel', name: 'Target 1' },   // a light tank: thin armour everywhere
    { def: 'hammer', name: 'Target 2' },    // a tank destroyer: 140 mm in front, more than a Warden's gun gets through
    { def: 'ironside', name: 'Target 3' },  // far away, for locking on; it only needs to be hit
  ];
  const ME = 'warden';

  // Every other tank: still, never firing; the targets keep their guns on you, except a tank
  // destroyer, whose gun is fixed: it would turn its whole hull to follow you, and you could
  // never get round to its side. It looks straight ahead.
  const idle = (t, game) => ({
    update() {
      const p = game.player, look = t.team !== p.team && p.alive && t.def.cls !== 'td';
      return { throttle: 0, steer: 0, aimX: look ? p.x : t.x + Math.cos(t.angle) * 300, aimY: look ? p.y : t.y + Math.sin(t.angle) * 300, fire: false };
    },
  });
  function put(t, at) {
    t.x = at.x; t.y = at.y;
    if (at.angle != null) t.angle = at.angle;
    t.vel = 0; t.vx = 0; t.vy = 0; t.turnRate = 0;
  }
  function setDef(t, id) {
    const d = SS.data.tankById[id];
    t.def = d; t.hp = d.hp; t.disp = d.disp * 3; t.ammo = d.magazine || 0; t.fuel = d.fuel || 0;
  }

  // ---- The steps ------------------------------------------------------------------------------
  // text: [mouse and keyboard, touch]; enter: set up when the step starts; done: true when
  // you've done it; mark: what to circle ({ x, y, r, kind }); skip: tidy up when skipped.
  const STEPS = [
    {
      id: 'drive', title: 'Drive',
      text: ['Drive to the yellow marker. <kbd>W</kbd> and <kbd>S</kbd> drive forwards and back; <kbd>A</kbd> and <kbd>D</kbd> turn your tank.',
        'Drive to the yellow marker with the left stick.'],
      done: (T) => U.dist(T.me.x, T.me.y, PLACE.drive.x, PLACE.drive.y) < 80,
      mark: () => ({ x: PLACE.drive.x, y: PLACE.drive.y, r: 60, kind: 'go' }),
      skip: (T) => put(T.me, { ...PLACE.drive, angle: 0 }),
    },
    {
      id: 'fire', title: 'Aim and fire',
      text: ['Your gun follows the mouse. Put the aim marker on the red tank and <b>click</b> to fire.',
        'Drag the right stick to aim at the red tank, then press <b>FIRE</b>.'],
      enter: (T) => T.bring(0, PLACE.a),
      done: (T) => T.hits[0] > 0,
      mark: (T) => T.ring(0),
    },
    {
      id: 'destroy', title: 'Reload, then aim',
      text: ['Your gun reloads after each shot (the ring round the aim marker). Shots land closest once the aim circle has shrunk, so <b>stop, wait a moment, then fire</b>. Destroy the target.',
        'Your gun reloads after each shot (the ring round the aim marker). Shots land closest once the aim circle has shrunk, so <b>stop, wait a moment, then fire</b>. Destroy the target.'],
      done: (T) => !T.targets[0].alive,
      mark: (T) => T.ring(0),
      skip: (T) => T.kill(0),
    },
    {
      id: 'armour', title: 'Armour',
      text: ['This tank destroyer\'s front is too thick for your gun: shells there bounce off, and the aim marker turns <span class="tut-red">red</span>. <b>Drive round until you can see its side</b>, where the marker turns <span class="tut-green">green</span>, and fire.',
        'This tank destroyer\'s front is too thick for your gun: shells there bounce off, and the aim marker turns <span class="tut-red">red</span>. <b>Drive round until you can see its side</b>, where the marker turns <span class="tut-green">green</span>, and fire.'],
      enter: (T) => { T.bring(1, PLACE.b); T.targets[1].hp = 1; },   // one shot through the armour finishes it
      done: (T) => !T.targets[1].alive,
      mark: (T) => T.ring(1),
      skip: (T) => T.kill(1),
    },
    {
      id: 'bush', title: 'Hide in a bush',
      text: ['Bushes hide you. Drive into the circled bush and <b>stop</b>: enemies can only see you there from much closer, until you fire.',
        'Bushes hide you. Drive into the circled bush and <b>stop</b>: enemies can only see you there from much closer, until you fire.'],
      enter: (T) => { T.bush = T.nearestBush(); },
      done: (T) => T.me.inBush && T.me.stillTime > 1,
      mark: (T) => (T.bush ? { x: T.bush.x, y: T.bush.y, r: T.bush.r + 14, kind: 'bush' } : null),
      skip: (T) => { if (T.bush) put(T.me, { x: T.bush.x, y: T.bush.y }); },
    },
    {
      id: 'lock', title: 'Lock on', mouseOnly: true,
      text: ['A teammate has spotted an enemy far away: its <b>arrow</b> is at the edge of the screen. Point towards it and press <kbd>E</kbd> (or <b>right-click</b>) to lock on.', ''],
      enter: (T) => T.bring(2, PLACE.c),
      done: (T) => T.ctl.lockTarget === T.targets[2],
      mark: (T) => T.ring(2),
    },
    {
      id: 'hit', title: 'Hit it on the move',
      text: ['Locked on, your gun follows the target by itself, even while you drive. Get within range and <b>hit it once</b>. (<kbd>E</kbd> again lets go.)',
        'On a touch screen your gun aims at the nearest enemy by itself. A teammate has spotted one far away: drive within range and <b>hit it once</b>.'],
      enter: (T) => T.bring(2, PLACE.c),
      done: (T) => T.hits[2] > 0,
      mark: (T) => T.ring(2),
    },
    {
      id: 'capture', title: 'Capture the base',
      text: ['You win a battle by destroying every enemy, or by capturing their base. Drive into the <b>red circle</b> and stay inside until the capture bar is full (it\'s quick in the tutorial).',
        'You win a battle by destroying every enemy, or by capturing their base. Drive into the <b>red circle</b> and stay inside until the capture bar is full (it\'s quick in the tutorial).'],
      // In a battle one tank alone takes 90 s; here it takes about 6 (see update), and
      // filling the bar wins the battle.
      boostCapture: true,
      done: (T) => T.game.cap[1] >= 100 || (T.game.result && T.game.result.reason === 'captured'),
      mark: (T) => { const b = T.game.map.bases[1]; return { x: b.x, y: b.y, r: b.r + 10, kind: 'base' }; },
    },
  ];

  class Tutorial {
    // The battle: a Warden, two teammates at your base, three targets parked out of sight.
    static makeGame() {
      const g = new SS.Game({
        seed: 2026, mode: 'team', teamSize: 3, mapId: 'holloway', composition: 'balanced', playerTankId: ME,
        difficulty: 'easy', allyDifficulty: 'easy', rules: 'standard', weather: 'clear', timeOfDay: 'day', recordEvents: true,
      });
      g.squads = null;          // no squad brains, radio or orders
      g.battleTime = 3600;
      g.tutorial = true;
      put(g.player, PLACE.start);
      g.player.intent.aimX = PLACE.start.x + 300;
      g.player.intent.aimY = PLACE.start.y;
      const foes = g.tanks.filter((t) => t.team === 1);
      foes.forEach((t, i) => {
        setDef(t, TARGETS[i].def);
        t.name = TARGETS[i].name;
        put(t, { ...PLACE.park[i], angle: Math.PI });
      });
      // The practice target dies to two shots through its armour, however the damage rolls.
      foes[0].hp = Math.round(SS.data.tankById[ME].dmg * 1.5);
      // The armour lesson's tank destroyer: its own copy with a 250 mm front, which no
      // Warden shell gets through from any angle (the marker shows red, not amber: the real
      // Hammer's 140 mm is only just more than the Warden's 135 mm, and shells vary by 10%).
      // Its 50 mm sides stay as they are, green from the side.
      const h = foes[1].def;
      foes[1].def = { ...h, armour: { ...h.armour, front: 250 } };
      foes[2].hp = 50000;       // the far target only needs hitting
      for (const t of g.tanks) if (t !== g.player) t.controller = idle(t, g);
      return g;
    }

    constructor(game, ctl, touch = false) {
      this.game = game;
      this.ctl = ctl;
      this.me = game.player;
      this.touch = touch;
      this.targets = game.tanks.filter((t) => t.team === 1);
      this.active = new Set();      // targets that have stepped out
      this.hits = [0, 0, 0];        // your hits on each target
      this.steps = STEPS.filter((s) => !(touch && s.mouseOnly));
      this.i = -1;
      this.doneAt = null;           // when the current step was done (a moment's tick before the next)
      this.finished = false;
      this.next();
    }

    get step() { return this.steps[this.i] || null; }
    get number() { return Math.min(this.i + 1, this.steps.length); }
    get count() { return this.steps.length; }
    text(s = this.step) { return s ? s.text[this.touch ? 1 : 0] || s.text[0] : ''; }

    next() {
      this.i++;
      this.doneAt = null;
      if (this.i >= this.steps.length) { this.finished = true; return; }
      if (this.step.enter) this.step.enter(this);
      this.changed = true;
    }

    // Skip: do whatever the step needed, then go on.
    skip() {
      if (this.finished) return;
      if (this.step.skip) this.step.skip(this);
      this.next();
    }

    // A target steps out (it only needs placing once).
    bring(k, at) {
      const t = this.targets[k];
      if (this.active.has(k)) return;
      this.active.add(k);
      if (t.alive) put(t, at);
    }
    kill(k) {
      const t = this.targets[k];
      if (!t.alive) return;
      t.hp = 0; t.alive = false; t.deathTime = this.game.time; t.killer = this.me;
      this.game.deathOrder && this.game.deathOrder.push(t);
    }
    ring(k) {
      const t = this.targets[k];
      return t.alive ? { x: t.x, y: t.y, r: t.def.len * 0.75 + 14, kind: 'target' } : null;
    }
    nearestBush() {
      let best = null, bd = Infinity;
      for (const b of this.game.map.bushes) {
        if (b.r < 28) continue;
        const d = U.dist(b.x, b.y, this.me.x, this.me.y);
        if (d < bd) { bd = d; best = b; }
      }
      return best;
    }

    // Every frame, with the battle's events since the last one. Returns true when the
    // whole tutorial is done.
    update(events) {
      const g = this.game;
      for (const e of events) {
        if (e.type === 'hit' && e.shooter === this.me) {
          const k = this.targets.indexOf(e.target);
          if (k >= 0) this.hits[k]++;
        }
      }
      // The targets that are out are always in sight (a teammate is spotting them); the
      // ones still waiting are never seen.
      this.targets.forEach((t, k) => {
        if (!t.alive) return;
        if (this.active.has(k)) t.spottedUntil[0] = Math.max(t.spottedUntil[0], g.time + 0.5);
        else t.spottedUntil[0] = -99;
      });
      if (this.finished) return true;
      // The capture step: inside the enemy base, the bar fills about 15 times as fast.
      const dt = Math.max(0, g.time - (this.lastTime == null ? g.time : this.lastTime));
      this.lastTime = g.time;
      const base = g.map.bases[1];
      if (this.step.boostCapture && this.me.alive && !g.result && U.dist(this.me.x, this.me.y, base.x, base.y) < base.r) this.me.capPts += 15 * dt;
      if (this.doneAt === null && this.step.done(this)) {
        this.doneAt = g.time;
        this.changed = true;
        if (SS.audio && SS.audio.play) SS.audio.play('click', 0.7);
      }
      if (this.doneAt !== null && g.time - this.doneAt > 1.3) this.next();
      return this.finished;
    }

    // Markers over the battle: a pulsing ring on what this step is about, and an arrow by
    // your tank pointing to it when it's far off.
    drawWorld(ctx, R) {
      const s = this.step;
      if (!s || this.finished) return;
      const m = s.mark && s.mark(this);
      if (!m) return;
      const t = R.uiNow || 0, pulse = 0.5 + 0.5 * Math.sin(t * 5), z = R.cam.zoom || 1;
      const col = { go: '255,212,90', target: '255,110,90', bush: '130,230,120', base: '255,110,90' }[m.kind] || '255,212,90';
      ctx.save();
      ctx.lineWidth = 3 / z;
      ctx.strokeStyle = `rgba(${col},${0.55 + 0.4 * pulse})`;
      ctx.setLineDash(m.kind === 'bush' || m.kind === 'base' ? [12 / z, 8 / z] : []);
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r + pulse * 6, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      if (m.kind === 'go') {
        ctx.fillStyle = `rgba(${col},0.18)`;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, TAU); ctx.fill();
        // A bouncing arrow over the spot.
        const ay = m.y - m.r - 18 - pulse * 10;
        ctx.fillStyle = `rgba(${col},0.95)`;
        ctx.beginPath(); ctx.moveTo(m.x, ay + 16); ctx.lineTo(m.x - 12, ay); ctx.lineTo(m.x + 12, ay); ctx.closePath(); ctx.fill();
      }
      if (this.doneAt !== null) {
        ctx.fillStyle = 'rgba(122,211,107,0.9)';
        ctx.font = `bold ${Math.round(30 / z)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', m.x, m.y - m.r - 26 / z);
      }
      // Far away: a chevron 70 px from your tank, pointing at it.
      const me = this.me, d = U.dist(me.x, me.y, m.x, m.y);
      if (me.alive && d > 320) {
        const a = Math.atan2(m.y - me.y, m.x - me.x), r0 = 62 / Math.max(0.6, z);
        ctx.translate(me.x + Math.cos(a) * r0, me.y + Math.sin(a) * r0);
        ctx.rotate(a);
        const k = 1 / Math.max(0.6, z);
        ctx.fillStyle = `rgba(${col},${0.7 + 0.3 * pulse})`;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 2 * k;
        ctx.beginPath(); ctx.moveTo(14 * k, 0); ctx.lineTo(-6 * k, -11 * k); ctx.lineTo(-1 * k, 0); ctx.lineTo(-6 * k, 11 * k); ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }

  Tutorial.STEPS = STEPS;
  Tutorial.PLACE = PLACE;
  SS.Tutorial = Tutorial;
})();
