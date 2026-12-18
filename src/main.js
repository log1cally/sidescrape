// Boot, main loop, and battle flow (start, pause, spectate, results, replays).
(function () {
  'use strict';
  const SS = globalThis.SS;
  const DT = SS.sim.DT;

  const canvas = document.getElementById('game');
  const input = new SS.Input(canvas);
  const renderer = new SS.Renderer(canvas);

  const state = {
    game: null, ctl: null, mode: 'garage', paused: false, acc: 0, speed: 1,
    resultAt: null, spectating: false, ordersRefresh: 0,
  };
  const ORDERS_SLOWMO = 0.35; // the battle runs at 35% speed while you give orders

  const ui = new SS.UI({
    startBattle, resume, leave, startTutorial, endTutorial,
    tutorialSkip() { if (state.tutorial) { state.tutorial.skip(); showTut(); } },
    nextSpectate, watchReplay,
    toggleSpeed() {
      state.speed = state.speed === 1 ? 4 : 1;
      return state.speed > 1;
    },
  });

  // The art packs' images (src/artpack.js): everything draws classic until they're in.
  if (SS.art) SS.art.load();

  // The replay player. Leaving it goes back to wherever it was opened from.
  const watch = new SS.Watch({
    canvas, renderer, input,
    save: (r) => ui.downloadReplay(r),
    onExit(to) {
      ui.showRoster(false);
      state.mode = to === 'results' ? 'results' : 'garage';
      if (to === 'results') ui.show('results');
      else if (to === 'replays') ui.showReplays();
      else ui.showGarage();
    },
  });

  function watchReplay(replay, returnTo) {
    SS.audio.unlock();
    ui.closeOrders();
    ui.hideAll();
    input.enabled = false;
    canvas.classList.remove('in-battle');
    state.mode = 'watch';
    watch.start(replay, returnTo);
    ui.showRoster(true, input.touchMode);
  }

  // Clicking a name in the team list follows that tank in the replay player.
  ui.rosterPick = (id) => { if (state.mode === 'watch' && watch.game) watch.follow(watch.game.tanks[id]); };

  // After you die the camera stays on your wreck. Each press cycles through
  // living teammates (or the enemy, once your team is gone) and back to your wreck.
  function nextSpectate() {
    const g = state.game;
    if (!g || !state.spectating) return;
    const me = g.player;
    const allies = g.tanks.filter((t) => t.alive && t.team === me.team && t !== me);
    const others = allies.length ? allies : g.tanks.filter((t) => t.alive && t.team !== me.team);
    const pool = [me, ...others];
    const i = pool.indexOf(renderer.spectate || me);
    renderer.spectate = pool[(i + 1) % pool.length];
    ui.setWatching(renderer.spectate === me ? null : renderer.spectate);
  }

  // Attack ping: your locked or auto-aimed target, else the visible enemy nearest
  // your cursor (desktop) or nearest you (touch, or when dead).
  function attackTarget() {
    const g = state.game, me = g.player, ctl = state.ctl;
    if (me.alive && ctl.lockTarget && ctl.lockTarget.alive) return ctl.lockTarget;
    if (me.alive && ctl.autoTarget && ctl.autoTarget.alive) return ctl.autoTarget;
    const from = !input.touchMode && input.mouse.seen ? renderer.screenToWorld(input.mouse.x, input.mouse.y) : renderer.focus || me;
    let best = null, bd = Infinity;
    for (const e of g.enemiesSeenBy(me.team)) {
      const d = Math.hypot(e.x - from.x, e.y - from.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function handleCommands() {
    const g = state.game, sq = g.squads && g.squads[0];
    // Low gravity: Shift or the JUMP button. Mayhem: Q or the button left of FIRE.
    // Both go through g.command, so a replay repeats them. Read both every frame so a
    // key pressed under the other rules doesn't linger.
    const jump = input.consume('jump'), ability = input.consume('ability');
    if (jump && g.rules === 'lowgrav' && g.canJump(g.player)) g.command('jump');
    // Bullseye marks your locked or aimed target, else the spotted enemy nearest the cursor.
    if (ability && g.rules === 'mayhem' && !g.result && g.player.alive && !g.playerBot) {
      const ab = g.player.ab, e = ab && ab.active === 'bullseye' ? attackTarget() : null;
      if (e) g.command('ability', e);
      else g.command('ability');
    }
    if (!sq) return;
    // Destroyed: no more orders, focus calls or markers for your team.
    if (!g.player.alive) {
      for (const a of ['orders', 'attack', 'sendall', 'stance:auto', 'stance:push', 'stance:hold', 'stance:fallback', 'stance:follow', 'horder:guardGenerators', 'horder:holdSilos', 'horder:huntCarriers']) input.consume(a);
      if (ui.ordersOpen) ui.closeOrders();
      return;
    }
    for (const op of ['guardGenerators', 'holdSilos', 'huntCarriers']) {
      if (input.consume('horder:' + op) && g.harvest && !g.result) { g.command(op); ui.refreshOrders(); }
    }
    if (input.consume('orders') && !g.result) ui.toggleOrders(g);
    if (input.consume('attack') && !g.result) {
      const e = attackTarget();
      if (e) g.command('attack', e);
      else g.say(null, 'No enemy in sight to attack.');
    }
    if (input.consume('sendall') && !g.result) {
      if (input.mouse.seen && !input.touchMode) {
        const w = renderer.screenToWorld(input.mouse.x, input.mouse.y);
        g.command('sendAll', Math.max(30, Math.min(g.map.W - 30, w.x)), Math.max(30, Math.min(g.map.H - 30, w.y)));
        ui.refreshOrders();
      } else ui.openOrders(g);
    }
    for (const st of ['auto', 'push', 'hold', 'fallback', 'follow']) {
      if (input.consume('stance:' + st) && !g.result) {
        if (st === 'follow' && !g.player.alive) { g.say(null, "You're destroyed: nobody to follow."); continue; }
        g.command('setStance', st);
        ui.refreshOrders();
      }
    }
  }

  // `preset`: a battle's options already made (the Daily Challenge, src/daily.js), else the garage's.
  function startBattle(tankId, preset) {
    SS.audio.unlock();
    ui.closeOrders();
    // A tutorial still set up (its end screen's buttons close it first, but be sure) must
    // not carry its guide card or steps into a real battle.
    if (state.tutorial) { state.tutorial = null; renderer.tutorial = null; tutBox.classList.add('hidden'); }
    const opts = preset ? { ...preset } : { playerTankId: tankId, ...ui.battleOptions() };
    const game = new SS.Game(opts);
    const ctl = new SS.PlayerController(game.player, game, input, renderer, ui.settings);
    game.player.controller = ctl;
    // Every battle is recorded: your controls and orders, about 5 characters a step.
    state.recorder = new SS.replay.Recorder(game, opts);
    state.game = game;
    state.ctl = ctl;
    state.mode = 'battle';
    state.paused = false;
    state.acc = 0;
    state.speed = 1;
    state.resultAt = null;
    state.spectating = false;
    renderer.setGame(game);
    input.reset();
    input.enabled = true;
    input.special = game.rules === 'lowgrav' ? 'jump' : game.rules === 'mayhem' ? 'ability' : null; // the touch button left of FIRE
    canvas.classList.add('in-battle');
    ui.hideAll();
    ui.showRoster(true, input.touchMode);
  }

  // ---- The tutorial (src/tutorial.js) ---------------------------------------------
  // A battle set up for teaching, with the guide card over it. Nothing is recorded: no
  // replay, no stats, no credits. Finishing shows the tutorial's own end screen; leaving
  // (the card's button, or Leave in the pause menu) goes straight back to the garage.
  const tutBox = document.getElementById('tut');
  function startTutorial() {
    SS.audio.unlock();
    ui.closeOrders();
    const game = SS.Tutorial.makeGame();
    const ctl = new SS.PlayerController(game.player, game, input, renderer, ui.settings);
    game.player.controller = ctl;
    state.recorder = null;
    state.tutorial = new SS.Tutorial(game, ctl, input.touchMode);
    renderer.tutorial = state.tutorial;
    state.game = game;
    state.ctl = ctl;
    state.mode = 'battle';
    state.paused = false;
    state.acc = 0;
    state.speed = 1;
    state.resultAt = null;
    state.spectating = false;
    renderer.setGame(game);
    input.reset();
    input.enabled = true;
    input.special = null;
    canvas.classList.add('in-battle');
    ui.hideAll();
    ui.showRoster(true, input.touchMode);
    showTut();
  }
  // The guide card: which step, what to do, and a tick once it's done.
  function showTut() {
    const T = state.tutorial;
    if (!T) return;
    T.changed = false;
    const s = T.step;
    tutBox.classList.toggle('hidden', !s || state.paused);
    if (!s) return;
    tutBox.classList.toggle('done', T.doneAt !== null);
    document.getElementById('tut-step').textContent = `Tutorial · step ${T.number} of ${T.count}`;
    document.getElementById('tut-dots').innerHTML = T.steps.map((x, i) => `<i class="${i < T.i ? 'past' : i === T.i ? 'on' : ''}"></i>`).join('');
    document.getElementById('tut-title').innerHTML = s.title + (T.doneAt !== null ? '<span class="tick">✓ Done!</span>' : '');
    document.getElementById('tut-text').innerHTML = T.text();
  }
  function finishTutorial() {
    ui.store.tutorialDone = true;
    SS.saveSettings(ui);
    tutBox.classList.add('hidden');
    ui.closeOrders();
    ui.showRoster(false);
    input.enabled = false;
    canvas.classList.remove('in-battle');
    state.mode = 'tutorial-done';
    ui.show('tut-done');
  }
  function endTutorial() {
    tutBox.classList.add('hidden');
    state.tutorial = null;
    renderer.tutorial = null;
    state.game = null;
    state.ctl = null;
    state.paused = false;
    input.enabled = false;
    canvas.classList.remove('in-battle');
    ui.closeOrders();
    ui.showRoster(false);
    state.mode = 'garage';
    ui.showGarage();
  }

  function resume() {
    state.paused = false;
    input.reset();
    input.enabled = true;
    if (state.spectating) ui.showSpectate(state.game.player.killer, input.touchMode, renderer.spectate, state.game.player.cause);
    else ui.hideAll();
  }

  // Leaving early: a bot takes over your tank and the battle is played out
  // instantly, so the result and your stats still count.
  function leave() {
    const g = state.game;
    if (!g) return;
    if (state.tutorial) { endTutorial(); return; }
    if (!g.result) {
      g.command('takeover');
      g.recordEvents = false;
      g.runToEnd();
    }
    finishBattle();
  }

  function finishBattle() {
    ui.closeOrders();
    ui.showRoster(false);
    input.enabled = false;
    canvas.classList.remove('in-battle');
    state.mode = 'results';
    const replay = state.recorder ? state.recorder.finish() : null;
    state.recorder = null;
    ui.showResults(state.game, replay);
  }

  // Music: the garage theme on the menus, the battle theme in battles and replays,
  // Harvest Night's own in Harvest Night (the renderer feeds it the intensity). Leaving a
  // battle stops the engines and the map's ambience.
  function battleAudio(inBattle, game) {
    SS.audio.setMusic(!inBattle ? 'garage' : game && game.mode === 'harvest' ? 'harvest' : 'battle');
    if (inBattle || state.audioIdle) { state.audioIdle = !inBattle; return; }
    state.audioIdle = true;
    SS.audio.setEngine('me', null);
    SS.audio.setEngine('near', null);
    SS.audio.setAmbience(null);
    SS.audio.setWeather(null);
  }

  function frame(now) {
    requestAnimationFrame(frame); // schedule first, so one bad frame can't stop the game
    const dt = Math.min(0.1, (now - (frame.last || now)) / 1000);
    frame.last = now;
    const g = state.game;
    if (state.mode !== 'battle') input.consume('menu');
    battleAudio(state.mode === 'battle' || state.mode === 'watch', (state.mode === 'watch' ? watch.game : g) || null);
    if (state.mode === 'watch') {
      renderer.timeScale = 1;   // replays have their own speed controls
      renderer.speedLabel = '';
      watch.frame(dt, now);
      if (watch.game && now - (state.rosterAt || 0) > 250) { state.rosterAt = now; ui.refreshRoster(watch.game, renderer); }
      return;
    }
    if (g && state.mode === 'battle') {
      if (input.consume('menu') && !g.result) {
        if (ui.ordersOpen) ui.closeOrders();
        else if (state.paused) resume();
        else { state.paused = true; input.enabled = false; ui.showPause(g); }
      }
      handleCommands();
      const ordersOpen = ui.ordersOpen;
      renderer.ordersOpen = ordersOpen;
      if (ordersOpen && now - state.ordersRefresh > 400) {
        state.ordersRefresh = now;
        ui.refreshOrders();
        ui.drawSendMap();
      }
      // Game speed (settings): the whole battle runs faster or slower; the renderer
      // scales its effects and camera to match but keeps on-screen text on real time.
      // Mouse wheel: zoom the battle camera, and remember it (saved half a second later).
      if (input.wheel) {
        const RD = SS.render;
        ui.settings.camZoom = SS.util.clamp((ui.settings.camZoom || 1) * Math.exp(-input.wheel * 0.0012), RD.ZOOM_MIN, RD.ZOOM_MAX);
        input.wheel = 0;
        clearTimeout(state.zoomSave);
        state.zoomSave = setTimeout(() => SS.saveSettings(ui), 500);
      }
      renderer.userZoom = ui.settings.camZoom || 1;
      renderer.camStyle = ui.settings.camLean === 'follow' ? 'follow' : 'edge';
      const gameSpeed = SS.gameSpeedOf(ui.settings.gameSpeed);
      renderer.timeScale = gameSpeed * state.speed;
      renderer.speedLabel = gameSpeed !== 1 ? `${gameSpeed}×` : '';
      if (!state.paused) {
        state.acc += dt * gameSpeed * state.speed * (ordersOpen ? ORDERS_SLOWMO : 1);
        let steps = 0;
        while (state.acc >= DT && steps < 40) {
          g.step();
          state.acc -= DT;
          steps++;
        }
        if (steps >= 40) state.acc = 0;
      }
      if (state.tutorial) {
        if (state.tutorial.update(g.events)) { finishTutorial(); return; }
        if (state.tutorial.changed || tutBox.classList.contains('hidden') !== state.paused) showTut();
      }
      renderer.consume(g.events);
      g.events.length = 0;
      if (now - (state.rosterAt || 0) > 250) { state.rosterAt = now; ui.refreshRoster(g, renderer); }

      const wantNext = input.consume('next');
      if (state.spectating && g.player.alive && !g.result) {
        // Harvest Night: you're back at the start of the next wave.
        state.spectating = false;
        renderer.spectate = null;
        canvas.classList.add('in-battle');
        input.reset();
        input.enabled = true;
        ui.hideAll();
      }
      if (!g.player.alive && !state.spectating && !g.result) {
        state.spectating = true;
        renderer.spectate = g.player;          // stay on your own wreck until you switch
        canvas.classList.remove('in-battle');  // you're not aiming any more, so show the cursor
        ui.showSpectate(g.player.killer, input.touchMode, null, g.player.cause);
      } else if (state.spectating && wantNext && !g.result) {
        nextSpectate();
      }
      if (g.result && state.resultAt === null) {
        ui.closeOrders();
        state.resultAt = now;
        state.speed = 1;
        input.enabled = false;
        canvas.classList.remove('in-battle');
        ui.hideAll();
      }
      renderer.render(state.paused ? 0 : dt, input, state.ctl);
      if (state.resultAt !== null && now - state.resultAt > 2200) { if (state.tutorial) finishTutorial(); else finishBattle(); }
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      SS.audio.suspend();
      if (state.mode === 'watch') watch.pause();
      if (state.mode === 'battle' && !state.paused && !state.game.result) {
        state.paused = true;
        input.enabled = false;
        ui.showPause(state.game);
      }
    } else {
      SS.audio.resume();
    }
  });
  window.addEventListener('pointerdown', () => SS.audio.unlock(), { once: true });

  ui.renderer = renderer;
  renderer.showLevels = !!ui.settings.devLevels;   // developer option: each bot's level over its tank

  // Debug hook for automated checks in a browser.
  globalThis.SS.debug = { state, renderer, input, ui, watch, startBattle, leave, handleCommands, watchReplay, startTutorial, endTutorial };

  // A watch link (index.html#watch?seed=…) opens straight into the replay player.
  const linked = SS.replay.fromHash(location.hash);
  if (linked) watchReplay(linked, 'garage');
  else ui.show('garage');
  window.addEventListener('hashchange', () => {
    const r = SS.replay.fromHash(location.hash);
    if (r && state.mode !== 'battle') { if (state.mode === 'watch') watch.stop(); watchReplay(r, 'garage'); }
  });
  requestAnimationFrame(frame);
})();
