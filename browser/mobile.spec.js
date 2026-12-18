import { test, expect } from '@playwright/test';

test.use({ isMobile: true, hasTouch: true });

async function expectScreenFit(page) {
  await expect.poll(() => page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))).toEqual({ content: page.viewportSize().width, viewport: page.viewportSize().width });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
]) {
  test(`mobile pages and workspace tabs fit ${viewport.width}×${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const view of ['home', 'control', 'organizer', 'tournament', 'players', 'shots', 'referee', 'studio', 'soundboard']) {
      await page.goto(`/?view=${view}&storage=local`);
      await expect(page.locator('#app h1')).toBeVisible();
      await expectScreenFit(page);
      for (const tab of await page.getByRole('tab').all()) {
        await tab.tap();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expectScreenFit(page);
      }
      if (view !== 'home') {
        const brand = page.locator('.app-header .brand');
        const size = await brand.evaluate(element => ({ content: element.scrollWidth, available: element.clientWidth }));
        expect(size.content).toBeLessThanOrEqual(size.available);
        await page.evaluate(() => window.scrollTo(0, 0));
        if (view === 'control' && viewport.width === 320) {
          await page.screenshot({ path: testInfo.outputPath('narrow-phone.png') });
        }
        await page.locator('.display-menu > summary').tap();
        const panel = page.locator('.display-menu-panel');
        await expect(panel).toBeVisible();
        const bounds = await panel.boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
        await expectScreenFit(page);
      }
    }
    expect(errors).toEqual([]);
  });
}

test('touch scoring, clocks, substitution and shot capture survive phone rotation', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/?storage=local');
  await page.getByRole('button', { name: 'Add 3 points for #1 Player A1', exact: true }).tap();
  await expect(page.locator('#AValue')).toHaveText('3');
  await page.getByRole('button', { name: 'Start game + shot', exact: true }).tap();
  await page.getByRole('button', { name: 'Stop both clocks', exact: true }).tap();
  await page.getByRole('button', { name: 'Reset shot 24', exact: true }).tap();
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('basketball_modular_v1')));
  expect(await read()).toMatchObject({ running: false, shotRunning: false, shot: 24000, possession: 'B' });

  await page.locator('.scoring-table [data-player-id="A0"]').getByRole('button', { name: 'Substitute…', exact: true }).tap();
  const dialog = page.getByRole('dialog');
  await expectScreenFit(page);
  await dialog.getByRole('combobox', { name: 'Incoming player', exact: true }).selectOption({ label: '#6 Player A6' });
  await dialog.getByRole('button', { name: 'Apply', exact: true }).tap();
  await expect(dialog).not.toBeVisible();
  const state = await read();
  expect(state.teams.A.players[0].on).toBe(false);
  expect(state.teams.A.players[5].on).toBe(true);

  await page.goto('/?view=shots&storage=local');
  const court = page.getByRole('button', { name: 'Choose shot location on half-court', exact: true });
  await court.tap({ position: { x: 100, y: 100 } });
  const dock = page.getByRole('group', { name: 'Quick shot result', exact: true });
  await expect(dock).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await expectScreenFit(page);
  await expect(page.locator('.shot-marker.pending')).toHaveCount(1);
  await dock.getByRole('button', { name: /^Made/ }).tap();
  expect((await read()).shots).toHaveLength(1);
  await expect(dock).not.toBeVisible();
  await page.reload();
  expect((await read()).shots).toHaveLength(1);
  await expect(page.locator('.shot-marker.made')).toHaveCount(1);
});
