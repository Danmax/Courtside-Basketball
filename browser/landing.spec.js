import { test, expect } from '@playwright/test';

async function offlineApi(context) {
  let calls = 0;
  await context.route('**/api/**', route => { calls++; return route.abort(); });
  return () => calls;
}

test('public landing page explains the app without requesting the API or changing saved data', async ({ page, context }) => {
  const calls = await offlineApi(context);
  const appModules = [];
  page.on('request', request => {
    if (/\/src\/(app-storage|engine|host-login|shared-storage)\.js/.test(request.url())) appModules.push(request.url());
  });
  await context.addInitScript(() => { localStorage.setItem('landing-review', 'preserved'); sessionStorage.setItem('courtside_local_mode', 'yes'); });
  await page.goto('/?view=home');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every game.Under control.');
  await expect(page.getByRole('heading', { name: 'Everything the game needs.' })).toBeVisible();
  await expect(page.locator('.landing-feature-grid article')).toHaveCount(6);
  expect(calls()).toBe(0);
  expect(appModules).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('landing-review'))).toBe('preserved');
  expect(await page.evaluate(() => sessionStorage.getItem('courtside_local_mode'))).toBe('yes');
  await expect(page.getByRole('link', { name: 'Open game desk', exact: true })).toHaveAttribute('href', '/');
  for (const signIn of await page.getByRole('link', { name: 'Host sign in', exact: true }).all()) await expect(signIn).toHaveAttribute('href', '/?view=organizer&storage=shared');
  await expect(page.getByRole('link', { name: 'Try on this device', exact: true })).toHaveAttribute('href', '/?storage=local');
});

test('sample workspace supports mouse and keyboard tabs without editing real game data', async ({ page, context }) => {
  const calls = await offlineApi(context); await page.goto('/?view=home');
  const before = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  await page.getByRole('tab', { name: 'Shot chart', exact: true }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Sample shot locations');
  await expect(page.locator('.preview-court svg')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Standings', exact: true })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Sample standings');
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Game desk', exact: true })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('71');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).toBe(before); expect(calls()).toBe(0);
});

test('landing layout fits phones and desktop and keeps feature navigation functional', async ({ page, context }) => {
  await offlineApi(context);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 }); await page.goto('/?view=home');
    await expect(page.locator('.landing-preview')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const open = await page.getByRole('link', { name: 'Open game desk', exact: true }).boundingBox(); expect(open.width).toBeGreaterThan(100);
    await page.getByRole('link', { name: 'Explore the features', exact: true }).click();
    await expect(page).toHaveURL(/#features$/);
    await expect(page.getByRole('heading', { name: 'Everything the game needs.' })).toBeInViewport();
  }
  await page.goto('/?view=home'); await page.screenshot({ path: '/private/tmp/courtside-landing-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '/private/tmp/courtside-landing-phone.png', fullPage: true });
});

test('Courtside home link opens the landing while existing controller links stay usable', async ({ page }) => {
  await page.goto('/?storage=local'); await expect(page.locator('#AValue')).toHaveText('0');
  await page.getByRole('link', { name: 'Courtside home', exact: true }).click();
  await expect(page).toHaveURL(/view=home/); await expect(page.getByRole('heading', { level: 1 })).toContainText('Under control.');
  await page.getByRole('link', { name: 'Open game desk', exact: true }).click();
  await expect(page.locator('#AValue')).toHaveText('0');
});
