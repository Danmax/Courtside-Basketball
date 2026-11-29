import { test, expect } from '@playwright/test';
import { initial } from '../src/engine.js';

async function accounts(context) {
  const calls = [], fixture = { authenticated: false, role: 'operator' }, game = initial(); game.gameId = 'host-login-game';
  await context.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const reply = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
    if (path === '/api/config') return reply(200, { storage: 'mysql', authenticated: fixture.authenticated, role: fixture.role, emailLogin: true, accountLogin: true });
    if (path === '/api/state') return reply(200, { state: { revision: 0, game, tournament: null } });
    const input = req.postDataJSON(); calls.push({ path, input });
    if (path === '/api/accounts/request') return reply(200, { challengeId: 'account-challenge', message: 'Check your inbox for a verification code.' });
    if (path === '/api/accounts/complete') {
      if (input.code !== '123456') return reply(401, { error: 'Invalid or expired code.' });
      return reply(200, { message: 'Password saved. Sign in with your email and new password.' });
    }
    if (path === '/api/accounts/login') {
      if (input.password !== 'my host account passphrase') return reply(401, { error: 'Incorrect email or password.' });
      fixture.authenticated = true; fixture.role = input.role; return reply(200, { authenticated: true, role: input.role });
    }
    if (path === '/api/session' && req.method() === 'POST') { fixture.authenticated = true; return reply(200, { authenticated: true, role: 'operator' }); }
    return reply(404, { error: 'Not found' });
  });
  return calls;
}

test('approved host can verify email, create a password and sign in without browser-stored credentials', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/');
  await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
  await page.getByRole('button', { name: 'Create host account', exact: true }).click();
  await page.getByRole('button', { name: 'Send account verification code', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Check your inbox');
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Verify email and save password', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Password saved');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#AValue')).toHaveText('0');
  expect(calls.map(c => c.path)).toEqual(['/api/accounts/request', '/api/accounts/complete', '/api/accounts/login']);
  expect(calls[0].input.purpose).toBe('setup'); expect(calls[2].input.email).toBe('courtside@frowear.com');
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage).not.toContain('passphrase'); expect(storage).not.toContain('123456'); expect(storage).not.toContain('account-challenge');
});

test('password reset rejects mismatched passwords and incorrect codes before returning to login', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/');
  await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
  await page.getByRole('button', { name: 'Forgot password?', exact: true }).click();
  await page.getByRole('button', { name: 'Send password reset code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('000000');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('a different host passphrase');
  await page.getByRole('button', { name: 'Verify email and save password', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Passwords do not match'); expect(calls).toHaveLength(1);
  await page.getByLabel('Confirm password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Verification code', { exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Verify email and save password', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Invalid or expired');
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify email and save password', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(calls[0].input.purpose).toBe('reset');
});

test('email/password login handles errors, requests viewer access for displays and preserves recovery login', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/?view=scoreboard');
  await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
  await page.getByLabel('Password', { exact: true }).fill('wrong password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Incorrect email or password');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#AValue')).toHaveText('0'); expect(calls.at(-1).input.role).toBe('viewer');
  await expect(page.getByRole('button')).toHaveCount(0);
});
