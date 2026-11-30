import test from 'node:test';
import assert from 'node:assert/strict';
import { stingerTiming, stingerCoverage, STINGER_FPS } from '../src/stinger.js';
import { newGraphic, initialStudio, validateGraphic, validateStudio, publishGraphic, savePreset, importStudio, exportStudio, STINGER_SOURCES, STINGER_STYLES, activeCue } from '../src/broadcast-studio.js';
const graphic = () => ({ ...newGraphic('stinger'), title: 'League finals', image: 'data:image/png;base64,iVBORw0KGgo=' });

test('every logo source and animation style has a finite validated stinger snapshot', () => {
  for (const source of Object.keys(STINGER_SOURCES)) for (const style of Object.keys(STINGER_STYLES)) {
    const value = { ...graphic(), stinger: { source, style } };
    assert.deepEqual(validateGraphic(value).stinger, { source, style, background: 'classic', opacity: 12, lines: true, shine: false });
  }
  for (const patch of [{ image: '' }, { stinger: null }, { stinger: { source: 'remote', style: 'sweep' } }, { stinger: { source: 'team', style: '<svg>' } }, { durationMs: 0 }, { durationMs: 1499 }, { durationMs: 4001 }, { durationMs: 2550 }, { durationMs: NaN }]) assert.throws(() => validateGraphic({ ...graphic(), ...patch }));
});

test('stingers cover the entire frame at the cut and start/end transparent at every supported duration', () => {
  for (let duration = 1500; duration <= 4000; duration += 100) {
    const timing = stingerTiming(duration), count = duration / 1000 * STINGER_FPS;
    assert.equal(count, Math.round(count));
    assert.equal(stingerCoverage(0, duration), 0); assert.equal(stingerCoverage(duration, duration), 0);
    assert.equal(timing.cutPointMs, duration / 2);
    for (const t of [timing.coveredFromMs, timing.cutPointMs, timing.coveredToMs]) assert.equal(stingerCoverage(t, duration), 1);
    for (let frame = 0; frame <= count; frame++) {
      const coverage = stingerCoverage(frame * 1000 / STINGER_FPS, duration); assert.ok(coverage >= 0 && coverage <= 1);
    }
  }
});

test('scheduled stingers leave lower thirds intact and expire without replay or game changes', () => {
  const lower = { ...newGraphic(), title: 'Presenter' }, ticker = { ...newGraphic('marquee'), title: 'News', body: 'Game night' };
  const before = publishGraphic(publishGraphic(initialStudio(), lower, 1000), ticker, 1000);
  const draft = graphic(), next = publishGraphic(before, draft, 5000, 'transition');
  assert.deepEqual(next.live.lower, before.live.lower); assert.deepEqual(next.live.ticker, before.live.ticker);
  draft.image = ''; assert.ok(next.live.stinger.graphic.image);
  assert.equal(activeCue(next.live.stinger, 4999), null); assert.ok(activeCue(next.live.stinger, 6000)); assert.equal(activeCue(next.live.stinger, 7400), null);
  assert.throws(() => validateStudio({ ...next, live: { ...next.live, lower: next.live.stinger } }), /layer/);
  assert.throws(() => validateStudio({ ...next, live: { ...next.live, stinger: next.live.lower } }), /layer/);
});

test('old studio backups remain valid and new logo presets restore off air', () => {
  const old = initialStudio(); delete old.live.stinger;
  assert.equal(validateStudio(old).live.stinger, null); assert.equal(old.live.stinger, undefined);
  const preset = graphic(), studio = publishGraphic(savePreset(initialStudio(), preset), preset, 1000);
  const restored = importStudio(exportStudio(studio)); assert.equal(restored.presets[0].image, preset.image); assert.deepEqual(restored.live, initialStudio().live);
});

test('background options validate, survive backups and reject unsafe settings', () => {
  for (const background of ['classic', 'large', 'pattern']) {
    const draft = { ...graphic(), stinger: { source: 'team', style: 'sweep', background, opacity: 18, lines: true, shine: true } };
    const restored = importStudio(exportStudio(savePreset(initialStudio(), draft)));
    assert.deepEqual(restored.presets[0].stinger, draft.stinger);
  }
  for (const patch of [{ background: 'url(x)' }, { opacity: 0 }, { opacity: 31 }, { opacity: 12.5 }, { shine: 'true' }, { lines: 1 }]) assert.throws(() => validateGraphic({ ...graphic(), stinger: { ...graphic().stinger, ...patch } }));
});
