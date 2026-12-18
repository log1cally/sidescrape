// Harvest Night's screens: the garage options (team size 1 to 7, the boss),
// the night's results, the team list, the three new orders in the orders panel,
// and bot nights in the replay list. Wraps SS.UI methods so the other modes'
// screens are untouched.
(function () {
  'use strict';
  const SS = globalThis.SS;
  if (!SS.UI) return;
  const D = SS.yieldData;
  const P = SS.UI.prototype;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const isHarvest = (g) => g && g.mode === 'harvest';
  const L = (v) => (SS.DIFFICULTY[v] || { label: v }).label;

  const wrap = (name, f) => { const orig = P[name]; P[name] = function (...a) { return f.call(this, orig, ...a); }; };

  // ---- Garage ---------------------------------------------------------------------

  wrap('buildGarage', function (orig) {
    orig.call(this);
    if (this.harvestBound) return;
    this.harvestBound = true;
    const s = this.settings;
    if (!s.harvestSize) s.harvestSize = 5;
    if (!s.boss) s.boss = 'reaper';
    $('opt-hsize').value = String(s.harvestSize);
    $('opt-boss').value = s.boss;
    $('opt-hsize').addEventListener('change', (e) => { this.settings.harvestSize = +e.target.value; this.saveSettings(); this.refreshGarage(); });
    $('opt-boss').addEventListener('change', (e) => { this.settings.boss = e.target.value; this.saveSettings(); });
    this.refreshGarage();
  });

  P.saveSettings = function () {
    try { localStorage.setItem('sidescrape.v1', JSON.stringify(this.store)); } catch (e) { /* ignore */ }
  };

  wrap('refreshGarage', function (orig) {
    orig.call(this);
    const harvest = this.settings.mode === 'harvest';
    for (const id of ['opt-hsize-wrap', 'opt-boss-wrap']) { const el = $(id); if (el) el.classList.toggle('hidden', !harvest); }
    if (harvest) $('opt-comp-wrap').classList.add('hidden');
  });

  wrap('refreshDifficulty', function (orig) {
    orig.call(this);
    if (this.settings.mode !== 'harvest') return;
    const r = SS.squad.resolveDifficulty(this.settings), n = this.settings.harvestSize || 5;
    const team = n > 1 ? `Your ${n - 1} teammate${n > 2 ? 's' : ''}: ${L(r.ally)} bots. ` : 'Just you. ';
    $('diff-hint').innerHTML = esc(`Harvest Night: ${team}The Yield: ${L(r.enemy)} (wave budgets, elites, wind-up times and boss HP).`);
  });

  // ---- In battle ------------------------------------------------------------------

  wrap('battleSummary', function (orig, game) {
    if (!isHarvest(game)) return orig.call(this, game);
    const h = game.harvest;
    const boss = D.BOSSES[h.bossId].name;
    return `<b>Harvest Night</b>, team of ${game.teamSize}, ${h.totalCrates} crates in ${h.silos.length} silos<br>` +
      `Your team: <b>${esc(L(game.difficulty[0]))}</b> bots · the Yield: <b>${esc(L(game.difficulty[1]))}</b> · final boss: ${esc(boss)}<br>` +
      `Wave ${h.wave.n} of ${D.WAVES.length} · ${h.cratesLeft()} crates left`;
  });

  wrap('refreshRoster', function (orig, game, renderer) {
    if (!isHarvest(game)) return orig.call(this, game, renderer);
    const el = $('roster');
    if (el.classList.contains('hidden')) return;
    el.classList.add('harvest');
    el.classList.toggle('watch', !!renderer.watch);
    el.classList.toggle('touch', !renderer.watch && renderer.touch);
    const me = game.player, h = game.harvest;
    const team = game.tanks.filter((t) => t.team === 0).sort((a, b) => (b === me) - (a === me) || a.slot - b.slot);
    const sq = game.squads[0];
    const row = (t) => {
      const cls = { light: 'L', medium: 'M', heavy: 'H', td: 'TD' }[t.def.cls];
      const tag = sq && !t.isPlayer ? sq.tagFor(t) : '';
      const bar = !t.alive ? `<span class="ro-state">${t.respawnsLeft > 0 ? 'back next wave' : 'destroyed'}</span>`
        : `<span class="ro-hp" title="${t.hp} / ${t.def.hp}"><i style="width:${Math.round((t.hp / t.def.hp) * 100)}%"></i></span>`;
      return `<div class="ro-row ${t.alive ? '' : 'dead'} ${t === me ? 'me' : ''} ${renderer.watch ? 'pick' : ''}" data-id="${t.id}"><span class="ro-cls cls-${t.def.cls}">${cls}</span>` +
        `<span class="ro-name">${esc(t === me ? 'You' : t.name)}<small>${esc(tag || t.def.name)}</small></span>${bar}</div>`;
    };
    const alive = team.filter((t) => t.alive).length;
    const yieldLeft = h.live.length;
    const html = `<div class="ro-head ally"><span>Your team (${game.teamSize})</span><span>${alive}/${team.length}</span></div>${team.map(row).join('')}` +
      `<div class="ro-head enemy"><span>The Yield</span><span>${yieldLeft} out</span></div>` +
      `<div class="ro-row"><span class="ro-cls">⚑</span><span class="ro-name">Crates<small>${h.cratesLeft()} of ${h.totalCrates} left</small></span><span></span></div>`;
    const open = !el.classList.contains('closed');
    const toggle = `Teams ${open ? '▾' : '▸'} ${alive} tanks · ${h.cratesLeft()} crates`;
    if ($('roster-toggle').textContent !== toggle) $('roster-toggle').textContent = toggle;
    if (html !== this.rosterRows) { this.rosterRows = html; $('roster-body').innerHTML = html; }
  });

  wrap('showRoster', function (orig, on, touch) {
    orig.call(this, on, touch);
    if (!on) $('roster').classList.remove('harvest');
  });

  // The three new team orders, as a row in the orders panel (and keys 6, 7, 8).
  wrap('refreshOrders', function (orig) {
    orig.call(this);
    const g = this.game;
    let row = $('op-harvest');
    if (!isHarvest(g) || $('orders-panel').classList.contains('hidden')) { if (row) row.classList.add('hidden'); return; }
    if (!row) {
      row = document.createElement('div');
      row.id = 'op-harvest';
      row.className = 'op-row op-team';
      const team = document.querySelector('#orders-panel .op-team');
      team.parentNode.insertBefore(row, team.nextSibling);
      // Clicks handled once here; the row is rewritten only when it changes (as in refreshOrders).
      row.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-hop]'), hg = this.game;
        if (!b || !hg) return;
        hg.command(b.dataset.hop);
        this.refreshOrders();
      });
    }
    row.classList.remove('hidden');
    const sq = g.squads[0];
    const btn = (op, key, label) => `<button class="seg-btn${sq.order === key ? ' on' : ''}" data-hop="${op}">${esc(label)}</button>`;
    const html = `<span class="op-name">The base</span><span class="seg">${btn('guardGenerators', 'generators', 'Guard generators (6)')}${btn('holdSilos', 'silos', 'Hold silos (7)')}${btn('huntCarriers', 'carriers', 'Hunt carriers (8)')}</span>`;
    if (row.dataset.html !== html) { row.dataset.html = html; row.innerHTML = html; }
  });

  // ---- Results ------------------------------------------------------------------------

  // Credits for a night, from its summary (also used for saved results).
  function earnings(g, t) {
    const s = t.stats, r = g.result, E = SS.sim.EARN, sum = (r && r.harvest) || { saved: 0, waves: 0 };
    const won = r && r.winner === t.team;
    const items = [
      ['Taking part', E.base], ['Damage dealt', s.dmg * 0.3], ['Damage blocked by armour', s.blocked * E.blocked], ['Kills', s.kills * 15],
      ['Enemies spotted', s.spots * 5], ['Crates saved', sum.saved * 60], ['Waves cleared', sum.waves * 80], ['Survived', t.alive ? E.survive : 0],
    ].map(([label, v]) => ({ label, value: Math.round(v) })).filter((x) => x.value > 0);
    const sub = items.reduce((a, x) => a + x.value, 0);
    const bonus = won ? Math.round(sub * (E.winMult - 1)) : 0;
    if (bonus) items.push({ label: 'Night survived (+50%)', value: bonus });
    return { items, total: sub + bonus };
  }

  function snapshot(game) {
    const r = game.result;
    return {
      mode: 'harvest', teamSize: game.teamSize, tier: game.tier, difficulty: game.difficulty.slice(),
      result: { winner: r.winner, reason: r.reason, time: r.time, harvest: r.harvest },
      player: game.player ? game.player.id : null,
      tanks: game.tanks.filter((t) => t.team === 0).map((t) => ({ id: t.id, name: t.name, team: 0, slot: t.slot, def: t.def.id, alive: t.alive, hp: t.hp, killer: null, killerName: t.killer ? t.killer.def.name : null, stats: { ...t.stats }, respawnsLeft: t.respawnsLeft })),
    };
  }

  function fromSnapshot(s) {
    const g = { ...s, time: s.result.time };
    g.tanks = s.tanks.map((x) => ({ ...x, def: SS.data.tankById[x.def] || SS.data.TANKS[0], stats: { ...x.stats }, killer: x.killerName ? { name: x.killerName, def: { name: x.killerName } } : null }));
    g.player = s.player === null || s.player === undefined ? null : g.tanks.find((t) => t.id === s.player) || null;
    g.result = { ...s.result };
    g.earnings = (t) => earnings(g, t);
    return g;
  }

  wrap('showResults', function (orig, game, replay = null, view = null) {
    if (!isHarvest(game)) return orig.call(this, game, replay, view);
    this.viewing = view;
    $('btn-again').classList.toggle('hidden', !!view);
    $('btn-res-back').classList.toggle('hidden', !view);
    const r = game.result, sum = r.harvest || {}, me = game.player;
    if (!game.earnings || game.harvest) game.earnings = (t) => earnings(game, t);
    const won = r.winner === 0;
    if (me && !view) this.recordBattle(game);
    $('res-title').textContent = won ? 'NIGHT SURVIVED' : r.winner === -1 ? 'DAWN BREAKS' : 'THE HARVEST IS LOST';
    $('res-title').className = 'res-title ' + (won ? 'res-win' : r.winner === -1 ? 'res-draw' : 'res-loss');
    const reason = { night: 'Every wave held and the boss destroyed.', crates: 'The Yield hauled every crate off the map.', destroyed: 'Every tank was destroyed with no respawns left.', time: 'The night ran out of time.' }[r.reason] || '';
    const mins = Math.floor(r.time / 60), secs = Math.round(r.time % 60);
    $('res-reason').textContent = `${reason} Team of ${game.teamSize}: ${L(game.difficulty[0])} teammates against ${L(game.difficulty[1])} Yield. ${mins}:${String(secs).padStart(2, '0')}.`;
    const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
    const bossName = (sum.boss && D.BOSSES[sum.boss] && D.BOSSES[sum.boss].name) || 'the boss';
    const bt = sum.bossTime != null ? `${Math.floor(sum.bossTime / 60)}:${String(Math.round(sum.bossTime % 60)).padStart(2, '0')}` : 'not killed';
    const kills = Object.values(sum.kills || {}).reduce((a, b) => a + b, 0);
    $('res-tiles').innerHTML = [
      tile(`${sum.saved} / ${sum.total}`, 'Crates saved'),
      tile(`${sum.waves} / ${sum.wavesTotal || D.WAVES.length}`, 'Waves cleared'),
      tile(game.teamSize, game.teamSize === 1 ? 'Tank (just you)' : 'Tanks in the team'),
      tile(bt, `Time to kill ${bossName}`),
      tile(sum.blocked || 0, 'Damage blocked by armour (team)'),
      tile(kills, 'Yield destroyed (team)'),
      ...(me ? [tile(me.stats.dmg, 'Your damage'), tile(me.stats.kills, 'Your kills')] : []),
      ...(sum.returned ? [tile(sum.returned, 'Crates returned from the ground')] : []),
    ].join('');
    this.lastEarned = me ? earnings(game, me) : null;
    $('res-credits-note').textContent = !me ? '' : view ? `Earned ${this.lastEarned.total.toLocaleString()} credits`
      : `+${this.lastEarned.total.toLocaleString()} credits (you have ${(this.store.credits || 0).toLocaleString()})`;
    const head = '<tr><td></td><td></td><td>Dmg</td><td>Kills</td><td>Spots</td><td></td></tr>';
    const row = (t) => `<tr data-id="${esc(t.id)}" class="${t === me ? 'me' : ''} ${t.alive ? '' : 'dead'}">
      <td>${esc(t === me ? 'You' : t.name)}</td><td>${esc(t.def.name)}</td><td>${esc(t.stats.dmg)}</td><td>${esc(t.stats.kills)}</td><td>${esc(t.stats.spots)}</td><td>${t.alive ? 'Alive' : 'Destroyed'}</td></tr>`;
    $('res-allies-h').textContent = 'Your team';
    $('res-allies').innerHTML = head + game.tanks.filter((t) => t.team === 0).sort((a, b) => b.stats.dmg - a.stats.dmg).map(row).join('');
    $('res-enemies-wrap').classList.remove('hidden');
    $('res-teams').classList.remove('single');
    const enemyH = document.querySelector('#res-enemies-wrap h3');
    if (enemyH) enemyH.textContent = 'Kills by role';
    const roles = Object.keys(sum.kills || {}).sort((a, b) => sum.kills[b] - sum.kills[a]);
    const name = (id) => (D.ROLES[id] || D.BOSSES[id] || { name: id }).name;
    $('res-enemies').innerHTML = '<tr><td>Role</td><td></td><td>Kills</td><td>Lost to it</td><td></td><td></td></tr>' +
      (roles.length ? roles.map((id) => `<tr><td>${esc(name(id))}</td><td></td><td>${esc(sum.kills[id])}</td><td>${esc((sum.deaths || {})[id] || 0)}</td><td></td><td></td></tr>`).join('') : '<tr><td>None</td></tr>');
    this.resultGame = game;
    if (me) this.showTankStats(me);
    else $('res-detail').innerHTML = '';
    this.lastReplay = view ? view.replay : replay;
    if (replay && !view) {
      replay.meta = {
        title: SS.replay.describe(replay), outcome: won ? 'Night survived' : 'Lost',
        you: me ? { tank: me.def.name, survived: me.alive, kills: me.stats.kills, dmg: me.stats.dmg } : null,
        results: snapshot(game),
      };
      const id = this.storeReplay(replay);
      $('res-replay-note').textContent = id ? '' : "This replay couldn't be stored: browser storage is full or blocked. Watch it now and use Save file in the player to keep it.";
      $('res-replay-note').classList.toggle('hidden', !!id);
    } else $('res-replay-note').classList.add('hidden');
    $('btn-watch').classList.toggle('hidden', !this.lastReplay);
    this.refreshGarage();
    this.show('results');
  });

  // Put the heading back for the other modes.
  wrap('show', function (orig, id) {
    if (id === 'results' && this.resultGame && !isHarvest(this.resultGame)) {
      const enemyH = document.querySelector('#res-enemies-wrap h3');
      if (enemyH) enemyH.textContent = 'Enemy team';
    }
    return orig.call(this, id);
  });

  wrap('recordBattle', function (orig, game) {
    const out = orig.call(this, game);
    if (isHarvest(game)) {
      const last = this.store.log[this.store.log.length - 1];
      if (last) {
        last.mode = `harvest${game.teamSize}`;
        last.ally = game.teamSize > 1 ? game.difficulty[0] : null;
        last.crates = game.result.harvest ? `${game.result.harvest.saved}/${game.result.harvest.total}` : null;
        this.lastEarned = earnings(game, game.player);
      }
    }
    return out;
  });

  wrap('showSavedResults', function (orig, rep) {
    if (!rep.opts || rep.opts.mode !== 'harvest') return orig.call(this, rep);
    let snap = rep.meta && rep.meta.results;
    if (!snap || snap.mode !== 'harvest') {
      const scan = new SS.replay.Scan(rep);
      scan.run();
      snap = snapshot(scan.game);
    }
    this.showResults(fromSnapshot(snap), null, { replay: rep });
  });

  // ---- Bot nights in the replay list -------------------------------------------------

  wrap('refreshSimForm', function (orig) {
    orig.call(this);
    if ($('rp-mode').value.startsWith('harvest')) {
      $('rp-comp-wrap').classList.add('hidden');
      $('rp-l1-wrap').classList.remove('hidden');
      $('rp-l0-label').textContent = 'Your team';
      const l1 = document.querySelector('#rp-l1-wrap');
      if (l1 && l1.firstChild) l1.firstChild.textContent = 'The Yield ';
    } else {
      const l1 = document.querySelector('#rp-l1-wrap');
      if (l1 && l1.firstChild) l1.firstChild.textContent = 'Red bots ';
    }
  });

  wrap('watchSim', function (orig) {
    const m = $('rp-mode').value;
    if (!m.startsWith('harvest')) return orig.call(this);
    const seed = $('rp-seed').value.trim();
    if (seed !== '' && !/^\d{1,9}$/.test(seed)) { $('rp-msg').textContent = 'The seed is a whole number of up to 9 digits. Leave it blank for a random night.'; return; }
    const rep = SS.replay.simReplay({ seed, mode: 'harvest', teamSize: +m.slice(7) || 5, teams: [$('rp-l0').value, $('rp-l1').value], boss: this.settings.boss, tier: $('rp-tier').value === '2' ? 2 : 1 });
    rep.sim = SS.VERSION ? SS.VERSION.sim : null;
    $('rp-seed').value = String(rep.opts.seed);
    this.hooks.watchReplay(rep, 'replays');
  });

  SS.yield.ui = { earnings, snapshot, fromSnapshot };
})();
