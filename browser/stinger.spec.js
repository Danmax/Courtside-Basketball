import { test, expect } from '@playwright/test';
import { STUDIO_KEY, initialStudio, newGraphic, publishGraphic } from '../src/broadcast-studio.js';
import { initialTournament, saveTeam } from '../src/tournament.js';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const layer = page => page.locator('.broadcast-stinger');
async function logo(page) {
  return page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 128; const ctx = c.getContext('2d'); ctx.fillStyle = '#cb263f'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'white'; ctx.font = 'bold 82px Arial'; ctx.textAlign = 'center'; ctx.fillText('C', 64, 92); return c.toDataURL('image/png'); });
}
async function setup(page) {
  await page.goto('/?view=studio&storage=local'); await expect(page.getByRole('heading', { name: 'Broadcast studio', exact: true })).toBeVisible();
  await page.getByLabel('Template', { exact: true }).selectOption('stinger');
  await page.getByLabel('Title / name', { exact: true }).fill('Courtside Finals');
}
async function upload(page, source = 'league') {
  await page.getByLabel('Stinger logo source', { exact: true }).selectOption(source);
  await page.getByLabel({ league: 'League logo', tournament: 'Tournament logo', team: 'Team logo' }[source], { exact: true }).setInputFiles({ name: 'courtside.png', mimeType: 'image/png', buffer: Buffer.from((await logo(page)).split(',')[1], 'base64') });
  await expect(page.locator('.image-editor')).toContainText('Image ready'); await expect(layer(page)).toBeVisible();
}
for (const source of ['league', 'tournament']) test(`${source} logo stingers preview all three styles and save reusable presets`, async ({ page }) => {
  await setup(page); await upload(page, source);
  await page.getByLabel('Title / role / date', { exact: true }).fill('CHAMPIONSHIP NIGHT');
  await expect(page.locator('.studio-cut-point')).toContainText('1200 ms');
  for (const style of ['sweep', 'split', 'iris']) {
    await page.getByLabel('Stinger animation', { exact: true }).selectOption(style); await expect(layer(page)).toBeVisible();
    const alpha = await layer(page).evaluate(c => c.getContext('2d').getImageData(0, 0, 1, 1).data[3]); expect(alpha).toBe(255);
    await click(page, 'Save preset'); await expect(page.locator('.studio-notice')).toContainText('Preset saved');
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).presets[0].stinger, STUDIO_KEY)).toMatchObject({ source, style });
  }
  await click(page, 'Replay animation'); await expect(layer(page)).toBeVisible();
  await expect(layer(page)).toBeHidden({ timeout: 5000 });
  await click(page, 'Draft preview'); await expect(layer(page)).toBeHidden(); // replay is one-shot, editing restores the still.
  await page.getByLabel('Title / name', { exact: true }).fill('Edited draft'); await expect(layer(page)).toBeVisible();
  if (source === 'league') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: '/private/tmp/courtside-stinger-studio.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: '/private/tmp/courtside-stinger-phone.png', fullPage: true });
  }
});

test('team stingers copy directory logos as snapshots and output does no saves or late replays', async ({ page, context }) => {
  await setup(page); const image = await logo(page), tournament = initialTournament(); saveTeam(tournament, null, 'Wolves', image);
  await page.evaluate(t => localStorage.setItem('basketball_tournament_v1', JSON.stringify(t)), tournament);
  await page.getByLabel('Stinger logo source', { exact: true }).selectOption('team');
  await page.getByLabel('Team logo from', { exact: true }).selectOption({ label: 'Wolves · Team directory' }); await click(page, 'Use team logo');
  await expect(layer(page)).toBeVisible(); await click(page, 'Save preset');
  const savedLogo = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).presets[0].image, STUDIO_KEY);
  tournament.teams[0].name = 'Wolves renamed'; delete tournament.teams[0].logo;
  await page.evaluate(t => localStorage.setItem('basketball_tournament_v1', JSON.stringify(t)), tournament);
  const gameBefore = await page.evaluate(() => localStorage.getItem('basketball_modular_v1'));
  const output = await context.newPage(); await output.goto('/?view=lowerthirds&storage=local'); await expect(layer(output)).toBeAttached();
  await click(page, 'Take live'); await expect(page.locator('.studio-notice')).toContainText('Stinger queued');
  await expect(layer(output)).toBeVisible({ timeout: 5000 }); await expect(output.getByRole('button')).toHaveCount(0);
  const saved = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  expect(JSON.parse(saved).live.stinger.graphic.image).toBe(savedLogo);
  await expect(layer(output)).toBeHidden({ timeout: 5000 }); await output.reload(); await expect(layer(output)).toBeAttached(); await expect(layer(output)).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(saved);
  expect(await page.evaluate(() => localStorage.getItem('basketball_modular_v1'))).toBe(gameBefore);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('basketball_tournament_v1')))).toEqual(tournament);
});

test('missing logos and invalid timings are rejected; stopping a stinger leaves other graphics alone', async ({ page, context }) => {
  await setup(page); await click(page, 'Take live'); await expect(page.locator('.studio-notice')).toContainText('Add a league');
  await upload(page); await page.getByLabel('Stinger duration (seconds)', { exact: true }).fill('0'); await click(page, 'Take live');
  await expect(page.locator('.studio-notice')).toContainText('1.5–4 seconds');
  const previous = publishGraphic(initialStudio(), { ...newGraphic(), title: 'Presenter stays on air' }, Date.now());
  await page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: STUDIO_KEY, value: previous });
  await page.getByLabel('Stinger duration (seconds)', { exact: true }).fill('4'); await click(page, 'Take live');
  await click(page, 'Stop stinger'); expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).live.stinger, STUDIO_KEY)).toBe(null);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).live.lower.graphic.title, STUDIO_KEY)).toBe('Presenter stays on air');
});

test('transparent WebM export has the expected duration, cut time and fully opaque midpoint', async ({ page }) => {
  test.setTimeout(180000); await setup(page); await upload(page); await page.getByLabel('Stinger duration (seconds)', { exact: true }).fill('1.5');
  await page.getByLabel('Stinger background', { exact: true }).selectOption('pattern');
  await page.getByLabel('Light sweep', { exact: true }).check();
  const before = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  await page.evaluate(() => { window.pngFrames = 0; const original = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function(...args) { window.pngFrames++; return original.apply(this, args); }; });
  const downloading = page.waitForEvent('download', { timeout: 150000 }); await click(page, 'Download OBS stinger');
  const file = await downloading; expect(file.suggestedFilename()).toContain('cut-750ms.webm'); await file.saveAs('/private/tmp/courtside-stinger-test.webm');
  await expect(page.locator('.studio-export-progress')).toContainText('Downloaded');
  await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'stinger-video-test'; document.body.append(input); });
  await page.locator('#stinger-video-test').setInputFiles('/private/tmp/courtside-stinger-test.webm');
  const frames = await page.evaluate(async () => {
    const video = document.createElement('video'), url = URL.createObjectURL(document.getElementById('stinger-video-test').files[0]);
    video.src = url; await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = reject; });
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight; const ctx = canvas.getContext('2d');
    const alphas = [];
    for (const time of [.001, .75, 1.49]) {
      await new Promise(resolve => { video.onseeked = resolve; video.currentTime = time; });
      ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(video, 0, 0);
      alphas.push([[0, 0], [1279, 0], [0, 719], [1279, 719], [640, 360]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]));
    }
    URL.revokeObjectURL(url); return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, alphas };
  });
  expect(frames.duration).toBeCloseTo(1.5, 1); expect(frames.width).toBe(1280); expect(frames.height).toBe(720);
  expect(frames.alphas).toEqual([[0, 0, 0, 0, 0], [255, 255, 255, 255, 255], [0, 0, 0, 0, 0]]);
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(before);
  expect(await page.evaluate(() => window.pngFrames)).toBeLessThan(45);
});

test('video encoding loads only on export, cancellation restores controls and preserves saved data', async ({ page }) => {
  let requested = false, pending;
  await page.route('**/*ffmpeg-core*.wasm', route => { requested = true; pending = route; });
  await setup(page); await upload(page); expect(requested).toBe(false);
  const before = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  await click(page, 'Download OBS stinger'); await expect.poll(() => requested).toBe(true);
  await expect(page.getByRole('progressbar', { name: 'Video export progress' })).toBeVisible();
  await page.getByLabel('Template', { exact: true }).selectOption('presenter');
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toBeVisible();
  await click(page, 'Cancel export'); await expect(page.locator('.studio-export-progress')).toContainText('cancelled');
  await pending.abort(); await expect(page.getByRole('button', { name: 'Download OBS stinger', exact: true })).toBeDisabled();
  await expect(page.getByRole('progressbar', { name: 'Video export progress' })).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(before);
  await page.getByLabel('Title / name', { exact: true }).fill('Presenter after cancellation');
  await click(page, 'Save preset'); await expect(page.locator('.studio-notice')).toContainText('Preset saved');
});

test('timeline scrubbing inspects transparent and covered frames without saving or publishing', async ({ page }) => {
  await page.goto('/?view=studio&storage=local&template=stinger'); await expect(page.getByLabel('Template', { exact: true })).toHaveValue('stinger');
  await page.getByLabel('Title / name', { exact: true }).fill('Timeline preview'); await upload(page);
  const slider = page.getByRole('slider', { name: 'Transition preview position', exact: true });
  const alpha = () => layer(page).evaluate(c => c.getContext('2d').getImageData(0, 0, 1, 1).data[3]);
  await expect.poll(alpha).toBe(255); await slider.press('Home'); await expect.poll(alpha).toBe(0);
  await expect(slider).toHaveAttribute('aria-valuetext', '0.00s / 2.40s');
  await slider.press('End'); await expect.poll(alpha).toBe(0); await expect(slider).toHaveAttribute('aria-valuetext', '2.40s / 2.40s');
  await slider.evaluate(el => { el.value = 500; el.dispatchEvent(new Event('input', { bubbles: true })); }); await expect.poll(alpha).toBe(255);
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(null);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const preview = await page.locator('.studio-preview-panel').boundingBox(), editor = await page.locator('.studio-editor').boundingBox(), output = await page.locator('.studio-output-panel').boundingBox();
  expect(preview.height).toBeLessThan(520); expect(editor.y).toBeLessThan(output.y);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: '/private/tmp/courtside-polish-phone.png', fullPage: true });
});

test('queued stingers preload and reduced motion displays once without continuous repainting', async ({ page, context }) => {
  await setup(page); await upload(page);
  const output = await context.newPage(); await output.emulateMedia({ reducedMotion: 'reduce' });
  await output.addInitScript(() => {
    window.stingerPaints = 0;
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(...args) { if (this.canvas.classList.contains('broadcast-stinger')) window.stingerPaints++; return original.apply(this, args); };
  });
  await output.goto('/?view=lowerthirds&storage=local'); await expect(layer(output)).toBeAttached();
  await click(page, 'Take live'); await expect(layer(output)).toBeVisible({ timeout: 4000 });
  const alpha = () => layer(output).evaluate(c => c.getContext('2d').getImageData(0, 0, 1, 1).data[3]);
  await expect.poll(alpha).toBe(255);
  const paints = await output.evaluate(() => window.stingerPaints); expect(paints).toBe(2);
  await expect(layer(output)).toBeHidden({ timeout: 5000 }); expect(await output.evaluate(() => window.stingerPaints)).toBe(paints);
});

test('renderer reuses artwork across frames and updates it when text, color or resolution changes', async ({ page }) => {
  await setup(page); const image = await logo(page);
  const result = await page.evaluate(async image => {
    const { prepareStinger, drawStinger } = await import('/src/stinger-renderer.js'), { newGraphic } = await import('/src/broadcast-studio.js');
    const graphic = { ...newGraphic('stinger'), title: 'Courtside', subtitle: 'Finals', image }, prepared = await prepareStinger(graphic);
    let measurements = 0; const original = CanvasRenderingContext2D.prototype.measureText;
    CanvasRenderingContext2D.prototype.measureText = function(...args) { measurements++; return original.apply(this, args); };
    try {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
      for (let frame = 0; frame < 120; frame++) drawStinger(c, graphic, frame * 20, prepared);
      const cached = measurements;
      drawStinger(c, graphic, 1200, prepared); const before = [...c.getContext('2d').getImageData(0, 0, 1, 1).data];
      graphic.title = 'Changed title'; graphic.accent = '#ff0000'; drawStinger(c, graphic, 1200, prepared);
      const after = [...c.getContext('2d').getImageData(0, 0, 1, 1).data];
      c.width = 640; c.height = 360; drawStinger(c, graphic, 1200, prepared);
      return { cached, total: measurements, before, after, resizedAlpha: c.getContext('2d').getImageData(639, 359, 1, 1).data[3], sameLogo: (await prepareStinger(graphic)).image === prepared.image };
    } finally { CanvasRenderingContext2D.prototype.measureText = original; }
  }, image);
  expect(result.cached).toBe(2); expect(result.total).toBe(6); expect(result.after).not.toEqual(result.before); expect(result.resizedAlpha).toBe(255); expect(result.sameLogo).toBe(true);
});

test('OBS setup stays collapsed until needed and copying the URL has a permission fallback', async ({ page }) => {
  await setup(page); await expect(page.getByLabel('OBS Browser Source URL', { exact: true })).toBeHidden();
  await page.getByText('OBS setup & connection', { exact: true }).click();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Denied'); } } }));
  await click(page, 'Copy OBS URL'); await expect(page.locator('.studio-notice')).toContainText('OBS URL selected');
  await expect(page.getByLabel('OBS Browser Source URL', { exact: true })).toBeFocused();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedObsUrl = value; } } }));
  await click(page, 'Copy OBS URL'); expect(await page.evaluate(() => window.copiedObsUrl)).toContain('view=lowerthirds&storage=local');
});

test('late joining shared output uses the cue timestamp and viewer graphics never write', async ({ page }) => {
  let writes = 0; const now = Date.now(), image = await logo(page);
  const studio = publishGraphic(initialStudio(), { ...newGraphic('stinger'), title: 'League finals', image, durationMs: 4000 }, now - 2000);
  let revision = 1;
  await page.clock.setFixedTime(now);
  await page.route('**/api/**', async route => {
    if (route.request().method() !== 'GET') writes++;
    const url = new URL(route.request().url());
    const data = url.pathname === '/api/config' ? { storage: 'mysql', authenticated: true, role: 'viewer' } : { state: { revision, game: null, tournament: null, studio } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: now }) });
  });
  await page.goto('/?view=lowerthirds&storage=shared'); await expect(layer(page)).toBeVisible();
  expect(await layer(page).evaluate(c => c.getContext('2d').getImageData(0, 0, 1, 1).data[3])).toBe(255);
  await expect(page.getByRole('button')).toHaveCount(0); expect(writes).toBe(0);
  studio.live.stinger.startedAt -= 6000; studio.live.stinger.endsAt -= 6000; revision++;
  await expect(layer(page)).toBeHidden({ timeout: 3000 }); expect(writes).toBe(0);
});

test('logo backgrounds and lighting persist in presets and render distinct covered frames', async ({ page }) => {
  await setup(page); await upload(page);
  const fingerprints = [];
  for (const background of ['classic', 'large', 'pattern']) {
    await page.getByLabel('Stinger background', { exact: true }).selectOption(background);
    fingerprints.push(await layer(page).evaluate(c => c.toDataURL()));
  }
  expect(new Set(fingerprints).size).toBe(3);
  await page.getByLabel('Light sweep', { exact: true }).check();
  await page.getByLabel('Theme color lines', { exact: true }).uncheck();
  await click(page, 'Save preset');
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)).presets[0].stinger, STUDIO_KEY)).toEqual({ source: 'league', style: 'sweep', background: 'pattern', opacity: 12, lines: false, shine: true });
  const frame = async value => {
    await page.getByRole('slider', { name: 'Transition preview position', exact: true }).evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
    return layer(page).evaluate(c => c.toDataURL());
  };
  expect(await frame('400')).not.toBe(await frame('600'));
  await frame('500'); await layer(page).screenshot({ path: '/private/tmp/courtside-logo-pattern.png' });
  await page.reload(); await page.getByLabel('Saved graphic', { exact: true }).selectOption({ label: 'Logo stinger transition · Courtside Finals' }); await click(page, 'Load preset');
  await expect(page.getByLabel('Stinger background', { exact: true })).toHaveValue('pattern'); await expect(page.getByLabel('Light sweep', { exact: true })).toBeChecked();
});
