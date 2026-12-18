// The Daily Challenge (22 Nov 2026): one battle a day, the same for everyone who
// plays it that day, with a score to beat for a bronze, silver or gold medal.
//
// Everything comes from the viewer's local date (YYYY-MM-DD): the seed, the mode (mostly
// 5v5, sometimes 3v3 or a six-tank free-for-all), the map, the tank (any of the 16; the
// challenge lends it), the enemy level (Normal, Hard or Insane), the weather and time of
// day, and on two days a week a rules twist (Mayhem on Saturdays, low gravity on
// Wednesdays). The battle itself is an ordinary battle with those options: nothing in
// the battle code knows it's a daily.
//
// The score: 1,000 points for each enemy tank's worth of damage (damage dealt divided by
// the enemies' average hit points, so tier II and 3v3 days score like the rest), 300 a
// kill, 800 for a win (first place in a free-for-all) and 400 for surviving. The medal
// targets come from bots: tools/daily_targets.js plays a bot in your seat on 480 dates and
// takes percentiles of its scores (bronze the median, silver the 75th, gold the 92nd).
//
// Plays are unlimited and the best of the day counts. ui.store.daily keeps each day's
// best and the streak: consecutive days with at least bronze.
//
// The top half (challengeFor, optionsFor, score, medalFor, record, streak) has no
// browser code, so the tests run it in Node; the screens are at the bottom.
(function () {
  'use strict';
  const SS = globalThis.SS;

  // ---- The score ------------------------------------------------------------------
  const POINTS = { tank: 1000, kill: 300, win: 800, survive: 400 };
  // From tools/daily_targets.js (480 dates, 1 Jan 2026 to 25 Apr 2027, measured 22 Nov 2026 on
  // battle code 7d27d948): bronze at the bots' median score (1,037), silver at the 75th
  // percentile (1,933), gold at the 92nd (3,056), rounded to 50.
  const TARGETS = { bronze: 1050, silver: 1950, gold: 3050 };
  const MEDALS = ['bronze', 'silver', 'gold'];
  const MEDAL_LABEL = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };
  const MEDAL_RANK = { bronze: 1, silver: 2, gold: 3 };

  // ---- Dates ------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  // The viewer's local date.
  const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // A date string as a UTC day number (so adding days never meets a clock change).
  function dayNumber(s) {
    const m = DATE_RE.exec(String(s));
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null; // 2026-02-30
    return Math.round(t / 86400000);
  }
  function fromDayNumber(n) {
    const d = new Date(n * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const addDays = (s, k) => fromDayNumber(dayNumber(s) + k);
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekday = (s) => (dayNumber(s) + 4) % 7;   // day 0 (1 Jan 1970) was a Thursday
  const niceDate = (s) => { const m = DATE_RE.exec(s); return m ? `${WEEKDAYS[weekday(s)]} ${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : s; };

  // FNV-1a of the date: the day's own random numbers.
  function hashOf(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // ---- Today's challenge ----------------------------------------------------------------
  const MODES = [['team5', 60], ['team3', 20], ['ffa6', 20]];   // mostly 5v5
  const LEVELS = ['normal', 'hard', 'insane'];
  // Your team's level for each enemy level: the garage's Normal, Challenging and Tough presets.
  const ALLY = { normal: 'normal', hard: 'normal', insane: 'hard' };
  // Rules twists by weekday (0 Sunday … 6 Saturday).
  const TWISTS = { 3: 'lowgrav', 6: 'mayhem' };
  const MODE_LABEL = { team5: '5 vs 5', team3: '3 vs 3', ffa6: 'Free-for-all (6 tanks)' };

  function weighted(list, rnd) {
    let r = rnd() * list.reduce((a, x) => a + x[1], 0);
    for (const [k, w] of list) { r -= w; if (r < 0) return k; }
    return list[0][0];
  }

  // Everything about one date's challenge. The same date always gives the same one.
  function challengeFor(date) {
    if (dayNumber(date) === null) throw new Error(`Not a date: ${date}`);
    const D = SS.data, S = SS.sim;
    const h = hashOf('sidescrape daily ' + date);
    const rnd = SS.util.makeRng(h);
    const seed = 1 + Math.floor(rnd() * 999999998);
    const mode = weighted(MODES, rnd);
    const ffa = mode === 'ffa6';
    const map = ffa ? 'quarry' : D.TEAM_MAPS[Math.floor(rnd() * D.TEAM_MAPS.length)];
    const tank = D.TANKS[Math.floor(rnd() * D.TANKS.length)].id;
    const enemy = LEVELS[Math.floor(rnd() * LEVELS.length)];
    const weather = S.settleWeather('random', rnd);
    const timeOfDay = S.settleTime('random', rnd);
    const rules = TWISTS[weekday(date)] || 'standard';
    return {
      date, seed, mode, ffa, teamSize: ffa ? 0 : +mode.slice(4), ffaSize: ffa ? 6 : 0,
      map, tank, enemy, ally: ffa ? null : ALLY[enemy], weather, timeOfDay, rules,
    };
  }

  // The battle's options, built the way the garage builds them (ui.js battleOptions):
  // you are tank 0, Random is already settled, and Holloway Crossing isn't written in.
  function optionsFor(ch, habits = []) {
    const o = { playerTankId: ch.tank, seed: ch.seed, difficulty: ch.enemy, allyDifficulty: ALLY[ch.enemy], composition: 'balanced' };
    if (ch.rules !== 'standard') o.rules = ch.rules;
    if (o.rules === 'lowgrav') o.jumpTime = SS.sim.DEFAULT_JUMP_TIME;
    if (ch.ffa) {
      o.mode = 'ffa';
      o.ffaSize = ch.ffaSize;
      o.teamDifficulty = ['normal'].concat(new Array(ch.ffaSize - 1).fill(ch.enemy));
    } else {
      o.mode = 'team';
      o.teamSize = ch.teamSize;
      if (ch.map !== 'holloway') o.mapId = ch.map;
    }
    o.weather = ch.weather;
    o.timeOfDay = ch.timeOfDay;
    o.habits = habits;
    return o;
  }

  // ---- Scoring ------------------------------------------------------------------------------
  // The player's score in a finished battle, item by item.
  function score(game, me = game.player) {
    const r = game.result, st = me.stats;
    const enemies = game.tanks.filter((t) => t !== me && (game.mode === 'ffa' || t.team !== me.team));
    const avgHp = enemies.length ? enemies.reduce((a, t) => a + t.def.hp, 0) / enemies.length : me.def.hp;
    const worth = st.dmg / avgHp;
    const won = !!r && (game.mode === 'ffa' ? !!r.ranking && r.ranking[0] === me : r.winner === me.team);
    const items = [
      { key: 'dmg', label: 'Damage', detail: `${st.dmg.toLocaleString()} dealt: ${worth.toFixed(2)} enemy tanks' worth`, value: Math.round(worth * POINTS.tank) },
      { key: 'kills', label: st.kills === 1 ? '1 kill' : `${st.kills} kills`, detail: `${POINTS.kill} each`, value: st.kills * POINTS.kill },
      { key: 'win', label: game.mode === 'ffa' ? 'First place' : 'Victory', detail: won ? '' : 'not this time', value: won ? POINTS.win : 0 },
      { key: 'survive', label: 'Survived', detail: me.alive ? '' : 'destroyed', value: me.alive ? POINTS.survive : 0 },
    ];
    return { total: items.reduce((a, x) => a + x.value, 0), items, dmg: st.dmg, kills: st.kills, worth, won, survived: me.alive, avgHp };
  }

  function medalFor(total, targets = TARGETS) {
    let m = null;
    for (const k of MEDALS) if (total >= targets[k]) m = k;
    return m;
  }

  // Left while your tank was still in the battle: a bot played the rest, so the run
  // doesn't count. Leaving after you're destroyed is fine (only your team plays on).
  function leftEarly(game, replay) {
    if (!game.playerBot) return false;
    const me = game.player;
    const o = replay && (replay.orders || []).find((x) => x[1] === 'takeover');
    if (o) return me.deathTime === null || o[0] < Math.round((me.deathTime + SS.sim.COUNTDOWN) / SS.sim.DT);
    return !!(SS.BotController && me.controller instanceof SS.BotController);
  }

  // ---- Bests and the streak (ui.store.daily) ---------------------------------------------
  //   { days: { 'YYYY-MM-DD': { best, medal, plays } }, streak: { count, through }, longest }
  const KEEP_DAYS = 400;   // days kept (about 20 KB), and always the whole of the current streak
  function storeOf(store) {
    const d = store.daily && typeof store.daily === 'object' ? store.daily : (store.daily = {});
    if (!d.days || typeof d.days !== 'object') d.days = {};
    return d;
  }

  const hasMedal = (days, s) => !!(days[s] && MEDAL_RANK[days[s].medal]);
  // Consecutive days with at least bronze, up to today. While today has no medal yet the
  // streak still counts up to yesterday (there's time to keep it going).
  function streak(days, date) {
    const done = hasMedal(days, date);
    let d = done ? date : addDays(date, -1), count = 0;
    while (hasMedal(days, d)) { count++; d = addDays(d, -1); }
    return { count, today: done, through: count ? (done ? date : addDays(date, -1)) : null };
  }

  function longest(days) {
    let best = 0, run = 0, prev = null;
    for (const s of Object.keys(days).filter((k) => dayNumber(k) !== null && hasMedal(days, k)).sort()) {
      const n = dayNumber(s);
      run = prev !== null && n === prev + 1 ? run + 1 : 1;
      prev = n;
      best = Math.max(best, run);
    }
    return best;
  }

  // One finished daily battle: keeps the best of the day and the streak.
  function record(store, date, total) {
    const d = storeOf(store);
    const day = d.days[date] || (d.days[date] = { best: 0, medal: null, plays: 0 });
    const first = day.plays === 0;
    const before = day.best;
    day.plays++;
    const newBest = first || total > before;
    if (newBest) { day.best = total; day.medal = medalFor(total); }
    const s = streak(d.days, date);
    d.streak = { count: s.count, through: s.through };
    d.longest = Math.max(d.longest || 0, longest(d.days));
    // Keep the last KEEP_DAYS days played, and never a day of the current streak less.
    const keys = Object.keys(d.days).sort(), keep = Math.max(KEEP_DAYS, s.count + 1);
    for (const k of keys.slice(0, Math.max(0, keys.length - keep))) delete d.days[k];
    return { first, newBest, before, best: day.best, medal: day.medal, plays: day.plays, streak: s, longest: d.longest };
  }

  // ---- Words ------------------------------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (n) => Math.round(n).toLocaleString();
  const L = (lv) => (SS.DIFFICULTY && SS.DIFFICULTY[lv] ? SS.DIFFICULTY[lv].label : lv);

  // What the day's battle is, line by line, for the Daily screen.
  // `lent`: you don't own the tank, so the challenge lends it.
  function describe(ch, lent = false) {
    const D = SS.data, S = SS.sim, t = D.tankById[ch.tank];
    const rows = [
      ['Mode', MODE_LABEL[ch.mode]],
      ['Map', D.MAPS[ch.map].name],
      ['Your tank', `${t.name} · ${D.CLASS_LABEL[t.cls]} · ${D.TIER_LABEL[t.tier]}${t.tier === 2 ? ': all tier II, six minutes' : ''}${lent ? ' (lent for today)' : ''}`],
      ['Enemy', `${L(ch.enemy)} bots${ch.ffa ? '' : `, with ${L(ch.ally)} teammates`}`],
      ['Weather', `${S.WEATHER_LABEL[ch.weather]}, ${S.TIME_LABEL[ch.timeOfDay].toLowerCase()}`],
    ];
    if (ch.rules !== 'standard') rows.push(['Rules', `${S.RULE_LABEL[ch.rules]}: ${WEEKDAYS[weekday(ch.date)]}'s twist`]);
    return rows;
  }

  const medalDot = (m, title) => `<i class="dy-dot ${m ? 'dy-' + m : ''}" title="${esc(title)}"></i>`;

  // The Daily screen's body.
  function cardHtml(ch, store, now = ch.date, lent = false) {
    const d = storeOf(store), day = d.days[ch.date], s = streak(d.days, now);
    const rows = describe(ch, lent).map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
    const target = (k) => `<div class="dy-t dy-${k}${day && MEDAL_RANK[day.medal] >= MEDAL_RANK[k] ? ' got' : ''}"><b>${num(TARGETS[k])}</b><span>${MEDAL_LABEL[k]}</span></div>`;
    const best = day && day.plays
      ? `Your best today: <b>${num(day.best)}</b> (${day.medal ? MEDAL_LABEL[day.medal] + ' medal' : 'no medal yet'}) from ${day.plays === 1 ? '1 battle' : day.plays + ' battles'}.`
      : 'Not played yet today.';
    const next = day && day.medal ? (day.medal === 'gold' ? 'Gold: the best there is. Play again for a higher score if you like.' : `${num(TARGETS[MEDALS[MEDAL_RANK[day.medal]]])} for ${MEDAL_LABEL[MEDALS[MEDAL_RANK[day.medal]]]}.`) : `${num(TARGETS.bronze)} for Bronze.`;
    const sline = s.count
      ? (s.today ? `Streak: <b>${s.count} ${s.count === 1 ? 'day' : 'days'}</b>, today included.` : `Streak: <b>${s.count} ${s.count === 1 ? 'day' : 'days'}</b>. Get Bronze today to make it ${s.count + 1}.`)
      : 'No streak yet. Get Bronze today to start one.';
    const week = [];
    for (let k = 6; k >= 0; k--) {
      const ds = addDays(now, -k), x = d.days[ds];
      week.push(`<span>${medalDot(x && x.medal, x ? `${niceDate(ds)}: ${num(x.best)}${x.medal ? ', ' + MEDAL_LABEL[x.medal] : ''}` : `${niceDate(ds)}: not played`)}<small>${WEEKDAYS[weekday(ds)].slice(0, 2)}</small></span>`);
    }
    return `<div class="dy-top"><canvas id="dy-tank" width="240" height="120"></canvas><div class="dy-rows">${rows}</div></div>
      <div class="dy-targets">${MEDALS.map(target).join('')}</div>
      <p class="dy-best">${best} ${esc(next)}</p>
      <div class="dy-streak"><div>${sline}${d.longest > s.count ? ` Longest: ${d.longest}.` : ''}</div><div class="dy-week">${week.join('')}</div></div>
      <p class="dy-how">Score: ${num(POINTS.tank)} points for each enemy tank's worth of damage (your damage divided by the enemies' average hit points), ${POINTS.kill} a kill, ${POINTS.win} for a win${ch.ffa ? ' (first place)' : ''} and ${POINTS.survive} for surviving. Play as often as you like: your best score of the day counts. The challenge lends you the tank, so you don't need to own it.</p>`;
  }

  // The results screen's Daily block.
  function resultHtml(ch, sc, rec, counted) {
    const items = sc.items.map((x) => `<div><span>${esc(x.label)}${x.detail ? ` <i>${esc(x.detail)}</i>` : ''}</span><b>${num(x.value)}</b></div>`).join('');
    const medal = medalFor(sc.total);
    let line;
    if (!counted) line = 'You left while your tank was still in the battle, so this run doesn\'t count.';
    else if (rec.first) line = `${medal ? MEDAL_LABEL[medal] + ' medal!' : 'No medal this time.'} Your first score today.`;
    else if (rec.newBest) line = `${medal ? MEDAL_LABEL[medal] + ' medal!' : 'No medal this time.'} New best today (was ${num(rec.before)}).`;
    else line = `${medal ? MEDAL_LABEL[medal] + ' medal.' : 'No medal this time.'} Your best today is still ${num(rec.best)}.`;
    const s = counted && rec.streak.count ? ` Streak: ${rec.streak.count} ${rec.streak.count === 1 ? 'day' : 'days'}.` : '';
    return `<div class="dy-res-head"><span>Daily Challenge · ${esc(niceDate(ch.date))}</span><b class="${medal ? 'dy-' + medal + '-text' : ''}">${num(sc.total)}</b></div>
      <div class="dy-res-items">${items}</div>
      <p>${esc(line)}${esc(s)} Targets: ${MEDALS.map((k) => `${MEDAL_LABEL[k]} ${num(TARGETS[k])}`).join(', ')}.</p>`;
  }

  // ---- Screens (browser only) ----------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  function show(ui) {
    const ch = challengeFor(today());
    ui.dailyShown = ch.date;
    $('dy-date').textContent = niceDate(ch.date);
    const def = SS.data.tankById[ch.tank];
    $('dy-body').innerHTML = cardHtml(ch, ui.store, ch.date, !!(ui.owns && !ui.owns(def)));
    const cv = $('dy-tank');
    if (cv && ui.drawCardTank) ui.drawCardTank(cv, def);
    $('dy-play').onclick = () => play(ui);
    $('dy-back').onclick = () => ui.showGarage();
    ui.show('daily');
  }

  function play(ui) {
    const date = today();
    // Past midnight since the screen opened: show the new day's challenge first.
    if (ui.dailyShown && ui.dailyShown !== date && $('daily') && !$('daily').classList.contains('hidden')) { show(ui); return; }
    const ch = challengeFor(date);
    const opts = optionsFor(ch, ui.habitsFor ? ui.habitsFor(ch.map) : []);
    ui.dailyRun = { date: ch.date, seed: ch.seed, tank: ch.tank };
    if (SS.audio && SS.audio.unlock) SS.audio.unlock();
    ui.hooks.startBattle(ch.tank, opts);
  }

  // Called by ui.showResults for every battle: fills in the Daily block after a daily
  // battle (and records it), and hides it after any other.
  function results(game, ui, view, replay) {
    const run = ui.dailyRun;
    const mine = !view && run && game.player && game.seed === run.seed && game.player.def.id === run.tank;
    ui.dailyRun = null;
    const box = $('res-daily'), again = $('btn-daily-again');
    if (!mine) {
      if (box) box.classList.add('hidden');
      if (again) again.classList.add('hidden');
      return null;
    }
    const ch = challengeFor(run.date);
    const sc = score(game);
    const counted = !leftEarly(game, replay);
    const rec = counted ? record(ui.store, run.date, sc.total) : null;
    if (counted && SS.saveSettings) SS.saveSettings(ui);
    box.innerHTML = resultHtml(ch, sc, rec, counted);
    box.classList.remove('hidden');
    $('btn-again').classList.add('hidden');
    again.classList.remove('hidden');
    again.onclick = () => play(ui);
    return { score: sc, record: rec, counted };
  }

  SS.daily = {
    POINTS, TARGETS, MEDALS, MEDAL_LABEL, TWISTS, MODES, LEVELS, ALLY, KEEP_DAYS,
    today, dayNumber, addDays, weekday, niceDate,
    challengeFor, optionsFor, score, medalFor, leftEarly, record, streak, longest, describe, cardHtml, resultHtml,
    show, play, results,
  };
})();
