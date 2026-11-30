import { test, expect } from '@playwright/test';
import { STUDIO_KEY, initialStudio } from '../src/broadcast-studio.js';
import { EVENT_PADS, soundCue } from '../src/event-sounds.js';
import { changeState } from '../server/state.js';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function setup(page) { await page.goto('/?view=soundboard&storage=local'); await expect(page.getByRole('heading', { name: 'Event soundboard', exact: true })).toBeVisible(); }
const emote = page => page.locator('.event-emote>strong');

test('all pads produce manual emotes without changing game or tournament data', async ({ page }) => {
  await setup(page); await expect(page.locator('.sampler-pad')).toHaveCount(16);
  for (const pad of EVENT_PADS) { await click(page, `${pad.label} · ${pad.key}`); await expect(emote(page)).toHaveText(pad.label); }
  expect(await page.evaluate(() => [localStorage.getItem('basketball_modular_v1'), localStorage.getItem('basketball_tournament_v1'), localStorage.getItem('courtside_broadcast_studio_v1')])).toEqual([null, null, null]);
  await click(page, 'Stop all · Esc'); await expect(emote(page)).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: '/private/tmp/courtside-soundboard-desktop.png', fullPage: true });
});
test('keyboard pads ignore editable controls, repeats and modifier keys; Escape stops playback', async ({ page }) => {
  await setup(page); await page.keyboard.press('2'); await expect(emote(page)).toHaveText('3 Pointer');
  await page.getByLabel('OBS effects source URL', { exact: true }).focus(); await page.keyboard.press('1'); await expect(emote(page)).toHaveText('3 Pointer');
  await page.keyboard.press('Escape'); await expect(emote(page)).toHaveCount(0);
  await page.getByLabel('Keyboard pads', { exact: true }).uncheck(); await page.getByRole('heading', { name: 'Event soundboard', exact: true }).click(); await page.keyboard.press('1'); await expect(emote(page)).toHaveCount(0);
});
test('volume and mute persist, with a silent emote preview and a compact phone layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await setup(page);
  const volume = page.getByLabel('Master volume', { exact: true }); await volume.evaluate(el => { el.value = '25'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.soundboard.volume, STUDIO_KEY)).toBe(.25);
  await click(page, 'Mute'); await expect(page.getByRole('button', { name: 'Unmute', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await click(page, 'Defense · 3'); await expect(emote(page)).toHaveText('Defense'); await expect(page.locator('.sampler-display-top')).toContainText('MUTED');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: '/private/tmp/courtside-soundboard-phone.png', fullPage: true });
  await page.reload(); await expect(page.getByLabel('Master volume', { exact: true })).toHaveValue('25'); await expect(page.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible();
});
test('OBS effects receive timestamped emotes and output never writes; stop clears a queued cue', async ({ page, context }) => {
  await setup(page); const output = await context.newPage(); await output.goto('/?view=effects&storage=local');
  const enable = output.getByRole('button', { name: 'Enable event audio', exact: true }); if (await enable.isVisible()) await enable.click();
  await page.getByLabel('Send pads to OBS', { exact: true }).check(); await click(page, '3 Pointer · 2');
  await expect(emote(output)).toHaveText('3 Pointer', { timeout: 5000 });
  const before = await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY);
  await expect(emote(output)).toHaveCount(0, { timeout: 4000 }); expect(await page.evaluate(key => localStorage.getItem(key), STUDIO_KEY)).toBe(before);
  await output.reload(); await expect(output.locator('.event-effects-stage')).toBeVisible(); await expect(emote(output)).toHaveCount(0);
  expect(await output.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await click(page, 'Defense · 3'); await click(page, 'Stop all · Esc'); await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)).soundboard.cue, STUDIO_KEY)).toBe(null);
});
test('built-in sounds render real non-silent audio with bounded amplitude', async ({ page }) => {
  await setup(page);
  const rendered = await page.evaluate(async () => {
    const { scheduleEventSound } = await import('/src/event-audio.js'), { EVENT_PADS } = await import('/src/event-sounds.js'); const results = [];
    for (const pad of EVENT_PADS) {
      const context = new OfflineAudioContext(1, 48000 * 3, 48000); scheduleEventSound(context, context.destination, pad.id, 0);
      const audio = (await context.startRendering()).getChannelData(0); let peak = 0, energy = 0; for (const value of audio) { peak = Math.max(peak, Math.abs(value)); energy += value * value; }
      results.push({ id: pad.id, peak, energy });
    }
    return results;
  });
  for (const sound of rendered) { expect(sound.peak, sound.id).toBeGreaterThan(.02); expect(sound.peak, sound.id).toBeLessThan(1); expect(sound.energy, sound.id).toBeGreaterThan(1); }
});
test('shared save failures never publish a cue or change the score', async ({ page, context }) => {
  const state = { revision: 0, game: null, tournament: null, studio: null }; let writes = 0;
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'PUT') { writes++; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Database unavailable' }) }); }
    const data = url.pathname === '/api/config' ? { storage: 'mysql', authenticated: true, role: 'operator' } : { state };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
  });
  await page.goto('/?view=soundboard&storage=shared'); await page.getByLabel('Send pads to OBS', { exact: true }).check(); await click(page, 'Score · 1');
  await expect(page.locator('.soundboard-notice')).toContainText('Database unavailable'); await expect(emote(page)).toHaveCount(0); expect(writes).toBe(1); expect(state.studio).toBe(null);
});
test('panic stop during a pending save clears its eventual OBS cue without replaying it', async ({ page, context }) => {
  let state = { revision: 0, game: null, tournament: null, studio: initialStudio() }, release, calls = 0;
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'PUT') {
      calls++; if (calls === 1) await new Promise(resolve => { release = resolve; }); state = changeState(state, request.postDataJSON());
    }
    const data = url.pathname === '/api/config' ? { storage: 'mysql', authenticated: true, role: 'operator' } : { state };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
  });
  await page.goto('/?view=soundboard&storage=shared'); await page.getByLabel('Send pads to OBS', { exact: true }).check(); await click(page, 'Score · 1'); await expect.poll(() => calls).toBe(1);
  await click(page, 'Stop all · Esc'); release();
  await expect.poll(() => calls).toBe(2); await expect.poll(() => state.studio.soundboard.cue).toBe(null); await expect(emote(page)).toHaveCount(0);
});

test('viewer effects remain read-only and reconnecting never replays an old audio cue', async ({ page }) => {
  const studio = initialStudio(); studio.soundboard.cue = soundCue('score', Date.now() - 200, 'old-score'); let revision = 1, writes = 0;
  await page.addInitScript(() => { window.oscillators = 0; const original = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function(...args) { window.oscillators++; return original.apply(this, args); }; });
  await page.route('**/api/**', async route => {
    if (route.request().method() !== 'GET') writes++;
    const data = new URL(route.request().url()).pathname === '/api/config' ? { storage: 'mysql', authenticated: true, role: 'viewer', accountLogin: true } : { state: { revision, game: null, tournament: null, studio } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
  });
  await page.goto('/?view=effects&storage=shared'); await expect(emote(page)).toHaveText('Score');
  const enable = page.getByRole('button', { name: 'Enable event audio', exact: true }); if (await enable.isVisible()) await enable.click();
  expect(await page.evaluate(() => window.oscillators)).toBe(0);
  studio.soundboard.cue = soundCue('three', Date.now() + 1500, 'new-three'); revision++;
  await expect(emote(page)).toHaveText('3 Pointer', { timeout: 5000 }); await expect.poll(() => page.evaluate(() => window.oscillators)).toBeGreaterThan(0);
  expect(writes).toBe(0); await expect(page.getByRole('button', { name: 'Score · 1', exact: true })).toHaveCount(0);
});
