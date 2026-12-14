/* P5 core entry: keep the v1 global name while loading the extracted core. */
(() => {
  if (!window.IsekaiCore) {
    throw new Error('engine-core.js must load before engine-entry.js');
  }
  window.Isekai = window.IsekaiCore;
})();
