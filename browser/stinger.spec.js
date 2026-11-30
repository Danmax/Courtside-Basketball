import { test, expect } from '@playwright/test';
import { STUDIO_KEY, initialStudio, newGraphic, publishGraphic } from '../src/broadcast-studio.js';
import { initialTournament, saveTeam } from '../src/tournament.js';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const layer = page => page.locator('.broadcast-stinger');
async function logo(page) {
  return page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 128; const ctx = c.getContext('2d'); ctx.fillStyle = '#cb263f'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'white'; ctx.font = 'bold 82px Arial'; ctx.textAlign = 'center'; ctx.fillText('C', 64, 92); return c.toDataURL('image/png'); });
}
async function setup(page) {
  await page.goto('/?view=studio&storage=local'); await expect(page.getByRole('heading', { name: 'Lower thirds studio', exact: true })).toBeVisible();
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
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).presets[0].stinger, STUDIO_KEY)).toEqual({ source, style });
  }
  await click(page, 'Replay animation'); await expect(layer(page)).toBeVisible();
  await expect(layer(page)).toBeHidden({ timeout: 5000 });
  await click(page, 'Draft preview'); await expect(layer(page)).toBeHidden(); // replay is one-shot, editing restores the still.
  await page.getByLabel('Title / name', { exact: true }).fill('Edited draft'); await expect(layer(page)).toBeVisible();
  if (source === 'league') {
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
  const before = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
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
});

test('video encoding loads only on export, cancellation restores controls and preserves saved data', async ({ page }) => {
  let requested = false, pending;
  await page.route('**/*ffmpeg-core*.wasm', route => { requested = true; pending = route; });
  await setup(page); await upload(page); expect(requested).toBe(false);
  const before = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  await click(page, 'Download OBS stinger'); await expect.poll(() => requested).toBe(true);
  await click(page, 'Cancel export'); await expect(page.locator('.studio-export-progress')).toContainText('cancelled');
  await pending.abort(); await expect(page.getByRole('button', { name: 'Download OBS stinger', exact: true })).toBeEnabled();
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(before);
  await click(page, 'Save preset'); await expect(page.locator('.studio-notice')).toContainText('Preset saved');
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
