// Mode variants: Last Stand, Battle Royale and Boss Raid (22 Nov 2026).
//
// Each variant plays on top of an ordinary mode (its `base`): Last Stand and Boss Raid
// are team battles underneath, Battle Royale a free-for-all. Its own rules live in one
// module, src/modes/<id>.js, registered here as SS.modes[id]. The battle code, garage,
// HUD, map drawing, pause menu and results screen call into the module through small
// hooks, and every hook does nothing unless the battle has a variant, so ordinary
// battles (and their replays and pinned checksums) play exactly as before.
//
// A module is an object with:
//   id, label           'laststand', 'Last Stand'
//   base                'team' or 'ffa': the mode it plays as (game.mode)
//   blurb               one line for the garage
//
// Garage (src/ui.js):
//   battleOptions(settings, opts, ui)   fill the battle's options for the garage's choices:
//                                        opts.mode (= base), opts.variant (= id), team or
//                                        free-for-all size, levels, and anything of its own
//                                        in opts.vopts (a plain object; replays record it).
//                                        The garage then adds the map, weather and habits.
//   refreshGarage(ui)                   optional: show or hide its own garage controls
//   hint(ui, levels)                    optional: HTML for the line under Difficulty
//
// Battle code (src/sim.js; deterministic, Node-safe, no DOM):
//   setup(game, opts)                   called at the end of the Game constructor, after the
//                                        teams exist. Returns the live state (game.vmode),
//                                        or null. Use game.rng (or a generator seeded from
//                                        game.seed) for anything random, so replays match.
//   live state:
//     update(dt)                        every step once the countdown is over (after
//                                        capture or the zone)
//     onKill(victim, shooter)           whenever a tank is destroyed
//     checkEnd()                        return a result ({ winner, reason, time, ... }),
//                                        null (not over), or undefined (the usual rules)
//     snapshot()                        optional: a small plain summary for saved results
//                                        (ui.js snapshotOf keeps it; the stand-in game has it as game.vsnap)
//     endText(result)                   optional: the replay timeline's last line (replay.js Scan)
//   game.emit('vline', { kind, team, text })   adds a line to the replay timeline
//   game.vopts                          the variant's own options (a copy of opts.vopts)
//   game.noCapture = true               switches base capture off (team variants)
//
// Drawing (src/render.js; R is the renderer):
//   drawWorld(ctx, R, game)             in map space, after the particles
//   drawHud(ctx, R, game, cx)           in screen space, in the top bar (cx = its centre)
//   clock(game)                         optional: the top bar's clock text, in place of the time left
//   hudSpace(game)                      optional: px its own block takes under the top bar (the team-plan line moves down)
//
// Replays and the career (src/replay.js, src/awards.js), all optional:
//   describe(replay)                    the replay list's name for the battle
//   badges                              a list of badge ids: the only badges that count in it
//   records: false                      its battles set no career records (best damage and so on)
//
// Screens (src/ui.js):
//   summary(game, ui)                   optional HTML added to the pause menu's summary
//   results(game, ui, view)             after the results screen is filled: change the
//                                        title, reason or tiles; record bests (view is set
//                                        when it's a replay's results, not a new battle)
//
// Variant files are battle code: tools/stamp_version.js fingerprints them, so run
// `node tools/stamp_version.js` after changing one.
(function () {
  'use strict';
  const SS = globalThis.SS;
  SS.modes = SS.modes || {};
})();
