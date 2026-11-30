import { appStorage, appNow } from './app-storage.js';
import { node, confirmChange } from './ui.js';
import { imageUpload } from './image-upload.js';
import { readGame } from './storage.js';
import { readTournament } from './tournament-storage.js';
import { createBroadcastCanvas } from './broadcast-canvas.js';
import { loadLogoPalette } from './team-palette-theme.js';
import { stingerTiming } from './stinger.js';
import { STUDIO_KEY, MAX_STUDIO_BYTES, GRAPHIC_TYPES, STINGER_SOURCES, STINGER_STYLES, STINGER_BACKGROUNDS, graphicLayer, initialStudio, newGraphic, readStudio, writeStudio, validateGraphic, publishGraphic, savePreset, exportStudio, importStudio, activeCue } from './broadcast-studio.js';

function download(text, filename) {
  const url = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type: 'application/json' }));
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
  const storage = appStorage(); let data = initialStudio(), draft = newGraphic(), selectedBase = null, busy = false, previewLive = false, getImage = () => '', previewStartedAt = null, previewFraction = .5, exportController = null, paletteGeneration = 0;
  const intro = node('div', '', app, 'page-intro'); const introCopy = node('div', '', intro);
  node('span', 'BROADCAST CONTROL', introCopy, 'eyebrow'); node('h1', 'Broadcast studio', introCopy);
  node('p', 'Create graphics, preview transitions and control what goes on air.', introCopy, 'studio-intro-copy');
  document.title = 'Courtside — Broadcast studio';
  const introActions = node('div', '', intro, 'studio-intro-actions');
  const outputUrl = new URL('/?view=lowerthirds', location.href); outputUrl.searchParams.set('storage', typeof storage.save === 'function' ? 'shared' : 'local');
  const output = node('a', 'Open OBS graphics ↗', introActions, 'button-link'); output.href = outputUrl; output.target = '_blank'; output.rel = 'noopener';
  const status = node('p', '', app, 'studio-notice'); status.setAttribute('role', 'status');
  const layout = node('div', '', app, 'studio-layout'), editor = node('section', '', layout, 'studio-editor');
  const form = node('form', '', editor);
  function field(label, tag = 'input', parent = form) { const wrap = node('label', '', parent); node('span', label, wrap); const input = node(tag, '', wrap); input.setAttribute('aria-label', label); return input; }
  const type = field('Template', 'select'); for (const [value, title] of Object.entries(GRAPHIC_TYPES)) { const option = node('option', title, type); option.value = value; }
  const stingerFields = node('div', '', form, 'studio-stinger-fields');
  const logoSource = field('Stinger logo source', 'select', stingerFields), stingerStyle = field('Stinger animation', 'select', stingerFields);
  for (const [value, label] of Object.entries(STINGER_SOURCES)) node('option', label, logoSource).value = value;
  for (const [value, label] of Object.entries(STINGER_STYLES)) node('option', label, stingerStyle).value = value;
  const background = field('Stinger background', 'select', stingerFields);
  for (const [value, label] of Object.entries(STINGER_BACKGROUNDS)) node('option', label, background).value = value;
  const patternOpacity = field('Background logo opacity (%)', 'input', stingerFields); patternOpacity.type = 'range'; patternOpacity.min = 5; patternOpacity.max = 30; patternOpacity.value = 12;
  const themeLines = field('Theme color lines', 'input', stingerFields); themeLines.type = 'checkbox';
  const lightShine = field('Light sweep', 'input', stingerFields); lightShine.type = 'checkbox';
  const teamRow = node('div', '', stingerFields), teamSource = field('Team logo from', 'select', teamRow);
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
  action(teamRow, 'Use team logo', async () => {
    const choice = logoChoices().find(item => item.value === teamSource.value);
    if (!choice) throw new Error('Choose a team with a logo, or upload one below.');
    if (!title.value) title.value = choice.name;
    refreshImage(choice.image); await useLogoColor(); updatePreview();
    status.textContent = 'Team logo copied to this draft. Save a preset to reuse it.';
  });
  const logoColors = action(stingerFields, 'Use logo colors', useLogoColor);
  node('p', 'Upload a league or tournament logo below, or copy an existing team logo. Each saved preset keeps its own logo and colors.', stingerFields, 'studio-help');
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
  const editorHelp = node('p', '', form, 'studio-help');
  const actions = node('div', '', form, 'studio-actions');
  action(actions, 'Take live', async () => { const graphic = validateGraphic(readForm()); await change(current => publishGraphic(current, graphic, appNow() + (graphic.type === 'stinger' ? 2000 : 0))); status.textContent = graphic.type === 'stinger' ? 'Stinger queued with a 2 second lead for shared displays.' : 'Graphic is live.'; previewLive = true; refreshPreview(); }, 'take-live');
  action(actions, 'Save preset', async () => {
    const graphic = validateGraphic(readForm()); await change(current => { checkPreset(current); return savePreset(current, graphic); });
    selectedBase = JSON.stringify(graphic); status.textContent = 'Preset saved. On-air graphics stay as published.'; refreshLibrary(); presets.value = graphic.id; setBusy();
  });
  action(actions, 'New draft', () => selectDraft(newGraphic(type.value)));
  const previewColumn = node('div', '', layout, 'studio-preview-column'), previewPanel = node('section', '', previewColumn, 'studio-preview-panel');
  const previewHeading = node('div', '', previewPanel, 'studio-panel-heading'); node('h2', 'Preview', previewHeading);
  const previewBadge = node('span', 'DRAFT', previewHeading, 'studio-preview-badge');
  const tabs = node('div', '', previewPanel, 'studio-preview-tabs');
  const draftTab = action(tabs, 'Draft preview', () => { previewLive = false; refreshPreview(); }), liveTab = action(tabs, 'On-air output', () => { previewLive = true; refreshPreview(); });
  const monitor = node('div', '', previewPanel, 'studio-monitor'), canvas = createBroadcastCanvas(monitor, { preview: true });
  const placeholder = node('div', '', monitor, 'studio-preview-placeholder'); node('strong', 'Your graphic starts here', placeholder); const placeholderHelp = node('span', '', placeholder);
  const stingerTools = node('div', '', previewPanel, 'studio-stinger-tools'), cutPoint = node('p', '', stingerTools, 'studio-cut-point'), stingerActions = node('div', '', stingerTools, 'studio-actions');
  action(stingerActions, 'Replay animation', () => { validateGraphic(readForm()); previewStartedAt = appNow(); previewLive = false; refreshPreview(); });
  const scrubber = field('Transition preview position', 'input', stingerTools); scrubber.type = 'range'; scrubber.min = 0; scrubber.max = 1000; scrubber.step = 1; scrubber.value = 500;
  const previewTime = node('output', '', stingerTools, 'studio-preview-time');
  scrubber.oninput = () => { previewFraction = Number(scrubber.value) / 1000; previewStartedAt = null; previewLive = false; refreshPreview(); };
  const outputPanel = node('section', '', previewColumn, 'studio-output-panel'); node('h2', 'Output control', outputPanel);
  const setup = node('details', '', outputPanel, 'studio-setup'); node('summary', 'OBS setup & connection', setup);
  const exportTools = node('div', '', outputPanel, 'studio-stinger-export'); node('h3', 'OBS transition video', exportTools);
  node('p', 'Transparent WebM · 720p · 30 fps', exportTools, 'studio-help');
  const exportActions = node('div', '', exportTools, 'studio-actions');
  const exportVideo = action(exportActions, 'Download OBS stinger', async () => {
    const graphic = validateGraphic(readForm()); exportController = new AbortController(); const controller = exportController; setBusy();
    exportProgress.textContent = `Exporting “${graphic.title}” · cut at ${stingerTiming(graphic.durationMs).cutPointMs} ms`;
    exportMeter.hidden = false; exportMeter.removeAttribute('value');
    try {
      const { exportStinger } = await import('./stinger-export.js');
      const blob = await exportStinger(graphic, { signal: controller.signal, onProgress: (message, percent) => { exportProgress.textContent = `${graphic.title} · ${message}`; if (percent !== undefined) exportMeter.value = percent; } });
      controller.signal.throwIfAborted();
      const filename = `courtside-${graphic.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'logo'}-cut-${stingerTiming(graphic.durationMs).cutPointMs}ms.webm`;
      download(blob, filename); exportMeter.value = 100; exportProgress.textContent = `Downloaded “${graphic.title}”. OBS cut time: ${stingerTiming(graphic.durationMs).cutPointMs} ms.`;
    } catch (error) { exportProgress.textContent = controller.signal.aborted ? 'Video export cancelled.' : 'Export failed. ' + (error.message || 'Try again in Chrome or Edge.'); }
    finally { exportController = null; exportMeter.hidden = true; setBusy(); }
  });
  exportVideo.setAttribute('aria-label', 'Download OBS stinger');
  const cancelExport = action(exportActions, 'Cancel export', () => {}); cancelExport.onclick = () => exportController?.abort();
  const exportMeter = node('progress', '', exportTools, 'studio-export-meter'); exportMeter.max = 100; exportMeter.hidden = true; exportMeter.setAttribute('aria-label', 'Video export progress');
  const exportProgress = node('p', '', exportTools, 'studio-export-progress'); exportProgress.setAttribute('role', 'status');
  node('p', 'Export runs on this device and loads a 31 MB encoder the first time. Chrome or Edge is recommended.', setup, 'studio-help');
  const notices = node('a', 'Video encoder licenses and source', setup, 'studio-help'); notices.href = '/third-party/ffmpeg.txt'; notices.target = '_blank'; notices.rel = 'noopener';
  node('p', 'For scene changes: Scene Transitions → + → Stinger → select the WebM. Set Transition Point Type to Time and enter the cut time in its filename. Use Preview Transition to check the change. Take live plays a browser graphic.', setup, 'studio-help');
  const liveStatus = node('div', '', outputPanel, 'studio-live-status'); liveStatus.setAttribute('aria-live', 'polite');
  const liveLayers = Object.fromEntries([['lower', 'Lower third'], ['ticker', 'Banner'], ['stinger', 'Stinger']].map(([key, label]) => { const chip = node('div', '', liveStatus, 'studio-layer-status'); node('span', label, chip); return [key, { chip, text: node('strong', 'Off air', chip) }]; }));
  const hides = node('div', '', outputPanel, 'studio-actions');
  action(hides, 'Hide lower third', async () => { await change(current => ({ ...current, live: { ...current.live, lower: null } })); status.textContent = 'Lower third hidden.'; }, 'hide-live');
  action(hides, 'Hide banner', async () => { await change(current => ({ ...current, live: { ...current.live, ticker: null } })); status.textContent = 'Banner hidden.'; }, 'hide-live');
  action(hides, 'Stop stinger', async () => { await change(current => ({ ...current, live: { ...current.live, stinger: null } })); status.textContent = 'Stinger stopped.'; }, 'hide-live');
  action(hides, 'Clear all graphics', async () => { await change(current => ({ ...current, live: initialStudio().live })); status.textContent = 'All graphics are off air.'; }, 'hide-live');
  const url = field('OBS Browser Source URL', 'input', setup); url.readOnly = true; url.value = outputUrl; url.parentElement.classList.add('studio-output-url');
  action(setup, 'Copy OBS URL', async () => {
    try { await navigator.clipboard.writeText(String(outputUrl)); status.textContent = 'OBS Browser Source URL copied.'; }
    catch { url.focus(); url.select(); status.textContent = 'OBS URL selected. Copy it with your browser’s copy command.'; }
  });
  node('p', 'Use a 1920 × 1080 OBS Browser Source. Sign in through OBS Interact for shared data. Add the scoreboard as its own source.', setup, 'studio-help');
  outputPanel.append(setup);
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
    exportVideo.disabled = busy || !!exportController || type.value !== 'stinger'; exportVideo.textContent = exportController ? 'Exporting…' : 'Download OBS stinger';
    cancelExport.disabled = !exportController; cancelExport.hidden = !exportController;
    exportTools.hidden = type.value !== 'stinger' && !exportController && !exportProgress.textContent;
    exportTools.setAttribute('aria-busy', String(!!exportController));
    scrubber.disabled = busy || previewLive;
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
    return { ...draft, type: type.value, title: title.value, subtitle: subtitle.value, body: body.value, image: getImage(), accent: accent.value, durationMs: Math.round(Number(duration.value) * 1000), speed: Number(speed.value), stinger: { source: logoSource.value, style: stingerStyle.value, background: background.value, opacity: Number(patternOpacity.value), lines: themeLines.checked, shine: lightShine.checked }, recap: { homeName: home.value, awayName: away.value, homeScore: Number(homeScore.value), awayScore: Number(awayScore.value), label: scoreLabel.value } };
  }
  function updatePreview() { previewStartedAt = null; previewLive = false; refreshPreview(); }
  function refreshPreview() {
    draftTab.setAttribute('aria-pressed', String(!previewLive)); liveTab.setAttribute('aria-pressed', String(previewLive)); monitor.classList.toggle('live-monitor', previewLive);
    const now = appNow();
    previewBadge.textContent = previewLive ? 'ON-AIR VIEW' : 'DRAFT'; previewBadge.dataset.live = String(previewLive);
    if (previewLive) { canvas.update(data, now); placeholder.hidden = true; }
    else {
      try {
        const graphic = readForm(), preview = initialStudio(), playing = graphic.type === 'stinger' && previewStartedAt !== null;
        const empty = graphic.type === 'stinger' ? !graphic.image : !graphic.title && !graphic.body && !graphic.image;
        placeholder.hidden = !empty; placeholderHelp.textContent = graphic.type === 'stinger' ? 'Choose or upload a logo to preview your transition.' : 'Choose a template and add your content.';
        if (!empty) preview.live[graphicLayer(graphic)] = { id: playing ? `preview-${previewStartedAt}` : 'draft', graphic, startedAt: playing ? previewStartedAt : 0, endsAt: playing ? previewStartedAt + graphic.durationMs : null, previewAtMs: graphic.durationMs * previewFraction };
        canvas.update(preview, now);
        if (graphic.type === 'stinger') { cutPoint.textContent = `OBS cut time: ${stingerTiming(graphic.durationMs).cutPointMs} ms`; refreshScrubber(graphic, now); }
      } catch { /* Keep the preceding preview while an image is being prepared. */ }
    }
    refreshLiveStatus(now);
    scrubber.parentElement.hidden = previewTime.hidden = previewLive;
    scrubber.disabled = busy || previewLive;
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
  function logoChoices() {
    const choices = [];
    try { for (const team of readTournament(storage).teams) if (team.logo) choices.push({ value: 'team-' + team.id, name: team.name, image: team.logo, label: team.name + ' · Team directory' }); } catch { /* Upload remains available. */ }
    try { const game = readGame(storage); for (const side of ['A', 'B']) { const team = game.teams[side]; if (team.logo) choices.push({ value: 'game-' + side, name: team.name, image: team.logo, label: team.name + ' · Current game' }); } } catch { /* Upload remains available. */ }
    return choices;
  }
  function refreshLogoChoices() {
    const selected = teamSource.value; teamSource.replaceChildren(); node('option', 'Choose a team with a logo', teamSource).value = '';
    for (const choice of logoChoices()) node('option', choice.label, teamSource).value = choice.value;
    if ([...teamSource.options].some(option => option.value === selected)) teamSource.value = selected;
  }
  function refreshImage(image) {
    imageArea.replaceChildren();
    getImage = imageUpload(imageArea, type.value === 'stinger' ? STINGER_SOURCES[logoSource.value] : 'Photo / sponsor logo', image, () => { updatePreview(); if (type.value === 'stinger') void useLogoColor().catch(error => { status.textContent = error.message; }); });
  }
  async function useLogoColor() {
    const source = getImage(), generation = ++paletteGeneration;
    if (!source) throw new Error('Choose or upload a logo first.');
    const palette = await loadLogoPalette(source);
    if (generation !== paletteGeneration || type.value !== 'stinger' || getImage() !== source) return;
    if (palette) { accent.value = '#' + palette.brand.map(channel => channel.toString(16).padStart(2, '0')).join(''); updatePreview(); }
  }
  function refreshLiveStatus(now) {
    for (const [key, target] of Object.entries(liveLayers)) {
      const cue = data.live[key], live = activeCue(cue, now), queued = cue && now < cue.startedAt;
      const text = queued ? 'Queued · ' + cue.graphic.title : live ? live.graphic.title : 'Off air';
      if (target.text.textContent !== text) { target.text.textContent = text; target.text.title = text; target.chip.dataset.state = queued ? 'queued' : live ? 'live' : 'idle'; }
    }
  }
  function refreshScrubber(graphic, now) {
    const elapsed = previewStartedAt === null ? graphic.durationMs * previewFraction : Math.max(0, Math.min(graphic.durationMs, now - previewStartedAt));
    scrubber.value = graphic.durationMs ? Math.round(elapsed / graphic.durationMs * 1000) : 0;
    const text = `${(elapsed / 1000).toFixed(2)}s / ${(graphic.durationMs / 1000).toFixed(2)}s`;
    if (previewTime.textContent !== text) previewTime.textContent = text;
    scrubber.setAttribute('aria-valuetext', text);
  }
  function selectDraft(graphic) {
    paletteGeneration++; previewStartedAt = null; previewFraction = .5;
    draft = { ...newGraphic(graphic.type, graphic.id), ...structuredClone(graphic) }; const scores = draft.recap || newGraphic().recap;
    selectedBase = data.presets.some(preset => preset.id === draft.id) ? JSON.stringify(data.presets.find(preset => preset.id === draft.id)) : null;
    type.value = draft.type; title.value = draft.title; subtitle.value = draft.subtitle; body.value = draft.body; accent.value = draft.accent; duration.value = draft.durationMs / 1000;
    const isStinger = draft.type === 'stinger'; stingerFields.hidden = stingerTools.hidden = !isStinger;
    if (isStinger) stingerFields.insertBefore(imageArea, logoColors); else form.insertBefore(imageArea, pair);
    editorHelp.textContent = isStinger ? 'Preview the animation or download an OBS transition. Take live queues a full-screen browser cue with a 2 second lead. Stingers end automatically; Stop stinger clears one early.' : 'Edit and preview first. Take live publishes a snapshot. Use 0 seconds to hold a graphic until you hide it. A scrolling banner can run beside another graphic. Keep copy short; the preview shows the on-air line limits.';
    background.value = draft.stinger?.background || 'classic'; patternOpacity.value = draft.stinger?.opacity ?? 12; themeLines.checked = draft.stinger?.lines ?? true; lightShine.checked = draft.stinger?.shine ?? false;
    logoSource.value = draft.stinger?.source || 'league'; stingerStyle.value = draft.stinger?.style || 'sweep'; teamRow.hidden = logoSource.value !== 'team';
    duration.parentElement.querySelector('span').textContent = isStinger ? 'Stinger duration (seconds)' : 'Display time (seconds; 0 = hold)';
    duration.setAttribute('aria-label', isStinger ? 'Stinger duration (seconds)' : 'Display time (seconds; 0 = hold)');
    duration.min = isStinger ? 1.5 : 0; duration.max = isStinger ? 4 : 120; duration.step = isStinger ? .1 : 1; body.parentElement.hidden = isStinger;
    for (const option of [...speed.options]) if (option.dataset.custom) option.remove();
    if (![...speed.options].some(option => Number(option.value) === draft.speed)) { const option = node('option', `Custom (${draft.speed} px/s)`, speed); option.value = draft.speed; option.dataset.custom = 'true'; }
    speed.value = draft.speed;
    home.value = scores.homeName; away.value = scores.awayName; homeScore.value = scores.homeScore; awayScore.value = scores.awayScore; scoreLabel.value = scores.label;
    recap.hidden = draft.type !== 'recap'; speed.parentElement.hidden = draft.type !== 'marquee'; body.required = draft.type === 'marquee'; title.maxLength = draft.type === 'marquee' ? 32 : 100; body.maxLength = draft.type === 'marquee' ? 600 : 280;
    imageArea.hidden = ['recap', 'marquee'].includes(draft.type); refreshImage(draft.image);
    scoreChoices(); refreshLogoChoices(); presets.value = data.presets.some(preset => preset.id === draft.id) ? draft.id : ''; setBusy(); previewLive = false; refreshPreview();
  }
  logoSource.onchange = () => { paletteGeneration++; refreshImage(''); teamRow.hidden = logoSource.value !== 'team'; refreshLogoChoices(); updatePreview(); };
  type.onchange = () => selectDraft(newGraphic(type.value));
  presets.onchange = setBusy; form.onsubmit = event => { event.preventDefault(); };
  form.addEventListener('input', event => { if (event.target === accent) paletteGeneration++; if (event.target !== type) updatePreview(); });
  window.addEventListener('storage', event => {
    if (['basketball_modular_v1', 'basketball_tournament_v1', null].includes(event.key)) refreshLogoChoices();
    if (![STUDIO_KEY, null].includes(event.key)) return;
    try { const latest = readStudio(storage); if (JSON.stringify(latest) === JSON.stringify(data)) return; data = latest; refreshLibrary(); refreshPreview(); status.textContent = 'Studio updated from another view. Your draft is preserved.'; }
    catch (error) { status.textContent = error.message; }
  });
  try { data = readStudio(storage); } catch (error) { status.textContent = error.message; }
  refreshLibrary(); selectDraft(new URLSearchParams(location.search).get('template') === 'stinger' ? newGraphic('stinger') : draft);
  setInterval(() => { const now = appNow(); canvas.tick(now); refreshLiveStatus(now); if (!previewLive && type.value === 'stinger' && previewStartedAt !== null) refreshScrubber({ durationMs: Number(duration.value) * 1000 }, now); }, 250);
}
