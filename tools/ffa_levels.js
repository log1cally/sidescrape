// Free-for-all by level: battles of bots only, each bot a random level (Easy to Impossible),
// to see whether every level beats the one below it, and how each tank and class does.
//   node tools/ffa_levels.js [battles] [--same | --random] [--size 6] [--workers 12] [--seed 5000]
//   --same    every tank in a battle is the same model (picked in turn, all 16): only the
//             level differs, so the levels are compared on equal tanks
//   --random  any tanks of the battle's tier (tier I or II, alternately), so tanks and
//             classes are compared too (levels are random, so every tank meets every level)
// Prints win rates (first place) by level and by tank and class, average placings, kills,
// damage, survival, hit rate, and for each pair of levels how often the higher placed above
// the lower when both were in the same battle. Writes tools/ffa_levels_<same|random>.json.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { fork } = require('child_process');
const SRC = path.join(__dirname, '..', 'src');
const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];

function loadSS() {
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics']) vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f });
  return globalThis.SS;
}

// One battle: each bot a random level; returns a row per tank.
function play(SS, job) {
  const rng = SS.util.makeRng(job.seed * 7 + 13);
  const levels = Array.from({ length: job.size }, () => LEVELS[Math.floor(rng() * LEVELS.length)]);
  const all = SS.data.TANKS, model = job.same ? all[job.k % all.length] : null;
  const tier = model ? model.tier : job.k % 2 ? 2 : 1;
  const g = new SS.Game({ seed: job.seed, mode: 'ffa', ffaSize: job.size, teamDifficulty: levels, tier, recordEvents: false });
  if (model) {
    // Every tank the same model: swap it in before the battle starts, with a fresh bot.
    for (const t of g.tanks) {
      t.def = model; t.hp = model.hp; t.disp = model.disp * 3; t.ammo = model.magazine || 0; t.fuel = model.fuel || 0;
      t.controller = new SS.BotController(t, g);
    }
  }
  g.runToEnd();
  const rank = g.result.ranking || [];
  return g.tanks.map((t) => ({
    lv: levels[t.team], tank: t.def.id, cls: t.def.cls, tier: t.def.tier, place: rank.indexOf(t) + 1, size: job.size,
    kills: t.stats.kills, dmg: t.stats.dmg, hp: t.def.hp, life: t.deathTime === null ? g.time : t.deathTime, shots: t.stats.shots, hits: t.stats.hits, pens: t.stats.pens,
    battle: job.seed, others: levels.filter((_, i) => i !== t.team),
  }));
}

if (process.argv[2] === '--child') {
  const SS = loadSS();
  process.on('message', (jobs) => { process.send(jobs.map((j) => play(SS, j))); });
} else {
  const args = process.argv.slice(2), has = (f) => args.includes('--' + f);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const N = +(args.find((a) => /^\d+$/.test(a)) || 3000), same = has('same'), size = +opt('size', 6), seed0 = +opt('seed', same ? 5000 : 9000);
  const W = Math.min(+opt('workers', 12), os.cpus().length);
  const jobs = Array.from({ length: N }, (_, k) => ({ seed: seed0 + k, k, same, size }));
  const rows = [];
  let next = 0;
  const t0 = Date.now();
  const workers = Array.from({ length: W }, () => fork(__filename, ['--child']));
  new Promise((resolve) => {
    let done = 0;
    for (const w of workers) {
      const feed = () => { if (next >= jobs.length) return; w.send(jobs.slice(next, next + 4)); next += 4; };
      w.on('message', (r) => { for (const b of r) rows.push(...b); done += r.length; if (done >= jobs.length) resolve(); else feed(); });
      feed();
    }
  }).then(() => {
    for (const w of workers) w.kill();
    const pct = (x) => (100 * x).toFixed(1) + '%';
    const out = [`${N} free-for-alls of ${size} bots (${same ? 'every tank the same model, all 16 in turn' : 'random tanks, tier I and II alternately'}), each bot a random level, in ${((Date.now() - t0) / 1000).toFixed(0)} s. A fair share of wins is ${pct(1 / size)}.`, ''];
    const table = (key, keys, label) => {
      out.push(`${label.padEnd(12)} ${'bots'.padStart(6)} ${'wins'.padStart(7)} ${'place'.padStart(6)} ${'kills'.padStart(6)} ${'damage'.padStart(7)} ${'dmg/HP'.padStart(6)} ${'lived'.padStart(6)} ${'hit'.padStart(5)}`);
      for (const k of keys) {
        const r = rows.filter((x) => x[key] === k);
        if (!r.length) continue;
        const avg = (f) => r.reduce((a, x) => a + f(x), 0) / r.length;
        const hit = r.reduce((a, x) => a + x.hits, 0) / Math.max(1, r.reduce((a, x) => a + x.shots, 0));
        out.push(`${String(k).padEnd(12)} ${String(r.length).padStart(6)} ${pct(avg((x) => (x.place === 1 ? 1 : 0))).padStart(7)} ${avg((x) => x.place).toFixed(2).padStart(6)} ${avg((x) => x.kills).toFixed(2).padStart(6)} ${Math.round(avg((x) => x.dmg)).toString().padStart(7)} ${avg((x) => x.dmg / x.hp).toFixed(2).padStart(6)} ${Math.round(avg((x) => x.life)).toString().padStart(5)}s ${pct(hit).padStart(5)}`);
      }
      out.push('');
    };
    table('lv', LEVELS, 'Level');
    // Pairs: when both levels were in the same battle, how often the higher placed above.
    out.push('Head to head (both in the same battle): how often the higher level placed above the lower');
    const byBattle = new Map();
    for (const r of rows) { if (!byBattle.has(r.battle)) byBattle.set(r.battle, []); byBattle.get(r.battle).push(r); }
    for (let i = 0; i < LEVELS.length; i++) for (let j = i + 1; j < LEVELS.length; j++) {
      let up = 0, n = 0;
      for (const b of byBattle.values()) for (const lo of b.filter((x) => x.lv === LEVELS[i])) for (const hi of b.filter((x) => x.lv === LEVELS[j])) { n++; if (hi.place < lo.place) up++; }
      out.push(`  ${LEVELS[j].padEnd(10)} over ${LEVELS[i].padEnd(10)} ${pct(up / Math.max(1, n))} of ${n} meetings`);
    }
    out.push('');
    const ids = SS_TANKS();
    table('cls', ['light', 'medium', 'heavy', 'td'], 'Class');
    table('tank', ids, 'Tank');
    if (!same) {
      // Class by level: wins, so a class's strength can be told from the levels that drove it.
      out.push('Wins by class and level');
      out.push('             ' + LEVELS.map((l) => l.padStart(11)).join(''));
      for (const c of ['light', 'medium', 'heavy', 'td']) {
        out.push(c.padEnd(13) + LEVELS.map((l) => {
          const r = rows.filter((x) => x.cls === c && x.lv === l);
          return (r.length ? pct(r.filter((x) => x.place === 1).length / r.length) : '-').padStart(11);
        }).join(''));
      }
      out.push('');
    }
    console.log(out.join('\n'));
    fs.writeFileSync(path.join(__dirname, `ffa_levels_${same ? 'same' : 'random'}.json`), JSON.stringify(rows));
    process.exit(0);
  });
}
function SS_TANKS() { return loadSSOnce().data.TANKS.map((t) => t.id); }
let SSonce = null;
function loadSSOnce() { return SSonce || (SSonce = loadSS()); }
