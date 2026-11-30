import { sequenceCue, startSequence } from './sound-playlist.js';
import { mountPlaylistEditor } from './playlist-editor.js';
import './soundboard.css';
import { node } from './ui.js';
import { appStorage, appNow } from './app-storage.js';
import { STUDIO_KEY, readStudio, writeStudio } from './broadcast-studio.js';
import { EVENT_PADS, eventPad, soundCue } from './event-sounds.js';
import { createEventAudio } from './event-audio.js';
import { mountSampleEditor } from './sample-editor.js';
import { createEventPlayback } from './event-playback.js';

export function mountEffectsOutput(app) {
  document.body.className = 'effects-output'; document.title = 'Courtside — Event effects'; document.getElementById('break').hidden = true;
  const stage = node('div', '', app, 'event-effects-stage'), audio = createEventAudio(), player = createEventPlayback(stage, audio, { now: appNow, output: true });
  const enable = node('button', 'Enable event audio', app, 'event-audio-unlock'); enable.type = 'button';
  enable.onclick = () => { void audio.unlock().then(ready => { enable.hidden = ready; }).catch(() => { enable.textContent = 'Audio unavailable · emotes still enabled'; }); };
  // OBS can allow autoplay. Normal browsers retain a clear gesture-based fallback.
  void audio.unlock().then(ready => { enable.hidden = ready; }).catch(() => {});
  window.addEventListener('pageshow', event => { if (event.persisted) { enable.hidden = false; void audio.unlock().then(ready => { enable.hidden = ready; }).catch(() => {}); } });
  const storage = appStorage(); let currentBoard = null;
  function read() {
    try { const board = readStudio(storage).soundboard; currentBoard = board; audio.setLevel(board.volume, board.muted); player.update(sequenceCue(board, appNow()) || board.cue); }
    catch { currentBoard = null; player.stop(); }
  }
  window.addEventListener('storage', event => { if ([STUDIO_KEY, null].includes(event.key)) read(); });
  window.addEventListener('pagehide', () => { player.stop(); audio.destroy(); }, { once: true });
  setInterval(() => { if(currentBoard)player.update(sequenceCue(currentBoard, appNow()) || currentBoard.cue); }, 50); read();
}

export function mountSoundboard(app) {
  document.body.className = 'soundboard'; document.title = 'Courtside — Event soundboard'; document.getElementById('break').hidden = true;
  const storage = appStorage(), audio = createEventAudio(); let data, saving = false, localCue = null, waveformFrame = 0, triggerGeneration = 0, stopRequested = false, localSequence = null, recordMode = false;
  const intro = node('div', '', app, 'page-intro'), introCopy = node('div', '', intro);
  node('span', 'COURTSIDE · ARENA AUDIO', introCopy, 'eyebrow'); node('h1', 'Event soundboard', introCopy);
  node('p', 'Tap a pad. Set the tone. Bring the crowd into the game.', introCopy, 'soundboard-intro');
  const studio = node('a', 'Broadcast studio ↗', intro, 'button-link'); studio.href = '/?view=studio';
  const notice = node('p', '', app, 'soundboard-notice'); notice.setAttribute('role', 'status');
  const layout = node('div', '', app, 'soundboard-layout'), machine = node('section', '', layout, 'sampler-machine'); machine.setAttribute('aria-label', 'Event sampler');
  const brand = node('div', '', machine, 'sampler-brand'); node('strong', 'COURTSIDE', brand); node('span', 'EVENT SAMPLER / 01', brand);
  const top = node('div', '', machine, 'sampler-top'), level = node('div', '', top, 'sampler-level');
  const knob = node('div', '', level, 'sampler-knob'); knob.setAttribute('aria-hidden', 'true'); node('i', '', knob);
  const volumeLabel = node('label', 'Master volume', level), volume = node('input', '', volumeLabel); volume.type = 'range'; volume.min = 0; volume.max = 100; volume.step = 1;
  const volumeValue = node('output', '', level);
  const display = node('div', '', top, 'sampler-display'), displayTop = node('div', '', display, 'sampler-display-top');
  node('span', 'LIVE EVENT BANK', displayTop); const audioStatus = node('span', 'AUDIO STANDBY', displayTop);
  const soundName = node('strong', 'READY TO PLAY', display, 'sampler-sound-name');
  const wave = node('canvas', '', display, 'sampler-wave'); wave.width = 600; wave.height = 100; wave.setAttribute('aria-label', 'Live audio waveform');
  const soundMeta = node('span', '16 PADS · ONE SHOT · MANUAL CUES', display, 'sampler-sound-meta');
  const controls = node('div', '', machine, 'sampler-controls');
  function button(parent, label, handler, className = '') {
    const el = node('button', label, parent, className); el.type = 'button'; el.onclick = () => { void Promise.resolve().then(handler).catch(error => { notice.textContent = error.message; }); }; return el;
  }
  const mute = button(controls, 'Mute', () => change(board => ({ ...board, muted: !board.muted })), 'sampler-mute'); mute.setAttribute('aria-pressed', 'false');
  const stop = button(controls, 'Stop all · Esc', stopAll, 'sampler-stop');
  const keyboardLabel = node('label', '', controls, 'sampler-toggle'), keyboard = node('input', '', keyboardLabel); keyboard.type = 'checkbox'; keyboard.checked = true; node('span', 'Keyboard pads', keyboardLabel);
  const sendLabel = node('label', '', controls, 'sampler-toggle'), send = node('input', '', sendLabel); send.type = 'checkbox'; node('span', 'Send pads to OBS', sendLabel);
  const recordModeButton = button(controls, 'Record mode', () => { recordMode = !recordMode; recordModeButton.setAttribute('aria-pressed', String(recordMode)); machine.dataset.recordMode=String(recordMode); sampleEditor.selectPad(sampleEditor.padId); notice.textContent=recordMode ? 'Record mode: tap a pad to choose the recording target.' : 'Play mode: tap a pad to play its sound.'; if(!recordMode){soundName.textContent='READY TO PLAY';soundMeta.textContent='16 PADS · ONE SHOT · MANUAL CUES';} }); recordModeButton.setAttribute('aria-pressed','false');
  const pads = node('div', '', machine, 'sampler-pads'), padButtons = new Map();
  for (const [index, pad] of EVENT_PADS.entries()) {
    const el = button(pads, '', () => trigger(pad.id), 'sampler-pad'); el.style.setProperty('--pad-color', pad.color); el.dataset.pad = pad.id; el.setAttribute('aria-label', `${pad.label} · ${pad.key}`);
    const head = node('span', '', el, 'sampler-pad-head'); node('span', String(index + 1).padStart(2, '0'), head); node('kbd', pad.key, head);
    node('span', pad.icon, el, 'sampler-pad-icon').setAttribute('aria-hidden', 'true'); node('strong', pad.label, el); padButtons.set(pad.id, el);
  }
  node('p', 'ONE SHOT / 16 EVENTS', machine, 'sampler-footer');
  const side = node('div', '', layout, 'soundboard-side'), previewPanel = node('section', '', side, 'soundboard-preview');
  node('h2', 'Emote preview', previewPanel); node('p', 'Your next moment, ready for the broadcast.', previewPanel, 'soundboard-help');
  const preview = node('div', '', previewPanel, 'soundboard-emote-stage'), player = createEventPlayback(preview, audio, { now: appNow });
  const placeholder = node('p', 'Tap a pad to preview its emote', preview, 'soundboard-placeholder');
  const setup = node('section', '', side, 'soundboard-setup'); node('h2', 'Broadcast output', setup);
  const outputUrl = new URL('/?view=effects', location.href); outputUrl.searchParams.set('storage', typeof storage.save === 'function' ? 'shared' : 'local');
  const output = node('a', 'Open OBS effects ↗', setup, 'button-link'); output.href = outputUrl; output.target = '_blank'; output.rel = 'noopener';
  const urlLabel = node('label', 'OBS effects source URL', setup), url = node('input', '', urlLabel); url.readOnly = true; url.value = outputUrl;
  button(setup, 'Copy effects URL', async () => { try { await navigator.clipboard.writeText(String(outputUrl)); notice.textContent = 'Effects URL copied.'; } catch { url.focus(); url.select(); notice.textContent = 'Effects URL selected. Use your browser’s copy command.'; } });
  node('p', 'Add this as a 1920 × 1080 OBS Browser Source. Use Interact to sign in and enable event audio, then enable “Control audio via OBS” in its source properties. Select Send pads to OBS to publish cues with a 1.5 second lead.', setup, 'soundboard-help');
  node('p', 'Use shared mode for OBS on another browser or device. Volume, mute and Stop all follow the shared board. Built-in sounds are short synthesized cues; the emote preview is silent when muted.', setup, 'soundboard-help');
  const playlistEditor = mountPlaylistEditor(side, { getBoard: () => data?.soundboard || {}, change, stop: stopAll, start: async () => {
    if(saving)throw new Error('Wait for the pending save.'); await audio.unlock(); const generation=++triggerGeneration; player.stop(); localCue=null;
    let sequence = startSequence(data.soundboard, appNow() + (send.checked ? 1500 : 0));
    if(send.checked && !await change(board => ({...board,cue:null,sequence})))return;
    if(generation!==triggerGeneration)return; localSequence = {...data.soundboard,sequence}; notice.textContent='Playlist playing in order.';
  } });
  const sampleEditor = mountSampleEditor(machine, { audio, onPadChange: id => { for(const [key,el] of padButtons)el.dataset.recordTarget=String(key===id); if(recordMode){soundName.textContent='SELECTED: '+eventPad(id).label.toUpperCase();soundMeta.textContent='RECORD TO THIS PAD · UP TO 20s';} }, onState: state => { recordModeButton.disabled=state.recording; if(state.recording){recordMode=true;machine.dataset.recordMode='true';recordModeButton.setAttribute('aria-pressed','true');soundName.textContent='RECORDING: '+eventPad(state.padId).label.toUpperCase();soundMeta.textContent=`REC ${(state.elapsedMs/1000).toFixed(1)}s / 20s`;audioStatus.textContent='● RECORDING';} else if(audioStatus.textContent==='● RECORDING'){audioStatus.textContent='RECORDING STOPPED';soundName.textContent='RECORDING STOPPED';soundMeta.textContent='PREVIEW AND SAVE YOUR TAKE';} }, save: async (id, sample) => { localSequence=null;player.stop();localCue=null; const saved = await change(board => { const samples = { ...board.samples }; if (sample) samples[id] = sample; else delete samples[id]; return { ...board, samples, sequence: null }; }); if (!saved) throw new Error('Wait for the pending save, then try again.'); } });
  controls.append(sampleEditor.recordButton, sampleEditor.stopButton);
  machine.insertBefore(sampleEditor.element, pads);
  sampleEditor.selectPad(sampleEditor.padId);
  const samples = new Float32Array(256);
  function drawWave() {
    const ctx = wave.getContext('2d'); audio.waveform(samples); ctx.clearRect(0, 0, wave.width, wave.height);
    ctx.strokeStyle = '#e5b75d'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < samples.length; i++) { const x = i / (samples.length - 1) * wave.width, y = 50 + samples[i] * 75; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke();
    if (localCue && appNow() < localCue.endsAt) waveformFrame = requestAnimationFrame(drawWave); else waveformFrame = 0;
  }
  function render() {
    playlistEditor.render();
    volume.value = Math.round(data.soundboard.volume * 100); volumeValue.textContent = volume.value + '%'; knob.style.setProperty('--knob-angle', `${data.soundboard.volume * 270 - 135}deg`);
    mute.setAttribute('aria-pressed', String(data.soundboard.muted)); mute.textContent = data.soundboard.muted ? 'Unmute' : 'Mute';
    audio.setLevel(data.soundboard.volume, data.soundboard.muted);
    audioStatus.textContent = data.soundboard.muted ? 'MUTED' : audio.enabled ? 'AUDIO READY' : 'AUDIO STANDBY';
    for (const el of padButtons.values()) el.disabled = saving;
    mute.disabled = volume.disabled = saving; stop.disabled = false;
  }
  async function change(fn) {
    if (saving) return false;
    const expected = storage.getItem(STUDIO_KEY), current = readStudio(storage); saving = true; render();
    try { const next = { ...current, soundboard: fn(current.soundboard) }; await writeStudio(storage, next, expected); data = readStudio(storage); render(); return true; }
    catch (error) { data = readStudio(storage); render(); throw error; }
    finally { saving = false; render(); if (stopRequested) { stopRequested = false; void stopAll().catch(error => { notice.textContent = error.message; }); } }
  }
  async function trigger(id) {
    if(recordMode){sampleEditor.selectPad(id);return;}
    if (saving) return; localSequence=null; const pad = eventPad(id), generation = ++triggerGeneration;
    await audio.unlock(); if (generation !== triggerGeneration) return;
    if (send.checked) {
      if (!await change(board => ({ ...board, sequence: null, cue: soundCue(id, appNow() + 1500, crypto.randomUUID(), board.samples?.[id]) }))) return;
      notice.textContent = `${pad.label} queued for OBS.`;
    } else notice.textContent = `${pad.label} · local preview`;
    if (generation !== triggerGeneration) return;
    localCue = soundCue(id, appNow(), crypto.randomUUID(), data.soundboard.samples?.[id]); player.update(localCue);
    soundName.textContent = pad.label.toUpperCase(); soundMeta.textContent = `PAD ${pad.key} · ${((localCue.endsAt - localCue.startedAt) / 1000).toFixed(1)}s · ONE SHOT`;
    audioStatus.textContent = data.soundboard.muted ? 'MUTED' : 'AUDIO READY';
    for (const [key, el] of padButtons) el.dataset.active = String(key === id);
    placeholder.hidden = true; cancelAnimationFrame(waveformFrame); drawWave();
  }
  async function stopAll() {
    triggerGeneration++; localSequence=null;
    player.stop(); localCue = null; cancelAnimationFrame(waveformFrame); drawWave(); placeholder.hidden = false;
    for (const el of padButtons.values()) el.dataset.active = 'false'; soundName.textContent = 'ALL SOUNDS STOPPED';
    if (saving) { stopRequested = true; notice.textContent = 'Sounds stopped locally. Clearing the pending OBS cue…'; return; }
    if (readStudio(storage).soundboard.cue || readStudio(storage).soundboard.sequence) await change(board => ({ ...board, cue: null, sequence: null }));
    notice.textContent = 'All event sounds stopped.';
  }
  volume.oninput = () => { const level = Number(volume.value) / 100; audio.setLevel(level, data.soundboard.muted); volumeValue.textContent = volume.value + '%'; knob.style.setProperty('--knob-angle', `${level * 270 - 135}deg`); };
  volume.onchange = () => { const level = Number(volume.value) / 100; void change(board => ({ ...board, volume: level })).catch(error => { notice.textContent = error.message; }); };
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); void stopAll().catch(error => { notice.textContent = error.message; }); return; }
    if (event.target.closest?.('input,select,textarea,[contenteditable=true]')) return;
    if (!keyboard.checked) return;
    const pad = EVENT_PADS.find(pad => pad.key === event.key.toUpperCase()); if (!pad) return;
    event.preventDefault(); void trigger(pad.id).catch(error => { notice.textContent = error.message; });
  });
  window.addEventListener('storage', event => { if ([STUDIO_KEY, null].includes(event.key)) { try { data = readStudio(storage); if(localSequence&&send.checked&&data.soundboard.sequence?.id!==localSequence.sequence.id){localSequence=null;localCue=null;player.stop();placeholder.hidden=false;} render(); } catch (error) { notice.textContent = error.message; } } });
  window.addEventListener('pagehide', () => { cancelAnimationFrame(waveformFrame); player.stop(); audio.destroy(); }, { once: true });
  try { data = readStudio(storage); } catch (error) { notice.textContent = error.message; app.querySelectorAll('button,input').forEach(el => { el.disabled = true; }); return; }
  render(); drawWave();
  setInterval(() => {
    if(localSequence){const cue=sequenceCue(localSequence,appNow());if(cue?.id!==localCue?.id){localCue=cue;player.update(cue);placeholder.hidden=!!cue;if(!cue&&appNow()>=localSequence.sequence.startedAt+localSequence.sequence.entries.reduce((sum,item)=>sum+item.durationMs,0)){localSequence=null;notice.textContent='Playlist finished.';}if(cue){soundName.textContent=eventPad(cue.padId).label.toUpperCase();cancelAnimationFrame(waveformFrame);drawWave();}}}
    player.tick(); if (localCue && appNow() >= localCue.endsAt) { localCue = null; placeholder.hidden = false; for (const el of padButtons.values()) el.dataset.active = 'false'; }
  }, 50);
}
