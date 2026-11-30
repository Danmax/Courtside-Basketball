import { stingerCoverage } from './stinger.js';
import { STINGER_SOURCES } from './broadcast-studio.js';
import { teamPalette, colorCss } from './team-palette.js';
import { loadLogoPalette } from './team-palette-theme.js';

const logos = new Map();
export async function prepareStinger(graphic) {
  const source = graphic.image;
  if (!logos.has(source)) {
    const pending = (async () => {
      const image = new Image(); image.src = source; await image.decode();
      if (!image.naturalWidth) throw new Error('This logo could not be read. Replace it before playing or exporting.');
      return { image, palette: await loadLogoPalette(source) };
    })();
    logos.set(source, pending);
    void pending.catch(() => { if (logos.get(source) === pending) logos.delete(source); });
    if (logos.size > 8) logos.delete(logos.keys().next().value);
  }
  return { ...await logos.get(source), art: null };
}
function fitText(ctx, value, y, size, color) {
  ctx.fillStyle = color; ctx.font = `800 ${size}px Arial, sans-serif`;
  while (ctx.measureText(value).width > 940 && size > 16) ctx.font = `800 ${--size}px Arial, sans-serif`;
  ctx.fillText(value, 960, y, 940);
}
function artwork(width, height, graphic, prepared) {
  const key = JSON.stringify([width, height, graphic.title, graphic.subtitle, graphic.accent, graphic.stinger?.source]);
  if (prepared.art?.key === key) return prepared.art.canvas;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d'); ctx.scale(width / 1920, height / 1080);
  const rgb = [1, 3, 5].map(i => parseInt((graphic.accent || '#79c8ff').slice(i, i + 2), 16));
  const colors = teamPalette(rgb), gradient = ctx.createLinearGradient(0, 0, 1920, 1080);
  gradient.addColorStop(0, colorCss(colors.start)); gradient.addColorStop(1, colorCss(colors.end)); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1920, 1080);
  ctx.fillStyle = colorCss(colors.accent); ctx.globalAlpha = .14;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(650, 0); ctx.lineTo(1160, 1080); ctx.lineTo(510, 1080); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1; ctx.strokeStyle = colorCss(colors.accent); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(1400, 0); ctx.lineTo(1910, 1080); ctx.stroke();
  const size = 330, x = 960 - size / 2, y = 540 - size / 2 - 65;
  ctx.fillStyle = colorCss(prepared.palette?.badge || colors.badge);
  ctx.beginPath(); ctx.roundRect(x - 22, y - 22, size + 44, size + 44, 28); ctx.fill();
  const image = prepared.image, scale = Math.min(size / image.naturalWidth, size / image.naturalHeight);
  ctx.drawImage(image, 960 - image.naturalWidth * scale / 2, y + (size - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, graphic.title || STINGER_SOURCES[graphic.stinger?.source] || 'COURTSIDE', 765, 58, '#f7faff');
  if (graphic.subtitle) fitText(ctx, graphic.subtitle, 830, 28, colorCss(colors.muted));
  prepared.art = { key, canvas }; return canvas;
}
// Cache the artwork once; each frame only clips and composites it.
export function drawStinger(canvas, graphic, elapsedMs, prepared, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d'), width = canvas.width, height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const coverage = reducedMotion ? (elapsedMs > 0 && elapsedMs < graphic.durationMs ? 1 : 0) : stingerCoverage(elapsedMs, graphic.durationMs);
  if (!coverage || !prepared) return;
  const art = artwork(width, height, graphic, prepared);
  ctx.save(); ctx.scale(width / 1920, height / 1080); ctx.beginPath();
  const style = graphic.stinger?.style || 'sweep';
  if (coverage === 1) ctx.rect(0, 0, 1920, 1080);
  else if (style === 'iris') ctx.arc(960, 540, Math.hypot(960, 540) * coverage, 0, Math.PI * 2);
  else if (style === 'split') { ctx.rect(0, 0, 960 * coverage, 1080); ctx.rect(1920 - 960 * coverage, 0, 960 * coverage, 1080); }
  else {
    const offset = elapsedMs < graphic.durationMs / 2 ? (coverage - 1) * 2240 : (1 - coverage) * 2240;
    ctx.moveTo(offset - 320, 0); ctx.lineTo(offset + 1920, 0); ctx.lineTo(offset + 2240, 1080); ctx.lineTo(offset, 1080); ctx.closePath();
  }
  ctx.clip(); ctx.drawImage(art, 0, 0, 1920, 1080); ctx.restore();
}
