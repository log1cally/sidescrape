// Builds the playable map from data: mirrored obstacles, bases, routes,
// a navigation grid with A* pathfinding, and line-of-sight queries.
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const { dist } = SS.util;
  const G = SS.geom;

  const CELL = 25;     // nav grid cell size
  const CLEAR = 24;    // clearance kept from obstacles when planning paths
  // How tall things are (low gravity only: anything higher passes over them).
  const HEIGHT = { wall: 12, rock: 20, building: 30 };
  const heightOf = (o) => (o.kind === 'circle' ? HEIGHT.rock : HEIGHT[o.type] || HEIGHT.building);
  // Destructible props (maps that list `props`). `crush`: a tank breaks it by
  // driving through; `sight`/`shell`: while standing it blocks line of sight /
  // stops shells (a shell passing through one that doesn't stop it breaks it on
  // the way); `solid`: tanks can't drive through, so bots path round it until it
  // is shot down; `hp`: the damage that breaks it; `height` for low gravity.
  const PROP = {
    fence: { crush: true, sight: false, shell: false, solid: false, hp: 1, height: 8 },
    crate: { crush: true, sight: true, shell: true, solid: false, hp: 1, height: 16 },
    hay: { crush: true, sight: true, shell: false, solid: false, hp: 1, height: 18 },
    shed: { crush: false, sight: true, shell: true, solid: true, hp: 450, height: 26 },
  };

  class GameMap {
    constructor(def) {
      this.def = def;
      this.id = def.id;
      this.name = def.name;
      this.W = def.W;
      this.H = def.H;
      if (def.symmetry === 'rot4') { this.buildRot4(def); return; }
      if (def.symmetry === 'none') { this.buildPlain(def); return; }
      const mp = (p) => ({ x: def.W - p.x, y: def.H - p.y });
      const mr = (r) => ({ ...r, x: def.W - r.x - r.w, y: def.H - r.y - r.h });
      // Something on the centre point is its own mirror image: keep one copy.
      const same = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.r === b.r;

      this.obstacles = [];
      for (const r of def.rects) {
        this.addRect(r);
        if (!same(r, mr(r))) this.addRect(mr(r));
      }
      this.buildLayers(def, (list) => {
        const out = [];
        for (const o of list) {
          const m = o.r ? { ...o, ...mp(o) } : mr(o);
          out.push(o);
          if (!same(o, m)) out.push(m);
        }
        return out;
      });
      this.rocks = [];
      for (const k of def.rocks) {
        this.rocks.push({ kind: 'circle', x: k.x, y: k.y, r: k.r });
        const m = mp(k);
        if (m.x !== k.x || m.y !== k.y) this.rocks.push({ kind: 'circle', x: m.x, y: m.y, r: k.r });
      }
      this.bushes = [];
      for (const b of def.bushes) {
        this.bushes.push({ x: b.x, y: b.y, r: b.r });
        const m = mp(b);
        if (m.x !== b.x || m.y !== b.y) this.bushes.push({ x: m.x, y: m.y, r: b.r });
      }

      const baseB = mp(def.baseA);
      this.bases = [
        { team: 0, x: def.baseA.x, y: def.baseA.y, r: def.baseR },
        { team: 1, x: baseB.x, y: baseB.y, r: def.baseR },
      ];
      this.spawns = [
        def.spawnsA.map((p) => ({ x: p.x, y: p.y, angle: 0 })),
        def.spawnsA.map((p) => ({ ...mp(p), angle: Math.PI })),
      ];

      // lanes[team][name] = { hold, points } ending at the enemy base.
      this.lanes = [{}, {}];
      for (const name of Object.keys(def.lanesA)) {
        const lane = def.lanesA[name];
        this.lanes[0][name] = { hold: lane.hold, points: [...lane.points.map((p) => ({ ...p })), { x: baseB.x, y: baseB.y }] };
        this.lanes[1][name] = {
          hold: lane.hold,
          points: [...lane.points.map(mp), { x: def.baseA.x, y: def.baseA.y }],
        };
      }
      this.tdSpots = [def.tdSpotsA.map((s) => ({ ...s })), def.tdSpotsA.map((s) => ({ ...mp(s), lane: s.lane }))];
      this.lightSpots = [def.lightSpotsA.map((s) => ({ ...s })), def.lightSpotsA.map((s) => ({ ...mp(s), lane: s.lane }))];

      this.buildNav();
      this.buildChains();
    }

    // Four-fold map: the quarter in `def` is rotated about the centre.
    buildRot4(def) {
      const cx = def.W / 2, cy = def.H / 2;
      const rot = (p, k) => {
        let x = p.x, y = p.y;
        for (let i = 0; i < k; i++) { const nx = cx - (y - cy), ny = cy + (x - cx); x = nx; y = ny; }
        return { x, y };
      };
      this.obstacles = [];
      this.rocks = [];
      this.bushes = [];
      for (let k = 0; k < 4; k++) {
        for (const r of def.rects) {
          const a = rot({ x: r.x, y: r.y }, k), b = rot({ x: r.x + r.w, y: r.y + r.h }, k);
          const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
          this.addRect({ x: x0, y: y0, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), type: r.type });
        }
        for (const c of def.rocks) { const p = rot(c, k); this.rocks.push({ kind: 'circle', x: p.x, y: p.y, r: c.r }); }
        for (const c of def.bushes) { const p = rot(c, k); this.bushes.push({ x: p.x, y: p.y, r: c.r }); }
      }
      this.bases = [];
      this.spawns = [];
      this.lanes = [];
      this.tdSpots = [];
      this.lightSpots = [];
      this.chains = [];
      this.buildLayers(def, () => []);
      this.buildNav();
    }

    // A map used as it stands, not mirrored (the Harvest Night farm). No bases or
    // lanes: the mode that plays on it reads its `harvest` anchors instead.
    buildPlain(def) {
      this.obstacles = [];
      for (const r of def.rects) this.addRect(r);
      this.rocks = def.rocks.map((k) => ({ kind: 'circle', x: k.x, y: k.y, r: k.r }));
      this.bushes = def.bushes.map((b) => ({ x: b.x, y: b.y, r: b.r }));
      this.buildLayers(def, (list) => list.slice());
      this.bases = [];
      this.spawns = def.harvest ? [def.harvest.spawns.map((p) => ({ ...p }))] : [];
      this.lanes = [];
      this.tdSpots = [];
      this.lightSpots = [];
      this.chains = [];
      this.buildNav();
    }

    // Water (blocks tanks, but shells and sight cross it), slow ground (fords),
    // bridge decks (drawn only) and destructible props. `expand` mirrors a list the
    // way the map is mirrored.
    buildLayers(def, expand) {
      const box = (r) => ({ kind: 'rect', x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0, hw: r.w / 2, hh: r.h / 2, left: r.x, top: r.y, w: r.w, h: r.h });
      const water = expand(def.water || []).map((r) => ({ ...box(r), type: 'water' }));
      const slow = expand(def.slow || []).map((r) => ({ ...box(r), type: 'slow', factor: r.factor || 0.6 }));
      this.water = water.length ? water : null;
      this.slow = slow.length ? slow : null;
      this.bridges = expand(def.bridges || []).map((r) => ({ ...box(r), type: 'bridge' }));
      this.propDefs = expand(def.props || []).map((p, id) => {
        if (p.r) return { id, type: p.type, kind: 'circle', x: p.x, y: p.y, r: p.r, left: p.x - p.r, top: p.y - p.r, w: p.r * 2, h: p.r * 2 };
        return { id, type: p.type, ...box(p) };
      });
    }

    // Free-for-all spawns: evenly spaced on a ring, facing the centre, snapped to open ground.
    ffaSpawns(n, rng) {
      const cx = this.W / 2, cy = this.H / 2, R = this.def.spawnRing || Math.min(this.W, this.H) / 2 - 240;
      const a0 = rng() * Math.PI * 2;
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = a0 + (i * Math.PI * 2) / n;
        let x = cx + FM.cos(a) * R, y = cy + FM.sin(a) * R;
        const free = this.nearestFreeCell(Math.floor(x / CELL), Math.floor(y / CELL));
        if (free) { x = (free[0] + 0.5) * CELL; y = (free[1] + 0.5) * CELL; }
        out.push({ x, y, angle: FM.atan2(cy - y, cx - x) });
      }
      return out;
    }

    // Distance along a team's lane (from its own base) of the point nearest (x, y),
    // plus how far (x, y) is from the lane.
    laneProgress(team, laneName, x, y) {
      const pts = [this.bases[team], ...this.lanes[team][laneName].points];
      let best = { s: 0, d: Infinity }, acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dx = b.x - a.x, dy = b.y - a.y, L = FM.hypot(dx, dy) || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (L * L)));
        const px = a.x + dx * t, py = a.y + dy * t;
        const d = dist(x, y, px, py);
        if (d < best.d) best = { s: acc + L * t, d };
        acc += L;
      }
      best.total = acc;
      return best;
    }

    // Bushes along each lane, in order from own base to the enemy's: the ambush
    // and spotting positions tank destroyers and light tanks leapfrog through.
    buildChains() {
      this.chains = [{}, {}];
      for (let team = 0; team < 2; team++) {
        for (const name of Object.keys(this.lanes[team])) {
          const list = [];
          for (const b of this.bushes) {
            if (!this.walkable(b.x, b.y)) continue;
            const p = this.laneProgress(team, name, b.x, b.y);
            if (p.d > 230 || p.s < 250 || p.s > p.total - 350) continue;
            list.push({ x: b.x, y: b.y, s: p.s, lane: name });
          }
          list.sort((u, v) => u.s - v.s);
          const chain = [];
          for (const c of list) if (!chain.some((k) => dist(k.x, k.y, c.x, c.y) < 140)) chain.push(c);
          this.chains[team][name] = chain;
        }
      }
    }

    // Which of a team's lanes a point belongs to. Lane 'north' is each team's left.
    laneAt(x, y, team) {
      const [top, bottom] = this.def.laneBands || [700, 1300];
      const band = y < top ? 'top' : y > bottom ? 'bottom' : 'mid';
      if (band === 'mid') return 'centre';
      return (band === 'top') === (team === 0) ? 'north' : 'south';
    }

    addRect(r) {
      this.obstacles.push({
        kind: 'rect', type: r.type,
        x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0, hw: r.w / 2, hh: r.h / 2,
        left: r.x, top: r.y, w: r.w, h: r.h,
      });
    }

    // ---- Queries -------------------------------------------------------

    inBush(x, y) {
      for (const b of this.bushes) if (dist(x, y, b.x, b.y) < b.r * 0.9) return b;
      return null;
    }

    pointBlocked(x, y, clear) {
      if (x < clear || y < clear || x > this.W - clear || y > this.H - clear) return true;
      for (const o of this.obstacles) {
        if (x > o.left - clear && x < o.left + o.w + clear && y > o.top - clear && y < o.top + o.h + clear) return true;
      }
      for (const r of this.rocks) if (dist(x, y, r.x, r.y) < r.r + clear) return true;
      if (this.water) {
        for (const o of this.water) {
          if (x > o.left - clear && x < o.left + o.w + clear && y > o.top - clear && y < o.top + o.h + clear) return true;
        }
      }
      return false;
    }

    // Speed factor of the ground at (x, y): 1, or less on fords and other slow ground.
    slowAt(x, y) {
      let f = 1;
      for (const o of this.slow) if (x > o.left && x < o.left + o.w && y > o.top && y < o.top + o.h) f = Math.min(f, o.factor);
      return f;
    }

    // Does a box (a tank's OBB) overlap water?
    inWater(o) {
      return !!this.water && this.water.some((w) => G.obbVsObb(o, w));
    }

    // Nearest hit of a segment against buildings, walls and rocks: t in [0, 1] or null.
    // `z` (low gravity): the segment's height; anything no taller is passed over.
    // On a battle's copy of a map with props, standing props that block sight count
    // too. `props`: 'shell' for a shell in flight (which hay doesn't stop), 'none'
    // to ignore props.
    raycastStatic(x0, y0, x1, y1, z, props) {
      let best = null;
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
      for (const o of this.obstacles) {
        if (o.left > maxX || o.left + o.w < minX || o.top > maxY || o.top + o.h < minY) continue;
        if (z && heightOf(o) <= z) continue;
        const h = G.segVsObb(x0, y0, x1, y1, o);
        if (h && (best === null || h.t < best)) best = h.t;
      }
      for (const r of this.rocks) {
        if (r.x + r.r < minX || r.x - r.r > maxX || r.y + r.r < minY || r.y - r.r > maxY) continue;
        if (z && HEIGHT.rock <= z) continue;
        const t = G.segVsCircle(x0, y0, x1, y1, r.x, r.y, r.r);
        if (t !== null && (best === null || t < best)) best = t;
      }
      if (this.props && props !== 'none') {
        for (const p of this.props) {
          if (!p.alive || p.left > maxX || p.left + p.w < minX || p.top > maxY || p.top + p.h < minY) continue;
          const info = PROP[p.type];
          if (!(props === 'shell' ? info.shell : info.sight) || (z && info.height <= z)) continue;
          const t = this.propRayT(p, x0, y0, x1, y1);
          if (t !== null && (best === null || t < best)) best = t;
        }
      }
      return best;
    }

    propRayT(p, x0, y0, x1, y1) {
      if (p.kind === 'circle') return G.segVsCircle(x0, y0, x1, y1, p.x, p.y, p.r);
      const h = G.segVsObb(x0, y0, x1, y1, p);
      return h ? h.t : null;
    }

    // Every standing prop a segment crosses, nearest first: [{ t, p }].
    propCrossings(x0, y0, x1, y1, z) {
      const out = [];
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
      for (const p of this.props) {
        if (!p.alive || p.left > maxX || p.left + p.w < minX || p.top > maxY || p.top + p.h < minY) continue;
        if (z && PROP[p.type].height <= z) continue;
        const t = this.propRayT(p, x0, y0, x1, y1);
        if (t !== null) out.push({ t, p });
      }
      return out.sort((a, b) => a.t - b.t || a.p.id - b.p.id);
    }

    // A prop takes damage; true if that broke it. A solid one frees its ground on
    // the battle's nav grid, so bots can path through the rubble.
    damageProp(p, dmg, time) {
      if (!p.alive) return false;
      p.hp -= dmg;
      if (p.hp > 0) return false;
      p.hp = 0;
      p.alive = false;
      p.brokeAt = time;
      if (PROP[p.type].solid) this.markProp(p);
      return true;
    }

    // Recompute the battle's nav cells around a solid prop: the map's own grid,
    // plus the solid props still standing.
    markProp(p) {
      const n = this.nav, base = Object.getPrototypeOf(this).nav;
      const i0 = Math.max(0, Math.floor((p.left - CLEAR) / CELL)), i1 = Math.min(n.cols - 1, Math.floor((p.left + p.w + CLEAR) / CELL));
      const j0 = Math.max(0, Math.floor((p.top - CLEAR) / CELL)), j1 = Math.min(n.rows - 1, Math.floor((p.top + p.h + CLEAR) / CELL));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * n.cols + i, x = (i + 0.5) * CELL, y = (j + 0.5) * CELL;
          let b = base.blocked[k];
          for (const q of this.props) {
            if (b) break;
            if (q.alive && PROP[q.type].solid && x > q.left - CLEAR && x < q.left + q.w + CLEAR && y > q.top - CLEAR && y < q.top + q.h + CLEAR) b = 1;
          }
          n.blocked[k] = b;
        }
      }
    }

    segBlocked(x0, y0, x1, y1, z) {
      return this.raycastStatic(x0, y0, x1, y1, z) !== null;
    }

    // Low gravity: the open ground nearest (x, y) for a tank that landed on top of
    // something, favouring the way it was moving (dx, dy), within about 250 px.
    freeGroundNear(x, y, dx, dy, extra) {
      const n = this.nav, i0 = Math.floor(x / CELL), j0 = Math.floor(y / CELL);
      const sp = FM.hypot(dx, dy), ux = sp > 20 ? dx / sp : 0, uy = sp > 20 ? dy / sp : 0;
      let best = null, bs = Infinity;
      for (let j = j0 - 10; j <= j0 + 10; j++) {
        for (let i = i0 - 10; i <= i0 + 10; i++) {
          if (!this.cellFree(i, j, extra)) continue;
          const cx = (i + 0.5) * CELL, cy = (j + 0.5) * CELL, d = dist(x, y, cx, cy) || 1;
          const s = d * (1 - 0.35 * ((cx - x) * ux + (cy - y) * uy) / d);
          if (s < bs) { bs = s; best = { x: cx, y: cy }; }
        }
      }
      return best || { x: Math.max(CLEAR, Math.min(this.W - CLEAR, x)), y: Math.max(CLEAR, Math.min(this.H - CLEAR, y)) };
    }

    // ---- Navigation ----------------------------------------------------

    buildNav() {
      const cols = Math.ceil(this.W / CELL), rows = Math.ceil(this.H / CELL);
      const blocked = new Uint8Array(cols * rows);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          if (this.pointBlocked((i + 0.5) * CELL, (j + 0.5) * CELL, CLEAR)) blocked[j * cols + i] = 1;
        }
      }
      this.nav = { cols, rows, cell: CELL, blocked };
    }

    // `extra` is an optional per-battle grid of cells blocked by wrecks.
    cellFree(i, j, extra) {
      const n = this.nav;
      if (i < 0 || j < 0 || i >= n.cols || j >= n.rows) return false;
      const k = j * n.cols + i;
      return !n.blocked[k] && !(extra && extra[k]);
    }

    walkable(x, y, extra) {
      return this.cellFree(Math.floor(x / CELL), Math.floor(y / CELL), extra);
    }

    // Mark the cells around a wreck as blocked in a battle's `extra` grid.
    blockAround(extra, x, y, r) {
      const n = this.nav, R = r + CLEAR;
      for (let j = Math.floor((y - R) / CELL); j <= Math.floor((y + R) / CELL); j++) {
        for (let i = Math.floor((x - R) / CELL); i <= Math.floor((x + R) / CELL); i++) {
          if (i < 0 || j < 0 || i >= n.cols || j >= n.rows) continue;
          if (dist(x, y, (i + 0.5) * CELL, (j + 0.5) * CELL) < R) extra[j * n.cols + i] = 1;
        }
      }
    }

    nearestFreeCell(i, j, extra) {
      if (this.cellFree(i, j, extra)) return [i, j];
      for (let r = 1; r < 12; r++) {
        for (let dj = -r; dj <= r; dj++) {
          for (let di = -r; di <= r; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            if (this.cellFree(i + di, j + dj, extra)) return [i + di, j + dj];
          }
        }
      }
      return null;
    }

    lineWalkable(x0, y0, x1, y1, extra) {
      const d = dist(x0, y0, x1, y1);
      const steps = Math.max(1, Math.ceil(d / (CELL * 0.5)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        if (!this.walkable(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, extra)) return false;
      }
      return true;
    }

    // A* on the grid. Returns a smoothed list of world points ending at the goal,
    // or null if no route exists. `danger` (ground known enemies can see) and
    // `hazard` (ground a hurricane covers or soon will) are optional cost grids.
    findPath(sx, sy, gx, gy, extra, danger, hazard) {
      const n = this.nav, cols = n.cols, rows = n.rows;
      const s = this.nearestFreeCell(Math.floor(sx / CELL), Math.floor(sy / CELL), extra);
      const g = this.nearestFreeCell(Math.floor(gx / CELL), Math.floor(gy / CELL), extra);
      if (!s || !g) return null;
      const start = s[1] * cols + s[0], goal = g[1] * cols + g[0];
      const total = cols * rows;
      const gScore = new Float32Array(total).fill(Infinity);
      const came = new Int32Array(total).fill(-1);
      const closed = new Uint8Array(total);
      const heapN = [], heapF = [];
      const push = (node, f) => {
        heapN.push(node); heapF.push(f);
        let i = heapN.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heapF[p] <= heapF[i]) break;
          [heapN[p], heapN[i]] = [heapN[i], heapN[p]];
          [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
          i = p;
        }
      };
      const pop = () => {
        const top = heapN[0];
        const lastN = heapN.pop(), lastF = heapF.pop();
        if (heapN.length) {
          heapN[0] = lastN; heapF[0] = lastF;
          let i = 0;
          for (;;) {
            const l = i * 2 + 1, r = l + 1;
            let m = i;
            if (l < heapN.length && heapF[l] < heapF[m]) m = l;
            if (r < heapN.length && heapF[r] < heapF[m]) m = r;
            if (m === i) break;
            [heapN[m], heapN[i]] = [heapN[i], heapN[m]];
            [heapF[m], heapF[i]] = [heapF[i], heapF[m]];
            i = m;
          }
        }
        return top;
      };
      const gi = g[0], gj = g[1];
      const h = (i, j) => {
        const dx = Math.abs(i - gi), dy = Math.abs(j - gj);
        return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
      };
      gScore[start] = 0;
      push(start, h(s[0], s[1]));
      let found = false;
      while (heapN.length) {
        const cur = pop();
        if (closed[cur]) continue;
        if (cur === goal) { found = true; break; }
        closed[cur] = 1;
        const ci = cur % cols, cj = (cur / cols) | 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ni = ci + di, nj = cj + dj;
            if (!this.cellFree(ni, nj, extra)) continue;
            if (di && dj && (!this.cellFree(ci + di, cj, extra) || !this.cellFree(ci, cj + dj, extra))) continue;
            const nb = nj * cols + ni;
            if (closed[nb]) continue;
            let ng = gScore[cur] + (di && dj ? Math.SQRT2 : 1);
            if (danger) {
              // Ground that known enemies can see costs more to cross.
              const dc = danger.grid[Math.floor((nj * CELL) / danger.cell) * danger.cols + Math.floor((ni * CELL) / danger.cell)];
              if (dc) ng += Math.min(dc, 3) * 0.6;
            }
            if (hazard) ng += hazard.grid[Math.floor((nj * CELL) / hazard.cell) * hazard.cols + Math.floor((ni * CELL) / hazard.cell)];
            if (ng < gScore[nb]) {
              gScore[nb] = ng;
              came[nb] = cur;
              push(nb, ng + h(ni, nj));
            }
          }
        }
      }
      if (!found) return null;
      const cells = [];
      for (let c = goal; c !== -1; c = came[c]) cells.push(c);
      cells.reverse();
      const pts = cells.map((c) => ({ x: ((c % cols) + 0.5) * CELL, y: (((c / cols) | 0) + 0.5) * CELL }));
      if (this.walkable(gx, gy, extra)) pts[pts.length - 1] = { x: gx, y: gy };
      pts[0] = { x: sx, y: sy };
      // String-pull: skip points we can drive to directly. With a hazard grid, a
      // shortcut may not cut through worse ground than the route it replaces.
      const hz = hazard ? (x, y) => hazard.grid[Math.floor(y / hazard.cell) * hazard.cols + Math.floor(x / hazard.cell)] || 0 : null;
      const ptHz = hz ? pts.map((p) => hz(p.x, p.y)) : null, upTo = hz ? new Float32Array(pts.length) : null;
      const lineHz = (a, b) => {
        const n = Math.max(1, Math.ceil(dist(a.x, a.y, b.x, b.y) / (CELL * 0.5)));
        let m = 0;
        for (let k = 0; k <= n; k++) m = Math.max(m, hz(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
        return m;
      };
      const out = [];
      let i = 0;
      while (i < pts.length - 1) {
        if (hz) { let m = 0; for (let k = i; k < pts.length; k++) { m = Math.max(m, ptHz[k]); upTo[k] = m; } }
        let j = pts.length - 1;
        while (j > i + 1 && (!this.lineWalkable(pts[i].x, pts[i].y, pts[j].x, pts[j].y, extra) || (hz && lineHz(pts[i], pts[j]) > upTo[j] + 0.01))) j--;
        out.push(pts[j]);
        i = j;
      }
      return out.length ? out : [{ x: gx, y: gy }];
    }
  }

  const cache = {};
  // Team battles can be fought on any map with bases and lanes except the special
  // Harvest Night map; anything else falls back to Holloway Crossing.
  const isTeamMap = (id) => {
    const d = SS.data.MAPS[id];
    return !!d && !!d.lanesA && !d.harvestOnly;
  };
  SS.map = {
    CELL, CLEAR, HEIGHT, heightOf, PROP, isTeamMap,
    build(id = 'holloway') {
      if (!cache[id]) cache[id] = new GameMap(SS.data.MAPS[id]);
      return cache[id];
    },
    teamMapId: (id) => (isTeamMap(id) ? id : 'holloway'),
    // The map a battle plays on. `build` caches each map, so a map with props gets
    // a copy per battle that shares the ground but has its own props and nav grid
    // (solid props block it until they are destroyed). Maps without props are
    // shared as they are.
    forGame(id) {
      const base = SS.map.build(id);
      if (!base.propDefs.length) return base;
      const v = Object.create(base);
      v.props = base.propDefs.map((p) => ({ ...p, hp: PROP[p.type].hp, alive: true, brokeAt: null }));
      v.nav = { ...base.nav, blocked: base.nav.blocked.slice() };
      for (const p of v.props) if (PROP[p.type].solid) v.markProp(p);
      return v;
    },
    GameMap,
  };
})();
