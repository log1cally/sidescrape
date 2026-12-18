// Battle Royale by the numbers: bot-only battles of 8, each bot a random level (Easy to
// Impossible), tier I and II alternately. Every seed is played four ways: Battle Royale,
// the ordinary free-for-all (the same tanks, spawns and levels), Battle Royale with crates
// that do nothing ("inert": the bots still collect them), which separates what the upgrades
// do from the fact that tanks that live longer pick up more, and Battle Royale with one
// tank given two random upgrades at the start ("gift": what crates are worth).
//   node tools/royale_report.js [battles] [--workers 12] [--seed 7000] [--kinds]
// Prints crate pickups per battle, battle length, placing by crates collected, and the
// win rate by level in each. --kinds instead gives one tank (in turn) two crates of one
// kind at the start and prints what each kind is worth, against the same seed without.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { fork } = require('child_process');
const SRC = path.join(__dirname, '..', 'src');
const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
const WAYS = ['royale', 'plain', 'inert', 'gift'];
const KINDS = ['armour', 'engine', 'loader', 'optics'];

function loadSS() {
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'modes/modes', 'modes/royale']) {
    vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f });
  }
  return globalThis.SS;
}

function play(SS, job) {
  const rng = SS.util.makeRng(job.seed * 7 + 13);
  const levels = Array.from({ length: 8 }, () => LEVELS[Math.floor(rng() * LEVELS.length)]);
  const opts = { seed: job.seed, mode: 'ffa', ffaSize: 8, teamDifficulty: levels, tier: job.k % 2 ? 2 : 1, recordEvents: false };
  if (job.way !== 'plain') { opts.variant = 'royale'; if (job.way === 'inert') opts.vopts = { noEffects: true }; }
  const g = new SS.Game(opts);
  // Gift: one tank (in turn) starts with two random upgrades, to see what crates are worth.
  const giftee = job.seed % 8;
  if (job.way === 'gift') {
    const M = SS.modes.royale, v = g.vmode, t = g.tanks[giftee];
    for (let i = 0; i < 2; i++) v.ups[t.id][M.UPGRADES[Math.floor(rng() * M.UPGRADES.length)]]++;
    v.apply(t);
  }
  if (KINDS.includes(job.way)) { g.vmode.ups[giftee][job.way] += 2; g.vmode.apply(g.tanks[giftee]); }
  g.runToEnd();
  const v = g.vmode, rank = g.result.ranking;
  const kinds = {};
  if (v) for (const p of v.taken) kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  return {
    way: job.way, seed: job.seed, giftee, time: g.result.time, reason: g.result.reason,
    dropped: v ? v.dropped : 0, taken: v ? v.taken.length : 0, kinds,
    firstTake: v && v.taken.length ? v.taken[0].time : null,
    tanks: g.tanks.map((t) => ({ lv: levels[t.team], place: rank.indexOf(t) + 1, crates: t.stats.crates || 0, kills: t.stats.kills, dmg: t.stats.dmg, cls: t.def.cls,
      early: v ? v.taken.filter((p) => p.tank === t && p.time < 60).length : 0, life: t.deathTime === null ? g.result.time : t.deathTime })),
  };
}

if (process.argv[2] === '--child') {
  const SS = loadSS();
  process.on('message', (jobs) => { process.send(jobs.map((j) => play(SS, j))); });
} else {
  const args = process.argv.slice(2);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const N = +(args.find((a) => /^\d+$/.test(a)) || 240), seed0 = +opt('seed', 7000);
  const W = Math.min(+opt('workers', 12), os.cpus().length);
  const jobs = [];
  const kindsMode = args.includes('--kinds');
  for (let k = 0; k < N; k++) for (const way of kindsMode ? ['royale', ...KINDS] : WAYS) jobs.push({ seed: seed0 + k, k, way });
  const out = [];
  let next = 0;
  const t0 = Date.now();
  const workers = Array.from({ length: W }, () => fork(__filename, ['--child']));
  new Promise((resolve) => {
    let done = 0;
    for (const w of workers) {
      const feed = () => { if (next >= jobs.length) return; w.send(jobs.slice(next, next + 3)); next += 3; };
      w.on('message', (r) => { out.push(...r); done += r.length; if (done >= jobs.length) resolve(); else feed(); });
      feed();
    }
  }).then(() => {
    for (const w of workers) w.kill();
    const by = (way) => out.filter((b) => b.way === way);
    const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
    const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const clock = (x) => { const s = Math.round(x); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const pct = (x) => (100 * x).toFixed(1) + '%';
    const lines = [`${N} bot-only battles of 8 a way (each bot a random level, tier I and II alternately), seeds ${seed0} to ${seed0 + N - 1}, in ${((Date.now() - t0) / 1000).toFixed(0)} s.`, ''];

    const R = by('royale'), P = by('plain'), I = by('inert');
    if (kindsMode) {
      lines.push('Two crates of one kind at the start, against the same tank in the same seed without:');
      for (const kind of ['royale', ...KINDS]) {
        const B = by(kind), ts = B.map((b) => b.tanks[b.giftee]);
        const gain = B.map((b, i) => R.find((x) => x.seed === b.seed).tanks[b.giftee].place - ts[i].place), mg = mean(gain);
        const se = Math.sqrt(mean(gain.map((d) => (d - mg) ** 2)) / gain.length);
        lines.push(`  ${(kind === 'royale' ? 'none' : kind).padEnd(8)} wins ${pct(mean(ts.map((t) => (t.place === 1 ? 1 : 0)))).padStart(6)}, average place ${mean(ts.map((t) => t.place)).toFixed(2)}, ${mg.toFixed(2)} ± ${se.toFixed(2)} places higher`);
      }
      console.log(lines.join('\n'));
      return;
    }
    lines.push('Crates (Battle Royale):');
    lines.push(`  dropped ${mean(R.map((b) => b.dropped)).toFixed(1)} a battle, taken ${mean(R.map((b) => b.taken)).toFixed(1)} (${pct(mean(R.map((b) => b.taken)) / mean(R.map((b) => b.dropped)))}), first one at ${clock(mean(R.filter((b) => b.firstTake !== null).map((b) => b.firstTake)))} on average`);
    const kinds = {};
    for (const b of R) for (const [k, n] of Object.entries(b.kinds)) kinds[k] = (kinds[k] || 0) + n;
    lines.push('  taken by kind, a battle: ' + Object.entries(kinds).map(([k, n]) => `${k} ${(n / R.length).toFixed(1)}`).join(', '));
    const rt = R.flatMap((b) => b.tanks);
    lines.push(`  tanks that took at least one: ${pct(mean(rt.map((t) => (t.crates > 0 ? 1 : 0))))}; most by one tank in a battle: ${mean(R.map((b) => Math.max(...b.tanks.map((t) => t.crates)))).toFixed(1)} on average`);
    lines.push('');
    lines.push('Battle length (mean, median, time-outs):');
    for (const [name, B] of [['Battle Royale', R], ['free-for-all', P], ['inert crates', I]]) {
      lines.push(`  ${name.padEnd(14)} ${clock(mean(B.map((b) => b.time)))}  ${clock(median(B.map((b) => b.time)))}  ${B.filter((b) => b.reason === 'time').length}`);
    }
    lines.push('');
    // Placing by crates collected (1 = won). Inert crates show how much of the link is just
    // that tanks living longer pass more crates; the difference is what the upgrades do.
    lines.push('Average place by crates collected (tanks, place; 1 = won):');
    const buckets = [0, 1, 2, 3, 4];
    for (const [name, B] of [['Battle Royale', R], ['inert crates', I]]) {
      const ts = B.flatMap((b) => b.tanks);
      lines.push(`  ${name.padEnd(14)} ` + buckets.map((n) => {
        const r = ts.filter((t) => (n === 4 ? t.crates >= 4 : t.crates === n));
        return `${n === 4 ? '4+' : n}: ${String(r.length).padStart(4)} ${mean(r.map((t) => t.place)).toFixed(2)}`;
      }).join('   '));
    }
    // Rank correlation of crates and place within each battle (Spearman), averaged.
    const spearman = (xs, ys) => {
      const rk = (a) => { const idx = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]); const r = new Array(a.length); for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; };
      const a = rk(xs), b = rk(ys), ma = mean(a), mb = mean(b);
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
      return da && db ? num / Math.sqrt(da * db) : 0;
    };
    for (const [name, B] of [['Battle Royale', R], ['inert crates', I]]) {
      const rho = mean(B.map((b) => -spearman(b.tanks.map((t) => t.crates), b.tanks.map((t) => t.place))));
      // The tank (or tanks) with the most crates: how often it won.
      const top = mean(B.map((b) => { const m = Math.max(...b.tanks.map((t) => t.crates)); const tops = b.tanks.filter((t) => t.crates === m); return tops.filter((t) => t.place === 1).length / tops.length; }));
      const winnerCrates = mean(B.map((b) => b.tanks.find((t) => t.place === 1).crates));
      lines.push(`  ${name.padEnd(14)} crates vs placing, rank correlation ${rho.toFixed(2)}; the top collector wins ${pct(top)} (a fair share is 12.5%); the winner took ${winnerCrates.toFixed(1)} crates`);
    }
    // Crates taken in the first minute, before anyone has died: much less tied to living longer.
    lines.push('Average place by crates taken in the first minute:');
    for (const [name, B] of [['Battle Royale', R], ['inert crates', I]]) {
      const ts = B.flatMap((b) => b.tanks);
      lines.push(`  ${name.padEnd(14)} ` + [0, 1, 2].map((n) => {
        const r = ts.filter((t) => (n === 2 ? t.early >= 2 : t.early === n));
        return `${n === 2 ? '2+' : n}: ${String(r.length).padStart(4)} ${mean(r.map((t) => t.place)).toFixed(2)}`;
      }).join('   '));
    }
    // What two upgrades are worth: the same tank in the same seed, with and without two random
    // upgrades at the start.
    const G = by('gift');
    const gifted = G.map((b) => b.tanks[b.giftee]), plainOf = G.map((b) => R.find((x) => x.seed === b.seed).tanks[b.giftee]);
    lines.push(`Two random upgrades at the start: that tank wins ${pct(mean(gifted.map((t) => (t.place === 1 ? 1 : 0))))} (${pct(mean(plainOf.map((t) => (t.place === 1 ? 1 : 0))))} without), average place ${mean(gifted.map((t) => t.place)).toFixed(2)} (${mean(plainOf.map((t) => t.place)).toFixed(2)} without)`);
    lines.push('');
    lines.push('Win rate (first place) by level, and average place:');
    lines.push(`  ${'level'.padEnd(11)} ${['Battle Royale', 'free-for-all', 'inert crates'].map((w) => w.padStart(20)).join('')}`);
    for (const lv of LEVELS) {
      const cell = (B) => { const ts = B.flatMap((b) => b.tanks).filter((t) => t.lv === lv); return `${pct(mean(ts.map((t) => (t.place === 1 ? 1 : 0))))} ${mean(ts.map((t) => t.place)).toFixed(2)}`.padStart(20); };
      lines.push(`  ${lv.padEnd(11)} ${cell(R)}${cell(P)}${cell(I)}`);
    }
    lines.push('');
    lines.push('Crates taken a battle by level (Battle Royale): ' + LEVELS.map((lv) => { const ts = rt.filter((t) => t.lv === lv); return `${lv} ${mean(ts.map((t) => t.crates)).toFixed(2)}`; }).join(', '));
    lines.push('Kills and damage a tank: ' + [['Battle Royale', R], ['free-for-all', P]].map(([n, B]) => { const ts = B.flatMap((b) => b.tanks); return `${n} ${mean(ts.map((t) => t.kills)).toFixed(2)} kills, ${Math.round(mean(ts.map((t) => t.dmg)))} damage`; }).join('; '));
    console.log(lines.join('\n'));
  });
}
