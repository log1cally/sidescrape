// Battle Royale (22 Nov 2026): a free-for-all variant. Ashfall Quarry, the shrinking zone,
// heal on kill and the ranking are the free-for-all's own. On top of that, crates of
// upgrades lie on open ground, and more drop inside the zone as it closes. Driving over a
// crate takes it: Armour, Engine, Loader or Optics (upgrades that last the battle and
// stack to a cap) or a Repair kit. Bots with nothing to shoot go for a crate near them.
//
// Determinism: where crates lie and what they hold come from this module's own generator,
// seeded from game.seed (never game.rng), and everything else follows from the battle's own
// state, so a replay drops the same crates and the same tanks take them. A tank's upgrades
// go into its own copy of its def (t.def, given at the start), which the battle code reads
// for armour, speed, reload and view range; SS.data's tanks are never changed.
//
// One hook beyond src/modes/modes.js: drawMini(ctx, R, game, x, y, s) puts the crates on the
// minimap (called from the renderer's drawMinimap; s = minimap px per map px).
(function () {
  'use strict';
  const FM = globalThis.SS.util.FM;   // fixed maths: the same results in every browser and in Node (util.js)
  const SS = globalThis.SS;
  const U = SS.util;
  const TAU = Math.PI * 2;
  SS.modes = SS.modes || {};

  const SIZE = 8;                         // tanks a battle
  const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
  const TUNE = {
    pickR: 30,            // px from a tank's centre to a crate's: driving over it takes it
    start: 10,            // crates at the start...
    startR: [380, 820],   // ...this far from the middle (inside the spawn ring), one to each slice of the circle
    spawnKeep: 200,       // ...and at least this far from every tank's spawn
    apart: 170,           // crates lie at least this far apart
    clear: 28,            // and at least this far from buildings, walls and rocks
    dropFirst: 30,        // later crates: the first at 0:30...
    dropEvery: 15,        // ...then one every 15 s...
    maxLive: 12,          // ...while fewer than 12 are inside the zone...
    dropKeep: 180,        // ...never within 180 px of a tank, inside where the zone will be in 25 s
    divertR: 400,         // a bot with nothing to shoot goes for a crate this close...
    giveUp: 12,           // ...and gives up on it after 12 s (then leaves it alone for 15 s)
    repairBelow: 0.75,    // bots only go for a repair kit below this share of their hit points
  };
  // per: each crate's effect (armour, speed and hull turning, and view range go up by it;
  // reload time is multiplied by 1 - per for each Loader); max: how many of a kind count.
  const TYPES = {
    armour: { label: 'Armour', per: 0.15, max: 3, color: '#8fbbe8', what: 'armour' },
    engine: { label: 'Engine', per: 0.10, max: 3, color: '#f29a45', what: 'speed and turning' },
    loader: { label: 'Loader', per: 0.12, max: 3, color: '#f4d36b', what: 'reload' },
    optics: { label: 'Optics', per: 0.15, max: 2, color: '#6fd6e0', what: 'view range' },
    repair: { label: 'Repair kit', heal: 0.35, color: '#7ad36b', what: 'hit points' },
  };
  const UPGRADES = ['armour', 'engine', 'loader', 'optics'];
  const KINDS = [...UPGRADES, 'repair'];
  const START_DECK = ['armour', 'armour', 'engine', 'engine', 'loader', 'loader', 'optics', 'optics', 'repair', 'repair'];
  const DROP_ODDS = { armour: 20, engine: 15, loader: 20, optics: 15, repair: 30 };

  // An upgrade's total effect as a share: +0.30 for two Armour crates, -0.23 for two Loaders.
  function bonus(kind, n) {
    if (kind === 'loader') { let m = 1; for (let i = 0; i < n; i++) m *= 1 - TYPES.loader.per; return m - 1; }
    return TYPES[kind].per * n;
  }
  const pct = (x) => (x >= 0 ? '+' : '−') + Math.round(Math.abs(x) * 100) + '%';

  // ---- The battle (deterministic, Node-safe) --------------------------------------------

  class Royale {
    constructor(g) {
      this.g = g;
      const v = g.vopts || {};
      this.rng = U.makeRng((Math.imul((g.seed | 0) ^ 0x5eed, 0x2c1b3c6d) ^ 0x6d2b79f5) >>> 0);
      this.effects = v.noEffects !== true;   // tools only: crates that do nothing (to measure what they're worth)
      this.crates = [];      // on the map: { id, kind, x, y, at }
      this.taken = [];       // every pickup in order: { time, tank, kind, x, y }
      this.dropped = 0;      // crates put on the map so far
      this.base = g.tanks.map((t) => t.def);                       // each tank's own model, unchanged
      this.ups = g.tanks.map(() => ({ armour: 0, engine: 0, loader: 0, optics: 0, repair: 0 }));
      this.divert = g.tanks.map(() => null);                       // bot -> { crate, goal, since }
      this.ignore = g.tanks.map(() => new Map());                  // bot -> crate id -> until
      for (const t of g.tanks) t.def = { ...t.def, armour: { ...t.def.armour } };
      this.nextDrop = TUNE.dropFirst;
      this.placeStart(Number.isInteger(v.start) && v.start >= 0 && v.start <= 30 ? v.start : TUNE.start);
    }

    // Open ground for a crate: clear of buildings, walls, rocks and wrecks, and apart from the others.
    openAt(x, y) {
      const g = this.g, m = g.map;
      if (m.pointBlocked(x, y, TUNE.clear) || !m.walkable(x, y, g.navExtra)) return false;
      return this.crates.every((c) => U.dist(c.x, c.y, x, y) >= TUNE.apart);
    }

    add(kind, x, y) {
      this.crates.push({ id: this.dropped++, kind, x, y, at: this.g.time });
    }

    // The start: two of each kind, shuffled, one to each slice of the circle round the middle.
    placeStart(n) {
      const g = this.g, rng = this.rng, cx = g.map.W / 2, cy = g.map.H / 2, [r0, r1] = TUNE.startR;
      const deck = [];
      while (deck.length < n) deck.push(...START_DECK);
      deck.length = n;
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      const a0 = rng() * TAU;
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 40; k++) {
          const a = a0 + ((i + 0.15 + rng() * 0.7) * TAU) / n, r = r0 + rng() * (r1 - r0);
          const x = Math.round(cx + FM.cos(a) * r), y = Math.round(cy + FM.sin(a) * r);
          if (!this.openAt(x, y) || g.tanks.some((t) => U.dist(t.x, t.y, x, y) < TUNE.spawnKeep)) continue;
          this.add(deck[i], x, y);
          break;
        }
      }
    }

    // A later crate, somewhere inside where the zone will be in 25 s, away from every tank.
    drop() {
      const g = this.g, z = g.zone, rng = this.rng, R = g.zoneRadiusAt(g.time + 25) - 60;
      if (this.crates.filter((c) => U.dist(c.x, c.y, z.x, z.y) < z.r).length >= TUNE.maxLive || R < 60) return;
      let r = rng() * KINDS.reduce((a, k) => a + DROP_ODDS[k], 0), kind = KINDS[0];
      for (const k of KINDS) { r -= DROP_ODDS[k]; if (r < 0) { kind = k; break; } }
      for (let k = 0; k < 40; k++) {
        const d = R * Math.sqrt(rng()), a = rng() * TAU;
        const x = Math.round(z.x + FM.cos(a) * d), y = Math.round(z.y + FM.sin(a) * d);
        if (!this.openAt(x, y) || g.tanks.some((t) => t.alive && U.dist(t.x, t.y, x, y) < TUNE.dropKeep)) continue;
        this.add(kind, x, y);
        return;
      }
    }

    maxHp(t) {
      return t.def.hp - (t.ab ? t.ab.loan : 0);   // Mayhem: Berserk holds some back
    }

    // A full-health tank leaves a repair kit, and a tank at an upgrade's cap leaves that kind, for someone else.
    canTake(t, kind) {
      return kind === 'repair' ? t.hp < this.maxHp(t) : this.ups[t.id][kind] < TYPES[kind].max;
    }

    update() {
      const g = this.g;
      this.pickups();
      if (g.time >= this.nextDrop) {
        this.nextDrop += TUNE.dropEvery;
        if (g.time < g.battleTime - 15) this.drop();
      }
      if (g.tick % 15 === 0) this.steerBots();
      this.keepDriving();
    }

    pickups() {
      const g = this.g, R2 = TUNE.pickR * TUNE.pickR;
      let any = false;
      for (const c of this.crates) {
        for (const t of g.tanks) {
          if (!t.alive || t.z > 8) continue;   // low gravity: not while in the air
          const dx = t.x - c.x, dy = t.y - c.y;
          if (dx * dx + dy * dy > R2 || !this.canTake(t, c.kind)) continue;
          this.take(t, c);
          any = true;
          break;
        }
      }
      if (any) this.crates = this.crates.filter((c) => !c.gone);
    }

    take(t, c) {
      const g = this.g;
      c.gone = true;
      this.ups[t.id][c.kind]++;
      t.stats.crates = (t.stats.crates || 0) + 1;
      this.taken.push({ time: g.time, tank: t, kind: c.kind, x: c.x, y: c.y });
      if (!this.effects) return;
      if (c.kind === 'repair') g.heal(t, this.base[t.id].hp * TYPES.repair.heal, 'repair');
      else this.apply(t);
    }

    // Rewrite the tank's own def from its model and its upgrades (never compounding).
    apply(t) {
      const b = this.base[t.id], d = t.def, u = this.ups[t.id];
      const am = 1 + bonus('armour', u.armour), sm = 1 + bonus('engine', u.engine), rm = 1 + bonus('loader', u.loader);
      for (const k of Object.keys(b.armour)) d.armour[k] = b.armour[k] * am;
      d.speedF = b.speedF * sm;
      d.speedR = b.speedR * sm;
      d.hullTurn = b.hullTurn * sm;
      d.reload = b.reload * rm;
      if (b.fireInterval) d.fireInterval = b.fireInterval * rm;   // machine gun: the belt fires faster too
      d.view = b.view * (1 + bonus('optics', u.optics));
    }

    // Is a crate worth a bot's detour?
    wants(t, c) {
      if (!this.canTake(t, c.kind)) return false;
      return c.kind !== 'repair' || t.hp < this.maxHp(t) * TUNE.repairBelow;
    }

    // Bots roaming with nothing to shoot go for the nearest crate they can use within 400 px,
    // if it's safely inside the zone. This sets the free-for-all roam goal (src/bot.js) and
    // nothing else, so the bot still drives, aims and fights as it always does.
    steerBots() {
      const g = this.g, now = g.time, z = g.zone, R = g.zoneRadiusAt(now + 20) - 90;
      for (const t of g.tanks) {
        const c = t.controller;
        if (!t.alive || !SS.BotController || !(c instanceof SS.BotController)) { this.divert[t.id] = null; continue; }
        let d = this.divert[t.id];
        if (d) {
          const k = d.crate, slow = now - d.since > TUNE.giveUp;
          if (k.gone || U.dist(k.x, k.y, z.x, z.y) > R || !this.wants(t, k) || c.target || c.state !== 'roam' || slow) {
            if (slow && !k.gone) this.ignore[t.id].set(k.id, now + 15);
            if (c.roamGoal === d.goal) c.roamRepick = 0;   // pick a new roam goal straight away
            this.divert[t.id] = d = null;
          }
        }
        if (!d && c.state === 'roam' && !c.target) {
          let best = null, bd = TUNE.divertR;
          for (const k of this.crates) {
            const dd = U.dist(t.x, t.y, k.x, k.y);
            if (dd >= bd || U.dist(k.x, k.y, z.x, z.y) > R || !this.wants(t, k) || (this.ignore[t.id].get(k.id) || 0) > now) continue;
            best = k;
            bd = dd;
          }
          if (best) this.divert[t.id] = d = { crate: best, goal: { x: best.x, y: best.y }, since: now };
        }
        if (d) {
          c.roamGoal = d.goal;
          c.roamRepick = now + 10;
        }
      }
    }

    // A roaming bot stops 60 px short of its goal to hold it; on the way to a crate it drives on.
    keepDriving() {
      for (let i = 0; i < this.divert.length; i++) {
        const d = this.divert[i], c = d && this.g.tanks[i].controller;
        if (c && c.roamGoal === d.goal) c.roamHoldUntil = 0;
      }
    }

    // What a tank has picked up, as text: "Armour +30%, Loader −12%".
    upgradesText(t) {
      const u = this.ups[t.id];
      return UPGRADES.filter((k) => u[k]).map((k) => `${TYPES[k].label} ${pct(bonus(k, u[k]))}`).join(', ');
    }
  }

  // ---- Drawing (canvas only) -------------------------------------------------------------

  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Each kind's icon, s px tall, centred on (x, y): a shield, a lightning bolt, a shell,
  // an eye and a cross.
  function icon(ctx, kind, x, y, s, col) {
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.beginPath();
    if (kind === 'armour') {
      ctx.moveTo(x - s * 0.4, y - s * 0.45);
      ctx.lineTo(x + s * 0.4, y - s * 0.45);
      ctx.lineTo(x + s * 0.4, y - s * 0.05);
      ctx.quadraticCurveTo(x + s * 0.37, y + s * 0.3, x, y + s * 0.5);
      ctx.quadraticCurveTo(x - s * 0.37, y + s * 0.3, x - s * 0.4, y - s * 0.05);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'engine') {
      const P = [[0.14, -0.5], [-0.3, 0.06], [-0.03, 0.06], [-0.14, 0.5], [0.3, -0.08], [0.03, -0.08]];
      P.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * s, y + py * s) : ctx.moveTo(x + px * s, y + py * s)));
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'loader') {
      ctx.moveTo(x - s * 0.17, y + s * 0.48);
      ctx.lineTo(x - s * 0.17, y - s * 0.12);
      ctx.quadraticCurveTo(x - s * 0.15, y - s * 0.42, x, y - s * 0.5);
      ctx.quadraticCurveTo(x + s * 0.15, y - s * 0.42, x + s * 0.17, y - s * 0.12);
      ctx.lineTo(x + s * 0.17, y + s * 0.48);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'optics') {
      ctx.lineWidth = Math.max(1, s * 0.11);
      ctx.moveTo(x - s * 0.5, y);
      ctx.quadraticCurveTo(x, y - s * 0.5, x + s * 0.5, y);
      ctx.quadraticCurveTo(x, y + s * 0.5, x - s * 0.5, y);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, s * 0.15, 0, TAU);
      ctx.fill();
    } else {
      const w = s * 0.28, l = s * 0.86;
      ctx.rect(x - w / 2, y - l / 2, w, l);
      ctx.rect(x - l / 2, y - w / 2, l, w);
      ctx.fill();
    }
  }

  // A crate on the ground: a dark box with a coloured lid and its kind's icon, and a slow
  // pulse round it. k: 0 to 1 while a new one drops in; dim: outside the zone.
  function drawCrate(ctx, kind, x, y, k, time, dim) {
    const T = TYPES[kind], S = 24 * k, a = dim ? 0.55 : 1;
    const p = 0.5 + 0.5 * FM.sin(time * 3 + (x + y) * 0.01);
    ctx.save();
    ctx.globalAlpha = a * (0.25 + 0.35 * p);
    ctx.strokeStyle = T.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, S * 0.8 + 3 * p, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rrect(ctx, x - S / 2 + 3, y - S / 2 + 4, S, S, 4);
    ctx.fill();
    ctx.fillStyle = '#34362f';
    rrect(ctx, x - S / 2, y - S / 2, S, S, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = T.color;
    rrect(ctx, x - S / 2 + 3, y - S / 2 + 3, S - 6, S - 6, 3);
    ctx.fill();
    icon(ctx, kind, x, y, S * 0.56, '#1a1c18');
    ctx.restore();
  }

  // The pickup popup and sound, for pickups made since the last frame (a jump forward in a
  // replay skips the old ones). The repair kit's popup is the battle's own heal text.
  function popups(R, g, vm) {
    let s = R.royaleSeen;
    if (!s || s.vm !== vm) s = R.royaleSeen = { vm, n: 0 };
    const me = R.subject ? R.subject() : g.player;
    while (s.n < vm.taken.length) {
      const p = vm.taken[s.n++];
      if (g.time - p.time > 1 || (!p.tank.alive && p.tank !== me)) continue;
      if (p.tank !== me && !(R.visible && R.visible(p.tank))) continue;
      if (p.kind !== 'repair' && R.addTankText) {
        const n = vm.ups[p.tank.id][p.kind], T = TYPES[p.kind];
        const sub = p.tank === me && n > 1 ? `${pct(bonus(p.kind, n))} ${T.what} in all` : null;
        R.addTankText(p.tank, `${T.label} ${pct(bonus(p.kind, 1))}`, T.color, p.tank === me ? 15 : 12, sub);
      }
      if (R.sound) R.sound('ability', p.x, p.y, p.tank === me ? 0.7 : 0.35);
    }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const levelLabel = (v) => (SS.DIFFICULTY && SS.DIFFICULTY[v] ? SS.DIFFICULTY[v].label : v);
  function botsText(choice) {
    const b = typeof choice === 'string' ? choice : 'all:normal';
    if (b.startsWith('all:')) return `every bot at ${levelLabel(b.slice(4))}`;
    if (b === 'each') return 'each bot a different level, Easy to Impossible';
    if (b === 'upper') return 'each bot Hard, Insane or Impossible, at random';
    return 'each bot Easy, Normal or Hard, at random';
  }

  // ---- The module ------------------------------------------------------------------------

  SS.modes.royale = {
    id: 'royale', label: 'Battle Royale', base: 'ffa',
    blurb: 'The free-for-all, with crates of upgrades to grab as the zone closes in.',
    SIZE, TUNE, TYPES, UPGRADES, KINDS, bonus, Royale,

    // Garage: 8 tanks, with the free-for-all's Bots choice for their levels.
    battleOptions(settings, opts) {
      opts.mode = 'ffa';
      opts.variant = 'royale';
      opts.ffaSize = SIZE;
      // Each bot's level (settled here, so the replay records it); you are tank 0.
      opts.teamDifficulty = SS.ffaLevels ? SS.ffaLevels(settings.ffaBots, SIZE) : new Array(SIZE).fill('normal');
      opts.difficulty = opts.teamDifficulty.slice(1).sort((a, b) => LEVELS.indexOf(b) - LEVELS.indexOf(a))[0];
    },

    hint(ui) {
      const rec = ui.store && ui.store.royale;
      const best = rec && rec.battles
        ? ` You've won ${rec.wins || 0} of ${rec.battles}.${rec.best > 1 ? ` Best place: #${rec.best}.` : ''}${rec.mostCrates ? ` Most crates in a battle: ${rec.mostCrates}.` : ''}`
        : '';
      return esc(`Battle Royale: ${SIZE} tanks, ${botsText(ui.settings.ffaBots)}. Crates of upgrades lie round the quarry, and more drop inside the zone. Drive over one to take it.${best}`);
    },

    setup(game) {
      return new Royale(game);
    },

    drawWorld(ctx, R, g) {
      const vm = g.vmode;
      if (!vm) return;
      const v = R.viewRect ? R.viewRect(60) : null, z = g.zone;
      for (const c of vm.crates) {
        if (v && (c.x < v.x0 || c.x > v.x1 || c.y < v.y0 || c.y > v.y1)) continue;
        const age = g.time - c.at, k = age >= 0.45 ? 1 : 0.3 + 0.7 * FM.sin((Math.max(0, age) / 0.45) * Math.PI / 2);
        drawCrate(ctx, c.kind, c.x, c.y, k, g.time, !!z && U.dist(c.x, c.y, z.x, z.y) > z.r);
      }
      popups(R, g, vm);
    },

    // Under the top bar: how many crates are on the map, then the upgrades of the tank
    // you're watching (your own in battle).
    drawHud(ctx, R, g, cx) {
      const vm = g.vmode;
      if (!vm) return;
      const me = R.subject ? R.subject() : g.player;
      const items = [{ text: `${plural(vm.crates.length, 'crate', 'crates')} on the map`, color: '#e6e6dc' }];
      if (me) {
        const u = vm.ups[me.id];
        for (const k of UPGRADES) if (u[k]) items.push({ kind: k, text: pct(bonus(k, u[k])) + (u[k] >= TYPES[k].max ? ' max' : ''), color: TYPES[k].color });
      }
      ctx.save();
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const ICON = 13, GAP = 10;
      for (const it of items) it.w = ctx.measureText(it.text).width + (it.kind ? ICON + 4 : 0);
      const total = items.reduce((a, it) => a + it.w, 0) + GAP * (items.length - 1) + 20;
      const y = 74;
      ctx.fillStyle = 'rgba(12,16,14,0.62)';
      rrect(ctx, cx - total / 2, y - 11, total, 22, 8);
      ctx.fill();
      let x = cx - total / 2 + 10;
      for (const it of items) {
        if (it.kind) { icon(ctx, it.kind, x + ICON / 2, y, ICON, it.color); x += ICON + 4; }
        ctx.fillStyle = it.color;
        ctx.fillText(it.text, x, y + 0.5);
        x += ctx.measureText(it.text).width + GAP;
      }
      ctx.restore();
    },

    drawMini(ctx, R, g, x, y, s) {
      const vm = g.vmode;
      if (!vm) return;
      ctx.save();
      for (const c of vm.crates) {
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(x + c.x * s - 3, y + c.y * s - 3, 6, 6);
        ctx.fillStyle = TYPES[c.kind].color;
        ctx.fillRect(x + c.x * s - 2, y + c.y * s - 2, 4, 4);
      }
      ctx.restore();
    },

    summary(game) {
      const vm = game.vmode;
      if (!vm) return '';
      const me = game.player, ups = me ? vm.upgradesText(me) : '';
      const T = TYPES;
      return `<br><b>Battle Royale</b>: ${esc(plural(vm.crates.length, 'crate', 'crates'))} on the map.` +
        (me ? ` You have taken ${esc(plural(me.stats.crates || 0, 'crate', 'crates'))}${ups ? `: ${esc(ups)}` : ''}.` : '') +
        `<br>Drive over a crate to take it. ${esc(`Armour ${pct(T.armour.per)} armour, Engine ${pct(T.engine.per)} speed and turning, Loader ${pct(-T.loader.per)} reload time, Optics ${pct(T.optics.per)} view range, Repair kit ${Math.round(T.repair.heal * 100)}% of your hit points back.`)}` +
        ` Upgrades last the battle and stack: up to ${T.armour.max} Armour, ${T.engine.max} Engine, ${T.loader.max} Loader and ${T.optics.max} Optics.`;
    },

    // Results: the free-for-all's placing, plus the crates you took (and a Crates column in
    // the standings). A new battle also counts towards your Battle Royale bests.
    results(game, ui, view) {
      const me = game.player;
      if (!me || typeof document === 'undefined') return;
      const $ = (id) => document.getElementById(id);
      const vm = game.vmode, r = game.result, n = me.stats.crates || 0;
      const place = r && r.ranking ? r.ranking.indexOf(me) + 1 : 0;
      const most = game.tanks.reduce((a, t) => ((t.stats.crates || 0) > (a.stats.crates || 0) ? t : a), me);
      const mostText = most !== me && (most.stats.crates || 0) > n ? ` Most crates: ${most.name}, ${most.stats.crates}.` : n ? ' No one took more.' : '';
      const reason = $('res-reason');
      if (reason) reason.textContent = `Battle Royale. ${reason.textContent} You took ${plural(n, 'crate', 'crates')}.${mostText}`;
      const tiles = $('res-tiles');
      if (tiles) {
        const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
        let html = tile(n, n === 1 ? 'Crate collected' : 'Crates collected');
        if (vm) {
          const u = vm.ups[me.id];
          for (const k of UPGRADES) if (u[k]) html += tile(pct(bonus(k, u[k])), `${TYPES[k].label} (${plural(u[k], 'crate', 'crates')})`);
          if (u.repair) html += tile(u.repair, u.repair === 1 ? 'Repair kit' : 'Repair kits');
        }
        tiles.innerHTML += html;
      }
      // The standings: a Crates column after Spots.
      const table = $('res-allies');
      if (table && table.querySelectorAll) {
        for (const tr of table.querySelectorAll('tr')) {
          const cells = tr.children, id = tr.getAttribute('data-id');
          if (!cells || cells.length < 6) continue;
          const t = id === null ? null : game.tanks[+id];
          const td = document.createElement('td');
          td.style.textAlign = 'right';
          td.textContent = t ? String(t.stats.crates || 0) : 'Crates';
          tr.insertBefore(td, cells[5]);
        }
      }
      if (view || !ui.store) return;
      // Bests, and the battle log entry marked as Battle Royale.
      const rec = ui.store.royale || (ui.store.royale = { battles: 0, wins: 0, best: 0, mostCrates: 0, crates: 0 });
      rec.battles++;
      if (place === 1) rec.wins++;
      if (place && (!rec.best || place < rec.best)) rec.best = place;
      rec.mostCrates = Math.max(rec.mostCrates || 0, n);
      rec.crates = (rec.crates || 0) + n;
      const log = ui.store.log, last = log && log[log.length - 1];
      if (last) { last.variant = 'royale'; last.crates = n; }
      if (SS.saveSettings) SS.saveSettings(ui);
    },
  };
})();
