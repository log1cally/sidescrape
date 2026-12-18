// Collision geometry. An OBB is { x, y, angle, hw, hh }: centre, facing angle,
// half length along the facing axis (hw) and half width across it (hh).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const { clamp } = SS.util;

  function obbRadius(o) {
    return Math.sqrt(o.hw * o.hw + o.hh * o.hh);
  }

  function obbCorners(o) {
    const c = FM.cos(o.angle), s = FM.sin(o.angle);
    const ax = c * o.hw, ay = s * o.hw, bx = -s * o.hh, by = c * o.hh;
    return [
      { x: o.x + ax + bx, y: o.y + ay + by },
      { x: o.x + ax - bx, y: o.y + ay - by },
      { x: o.x - ax - bx, y: o.y - ay - by },
      { x: o.x - ax + bx, y: o.y - ay + by },
    ];
  }

  function projRadius(o, axx, axy) {
    const c = FM.cos(o.angle), s = FM.sin(o.angle);
    return o.hw * Math.abs(c * axx + s * axy) + o.hh * Math.abs(-s * axx + c * axy);
  }

  // Separating axis test. Returns the push that moves A out of B, or null.
  function obbVsObb(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    const rr = obbRadius(a) + obbRadius(b);
    if (dx * dx + dy * dy > rr * rr) return null;
    const ca = FM.cos(a.angle), sa = FM.sin(a.angle);
    const cb = FM.cos(b.angle), sb = FM.sin(b.angle);
    const axes = [ca, sa, -sa, ca, cb, sb, -sb, cb];
    let best = Infinity, bx = 0, by = 0;
    for (let i = 0; i < 8; i += 2) {
      const ax = axes[i], ay = axes[i + 1];
      const d = dx * ax + dy * ay;
      const overlap = projRadius(a, ax, ay) + projRadius(b, ax, ay) - Math.abs(d);
      if (overlap <= 0) return null;
      if (overlap < best) {
        best = overlap;
        const sg = d < 0 ? -1 : 1;
        bx = ax * sg;
        by = ay * sg;
      }
    }
    return { x: bx * best, y: by * best, depth: best };
  }

  // Returns the push that moves the box out of the circle, or null.
  function obbVsCircle(o, cx, cy, r) {
    const c = FM.cos(o.angle), s = FM.sin(o.angle);
    const rx = cx - o.x, ry = cy - o.y;
    const lx = rx * c + ry * s, ly = -rx * s + ry * c;
    const qx = clamp(lx, -o.hw, o.hw), qy = clamp(ly, -o.hh, o.hh);
    const ddx = lx - qx, ddy = ly - qy;
    const d2 = ddx * ddx + ddy * ddy;
    if (d2 >= r * r) return null;
    let nx, ny, depth;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      nx = ddx / d;
      ny = ddy / d;
      depth = r - d;
    } else {
      const px = o.hw - Math.abs(lx), py = o.hh - Math.abs(ly);
      if (px < py) {
        nx = Math.sign(lx) || 1; ny = 0; depth = px + r;
      } else {
        nx = 0; ny = Math.sign(ly) || 1; depth = py + r;
      }
    }
    const wx = nx * c - ny * s, wy = nx * s + ny * c;
    return { x: -wx * depth, y: -wy * depth, depth };
  }

  // Segment p0->p1 against an OBB. Returns { t, nx, ny, ldx, ldy } where
  // (nx, ny) is the struck face normal and (ldx, ldy) the segment direction,
  // both in the box's local frame (+x = front). Null if no hit.
  function segVsObb(x0, y0, x1, y1, o) {
    const c = FM.cos(o.angle), s = FM.sin(o.angle);
    const ax = x0 - o.x, ay = y0 - o.y, bx = x1 - o.x, by = y1 - o.y;
    const lx0 = ax * c + ay * s, ly0 = -ax * s + ay * c;
    const lx1 = bx * c + by * s, ly1 = -bx * s + by * c;
    const dx = lx1 - lx0, dy = ly1 - ly0;
    let tmin = 0, tmax = 1, nx = 0, ny = 0;

    if (Math.abs(dx) < 1e-9) {
      if (lx0 < -o.hw || lx0 > o.hw) return null;
    } else {
      let t1 = (-o.hw - lx0) / dx, t2 = (o.hw - lx0) / dx, n = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; n = 1; }
      if (t1 > tmin) { tmin = t1; nx = n; ny = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
    if (Math.abs(dy) < 1e-9) {
      if (ly0 < -o.hh || ly0 > o.hh) return null;
    } else {
      let t1 = (-o.hh - ly0) / dy, t2 = (o.hh - ly0) / dy, n = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; n = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = n; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
    if (nx === 0 && ny === 0) {
      // Segment starts inside the box: pick the nearest face.
      if (Math.abs(lx0) / o.hw > Math.abs(ly0) / o.hh) nx = Math.sign(lx0) || 1;
      else ny = Math.sign(ly0) || 1;
    }
    return { t: tmin, nx, ny, ldx: dx, ldy: dy };
  }

  // Returns the entry parameter t in [0, 1], 0 if starting inside, or null.
  function segVsCircle(x0, y0, x1, y1, cx, cy, r) {
    const dx = x1 - x0, dy = y1 - y0, fx = x0 - cx, fy = y0 - cy;
    const cc = fx * fx + fy * fy - r * r;
    if (cc <= 0) return 0;
    const a = dx * dx + dy * dy;
    if (a < 1e-12) return null;
    const b = 2 * (fx * dx + fy * dy);
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : null;
  }

  SS.geom = { obbRadius, obbCorners, projRadius, obbVsObb, obbVsCircle, segVsObb, segVsCircle };
})();
