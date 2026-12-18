// Bot battles in every weather: how long they last, how often they're drawn,
// how much of the damage hurricanes do, and whether both sides still win as often.
//   node tools/weather_report.js [battles per weather, default 60] [mode: team5 | team3 | ffa6] [--blind]
// Team battles are Normal against Normal on the three team maps in turn (seeds
// 50000+). --blind turns off the bots' hurricane avoidance (the tests' baseline).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
for (const f of ['util', 'geom', 'data', 'armour', 'map', 'sim', 'squad', 'bot', 'tactics', 'version', 'replay']) {
  vm.runInThisContext(fs.readFileSync(path.join(SRC, f + '.js'), 'utf8'), { filename: f + '.js' });
}
const SS = globalThis.SS;
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const N = parseInt(args[0], 10) || 60;
const mode = args[1] || 'team5';
const blind = process.argv.includes('--blind');
const maps = SS.data.TEAM_MAPS;

function run(weather) {
  const out = { lens: [], draws: 0, side: [0, 0], dmg: 0, storm: 0, deaths: 0, stormKills: 0, captures: 0 };
  for (let i = 0; i < N; i++) {
    const o = { seed: 50000 + i, recordEvents: false };
    if (mode.startsWith('ffa')) { o.mode = 'ffa'; o.ffaSize = parseInt(mode.slice(3), 10) || 6; }
    else { o.mode = 'team'; o.teamSize = parseInt(mode.slice(4), 10) || 5; o.teamDifficulty = ['normal', 'normal']; o.mapId = maps[i % maps.length]; }
    if (weather) o.weather = weather;
    const g = new SS.Game(o);
    g.stormBlind = blind;
    g.runToEnd();
    const r = g.result;
    out.lens.push(r.time);
    if (r.winner === -1) out.draws++;
    else if (g.mode === 'team') out.side[r.winner]++;
    if (r.reason === 'captured') out.captures++;
    for (const t of g.tanks) {
      out.dmg += t.stats.dmgTaken;
      out.storm += t.stats.stormDmg || 0;
      if (!t.alive) out.deaths++;
      if (t.cause === 'storm') out.stormKills++;
    }
  }
  out.lens.sort((a, b) => a - b);
  return out;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
console.log(`${N} bot battles per weather, ${mode}${mode.startsWith('team') ? ', Normal vs Normal, maps in turn' : ', Normal'}${blind ? ', hurricane avoidance OFF' : ''}`);
console.log('weather       median  draws  captures  side A wins   hurricane dmg   hurricane kills (of deaths)');
for (const w of [null, 'clear', 'rain', 'fog', 'storm', 'severe']) {
  const t0 = Date.now(), r = run(w);
  const dec = r.side[0] + r.side[1];
  const sideA = mode.startsWith('ffa') ? '   -' : `${r.side[0]}/${dec} (${Math.round((100 * r.side[0]) / Math.max(1, dec))}%)`;
  console.log(`${(w || 'none').padEnd(12)}  ${clock(r.lens[Math.floor(r.lens.length / 2)]).padStart(5)}  ${String(r.draws).padStart(5)}  ${String(r.captures).padStart(8)}  ${sideA.padEnd(12)}  ${((100 * r.storm) / Math.max(1, r.dmg)).toFixed(1).padStart(5)}%          ${r.stormKills} (of ${r.deaths})   [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
}
