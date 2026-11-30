import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createAppServer } from '../server/http.js';
import { changeState } from '../server/state.js';
import { initial, KEY } from '../src/engine.js';
import http from 'node:http';
import { createAppHandler } from '../server/http.js';
import { createAuth } from '../server/auth.js';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('a host-provided HTTP listener can use the app without creating a second server', async t => {
  const config = { origin: 'http://localhost', production: false, adminPassword: 'operator-test-password-123' };
  const original = http.createServer;
  let handler;
  try {
    http.createServer = () => { throw new Error('Hosting already owns the server'); };
    handler = createAppHandler({ database: {}, config });
  } finally { http.createServer = original; }
  const server = http.createServer((req, res) => { void handler(req, res); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(base + '/api/config');
  assert.equal(response.status, 200); assert.equal((await response.json()).authenticated, false);
  assert.equal((await fetch(base + '/api/state')).status, 401);
});

test('public pages and assets bypass account database checks while APIs still validate sessions', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'courtside-static-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'index.html'), '<h1>Courtside</h1>');
  await writeFile(join(directory, 'test.js'), 'console.log("Courtside");');
  await writeFile(join(directory, 'encoder.wasm'), Buffer.from([0, 97, 115, 109]));
  await writeFile(join(directory, 'license.txt'), 'Encoder license');
  let sessionChecks = 0;
  const config = { origin: 'http://localhost', production: false, adminPassword: 'operator-test-password-123', emailAuth: { hosts: [], apiKey: 'fake', from: 'sender@example.com' } };
  const database = { hostAccounts: { async session() { sessionChecks++; throw new Error('Database offline'); } } };
  const cookie = createAuth(config).issue('viewer', { email: 'fan@example.com', sid: crypto.randomUUID() }).split(';')[0];
  const server = createAppServer({ database, config, directory, log: () => {} });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/?view=home', '/test.js']) {
    const response = await fetch(base + path, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200); assert.match(await response.text(), /Courtside/);
  }
  assert.equal(sessionChecks, 0);
  const wasm = await fetch(base + '/encoder.wasm'); assert.equal(wasm.status, 200); assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  const license = await fetch(base + '/license.txt'); assert.equal(license.status, 200); assert.equal(license.headers.get('content-type'), 'text/plain; charset=utf-8');
  const response = await fetch(base + '/api/state', { headers: { Cookie: cookie } });
  assert.equal(response.status, 503); assert.equal(sessionChecks, 1);
});

test('HTTP API requires sessions, rejects foreign origins, and keeps viewer access read-only', async t => {
  let current = { revision: 0, game: null, tournament: null }, broken = false; const logs = [];
  const database = { async health() { if (broken) throw Object.assign(new Error('private database detail'), { code: 'ECONNREFUSED' }); }, async read(since) { return since === current.revision ? null : current; }, async write(input) { current = changeState(current, input); return { ...current, lastMutationId: input.mutationId }; } };
  const config = { origin: 'http://localhost', production: false, adminPassword: 'operator-test-password-123' };
  const server = createAppServer({ database, config, log: code => logs.push(code) }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, options = {}) => fetch(base + path, options);
  assert.equal((await call('/api/health')).status, 200);
  assert.equal((await call('/api/state')).status, 401);
  assert.equal((await call('/api/config')).status, 200);
  const login = (password, role = 'operator', origin = config.origin) => call('/api/session', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password, role }) });
  assert.equal((await login(config.adminPassword, 'operator', 'http://foreign.example')).status, 403);
  assert.equal((await login('wrong-password')).status, 401);
  const viewer = await login(config.adminPassword, 'viewer'), viewerCookie = viewer.headers.get('set-cookie').split(';')[0]; assert.match(viewer.headers.get('set-cookie'), /HttpOnly/);
  assert.equal((await call('/api/state', { headers: { Cookie: viewerCookie } })).status, 200);
  const game = initial(); game.gameId = 'http-test-game';
  const payload = { key: KEY, value: game, revision: 0, mutationId: crypto.randomUUID() };
  const write = cookie => call('/api/state', { method: 'PUT', headers: { Origin: config.origin, 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(payload) });
  assert.equal((await write(viewerCookie)).status, 403); assert.equal(current.game, null);
  const operator = await login(config.adminPassword), cookie = operator.headers.get('set-cookie').split(';')[0];
  assert.equal((await write(cookie)).status, 200); assert.equal(current.game.gameId, game.gameId);
  assert.equal((await write(cookie)).status, 409);
  const unchanged = await call('/api/state?since=1', { headers: { Cookie: cookie } }); assert.equal((await unchanged.json()).unchanged, true);
  assert.equal((await call('/api/state?since=-1', { headers: { Cookie: cookie } })).status, 400);
  assert.equal((await call('/.env')).status, 404); assert.equal((await call('/server/config.js')).status, 404);
  broken = true; const failed = await call('/api/health'); assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /private database detail|operator-test-password/); assert.deepEqual(logs, ['ECONNREFUSED']);
  const logout = await call('/api/session', { method: 'DELETE', headers: { Origin: config.origin, Cookie: cookie } }); assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
});

test('concurrent access-password attempts cannot reuse a counter read before their request bodies', async t => {
  const config = { origin: 'http://localhost', production: false, adminPassword: 'operator-test-password-123' };
  const server = createAppServer({ database: {}, config }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const payload = JSON.stringify({ password: 'wrong' }), pending = [];
  for (let i = 0; i < 20; i++) {
    let connected, finished;
    const ready = new Promise(resolve => { connected = resolve; }), result = new Promise(resolve => { finished = resolve; });
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: '/api/session', method: 'POST', headers: { Origin: config.origin, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, res => { res.resume(); res.on('end', () => finished(res.statusCode)); });
    req.on('socket', socket => socket.connecting ? socket.once('connect', connected) : connected()); req.flushHeaders();
    pending.push({ req, ready, result });
  }
  await Promise.all(pending.map(p => p.ready));
  for (const p of pending) p.req.end(payload);
  const statuses = await Promise.all(pending.map(p => p.result));
  assert.equal(statuses.filter(status => status === 401).length, 10);
  assert.equal(statuses.filter(status => status === 429).length, 10);
});

test('studio publication requires operator access and viewers can only read the published snapshot', async t => {
  const config = { origin: 'http://localhost', production: false, adminPassword: 'operator-test-password-123' };
  const { STUDIO_KEY, initialStudio, newGraphic, publishGraphic, savePreset } = await import('../src/broadcast-studio.js');
  let state = { revision: 0, game: null, tournament: null, studio: null };
  const database = { async read() { return state; }, async write(input) { state = changeState(state, input); return state; } };
  const server = createAppServer({ config, database }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`, auth = createAuth(config);
  const viewer = auth.issue('viewer').split(';')[0], operator = auth.issue('operator').split(';')[0];
  const lower = publishGraphic(savePreset(initialStudio(), { ...newGraphic(), title: 'Unpublished preset' }), { ...newGraphic(), title: '<Jamie Rivera>' }, 1000);
  const studio = publishGraphic(lower, { ...newGraphic('stinger'), title: 'League finals', image: 'data:image/png;base64,iVBORw0KGgo=' }, 3000);
  studio.soundboard.cue = { id: 'score-cue', padId: 'score', startedAt: 5000, endsAt: 6500 };
  const input = { key: STUDIO_KEY, value: studio, revision: 0, mutationId: crypto.randomUUID() };
  const save = (cookie, origin = config.origin) => fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  assert.equal((await save(viewer)).status, 403); assert.equal(state.studio, null);
  assert.equal((await save(operator, 'http://foreign.example')).status, 403);
  assert.equal((await save(operator)).status, 200);
  const read = await fetch(base + '/api/state', { headers: { Cookie: viewer } }); assert.equal(read.status, 200);
  const visible = (await read.json()).state.studio;
  assert.equal(visible.live.lower.graphic.title, '<Jamie Rivera>'); assert.deepEqual(visible.presets, []);
  assert.equal(visible.live.stinger.graphic.title, 'League finals');
  assert.equal(visible.soundboard.cue.padId, 'score');
  const operatorRead = await fetch(base + '/api/state', { headers: { Cookie: operator } });
  assert.equal((await operatorRead.json()).state.studio.presets[0].title, 'Unpublished preset');
  assert.equal(state.game, null); assert.equal(state.tournament, null);
});
