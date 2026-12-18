// Makes the "AI art (Gemini)" style: every tank, the ground, props and effects, drawn by
// Google's Gemini image model (Nano Banana 2.1) through the Gemini API, then cut out,
// sized and recoloured for the game. Plain Node 18 or newer, no packages.
//
// Your API key stays on your computer and never goes in the code:
//   Put the key in sidescrape/.env.gemini (one line: GEMINI_API_KEY=your-key), then use
//   npm run art:gemini -- --style   (or node --env-file=.env.gemini tools/gemini_art.js ...)
//   Or for one PowerShell window only: $env:GEMINI_API_KEY = "paste-your-key-here"
//   node tools/gemini_art.js --list                  what it will make, and the cost
//   node tools/gemini_art.js --style                 step 1: three style samples to judge
//   node tools/gemini_art.js                         step 2: everything else, in that style
//   node tools/gemini_art.js --only warden,grass1    redo just these (asset names from --list)
//   node tools/gemini_art.js --process               redo the cutting out only (free)
// Options: --model gemini-3-pro-image (Nano Banana Pro: better, $0.134 an image)
//          --size 2K (sharper source images, $0.05 each on 2.1); --max 40 (stop after 40 images)
//
// What it writes:
//   tools/gemini_raw/<asset>.png   what Gemini sent back, untouched (not needed to play)
//   assets/gemini/<key>.png        the game's images: cut out, cropped, sized; hulls in
//                                  blue, red and wreck versions, like the Kenney ones
//   assets/gemini/manifest.js      the list of finished images, which the game reads
// The game uses any finished image straight away (Settings: Art style: AI art); anything not
// made yet is drawn from the Kenney packs, so a half-finished run still plays.
'use strict';
const fs = require('fs'), path = require('path');
const A = require('./artprep');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(__dirname, 'gemini_raw');
const OUT = path.join(ROOT, 'assets', 'gemini');
const STYLE_SET = ['body_warden', 'grass1', 'treeGreen'];   // step 1: the three the rest copy
const PRICE = { 'gemini-nano-banana-2.1': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 }, 'gemini-3-pro-image': { '1K': 0.134, '2K': 0.134, '4K': 0.24 } };

// ---- The prompts -----------------------------------------------------------------------------
const STYLE = 'Top-down 2D game art for a tank battle game, seen from directly above (orthographic, no perspective, no tilt). ' +
  'Clean flat cartoon style like a polished mobile strategy game: bold dark outlines, simple soft shading, slightly chunky proportions, ' +
  'muted natural colours. No text, no letters, no numbers, no logos, no watermark, no cast shadow.';
const ON = {
  magenta: 'One single object, centred, on a perfectly flat, solid pure magenta (#FF00FF) background that fills the whole image. ' +
    'No magenta or pink anywhere on the object itself. Leave a clear margin of background all round the object.',
  black: 'Centred on a perfectly flat, solid pure black (#000000) background that fills the whole image. Leave a margin of black all round.',
  white: 'Centred on a perfectly flat, solid pure white (#FFFFFF) background that fills the whole image. Leave a margin of white all round.',
  tile: 'A seamless, tileable square texture that fills the whole image edge to edge: no border, no frame, no vignette, no single objects, even lighting. ' +
    'Keep it calm and low-contrast so tanks drawn on top stand out: soft colour variation and gentle shading, no dark outlines, no busy doodles.',
};
const COPY = 'Match the art style of the reference images exactly: the same outline weight, shading, colour palette and level of detail. ' +
  'The references only show the style (their magenta backgrounds are not part of it); draw the new subject described below.';

// Hulls are drawn pointing up, then turned to face down like the Kenney ones; they're
// painted plain light grey so the game can recolour them blue and red.
const hull = (what) => `A ${what} seen from directly above, pointing straight UP: the front of the tank at the top of the image. ` +
  'Two dark grey caterpillar tracks run the full length of the left and right sides. Painted plain light grey all over, with dark grey tracks. ' +
  'NO gun barrel at all: the gun is drawn separately.';
const turreted = (what) => hull(`${what}, with a round turret dome in the middle of the hull`);
const casemate = (what) => hull(`${what}, with no turret: a low, flat-topped armoured casemate built into the front half of the hull`);
const gun = (what) => `A single ${what}, seen from directly above, perfectly straight and vertical: the muzzle at the TOP, the flat base end at the bottom. Dark steel grey.`;

const TANKS = {
  kestrel: [turreted('small, fast, light scout tank with a narrow, low hull'), gun('short, thin light tank gun barrel')],
  marten: [turreted('small light scout tank, a little bigger and boxier than a scout'), gun('short light tank gun barrel with a small muzzle brake')],
  warden: [turreted('medium tank with a balanced, sturdy hull and sloped front armour'), gun('medium tank gun barrel with a muzzle brake')],
  lancer: [turreted('sleek medium tank with a long, narrow hull'), gun('long, slim medium tank gun barrel')],
  bastion: [turreted('heavy tank with a thick, wide hull and a big armoured front plate'), gun('thick heavy tank gun barrel with a large muzzle brake')],
  ironside: [turreted('large heavy tank with thick armour skirts down both sides'), gun('thick heavy tank gun barrel with a bore evacuator bulge')],
  stalker: [casemate('low, sleek tank destroyer'), gun('long tank destroyer gun barrel with a muzzle brake')],
  hammer: [casemate('heavy, wide tank destroyer with a thick front plate'), gun('very thick, heavy tank destroyer gun barrel with a big muzzle brake')],
  harrier: [turreted('modern fast light tank with an angular, wedge-shaped hull'), gun('slim modern light tank gun barrel')],
  vespid: [turreted('small light tank with a compact hull'), gun('pair of thin machine-gun barrels side by side, joined at the base')],
  pyre: [turreted('medium tank with a large round fuel tank on the back deck'), gun('short, wide flamethrower nozzle with a flared, scorched tip')],
  sentinel: [turreted('modern medium tank with angular armour and side skirts'), gun('modern medium tank gun barrel with a thermal sleeve')],
  monolith: [turreted('huge, blocky modern heavy tank'), gun('long, thick heavy tank gun barrel with a muzzle brake')],
  bulwark: [turreted('enormous super-heavy tank, very wide, with layered armour plates'), gun('massive, thick super-heavy tank gun barrel')],
  tempest: [casemate('sleek modern tank destroyer with an angular, low hull'), gun('long modern tank destroyer gun barrel')],
  leviathan: [casemate('gigantic super-heavy tank destroyer, very long and wide'), gun('enormous, very long and thick artillery-sized gun barrel with a huge muzzle brake')],
};

// Each asset: the prompt, its background, the picture's shape, and how it's finished.
//   kind  hull | barrel (team versions) | sprite (cut out) | glow (fire, light) | ink (dark
//         smoke, prints) | tile (seamless ground) | muzzle (glow, turned to face forward)
//   box   the largest size it's kept at, in px [w, h]; save: other names it's saved as.
const ASSETS = [];
const add = (name, kind, bg, ar, box, prompt, more = {}) => ASSETS.push({ name, kind, bg, ar, box, prompt, ...more });
for (const [id, [h, b]] of Object.entries(TANKS)) {
  add('body_' + id, 'hull', 'magenta', '2:3', [96, 128], h);
  add('barrel_' + id, 'barrel', 'magenta', '1:4', [28, 112], b);
}
add('grass1', 'tile', 'tile', '1:1', [128, 128], 'Short, even green meadow grass seen from high above: nearly flat green with faint lighter and darker patches.');
add('grass2', 'tile', 'tile', '1:1', [128, 128], 'The same short green meadow grass seen from high above, with a few soft darker patches and a very few tiny flowers.');
add('sand1', 'tile', 'tile', '1:1', [128, 128], 'Warm sandy-tan quarry ground with fine grit, a medium tone (not pale or white).');
add('sand2', 'tile', 'tile', '1:1', [128, 128], 'The same warm sandy-tan quarry ground, medium tone, with a few small pebbles.');
add('dirt', 'tile', 'tile', '1:1', [128, 128], 'Packed brown earth: soft lighter and darker patches and a few small pebbles. No ruts, no stripes, no lines running one way: it must look the same from every direction.');
add('stone', 'tile', 'tile', '1:1', [128, 128], 'Grey cobblestone paving.');
add('tdSand', 'tile', 'tile', '1:1', [128, 128], 'Damp light-brown riverbank sand.');
add('water', 'tile', 'tile', '1:1', [128, 128], 'Blue river water with gentle ripples.');
add('crateWood', 'sprite', 'magenta', '1:1', [64, 64], 'A square wooden supply crate seen from above, with a cross brace on its lid.');
add('drumRust', 'sprite', 'magenta', '1:1', [64, 64], 'The round lid of a rusty orange oil drum seen from above.');
add('fence', 'sprite', 'magenta', '4:1', [128, 32], 'One straight horizontal section of a wooden farm fence seen from above: two rails between square posts.');
add('sandbag', 'sprite', 'magenta', '3:2', [96, 64], 'A short horizontal row of three beige sandbags seen from above.');
add('treeGreen', 'sprite', 'magenta', '1:1', [128, 128], 'A big round leafy green tree canopy seen from above.');
add('treeGreenS', 'sprite', 'magenta', '1:1', [72, 72], 'A small round leafy green bush seen from above.');
add('treeBrown', 'sprite', 'magenta', '1:1', [128, 128], 'A big round autumn tree canopy in orange and brown, seen from above.');
add('treeBrownS', 'sprite', 'magenta', '1:1', [72, 72], 'A small round autumn bush in orange and brown, seen from above.');
add('plant1', 'sprite', 'magenta', '1:1', [64, 64], 'A small tuft of grass seen from above.');
add('plant2', 'sprite', 'magenta', '1:1', [64, 64], 'A small leafy weed with a few yellow flowers, seen from above.');
add('rock1', 'sprite', 'magenta', '1:1', [96, 96], 'A large round grey boulder seen from above.');
add('rock2', 'sprite', 'magenta', '1:1', [96, 96], 'A large lumpy grey rock seen from above, a different shape from a round boulder.');
add('rock3', 'sprite', 'magenta', '1:1', [96, 96], 'A cluster of two grey rocks seen from above.');
add('hay', 'sprite', 'magenta', '1:1', [96, 96], 'A round hay bale seen from above, showing its golden spiral of straw.');
add('shed', 'sprite', 'magenta', '3:2', [128, 86], 'The roof of a small wooden farm shed seen from above, long side horizontal, with a ridge along the middle.');
add('roof1', 'sprite', 'magenta', '16:9', [192, 108], 'The roof of a long village house seen from above, long side horizontal: red-brown clay tiles with a ridge along the middle.');
add('roof2', 'sprite', 'magenta', '16:9', [192, 108], 'The roof of a long village house seen from above, long side horizontal: grey slate tiles with a ridge along the middle.');
add('roof3', 'sprite', 'magenta', '16:9', [192, 108], 'The roof of a long farmhouse seen from above, long side horizontal: golden thatch with a ridge along the middle.');
add('bridge', 'sprite', 'magenta', '16:9', [192, 108], 'A wooden plank bridge seen from above, running left to right: planks laid across it, a low wooden rail along each long side.');
add('bullet', 'sprite', 'magenta', '1:4', [12, 34], 'A single brass tank shell seen from directly above, pointing straight UP, with a pointed grey tip.', { save: ['bullet_blue', 'bullet_red'] });
add('bullet_dark', 'sprite', 'magenta', '1:4', [8, 22], 'A single small dark steel machine-gun bullet seen from directly above, pointing straight UP.');
add('shotOrange', 'muzzle', 'black', '9:16', [40, 64], 'A cartoon muzzle flash from a tank gun, starting at a point at the bottom centre and bursting UPWARD: a bright yellow-white core with orange flame tongues spreading out.');
add('shotLarge', 'muzzle', 'black', '9:16', [52, 72], 'A big cartoon muzzle blast from a heavy tank gun, starting at the bottom centre and bursting UPWARD and out to both sides: a bright yellow-white core with big orange flames.');
add('shotThin', 'muzzle', 'black', '1:4', [16, 56], 'A thin cartoon machine-gun muzzle flash, starting at the bottom centre and shooting UPWARD: a narrow yellow-white spike of flame.');
for (let i = 0; i < 4; i++) {
  add('boom' + i, 'glow', 'black', '1:1', [256, 256], `A cartoon fireball explosion seen from above (version ${i + 1} of 4, each a different shape): a bright yellow core, orange and red flames, dark smoky edges.`);
  add('flash' + i, 'glow', 'black', '1:1', [256, 256], `A bright white-yellow starburst flash of light (version ${i + 1} of 4, each a different shape), with soft glowing rays.`);
  add('puffW' + i, 'glow', 'black', '1:1', [128, 128], `One soft, round puff of white smoke (version ${i + 1} of 4, each a different shape).`);
  add('puffB' + i, 'ink', 'white', '1:1', [128, 128], `One soft, round cloud of thick black smoke (version ${i + 1} of 4, each a different shape).`);
}
add('tracks', 'ink', 'white', '3:4', [74, 104], 'Two parallel caterpillar-track prints pressed into mud, running straight up and down: one print along the left edge and one along the right edge, with an empty gap between them.');

// ---- Finishing an image for the game -----------------------------------------------------------
const TEAM = { blue: [64, 152, 216], red: [224, 72, 56] };
function finish(a, raw) {
  const fit = (im) => A.fit(im, a.box[0], a.box[1]);
  const out = {};
  if (a.kind === 'tile') out[a.name] = A.resize(A.seamless(raw), a.box[0], a.box[1]);
  else if (a.kind === 'hull' || a.kind === 'barrel') {
    const im = fit(A.rotate180(A.trim(A.keepLargest(A.keyMagenta(raw)))));
    if (a.kind === 'hull') {
      const ref = A.paintLum(im);
      out[a.name + '_blue'] = A.recolour(im, A.teamPaint(TEAM.blue, ref, 0.15));
      out[a.name + '_red'] = A.recolour(im, A.teamPaint(TEAM.red, ref, 0.15));
    } else { out[a.name + '_blue'] = im; out[a.name + '_red'] = im; }
    out[a.name + '_wreck'] = A.recolour(im, A.wreckPaint);
  } else if (a.kind === 'muzzle') out[a.name] = fit(A.rotate180(A.trim(A.keyGlow(raw))));
  else if (a.kind === 'glow') out[a.name] = fit(A.trim(A.keyGlow(raw)));
  else if (a.kind === 'ink') out[a.name] = fit(A.trim(A.keyInk(raw)));
  else out[a.name] = fit(A.trim(A.keepLargest(A.keyMagenta(raw))));
  for (const extra of a.save || []) out[extra] = out[a.name];
  if (a.save) delete out[a.name];
  for (const [k, im] of Object.entries(out)) A.write(path.join(OUT, k + '.png'), im);
  return Object.keys(out);
}
function writeManifest() {
  const keys = fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort();
  fs.writeFileSync(path.join(OUT, 'manifest.js'),
    '// Written by tools/gemini_art.js: the finished images of the "AI art (Gemini)" style. Don\'t edit by hand.\n' +
    `globalThis.SS_GEMINI_ART = ${JSON.stringify({ made: new Date().toISOString().slice(0, 10), keys })};\n`);
  return keys.length;
}

// ---- The Gemini API ----------------------------------------------------------------------------
// The Interactions API (Google's current docs), with the older generateContent call as a
// fallback if a model or account doesn't have it yet.
const API = 'https://generativelanguage.googleapis.com/v1beta';
function findImage(node) {
  // The image comes back as base64 in a "data" field; its place differs between the two APIs.
  if (!node || typeof node !== 'object') return null;
  if (typeof node.data === 'string' && node.data.length > 1000) return node.data;
  for (const v of Object.values(node)) { const f = findImage(v); if (f) return f; }
  return null;
}
async function callGemini(key, model, size, a, refs) {
  const text = [refs.length ? COPY : '', STYLE, a.prompt, ON[a.bg]].filter(Boolean).join('\n\n');
  const tries = [
    () => ({
      url: `${API}/interactions`,
      headers: { 'Api-Revision': '2026-05-20' },
      body: {
        model,
        input: [...refs.map((d) => ({ type: 'image', mime_type: 'image/png', data: d })), { type: 'text', text }],
        response_format: { type: 'image', aspect_ratio: a.ar, image_size: size, mime_type: 'image/png' },
      },
    }),
    () => ({
      url: `${API}/models/${model}:generateContent`,
      headers: {},
      body: {
        contents: [{ parts: [...refs.map((d) => ({ inline_data: { mime_type: 'image/png', data: d } })), { text }] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: a.ar, imageSize: size } },
      },
    }),
  ];
  let last = '';
  for (const make of tries) {
    const req = make();
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, ...req.headers }, body: JSON.stringify(req.body) });
      const body = await res.text();
      if (res.ok) {
        let json;
        try { json = JSON.parse(body); } catch (e) { last = 'an answer that was not JSON'; break; }
        const b64 = findImage(json);
        if (b64) return Buffer.from(b64, 'base64');
        last = 'no image in the answer (it may have been refused): ' + body.slice(0, 300);
        break;
      }
      last = `HTTP ${res.status}: ${body.slice(0, 400)}`;
      if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 15000 * (attempt + 1))); continue; }
      break;   // a 400/403/404: try the other API, or give up
    }
    if (/HTTP (401|403)/.test(last)) break;   // the key itself: no point trying the other API
  }
  throw new Error(last);
}

// ---- Running ---------------------------------------------------------------------------------
(async () => {
  const args = process.argv.slice(2), has = (f) => args.includes('--' + f);
  const opt = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
  const model = opt('model', 'gemini-nano-banana-2.1'), size = opt('size', '1K'), max = +opt('max', 500);
  const price = (PRICE[model] || {})[size];
  fs.mkdirSync(RAW, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  // Gemini sends JPEG whatever was asked for, so a raw file keeps the type it came as.
  const rawOf = (a) => { for (const e of ['.png', '.jpg']) { const p = path.join(RAW, a.name + e); if (fs.existsSync(p)) return p; } return path.join(RAW, a.name + '.png'); };
  const saveRaw = (a, buf) => {
    for (const e of ['.png', '.jpg']) { try { fs.unlinkSync(path.join(RAW, a.name + e)); } catch (err) { /* not there */ } }
    fs.writeFileSync(path.join(RAW, a.name + (buf[0] === 0xff && buf[1] === 0xd8 ? '.jpg' : '.png')), buf);
  };
  const money = (n) => (price ? `about US$${(n * price).toFixed(2)}` : 'an unknown cost (not a model I have prices for)');

  if (has('list')) {
    for (const a of ASSETS) console.log(`${fs.existsSync(rawOf(a)) ? 'made ' : 'to do'}  ${a.name.padEnd(18)} ${a.kind.padEnd(7)} ${a.ar.padEnd(5)} ${a.prompt.slice(0, 70)}`);
    const todo = ASSETS.filter((a) => !fs.existsSync(rawOf(a))).length;
    console.log(`\n${ASSETS.length} images in all, ${todo} still to make: ${money(todo)} with ${model} at ${size}, plus any you redo.`);
    return;
  }
  if (has('process')) {
    let n = 0;
    for (const a of ASSETS) if (fs.existsSync(rawOf(a))) { finish(a, A.read(rawOf(a))); n++; }
    console.log(`Finished ${n} images again; manifest lists ${writeManifest()} files.`);
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.log('No API key. Make one at https://aistudio.google.com/apikey and put it in sidescrape/.env.gemini as one line,\n  GEMINI_API_KEY=your-key\nthen run:  npm run art:gemini -- --style   (the file stays on your computer; never put the key in code)');
    process.exit(1);
  }
  let list;
  const only = opt('only', null);
  if (has('style')) list = ASSETS.filter((a) => STYLE_SET.includes(a.name));
  else if (only) {
    const want = only.split(',').map((s) => s.trim());
    list = ASSETS.filter((a) => want.includes(a.name) || want.includes(a.name.replace(/^(body|barrel)_/, '')));
    if (!list.length) { console.log('None of those names are in the list (see --list).'); process.exit(1); }
  } else {
    if (!STYLE_SET.every((n) => fs.existsSync(rawOf({ name: n })))) {
      console.log('Make the style samples first:  node tools/gemini_art.js --style\nLook at them in tools/gemini_raw/ and assets/gemini/, run --style again until you like them, then run this.');
      process.exit(1);
    }
    list = ASSETS.filter((a) => !fs.existsSync(rawOf(a)));
  }
  list = list.slice(0, max);
  // The style samples go with every other request, shrunk to 512 px, so the set matches.
  const refs = has('style') ? [] : STYLE_SET.map((n) => A.encodePNG(A.fit(A.read(rawOf({ name: n })), 512, 512)).toString('base64'));
  console.log(`Making ${list.length} images with ${model} at ${size}: ${money(list.length)}.`);
  let made = 0, failed = 0;
  for (const a of list) {
    process.stdout.write(`  ${a.name.padEnd(18)} `);
    try {
      const png = await callGemini(key, model, size, a, refs.length && !STYLE_SET.includes(a.name) ? refs : []);
      saveRaw(a, png);
      let raw;
      try { raw = A.read(rawOf(a)); } catch (e) { console.log(`saved, but can't cut it out (${e.message})`); failed++; continue; }
      console.log('done: ' + finish(a, raw).join(', '));
      made++;
    } catch (e) {
      console.log('failed: ' + e.message);
      failed++;
    }
  }
  const n = writeManifest();
  console.log(`\n${made} made, ${failed} failed (${money(made + failed)} at most). The game's list now has ${n} images.`);
  if (has('style')) console.log('Look at tools/gemini_raw/ (as Gemini drew them) and assets/gemini/ (cut out). Happy? Run without --style for the rest.');
  else if (failed) console.log('Run the same command again to retry the failed ones (made ones are skipped).');
})().catch((e) => { console.error(e.message); process.exit(1); });
