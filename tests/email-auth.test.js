import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createEmailAuth } from '../server/email-auth.js';
import { serverConfig } from '../server/config.js';
import { createAppServer } from '../server/http.js';

const env = { DB_PASSWORD: 'database-test', COURTSIDE_ADMIN_PASSWORD: 'admin-test-password-123', APP_ORIGIN: 'http://localhost', NODE_ENV: 'test', RESEND_API_KEY: 're_test_secret', RESEND_FROM_EMAIL: 'Courtside <courtside@frowear.com>', COURTSIDE_HOST_EMAILS: 'courtside@frowear.com' };
function fixture(options = {}) {
  let clock = 1000; const sent = [], config = serverConfig(env);
  const fetcher = async (url, request) => { sent.push({ url, ...request, body: JSON.parse(request.body) }); return { ok: !options.fail }; };
  const now = () => clock, auth = createEmailAuth(config, { now, fetcher });
  return { auth, config, now, fetcher, sent, advance(ms) { clock += ms; }, code() { return sent.at(-1).body.text.match(/code is: (\d{6})/)[1]; } };
}

test('email configuration is optional, validated together, and normalizes approved hosts', () => {
  assert.equal(serverConfig({ ...env, RESEND_API_KEY: '', RESEND_FROM_EMAIL: '', COURTSIDE_HOST_EMAILS: '' }).emailAuth, null);
  for (const setting of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'COURTSIDE_HOST_EMAILS']) assert.throws(() => serverConfig({ ...env, [setting]: '' }), /requires/);
  assert.throws(() => serverConfig({ ...env, COURTSIDE_HOST_EMAILS: '*' }), /Invalid/);
  assert.throws(() => serverConfig({ ...env, RESEND_FROM_EMAIL: 'bad\r\nheader@example.com' }), /Invalid/);
  assert.deepEqual(serverConfig({ ...env, COURTSIDE_HOST_EMAILS: ' Courtside@Frowear.com, courtside@frowear.com' }).emailAuth.hosts, ['courtside@frowear.com']);
});

test('Resend request stays server-side and codes are single-use, bound to requested role', async () => {
  const f = fixture(), result = await f.auth.request({ email: ' Courtside@Frowear.com ', role: 'viewer' }, 'ip');
  const sent = f.sent[0]; assert.equal(sent.url, 'https://api.resend.com/emails'); assert.equal(sent.headers.Authorization, 'Bearer re_test_secret');
  assert.deepEqual(sent.body.to, ['courtside@frowear.com']); assert.match(sent.headers['Idempotency-Key'], /^courtside-login\//);
  assert.doesNotMatch(JSON.stringify(result), /re_test_secret|courtside@frowear.com/);
  assert.equal(f.auth.verify({ challengeId: result.challengeId, code: f.code(), role: 'operator' }, 'ip').role, 'viewer');
  assert.throws(() => f.auth.verify({ challengeId: result.challengeId, code: f.code() }, 'ip'), /Invalid or expired/);
});

test('unknown hosts get no email or usable challenge; requests are throttled', async () => {
  const f = fixture(), unknown = await f.auth.request({ email: 'stranger@example.com' }, 'ip');
  assert.equal(f.sent.length, 0); assert.ok(unknown.challengeId);
  assert.throws(() => f.auth.verify({ challengeId: unknown.challengeId, code: '123456' }, 'ip'), /Invalid or expired/);
  await assert.rejects(f.auth.request({ email: 'stranger@example.com' }, 'other-ip'), /Too many/);
  await assert.rejects(f.auth.request({ email: 'invalid' }, 'ip'), /valid email/);
  for (let i = 0; i < 8; i++) await f.auth.request({ email: `stranger${i}@example.com` }, 'ip');
  await assert.rejects(f.auth.request({ email: 'last@example.com' }, 'ip'), /Too many/);
});

test('codes expire, lock after five wrong guesses, and verification is throttled', async () => {
  const f = fixture(), first = await f.auth.request({ email: 'courtside@frowear.com' }, 'ip'), code = f.code();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.throws(() => f.auth.verify({ challengeId: first.challengeId, code: wrong }, 'ip'), /Invalid or expired/);
  assert.throws(() => f.auth.verify({ challengeId: first.challengeId, code }, 'ip'), /Invalid or expired/);
  f.advance(60000); const second = await f.auth.request({ email: 'courtside@frowear.com' }, 'ip'); f.advance(600000);
  assert.throws(() => f.auth.verify({ challengeId: second.challengeId, code: f.code() }, 'ip'), /Invalid or expired/);
  for (let i = 0; i < 29; i++) assert.throws(() => f.auth.verify({}, 'ip'), /Invalid or expired/);
  assert.throws(() => f.auth.verify({}, 'ip'), /Too many/);
});

test('delivery failures expose no provider details and leave no usable code', async () => {
  const f = fixture({ fail: true });
  await assert.rejects(f.auth.request({ email: 'courtside@frowear.com' }, 'ip'), /Could not send/);
  const id = f.sent[0].headers['Idempotency-Key'].split('/')[1];
  assert.throws(() => f.auth.verify({ challengeId: id, code: f.code() }, 'ip'), /Invalid or expired/);
});

test('email HTTP endpoints enforce origin, issue sessions, prevent viewer writes, and hide secrets', async t => {
  const f = fixture(), server = createAppServer({ config: f.config, database: { async read() { return { revision: 0, game: null, tournament: null }; } }, fetcher: f.fetcher, now: f.now });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, origin = f.config.origin) => fetch(base + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const config = await (await fetch(base + '/api/config')).json(); assert.equal(config.emailLogin, true); assert.doesNotMatch(JSON.stringify(config), /re_test_secret|courtside@frowear.com/);
  assert.equal((await post('/api/auth/email/request', {}, 'http://foreign.example')).status, 403);
  for (const role of ['viewer', 'operator']) {
    f.advance(60000); const result = await (await post('/api/auth/email/request', { email: 'courtside@frowear.com', role })).json();
    const verified = await post('/api/auth/email/verify', { challengeId: result.challengeId, code: f.code() }); assert.equal(verified.status, 200);
    const cookie = verified.headers.get('set-cookie'); assert.match(cookie, /HttpOnly; SameSite=Strict/);
    assert.equal((await (await fetch(base + '/api/config', { headers: { Cookie: cookie } })).json()).role, role);
    assert.equal((await fetch(base + '/api/state', { headers: { Cookie: cookie } })).status, 200);
    if (role === 'viewer') assert.equal((await fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: cookie, Origin: f.config.origin } })).status, 403);
    assert.equal((await post('/api/auth/email/verify', { challengeId: result.challengeId, code: f.code() })).status, 401);
  }
});
