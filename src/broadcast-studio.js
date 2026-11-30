import { validateImage } from './profiles.js';
import { initialSoundboard, validateSoundboard } from './event-sounds.js';
export const STUDIO_KEY = 'courtside_broadcast_studio_v1';
export const MAX_STUDIO_BYTES = 3 * 1024 * 1024;
export const GRAPHIC_TYPES = {
  interview: 'Pregame interview', presenter: 'Presenter name & title', recap: 'Game recap',
  marquee: 'Scrolling banner', sponsor: 'Sponsor mention', hashtags: 'Game hashtags',
  event: 'Upcoming event', message: 'Custom message',
  stinger: 'Logo stinger transition',
};
export const STINGER_SOURCES = { league: 'League logo', tournament: 'Tournament logo', team: 'Team logo' };
export const STINGER_BACKGROUNDS = { classic: 'Classic panels', large: 'Large logo backdrop', pattern: '30° logo pattern' };
export const STINGER_STYLES = { sweep: 'Diagonal sweep', split: 'Split doors', iris: 'Circle reveal' };
export const graphicLayer = graphic => graphic.type === 'stinger' ? 'stinger' : graphic.type === 'marquee' ? 'ticker' : 'lower';
const fail = message => { throw new Error(message); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
function text(value, label, limit, required = false, multiline = false) {
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) fail(`${label} ${required ? 'is required and ' : ''}must be at most ${limit} characters.`);
  return multiline ? value.trim() : value.trim().replace(/\s+/g, ' ');
}
export const initialStudio = () => ({ version: 1, presets: [], live: { lower: null, ticker: null, stinger: null }, soundboard: initialSoundboard() });
export function newGraphic(type = 'presenter', identity = globalThis.crypto.randomUUID()) {
  return { id: identity, type, title: '', subtitle: '', body: '', image: '', accent: '#79c8ff', durationMs: type === 'stinger' ? 2400 : type === 'marquee' || type === 'interview' ? 0 : 10000, speed: 70, recap: { homeName: '', awayName: '', homeScore: 0, awayScore: 0, label: 'Game recap' }, ...(type === 'stinger' ? { stinger: { source: 'league', style: 'sweep' } } : {}) };
}
export function validateGraphic(value) {
  if (!object(value) || !id(value.id) || !Object.hasOwn(GRAPHIC_TYPES, value.type)) fail('Invalid studio graphic.');
  const result = { id: value.id, type: value.type };
  result.title = text(value.title, 'Title / name', value.type === 'marquee' ? 32 : 100, true);
  result.subtitle = text(value.subtitle, 'Subtitle', 160);
  result.body = text(value.body, 'Message', value.type === 'marquee' ? 600 : 280, value.type === 'marquee', value.type !== 'marquee');
  result.image = validateImage(value.image);
  if (typeof value.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.accent)) fail('Choose a valid accent color.');
  result.accent = value.accent.toLowerCase();
  if (value.type === 'stinger') {
    if (!object(value.stinger) || !Object.hasOwn(STINGER_SOURCES, value.stinger.source) || !Object.hasOwn(STINGER_STYLES, value.stinger.style)) fail('Choose a stinger logo source and animation style.');
    if (!result.image) fail('Add a league, tournament or team logo for the stinger.');
    if (!Number.isSafeInteger(value.durationMs) || value.durationMs < 1500 || value.durationMs > 4000 || value.durationMs % 100) fail('Stinger duration must be 1.5–4 seconds in 0.1 second steps.');
    const background = value.stinger.background ?? 'classic', opacity = value.stinger.opacity ?? 12, lines = value.stinger.lines ?? true, shine = value.stinger.shine ?? false;
    if (!Object.hasOwn(STINGER_BACKGROUNDS, background) || !Number.isInteger(opacity) || opacity < 5 || opacity > 30 || typeof lines !== 'boolean' || typeof shine !== 'boolean') fail('Choose a valid stinger background, opacity (5–30%), lines and shine.');
    result.stinger = { source: value.stinger.source, style: value.stinger.style, background, opacity, lines, shine };
  } else if (!Number.isSafeInteger(value.durationMs) || (value.durationMs !== 0 && (value.durationMs < 5000 || value.durationMs > 120000))) fail('Display time must be 5–120 seconds, or 0 to hold until hidden.');
  result.durationMs = value.durationMs;
  if (!Number.isInteger(value.speed) || value.speed < 20 || value.speed > 150) fail('Banner speed must be 20–150 pixels per second.');
  result.speed = value.speed;
  result.recap = null;
  if (value.type === 'recap') {
    if (!object(value.recap)) fail('Enter both teams and scores for the recap.');
    const recap = value.recap;
    result.recap = { homeName: text(recap.homeName, 'Home team', 80, true), awayName: text(recap.awayName, 'Away team', 80, true), label: text(recap.label, 'Score label', 40, true) };
    for (const key of ['homeScore', 'awayScore']) {
      if (!Number.isSafeInteger(recap[key]) || recap[key] < 0 || recap[key] > 1000000) fail('Recap scores must be whole numbers from 0–1,000,000.');
      result.recap[key] = recap[key];
    }
  }
  return result;
}
function validateCue(value, layer) {
  if (value === null) return null;
  if (!object(value) || !id(value.id) || !Number.isSafeInteger(value.startedAt) || value.startedAt < 0) fail('Invalid broadcast cue.');
  const graphic = validateGraphic(value.graphic);
  if (graphicLayer(graphic) !== layer) fail('This graphic belongs on a different output layer.');
  const expectedEnd = graphic.durationMs ? value.startedAt + graphic.durationMs : null;
  if (!Number.isSafeInteger(expectedEnd ?? 0) || value.endsAt !== expectedEnd) fail('Invalid broadcast display time.');
  return { id: value.id, graphic, startedAt: value.startedAt, endsAt: value.endsAt };
}
export function validateStudio(value) {
  if (!object(value) || value.version !== 1 || !Array.isArray(value.presets) || value.presets.length > 40 || !object(value.live)) fail('Invalid studio data (maximum 40 saved presets).');
  const presets = value.presets.map(validateGraphic);
  if (new Set(presets.map(preset => preset.id)).size !== presets.length) fail('Saved studio graphics need unique identities.');
  const result = { version: 1, presets, live: { lower: validateCue(value.live.lower, 'lower'), ticker: validateCue(value.live.ticker, 'ticker'), stinger: validateCue(value.live.stinger ?? null, 'stinger') }, soundboard: validateSoundboard(value.soundboard) };
  if (new TextEncoder().encode(JSON.stringify(result)).length > MAX_STUDIO_BYTES) fail('Studio data exceeds the 3 MB limit. Export a backup and reduce saved images or presets.');
  return result;
}
export function publishGraphic(studio, draft, now, cueId = globalThis.crypto.randomUUID()) {
  const next = validateStudio(studio), graphic = validateGraphic(draft);
  const layer = graphicLayer(graphic);
  next.live[layer] = { id: cueId, graphic, startedAt: now, endsAt: graphic.durationMs ? now + graphic.durationMs : null };
  return validateStudio(next);
}
export const activeCue = (cue, now) => cue && now >= cue.startedAt && (cue.endsAt === null || now < cue.endsAt) ? cue : null;
export function savePreset(studio, draft) {
  const next = validateStudio(studio), graphic = validateGraphic(draft), index = next.presets.findIndex(item => item.id === graphic.id);
  if (index < 0) next.presets.push(graphic); else next.presets[index] = graphic;
  return validateStudio(next);
}
export function exportStudio(studio) {
  const json = JSON.stringify({ format: 'courtside-broadcast-studio', version: 1, studio: validateStudio(studio) }, null, 2);
  if (new TextEncoder().encode(json).length > MAX_STUDIO_BYTES) fail('Studio backup exceeds 3 MB.');
  return json;
}
export function importStudio(json) {
  if (typeof json !== 'string' || new TextEncoder().encode(json).length > MAX_STUDIO_BYTES) fail('Choose a studio JSON backup smaller than 3 MB.');
  let file; try { file = JSON.parse(json); } catch { fail('This file is not valid JSON.'); }
  if (file?.format !== 'courtside-broadcast-studio' || file.version !== 1) fail('Unsupported studio backup format or version.');
  const studio = validateStudio(file.studio); studio.live = initialStudio().live; studio.soundboard.cue = null; delete studio.soundboard.sequence; return studio;
}
export function readStudio(storage) {
  const raw = storage.getItem(STUDIO_KEY); if (raw === null) return initialStudio();
  try { return validateStudio(JSON.parse(raw)); } catch { fail('Studio data cannot be read. Export it for recovery before importing a backup.'); }
}
export function writeStudio(storage, studio, expectedRaw) {
  const validated = validateStudio(studio); exportStudio(validated);
  if (expectedRaw !== undefined && storage.getItem(STUDIO_KEY) !== expectedRaw) fail('Studio data changed. Review the latest output and try again.');
  const json = JSON.stringify(validated);
  if (typeof storage.save === 'function') return storage.save(STUDIO_KEY, json, expectedRaw);
  storage.setItem(STUDIO_KEY, json);
}
