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
  const key = JSON.stringify([width, height, graphic.title, graphic.subtitle, graphic.accent, graphic.stinger?.source, graphic.stinger?.background, graphic.stinger?.opacity, graphic.stinger?.lines, graphic.stinger?.shine]);
  if (prepared.art?.key === key) return prepared.art;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  let ctx = canvas.getContext('2d'); ctx.scale(width / 1920, height / 1080);
  const rgb = [1, 3, 5].map(i => parseInt((graphic.accent || '#79c8ff').slice(i, i + 2), 16));
  const colors = teamPalette(rgb), gradient = ctx.createLinearGradient(0, 0, 1920, 1080);
  gradient.addColorStop(0, colorCss(colors.start)); gradient.addColorStop(1, colorCss(colors.end)); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1920, 1080);
  const background = graphic.stinger?.background || 'classic', logo = prepared.image;
  if (background !== 'classic') {
    ctx.save(); ctx.globalAlpha = (graphic.stinger?.opacity ?? 12) / 100;
    const stamp = (x, y, size) => { const ratio = Math.min(size / logo.naturalWidth, size / logo.naturalHeight); ctx.drawImage(logo, x - logo.naturalWidth * ratio / 2, y - logo.naturalHeight * ratio / 2, logo.naturalWidth * ratio, logo.naturalHeight * ratio); };
    ctx.translate(960, 540); ctx.rotate(Math.PI / 6);
    if (background === 'large') stamp(260, -60, 1200);
    else for (let y = -1500; y <= 1500; y += 280) for (let x = -1800; x <= 1800; x += 320) stamp(x, y, 165);
    ctx.restore();
    const vignette = ctx.createRadialGradient(960, 600, 80, 960, 600, 680); vignette.addColorStop(0, '#0e1520aa'); vignette.addColorStop(1, '#0e152000'); ctx.fillStyle = vignette; ctx.fillRect(0, 0, 1920, 1080);
  }
  ctx.fillStyle = colorCss(colors.accent); ctx.globalAlpha = .14;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(650, 0); ctx.lineTo(1160, 1080); ctx.lineTo(510, 1080); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1; ctx.strokeStyle = colorCss(colors.accent); ctx.lineWidth = 4;
  if (graphic.stinger?.lines !== false) for (const x of [160, 178, 1400, 1430]) { ctx.globalAlpha = x === 178 || x === 1430 ? .25 : .8; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 510, 1080); ctx.stroke(); }
  ctx.globalAlpha = 1;
  const foreground = document.createElement('canvas'); foreground.width = width; foreground.height = height;
  ctx = foreground.getContext('2d'); ctx.scale(width / 1920, height / 1080);
  const size = 330, x = 960 - size / 2, y = 540 - size / 2 - 65;
  ctx.fillStyle = colorCss(prepared.palette?.badge || colors.badge);
  ctx.beginPath(); ctx.roundRect(x - 22, y - 22, size + 44, size + 44, 28); ctx.fill();
  const image = prepared.image, scale = Math.min(size / image.naturalWidth, size / image.naturalHeight);
  ctx.drawImage(image, 960 - image.naturalWidth * scale / 2, y + (size - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitText(ctx, graphic.title || STINGER_SOURCES[graphic.stinger?.source] || 'COURTSIDE', 765, 58, '#f7faff');
  if (graphic.subtitle) fitText(ctx, graphic.subtitle, 830, 28, colorCss(colors.muted));
  prepared.art = { key, canvas, foreground }; return prepared.art;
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
  ctx.clip(); ctx.drawImage(art.canvas, 0, 0, 1920, 1080);
  if (graphic.stinger?.shine) {
    const progress = reducedMotion ? .5 : Math.max(0, Math.min(1, elapsedMs / graphic.durationMs));
    const x = -900 + progress * 3700;
    ctx.save(); ctx.transform(1, 0, -.4, 1, 0, 0);
    const light = ctx.createLinearGradient(x - 250, 0, x + 250, 0); light.addColorStop(0, '#ffffff00'); light.addColorStop(.48, '#ffffff0a'); light.addColorStop(.5, '#ffffff38'); light.addColorStop(.52, '#ffffff0a'); light.addColorStop(1, '#ffffff00');
    ctx.fillStyle = light; ctx.fillRect(x - 250, 0, 500, 1080); ctx.restore();
  }
  ctx.drawImage(art.foreground, 0, 0, 1920, 1080); ctx.restore();
}
