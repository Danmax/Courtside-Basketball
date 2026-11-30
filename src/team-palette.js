// Pure color analysis. No DOM, storage, or changes to game data.
export function contrastRatio(first, second) {
  const luminance = color => color.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
const mix = (first, second, amount) => first.map((channel, index) => Math.round(channel * (1 - amount) + second[index] * amount));
export const colorCss = color => `rgb(${color.join(' ')})`;
function readableColor(color, backgrounds, minimum) {
  for (let step = 0; step <= 100; step++) {
    const candidate = mix(color, [255, 255, 255], step / 100);
    if (backgrounds.every(background => contrastRatio(candidate, background) >= minimum)) return candidate;
  }
  return [255, 255, 255];
}
// A white video frame is the lightest backing for the existing translucent card.
export const SPOTLIGHT_BACKGROUNDS = [
  mix([12, 21, 34], [255, 255, 255], .26),
  mix([18, 28, 45], [255, 255, 255], .32),
  mix([25, 38, 56], [255, 255, 255], .26),
];
export function teamPalette(brand) {
  if (!Array.isArray(brand) || brand.length !== 3 || !brand.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255)) return null;
  const text = [247, 250, 255], base = [14, 21, 32];
  let start = mix(base, brand, .28), end = mix(base, brand, .12);
  const envelope = () => start.map((channel, index) => Math.max(channel, end[index]));
  while (contrastRatio(text, envelope()) < 7) { start = mix(start, [0, 0, 0], .05); end = mix(end, [0, 0, 0], .05); }
  const backgrounds = [start, end, envelope(), [52, 63, 77]];
  const lightBadge = [250, 252, 255], darkBadge = [12, 18, 28];
  return {
    brand: [...brand], start, end, text,
    muted: readableColor([177, 191, 210], backgrounds, 4.5),
    accent: readableColor(brand, backgrounds, 4.5),
    spotlightAccent: readableColor(brand, SPOTLIGHT_BACKGROUNDS, 4.5),
    badge: contrastRatio(brand, lightBadge) >= contrastRatio(brand, darkBadge) ? lightBadge : darkBadge,
  };
}

export function dominantLogoColor(pixels) {
  const all = new Map(), colorful = new Map(); let visible = 0, colored = 0;
  function add(buckets, color, weight) {
    const key = color.map(channel => channel >> 5).join(':');
    const bucket = buckets.get(key) || { weight: 0, channels: [0, 0, 0] };
    bucket.weight += weight;
    color.forEach((channel, index) => { bucket.channels[index] += channel * weight; }); buckets.set(key, bucket);
  }
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255; if (alpha < .25) continue;
    const color = [pixels[index], pixels[index + 1], pixels[index + 2]];
    add(all, color, alpha); visible += alpha;
    const chroma = Math.max(...color) - Math.min(...color);
    if (chroma >= 24 && Math.max(...color) > 40) {
      add(colorful, color, alpha * (1 + chroma / 255)); colored += alpha;
    }
  }
  if (!visible) return null;
  const buckets = colored >= visible * .04 ? colorful : all;
  const winner = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
  return winner.channels.map(channel => Math.round(channel / winner.weight));
}
