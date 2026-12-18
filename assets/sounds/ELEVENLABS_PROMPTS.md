# Sidescrape sound effects: ElevenLabs prompts

One prompt per sound, 54 sounds in all. Save each download in this folder (`assets/sounds/`) under the name
in bold, for example `gun_small.mp3`; the names match what the game already plays. If you keep a
second or third take, add `_2` or `_3` to the name (`pen_2.mp3`). The game will rotate the takes, so
sounds you hear often don't repeat exactly. Once they're here I'll trim the silence, match their
loudness and run them all through one shared EQ, compressor and room, so they sound like one set.

## Settings: the same for every sound

| Setting | Use | Why |
| --- | --- | --- |
| Model | v3 | the newest, and the same model for the whole set |
| Looping | **Off**, except the seven marked LOOP | a loop has no start or end |
| Duration | the length given for each sound (not Auto) | Auto pads short hits with silence |
| Prompt influence | **50%** | closer to the words, so the set stays alike; 30% wanders more |
| Wand (prompt rewrite) | **Off** | it rewrites each prompt differently, which breaks the shared style line |
| "Generations may be shared to Explore" | your choice; **Disable** keeps the game's sounds off the public page | |

The website makes one sound per prompt. Don't put several sounds in one prompt: you get one clip
with them all mixed together. One prompt at a time is about 55 to 110 goes in total, an evening's
clicking. The other way is a small script that sends the whole list through ElevenLabs' API in
one run, which I can write if you want it.

**Every prompt ends with the same style line**, so the whole set comes out alike:
*"Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices."*
Loops end with *"seamless loop"* instead of a clean start.

---

## Guns (6)

The game picks the gun sound by the shell's damage.

**gun_small**: 1 s. The light tanks (Kestrel, Marten, Harrier).
```
Small tank cannon firing a single shot: sharp high crack, short punchy body, quick metallic ring. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**gun_medium**: 1.5 s. The medium tanks (Warden, Lancer, Sentinel).
```
Medium tank cannon firing a single shot: hard crack, solid boom, short rolling tail. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**gun_big**: 2 s. The heavy tanks and the Stalker.
```
Heavy tank cannon firing a single shot: deep thunderous boom with a hard crack on top, chest-thumping low end, rolling tail. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**gun_huge**: 3 s. The Hammer, Tempest and Leviathan.
```
Enormous artillery-sized tank gun firing a single shot: massive deep blast, ground-shaking sub bass, long rumbling tail that echoes away. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**mg**: 0.5 s. The Vespid's machine gun, one shot. The game fires them quickly in a row, so keep 3 takes.
```
One single loud machine gun shot, close to the microphone: a hard, sharp crack with a punchy metallic snap, small-calibre, no echo. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**flame**: 0.6 s. The Pyre's flamethrower, one burst; it repeats while the trigger is held.
```
Short burst of a flamethrower: whooshing roar of fire with a gassy hiss. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

## Shells hitting (6)

**pen**: 0.8 s. A shell goes through armour and does damage. Keep 2 takes.
```
Armour-piercing shell punching through a steel tank hull: violent metallic crunch, tearing metal, short heavy clang. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ricochet**: 0.8 s. A shell glances off.
```
Tank shell ricocheting off thick steel armour: bright metallic ping followed by a whining zing flying away. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**nopen**: 0.6 s. A shell hits but doesn't get through.
```
Tank shell striking thick steel armour and failing to penetrate: dull heavy clank, like a sledgehammer on a ship's hull, no ring-out. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**thud**: 0.5 s. A shell hits the ground, a rock or a wall; also tanks landing in low gravity.
```
Tank shell slamming into earth and stone: dull thud with a spray of dirt and pebbles. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**explode**: 3 s. A tank is destroyed.
```
Tank destroyed: big fiery explosion as the ammunition goes up, metal debris clattering down, crackling fire at the end. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**splash**: 1.2 s. A shell or a tank going into the river.
```
Heavy object plunging into a river: big deep water splash and spray falling back. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

## Fences, crates, hay and sheds (4)

**crunch**: 0.8 s. A tank driving through a wooden fence or crate.
```
Tank crushing a wooden fence: planks splintering and cracking under heavy tracks. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**woodhit**: 0.5 s. A shell hits a crate or a shed.
```
Shell smacking into a wooden crate: sharp wooden crack and splinters. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**shedfall**: 2.5 s. A wooden shed collapses.
```
Small wooden barn shed collapsing: beams cracking, planks falling and clattering, dusty thump at the end. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**hay**: 0.8 s. A hay bale bursts.
```
Hay bale bursting apart: soft dry rustling whoosh of straw scattering. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

## Engines and tracks (3 loops)

The game raises and lowers the pitch with speed, so each needs just one steady loop.

**engine_light**: LOOP, 4 s.
```
Light tank petrol engine idling steadily, eager higher-pitched rumble, constant level. Stylised top-down tank game sound, recorded close and dry, no music, no voices, seamless loop.
```

**engine_heavy**: LOOP, 4 s.
```
Heavy tank diesel engine running steadily, deep throbbing growl, constant level. Stylised top-down tank game sound, recorded close and dry, no music, no voices, seamless loop.
```

**tracks**: LOOP, 4 s.
```
Steel tank tracks rolling at a steady speed: rhythmic metallic clanking and squeaking links, no engine. Stylised top-down tank game sound, recorded close and dry, no music, no voices, seamless loop.
```

## Interface and alerts (4)

**click**: 0.5 s. Buttons; also a crate brought home in Harvest Night.
```
Soft clean interface click, short and satisfying, wooden-plastic tone. Stylised game interface sound, clean and dry, no music, no voices.
```

**lamp**: 0.6 s. You've been spotted.
```
Short tense alert ping, single bright metallic note, warning that you have been spotted. Stylised game interface sound, clean and dry, no music, no voices.
```

**win**: 3 s. A victory sting. Eleven Music or Suno can also make this (see the music notes).
```
Short triumphant victory sting: military brass and snare flourish ending on a bright major chord. Stylised game sound, clean, no voices.
```

**lose**: 3 s. A defeat sting.
```
Short defeat sting: low brass falling to a sombre minor chord, a single soft drum hit. Stylised game sound, clean, no voices.
```

## Mayhem abilities (4)

**ability**: 0.8 s. An ability switching on.
```
Sci-fi power-up whine rising quickly in pitch, energy charging into a tank. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**dash**: 0.6 s. A dash.
```
Fast rocket-boost whoosh, short burst of thrust rushing past. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**shield**: 0.8 s. The Deflector soaking up a hit.
```
Energy shield absorbing a hit: a bright, glassy, ringing metallic ping with a short sparkling electric shimmer. Stylised top-down tank game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**mark**: 0.5 s. Bullseye marking a target.
```
Two quick electronic targeting beeps, the second slightly higher, target locked. Stylised game interface sound, clean and dry, no music, no voices.
```

## Weather and the map's background (9, 4 of them loops)

**wind**: LOOP, 10 s. Every map, quietly under everything.
```
Gentle wind over open countryside, soft and steady with slow gusts, no birds. Calm outdoor ambience, no music, no voices, seamless loop.
```

**rain**: LOOP, 10 s.
```
Steady rain falling on fields and metal, even patter, no thunder. Outdoor ambience, no music, no voices, seamless loop.
```

**storm**: LOOP, 10 s. Storm wind and a hurricane's roar.
```
Violent storm wind roaring and howling, heavy gusts, debris whistling. Outdoor ambience, no music, no voices, seamless loop.
```

**river**: LOOP, 10 s. Near the river on Otterbrook.
```
Shallow river flowing over stones, steady babbling water, close by. Outdoor ambience, no music, no voices, seamless loop.
```

**thunder**: 5 s.
```
Close thunder crack followed by a long deep rolling rumble fading away. Outdoor sound, no rain, no music, no voices.
```

**bird**: 1.5 s. Keep 3 takes.
```
A small songbird chirping two or three quick notes in the distance over fields. Outdoor sound, clean, no music, no voices.
```

**bell**: 4 s. On the town map.
```
A single distant church bell strike ringing out across a village. Outdoor sound, clean, no music, no voices.
```

**owl**: 2 s. At night.
```
An owl hooting twice softly in the distance at night. Outdoor sound, clean, no music, no voices.
```

**gun_distant**: 3 s. (New: far-off battle for the night and storm maps; I'll add it to the game.)
```
Distant artillery and tank fire rumbling far away across fields, muffled booms. Outdoor ambience, no music, no voices.
```

## Harvest Night: the Yield, rogue farm machines (18)

Their sounds come mostly in warning-then-action pairs: each warning tells you what's about to hit.

**yrotor**: 0.8 s. A Rusher winding up to lunge; also the Alpha's pack signal.
```
Small farm machine's spinning blades revving up fast, rising mechanical whirr, about to lunge. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yrotordown**: 0.8 s. A Rusher destroyed.
```
Small spinning machine breaking down: blades whirring down in pitch, sputter and clunk. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ystamp**: 1.2 s. A Brute's slam warning.
```
A huge iron farm machine slamming its foot down: a deep, heavy, bassy thud that shakes the ground, then a low diesel motor straining as it rears up. Deep and low, no hiss. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yhiss**: 0.8 s. The Spitter's acid, and acid splashing.
```
Corrosive acid splashing and hissing as it eats into the ground, fizzing. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ypop**: 0.4 s. The Spitter lobbing a blob.
```
Wet pneumatic pop of a glob being launched from a tube. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ybeep**: 0.8 s. A Bomber arming.
```
Fast electronic arming beeps speeding up, rising in pitch, a bomb about to go off. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ysiren**: 2.5 s. A Screamer calling more of them.
```
Rusty mechanical siren winding up from low to a piercing wail, an old farm alarm. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ygrind**: 1 s. A Sapper or Burrower grinding.
```
Rusty metal drill grinding into stone and steel, harsh mechanical scraping. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yclick**: 0.5 s. A Lurker about to strike.
```
Two sharp mechanical clicks, a trap cocking. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yclank**: 0.6 s. A shell bouncing off a Shieldbearer, and a stunned machine.
```
Shell clanging off a heavy iron plough-blade shield, loud metallic clank. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yrumble**: 1.5 s. A Burrower surfacing.
```
Machine bursting up out of the ground: deep earth rumble, soil and rocks breaking. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ypulse**: 0.8 s. A Hive seed growing or hatching (the "grown" ones).
```
Deep organic heartbeat-like pulse, a wet throb from a living seed pod. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ydrum**: 0.4 s. The Drummer's beat that speeds the Yield up.
```
Single hollow metal drum beat, a machine hammering an oil drum. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**yreaper**: 2 s. The Reaper boss winding up its charge.
```
Giant combine harvester revving to a furious roar, huge blades spinning up, menacing and mechanical. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ypowerup**: 0.8 s. A floodlight or generator coming back on.
```
Floodlight and generator powering up: electrical hum rising, a relay clunk. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ypowerdown**: 1 s. A floodlight or generator knocked out.
```
Generator dying: electrical hum dropping in pitch, sparks crackling, a dull clunk. Stylised top-down game sound, punchy and clean, recorded close and dry, no music, no voices.
```

**ysting**: 2 s. A new wave, a boss arriving or a boss's new phase.
```
Short ominous warning sting: low brass swell and a deep metallic hit, danger arriving. Stylised game sound, clean, no voices.
```

**ylost**: 1 s. A crate lost.
```
Short disappointed falling tone, two notes dropping, something lost. Stylised game interface sound, clean and dry, no music, no voices.
```

---

## What it costs

Your prompt box showed 68 credits a go, so the whole list, 54 sounds plus second takes of the
busy ones (around 65 goes), is roughly 4,500 credits, about a ninth of your 40,000. Setting exact
lengths can change the price per go: the box shows it before you click.
