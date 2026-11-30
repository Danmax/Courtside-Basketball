import { appStorage, appNow } from './app-storage.js';
import { node, confirmChange } from './ui.js';
import { imageUpload } from './image-upload.js';
import { readGame } from './storage.js';
import { readTournament } from './tournament-storage.js';
import { createBroadcastCanvas } from './broadcast-canvas.js';
import { STUDIO_KEY, MAX_STUDIO_BYTES, GRAPHIC_TYPES, initialStudio, newGraphic, readStudio, writeStudio, validateGraphic, publishGraphic, savePreset, exportStudio, importStudio, activeCue } from './broadcast-studio.js';

function download(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = node('a', '', document.body); link.href = url; link.download = filename; link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function mountBroadcastOutput(app) {
  document.body.className = 'lowerthirds'; document.title = 'Courtside — Lower thirds'; document.getElementById('break').hidden = true;
  const stage = node('div', '', app, 'broadcast-output-stage'), canvas = createBroadcastCanvas(stage), storage = appStorage();
  function read() { try { canvas.update(readStudio(storage), appNow()); } catch { canvas.update(initialStudio(), appNow()); } }
  window.addEventListener('storage', event => { if ([STUDIO_KEY, null].includes(event.key)) read(); });
  setInterval(() => canvas.tick(appNow()), 250); read();
}

export function mountBroadcastStudio(app) {
  document.body.className = 'studio'; document.title = 'Courtside — Lower thirds studio'; document.getElementById('break').hidden = true;
  const storage = appStorage(); let data = initialStudio(), draft = newGraphic(), selectedBase = null, busy = false, previewLive = false, getImage = () => '';
  const intro = node('div', '', app, 'page-intro'); const introCopy = node('div', '', intro);
  node('span', 'BROADCAST CONTROL', introCopy, 'eyebrow'); node('h1', 'Lower thirds studio', introCopy);
  const introActions = node('div', '', intro, 'studio-intro-actions');
  const outputUrl = new URL('/?view=lowerthirds', location.href); outputUrl.searchParams.set('storage', typeof storage.save === 'function' ? 'shared' : 'local');
  const output = node('a', 'Open OBS graphics ↗', introActions, 'button-link'); output.href = outputUrl; output.target = '_blank'; output.rel = 'noopener';
  const status = node('p', '', app, 'studio-notice'); status.setAttribute('role', 'status');
  const layout = node('div', '', app, 'studio-layout'), editor = node('section', '', layout, 'studio-editor');
  const form = node('form', '', editor);
  function field(label, tag = 'input', parent = form) { const wrap = node('label', '', parent); node('span', label, wrap); const input = node(tag, '', wrap); input.setAttribute('aria-label', label); return input; }
  const type = field('Template', 'select'); for (const [value, title] of Object.entries(GRAPHIC_TYPES)) { const option = node('option', title, type); option.value = value; }
  const title = field('Title / name'); title.required = true; title.maxLength = 100;
  const subtitle = field('Title / role / date'); subtitle.maxLength = 160;
  const body = field('Message / details', 'textarea'); body.maxLength = 280;
  const imageArea = node('div', '', form);
  const pair = node('div', '', form, 'studio-field-pair'), accent = field('Accent color', 'input', pair), duration = field('Display time (seconds; 0 = hold)', 'input', pair);
  accent.type = 'color'; duration.type = 'number'; duration.min = 0; duration.max = 120; duration.step = 1;
  const speed = field('Banner scroll speed', 'select');
  for (const [value, label] of [[40, 'Slow'], [70, 'Normal'], [100, 'Fast']]) { const option = node('option', label, speed); option.value = value; }
  const recap = node('div', '', form, 'studio-recap-fields');
  const home = field('Home team', 'input', recap), away = field('Away team', 'input', recap), homeScore = field('Home score', 'input', recap), awayScore = field('Away score', 'input', recap), scoreLabel = field('Score label', 'input', recap);
  home.maxLength = away.maxLength = 80; scoreLabel.maxLength = 40;
  for (const score of [homeScore, awayScore]) { score.type = 'number'; score.min = 0; score.max = 1000000; score.step = 1; }
  const sourceRow = node('div', '', recap, 'studio-score-source'), scoreSource = field('Recap score source', 'select', sourceRow);
  function action(parent, label, fn, className = '') {
    const button = node('button', label, parent, className); button.type = 'button';
    button.onclick = async () => { if (busy) return; try { await fn(); } catch (error) { status.textContent = error.message; } }; return button;
  }
  action(sourceRow, 'Use source scores', () => {
    let snapshot;
    if (scoreSource.value === 'current') { const game = readGame(storage); snapshot = { homeName: game.teams.A.name, awayName: game.teams.B.name, homeScore: game.teams.A.score, awayScore: game.teams.B.score, label: 'Current score' }; }
    else {
      const tournament = readTournament(storage), match = tournament.matches.find(match => match.id === scoreSource.value && match.status === 'final');
      if (!match) throw new Error('This recorded result changed. Review the recap source.');
      snapshot = { homeName: tournament.teams.find(team => team.id === match.homeId).name, awayName: tournament.teams.find(team => team.id === match.awayId).name, homeScore: match.result.homeScore, awayScore: match.result.awayScore, label: 'Final score' };
    }
    home.value = snapshot.homeName; away.value = snapshot.awayName; homeScore.value = snapshot.homeScore; awayScore.value = snapshot.awayScore; scoreLabel.value = snapshot.label; updatePreview();
    status.textContent = 'Scores copied to the draft. Take live when ready.';
  });
  node('p', 'Edit and preview first. Take live publishes a snapshot. Use 0 seconds to hold a graphic until you hide it. A scrolling banner can run beside another graphic. Keep copy short; the preview shows the on-air line limits.', form, 'studio-help');
  const actions = node('div', '', form, 'studio-actions');
  const take = action(actions, 'Take live', async () => { const graphic = validateGraphic(readForm()); await change(current => publishGraphic(current, graphic, appNow())); status.textContent = 'Graphic is live.'; previewLive = true; refreshPreview(); }, 'take-live');
  action(actions, 'Save preset', async () => {
    const graphic = validateGraphic(readForm()); await change(current => { checkPreset(current); return savePreset(current, graphic); });
    selectedBase = JSON.stringify(graphic); status.textContent = 'Preset saved. On-air graphics stay as published.'; refreshLibrary(); presets.value = graphic.id; setBusy();
  });
  action(actions, 'New draft', () => selectDraft(newGraphic(type.value)));
  const previewColumn = node('div', '', layout, 'studio-preview-column'), previewPanel = node('section', '', previewColumn, 'studio-preview-panel');
  node('h2', 'Preview & output', previewPanel);
  const tabs = node('div', '', previewPanel, 'studio-preview-tabs');
  const draftTab = action(tabs, 'Draft preview', () => { previewLive = false; refreshPreview(); }), liveTab = action(tabs, 'On-air output', () => { previewLive = true; refreshPreview(); });
  const monitor = node('div', '', previewPanel, 'studio-monitor'), canvas = createBroadcastCanvas(monitor, { preview: true });
  const liveStatus = node('p', '', previewPanel, 'studio-live-status');
  const hides = node('div', '', previewPanel, 'studio-actions');
  action(hides, 'Hide lower third', async () => { await change(current => ({ ...current, live: { ...current.live, lower: null } })); status.textContent = 'Lower third hidden.'; }, 'hide-live');
  action(hides, 'Hide banner', async () => { await change(current => ({ ...current, live: { ...current.live, ticker: null } })); status.textContent = 'Banner hidden.'; }, 'hide-live');
  action(hides, 'Clear all graphics', async () => { await change(current => ({ ...current, live: { lower: null, ticker: null } })); status.textContent = 'All graphics are off air.'; }, 'hide-live');
  const url = field('OBS Browser Source URL', 'input', previewPanel); url.readOnly = true; url.value = outputUrl; url.parentElement.classList.add('studio-output-url');
  node('p', 'Use a 1920 × 1080 OBS Browser Source. Sign in through OBS Interact for shared data. This source contains graphics only; add the scoreboard as a separate source when needed.', previewPanel, 'studio-help');
  const library = node('section', '', previewColumn, 'studio-library'); node('h2', 'Saved presets', library);
  const presets = field('Saved graphic', 'select', library), libraryActions = node('div', '', library, 'studio-actions');
  const load = action(libraryActions, 'Load preset', () => { const preset = data.presets.find(preset => preset.id === presets.value); if (!preset) throw new Error('Choose a saved preset.'); selectDraft(preset); });
  const remove = action(libraryActions, 'Delete preset', async () => {
    const preset = data.presets.find(preset => preset.id === presets.value); if (!preset) return;
    const signature = JSON.stringify(preset);
    if (!await confirmChange(`Delete preset “${preset.title}”? Its published on-air graphic will keep playing until hidden.`)) return;
    await change(current => { if (JSON.stringify(current.presets.find(item => item.id === preset.id)) !== signature) throw new Error('This preset changed. Review it before deleting.'); return { ...current, presets: current.presets.filter(item => item.id !== preset.id) }; });
    if (draft.id === preset.id) selectDraft(newGraphic()); status.textContent = 'Preset deleted.';
  });
  action(libraryActions, 'Export studio', () => {
    try { download(exportStudio(readStudio(storage)), 'courtside-studio.json'); }
    catch { const raw = storage.getItem(STUDIO_KEY); if (!raw) throw new Error('There is no studio data to export.'); download(raw, 'courtside-studio-recovery.json'); }
  });
  const backup = field('Import studio backup', 'input', library); backup.type = 'file'; backup.accept = '.json,application/json';
  backup.onchange = async () => {
    const file = backup.files[0]; if (!file || busy) return;
    try {
      if (file.size > MAX_STUDIO_BYTES) throw new Error('Choose a studio backup smaller than 3 MB.');
      const restored = importStudio(await file.text()), expected = storage.getItem(STUDIO_KEY);
      if (backup.files[0] !== file) return;
      if (!await confirmChange(`Replace studio data with ${restored.presets.length} saved presets and take all graphics off air? Export current presets first if needed.`)) return;
      busy = true; setBusy(); await writeStudio(storage, restored, expected); data = restored; selectDraft(newGraphic()); refreshLibrary(); status.textContent = 'Studio restored. All graphics are off air.';
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; backup.value = ''; setBusy(); refreshPreview(); }
  };
  node('p', 'Up to 40 presets. Studio backups include images. Import always starts off air.', library);
  function setBusy() {
    for (const input of app.querySelectorAll('button, input:not([readonly]), select, textarea')) input.disabled = busy;
    load.disabled = remove.disabled = busy || !presets.value;
  }
  function checkPreset(current) {
    if (selectedBase !== null && JSON.stringify(current.presets.find(preset => preset.id === draft.id)) !== selectedBase) throw new Error('This saved preset changed elsewhere. Reload it before saving your draft over it.');
  }
  async function change(fn) {
    if (busy) return;
    const trigger = document.activeElement;
    const expected = storage.getItem(STUDIO_KEY), current = readStudio(storage), next = fn(current);
    busy = true; setBusy();
    try { await writeStudio(storage, next, expected); data = next; refreshLibrary(); refreshPreview(); }
    finally { busy = false; setBusy(); if (trigger?.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true }); }
  }
  function readForm() {
    return { ...draft, type: type.value, title: title.value, subtitle: subtitle.value, body: body.value, image: getImage(), accent: accent.value, durationMs: Math.round(Number(duration.value) * 1000), speed: Number(speed.value), recap: { homeName: home.value, awayName: away.value, homeScore: Number(homeScore.value), awayScore: Number(awayScore.value), label: scoreLabel.value } };
  }
  function updatePreview() { previewLive = false; refreshPreview(); }
  function refreshPreview() {
    draftTab.setAttribute('aria-pressed', String(!previewLive)); liveTab.setAttribute('aria-pressed', String(previewLive)); monitor.classList.toggle('live-monitor', previewLive);
    const now = appNow();
    if (previewLive) canvas.update(data, now);
    else {
      try {
        const graphic = readForm(), preview = initialStudio(); preview.live[graphic.type === 'marquee' ? 'ticker' : 'lower'] = { id: 'draft', graphic, startedAt: 0, endsAt: null }; canvas.update(preview, now);
      } catch { /* Keep the preceding preview while an image is being prepared. */ }
    }
    const lower = activeCue(data.live.lower, now), ticker = activeCue(data.live.ticker, now);
    liveStatus.textContent = `Lower third: ${lower ? lower.graphic.title : 'Off air'} · Banner: ${ticker ? ticker.graphic.title : 'Off air'}`;
  }
  function refreshLibrary() {
    const selected = presets.value; presets.replaceChildren(); node('option', 'Choose a saved preset', presets).value = '';
    for (const preset of data.presets) node('option', `${GRAPHIC_TYPES[preset.type]} · ${preset.title}`, presets).value = preset.id;
    presets.value = data.presets.some(preset => preset.id === selected) ? selected : ''; setBusy();
  }
  function scoreChoices() {
    scoreSource.replaceChildren(); node('option', 'Current game', scoreSource).value = 'current';
    try { const tournament = readTournament(storage); for (const match of tournament.matches.filter(match => match.status === 'final')) { const home = tournament.teams.find(team => team.id === match.homeId), away = tournament.teams.find(team => team.id === match.awayId); node('option', `${home.name} vs ${away.name} · ${match.id}`, scoreSource).value = match.id; } } catch { /* Manual score entry remains available. */ }
  }
  function selectDraft(graphic) {
    draft = { ...newGraphic(graphic.type, graphic.id), ...structuredClone(graphic) }; const scores = draft.recap || newGraphic().recap;
    selectedBase = data.presets.some(preset => preset.id === draft.id) ? JSON.stringify(data.presets.find(preset => preset.id === draft.id)) : null;
    type.value = draft.type; title.value = draft.title; subtitle.value = draft.subtitle; body.value = draft.body; accent.value = draft.accent; duration.value = draft.durationMs / 1000;
    for (const option of [...speed.options]) if (option.dataset.custom) option.remove();
    if (![...speed.options].some(option => Number(option.value) === draft.speed)) { const option = node('option', `Custom (${draft.speed} px/s)`, speed); option.value = draft.speed; option.dataset.custom = 'true'; }
    speed.value = draft.speed;
    home.value = scores.homeName; away.value = scores.awayName; homeScore.value = scores.homeScore; awayScore.value = scores.awayScore; scoreLabel.value = scores.label;
    recap.hidden = draft.type !== 'recap'; speed.parentElement.hidden = draft.type !== 'marquee'; body.required = draft.type === 'marquee'; title.maxLength = draft.type === 'marquee' ? 32 : 100; body.maxLength = draft.type === 'marquee' ? 600 : 280;
    imageArea.hidden = ['recap', 'marquee'].includes(draft.type); imageArea.replaceChildren(); getImage = imageUpload(imageArea, 'Photo / sponsor logo', draft.image, updatePreview);
    scoreChoices(); presets.value = data.presets.some(preset => preset.id === draft.id) ? draft.id : ''; setBusy(); previewLive = false; refreshPreview();
  }
  type.onchange = () => selectDraft(newGraphic(type.value));
  presets.onchange = setBusy; form.onsubmit = event => { event.preventDefault(); };
  form.addEventListener('input', event => { if (event.target !== type) updatePreview(); });
  window.addEventListener('storage', event => {
    if (![STUDIO_KEY, null].includes(event.key)) return;
    try { const latest = readStudio(storage); if (JSON.stringify(latest) === JSON.stringify(data)) return; data = latest; refreshLibrary(); refreshPreview(); status.textContent = 'Studio updated from another view. Your draft is preserved.'; }
    catch (error) { status.textContent = error.message; }
  });
  try { data = readStudio(storage); } catch (error) { status.textContent = error.message; }
  refreshLibrary(); selectDraft(draft);
  setInterval(() => { canvas.tick(appNow()); const lower = activeCue(data.live.lower, appNow()), ticker = activeCue(data.live.ticker, appNow()); liveStatus.textContent = `Lower third: ${lower ? lower.graphic.title : 'Off air'} · Banner: ${ticker ? ticker.graphic.title : 'Off air'}`; }, 250);
}
