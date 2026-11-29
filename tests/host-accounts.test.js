import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createHostAccounts, hashPassword, passwordMatches } from '../server/host-accounts.js';
import { createAppServer } from '../server/http.js';
import { ApiError } from '../server/state.js';

export function memoryAccounts() {
  const users = new Map(), challenges = new Map(), sessions = new Map(), limits = new Map();
  return {
    users, challenges,
    async reserve(key, maximum, duration, now) {
      let b = limits.get(key); if (!b || b.until <= now) { b = { count: 0, until: now + duration }; limits.set(key, b); }
      if (++b.count > maximum) throw new ApiError(429, 'Too many attempts. Try again later.');
    },
    async account(email) { return users.get(email) || null; },
    async putChallenge(c) { for (const [id, value] of challenges) if (value.email === c.email) challenges.delete(id); challenges.set(c.id, { ...c, attempts: 0 }); },
    async deleteChallenge(id) { challenges.delete(id); },
    async challenge(id) { return challenges.get(id) || null; },
    async complete(id, hash, passwordHash, now) {
      const c = challenges.get(id); if (!c) return null;
      if (c.expires <= now || ++c.attempts > 5) { challenges.delete(id); return null; }
      if (c.hash !== hash) { if (c.attempts >= 5) challenges.delete(id); return null; }
      const old = users.get(c.email); challenges.delete(id);
      if ((c.purpose === 'setup' && old) || (c.purpose === 'reset' && old?.version !== c.version)) return null;
      const account = { email: c.email, passwordHash, version: randomUUID() }; users.set(c.email, account); return account;
    },
    async createSession(a, expires) { const id = randomUUID(); sessions.set(id, { email: a.email, version: a.version, expires }); return id; },
    async session(id, email, now) { const s = sessions.get(id); return !!s && s.email === email && s.expires > now && users.get(email)?.version === s.version; },
    async revoke(id) { sessions.delete(id); },
  };
}
const PASSWORD = 'a long host passphrase';
const config = { origin: 'http://localhost', production: false, adminPassword: 'test-admin-passphrase-123', emailAuth: { hosts: ['host@example.com', 'other@example.com'], apiKey: 'fake-key', from: 'sender@example.com' } };
function fixture() {
  let clock = 1000; const store = memoryAccounts(), sent = [];
  const now = () => clock, fetcher = async (url, request) => { sent.push(JSON.parse(request.body)); return { ok: true }; };
  const service = () => createHostAccounts(config, store, { now, fetcher });
  return { store, sent, now, fetcher, service, advance(ms) { clock += ms; }, code() { return sent.at(-1).text.match(/code is: (\d{6})/)[1]; } };
}
async function setup(f, email = 'host@example.com') {
  const auth = f.service(), result = await auth.request({ email, purpose: 'setup' }, 'proxy');
  await auth.complete({ challengeId: result.challengeId, code: f.code(), password: PASSWORD }, 'proxy');
  return auth;
}

test('account passwords use unique salted scrypt hashes and accept long passphrases', async () => {
  const first = await hashPassword(PASSWORD), second = await hashPassword(PASSWORD);
  assert.notEqual(first, second); assert.doesNotMatch(first, /host passphrase/);
  assert.equal(await passwordMatches(PASSWORD, first), true); assert.equal(await passwordMatches('wrong password', first), false);
  await assert.rejects(hashPassword('short'), /15–128/); await assert.rejects(hashPassword('a'.repeat(129)), /15–128/);
});

test('setup verifies an approved email once, survives handler recreation, and never stores the plain password', async () => {
  const f = fixture(), first = await f.service().request({ email: ' HOST@example.com ', purpose: 'setup' }, 'proxy');
  assert.equal(f.store.users.size, 0); assert.deepEqual(f.sent[0].to, ['host@example.com']);
  const result = await f.service().complete({ challengeId: first.challengeId, code: f.code(), password: PASSWORD }, 'proxy');
  assert.match(result.message, /Sign in/); assert.ok(f.store.users.has('host@example.com'));
  assert.doesNotMatch(JSON.stringify([...f.store.users.values()]), /a long host passphrase/);
  await assert.rejects(f.service().complete({ challengeId: first.challengeId, code: f.code(), password: PASSWORD }, 'proxy'), /Invalid or expired/);
  const login = await f.service().login({ email: 'host@example.com', password: PASSWORD, role: 'viewer' }, 'proxy');
  assert.equal(login.role, 'viewer'); assert.equal(await f.service().session(login), true);
  await f.service().revoke(login); assert.equal(await f.service().session(login), false);
});

test('any email can verify and sign in as a viewer; setup cannot replace an existing password', async () => {
  const f = fixture(), auth = await setup(f, 'fan@example.com'); f.advance(60000);
  const viewer = await auth.login({ email: 'fan@example.com', password: PASSWORD, role: 'operator' }, 'proxy');
  assert.equal(viewer.role, 'viewer'); assert.equal(await auth.session(viewer), true);
  await assert.rejects(auth.login({ email: 'unregistered@example.com', password: PASSWORD }, 'proxy'), /Incorrect email or password/);
  const duplicate = await auth.request({ email: 'fan@example.com', purpose: 'setup' }, 'proxy'); assert.equal(f.sent.length, 1);
  await assert.rejects(auth.complete({ challengeId: duplicate.challengeId, code: f.code(), password: 'a different passphrase' }, 'proxy'), /Invalid or expired/);
  assert.equal((await auth.login({ email: 'fan@example.com', password: PASSWORD }, 'proxy')).role, 'viewer');
});

test('password reset invalidates old sessions and passwords and requires fresh login', async () => {
  const f = fixture(), auth = await setup(f), session = await auth.login({ email: 'host@example.com', password: PASSWORD }, 'proxy');
  f.advance(60000); const reset = await auth.request({ email: 'host@example.com', purpose: 'reset' }, 'proxy');
  await auth.complete({ challengeId: reset.challengeId, code: f.code(), password: 'my replacement passphrase' }, 'proxy');
  assert.equal(await auth.session(session), false);
  await assert.rejects(auth.login({ email: 'host@example.com', password: PASSWORD }, 'proxy'), /Incorrect email or password/);
  assert.ok((await auth.login({ email: 'host@example.com', password: 'my replacement passphrase' }, 'proxy')).sid);
});

test('codes expire, stop after five guesses, and delivery failure leaves no challenge', async () => {
  const f = fixture(), auth = f.service(), c = await auth.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy');
  const correct = f.code(), wrong = correct === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(auth.complete({ challengeId: c.challengeId, code: wrong, password: PASSWORD }, 'proxy'), /Invalid or expired/);
  await assert.rejects(auth.complete({ challengeId: c.challengeId, code: correct, password: PASSWORD }, 'proxy'), /Invalid or expired/);
  f.advance(60000); const next = await auth.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy'); f.advance(600000);
  await assert.rejects(auth.complete({ challengeId: next.challengeId, code: f.code(), password: PASSWORD }, 'proxy'), /Invalid or expired/);
  f.advance(60000);
  const failing = createHostAccounts(config, f.store, { now: f.now, fetcher: async () => { throw new Error('private provider details'); } });
  await assert.rejects(failing.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy'), /Could not send/);
  assert.equal(f.store.challenges.size, 0);
});

test('unknown email requests behind the same proxy do not lock out an approved host', async () => {
  const f = fixture(), auth = f.service();
  for (let i = 0; i < 10; i++) await auth.request({ email: `stranger${i}@example.com`, purpose: 'setup' }, 'proxy');
  await auth.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy'); assert.equal(f.sent.length, 11); assert.deepEqual(f.sent.at(-1).to, ['host@example.com']);
});

test('parallel password attempts consume the account limit atomically', async () => {
  const f = fixture(), auth = await setup(f);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => auth.login({ email: 'host@example.com', password: 'wrong' }, 'proxy')));
  assert.equal(results.filter(r => r.reason?.status === 429).length >= 10, true);
  await assert.rejects(auth.login({ email: 'host@example.com', password: PASSWORD }, 'proxy'), error => error.status === 429);
  f.advance(15 * 60000); assert.ok((await auth.login({ email: 'host@example.com', password: PASSWORD }, 'proxy')).sid);
});

test('HTTP host accounts issue revocable cookies, reject foreign origins and keep displays read-only', async t => {
  const f = fixture(); await setup(f);
  const server = createAppServer({ config, database: { hostAccounts: f.store, async read() { return { revision: 0, game: null, tournament: null }; } }, now: f.now, fetcher: f.fetcher });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, origin = config.origin) => fetch(base + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await (await fetch(base + '/api/config')).json()).accountLogin, true);
  assert.equal((await post('/api/accounts/login', {}, 'http://foreign.example')).status, 403);
  assert.equal((await post('/api/auth/email/request', { email: 'host@example.com' })).status, 404);
  const login = await post('/api/accounts/login', { email: 'host@example.com', password: PASSWORD, role: 'viewer' });
  assert.equal(login.status, 200); const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base + '/api/state', { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: cookie, Origin: config.origin } })).status, 403);
  assert.equal((await fetch(base + '/api/session', { method: 'DELETE', headers: { Cookie: cookie, Origin: config.origin } })).status, 200);
  assert.equal((await fetch(base + '/api/state', { headers: { Cookie: cookie } })).status, 401);
  const operator = await post('/api/accounts/login', { email: 'host@example.com', password: PASSWORD });
  assert.equal((await operator.json()).role, 'operator');
});

test('public signup requires verification and does not grant write access or allow role escalation', async t => {
  const f = fixture(), settings = structuredClone(config); let writes = 0;
  const server = createAppServer({ config: settings, database: { hostAccounts: f.store, async read() { return { revision: 0, game: null, tournament: null }; }, async write() { writes++; return { revision: writes, game: null, tournament: null }; } }, now: f.now, fetcher: f.fetcher });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { Origin: settings.origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const started = await post('/api/accounts/request', { email: 'fan@example.com', purpose: 'setup', role: 'operator' });
  assert.equal(started.status, 200); const { challengeId } = await started.json();
  assert.equal((await post('/api/accounts/login', { email: 'fan@example.com', password: PASSWORD })).status, 401);
  assert.equal((await post('/api/accounts/complete', { challengeId, code: f.code(), password: PASSWORD, role: 'operator' })).status, 200);
  const login = await post('/api/accounts/login', { email: 'fan@example.com', password: PASSWORD, role: 'operator' });
  assert.equal((await login.json()).role, 'viewer'); const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base + '/api/state', { headers: { Cookie: cookie } })).status, 200);
  const write = cookie => fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: cookie, Origin: settings.origin, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal((await write(cookie)).status, 403); assert.equal(writes, 0);
  await setup(f);
  const host = await post('/api/accounts/login', { email: 'host@example.com', password: PASSWORD, role: 'operator' });
  assert.equal((await host.json()).role, 'operator'); const hostCookie = host.headers.get('set-cookie').split(';')[0];
  assert.equal((await write(hostCookie)).status, 200); assert.equal(writes, 1);
  settings.emailAuth.hosts = [];
  assert.equal((await write(hostCookie)).status, 403); assert.equal(writes, 1);
  assert.equal((await (await fetch(base + '/api/config', { headers: { Cookie: hostCookie } })).json()).role, 'viewer');
});

test('a public user can reset their password without gaining host privileges', async () => {
  const f = fixture(), auth = await setup(f, 'fan@example.com');
  const before = await auth.login({ email: 'fan@example.com', password: PASSWORD }, 'proxy');
  f.advance(60000);
  const reset = await auth.request({ email: 'fan@example.com', purpose: 'reset' }, 'proxy');
  await auth.complete({ challengeId: reset.challengeId, code: f.code(), password: 'a new public user passphrase', role: 'operator' }, 'proxy');
  assert.equal(await auth.session(before), false);
  const after = await auth.login({ email: 'fan@example.com', password: 'a new public user passphrase', role: 'operator' }, 'proxy');
  assert.equal(after.role, 'viewer'); assert.equal(await auth.session(after), true);
});
