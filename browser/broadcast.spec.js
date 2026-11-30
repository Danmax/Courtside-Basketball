import { test, expect } from '@playwright/test';
import { initial, stat } from '../src/engine.js';

const key = 'basketball_modular_v1';
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG7sAAAAASUVORK5CYII=';
const card = page => page.locator('.broadcast-spotlight');
async function setup(page, context, state = initial(), query = '') {
  state.gameId ||= 'broadcast-test';
  await page.goto('/?view=overlay&storage=local' + query);
  await page.evaluate(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key, state });
  await page.reload();
  await expect(page.locator('#AValue')).toHaveText(String(state.teams.A.score));
  const desk = await context.newPage(); await desk.goto('/?storage=local');
  await expect(desk.locator('#AValue')).toHaveText(String(state.teams.A.score));
  return desk;
}
const score = (desk, player = 'Player A1', number = 1, points = 3) => desk.getByRole('button', { name: `Add ${points} points for #${number} ${player}`, exact: true }).click();

test('OBS overlay shows scorer photo, literal name and live totals without moving the ribbon or writing data', async ({ page, context }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const game = initial(); Object.assign(game.teams.A.players[0], { name: '<Alex & Co>', pts: 4, reb: 2, ast: 3, profile: { photo } }); game.teams.A.score = 4;
  const desk = await setup(page, context, game);
  await page.clock.install();
  await expect(card(page)).toBeHidden(); const before = await page.locator('.board').boundingBox();
  await score(desk, '<Alex & Co>');
  await expect(card(page)).toBeVisible(); await expect(card(page).locator('.spotlight-name')).toHaveText('<Alex & Co>');
  await expect(card(page).locator('[data-stat=pts]')).toHaveText('7');
  await expect(card(page).locator('[data-stat=reb]')).toHaveText('2');
  await expect(card(page).locator('[data-stat=ast]')).toHaveText('3');
  await expect(card(page).locator('img')).toHaveAttribute('src', photo);
  await expect(card(page).locator('img')).toBeVisible();
  await expect(card(page).locator('.spotlight-basket')).toHaveText('+3 PTS');
  await desk.getByRole('button', { name: 'Add rebound for #1 <Alex & Co>', exact: true }).click();
  await expect(card(page).locator('[data-stat=reb]')).toHaveText('3');
  const after = await page.locator('.board').boundingBox(); expect(after.y).toBe(before.y); expect(after.height).toBe(before.height);
  await expect(page.getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  const saved = await desk.evaluate(key => localStorage.getItem(key), key);
  await page.clock.fastForward(6000); await page.clock.fastForward(400);
  await expect(card(page)).toBeHidden(); expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(saved);
});

test('repeat scoring refreshes one card and opposing scorers queue for the next animation', async ({ page, context }) => {
  const desk = await setup(page, context); await page.clock.install();
  await score(desk); await expect(card(page)).toBeVisible();
  await score(desk, 'Player A1', 1, 2); await expect(card(page).locator('.spotlight-basket')).toHaveText('+5 PTS');
  await score(desk, 'Player B1', 1, 2); await expect(card(page).locator('.spotlight-name')).toHaveText('Player A1');
  await page.clock.fastForward(6000); await page.clock.fastForward(400);
  await expect(card(page).locator('.spotlight-name')).toHaveText('Player B1');
  await expect(card(page)).toHaveAttribute('data-team', 'B'); await expect(card(page).locator('[data-stat=pts]')).toHaveText('2');
});

test('stale queued highlights are dropped after a long browser pause', async ({ page, context }) => {
  const desk = await setup(page, context); await page.clock.install();
  await score(desk); await expect(card(page)).toBeVisible();
  await score(desk, 'Player B1', 1, 2); await expect(page.locator('#BValue')).toHaveText('2');
  await page.clock.fastForward(20000); await page.clock.fastForward(400);
  await expect(card(page)).toBeHidden();
});

test('score corrections and game replacement clear active and queued highlights, while reload does not replay old scores', async ({ page, context }) => {
  const desk = await setup(page, context);
  await score(desk); await expect(card(page)).toBeVisible();
  await desk.evaluate(key => { const game = JSON.parse(localStorage.getItem(key)); game.teams.A.score = game.teams.A.players[0].pts = 0; localStorage.setItem(key, JSON.stringify(game)); }, key);
  await expect(card(page)).toBeHidden();
  await score(desk); await expect(card(page)).toBeVisible();
  const replacement = initial(); replacement.gameId = 'new-broadcast-game'; replacement.teams.A.score = replacement.teams.A.players[0].pts = 21;
  await desk.evaluate(({ key, replacement }) => localStorage.setItem(key, JSON.stringify(replacement)), { key, replacement });
  await expect(page.locator('#AValue')).toHaveText('21'); await expect(card(page)).toBeHidden();
  await page.reload(); await expect(page.locator('#AValue')).toHaveText('21'); await expect(card(page)).toBeHidden();
});

for (const mode of ['leaders', 'off']) {
  test(`${mode} URL option limits player highlights`, async ({ page, context }) => {
    const game = initial(); game.teams.A.players[0].pts = game.teams.A.score = 20;
    const desk = await setup(page, context, game, '&highlights=' + mode);
    await score(desk, 'Player B1', 1, 2); await expect(page.locator('#BValue')).toHaveText('2'); await expect(card(page)).toBeHidden();
    await score(desk); await expect(page.locator('#AValue')).toHaveText('23');
    if (mode === 'leaders') await expect(card(page)).toBeVisible(); else await expect(card(page)).toBeHidden();
  });
}

test('reduced motion preserves the stats card without slide, progress or score-pulse animations', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); const desk = await setup(page, context);
  await score(desk); await expect(card(page)).toBeVisible(); await expect(card(page).locator('.spotlight-fallback')).toHaveText('#1');
  expect(await card(page).evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await page.locator('#AValue').evaluate(el => el.getAnimations().length)).toBe(0);
  await expect(card(page).locator('.spotlight-progress')).toBeHidden();
});

for (const [width, height] of [[1920, 1080], [1280, 720], [390, 844]]) {
  test(`player highlight stays above the scoreboard and inside ${width}x${height}`, async ({ page, context }) => {
    await page.setViewportSize({ width, height });
    const game = initial(); game.teams.A.players[0].name = 'Alexandria Thompson'; game.teams.A.name = 'NORTHSIDE FALCONS';
    const desk = await setup(page, context, game);
    await score(desk, 'Alexandria Thompson'); await expect(card(page)).toBeVisible();
    await card(page).evaluate(el => Promise.all(el.getAnimations().filter(animation => animation.effect.target === el).map(animation => animation.finished)));
    const bounds = await card(page).boundingBox(), board = await page.locator('.board').boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width); expect(bounds.y + bounds.height).toBeLessThan(board.y);
    expect(board.y + board.height).toBeLessThanOrEqual(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 1920 || width === 390) await page.screenshot({ path: `/private/tmp/courtside-player-highlight-${width}.png`, omitBackground: true });
  });
}

test('shared OBS polling shows newly credited scorers and never sends a save', async ({ page, context }) => {
  const game = initial(); game.gameId = 'shared-broadcast-game';
  let state = { revision: 0, game, tournament: null }, writes = 0;
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const reply = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
    if (url.pathname === '/api/config') return reply({ storage: 'mysql', authenticated: true, role: 'viewer' });
    if (request.method() !== 'GET') { writes++; return reply({}); }
    return reply(url.searchParams.has('since') && Number(url.searchParams.get('since')) === state.revision ? { unchanged: true } : { state });
  });
  await page.goto('/?view=overlay'); await expect(page.locator('#AValue')).toHaveText('0'); await expect(card(page)).toBeHidden();
  const next = structuredClone(game); stat(next, 'A', 'A0', 'pts', 3); state = { ...state, revision: 1, game: next };
  await expect(card(page)).toBeVisible(); await expect(card(page).locator('[data-stat=pts]')).toHaveText('3');
  expect(writes).toBe(0); expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(null);
});
