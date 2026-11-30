import { test, expect } from '@playwright/test';
import { initial } from '../src/engine.js';
import { initialTournament, saveTeam } from '../src/tournament.js';
import { contrastRatio, SPOTLIGHT_BACKGROUNDS } from '../src/team-palette.js';
const key = 'basketball_modular_v1';
const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
async function seed(page, colors, view = 'scoreboard') {
  await page.goto(`/?view=${view}&storage=local`); await page.locator('#AValue').waitFor();
  const logos = await page.evaluate(colors => colors.map(color => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, 64, 64);
    context.fillStyle = color; context.fillRect(10, 10, 44, 44);
    return canvas.toDataURL('image/png');
  }), colors);
  const game = initial(); game.gameId = 'logo-palette-game';
  for (const [index, team] of ['A', 'B'].entries()) { game.teams[team].logo = logos[index]; game.teams[team].score = 12 + index * 5; game.teams[team].players[0].pts = game.teams[team].score; }
  game.teams.A.name = 'NORTHSIDE FALCONS'; game.teams.B.name = 'EASTSIDE TITANS';
  await page.evaluate(({ key, game }) => localStorage.setItem(key, JSON.stringify(game)), { key, game });
  await page.reload();
  for (const team of ['A', 'B']) await expect(page.locator('.score-team.team-' + team)).toHaveAttribute('data-logo-palette', 'ready');
  return game;
}
async function panelColors(page, team) {
  return page.locator('.score-team.team-' + team).evaluate(panel => {
    const style = getComputedStyle(panel);
    return { start: style.getPropertyValue('--score-bg-start'), end: style.getPropertyValue('--score-bg-end'), accent: style.getPropertyValue('--team'), text: getComputedStyle(panel.querySelector('strong')).color, meta: getComputedStyle(panel.querySelector('small')).color, badge: getComputedStyle(panel.querySelector('.score-badge')).backgroundColor };
  });
}

for (const [label, colors] of [['red-blue', ['#d21826', '#1456dc']], ['bright', ['#f4d32d', '#ffffff']], ['dark', ['#080b10', '#0c184a']]]) {
  test(`${label} logo colors produce readable scoreboard backgrounds and text`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 }); const game = await seed(page, colors);
    for (const team of ['A', 'B']) {
      const palette = await panelColors(page, team);
      for (const background of [palette.start, palette.end]) {
        expect(contrastRatio(rgb(palette.text), rgb(background))).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(rgb(palette.meta), rgb(background))).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(rgb(palette.accent), rgb(background))).toBeGreaterThanOrEqual(4.5);
      }
    }
    if (label === 'red-blue') {
      const home = rgb((await panelColors(page, 'A')).start), away = rgb((await panelColors(page, 'B')).start);
      expect(home[0]).toBeGreaterThan(home[2]); expect(away[2]).toBeGreaterThan(away[0]);
      await page.screenshot({ path: '/private/tmp/courtside-logo-scoreboard.png', fullPage: true });
    }
    if (label === 'bright') expect(rgb((await panelColors(page, 'B')).badge)[0]).toBeLessThan(40);
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)).toEqual(game);
    await expect(page.getByRole('button')).toHaveCount(0);
  });
}

test('synced logo replacement and removal update colors without modifying saved data', async ({ page, context }) => {
  const game = await seed(page, ['#db1828', '#1855d0']); const old = await panelColors(page, 'A');
  const other = await context.newPage(); await other.goto('/?view=players&storage=local');
  const logo = await other.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#159c48'; ctx.fillRect(0, 0, 32, 32); return canvas.toDataURL('image/png'); });
  game.teams.A.logo = logo;
  await other.evaluate(({ key, game }) => localStorage.setItem(key, JSON.stringify(game)), { key, game });
  await expect.poll(async () => (await panelColors(page, 'A')).start).not.toBe(old.start);
  const green = rgb((await panelColors(page, 'A')).start); expect(green[1]).toBeGreaterThan(green[0]);
  game.teams.A.logo = '';
  await other.evaluate(({ key, game }) => localStorage.setItem(key, JSON.stringify(game)), { key, game });
  await expect(page.locator('.team-A.score-team')).not.toHaveAttribute('data-logo-palette', 'ready');
  expect(await page.locator('#app').evaluate(el => el.style.getPropertyValue('--a'))).toBe('');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)).toEqual(game);
});

test('logo-derived OBS accents retain contrast over a white video frame and the card stays translucent', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await seed(page, ['#be1020', '#f5df24'], 'overlay');
  await page.evaluate(key => {
    const game = JSON.parse(localStorage.getItem(key)); game.teams.A.score += 3; game.teams.A.players[0].pts += 3;
    localStorage.setItem(key, JSON.stringify(game)); window.dispatchEvent(new StorageEvent('storage', { key }));
    document.body.style.backgroundColor = '#fff';
  }, key);
  const card = page.locator('.broadcast-spotlight'); await expect(card).toBeVisible();
  for (const selector of ['.spotlight-name', '.spotlight-team', '[data-stat=pts]', '.spotlight-stats dt']) {
    const color = await card.locator(selector).first().evaluate(el => getComputedStyle(el).color);
    for (const background of SPOTLIGHT_BACKGROUNDS) expect(contrastRatio(rgb(color), background)).toBeGreaterThanOrEqual(4.5);
  }
  expect(await card.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('0.68');
  await card.evaluate(el => Promise.all(el.getAnimations().filter(animation => animation.effect.target === el).map(animation => animation.finished)));
  await page.screenshot({ path: '/private/tmp/courtside-logo-overlay.png', fullPage: true });
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('transparent and undecodable logos use the standard fallback colors', async ({ page }) => {
  await page.goto('/?view=overlay&storage=local'); await page.locator('#AValue').waitFor();
  const transparent = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1; return canvas.toDataURL('image/png'); });
  for (const logo of [transparent, 'data:image/png;base64,iVBORw0KGgo=']) {
    const game = initial(); game.gameId = 'fallback-logo-game'; game.teams.A.logo = logo;
    await page.evaluate(({ key, game }) => localStorage.setItem(key, JSON.stringify(game)), { key, game }); await page.reload();
    await expect(page.locator('#ABadge img')).toHaveAttribute('src', logo);
    await page.locator('#ABadge img').evaluate(image => image.decode().catch(() => {}));
    await expect(page.locator('.team-A.score-team')).not.toHaveAttribute('data-logo-palette', 'ready');
    expect(await page.locator('#app').evaluate(el => el.style.getPropertyValue('--a'))).toBe('');
    const value = await panelColors(page, 'A'); expect(value.text).toBe('rgb(243, 245, 248)');
  }
});

test('linked organizer logo changes update display branding without changing the game snapshot', async ({ page, context }) => {
  const game = await seed(page, ['#dc2030', '#1260d0']);
  const directory = initialTournament(); saveTeam(directory, null, 'Home', game.teams.A.logo); saveTeam(directory, null, 'Away', game.teams.B.logo);
  game.matchLink = { tournamentId: directory.id, matchId: 'branding-match', homeId: directory.teams[0].id, awayId: directory.teams[1].id };
  await page.evaluate(({ key, game, directory }) => { localStorage.setItem(key, JSON.stringify(game)); localStorage.setItem('basketball_tournament_v1', JSON.stringify(directory)); }, { key, game, directory });
  await page.reload(); await expect(page.locator('.team-A.score-team')).toHaveAttribute('data-logo-palette', 'ready');
  const original = await page.evaluate(key => localStorage.getItem(key), key);
  const other = await context.newPage(); await other.goto('/?view=players&storage=local');
  directory.teams[0].logo = game.teams.B.logo;
  await other.evaluate(directory => localStorage.setItem('basketball_tournament_v1', JSON.stringify(directory)), directory);
  await expect(page.locator('#ABadge img')).toHaveAttribute('src', directory.teams[0].logo);
  await expect.poll(async () => { const start = rgb((await panelColors(page, 'A')).start); return start[2] > start[0]; }).toBe(true);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(original);
});
