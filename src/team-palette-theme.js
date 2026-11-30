import { colorCss, dominantLogoColor, teamPalette } from './team-palette.js';
import { MAX_IMAGE_CHARS } from './profiles.js';

const cache = new Map(), CACHE_LIMIT = 16;
export function loadLogoPalette(source) {
  if (cache.has(source)) return cache.get(source);
  const promise = (async () => {
    if (typeof source !== 'string' || source.length > MAX_IMAGE_CHARS || !/^data:image\/(png|jpeg|webp);base64,/.test(source)) return null;
    const image = new Image(); image.src = source; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) return null;
    const scale = 48 / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
    context.drawImage(image, (48 - width) / 2, (48 - height) / 2, width, height);
    const color = dominantLogoColor(context.getImageData(0, 0, 48, 48).data);
    return color ? teamPalette(color) : null;
  })().catch(() => null);
  cache.set(source, promise); if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return promise;
}

export function createTeamPaletteTheme(root, panels, { loadPalette = loadLogoPalette } = {}) {
  const sources = new Map();
  const panelProperties = ['--score-bg-start', '--score-bg-end', '--score-text', '--score-muted', '--score-badge-background'];
  function apply(teamId, palette) {
    const panel = panels[teamId], suffix = teamId.toLowerCase();
    if (!palette) {
      root.style.removeProperty('--' + suffix); root.style.removeProperty('--spotlight-' + suffix);
      panelProperties.forEach(property => panel.style.removeProperty(property)); delete panel.dataset.logoPalette; return;
    }
    root.style.setProperty('--' + suffix, colorCss(palette.accent));
    root.style.setProperty('--spotlight-' + suffix, colorCss(palette.spotlightAccent));
    for (const [property, key] of [['--score-bg-start', 'start'], ['--score-bg-end', 'end'], ['--score-text', 'text'], ['--score-muted', 'muted'], ['--score-badge-background', 'badge']]) panel.style.setProperty(property, colorCss(palette[key]));
    panel.dataset.logoPalette = 'ready';
  }
  return {
    update(teamId, source = '') {
      if (!panels[teamId] || sources.get(teamId)?.source === source) return;
      const token = { source }; sources.set(teamId, token); apply(teamId, null);
      if (source) void Promise.resolve().then(() => loadPalette(source)).then(palette => {
        if (sources.get(teamId) === token) apply(teamId, palette);
      }).catch(() => { /* A failed logo retains the standard team palette. */ });
    },
  };
}
