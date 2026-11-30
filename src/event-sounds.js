import { validateSample } from './audio-samples.js';
// Event cues are presentation data; they never issue game commands.
export const EVENT_PADS = [
  { id: 'score', label: 'Score', icon: '🏀', key: '1', color: '#ff9855', durationMs: 1500, motif: 'rise' },
  { id: 'three', label: '3 Pointer', icon: '🎯', key: '2', color: '#61d8ed', durationMs: 1800, motif: 'three' },
  { id: 'defense', label: 'Defense', icon: '🛡️', key: '3', color: '#7bafff', durationMs: 2100, motif: 'drums' },
  { id: 'travel', label: 'Traveling', icon: '👟', key: '4', color: '#c59aff', durationMs: 1500, motif: 'whistle' },
  { id: 'dunk', label: 'Slam dunk', icon: '💥', key: 'Q', color: '#ffac66', durationMs: 1700, motif: 'slam' },
  { id: 'block', label: 'Big block', icon: '✋', key: 'W', color: '#ba9bff', durationMs: 1400, motif: 'drop' },
  { id: 'steal', label: 'Steal', icon: '⚡', key: 'E', color: '#f2d66d', durationMs: 1400, motif: 'rise' },
  { id: 'andone', label: 'And one', icon: '🔥', key: 'R', color: '#ff8796', durationMs: 1900, motif: 'three' },
  { id: 'applause', label: 'Applause', icon: '👏', key: 'A', color: '#79dfa8', durationMs: 2100, motif: 'claps' },
  { id: 'horn', label: 'Air horn', icon: '📣', key: 'S', color: '#f4c26c', durationMs: 1500, motif: 'horn' },
  { id: 'buzzer', label: 'Buzzer', icon: '⏱️', key: 'D', color: '#ff8890', durationMs: 1300, motif: 'buzz' },
  { id: 'whistle', label: 'Whistle', icon: '📯', key: 'F', color: '#b8d4e9', durationMs: 1000, motif: 'whistle' },
  { id: 'timeout', label: 'Timeout', icon: '⏸️', key: 'Z', color: '#8caeff', durationMs: 1700, motif: 'down' },
  { id: 'hype', label: 'Get loud', icon: '🙌', key: 'X', color: '#f29dd5', durationMs: 2300, motif: 'drums' },
  { id: 'swish', label: 'Swish', icon: '💨', key: 'C', color: '#73dace', durationMs: 1300, motif: 'swoosh' },
  { id: 'winner', label: 'Winner', icon: '🏆', key: 'V', color: '#efce70', durationMs: 2500, motif: 'fanfare' },
];
export const eventPad = id => EVENT_PADS.find(pad => pad.id === id);
export const initialSoundboard = () => ({ volume: .55, muted: false, cue: null });
export function validateSoundboard(value = initialSoundboard()) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Number.isFinite(value.volume) || value.volume < 0 || value.volume > 1 || typeof value.muted !== 'boolean') throw new Error('Invalid soundboard volume or mute setting.');
  const samples = {};
  if (value.samples !== undefined) { if (!value.samples || typeof value.samples !== 'object' || Array.isArray(value.samples) || Object.keys(value.samples).some(key => !eventPad(key))) throw new Error('Invalid sample pad.'); for (const [key, sample] of Object.entries(value.samples)) samples[key] = validateSample(sample); }
  let cue = null;
  if (value.cue !== null) {
    const input = value.cue, pad = eventPad(input?.padId);
    const sample = input?.sample ? validateSample(input.sample) : null;
    if (!pad || typeof input.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(input.id) || !Number.isSafeInteger(input.startedAt) || input.startedAt < 0 || !Number.isSafeInteger(input.endsAt) || input.endsAt !== input.startedAt + (sample?.durationMs ?? pad.durationMs)) throw new Error('Invalid event sound cue.');
    cue = { id: input.id, padId: pad.id, startedAt: input.startedAt, endsAt: input.endsAt, ...(sample ? { sample } : {}) };
  }
  return { volume: value.volume, muted: value.muted, cue, ...(Object.keys(samples).length ? { samples } : {}) };
}
export function soundCue(padId, startedAt, id = globalThis.crypto.randomUUID(), sample = null) {
  const pad = eventPad(padId); if (!pad) throw new Error('Choose an event pad.');
  return validateSoundboard({ ...initialSoundboard(), cue: { id, padId, startedAt, endsAt: startedAt + (sample?.durationMs ?? pad.durationMs), ...(sample ? { sample } : {}) } }).cue;
}
export function eventSoundPlan(id) {
  const pad = eventPad(id); if (!pad) throw new Error('Unknown event sound.');
  const notes = [], tone = (at, frequency, duration = .17, end = frequency, wave = 'sine', level = .18) => notes.push({ at, duration, frequency, end, wave, level });
  const noise = (at, duration, frequency = 2200, level = .12) => notes.push({ at, duration, frequency, noise: true, level });
  switch (pad.motif) {
    case 'rise': [392, 523, 784].forEach((hz, i) => tone(i * .14, hz)); break;
    case 'three': [523, 659, 1047].forEach((hz, i) => tone(i * .19, hz, .28, hz, 'triangle')); break;
    case 'drums': [0, .22, .58, .8, 1.16, 1.38].forEach((at, i) => { tone(at, 130, .16, 45, 'sine', .3); if (i % 2) noise(at, .1, 1600); }); break;
    case 'whistle': tone(0, 1900, .2, 2400, 'sine', .1); tone(.27, 2300, .25, 1700, 'sine', .1); break;
    case 'slam': tone(0, 160, .35, 35, 'sine', .4); noise(.02, .25, 900, .17); tone(.3, 392, .2, 784, 'triangle'); break;
    case 'drop': tone(0, 700, .32, 130, 'triangle', .23); noise(.04, .18, 1400); break;
    case 'claps': [0, .15, .33, .5, .68, .87, 1.05, 1.22].forEach(at => noise(at, .12, 1800, .22)); break;
    case 'horn': [220, 277, 330].forEach(hz => tone(0, hz, .65, hz, 'sawtooth', .08)); break;
    case 'buzz': tone(0, 130, .55, 130, 'square', .11); break;
    case 'down': [659, 523, 392].forEach((hz, i) => tone(i * .2, hz, .25, hz, 'triangle')); break;
    case 'swoosh': noise(0, .45, 3200, .26); tone(.18, 1000, .18, 1700, 'sine', .09); break;
    case 'fanfare': [392, 523, 659, 784, 1047].forEach((hz, i) => tone(i * .2, hz, .3, hz, 'triangle')); break;
  }
  return notes;
}
