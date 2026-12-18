// Shared maths helpers and a seeded random number generator.
(function () {
  'use strict';
  const SS = (globalThis.SS = globalThis.SS || {});

  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Wrap an angle into [-PI, PI).
  function wrapAngle(a) {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  }

  // Signed shortest rotation from `current` to `target`.
  function angleDiff(target, current) {
    return wrapAngle(target - current);
  }

  function rotateToward(current, target, maxStep) {
    const d = angleDiff(target, current);
    if (Math.abs(d) <= maxStep) return wrapAngle(target);
    return wrapAngle(current + Math.sign(d) * maxStep);
  }

  function approach(v, target, step) {
    if (v < target) return Math.min(v + step, target);
    if (v > target) return Math.max(v - step, target);
    return v;
  }

  function dist(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // mulberry32: small, fast, deterministic.
  function makeRng(seed) {
    let s = seed >>> 0;
    const f = function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = (a, b) => a + (b - a) * f();
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    // Approximately normal, mean 0, standard deviation 1.
    f.gauss = () => (f() + f() + f() + f() - 2) / 0.57735;
    return f;
  }


  // ---- Fixed maths (22 Nov 2026) ------------------------------------------------------
  // The battle code's sin, cos, atan2, exp, acos and hypot, written in plain arithmetic
  // (+ - * / and sqrt, which every JavaScript engine computes exactly alike). Math.sin and
  // the others are allowed to differ in the last bit between engines, and they do: Chrome
  // 156 and Node 24 disagree, and a battle is chaotic, so a one-bit difference grew into a
  // different battle (a bot battle found in Node played out differently in the browser,
  // and replays recorded in a browser drifted in Node). These are fdlibm 5.3's algorithms,
  // as V8 uses them, so the results are bit for bit Node 24's (checked over millions of
  // inputs, game ranges and special values): battles and replays made in Node are unchanged.
  // Drawing code can keep using Math; anything that decides a battle uses FM.
  const FM = (() => {
    const F = new Float64Array(1), W = new Int32Array(F.buffer);   // little-endian: W[0] low word, W[1] high word
    const HI = (x) => { F[0] = x; return W[1]; };
    const LO = (x) => { F[0] = x; return W[0]; };
    const withHi = (x, hi) => { F[0] = x; W[1] = hi; return F[0]; };
    const withLo = (x, lo) => { F[0] = x; W[0] = lo; return F[0]; };
    const fromWords = (hi, lo) => { W[1] = hi; W[0] = lo; return F[0]; };
    const PI = 3.1415926535897931160E+00;

    // sin and cos: reduce to [-pi/4, pi/4], then a polynomial.
    const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
      S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
    function kSin(x, y, iy) {
      const ix = HI(x) & 0x7fffffff;
      if (ix < 0x3e400000) { if ((x | 0) === 0) return x; }
      const z = x * x, v = z * x;
      const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
      if (iy === 0) return x + v * (S1 + z * r);
      return x - ((z * (0.5 * y - v * r) - y) - v * S1);
    }
    const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
      C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
    function kCos(x, y) {
      const ix = HI(x) & 0x7fffffff;
      if (ix < 0x3e400000) { if ((x | 0) === 0) return 1; }
      const z = x * x;
      const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
      if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
      const qx = ix > 0x3fe90000 ? 0.28125 : fromWords(ix - 0x00200000, 0);
      const hz = 0.5 * z - qx, a = 1 - qx;
      return a - (hz - (z * r - x * y));
    }
    const NPIO2_HW = [0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A,
      0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A, 0x403DD85A, 0x403F6A7A,
      0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C, 0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB];
    const invpio2 = 6.36619772367581382433e-01, pio2_1 = 1.57079632673412561417e+00, pio2_1t = 6.07710050650619224932e-11,
      pio2_2 = 6.07710050630396597660e-11, pio2_2t = 2.02226624879595063154e-21, pio2_3 = 2.02226624871116645580e-21, pio2_3t = 8.47842766036889956997e-32;
    const Y = [0, 0];
    // x minus the nearest multiple n of pi/2, as Y[0] + Y[1]; returns n. Exact for |x| up
    // to 2^19 pi/2 (about 820,000), far beyond any angle a battle sees.
    function remPio2(x) {
      const hx = HI(x), ix = hx & 0x7fffffff;
      if (ix <= 0x3fe921fb) { Y[0] = x; Y[1] = 0; return 0; }
      if (ix < 0x4002d97c) {
        if (hx > 0) {
          let z = x - pio2_1;
          if (ix !== 0x3ff921fb) { Y[0] = z - pio2_1t; Y[1] = (z - Y[0]) - pio2_1t; }
          else { z -= pio2_2; Y[0] = z - pio2_2t; Y[1] = (z - Y[0]) - pio2_2t; }
          return 1;
        }
        let z = x + pio2_1;
        if (ix !== 0x3ff921fb) { Y[0] = z + pio2_1t; Y[1] = (z - Y[0]) + pio2_1t; }
        else { z += pio2_2; Y[0] = z + pio2_2t; Y[1] = (z - Y[0]) + pio2_2t; }
        return -1;
      }
      let t = Math.abs(x);
      const n = (t * invpio2 + 0.5) | 0, fn = n;
      let r = t - fn * pio2_1, w = fn * pio2_1t;
      if (n < 32 && ix !== NPIO2_HW[n - 1]) {
        Y[0] = r - w;
      } else {
        const j = ix >> 20;
        Y[0] = r - w;
        let i = j - ((HI(Y[0]) >> 20) & 0x7ff);
        if (i > 16) {
          t = r; w = fn * pio2_2; r = t - w; w = fn * pio2_2t - ((t - r) - w); Y[0] = r - w;
          i = j - ((HI(Y[0]) >> 20) & 0x7ff);
          if (i > 49) { t = r; w = fn * pio2_3; r = t - w; w = fn * pio2_3t - ((t - r) - w); Y[0] = r - w; }
        }
      }
      Y[1] = (r - Y[0]) - w;
      if (hx < 0) { Y[0] = -Y[0]; Y[1] = -Y[1]; return -n; }
      return n;
    }
    function sin(x) {
      const ix = HI(x) & 0x7fffffff;
      if (ix <= 0x3fe921fb) return kSin(x, 0, 0);
      if (ix >= 0x7ff00000) return x - x;
      switch (remPio2(x) & 3) {
        case 0: return kSin(Y[0], Y[1], 1);
        case 1: return kCos(Y[0], Y[1]);
        case 2: return -kSin(Y[0], Y[1], 1);
        default: return -kCos(Y[0], Y[1]);
      }
    }
    function cos(x) {
      const ix = HI(x) & 0x7fffffff;
      if (ix <= 0x3fe921fb) return kCos(x, 0);
      if (ix >= 0x7ff00000) return x - x;
      switch (remPio2(x) & 3) {
        case 0: return kCos(Y[0], Y[1]);
        case 1: return -kSin(Y[0], Y[1], 1);
        case 2: return -kCos(Y[0], Y[1]);
        default: return kSin(Y[0], Y[1], 1);
      }
    }

    // atan and atan2.
    const atanhi = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
    const atanlo = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
    const aT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
      9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
      4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02];
    function atan(x) {
      const hx = HI(x), ix = hx & 0x7fffffff;
      let id;
      if (ix >= 0x44100000) {
        if (ix > 0x7ff00000 || (ix === 0x7ff00000 && LO(x) !== 0)) return x + x;
        return hx > 0 ? atanhi[3] + atanlo[3] : -atanhi[3] - atanlo[3];
      }
      if (ix < 0x3fdc0000) {
        if (ix < 0x3e400000) return x;
        id = -1;
      } else {
        x = Math.abs(x);
        if (ix < 0x3ff30000) {
          if (ix < 0x3fe60000) { id = 0; x = (2 * x - 1) / (2 + x); }
          else { id = 1; x = (x - 1) / (x + 1); }
        } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); }
        else { id = 3; x = -1 / x; }
      }
      const z = x * x, w = z * z;
      const s1 = z * (aT[0] + w * (aT[2] + w * (aT[4] + w * (aT[6] + w * (aT[8] + w * aT[10])))));
      const s2 = w * (aT[1] + w * (aT[3] + w * (aT[5] + w * (aT[7] + w * aT[9]))));
      if (id < 0) return x - x * (s1 + s2);
      const zz = atanhi[id] - ((x * (s1 + s2) - atanlo[id]) - x);
      return hx < 0 ? -zz : zz;
    }
    const pi_o_4 = 7.8539816339744827900E-01, pi_o_2 = 1.5707963267948965580E+00, pi_lo = 1.2246467991473531772E-16;
    function atan2(y, x) {
      if (x !== x || y !== y) return x + y;
      const hx = HI(x), ix = hx & 0x7fffffff, lx = LO(x), hy = HI(y), iy = hy & 0x7fffffff, ly = LO(y);
      if (((hx - 0x3ff00000) | lx) === 0) return atan(y);
      let m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
      if ((iy | ly) === 0) {
        switch (m) { case 0: case 1: return y; case 2: return PI; default: return -PI; }
      }
      if ((ix | lx) === 0) return hy < 0 ? -pi_o_2 : pi_o_2;
      if (ix === 0x7ff00000) {
        if (iy === 0x7ff00000) {
          switch (m) { case 0: return pi_o_4; case 1: return -pi_o_4; case 2: return 3 * pi_o_4; default: return -3 * pi_o_4; }
        }
        switch (m) { case 0: return 0; case 1: return -0; case 2: return PI; default: return -PI; }
      }
      if (iy === 0x7ff00000) return hy < 0 ? -pi_o_2 : pi_o_2;
      const k = (iy - ix) >> 20;
      let z;
      if (k > 60) { z = pi_o_2 + 0.5 * pi_lo; m &= 1; }
      else if (hx < 0 && k < -60) z = 0;
      else z = atan(Math.abs(y / x));
      switch (m) {
        case 0: return z;
        case 1: return -z;
        case 2: return PI - (z - pi_lo);
        default: return (z - pi_lo) - PI;
      }
    }

    // exp.
    const ln2HI = [6.93147180369123816490e-01, -6.93147180369123816490e-01], ln2LO = [1.90821492927058770002e-10, -1.90821492927058770002e-10];
    const invln2 = 1.44269504088896338700e+00, P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03,
      P3 = 6.61375632143793436117e-05, P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;
    const o_threshold = 7.09782712893383973096e+02, u_threshold = -7.45133219101941108420e+02, twom1000 = 9.33263618503218878990e-302;
    function exp(x) {
      let hx = HI(x);
      const xsb = (hx >>> 31) & 1;
      hx &= 0x7fffffff;
      if (hx >= 0x40862E42) {
        if (hx >= 0x7ff00000) { if (((hx & 0xfffff) | LO(x)) !== 0) return x + x; return xsb === 0 ? x : 0; }
        if (x > o_threshold) return Infinity;
        if (x < u_threshold) return 0;
      }
      let hi = 0, lo = 0, k = 0;
      if (hx > 0x3fd62e42) {
        if (hx < 0x3FF0A2B2) { hi = x - ln2HI[xsb]; lo = ln2LO[xsb]; k = 1 - xsb - xsb; }
        else { k = (invln2 * x + (xsb ? -0.5 : 0.5)) | 0; hi = x - k * ln2HI[0]; lo = k * ln2LO[0]; }
        x = hi - lo;
      } else if (hx < 0x3e300000) {
        return 1 + x;
      }
      const t = x * x;
      const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
      if (k === 0) return 1 - ((x * c) / (c - 2) - x);
      const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
      if (k >= -1021) return withHi(y, HI(y) + (k << 20));
      return withHi(y, HI(y) + ((k + 1000) << 20)) * twom1000;
    }

    // acos.
    const pio2_hi = 1.57079632679489655800e+00, pio2_lo = 6.12323399573676603587e-17,
      pS0 = 1.66666666666666657415e-01, pS1 = -3.25565818622400915405e-01, pS2 = 2.01212532134862925881e-01,
      pS3 = -4.00555345006794114027e-02, pS4 = 7.91534994289814532176e-04, pS5 = 3.47933107596021167570e-05,
      qS1 = -2.40339491173441421878e+00, qS2 = 2.02094576023350569471e+00, qS3 = -6.88283971605453293030e-01, qS4 = 7.70381505559019352791e-02;
    function acos(x) {
      const hx = HI(x), ix = hx & 0x7fffffff;
      if (ix >= 0x3ff00000) {
        if (((ix - 0x3ff00000) | LO(x)) === 0) return hx > 0 ? 0 : PI + 2 * pio2_lo;
        return NaN;
      }
      if (ix < 0x3fe00000) {
        if (ix <= 0x3c600000) return pio2_hi + pio2_lo;
        const z = x * x;
        const p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
        const q = 1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
        return pio2_hi - (x - (pio2_lo - x * (p / q)));
      } else if (hx < 0) {
        const z = (1 + x) * 0.5;
        const p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
        const q = 1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
        const s = Math.sqrt(z), w = (p / q) * s - pio2_lo;
        return PI - 2 * (s + w);
      }
      const z = (1 - x) * 0.5, s = Math.sqrt(z), df = withLo(s, 0);
      const c = (z - df * df) / (s + df);
      const p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
      const q = 1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
      return 2 * (df + ((p / q) * s + c));
    }

    // hypot of two numbers, as V8 does it: scale by the larger, Kahan-sum the squares.
    function hypot(a, b) {
      if (a !== a || b !== b) return Math.abs(a) === Infinity || Math.abs(b) === Infinity ? Infinity : NaN;
      const x = Math.abs(a), y = Math.abs(b), max = x > y ? x : y;
      if (max === Infinity) return Infinity;
      if (max === 0) return 0;
      let sum = 0, comp = 0, n = x / max, summand = n * n - comp, pre = sum + summand;
      comp = (pre - sum) - summand; sum = pre;
      n = y / max; summand = n * n - comp; pre = sum + summand;
      comp = (pre - sum) - summand; sum = pre;
      return Math.sqrt(sum) * max;
    }

    // Replays recorded in a browser before the fixed maths used that browser's own Math:
    // with FM.native set (by the Game, from replay.js legacyOf) they play back with it again.
    const api = { native: false };
    api.sin = (x) => (api.native ? Math.sin(x) : sin(x));
    api.cos = (x) => (api.native ? Math.cos(x) : cos(x));
    api.atan = (x) => (api.native ? Math.atan(x) : atan(x));
    api.atan2 = (y, x) => (api.native ? Math.atan2(y, x) : atan2(y, x));
    api.exp = (x) => (api.native ? Math.exp(x) : exp(x));
    api.acos = (x) => (api.native ? Math.acos(x) : acos(x));
    api.hypot = (a, b) => (api.native ? Math.hypot(a, b) : hypot(a, b));
    return api;
  })();

  SS.util = { TAU, DEG, clamp, lerp, wrapAngle, angleDiff, rotateToward, approach, dist, makeRng, FM };
})();
