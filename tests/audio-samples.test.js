import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeSample, validateSample } from '../src/audio-samples.js';
import { initialStudio, validateStudio, exportStudio, importStudio } from '../src/broadcast-studio.js';
import { soundCue, validateSoundboard } from '../src/event-sounds.js';
const sample=()=>encodeSample({getChannelData:()=>new Float32Array(16000).fill(.2)},'Voice');
test('sample WAV encoding validates PCM duration and rejects remote, malformed and oversized audio',()=>{const s=sample();assert.equal(s.durationMs,1000);assert.deepEqual(validateSample(s),s);for(const patch of [{data:'https://example.com/a.wav'},{durationMs:2000},{data:'data:audio/wav;base64,AAAA'},{name:''}])assert.throws(()=>validateSample({...s,...patch}));});
test('custom pad cues retain immutable audio snapshots and sample duration',()=>{const s=sample(),cue=soundCue('score',500,'custom',s);assert.equal(cue.endsAt,1500);s.name='Edited';assert.equal(cue.sample.name,'Voice');assert.throws(()=>validateSoundboard({volume:.5,muted:false,cue:{...cue,endsAt:2000}}));});
test('studio backup includes samples and imports without replaying a saved recording',()=>{const studio=initialStudio();studio.soundboard.samples={score:sample()};studio.soundboard.cue=soundCue('score',500,'custom',studio.soundboard.samples.score);const restored=importStudio(exportStudio(studio));assert.deepEqual(restored.soundboard.samples,studio.soundboard.samples);assert.equal(restored.soundboard.cue,null);assert.throws(()=>validateStudio({...studio,soundboard:{...studio.soundboard,samples:{unknown:sample()}}}));});
