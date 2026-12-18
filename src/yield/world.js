// Harvest Night's world: the base (silos, crates, generators, floodlights,
// barricades) on a per-battle copy of the map, the light grid, flow fields on
// the nav grid, acid puddles, telegraphs and the three Yield damage types.
// No DOM: runs headless in Node like sim.js.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util, G = SS.geom, A = SS.armour;
  const D = SS.yieldData;
  const CELL = SS.map.CELL, CLEAR = SS.map.CLEAR;
  const FAR = 0x3fffffff;

  // One per Harvest Night battle (game.harvest). The other src/yield files add
  // their methods to this prototype.
  class Harvest {
    constructor(game, opts) {
      this.g = game;
      this.opts = opts;
      this.rng = U.makeRng(game.seed * 7 + 101);      // world events: blast tracking, crate spill
      this.size = game.teamSize;
      this.sizeRow = D.TEAM_SIZE[this.size];
      this.enemyLevel = game.difficulty[1];
      this.allyLevel = game.difficulty[0];
      this.diff = D.DIFFICULTY[this.enemyLevel] || D.DIFFICULTY.normal;
      this.tune = D.TUNING.level[this.enemyLevel] || D.TUNING.level.normal;
      // The base's layout for this battle's map (opts.harvestMap; Holloway when missing).
      this.mapId = D.LAYOUTS[opts.harvestMap] ? opts.harvestMap : 'holloway';
      this.layout = D.layoutFor(this.mapId);
      this.live = [];            // live Yield units (Tank objects with .yu)
      this.wrecks = [];          // destroyed player tanks still lying on the map
      this.structs = [];
      this.crates = [];
      this.puddles = [];
      this.fuses = [];           // death blasts and bursts waiting on their telegraph
      this.tgs = [];             // telegraphs on the ground now
      this.knocks = [];          // player tanks being knocked back
      this.tremors = [];         // { x, y, t, unit } points of Burrower trails
      this.tgSeq = 0;
      this.violations = [];      // damage that came without a telegraph (a bug: tests check it stays empty)
      this.lightVersion = 0;
      this.navVersion = 0;
      this.blackout = false;
      this.viewMul = 1;
      this.stats = {
        kills: {}, deaths: {}, telegraphs: {}, spawned: {}, spent: [], budgets: [], wavesCleared: 0, dmgBy: {},
        cratesLost: 0, bossStart: null, bossTime: null, mutants: 0, escaped: 0, elites: 0,
      };
      this.buildWorld();
    }

    // ---- The map and the base ----------------------------------------------------

    buildWorld() {
      // forGame: maps with props (Thistledown) get their own props and nav grid per battle;
      // Holloway has none, so this is the shared map, exactly as before.
      const g = this.g, L = this.layout, base = SS.map.forGame(L.map);
      // A copy of the map for this battle only: the shared one is cached for every battle.
      const m = Object.create(base);
      m.obstacles = base.obstacles.slice();
      m.nav = { cols: base.nav.cols, rows: base.nav.rows, cell: base.nav.cell, blocked: base.nav.blocked.slice() };
      m.bases = [{ team: 0, x: L.yard.x, y: L.yard.y, r: L.yard.r }];
      m.harvestBase = base;
      this.map = m;
      g.map = m;
      g.refreshBlockers();   // water and solid props block tanks (none on Holloway)
      g.navExtra = new Uint8Array(m.nav.cols * m.nav.rows);
      const S = D.STRUCTS;
      const add = (kind, x, y, w, h, hp, extra) => {
        const s = { id: this.structs.length, kind, x, y, w, h, hp, max: hp, alive: true, restore: 0, lastHitAt: -99, hitBy: null, ...extra };
        s.ob = { kind: 'rect', type: kind, struct: s, x, y, angle: 0, hw: w / 2, hh: h / 2, left: x - w / 2, top: y - h / 2, w, h };
        m.obstacles.push(s.ob);
        this.structs.push(s);
        return s;
      };
      const nSilo = this.sizeRow.silos, nGen = this.sizeRow.gens;
      this.silos = L.silos[nSilo].map(([x, y]) => add('silo', x, y, L.siloSize, L.siloSize, S.silo.hp, { crates: [] }));
      this.gens = L.gens[nGen].map(([x, y]) => add('gen', x, y, L.genSize[0], L.genSize[1], S.gen.hp, { lights: [] }));
      L.lights[nGen].forEach(([x, y], i) => {
        const gen = this.gens[Math.floor(i / 4)];
        const s = add('light', x, y, L.lightSize, L.lightSize, S.light.hp, { gen });
        gen.lights.push(s);
      });
      this.lights = this.structs.filter((s) => s.kind === 'light');
      this.barricades = L.barricades.map(([x, y, w, h]) => add('barricade', x + w / 2, y + h / 2, w, h, S.barricade.hp));
      for (const s of this.silos) {
        for (let k = 0; k < S.silo.crates; k++) {
          const c = { id: this.crates.length, home: s, state: 'home', x: s.x, y: s.y, carrier: null, returnT: 0 };
          s.crates.push(c);
          this.crates.push(c);
        }
      }
      this.totalCrates = this.crates.length;
      this.refreshNav(0, 0, m.W, m.H);
      this.lit = new Uint8Array(m.nav.cols * m.nav.rows);
      this.lightDirty = true;
      this.rebuildLight();
      this.buildBuckets();
      this.flows = new Map();
      this.fat = null;
      this.pad = L.pad;
    }

    // Nav cells near structures are blocked; recomputed in a window when a barricade falls.
    refreshNav(x0, y0, x1, y1) {
      const m = this.map, n = m.nav, base = m.harvestBase.nav.blocked;
      const i0 = Math.max(0, Math.floor(x0 / CELL)), i1 = Math.min(n.cols - 1, Math.floor(x1 / CELL));
      const j0 = Math.max(0, Math.floor(y0 / CELL)), j1 = Math.min(n.rows - 1, Math.floor(y1 / CELL));
      const live = this.structs.filter((s) => s.ob.inMap !== false);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * n.cols + i;
          let b = base[k];
          if (!b) {
            const x = (i + 0.5) * CELL, y = (j + 0.5) * CELL;
            for (const s of live) {
              const o = s.ob;
              if (x > o.left - CLEAR && x < o.left + o.w + CLEAR && y > o.top - CLEAR && y < o.top + o.h + CLEAR) { b = 1; break; }
            }
          }
          n.blocked[k] = b;
        }
      }
      this.navVersion++;
      this.fat = null;
      this.tight = null;
    }

    // Static obstacles sorted into 200 px buckets, so a unit only checks the few near it.
    buildBuckets() {
      const m = this.map, B = 200;
      const cols = Math.ceil(m.W / B), rows = Math.ceil(m.H / B);
      const cells = Array.from({ length: cols * rows }, () => []);
      const put = (item, x0, y0, x1, y1) => {
        for (let j = Math.max(0, Math.floor((y0 - 70) / B)); j <= Math.min(rows - 1, Math.floor((y1 + 70) / B)); j++) {
          for (let i = Math.max(0, Math.floor((x0 - 70) / B)); i <= Math.min(cols - 1, Math.floor((x1 + 70) / B)); i++) cells[j * cols + i].push(item);
        }
      };
      for (const o of m.obstacles) if (o.inMap !== false) put(o, o.left, o.top, o.left + o.w, o.top + o.h);
      for (const r of m.rocks) put(r, r.x - r.r, r.y - r.r, r.x + r.r, r.y + r.r);
      this.buckets = { B, cols, rows, cells };
    }

    nearStatic(x, y) {
      const b = this.buckets;
      const i = U.clamp(Math.floor(x / b.B), 0, b.cols - 1), j = U.clamp(Math.floor(y / b.B), 0, b.rows - 1);
      return b.cells[j * b.cols + i];
    }

    // A barricade at 0 HP stops blocking movement and shells; the nav grid and flow fields follow.
    removeObstacle(s) {
      const m = this.map;
      s.ob.inMap = false;
      m.obstacles = m.obstacles.filter((o) => o !== s.ob);
      this.refreshNav(s.ob.left - 60, s.ob.top - 60, s.ob.left + s.ob.w + 60, s.ob.top + s.ob.h + 60);
      this.buildBuckets();
    }

    isPaved(x, y) {
      const p = this.pad;
      if (x > p.x && x < p.x + p.w && y > p.y && y < p.y + p.h) return true;
      for (const a of this.map.def.paved || []) {
        if (a.circle ? U.dist(x, y, a.x, a.y) < a.r : x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h) return true;
      }
      return false;
    }

    // ---- Light ------------------------------------------------------------------

    lightOn(s) {
      return s.alive && s.gen.alive && !this.blackout;
    }

    // A 25 px grid of lit cells, rebuilt only when a generator, a light or the blackout changes.
    rebuildLight() {
      if (!this.lightDirty) return;
      this.lightDirty = false;
      const n = this.map.nav, lit = this.lit, R = D.STRUCTS.light.radius;
      lit.fill(0);
      for (const s of this.lights) {
        if (!this.lightOn(s)) continue;
        const i0 = Math.max(0, Math.floor((s.x - R) / CELL)), i1 = Math.min(n.cols - 1, Math.floor((s.x + R) / CELL));
        const j0 = Math.max(0, Math.floor((s.y - R) / CELL)), j1 = Math.min(n.rows - 1, Math.floor((s.y + R) / CELL));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            if (U.dist((i + 0.5) * CELL, (j + 0.5) * CELL, s.x, s.y) <= R) lit[j * n.cols + i] = 1;
          }
        }
      }
      this.lightVersion++;
    }

    isLit(x, y) {
      const n = this.map.nav;
      const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
      if (i < 0 || j < 0 || i >= n.cols || j >= n.rows) return false;
      return this.lit[j * n.cols + i] === 1;
    }

    // ---- Flow fields --------------------------------------------------------------
    // One Dijkstra field per target, on the 25 px nav grid. `dark` makes lit cells
    // cost five times as much (Sappers, Lurkers, Bombers); `fat` erodes the grid for
    // the bosses. Static targets are recomputed only when the nav or the light changes.

    // Big units (the bosses): the nav grid eroded by one more cell (two would cut the
    // base off from every edge), plus `tight`, the cells that two would block, which
    // cost a lot more so a boss keeps to open ground.
    navFor(fat) {
      if (!fat) return this.map.nav.blocked;
      if (!this.fat) {
        const erode = (src, R) => {
          const n = this.map.nav, out = new Uint8Array(src.length);
          for (let j = 0; j < n.rows; j++) {
            for (let i = 0; i < n.cols; i++) {
              let b = 0;
              for (let dj = -R; dj <= R && !b; dj++) {
                for (let di = -R; di <= R; di++) {
                  const ii = i + di, jj = j + dj;
                  if (ii < 0 || jj < 0 || ii >= n.cols || jj >= n.rows || src[jj * n.cols + ii]) { b = 1; break; }
                }
              }
              out[j * n.cols + i] = b;
            }
          }
          return out;
        };
        this.fat = erode(this.map.nav.blocked, 1);
        this.tight = erode(this.fat, 1);
      }
      return this.fat;
    }

    // goals: array of [x, y] world points. Returns { dist: Int32Array, ... }.
    computeField(goals, dark, fat) {
      const n = this.map.nav, cols = n.cols, rows = n.rows, total = cols * rows;
      const blocked = this.navFor(fat), lit = this.lit, tight = fat ? this.tight : null;
      const dist = new Int32Array(total).fill(FAR);
      const heapN = new Int32Array(total * 4), heapF = new Int32Array(total * 4);
      let hn = 0;
      const push = (node, f) => {
        let i = hn++;
        heapN[i] = node; heapF[i] = f;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heapF[p] <= heapF[i]) break;
          const tn = heapN[p], tf = heapF[p];
          heapN[p] = heapN[i]; heapF[p] = heapF[i]; heapN[i] = tn; heapF[i] = tf;
          i = p;
        }
      };
      const pop = () => {
        const top = heapN[0];
        hn--;
        if (hn > 0) {
          heapN[0] = heapN[hn]; heapF[0] = heapF[hn];
          let i = 0;
          for (;;) {
            const l = i * 2 + 1, r = l + 1;
            let mm = i;
            if (l < hn && heapF[l] < heapF[mm]) mm = l;
            if (r < hn && heapF[r] < heapF[mm]) mm = r;
            if (mm === i) break;
            const tn = heapN[mm], tf = heapF[mm];
            heapN[mm] = heapN[i]; heapF[mm] = heapF[i]; heapN[i] = tn; heapF[i] = tf;
            i = mm;
          }
        }
        return top;
      };
      for (const [gx, gy] of goals) {
        let i = U.clamp(Math.floor(gx / CELL), 0, cols - 1), j = U.clamp(Math.floor(gy / CELL), 0, rows - 1);
        if (blocked[j * cols + i]) {
          const f = this.freeCellNear(i, j, blocked, 6);
          if (!f) continue;
          i = f[0]; j = f[1];
        }
        const k = j * cols + i;
        if (dist[k] !== 0) { dist[k] = 0; push(k, 0); }
      }
      while (hn > 0) {
        const cur = pop();
        const dc = dist[cur];
        const ci = cur % cols, cj = (cur / cols) | 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ni = ci + di, nj = cj + dj;
            if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
            const nb = nj * cols + ni;
            if (blocked[nb]) continue;
            if (di && dj && (blocked[cj * cols + ni] || blocked[nj * cols + ci])) continue;
            let step = di && dj ? 14 : 10;
            if (dark && lit[nb]) step *= 5;
            if (tight && tight[nb]) step *= 6;
            const nd = dc + step;
            if (nd < dist[nb]) { dist[nb] = nd; push(nb, nd); }
          }
        }
      }
      return dist;
    }

    freeCellNear(i, j, blocked, R) {
      const n = this.map.nav;
      for (let r = 1; r <= R; r++) {
        for (let dj = -r; dj <= r; dj++) {
          for (let di = -r; di <= r; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const ii = i + di, jj = j + dj;
            if (ii >= 0 && jj >= 0 && ii < n.cols && jj < n.rows && !blocked[jj * n.cols + ii]) return [ii, jj];
          }
        }
      }
      return null;
    }

    // A cached field. `stamp` decides when it is stale: static targets use the nav and
    // light versions; moving targets add their cell and a time slot.
    field(key, goalsFn, opts = {}) {
      const stamp = `${this.navVersion}|${opts.dark ? this.lightVersion : 0}|${opts.stamp || ''}`;
      const full = `${key}|${opts.dark ? 'd' : ''}${opts.fat ? 'f' : ''}`;
      let f = this.flows.get(full);
      if (f && f.stamp === stamp) return f.dist;
      const dist = this.computeField(goalsFn(), !!opts.dark, !!opts.fat);
      this.flows.set(full, { stamp, dist });
      this.fieldCount = (this.fieldCount || 0) + 1;
      return dist;
    }

    // Where to steer next on a field: the lowest neighbouring cell, two steps ahead.
    descend(dist, x, y, fat) {
      const n = this.map.nav, cols = n.cols, rows = n.rows, blocked = this.navFor(fat);
      let i = U.clamp(Math.floor(x / CELL), 0, cols - 1), j = U.clamp(Math.floor(y / CELL), 0, rows - 1);
      if (blocked[j * cols + i] || dist[j * cols + i] >= FAR) {
        // Pushed against a wall (or off the field): the best free cell close by.
        let best = -1, bd = FAR;
        for (let dj = -2; dj <= 2; dj++) {
          for (let di = -2; di <= 2; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
            const k = jj * cols + ii;
            if (!blocked[k] && dist[k] < bd) { bd = dist[k]; best = k; }
          }
        }
        if (best < 0) return null;
        return { x: ((best % cols) + 0.5) * CELL, y: (((best / cols) | 0) + 0.5) * CELL, d: bd };
      }
      for (let step = 0; step < 2; step++) {
        const k0 = j * cols + i;
        let best = k0, bd = dist[k0];
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
            const k = jj * cols + ii;
            if (blocked[k]) continue;
            if (di && dj && (blocked[j * cols + ii] || blocked[jj * cols + i])) continue;
            if (dist[k] < bd) { bd = dist[k]; best = k; }
          }
        }
        if (best === k0) break;
        i = best % cols; j = (best / cols) | 0;
      }
      return { x: (i + 0.5) * CELL, y: (j + 0.5) * CELL, d: dist[j * cols + i] };
    }

    fieldDist(dist, x, y) {
      const n = this.map.nav;
      const i = U.clamp(Math.floor(x / CELL), 0, n.cols - 1), j = U.clamp(Math.floor(y / CELL), 0, n.rows - 1);
      return dist[j * n.cols + i];
    }

    // Free cells right next to a structure: where a unit stands to touch it.
    goalsAround(s) {
      const o = s.ob, out = [];
      const pad = CLEAR + CELL * 0.6;
      for (let x = o.left - pad; x <= o.left + o.w + pad; x += CELL) { out.push([x, o.top - pad], [x, o.top + o.h + pad]); }
      for (let y = o.top - pad; y <= o.top + o.h + pad; y += CELL) { out.push([o.left - pad, y], [o.left + o.w + pad, y]); }
      return out;
    }

    // The exits: every open cell along the map edges the Yield use this wave.
    exitGoals() {
      const m = this.map, out = [], edges = this.exitEdges || this.layout.edges;
      const inset = CLEAR + CELL;
      for (const e of edges) {
        if (e === 'north' || e === 'south') { for (let x = inset; x < m.W - inset; x += CELL) if (this.inSpan(e, x)) out.push([x, e === 'north' ? inset : m.H - inset]); }
        else for (let y = inset; y < m.H - inset; y += CELL) if (this.inSpan(e, y)) out.push([e === 'west' ? inset : m.W - inset, y]);
      }
      return out;
    }

    // The stretch of an edge the Yield may use (the layout's edgeSpan; the whole edge when it has none).
    inSpan(edge, c) {
      const s = this.layout.edgeSpan && this.layout.edgeSpan[edge];
      return !s || (c >= s[0] && c <= s[1]);
    }
    clampSpan(edge, c) {
      const s = this.layout.edgeSpan && this.layout.edgeSpan[edge];
      return s ? U.clamp(c, s[0], s[1]) : c;
    }

    // Is (x, y) at an exit edge (where carriers leave the map)?
    atExit(x, y) {
      const m = this.map, edges = this.exitEdges || this.layout.edges, e = 45;
      return (edges.includes('north') && y < e && this.inSpan('north', x)) || (edges.includes('south') && y > m.H - e && this.inSpan('south', x)) ||
        (edges.includes('east') && x > m.W - e && this.inSpan('east', y)) || (edges.includes('west') && x < e && this.inSpan('west', y));
    }

    // ---- Structures and crates ------------------------------------------------------

    // Edge-to-edge gap between a unit and a structure.
    gapTo(t, s) {
      const o = s.ob, r = Math.min(t.def.len, t.def.wid) / 2;
      const dx = Math.max(o.left - t.x, 0, t.x - (o.left + o.w)), dy = Math.max(o.top - t.y, 0, t.y - (o.top + o.h));
      return FM.hypot(dx, dy) - r;
    }

    damageStruct(s, amount, src) {
      if (!s.alive || amount <= 0) return;
      const real = Math.min(s.hp, amount);
      s.hp -= real;
      s.lastHitAt = this.g.time;
      s.hitBy = src && src.unit ? src.unit : null;
      if (src && src.unit) { src.unit.stats.dmg += real; src.unit.yu.lastStructHit = this.g.time; if (s.kind === 'silo') src.unit.yu.lastSiloHit = this.g.time; }
      if (s.hp > 0) return;
      s.hp = 0;
      s.alive = false;
      s.restore = 0;
      this.g.emit('ystruct', { s, x: s.x, y: s.y, kind: s.kind, down: true });
      if (s.kind === 'silo') this.spillSilo(s);
      else if (s.kind === 'gen' || s.kind === 'light') { this.lightDirty = true; this.g.say(null, s.kind === 'gen' ? 'A generator is down! Its lights are out.' : 'We lost a floodlight.'); }
      else if (s.kind === 'barricade') this.removeObstacle(s);
    }

    // A silo at 0 HP spills the crates still inside onto the ground around it.
    spillSilo(s) {
      const home = s.crates.filter((c) => c.state === 'home');
      home.forEach((c, i) => {
        const a = (i / Math.max(1, home.length)) * U.TAU + this.rng() * 0.5;
        const p = this.openPoint(s.x + FM.cos(a) * (s.w / 2 + 30), s.y + FM.sin(a) * (s.h / 2 + 30));
        this.dropCrate(c, p.x, p.y);
      });
      this.g.say(null, 'A silo is breached: the crates are on the ground!');
    }

    openPoint(x, y) {
      const m = this.map;
      x = U.clamp(x, 30, m.W - 30); y = U.clamp(y, 30, m.H - 30);
      const f = m.nearestFreeCell(Math.floor(x / CELL), Math.floor(y / CELL));
      return f ? { x: (f[0] + 0.5) * CELL, y: (f[1] + 0.5) * CELL } : { x, y };
    }

    dropCrate(c, x, y) {
      c.state = 'dropped';
      c.x = x; c.y = y;
      c.carrier = null;
      c.returnT = 0;
      c.droppedAt = this.g.time;
    }

    // (A crate stays listed on its home silo while carried, so a returned one knows where to go.)
    loadCrate(u, c) {
      c.state = 'carried';
      c.carrier = u;
      u.yu.crate = c;
      u.yu.loadedAt = this.g.time;
      this.g.emit('ycrate', { crate: c, x: u.x, y: u.y, what: 'taken', unit: u });
      if (!this.warnedCrate || this.g.time - this.warnedCrate > 8) { this.warnedCrate = this.g.time; this.g.say(null, `A ${u.yu.role.name} has a crate! Stop it before it reaches the edge.`); }
    }

    homeCrates(s) {
      return s.crates.filter((c) => c.state === 'home').length;
    }

    cratesLeft() {
      return this.crates.filter((c) => c.state !== 'lost').length;
    }

    // Crates on the ground go home after 1.5 s with a player tank within 40 px; carriers at
    // an edge take theirs off the map.
    updateCrates(dt) {
      const R = D.RULES, g = this.g;
      for (const c of this.crates) {
        if (c.state === 'carried') {
          const u = c.carrier;
          c.x = u.x; c.y = u.y;
          continue;
        }
        if (c.state !== 'dropped') continue;
        const near = g.tanks.some((t) => t.alive && t.team === 0 && U.dist(t.x, t.y, c.x, c.y) < R.crateReturnDist);
        c.returnT = near ? c.returnT + dt : 0;
        if (c.returnT >= R.crateReturn) {
          let s = c.home.alive ? c.home : null;
          if (!s) s = this.silos.filter((k) => k.alive).sort((a, b) => U.dist(a.x, a.y, c.x, c.y) - U.dist(b.x, b.y, c.x, c.y))[0] || null;
          if (!s) { c.returnT = 0; continue; }
          if (s !== c.home) { c.home.crates = c.home.crates.filter((k) => k !== c); s.crates.push(c); c.home = s; }
          c.state = 'home';
          c.x = s.x; c.y = s.y;
          c.returnT = 0;
          this.stats.returned = (this.stats.returned || 0) + 1;
          g.emit('ycrate', { crate: c, x: s.x, y: s.y, what: 'returned' });
          g.say(null, 'Crate returned to the silo.');
        }
      }
    }

    // Lost: a carrier drove off the map with it.
    loseCrate(c) {
      c.state = 'lost';
      c.carrier = null;
      this.stats.cratesLost++;
      this.g.emit('ycrate', { crate: c, x: c.x, y: c.y, what: 'lost' });
      const left = this.cratesLeft();
      this.g.say(null, left ? `A crate was hauled off the map. ${left} of ${this.totalCrates} left.` : 'The last crate is gone.');
    }

    // Generators and floodlights at 0 HP come back to 40% after a player tank has spent
    // 6 s within 60 px of them.
    updateRestores(dt) {
      const g = this.g;
      for (const s of this.structs) {
        if (s.alive || (s.kind !== 'gen' && s.kind !== 'light')) continue;
        const rule = D.STRUCTS[s.kind];
        const near = g.tanks.some((t) => t.alive && t.team === 0 && this.gapTo(t, s) < rule.restoreDist);
        s.restore = near ? s.restore + dt : Math.max(0, s.restore - dt * 0.5);
        if (s.restore >= rule.restoreTime) {
          s.alive = true;
          s.hp = Math.round(s.max * rule.restoreTo);
          s.restore = 0;
          this.lightDirty = true;
          g.emit('ystruct', { s, x: s.x, y: s.y, kind: s.kind, down: false });
          g.say(null, s.kind === 'gen' ? 'Generator restored. Lights back on.' : 'Floodlight fixed.');
        }
      }
    }

    // ---- Telegraphs ---------------------------------------------------------------------
    // Every damaging ability announces itself here at the start of its wind-up:
    // a ground marker (kept until the ability resolves) and an event for the sound.

    telegraph(spec) {
      const tg = { id: ++this.tgSeq, t0: this.g.time, live: true, hits: new Set(), threatened: new Set(), ...spec };
      this.tgs.push(tg);
      const k = tg.ability || tg.shape;
      const st = this.stats.telegraphs[k] || (this.stats.telegraphs[k] = { n: 0, threatened: 0, hit: 0 });
      st.n++;
      this.g.emit('telegraph', { tg, shape: tg.shape, ability: tg.ability, role: tg.role, x: tg.x, y: tg.y, sound: tg.sound });
      return tg;
    }

    endTelegraph(tg) {
      if (!tg || !tg.live) return;
      tg.live = false;
      tg.t1 = this.g.time;
      const st = this.stats.telegraphs[tg.ability || tg.shape];
      if (st) { st.threatened += tg.threatened.size; st.hit += [...tg.hits].filter((t) => tg.threatened.has(t)).length; }
      this.tgs = this.tgs.filter((k) => k !== tg);
    }

    // Is a point inside a telegraph's danger zone (with a margin)?
    inDanger(tg, x, y, margin = 0) {
      if (tg.shape === 'line') {
        const dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, L2 = dx * dx + dy * dy || 1;
        const t = U.clamp(((x - tg.x) * dx + (y - tg.y) * dy) / L2, 0, 1);
        return U.dist(x, y, tg.x + dx * t, tg.y + dy * t) < (tg.w || 30) + margin;
      }
      if (tg.shape === 'cone') {
        const d = U.dist(x, y, tg.x, tg.y);
        if (d > tg.r + margin) return false;
        return Math.abs(U.angleDiff(FM.atan2(y - tg.y, x - tg.x), tg.angle)) < tg.cone / 2 + FM.atan2(margin, Math.max(d, 1));
      }
      if (tg.shape === 'circle' || tg.shape === 'ring') return U.dist(x, y, tg.x, tg.y) < tg.r + margin;
      return false;
    }

    // Who is standing in harm's way while a telegraph winds up (for the dodge counts).
    markThreats() {
      for (const tg of this.tgs) {
        if (tg.shape === 'none' || tg.shape === 'channel' || tg.shape === 'cracks' || tg.shape === 'glint') continue;
        if (this.g.time - tg.t0 > 0.15) continue;
        for (const t of this.g.tanks) {
          if (t.alive && t.team === 0 && this.inDanger(tg, t.x, t.y, 20)) tg.threatened.add(t);
        }
      }
    }

    // ---- Damage types -------------------------------------------------------------------
    // src: { unit, tg, x, y, ability } where tg is the telegraph that announced it.

    checkTelegraphed(src) {
      if (!src || src.untimed) return;
      const tg = src.tg;
      const ok = tg && tg.id && this.g.time - tg.t0 >= D.MIN_WINDUP - 1e-6;
      if (!ok) this.violations.push({ t: this.g.time, ability: src.ability || '?', role: src.unit && src.unit.yu ? src.unit.yu.role.id : '?' });
    }

    // Light weakens the Yield: 20% less damage from a unit standing in it.
    yieldMul(src) {
      const u = src && src.unit;
      if (!u || !u.yu) return 1;
      let k = (u.yu.inLight ? D.RULES.lightDamage : 1) * this.tune.damage;
      if (u.yu.dmgMul) k *= u.yu.dmgMul;
      return k;
    }

    faceToward(t, x, y) {
      const rel = Math.abs(U.wrapAngle(FM.atan2(y - t.y, x - t.x) - t.angle));
      return rel < 45 * U.DEG ? 'front' : rel > 135 * U.DEG ? 'rear' : 'side';
    }

    armourOf(t, face) {
      const a = t.def.armour[face];
      return this.g.time < (t.acidUntil || -99) ? a * D.RULES.acidArmour : a;
    }

    // Contact: flat damage times a face multiplier; never ricochets.
    contact(t, amount, src) {
      this.checkTelegraphed(src);
      const face = this.faceToward(t, src.x != null ? src.x : src.unit.x, src.y != null ? src.y : src.unit.y);
      const dmg = amount * D.RULES.contactFace[face] * this.yieldMul(src);
      if (src.tg) src.tg.hits.add(t);
      this.deal(t, dmg, src);
      return dmg;
    }

    // Acid: ignores armour, and leaves the armour 30% lower for 6 s.
    acid(t, amount, src) {
      this.checkTelegraphed(src);
      t.acidUntil = this.g.time + D.RULES.acidLinger;
      if (src.tg) src.tg.hits.add(t);
      this.deal(t, amount * this.yieldMul(src), src);
    }

    // Blast: full at the centre, 30% at the edge, minus half the armour of the face
    // nearest the blast; may track a tank close in. Hurts the Yield too.
    blast(x, y, r, damage, src) {
      this.checkTelegraphed(src);
      const g = this.g, R = D.RULES, mul = this.yieldMul(src);
      const victims = [];
      for (const t of g.tanks) {
        if (!t.alive || (t.yu && t.yu.burrowed)) continue;
        const d = U.dist(x, y, t.x, t.y) - Math.min(t.def.len, t.def.wid) / 2;
        if (d > r) continue;
        victims.push({ t, d: Math.max(0, d) });
      }
      for (const { t, d } of victims) {
        if (!t.alive) continue;
        const fall = 1 - (1 - R.blastEdge) * (d / r);
        const face = this.faceToward(t, x, y);
        const dmg = Math.max(0, damage * fall * mul - R.blastArmour * this.armourOf(t, face));
        if (src.tg) src.tg.hits.add(t);
        if (t.team === 0 && d < r / 2 && this.rng() < R.blastTrack) t.trackedUntil = Math.max(t.trackedUntil, g.time + SS.sim.TRACK_REPAIR);
        if (dmg > 0) this.deal(t, dmg, { ...src, blast: true });
      }
      for (const s of this.structs) {
        if (!s.alive) continue;
        const dx = Math.max(s.ob.left - x, 0, x - (s.ob.left + s.ob.w)), dy = Math.max(s.ob.top - y, 0, y - (s.ob.top + s.ob.h));
        const d = FM.hypot(dx, dy);
        if (d > r) continue;
        this.damageStruct(s, damage * (1 - (1 - R.blastEdge) * (d / r)) * mul, src);
      }
      g.emit('yblast', { x, y, r, power: damage });
    }

    // Applies damage to a tank or a Yield unit, keeping fractions per pair so
    // damage over time adds up exactly.
    deal(t, amount, src) {
      if (!t.alive || amount <= 0) return;
      const key = (src.unit ? src.unit.id : -1) + ':' + (src.ability || 'x');
      if (!t.yAcc) t.yAcc = new Map();
      const acc = (t.yAcc.get(key) || 0) + amount;
      const whole = Math.floor(acc);
      t.yAcc.set(key, acc - whole);
      if (whole <= 0) return;
      t.lastHitAt = this.g.time;
      if (src.unit) t.lastHitBy = src.unit;
      if (t.team === 0 && src.unit) t.lastYieldHit = { role: src.unit.yu ? src.unit.yu.role.id : 'boss', t: this.g.time, x: src.unit.x, y: src.unit.y };
      this.curSrc = (src.unit && src.unit.yu ? src.unit.yu.role.id : '?') + ':' + (src.ability || '?');
      this.g.applyDamage(t, whole, src.unit || null);
      this.curSrc = null;
    }

    // ---- Acid puddles -------------------------------------------------------------------

    addPuddle(x, y, r, dps, time, src, siloDps = 0) {
      this.puddles.push({ x, y, r, dps, until: this.g.time + time, born: this.g.time, src, siloDps, tick: 0 });
    }

    updatePuddles(dt) {
      const g = this.g, now = g.time;
      this.puddles = this.puddles.filter((p) => p.until > now);
      for (const p of this.puddles) {
        p.tick -= dt;
        if (p.tick > 0) continue;
        p.tick = 0.25;
        for (const t of g.tanks) {
          if (!t.alive || t.team !== 0) continue;
          if (U.dist(t.x, t.y, p.x, p.y) > p.r + Math.min(t.def.len, t.def.wid) * 0.3) continue;
          this.acid(t, p.dps * 0.25, { ...p.src, untimed: false });
        }
        if (p.siloDps) {
          for (const s of this.silos) {
            if (s.alive && U.dist(s.x, s.y, p.x, p.y) < p.r + s.w / 2) this.damageStruct(s, p.siloDps * 0.25, p.src);
          }
        }
      }
    }

    // Death blasts and bursts: a short telegraph, then the effect.
    updateFuses() {
      const now = this.g.time;
      const due = this.fuses.filter((f) => f.at <= now);
      if (!due.length) return;
      this.fuses = this.fuses.filter((f) => f.at > now);
      for (const f of due) {
        if (f.kind === 'blast') this.blast(f.x, f.y, f.r, f.damage, f.src);
        else if (f.kind === 'acid') {
          for (const t of this.g.tanks) {
            if (t.alive && t.team === 0 && U.dist(t.x, t.y, f.x, f.y) < f.r) this.acid(t, f.damage, f.src);
          }
          for (const s of this.silos) if (s.alive && U.dist(s.x, s.y, f.x, f.y) < f.r + s.w / 2) this.damageStruct(s, f.siloDamage || 0, f.src);
          this.addPuddle(f.x, f.y, f.r * 0.6, 30, 5, f.src, 30);
        }
        this.endTelegraph(f.src.tg);
      }
    }

    addFuse(kind, x, y, r, damage, delay, src, extra = {}) {
      const tg = this.telegraph({ shape: kind === 'blast' ? 'ring' : 'circle', ability: kind === 'blast' ? 'deathBlast' : 'burst', role: src.role, x, y, r, sound: kind === 'blast' ? 'beep' : 'hiss', windup: delay });
      this.fuses.push({ kind, x, y, r, damage, at: this.g.time + delay, src: { ...src, tg }, ...extra });
    }

    // ---- Knockback ------------------------------------------------------------------------

    knock(t, dx, dy, dur) {
      const d = FM.hypot(dx, dy) || 1;
      this.knocks = this.knocks.filter((k) => k.t !== t);
      this.knocks.push({ t, vx: dx / dur, vy: dy / dur, until: this.g.time + dur, d });
    }

    updateKnocks(dt) {
      const now = this.g.time;
      for (const k of this.knocks) {
        if (!k.t.alive) continue;
        k.t.x += k.vx * dt;
        k.t.y += k.vy * dt;
        this.g.resolveStatic(k.t);
      }
      this.knocks = this.knocks.filter((k) => k.until > now && k.t.alive);
    }
  }

  SS.yield = SS.yield || {};
  SS.yield.Harvest = Harvest;
  SS.yield.FAR = FAR;
})();
