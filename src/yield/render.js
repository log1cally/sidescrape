// Harvest Night's look: the Yield's sprites (cream-and-rust machines with amber
// eyes and the Network's white stencil, pale grown things with a green glow),
// death animations, telegraphs on the ground, the base, light, acid, the HUD
// (wave bar, base panel, boss bar, forecast, field notes), nameplates, the
// minimap layer and the sound cues. All drawn in code. Adds methods to
// SS.Renderer; nothing here runs until a Harvest Night battle is drawn.
(function () {
  'use strict';
  const SS = globalThis.SS;
  if (!SS.Renderer) return;
  const U = SS.util, D = SS.yieldData, C = D.LOOK;
  const TAU = U.TAU;
  const R = SS.Renderer.prototype;
  const RR = SS.render;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const GROWN = new Set(['hive', 'pod']);

  // ---- Small shared parts ------------------------------------------------------------

  function eye(ctx, x, y, r, flash) {
    ctx.fillStyle = flash ? 'rgba(255,255,255,0.45)' : 'rgba(255,177,46,0.35)';
    ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, TAU); ctx.fill();
    ctx.fillStyle = flash ? '#ffffff' : C.eye;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }

  // The Network's mark: a small open hexagon with a bar through it.
  function stencil(ctx, x, y, s) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(0.8, s * 0.22);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * TAU) / 6 + Math.PI / 6;
      const px = x + Math.cos(a) * s, py = y + Math.sin(a) * s;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.moveTo(x, y - s * 0.6); ctx.lineTo(x, y + s * 0.6);
    ctx.stroke();
  }

  function shadow(ctx, w, h, off = 3) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(off, off + 1, w / 2, h / 2, 0, 0, TAU); ctx.fill();
  }

  function rr(ctx, x, y, w, h, r) { RR.roundRect(ctx, x, y, w, h, r); }

  function crateIcon(ctx, x, y, s) {
    ctx.fillStyle = '#9a6a35';
    ctx.strokeStyle = '#4a2f14';
    ctx.lineWidth = 1.2;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
    ctx.strokeRect(x - s / 2, y - s / 2, s, s);
    ctx.beginPath(); ctx.moveTo(x - s / 2, y - s / 2); ctx.lineTo(x + s / 2, y + s / 2); ctx.moveTo(x + s / 2, y - s / 2); ctx.lineTo(x - s / 2, y + s / 2); ctx.stroke();
  }

  // ---- Role sprites ------------------------------------------------------------------
  // Each draws in the unit's frame (+x forward), L long and W wide, with `st`:
  // { now, windup (0..1 or -1), active, dead (0..1 death pose), elite, ... }.

  const SPRITES = {
    rusher(ctx, L, W, st) {
      const spin = st.now * (st.windup >= 0 ? 60 : 30) + st.seed;
      const arm = L * 0.46;
      shadow(ctx, L * 1.1, W * 1.1, 6);
      ctx.strokeStyle = L_RUST(st);
      ctx.lineWidth = L * 0.12;
      ctx.beginPath();
      for (const a of [0.785, 2.356, -0.785, -2.356]) { ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * arm, Math.sin(a) * arm); }
      ctx.stroke();
      for (const a of [0.785, 2.356, -0.785, -2.356]) {
        const x = Math.cos(a) * arm, y = Math.sin(a) * arm;
        ctx.fillStyle = 'rgba(230,217,184,0.30)';
        ctx.beginPath(); ctx.arc(x, y, L * 0.24, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(40,35,30,0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(spin) * L * 0.22, y + Math.sin(spin) * L * 0.22);
        ctx.lineTo(x - Math.cos(spin) * L * 0.22, y - Math.sin(spin) * L * 0.22);
        ctx.stroke();
      }
      // The spray boom drops (swings forward) for the lunge.
      const boom = L * (st.windup >= 0 || st.active ? 0.5 : 0.34);
      ctx.strokeStyle = C.metal;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(boom, -W * 0.42); ctx.lineTo(boom, W * 0.42); ctx.moveTo(L * 0.12, 0); ctx.lineTo(boom, 0); ctx.stroke();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, L * 0.24, 0, TAU); ctx.fill(); ctx.stroke();
      eye(ctx, L * 0.15, 0, 1.8, st.windup >= 0);
      stencil(ctx, -L * 0.05, 0, 2.2);
    },
    brute(ctx, L, W, st) {
      shadow(ctx, L, W, 5);
      ctx.fillStyle = C.tyre;
      rr(ctx, -L / 2, -W / 2, L * 0.82, W * 0.24, 3); ctx.fill();
      rr(ctx, -L / 2, W / 2 - W * 0.24, L * 0.82, W * 0.24, 3); ctx.fill();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-L / 2 + 2, -W * 0.36); ctx.lineTo(L * 0.22, -W * 0.3); ctx.lineTo(L * 0.22, W * 0.3); ctx.lineTo(-L / 2 + 2, W * 0.36);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.fillRect(-L * 0.3, -W * 0.3, L * 0.08, W * 0.6);
      ctx.fillStyle = '#3a3a36';
      rr(ctx, -L * 0.12, -W * 0.18, L * 0.2, W * 0.36, 2); ctx.fill();
      // The loader bucket: raised (forward, teeth showing) in the wind-up; falls off on death.
      const up = st.windup >= 0 ? 1 : 0;
      const drop = st.dead > 0 ? st.dead * 10 : 0;
      ctx.save();
      ctx.translate(L * 0.24 + up * 5 + drop, drop * 0.6);
      if (st.dead > 0) ctx.rotate(st.dead * 0.6);
      ctx.fillStyle = up ? '#c06a3a' : C.rust;
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -W * 0.56); ctx.lineTo(L * 0.26, -W * 0.56); ctx.lineTo(L * 0.3, -W * 0.48); ctx.lineTo(L * 0.3, W * 0.48); ctx.lineTo(L * 0.26, W * 0.56); ctx.lineTo(0, W * 0.56); ctx.lineTo(L * 0.08, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ddd4c0';
      for (let k = -2; k <= 2; k++) ctx.fillRect(L * 0.29, k * W * 0.2 - 1.5, 3 + up * 2, 3);
      ctx.restore();
      eye(ctx, L * 0.15, -W * 0.15, 1.8, st.windup >= 0);
      eye(ctx, L * 0.15, W * 0.15, 1.8, st.windup >= 0);
      stencil(ctx, -L * 0.32, 0, 2.6);
      if (st.vent) {
        // Stunned: the rear vent is open.
        ctx.fillStyle = `rgba(255,${120 + 60 * Math.sin(st.now * 12)},40,0.9)`;
        ctx.fillRect(-L / 2 + 1, -W * 0.2, 4, W * 0.4);
      }
    },
    spitter(ctx, L, W, st) {
      shadow(ctx, L, W, 5);
      ctx.fillStyle = C.tyre;
      for (const [x, y] of [[L * 0.32, -W / 2], [L * 0.32, W / 2], [-L * 0.32, -W / 2], [-L * 0.32, W / 2]]) { ctx.beginPath(); ctx.ellipse(x, y, 5, 3, 0, 0, TAU); ctx.fill(); }
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.4;
      rr(ctx, -L / 2, -W * 0.34, L, W * 0.68, 3); ctx.fill(); ctx.stroke();
      // The tall tank: it bursts green on death.
      const burst = st.dead > 0;
      ctx.fillStyle = burst ? `rgba(155,225,90,${0.8 - st.dead * 0.6})` : '#7f8f52';
      ctx.strokeStyle = C.rustDark;
      ctx.beginPath(); ctx.arc(-L * 0.12, 0, burst ? W * (0.45 + st.dead * 0.5) : W * 0.42, 0, TAU); ctx.fill(); if (!burst) ctx.stroke();
      ctx.fillStyle = 'rgba(200,255,150,0.35)';
      ctx.beginPath(); ctx.arc(-L * 0.18, -W * 0.12, W * 0.14, 0, TAU); ctx.fill();
      // The nozzle arm swings up (forward and out) to lob.
      const lift = st.windup >= 0 ? 0.75 : 0.35;
      ctx.strokeStyle = C.metal;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-L * 0.1, 0); ctx.lineTo(L * (0.2 + lift * 0.35), -W * 0.05); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.beginPath(); ctx.arc(L * (0.2 + lift * 0.35), -W * 0.05, 3, 0, TAU); ctx.fill();
      eye(ctx, L * 0.42, W * 0.18, 1.6, st.windup >= 0);
      stencil(ctx, L * 0.25, W * 0.16, 2);
    },
    bomber(ctx, L, W, st) {
      shadow(ctx, L, W, 4);
      ctx.fillStyle = C.rust;
      ctx.beginPath(); ctx.moveTo(-L / 2, -W / 2); ctx.lineTo(-L * 0.2, -W * 0.25); ctx.lineTo(-L * 0.2, W * 0.25); ctx.lineTo(-L / 2, W / 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.2;
      rr(ctx, -L * 0.4, -W * 0.32, L * 0.85, W * 0.64, W * 0.3); ctx.fill(); ctx.stroke();
      // The fuel cell flashes faster near its target, red in the wind-up.
      const rate = st.windup >= 0 ? 14 : st.close ? 7 : 2.5;
      const on = Math.sin(st.now * rate + st.seed) > 0;
      ctx.fillStyle = st.windup >= 0 ? (on ? '#ff3a2a' : '#7a1a10') : on ? '#ffe06a' : '#b07a2a';
      ctx.beginPath(); ctx.arc(0, 0, W * 0.24, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,220,120,0.25)';
      ctx.beginPath(); ctx.arc(0, 0, W * 0.5, 0, TAU); ctx.fill();
      eye(ctx, L * 0.36, 0, 1.4, st.windup >= 0);
      stencil(ctx, -L * 0.26, 0, 1.6);
    },
    screamer(ctx, L, W, st) {
      // A mast on three legs; the legs step as it walks; it topples on death.
      shadow(ctx, L * 0.8, W * 0.8, 8);
      const walk = Math.sin(st.now * 9 + st.seed) * 0.15 * (st.moving ? 1 : 0);
      ctx.strokeStyle = C.metal;
      ctx.lineWidth = 2;
      ctx.beginPath();
      const legs = [[0.9 + walk, 1], [-0.9 - walk, 1], [Math.PI, 1.1]];
      for (const [a] of legs) { ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * L * 0.55, Math.sin(a) * L * 0.55); }
      ctx.stroke();
      ctx.fillStyle = C.rustDark;
      for (const [a] of legs) { ctx.beginPath(); ctx.arc(Math.cos(a) * L * 0.55, Math.sin(a) * L * 0.55, 2.4, 0, TAU); ctx.fill(); }
      if (st.dead > 0) {
        ctx.strokeStyle = C.creamDark;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L * 0.9 * st.dead, W * 0.3 * st.dead); ctx.stroke();
      }
      // The horn on top flares open in the scream.
      const open = st.windup >= 0 ? 1 : 0;
      ctx.fillStyle = open ? '#ffd7a0' : L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-L * 0.05, -W * 0.12); ctx.lineTo(L * (0.42 + open * 0.08), -W * (0.3 + open * 0.25)); ctx.lineTo(L * (0.42 + open * 0.08), W * (0.3 + open * 0.25)); ctx.lineTo(-L * 0.05, W * 0.12);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.beginPath(); ctx.arc(0, 0, W * 0.26, 0, TAU); ctx.fill();
      eye(ctx, 0, 0, 1.8, open);
      stencil(ctx, -L * 0.22, 0, 1.6);
    },
    sapper(ctx, L, W, st) {
      shadow(ctx, L, W, 4);
      ctx.fillStyle = C.tyre;
      rr(ctx, -L / 2, -W / 2, L * 0.62, W * 0.22, 2); ctx.fill();
      rr(ctx, -L / 2, W / 2 - W * 0.22, L * 0.62, W * 0.22, 2); ctx.fill();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.4;
      rr(ctx, -L * 0.45, -W * 0.36, L * 0.62, W * 0.72, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.fillRect(-L * 0.3, -W * 0.36, L * 0.1, W * 0.72);
      // One large drill; it spins while drilling and seizes on death.
      const spin = st.dead > 0 ? 0 : st.now * (st.drilling ? 30 : 4);
      ctx.fillStyle = '#9a958a';
      ctx.strokeStyle = '#4a463f';
      ctx.beginPath(); ctx.moveTo(L * 0.15, -W * 0.3); ctx.lineTo(L * 0.55, 0); ctx.lineTo(L * 0.15, W * 0.3); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.save();
      ctx.beginPath(); ctx.moveTo(L * 0.15, -W * 0.3); ctx.lineTo(L * 0.55, 0); ctx.lineTo(L * 0.15, W * 0.3); ctx.closePath(); ctx.clip();
      ctx.strokeStyle = 'rgba(60,55,48,0.8)';
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 5; k++) {
        const x = L * 0.15 + (((k * 9 + spin * 6) % 45) / 45) * L * 0.4;
        ctx.beginPath(); ctx.moveTo(x, -W * 0.32); ctx.lineTo(x + 5, W * 0.32); ctx.stroke();
      }
      ctx.restore();
      eye(ctx, L * 0.08, -W * 0.18, 1.5, st.windup >= 0);
      eye(ctx, L * 0.08, W * 0.18, 1.5, st.windup >= 0);
      stencil(ctx, -L * 0.18, 0, 2.2);
    },
    lurker(ctx, L, W, st) {
      // Low and flat, collapsing flatter on death.
      const flat = 1 - (st.dead > 0 ? st.dead * 0.35 : 0);
      shadow(ctx, L, W * 0.8, 2);
      ctx.strokeStyle = C.metal;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const x of [-0.3, 0.05, 0.3]) for (const s of [-1, 1]) { ctx.moveTo(L * x, 0); ctx.lineTo(L * (x - 0.08), s * W * 0.55 * flat); }
      ctx.stroke();
      ctx.fillStyle = '#b7aa86';
      ctx.strokeStyle = '#5a4a2c';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 0, L * 0.45, W * 0.34 * flat, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.beginPath(); ctx.ellipse(-L * 0.2, 0, L * 0.12, W * 0.2 * flat, 0, 0, TAU); ctx.fill();
      // The harpoon spine retracts before the shot.
      const back = st.windup >= 0 ? -L * 0.12 : 0;
      ctx.strokeStyle = '#d9d2c0';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-L * 0.4, 0); ctx.lineTo(L * 0.62 + back, 0); ctx.stroke();
      ctx.fillStyle = '#d9d2c0';
      ctx.beginPath(); ctx.moveTo(L * 0.7 + back, 0); ctx.lineTo(L * 0.58 + back, -4); ctx.lineTo(L * 0.58 + back, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.eye;
      ctx.fillRect(L * 0.28, -1, 6, 2);
      stencil(ctx, -L * 0.02, W * 0.12, 1.8);
    },
    shieldbearer(ctx, L, W, st) {
      shadow(ctx, L, W, 5);
      ctx.fillStyle = C.tyre;
      rr(ctx, -L / 2, -W * 0.3, L * 0.8, W * 0.16, 2); ctx.fill();
      rr(ctx, -L / 2, W * 0.14, L * 0.8, W * 0.16, 2); ctx.fill();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.4;
      rr(ctx, -L / 2 + 2, -W * 0.16, L * 0.75, W * 0.32, 3); ctx.fill(); ctx.stroke();
      eye(ctx, L * 0.12, 0, 1.8, st.windup >= 0);
      stencil(ctx, -L * 0.28, 0, 2.2);
      // The curved blade (it drops forward on death).
      const drop = st.dead > 0 ? st.dead * 8 : 0;
      const R0 = L * 0.62, cx = L * 0.5 - R0 + 6 + drop;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#6d4026';
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(cx, 0, R0, -0.87, 0.87); ctx.stroke();
      ctx.strokeStyle = st.spark > 0 ? '#fff6d0' : '#cfc6b0';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(cx, 0, R0 - 1, -0.85, 0.85); ctx.stroke();
      ctx.strokeStyle = 'rgba(80,60,40,0.6)';
      ctx.lineWidth = 1;
      for (const a of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (R0 - 4), Math.sin(a) * (R0 - 4)); ctx.lineTo(cx + Math.cos(a) * (R0 + 2), Math.sin(a) * (R0 + 2)); ctx.stroke(); }
    },
    burrower(ctx, L, W, st) {
      // A cone-nosed auger; it sinks half under on death.
      if (st.dead > 0) ctx.globalAlpha *= 1 - st.dead * 0.5;
      shadow(ctx, L, W, 4);
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 1.4;
      rr(ctx, -L / 2, -W * 0.36, L * 0.6, W * 0.72, W * 0.3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      ctx.fillRect(-L * 0.3, -W * 0.36, L * 0.08, W * 0.72);
      const spin = st.now * 20;
      ctx.fillStyle = '#a89f8c';
      ctx.beginPath(); ctx.moveTo(L * 0.1, -W * 0.38); ctx.lineTo(L * 0.52, 0); ctx.lineTo(L * 0.1, W * 0.38); ctx.closePath(); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.moveTo(L * 0.1, -W * 0.38); ctx.lineTo(L * 0.52, 0); ctx.lineTo(L * 0.1, W * 0.38); ctx.closePath(); ctx.clip();
      ctx.strokeStyle = 'rgba(60,55,48,0.85)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 5; k++) {
        const x = L * 0.1 + (((k * 8 + spin * 4) % 40) / 40) * L * 0.42;
        ctx.beginPath(); ctx.moveTo(x - 4, -W * 0.4); ctx.lineTo(x + 4, W * 0.4); ctx.stroke();
      }
      ctx.restore();
      eye(ctx, -L * 0.05, -W * 0.18, 1.5, st.windup >= 0);
      stencil(ctx, -L * 0.18, W * 0.12, 1.8);
    },
    hive(ctx, L, W, st) {
      const pulse = 1 + Math.sin(st.now * 3 + st.seed) * 0.05;
      if (st.nest) {
        // A ribbed nest; its core opens at each spawn; it deflates on death.
        const k = st.dead > 0 ? 1 - st.dead * 0.5 : 1;
        ctx.fillStyle = 'rgba(121,242,106,0.16)';
        ctx.beginPath(); ctx.arc(0, 0, L * 0.75 * pulse, 0, TAU); ctx.fill();
        ctx.strokeStyle = C.grownDark;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let r = 0; r < 9; r++) { const a = (r * TAU) / 9 + st.seed; ctx.moveTo(Math.cos(a) * L * 0.35, Math.sin(a) * L * 0.35); ctx.lineTo(Math.cos(a) * L * 0.72, Math.sin(a) * L * 0.72); }
        ctx.stroke();
        ctx.fillStyle = C.grown;
        ctx.strokeStyle = C.grownDark;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, L * 0.46 * k, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 1.4;
        for (const r of [0.34, 0.24]) { ctx.beginPath(); ctx.arc(0, 0, L * r * k, 0, TAU); ctx.stroke(); }
        const core = st.coreOpen ? 1 : 0.35;
        ctx.fillStyle = `rgba(121,242,106,${0.5 + core * 0.5})`;
        ctx.beginPath(); ctx.arc(0, 0, L * (0.08 + core * 0.12) * k, 0, TAU); ctx.fill();
        return;
      }
      // The flying pod (and rooting: roots spreading out).
      if (st.flying) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(10, 14, L * 0.4, W * 0.3, 0, 0, TAU); ctx.fill(); }
      if (st.rooting > 0) {
        ctx.strokeStyle = C.grownDark;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let r = 0; r < 7; r++) {
          const a = (r * TAU) / 7 + st.seed;
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(Math.cos(a + 0.4) * L * 0.6 * st.rooting, Math.sin(a + 0.4) * L * 0.6 * st.rooting, Math.cos(a) * L * 1.2 * st.rooting, Math.sin(a) * L * 1.2 * st.rooting);
        }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(121,242,106,0.25)';
      ctx.beginPath(); ctx.arc(0, 0, L * 0.7 * pulse, 0, TAU); ctx.fill();
      ctx.fillStyle = C.grown;
      ctx.strokeStyle = C.grownDark;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, 0, L * 0.5 * pulse, W * 0.4 * pulse, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(120,150,90,0.7)';
      ctx.beginPath(); ctx.moveTo(-L * 0.4, 0); ctx.lineTo(L * 0.4, 0); ctx.moveTo(0, -W * 0.3); ctx.lineTo(0, W * 0.3); ctx.stroke();
      ctx.fillStyle = C.glow;
      ctx.beginPath(); ctx.arc(L * 0.12, 0, 2.5, 0, TAU); ctx.fill();
    },
    pod(ctx, L, W, st) {
      const pulse = 1 + Math.sin(st.now * 6 + st.seed) * 0.12 * (1 + st.windupK * 2);
      ctx.fillStyle = 'rgba(121,242,106,0.3)';
      ctx.beginPath(); ctx.arc(0, 0, L * 0.8 * pulse, 0, TAU); ctx.fill();
      ctx.fillStyle = C.grown;
      ctx.strokeStyle = C.grownDark;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 0, L * 0.5, W * 0.42, 0.5, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.glow;
      ctx.beginPath(); ctx.arc(0, 0, 2.5 + st.windupK * 2, 0, TAU); ctx.fill();
    },
    reaper(ctx, L, W, st) {
      shadow(ctx, L, W, 8);
      // Tyres: big and bright while it is stalled (its sides take double damage).
      ctx.fillStyle = st.stalled ? '#585048' : C.tyre;
      for (const [x, y, w, h] of [[-L * 0.38, -W * 0.5, L * 0.22, W * 0.14], [-L * 0.38, W * 0.36, L * 0.22, W * 0.14], [L * 0.02, -W * 0.48, L * 0.16, W * 0.12], [L * 0.02, W * 0.36, L * 0.16, W * 0.12]]) { rr(ctx, x, y, w, h, 4); ctx.fill(); }
      if (st.stalled) {
        ctx.strokeStyle = `rgba(255,220,90,${0.6 + 0.4 * Math.sin(st.now * 10)})`;
        ctx.lineWidth = 2;
        for (const y of [-W * 0.5, W * 0.36]) { ctx.strokeRect(-L * 0.38, y, L * 0.22, W * 0.14); }
      }
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 2;
      rr(ctx, -L * 0.48, -W * 0.36, L * 0.68, W * 0.72, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.rust;
      rr(ctx, -L * 0.42, -W * 0.28, L * 0.26, W * 0.56, 6); ctx.fill();   // grain tank
      ctx.fillStyle = '#2f3a3e';
      rr(ctx, -L * 0.05, -W * 0.18, L * 0.16, W * 0.36, 4); ctx.fill();   // cab glass
      ctx.fillStyle = 'rgba(160,200,210,0.35)';
      ctx.fillRect(-L * 0.02, -W * 0.14, L * 0.04, W * 0.28);
      // The cutter header: a reel that spins up in the wind-up; cracked in phase 2, glowing seed pods in phase 3.
      const hx = L * 0.2, hw = L * 0.3, half = W * 0.58;
      ctx.fillStyle = '#8c4a26';
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 2;
      rr(ctx, hx, -half, hw, half * 2, 4); ctx.fill(); ctx.stroke();
      const spin = st.now * (st.windup >= 0 ? 16 : st.charging ? 22 : 3);
      ctx.strokeStyle = '#e8dcc0';
      ctx.lineWidth = 2;
      for (let k = 0; k < 6; k++) {
        const ph = ((k / 6 + spin / TAU) % 1) * hw;
        ctx.beginPath(); ctx.moveTo(hx + ph, -half + 3); ctx.lineTo(hx + ph, half - 3); ctx.stroke();
      }
      ctx.fillStyle = '#d6cdb6';
      for (let k = -5; k <= 5; k++) { ctx.beginPath(); ctx.moveTo(hx + hw, k * half * 0.18 - 3); ctx.lineTo(hx + hw + 7, k * half * 0.18); ctx.lineTo(hx + hw, k * half * 0.18 + 3); ctx.fill(); }
      if (st.phase >= 1) {
        ctx.strokeStyle = '#2a1a10';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(hx + 6, -half * 0.6); ctx.lineTo(hx + hw * 0.5, -half * 0.2); ctx.lineTo(hx + hw * 0.3, half * 0.25); ctx.lineTo(hx + hw * 0.8, half * 0.5); ctx.stroke();
      }
      if (st.phase >= 2) {
        ctx.fillStyle = C.glow;
        for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.arc(-L * 0.3, k * W * 0.11, 3, 0, TAU); ctx.fill(); }
      }
      eye(ctx, L * 0.13, -W * 0.22, 2.6, st.windup >= 0);
      eye(ctx, L * 0.13, W * 0.22, 2.6, st.windup >= 0);
      stencil(ctx, -L * 0.2, W * 0.24, 4);
    },
    bloat(ctx, L, W, st) {
      const swell = st.windup >= 0 && st.ability === 'spray' ? 1.07 : 1;
      shadow(ctx, L, W, 8);
      ctx.strokeStyle = C.metal;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (const x of [-0.3, 0, 0.3]) for (const s of [-1, 1]) {
        const step = Math.sin(st.now * 3 + x * 5 + s) * 4;
        ctx.moveTo(L * x, s * W * 0.3); ctx.lineTo(L * x + step, s * W * 0.62);
      }
      ctx.stroke();
      ctx.fillStyle = L_CREAM(st);
      ctx.strokeStyle = C.rustDark;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, L * 0.44 * swell, W * 0.42 * swell, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(110,53,25,0.5)';
      ctx.lineWidth = 3;
      for (const k of [-0.18, 0.18]) { ctx.beginPath(); ctx.ellipse(0, 0, L * 0.44 * swell, W * (0.42 - Math.abs(k)) * swell, 0, 0, TAU); ctx.stroke(); }
      // Acid sacs on each side and the rear: hits on them deal double; they burst.
      const sacs = st.sacs || {};
      const sac = (x, y, r, left) => {
        if (left > 0) {
          ctx.fillStyle = `rgba(155,225,90,${0.75 + 0.2 * Math.sin(st.now * 5 + x)})`;
          ctx.strokeStyle = '#4f7a24';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
        } else {
          ctx.strokeStyle = '#4f5a34';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0.4, TAU - 0.4); ctx.stroke();
        }
      };
      sac(0, -W * 0.42, W * 0.16, sacs.left);
      sac(0, W * 0.42, W * 0.16, sacs.right);
      sac(-L * 0.44, 0, W * 0.16, sacs.rear);
      ctx.fillStyle = C.metal;
      rr(ctx, L * 0.36, -W * 0.08, L * 0.14, W * 0.16, 3); ctx.fill();
      eye(ctx, L * 0.3, -W * 0.15, 2.4, st.windup >= 0);
      eye(ctx, L * 0.3, W * 0.15, 2.4, st.windup >= 0);
      stencil(ctx, -L * 0.12, 0, 4);
    },
  };

  // Elites: the same art in gold (the def is already 1.25x larger), with a small crest.
  const L_CREAM = (st) => (st.elite ? '#ecd38a' : C.cream);
  const L_RUST = (st) => (st.elite ? '#b8862a' : C.rust);

  function drawUnitSprite(ctx, role, x, y, angle, L0, W0, st) {
    const f = SPRITES[role] || SPRITES.rusher;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + (st.spinDeath || 0));
    if (st.scale) ctx.scale(st.scale, st.scale);
    f(ctx, L0, W0, st);
    if (st.elite) {
      ctx.strokeStyle = 'rgba(242,193,78,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-L0 * 0.5 - 2, -4); ctx.lineTo(-L0 * 0.5 - 7, 0); ctx.lineTo(-L0 * 0.5 - 2, 4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-L0 * 0.5 - 6, -4); ctx.lineTo(-L0 * 0.5 - 11, 0); ctx.lineTo(-L0 * 0.5 - 6, 4); ctx.stroke();
    }
    ctx.restore();
  }

  // ---- Icons (nameplates, arrows, minimap, forecast, field notes) ------------------------

  function roleIcon(ctx, id, x, y, s, elite) {
    const col = GROWN.has(id) ? C.glow : elite ? C.gold : C.eye;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = Math.max(1.2, s * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    switch (id) {
      case 'rusher':
        ctx.moveTo(-s * 0.7, -s * 0.7); ctx.lineTo(s * 0.7, s * 0.7); ctx.moveTo(s * 0.7, -s * 0.7); ctx.lineTo(-s * 0.7, s * 0.7); ctx.stroke();
        for (const [a, b] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) { ctx.beginPath(); ctx.arc(a * s * 0.7, b * s * 0.7, s * 0.25, 0, TAU); ctx.fill(); }
        break;
      case 'brute':
        ctx.moveTo(-s * 0.8, -s * 0.5); ctx.lineTo(s * 0.4, -s * 0.5); ctx.lineTo(s * 0.8, -s * 0.8); ctx.lineTo(s * 0.8, s * 0.8); ctx.lineTo(s * 0.4, s * 0.5); ctx.lineTo(-s * 0.8, s * 0.5); ctx.closePath(); ctx.fill();
        break;
      case 'spitter':
        ctx.moveTo(0, -s * 0.9); ctx.quadraticCurveTo(s * 0.8, s * 0.1, 0, s * 0.8); ctx.quadraticCurveTo(-s * 0.8, s * 0.1, 0, -s * 0.9); ctx.fill();
        break;
      case 'bomber':
        ctx.arc(0, s * 0.15, s * 0.6, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(s * 0.3, -s * 0.4); ctx.lineTo(s * 0.6, -s * 0.9); ctx.stroke();
        break;
      case 'screamer':
        ctx.moveTo(-s * 0.6, -s * 0.25); ctx.lineTo(s * 0.4, -s * 0.7); ctx.lineTo(s * 0.4, s * 0.7); ctx.lineTo(-s * 0.6, s * 0.25); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(s * 0.3, 0, s * 0.9, -0.6, 0.6); ctx.stroke();
        break;
      case 'sapper':
        ctx.moveTo(-s * 0.8, -s * 0.5); ctx.lineTo(s * 0.9, 0); ctx.lineTo(-s * 0.8, s * 0.5); ctx.closePath(); ctx.fill();
        break;
      case 'lurker':
        ctx.moveTo(-s * 0.9, 0); ctx.lineTo(s * 0.6, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 0.95, 0); ctx.lineTo(s * 0.4, -s * 0.4); ctx.lineTo(s * 0.4, s * 0.4); ctx.closePath(); ctx.fill();
        break;
      case 'shieldbearer':
        ctx.arc(-s * 0.6, 0, s * 1.3, -0.8, 0.8); ctx.lineWidth = s * 0.45; ctx.stroke();
        break;
      case 'burrower':
        ctx.moveTo(-s * 0.7, -s * 0.6); ctx.lineTo(s * 0.9, 0); ctx.lineTo(-s * 0.7, s * 0.6); ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.4); ctx.lineTo(0, s * 0.35); ctx.moveTo(s * 0.25, -s * 0.2); ctx.lineTo(s * 0.4, s * 0.15); ctx.stroke();
        break;
      case 'hive':
        ctx.ellipse(0, 0, s * 0.8, s * 0.6, 0, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, s * 0.25, 0, TAU); ctx.fill();
        break;
      case 'pod':
        ctx.arc(0, 0, s * 0.5, 0, TAU); ctx.fill();
        break;
      case 'reaper':
        ctx.rect(-s * 0.2, -s * 0.9, s * 0.6, s * 1.8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-s * 0.9, -s * 0.5); ctx.lineTo(-s * 0.2, -s * 0.5); ctx.moveTo(-s * 0.9, s * 0.5); ctx.lineTo(-s * 0.2, s * 0.5); ctx.stroke();
        break;
      case 'bloat':
        ctx.arc(0, 0, s * 0.75, 0, TAU); ctx.fill();
        ctx.fillStyle = '#9be15a';
        for (const [a, b] of [[0, -0.8], [0, 0.8], [-0.8, 0]]) { ctx.beginPath(); ctx.arc(a * s, b * s, s * 0.3, 0, TAU); ctx.fill(); }
        break;
      default:
        ctx.arc(0, 0, s * 0.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ---- Renderer methods ---------------------------------------------------------------

  R.resetYield = function () {
    this.ycorpses = [];
    this.ylobs = [];
    this.ynotes = [];
    this.ybanner = null;
    this.ysparks = new Map();
    this.ynoteSeen = new Set();
  };

  R.drawYieldIcon = function (ctx, id, x, y, s, elite) { roleIcon(ctx, id, x, y, s, elite); };

  // Off-screen arrows pulse for a screaming Screamer, a carrier and a Bomber heading for you.
  R.yieldPulse = function (e, me) {
    const y = e.yu;
    const urgent = y.screaming || y.crate || (y.role.id === 'bomber' && U.dist(e.x, e.y, me.x, me.y) < 700);
    return urgent ? 0.55 + 0.45 * Math.abs(Math.sin(this.now * 6)) : 1;
  };

  // The ground layer: concrete pad, yard, light, acid, tremors, crates, telegraphs.
  R.drawHarvestUnder = function (ctx) {
    const g = this.game, h = g.harvest, v = this.viewRect(), now = g.time;
    const P = h.layout.pad;
    ctx.fillStyle = '#8f8a7c';
    RR.roundRect(ctx, P.x, P.y, P.w, P.h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(60,58,50,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = P.x + 50; x < P.x + P.w; x += 50) { ctx.moveTo(x, P.y + 4); ctx.lineTo(x, P.y + P.h - 4); }
    for (let y = P.y + 60; y < P.y + P.h; y += 60) { ctx.moveTo(P.x + 4, y); ctx.lineTo(P.x + P.w - 4, y); }
    ctx.stroke();
    // The repair yard (brighter in the lull, when it repairs).
    const b = g.map.bases[0];
    const lull = h.lull;
    ctx.fillStyle = lull ? 'rgba(122,214,107,0.14)' : 'rgba(122,184,232,0.07)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = lull ? 'rgba(122,214,107,0.8)' : 'rgba(122,184,232,0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `bold 18px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = lull ? 'rgba(160,240,150,0.7)' : 'rgba(122,184,232,0.45)';
    ctx.fillText(lull ? 'REPAIR YARD: REPAIRING' : 'REPAIR YARD', b.x, b.y + b.r - 22);
    // Lit areas: a warm tint under each live floodlight.
    for (const s of h.lights) {
      if (!h.lightOn(s)) continue;
      const r = D.STRUCTS.light.radius;
      if (s.x + r < v.x0 || s.x - r > v.x1 || s.y + r < v.y0 || s.y - r > v.y1) continue;
      const gr = ctx.createRadialGradient(s.x, s.y, 10, s.x, s.y, r);
      gr.addColorStop(0, 'rgba(255,236,170,0.20)');
      gr.addColorStop(0.75, 'rgba(255,230,150,0.09)');
      gr.addColorStop(1, 'rgba(255,230,150,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.fill();
    }
    // Acid puddles.
    for (const p of h.puddles) {
      const k = U.clamp((p.until - now) / 1.2, 0, 1);
      ctx.fillStyle = `rgba(140,215,70,${0.32 * k + 0.05})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(190,255,120,${0.5 * k})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(220,255,170,${0.45 * k})`;
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + p.born, rr2 = p.r * (0.2 + ((now * 0.3 + i * 0.27) % 0.6));
        ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * rr2, p.y + Math.sin(a) * rr2, 2 + (i % 2), 0, TAU); ctx.fill();
      }
    }
    // Burrower tremors: the team sees a trail within 400 px of any of its tanks.
    const team = g.tanks.filter((t) => t.alive && t.team === 0);
    const seeAll = this.seenBy() === null;
    ctx.fillStyle = 'rgba(90,64,36,0.75)';
    for (const p of h.tremors) {
      if (!seeAll && !team.some((t) => U.dist(t.x, t.y, p.x, p.y) < 400)) continue;
      const a = U.clamp(1 - (now - p.t) / 6, 0, 1);
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + 5, p.y - 3, 2, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Crates on the ground, with the return ring.
    for (const c of h.crates) {
      if (c.state !== 'dropped') continue;
      crateIcon(ctx, c.x, c.y, 14);
      if (c.returnT > 0) {
        ctx.strokeStyle = '#7ad36b';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(c.x, c.y, 16, -Math.PI / 2, -Math.PI / 2 + (c.returnT / D.RULES.crateReturn) * TAU); ctx.stroke();
      } else {
        ctx.strokeStyle = `rgba(255,210,90,${0.5 + 0.5 * Math.sin(this.now * 5)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(c.x, c.y, 18, 0, TAU); ctx.stroke();
      }
    }
    this.drawTelegraphs(ctx);
  };

  // Telegraphs: one visual language, shape before colour, on the ground at ~60%.
  R.drawTelegraphs = function (ctx) {
    const g = this.game, h = g.harvest, now = g.time, z = this.cam.zoom;
    // Every telegraph shows, even from a unit you can't see: the marker is the warning
    // (a Lurker's glint is how you find it).
    for (const tg of h.tgs) {
      const span = tg.land ? tg.land - tg.t0 : tg.windup || 1;
      const k = U.clamp((now - tg.t0) / Math.max(0.05, span), 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.62;
      if (tg.shape === 'line') {
        const dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, Lg = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
        ctx.translate(tg.x, tg.y);
        ctx.rotate(a);
        const w = tg.w || 30;
        ctx.fillStyle = `rgba(255,60,40,${0.12 + 0.18 * k})`;
        ctx.fillRect(0, -w, Lg, w * 2);
        ctx.strokeStyle = '#ff4a35';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([16, 10]);
        ctx.beginPath(); ctx.moveTo(0, -w); ctx.lineTo(Lg, -w); ctx.moveTo(0, w); ctx.lineTo(Lg, w); ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 3;
        const off = (now * 120) % 40;
        ctx.beginPath();
        for (let x = off; x < Lg - 10; x += 40) { ctx.moveTo(x, -w * 0.55); ctx.lineTo(x + 14, 0); ctx.lineTo(x, w * 0.55); }
        ctx.stroke();
      } else if (tg.shape === 'circle') {
        const acid = tg.ability === 'lob' || tg.ability === 'burst';
        const col = acid ? '170,240,110' : '230,245,200';
        ctx.fillStyle = `rgba(${col},0.16)`;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, TAU); ctx.fill();
        ctx.strokeStyle = `rgba(${col},0.95)`;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, TAU); ctx.stroke();
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, Math.max(2, tg.r * (1 - k)), 0, TAU); ctx.stroke();
      } else if (tg.shape === 'ring') {
        const pulse = 0.5 + 0.5 * Math.sin(this.now * (8 + k * 12));
        const x = tg.follow && tg.unit ? tg.unit.x : tg.x, y = tg.follow && tg.unit ? tg.unit.y : tg.y;
        ctx.fillStyle = `rgba(255,120,40,${0.08 + 0.14 * k})`;
        ctx.beginPath(); ctx.arc(x, y, tg.r, 0, TAU); ctx.fill();
        ctx.strokeStyle = `rgba(255,${110 + 80 * pulse},50,0.95)`;
        ctx.lineWidth = 2 + pulse * 2.5;
        ctx.beginPath(); ctx.arc(x, y, tg.r, 0, TAU); ctx.stroke();
      } else if (tg.shape === 'channel') {
        const u = tg.unit || tg.owner;
        const x = u ? u.x : tg.x, y = u ? u.y : tg.y;
        const grown = tg.role === 'hive';
        ctx.strokeStyle = grown ? 'rgba(121,242,106,0.8)' : 'rgba(255,70,50,0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, Math.max(6, tg.r * k), 0, TAU); ctx.stroke();
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 8]);
        ctx.beginPath(); ctx.arc(x, y, tg.r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      } else if (tg.shape === 'glint') {
        const u = tg.unit || tg.owner, x = u ? u.x : tg.x, y = u ? u.y : tg.y;
        const s = 10 + 6 * Math.sin(this.now * 20);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x, y - s); ctx.lineTo(x + 2.5, y - 2.5); ctx.lineTo(x + s, y); ctx.lineTo(x + 2.5, y + 2.5);
        ctx.lineTo(x, y + s); ctx.lineTo(x - 2.5, y + 2.5); ctx.lineTo(x - s, y); ctx.lineTo(x - 2.5, y - 2.5);
        ctx.closePath(); ctx.fill();
      } else if (tg.shape === 'cracks') {
        const rng = U.makeRng(tg.id * 31 + 7);
        ctx.strokeStyle = 'rgba(60,40,20,0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let c = 0; c < 7; c++) {
          let x = tg.x, y = tg.y, a = rng() * TAU;
          ctx.moveTo(x, y);
          const segs = 4;
          for (let s2 = 0; s2 < segs; s2++) {
            a += (rng() - 0.5) * 1.2;
            const len = (tg.r * 1.6 * k) / segs;
            x += Math.cos(a) * len; y += Math.sin(a) * len;
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      } else if (tg.shape === 'cone') {
        ctx.fillStyle = `rgba(160,230,90,${0.14 + 0.18 * k})`;
        ctx.strokeStyle = 'rgba(180,250,110,0.95)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(tg.x, tg.y);
        ctx.arc(tg.x, tg.y, tg.r, tg.angle - tg.cone / 2, tg.angle + tg.cone / 2);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
    void z;
  };

  // The base: silos, generators (with cables to their lights), floodlights, barricades.
  R.drawHarvestStatic = function (ctx) {
    const g = this.game, h = g.harvest, v = this.viewRect(), now = this.now;
    ctx.lineWidth = 1.5;
    for (const gen of h.gens) {
      for (const l of gen.lights) {
        ctx.strokeStyle = gen.alive && l.alive ? 'rgba(40,40,36,0.55)' : 'rgba(40,40,36,0.25)';
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(gen.x, gen.y); ctx.lineTo(l.x, l.y); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    for (const s of h.structs) {
      const o = s.ob;
      if (o.left > v.x1 || o.left + o.w < v.x0 || o.top > v.y1 || o.top + o.h < v.y0) continue;
      if (s.kind === 'barricade') this.drawBarricade(ctx, s);
      else if (s.kind === 'silo') this.drawSilo(ctx, s);
      else if (s.kind === 'gen') this.drawGen(ctx, s, now);
      else this.drawLight(ctx, s, now);
      if (s.alive && s.hp < s.max && s.kind !== 'light') {
        const w = Math.max(30, s.w);
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(s.x - w / 2, o.top - 10, w, 5);
        ctx.fillStyle = s.hp / s.max > 0.5 ? '#7ad36b' : s.hp / s.max > 0.25 ? '#f4b84a' : '#ee5d4a';
        ctx.fillRect(s.x - w / 2, o.top - 10, (w * s.hp) / s.max, 5);
      }
      if (!s.alive && s.restore > 0) {
        ctx.strokeStyle = '#7ad36b';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(s.w, s.h) / 2 + 10, -Math.PI / 2, -Math.PI / 2 + (s.restore / D.STRUCTS[s.kind].restoreTime) * TAU); ctx.stroke();
      }
    }
  };

  R.drawBarricade = function (ctx, s) {
    const o = s.ob, horiz = o.w > o.h;
    if (!s.alive) {
      // Scattered bags where it stood.
      ctx.fillStyle = 'rgba(150,128,88,0.7)';
      const rng = U.makeRng(s.id * 13 + 3);
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(o.left + rng() * o.w, o.top + rng() * o.h, 7, 4, rng() * 3, 0, TAU); ctx.fill(); }
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(o.left + 5, o.top + 6, o.w, o.h);
    ctx.fillStyle = '#8a7650';
    ctx.fillRect(o.left, o.top, o.w, o.h);
    const len = horiz ? o.w : o.h, thick = horiz ? o.h : o.w;
    const rows = 2, per = Math.ceil(len / 18);
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < per; i++) {
        const along = (i + (r % 2) * 0.5) * (len / per) + len / per / 2;
        if (along > len - 4) continue;
        const across = (r + 0.5) * (thick / rows);
        const x = horiz ? o.left + along : o.left + across, y = horiz ? o.top + across : o.top + along;
        ctx.fillStyle = (i + r) % 2 ? '#c8ad78' : '#bba06a';
        ctx.strokeStyle = '#6a5636';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(x, y, horiz ? 9 : thick / rows / 2, horiz ? thick / rows / 2 : 9, 0, 0, TAU); ctx.fill(); ctx.stroke();
      }
    }
    if (s.hp < s.max * 0.5) {
      ctx.strokeStyle = 'rgba(50,35,20,0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(o.left + o.w * 0.3, o.top); ctx.lineTo(o.left + o.w * 0.45, o.top + o.h * 0.6); ctx.lineTo(o.left + o.w * 0.4, o.top + o.h); ctx.stroke();
    }
  };

  R.drawSilo = function (ctx, s) {
    const r = s.w / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.arc(s.x + 7, s.y + 8, r, 0, TAU); ctx.fill();
    if (!s.alive) {
      ctx.fillStyle = '#5d5850';
      ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.95, 0.3, TAU - 0.5); ctx.fill();
      ctx.strokeStyle = '#2a2825';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x - r * 0.6, s.y - r * 0.2); ctx.lineTo(s.x + r * 0.2, s.y + r * 0.1); ctx.lineTo(s.x + r * 0.5, s.y - r * 0.5); ctx.stroke();
      return;
    }
    const gr = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.1, s.x, s.y, r);
    gr.addColorStop(0, '#e9e4d6');
    gr.addColorStop(1, '#9d978a');
    ctx.fillStyle = gr;
    ctx.strokeStyle = '#5c574d';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,70,40,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.72, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#7e786c';
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.22, 0, TAU); ctx.fill();
    // Crates still inside, as small boxes on the roof ring.
    const home = s.crates.filter((c) => c.state === 'home').length;
    for (let i = 0; i < home; i++) {
      const a = -Math.PI / 2 + (i * TAU) / 4;
      crateIcon(ctx, s.x + Math.cos(a) * r * 0.48, s.y + Math.sin(a) * r * 0.48, 8);
    }
  };

  R.drawGen = function (ctx, s, now) {
    const o = s.ob;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(o.left + 5, o.top + 6, o.w, o.h);
    ctx.fillStyle = s.alive ? '#6f7a5a' : '#3d3f37';
    ctx.strokeStyle = '#2d3124';
    ctx.lineWidth = 2;
    ctx.fillRect(o.left, o.top, o.w, o.h);
    ctx.strokeRect(o.left, o.top, o.w, o.h);
    // The fan turns while it runs.
    const r = Math.min(o.w, o.h) * 0.34, cx = o.left + o.w * 0.35, cy = s.y;
    ctx.fillStyle = '#2a2d25';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = s.alive ? '#b8c096' : '#55574c';
    ctx.lineWidth = 2;
    const a0 = s.alive ? now * 9 : 0.4;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) { const a = a0 + (k * TAU) / 3; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9); }
    ctx.stroke();
    ctx.fillStyle = s.alive ? '#ffd25a' : '#5a5040';
    ctx.fillRect(o.left + o.w * 0.68, o.top + 6, o.w * 0.2, o.h - 12);
    if (!s.alive && Math.sin(now * 13 + s.id) > 0.85) {
      ctx.fillStyle = '#ffe9a0';
      ctx.beginPath(); ctx.arc(o.left + o.w * 0.75, o.top + 4, 2.5, 0, TAU); ctx.fill();
    }
  };

  R.drawLight = function (ctx, s, now) {
    const on = this.game.harvest.lightOn(s);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(s.x - 6, s.y - 4, 16, 14);
    ctx.fillStyle = s.alive ? '#4b4d46' : '#2d2e2a';
    ctx.fillRect(s.x - 8, s.y - 8, 16, 16);
    if (on) {
      ctx.fillStyle = 'rgba(255,240,180,0.45)';
      ctx.beginPath(); ctx.arc(s.x, s.y, 16 + Math.sin(now * 4 + s.id) * 1.5, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = on ? '#fff3c0' : s.alive ? '#6b6550' : '#3a3428';
    ctx.beginPath(); ctx.arc(s.x, s.y, 5.5, 0, TAU); ctx.fill();
  };

  // The Yield units the team can see, corpses, globs in flight and carried crates.
  R.drawYield = function (ctx) {
    const g = this.game, h = g.harvest, v = this.viewRect(), now = this.now, me = this.subject();
    for (const c of this.ycorpses || []) {
      const k = U.clamp((now - c.t0) / c.life, 0, 1);
      if (k >= 1) continue;
      ctx.save();
      ctx.globalAlpha = 1 - k * k;
      const st = { now: g.time, windup: -1, dead: k, elite: c.elite, seed: c.seed, nest: c.nest, sacs: c.sacs, windupK: 0, phase: 2 };
      if (c.role === 'rusher' || c.role === 'pod') { st.spinDeath = k * 7; st.scale = 1 - k * 0.4; }
      drawUnitSprite(ctx, c.role, c.x, c.y, c.angle, c.L, c.W, st);
      ctx.restore();
    }
    this.ycorpses = (this.ycorpses || []).filter((c) => now - c.t0 < c.life);
    for (const t of h.live) {
      if (t.yu.burrowed || t.x < v.x0 || t.x > v.x1 || t.y < v.y0 || t.y > v.y1) continue;
      if (!this.visible(t)) continue;
      const u = t.yu, role = u.role.id === 'bloat' || u.role.id === 'reaper' ? u.role.id : u.role.id;
      const busy = u.abList.find((a) => a.state === 'windup');
      const st = {
        now: g.time, windup: busy ? 1 : -1, ability: busy ? busy.s.id : null, active: u.abList.some((a) => a.state === 'active'), dead: 0, elite: u.elite,
        seed: t.id * 1.7, moving: Math.abs(t.vel) > 5, vent: !!u.baseDef, drilling: !!u.drilling, close: !!(me && me.alive && U.dist(t.x, t.y, me.x, me.y) < 260),
        nest: u.rooted, coreOpen: u.coreOpen, flying: u.flying, rooting: u.rooting && u.ab.root ? U.clamp((g.time - u.ab.root.t0) / Math.max(0.1, u.ab.root.until - u.ab.root.t0), 0, 1) : 0,
        sacs: u.sacs, stalled: u.stalled, charging: !!(u.ab.charge && u.ab.charge.moves), phase: h.boss && h.boss.units.includes(t) ? h.boss.phase : 0,
        spark: (this.ysparks && this.ysparks.get(t) || -9) > now - 0.15 ? 1 : 0,
        windupK: u.ab.hatch && u.ab.hatch.state === 'windup' ? U.clamp((g.time - u.ab.hatch.t0) / Math.max(0.1, u.ab.hatch.until - u.ab.hatch.t0), 0, 1) : 0,
      };
      drawUnitSprite(ctx, role, t.x, t.y, t.angle, t.def.len, t.def.wid, st);
      if (u.crate) crateIcon(ctx, t.x - Math.cos(t.angle) * t.def.len * 0.25, t.y - Math.sin(t.angle) * t.def.len * 0.25, 10);
      if (u.loading) {
        ctx.strokeStyle = '#ffd25a';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(t.x, t.y, t.def.len / 2 + 6, -Math.PI / 2, -Math.PI / 2 + U.clamp((g.time - u.loading.t) / D.RULES.siloLoad, 0, 1) * TAU); ctx.stroke();
      }
    }
    // Acid globs in flight: an arc with the glob above its shadow.
    this.ylobs = (this.ylobs || []).filter((p) => g.time < p.t0 + p.flight);
    for (const p of this.ylobs) {
      const k = U.clamp((g.time - p.t0) / p.flight, 0, 1);
      const x = U.lerp(p.x, p.tx, k), y = U.lerp(p.y, p.ty, k), hgt = Math.sin(k * Math.PI) * 120;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(x, y, 6, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b4f070';
      ctx.beginPath(); ctx.arc(x, y - hgt, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(180,240,112,0.35)';
      ctx.beginPath(); ctx.arc(x, y - hgt, 11, 0, TAU); ctx.fill();
    }
  };

  // Nameplates over spotted Yield units: role icon and HP, a gold frame for elites,
  // a crate on carriers and a progress ring on a screaming Screamer.
  R.drawYieldLabels = function (ctx) {
    const g = this.game, h = g.harvest, z = this.cam.zoom;
    for (const t of h.live) {
      if (t.yu.burrowed || !this.visible(t)) continue;
      const s = this.worldToScreen(t.x, t.y);
      if (s.x < -40 || s.x > this.w + 40 || s.y < -40 || s.y > this.h + 40) continue;
      const u = t.yu, boss = u.role.boss;
      if (boss) continue; // the boss bar shows it
      const y = s.y - (Math.max(t.def.len, t.def.wid) / 2 + 10) * z - 4;
      const bw = Math.max(24, Math.min(46, t.def.len * 0.9)), frac = t.hp / t.def.hp;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(s.x - bw / 2 + 6, y - 1, bw, 6);
      ctx.fillStyle = '#ee5d4a';
      ctx.fillRect(s.x - bw / 2 + 7, y, (bw - 2) * frac, 4);
      ctx.fillStyle = 'rgba(12,16,14,0.75)';
      ctx.beginPath(); ctx.arc(s.x - bw / 2 - 2, y + 2, 7, 0, TAU); ctx.fill();
      if (u.elite) { ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6; ctx.strokeRect(s.x - bw / 2 - 10, y - 6, bw + 17, 15); }
      roleIcon(ctx, u.role.id, s.x - bw / 2 - 2, y + 2, 4.2, u.elite);
      if (u.crate) crateIcon(ctx, s.x + bw / 2 + 12, y + 2, 9);
      if (u.screaming && u.ab.scream) {
        const ab = u.ab.scream, k = U.clamp((g.time - ab.t0) / Math.max(0.1, ab.until - ab.t0), 0, 1);
        ctx.strokeStyle = '#ff5a46';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(s.x, s.y, 16 * z + 8, -Math.PI / 2, -Math.PI / 2 + k * TAU); ctx.stroke();
      }
    }
  };

  // Floodlights lift the fog: the team sees what stands in the light.
  R.fogHoles = function (f, dpr, z) {
    const h = this.game.harvest;
    if (!h) return;
    for (const s of h.lights) {
      if (!h.lightOn(s)) continue;
      const p = this.worldToScreen(s.x, s.y), r = D.STRUCTS.light.radius * z * dpr;
      const gr = f.createRadialGradient(p.x * dpr, p.y * dpr, r * 0.7, p.x * dpr, p.y * dpr, r);
      gr.addColorStop(0, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      f.fillStyle = gr;
      f.beginPath(); f.arc(p.x * dpr, p.y * dpr, r, 0, TAU); f.fill();
    }
  };

  // ---- HUD ----------------------------------------------------------------------------

  // Top centre: the wave bar ("Wave 3 of 7: Raid", time, Yield left), the order, the boss bar.
  R.drawHarvestTop = function (ctx, g, me, cx) {
    const h = g.harvest, w = h.wave, now = g.time;
    ctx.fillStyle = 'rgba(12,16,14,0.66)';
    RR.roundRect(ctx, cx - 214, 8, 428, 50, 10);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let title, sub;
    if (w.state === 'lull' || w.n === 0) {
      const next = h.forecast;
      title = next ? `Wave ${next.n} of ${D.WAVES.length} in ${Math.max(0, Math.ceil(w.until - now))} s` : 'Get ready';
      sub = next ? `Next: ${next.label}${next.event ? ' · ' + D.EVENTS[next.event].name : ''}${next.boss ? ' · ' + D.BOSSES[next.boss].name : ''}` : '';
    } else {
      const t = Math.max(0, now - w.start), mm = Math.floor(t / 60), ss = Math.floor(t % 60);
      title = `Wave ${w.n} of ${D.WAVES.length}: ${w.label}${w.event ? ' · ' + D.EVENTS[w.event].name : ''}`;
      const left = h.live.filter((u) => !u.yu.brood).length, brood = h.live.length - left;
      sub = `${mm}:${String(ss).padStart(2, '0')} · ${left} of the Yield left${brood ? ` (+${brood} hatched)` : ''}${h.withdrawing ? ' · pulling back' : ''}`;
    }
    ctx.font = `800 17px ${FONT}`;
    ctx.fillStyle = '#f2f2ea';
    ctx.fillText(title, cx, 25);
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = 'rgba(230,230,220,0.8)';
    ctx.fillText(sub, cx, 45);
    let y = 66;
    const sq = g.squads && g.squads[0];
    if (sq) {
      const ord = sq.order !== 'auto' ? `Team order: ${SS.yield.ORDER_LABEL[sq.order]}` : sq.stance !== 'auto' ? `Team order: ${SS.squad.STANCE_LABEL[sq.stance]}` : 'Team: holding posts round the base';
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = sq.order !== 'auto' || sq.stance !== 'auto' ? '#f4d36b' : 'rgba(230,230,220,0.75)';
      ctx.fillText(ord, cx, y + 6);
      y += 18;
    }
    if (h.boss && !h.boss.done) this.drawBossBar(ctx, h, cx, y);
  };

  R.drawBossBar = function (ctx, h, cx, y) {
    const b = h.boss, role = b.role, frac = U.clamp(h.bossHp() / b.max, 0, 1);
    const W = 380;
    ctx.fillStyle = 'rgba(12,16,14,0.72)';
    RR.roundRect(ctx, cx - W / 2 - 8, y, W + 16, 40, 8);
    ctx.fill();
    ctx.font = `800 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffcf9a';
    ctx.fillText(role.name.toUpperCase(), cx - W / 2, y + 10);
    const u = b.units.find((k) => k.alive);
    let state = role.phases[b.phase].name;
    if (u && u.yu.stalled) state = 'STALLED: hit its sides!';
    else if (b.split) state += ' · split in two';
    else if (role.id === 'bloat' && u && u.yu.sacs) state += ` · sacs ${['left', 'right', 'rear'].filter((k) => u.yu.sacs[k] > 0).length}/3`;
    ctx.textAlign = 'right';
    ctx.font = `700 11px ${FONT}`;
    ctx.fillStyle = u && u.yu.stalled ? '#ffe36a' : 'rgba(240,230,210,0.85)';
    ctx.fillText(state, cx + W / 2, y + 10);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(cx - W / 2, y + 20, W, 12);
    ctx.fillStyle = '#d8502e';
    ctx.fillRect(cx - W / 2, y + 20, W * frac, 12);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (const p of role.phases.slice(1)) {
      const x = cx - W / 2 + W * p.from;
      ctx.beginPath(); ctx.moveTo(x, y + 17); ctx.lineTo(x, y + 35); ctx.stroke();
    }
  };

  // Top left: crate pips by silo (home, carried, on the ground, lost), silo HP, and the
  // generators with their lights. Also the forecast card and the field notes.
  R.drawHarvestHud = function (ctx, k, lay) {
    const g = this.game, h = g.harvest;
    const x0 = 10, y0 = this.touch || this.watch ? lay.panelY + lay.panelH + 8 : 56;
    ctx.save();
    ctx.translate(x0, y0);
    ctx.scale(k, k);
    const rowH = 18, W = 214, H = 12 + h.silos.length * rowH + 6 + h.gens.length * rowH + 4;
    ctx.fillStyle = 'rgba(12,16,14,0.7)';
    RR.roundRect(ctx, 0, 0, W, H, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let y = 14;
    h.silos.forEach((s, i) => {
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = s.alive ? '#e8e4d6' : '#8a8478';
      ctx.fillText(`Silo ${i + 1}`, 8, y);
      s.crates.forEach((c, j) => {
        const px = 58 + j * 15;
        if (c.state === 'home') { ctx.fillStyle = '#c8924a'; ctx.fillRect(px - 5, y - 5, 10, 10); }
        else if (c.state === 'carried') { ctx.strokeStyle = '#ff8a5a'; ctx.lineWidth = 1.5; ctx.strokeRect(px - 4.5, y - 4.5, 9, 9); }
        else if (c.state === 'dropped') { ctx.fillStyle = `rgba(244,210,90,${0.5 + 0.5 * Math.sin(this.now * 6)})`; ctx.fillRect(px - 4, y - 4, 8, 8); }
        else { ctx.strokeStyle = '#ee5d4a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px - 4, y - 4); ctx.lineTo(px + 4, y + 4); ctx.moveTo(px + 4, y - 4); ctx.lineTo(px - 4, y + 4); ctx.stroke(); }
      });
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(124, y - 3, 82, 6);
      ctx.fillStyle = s.hp / s.max > 0.5 ? '#7ad36b' : s.hp / s.max > 0.25 ? '#f4b84a' : '#ee5d4a';
      ctx.fillRect(124, y - 3, (82 * s.hp) / s.max, 6);
      y += rowH;
    });
    // (The crates also live in the silos as pips drawn there; this counts them all.)
    y += 4;
    h.gens.forEach((s, i) => {
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = s.alive ? '#e8e4d6' : '#ee8a6a';
      ctx.fillText(h.gens.length > 1 ? `Power ${i + 1}` : 'Power', 8, y);
      s.lights.forEach((l, j) => {
        const on = h.lightOn(l), px = 64 + j * 13;
        ctx.fillStyle = on ? '#ffe680' : l.alive ? '#5e5a48' : '#3a3228';
        ctx.beginPath(); ctx.arc(px, y, 4.5, 0, TAU); ctx.fill();
      });
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(124, y - 3, 82, 6);
      ctx.fillStyle = s.alive ? '#8fd0ff' : '#5a3a34';
      ctx.fillRect(124, y - 3, (82 * s.hp) / s.max, 6);
      y += rowH;
    });
    ctx.restore();
    if (h.lull && h.forecast) this.drawForecast(ctx, h, k);
    this.drawFieldNotes(ctx, k);
    if (this.ybanner && this.uiNow < this.ybanner.until) {
      const a = U.clamp((this.ybanner.until - this.uiNow) / 0.6, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(34 * k)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(this.ybanner.text, this.w / 2, this.h * 0.3);
      ctx.fillStyle = this.ybanner.col || '#ffe9a8';
      ctx.fillText(this.ybanner.text, this.w / 2, this.h * 0.3);
      if (this.ybanner.sub) {
        ctx.font = `700 ${Math.round(15 * k)}px ${FONT}`;
        ctx.lineWidth = 3;
        ctx.strokeText(this.ybanner.sub, this.w / 2, this.h * 0.3 + 32 * k);
        ctx.fillStyle = '#f2ead8';
        ctx.fillText(this.ybanner.sub, this.w / 2, this.h * 0.3 + 32 * k);
      }
      ctx.globalAlpha = 1;
    }
  };

  // The forecast card in the lull: wave type, two role icons, where from, countdown, repairs.
  R.drawForecast = function (ctx, h, k) {
    const g = this.game, f = h.forecast, me = this.subject();
    const W = 330, H = 128;
    const x = this.w / 2 - (W * k) / 2, y = this.h * 0.58;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    ctx.fillStyle = 'rgba(14,18,16,0.82)';
    RR.roundRect(ctx, 0, 0, W, H, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,201,93,0.5)';
    ctx.lineWidth = 1.5;
    RR.roundRect(ctx, 0, 0, W, H, 12);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = '#f4d36b';
    const kind = f.boss ? `Boss: ${D.BOSSES[f.boss].name}` : f.event ? `Event: ${D.EVENTS[f.event].name}` : f.label;
    ctx.fillText(`Wave ${f.n} of ${D.WAVES.length} · ${kind}`, 14, 20);
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = 'rgba(230,230,220,0.8)';
    ctx.fillText(f.event ? D.EVENTS[f.event].note : 'Expect mostly:', 14, 39);
    f.top.forEach((id, i) => {
      const bx = 14 + i * 120, by = 64;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      RR.roundRect(ctx, bx, by - 14, 112, 28, 6); ctx.fill();
      roleIcon(ctx, id, bx + 16, by, 7, false);
      ctx.font = `700 12px ${FONT}`;
      ctx.fillStyle = '#ece6d6';
      ctx.fillText(D.ROLES[id] ? D.ROLES[id].name : id, bx + 30, by);
    });
    // Direction arrow: which edge they come from (north is up).
    const ang = { north: -Math.PI / 2, south: Math.PI / 2, east: 0, west: Math.PI }[f.edge] || 0;
    ctx.save();
    ctx.translate(W - 34, 64);
    ctx.rotate(ang);
    ctx.fillStyle = '#ff8a5a';
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.font = `600 10px ${FONT}`;
    ctx.fillStyle = 'rgba(230,230,220,0.7)';
    ctx.textAlign = 'center';
    ctx.fillText(f.edge, W - 34, 88);
    ctx.textAlign = 'left';
    const left = Math.max(0, Math.ceil(h.wave.until - g.time));
    ctx.font = `800 12px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`Starts in ${left} s`, 14, 100);
    if (me && me.alive) {
      const p = h.repairProgress(me), inYard = U.dist(me.x, me.y, g.map.bases[0].x, g.map.bases[0].y) < g.map.bases[0].r;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(120, 95, 196, 10);
      ctx.fillStyle = '#7ad36b';
      ctx.fillRect(120, 95, 196 * U.clamp(p, 0, 1), 10);
      ctx.font = `600 10px ${FONT}`;
      ctx.fillStyle = 'rgba(230,240,220,0.85)';
      ctx.fillText(me.hp >= me.def.hp ? 'Repair: full HP' : inYard ? `Repairing ${Math.round(p * 100)}%` : 'Drive into the yard to repair', 120, 116);
    } else if (me) {
      ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = '#ffcf9a';
      ctx.fillText(me.respawnsLeft > 0 ? `You return when the wave starts (${me.respawnsLeft} left)` : 'No respawns left', 120, 100);
    }
    ctx.restore();
  };

  // Field notes: the first time a role is spotted, 4 s at the side, never in the way.
  R.drawFieldNotes = function (ctx, k) {
    const now = this.uiNow;   // real time, like the kill feed
    this.ynotes = (this.ynotes || []).filter((n) => now - n.at < 4.5);
    this.ynotes.slice(-2).forEach((n, i) => {
      const r = D.ROLES[n.role] || D.BOSSES[n.role];
      if (!r) return;
      const a = U.clamp(Math.min((now - n.at) * 4, (4.5 - (now - n.at)) * 2), 0, 1);
      const W = 250, H = 84;
      // Right edge, between the radio chat (top) and the minimap (bottom): the team list is on the left.
      const x = this.w - (W + 10) * k, y = this.h * 0.42 + i * (H + 8) * k;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(x, y);
      ctx.scale(k, k);
      ctx.fillStyle = 'rgba(30,26,18,0.86)';
      RR.roundRect(ctx, 0, 0, W, H, 9); ctx.fill();
      ctx.fillStyle = GROWN.has(n.role) ? C.glow : C.eye;
      ctx.fillRect(0, 8, 3, H - 16);
      roleIcon(ctx, n.role, 20, 18, 7, false);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `800 13px ${FONT}`;
      ctx.fillStyle = '#f4ead0';
      ctx.fillText(`Field note: ${r.name}`, 34, 18);
      ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = '#d8ccb0';
      ctx.fillText(`Wants: ${r.note.wants}`, 12, 39);
      ctx.fillStyle = '#bfe0a8';
      r.note.counters.forEach((c, j) => ctx.fillText(`• ${c}`, 12, 56 + j * 15));
      ctx.restore();
    });
  };

  // Minimap: machines as triangles, grown things as circles, crates on carriers,
  // tremor trails dotted, lit areas tinted, the base's structures.
  R.drawYieldMini = function (ctx, x, y, w, h0, s) {
    const g = this.game, h = g.harvest;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h0); ctx.clip();
    for (const l of h.lights) {
      if (!h.lightOn(l)) continue;
      ctx.fillStyle = 'rgba(255,230,140,0.13)';
      ctx.beginPath(); ctx.arc(x + l.x * s, y + l.y * s, D.STRUCTS.light.radius * s, 0, TAU); ctx.fill();
    }
    for (const st of h.structs) {
      if (st.kind === 'light') continue;
      ctx.fillStyle = !st.alive ? 'rgba(90,80,70,0.7)' : st.kind === 'silo' ? '#d8cfb4' : st.kind === 'gen' ? '#8fd0ff' : '#a08a5c';
      ctx.fillRect(x + st.ob.left * s, y + st.ob.top * s, Math.max(2, st.ob.w * s), Math.max(2, st.ob.h * s));
    }
    const team = g.tanks.filter((t) => t.alive && t.team === 0);
    const seeAll = this.seenBy() === null;
    ctx.fillStyle = 'rgba(150,110,60,0.9)';
    for (const p of h.tremors) {
      if (!seeAll && !team.some((t) => U.dist(t.x, t.y, p.x, p.y) < 400)) continue;
      ctx.fillRect(x + p.x * s - 0.8, y + p.y * s - 0.8, 1.6, 1.6);
    }
    for (const c of h.crates) if (c.state === 'dropped') { ctx.fillStyle = '#f4d25a'; ctx.fillRect(x + c.x * s - 2, y + c.y * s - 2, 4, 4); }
    for (const t of h.live) {
      if (t.yu.burrowed || !this.visible(t)) continue;
      const tx = x + t.x * s, ty = y + t.y * s, grown = GROWN.has(t.yu.role.id), big = t.yu.role.boss;
      ctx.fillStyle = grown ? C.glow : t.yu.elite ? C.gold : '#ff9a4a';
      if (grown) { ctx.beginPath(); ctx.arc(tx, ty, t.yu.rooted ? 4 : 2.6, 0, TAU); ctx.fill(); }
      else {
        const r = big ? 6 : 3.4;
        ctx.save();
        ctx.translate(tx, ty); ctx.rotate(t.angle);
        ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.8, -r * 0.75); ctx.lineTo(-r * 0.8, r * 0.75); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (t.yu.crate) { ctx.fillStyle = '#f4d25a'; ctx.fillRect(tx + 2, ty - 5, 4, 4); }
    }
    ctx.restore();
  };

  // ---- Events: effects, sounds, notes ------------------------------------------------

  const DEATH_LIFE = { rusher: 1.1, brute: 1.6, spitter: 1.2, bomber: 0.2, screamer: 1.4, sapper: 1.4, lurker: 1.5, shieldbearer: 1.5, burrower: 1.6, hive: 1.8, pod: 0.6, reaper: 2.5, bloat: 2 };

  R.consumeYield = function (e) {
    const g = this.game, me = this.subject(), W = this.watch;
    const vis = (x, y) => this.seenBy() === null || g.tanks.some((t) => t.alive && t.team === 0 && U.dist(t.x, t.y, x, y) < t.def.view) || (g.harvest && g.harvest.isLit(x, y));
    switch (e.type) {
      case 'telegraph': {
        const tg = e.tg;
        if (tg.sound) this.sound(CUE[tg.sound] || tg.sound, e.x, e.y, 0.8);
        break;
      }
      case 'ykill': {
        const u = e.unit, role = e.role;
        if (!vis(e.x, e.y)) break;
        if (!this.ycorpses) this.ycorpses = [];
        this.ycorpses.push({ role: e.nest ? 'hive' : role, nest: e.nest, x: e.x, y: e.y, angle: e.angle, L: u.def.len, W: u.def.wid, elite: e.elite, t0: this.now, life: DEATH_LIFE[role] || 1.2, seed: u.id * 1.7, sacs: u.yu.sacs });
        const grown = GROWN.has(role);
        this.addParticles(e.x, e.y, grown ? 12 : 10, { kind: grown ? 'smoke' : 'spark', speed: grown ? 60 : 200, life: grown ? 0.9 : 0.4, r: grown ? 8 : 2.2, color: grown ? '150,230,110' : '255,180,90', alpha: 0.9 });
        if (!grown) this.addParticles(e.x, e.y, role === 'reaper' || role === 'bloat' ? 30 : 6, { kind: 'smoke', speed: 40, life: 1.6, r: 9, grow: 18, color: '60,56,50', alpha: 0.5 });
        if (role === 'spitter') this.addParticles(e.x, e.y, 14, { kind: 'smoke', speed: 90, life: 0.8, r: 7, grow: 10, color: '150,225,90', alpha: 0.7 });
        if (role === 'sapper') this.addParticles(e.x, e.y, 16, { kind: 'spark', speed: 260, life: 0.5, r: 2, color: '255,230,150', alpha: 1 });
        this.sound(role === 'reaper' || role === 'bloat' ? 'explode' : grown ? 'ypulse' : role === 'rusher' ? 'yrotordown' : 'pen', e.x, e.y, role === 'reaper' || role === 'bloat' ? 1 : 0.6);
        if (e.killer === g.player && !W) this.addText(e.x, e.y - 16, e.elite ? `Elite ${D.ROLES[role] ? D.ROLES[role].name : role} down` : 'Kill', '#ffd27a', 12);
        break;
      }
      case 'yblast':
        this.addParticles(e.x, e.y, 22, { kind: 'flash', speed: 260, life: 0.35, r: 14, color: '255,170,70', alpha: 0.95 });
        this.addParticles(e.x, e.y, 16, { kind: 'smoke', speed: 70, life: 1.6, r: 14, grow: 26, color: '60,55,50', alpha: 0.55 });
        this.sound('explode', e.x, e.y, 1);
        if (me && me.alive && U.dist(me.x, me.y, e.x, e.y) < e.r * 2 && !W) this.shake = Math.max(this.shake, 0.3);
        break;
      case 'ylob':
        if (!this.ylobs) this.ylobs = [];
        this.ylobs.push({ x: e.x, y: e.y, tx: e.tx, ty: e.ty, t0: g.time, flight: e.flight });
        this.sound('ypop', e.x, e.y, 0.6);
        break;
      case 'ysplash':
        this.addParticles(e.x, e.y, 16, { kind: 'smoke', speed: 110, life: 0.6, r: 6, grow: 8, color: '160,230,90', alpha: 0.8 });
        this.sound('yhiss', e.x, e.y, 0.5);
        break;
      case 'yslam':
        this.addParticles(e.x, e.y, 14, { kind: 'smoke', speed: 140, life: 0.6, r: 8, grow: 10, color: '150,130,100', alpha: 0.6 });
        this.sound('thud', e.x, e.y, 1);
        break;
      case 'ycharge':
        this.addParticles(e.x, e.y, 14, { kind: 'spark', speed: 240, life: 0.4, r: 2.4, color: '255,200,120', alpha: 1 });
        this.sound('thud', e.x, e.y, 1);
        if (e.target === me && !W) { this.shake = Math.max(this.shake, 0.45); this.addText(me.x, me.y - 34, 'Charged!', '#ff7a66', 18, 'Tracks hit'); }
        break;
      case 'ystun':
        this.addParticles(e.x, e.y, 16, { kind: 'smoke', speed: 90, life: 1, r: 10, grow: 14, color: '150,130,100', alpha: 0.6 });
        this.sound('yclank', e.x, e.y, 1);
        if (vis(e.x, e.y)) this.addText(e.x, e.y - 40, e.stall ? 'STALLED' : 'Stunned', '#ffe36a', e.stall ? 20 : 15, e.stall ? 'Hit its sides!' : 'Rear vent open!');
        break;
      case 'yscream':
        this.addParticles(e.x, e.y, 20, { kind: 'smoke', speed: 300, life: 0.6, r: 6, grow: 20, color: '255,90,70', alpha: 0.4 });
        if (vis(e.x, e.y)) this.addText(e.x, e.y - 30, 'Screamed: you are revealed!', '#ff8a6a', 14);
        break;
      case 'yscreamcut':
        if (vis(e.x, e.y)) this.addText(e.x, e.y - 30, 'Scream cut!', '#9fdcff', 15);
        break;
      case 'yshield':
        if (!this.ysparks) this.ysparks = new Map();
        this.ysparks.set(e.unit, this.now);
        this.addParticles(e.x, e.y, 8, { kind: 'spark', speed: 220, life: 0.3, r: 2, color: '255,245,210', alpha: 1 });
        this.sound('yclank', e.x, e.y, 0.7);
        break;
      case 'ystruct':
        if (e.down) {
          this.addParticles(e.x, e.y, 18, { kind: 'spark', speed: 220, life: 0.5, r: 2.2, color: '255,220,140', alpha: 1 });
          this.addParticles(e.x, e.y, 10, { kind: 'smoke', speed: 40, life: 2, r: 12, grow: 20, color: '55,52,48', alpha: 0.5 });
          this.sound(e.kind === 'gen' || e.kind === 'light' ? 'ypowerdown' : 'explode', e.x, e.y, 1);
        } else this.sound('ypowerup', e.x, e.y, 0.8);
        break;
      case 'ycrate': {
        const txt = { taken: ['Crate taken!', '#ff8a6a'], returned: ['Crate saved', '#7ad36b'], lost: ['Crate lost', '#ee5d4a'], dropped: ['Crate dropped', '#f4d25a'] }[e.what];
        if (txt && (e.what !== 'taken' || vis(e.x, e.y))) this.addText(e.x, e.y - 22, txt[0], txt[1], 14);
        if (e.what === 'lost' && SS.audio && !this.quiet) SS.audio.play('ylost', 0.6);
        if (e.what === 'returned') this.sound('click', e.x, e.y, 0.8);
        break;
      }
      case 'ynote':
        if (!this.ynoteSeen) this.ynoteSeen = new Set();
        if (this.ynoteSeen.has(e.role)) break;
        this.ynoteSeen.add(e.role);
        if (!this.ynotes) this.ynotes = [];
        this.ynotes.push({ role: e.role, at: this.uiNow });   // text: real time, readable at any game speed
        break;
      case 'ywave':
        this.ybanner = { text: `WAVE ${e.n}: ${e.label.toUpperCase()}`, sub: e.event ? `${D.EVENTS[e.event].name}: ${D.EVENTS[e.event].note}` : null, until: this.uiNow + 3 };
        if (SS.audio && !this.quiet) SS.audio.play('ysting', 0.7);
        break;
      case 'ywaveend':
        this.ybanner = { text: `WAVE ${e.n} CLEARED`, col: '#9fe88a', until: this.uiNow + 2.5 };
        break;
      case 'yboss':
        this.ybanner = { text: D.BOSSES[e.id].name.toUpperCase(), sub: D.BOSSES[e.id].note.counters[0], col: '#ffb27a', until: this.uiNow + 3.5 };
        if (SS.audio && !this.quiet) SS.audio.play('ysting', 1);
        break;
      case 'yphase':
        this.ybanner = { text: `${D.BOSSES[e.id].name}: ${e.name}`, sub: e.note, col: '#ffb27a', until: this.uiNow + 3 };
        if (SS.audio && !this.quiet) SS.audio.play('ysting', 1);
        break;
      case 'ysurface':
        this.addParticles(e.x, e.y, 18, { kind: 'smoke', speed: 120, life: 0.9, r: 8, grow: 12, color: '110,85,55', alpha: 0.7 });
        this.sound('yrumble', e.x, e.y, 0.8);
        if (e.forced && vis(e.x, e.y)) this.addText(e.x, e.y - 30, 'Forced up!', '#9fdcff', 14);
        break;
      case 'ynest':
        this.addParticles(e.x, e.y, 14, { kind: 'smoke', speed: 60, life: 1.4, r: 10, grow: 12, color: '140,220,100', alpha: 0.5 });
        this.sound('ypulse', e.x, e.y, 1);
        break;
      case 'yhatch':
      case 'ysac':
      case 'ysplit':
        this.addParticles(e.x, e.y, e.type === 'ysplit' ? 30 : 14, { kind: 'smoke', speed: 120, life: 0.9, r: 9, grow: 14, color: '150,230,90', alpha: 0.7 });
        this.sound(e.type === 'yhatch' ? 'ypulse' : 'yhiss', e.x, e.y, 0.9);
        break;
      case 'ydrum':
        this.addParticles(e.x, e.y, 10, { kind: 'smoke', speed: 160, life: 0.4, r: 4, grow: 14, color: '242,193,78', alpha: 0.35 });
        this.sound('ydrum', e.x, e.y, 0.35);
        break;
      case 'yalpha':
        this.sound('yrotor', e.x, e.y, 0.8);
        break;
      case 'yrespawn':
        this.addParticles(e.x, e.y, 14, { kind: 'flash', speed: 90, life: 0.5, r: 8, color: '122,214,107', alpha: 0.7 });
        if (e.tank === me && !W) this.addText(e.x, e.y - 36, 'Back in the fight', '#7ad36b', 17, 'Half HP');
        break;
      default:
        break;
    }
  };

  // Telegraph sound names -> audio cues.
  const CUE = { rotor: 'yrotor', stamp: 'ystamp', hiss: 'yhiss', beep: 'ybeep', siren: 'ysiren', grind: 'ygrind', click: 'yclick', clank: 'yclank', rumble: 'yrumble', pulse: 'ypulse', reaper: 'yreaper' };

  // ---- Sound cues (synthesised through audio.js) -----------------------------------------

  if (SS.audio && SS.audio.cues) {
    Object.assign(SS.audio.cues, {
      yrotor: (v, noise, tone) => { tone('sawtooth', 300, 900, 0.4, 0.08 * v); noise(0.4, 'bandpass', 1200, 3000, 0.12 * v, 4); },
      yrotordown: (v, noise, tone) => { tone('sawtooth', 700, 120, 0.5, 0.08 * v); },
      ystamp: (v, noise, tone) => { noise(0.18, 'lowpass', 400, 80, 0.8 * v); tone('sine', 80, 40, 0.3, 0.6 * v); tone('sawtooth', 70, 140, 1.1, 0.12 * v); },
      yhiss: (v, noise) => { noise(0.55, 'highpass', 3000, 6000, 0.22 * v); },
      ypop: (v, noise, tone) => { tone('sine', 500, 160, 0.12, 0.3 * v); },
      ybeep: (v, noise, tone) => { tone('square', 880, 1760, 0.55, 0.09 * v); },
      ysiren: (v, noise, tone) => { tone('sawtooth', 300, 1100, 2.4, 0.07 * v); tone('sine', 310, 1120, 2.4, 0.08 * v); },
      ygrind: (v, noise) => { noise(0.7, 'bandpass', 900, 1500, 0.3 * v, 6); },
      yclick: (v, noise, tone) => { tone('square', 2400, 2200, 0.04, 0.2 * v); },
      yclank: (v, noise, tone) => { tone('triangle', 640, 300, 0.25, 0.25 * v); noise(0.08, 'highpass', 3000, 0, 0.2 * v); },
      yrumble: (v, noise, tone) => { noise(1.4, 'lowpass', 160, 60, 0.6 * v); tone('sine', 45, 35, 1.3, 0.3 * v); },
      ypulse: (v, noise, tone) => { tone('sine', 90, 55, 0.5, 0.45 * v); },
      ydrum: (v, noise, tone) => { tone('sine', 120, 60, 0.18, 0.5 * v); noise(0.06, 'lowpass', 300, 100, 0.3 * v); },
      yreaper: (v, noise, tone) => { tone('sawtooth', 55, 110, 1.4, 0.25 * v); noise(1.4, 'lowpass', 300, 900, 0.4 * v); },
      ysting: (v, noise, tone) => { tone('triangle', 220, 220, 0.5, 0.2 * v); tone('triangle', 330, 165, 0.9, 0.18 * v); },
      ypowerdown: (v, noise, tone) => { tone('sawtooth', 240, 40, 0.9, 0.15 * v); },
      ypowerup: (v, noise, tone) => { tone('sine', 120, 480, 0.5, 0.15 * v); },
      ylost: (v, noise, tone) => { tone('triangle', 440, 220, 0.6, 0.2 * v); },
    });
  }

  SS.yieldRender = { SPRITES, drawUnitSprite, roleIcon, stencil, crateIcon };
})();
