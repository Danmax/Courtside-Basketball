import test from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import { createDatabase } from '../server/database.js';
import { createHostAccounts } from '../server/host-accounts.js';

const socketPath = process.env.COURTSIDE_TEST_SOCKET;
test('MySQL host accounts persist across handlers, enforce atomic limits, and invalidate reset sessions', { skip: !socketPath }, async () => {
  assert.match(socketPath, /^\/private\/tmp\/courtside-mysql-[^/]+\/mysql\.sock$/);
  const admin = await mysql.createConnection({ socketPath, user: 'root' }), name = `courtside_auth_test_${process.pid}`;
  await admin.execute(`CREATE DATABASE ${name}`);
  const options = { socketPath, user: 'root', database: name, connectionLimit: 4, supportBigNumbers: true, bigNumberStrings: true };
  const first = createDatabase(options), second = createDatabase(options);
  const config = { origin: 'http://localhost', adminPassword: 'test-admin-password-123', emailAuth: { hosts: ['host@example.com'], apiKey: 'fake', from: 'sender@example.com' } };
  let clock = 1000, mail;
  const settings = { now: () => clock, fetcher: async (url, input) => { mail = JSON.parse(input.body); return { ok: true }; } };
  const code = () => mail.text.match(/code is: (\d{6})/)[1];
  try {
    await first.initialize(); const a = createHostAccounts(config, first.hostAccounts, settings), b = createHostAccounts(config, second.hostAccounts, settings);
    const setup = await a.request({ email: 'host@example.com', purpose: 'setup' }, 'proxy');
    const results = await Promise.allSettled([a, b].map(auth => auth.complete({ challengeId: setup.challengeId, code: code(), password: 'my first host passphrase' }, 'proxy')));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const session = await b.login({ email: 'host@example.com', password: 'my first host passphrase' }, 'proxy');
    assert.equal(await a.session(session), true);
    await first.initialize(); assert.equal(await a.session(session), true); // Additive, repeatable startup.
    const burst = await Promise.allSettled(Array.from({ length: 12 }, () => second.hostAccounts.reserve('a'.repeat(64), 3, 60000, clock)));
    assert.equal(burst.filter(r => r.status === 'fulfilled').length, 3);
    assert.equal(burst.filter(r => r.reason?.status === 429).length, 9);
    clock += 60000;
    const reset = await b.request({ email: 'host@example.com', purpose: 'reset' }, 'proxy');
    await a.complete({ challengeId: reset.challengeId, code: code(), password: 'my changed host passphrase' }, 'proxy');
    assert.equal(await a.session(session), false);
    await assert.rejects(a.login({ email: 'host@example.com', password: 'my first host passphrase' }, 'proxy'), /Incorrect email or password/);
    const next = await b.login({ email: 'host@example.com', password: 'my changed host passphrase' }, 'proxy');
    await a.revoke(next); assert.equal(await b.session(next), false);
    const registration = await a.register({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy');
    assert.equal(registration.registered, true);
    await second.initialize(); // Pending registrations survive additive initialization.
    const pending = await b.login({ email: 'fan@example.com', password: 'abcdefgh' }, 'proxy');
    assert.equal(pending.verificationRequired, true); assert.equal(pending.sid, undefined);
    const before = await second.hostAccounts.account('fan@example.com');
    await assert.rejects(second.hostAccounts.createSession(before, clock + 10000, clock), /account changed/i);
    const duplicates = await Promise.allSettled([a, b].map(auth => auth.register({ email: 'fan@example.com', password: 'replacement' }, 'proxy')));
    assert.equal(duplicates.filter(r => r.status === 'rejected' && r.reason.status === 409).length, 2);
    const verification = await b.request({ email: 'fan@example.com', password: 'abcdefgh', purpose: 'verify' }, 'proxy');
    const verificationCode = code(); clock += 29 * 60000;
    const verified = await Promise.allSettled([a, b].map(auth => auth.complete({ challengeId: verification.challengeId, code: verificationCode }, 'proxy')));
    assert.equal(verified.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal((await second.hostAccounts.account('fan@example.com')).passwordHash, before.passwordHash);
    const fan = await b.login({ email: 'fan@example.com', password: 'abcdefgh', role: 'operator' }, 'proxy');
    assert.equal(fan.role, 'viewer'); assert.equal(await a.session(fan), true);
    await a.register({ email: 'reset@example.com', password: 'abcdefgh' }, 'proxy');
    const pendingReset = await b.request({ email: 'reset@example.com', purpose: 'reset' }, 'proxy');
    await a.complete({ challengeId: pendingReset.challengeId, code: code(), password: 'newpassword' }, 'proxy');
    assert.equal((await b.login({ email: 'reset@example.com', password: 'newpassword' }, 'proxy')).role, 'viewer');
    assert.equal((await first.read()).revision, 0); assert.equal((await first.read()).game, null);
    const nextSetup = await b.request({ email: 'unknown@example.com', purpose: 'setup' }, 'proxy'); assert.ok(nextSetup.challengeId);
  } finally { await first.close(); await second.close(); await admin.execute(`DROP DATABASE ${name}`); await admin.end(); }
});
