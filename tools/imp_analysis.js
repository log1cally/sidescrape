// Battle analysis for the Impossible training: what wins and what loses.
// Loaded into the trainer's worker threads (tools/imp_pool.js, statsModule) or run
// directly:  node tools/imp_analysis.js [level] [opponent] [cases] [workers] [--flat values.json]
// Per side ("me" = the level under test, "them" = the opponent) it counts, by class:
//   damage dealt and taken, shots, hits, penetrations, bounces;
//   damage dealt while the shooter was hidden from the victim's team ("unseen damage");
//   hits taken while reloading (exposed with an empty gun);
//   deaths: when, and how many enemies could shoot the victim at that moment;
//   time spent spotted, and spotted while reloading;
//   damage concentration (how many shooters shared each kill) and first blood.
'use strict';
const path = require('path');

exports.events = true;

exports.start = function (g, me) {
  const S = { me, side: [blank(), blank()], firstBlood: -1, firstDmgT: null, spotT: 0 };
  return {
    S,
    step(g) {
      for (const e of g.events) {
        if (e.type === 'hit' && e.res && e.shooter && e.target) {
          const sh = e.shooter, tg = e.target, ss = S.side[sh.team === me ? 0 : 1], ts = S.side[tg.team === me ? 0 : 1];
          const c = sh.def.cls, tc = tg.def.cls;
          ss.hits[c]++;
          if (e.res.outcome === 'pen') ss.pens[c]++; else ss.bounces[c]++;
          const dmg = e.res.damage || 0;
          ss.dmg[c] += dmg; ts.taken[tc] += dmg;
          if (sh.spottedUntil[tg.team] < g.time) ss.unseenDmg[c] += dmg;
          if (tg.reloadLeft > 1) ts.hitReloading[tc] += dmg;
          if (S.firstDmgT === null && dmg > 0) S.firstDmgT = g.time;
        } else if (e.type === 'fire' && e.tank) {
          S.side[e.tank.team === me ? 0 : 1].shots[e.tank.def.cls]++;
        } else if (e.type === 'kill' && e.victim) {
          const v = e.victim, vs = S.side[v.team === me ? 0 : 1];
          if (S.firstBlood < 0 && e.killer) S.firstBlood = e.killer.team === me ? 0 : 1;
          let exposed = 0;
          for (const k of g.tanks) if (k.alive && k.team !== v.team && Math.hypot(k.x - v.x, k.y - v.y) < 760 && !g.map.segBlocked(k.x, k.y, v.x, v.y)) exposed++;
          let allies = 0;
          for (const k of g.tanks) if (k.alive && k.team === v.team && Math.hypot(k.x - v.x, k.y - v.y) < 400) allies++;
          vs.deaths.push({ t: Math.round(g.time), cls: v.def.cls, exposed, allies, shooters: [...v.dmgLog.values()].filter((d) => g.time - d.t < 20).length });
        }
      }
      g.events.length = 0;
      // Spotted time, sampled 5 times a second.
      if (g.tick % 12 === 0) {
        for (const t of g.tanks) {
          if (!t.alive) continue;
          const s = S.side[t.team === me ? 0 : 1], foe = 1 - t.team;
          if (t.spottedUntil[foe] >= g.time) { s.spottedT[t.def.cls] += 0.2; if (t.reloadLeft > 1) s.spottedReloadT[t.def.cls] += 0.2; }
          s.aliveT[t.def.cls] += 0.2;
        }
      }
    },
  };
};

function blank() {
  const z = () => ({ light: 0, medium: 0, heavy: 0, td: 0 });
  return { dmg: z(), taken: z(), shots: z(), hits: z(), pens: z(), bounces: z(), unseenDmg: z(), hitReloading: z(), spottedT: z(), spottedReloadT: z(), aliveT: z(), deaths: [] };
}

exports.stats = function (g, me, col) {
  const S = col.S;
  return { side: S.side, firstBlood: S.firstBlood, firstDmgT: S.firstDmgT };
};

// ---- Summaries ------------------------------------------------------------------
function summarise(jobs, res) {
  const C = ['light', 'medium', 'heavy', 'td'];
  const agg = (pick) => {
    const out = [{}, {}];
    for (let s = 0; s < 2; s++) for (const k of ['dmg', 'taken', 'shots', 'hits', 'pens', 'bounces', 'unseenDmg', 'hitReloading', 'spottedT', 'spottedReloadT', 'aliveT']) {
      out[s][k] = {};
      for (const c of C) out[s][k][c] = 0;
    }
    const deaths = [[], []];
    let n = 0, fb = [0, 0];
    res.forEach((r, i) => {
      if (!pick(jobs[i], r)) return;
      n++;
      const st = r.stats;
      if (st.firstBlood >= 0) fb[st.firstBlood]++;
      for (let s = 0; s < 2; s++) {
        for (const k of Object.keys(out[s])) for (const c of C) out[s][k][c] += st.side[s][k][c];
        deaths[s].push(...st.side[s].deaths);
      }
    });
    return { n, out, deaths, fb };
  };
  const lines = [];
  const show = (label, a) => {
    if (!a.n) return;
    lines.push(`${label}: ${a.n} battles, first blood me ${a.fb[0]} / them ${a.fb[1]}`);
    for (let s = 0; s < 2; s++) {
      const o = a.out[s], who = s === 0 ? 'me  ' : 'them';
      const per = (k, c) => (o[k][c] / a.n).toFixed(0);
      lines.push(`  ${who} ` + C.map((c) => `${c}: dmg ${per('dmg', c)} taken ${per('taken', c)} shots ${(o.shots[c] / a.n).toFixed(1)} hit ${o.shots[c] ? ((o.hits[c] / o.shots[c]) * 100).toFixed(0) : '-'}% pen ${o.hits[c] ? ((o.pens[c] / o.hits[c]) * 100).toFixed(0) : '-'}% unseen ${o.dmg[c] ? ((o.unseenDmg[c] / o.dmg[c]) * 100).toFixed(0) : '-'}% spotted ${o.aliveT[c] ? ((o.spottedT[c] / o.aliveT[c]) * 100).toFixed(0) : '-'}% hitWhileReloading ${o.taken[c] ? ((o.hitReloading[c] / o.taken[c]) * 100).toFixed(0) : '-'}%`).join(' | '));
      const d = a.deaths[s];
      if (d.length) {
        const avg = (f) => (d.reduce((x, y) => x + f(y), 0) / d.length).toFixed(2);
        const multi = d.filter((x) => x.exposed >= 2).length;
        const alone = d.filter((x) => x.allies === 0).length;
        lines.push(`       deaths ${(d.length / a.n).toFixed(2)}/battle, median ${d.map((x) => x.t).sort((x, y) => x - y)[d.length >> 1]} s, enemies with a shot at death ${avg((x) => x.exposed)} (2+: ${((multi / d.length) * 100).toFixed(0)}%), alone (no ally in 400 px) ${((alone / d.length) * 100).toFixed(0)}%, shooters per kill ${avg((x) => x.shooters)}`);
      }
    }
  };
  show('ALL', agg(() => true));
  show('WINS', agg((j, r) => r.w === 1));
  show('LOSSES', agg((j, r) => r.w === 0));
  return lines.join('\n');
}
exports.summarise = summarise;

if (require.main === module) {
  const P = require('./imp_pool.js');
  const argv = process.argv.slice(2), fi = argv.indexOf('--flat');
  // Values relative to the Insane copy (as the trainer writes them); default: the final ones.
  const FINAL = path.join(__dirname, 'impossible_final.json');
  const ff = fi >= 0 ? argv.splice(fi, 2)[1] : require('fs').existsSync(FINAL) ? FINAL : null;
  const flat = ff ? JSON.parse(require('fs').readFileSync(ff, 'utf8')) : {};
  const [level = 'impossible', opp = 'insane', cases = '100', workers = '12'] = argv;
  (async () => {
    const pool = new P.Pool(+workers, path.join(__dirname, 'imp_analysis.js'));
    const jobs = P.suite(+cases, 610000, { opps: opp }, level);
    const res = await pool.run(jobs, { flat });
    pool.close();
    const o = P.objective(jobs, res);
    console.log(`${level} vs ${opp}: score ${(o.by[opp].mean * 100).toFixed(1)} ± ${(o.by[opp].se * 100).toFixed(1)} (W${o.by[opp].w} D${o.by[opp].d} L${o.by[opp].l})`);
    console.log(summarise(jobs, res));
  })();
}
