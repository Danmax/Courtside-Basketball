import { test, expect } from '@playwright/test';
import { initial } from '../src/engine.js';

async function accounts(context) {
  const calls = [], fixture = { authenticated: false, role: 'operator', pending: false }, game = initial(); game.gameId = 'host-login-game';
  await context.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const reply = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ ...data, serverTime: Date.now() }) });
    if (path === '/api/config') return reply(200, { storage: 'mysql', authenticated: fixture.authenticated, role: fixture.role, emailLogin: true, accountLogin: true });
    if (path === '/api/state') return reply(200, { state: { revision: 0, game, tournament: null } });
    if (path === '/api/session' && req.method() === 'DELETE') { fixture.authenticated = false; return reply(200, { authenticated: false }); }
    const input = req.postDataJSON(); calls.push({ path, input });
    if (path === '/api/accounts/register') { fixture.pending = true; return reply(201, { registered: true, verificationRequired: true, message: 'Account created. Verify now or later.' }); }
    if (path === '/api/accounts/request') return reply(200, { challengeId: 'account-challenge', message: 'Check your inbox for a verification code.' });
    if (path === '/api/accounts/complete') {
      if (input.code !== '123456') return reply(401, { error: 'Invalid or expired code.' });
      fixture.pending = false;
      return reply(200, { message: input.password ? 'Password saved. Sign in with your email and new password.' : 'Email verified. Sign in with your email and password.' });
    }
    if (path === '/api/accounts/login') {
      if (input.password !== 'my host account passphrase') return reply(401, { error: 'Incorrect email or password.' });
      if (fixture.pending) return reply(200, { verificationRequired: true, message: 'Verify your email before signing in.' });
      fixture.authenticated = true; fixture.role = input.email === 'courtside@frowear.com' ? input.role : 'viewer'; return reply(200, { authenticated: true, role: fixture.role });
    }
    if (path === '/api/session' && req.method() === 'POST') { fixture.authenticated = true; return reply(200, { authenticated: true, role: 'operator' }); }
    return reply(404, { error: 'Not found' });
  });
  return calls;
}

test('approved host can verify email, create a password and sign in without browser-stored credentials', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/');
  await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
  await page.getByRole('button', { name: 'Sign up', exact: true }).click();
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Account created');
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Email verified');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#AValue')).toHaveText('0');
  expect(calls.map(c => c.path)).toEqual(['/api/accounts/register', '/api/accounts/request', '/api/accounts/complete', '/api/accounts/login']);
  expect(calls[1].input.purpose).toBe('verify'); expect(calls[3].input.email).toBe('courtside@frowear.com');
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

test('landing signup admits a public email and routes the verified viewer to player stats', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/?view=home');
  await page.getByRole('link', { name: 'Create an account', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible();
  await expect(page.locator('#app')).toContainText('verify your email later');
  await page.getByLabel('Email address', { exact: true }).fill('fan@example.com');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Account created');
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Email verified');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/view=players/);
  await expect(page.getByRole('heading', { name: 'Player stats', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  expect(calls.find(c => c.path === '/api/accounts/request').input.email).toBe('fan@example.com');
  expect(calls.at(-1).path).toBe('/api/accounts/login');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('passphrase'); expect(stored).not.toContain('123456');
  await expect(page.locator('.database-status')).toContainText('View-only access');
  await expect(page.locator('.primary-nav').getByRole('link', { name: 'Tournament', exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email address', { exact: true })).toBeVisible();
});

test('signup reports missing backend configuration instead of opening a local editor', async ({ page, context }) => {
  await context.route('**/api/config', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto('/?view=organizer&storage=shared&auth=signup');
  await expect(page.getByRole('heading', { name: 'Shared data unavailable', exact: true })).toBeVisible();
  await expect(page.locator('#app')).toContainText('Account sign-up requires the Courtside server');
  await expect(page.getByRole('button', { name: 'Add team', exact: true })).toHaveCount(0);
});

test('signup explains how to get host access without suggesting automatic approval', async ({ page, context }) => {
  await accounts(context); await page.goto('/?auth=signup');
  await page.getByText('How do I become a host?', { exact: true }).click();
  await expect(page.locator('#app details[open]')).toContainText('ask the tournament administrator to approve that email');
  await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible();
});

for (const mode of ['setup', 'reset']) {
  test(`${mode} accepts eight-character passwords and keeps confirmation directly after password`, async ({ page, context }) => {
    const calls = await accounts(context); await page.goto('/');
    await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
    await page.getByRole('button', { name: mode === 'setup' ? 'Sign up' : 'Forgot password?', exact: true }).click();
    if (mode === 'reset') {
      await page.getByRole('button', { name: 'Send password reset code', exact: true }).click();
      await page.getByLabel('Verification code', { exact: true }).fill('123456');
      await expect(page.locator('#app')).toContainText('30 minutes');
    } else await expect(page.getByLabel('Verification code', { exact: true })).toBeHidden();
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toHaveAttribute('minlength', '8');
    await password.fill('abcdefg');
    await password.press('Tab');
    await expect(page.getByLabel('Confirm password', { exact: true })).toBeFocused();
    await page.getByLabel('Confirm password', { exact: true }).fill('abcdefg');
    const submit = page.getByRole('button', { name: mode === 'setup' ? 'Create account' : 'Verify email and save password', exact: true });
    const before = calls.length; await submit.click(); expect(calls).toHaveLength(before);
    await password.fill('abcdefgh');
    await page.getByLabel('Confirm password', { exact: true }).fill('abcdefgh');
    await submit.click();
    await expect(page.getByRole('status').first()).toContainText(mode === 'setup' ? 'Account created' : 'Password saved');
    expect(calls.at(-1).input.password).toBe('abcdefgh');
  });
}

test('signup can defer verification, then resume after returning to sign in', async ({ page, context }) => {
  const calls = await accounts(context); await page.goto('/?auth=signup');
  await page.getByLabel('Email address', { exact: true }).fill('courtside@frowear.com');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('mismatched');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Passwords do not match'); expect(calls).toHaveLength(0);
  await page.getByLabel('Confirm password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Account created');
  expect(calls.map(c => c.path)).toEqual(['/api/accounts/register']);
  await page.getByRole('button', { name: 'Verify later', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('account is saved');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await page.getByLabel('Password', { exact: true }).fill('my host account passphrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Send verification code', exact: true })).toBeVisible();
  await expect(page.locator('#AValue')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Invalid or expired');
  await page.getByRole('button', { name: 'Request another code', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Check your inbox');
  expect(calls.filter(c => c.path === '/api/accounts/request')).toHaveLength(2);
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Email verified');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('passphrase'); expect(stored).not.toContain('123456');
});

test('email delivery failure leaves signup saved and verification can be deferred', async ({ page, context }) => {
  const calls = await accounts(context);
  await context.route('**/api/accounts/request', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Could not send the email.' }) }));
  await page.goto('/?auth=signup');
  await page.getByLabel('Email address', { exact: true }).fill('fan@example.com');
  await page.getByLabel('Password', { exact: true }).fill('abcdefgh');
  await page.getByLabel('Confirm password', { exact: true }).fill('abcdefgh');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Account created');
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await expect(page.getByRole('alert').first()).toContainText('Could not send');
  await page.getByRole('button', { name: 'Verify later', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('account is saved');
  expect(calls.map(c => c.path)).toEqual(['/api/accounts/register']);
});
