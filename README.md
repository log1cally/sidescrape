# Sidescrape: phase 1 prototype

A top-down 2D tank battler with armour that cares about angles, played offline against bots:
- **Team battles:** 5v5, 3v3 or 1v1, with balanced, mixed or identical teams, on three maps.
- **Free-for-all:** 4, 6 or 8 tanks, last one standing.
- **Harvest Night:** a team of 1 to 7 defends a farm's silos against the Yield, seven waves and a boss. See [Harvest Night](#harvest-night).

This is the phase 1 prototype from the [concept brief](https://claude.ai/artifact/FriaN6wJesnwTCt9REE2Vf). It answers one question: is it fun, and do players angle their armour without being told? The AI plan behind the bots is in the [bot AI and artillery plan](https://claude.ai/artifact/28npsrE8ykK9rhAKZD9nxz).

Plain HTML5 canvas and JavaScript. No install, no build step, no server, no external files.

## Play it

Double-click `index.html`, or open it in any browser. It works on desktop and on phones (play in landscape).

To play on a phone, put the `sidescrape` folder anywhere that serves static files. Two examples are GitHub Pages and itch.io as an HTML game. For a quick local test, serve it from your PC and open the address on a phone on the same Wi-Fi:

```powershell
python -m http.server 8765 --directory sidescrape
```

Add `?silent` to the address (for example `index.html?silent`) to run with no sound or music at all (no audio is even set up), which is useful for automated playtests. It doesn't change your Sound or Music settings.

### Controls

| | Keyboard and mouse | Touch |
| --- | --- | --- |
| Drive | `W` `S` forward and back, `A` `D` turn the hull | Left thumb stick. A light push only turns the hull. |
| Aim | Mouse. The camera stays put while the cursor is in the middle 70% of the screen (each way), so aiming round your tank never moves the view. As the cursor nears an edge it leans that way, more the closer it gets, and with the cursor at the edge you see about 940–990 px up or down and 1,200 px sideways (as far as a shell flies). Up-down and sideways are separate: a cursor near the right edge leans only sideways. **Camera: Follows the cursor (the old way)** in the settings brings back the first lean, gentle near the middle and strong near the edge. | Right thumb stick. When you're not using it, the gun tracks the nearest visible enemy (up to 940 px away, on screen or not). |
| Zoom | Mouse wheel: from 65% (more of the map) to 135% (closer), remembered between battles. At 100% the cursor at the edge reaches gun range; zoomed in, it reaches less. | (fixed) |
| Aim help | The line from your gun shows where a shell fired now would go. If a building, rock, wreck or teammate is in the way before the point you're aiming at, the line turns red up to it, with a ✕ where the shell would stop, and the aim marker turns red (with no words since 22 Nov 2026: it used to say "Blocked" or "Blocked: teammate"); beyond gun range it says "Out of range". Enemies you can't see never show up in it. While the camera leans far towards the cursor, your own tank gets a yellow ring so you don't lose it. | Same |
| Fire | Left click or `Space` | FIRE button |
| Hit feedback | Damage you do shows as a number above the tank's name and health bar, never on the tank, so you can still see which way it faces. Hits that come within 0.8 s of each other (a machine gun's burst, a flamethrower's ticks) add up into one number, and a module hit ("Tracks hit") goes on its own line above it. A shell that hits without getting through doesn't print words: a small shield pops off the armour where it struck, one per hit (grey with a centre ridge: no penetration; blue with an arrow: ricochet). How to play shows both. Hits on you work the same way: the number and "Tracks broken!" go above your tank, and the shields come off your armour. | (same) |
| Jump (Low gravity) | `Shift` | JUMP button, left of FIRE |
| Lock onto an enemy | `E` or right-click: the enemy under the cursor, or else the spotted one closest to the direction you're pointing, within gun range, even off screen. Since 22 Nov 2026 the camera stays where it was while the target is on screen; it moves only when the target nears the edge (keeping it 90 px inside), only as far as it must, and zooms out a little (to 55% of your zoom at most) if even the furthest lean can't fit it. It used to swing towards the target as soon as you locked. | (automatic) |
| Enemies off screen | Arrows at the screen edge show spotted enemies within gun range (faded just beyond it), with class and distance. A locked one is ringed in yellow. | Same |
| Orders panel (team modes) | `C`, `Tab` or the ORDERS button (the battle slows to 35% while it's open) | ORDERS button |
| Team order | `1` Auto, `2` Push, `3` Hold, `4` Fall back, `5` Follow me | Orders panel |
| Harvest Night orders | `6` Guard generators, `7` Hold silos, `8` Hunt carriers (press again for Auto) | "The base" row in the orders panel |
| Focus fire | `F`: the team attacks your target | ATTACK button above FIRE |
| Send everyone somewhere | `G`: the whole team moves to the spot under your cursor | "Send all to…" in the orders panel |
| Ability (Mayhem rules) | `Q` uses your tank's active ability. Bullseye marks your locked or aimed target, else the spotted enemy nearest the cursor. | The ability button left of FIRE |
| Pause | `Esc` or the menu button. The pause menu has Sound, Music, Engine sound, Game speed and How to play (the same page as the garage's; closing it goes back to the pause menu). | Menu button, top left |
| Team lists | `T` or the Teams button, top left: every tank on both teams by name, with model, class, tier (a grey I or a gold II) and health. An enemy's health shows only while your team can see it; otherwise it's the last health you saw. In the replay player, click a name to follow that tank. | Teams button (starts closed on touch) |
| After you're destroyed | Camera stays on your wreck; `Space` or "Next tank" cycles through the tanks still fighting and back. You can no longer give your team orders, and the ones you gave lapse: the team order goes back to Auto and per-tank lanes, holds and markers are cleared, so your team's squad brain plans the rest (a "Follow me" from a dead commander used to stay in force and could turn a won battle into a draw). | "Next tank" button |

In the garage you pick a tank from the list, then set up the battle in the bar along the bottom. The bar keeps **Mode**, **Map**, **Rules** and **Difficulty** in view (with Harvest Night's team size, map and boss when that's the mode), next to **More options** and **BATTLE**. It stays pinned to the bottom of the screen and is two rows tall on a laptop, so the tank list scrolls past it. **More options** opens the rest underneath: the difficulty line, **Battle** (Tiers, Teams, Weather, Time of day, Jump time), **Controls and sound** (Keyboard driving, Sound, Music, Battle music, Engine sound, Camera, Game speed) and **More** (Forget my habits, Copy my stats, Dev: unlock tier II, Dev: show bot levels). While it's open the bar stops being pinned and sits at the end of the page, so nothing covers the tanks. The garage remembers whether it was open. **Career**, **Replays** and **How to play** are small buttons at the top, by your credits. On a phone the bar's four settings sit in two columns with their names above; on a phone held sideways the settings and the two buttons share two rows. Since 22 Nov 2026, on screens wide enough for both columns, the chosen tank's details stay in view while the tank list scrolls past them. The pictures show each turret turned a little, as if looking for a target; tank destroyers' fixed guns point straight ahead.

The choices:
- **Mode:** 5v5, 3v3, 1v1, free-for-all with 4, 6 or 8 tanks, or Harvest Night against the Yield (with its team size, 1 to 7, and its boss: the Reaper, the Bloat, or either).
- **Map** (team battles): Holloway Crossing, Otterbrook Fords, Vellmarch, or Random (a different one each battle). Free-for-all is always Ashfall Quarry. See [Maps](#maps).
- **Harvest map** (shown only when the mode is Harvest Night): Holloway Crossing, or Thistledown Farm, made for that mode.
- **Rules:** Standard, [Mayhem](#mayhem) (every tank has abilities), or [Low gravity](#low-gravity) with its jump time.
- **Weather** (team battles and free-for-all): Random (the default), Clear, Rain, Fog, Storm or Severe storm. See [Weather and time of day](#weather-and-time-of-day).
- **Time of day:** Random (the default), Day, Dawn, Dusk or Night. Lighting only.
- **Tank:** tier I tanks are free; tier II tanks cost credits.
- **Tiers** (team battles of 3v3 and 5v5): all your tank's tier, a mix such as "3× tier I + 2× tier II a team", or **Random**, which picks one of those (all one tier included, each equally likely) for each battle; the replay records the mix that was played. Both teams get tier II tanks in the same slots, and your tank counts towards its own tier. Any battle with a tier II tank lasts six minutes; all tier I battles last five.
- **Teams:** Balanced, Mixed or Identical.
- **Difficulty:** a preset that sets your team's bots and the enemy's together, or Manual to set each side. See [Difficulty](#difficulty).
- **Keyboard driving:** "Tank style" or "Screen style", where `W` drives up the screen and `A` drives left.
- **Sound**, **Music** (On, Quiet or Off), **Battle music** (Action, March, Synth, Calm or Random; changing it in the garage plays ten seconds of it) and **Engine sound** (Soft hum, Deep rumble, Muffled, Classic, Tracks only or Off), also in the pause menu. Sound off silences everything, music included. See [Sound and music](#sound-and-music).
- **Camera:** Moves at the screen edge (the default) or Follows the cursor (the old way), also in the pause menu. See Aim under [Controls](#controls).
- **Game speed:** 0.5×, 0.75×, 1× (normal), 1.25×, 1.5×, 2×, 2.5×, 3×, 3.5×, 4× or 5×, also in the pause menu, so you can change it mid-battle. The whole battle runs at that speed: tanks, shells, reloads, capture, the timer and the bots, plus explosions, smoke and the camera. On-screen messages (the kill feed, team radio, damage numbers) stay on real time so you can still read them at 5×. Anything but 1× shows under the timer. It doesn't change any result: a battle at 5× plays out exactly as at 1× given the same inputs, and replays have their own speed buttons.

## Tutorial

**Tutorial** in the garage's header, and **Play the tutorial** on How to play before a first battle (22 Nov 2026). You drive a Warden along Holloway Crossing's centre lane and learn by doing. Each step moves on by itself once you've done it:

| Step | What you do | It moves on when |
| --- | --- | --- |
| 1. Drive | Drive to the yellow marker (W, S, A, D; the left stick on touch) | you reach it |
| 2. Aim and fire | Aim at a light tank and click (the right stick and FIRE on touch) | you hit it |
| 3. Reload, then aim | Wait for the reload and the shrinking aim circle, then fire | it's destroyed (two hits) |
| 4. Armour | A tank destroyer faces you. The tutorial's Hammer has a 250 mm front (the real one has 140), far more than a Warden's 135 mm gun gets through, so the marker is red from any angle. Drive round to its side, where it turns green | a shot gets through (one is enough) |
| 5. Hide in a bush | Drive into the circled bush and stop | you've been still in it for a second |
| 6. Lock on | Point towards a far enemy a teammate has spotted, then press E or right-click. Mouse only: on touch the gun aims by itself | you've locked on |
| 7. Hit it on the move | Hit the far enemy | you hit it |
| 8. Capture the base | Drive into the red circle and stay. It fills in about 6 s (in a battle one tank alone takes 90 s) | the bar is full: the battle is won and the tutorial ends |

- **The guide card:** top centre, under the timer. It shows the step and its number, dots for progress, the keys as keycaps, a tick when a step is done, and **Skip this step** and **Leave tutorial**.
- **On the map:** a pulsing ring marks what the step is about. While it's far off, a chevron by your tank points to it.
- **The finish screen:** a few more tips (angling your armour, staying hidden, team orders, looking further), then **Do it again**, **Back to garage** or **Play a battle**.
- **How it's built** (`src/tutorial.js`): it's an ordinary 3 v 3 battle set up for teaching, with nothing in the battle code changed, so replays and their checksums are unaffected.
  - Every other tank holds still and never fires. Your two teammates wait at your base. The three enemy tanks are the targets, and each steps out when its turn comes and stays spotted while it's out.
  - The tank destroyer looks straight ahead. If it tried to aim at you, it would turn its whole hull to follow, and you could never reach its side.
  - There are no squad brains, radio or orders, and an hour on the clock.
  - Nothing is recorded: no replay, no stats, no credits. Leave in the pause menu goes straight back to the garage.

## Daily Challenge

**Daily** in the garage's header (22 Nov 2026): one battle a day, the same all day, with a score to beat. It gives a reason to come back each day, and it's all offline.

- **Today's battle** comes from your computer's date (`YYYY-MM-DD`), so a date always gives the same battle:
  - the seed;
  - the mode: 5v5 on about 6 days in 10, 3v3 or a six-tank free-for-all on about 2 each;
  - the map (any team map; free-for-all is on Ashfall Quarry);
  - the tank: any of the 16, tier II included. The challenge lends it, so you don't need to own it;
  - the enemy level: Normal, Hard or Insane, with Normal, Normal or Hard teammates (the Normal, Challenging and Tough presets);
  - the weather and time of day, by Random's usual odds;
  - a rules twist on two days: **Mayhem on Saturdays** and **low gravity on Wednesdays**.
- **The score:** 1,000 points for each enemy tank's worth of damage (your damage divided by the enemies' average hit points), 300 a kill, 800 for a win (first place in a free-for-all) and 400 for surviving. Dividing by the enemies' hit points keeps tier II days and 3v3 days on the same scale as the rest.
- **Medals:** Bronze from 1,050, Silver from 1,950, Gold from 3,050.
- **Play as often as you like:** the best score of the day counts. The Daily screen shows the day's battle and tank, your best today, the targets, your streak and the last seven days.
- **The streak:** days in a row with at least Bronze. Until today has a medal, the streak counts up to yesterday, so there's still time. A day missed ends it.
- **After the battle:** the results screen shows the score item by item, the medal, whether it's a new best, and **Daily again**. Otherwise it's an ordinary battle: it counts in your record and career, pays credits, teaches the Insane bots your habits and keeps its replay. Leaving while your tank is still in the battle (a bot finishes it for you) doesn't count for the Daily; leaving after you're destroyed does.
- **Saved** in the browser with your settings (`daily` in the save): each day's best, medal and number of battles, the streak and the longest streak. It keeps the last 400 days played, and always the whole of the current streak.
- **How it's built** (`src/daily.js`): the battle is an ordinary battle with options chosen the way the garage chooses them, so nothing in the battle code changed and ordinary battles and their replays play exactly as before.

**Where the targets come from.** `node sidescrape/tools/daily_targets.js` plays each date's battle with a bot in your seat (at your team's level). It ran 480 dates, 1 Jan 2026 to 25 Apr 2027, in 51 s on 12 threads (22 Nov 2026, battle code `7d27d948`). Bronze is the bots' median score, Silver the 75th percentile and Gold the 92nd, rounded to 50.

| Days | Battles | Median | 75th | 92nd | Enemy tanks' worth of damage | Kills | Won | Survived |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| All | 480 | 1,037 | 1,933 | 3,056 | 0.79 | 0.63 | 31% | 22% |
| 5v5 | 274 | 1,179 | 2,084 | 3,131 | 0.80 | 0.69 | 38% | 24% |
| 3v3 | 100 | 931 | 1,789 | 2,575 | 0.71 | 0.49 | 33% | 26% |
| Free-for-all | 106 | 867 | 1,447 | 3,117 | 0.86 | 0.62 | 11% | 12% |
| Tier I tank | 222 | 968 | 1,822 | 3,057 | 0.76 | 0.60 | 30% | 23% |
| Tier II tank | 258 | 1,068 | 2,007 | 3,055 | 0.82 | 0.66 | 32% | 21% |
| Normal enemies | 175 | 1,368 | 2,174 | 3,154 | 0.82 | 0.66 | 45% | 29% |
| Hard enemies | 145 | 901 | 1,668 | 3,055 | 0.76 | 0.63 | 22% | 17% |
| Insane enemies | 160 | 959 | 1,856 | 2,773 | 0.79 | 0.61 | 24% | 19% |
| Mayhem (Saturdays) | 69 | 1,098 | 2,193 | 3,261 | 0.81 | 0.78 | 36% | 29% |
| Low gravity (Wednesdays) | 68 | 1,191 | 2,124 | 3,185 | 0.84 | 0.63 | 38% | 22% |

- **The spread:** 10th percentile 222, 25th 519, 90th 2,904, 95th 3,259, highest 4,838. The bots reach Bronze in 49% of battles, Silver in 25% and Gold in 8%.
- **Fair across days:** tier I and tier II days score alike, and so do the rules twists. 3v3 and free-for-all medians are a little lower, but their gold scores are close to 5v5's.
- **Harder days:** against Hard or Insane bots the median is 900 to 960, against 1,370 for Normal ones. The level is part of the day's challenge, so the targets stay the same.

## Modes

**Team battles: 5v5, 3v3, 1v1** on the map you pick (Holloway Crossing unless you change it). Destroy every enemy or capture their base.
- **Capturing:** stand in the enemy base circle. One tank takes 90 s, two take 60 s, and three or more take 45 s. A damaging hit on a capturing tank wipes its own points and halves those of its teammates capturing with it: three tanks at 60% drop to 20% (shells that bounce or don't penetrate don't count). It's slow on purpose: the base is there to stop the last tanks hiding, not to replace the fight. The drive between bases is about 2,400 px, and even the slowest tank (Ironside) gets back into sight of its own base in about 36 s.
- **Balanced:** both teams get the same tank classes. 5v5 uses one light, two mediums, one heavy and one tank destroyer; smaller teams use your class plus random others.
- **Mixed:** every tank's class is random, so teams can be lopsided (three mediums against a light, a tank destroyer and a heavy, say). Over 20 test seeds, the two 5v5 mixed teams differed every time.
- **Identical:** both teams get the same tank models, slot for slot, so the enemy has a copy of your tank too. With mixed tiers, the tier II tanks are the same models on both sides. In 1v1 it's a mirror match: your tank against itself.

**Free-for-all (4, 6 or 8 tanks)** on Ashfall Quarry, a square map built from one quarter rotated four times, so no spot is better than another.
- **Spawns:** tanks start evenly spaced on a ring, facing the centre, at least 600 px apart.
- **Winning:** last tank standing wins. If time runs out, survivors are placed by kills, then damage.
- **Healing:** a kill heals you by 25% of your maximum hit points. If you did at least 25% of the victim's hit points in the last 30 s but someone else got the kill, you heal 10%. This rewards fighting over hiding.
- **The zone:** a safe circle shrinks from 1:00 to 3:40, down to 280 px across the middle. Outside it you lose 32 HP a second. A dashed line shows where it will be in 20 seconds.
- **Bots:** they hunt enemies they last saw inside the zone, preferring damaged ones (a kill heals) and ones already busy with someone else. Otherwise they move between bushes inside the circle.
- **Fairness:** no orders, no teammates, and bots don't single you out: they pick targets exactly as they pick each other.
- **After you're out:** the fog lifts so you can watch the rest of the fight (there are no teammates to see through).

**Battle Royale (8 tanks)** is the free-for-all with crates of upgrades (`src/modes/royale.js`). Ashfall Quarry, the shrinking zone, healing on kills and the standings are the free-for-all's own.
- **Crates:** ten at the start, two of each kind, spread round the middle on open ground (never in a building, and at least 200 px from every spawn). From 0:30 another drops every 15 s inside where the zone is closing to, away from every tank, while fewer than 12 are inside the zone. Crates the zone has passed stay, dimmed, for anyone who wants to risk the burn. The minimap shows them all.
- **Taking one:** drive over it (your tank's centre within 30 px; not in mid-air in low gravity). A full-health tank leaves a repair kit, and a tank at an upgrade's cap leaves that kind, for someone else.
- **What they do,** for the rest of the battle:
  - Armour (blue shield): +15% on every plate, up to three (+45%).
  - Engine (orange bolt): +10% top speed, forwards and back, and hull turning, up to three (+30%).
  - Loader (yellow shell): reload time ×0.88, up to three (−32%). A machine gun's rounds speed up too.
  - Optics (cyan eye): +15% view range, up to two (+30%).
  - Repair kit (green cross): 35% of your hit points back at once.
- **Bots:** with nothing to shoot, a bot goes for the nearest crate it can use within 400 px that's safely inside the zone (repair kits only below 75% health). It gives up after 12 s. On the way it fights as usual.
- **Settings:** the free-for-all's Bots choice sets the bots' levels. Rules, weather and time of day work as in the free-for-all.
- **On screen:** crates on the map and minimap; under the top bar, how many are on the map and the upgrades you have; a popup and a sound when a tank you can see takes one. The pause menu explains the crates. The results add the crates you took and a Crates column in the standings, and count towards your Battle Royale record (in the garage, under Difficulty).
- **How it works:** each tank gets its own copy of its tank data at the start, and upgrades rewrite that copy from the original, so the battle code needs no changes and the shared tank data never changes. Crate places and kinds come from the module's own generator, seeded from the battle's seed, so replays drop the same crates and ordinary battles use no extra random numbers.
- **Measured** (`node sidescrape/tools/royale_report.js 300`: 300 bot battles of 8 at random levels, tier I and II alternately; each seed also played as an ordinary free-for-all and with crates that do nothing):
  - About 20 crates a battle, 10.8 taken (2.4 Armour, 2.4 Loader, 2.3 Optics, 2.2 Engine, 1.5 repair kits). 72% of tanks take at least one. The first goes at about 0:05.
  - Battles last 3:02 on average (median 2:51), against 2:46 (2:32) for the same seeds as an ordinary free-for-all. The detours for crates are most of that: with crates that do nothing it's 2:59.
  - Collecting goes with placing higher (a rank correlation of 0.64; tanks with no crates placed 6.2 on average, with four or more 1.7). Most of that is because tanks that live longer pass more crates: with crates that do nothing the correlation is 0.62. The top collector wins 41% of battles, against 36% with crates that do nothing (a fair share is 12.5%).
  - Two random upgrades at the start lift a tank from 10% to 18% of wins (average place 4.65 to 4.22). Two of one kind at the start (`royale_report.js 400 --kinds`) are worth about 0.6 of a place for Armour, 0.45 for Optics, 0.3 for Loader and 0.15 for Engine (bots make little use of speed; players may make more).
  - Win rate by level, Battle Royale against the free-for-all: Easy 3.7% and 3.7%, Normal 6.9% and 9.4%, Hard 15.8% and 13.1%, Insane 16.5% and 17.3%, Impossible 19.8% and 19.0%. The levels keep their order.

**Last Stand** on the team map you pick: endless waves of bots from the enemy base, each a level harder, until you are destroyed. See [Last Stand](#last-stand).

## Maps

Pick the team battle map in the garage (or Random). Every team map is 3,000 × 2,000 px and mirrored through its centre, so both teams get identical ground, and bots get three lanes on each. Replays and watch links remember the map; the replay list and the pause menu name it.

| Map | What it is | How it plays |
| --- | --- | --- |
| **Holloway Crossing** | A small town in the middle (the two main streets are offset, so a plaza breaks the sightline), open fields north and south with stone walls, rocks and bushes. | The all-rounder: town brawls in the centre, spotting and sniping on the flanks. It has no destructible props, so its balance, its tests and your saved replays are unchanged. |
| **Otterbrook Fords** | A river runs north to south through the middle. Tanks can't cross the water, but shells and sight can. Two narrow stone bridges, two wide fords (shallow water: 55% of top speed), and a mill, cottage and boathouse covering the crossings. | Each team's centre lane crosses its own bridge, and the flank lanes meet at the fords, so the map is all about crossings: long duels across open water, light tanks spotting from the riverside willows, slow exposed fords, and bridges a single wreck can close (bots then go round). In low gravity a good jump clears the river; land in it and you wade back to the bank. |
| **Vellmarch** | A dense market town: houses along 130–170 px streets, narrow alleys, yards with fences and sheds, a plaza with a fountain and market stalls. Each half's main street is offset from the other's, and a hall stands in the middle of each outer street. | No long sightlines: corners, ambushes and close range. Heavies and the flamethrower shine; tank destroyers hold the parks by the bases or a long street. The most props of any map. |
| **Ashfall Quarry** | Free-for-all only (see [Modes](#modes)). | |

Bot battles, 5v5 Normal against Normal (the same level both sides, so a fair map gives about 50%):

| Map | Side A wins | Median length | Unsticks a battle | Tanks stuck at spawn |
| --- | --- | --- | --- | --- |
| Otterbrook Fords (360 battles) | 167 of 360 decisive (46%) | 2:50 | 3.2 | 0 |
| Vellmarch (120 battles) | 60 of 117 decisive (51%) | 2:55 | 4.0 | 0 |

Each level still beats the one below on both maps (`tools/matchups.js 60 <map>`, sides swapped every other battle; Otterbrook / Vellmarch): Normal beats Easy 92% / 90%, Hard beats Normal 85% / 75%, Insane beats Hard 72% / 73%.

**Beyond the border** (evening of 20 Nov 2026): every map carries on past its playable edge, so it no longer ends in a void. The same ground runs on; roads carry on outward (the map's own roads that reach an edge, a road behind each team's base, and the quarry's four roads off its ring), and Otterbrook's river continues off the top and bottom. Past that is scenery to suit the map: trees, rocks, crop fields and farm buildings, a town carrying on round Vellmarch, rock-strewn ground round the quarry. It's dimmed a little, with a red line on the real border, and it's only drawn: tanks still stop at the edge, and nothing out there blocks or hides anything. It reaches 1,700 px out, enough for the widest zoom, and only what's on screen is drawn.

### Destructible props

Otterbrook Fords, Vellmarch and Thistledown Farm have props; Holloway Crossing has none. The rules are in `PROP` in `src/map.js`, the props in each map's `props` list in `src/data.js`.

| Prop | Sight | Shells | Tanks |
| --- | --- | --- | --- |
| **Fence** | See through it | A shell breaks it and flies on | Crushed by driving through |
| **Crate** (stacks of them) | Blocks it | Stops one shell, and breaks | Crushed by driving through |
| **Hay bale** | Blocks it: a tank can hide behind one | Shells go straight through (and break it) | Crushed by driving through |
| **Shed** | Blocks it | Takes the shell's damage; 450 brings it down, leaving rubble you can drive over | Solid until it comes down. Bots path round it, then through the rubble. |

- **Crushing costs speed:** you keep 0.35 + weight ÷ 120 of your speed (between 50% and 90%), then drive 30% slower for half a second. A Kestrel loses about half its speed on a crate, a Bulwark about a tenth.
- **Flamethrowers** burn every prop in their cone.
- **Bots** path straight through fences, crates and hay (they're crushable), round sheds, and can't see through standing crates, hay or sheds, any more than you can. In 5v5 they crush about 10 props a battle and shoot down 4 or 5.
- **Each battle has its own props.** The map is built once and shared; a battle gets its own copy of the props and of the nav grid (sheds block it until they fall). Replays check the props too.
- **Track marks:** every tank you can see leaves fading tread marks (on every map). Hidden enemies leave none.

### Harvest Night map: Thistledown Farm

Made for the Harvest Night mode only (`harvestOnly`, never offered for team battles). In the garage, **Harvest map** appears when the mode is Harvest Night: Holloway Crossing, or Thistledown Farm. The battle options carry it as `opts.harvestMap` (and replays store it).

A farmstead on the west side (farmhouse, barn, a paved yard with room for everything below, an orchard behind), crop fields with hedges and fences, a duck pond, a windmill, a chapel and outlying cottages, open approaches from the north, east and south edges, and open ground in the middle for flyers. It is not mirrored, and has hay bales, fences, crates and sheds.

Everything the mode places is in `harvest` on the map in `src/data.js`, all on open ground (the tests check it):

| Anchor | Format | On Thistledown |
| --- | --- | --- |
| `silos` | `[{ x, y, r }]` | 3, in the middle of the yard |
| `generators` | `[{ x, y }]` | 2, north and south of the yard |
| `floodlights` | `[{ x, y, gen, aim }]`: `gen` is the index of the generator that powers it, `aim` its facing in radians | 8, round the yard's edge, 4 per generator |
| `barricades` | `[{ x0, y0, x1, y1 }]` line segments, with gaps between them to drive through | 6: north and south sides with a gap each, the east side with the main gate |
| `repairYard` | `{ x, y, r }` | Between the farmhouse and the barn |
| `yard` | `{ x, y, r }`: the farmyard as one circle, the area the team defends | Round the silos and the repair yard |
| `spawns` | `[{ x, y, angle }]`, up to 7 | 7, in the yard |
| `enemyEdges` | `[{ edge, from, to }]`: `edge` is `'north'`, `'east'` or `'south'`; `from`–`to` the stretch of it (x for north and south, y for east) | North, east and south |
| `enemySpawns` | `[{ x, y, edge }]` just inside an edge | 9, three per edge |
| `routes` | `{ north, east, south: [{ x, y }] }` open approaches from each edge to the farm gate | 3 |
| `flyerZone` | `{ x, y, w, h }` kept free of buildings, walls and rocks | The open middle |

Every silo can be reached from every enemy spawn point and from the player spawns.

**How Harvest Night uses it** (`layoutFromAnchors` in `src/yield/data.js`):
- **Converted from the anchors:**
  - the repair yard becomes the mode's yard: at least 120 px across, where tanks respawn and repair;
  - the paved farmyard is the concrete pad;
  - a team of 1 or 2 gets two silos, midway between the three silo spots;
  - one generator keeps four floodlights spread round the farm;
  - each barricade line becomes a 40 px wall; the two diagonal ones become two steps each, so there are 8 barricade pieces.
- **Edges:** the Yield spawn and leave only along the `enemyEdges` stretches, so nothing appears beside the farmhouse or escapes through it. The All edges event can also use the west edge, behind the farm, when no tank is near it.
- **Props and water:** the battle gets its own props (`SS.map.forGame`). The pond and the sheds block tanks and the Yield, flyers and burrowers aside, and your tanks crush fences, crates and hay as in team battles.
- **Shells and props:** Harvest Night has its own shell code, so on the farm shells pass through props (sheds included). Only tanks are blocked by them.
- **Measured:** 48 bot nights a map: Easy, Normal, Hard and Insane, teams of 1, 3, 5 and 7, three nights each, Reaper finale, the same seeds on both maps.

  | Map | Easy | Normal | Hard | Insane | Errors |
  | --- | --- | --- | --- | --- | --- |
  | Thistledown Farm | 12 of 12 | 10 of 12 | 5 of 12 | 3 of 12 | 0 |
  | Holloway Crossing | 9 of 12 | 9 of 12 | 7 of 12 | 4 of 12 | 0 |

  The farm plays about as hard as Holloway; at 12 nights a level the difference is within the noise.

## Art styles

Settings: **Art style**, in the garage's More options and the pause menu. It changes only the look; battles, replays and their checksums are the same in every style.

- **Kenney packs** (the default since 22 Nov 2026). Three of Kenney's free packs, under CC0 (licence files in `assets/kenney/`, no credit needed): Top-down Tanks Remastered, Tower Defense (Top-Down) and Smoke Particles, from [kenney.nl](https://kenney.nl/assets).
  - **Tanks:** the pack has eight hull designs and ten barrels for sixteen tanks, so each tank gets a design and a barrel, with the tier II tanks on the dark "special" barrels. Each hull is stretched to the tank's real length: its ends and turret ring keep their shape and only the plates between them stretch. Tank destroyers' guns sit forward on the hull, the Vespid has twin barrels and the Pyre a fuel drum. Every hull is recoloured to your team's blue and the enemy's red, and to charred grey for wrecks.
  - **Map:** grass and quarry sand tiles; dirt roads and fields with furrows; stone paving in town; trees for bushes (some autumn ones on the farm); rocks; sandbag walls; fences and crates; and the pack's tread print for track marks.
  - **Effects:** its bullets, muzzle flashes, explosions (three shapes grow and fade over a kill), flashes on penetrating hits, and its puffs for every smoke and dust cloud, tinted to the old colours.
  - **Drawn in code, since the packs have none:** water and bridges, roofs, hay bales and sheds (flat colours with the pack's dark outline), the tracers behind shells, tier II's rank chevrons, Harvest Night's Yield, the minimap and the interface.
- **AI art (Gemini).** Everything drawn by Google's Gemini image model (Nano Banana 2.1), from `tools/gemini_art.js`. Every tank gets its own hull and gun, and the roofs, hay, sheds, bridge and water get art too. **Made on 22 Nov 2026:** all 81 images, 146 files with the team versions, 2.8 MB, for about US$2.85 including the remakes. The style is clean cartoon with bold outlines. Anything not made would come from Kenney, so a half-finished set still plays; without any, the menu says "not made yet".
- **Classic:** the original look, all drawn in code.

How it works (`src/artpack.js`): the game never reads an image's pixels, because a page opened by double-clicking `index.html` isn't allowed to. All the recolouring and cutting out happens ahead of time:

- `node tools/prep_kenney.js` made `assets/kenney/game/` (70 images) from the packs' own files: the hulls in blue, red and wreck versions, the special barrels with their red tips in the team's colour, the props cropped to what's visible, and the tread print darkened to earth. Run it again only if the pack files change.
- `tools/artprep.js` holds the image code both scripts share: PNG reading and writing in plain Node (no packages), recolouring, cropping, resizing, cutting out backgrounds and seamless tiles.

**How the Gemini set was made** (and how to remake any of it):

- **Style first:** the three style samples came first. The first grass was covered in dark doodles that would have fought the tanks for attention, so every ground prompt now asks for calm, low-contrast texture. The dirt had wheel ruts running one way, which would have striped across bending roads, and the quarry sand was nearly white; both were remade.
- **What changed in the tool:** Gemini sends JPEG whatever was asked for, so the tool reads JPEG too (`jpeg-js`) and keeps each raw file's real type. It also drops stray specks and lines left round a cut-out (`keepLargest` in `tools/artprep.js`).
- **In the game:** Gemini's guns are slender, so each is drawn at least 16% as wide as its hull.

To remake the set or any part of it:

1. Make an API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Image models have no free tier, so the key's project needs billing switched on. The monthly Google Cloud credit that comes with Google AI Pro covers this set, once you've claimed it.
2. Put the key in `sidescrape/.env.gemini` as one line, `GEMINI_API_KEY=your-key`. The file stays on your computer (it's in `.gitignore`); never put the key in code or paste it in a chat.
3. `node tools/gemini_art.js --list` shows the 81 images and the cost: about US$2.72 on Nano Banana 2.1 at 1K, plus any you redo.
4. `npm run art:gemini -- --style` makes three samples first (the Warden's hull, grass and a tree). Look at them in `tools/gemini_raw/` and `assets/gemini/`; run it again until you like them.
5. `npm run art:gemini` makes the rest, sending the three samples with every request so the set matches. Redo any with `--only warden,grass1`. `--process` cuts everything out again for free. `--model gemini-3-pro-image` uses Nano Banana Pro ($0.134 an image).

Gemini can't make transparent images, so the prompts ask for a flat background that the script cuts out. Solid things go on magenta; fire, flashes and white smoke on black, where brightness becomes opacity; dark smoke and tread prints on white. Hulls are drawn pointing up in plain grey, then turned round and recoloured like Kenney's. Ground tiles have their edges blended so they repeat without a seam. Everything is shrunk to the game's sizes (hulls 128 px, tiles 128 px, explosions 256 px). The script writes `assets/gemini/manifest.js`, the list of finished images the game reads.

## Sound and music

**Recorded sound effects** (22 Nov 2026, Settings: **Sound effects**, the default). All 54 effects were made with ElevenLabs' sound model (SFX v3), from the prompts in `assets/sounds/ELEVENLABS_PROMPTS.md`: guns, hits, props, Mayhem abilities, weather and map ambience, Harvest Night's cues, and loops for the engines, tracks, wind, rain, storm and river.

- **How they were picked:** `tools/elevenlabs_sfx.mjs` made four takes of each (228 in all, counting the remakes: about 4,800 of the 40,000 monthly credits on the Starter plan) and picked one by measuring, not listening. It checks clipping, loudness, silence, how fast a hit lands, whether it dies away, how steady a loop is and whether its ends meet, and brightness against what the sound should be. A take unlike the other three loses points too, since it's likeliest to be off the brief. Sounds heard all the time keep their two best takes, so repeats differ. `tools/sfx_takes/report.md` lists every take's numbers and the reasons. The machine gun, the Brute's stamp and the shield were remade with sharper prompts after the first round measured badly.
- **In the game:** `assets/sounds/sounds.js` holds the 63 chosen takes as MP3 inside a script (2.7 MB), because a double-clicked page can't fetch files. They're decoded when the audio starts. Each is trimmed of silence and brought to a loudness for its kind (shots, booms, swells, chimes, loops). Every play varies pitch by up to 3% and level a little.
- **What changes:** every one-shot effect plays its take; wind and the river, rain and the storm (wind and a hurricane's roar) play their loops at the old levels; birds, the town bell, owls and, at night, a far-off battle play their takes. The music is covered below.
- **Engine sound: Recorded** plays the engine loop (light and medium tanks have one, heavies and tank destroyers another) and the track loop, faster and louder as you speed up. It isn't the default; Soft hum still is.
- **Synthesised** brings back the old sounds below. If `sounds.js` is missing, the menu says "Recorded: not made yet" and everything is synthesised.
- **Remaking them:** `npm run sfx` makes any missing takes and picks again; `node --env-file=.env.local tools/elevenlabs_sfx.mjs --only pen,mg` remakes some; `npm run sfx:pick` picks again for free. The ElevenLabs key is in `.env.local` (made by `npx @elevenlabs/cli onboard`; keep it private, and never put the key in code). `npm install` first; the game itself needs no install.
- **Listen to them:** the numbers can't tell a good gunshot from a bad one. Swap any pick by copying another take from `tools/sfx_takes/` over it and running `npm run sfx:pick`, or say which ones and I'll remake them.

**Recorded music** (22 Nov 2026): three tracks Jacob made with Suno, as MP3s in `assets/music/` (10 MB in all):

| Track | Plays | Length |
| --- | --- | --- |
| Workshop at Dusk | the garage and menus | 2:20 |
| Iron Weather | battles and replays (Battle music: **Iron Weather**, the new default) | 2:36 |
| The Yield Comes at Night | Harvest Night, whatever the battle style | 2:29 |

- **How it plays:** each loops through an `<audio>` element, which a double-clicked page may load and which streams rather than sitting decoded in memory. A track fades in over about half a second and the last one fades out. A battle starts its track from the top; the garage's carries on where it left off.
- **Volume:** set from each track's measured loudness, so all three sit at -30 dB at Music: Normal, under the effects. Quiet halves it, Off and Sound off fade it out, and pausing the game or hiding the tab pauses it. In battle it rises a little with the fight: 75% when calm, 100% in a fight.
- **The old music:** the synthesised styles (Action, March, Synth, Calm) are still under Battle music, and Random picks from all five. Saves still on the old default, Action, moved to Iron Weather once; a style you had picked yourself is kept. The garage plays Workshop at Dusk whenever the file is there.
- **Adding or replacing a track:** put the MP3 (or WAV) in Downloads under the same title, then run `node tools/music_convert.js`. Suno's MP3 is copied as it is; a WAV is encoded at 128 kbps. Either way the track is measured and `assets/music/music.js` is rewritten. A new track needs a line in that tool's `TRACKS` and a place to play.
- **Rules:** Suno music must be disclosed on Steam as AI-made. Keep each track's prompt and download date.

**Synthesised sounds** (the original set, Settings: Sound effects: Synthesised):

All synthesised with Web Audio: no audio files, and the music is original. Nothing in the battle code makes a sound; the renderer and main loop pass on what is happening.

- **Guns by size:** a sharp crack for light tanks' guns, a boom for the mediums', a deep boom with a long rumble for heavies and tank destroyers, a huge one for the Leviathan; the machine gun rattles and the flamethrower roars.
- **Hits:** penetrations crunch and clang, ricochets whine (never twice the same pitch), non-penetrations clank, and explosions boom with debris rattling down after.
- **Engines:** your tank (or the one you follow in a replay) has an engine that rises with throttle and speed, and track clatter that speeds up as you do. It sits well under the guns and hits. The nearest other tank you can see has a quieter one. Five styles (Settings: **Engine sound**; picking one in the garage plays a short rev):
  - **Soft hum** (the default): a warm note an octave up, rounded off, with quiet clatter;
  - **Deep rumble:** a low chug at the engine's firing rate that turns into a growl at speed, with a little hum under it;
  - **Muffled:** the classic engine as if heard from inside the hull;
  - **Classic:** the original raw buzz (saw and square waves, bright clatter);
  - **Tracks only:** just the clatter. **Off** silences engines and nothing else.
- **Props and water:** wood crunching and splintering, a shed collapsing, a hay bale's rustle, a splash.
- **Ambience** per map, quietly: wind everywhere, birds over the fields, running water as you near the river at Otterbrook, a distant bell in Vellmarch, owls at Thistledown Farm, a stronger wind in the quarry.
- **Music:** a calm garage theme (D major, 84 beats a minute: a pad, a plucked arpeggio and a soft bass, eight bars round), and battle music in four styles (Settings: **Battle music**). Every style is eight bars round and rises with the fight in four layers:
  - always;
  - enemies spotted within 1,000 px;
  - shooting near you in the last 6 s;
  - your health under 35% or your base being captured.

  Layers fade in and out over a second or two. A short chime marks your victory or defeat. The styles (`BATTLE_STYLES` in `src/audio.js`):
  - **Action** (the default since 20 Nov 2026): E minor, 132 beats a minute. From the start, a kick, snare and hats and a chugging saw bass, with a cymbal crash every four bars. Then power-chord stabs on a dotted rhythm through a soft-clipping drive, and 16th hats. Then a brass tune and tom fills. Then a racing arpeggio and a double kick.
  - **March:** C minor, 108. From the start, a marching snare (accents and ghost notes), timpani and a tuba. Then a bass drum on the beat, cymbals and brass chord hits. Then a brass fanfare. Then a snare roll and the fanfare an octave up.
  - **Synth:** A minor, 124. From the start, a four-on-the-floor kick, a rolling off-beat bass and claps. Then open and closed hats. Then an arpeggio and a pad. Then a lead tune and a snare roll into every fourth bar.
  - **Calm:** the first battle theme (D minor, 112), which Jacob found too peaceful. It has only a pulsing bass and a kick until enemies show up, then snare and hats, brass-like stabs and toms, and a racing arpeggio.
  - **Random:** a different style each battle, never the same one twice running.
- **Weather:** rain (a hiss with a patter on top), a storm's wind rising and falling with the gusts, thunder after each lightning flash (later and quieter the further away it struck), and a hurricane's roar and howl, louder the closer it is to the camera. At night the fields and towns get owls instead of birds (the crickets were removed: their steady high tone came across as a squeal). Rain was made 30% quieter on the evening of 20 Nov 2026.
- **Settings:** **Sound** (on or off, as before: off silences everything, music and weather included), **Sound effects** (Recorded or Synthesised), **Music** (On, Quiet, Off), **Battle music** and **Engine sound** (above), in the garage and the pause menu. `?silent` never sets up audio at all.

## Low gravity

Pick **Rules: Low gravity** in the garage, and a **Jump time**: 0.8, 1.0, 1.2, 1.5, 2.0 or 3.0 s (3 s by default; it was 1.2 s, and saves still on 1.2 s move to 3 s once). It works in every mode. Everything not listed here (armour, spotting, capture, the zone) is as in Standard. The numbers live in `LOW` in `src/sim.js` and `HEIGHT` in `src/map.js`.

- **Driving.** Top speeds, forward and back, are 1.6× Standard for light tanks, 1.45× for mediums, 1.35× for tank destroyers and 1.25× for heavies: Kestrel 246 px/s, Warden 145, Stalker 115, Bastion 81. Tanks reach top speed in about 0.6 s and stop in under 0.3 s (Standard: 0.8 s and 0.4 s). Hulls turn 20% faster, so the quick tanks still get round corners. The aim circle blooms by the share of top speed you're doing, as in Standard.
- **Jumping.** `Shift`, or JUMP on touch. Every class but heavies can jump, but not with broken tracks.
  - **Height:** a parabola that peaks at 60 px halfway through the jump, whatever the jump time.
  - **Speed:** the tank flies on at the velocity it had at take-off. A jump adds no speed, and throttle and steering can't change the path until it lands. The hull and turret still turn. On landing, the tracks keep the part of that velocity that lies along the hull.
  - **Cooldown,** counted from landing: 4 s for light tanks, 5 s for mediums and 6 s for tank destroyers. The HUD shows it under your health and reload, and as a ring on the JUMP button.
- **Heights and hits.** A tank is 18 px tall, and a shell flies level at the height it was fired from.
  - **What a shell hits:** a tank only if the tank is within 18 px of the shell's height when the shell reaches it. So a shell fired from the ground passes under a jumper. In a 3 s jump the tank is clear of it from 0.25 s after take-off until 0.25 s before landing (0.1 s at each end of a 1.2 s jump).
  - **From the air:** a jumper's shells fly over tanks on the ground, so in the air you can only hit other jumpers near your own height. Two tanks that jump together can trade shots near the top of the jump. Flames follow the same rule.
  - **Obstacles:** buildings are 30 px tall, rocks 20 and stone walls 12. A shell or a tank higher than that passes over.
  - **Aim marker:** it turns pale blue and reads "Can't hit: too high" (or "too low") when the shell would miss on height. That allows for where the target will be in height when the shell gets there.
- **Collisions.** Tanks 18 px or more apart in height pass over each other. Closer than that, they collide as on the ground, with the same ram damage (`ram()`, from their relative velocity), and the impact bends an airborne tank's path, the two sharing momentum by weight. Two tanks that jump into each other meet at about the same height, whether rising or falling.
- **Landing on top of something.**
  - **Buildings, rocks, walls and wrecks:** a tank that comes down on one lands on top. It then slides off at 160 px/s to the nearest open ground, preferring the way it was going (no teleport), and drops to the ground on the way.
  - **Side hits:** a tank in the air that hits the side of something taller than its current height is stopped by it, as on the ground.
- **Landing on a tank** hurts both: the one underneath through its top armour, the one coming down through its bottom armour. Then the faller slides off beside it.
  - **Impact speed:** v = √(vz² + (½ vh)²), where vz is the closing speed in height and vh the horizontal relative speed.
  - **Total damage:** 0.12 × (m₁m₂ ÷ (m₁ + m₂)) × (v − 30), with masses in tonnes. Each tank's share is the other's mass ÷ (m₁ + m₂), so the lighter one takes more, as in ramming.
  - **Plates:** each share is multiplied by clamp(1.2 − plate ÷ 60 mm, 0.2, 1) for that tank's plate. Plates under 12 mm let it all through; 60 mm and over stop four fifths.
  - **Example** (from the formula): a Lancer at full speed landing on a still Kestrel at the end of a 3 s jump deals about 65 and takes 37. From a 1.2 s jump it's about 144 and 82. Every jump peaks at 60 px, so longer jumps come down slower (80 px/s at 3 s, 200 px/s at 1.2 s) and crush less.
  - **Teammates** take no damage.
- **Top and bottom armour** (about 35% and 30% of the side, in every tank's `armour` in `src/data.js`). They only matter for landings.

  | Tank | Top / bottom (mm) | Tank | Top / bottom (mm) |
  | --- | --- | --- | --- |
  | Kestrel | 7 / 6 | Harrier | 10 / 8 |
  | Marten | 9 / 8 | Vespid | 9 / 8 |
  | Warden | 16 / 14 | Sentinel | 21 / 18 |
  | Lancer | 14 / 12 | Pyre | 23 / 20 |
  | Bastion | 28 / 24 | Monolith | 37 / 32 |
  | Ironside | 31 / 27 | Bulwark | 53 / 45 (77 / 66 until 25 Nov 2026) |
  | Stalker | 14 / 12 | Tempest | 21 / 18 |
  | Hammer | 18 / 15 | Leviathan | 21 / 18 |

- **Bots.**
  - **Dodging:** they jump over shells they see coming, if the shell has been flying long enough for them to react: Easy 0.4 s, Normal 0.25, Hard 0.15, Insane 0.08. The chance is 20%, 45%, 70% or 85%, judged once per shell. They ignore machine-gun rounds.
  - **Other jumps:** now and then, while a loaded gun is on them and they're reloading anyway, and while charging a target 120–450 px away at speed.
  - **Where they land:** Normal and up only make those other jumps when they'll come down on open ground away from other tanks. Nobody jumps out of the free-for-all zone.
  - **Holding fire:** they hold fire when their shell would pass over or under the target. Easy judges by where the target is now; Normal and up by where it will be when the shell arrives, so they're ready for a jumper as it lands.
  - **Heavies** never jump.
- **Replays** record each jump at the step it happened (it isn't listed as an order). Low-gravity checksums include every tank's height.

**Measured** with 1.2 s jumps, the default then (the 3 s comparison follows the table). 100 bot battles per tier, Normal against Normal, compared with Standard on the same seeds. Duels are 300 1v1 mixed battles per tier, the cleanest test of class balance.

| | Tier I low gravity | Tier I Standard | Tier II low gravity | Tier II Standard |
| --- | --- | --- | --- | --- |
| Median length, draws | 2:55, 0 | 2:56, 1 | 2:53, 0 | 3:00, 0 |
| Unplanned direction changes a minute | 4.5 | 4.0 | 3.9 | 3.5 |
| Unstick moves a battle | 4.0 | 4.7 | 4.3 | 5.4 |
| Tanks that barely moved | 0 | 0 | 0 | 0 |
| Hit rate | 50% | 55% | 72% | 74% |
| Jumps a battle (over shells) | 15.6 (54%) | — | 9.9 (43%) | — |
| Duel win rate: light, medium, heavy, TD | 13, 41, 74, 72% | 13, 42, 75, 71% | 17, 50, 66, 58% | 19, 44, 69, 61% |

Per 100 tier I battles there were 19 landings on a tank and 52 on a roof or rock. Ramming and crushing together were 0.7% of all damage (0.3% in Standard).

**Difficulty in low gravity** (100 battles each, sides swapped, both tiers): Normal beat Easy 78–21, Hard beat Normal 88–12 (74–26 in Standard on the same seeds) and Insane beat Hard 70–30. Jumping well is worth a lot.

**1.2 s against 3 s jumps** (same seeds and bots for both, Normal against Normal: 100 battles per tier, 300 one-on-one duels per tier, and 100 battles per difficulty pairing):

| | 1.2 s | 3 s |
| --- | --- | --- |
| Jumps a battle, tier I / II | 15.7 / 10.1 | 8.3 / 6.9 |
| Share of jumps over a shell, tier I / II | 57% / 41% | 34% / 21% |
| Hit rate, tier I / II | 49% / 71% | 53% / 73% |
| Landings on a tank per 100 battles, tier I / II | 24 / 11 | 17 / 9 |
| Median length, tier I / II | 2:51 / 3:10 | 2:46 / 3:00 |
| Duel wins against other classes, tier I: light, medium, heavy, TD | 2, 45, 82, 74% | 4, 40, 81, 79% |
| Normal against Easy, Hard against Normal, Insane against Hard | 89–10, 91–8, 87–13 | 93–7, 82–18, 76–24 |

Long jumps rise slowly, so bots clear fewer shells and jump about half as often (a jump also keeps them in the air for 3 s, cooldown aside). Each difficulty still beats the one below. The duel figures here count only battles between different classes, so they differ from the table above.

## Weather and time of day

Pick **Weather** and **Time of day** in the garage (and in the replay list's bot-battle form). Both start on **Random**, which is settled when the battle starts, so the replay records what was actually played. They apply to team battles and free-for-all; Harvest Night has its own night and lighting, so it ignores both. The pause menu, the results, the replay list and watch links (`&weather=storm&time=night`) show them, and a badge in the top bar shows the weather (in a storm, an arrow the way the wind blows and how much it changes top speed right now). The numbers live in `WEATHER` and `STORM` in `src/sim.js`.

| Weather | Random picks it | View range (every tank) | What else |
| --- | --- | --- | --- |
| **Clear** | 30% | as normal | Nothing: exactly the old battle |
| **Rain** | 25% | ×0.9 | Rain streaks and splashes, darker wet ground |
| **Fog** | 20% | ×0.6 | Drifting fog banks, thickening out to your view range |
| **Storm** | 15% | ×0.85 | Rain and wind; lightning and thunder every 8–20 s |
| **Severe storm** | 10% | ×0.8 | Stronger wind, lightning every 5–12 s, and one or two hurricanes |

| Time of day | Random picks it | Looks |
| --- | --- | --- |
| **Day** | 40% | As always |
| **Dawn** | 20% | Warm, low light from the east; shadows 2.6 times as long, falling west |
| **Dusk** | 20% | Redder light from the west; long shadows falling east |
| **Night** | 20% | Dark blue. Every tank you can see has a light beam along its gun and a pool of light round it; the bases have lamps; muzzle flashes, hits, explosions, burning wrecks and flamethrowers light their surroundings |

**View range.** Weather multiplies every tank's view range the same way, yours and the bots', and everything reads it from one place (`viewOf` in `src/sim.js`): spotting, the bots' judgement of ranges (sneaky shots from beyond your view, dodging shells they can see), and the fog of war, whose circles shrink to match. Proximity spotting (110 px) is unchanged. Time of day has **no** gameplay effect: view range is the same at night (a night penalty could be added later), and tanks, bases and the HUD stay readable.

**Wind** (storms). Each battle has a wind direction. Every 2 s a new gust sets its strength (55–100%) and swings the direction by up to 8°, eased in.
- **Speed:** driving downwind raises top speed by up to 12% in a storm and 20% in a severe storm (at full strength, hull lined up with the wind; it scales with how far the hull lines up), and driving upwind lowers it as much. Reversing works the other way round. Measured: a Warden drove 10.4% faster downwind and 10.4% slower upwind in an 87% gust.
- **Push:** a slow or stopped tank drifts downwind, up to 3 px/s (storm) or 5 px/s (severe) for tanks of 18 t or less, less for heavier ones (×18 ÷ mass, at least a fifth), fading out above half speed. A Kestrel drifts about 13 px in 5 s, a Bastion about 4. The push only ever moves a tank onto open ground, so it never shoves one into a building, rock, water or wreck, and it doesn't count as moving for camouflage.
- **Low gravity:** the wind carries a jumper (12 or 18 px/s², less for heavier tanks): a 3 s jump on the spot lands a Kestrel about 50 px downwind, a Hammer about 20.
- **Shells are never blown off course.** It would make aiming unfair and unreadable.
- **Lightning** is light and thunder only: no effect on the battle.

**Hurricanes** (severe storms: one or two, half the time each).
- **Size and path:** 140–220 px across. Each forms in the middle third of the map, as far as it can from every tank's spawn, the bases and the other hurricane, and drifts at its own 20–35 px/s (on team maps it starts north or south, across the lanes). Every 4 s it takes a new gentle turn. Looking 5 s ahead, it steers away from the map's edges and the bases (keeping its centre more than the base's radius, its own and 220 px away, and 450 px more in the first minute), from every spawn in the first minute, and in free-for-all out of the safe circle once that is small. All of it comes from the battle's seed, so replays repeat it exactly.
- **Damage:** 20 a second at the edge, rising to 45 at the centre, four hits a second. It is the battlefield's damage, like the free-for-all zone: no shooter, so nobody gets the kill, the damage, credits or badges for it (Opening Shot and Last Word skip it), and the kill feed says "destroyed by a hurricane". In free-for-all a tank that did a quarter of the victim's hit points still gets its assist heal. Like any damage, it wipes a capturing tank's points, but hurricanes keep clear of the bases.
- **Push:** inside, a tank is swirled round (up to 32 px/s), flung outwards a little (10 px/s) and its hull turned (up to 0.5 rad/s at the centre), all scaled by mass like the wind and only onto open ground. A Kestrel halfway out is moved about 24 px and turned 13° in a second, a Bastion 7 px and 4°.
- **Props:** fences, crates and hay bales inside 80% of the radius are torn apart at once; a shed takes 60 damage a second and comes down after about 7.5 s.
- **Public:** drawn for everyone over the fog (a dark swirl, spiral arms, debris, a dashed red ring and an arrow the way it's drifting), and on the minimap and the send-to map.
- **Bots (every level, since it's the environment):**
  - **Routes** cost more through ground a hurricane covers or will cover in the next 4.5 s (a 50 px grid, refreshed twice a second), and shortcuts may not cut through it.
  - **Positions:** spots in or near a hurricane's path score badly.
  - **Waiting:** a bot about to drive into one waits outside until it has passed.
  - **Getting out:** a bot inside one, or where one will be in the next 2.5 s, drives to the nearest clear spot (preferring one straight ahead or behind, so it needn't turn), shooting on the way. While fighting, it only notices once it's caught.
  - **Measured:** with a hurricane parked on a bot holding 150 HP, 10 of 13 drove out, in 2.2 s on average, and 2 were destroyed by it; with avoidance off, 9 of 13 were destroyed.

**Measured** with `node tools/weather_report.js 60` (60 bot battles per weather, 5v5 Normal against Normal, the three team maps in turn, seeds 50000+):

| Weather | Median length | Draws | Side A wins | Hurricanes' share of all damage | Destroyed by a hurricane |
| --- | --- | --- | --- | --- | --- |
| None (as before) | 2:49 | 0 | 29 of 60 (48%) | | |
| Clear | 2:49 | 0 | 29 of 60 (48%) | | |
| Rain | 2:53 | 1 | 32 of 59 (54%) | | |
| Fog | 3:09 | 1 | 34 of 59 (58%) | | |
| Storm | 3:10 | 0 | 29 of 60 (48%) | | |
| Severe storm | 2:49 | 0 | 34 of 60 (57%) | 0.0% | 0 of 429 deaths |
| Severe storm, bots ignoring hurricanes (`--blind`) | 2:51 | 0 | 28 of 60 (47%) | 2.1% | 3 of 435 |

- **Battles still end.** At most one draw in 60 in any weather. Fog and storms make battles about 20 s longer (fog because tanks have to close in to see each other); clear weather is the same 60 battles as no weather, step for step.
- **Both sides still win about as often:** every side-A share is within the noise of 60 battles (±16 points).
- **Hurricanes are a hazard, not the main killer.** Bots plan round them so well that in full battles they do under 0.1% of all damage; bots that ignore them take 2.1% of all damage from them and lose 3 tanks in 60 battles. The real danger is to a player who isn't watching: 45 damage a second at the centre takes a quarter of a Warden's hit points in under 6 s.
- **Other modes** (`... 40 ffa6` and `... 40 team3`, 40 battles each): free-for-all medians 2:32–2:48 and 3v3 medians 2:37–2:53 in every weather (2:42 and 2:41 without), one draw in 240 3v3 battles, and no hurricane damage to speak of.

**No weather means the old game.** A battle without `opts.weather` (every battle from before, and every old replay and watch link) has no weather state and draws no extra random numbers, so it plays exactly as before; the tests prove it with the standard checksums and by making every weather function throw. Clear weather has no state either. Weather draws its random numbers from its own generator (seeded from the battle's seed), so the same seed gives the same tanks with or without it. Weather battles fold the wind and the hurricanes' positions into the replay checksum.

## Mayhem

Pick **Mayhem** under Rules in the garage. Every tank gets one **active** ability (`Q`, or the button left of FIRE on touch) and one **passive** that always works. The pair is fixed by the tank model, and no two tanks of a class share one. The garage shows your tank's pair, the team lists show everyone's, and your tank panel shows the active's time left or recharge (a bar and seconds) and what the passive is doing.

The map is 3000 × 2000 px and tanks are 40–58 px long, so 300 px is roughly 50 m. The numbers live in `ABILITIES` in `src/data.js`.

| Active | What it does | Lasts | Recharge |
| --- | --- | --- | --- |
| **Afterburner** | Engine power ×5 and top speed ×2. Tracks are 15 times tougher: a hit that would break them does so only 1 time in 15. When it ends, the engine overheats: half speed and slower turning for 4 s. | 15 s | 30 s |
| **Mirage** | Invisible to enemies, even up close and on their minimap, with engine power ×5 and top speed ×2. Your team still sees you, see-through. Firing, ramming or taking damage ends it. | 10 s | 45 s |
| **Bullseye** | Marks one enemy your team can see (it can't already be marked): +50% damage to it from you and your teammates. While it's on, enemies know where you are (you show on their minimap and in their bots' memory). It ends early once your team loses sight of the target. | 10 s | 30 s |
| **Berserk** | +50% to all damage you deal. 15% of your maximum HP is held back while it's on and given back at the end if you survive. You need more HP than that to use it. | 20 s | 30 s |
| **Dash** | Instantly jumps 300 px along your hull: backwards while you reverse, otherwise forwards. It stops short of buildings, rocks and tanks, and doesn't go (or use the charge) if there's no room. Not while your tracks or engine are damaged. | instant | 15 s |

Recharge starts when the ability ends. Every active is ready when the battle starts.

| Passive | What it does |
| --- | --- |
| **Wolfpack** | +20% reload speed, aiming speed and view range for each living teammate within 300 px, up to three (+60%). Nothing in free-for-all. |
| **Scavenger** | Heals you by 25% of the damage you deal. Touching a damaged teammate repairs it by 60% of your usual hit (a shell, ten machine-gun rounds, or a second of flame), once every 10 s. |
| **Phantom** | The moment enemies lose direct sight of you, you vanish for them (other tanks stay visible for 1.5 s). Your Spotted lamp stays lit exactly while you're seen. |
| **Bulldozer** | +75% ramming damage dealt and −65% ramming damage taken. |
| **Deflector** | Cuts the next shot or ram that would take more than 5% of your maximum HP by 30%, then recharges for 15 s. First ready 15 s into the battle. Flames are never big enough to trigger it. |

| Tank | Class, tier | Active | Passive |
| --- | --- | --- | --- |
| Kestrel | light, I | Afterburner | Phantom |
| Marten | light, I | Bullseye | Wolfpack |
| Harrier | light, II | Mirage | Phantom |
| Vespid | light, II (machine gun) | Dash | Scavenger |
| Warden | medium, I | Berserk | Wolfpack |
| Lancer | medium, I | Afterburner | Deflector |
| Sentinel | medium, II | Mirage | Wolfpack |
| Pyre | medium, II (flamethrower) | Dash | Scavenger |
| Bastion | heavy, I | Bullseye | Deflector |
| Ironside | heavy, I | Afterburner | Bulldozer |
| Monolith | heavy, II | Berserk | Bulldozer |
| Bulwark | heavy, II (super-heavy) | Dash | Bulldozer |
| Stalker | tank destroyer, I | Dash | Phantom |
| Hammer | tank destroyer, I | Berserk | Deflector |
| Tempest | tank destroyer, II | Bullseye | Scavenger |
| Leviathan | tank destroyer, II (one huge shot) | Mirage | Phantom |

The damage bonuses multiply: a Berserk tank shooting a target its team has marked does +125%. Berserk and Bulldozer both count on rams. Deflector applies after them.

**Bots** use their actives on their own. Easy hesitates and knows only the obvious uses; Hard and Insane use them all:
- **Afterburner:** to escape, race back to defend the base, catch up with a push, flank, dodge as a light tank under fire, and (Ironside, with Bulldozer) to charge and ram.
- **Mirage:** to slip away when spotted and hurt, and to hide while the gun reloads after a shot, then fire from hiding. Hard and Insane also capture and flank unseen. Outside a fight they hold fire under Mirage unless the shot kills.
- **Bullseye:** on the team's focus target, or on the enemy they're fighting once two of them can shoot it (or it's badly hurt).
- **Berserk:** as the gun comes ready on a target in range, and never when it would leave them under a quarter of their HP.
- **Dash:** the flamethrower and the machine gun jump into range. Anyone spotted and hurt jumps behind cover when one end of the jump is hidden; Hard and Insane also do it under a loaded gun, or as a tank destroyer that has just fired. Slow tanks jump ahead along straight stretches of road.
- **Being marked:** Hard and Insane bots that are marked and in view of two or more enemies back off.

**In the world:** Afterburner leaves a flame trail and Mirage a faint shimmer. Your own team sees a Mirage tank see-through. A marked enemy gets a red target ring for the team that marked it. Berserk glows red, Dash leaves a streak, and Deflector flashes a blue ring. Tank labels show an ability while it's on.

**Replays:** `Q` goes through the same command path as orders, so a replay repeats it at the same step. The replay timeline lists "You used …".

**Balance:** 200 bot battles at Normal vs Normal (tier I and II, half balanced and half mixed teams), against the same 200 seeds under standard rules, with the same tanks in the same seats. "Team win" is how often a tank with that ability was on the winning side; "lift" is that minus the same tanks' rate under standard rules.

| Ability | Team win | Lift (points) | Uses per battle |
| --- | --- | --- | --- |
| Deflector | 56% | +4 | |
| Bullseye | 55% | +4 | 3.1 |
| Bulldozer | 54% | 0 | |
| Scavenger | 52% | +4 | |
| Berserk | 51% | −1 | 1.7 |
| Dash | 50% | +1 | 2.6 |
| Afterburner | 48% | +1 | 1.5 |
| Wolfpack | 44% | −4 | |
| Mirage | 44% | −2 | 1.8 |
| Phantom | 43% | −1 | |

- **No ability dominates.** Every lift is within ±4 points, which is about the noise of 200 battles. The spread in team win mostly reflects the tanks that carry each ability: Phantom's light tanks and tank destroyers win 44% under standard rules too.
- **Battles still end:** 2 draws in 200 (standard rules: 5), and a median length of 2:40 (standard rules: 2:51).
- **One change after the first run:** bots used to hold fire for the whole of a Mirage, and Mirage tanks' teams won only 40%. Now they cloak to cover a reload and fire from hiding.

## Harvest Night

A PvE defence built from the Yield enemy spec (Jacob's design document, kept outside this folder): the Yield, a machine fleet plus the things the Network grows, comes in waves to haul off a farm's harvest. Pick **Harvest Night** as the Mode in the garage, then a **team size** (1 to 7) and a **boss**. AI teammates fill every slot but yours, in the order heavy, medium, light, tank destroyer, medium, heavy, light; your tank takes the first slot of its class (the last slot if its class isn't in the list). The garage's difficulty sets both sides: your team's level runs your bots, the enemy level runs the Yield's director. Tiers work as in team battles. Harvest Night always plays standard rules, so the garage hides Rules and Jump time for it. It hasn't been tuned for the Impossible level: set to Impossible, either side plays exactly as Insane. Mayhem's abilities and low gravity's jumps aren't part of the mode, and a Mayhem bot crashed trying to mark a Yield unit.

**The base** (on Holloway Crossing, its west side, team 0's corner; on [Thistledown Farm](#harvest-night-map-thistledown-farm), the farmyard, placed from the map's anchors):
- **Silos and crates:** three silos (two for a team of 1 or 2) on a concrete pad, 4 crates each, 3,000 HP. A silo at 0 HP spills what is left inside onto the ground.
- **Crates:** a Rusher, Brute or Burrower that touches a loose crate grabs it; taking one out of a silo means standing at it for a second. A carrier drives (at 80% speed) for the nearest north, south or east edge. Kill it and the crate drops; sit within 40 px of a dropped crate for 1.5 s and it goes home.
- **Power:** two generators (one for a team of 1 or 2), 2,500 HP, four floodlights each (400 HP, 300 px of light). A generator or light at 0 HP comes back at 40% after a tank has spent 6 s within 60 px of it. Dashed cables show which lights each generator feeds.
- **Light:** a Yield unit in the light is always spotted, 30% slower and deals 20% less damage. The light also lifts the fog on your screen.
- **Barricades:** six sandbag walls (1,200 HP, 40 px thick) that block movement, shells and sight. When one falls, the nav grid and every flow field update.
- **The repair yard** (the base circle, 150 px): in the lull, tanks inside get up to 25% of their HP back and their modules fixed.

**A night:** a 15 s lull, then seven waves with 20 s lulls between them: probe, probe, raid, event, raid, raid, boss. A wave spawns for up to 90 s and ends when everything it sent is dead or gone (and the boss, on wave 7). Whatever is still out after 150 s pulls back off the map. Each lull's forecast names the next wave and its two biggest roles, with the edge they come from, in the radio and on a card in the middle of the screen.
- **Win:** survive the seven waves and kill the boss. **Lose:** every crate hauled off the map, or every tank down with no respawns left.
- **Respawns:** a destroyed tank comes back at the start of the next wave with 50% HP, twice a night (a team of 1 has three lives). On the last wave, which has no next wave, it comes back 30 s after it went down.
- **Event waves**, one a night: Blackout (every floodlight off), Fog (view ranges at 60%), All edges (spawns from the west too) or Heist (everything goes for the crates, and Bombers, Spitters, Screamers, Sappers and Lurkers can carry as well).
- **Mutation:** each unit that got away has a 50% chance to come back next wave as its elite (up to six a wave).

**The roles.** Every unit is a tank-style body (team 1) with a role, so armour, spotting, shells and ramming work as for tanks. Each telegraphs every attack on the ground before it lands.

| Role | Wants | Attack (telegraph) | Counters |
| --- | --- | --- | --- |
| Rusher | The most isolated tank | Claw lunge, packs of 4 to 6 in a six-slot ring 55 px round the target, never more than two lunges in half a second (short red line) | Stay within 250 px of a teammate; fight from a gap; machine guns and flame; any ram kills one |
| Brute | Barricades, then the front-line tank | 500 px charge along a red chevron line (300 contact + ram, knockback, tracks), slam (pulsing ring) | Step off the line; bait it into a building, wall or rock, where it stuns with its rear vent open (20 mm) |
| Spitter | Silos, then two tanks within 80 px of each other | Acid lob at 250 to 650 px from unlit ground (green circle, the inner ring closes as it lands) | Close the gap; drive out of the circle; spread out |
| Bomber | A tank that has crawled under 10 px/s for 3 s, then the power, the silos, barricades | Stops and blows up within 70 px (pulsing ring, 110 px); 50% chance of a half-power blast when killed (its own ring first) | Shoot it early; keep moving |
| Screamer | The weakest side of the base | A 2.5 s scream (expanding red ring): your tanks within 700 px are revealed for 12 s and up to 6 points of Rushers and Bombers come at the spot | Any hit cancels it (1 s stun); a light tank on picket |
| Sapper | Generators, then lights, then silos, by the darkest route | Drill (ring at its nose) | Guard the generators; kill it on the way in; it hides in a bush below 30% HP |
| Lurker | A lone tank outside the light, side or rear to its bush | One 380-damage harpoon shell (200 mm pen, 300 px) after a white glint, then a burst to the next bush | Move in pairs; stay in the light; turn your front to the glint |
| Shieldbearer | The tank that has dealt the most damage lately | A 70 px blade in front that stops shells (even at the units behind it), shield bash | Flank its 70 mm sides; blasts go round the blade |
| Burrower | The silo with the most crates and fewest guards | Tunnels in unseen and unhittable (tremor trail within 400 px of your tanks), surfaces at the pad's edge through spreading cracks | Keep a tank at home; drive within 150 px of the trail to force it up, stunned |
| Hive seed | Open, unlit ground 600 to 1,000 px out | Flies in, roots for 8 s (green channel ring), then a nest spawns 2 Rushers every 12 s (8 alive at most); its core opens for 1.5 s at each spawn (10 mm, double damage) | Kill it while it roots; burn it (flame does double); shoot the open core |

Elites: 1.25x, gold, +60% HP, +30 mm, 1.5x the points. Rusher elites are an Alpha (its pack 20% faster, lunging together on its signal) or a Drummer (Yield within 250 px 25% faster); a Brute elite is Bloated (an acid trail on its charge, an acid burst on death); a Screamer elite is a Matriarch (a 3.5 s scream to 900 px that calls two packs).

**Bosses** (wave 7; the garage's Boss picks the Reaper, the Bloat, or either by the night's seed). Boss HP is multiplied by the difficulty and team-size rows of the spec. The boss bar shows the phase marks and what it is doing.
- **The Reaper** (14,000 HP; 250 mm header, 110 sides, 70 rear): lines up on a tank and charges a 900 px line after a 1.5 s wind-up (600 damage, knocked aside, tracked; barricades destroyed). Into a building, wall or rock it stalls for 4 s, tyres showing, and its sides take double damage. 60%: it runs the line straight back after 0.8 s. 30%: each charge drops six seed pods (100 HP) that become three Rushers after 6 s. With no tank in sight it walks to the nearest silo and harvests it; with every silo down it comes for the nearest tank.
- **The Bloat** (9,000 HP; 90/70/50): walks for the nearest silo (then the nearest tank), sprays a 250 px acid cone every 6 s (1 s wind-up), slams anything within 80 px. Its three acid sacs (each side and the rear) take double damage and burst after 600 into a puddle. 66%: two Bombers burst from its back every 10 s. 33%: it splits into two half-Bloats with 25% of the HP each, at 45 px/s. Each one bursts into acid when it dies.

**The director** plans each wave in the lull (so the forecast is true) from the spec's budgets (12, 14, 30, 26, 34, 38, and 14 for the boss's escort) x difficulty x team size x 8% a wave. It keeps 30% back as a reserve for the Screamers' calls and for what it reads in the team every 10 s (camping: Bombers, Spitters, Lurkers; spread out: Rushers, Screamers, Lurkers; a strong gunline: Shieldbearers, Brutes; away from home: Burrowers, Sappers, carriers; hurting: one elite fewer and new spawns held back 15 s). Caps: 40% of a wave's points on one role (but always room for one purchase), Rushers in packs, two Hive nests at once (three for 6 or 7), one Shieldbearer a wave below Hard (none for teams of 1 or 2) and two from Hard (one more for 6 or 7), one Lurker and one Screamer for small teams, two new roles a wave, a 20% chance of one surprise group. Groups of 3 to 8 points spawn every 8 to 15 s on an unlit edge out of every tank's view and 900 px from it, on the side their roles prefer. A tension score (damage taken, units near the silos, carriers) pauses spawning above 75 for 15 s and brings the next group forward below 25 for 20 s. Everything comes from seeded generators, so a seed replays the night.

**Your teammates** hold posts round the base in buddy pairs, facing where the Yield is (or the forecast's edge), with one tank at home by the silos and a light tank on picket when there are enough. They take targets in the spec's order (a screaming Screamer, a Bomber near a teammate, a carrier, a rooting Hive seed or a seed pod, a Sapper on a generator, whatever hits a silo, then the nearest), dodge charge lines, acid circles, blast rings, spray cones and puddles after their level's reaction delay (Easy 0.6 s, Normal 0.4, Hard 0.25, Insane 0.15), ram Rushers while reloading, and take jobs: return dropped crates, restore dead power, chase carriers, follow tremors, burn nests, go after the boss once it's seen, and repair in the lull. The new orders: **Guard generators** posts them by the generators, **Hold silos** round the silos, **Hunt carriers** sends up to three after every carrier and crate. All of them go through `game.command`, so replays repeat them.

**The screen.** Top centre: the wave bar ("Wave 3 of 7: Raid", the time, how many are left), your team's order and, on boss waves, the boss bar. Top left: the base panel (crate pips per silo: home, carried, on the ground or lost; silo HP; each generator's HP and its four lights). Nameplates over spotted Yield units (role icon and HP, gold for elites, a crate on carriers, a ring on a screaming Screamer); off-screen arrows with role icons that pulse for a screamer, a carrier or a Bomber coming for you; the minimap shows machines as triangles, grown things as circles, crates, tremors and lit areas. A field note (what a role wants and two counters) slides in the first time you spot each role. The results show the crates saved, waves cleared, team size, the time to kill the boss, damage blocked and kills by role. On touch, auto-aim prefers a screaming Screamer, then a nearby Bomber, then a carrier.

**Look and sound.** Everything is drawn in code: cream-and-rust farm machines with amber eyes and the Network's small white stencil, pale grown things with a green glow, a distinct outline per role (four-rotor cross, wedge with a loader bucket, long rig with a tank, capsule, tripod mast with a horn, drill nose, flat frame with a harpoon spine, curved blade, auger cone, pod and ribbed nest, a combine with a spinning header, a swollen tank on six legs with three sacs). Parts move (rotors, buckets, horns, drills, harpoon spines, reels) and each role has its own death. Every telegraph has its own synthesised cue (rotor whine, stamp, hiss and pop, rising beep, siren, grinding, click, clank, rumble, pulse), plus stings for waves and boss phases and a power-down when a light fails.

**Left out, and why:**
- **The Broodmother, Scarecrow King, Warden and Root:** four more bosses is a lot of code for one night, and a standard night ends at the Reaper. The phase framework (`H.updateBoss`, `phases` in the data) is ready for them.
- **Flares:** only the Scarecrow King needs them.
- **The Murder swarm and its performance gate (spec gate 9):** a particle swarm of hundreds of crows is its own renderer and simulation; the night is playable without it.
- **The garage bestiary:** the field notes cover the same ground in play.
- **The continuous electrical hum of lit areas:** a looping sound needs audio plumbing the prototype doesn't have; a light failing plays a power-down cue instead.

**Changed from the spec** (judgement calls, all in `src/yield/data.js`):
- **Balance knobs:** with the spec's first values, bot teams lost almost every night. `TUNING` scales the Yield's damage and HP (not the bosses') and the wave budgets by enemy level, plus a budget factor by team size. See the numbers below.
- **Loading a crate out of a silo takes 1 s** of standing at it (a loose crate is still grabbed in passing): without it, a pack of Rushers emptied a silo in two seconds.
- **The 40% cap always leaves room for one purchase**, and every wave's budget is at least 3 points, or a team of 1's first waves could buy nothing. Scream calls may send packs of 2 or 3.
- **A Brute's charge adds 10% of the prototype's mass-based ram damage**, not all of it (at 260 px/s and 90 t the full ram killed a heavy outright).
- **Ramming kills a Rusher only when the tank drives into it**, not when a drone bumps into a tank or claws it.
- **Hatched units** (nests, seed pods, the Bloat's Bombers) have a ceiling of 24 alive, don't hold a wave open, and leave when it ends. Nests stay across waves and only spawn during them.
- **Nothing that hurts happens without a telegraph:** a Bomber's death blast, a Bloated Brute's burst and the Bloat's sacs each get a short ring or circle (0.4 to 0.6 s) first.
- **Floodlights can be restored** like generators.
- **Sight:** structures and barricades block sight as well as movement and shells.

**Balance** (`node sidescrape/tools/harvest.js N difficulty size`, bot teams at the garage's matching presets: Normal teammates, Hard ones against Insane). Nights won:

| Enemy level (target) | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Easy (85% or more) | 75% (63%) | 100% (94%) | 100% (95%) | 100% (92%) | 88% (74%) | 100% (81%) | 100% (78%) |
| Normal (55 to 75%) | 38% (36%) | 38% (41%) | 100% (80%) | 38% (34%) | 100% (64%) | 63% (47%) | 50% (29%) |
| Hard (35 to 55%) | 38% (69%) | 38% (44%) | 75% (60%) | 25% (28%) | 38% (28%) | 38% (26%) | 50% (24%) |
| Insane (35% or less) | 25% (56%) | 25% (38%) | 38% (43%) | 0% (0%) | 13% (21%) | 0% (22%) | 0% (16%) |

Each cell: nights won of 8 (crates saved), Reaper finale, seeds 9000 + 7i + 1000 x size, 22 Nov 2026: after the 21 Nov bot changes (the teammates are bots too), with broken tracks repaired in 2 s instead of 3.5 and Hard retuned. Averaged over team sizes: Easy 95%, Normal 61%, Hard 43%, Insane 14%, each inside its target band. **The Hard retune:** after the 20 Nov 2026 rebalance (quicker reloads, longer ranges, 6 s spots) Hard had fallen to 29% (23% before the 21 Nov bot changes; the table before that showed 47%), so Hard's Yield damage went from 0.7 to 0.6 and its wave budget from 0.78 to 0.75 (`TUNING.level.hard` in `src/yield/data.js`). On 16 fresh nights a team size (seeds 40000 on), that took Hard from 35% to 46%. A gentler budget for solo tanks and teams of 7 was tried too, but its effect was inside the noise, so the size factors are unchanged. Single cells swing a lot at 8 nights (one night is 12.5 points): 10 of the 28 cells fall outside their band, Normal for teams of 1, 2 and 4 lowest (38%) and teams of 3 and 5 highest (100%), and Easy for a solo tank (75%). 3 of the 224 nights (Hard, teams of 3 and 4; Insane, team of 7) ran into the 40-minute cap and count as lost. A night takes 0.7 to 23 s headless (four levels running at once).

## Last Stand

Endless waves of bots, each one a level harder than the last. How many can you survive? Pick **Last Stand** as the Mode, then **Teammates**: none (just you), 2 or 4. It plays on the team map you pick, with the garage's weather, time of day and rules (Mayhem and low gravity work too). Only your team's level counts from Difficulty: your teammates play at it, and the waves set their own. Your tank's tier is the battle's tier, so a tier II tank means tier II waves. The garage hides Teams and Tiers for it, because the waves bring their own tanks. The code is `src/modes/laststand.js`.

**Waves** drive out of the enemy base and come for you. There is no base capture and no time limit (a run stops after an hour).

| Wave | 1 | 2 | 3 | 4 | 5 | 6 on |
| --- | --- | --- | --- | --- | --- | --- |
| Level | Easy | Normal | Hard | Insane | Impossible | Impossible |
| Tanks: you + 4 | 2 | 3 | 3 | 3 | 3 | one more a wave, up to 10 |
| Tanks: you + 2 | 2 | 2 | 2 | 2 | 2 | one more a wave, up to 7 |
| Tanks: just you | 1 | 1 | 1 | 1 | 1 | one more a wave, up to 4 |

From wave 7, one tank of the wave is tier II, then one more each wave (tier I battles). Each wave's tanks are the team-battle mix (a light, two mediums, a heavy and a tank destroyer, shuffled), with fresh names and personalities. They don't wait at their lanes' hold points as bots do at the start of a battle. Two rules stop a run stalling now that there is no base to capture:
- **The wave comes looking:** once a wave has been out for 40 s and hasn't seen any of your team for 15 s, each of its tanks with nothing else to do heads for the nearest of yours.
- **Stragglers are marked:** once your team has seen none of the wave for 20 s, its tanks are spotted for your team for 3 s every 10 s, and the radio says so. (A tank destroyer sat in a bush once watched a team for an hour without firing.)

**Between waves** there is a 10 s break, counted down under the top bar, with a ring on the enemy base where the next wave comes from:
- your team repairs three quarters of its missing hit points (alone, all of them);
- teammates destroyed in the wave come back at your base, fully repaired, keeping their names and stats;
- your teammates fall back to the start of their lanes (unless you've given them orders), so the next wave meets them mid-map instead of driving out on top of them;
- the old wave's wrecks are cleared when the next wave drives out (its tanks take their places), so wrecks never pile up or block paths.

**The run ends when you are destroyed**, not your teammates. Leaving ends it there and then (a bot doesn't play it on for you), and so does the hour. The top bar's clock shows how long the run has lasted; the line under it says "Wave 3 · Hard · 4 left" or "Next wave in 7 s", and each new wave gets a banner. The radio and the replay timeline call out every wave.

**Score and bests:** the score is waves cleared, then kills, then damage. The results say which wave you reached and your best on that map with that many teammates (a best for each map and team size, kept in your save as `lastStand`). The pause menu sums up the run so far, and the garage shows your best under Difficulty.

**Credits, badges and the career:** a run pays three quarters of a battle's rates for damage, spotting, blocking and kills, plus 100 a wave cleared, with no victory bonus. With a bot in your seat that is 480 to 580 credits a minute, against about 750 for an ordinary Normal 5v5 (1,070 against Easy), so it is never the quicker road to tier II. Only Giant Slayer, Battering Ram, Chain Reaction, Steady Aim and Opening Shot count in a run (totals like Wrecking Crew or Big Guns would be certain over a long run). A run counts as a lost battle, has its own row (Last Stand) in the career's modes, keeps its own Top Form history, and never sets a career record or a tank's best damage.

**How long a run lasts** (`node sidescrape/tools/laststand.js 64`, Normal teammates, a random tier I tank and team map each run, seeds 5000 to 5063, 22 Nov 2026). The bot in your seat plays at your team's level (Normal) or, standing in for a decent player, at Hard:

| Your side | Bot in your seat | Wave reached (mean) | Waves cleared: 1+ / 3+ / 5+ | Run length: mean (10% to 90%) | Longest |
| --- | --- | --- | --- | --- | --- |
| You + 4 | Normal | 4.3 | 100% / 66% / 30% | 5.7 min (2.6 to 8.6) | 11.4 min, wave 7 |
| You + 4 | Hard | 4.6 | 100% / 77% / 34% | 6.2 min (3.0 to 9.6) | 12.4 min, wave 7 |
| You + 2 | Normal | 3.2 | 91% / 39% / 6% | 5.2 min (2.2 to 8.0) | 10.3 min, wave 6 |
| You + 2 | Hard | 4.0 | 91% / 67% / 17% | 5.9 min (2.0 to 9.2) | 11.5 min, wave 6 |
| Just you | Normal | 2.4 | 72% / 17% / 5% | 4.7 min (1.9 to 8.5) | 12.7 min, wave 6 |
| Just you | Hard | 3.1 | 86% / 39% / 11% | 5.2 min (2.2 to 8.2) | 17.1 min, wave 6 |

A wave takes 60 to 100 s (the first, for small teams, up to two minutes while the two sides find each other). Impossible is the wall: with Normal teammates almost no run clears wave 6. Hard teammates clear a wave more on average (4.95 reached; 32 of 64 runs reached wave 6), but their waves go quicker, so runs are no longer (5.8 minutes). A human who keeps their tank alive better than a bot should go further: the bot drives in like any other teammate.

**Changed from the first brief, and why:**
- **Smaller early waves.** Waves the size of your team ended almost every run by wave 3, because a level a wave is a steep climb. In ordinary 5v5 battles with Normal teammates, a bot in your seat survives 70% of battles against Easy, 35% against Normal and 8% against Hard (the team wins 88%, 43% and 8%). With waves of 3, 4, 4, 5 and 5 (and half repaired) a Hard bot in your seat reached wave 2.8 on average in 4.3 minutes; with the table above, wave 4.6 in 6.2 minutes.
- **Three quarters repaired**, not half (all of it alone): with half, runs were about half a wave shorter, and solo runs reached wave 2.4.
- **Wave 1 is the mode's own** (it replaces the battle's enemy team), so it can be smaller than your team.
- **The two anti-stall rules** above, and teammates falling back between waves.

## Boss Raid

Pick **Boss Raid** as the Mode in the garage: you and four bots against one giant tank, the **Brontide**, on the team map you pick. Destroy it within six minutes. Time running out, or your whole team destroyed, is a defeat. There is no base capture. It borrows Harvest Night's boss ideas (phases by hit points, a warning on the ground before an attack lands), but the boss is a tank, so armour, shells, spotting and hit numbers work as in any battle. Everything is in `src/modes/raid.js`.

**Settings:** the map, Teams (your side's classes), your tank's tier, weather and time of day work as in a 5v5. Difficulty: your team's level runs your four bots, and the enemy level is the boss's (and its escorts'). Boss Raid always plays standard rules, so the garage hides Rules and Jump time. The line under Difficulty gives the boss's hit points and how often a bot team beats it.

**The Brontide** (never in the garage or in a bot battle):
- **Size:** twice a heavy's: 104 × 66 px, 160 t. The art packs draw it with their biggest hull and a thick gun, with a glow round it in its phase's colour.
- **Armour:** 220 mm front and 105 mm sides (×1.25 at tier II), and a 55 mm rear at both tiers. Only tank destroyers and heavies get through the front, mediums need its sides and light tanks its rear: flank it. Every tank gets through the rear for sure, square-on and up to 30° off, even the weakest gun, the Vespid's 85 mm machine gun (sure up to about 49° off; it was 70 mm, sure only to 30°, until 25 Nov 2026); the Kestrel's 95 mm gun is sure up to about 54°. Until 22 Nov 2026 (late) the rear was 70 mm, and 88 mm at tier II, which the Vespid could never get through.
- **Hit points:** 900 per tank on your team at Normal, so 4,500 against five. ×0.85 at Easy, ×1.05 Hard, ×1.2 Insane, ×1.3 Impossible, and ×1.3 at tier II.
- **Main gun:** 220 damage, 260 mm, a 9 s reload (×1.1 at Easy down to ×0.85 at Impossible), aim error 18 px at Easy down to 5 px at Impossible. Top speed 40 px/s; the hull turns 16° a second.
- **How it fights:** it turns to face whoever damaged it last (even unseen: it knows where the shot came from) and drives at them, stopping to fight anything in sight within 700 px. It shoots that tank if it can see it, otherwise the best target in sight. It drives on the nav grid widened by a cell, like Harvest Night's bosses, so it keeps its bulk off walls.
- **It's loud:** out of sight for 8 s, your team hears roughly where it is (your bots head there, and a dashed ring marks the spot on your map), and when it sees nobody it hears your nearest tank. Without this, on Vellmarch both sides could drive past each other unseen and sit in each other's bases until time ran out.

**Phases:**
1. **100% to 66%:** the main gun only.
2. **Below 66%:** it calls two escorts, light tanks at the enemy level, from its base; they keep within about 400 px of it. And a machine gun: a burst of 10 rounds at Normal (8 at Easy, up to 13 at Impossible) every 3.5 s at the nearest tank within 300 px with nothing in between. They're real shells (95 mm, 15 damage a round), so armour, ricochets and hit numbers work as usual.
3. **Below 33%, enraged:** reload ×0.8, 15% faster, turning 25% faster, and an artillery barrage every 9 s (the first 2 s into the phase). A salvo is 4 circles (3 at Easy, 5 at Insane and Impossible) of 80 px radius on the tanks its team can see (leading a moving tank by 0.5 s) or saw in the last 8 s; spare ones box in the first. Each lands 2 s after it appears: 200 damage at the centre (×1.2 at tier II) falling to 30% at the rim, less half the armour facing the blast, on every tank whose hull reaches into the circle. The boss is credited, so hit numbers and kills show as usual. The circles fill in as they close, with an inner ring shrinking to the moment they land, and the HUD says "ARTILLERY: GET OUT OF THE RED CIRCLES" while any are in the air.

**On screen:** the boss bar under the timer (its name, the phase, its hit points, marks at 66% and 33%), a line saying what each phase adds for 5 s after it starts, radio calls, and a warning sound for each salvo. The pause menu describes the boss and its phases.

**Your bots in a raid** (on top of their usual play; your orders override all of it):
- There's no capture and no draw to play for, so your team's commander always pushes (no regroup or stall), and nobody drives off to capture a base or hunt on its own.
- Each bot you haven't given orders heads for a spot round the boss's sides and rear (where your team last saw or heard it) until it can see the boss within 650 px, then fights as usual.
- Fighting it with its front towards them, they move off its front every 7 s (14 s at Easy, 5 at Hard, 4 at Insane and Impossible): to a spot close by if one will do, otherwise round the block to its nearer flank.
- A bot under a barrage circle notices it 45% of the time at Easy, 75% at Normal, 90% at Hard and always at Insane and Impossible, and drives clear (straight ahead where it can: reversing is half speed). Fast tanks get out; heavies and tank destroyers mostly can't in 2 s.

**Results:** VICTORY or DEFEAT, the time to kill, your damage to the boss and your share of your team's, and your best time at that level (kept in this browser, only for battles you've just played). Saved results from the replay list show the same. Credits: damage to the boss pays 40%, because it has about ten tanks' worth of hit points.

**How often a bot team wins** (a bot in your seat, Normal teammates, your tank cycling Warden, Kestrel, Bastion, Stalker and Lancer, tier I, 22 Nov 2026):

| Boss level | Holloway Crossing | Otterbrook Fords | Vellmarch | All three |
| --- | --- | --- | --- | --- |
| Easy | 93% | 98% | 85% | **92%** |
| Normal | 71% | 71% | 55% | **66%** |
| Hard | 48% | 56% | 33% | **45%** |
| Insane | 28% | 23% | 8% | **19%** |
| Impossible | 13% | 5% | 3% | **7%** |

40 battles a cell (Normal and Hard 80: seeds 9100 + 37i and 50000 + 37i). Vellmarch's town is the hardest: short sightlines keep your bots in front of the boss. Tier II (Sentinel, Harrier, Monolith, Tempest and Pyre, Holloway Crossing, 40 battles): Normal 60%, Hard 38%: a little harder than tier I. A raid lasts about two minutes (median time to kill 1:30 to 2:25, longest on Vellmarch), so between bots the time limit hardly ever decides one: one of these 920 raids ran out of time (tier II, Hard). The escorts are light tanks only: in tuning, with mediums allowed too, they out-damaged the boss in phase 2 and a Normal bot team won 35% of 60 raids against the same boss, against 65% with light escorts.

The thinner rear plate (22 Nov 2026, late) changed these little. Each seed was played with the old rear and the new, a Normal boss, the seeds above (9100 + 37i): a tier I bot team won 61% instead of 58% (240 battles over the three maps), and a tier II one 61% both ways (120 on Holloway Crossing, with the Vespid in the rotation). Shoving wrecks made no difference to raids (60% with solid wrecks, 61% shoved; 228 of 240 ended the same way).

**Under the hood:** the battle only tests a shell or a sight line against tanks whose centres are within 40 px of it (`TANK_REACH` in `src/sim.js`). The boss reaches 62 px from its centre, so a raid widens that to 75 px (`game.tankReach`). Ordinary battles keep 40 px and play exactly as before. The boss's own random numbers come from a generator seeded from the battle's seed, so a raid replays exactly.

## Replays and spectating

Every battle you play is recorded. **Replays** in the garage lists your last 20. From there you can:
- **See each battle's details:** for your own battles, whether you survived, your kills and your damage.
- **Watch** a battle, or open its **Results**: the same end-of-battle screen, without watching. Your battles keep a snapshot of their results; bot battles and older replays are played through in the background (under a second) to get theirs.
- **Keep** a replay so a newer battle never replaces it, **Save file** to keep a copy or send it to someone, or **Delete** it.
- **Open a replay file** someone saved. Only what can be checked is kept from the file: its title, its outcome and your line (tank, kills, damage) as plain text and numbers. Its stored results are dropped, so **Results** plays the battle through to get them (since 20 Nov 2026; before that, a crafted file could put HTML into the results screen or break the replay list).
- **Watch a bot battle** from a seed: pick the mode, the map (team battles), teams and each side's level. Leave the seed blank for a random battle.

The results screen also has **Watch replay**. A link like `index.html#watch?seed=70004&teams=insane,easy&size=5&comp=balanced` opens a bot battle straight in the player (add `&map=otterbrook` or `&map=vellmarch` for another map; no `map` means Holloway Crossing; add `&weather=fog&time=night` for weather and time of day; without them it's the old clear day). `tools/compare.js` prints one of these for every battle a level didn't win.

**The player:**
- **Playback:** play and pause (`Space`), back or forward 10 s, or `←` `→` for 5 s. Drag the timeline to jump, or step one frame with `,` `.`. Speeds run from ¼× to 16× (`-` `=`).
- **Camera:** follow any tank from the list, with `Tab`, or by clicking it. Drag or use `WASD` for a free camera, the wheel or a pinch to zoom, and **Map** (`M`) for the whole battlefield. Clicking the minimap moves the camera there.
- **Fog:** none, either team's view, or in free-for-all the followed tank's view (`F`).
- **AI labels** (`L`): each bot's state, its lane, any fake capture, and a line to its target.
- **Events** (`E`): a list of kills, capture progress, team plans, rotations, fake captures and your orders. Clicking one jumps to 3 s before it. The same moments are marked on the timeline.
- **Highlights** (22 Nov 2026), to find video footage fast. **Highlight ▸** (`H`) jumps to the next key moment, 3 s before it, and follows the tank involved; `Shift+H` goes back one. **Highlights** opens the list: best first, or **In order**. Click one to jump there. Gold triangles under the timeline mark them, and the bar says which one you're on. The key moments:
  - multi-kills: 2 or more kills by one tank, each within 10 s of the last (Double kill, Triple kill, Quadruple kill, Quintuple kill);
  - a tank left alone against 3 or more, and its kills after that ("Comeback win" if it goes on to win);
  - aces: a tank's 4th kill of the battle;
  - the first kill, and the final kill or base capture that ends the battle (a capture from 8 s before);
  - the followed tank's kills: whichever tank the camera follows (you, at first, in your own replays);
  - Harvest Night: bosses destroyed, and 4 or more Yield kills within 6 s.
- **How highlights are ranked:** one tank's moments that overlap become one ("Ace. Also: comeback kill."). A comeback win comes first, then aces and big multi-kills, the lone tank's kills, the ending, double kills, the first kill and single kills, with three, two or one stars. A last tank that goes down without a kill gets one star: that happens in most battles. They work for bot battles from a seed and for your own replays: the player's first play-through (the scan) keeps every kill as it happens, so finding them only reads the battle (`src/highlights.js`).
- **What they find:** over 200 5v5 bot battles of every level and tier (the `tools/find_highlights.js` mix), a battle has 3.2 highlights on average (1 to 6) before you follow a tank: the first kill in all of them, the final kill in 98%, a tank left alone against 3 or more in 79% (a comeback win in 1%), that lone tank's kills in 24%, a double kill in 18% and an ace in 9%. None had a triple kill: one tank's kills are rarely 10 s apart or less. The scan only notes each kill as it goes, and finding the moments then takes under 0.1 ms. In the test battle (seed 300016, 5v5 mixed, tier II, Hard against Insane) they find Nox's ace (its 4th kill at 1:51, 5 in all), the first kill at 0:23 and Nox's final kill at 2:25; following Nox adds its kills at 0:33, 1:11 and 1:25.

**How it works.** The battle code is deterministic: seeded random numbers and fixed 1/60 s steps. So a battle is fully described by its starting options plus anything a person did:
- **A bot battle** needs only its options and seed (about 1 KB).
- **A battle you played** adds your controls, stored only on steps where they changed, and every order you gave, with the step it happened on. Your controls are rounded (throttle and steer to 1/100, aim to the whole pixel) before the battle uses them, so playback feeds back exactly the same numbers.
- **Checks:** each replay stores a checksum of every tank's position, angles and hit points once a second. Playback compares them, so a replay that no longer matches is reported at the second it drifts. It doesn't silently show a different battle.

**The same in every browser** (22 Nov 2026, late). The battle code has its own sine, cosine, atan2, exp, arccos and hypot (`SS.util.FM` in `src/util.js`), written in plain arithmetic. Browsers are allowed to differ in the last bit of `Math.sin` and the rest, and they do: Chrome 156 (the Claude app) and Node 24 disagreed, and because a battle is chaotic a one-bit difference grew into a different battle. A bot battle found in Node (an ace: Nox destroying all five) played out in the browser with Nox destroyed at 2:57, and replays recorded in a browser drifted in Node. FM is fdlibm, which V8 uses, so its results are bit for bit Node 24's (checked over millions of inputs): nothing changed in Node, and the browser now matches it. All 18 highlight replays in `media/replays/bots/` give the same final checksum in the browser and in Node. Gate 13 checks FM against Node's Math and that no battle-code file calls `Math.sin` and the rest directly (drawing code still may).

**Your older replays** (recorded before that change) used your browser's own maths, so they play back with it (`legacyOf` in `src/replay.js`; new recordings carry `fm: 1`). Ones from before bots fired once the aim circle fits (about 04:45 UTC on 22 Nov 2026) also play with the old firing rule. Both clips in `media/replays/` (the two Pyres, and the Vespids at 0:18) now play to the end without drifting in the Claude app's browser. In another browser version an old replay may still drift; new ones won't.

**Solid wrecks in old replays** (22 Nov 2026, late). Since wrecks can be shoved, every replay records which rules it was made under (`rev`, now 2). One without it, yours or a bot battle, plays with solid wrecks, exactly as it was recorded: that includes the 18 highlight replays in `media/replays/bots/` (9 of them would play differently with shoving; all 18 still end exactly as they were found) and both clips in `media/replays/`. Watch links and new bot battles use today's rules.

**Old tank figures in old replays** (25 Nov 2026). The [balance pass](#balance-pass-25-nov-2026) changed five tanks and fixed a bot habit, so a replay from before it (`rev` under 2) plays with their old figures (`STATS_BEFORE_REV2` in `src/data.js`) and the old habit (`nearSpots`): the highlight replays, your two clips, and the footage recorder's own shots (`tools/footage/`, marked `rev: 1`), so the YouTube cut still renders the same battles. Checked after the pass: all 18 highlight replays still end exactly as they were found (16 would play differently with the new figures), and both clips play to the end without drifting in the Claude app's browser (148 and 121 checksums).

**Versions.** A replay only plays back on the battle code that recorded it. `src/version.js` holds a fingerprint of the battle code files. Each replay stores it, and the tests fail until it's restamped after a change (`node sidescrape/tools/stamp_version.js`). After an AI or balance change, an old replay of a battle you played will usually drift: the player says when, and the battle up to that point is still right. Bot battles from a seed just play out with the new code.

**What it costs**, from `node sidescrape/tools/replay_cost.js` (12 battles, with a stand-in player whose aim changes every step):
- **During a battle:** about 0.1 µs a step to round and store your controls, plus a 0.2 µs checksum once a second. Playing the same battles with and without a recorder attached differs by 1.5% of the battle code's time. That's 0.17 µs a step, under 0.001% of a 60 fps frame, so it can't cause lag.
- **Memory:** up to about 250 KB while recording a 3-minute battle.
- **When the battle ends:** about 1 ms to pack the replay, and under 1 ms to store it.
- **Size:** about 9 KB per minute of battle, and up to 14 KB a minute if your controls change on every step. That's about 25–70 KB for a battle, so 20 replays use about 0.5–1.4 MB of the browser's roughly 5 MB.
- **In the player:** opening a replay plays it through once for the timeline and checks, about 0.1 s. Jumping backwards replays from the start, at most about 0.1 s, split into 24 ms slices so the page never freezes. At 16× speed the battle code takes about 0.2 ms a frame.

## Tier II

Eight stronger tanks, two per class, bought with credits in the garage (9,000 for the two standard tanks in each class, 12,000 for the special one). "Dev: unlock tier II" in the garage unlocks them all for testing. Take a tier II tank into battle and the battle is tier II: every bot is tier II too, and battles last six minutes instead of five, because tier II tanks are tougher and slower.

| Tank | Class | Health | Armour (front/side/rear) | Gun | Speed | What's different |
| --- | --- | --- | --- | --- | --- | --- |
| Harrier | Light | 1200 | 40/28/20 | 125 mm, 185 damage, 2.9 s | 160 | Fast scout with a useful gun |
| Vespid | Light | 1080 | 35/25/18 | Machine gun: 85 mm, 14 a round (less on plates under 45 mm: rounds over-penetrate, down to ×0.45 at 20 mm), 12 rounds a second, a 40-round belt, then 3.5 s to reload the belt; 815 px range | 154 | Shreds lights, and the sides and rears of mediums; does nothing to thick armour. A part-used belt refills between bursts. |
| Sentinel | Medium | 1350 | 90/60/40 | 180 mm, 230 damage, 4.6 s | 105 | All-rounder |
| Pyre | Medium | 1350 | 100/65/40 | Flamethrower: 304 damage a second out to 260 px in a ±20° cone, 3.5 s of fuel, then 7 s to refuel | 100 | Flames never bounce. Armour cuts the burn: ×(1.1 − armour ÷ 250), between ×0.25 and ×1, and it's hotter close up. Walls stop it. |
| Monolith | Heavy | 1650 | 170/105/60 | 225 mm, 310 damage, 6.3 s | 62 | Thick all round |
| Bulwark | Heavy | 1700 | 250/150/70 | 235 mm, 310 damage, 8.0 s | 46 | Super-heavy armour: no light gun gets through its front or sides. Medium guns get through its sides square on and heavy ones even angled, tank destroyers get through its front, and every gun gets through the 70 mm rear. (280/220 until the balance pass of 25 Nov 2026.) |
| Tempest | Tank destroyer | 1150 | 150/60/40 | 290 mm, 335 damage, 5.5 s | 90 | Accurate sniper |
| Leviathan | Tank destroyer | 1350 | 180/60/40 | 380 mm, 720 damage, 14 s | 58 | One enormous shot, then a very long reload |

**Balance.** I tuned these with bot battles (`node sidescrape/tools/tier_report.js 200 normal 2`: 200 battles, Normal bots, mixed teams), comparing each tank with its class partner. The changes from the first design, and why:
- **Balance pass, 25 Nov 2026:** Bulwark, Vespid and Harrier (and the Kestrel and Bastion at tier I), measured over 8,000 bot battles a round: see [Balance pass](#balance-pass-25-nov-2026).
- **Bulwark:** health 2,100 → 1,800 and reload 9 → 10 s (its team won 60% against the Monolith's 53%). Penetration 205 → 235 so two Bulwarks can hurt each other's sides; otherwise those battles ended in draws.
- **Tempest:** penetration 270 → 290 so a good shot can get through a Bulwark's front, and reload 7.8 → 7.4 s (its team won only 40%).
- **Leviathan:** reload 18 → 20 s (its team won 60% against the Tempest's 52%; now 56% against 51%).
- **Machine gun:** fixed a rounding bug so it really fires 10 rounds a second.
- **Pyre, later** (evening of 20 Nov 2026): reach 230 → 260 px, and 7 s to refuel (was 6) with the same 3.5 s of flame, so the burn went to 304 a second to keep 6,080 damage a minute. Its flames are now drawn all the way to the edge of the cone round your aim, which is how far they burn (before, the puffs slowed and faded at about half the range).
- **Pyre** (20 Nov 2026, too fast and too strong in a player's hands): top speed 110 → 100, reverse 48 → 44, burn 320 → 275 a second, so 7,074 → 6,079 damage a minute at full effect. It's still the hardest-hitting tank up close by far (the next is the Vespid's 3,733). With bots driving it, its team won 41% before and 39% after (Sentinel 43% and 45%, 200 battles); in one-on-one duels with Normal bots it now wins 47% against the Warden and the Lancer and 28% against the Sentinel (60 each).
- **Light tanks** (20 Nov 2026): all 10% faster, forward and reverse, so they're clearly the quickest class: Kestrel 140 → 154, Marten 125 → 138, Harrier 145 → 160, Vespid 140 → 154. With bots driving, their teams' win rates didn't move beyond noise (tier I Kestrel 40% → 38%, Marten 39% → 37%; 200 battles); they deal a little more damage and survive a little less, because they reach the fight sooner.
- **Narrowing the gap to tier I** (one-on-one, same class, 60 duels per pairing):
  - Bastion and Ironside penetration 170/180 → 195/205 mm;
  - Monolith health 1,950 → 1,800 and damage 400 → 380;
  - Harrier health 850 → 800 and damage 110 → 100;
  - Vespid health 800 → 760, and machine-gun over-penetration on thin plates.

  Tier I's own balance didn't move (Bastion and Ironside teams still win 58% and 60%).

**Win rates after tuning.** These are team win rates. With mixed teams, heavies and tank destroyers always sit on more winning teams than lights (tier I is the same), so compare within a class:

| Class | Tank (team won) | Tank (team won) |
| --- | --- | --- |
| Light | Harrier 48% | Vespid 42% |
| Medium | Sentinel 42% | Pyre 40% |
| Heavy | Monolith 41% | Bulwark 55% |
| Tank destroyer | Tempest 52% | Leviathan 52% |

(Re-measured on 20 Nov 2026 after the Blitz-style shots-to-kill rebalance below. Before it, heavies and tank destroyers sat on far more winning teams than lights: Harrier 38%, Bulwark 57%, Leviathan 61%.)

**How bots use them:**
- **Machine gun and flamethrower:** they fire without waiting for a perfect aim. The machine gun only fires at targets it can hurt; the flamethrower drives in to 50–160 px.
- **Ends of battles:** in the all-in near the end, a bot ignores a tank whose sides it can't get through and goes for the base instead. The all-in also starts early enough for the slowest tank to drive there and capture.

**Mixing tiers.** Measured with Normal bots:
- **Teams:** mixed battles are fair between teams, because both get tier II tanks in the same slots. If one side gets one extra tier II tank (5v5, otherwise identical), it wins 62% of 200 battles: a clear edge, but not a walkover.
- **Per tank, in mixed battles (3× tier I + 2× tier II a team):**

  | Class | Damage, tier I → tier II | Kills | Survived |
  | --- | --- | --- | --- |
  | Light | 414 → 930 | 0.29 → 0.72 | 22% → 24% |
  | Medium | 639 → 1,082 | 0.32 → 0.67 | 11% → 14% |
  | Heavy | 1,123 → 1,461 | 0.81 → 1.29 | 34% → 49% |
  | Tank destroyer | 1,267 → 1,788 | 1.07 → 1.62 | 43% → 46% |
- **One-on-one, same class (60 duels per pairing, after narrowing):**

  | Pairing | Tier II wins |
  | --- | --- |
  | Monolith vs tier I heavies | 78–80% |
  | Tank destroyers | 65–77% |
  | Harrier vs Marten | 75% |
  | Harrier vs Kestrel | 93% |
  | Sentinel vs tier I mediums | 82–93% |
  | Pyre vs tier I mediums | 47% (after the 20 Nov 2026 toning down) |
  | Vespid vs tier I lights | 95–98% |
  | Bulwark vs tier I heavies | 95–97% |

  - **Bulwark:** stays nearly immune to tier I heavies by design: they need the rear, or a tank destroyer.
  - **Vespid:** part of its edge is how bots shoot. A cannon bot waits for a settled aim on a fast, circling target and fires only about 10 shots in a 100-second duel, while the machine gun sprays. A person in a Kestrel would do better.

**Draws.** Over 200 battles each, tier II has 2 draws with balanced teams and 5 with mixed (it was 11 and 12 with a five-minute clock). Tier I has none.

## Badges and career

**Badges.** The results screen lists the badges you earned in that battle, each with a small medal and the reason ("Destroyed 4 enemies", "Survived with 62 of 1,000 hit points"). A badge you've never had at that level is marked **New**. Click any tank in the results to see its badges too: bots earn them by the same rules, except Top Form, which needs your own history. Leaving a battle early still counts: badges are worked out from the final stats, after the bot that took over has played it out.

**Career**, in the garage, shows:
- **Averages:** damage, kills, enemies spotted, hit rate (cannons only: a machine gun's rounds and a flamethrower's bursts aren't comparable), survival, win rate, credits and blocked damage a battle.
- **Records:** most damage, kills, enemies spotted and credits in one battle, and your best battle by battle score, each with the tank, mode, date and result.
- **Badges:** every badge, greyed until you earn it, with how many times you've had it at each level, and what earns it.
- **Tanks and modes:** battles, win rate, average and best damage per tank; battles, win rate, average damage and kills per mode.

Medals are bronze, silver or gold for badges with levels; single badges use their group's colour. "3 or more a side" means 3v3 or 5v5. Free-for-all counts as big enough for the "best in the battle" badges, but not for the team-play ones. "How often" is per tank per battle in 60 bot battles of 5v5 tier I (other modes where the badge belongs there); a human who plays well should see more.

| Badge | What it's for | Levels and thresholds | How often |
| --- | --- | --- | --- |
| **Last Stand** (epic) | Winning as the last tank of your team alive | Facing 2 (bronze), 3 (silver) or 4+ (gold) enemies at that moment. 3 or more a side | 0.3% |
| **Clean Sweep** (epic) | Destroying every enemy yourself | 3 or more enemies | 3% in 3v3 |
| **Turnaround** (epic) | Winning after your team was 2 or more tanks down while you were still in it | 3 or more a side | 3% |
| **Giant Slayer** (epic) | Destroying a tank with at least one and a half times your hit points (twice, before the 20 Nov 2026 rebalance narrowed the gaps) | | 0.8% |
| **Battering Ram** (epic) | Destroying an enemy by ramming | | 0.3% (1.3% at tier II) |
| **Heavy Hitter** | Most damage in the battle | At least a quarter of the enemies' combined hit points | 10% (about one a battle) |
| **Watchtower** | Most enemies spotted in the battle | At least 3 and 60% of them (all three in 3v3). Team battles | 6% |
| **Beacon** | Most damage teammates did to enemies you spotted | At least a fifth of the enemies' combined hit points. Team battles | 8% |
| **Thick Skin** | Most damage blocked by armour in the battle | Half (bronze), all (silver) or twice (gold) your own hit points | 2% (8% at tier II) |
| **Wrecking Crew** | Kills | 3 (bronze), 4 (silver), 5+ (gold) | 5% |
| **Big Guns** | Damage for your size | 2× (bronze), 2.5× (silver), 3× (gold) your own hit points | 3% |
| **Chain Reaction** | Quick kills | 2 within 10 s (bronze), 3 within 20 s (silver), 4 within 30 s (gold) | 1.7% |
| **Steady Aim** | Accuracy with a cannon | 10+ shots, 80% (bronze), 90% (silver) or every one (gold) hitting an enemy | 4.5% |
| **Top Form** | Beating your own recent battles in the same tank on battle score | After 10 battles in it: better than 80% (bronze) or 90% (silver) of the last 30, or your best ever (gold). Team battles and free-for-alls are compared separately | about 1 in 5 once you have 10 |
| **Gatekeeper** | Defending the base | 25 (bronze), 50 (silver), 80 (gold) enemy capture points reset | 1.5% (21% in 1v1) |
| **Base Breaker** | Capturing | 30+ capture points in a battle your team wins by capturing | 1% |
| **Opening Shot** | The first kill of the battle | 3 or more a side, or free-for-all | 10% (one a battle) |
| **Last Word** | Destroying the last enemy to win | 3 or more a side | 10% (one a battle) |
| **By a Thread** | Surviving on a sliver | 10% of your hit points or less | 3% |
| **Not a Scratch** | Winning untouched | Survived without losing a hit point, and dealt at least half your hit points in damage | 3.5% |
| **King of the Quarry** | Winning a free-for-all | 4 (bronze), 6 (silver) or 8 (gold) tanks | one a battle |
| **Second Wind** | Healing in a free-for-all | Regained three quarters of your hit points from kills and assists | 3% |

Thresholds live in `SS.awards.T` in `src/awards.js`. A bot tank earns about 0.7 badges a battle in 5v5 and 0.9 in 3v3 and free-for-all; 57% of 5v5 tank-battles earn none.

**Battle score** is what a battle earns in credits without the flat 200 for taking part and the victory bonus: damage, 100 a kill, 60 an enemy spotted, 0.8 per point of damage teammates did to enemies you spotted, 0.25 per point blocked, 2 per capture point, 3 per capture point reset and 100 for surviving. Top Form and the best battle use it.

**How it's stored.** The career is `career` in the same browser save as the rest (`sidescrape.v1`), separate from the 60-battle log, and stays small (about 1–5 KB): running totals, records, badge counts, a row per tank and per mode, and the last 30 battle scores per tank for Top Form. Each log entry now also records spotting and the badge codes, and "Copy my stats" includes them.

**Saves from before the career** start it from what they have. Won, lost and drawn come from the all-time record. Everything else comes from the battle log, which holds the last 60 battles: the career screen says how many older battles count only towards won, lost and drawn. Old log entries didn't record spotting, and the oldest no credits or mode, so those averages only count battles that have them (missing modes count as 5v5). Badges and Top Form start from zero.

**Ramming kills** are recognised from the stats: the victim died with no shell or flame hit at that moment, and the killer had rammed someone.

### Shots to kill and reloads (like WoT Blitz)

On 20 Nov 2026 every tank's hit points, damage and reload were reset so that tier I plays like WoT Blitz tier V and tier II like tier VI: about the same number of shots to kill each class, and Blitz's reload times. Hit points and damage are Blitz's typical values for the class and tier ×1.54, which keeps totals near what they were (credits and badges are worked out from damage). Penetration, armour, speed, aim and view are unchanged by this.

| Tank | Hit points | Damage | Reload | Damage a minute |
| --- | --- | --- | --- | --- |
| Kestrel (I) | 650 → 820 | 85 → 170 | 2.0 → 3.8 s | 2,550 → 2,684 |
| Marten (I) | 700 → 880 | 120 → 215 | 3.0 → 4.8 s | 2,400 → 2,688 |
| Warden (I) | 1,000 → 1,050 | 160 → 245 | 3.6 → 6.9 s | 2,667 → 2,130 |
| Lancer (I) | 950 → 1,000 | 150 → 245 | 3.3 → 6.6 s | 2,727 → 2,227 |
| Bastion (I) | 1,550 → 1,280 | 300 → 310 | 7.5 → 9.4 s | 2,400 → 1,979 |
| Ironside (I) | 1,700 → 1,350 | 320 → 345 | 8.0 → 10.0 s | 2,400 → 2,070 |
| Stalker (I) | 950 → 900 | 330 → 255 | 7.0 → 6.0 s | 2,829 → 2,550 |
| Hammer (I) | 1,150 → 960 | 380 → 345 | 8.5 → 8.2 s | 2,682 → 2,524 |
| Harrier (II) | 800 → 1,120 | 100 → 230 | 2.2 → 4.4 s | 2,727 → 3,136 |
| Vespid (II) | 760 → 1,080 | 14 → 15 a round | (belt as before) | 3,733 → 4,000 |
| Sentinel (II) | 1,250 → 1,350 | 200 → 290 | 3.8 → 6.6 s | 3,158 → 2,636 |
| Monolith (II) | 1,800 → 1,650 | 380 → 385 | 8.0 → 9.0 s | 2,850 → 2,567 |
| Bulwark (II) | 1,800 | 380 → 385 | 10.0 → 10.5 s | 2,280 → 2,200 |
| Tempest (II) | 1,150 | 420 | 7.4 → 7.8 s | 3,405 → 3,231 |

The Pyre (tuned the same day) and the Leviathan (one enormous shot, like Blitz's KV-2) are unchanged.

**Then quicker, later on 20 Nov 2026:** every reload ×0.7 and every shot's damage ×0.8 (the Pyre has its own figures, below), so guns fire more often for a little less, and damage a minute rises about 14%. The numbers now:

| Tank | Damage | Reload | Damage a minute |
| --- | --- | --- | --- |
| Kestrel | 135 | 2.7 s | 3,000 |
| Marten | 170 | 3.4 s | 3,000 |
| Warden | 195 | 4.8 s | 2,438 |
| Lancer | 195 | 4.6 s | 2,543 |
| Bastion | 250 | 6.6 s | 2,273 |
| Ironside | 275 | 7.0 s | 2,357 |
| Stalker | 205 | 4.2 s | 2,929 |
| Hammer | 275 | 5.7 s | 2,895 |
| Harrier | 185 | 3.1 s | 3,581 |
| Vespid | 12 a round, 12 rounds a second, 40-round belt | 3.5 s a belt | about 4,300 |
| Sentinel | 230 | 4.6 s | 3,000 |
| Pyre | 304 a second for 3.5 s, out to 260 px | 7 s to refuel | 6,080 (as before) |
| Monolith | 310 | 6.3 s | 2,952 |
| Bulwark | 310 | 7.3 s | 2,548 |
| Tempest | 335 | 5.5 s | 3,655 |
| Leviathan | 720 | 14 s | 3,086 |

Measured after this step (40 bot battles a setting): 5.6 cannon hits to kill at tier I (5: 44%, 6: 37%) and 4.8 at tier II, still inside Blitz's ranges; Normal-vs-Normal battles last a median 200 s at tier I and 191 s at tier II; from a tank's first damage to its death takes a median 62 s at tier I. Fights didn't get quicker in practice: reloads are shorter, but it takes more shots and guns now reach further. Team win rates by tank stayed even: tier I 42–51%, tier II 43–55%.

**The Blitz reference** (shells to kill, attacker's typical damage against the class's typical hit points; reload times from Blitz tankopedia pages, which can lag the current patch):
- Tier V: lights about 560 HP, mediums 650 (T-34 680, Sherman 650), heavies 820 (KV-1 830), tank destroyers 570. Damage 140 (lights) to 190 (tank destroyers). Reloads: T-34 7.0 s, Sherman 7.4 s, KV-1 9.7 s, StuG III G 5.7 s, Pz.Sfl. IVc 7.0 s. Medium against medium takes 4.1 shots; light against heavy 5.9.
- Tier VI: lights about 730 HP, mediums 840–1,000 (T-34-85 930, Cromwell 1,000), heavies 1,050, tank destroyers 750. Damage 150 (lights) to 280 (tank destroyers). Reloads: T-34-85 7.0 s, Cromwell 4.9 s. Medium against medium takes 4.7 shots.

**Measured in bot battles** (40 a setting, cannon kills):
- Tier I: 4.5 cannon hits to kill on average (3: 6%, 4: 50%, 5: 34%, 6: 9%), was 5.6; heavies take 5.4, lights 3.9. Blitz tier V: 4 to 6.
- Tier II: 4.0 on average (2: 7%, 3: 23%, 4: 33%, 5: 30%), was 4.7. Blitz tier VI: 3.5 to 5.
- Battles between Normal teams still last about three minutes (median 176 s at tier I, 183 s at tier II); from a tank's first damage to its death takes a median of 60 s at tier I.
- Classes are much more even. Team win rates with mixed 5v5 teams, 200 battles: tier I lights 45%, mediums 44–46%, heavies 49–52%, tank destroyers 50–54% (before: lights 37–40%, heavies 58–61%); tier II in the table above. Tier II battles end in a draw a little more often (14 of 200, was 7).
- Giant Slayer now needs a victim with one and a half times your hit points (was twice), since the gaps between classes are smaller.

### Balance pass (25 Nov 2026)

Measured with `node sidescrape/tools/find_highlights.js 8000 --seed 400000 --json <file>`: 8,000 bot battles, 5v5, with random levels, lineups, maps and tiers, the same seeds in every round. A tank's **edge** is how often its team won, minus how often its levels predicted (so a strong level doesn't flatter its tanks), in points. One standard error is about ±0.8.

| Tank | Change | Edge before | Edge after |
| --- | --- | --- | --- |
| Bulwark (II) | Front 280 → 250 mm, sides 220 → 150 mm (roof and belly 77/66 → 53/45, still about 35% and 30% of the side), health 1,800 → 1,700, reload 7.3 → 8.0 s | +7.7 | +1.6 |
| Vespid (II) | Machine gun penetration 70 → 85 mm, damage 12 → 14 a round | −3.0 | −0.4 |
| Kestrel (I) | Penetration 80 → 95 mm, reload 2.7 → 2.5 s | −2.4 | −0.8 |
| Bastion (I) | Health 1,280 → 1,220 | +2.0 | +1.0 |
| Harrier (II) | Health 1,120 → 1,200, reload 3.1 → 2.9 s | −1.7 | −2.0 |

How it went:
- **Round 1** (Bulwark armour, Vespid, Kestrel and Bastion): Bulwark +7.7 → +3.2, Vespid +0.2, Monolith −2.2 → +0.5 (it shares the tier II heavy slot), Leviathan +2.2 → 0.0. The Harrier fell to −2.8: it shares the light slot with the stronger Vespid.
- **Round 2** (Bulwark health 1,700, Harrier reload 2.9 s): within the noise (+2.8 and −2.7).
- **Round 3** (Bulwark reload 8.0 s, Harrier health 1,200): +1.5 and −2.2.
- **Final** (with the bot fix below, which nudges many battles): every tank between −2.0 (Harrier) and +1.8 (Ironside); the table's "after" column.
- **Checked on battles it wasn't tuned on** (4,000 from seed 300000): every tank between −2.6 and +2.8 (Pyre and Bulwark), against −3.7 to +8.6 before.
- **Battles:** draws 1.5% → 0.5%, median length 144 → 138 s.

Why these levers:
- **Bastion:** the first idea was a thinner front (130 → 120 mm). Angled 30°, that lets a Warden's 135 mm gun through 60% of the time instead of 19%, so "angle it and most guns bounce off" would stop being true. Cutting its health takes the same edge off without changing what it is.
- **Bulwark:** it now feels like a heavy that can be flanked. Light guns still bounce off everything but its 70 mm rear, medium guns get through its sides square on, heavy guns even angled, and tank destroyers through its front. It survived 56% of its battles before (blocking about 1,800 damage each) and 44% after (about 1,000).

Left alone: the **Pyre** (−1.3 to −2.6 in every run; bots don't use a flamethrower as well as players, and it was toned down on 20 Nov for being too strong in a player's hands), the **Harrier** (−2.0 is within the noise of its −1.7 before) and the **Ironside** (+1.8, up a little since the Bastion it shares a slot with got weaker).

**A bot fix found on the way.** With the new figures, one of the test battles (seed 1024) showed a Stalker sitting still for 21 s behind a wreck that blocked its shot. Each time it looked for a firing spot it picked one 22 px away, which already counts as arrived (close spots are reached within 24 px), so it never moved and picked the same spot again. Even the safety net for bots that sit still wanting a shot picked that spot. Now, when a bot looks for a spot with a shot at an enemy something is in the way of, a spot under 30 px away counts as staying put (`SPOT_MIN_MOVE` and `blockedSpot` in `src/bot.js`), so it gives up on that target for a few seconds and moves on along its lane. Applying the same rule to every move a bot makes (stepping back into cover too) took away Impossible's edge over Insane (50% each way instead of about 60%), so it's only for this. It was already in the code: over 200 bot battles the longest such sit was 11.9 s before the balance pass, 21.4 s after it, and 5.7 s with the fix.

**Old replays** play with the old figures and the old habit (see [Replays](#replays-and-spectating)). The difficulty presets' odds were measured again afterwards (see [Difficulty](#difficulty)).

## Fixes from the code review (20 Nov 2026)

The code review (a separate doc) found these, and they're fixed:

- **Mouse buttons.** Firing and lock-on now read the full button state on every mouse event. Holding left and tapping right used to miss the lock-on, and letting go of left before right left the gun firing until the next click. Moves and releases are heard on the whole window, so the aim also follows the mouse over the team list.
- **Replay files** from elsewhere are cleaned before they're stored (see [Replays and spectating](#replays-and-spectating)), the results tables escape every value, and an old bad entry no longer breaks the replay list.
- **Harvest Night** spotting lasts 6 s, as in battles (its copy of the rule had stayed at 1.5 s). It barely changes the nights: over 56 nights a level, Normal won 63% at 1.5 s and 65% at 6 s, Hard 23% and 31%, Insane 15% and 7%, all inside the noise. Its own line-of-fire checks now pass on "what my team can see", so a fair (Impossible) bot learns nothing from hidden units there either.
- **Hidden limits.** The key for two touching tanks no longer mixes pairs up from 100 tanks (the stride was 100). The margin used to find which tanks a shell or sight line might hit comes from the biggest tank in the data, never under the 40 px it was. Battles play out exactly as before.
- **Orders panel.** It refreshes every 0.4 s while open but now rewrites a part only when it changes, with clicks handled once per part. A click that spanned a rebuild used to be lost.
- **Phones.** The battle canvas is the visible height (100dvh), and the renderer and the touch controls read their size from the canvas itself. With the address bar showing, the picture used to stretch and touches drifted off FIRE and the sticks. The touch buttons (and the team list) also keep clear of notches and the home bar (the safe area).
- **Sound.** Long noises (explosion tails, thunder) play out in full: the 2 s noise sample loops instead of stopping dead. Music layers that are off and faded out get no notes, instead of hundreds of silent ones a second.
- **Treads** scroll with game time: they used to move a 60th of a second per drawn frame, 2.4 times too fast on a 144 Hz screen and still moving when paused.

Also from the review, done on 21 Nov 2026: the bots' distances now follow the longer ranges, and Impossible was retrained (see [Who beats whom](#who-beats-whom) and [Impossible](#impossible)). Still open: splitting the three biggest classes, and putting the project in git.

## What is in it

- **Armour model.** Every tank has front, side and rear armour. Effective thickness grows with impact angle (thickness ÷ cos angle, after 5° of normalisation). Shells ricochet above 70° unless the gun has at least 4× the plate's thickness. Penetration and damage vary by ±10% per shot.
- **Aim marker.** The circle shrinks while you sit still and blooms when you move or turn. Its colour predicts the shot: green will penetrate, amber might, red won't. It also shows the effective armour in mm.
- **Modules.** Side hits can break tracks (2 s immobile, `TRACK_REPAIR` in `src/sim.js`; it was 3.5 s until 21 Nov 2026, which felt too long, and Harvest Night uses the same value). Rear penetrations can damage the engine (half speed for 8 s), and front penetrations the gun (slower reload and worse aim for 8 s).
- **Ramming.** Damage depends on closing speed (above 30 px/s) and both tanks' weight. The lighter tank takes the bigger share, and the tank hitting with its front plate takes 30% less. An Ironside hitting a light tank broadside at full speed deals about 100 and takes about 20. Teammates take no ram damage.
- **Wrecks can be shoved** (22 Nov 2026, late). Drive into a wreck and it moves, just as a tank standing still does: the overlap is split between the two, so a tank pushing head-on moves at about half its speed, and the first touch at speed halves your speed, as it does between two tanks (no ram damage). An Ironside shoves a wreck about 30 px a second. A shoved wreck shoves any wreck it runs into, and stops at buildings, rocks, water and the map's edge, where it stops you too, like a wall. It can break fences and crates on the way. Until then wrecks were as solid as buildings. The bots' path cells follow a shoved wreck, so they still drive round wrecks rather than through them. Harvest Night's wrecks shove the same way, and the Yield's units shove them too (a rooted nest doesn't). Old replays keep solid wrecks (see Replays).
- **Ranges** (longer so you can fight across more of the map): cannon shells fly 1,265 px (950 until 20 Nov 2026, then 1,150), the machine gun reaches 815 (620, then 740) and the flamethrower 260 (200, then 230). Every tank sees 15% further than at first: 485 to 690 px (was 420 to 600). Bots open fire at up to 1,035 px (780, then 940) and keep their preferred fighting distances 15% longer. The camera shows more of the map to match (with the cursor at the edge, 1,320 px sideways and 1,030–1,085 up or down), and the mouse wheel zooms from 65% to 135%.
- **Bots' distances follow the ranges** (21 Nov 2026). Ten distances the bots judge by had been set when they engaged at 780 px: could an enemy see this spot, is a loaded gun pointing at me, which teammates have a shot for crossfire or focus fire, how far a player's favourite square is worth pre-aiming, how far to sit when sneaking, and a gun's reach for Mayhem abilities. They now scale with the engage range (`AI_DIST` in `src/bot.js`, 1.33 times their old values), and so do the weights that trade a target's distance against its health and the team's focus (`TARGET_W`).
- **No shots into cover in front of the gun** (21 Nov 2026). Bots checked the ideal line to the target before firing, but the shell leaves along the gun, aim error included, so every level sometimes fired into a wall right beside itself (Easy in about one shot in 20). Now, if cover stands in the first half of the gun's own line, a bot holds fire and re-aims. For Easy, shots stopped that early fell from 16% of its wall hits to 2%. Its other misses (clipping cover beside the target) are just misses and stay.
- **Easing past parked teammates** (21 Nov 2026). A bot heading somewhere with a stopped teammate ahead and to one side used to give way to it as if it were moving: the throttle was cut, and the turn away could exactly cancel the turn it wanted, so it sat still beside the teammate until its next decision (up to 14 s, sometimes behind a wreck in full view). Now it eases past at reduced speed, turning away, and when it goes round a teammate parked dead ahead it turns fully away.
- **Spotting lasts 6 s** (evening of 20 Nov 2026; it was 1.5 s; Harvest Night follows it too, from the code review fixes the same night): once seen, a tank stays visible to the other team for 6 s after line of sight breaks, so ducking behind a building doesn't hide you at once. It's checked every 0.2 s, and anything within 110 px is always spotted. (World of Tanks on PC keeps a tank lit for about 5–10 s; no confirmed Blitz figure was found.)
- **Vision.** Each tank has a view range, cut by the target's camouflage (and for everyone alike by rain, fog and storms: see [Weather and time of day](#weather-and-time-of-day)). Standing still, sitting in a bush and not having fired recently all add camouflage. Buildings and rocks block line of sight (and on the newer maps, standing crates, hay bales and sheds; water doesn't). The "Spotted" lamp lights when the enemy sees you.
- **Three team maps and destructible props.** See [Maps](#maps). Tanks leave fading track marks on every map.
- **Sixteen tanks in two tiers.** Each tier has two each of light, medium, heavy and tank destroyer. Tank destroyers have fixed guns with an 8–14° arc. Turning costs speed by class: lights lose 8–10% at full lock, heavies 28–32% (`turnLoss` in `src/data.js`). See [Tier II](#tier-ii).
- **Credits.** Every battle pays credits for what you did, item by item, and the results screen shows the breakdown:

  | Item | Credits |
  | --- | --- |
  | Taking part | 200 |
  | Each point of damage dealt | 1 |
  | Each point of damage your team did to enemies you were spotting | 0.8 |
  | Each point of damage your armour blocked | 0.25 |
  | Each kill | 100 |
  | Each enemy you spotted first (once per enemy) | 60 |
  | Each base capture point earned | 2 |
  | Each enemy capture point your hits wiped | 3 |
  | Surviving | 100 |
  | Winning (or first place in free-for-all) | +50% of the total |

  A typical 5v5 battle pays about 1,700. By class, lights earn about 1,400, mediums 1,800, and heavies and tank destroyers 2,000–2,100. Credits buy tier II tanks.
- **Results.** Click any tank in the results, on either team, to see its full battle (damage, kills, hits, penetrations, spots, spotting assist, blocked, taken, ricochets and non-penetrations caused, ramming, capture and defence points, health left) and what it earned.
- **Play-test record.** The garage keeps a win/loss record in the browser. "Copy my stats" copies a per-battle log (mode, difficulty, result or placing, badges) to the clipboard so testers can paste it back to you. **Career** shows badges, records and averages: see [Badges and career](#badges-and-career).

### Bots

Each bot runs a set of behaviours and commits to each decision for a moment, so it doesn't dither:

| Behaviour | What it does |
| --- | --- |
| Advance | Follows its lane. Light tanks and tank destroyers leapfrog between bushes; mediums and heavies stop at a hold point. A bot moves on when it has had nothing to shoot for a while, when its timer runs out, or when the squad pushes. |
| Fight | Shoots with the hull angled (heavies 30°, mediums 22°), leads moving targets, and holds fire when the shot would be red. |
| Reposition | When the shot is blocked, when out of range, or when exposed, it scores about 60 nearby spots (clear shot, range, cover, bushes, crowding, sidescraping corners) and moves to the best. |
| Retreat | Below its health threshold and exposed, it backs into cover and radios that it's hurt. |
| Defend, fall back, go to, hold, follow, roam | Squad orders, your orders, or free-for-all hunting. |

On top of that, depending on difficulty:
- **Memory and blind fire:** the team remembers where it last saw each enemy, slid along its heading for a couple of seconds. Bots keep their guns on that spot, fire the instant you reappear if the gun is already there, and sometimes fire blind at where you vanished. Blind shots are 4–7% of all shots.
- **Unseen fire:** hit from out of sight, a bot stops and turns its front plate towards the shooter. On Hard and Insane it moves somewhere the shooter can't see, and radios the direction.
- **Peek-a-boo:** mediums and heavies find cover spots near where they're fighting, roll out to fire as their reload finishes, and back into cover. They watch your reload: they push while you're reloading and wait while your loaded gun covers their exit. Hard and Insane alternate between two exits, vary the timing, and sometimes poke out to bait your shot.
- **Shoot and scoot:** tank destroyers (and sneaky light tanks) relocate after firing. On Hard they moved after 88% of their shots.
- **Light tank tactics:** they hold fire while unseen in a bush unless the shot kills or you're reloading, and pull back once spotted. On Hard and Insane they snipe from just beyond your view range, and circle a target that can't turn fast enough to follow. That means tank destroyers, or a heavy with broken tracks.
- **Weak-spot aim and crossfire:** Hard and Insane aim where a hit is likeliest to penetrate, and swing round to hit the same target from a second angle.
- **Ramming:** Hard and Insane heavies and mediums ram a nearly dead enemy when the ram alone would finish it.
- **Personalities:** each bot is aggressive, cautious, sniper or opportunist, which changes its ranges, patience and when it retreats.
- **Mistakes:** some engagements on lower levels include a deliberate mistake: overextending, forgetting to angle, or a hasty shot.
- **Danger map:** routes avoid ground that known enemies can see.

**Finishing a battle they're winning** (Easy, Normal and Hard, evening of 20 Nov 2026): when the squad is ahead in tanks and time is running out (all-in), up to two tanks drive for the enemy base to capture it, shooting on the move, and fight normally once within 250 px of the circle, so the last enemies have to come and stop them; a time-out is only a draw. Earlier in the battle nothing changes, and Insane and Impossible keep their own end-game. Together with orders lapsing when you're destroyed, draws in battles where a Normal team's commander ordered "Follow me" and then died went from 10 to 5 in 200 (from 5 to 2 with one side ahead); Normal against Normal stayed at 9 in 200. (Making the capturers drive all the way in regardless was tried and drew more: they sat in the open and lost the fight.)

**Firing once the shot will hit** (22 Nov 2026): Normal and up also fire as soon as the aim circle's radius at the target is no more than a set share of the target's half-width across the line of fire (`fireFit`: Normal 0.75, Hard 1, Insane and Impossible 1.25; Easy keeps the old rule only). Before, a bot waited until its circle shrank to 1.8 times its smallest, 1.5 times its aim time, or 220 px, whatever the target's size, so Insane waited a median 1.5 s after a shot would already hit (69% of the time over a second). Now most sure shots go at once; of the waits left, 87% are the red marker (it waits up to 4 s for an angle that gets through). Over 200 5v5 battles a pairing, Normal beats Easy 81% (was 75%), Hard beats Normal 78% (71%), Insane beats Hard 68% (63%) and Impossible beats Insane 63% (56%).

**Clean shots:** a bot fires only once its gun has been on the target long enough to settle (its aim time counts from when the gun came onto the target, not from when it reloaded), and not if the shell could land in a teammate or a wreck: it checks the line its gun actually points along and both edges of its current aim spread. If that lasts more than 0.6 s it moves for a cleaner line. A replay showed Impossible tanks firing three shells into their own Monolith, including a Leviathan's 900-damage shot, because a tank loaded for a while fired the moment its gun swung round. Shells into teammates and wrecks went from 4.6% of Impossible's shots to about 1% (Insane 1.5% to 0.3%, Normal 3.3% to 1%), and Impossible's hit rate rose from 80% to 84%.

**Base defence:** when our base is being captured and a bot has been sent back, it drives home shooting on the move instead of stopping to fight whatever is on the way, and fights normally once it's within 300 px of the circle. A replay showed four Impossible tanks with defend orders duelling a Bulwark 1,100–1,500 px out for a whole minute while two enemies took their base. Over 120 tier II battles against Normal, Hard and Insane, Impossible's losses by capture went from 4 to 0 with the same win rates.

**Teammates:** a bot steers round a teammate in the way it's going (backwards too, when backing into cover). A teammate converging on it at an angle gets a right of way, so one carries on and the other gives way instead of both shoving, and a stopped teammate in its path (often one holding for the team to catch up) is queued behind, then driven round after 2.5 s. Teammates touching went from 43 s a battle to 11 (Impossible, which keeps its team close) and from 14 s to 6 (Normal), over 30 tier II battles each; win rates between levels didn't change.

Wrecks block the bots' pathfinding (the cells follow a wreck when it is shoved). A bot that sits still for 4 s wanting a shot it can't get takes any spot that gives one, or gives up on that enemy and moves on.

### Squad brain

In team modes each side has a commander that rereads the battle every 2 seconds:
- **Two or more tanks ahead:** push. **Two or more behind:** regroup.
- **Last tank alive:** hold out for a draw.
- **Last 105 seconds (150 on Easy):** the side ahead goes all-in on the enemy base, because a time-out is a draw. That leaves time to drive there and capture with two or three tanks.
- **Base under capture:** on Easy, the nearest two tanks defend, or everyone once capture passes 50%; past 50%, if Easy's own capture of the enemy base is further behind, its cappers turn back too. From Normal up, the commander works out the capture race: how long the enemy needs to take our base against how long we need to take theirs. It recalls every tank that can arrive in time, from any distance, and never fewer than the number of cappers (any hit on a capper wipes its points). Once capture passes 50% and we'd lose the race, everyone goes back. Our own cappers carry on only if they'd finish first. An enemy seen near the base gets one or two tanks sent back early.
- **A lane being overrun:** a tank from a quiet lane moves over to help.
- **Hard:** flanks down empty lanes.
- **Hunting (Normal and up):** when a team is clearly ahead (2 or more tanks more, or the enemy is down to its last tank), it can see no enemy, and it saw one recently, it goes looking instead of driving straight to the base. It picks the freshest sighting, preferring weak tanks, and stops looking for anyone it already failed to find.
  - **Normal:** every free tank drives to where the enemy was last seen.
  - **Hard:** two come from different sides, and with three or more free tanks one carries on to capture, which forces a hiding tank out.
  - **Insane:** as Hard, and it also guesses where you went: further along your last heading, and your favourite firing spots.
  - **Searching:** hunters check the nearest bushes. A deadline (travel time plus 12–18 s) stops them searching forever; then they go for the base.
  - **Overrides:** base defence, your orders and the end-of-battle all-in all come first. While a hunt is on, Insane doesn't rotate or fake captures.
- **Insane:** rotates onto the lane where the enemy is thinnest, but only with two tanks more than they have there. It leaves a picket on every other lane that has no tank destroyer, stays until that lane is clear, waits at least 45 s between rotations, and calls the rotation off the moment the base is threatened. It also sends a fast tank to fake a capture when the enemy is busy far from home, but never while our own base is threatened, never when we have fewer tanks, and never using a defender.

The opening plan works for any team size or mix: heavies take the centre, the first medium pairs with the first heavy, light tanks scout side lanes, and tank destroyers set up behind a light tank. The commander also picks a focus target: never on Easy, half the time on Normal, always on Hard and Insane.

### Commanding your team

Your team runs the same squad brain on Auto; the top bar shows its plan. Your orders override it:

- **Team order:** Push, Hold, Fall back (defend), or Follow me. Follow me forms a wedge behind you, or single file in streets.
- **What Push does** (22 Nov 2026): your teammates skip the waits at hold points and press on in a fight too. They fight at about two thirds of their usual distance (tank destroyers included), don't back off because two enemies can see them, skip hiding while they reload, and only fall back hurt below 15% health. Before, Push only skipped the waits, so in a fight a pushed teammate sat back exactly as on Auto. Over 30 battles each, a minute in, pushed teammates were 47% of the way to the enemy base against 37% on Auto, fought at 471 px instead of 515, and battles ended 26 s sooner. They won 17 of 30 on Normal (Auto 15) and 18 of 30 on Hard (Auto 12). A tank you told to hold still holds. Only your order does this: a push the squad brain decides on by itself (when its team is ahead) is unchanged, so battles of bots alone play exactly as before.
- **Per tank:** a lane (left, centre or right), Push or Hold, or "Send to…", where you tap a spot on the map.
- **Whole team to a spot:** "Send all to…", or `G` at the cursor. They spread round the marker; "Cancel markers" sends them back to their routes.
- **Attack:** the whole team focuses the enemy you're aiming at, for 20 s.

Teammates use the team radio, under the kill feed. They acknowledge orders and call out what they see: "Heavy spotted, centre lane!", "Taking fire from the right lane!", "I'm tracked!", "I'm hurt, falling back". Spotted enemies flash yellow on the minimap.

### Who beats whom

Each level against every other, 21 Nov 2026, after the bot distances were rescaled, two driving and shooting fixes (below) and Impossible retrained: 200 battles a pairing on seeds no tuning used, a mix of 5v5 and 3v3, all three maps, tier I, II and mixed, balanced and mixed lineups, sides swapped every other battle. Each cell is how often the row's level wins (a draw counts half); ±3 to 4 points either way is noise. The diagonal is a level against itself, which should come out about even.

| Level | vs Easy | vs Normal | vs Hard | vs Insane | vs Impossible |
| --- | --- | --- | --- | --- | --- |
| Easy | even (50%) | 25% | 13% | 5% | 6% |
| Normal | 75% | even (53%) | 29% | 19% | 15% |
| Hard | 87% | 71% | even (48%) | 37% | 32% |
| Insane | 95% | 81% | 63% | even (46%) | 44% |
| Impossible | 94% | 85% | 68% | 56% | even (50%) |

Every level beats every level below it, and by more the bigger the gap. Against Easy, Impossible and Insane come out the same (94% and 95%): there's nothing left to win there. What each level does in those battles (the same run, its battles against itself):

| Level | Shots a minute | Hits | Shots into walls | Into teammates | Stuck 4 s or more (a team, a battle) | Idle with no enemy seen |
| --- | --- | --- | --- | --- | --- | --- |
| Easy | 6.6 | 55% | 27% | 0% | 0.5 | 3.9% |
| Normal | 6.2 | 68% | 18% | 0% | 0.7 | 1.0% |
| Hard | 5.8 | 75% | 14% | 0% | 0.7 | 0.9% |
| Insane | 5.7 | 82% | 9% | 0% | 0.7 | 0.8% |
| Impossible | 4.4 | 84% | 9% | 1% | 0.6 | 7.3% |

Accuracy rises level by level, and so does keeping shots off walls. The stuck time includes tanks whose tracks are broken. Impossible sits idle more against itself because both teams wait for each other down one flank. The scripts (`matrix.js`, `wallshots.js`, `stuckdiag.js`) were run from the session scratchpad, not kept in `tools/`.

### Difficulty

Your teammates and the enemy are both bots, and each side has its own level. In the garage, **Difficulty** is either:
- **Presets:** one choice sets both sides. Eleven presets run from Easiest to Impossible.
- **Manual:** set your team's level and the enemy's yourself.

"Bot-only" is how often your side wins with a bot in your seat (5v5 on Holloway Crossing, balanced teams, tier I, 400 battles a pairing; re-measured on 25 Nov 2026 after the balance pass). Your job is to beat it. The garage shows it next to every preset in the list, and in the line under the setting for whatever you pick (Manual too).

| Preset | Your team | Enemy | Bot-only |
| --- | --- | --- | --- |
| Easiest | Insane | Easy | 100% |
| Very easy | Hard | Easy | 100% |
| Easy | Normal | Easy | 90% |
| Comfortable | Hard | Normal | 79% |
| Normal | Normal | Normal | 50% |
| Challenging | Normal | Hard | 21% |
| Tough | Hard | Insane | 20% |
| Very hard | Normal | Insane | 4% |
| Hero | Easy | Hard | 1% |
| Hardest | Easy | Insane | 1% |
| Impossible | Normal | Impossible | 1% |

How the order was chosen:
- **Ordered by the bot-only rate.**
- **Tough comes after Challenging** even though the bot-only odds are about equal (20% and 21%, within the noise of 400 battles): you fight the enemy bots yourself, and Insane ones are much harder to fight than Hard ones.
- **Impossible comes last:** your ordinary Normal teammates against the best bots. Its bot-only odds (1%) are Hero's and Hardest's, but it stays last as the special level: you fight Impossible bots yourself. (It was 3% before the 21 Nov 2026 bot changes and 11% after them. Bots firing once the aim circle fits, on 22 Nov, widened the gaps between all the levels, to 2% for Impossible before the balance pass of 25 Nov and 1% after it.) See [Impossible](#impossible).
- **Developer options:** the other 14 of the 25 pairings are in the list under "Developer testing (not in the main game)": Easy/Easy, Easy/Normal (16%), Hard/Hard, Insane/Normal (90%), Insane/Hard (69%) and Insane/Insane, and every other pairing with Impossible: Easy, Hard or Insane teammates against Impossible (1%, 17%, 40%), and an Impossible team against Easy, Normal, Hard and Insane (99%, 90%, 68%, 57%) or Impossible. Mirror pairings are 50% by symmetry.
- **Old settings:** a garage saved before presets keeps its old pairing (enemy Easy, Normal or Hard with Normal teammates, or Insane with Hard teammates).

**Modes without teammates:**
- **1v1:** you have no teammates, so only the enemy level counts.
- **Free-for-all:** the **FFA bots** choice (22 Nov 2026) picks the bots' levels instead of the difficulty: **All the same** (any one level), **One of each** (every bot a different level, Easy to Impossible, repeating in bigger battles), **Hard to Impossible** or **Easy to Hard** (each bot a random level in that range). The battle summary counts the bots at each level. **Dev: show bot levels** in More options writes each bot's level over its tank.

**Equal levels, 100 bot battles each:**

| Pairing | Median length | Base captures |
| --- | --- | --- |
| Easy vs Easy | 3:08 | 32 |
| Normal vs Normal | 2:56 | 7 |
| Hard vs Hard | 2:40 | 2 |
| Insane vs Insane | 2:18 | 6 |

Higher levels fight faster and more lethally. They aren't more passive, and none of these 400 battles ran out of time except one Easy vs Easy draw.

**What each level does:**

| | Easy | Normal | Hard | Insane | Impossible |
| --- | --- | --- | --- | --- | --- |
| Aim error at 400 px, reaction | 41 px, 0.7–1.2 s | 25 px, 0.3–0.7 s | 17 px, 0.15–0.4 s | 10 px, 0.08–0.2 s | As Insane |
| Memory of where you were | 5 s | 15 s | 25 s | 30 s | 30 s |
| Blind fire | No | Only at a tank that just fired | Yes | Yes | Yes |
| Peek-a-boo, reload awareness | No | Steady rhythm; waits out your loaded gun | Two exits, random timing, baits | Same, plus double peeks | As Insane |
| Shoot and scoot, scouting, sidescraping, danger map | No | Yes | Yes | Yes | Yes, and every class shoots and scoots |
| Circling, sneaky shots, weak-spot aim, ram finishing | No | No | Yes | Yes | Yes, except circling |
| Crossfire | No | Half the time | Always | Always | Always |
| Hunts a hidden enemy when well ahead | No: carries on to the base | Everyone free to where it was last seen | From two sides, one keeps capturing | As Hard, plus guesses where you went | As Insane |
| Deliberate mistakes | 35% of fights | 15% | 5% | Never | Never |
| Insane only | | | | Learns your habits, double peeks, staggered fire, hull wiggling under aim, aim that predicts acceleration, trades HP, lane rotations, fake captures | All of these |
| Impossible only | | | | | The whole team down one flank, staying together, fighting on to 15% health, no random personalities, and never reading a hidden enemy (fixing gaps Insane has) |

**Insane learns your habits.** After each battle the game records where you fired from (in 100 px squares, per map, in your browser). Insane bots keep their guns on your favourite squares when you've vanished, and fire into the busiest now and then. "Forget my habits" in the garage clears the record. It never sees through the fog, and only knows your reload by watching you fire.

Measured over 200 all-bot battles per pairing, with sides swapped every other battle (`node sidescrape/tools/matchups.js 200`):

| Pairing | Win rate | Median length |
| --- | --- | --- |
| Normal vs Normal | 56% | 2:50 |
| Normal vs Easy | 90% | 2:35 |
| Hard vs Normal | 74% | 2:33 |
| Hard vs Easy | 97% | 2:10 |
| Insane vs Hard | 70% | 2:17 |
| Insane vs Normal | 93% | 2:08 |
| Insane vs Easy | 100% | 1:49 |

Each level beats the one below it. The Insane vs Easy row comes from `tools/compare.js insane easy 200` (different seeds); before the base-defence fix Insane lost 5 of those 200 (3 by capture, and 2 wiped out while its tanks rotated across open ground), and now loses none. **Hunting and the slower capture.** Same 200 battles per pairing (seeds 80000+), before both changes and after both:

| Pairing | Wins by capture, before → after | Draws, before → after | Median length, before → after |
| --- | --- | --- | --- |
| Easy vs Easy | 73 → 21 | 9 → 5 | 3:03 → 3:10 |
| Normal vs Normal | 3 → 0 | 6 → 3 | 2:55 → 2:46 |
| Hard vs Hard | 6 → 0 | 1 → 1 | 2:34 → 2:31 |
| Insane vs Insane | 3 → 0 | 0 → 2 | 2:25 → 2:16 |
| Normal vs Easy | 41 → 9 | 0 → 0 | 2:36 → 2:35 |
| Hard vs Normal | 4 → 1 | 0 → 2 | 2:39 → 2:36 |
| Insane vs Hard | 5 → 1 | 1 → 0 | 2:25 → 2:22 |
| Insane vs Normal | 3 → 1 | 0 → 0 | 2:13 → 2:07 |

- **Hunts:** about 250 per 200 battles from Normal up. Hunters find their target about 85% of the time and give up 0–21 times.
- **Win rates:** unchanged within noise.
- **Easy:** with the slower capture alone, Easy vs Easy draws doubled to 19, because fights over the base dragged on and the last tanks lost track of each other. Three fixes brought draws down to 5–7 per 200 (checked on three sets of seeds), with Easy no stronger against Normal or Hard:
  - Easy now pushes up sooner (after 40–60 s, was 55–80 s);
  - it goes all-in on the base with 150 s left (others 105 s);
  - in that all-in, a bot that can see no enemy drives to the freshest sighting from the last 30 s, unless it's already capturing.

Normal against Normal is the same level on both sides, so the 56% is chance: over 600 more battles team 0 won 304 and team 1 won 292, so the map is fair to both sides.

## Impossible

The fifth level, above Insane. It has Insane's hands exactly (aim error, reaction times, angling precision, low-gravity dodging) and the same information as every other bot, so it can only win on decisions. It was found by self-play: analyse battles, add or change behaviours, screen them, tune their values per class, and measure on battles never used for training, until rounds stopped helping.

**What it does differently, as a player would see it:**
- **The whole team goes down one flank together** (a coin toss which). Insane spreads over three lanes (heavies centre, light tanks scouting the flanks, tank destroyers behind them), so the first fight is often the whole Impossible team against the one or two enemy tanks on that flank. Then Insane's lane rotations, base defence and hunting carry on from there.
- **Shoot, then take cover.** After a shot (any gun with a reload of 3 s or more) while it can be seen, it moves to the best hidden spot within about 220 px, and comes back when it has a shot again. Insane does this only with tank destroyers and sneaky light tanks.
- **It stays together**: a tank holds at its next route point while it is more than 200 px ahead of the team's middle tank.
- **It fights on until 15% health** before backing off (Insane: 20-45%, depending on a random personality), and every tank plays its class's values, with no random personality.
- **No circling** of slow targets.
- Everything else is Insane's: peek-a-boo and reload reading, crossfire, flanking moves, sidescraping, weak-spot aim, focus fire, staggered fire, hunting, lane rotations, fake captures, habit learning.

In the garage, Impossible is in Manual for both your team and the enemy, and the **Impossible** preset (Normal teammates against Impossible enemies) is the last and hardest.

**Does it learn as you play?** No. Its values were frozen when training converged, and nothing in the game changes them. The one thing that carries over between battles is Insane's habit learning, which Impossible inherits: your save remembers, per map, where you like to fire from, and Insane and Impossible bots check and pre-aim those spots. That learns about you, not better tactics.

**After the 20 Nov 2026 changes** (longer ranges, cleaner shots, base defence, teammates giving way, the Blitz-style rebalance, then 6 s spots, 10% more range, quicker reloads and the easier levels' end-game capture), Impossible as it was trained, over 120 battles a level (tier I and II, all three maps, sides swapped): Easy 99% (was 96%), Normal 91% (91%), Hard 76% (80%), Insane 54% (70%), and no losses by capture. It still beats the lower levels about as before, but only just edges Insane: the fixes help Insane as much as Impossible, and Impossible's values were tuned for the old ranges and stats. Retraining it with the same self-play screening on the new game should restore its edge.

### Mechanics no better than Insane

The profile (`DIFFICULTY.impossible` in `src/squad.js`) copies Insane's aim error (3.5 px + 0.016 per px), reactions (0.08-0.2 s), angling error (2°), pre-aiming and acceleration-predicting aim, and `JUMP.impossible` in `src/bot.js` copies Insane's dodging. Gate 24 checks that none is better than Insane's, that the profile differs from Insane's only in trained values (just `circle: false`), and that no trained value is a mechanical one. The training tools refuse to tune a mechanical field.

### Fairness rules

**Information.** An Impossible bot uses only what any bot may use: its team's current spotting, the team's memory of where enemies were last seen, what it has observed (the tracer of a shell that hit it, an enemy's reload counted from a shot the team saw), and the public map. It never reads a hidden enemy's position, health, reload or intent. The profile's `fair: true` switches this on, and it also closes the gaps found when auditing the behaviours it inherits from Insane (Insane itself is unchanged):

| Inherited behaviour | What it could read | Impossible now uses |
| --- | --- | --- |
| Squad brain: ahead or behind (push, regroup) | Hidden enemies' current health | The last health seen (full before the first sighting) |
| Hunting: which hidden enemy to look for | Its current health | The last health seen |
| Base defence: how many enemies are capturing | Every enemy tank in the circle, seen or not | The ones it can see, or as many as the capture bar's speed implies |
| Holding fire when something else is in the line of fire | Hidden tanks in the line | Only tanks its team can see |
| "Is the shot blocked?" checks (the 4 s frustration timer, blocked targets) | Hidden tanks as blockers | Only tanks its team can see |
| Aiming, angling and "is a loaded gun on me?" between its four thinks a second | A target's or known enemy's live position for up to 0.25 s after it vanished | Drops it the moment it vanishes |
| Getting out of sight of an unseen shooter | The shooter's live position | Where the tracer came from |
| Shoot and scoot, and facing a target after a move | The target's live position after it vanished | Its last known position |
| Low gravity: is the landing spot clear? | Hidden tanks' positions | Only tanks it can see |
| Free-for-all: prefer an enemy busy with someone else | That bot's chosen target | Where its gun is pointing |
| Mayhem Dash: is the way clear? | Hidden tanks | Only tanks it can see |

Judged fair and kept: shells in flight are drawn for everyone through the fog, so a hidden shooter's tracer shows where it fired from; spotted enemies' broken tracks are visible; the team list shows every enemy's tank and which are destroyed; Insane's habit learning (where you fired from in earlier battles) is about the player, not this battle.

**The leak test** (`tools/fairness_check.js`, gate 24). Two copies of the same battle run in lock-step. At a snapshot, every enemy hidden from the Impossible team is changed in one copy only: moved elsewhere out of sight, given different health, reload, hull and turret angles. Both copies then step on. While everything the team can observe is identical in both, every Impossible bot's controls (throttle, steer, aim point, fire) must be identical too. Once anything observable differs (a hidden enemy is spotted, its shell flies differently, it bumps into someone), the copies may part and that snapshot ends.

**Result:** 120 snapshots (5v5 and 3v3, all four opponents, all maps, tier I, II and mixed, standard, Mayhem and low gravity), 31,908 steps compared with hidden enemies changed: **no leaks**. The same check does catch Insane, whose squad brain reads hidden enemies' health. That only shows at moments where the health matters to a decision before anything observable differs; on 21 Nov 2026, with health changed alone, it showed in 3 of 160 moments across 40 battles, and gate 24 tries those first. Gate 24 runs it on 30 snapshots, with that Insane case to prove it has teeth, plus direct checks that a hidden enemy's health reads as the last health seen and that a hidden tank in the line of fire is invisible to Impossible's shot prediction and line checks until it is spotted.

### How it was trained

No neural network: Impossible is Insane's behaviours plus new ones, each a rule a player could spot, with values per class (and a few per special tank and for the squad brain) chosen by self-play. All of it lives in `IMPOSSIBLE` in `src/squad.js`, with comments; the new behaviours are in the "Impossible" part of `src/tactics.js` and the squad brain.

**Fair trials** (`tools/imp_pool.js`):
- **Mirrored lineups.** Both teams get the same class lineup (the battle option `teamClasses`, unused by default). Every case is played twice with the same seed, sides swapped, so map side and the two teams' tank models cancel out.
- **The space covered.** Opponents Easy, Normal, Hard and Insane; 5v5 (60%) and 3v3 (40%); named lineups (balanced, all heavies, all mediums, all lights, all tank destroyers, 2 lights + 3 TDs, 3 heavies + 2 TDs, 2 mediums + 2 heavies + TD, 2 lights + 3 mediums, and 3v3 equivalents) and random lineups (40%); all three team maps; tier I (50%), tier II (25%) and mixed tiers (25%). 1v1 is measured separately.
- **Objective.** Win 1, draw ½, loss 0, plus 0.05 × the surviving-HP margin (own share of HP left minus the enemy's) as a small tie-break against noise. Per-opponent scores are weighted Easy 0.1, Normal 0.2, Hard 0.3, Insane 0.4, because wins against Easy and Normal saturate.
- **Seeds.** Behaviour screens use 700,000+; tuning a fresh block per comparison from 1,000,000+; the held-out validation set (9,000,000+: 200 cases, 400 battles, per opponent) is never used to choose anything; ablations use 9,300,000+ and the gate 9,500,000+.
- **Throughput.** About 12-20 battles a second on 12 worker threads (the machine was shared); about 170,000 battles in all.

**The loop.**
1. **Analyse** (`tools/imp_analysis.js`): damage, hits and penetrations by class, damage dealt unseen, time spotted, hits taken while reloading, and how each death happened (how many enemies had a shot, whether a teammate was within 400 px).
2. **Add or change behaviours, and screen them** (`train_impossible.js screen`, rounds in `tools/impossible_screens.json`, results in `tools/impossible_screening_log.csv`): each variant against the round's base on the same 400-960 battles, as a paired difference with its standard error.
3. **Tune** (`train_impossible.js tune`, the 25 values in `tools/impossible_space.json`, every comparison in `tools/impossible_training_log.csv`): coordinate search over per-class and per-tank values. Each round visits every value in a seeded random order and plays the current values and each alternative on the same fresh block of battles. The first pass (A) kept anything one standard error ahead; the second (B, the tool's default) needs 1.5 standard errors on the first block, a positive result again on a second fresh block, and 2 standard errors over both. A round that lowers the held-out score is undone. Interrupted runs resume from `tools/impossible_train_state.json`, and every evaluation is cached on disk.
4. **Re-measure** on the held-out set after every round: the learning curve below.
5. **Stop** when several rounds in a row fail to raise the held-out score by more than one standard error.

### Learning curve and convergence

Held-out score (weighted as above, ± one standard error) and win rates (400 battles per opponent) after each round:

| Round | What changed | Held-out score | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Insane, made fair (the starting point) | 67.8 ± 1.3 | 98% | 87% | 66% | 49% |
| 1 | Shoot, then take cover, for every class | 72.6 ± 1.3 | 97% | 88% | 70% | 57% |
| 2 | Two lanes; fight on to 15%; cohesion; no personalities | 73.7 ± 1.3 | 95% | 88% | 71% | 59% |
| 3 | The whole team down one flank (instead of two lanes) | 83.2 ± 1.1 | 96% | 91% | 81% | 73% |
| 4 | No circling | 83.5 ± 1.1 | 96% | 92% | 81% | 74% |
| 5 | Screened a home guard, roll-ups, patience, ranges, push thresholds: none kept | 83.5 ± 1.1 | | | | |
| Tuning, loose | 25 per-class and per-tank values, 9 changes kept at one standard error | 81.5 ± 1.1 (worse: undone) | 95% | 91% | 80% | 69% |
| Tuning, strict | The same 25 values, each confirmed on a second block: no change survived | 83.5 ± 1.1 | | | | |
| 6 | Slow teams (all heavies) skip the flank: helps against Easy, costs more against Insane | not kept | | | | |

- **Converged.** Every round after round 4 failed to raise the held-out score by more than one standard error (rounds 5 and 6, both tuning passes), so the round-4 values were frozen as final.
- **The loose tuning pass is a lesson in noise.** It compared 44 alternatives at 400 battles each and kept anything one standard error ahead; by chance alone about seven would pass. Nine did, and the held-out score fell by 2 points. The strict pass needs 1.5 standard errors on one fresh block, a positive result on a second fresh block, and 2 standard errors combined. Five alternatives reached the second block; none held up (two that looked best on the first block, the heavies' range at 0.85 and 1.15, were 3 points worse on the second).
- **So every class keeps the same values.** Per-class retreat health, cohesion, patience, range, hull angle, waiting in cover, and the flank per map were all tried; none beat the shared values reliably.

### Retrain after the 20 Nov changes (21 Nov 2026)

The 20 Nov 2026 changes (longer ranges, quicker reloads, lower damage, 6 s spots) and then the rescaled bot distances changed the game Impossible was tuned in, so its 25 values were searched again: the same strict coordinate search, the same weighting and held-out battles (`train_impossible.js tune --start tools/impossible_final.json`; state and log in `tools/impossible_train_state_v2.json` and `tools/impossible_training_log_v2.csv`).

| Round | What changed | Held-out score | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- | --- | --- |
| Start | The round-4 values in the new game | 75.1 ± 1.4 | 97% | 88% | 72% | 66% |
| 1 | Wait in cover until loaded (every class) | 73.5 ± 1.5 (worse: undone) | 97% | 86% | 70% | 64% |
| 2 | Always the south flank on Otterbrook Fords | 75.4 ± 1.4 | 97% | 88% | 73% | 65% |

- **Converged after round 2.** Two rounds in a row didn't raise the held-out score by more than one standard error. The one change kept is the Otterbrook flank (`team.flank_otterbrook: 'south'`); every other value stays.
- **Why the score is lower than the 83.5 of round 4.** The opponents changed, not Impossible: in the new game, with longer ranges, quicker reloads and 6 s spots, its decisions are worth less against Insane than before. Tuning the existing values found nothing more. Getting the old margin back would take new behaviours, screened the way rounds 1 to 4 were, not more tuning.

### What each strategy did

Screen results are paired differences in score points (win = 100, draw = 50, plus the small HP tie-break) against the round's base, ± one standard error; "R3" is screening round 3. Rounds 1-4 played Hard and Insane (480-800 battles a variant), rounds 5 and 6 all four levels (800-1,200). The bases: R1 the fair Insane copy; R2 + shoot-and-scoot; R3 + two lanes, fighting on to 15%, cohesion and no personalities; R4-R6 the whole team on one flank instead of two lanes. "Tuning: not confirmed" means the value was also tried per class (or per tank) in both tuning passes and never survived the strict rule.

| Idea | Behaviour tried | Result | Kept? |
| --- | --- | --- | --- |
| **Shoot, then take cover** | After a shot (reload 3 s or more, while spotted), move to the best hidden spot within ~220 px. Insane does this only for tank destroyers and sneaky light tanks | R1 **+8.2 ± 2.3**, the first big gain | **Yes**, every class |
| | ...even when not spotted | R2 +1.4 ± 2.1, R3 −0.4 ± 1.6 | No |
| | ...and wait in that cover until the gun is within 1 s of loaded | R2 +2.0 ± 2.7, R3 +2.5 ± 1.8, R4 +0.5 ± 1.5; tuning (everyone, and the Leviathan alone): not confirmed | No |
| | Heavies or mediums without it | R5 heavies −1.4 ± 1.0, mediums +0.8 ± 0.8; tuning: not confirmed | Kept for both |
| **Only expose when loaded and safe** | Don't roll out of a peek into two or more loaded guns aimed at the spot | R1 +0.6 ± 0.9 | No (no effect) |
| | Peek-a-boo for every class (Insane: mediums and heavies) | R1 +1.3 ± 2.1, R2 −1.4 ± 1.9 | No |
| | While hidden, hold a shot that would give us away, unless it kills or the target is reloading | R2 +0.6 ± 1.9 | No |
| **Armour** | Heavy hull angle 20° or 40° instead of 30° | R4 +0.9 ± 1.4 / −1.1 ± 1.3; tuning: not confirmed | No: 30° |
| | Medium hull angle 10° instead of 22° | R4 −0.9 ± 1.3 | No |
| | Pick targets by time to kill (shots needed at this penetration chance × reload) instead of Insane's distance and health | R1 −2.2 ± 1.9, R4 +0.4 ± 1.1 | No |
| | Weak-spot aim and sidescraping (inherited) | switched off in the final level: +0.3 ± 0.6 and −0.7 ± 1.5 (see below) | Kept, but worth little |
| **Focus fire** | Team focus every 0.5 s on the enemy our guns can kill fastest (needs 2 shooters) | R1 +0.3 ± 2.0, R3 −1.1 ± 1.5 | No: Insane's focus (the weakest enemy two of us can shoot) is as good |
| | Same with 1 shooter; light tanks (the spotters) first | R1 −0.7 ± 2.3; R4 +0.4 ± 1.4 | No |
| | Stop staggering shots with teammates | R4 −1.2 ± 1.8 | No |
| **Surround, crossfire, flank** | Crossfire (inherited: a second tank swings round to hit the same target from another angle) | switched off in the final level: **−6.6 ± 1.7** | **Yes** |
| | Circling slow targets off | R4 **+0.8 ± 0.6** | **Yes**: no circling |
| | After winning the flank, swing the group onto the busiest lane (a roll-up) | R5 +0.1 to +0.4 (± 0.6-0.9) | No (no effect) |
| **Concentrate force** | Two lanes: heavies and mediums centre, lights and TDs one flank | R1 +4.6 ± 3.0, R2 +6.4 ± 3.0 | Superseded |
| | **The whole team down one flank** | R3 **+11.4 ± 1.9** over two lanes | **Yes** |
| | The whole team down the centre | R1 −1.1 ± 3.2; R4 **−15.3 ± 2.2** against one flank | No |
| | Cohesion: no more than 200 px ahead of the team's middle tank | R1 +2.5 ± 2.6, R2 +3.8 ± 2.6; R4 none −2.2 ± 1.5; 120 or 300 per class: not confirmed | **Yes**, 200 px |
| | Outnumbered where we stand: pull back towards friends | R1 +0.7 ± 2.2, R3 −0.6 ± 1.5 | No |
| | Prefer firing spots near friends | R1 −0.1 ± 2.2 | No |
| | A home guard (one tank, a TD if any, stays back) | R5 **−5.7 ± 1.6** | No: concentration beats it |
| | Slow teams (all heavies) use Insane's lanes instead of the flank | R6 heavies only −2.6 ± 1.8 (Easy 73% → 88%, Insane 71% → 53%); every lineup −0.3 ± 0.7 | No |
| **Spotting discipline** | Light tanks hold forward bushes 2.5× longer | R3 0.0 ± 1.3; tuning (0.6×, 1.6×): not confirmed | No |
| | Tank destroyers at longer range | R3 +0.8 ± 0.9, R5 +0.6 ± 0.8; tuning: not confirmed | No |
| | Prefer firing spots no known enemy could spot us from after firing | R1 +0.5 ± 2.5, R5 −0.7 ± 1.3 | No |
| **Heavies lead** | Other classes stay 100 px behind the leading heavy | R2 −1.1 ± 1.9, R4 +0.4 ± 1.1 | No |
| **Retreat when low** | Back off at 50% health | R2 **−3.0 ± 1.9** | No |
| | Fight on to 15% (Insane: 20-45% by personality) | R2 **+5.3 ± 1.9**; R3 0% +0.9 ± 1.1, 25% +1.1 ± 1.1; 0% and 30% per class: not confirmed | **Yes**, 15% |
| **Base capture and defence** | Lane rotations off; fake captures off | R4 0.0 ± 0.4; −0.2 ± 0.3 | Kept as Insane (no effect) |
| | Home guard; slow teams skip the flank | above | No |
| **Other** | No random personalities: every tank plays its class's values | R1 +2.4 ± 2.9, R2 +2.2 ± 2.8 | **Yes** |
| | Patience: hold points 15-25 s or 50-65 s (Insane 30-45 s) | R4 +1.5 ± 1.9 / +0.3 ± 1.7; R5 +1.9 ± 1.4; tuning: not confirmed | No |
| | Push when 1 or 3 tanks ahead (Insane 2) | R5 −0.5 ± 0.7 / 0.0 ± 0.3 | No |
| | Which flank, per map | tuning: not confirmed | No: a coin toss |

**What each part of the final level is worth.** Each behaviour switched off in turn (or set back to Insane's way), paired against the final values on 600 battles never used in training (training mix of opponents):

| Switched off | Change in score | Insane wins |
| --- | --- | --- |
| Everything of Impossible's (the fair Insane copy) | **−13.2 ± 2.4** | 70% → 52% |
| The flank: Insane's three lanes instead | **−10.6 ± 2.4** | → 54% |
| The flank: the whole team down the centre instead | −10.2 ± 2.4 | → 59% |
| The flank: two lanes instead | −8.5 ± 2.0 | → 56% |
| Crossfire (inherited from Insane) | **−6.6 ± 1.7** | → 61% |
| Shoot, then take cover (back to tank destroyers and lights only) | **−4.6 ± 1.7** | → 63% |
| Cohesion | **−4.1 ± 1.5** | → 64% |
| No personalities (random ones back, with their retreat health) | −3.5 ± 1.9 | → 65% |
| Danger map (inherited) | −1.9 ± 1.6 | → 67% |
| Fight on to 15% (back to 35%) | −1.5 ± 1.2 | → 67% |
| Flanking moves (inherited) | −1.2 ± 1.2 | → 68% |
| Hunting (inherited) | −1.2 ± 0.6 | → 67% |
| Sidescraping, peek-a-boo and reload reading, focus fire, blind fire, no circling (inherited) | −0.2 to −0.7 (each within noise) | 68-70% |
| Weak-spot aim (inherited) | +0.3 ± 0.6 (no value here) | 69% |

The lesson: decisions about **where the team fights** (concentration on one flank, staying together, crossfire) are worth far more than decisions about **how a single tank fights** (armour angles, weak spots, target choice), which Insane's hands already do about as well as they can.

### Final results

Held-out battles (seeds 9,000,000+, never used in training or screening): 600 cases per opponent, each played from both sides, mirrored lineups (1,200 battles), plus 100 1v1 cases (200 battles) per opponent.

| Against | Won | Drawn | Lost | Battles | Win rate |
| --- | --- | --- | --- | --- | --- |
| Easy | 1146 | 14 | 40 | 1200 | **96%** |
| Normal | 1087 | 16 | 97 | 1200 | **91%** |
| Hard | 963 | 16 | 221 | 1200 | **80%** |
| Insane | 840 | 12 | 348 | 1200 | **70%** |

| Team size | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| 5v5 | 97% (696) | 92% (736) | 82% (728) | 70% (720) |
| 3v3 | 94% (504) | 89% (464) | 78% (472) | 70% (480) |
| 1v1 | 97% (200) | 85% (200) | 60% (200) | 56% (200) |

| Lineup (both teams) | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| 3v3 H+M+TD | 100% (38) | 88% (26) | 84% (38) | 61% (36) |
| 3v3 L+2TD | 100% (50) | 89% (36) | 71% (42) | 77% (44) |
| 3v3 balanced | 100% (38) | 85% (26) | 78% (36) | 73% (48) |
| 3v3 heavies | 70% (44) | 56% (36) | 63% (48) | 60% (52) |
| 3v3 lights | 100% (42) | 96% (46) | 83% (42) | 63% (32) |
| 3v3 mediums | 98% (54) | 98% (52) | 89% (38) | 81% (54) |
| 3v3 random | 93% (202) | 91% (202) | 75% (170) | 70% (166) |
| 3v3 tds | 97% (36) | 93% (40) | 86% (58) | 73% (48) |
| 5v5 2L+3M | 100% (54) | 97% (38) | 82% (38) | 83% (52) |
| 5v5 2L+3TD | 98% (44) | 94% (32) | 89% (46) | 68% (40) |
| 5v5 2M+2H+TD | 94% (50) | 96% (46) | 82% (60) | 67% (52) |
| 5v5 3H+2TD | 96% (46) | 81% (54) | 79% (56) | 66% (50) |
| 5v5 balanced | 100% (52) | 94% (52) | 81% (62) | 71% (56) |
| 5v5 heavies | 82% (38) | 74% (58) | 65% (46) | 72% (58) |
| 5v5 lights | 100% (34) | 98% (56) | 93% (46) | 72% (50) |
| 5v5 mediums | 100% (42) | 100% (48) | 90% (48) | 87% (46) |
| 5v5 random | 96% (274) | 92% (310) | 81% (288) | 66% (276) |
| 5v5 tds | 100% (62) | 93% (42) | 87% (38) | 63% (40) |

| Map | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| Holloway Crossing | 97% (396) | 93% (390) | 81% (366) | 73% (382) |
| Otterbrook Fords | 96% (430) | 91% (424) | 78% (434) | 70% (430) |
| Vellmarch | 93% (374) | 88% (386) | 82% (400) | 67% (388) |

| Tiers | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| Tier I | 99% (644) | 95% (596) | 86% (570) | 72% (638) |
| Tier II | 91% (272) | 86% (300) | 70% (300) | 66% (270) |
| Mixed | 91% (284) | 87% (304) | 79% (330) | 69% (292) |

| 1v1, class (both sides) | Easy | Normal | Hard | Insane |
| --- | --- | --- | --- | --- |
| light | 100% (46) | 90% (48) | 65% (52) | 57% (56) |
| medium | 100% (46) | 93% (44) | 50% (46) | 50% (44) |
| heavy | 96% (48) | 76% (66) | 58% (52) | 62% (52) |
| td | 93% (60) | 86% (42) | 66% (50) | 52% (48) |

**Insane on the same battles,** for comparison: Easy 96%, Normal 85%, Hard 67%, Insane 49% (3v3 and 5v5), and 1v1 94%, 79%, 64%, 49%.

**Reading the tables:**
- **Where it is strongest:** mediums and light tanks, where massing and hiding after each shot pay most (87% and 72% against Insane in 5v5), and tier I.
- **Weakest:** all-heavy teams (3v3: 70% against Easy, 56% against Normal). A slow team massed on a far flank can't get back when a weaker enemy runs at its base; sending slow teams down Insane's lanes instead fixed that against Easy but lost more against Insane (round 6), so it wasn't kept.
- **1v1** has no team to concentrate or hide behind, so the edge is small: 56% against Insane, 60% against Hard.
- **Tier II** is a little harder for it (66% against Insane): the special tanks change the fights less in its favour.

**Modes it wasn't trained on** (`train_impossible.js modes`, 100 battles each):
- **Free-for-all,** 3 Impossible and 3 Insane bots: Impossible won 64 of 100 (average place 3.36 against 3.64); under Mayhem rules 55, in low gravity 56.
- **Mayhem team battles** against Insane: won 129, lost 68, drew 3 (65%). **Low gravity:** won 137, lost 61, drew 2 (69%).
- All ran without errors.

### Bot-only odds with Impossible

Measured as every preset's `botWin` (5v5, balanced teams, Holloway Crossing, seeds 50000+, sides swapped, 400 battles a pairing, 25 Nov 2026 after the balance pass):

| Your team | Enemy | Bot-only |
| --- | --- | --- |
| Easy | Impossible | 0% |
| Normal | Impossible | 1% (the **Impossible** preset) |
| Hard | Impossible | 17% |
| Insane | Impossible | 42% |
| Impossible | Easy | 100% |
| Impossible | Normal | 98% |
| Impossible | Hard | 86% |
| Impossible | Insane | 63% |
| Impossible | Impossible | 50% (by symmetry) |

### Is it better than a great human?

There's no human data to say. What can be said: it beats Insane, whose aim and reactions are already at or above a top player's hands, in 70% of mirrored battles, purely on decisions, and Insane on the same battles wins 49%. A strong human playing with Normal teammates against Impossible (the preset) is up against bots whose own odds in that seat are 1% (25 Nov 2026).

## What to watch for when testers play

The brief's gate for this phase is **"testers replay without being asked."** On top of that:

1. Do they angle their hull without being told? The how-to-play screen deliberately doesn't mention angling. The results screen shows "Damage blocked by armour"; compare it across a tester's first and fifth battles.
2. Do they understand the green, amber and red aim marker?
3. On a phone: can they drive and aim at once, and are the touch controls comfortable?
4. Do they use the orders, and does commanding make the game better or just busier?
5. Which mode do they come back to: team battles or free-for-all?
6. Do the Hard, Insane and Impossible bots feel clever or unfair? Which behaviours do they notice? Do they spot Impossible's whole team coming down one flank?

## Tests and tools

```powershell
node sidescrape/tests/run_tests.js
```

There are twenty-nine gates, 1 to 29 (Harvest Night's gate 23 has twelve parts; 26 to 29 are Last Stand, Battle Royale, Boss Raid, and the Daily Challenge with replay highlights). With `--battles 60` (`npm test`) they run 1,761 checks; plain `node tests/run_tests.js` plays 40 battles a sample and runs 1,705. Since 21 Nov 2026 gate 8 plays Impossible against Insane 100 times each way and asks for 51% of decisive battles (it wins about 59 to 61% there, so 60 battles, and then a 53% bar, could fail by chance alone). Gate 24's held-out check asks for 52% (about 65% over 400 battles). Gate 23.2 plays up to ten more Harvest nights when a telegraph kind doesn't show in its three. Gate 24's teeth check tries known moments first, then searches 40 battles for one where Insane's leak shows; `--only 13,24` runs just the gates you list. They cover:
- geometry, armour maths, map routing, tank handling (wrecks shoved like a tank standing still, stopped by walls, their path cells following them, solid in old replays), shooting, spotting and capture;
- 60 full bot battles with behaviour limits (direction changes, unsticks, wreck standoffs, tank destroyer idling);
- ramming;
- each difficulty against the one below, Insane against Hard, and Impossible against Insane;
- the squad brain and every commander order;
- 1v1, 3v3, 5v5, balanced, mixed and identical teams, and free-for-all at 4, 6 and 8 tanks (spawn spacing, healing, the zone, standings);
- the advanced tactics actually happening (blind fire under 10% of shots, tank destroyers relocating, peeks, circling, turning towards unseen fire);
- Insane's team tactics never leaving the base open: enough defenders recalled from any distance, fake captures called off when the base is threatened, rotations keeping pickets and ending on a threat, and no losses to Easy by capture;
- replays playing back exactly:
  - a 5v5 battle with every kind of order, leaving mid-battle, and free-for-all;
  - a bot battle from its seed matching the tools' run of it;
  - Impossible: a battle you play with Impossible teammates against Impossible enemies, with a fixed class lineup, replaying exactly; the same seed giving the same battle step for step; and an Impossible bot battle watched from its seed matching the tools' run;
  - tampered inputs and a wrong seed being caught;
  - watch links, file checks, size, and the version stamp being current;
- the view: on common screen sizes, the cursor at the edge shows bots' 940 px engage range up and down and shell range (1,150 px) sideways, your tank stays on screen, the default camera doesn't move until the cursor is 70% of the way to the edge (then leans more the nearer it gets, one axis at a time) while the old Follow camera still grows steadily from the middle, and `E` locks onto spotted enemies off screen within gun range but not unspotted or out-of-range ones;
- difficulty: five levels, all 25 pairings selectable once, presets ordered from easiest to hardest with Impossible last, Manual (Impossible on either side), old saved settings keeping their pairing, an Impossible enemy getting Hard teammates by default, and battles using the chosen levels;
- hunting, in your situation (three bots against your hidden, damaged tank destroyer):
  - Easy carries on to the base;
  - Normal sends all three to where you were last seen;
  - Hard and Insane send two from different sides and one to capture, and they find you in your bush;
  - they give up when you've slipped away, and don't restart on the same sighting;
  - base defence calls the hunt off;
- capture races (1v1, both tanks capturing):
  - on Normal and Hard the tank behind turns back within 10 s while the one ahead keeps capturing;
  - on Easy the one behind turns back once its base passes 50%;
  - with the slower capture, Normal races are decided by fighting, not by the head start;
  - capture takes 90, 60 and 45 s for one, two and three tanks;
- tier II and the new stats:
  - sixteen tanks, two per class per tier, and a special tank in each tier II class;
  - tier II battles are all tier II and last six minutes;
  - the machine gun fires a 40-round belt in 4 s, then reloads, and can't hurt a heavy's front;
  - the flamethrower burns in range but not beyond, thick armour cuts it, and the fuel runs out;
  - the Bulwark's armour stops lights and mediums, but tank destroyers and shots to the rear get through;
  - the Leviathan's single huge shot and long reload;
  - spots count once per enemy, spotting assists are credited, and credits add up;
  - tier II battles rarely draw;
  - mixed tiers put the same number of tier II tanks in the same slots on both teams, count your tank towards its tier, and make the battle six minutes;
- badges and the career:
  - bot battles in every mode: every badge valid, the same every time, matching the stats, one Opening Shot and one Last Word, and about one badge per tank-battle rather than a flood;
  - hand-built battles putting each threshold on both sides of its edge, from Last Stand gold to Not a Scratch, and Top Form against a made-up history;
  - the career adding up (counts, totals, records, badges, tank and mode tables), surviving a save and load, and Top Form keeping 30 scores;
  - old saves: a store without a career, with log entries missing spotting, credits and mode, and a tank that no longer exists, starts a career that the next battle adds to;
- low gravity:
  - faster driving, and a jump that keeps its take-off velocity, can't be steered (the hull still turns), lands after the jump time and peaks halfway;
  - the cooldown, and no jumping for heavies, for tracked tanks or under Standard rules;
  - a ground shell passing under a jumper, two jumpers hitting each other near the top of a jump, a shell from the air passing over a ground tank, and the aim marker saying "can't hit" (also for a jumper still rising when the shell gets there);
  - buildings stopping low shells but not high ones;
  - landing on a building: it slides off smoothly (no teleport) to open ground, the way it was going;
  - landing on a tank: both damaged, less through a thicker roof or belly plate, then the faller slides off;
  - mid-air collisions doing ram damage, and a jumper sailing over a tank on the ground;
  - bots jumping (over shells too, never heavies) and holding fire at a target in the air until it's down;
  - Standard battles giving exactly the checksums recorded before low gravity existed (and before the new maps);
  - a recorded low-gravity battle with the player jumping replaying exactly;
- Mayhem abilities:
  - every tank has its own pair, no two tanks of a class share one, the names are our own, and standard and low-gravity battles have no abilities;
  - each active does what it says, for as long as it says, then recharges: Afterburner's speed, tough tracks and overheat; Mirage hiding even at 80 px and ending on firing, damage and ramming; Bullseye's +50% from the whole team, no stacking, the painter known to the enemy, and ending when the target is out of sight; Berserk's +50% and held-back HP, refused when HP is too low; Dash's 300 px forwards and backwards, stopping short of tanks and buildings, and refused with damaged tracks or engine;
  - each passive: Wolfpack's reload, aim and view with three teammates near; Scavenger's healing and repairs (with the 10 s limit); Phantom vanishing at once; Bulldozer's rams; Deflector's 30% cut, its 5% threshold, first 15 s and recharge;
  - bots using every kind of active, and Mayhem battles ending;
  - standard battles step-for-step unchanged: no Mayhem code runs in standard or low-gravity battles, and tier I, tier II and free-for-all checksums match the ones recorded before Mayhem;
  - a recorded Mayhem battle where the player uses Bullseye (team) or Dash (free-for-all) replaying exactly;
- the new maps and props:
  - Otterbrook Fords and Vellmarch build, and every spawn (all 7 a side), lane, bush spot and base connects, as gate 3 checks on Holloway, with a battle's sheds blocking its nav grid;
  - the river blocks tanks but not sight or shells, crossing it means a detour, a tank driving at it stops at the bank, and the fords slow tanks to 55%;
  - driving through a crate breaks it and costs speed for a moment; a shell breaks a crate and stops, breaks a fence and flies on, and goes through a hay bale (which hides what's behind it) into the tank behind;
  - a standing shed blocks tanks and the battle's nav grid (not the shared map), takes a shell's damage, and frees its ground when shot down; flamethrowers burn props; a new battle starts with every prop standing;
  - 40 bot battles a map (60 with `--battles 60`), Normal against Normal: they all end, at least 75% decisively, with a median length of 1:30–4:30, both sides winning about as often (within 2.5 standard errors of 50%), nobody stuck at spawn, unsticks and direction changes within gate 6's limits, rare wreck standoffs, and props crushed and shot down;
  - the Harvest Night map: for that mode only, built unmirrored, and every anchor on open ground (silos, generators, floodlights with 4 per generator, barricade lines, the repair yard, spawns, enemy spawn points on every edge, routes, a clear flyer zone), with every silo reachable from every enemy spawn point and from the player spawns;
  - recorded battles on both new maps replaying exactly (props included), replays and watch links carrying the map, the replay list naming it, and old replays without one still meaning Holloway Crossing;
- Harvest Night (gate 23, the spec's gates 1 to 8 and 10, scaled down; the full balance runs are in `tools/harvest.js`):
  - 23.1: every role, elite and boss entry has its fields in range, two counters and three boss phases; elites are 1.25x, +60% HP, +30 mm; every team size from 1 to 7 gets the right classes, silos, generators and lights, with you in your class's slot; every edge has a path to the silos;
  - 23.2: every damaging ability winds up at least 0.3 s at every level, and in three whole nights nothing does damage without a telegraph at least 0.3 s old; 23.2b: the Reaper charges, double-charges at 60% and drops seed pods at 30%, and takes double damage on its sides when stalled; the Bloat sprays and slams, its sacs take double damage and burst, Bombers come out at 66%, it splits into two 25% halves at 33% and bursts on death;
  - 23.3: the same seed plays the same night; a night you play, with all three new orders, replays exactly, and the checksum covers the base;
  - 23.4: six Rushers hold five or more slots round one tank within 3 s, never more than two lunge in half a second, and a tank against a building leaves fewer slots open;
  - 23.5: a Brute's charge stops at a building (after smashing a barricade, which opens the nav grid), a wall and a rock, never passes through, and stuns it with its rear vent open;
  - 23.6: in the light a unit is spotted with no tank near, 30% slower and 20% weaker; a dead generator puts its lights out, and 6 s beside it brings it back at 40%;
  - 23.7: a dead carrier drops its crate, 1.5 s of contact sends it home, a carrier at the edge loses it, loading from a silo takes a second, a breached silo spills, a team of 1 has three lives, and losing every crate loses the night;
  - 23.8: 1,400 wave plans over 200 seeded nights (every size and level, random team readings) and the reserve spends never break a cap or overspend, and in play every wave stays within budget and the nest cap;
  - 23.10: a small sample of nights at each level for a team of 5 (Easy wins most, Easy at least as often as Hard and Normal as Insane, Insane at most half);
  - 23.11: three whole nights run the waves in order with their event, forecast, elites, mutation, field notes and the boss's phases, and a bot team can win;
  - 23.12: Thistledown Farm: the base built from the map's anchors (silos, generators, lights, spawns, 8 barricade pieces), every structure beside open ground and out of the pond, spawns and exits only on the edges' allowed stretches, a tank driven at the pond stopping at the bank, and a whole night on the farm, the same every time;
- Impossible (gate 24):
  - mechanics no better than Insane's: aim error, reactions, angling precision, pre-aiming, predictive aim, low-gravity dodging; no trained value is a mechanical one; the profile differs from Insane's only in trained values, and squad.js holds exactly the trained values (`tools/impossible_final.json`);
  - fair information: the leak test (hidden enemies changed in one of two lock-stepped copies of a battle never change what an Impossible bot does until something observable differs), on 30 snapshots with `--battles 60`, and the same test catching Insane reading hidden health; a hidden enemy's health reads as the last health seen; a hidden tank in the line of fire is invisible to Impossible's shot prediction and line checks until it is spotted;
  - results: Impossible beats Insane in at least 52% of decisive held-out battles (mirrored lineups, sides swapped, 5v5 and 3v3, every map and tier);
- weather and time of day (gate 25):
  - no weather is the old game: no weather code runs without it (or with clear weather) under any rules, the standard battles give exactly their checksums from before weather, weather doesn't change which tanks a seed gives, and Harvest Night ignores it;
  - rain, fog and storms multiply every tank's view range alike, through one function (nothing else reads it), with Wolfpack on top; two tanks that see each other on a clear day don't in fog;
  - downwind and upwind speed match the gust (square to the wind, only the wobble), a stopped Kestrel drifts downwind and a Bastion by its mass, never into a building, and low-gravity jumpers are carried by mass;
  - hurricanes: one or two, steady 20–35 px/s on seeded paths, on the map, never over a base, nowhere near a spawn in the first minute, out of free-for-all's final circle; 45 damage a second at the centre and 20 at the edge; swirling and turning a light tank more than a heavy one; tearing up crates and bringing down sheds; their kills credited to nobody (no kill, damage, credits or badges; free-for-all assist heals still work);
  - bots: routes go round a hurricane, a bot sent into one waits outside then carries on, and bots caught in one with 150 HP drive out (10 of 13, in 2.2 s on average, against 2 of 13 with avoidance off);
  - bot battles in rain, fog, storms and severe storms (15 each with `--battles 60`) all ending, at least 75% decisively, with a median length of 1:30–4:30 and both sides winning about as often (within 2.5 standard errors of 50% over all four weathers together, and 3 for each on its own: since 22 Nov 2026, late, when storm gave side A 2 wins in 15 here and 44% over 100 storm battles); hurricanes under 10% of all damage and less than for bots ignoring them; free-for-all in fog and severe storms ending;
  - recorded battles in a severe storm at night, fog at dawn (free-for-all) and a low-gravity storm at dusk replaying exactly, hurricanes included; the replay recording its weather, its list entry naming it, a replay without its weather caught at once, the checksum covering the hurricanes; watch links carrying weather and time; old links meaning the old clear day; Random following its odds;
  - the garage (ui.js on a stand-in page): Random by default, settled into a real choice for each battle, a fixed choice kept, none for Harvest Night, and the pause menu describing it;
  - the renderer and sound with a stand-in canvas and Web Audio: every weather at every time of day draws; rain adds no gradients and a couple of strokes a frame from pooled drops; fog makes its texture once; the fog of war's circles are the weather's view range; at night your tank and enemies you can see are lit but a hidden enemy isn't; the garage's tank pictures keep day shadows; weather sounds go through the master volume; `?silent` sets up no audio at all; with a stricter stand-in Web Audio, every battle music style plays all four layers with values a browser accepts, the garage preview plays the chosen style for ten seconds and goes back, and Random never plays the same style twice running.
- Battle Royale (gate 27): ten crates at the start, two of each kind, on open ground inside the zone, apart and away from spawns, the same for a seed every time, and no use of the battle's own random numbers; later crates inside the closing zone, away from tanks, under the limit; each kind doing what it says (in the tank's own def, never compounding, the shared tank data unchanged), stacking to its cap, a full-health tank leaving a repair kit, and Engine and Loader working in the battle itself; a bot driving to a crate 300 px away but not one 600 px away, and bots taking most crates on purpose; an ordinary free-for-all giving the same checksum with the module, without it and in battle code that never loaded it; a played Battle Royale (and one a bot takes over) replaying exactly, pickups and all; and the garage options, hint, map, HUD, minimap, pause menu and results on stand-ins;
- the Daily Challenge and replay highlights (gate 29): a date always giving the same challenge and 400 dates all different and valid (map for the mode, tank, levels, weather, time, the Saturday and Wednesday twists), each building that battle and its replay; the score formula, the targets in order, bests and the streak across days (a battle with no medal, a missed day, the new year, old days dropped), and leaving early not counting; the Daily button, Play, the results block, Daily again and an ordinary battle after it (ui.js on a stand-in page); the highlights scan playing exactly the same battle; the known battle's kills (Nox at 0:33, 1:11, 1:25, 1:51 and 2:25), its ace, first and final kills; multi-kills, a comeback and a capture on a made-up battle; your own replay's wording; and the player's Highlight button, `H` and `Shift+H`, the list and its order (watch.js on a stand-in page).
- Last Stand (gate 26): the garage's options; setup (no capture, the hour, wave 1 at Easy with its own squad brain); nine waves in a row with their levels, sizes and tier II tanks, the break's repair, revived teammates, falling back, cleared wrecks and tidy tank ids; the run ending only when you are destroyed or leave; bests; credits, badges and the career; a run you play with orders replaying exactly; and the HUD, top bar, pause menu, garage line and results (new, saved, and saved without the run's summary) on a stand-in page.
- Boss Raid (gate 28): you and four bots against the boss alone (no capture, six minutes, ids in order, the boss twice a heavy's size with shells and sight lines reaching all of it, its hit points by level, team size and tier, in no list the garage or bots pick from, and an ordinary 5v5 without the variant); the phases at 66% and 33% (two light escorts at the enemy level by its base, the machine gun's burst, the rage); the barrage (circles on the tank it sees, a 2 s warning with no damage, then damage inside the circle only, credited to the boss, kills included); winning by destroying it, losing your team or running out of time; raids you play (orders, a bot taking over) replaying exactly on Holloway Crossing and Otterbrook Fords, and the same seed giving the same raid; six bot raids (two in fog on Vellmarch) ending in time, everyone engaging, the boss below 66% in each, barrage circles dodged; and on stand-ins, the map markers, boss bar, garage hint, pause summary and results (live and saved, with and without the raid's report, bests only for a battle just played), and credits for damage to the boss.

The last run, 5v5 Normal bots:
- **Outcomes:** team A won 35, team B 25, no draws. Median length 3:00.
- **Shooting:** 56% of shots hit.
- **Behaviour:** 4 unplanned direction changes a minute and 5 unstick manoeuvres a battle. The longest a bot sat behind a wreck was 9.4 s (98 s before the bot rework).
- **Tank destroyers:** median first shot at 0:28, and every one fired.

Other tools:
- `node sidescrape/tools/matchups.js 200` plays every difficulty pairing (`... 200 otterbrook` or `vellmarch` on another map).
- `node sidescrape/tools/tactics_report.js 20` counts how often each tactic happens at each level.
- `node sidescrape/tools/trace_battle.js 1003` prints a timeline of one bot battle.
- `node sidescrape/tools/compare.js insane easy 200 5 --csv out.csv` compares two levels in detail (shots, ricochets, damage, survivors, HP left) and lists every battle the first level didn't win, with an optional per-match CSV.
- `node sidescrape/tools/replay.js 70011 easy insane` replays one battle from its seed, with kills, capture progress, defenders, rotations and fake captures. `--save file.json` also writes a replay file for the game's player, and it prints a watch link.
- `node sidescrape/tools/replay_cost.js 12` measures what recording and replaying cost.
- `node sidescrape/tools/tier_report.js 200 normal 2` reports how every tier II tank does in bot battles: damage, survival, kills, how often its team won, and credits (`... 1` for tier I).
- `node sidescrape/tools/ffa_levels.js 4000 --same` (or `--random`) plays free-for-alls of six bots at random levels: `--same` makes every tank the same model (all 16 in turn), `--random` uses random tanks of tier I and II. It reports wins, places, kills, damage and hit rate by level, how often each level placed above each lower one, and wins by class and tank (and by class and level). Writes `tools/ffa_levels_same.json` or `_random.json`.
- `node sidescrape/tools/find_highlights.js 2000 --write` plays 5v5 bot battles of every level against every level and finds video highlights: comebacks (the last tank wins alone), aces (4 or 5 kills), flawless wipes, upsets, stars and poor play, each with a watch link and who to follow. It ends with each tank's edge over what its levels predict. `--write` saves replay files to `media/replays/bots/`. These replays are played from the seed with the current battle code, so any change to the battle code can make them play out differently.
- `node sidescrape/tools/daily_targets.js` measures the Daily Challenge's medal targets: a bot in your seat on 480 dates, with the scores by mode, tier, level and rules (see [Daily Challenge](#daily-challenge)).
- `node sidescrape/tools/stamp_version.js` restamps `src/version.js` after a change to the battle code.
- `node sidescrape/tools/harvest.js 20 all all` plays Harvest Night with bot teams at every difficulty and team size (or one: `harvest.js 20 normal 5`), with `--boss reaper|bloat|random`, `--ally level`, `--seed S`, `--detail` (the team's damage by Yield role and ability, kills against spawns) and `--quiet`. It reports nights won, crates saved, waves cleared, how nights ended, team deaths by Yield role, how often each telegraph was dodged and how long the boss took.
- `node sidescrape/tools/laststand.js 64` plays Last Stand runs with a bot in your seat for each team size (or one: `--mates 0|2|4`), with `--skill level` (the bot in your seat; default your team's level), `--ally level`, `--map id`, `--tank id`, `--seed S` and `--procs P`. It reports waves reached and cleared, how runs ended, run length, how long each wave took, and credits a minute against ordinary rates.
- `node sidescrape/tools/weather_report.js 60` plays 60 bot battles in each weather (and none) and reports median length, draws, captures, side balance and how much damage hurricanes did (`... 40 ffa6` or `team3` for other modes; `--blind` turns the bots' hurricane avoidance off).
- `node sidescrape/tools/train_impossible.js <command>` trains and measures the Impossible level (see [Impossible](#impossible)): `screen --round 5` (behaviour screens, `tools/impossible_screens.json`), `tune` (coordinate search over `tools/impossible_space.json`; resumable), `validate`, `report` (held-out results broken down, written to `tools/impossible_heldout.json`), `ablate` (each behaviour switched off, `tools/impossible_ablations.json`), `presets` (bot-only odds for every pairing with Impossible) and `modes` (free-for-all, Mayhem, low gravity against Insane). `--workers 12` sets the threads; results are cached on disk, so an interrupted run picks up where it stopped.
- `node sidescrape/tools/imp_analysis.js impossible insane 100` analyses battles: damage by class, unseen damage, time spotted, hits taken while reloading, and how each death happened, split by wins and losses.
- `node sidescrape/tools/fairness_check.js impossible 120` runs the leak test on any level (`insane` leaks).
- `tools/imp_pool.js` is the shared machinery: fair mirrored trial suites, the worker-thread pool and the scoring. The logs: `tools/impossible_screening_log.csv` (every screen), `tools/impossible_training_log.csv` (every tuning comparison).

## Footage and the YouTube cut

`tools/footage/` records game footage frame by frame through the game's own renderer (1920 × 1080, 60 fps, H.264 with the game's own sound, mixed offline so nothing plays aloud) and assembles the YouTube cut from the "Making Sidescrape" doc's script, with magenta placeholders where you add your own parts. Everything lands in `media/footage/` (several GB: keep it out of git). See `tools/footage/README.md`. To run it: `node tools/footage/server.js`, open `http://localhost:8765/record`, then `REC.run(SHOTS.all())` or `EDIT.render()` in the console. `SS.audio.build(context)` (25 Nov 2026) sets up the sound on any audio context, which is how the recorder mixes offline; the game itself still calls it from `unlock`.

## Files

| File | What it does |
| --- | --- |
| `src/data.js` | The sixteen tanks' stats (two tiers, prices, the machine gun and flamethrower settings) and the maps: the three team maps (water, fords, bridges and props included), the free-for-all quarry, and the Harvest Night farm with its anchors; and the Mayhem abilities and each tank's pair. Tune balance here. |
| `src/armour.js` | Face detection, angles, ricochet, penetration, modules |
| `src/sim.js` | The battle simulation: modes, the map by id, team setup, movement, collisions (water, slow fords, crushing props), ramming, low gravity (jumps, heights, landings), shells (and props they break), spotting, team memory, danger map, capture, the free-for-all zone and healing, Mayhem abilities, weather (view range, wind, gusts, lightning, hurricanes and their storm grid; `viewOf` is the one place view range is read), victory. It has no browser code, so the tests run it in Node. |
| `src/squad.js` | Difficulty profiles (Impossible's trained values in `IMPOSSIBLE`), the squad brain, formations, the radio, Insane and Impossible team tactics, and the commander orders |
| `src/bot.js` | Bot states, position scoring, routes, free-for-all roaming, driving, shooting, low-gravity jumping, getting out of and waiting for hurricanes, and the fair-information layer for Impossible |
| `src/tactics.js` | The advanced behaviours: memory and blind fire, unseen-fire reactions, peek-a-boo and reload baiting, shoot and scoot, circling, sneaky shots, sidescraping, weak-spot aim, crossfire, ram finishing, personalities, mistakes, Insane-only tricks, Impossible's behaviours (scooting for every class, cover, cohesion, and the ones tried and left off), and when bots use their Mayhem abilities |
| `src/map.js` | Builds mirrored, four-fold and unmirrored maps, water and slow ground, bush chains, the navigation grid with wreck blocking, danger and hurricane costs, A* paths and line of sight; the prop rules (`PROP`) and each battle's own copy of a map with props (`forGame`) |
| `src/input.js` | Keyboard, mouse and touch, and the player's tank controller |
| `src/render.js` | Canvas drawing: world (water, fields, bridges, props and their debris, track marks), zone, fog, effects, aim marker, HUD, pings, radio, touch controls, Mayhem ability effects and HUD, weather and time of day (shadows, dawn and dusk grades, the night light map, rain, fog, lightning, hurricanes, the weather badge), and the spectator view for replays; picks the sounds for events and feeds the engines, ambience, weather sounds and music intensity |
| `src/artpack.js` | The art styles: loads the Kenney (and any Gemini) images, and draws tanks, ground, roads, water, rocks, walls, roofs, trees, props, the outskirts, shells, track marks, smoke, flashes and explosions with them. render.js asks it first and draws Classic when it's off or still loading. |
| `assets/kenney/` | The three Kenney packs' files and licences; `game/` holds the recoloured and cropped images `tools/prep_kenney.js` made |
| `assets/gemini/` | The AI art from `tools/gemini_art.js` and its `manifest.js` (empty until you make the set) |
| `assets/sounds/` | `ELEVENLABS_PROMPTS.md` (a prompt for each of the 54 sounds), the chosen takes as MP3s, and `sounds.js` (the takes the game plays, trimmed and levelled) |
| `assets/music/` | The Suno tracks (MP3) and `music.js` (where each plays and its volume), from `tools/music_convert.js` |
| `tools/music_convert.js` | Copies the Suno MP3s in (or encodes a WAV), measures their loudness and writes `assets/music/music.js` |
| `tools/elevenlabs_sfx.mjs` | Makes the sound effects with ElevenLabs (several takes each), measures every take and picks the best; `tools/sfx_takes/` keeps every take and `report.md` |
| `package.json` | Only for the sound tools (`npm run sfx`, `npm run sfx:pick`, `npm test`); the game needs no install |
| `tools/artprep.js`, `tools/prep_kenney.js`, `tools/gemini_art.js` | Image tools (PNG in plain Node, recolour, crop, cut out, seamless tiles), the Kenney preparation, and the Gemini art maker (see Art styles) |
| `media/replays/` | Replays kept for the YouTube video (the two-Pyre loss of 22 Nov 2026) |
| `src/ui.js` | Garage (map, harvest map, weather, time of day, art style and music choices too), how to play, orders panel, send-to map, pause, results and standings, badges on the results and the Career screen (medals drawn as inline SVG), the saved record and habits, the replay list (stored in the browser), opening and saving replay files |
| `src/awards.js` | Badge rules and thresholds, the battle score, and the career: adding a battle, starting one from an old save's log, and the sums the Career screen shows. No browser code, so the tests run it. |
| `src/audio.js` | Synthesised sound (no audio files): effects, engine voices with track clatter, ambience per map, weather (rain, wind, thunder, a hurricane's roar), and the music (a step sequencer playing the garage and battle themes, the battle one in layers) |
| `src/replay.js` | Recording and playback: the compact input format, checksums (with the weather's state), the scan that builds a replay's timeline, bot battles from a seed, watch links, and a battle's weather in words. No browser code, so the tests run it. |
| `src/version.js` | Generated fingerprint of the battle code, stored in every replay |
| `src/watch.js` | The replay player: playback, jumping, camera, fog, AI labels, events, highlights |
| `src/highlights.js` | Replay highlights: the scan that keeps every kill, and the key moments found from it, merged and ranked. No browser code, so the tests run it. |
| `src/daily.js` | The Daily Challenge: each date's battle, the score, medals, bests and the streak (no browser code, so the tests run them), and the Daily screen and results block |
| `src/main.js` | Main loop and battle flow |
| `src/yield/data.js` | Harvest Night's numbers: the ten roles, the pod, elites, the two bosses, the base layout per map, structures, rules, waves, difficulty and team-size rows, the director, events, the balance knobs, colours |
| `src/yield/world.js` | The per-battle base on a copy of the map (structures, crates, nav updates), light grid, flow fields, telegraphs, acid, the three damage types, knockback |
| `src/yield/perception.js` | Spotting for this mode (light, burrowers, fog) and the Yield's shared picture of your team |
| `src/yield/abilities.js` | One class per capability, each telegraphing at the start of its wind-up |
| `src/yield/brain.js` | Unit defs, spawning and death, the body, attack-ring slots, targets, considerations and actions of the utility brain |
| `src/yield/director.js` | Wave planning, the reserve, the team reading, tension, spawn points, the forecast, Screamer sectors |
| `src/yield/bosses.js` | Burrower, Hive nest and seed pods, the Reaper and the Bloat with their phases |
| `src/yield/allies.js` | Your teammates' squad (posts, jobs, the three new orders) and bot (target order, dodging, ramming) |
| `src/yield/mode.js` | The mode: team setup, this mode's versions of the Game methods, the night's flow, respawns, repairs, win and loss |
| `src/yield/render.js` | The Yield's art and deaths, telegraph shapes, the base, light, HUD, minimap layer and sound cues |
| `src/yield/ui.js` | The garage options, results, team list, orders row and bot nights in the replay list |
| `tools/harvest.js` | Harvest Night balance runs |
| `src/modes/laststand.js` | Last Stand: the waves, breaks, repairs and returns, the anti-stall rules, credits, bests, and its HUD, results, pause menu and garage hooks |
| `tools/laststand.js` | Last Stand runs with a bot in your seat: waves, run length, credits |

## Known limits

- **Offline only.** There is no online play yet, by design for this phase.
- **No machine learning.** Insane's habit learning is simple counting of where you fire from, not a trained model. Impossible was tuned by self-play, but what came out is readable rules and a handful of values in `src/squad.js`, not a trained model.
- **Impossible's weak spot is all-heavy teams** against weaker enemies (it masses slowly on a far flank and can lose its base). The fix that was tried cost more against Insane than it gained.
- **Barely play-tested.** Only you have played it by hand. The new modes, behaviours and Insane were tested by script and in the browser, not in real play, and not on a real phone or in Safari.
- **Circling is uncommon.** It only triggers against a slow-turning target with no friend nearby.
- **The fog is drawn as plain circles** around your team. Spotting itself uses line of sight, so an enemy inside a lit circle but behind a building stays hidden.
- **Hull armour only.** Turret armour isn't modelled.
- **No full unit control.** You can't select and steer individual tanks strategy-game style; that was deliberately left out.
- **Replays are tied to the battle code.** Old replays of your own battles drift after an AI or balance change (the player says where). Keeping old versions playable would mean shipping old battle code alongside, or recording every tank's position instead of your inputs (about 130 KB a minute uncompressed, measured with 10 snapshots a second, against about 9 KB now).
- **Replays live in one browser.** They're stored in that browser's local storage. Use Save file to move one elsewhere.
- **Placeholder look.** All art is drawn in code, and the sound and music are synthesised (a first pass: nobody has listened to the new sounds and music in a real playtest yet).
- **The river is drawn in straight runs.** Water is made of rectangles (simple to collide with), so the river bends in steps.
- **Props are only on the newer maps.** Holloway Crossing stays as it was, so its balance, tests and replays don't change.
- **Harvest Night is tuned against bots.** The win rates come from bot teams; a human who dodges, rams Rushers and chases carriers will do better. It has been checked in browser screenshots, not yet played by a person. Four of the spec's six bosses, flares, the Murder swarm and the bestiary are left out (see [Harvest Night](#harvest-night)).
- **Night is only dark.** Time of day changes the lighting, not view range. A night view-range penalty (and headlights that give you away) could be added later.
- **Bots read hurricanes perfectly.** They are public, and bots of every level plan round them, so in bot battles they do almost no damage; the danger is mostly to a player who isn't watching. Bots don't use the wind (they never pick a route for being downwind).
- **Rain and fog are drawn over the screen,** not simulated: rain streaks drift with the camera, and the fog is a tiled texture. Shells and tanks aren't wet or slowed by rain.
- **Weather hasn't been heard yet.** Night in a severe storm, fog at dawn and a hurricane up close have been checked in browser screenshots (silently), so the look is confirmed, but the strengths and the volumes of the weather sounds are first guesses. The dawn sun glow is strong.
