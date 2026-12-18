// Keyboard, mouse and touch input, and the controller that turns it into a
// tank intent (throttle, steer, aim point, fire).
(function () {
  'use strict';
  const SS = globalThis.SS;
  const U = SS.util;
  const DEG = U.DEG;

  // Screen positions of the touch controls, shared by input and renderer.
  // `safe`: the screen's safe-area insets in CSS px (notches, rounded corners, the home
  // bar), so no button sits under them. Zero on ordinary screens.
  const NO_INSETS = { t: 0, r: 0, b: 0, l: 0 };
  function touchLayout(w, h, safe = NO_INSETS) {
    const s = Math.min(1.2, Math.max(0.75, Math.min(w, h) / 420));
    const R = w - safe.r, B = h - safe.b, L = safe.l, T = safe.t;
    return {
      s,
      fire: { x: R - 84 * s, y: B - 94 * s, r: 46 * s },
      attack: { x: R - 84 * s, y: B - 94 * s - 46 * s - 44 * s, r: 28 * s },
      moveHint: { x: L + 104 * s, y: B - 104 * s },
      aimHint: { x: R - 214 * s, y: B - 120 * s },
      stickR: 58 * s,
      menu: { x: L + 10, y: T + 10, w: 40, h: 40 },
      orders: { x: L + 56, y: T + 10, w: 86, h: 40 },
      // One spare button left of FIRE for the battle rules' own action: the Mayhem
      // ability or the low-gravity jump (only one set of rules is active at a time).
      special: { x: R - 84 * s - 98 * s, y: B - 62 * s, r: 30 * s },
    };
  }

  // The screen's safe area, read from a hidden probe padded by env(safe-area-inset-*)
  // (CSS works it out; script can't read env() directly). Read again after a resize.
  let safeArea = null;
  function readSafeArea() {
    if (typeof document === 'undefined' || !document.body || typeof getComputedStyle !== 'function') return NO_INSETS;
    let p = document.getElementById('safe-probe');
    if (!p) {
      p = document.createElement('div');
      p.id = 'safe-probe';
      p.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      document.body.appendChild(p);
    }
    const cs = getComputedStyle(p), px = (v) => parseFloat(v) || 0;
    return { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', () => { safeArea = null; });

  // The battle canvas's size on screen and its safe area, from one place, so the picture
  // and the touch controls can't disagree. The canvas fills the visible screen (100dvh),
  // so on a phone with the address bar showing nothing is stretched or cut off, and a
  // touch lands on the button drawn under it.
  function viewport(canvas) {
    if (!safeArea) safeArea = readSafeArea();
    const win = typeof window !== 'undefined' ? window : { innerWidth: 0, innerHeight: 0 };
    return { w: (canvas && canvas.clientWidth) || win.innerWidth, h: (canvas && canvas.clientHeight) || win.innerHeight, safe: safeArea };
  }

  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.keys = new Set();
      this.mouse = { x: 0, y: 0, down: false, seen: false };
      this.touchMode = false;
      this.move = null;   // { id, ox, oy, x, y }
      this.aim = null;
      this.fireId = null;
      this.pressed = new Set(); // one-shot actions: 'lock', 'menu'
      this.enabled = false;
      this.wheel = 0;           // mouse wheel since the last frame (battle zoom; main.js uses it)
      this.special = null;      // action of the touch button left of FIRE: 'jump' (low gravity), 'ability' (Mayhem), or null

      window.addEventListener('keydown', (e) => {
        if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) this.pressed.add('menu');
        if (!this.enabled) return;
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
        if (!e.repeat && e.code === 'KeyE') this.pressed.add('lock');
        if (!e.repeat && e.code === 'KeyF') this.pressed.add('attack');
        if (!e.repeat && e.code === 'KeyG') this.pressed.add('sendall');
        if (!e.repeat && (e.code === 'ShiftLeft' || e.code === 'ShiftRight')) this.pressed.add('jump');
        if (!e.repeat && e.code === 'KeyQ') this.pressed.add('ability'); // Mayhem: the active ability
        if (!e.repeat && (e.code === 'KeyC' || e.code === 'Tab')) { e.preventDefault(); this.pressed.add('orders'); }
        const stance = { Digit1: 'auto', Digit2: 'push', Digit3: 'hold', Digit4: 'fallback', Digit5: 'follow' }[e.code];
        if (!e.repeat && stance) this.pressed.add('stance:' + stance);
        // Harvest Night's orders: 6 guard generators, 7 hold silos, 8 hunt carriers.
        const horder = { Digit6: 'guardGenerators', Digit7: 'holdSilos', Digit8: 'huntCarriers' }[e.code];
        if (!e.repeat && horder) this.pressed.add('horder:' + horder);
        if (!e.repeat && e.code === 'Space') this.pressed.add('next'); // switch camera while dead
        this.keys.add(e.code);
        this.touchMode = false;
      });
      window.addEventListener('keyup', (e) => this.keys.delete(e.code));
      window.addEventListener('blur', () => this.reset());

      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      // Mouse wheel in battle: zoom the camera (replays have their own wheel zoom).
      canvas.addEventListener('wheel', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.wheel += e.deltaY;
      }, { passive: false });
      canvas.addEventListener('pointerdown', (e) => this.onDown(e));
      // Moves and releases are heard on the whole window, so the aim keeps following the
      // mouse over the team list and a button let go anywhere is let go.
      window.addEventListener('pointermove', (e) => this.onMove(e));
      window.addEventListener('pointerup', (e) => this.onUp(e));
      window.addEventListener('pointercancel', (e) => this.onUp(e));
    }

    reset() {
      this.keys.clear();
      this.mouse.down = false;
      this.mouseButtons = 0;
      this.move = this.aim = null;
      this.fireId = null;
      this.pressed.clear();
    }

    consume(action) {
      const had = this.pressed.has(action);
      this.pressed.delete(action);
      return had;
    }

    pos(e) {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    // The touch controls for the canvas as it is now (size and safe area).
    layout() {
      const v = viewport(this.canvas);
      return touchLayout(v.w, v.h, v.safe);
    }

    inMenuButton(p) {
      const m = this.layout().menu;
      return p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h;
    }

    inOrdersButton(p) {
      const m = this.layout().orders;
      return p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h;
    }

    onDown(e) {
      if (!this.enabled) return;
      const p = this.pos(e);
      if (this.inMenuButton(p)) { this.pressed.add('menu'); e.preventDefault(); return; }
      if (this.inOrdersButton(p)) { this.pressed.add('orders'); e.preventDefault(); return; }
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        this.touchMode = true;
        e.preventDefault();
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        const v = viewport(this.canvas), w = v.w;
        const L = touchLayout(w, v.h, v.safe);
        if (U.dist(p.x, p.y, L.attack.x, L.attack.y) < L.attack.r * 1.2) {
          this.pressed.add('attack');
        } else if (this.special && U.dist(p.x, p.y, L.special.x, L.special.y) < L.special.r * 1.2) {
          this.pressed.add(this.special);
        } else if (U.dist(p.x, p.y, L.fire.x, L.fire.y) < L.fire.r * 1.25) {
          this.fireId = e.pointerId;
        } else if (p.x < w * 0.45) {
          if (!this.move) this.move = { id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
        } else if (!this.aim) {
          this.aim = { id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
        }
        return;
      }
      this.touchMode = false;
      this.mouse.x = p.x; this.mouse.y = p.y; this.mouse.seen = true;
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      this.syncButtons(e, true);
    }

    // Mouse buttons from the full button state every pointer event carries (bit 1 left,
    // bit 2 right). A second button pressed or let go while another is held arrives as a
    // pointermove, not a down or up, so going by e.button lost the lock-on and could
    // leave the gun firing. `live`: a right press now counts as a lock-on.
    syncButtons(e, live) {
      const b = e.buttons || 0, was = this.mouseButtons || 0;
      this.mouse.down = live && !!(b & 1);
      if (live && (b & 2) && !(was & 2)) this.pressed.add('lock');
      this.mouseButtons = b;
    }

    onMove(e) {
      const p = this.pos(e);
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        for (const s of [this.move, this.aim]) {
          if (s && s.id === e.pointerId) {
            s.x = p.x; s.y = p.y;
            // Let the stick base trail the thumb so it never runs out of travel.
            const R = this.layout().stickR;
            const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
            if (d > R * 1.4) { s.ox = s.x - (dx / d) * R * 1.4; s.oy = s.y - (dy / d) * R * 1.4; }
          }
        }
        return;
      }
      this.mouse.x = p.x; this.mouse.y = p.y; this.mouse.seen = true;
      this.syncButtons(e, this.enabled);
    }

    onUp(e) {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        if (this.move && this.move.id === e.pointerId) this.move = null;
        if (this.aim && this.aim.id === e.pointerId) this.aim = null;
        if (this.fireId === e.pointerId) this.fireId = null;
        return;
      }
      this.syncButtons(e, this.enabled);
    }

    stick(which) {
      const s = this[which];
      if (!s) return null;
      const R = this.layout().stickR;
      const dx = s.x - s.ox, dy = s.y - s.oy;
      const d = Math.hypot(dx, dy);
      if (d < 1) return { x: 0, y: 0, mag: 0 };
      return { x: dx / d, y: dy / d, mag: Math.min(1, d / R) };
    }

    key(...codes) {
      return codes.some((c) => this.keys.has(c)) ? 1 : 0;
    }
  }

  class PlayerController {
    constructor(tank, game, input, view, settings) {
      this.tank = tank;
      this.game = game;
      this.input = input;
      this.view = view;
      this.settings = settings;
      this.reverse = false;
      this.lockTarget = null;
      this.autoTarget = null;
      this.aimAngle = tank.angle;
      this.intent = { throttle: 0, steer: 0, aimX: tank.intent.aimX, aimY: tank.intent.aimY, fire: false };
    }

    update() {
      const inp = this.input, t = this.tank, it = this.intent;
      if (!inp.enabled) { it.throttle = 0; it.steer = 0; it.fire = false; return it; }

      // Driving
      if (inp.touchMode) {
        const s = inp.stick('move');
        if (s && s.mag > 0.15) this.stickDrive(s.x, s.y, s.mag);
        else { it.throttle = 0; it.steer = 0; }
      } else if (this.settings.driveMode === 'screen') {
        const vx = inp.key('KeyD', 'ArrowRight') - inp.key('KeyA', 'ArrowLeft');
        const vy = inp.key('KeyS', 'ArrowDown') - inp.key('KeyW', 'ArrowUp');
        if (vx || vy) this.stickDrive(vx, vy, 1);
        else { it.throttle = 0; it.steer = 0; }
      } else {
        it.throttle = inp.key('KeyW', 'ArrowUp') - inp.key('KeyS', 'ArrowDown');
        it.steer = inp.key('KeyD', 'ArrowRight') - inp.key('KeyA', 'ArrowLeft');
      }

      // Aiming and firing
      this.autoTarget = null;
      if (inp.touchMode) {
        const a = inp.stick('aim');
        if (a && a.mag > 0.2) {
          this.aimAngle = Math.atan2(a.y, a.x);
          const snap = this.findEnemy((e) => {
            const d = U.dist(t.x, t.y, e.x, e.y);
            const off = Math.abs(U.angleDiff(Math.atan2(e.y - t.y, e.x - t.x), this.aimAngle));
            return d < SS.sim.SHELL_RANGE - 50 && off < 10 * DEG ? off * 400 + d * 0.2 : null;
          });
          if (snap) this.aimAt(snap);
          else this.aimDir(this.aimAngle, 450);
        } else {
          const auto = this.findEnemy((e) => {
            const d = U.dist(t.x, t.y, e.x, e.y);
            if (d > SS.bot.ENGAGE_RANGE || this.game.map.segBlocked(t.x, t.y, e.x, e.y)) return null; // touch auto-aim: as far as bots engage (940 px)
            // Harvest Night: a screaming Screamer, then a nearby Bomber, then a carrier.
            return this.game.harvest ? d - this.game.harvest.aimBonus(e, t) : d;
          });
          if (auto) { this.autoTarget = auto; this.aimAt(auto); this.aimAngle = Math.atan2(auto.y - t.y, auto.x - t.x); }
          else this.aimDir(this.aimAngle, 450);
        }
        it.fire = inp.fireId !== null;
      } else {
        const w = this.view.screenToWorld(inp.mouse.x, inp.mouse.y);
        if (inp.consume('lock')) {
          if (this.lockTarget) this.lockTarget = null;
          else this.lockTarget = this.lockPick(w);
        }
        const lt = this.lockTarget;
        if (lt && lt.alive && this.game.isSpotted(lt, t.team)) this.aimAt(lt);
        else {
          this.lockTarget = null;
          if (inp.mouse.seen) { it.aimX = w.x; it.aimY = w.y; }
        }
        it.fire = inp.mouse.down || inp.key('Space') === 1;
      }
      return it;
    }

    // Lock-on: the spotted enemy under the cursor, or else the one closest to the
    // direction you're pointing, within gun range, even if it's off screen (its
    // arrow is at the screen edge). Bots can shoot anything their team spots, so you can too.
    lockPick(w) {
      const t = this.tank;
      const under = this.findEnemy((e) => {
        const d = U.dist(w.x, w.y, e.x, e.y);
        return d < 160 ? d : null;
      });
      if (under) return under;
      const aim = Math.atan2(w.y - t.y, w.x - t.x);
      return this.findEnemy((e) => {
        const d = U.dist(t.x, t.y, e.x, e.y);
        if (d > SS.sim.SHELL_RANGE) return null;
        const off = Math.abs(U.angleDiff(Math.atan2(e.y - t.y, e.x - t.x), aim));
        return off < 20 * DEG ? off * 600 + d * 0.1 : null;
      });
    }

    findEnemy(score) {
      const g = this.game, t = this.tank;
      let best = null, bestS = Infinity;
      for (const e of g.tanks) {
        if (!e.alive || e.team === t.team || !g.isSpotted(e, t.team)) continue;
        const s = score(e);
        if (s !== null && s < bestS) { bestS = s; best = e; }
      }
      return best;
    }

    aimAt(e) {
      const t = this.tank;
      const flight = U.dist(t.x, t.y, e.x, e.y) / t.def.shellSpeed;
      this.intent.aimX = e.x + e.vx * flight;
      this.intent.aimY = e.y + e.vy * flight;
    }

    aimDir(angle, d) {
      this.intent.aimX = this.tank.x + Math.cos(angle) * d;
      this.intent.aimY = this.tank.y + Math.sin(angle) * d;
    }

    // Stick or screen-relative keys: point the hull where the stick points,
    // reversing when the stick points behind. A light push only turns the hull,
    // which is how you angle your armour on a phone.
    stickDrive(vx, vy, mag) {
      const t = this.tank, it = this.intent;
      const desired = Math.atan2(vy, vx);
      const fwd = U.angleDiff(desired, t.angle);
      const ad = Math.abs(fwd);
      if (this.reverse) { if (ad < 95 * DEG) this.reverse = false; }
      else if (ad > 125 * DEG) this.reverse = true;
      if (mag < 0.4 && this.input.touchMode) {
        it.throttle = 0;
        it.steer = ad < 2 * DEG ? 0 : U.clamp(fwd * 3, -1, 1);
        return;
      }
      if (this.reverse) {
        const back = U.angleDiff(desired + Math.PI, t.angle);
        it.steer = U.clamp(back * 3, -1, 1);
        it.throttle = -(Math.abs(back) < 50 * DEG ? 1 : 0.3) * mag;
      } else {
        // Keep full throttle through gentle turns and ease off smoothly on sharp ones,
        // rather than stopping to pivot.
        it.steer = U.clamp(fwd * 3, -1, 1);
        const keep = ad <= 50 * DEG ? 1 : U.clamp(1 - (ad - 50 * DEG) / (120 * DEG), 0.45, 1);
        it.throttle = keep * mag;
      }
    }
  }

  SS.touchLayout = touchLayout;
  SS.viewport = viewport;
  SS.Input = Input;
  SS.PlayerController = PlayerController;
})();
