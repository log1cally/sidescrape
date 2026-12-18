// Last Stand runs with a bot in your seat: how many waves it lasts and how long a run takes.
//   node tools/laststand.js N [--mates 0|2|4|all] [--skill level] [--ally level] [--map id|random] [--tank id|random] [--seed S] [--procs P]
// --skill: the level of the bot driving your tank (default: your team's level, as when
// a bot takes over); --ally: your teammates' level (default normal). Each run gets a
// random tier I tank and team map from its seed unless --tank or --map says otherwise.
// Runs are shared out over P processes (default 8). Prints, for each team size: waves
// reached (mean, median, spread), waves cleared, run length, how long each wave took,
// your kills and damage, and credits a minute (with what ordinary rates would pay).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), { spawn } = require('child_process');
const FILES = ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics',
  'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode',
  'modes/modes', 'modes/laststand', 'modes/royale', 'modes/raid', 'version', 'replay'];

const args = process.argv.slice(2);
const flag = (name, d) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : d; };

// A worker: node tools/laststand.js --run '<json>' from to (one JSON line a run).
if (args[0] === '--run') {
  for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
  const SS = globalThis.SS, LS = SS.modes.laststand, cfg = JSON.parse(args[1]);
  const T1 = SS.data.TANKS.filter((d) => d.tier === 1).map((d) => d.id);
  for (let seed = +args[2]; seed < +args[3]; seed++) {
    const rng = SS.util.makeRng(seed * 101 + 7);
    const tank = cfg.tank !== 'random' ? cfg.tank : rng.pick(T1);
    const map = cfg.map !== 'random' ? cfg.map : rng.pick(SS.data.TEAM_MAPS);
    const opts = { playerTankId: tank, seed, allyDifficulty: cfg.ally, mapId: map };
    LS.battleOptions({ lsMates: cfg.mates }, opts);
    const g = new SS.Game({ ...opts, recordEvents: false });
    // The bot in your seat plays at --skill (its level is read when it's made).
    const d0 = g.difficulty[0];
    if (cfg.skill) g.difficulty[0] = cfg.skill;
    g.player.controller = new SS.BotController(g.player, g);
    g.difficulty[0] = d0;
    const t0 = Date.now();
    while (!g.result) g.step();
    const L = g.vmode, me = g.player;
    process.stdout.write(JSON.stringify({
      wave: L.wave, cleared: L.cleared, time: g.time, reason: g.result.reason, kills: me.stats.kills, dmg: me.stats.dmg,
      waveTimes: L.waveTimes, earn: g.earnings(me).total, plain: SS.Game.prototype.earnings.call(g, me).total, ms: Date.now() - t0,
    }) + '\n');
  }
  process.exit(0);
}

const N = parseInt(args[0] || '64', 10), procs = parseInt(flag('procs', '8'), 10), seed0 = parseInt(flag('seed', '5000'), 10);
const mates = flag('mates', 'all') === 'all' ? [4, 2, 0] : [parseInt(flag('mates'), 10)];
const base = { skill: flag('skill', null), ally: flag('ally', 'normal'), map: flag('map', 'random'), tank: flag('tank', 'random') };

function batch(cfg) {
  return new Promise((done) => {
    const rows = [], per = Math.ceil(N / procs);
    let left = 0;
    for (let p = 0; p < procs; p++) {
      const from = seed0 + p * per, to = Math.min(seed0 + N, from + per);
      if (from >= to) continue;
      left++;
      const ch = spawn(process.execPath, [__filename, '--run', JSON.stringify(cfg), String(from), String(to)]);
      let buf = '';
      ch.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { rows.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
      ch.stderr.on('data', (d) => process.stderr.write(d));
      ch.on('close', () => { if (--left === 0) done(rows); });
    }
  });
}

(async () => {
  for (const m of mates) {
    const t0 = Date.now(), rows = await batch({ ...base, mates: m }), n = rows.length;
    const mean = (f) => rows.reduce((a, r) => a + f(r), 0) / n;
    const at = (f, q) => rows.map(f).sort((a, b) => a - b)[Math.min(n - 1, Math.floor(n * q))];
    const reached = {};
    for (const r of rows) reached[r.wave] = (reached[r.wave] || 0) + 1;
    const wt = [];
    for (const r of rows) r.waveTimes.forEach((t, i) => (wt[i] = wt[i] || []).push(t));
    const mins = mean((r) => r.time) / 60;
    console.log(`${m ? `You + ${m} ${base.ally} teammates` : 'Just you'}${base.skill ? `, a ${base.skill} bot in your seat` : ''}: ${n} runs (seeds ${seed0} on, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    console.log(`  wave reached: mean ${mean((r) => r.wave).toFixed(2)}, median ${at((r) => r.wave, 0.5)}; waves cleared: mean ${mean((r) => r.cleared).toFixed(2)}`);
    console.log(`  runs ending in each wave: ${Object.keys(reached).sort((a, b) => a - b).map((k) => `${k}: ${reached[k]}`).join(', ')}`);
    console.log(`  run length: mean ${mins.toFixed(1)} min, median ${(at((r) => r.time, 0.5) / 60).toFixed(1)}, 10% ${(at((r) => r.time, 0.1) / 60).toFixed(1)}, 90% ${(at((r) => r.time, 0.9) / 60).toFixed(1)}`);
    console.log(`  each wave took (mean s, runs): ${wt.map((l, i) => `${i + 1}: ${(l.reduce((a, b) => a + b, 0) / l.length).toFixed(0)} (${l.length})`).join(', ')}`);
    console.log(`  your kills ${mean((r) => r.kills).toFixed(1)}, damage ${mean((r) => r.dmg).toFixed(0)}; credits ${mean((r) => r.earn).toFixed(0)} a run, ${(mean((r) => r.earn) / mins).toFixed(0)} a minute (ordinary rates: ${(mean((r) => r.plain) / mins).toFixed(0)} a minute)`);
  }
})();
