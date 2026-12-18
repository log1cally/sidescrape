// Prepares the Kenney art for the game: writes assets/kenney/game/ from the packs' own
// files (assets/kenney/tanks, terrain, smoke). Run it again only if those change:
//   node tools/prep_kenney.js
// What it makes:
//   body_<design>_<blue|red|wreck>.png    each of the 8 hull designs in each team's colour
//                                          and as a charred wreck (tracks keep their colour)
//   barrel_<b1..b3|s1..s7>_<variant>.png  the plain barrels (the pack's own blue and red) and
//                                          the dark "special" ones with their red tip in the
//                                          team's colour; wrecks charred
//   <name>.png                            props, trees, plants and rocks cropped to what's
//                                          visible, so their size matches the game's circles
//   tracks.png                            the tread print, darkened to earth
'use strict';
const fs = require('fs'), path = require('path');
const A = require('./artprep');

const SRC = path.join(__dirname, '..', 'assets', 'kenney');
const OUT = path.join(SRC, 'game');
fs.mkdirSync(OUT, { recursive: true });
const T = (n) => A.read(path.join(SRC, 'tanks', n + '.png'));
const V = (n) => A.read(path.join(SRC, 'terrain', `towerDefense_tile${n}.png`));
const save = (name, img) => A.write(path.join(OUT, name + '.png'), img);

const TEAM = { blue: [64, 152, 216], red: [224, 72, 56] };   // the pack's own blue and red
const BODIES = ['blue', 'red', 'green', 'sand', 'dark', 'bigRed', 'darkLarge', 'huge'];
const STEEL = { dark: true, bigRed: true, darkLarge: true, huge: true };   // grey designs keep some steel

let n = 0;
for (const b of BODIES) {
  const im = T('tankBody_' + b), ref = A.paintLum(im), keep = STEEL[b] ? 0.3 : 0;
  save(`body_${b}_blue`, A.recolour(im, A.teamPaint(TEAM.blue, ref, keep)));
  save(`body_${b}_red`, A.recolour(im, A.teamPaint(TEAM.red, ref, keep)));
  save(`body_${b}_wreck`, A.recolour(im, A.wreckPaint));
  n += 3;
}
for (const k of [1, 2, 3]) {
  save(`barrel_b${k}_blue`, T(`tankBlue_barrel${k}`));
  save(`barrel_b${k}_red`, T(`tankRed_barrel${k}`));
  save(`barrel_b${k}_wreck`, A.recolour(T(`tankBlue_barrel${k}`), A.wreckPaint));
  n += 3;
}
// Special barrels: dark steel with a red tip; the tip takes the team's colour.
const tip = (team) => (r, g, b) => (r > 150 && g < 110 ? TEAM[team].map((v) => v * A.lum(r, g, b) / 105) : [r, g, b]);
for (let k = 1; k <= 7; k++) {
  const im = T('specialBarrel' + k);
  save(`barrel_s${k}_blue`, A.recolour(im, tip('blue')));
  save(`barrel_s${k}_red`, A.recolour(im, tip('red')));
  save(`barrel_s${k}_wreck`, A.recolour(im, A.wreckPaint));
  n += 3;
}
const CROP = {
  crateWood: T('crateWood'), drumRust: T('barrelRust_top'), fence: T('fenceYellow'), sandbag: T('sandbagBrown'),
  treeGreen: T('treeGreen_large'), treeGreenS: T('treeGreen_small'), treeBrown: T('treeBrown_large'), treeBrownS: T('treeBrown_small'),
  bush1: V(130), bush2: V(131), plant1: V(132), plant2: V(134), rock1: V(135), rock2: V(136), rock3: V(137),
};
for (const [k, im] of Object.entries(CROP)) { save(k, A.trim(im)); n++; }
// The tread print is pale grey (for darker ground than ours): make it earth.
save('tracks', A.recolour(T('tracksSmall'), (r, g, b) => { const l = A.lum(r, g, b) / 255; return [36 + 34 * l, 28 + 28 * l, 18 + 18 * l]; }));
n++;
console.log(`${n} images written to ${path.relative(process.cwd(), OUT) || OUT}`);
