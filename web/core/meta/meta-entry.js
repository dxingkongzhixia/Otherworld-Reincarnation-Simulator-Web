/* P5 core entry: keep the v1 global name while loading the extracted core. */
(() => {
  if (!window.MetaCore) {
    throw new Error('meta-core.js must load before meta-entry.js');
  }
  window.Meta = window.MetaCore;
})();
