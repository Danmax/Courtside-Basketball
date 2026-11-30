import { eventSoundPlan } from './event-sounds.js';

const noiseBuffers = new WeakMap();
export function scheduleEventSound(context, destination, padId, when = context.currentTime) {
  const voices = [];
  for (const note of eventSoundPlan(padId)) {
    const start = when + note.at, end = start + note.duration, gain = context.createGain(); let source, filter;
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(note.level, start + .008); gain.gain.exponentialRampToValueAtTime(.0001, end);
    gain.connect(destination);
    if (note.noise) {
      if (!noiseBuffers.has(context)) {
        const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate), data = buffer.getChannelData(0); let seed = 48317;
        for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed / 1073741823.5 - 1; }
        noiseBuffers.set(context, buffer);
      }
      source = context.createBufferSource(); source.buffer = noiseBuffers.get(context);
      filter = context.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = note.frequency; filter.Q.value = .6;
      source.connect(filter); filter.connect(gain);
    } else {
      source = context.createOscillator(); source.type = note.wave;
      source.frequency.setValueAtTime(note.frequency, start); source.frequency.exponentialRampToValueAtTime(note.end, end); source.connect(gain);
    }
    source.onended = () => { source.disconnect(); filter?.disconnect(); gain.disconnect(); };
    source.start(start); source.stop(end); voices.push(source);
  }
  return () => { for (const voice of voices) { try { voice.stop(context.currentTime); } catch { /* Already ended. */ } } };
}

export function createEventAudio() {
  let context, master, analyser, stopVoices = () => {}, volume = .55, muted = false, generation = 0;
  async function unlock() {
    if (context?.state === 'closed') { context = master = analyser = null; }
    if (!context) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) throw new Error('Audio is unavailable in this browser. Try Chrome or Edge.');
      context = new Audio(); master = context.createGain(); master.gain.value = muted ? 0 : volume;
      analyser = context.createAnalyser(); analyser.fftSize = 256; master.connect(analyser); analyser.connect(context.destination);
    }
    if (context.state !== 'running') await context.resume();
    return context.state === 'running';
  }
  function stop() { generation++; stopVoices(); stopVoices = () => {}; }
  return {
    unlock,
    async play(padId, sample = null) { stop(); const token = generation; if (!await unlock()) throw new Error('Enable audio with a click first.'); if (token !== generation) return; if (sample) {
      const bytes = Uint8Array.from(atob(sample.data.slice(22)), c => c.charCodeAt(0)); const buffer = await context.decodeAudioData(bytes.buffer); if (token !== generation) return;
      const source = context.createBufferSource(); source.buffer = buffer; source.connect(master); source.onended = () => source.disconnect(); source.start(); stopVoices = () => { try { source.stop(); } catch {} };
    } else stopVoices = scheduleEventSound(context, master, padId); },
    setLevel(level, silence = false) { volume = Math.max(0, Math.min(1, level)); muted = silence; if (master) master.gain.setTargetAtTime(muted ? 0 : volume, context.currentTime, .015); },
    stop,
    get enabled() { return context?.state === 'running'; },
    waveform(data) { if (analyser) analyser.getFloatTimeDomainData(data); else data.fill(0); },
    destroy() { stop(); if (context) void context.close(); },
  };
}
