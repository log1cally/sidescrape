// Armour model: which face a shell strikes, at what angle, and what happens.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const { DEG, clamp } = SS.util;

  const RICOCHET_ANGLE = 70 * DEG;   // impacts steeper than this bounce...
  const OVERMATCH_RATIO = 4;         // ...unless the gun out-pens the plate this many times over
  const NORMALISATION = 5 * DEG;     // shells bite slightly into sloped plates
  const PEN_SPREAD = 0.10;           // penetration varies +/-10% per shot
  const DMG_SPREAD = 0.10;           // damage varies +/-10% per shot

  function faceOf(nx, ny) {
    if (nx > 0) return 'front';
    if (nx < 0) return 'rear';
    return 'side';
  }

  // Angle between the shell path and the plate's normal (0 = square-on).
  function impactAngle(ldx, ldy, nx, ny) {
    const len = FM.hypot(ldx, ldy) || 1;
    const cos = Math.abs((ldx * nx + ldy * ny) / len);
    return FM.acos(clamp(cos, 0, 1));
  }

  function effectiveArmour(nominal, angle) {
    const a = Math.max(0, angle - NORMALISATION);
    return nominal / Math.max(0.05, FM.cos(a));
  }

  function evaluate(pen, nominal, angle) {
    const ricochet = angle > RICOCHET_ANGLE && pen < nominal * OVERMATCH_RATIO;
    return { ricochet, eff: effectiveArmour(nominal, angle) };
  }

  // Aim marker colour before the shot.
  function verdict(pen, nominal, angle) {
    const { ricochet, eff } = evaluate(pen, nominal, angle);
    if (ricochet) return 'red';
    if (pen * (1 - PEN_SPREAD) >= eff) return 'green';
    if (pen * (1 + PEN_SPREAD) < eff) return 'red';
    return 'amber';
  }

  // Machine-gun rounds over-penetrate thin plates: they punch straight through and
  // do less harm inside (x0.45 at 20 mm or less, full damage from 45 mm up).
  function overpen(gun, nominal) {
    return gun.weapon === 'mg' ? clamp(nominal / 45, 0.45, 1) : 1;
  }

  // hit: { nx, ny, ldx, ldy } from geom.segVsObb in the target's local frame.
  function resolveShot(gun, target, hit, rng) {
    const face = faceOf(hit.nx, hit.ny);
    const nominal = target.def.armour[face];
    const angle = impactAngle(hit.ldx, hit.ldy, hit.nx, hit.ny);
    const { ricochet, eff } = evaluate(gun.pen, nominal, angle);
    const res = { face, nominal, angle, eff, outcome: 'pen', damage: 0, module: null };
    if (ricochet) {
      res.outcome = 'ricochet';
    } else {
      const roll = gun.pen * (1 + (rng() * 2 - 1) * PEN_SPREAD);
      if (roll < eff) res.outcome = 'nopen';
      else res.damage = Math.round(gun.dmg * (1 + (rng() * 2 - 1) * DMG_SPREAD) * overpen(gun, nominal));
    }
    const m = rng();
    if (face === 'side' && m < 0.2) res.module = 'tracks';
    else if (res.outcome === 'pen' && face === 'rear' && m < 0.35) res.module = 'engine';
    else if (res.outcome === 'pen' && face === 'front' && m < 0.15) res.module = 'gun';
    return res;
  }

  SS.armour = {
    RICOCHET_ANGLE, OVERMATCH_RATIO, NORMALISATION, PEN_SPREAD, DMG_SPREAD,
    faceOf, impactAngle, effectiveArmour, evaluate, verdict, resolveShot,
  };
})();
