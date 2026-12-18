// Footage recorder (tools/footage/README.md), loaded first on /record: the recorder draws
// every frame itself, at 1920 x 1080, so the game's own frame loop never starts and the
// canvas ignores the window's size and pixel density.
(function () {
  'use strict';
  window.requestAnimationFrame = () => 0;
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 1 });
  const SS = (globalThis.SS = globalThis.SS || {});
  const size = { w: 1920, h: 1080, safe: undefined };
  Object.defineProperty(SS, 'viewport', { get: () => () => size, set: () => {}, configurable: true });
})();
