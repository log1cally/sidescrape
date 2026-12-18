// Finds notable bot battles for videos, and measures each tank's strength along the way.
//   node tools/find_highlights.js [battles] [--workers 12] [--seed 300000] [--write] [--json file]
// Plays 5v5 bot battles with a random level on each side (Easy to Impossible), random
// lineups (balanced or mixed), maps and tiers (I, II or mixed), and picks out:
//   comeback   a team's last tank, against 3 or more, wins the battle alone
//   ace        one tank destroys 4 or 5 enemies
//   wipe       a team wins without losing a tank, fastest first
//   upset      a team beats a level two or more above its own
//   star       the most damage for a tank's own health (3 or more times it)
//   poor       destroyed early having done no damage, worst first (higher levels first)
// For each it says whom to follow and when. --write saves the best of each as replay files
// in media/replays/bots/ (open them from Replays) with a watch link: they re-run the battle
// from its seed, so they stay true only while the battle code is unchanged (the file keeps
// its fingerprint, and the player warns if it has changed).
// --json saves the results somewhere other than tools/highlights.json. The footage recorder
// checks the highlight battles against that file, so a measuring run shouldn't replace it.
// Tank strength: each tank's team win rate against what its level matchup predicts (so
// strong levels don't flatter their tanks), with damage, kills and survival.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
const { fork } = require('child_process');
const SRC = path.join(__dirname, '..', 'src');
const LEVELS = ['easy', 'normal', 'hard', 'insane', 'impossible'];
const MAPS = ['holloway', 'otterbrook', 'vellmarch'];

function loadSS() {
  for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'version', 'replay']) vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f });
  return globalThis.SS;
}
const optsFor = (seed) => {
  let x = seed * 2654435761 % 4294967296;
  const r = () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
  const o = { seed, mode: 'team', teamSize: 5, composition: r() < 0.5 ? 'balanced' : 'mixed',
    teamDifficulty: [LEVELS[Math.floor(r() * 5)], LEVELS[Math.floor(r() * 5)]] };
  const map = MAPS[Math.floor(r() * 3)];
  if (map !== 'holloway') o.mapId = map;
  const tr = r();
  if (tr < 0.4) o.tier = 1; else if (tr < 0.8) o.tier = 2; else { o.tier = 1; o.tierMix = 2; }
  return o;
};

function play(SS, seed) {
  const opts = optsFor(seed), g = new SS.Game({ ...opts, recordEvents: true });
  const kills = [];
  const alive = [5, 5], lastStand = [null, null];   // when each team got down to one tank, and against how many
  while (!g.result) {
    g.step();
    for (const e of g.events) {
      if (e.type !== 'kill') continue;
      kills.push({ t: g.time, killer: e.killer ? e.killer.id : null, victim: e.victim.id });
      alive[e.victim.team]--;
      const tm = e.victim.team;
      if (alive[tm] === 1 && !lastStand[tm]) {
        const s = g.tanks.find((x) => x.team === tm && x.alive);
        lastStand[tm] = { t: g.time, tank: s ? s.id : null, against: alive[1 - tm] };
      }
    }
    g.events.length = 0;
  }
  const r = g.result;
  return {
    seed, opts, winner: r.winner, reason: r.reason, time: +r.time.toFixed(1), kills, lastStand,
    tanks: g.tanks.map((t) => ({ id: t.id, name: t.name, team: t.team, tank: t.def.id, cls: t.def.cls, tier: t.def.tier, hp: t.def.hp, alive: t.alive,
      died: t.deathTime === null ? null : +t.deathTime.toFixed(1), ...t.stats })),
  };
}

if (process.argv[2] === '--child') {
  const SS = loadSS();
  process.on('message', (seeds) => { process.send(seeds.map((s) => play(SS, s))); });
} else {
  const args = process.argv.slice(2), has = (f) => args.includes('--' + f);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const N = +(args.find((a) => /^\d+$/.test(a)) || 1500), seed0 = +opt('seed', 300000), W = Math.min(+opt('workers', 12), os.cpus().length);
  const seeds = Array.from({ length: N }, (_, k) => seed0 + k);
  const res = [];
  let next = 0;
  const t0 = Date.now();
  const workers = Array.from({ length: W }, () => fork(__filename, ['--child']));
  new Promise((resolve) => {
    for (const w of workers) {
      const feed = () => { if (next >= seeds.length) return; w.send(seeds.slice(next, next + 3)); next += 3; };
      w.on('message', (r) => { res.push(...r); if (res.length >= seeds.length) resolve(); else feed(); });
      feed();
    }
  }).then(() => {
    for (const w of workers) w.kill();
    const SS = loadSS();
    const L = (lv) => SS.DIFFICULTY[lv].label, T = (id) => SS.data.tankById[id].name;
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const mapOf = (o) => SS.data.MAPS[o.mapId || 'holloway'].name;
    const sideName = (b, tm) => `${tm === 0 ? 'Blue' : 'Red'} (${L(b.opts.teamDifficulty[tm])})`;
    const out = [`${N} 5v5 bot battles in ${((Date.now() - t0) / 1000).toFixed(0)} s (code ${SS.VERSION.sim}).`, ''];
    const picks = {};
    const add = (cat, score, b, text, follow) => (picks[cat] = picks[cat] || []).push({ score, b, text, follow });

    for (const b of res) {
      const [la, lb] = b.opts.teamDifficulty, rank = (lv) => LEVELS.indexOf(lv);
      const lvOf = (tm) => b.opts.teamDifficulty[tm];
      // Comeback: the winning team's last tank against 3 or more.
      if (b.reason === 'destroyed' && b.winner >= 0) {
        const ls = b.lastStand[b.winner];
        if (ls && ls.against >= 3 && ls.tank !== null) {
          const s = b.tanks[ls.tank], after = b.kills.filter((k) => k.killer === s.id && k.t >= ls.t);
          add('comeback', ls.against * 100 + after.length * 10 - ls.t / 60, b,
            `${s.name} (${T(s.tank)}, ${sideName(b, s.team)}) is the last of its team at ${mmss(ls.t)} against ${ls.against}, then destroys ${after.map((k) => `${b.tanks[k.victim].name} (${T(b.tanks[k.victim].tank)}) at ${mmss(k.t)}`).join(', ')}, and wins.`, s.name);
        }
      }
      for (const t of b.tanks) {
        const lv = lvOf(t.team);
        if (t.kills >= 4) {
          const mine = b.kills.filter((k) => k.killer === t.id);
          add('ace', t.kills * 100 + (t.alive ? 20 : 0) + rank(lv), b, `${t.name} (${T(t.tank)}, ${sideName(b, t.team)}) destroys ${t.kills}: ${mine.map((k) => `${T(b.tanks[k.victim].tank)} ${mmss(k.t)}`).join(', ')}${t.alive ? ', and survives' : ''}.`, t.name);
        }
        if (t.dmg >= 3 * t.hp) add('star', t.dmg / t.hp, b, `${t.name} (${T(t.tank)}, ${sideName(b, t.team)}) deals ${t.dmg} damage, ${(t.dmg / t.hp).toFixed(1)} times its own health, with ${t.kills} kills${t.blocked > 1500 ? ` and ${Math.round(t.blocked)} blocked by armour` : ''}.`, t.name);
        if (t.died !== null && t.died < 40 && t.dmg === 0) add('poor', rank(lv) * 50 - t.died + (t.shots === 0 ? 10 : 0), b, `${t.name} (${T(t.tank)}, ${L(lv)}) is destroyed at ${mmss(t.died)} with no damage done, ${t.shots ? `${t.shots} shots, ${t.hits} hits` : 'without firing a shot'}.`, t.name);
      }
      if (b.reason === 'destroyed' && b.winner >= 0 && b.tanks.filter((t) => t.team === b.winner).every((t) => t.alive)) {
        add('wipe', 1000 - b.time, b, `${sideName(b, b.winner)} destroys all five in ${mmss(b.time)} without losing a tank, against ${sideName(b, 1 - b.winner)}.`, null);
      }
      if (b.winner >= 0 && rank(lvOf(b.winner)) + 2 <= rank(lvOf(1 - b.winner))) {
        const left = b.tanks.filter((t) => t.team === b.winner && t.alive).length;
        add('upset', (rank(lvOf(1 - b.winner)) - rank(lvOf(b.winner))) * 10 + left, b, `${sideName(b, b.winner)} beats ${sideName(b, 1 - b.winner)} by ${b.reason === 'captured' ? 'capturing the base' : b.reason === 'time' ? 'time' : 'destroying them'} at ${mmss(b.time)}, ${left} left.`, null);
      }
      void la; void lb;
    }
    // The best of each, at most two from one tank model, for variety.
    const NAMES = { comeback: 'Comebacks: the last tank, against 3 or more, wins alone', ace: 'Aces: one tank destroys 4 or 5', wipe: 'Flawless wipes: a team wins without losing a tank, fastest first',
      upset: 'Upsets: a team beats a level two or more above its own', star: 'Stars: the most damage for their own health', poor: 'Poor play: destroyed early with no damage done (higher levels first)' };
    const chosen = {};
    for (const cat of Object.keys(NAMES)) {
      const list = (picks[cat] || []).sort((a, b) => b.score - a.score), seen = {}, keep = [];
      for (const p of list) {
        const tk = p.follow ? p.b.tanks.find((t) => t.name === p.follow).tank : p.b.seed;
        if ((seen[tk] = (seen[tk] || 0) + 1) > 2) continue;
        keep.push(p);
        if (keep.length >= 5) break;
      }
      chosen[cat] = keep;
      out.push(`${NAMES[cat]} (${(picks[cat] || []).length} found):`);
      for (const p of keep) {
        const o = p.b.opts;
        out.push(`  ${mapOf(o)}, ${o.composition}, ${o.tierMix ? 'mixed tiers' : 'tier ' + (o.tier === 2 ? 'II' : 'I')}, ${L(o.teamDifficulty[0])} v ${L(o.teamDifficulty[1])}, seed ${o.seed}: ${p.text}`);
        out.push(`    index.html${SS.replay.linkFor(o, SS.VERSION.sim)}`);
      }
      out.push('');
    }

    // Tank strength: win rate against what the levels predict.
    const pair = {};
    for (const b of res) for (let tm = 0; tm < 2; tm++) {
      const k = b.opts.teamDifficulty[tm] + '>' + b.opts.teamDifficulty[1 - tm];
      const p = pair[k] || (pair[k] = { w: 0, n: 0 });
      p.n++; p.w += b.winner === tm ? 1 : b.winner === -1 ? 0.5 : 0;
    }
    const expect = (b, tm) => { const p = pair[b.opts.teamDifficulty[tm] + '>' + b.opts.teamDifficulty[1 - tm]]; return p.w / p.n; };
    const rows = {};
    for (const b of res) for (const t of b.tanks) {
      const r = rows[t.tank] || (rows[t.tank] = { n: 0, won: 0, exp: 0, dmg: 0, kills: 0, lived: 0, hp: t.hp, cls: t.cls, tier: t.tier, blocked: 0 });
      r.n++; r.won += b.winner === t.team ? 1 : b.winner === -1 ? 0.5 : 0; r.exp += expect(b, t.team);
      r.dmg += t.dmg; r.kills += t.kills; r.lived += t.alive ? 1 : 0; r.blocked += t.blocked;
    }
    out.push('Tank strength in 5v5 (level matchups accounted for): team win rate above (+) or below (-) what its levels predict, then per battle: damage, damage for its health, kills, survival, blocked by armour');
    const list = Object.entries(rows).sort((a, b) => (b[1].won - b[1].exp) / b[1].n - (a[1].won - a[1].exp) / a[1].n);
    for (const [id, r] of list) {
      const edge = (100 * (r.won - r.exp)) / r.n, se = 100 * Math.sqrt(0.25 / r.n);
      out.push(`  ${T(id).padEnd(10)} ${(r.tier === 2 ? 'II' : 'I').padEnd(3)} ${r.cls.padEnd(7)} ${String(r.n).padStart(5)} ${(edge >= 0 ? '+' : '') + edge.toFixed(1)} ±${se.toFixed(1)}  ${Math.round(r.dmg / r.n).toString().padStart(5)} dmg  ${(r.dmg / r.n / r.hp).toFixed(2)}x HP  ${(r.kills / r.n).toFixed(2)} kills  ${Math.round((100 * r.lived) / r.n)}% lived  ${Math.round(r.blocked / r.n)} blocked`);
    }
    console.log(out.join('\n'));
    fs.writeFileSync(opt('json', path.join(__dirname, 'highlights.json')), JSON.stringify({ code: SS.VERSION.sim, battles: res.map((b) => ({ seed: b.seed, opts: b.opts, winner: b.winner, reason: b.reason, time: b.time })), chosen: Object.fromEntries(Object.entries(chosen).map(([k, v]) => [k, v.map((p) => ({ seed: p.b.seed, text: p.text, follow: p.follow, opts: p.b.opts }))])), tanks: rows }, null, 1));
    if (has('write')) {
      const dir = path.join(__dirname, '..', 'media', 'replays', 'bots');
      fs.mkdirSync(dir, { recursive: true });
      let n = 0;
      for (const [cat, list2] of Object.entries(chosen)) list2.slice(0, 3).forEach((p, i) => {
        const o = p.b.opts, rep = SS.replay.simReplay({ seed: o.seed, teamSize: 5, composition: o.composition, teams: o.teamDifficulty, map: o.mapId || 'holloway', tier: o.tier, tierMix: o.tierMix, v: SS.VERSION.sim });
        rep.meta = { title: `${cat} ${i + 1}: ${p.text}`.slice(0, 300), follow: p.follow };
        const bad = SS.replay.problem ? SS.replay.problem(rep) : null;
        if (bad) { console.log(`  ${cat} ${i + 1}: not saved (${bad})`); return; }
        const slug = `${cat}-${i + 1}-${(p.follow || L(o.teamDifficulty[p.b.winner >= 0 ? p.b.winner : 0])).toLowerCase()}-seed${o.seed}`;
        fs.writeFileSync(path.join(dir, slug + '.json'), JSON.stringify(rep));
        n++;
      });
      console.log(`\nSaved ${n} replay files in media/replays/bots/.`);
    }
    process.exit(0);
  });
}
