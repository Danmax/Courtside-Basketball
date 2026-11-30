export const MAX_SAMPLE_CHARS = 1281000;
export function validateSample(value) {
  if (!value || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 || typeof value.data !== 'string' || value.data.length > MAX_SAMPLE_CHARS || !value.data.startsWith('data:audio/wav;base64,')) throw new Error('Choose a valid audio sample (up to 30 seconds).');
  let bytes; try { bytes = Uint8Array.from(atob(value.data.slice(22)), c => c.charCodeAt(0)); } catch { throw new Error('Invalid audio sample encoding.'); }
  const v = new DataView(bytes.buffer), tag = offset => String.fromCharCode(...bytes.slice(offset, offset + 4));
  if (bytes.length < 46 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || tag(36) !== 'data' || v.getUint32(4,true) !== bytes.length - 8 || v.getUint32(16,true) !== 16 || v.getUint16(20,true) !== 1 || v.getUint16(22,true) !== 1 || v.getUint32(24,true) !== 16000 || v.getUint32(28,true) !== 32000 || v.getUint16(32,true) !== 2 || v.getUint16(34,true) !== 16 || v.getUint32(40,true) !== bytes.length - 44 || (bytes.length - 44) % 2) throw new Error('Audio must be prepared as mono 16 kHz PCM WAV.');
  const durationMs = Math.ceil((bytes.length - 44) / 32);
  if (durationMs < 50 || durationMs > 30000 || value.durationMs !== durationMs) throw new Error('Invalid audio sample duration.');
  return { name: value.name.trim(), data: value.data, durationMs };
}
export function encodeSample(buffer, name) {
  const data = buffer.getChannelData(0), bytes = new Uint8Array(44 + data.length * 2), v = new DataView(bytes.buffer);
  const tag = (at, text) => [...text].forEach((c,i) => bytes[at+i] = c.charCodeAt(0));
  tag(0,'RIFF'); v.setUint32(4,bytes.length-8,true); tag(8,'WAVE'); tag(12,'fmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,16000,true); v.setUint32(28,32000,true); v.setUint16(32,2,true); v.setUint16(34,16,true); tag(36,'data'); v.setUint32(40,data.length*2,true);
  for(let i=0;i<data.length;i++) v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,data[i]))*32767),true);
  let binary=''; for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return validateSample({name,data:'data:audio/wav;base64,'+btoa(binary),durationMs:Math.ceil(data.length/16)});
}
export async function processSample(buffer, { pitch = 0, echo = 0, voice = 'natural' } = {}, name = 'Recorded sample') {
  if (!Number.isFinite(pitch) || pitch < -12 || pitch > 12 || !Number.isFinite(echo) || echo < 0 || echo > .6 || !['natural','deep','chipmunk','robot','radio'].includes(voice)) throw new Error('Invalid sample effects.');
  const rate = 2 ** ((pitch + (voice === 'deep' ? -5 : voice === 'chipmunk' ? 7 : 0)) / 12), duration = buffer.duration / rate + (echo ? 1 : 0);
  if (duration > 30) throw new Error('These effects exceed 30 seconds. Use a shorter recording or a higher pitch.');
  const ctx = new OfflineAudioContext(1,Math.ceil(duration*16000),16000), source = ctx.createBufferSource(); source.buffer=buffer; source.playbackRate.value=rate;
  let tail=source;
  if(voice==='radio'){const filter=ctx.createBiquadFilter();filter.type='bandpass';filter.frequency.value=1200;filter.Q.value=.7;tail.connect(filter);tail=filter;}
  if(voice==='robot'){const gain=ctx.createGain(),osc=ctx.createOscillator();gain.gain.value=.5;osc.frequency.value=35;const depth=ctx.createGain();depth.gain.value=.5;osc.connect(depth);depth.connect(gain.gain);tail.connect(gain);tail=gain;osc.start();osc.stop(duration);}
  const level=ctx.createGain();level.gain.value=.7;tail.connect(level);level.connect(ctx.destination);
  if(echo){const delay=ctx.createDelay(1),feedback=ctx.createGain(),wet=ctx.createGain();delay.delayTime.value=.2;feedback.gain.value=.3;wet.gain.value=echo;level.connect(delay);delay.connect(feedback);feedback.connect(delay);delay.connect(wet);wet.connect(ctx.destination);}
  source.start();return encodeSample(await ctx.startRendering(),name);
}
export async function decodeSampleFile(file, { recording = false } = {}) {
  if(file.size>8*1024*1024)throw new Error('Choose an audio file smaller than 8 MB.');
  const ctx=new AudioContext();try{const buffer=await ctx.decodeAudioData(await file.arrayBuffer());if(recording && buffer.duration >= .05) { const length = Math.min(buffer.length, Math.floor(buffer.sampleRate * 10)); const clip = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate); for (let channel = 0; channel < buffer.numberOfChannels; channel++) clip.copyToChannel(buffer.getChannelData(channel).subarray(0, length), channel); return clip; } if(buffer.duration<.05||buffer.duration>4)throw new Error('Choose a clip between 0.05 and 4 seconds.');return buffer;}finally{await ctx.close();}
}
