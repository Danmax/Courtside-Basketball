import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_PADS, eventSoundPlan, soundCue, initialSoundboard, validateSoundboard } from '../src/event-sounds.js';
import { initialStudio, validateStudio, exportStudio, importStudio, STUDIO_KEY } from '../src/broadcast-studio.js';
import { changeState } from '../server/state.js';

test('sixteen unique pads have bounded finite audio plans that fit their event windows', () => {
  assert.equal(EVENT_PADS.length, 16); assert.equal(new Set(EVENT_PADS.map(pad => pad.id)).size, 16); assert.equal(new Set(EVENT_PADS.map(pad => pad.key)).size, 16);
  for (const pad of EVENT_PADS) {
    assert.match(pad.color, /^#[a-f0-9]{6}$/i); const notes = eventSoundPlan(pad.id); assert.ok(notes.length > 0 && notes.length <= 16);
    for (const note of notes) {
      assert.ok(Number.isFinite(note.at) && note.at >= 0); assert.ok(note.duration > 0 && note.at + note.duration <= pad.durationMs / 1000);
      assert.ok(note.frequency > 0 && note.frequency < 10000); assert.ok(note.level > 0 && note.level <= .4);
      if (!note.noise) { assert.ok(note.end > 0); assert.ok(['sine', 'triangle', 'sawtooth', 'square'].includes(note.wave)); }
    }
  }
  assert.throws(() => eventSoundPlan('unknown'));
});
test('event cue validation uses fixed catalog duration and rejects invalid audio settings', () => {
  const cue = soundCue('three', 1000, 'three-cue'); assert.equal(cue.endsAt, 2800);
  for (const patch of [{ volume: -1 }, { volume: 1.01 }, { volume: NaN }, { muted: 'false' }, { cue: { ...cue, padId: '<svg>' } }, { cue: { ...cue, startedAt: -1 } }, { cue: { ...cue, endsAt: null } }, { cue: { ...cue, id: 'bad id' } }]) assert.throws(() => validateSoundboard({ ...initialSoundboard(), ...patch }));
  assert.throws(() => soundCue('score', Number.MAX_SAFE_INTEGER));
});
test('soundboard data is backward compatible and backups always clear audio cues', () => {
  const old = initialStudio(); delete old.soundboard; assert.deepEqual(validateStudio(old).soundboard, initialSoundboard()); assert.equal(old.soundboard, undefined);
  const studio = initialStudio(); studio.soundboard = { volume: .3, muted: true, cue: soundCue('defense', 2000) };
  const restored = importStudio(exportStudio(studio)); assert.deepEqual(restored.soundboard, { volume: .3, muted: true, cue: null }); assert.ok(studio.soundboard.cue);
});
test('publishing event effects preserves game data, studio presets and graphics', () => {
  const studio = initialStudio(); studio.soundboard.cue = soundCue('travel', 1000);
  const state = { revision: 7, game: null, tournament: null, studio: initialStudio() }, before = structuredClone(state);
  const next = changeState(state, { revision: 7, key: STUDIO_KEY, value: studio, mutationId: crypto.randomUUID() });
  assert.deepEqual(state, before); assert.equal(next.game, before.game); assert.equal(next.tournament, before.tournament); assert.deepEqual(next.studio.live, before.studio.live); assert.equal(next.studio.soundboard.cue.padId, 'travel');
});
