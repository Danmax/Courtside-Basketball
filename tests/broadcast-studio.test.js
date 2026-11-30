import test from 'node:test';
import assert from 'node:assert/strict';
import { initialStudio, newGraphic, GRAPHIC_TYPES, validateGraphic, validateStudio, publishGraphic, savePreset, activeCue, readStudio, writeStudio, exportStudio, importStudio, STUDIO_KEY } from '../src/broadcast-studio.js';
import { changeState } from '../server/state.js';
import { SharedStorage } from '../src/shared-storage.js';
const graphic = (type = 'presenter') => ({ ...newGraphic(type), ...(type === 'stinger' ? { image: 'data:image/png;base64,iVBORw0KGgo=' } : {}), title: type === 'presenter' ? '<Alex & Co>' : 'Courtside', subtitle: 'Host / analyst', body: 'Tonight at 7 PM', recap: { homeName: 'Wolves', awayName: 'Falcons', homeScore: 72, awayScore: 68, label: 'Final score' } });

test('all studio templates validate and preserve literal user text', () => {
  for (const type of Object.keys(GRAPHIC_TYPES)) assert.equal(validateGraphic(graphic(type)).type, type);
  assert.equal(validateGraphic(graphic()).title, '<Alex & Co>');
  assert.equal(validateGraphic({ ...graphic(), body: 'Line one\nLine two' }).body, 'Line one\nLine two');
  assert.equal(validateGraphic({ ...graphic(), title: 'Guest\nName' }).title, 'Guest Name');
});

test('publishing captures immutable snapshots on independent layers and timestamp expiry never changes data', () => {
  const initial = initialStudio(), draft = graphic(), live = publishGraphic(initial, draft, 1000, 'first-cue');
  assert.equal(initial.live.lower, null); assert.equal(live.live.lower.graphic.title, draft.title);
  draft.title = 'Changed draft'; assert.notEqual(live.live.lower.graphic.title, draft.title);
  const both = publishGraphic(live, graphic('marquee'), 2000, 'ticker-cue');
  assert.equal(both.live.lower.id, 'first-cue'); assert.equal(both.live.ticker.id, 'ticker-cue');
  const before = structuredClone(both);
  assert.equal(activeCue(both.live.lower, 999), null); assert.ok(activeCue(both.live.lower, 10999)); assert.equal(activeCue(both.live.lower, 11000), null);
  assert.ok(activeCue(both.live.ticker, 999999999)); assert.deepEqual(both, before);
});

test('saved presets remain separate from the live snapshot and duplicate IDs are rejected', () => {
  const draft = graphic(), saved = savePreset(initialStudio(), draft), live = publishGraphic(saved, draft, 1000);
  const edited = savePreset(live, { ...draft, title: 'Updated name' });
  assert.equal(edited.presets.length, 1); assert.equal(edited.presets[0].title, 'Updated name'); assert.equal(edited.live.lower.graphic.title, draft.title);
  assert.throws(() => validateStudio({ ...saved, presets: [draft, draft] }), /unique/);
  assert.throws(() => validateStudio({ ...saved, presets: Array.from({ length: 41 }, (_, i) => ({ ...draft, id: 'preset-' + i })) }), /40/);
});

test('validation rejects oversized copy, CSS injection, remote images, invalid scores and invalid timings', () => {
  for (const value of [{ ...graphic(), accent: 'red;display:none' }, { ...graphic(), image: 'https://example.com/logo.png' }, { ...graphic(), durationMs: 4999 }, { ...graphic(), durationMs: 120001 }, { ...graphic(), body: 'x'.repeat(281) }, { ...graphic('recap'), recap: { ...graphic('recap').recap, homeScore: -1 } }, { ...graphic('marquee'), body: '' }]) assert.throws(() => validateGraphic(value));
  const live = publishGraphic(initialStudio(), graphic(), 1000);
  assert.throws(() => validateStudio({ ...live, live: { ...live.live, ticker: live.live.lower } }), /layer/);
  assert.throws(() => validateStudio({ ...live, live: { ...live.live, lower: { ...live.live.lower, endsAt: 1 } } }), /time/);
});

test('portable backups retain all templates and always import off air', () => {
  let studio = initialStudio(); for (const type of Object.keys(GRAPHIC_TYPES)) studio = savePreset(studio, graphic(type));
  studio = publishGraphic(studio, graphic(), 1000);
  const restored = importStudio(exportStudio(studio)); assert.equal(restored.presets.length, 9); assert.deepEqual(restored.live, initialStudio().live); assert.ok(studio.live.lower);
  assert.throws(() => importStudio('{'), /valid JSON/); assert.throws(() => importStudio('{"format":"other"}'), /Unsupported/);
});

test('corrupt and failed local writes preserve saved data and conditional studio writes reject stale edits', () => {
  let raw = '{broken', fail = false; const storage = { getItem() { return raw; }, setItem(key, value) { if (fail) throw new Error('Quota'); raw = value; } };
  assert.throws(() => readStudio(storage), /recovery/); assert.equal(raw, '{broken');
  writeStudio(storage, initialStudio(), raw); const before = raw; fail = true;
  assert.throws(() => writeStudio(storage, savePreset(initialStudio(), graphic()), before), /Quota/); assert.equal(raw, before);
  assert.throws(() => writeStudio(storage, initialStudio(), 'old'), /changed/);
});

test('shared studio mutations preserve game and tournament data and reject stale revisions', async () => {
  const current = { revision: 3, game: null, tournament: null, studio: null }, value = publishGraphic(initialStudio(), graphic(), 1000);
  const input = { key: STUDIO_KEY, value, revision: 3, mutationId: crypto.randomUUID() }, next = changeState(current, input);
  assert.equal(next.revision, 4); assert.deepEqual(next.studio, value); assert.equal(next.game, null); assert.equal(next.tournament, null); assert.equal(current.studio, null);
  assert.throws(() => changeState(next, input), /another device/);
  const viewer = new SharedStorage({ state: next, readOnly: true, request: () => { throw new Error('Should not write'); } });
  assert.equal(JSON.parse(viewer.getItem(STUDIO_KEY)).live.lower.graphic.title, value.live.lower.graphic.title);
  await assert.rejects(viewer.save(STUDIO_KEY, JSON.stringify(value), viewer.getItem(STUDIO_KEY)), /read-only/);
});
