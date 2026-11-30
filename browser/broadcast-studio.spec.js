import { test, expect } from '@playwright/test';
import { initial } from '../src/engine.js';
import { STUDIO_KEY, initialStudio, newGraphic, savePreset, exportStudio } from '../src/broadcast-studio.js';
import { changeState } from '../server/state.js';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function setup(page, context) {
  await page.goto('/?view=studio&storage=local'); await expect(page.getByRole('heading', { name: 'Lower thirds studio', exact: true })).toBeVisible();
  const output = await context.newPage(); await output.setViewportSize({ width: 1920, height: 1080 }); await output.goto('/?view=lowerthirds&storage=local');
  await expect(output.locator('.broadcast-canvas')).toBeAttached(); return output;
}
const lower = page => page.locator('.broadcast-layer-lower');
const ticker = page => page.locator('.broadcast-layer-ticker');

for (const type of ['interview', 'presenter', 'sponsor', 'hashtags', 'event', 'message']) {
  test(`${type} templates publish literal text to a transparent read-only OBS output`, async ({ page, context }) => {
    const output = await setup(page, context); await page.getByLabel('Template', { exact: true }).selectOption(type);
    await page.getByLabel('Title / name', { exact: true }).fill(type === 'hashtags' ? '#Courtside #FinalFour' : '<Alex & Co>');
    await page.getByLabel('Title / role / date', { exact: true }).fill(type === 'event' ? 'Saturday · 7 PM' : 'Host and analyst');
    await page.getByLabel('Message / details', { exact: true }).fill('Welcome to game night');
    await expect(lower(output)).toBeHidden(); await click(page, 'Take live');
    await expect(lower(output)).toBeVisible(); await expect(lower(output).locator('h2')).toHaveText(type === 'hashtags' ? '#Courtside #FinalFour' : '<Alex & Co>');
    await expect(lower(output)).toContainText('Welcome to game night');
    await expect(output.getByRole('button')).toHaveCount(0);
    expect(await output.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await click(page, 'Hide lower third'); await expect(lower(output)).toBeHidden();
  });
}

test('scrolling banner runs alongside a lower third and reduced motion stops scrolling', async ({ page, context }) => {
  const output = await setup(page, context);
  await page.getByLabel('Title / name', { exact: true }).fill('Jamie Rivera'); await click(page, 'Take live'); await expect(lower(output)).toBeVisible();
  await page.getByLabel('Template', { exact: true }).selectOption('marquee');
  await page.getByLabel('Title / name', { exact: true }).fill('LIVE UPDATES'); await page.getByLabel('Message / details', { exact: true }).fill('Doors open at 6 PM • #Courtside');
  await click(page, 'Take live'); await expect(ticker(output)).toBeVisible(); await expect(lower(output)).toHaveText(/Jamie Rivera/);
  await expect(ticker(output)).toContainText('Doors open at 6 PM');
  expect(await ticker(output).locator('.broadcast-ticker-track').evaluate(el => getComputedStyle(el).animationName)).toBe('broadcast-marquee');
  await output.emulateMedia({ reducedMotion: 'reduce' });
  expect(await ticker(output).locator('.broadcast-ticker-track').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await click(page, 'Hide banner'); await expect(ticker(output)).toBeHidden(); await expect(lower(output)).toBeVisible();
  await click(page, 'Clear all graphics'); await expect(lower(output)).toBeHidden();
});

test('game recap copies current scores as a snapshot and saved presets stay separate from live output', async ({ page, context }) => {
  const output = await setup(page, context), game = initial(); game.gameId = 'studio-recap'; game.teams.A.score = 74; game.teams.B.score = 68;
  await page.evaluate(game => localStorage.setItem('basketball_modular_v1', JSON.stringify(game)), game);
  await page.getByLabel('Template', { exact: true }).selectOption('recap'); await page.getByLabel('Title / name', { exact: true }).fill('Tonight’s recap');
  await click(page, 'Use source scores'); await expect(page.getByLabel('Home score', { exact: true })).toHaveValue('74');
  await click(page, 'Save preset'); await expect(page.getByRole('status').last()).toContainText('Preset saved');
  await click(page, 'Take live'); await expect(lower(output).locator('.broadcast-recap-scores')).toContainText('74');
  await expect(lower(output).locator('.broadcast-recap-scores')).toContainText('68');
  await page.getByLabel('Title / name', { exact: true }).fill('Edited draft'); await click(page, 'Save preset');
  await expect(page.getByRole('status').last()).toContainText('Preset saved'); await expect(lower(output).locator('h2')).toHaveText('Tonight’s recap');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('basketball_modular_v1')))).toEqual(game);
  await click(page, 'Take live'); await expect(lower(output).locator('h2')).toHaveText('Edited draft');
});

test('timed graphic expires without an output write and a held graphic stays until hidden', async ({ page, context }) => {
  const output = await setup(page, context); await output.clock.install();
  await page.getByLabel('Title / name', { exact: true }).fill('Timeout update'); await page.getByLabel('Display time (seconds; 0 = hold)', { exact: true }).fill('5');
  await click(page, 'Take live'); await expect(lower(output)).toBeVisible();
  const saved = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  await output.clock.fastForward(5500); await output.clock.fastForward(300); await expect(lower(output)).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(saved);
  await page.getByLabel('Display time (seconds; 0 = hold)', { exact: true }).fill('0'); await click(page, 'Take live');
  await output.clock.fastForward(100000); await expect(lower(output)).toBeVisible();
});

test('sponsor image preparation updates the preview and the published logo', async ({ page, context }) => {
  const output = await setup(page, context); await page.getByLabel('Template', { exact: true }).selectOption('sponsor'); await page.getByLabel('Title / name', { exact: true }).fill('Local partner');
  const image = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#df2636'; ctx.fillRect(0, 0, 64, 64); return canvas.toDataURL('image/png').split(',')[1]; });
  await page.getByLabel('Photo / sponsor logo', { exact: true }).setInputFiles({ name: 'sponsor.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await expect(page.locator('.image-editor')).toContainText('Image ready'); await expect(page.locator('.studio-monitor .broadcast-graphic-image')).toBeVisible();
  await click(page, 'Take live'); await expect(lower(output).locator('img')).toBeVisible();
});

test('stale preset edits are rejected and backups restore presets off air', async ({ page, context }) => {
  await setup(page, context); await page.getByLabel('Title / name', { exact: true }).fill('Original presenter'); await click(page, 'Save preset');
  await expect(page.getByRole('status').last()).toContainText('Preset saved');
  const other = await context.newPage(); await other.goto('/?view=studio&storage=local');
  await other.getByLabel('Saved graphic', { exact: true }).selectOption({ label: 'Presenter name & title · Original presenter' }); await click(other, 'Load preset');
  await other.getByLabel('Title / name', { exact: true }).fill('Other editor'); await click(other, 'Save preset'); await expect(other.getByRole('status').last()).toContainText('Preset saved');
  await page.getByLabel('Title / name', { exact: true }).fill('Stale editor'); await click(page, 'Save preset'); await expect(page.getByRole('status').last()).toContainText('changed elsewhere');
  const preset = { ...newGraphic('presenter'), title: 'Restored presenter' }, json = exportStudio(savePreset(initialStudio(), preset));
  page.once('dialog', dialog => dialog.accept());
  await page.getByLabel('Import studio backup', { exact: true }).setInputFiles({ name: 'studio.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(page.getByRole('status').last()).toContainText('Studio restored');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).live, STUDIO_KEY)).toEqual({ lower: null, ticker: null });
  await expect(page.getByLabel('Saved graphic', { exact: true })).toContainText('Restored presenter');
});

test('shared studio waits for save acknowledgement, handles failed saves and output never writes', async ({ page, context }) => {
  let state = { revision: 0, game: null, tournament: null, studio: null }, fail = true, writes = 0;
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), reply = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
    if (url.pathname === '/api/config') return reply(200, { storage: 'mysql', authenticated: true, role: 'operator' });
    if (request.method() === 'PUT') {
      writes++; if (fail) return reply(503, { error: 'Database unavailable' });
      const input = request.postDataJSON(); state = { ...changeState(state, input), lastMutationId: input.mutationId }; return reply(200, { state });
    }
    return reply(200, url.searchParams.has('since') && Number(url.searchParams.get('since')) === state.revision ? { unchanged: true } : { state });
  });
  await page.goto('/?view=studio&storage=shared'); await expect(page.getByRole('heading', { name: 'Lower thirds studio', exact: true })).toBeVisible();
  const output = await context.newPage(); await output.goto('/?view=lowerthirds&storage=shared'); await expect(output.locator('.broadcast-canvas')).toBeAttached();
  await page.getByLabel('Title / name', { exact: true }).fill('Shared presenter'); await click(page, 'Take live');
  await expect(page.getByRole('status').last()).toContainText('Database unavailable'); await expect(lower(output)).toBeHidden();
  expect(state.studio).toBe(null); expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(null);
  fail = false; await click(page, 'Take live'); await expect(lower(output)).toBeVisible(); await expect(lower(output)).toContainText('Shared presenter');
  expect(writes).toBe(2); await expect(output.getByRole('button')).toHaveCount(0);
});

test('studio phone layout stays within the screen and output graphics fit a 720p canvas', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); const output = await setup(page, context); await output.setViewportSize({ width: 1280, height: 720 });
  await page.getByLabel('Title / name', { exact: true }).fill('Jamie Rivera'); await click(page, 'Take live'); await expect(lower(output)).toBeVisible();
  await lower(output).evaluate(el => Promise.all(el.getAnimations().filter(animation => animation.effect.target === el).map(animation => animation.finished)));
  const bounds = await lower(output).boundingBox(); expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280); expect(bounds.y + bounds.height).toBeLessThanOrEqual(720);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: '/private/tmp/courtside-studio-phone.png', fullPage: true });
  await output.screenshot({ path: '/private/tmp/courtside-studio-output.png', omitBackground: true });
});

test('typing Enter never takes an unfinished draft live and corrupted studio data can be exported for recovery', async ({ page, context }) => {
  const output = await setup(page, context);
  await page.getByLabel('Title / name', { exact: true }).fill('Draft only'); await page.getByLabel('Title / name', { exact: true }).press('Enter');
  await expect(lower(output)).toBeHidden(); expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(null);
  await page.evaluate(key => localStorage.setItem(key, '{broken'), STUDIO_KEY); await page.reload();
  await expect(page.getByRole('status').last()).toContainText('cannot be read');
  const download = page.waitForEvent('download'); await click(page, 'Export studio'); expect((await download).suggestedFilename()).toBe('courtside-studio-recovery.json');
  expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe('{broken');
});
