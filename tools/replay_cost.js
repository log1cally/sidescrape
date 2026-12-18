// What recording and replaying cost: time per battle step with and without the
// recorder, the checksum, saving at the end, replay size, and how long the
// replay player takes to scan a battle or jump backwards.
//   node tools/replay_cost.js [battles]
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'yield/data', 'yield/world', 'yield/perception', 'yield/abilities', 'yield/brain', 'yield/director', 'yield/bosses', 'yield/allies', 'yield/mode', 'version', 'replay'])
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), { filename: f });
const SS = globalThis.SS, R = SS.replay, U = SS.util;
const N = parseInt(process.argv[2] || '10', 10);
const now = () => performance.now();

// A stand-in human: a bot drives the player's tank, with mouse-like aim jitter
// every step (the worst case: the recording changes on every step).
class FakeHuman {
  constructor(t, g, seed) { this.bot = new SS.BotController(t, g); this.rng = U.makeRng(seed); }
  update(dt) {
    const it = { ...this.bot.update(dt) };
    it.aimX += (this.rng() - 0.5) * 6; it.aimY += (this.rng() - 0.5) * 6;
    return it;
  }
}

function battle(seed, record) {
  const opts = { playerTankId: 'warden', difficulty: 'hard', mode: 'team', teamSize: 5, composition: 'balanced', seed };
  const g = new SS.Game({ ...opts, recordEvents: true });
  g.player.controller = new FakeHuman(g.player, g, seed);
  const rec = record ? new R.Recorder(g, opts) : null;
  const t0 = now();
  while (!g.result) { g.step(); g.events.length = 0; }
  const ms = now() - t0;
  let fin = 0, json = '', rep = null, strMs = 0;
  if (rec) {
    const t1 = now();
    rep = rec.finish();
    fin = now() - t1;
    const t2 = now();
    json = JSON.stringify(rep);
    strMs = now() - t2;
  }
  return { g, ms, steps: g.tick, fin, strMs, json, rep, rows: rec ? rec.rows.length / 6 : 0 };
}

// Warm up the JIT, then alternate plain and recorded battles.
battle(1, false); battle(1, true);
// Recording rounds the controls, so a recorded battle isn't step-for-step the
// same battle as an unrecorded one. So the plain set runs twice, to show how
// much the timing moves between identical runs.
const plain = [], plain2 = [], recd = [];
for (let i = 0; i < N; i++) { plain.push(battle(1000 + i, false)); recd.push(battle(1000 + i, true)); plain2.push(battle(1000 + i, false)); }
const perStep = (list) => (list.reduce((a, b) => a + b.ms, 0) / list.reduce((a, b) => a + b.steps, 0)) * 1000;
const usPlain = perStep(plain), usPlain2 = perStep(plain2), usRec = perStep(recd);

// A clean comparison: play each recorded battle back twice, once with a recorder
// attached as well. Its controls are already rounded, so both runs are exactly
// the same battle and the only difference is the recorder.
let abPlain = 0, abRec = 0, abSteps = 0;
for (let round = 0; round < 3; round++) {
  for (const b of recd) {
    const g1 = R.makeGame(b.rep, { recordEvents: false });
    let t1 = now();
    while (!g1.result) g1.step();
    abPlain += now() - t1;
    const g2 = R.makeGame(b.rep, { recordEvents: false });
    new R.Recorder(g2, b.rep.opts);
    t1 = now();
    while (!g2.result) g2.step();
    abRec += now() - t1;
    abSteps += g1.tick;
    if (g1.tick !== g2.tick || R.checksum(g1) !== R.checksum(g2)) throw new Error('A/B battles differ');
  }
}
const usAbPlain = (abPlain / abSteps) * 1000, usAbRec = (abRec / abSteps) * 1000;

// The recorder's own work, measured directly.
const g0 = recd[0].g;
const rec = new R.Recorder(new SS.Game({ seed: 5, playerTankId: 'warden' }), {});
const it = { throttle: 1, steer: 0, aimX: 100, aimY: 100, fire: false };
let t = now();
for (let i = 0; i < 1e6; i++) { it.aimX = 100 + (i % 7); rec.capture(i, it); }
const usCapture = (now() - t) / 1e3;
t = now();
for (let i = 0; i < 1e5; i++) R.checksum(g0);
const usChecksum = (now() - t) / 1e2;

const avg = (list, f) => list.reduce((a, b) => a + f(b), 0) / list.length;
const secs = avg(recd, (b) => b.steps / 60);
const kb = avg(recd, (b) => b.json.length / 1024);

// Replay player: scanning a whole battle, and jumping back (re-running from the start).
let scanMs = 0, seekMs = 0;
for (const b of recd) {
  let t1 = now();
  new R.Scan(b.rep).run();
  scanMs += now() - t1;
  t1 = now();
  const g = R.makeGame(b.rep, { recordEvents: false });
  while (!g.result) g.step();
  seekMs += now() - t1;
}
scanMs /= recd.length; seekMs /= recd.length;

const f = (v, d = 1) => v.toFixed(d);
console.log(`${N} recorded 5v5 battles against Hard, average length ${f(secs, 0)} s (${f(avg(recd, (b) => b.steps), 0)} steps); the stand-in player changes aim every step.\n`);
console.log('During a battle (one step = 1/60 s of battle; the browser has 16.7 ms per frame at 60 fps):');
console.log(`  battle step without recording   ${f(usPlain)} µs, and ${f(usPlain2)} µs running the same battles again`);
console.log(`  battle step with recording      ${f(usRec)} µs (slightly different battles: the controls are rounded)`);
console.log(`  the same battles step for step, without / with a recorder: ${f(usAbPlain, 2)} / ${f(usAbRec, 2)} µs (${f(((usAbRec - usAbPlain) / usAbPlain) * 100)}%)`);
console.log(`  recorder per step: rounding and storing the controls ${f(usCapture, 3)} µs, plus a checksum once a second ${f(usChecksum, 2)} µs`);
console.log(`  so recording costs about ${f((usCapture + usChecksum / 60) / 16667 * 100, 4)}% of a 60 fps frame`);
console.log(`  memory while recording: ${f(avg(recd, (b) => b.rows), 0)} input rows x 6 numbers ≈ ${f(avg(recd, (b) => b.rows) * 6 * 8 / 1024, 0)} KB at most\n`);
console.log('When the battle ends:');
console.log(`  packing the replay ${f(avg(recd, (b) => b.fin), 2)} ms, turning it into text ${f(avg(recd, (b) => b.strMs), 2)} ms`);
console.log(`  replay size ${f(kb)} KB (${f(kb / secs * 60)} KB per minute of battle); 20 replays ≈ ${f(kb * 20 / 1024, 1)} MB of the browser's ~5 MB\n`);
console.log('In the replay player:');
console.log(`  preparing a replay (playing it through once for the timeline and checks) ${f(scanMs, 0)} ms`);
console.log(`  jumping backwards (worst case, to the very end from the start) ${f(seekMs, 0)} ms, spread over frames 24 ms at a time`);
console.log(`  playing at 16× runs 16 steps a frame: about ${f(usPlain * 16 / 1000, 2)} ms of battle code per frame`);
