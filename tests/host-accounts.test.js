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
    async register(email, passwordHash) {
      if (users.has(email)) return false;
      users.set(email, { email, passwordHash, version: randomUUID(), verified: false }); return true;
    },
    async putChallenge(c) { for (const [id, value] of challenges) if (value.email === c.email) challenges.delete(id); challenges.set(c.id, { ...c, attempts: 0 }); },
    async deleteChallenge(id) { challenges.delete(id); },
    async challenge(id) { return challenges.get(id) || null; },
    async complete(id, hash, passwordHash, now) {
      const c = challenges.get(id); if (!c) return null;
      if (c.expires <= now || ++c.attempts > 5) { challenges.delete(id); return null; }
      if (c.hash !== hash) { if (c.attempts >= 5) challenges.delete(id); return null; }
      const old = users.get(c.email); challenges.delete(id);
      if ((c.purpose === 'setup' && old) || (c.purpose === 'reset' && old?.version !== c.version)) return null;
      if (c.purpose === 'verify') {
        if (!old || old.verified !== false || old.version !== c.version) return null;
        old.verified = true; return old;
      }
      const account = { email: c.email, passwordHash, version: randomUUID(), verified: true }; users.set(c.email, account); return account;
    },
    async createSession(a, expires) { if (users.get(a.email)?.verified === false) throw new ApiError(401, 'Verify email first.'); const id = randomUUID(); sessions.set(id, { email: a.email, version: a.version, expires }); return id; },
    async session(id, email, now) { const s = sessions.get(id); return !!s && s.email === email && s.expires > now && users.get(email)?.version === s.version && users.get(email)?.verified !== false; },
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
  await assert.rejects(hashPassword('short'), /8–128/); await assert.rejects(hashPassword('a'.repeat(129)), /8–128/);
});

test('eight-character passwords need no special characters and seven characters are rejected', async () => {
  const password = 'abcdefgh', hash = await hashPassword(password);
  assert.equal(await passwordMatches(password, hash), true);
  await assert.rejects(hashPassword('abcdefg'), /8–128/);
});

test('setup and reset codes last thirty minutes across service recreation and work once', async () => {
  const f = fixture();
  for (const purpose of ['setup', 'reset']) {
    const auth = f.service(), challenge = await auth.request({ email: 'host@example.com', purpose }, 'proxy');
    assert.match(f.sent.at(-1).text, /expires in 30 minutes/);
    assert.match(challenge.message, /30 minutes/);
    f.advance(30 * 60000 - 1);
    const input = { challengeId: challenge.challengeId, code: f.code(), password: 'abcdefgh' };
    await f.service().complete(input, 'proxy');
    assert.ok((await f.service().login({ email: 'host@example.com', password: input.password }, 'proxy')).sid);
    await assert.rejects(f.service().complete(input, 'proxy'), /Invalid or expired/);
    f.advance(60000);
  }
});

test('setup and reset codes expire at exactly thirty minutes', async () => {
  for (const purpose of ['setup', 'reset']) {
    const f = fixture();
    if (purpose === 'reset') { await setup(f); f.advance(60000); }
    const challenge = await f.service().request({ email: 'host@example.com', purpose }, 'proxy');
    f.advance(30 * 60000);
    await assert.rejects(f.service().complete({ challengeId: challenge.challengeId, code: f.code(), password: 'abcdefgh' }, 'proxy'), /Invalid or expired/);
  }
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
  f.advance(60000); const next = await auth.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy'); f.advance(30 * 60000);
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

test('registration saves a pending account without email delivery and supports verification after returning later', async () => {
  const f = fixture(), password = 'abcdefgh';
  const offlineMail = createHostAccounts(config, f.store, { now: f.now, fetcher: async () => { throw new Error('Email offline'); } });
  const result = await offlineMail.register({ email: ' HOST@example.com ', password, role: 'operator', verified: true }, 'proxy');
  assert.equal(result.registered, true); assert.equal(result.verificationRequired, true);
  assert.equal(f.store.users.get('host@example.com').verified, false); assert.equal(f.sent.length, 0);
  assert.notEqual(f.store.users.get('host@example.com').passwordHash, password);
  const pending = await f.service().login({ email: 'host@example.com', password }, 'proxy');
  assert.equal(pending.verificationRequired, true); assert.equal(pending.sid, undefined); assert.equal(pending.role, undefined);
  await assert.rejects(f.service().login({ email: 'host@example.com', password: 'wrong' }, 'proxy'), /Incorrect/);
  const saved = structuredClone(f.store.users.get('host@example.com'));
  await assert.rejects(f.service().register({ email: 'host@example.com', password: 'replacement' }, 'proxy'), /already exists/);
  assert.deepEqual(f.store.users.get('host@example.com'), saved);
  const challenge = await f.service().request({ email: 'host@example.com', purpose: 'verify', password }, 'proxy');
  f.advance(29 * 60000);
  await f.service().complete({ challengeId: challenge.challengeId, code: f.code(), password: 'ignored replacement' }, 'proxy');
  assert.equal(f.store.users.get('host@example.com').passwordHash, saved.passwordHash);
  const session = await f.service().login({ email: 'host@example.com', password }, 'proxy');
  assert.equal(session.role, 'operator'); assert.equal(await f.service().session(session), true);
  await assert.rejects(f.service().complete({ challengeId: challenge.challengeId, code: f.code() }, 'proxy'), /Invalid or expired/);
});

test('pending verification requires the chosen password to send email and codes expire and lock after five guesses', async () => {
  for (const failure of ['expiry', 'guesses']) {
    const f = fixture(), auth = f.service();
    await auth.register({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy');
    await auth.request({ email: 'fan@example.com', purpose: 'verify', password: 'wrong' }, 'proxy');
    assert.equal(f.sent.length, 0);
    f.advance(60000);
    const challenge = await auth.request({ email: 'fan@example.com', purpose: 'verify', password: 'abcdefgh' }, 'proxy');
    const correct = f.code();
    if (failure === 'expiry') f.advance(30 * 60000);
    else {
      const wrong = correct === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) await assert.rejects(auth.complete({ challengeId: challenge.challengeId, code: wrong }, 'proxy'), /Invalid or expired/);
    }
    await assert.rejects(auth.complete({ challengeId: challenge.challengeId, code: correct }, 'proxy'), /Invalid or expired/);
    assert.equal((await auth.login({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy')).verificationRequired, true);
  }
});

test('resetting a pending account verifies email and keeps public accounts read-only', async () => {
  const f = fixture(), auth = f.service();
  await auth.register({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy');
  const challenge = await auth.request({ email: 'fan@example.com', purpose: 'reset' }, 'proxy');
  await auth.complete({ challengeId: challenge.challengeId, code: f.code(), password: 'newpassword' }, 'proxy');
  assert.equal((await auth.login({ email: 'fan@example.com', password: 'newpassword', role: 'operator' }, 'proxy')).role, 'viewer');
  await assert.rejects(auth.login({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy'), /Incorrect/);
});

test('HTTP registration and pending login issue no session or shared access before verification', async t => {
  const f = fixture();
  const server = createAppServer({ config, database: { hostAccounts: f.store }, now: f.now, fetcher: f.fetcher });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, origin = config.origin) => fetch(base + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const input = { email: 'host@example.com', password: 'abcdefgh', verified: true, role: 'operator' };
  assert.equal((await post('/api/accounts/register', input, 'http://foreign.example')).status, 403);
  const register = await post('/api/accounts/register', input);
  assert.equal(register.status, 201); assert.equal(register.headers.get('set-cookie'), null);
  assert.equal((await register.json()).registered, true);
  const pending = await post('/api/accounts/login', input);
  assert.equal(pending.status, 200); assert.equal(pending.headers.get('set-cookie'), null);
  assert.equal((await pending.json()).verificationRequired, true);
  assert.equal((await fetch(base + '/api/state')).status, 401);
  assert.equal((await post('/api/accounts/register', input)).status, 409);
  const challenge = await (await post('/api/accounts/request', { ...input, purpose: 'verify' })).json();
  assert.equal((await post('/api/accounts/complete', { challengeId: challenge.challengeId, code: f.code() })).status, 200);
  const login = await post('/api/accounts/login', input);
  assert.equal((await login.json()).role, 'operator'); assert.ok(login.headers.get('set-cookie'));
});
