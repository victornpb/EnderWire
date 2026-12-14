import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGateway } from '../src/server/api/server.js';

const password = 'foobar';

async function setup(t, bridge) {
	const server = createGateway({ password, bridge });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeAllConnections(); server.close(); });
	return `http://127.0.0.1:${server.address().port}`;
}

test('private state requires authentication and never calls the bridge on failure', async t => {
	let calls = 0;
	const base = await setup(t, async () => { calls++; return { status: 200, body: {} }; });
	assert.equal((await fetch(`${base}/api/state`)).status, 401);
	assert.equal(calls, 0);
	const response = await fetch(`${base}/api/state`, { headers: { 'X-Password': password } });
	assert.equal(response.status, 200);
	assert.equal(calls, 1);
});

test('fresh password authentication follows the bridge password', async t => {
	let current = password;
	const server = createGateway({ password, getPassword: async () => current, bridge: async () => ({ status: 200, body: {} }) });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeAllConnections(); server.close(); });
	const base = `http://127.0.0.1:${server.address().port}`;
	assert.equal((await fetch(`${base}/api/session`, { method: 'POST', headers: { 'X-Password': password } })).status, 200);
	current = 'new-password';
	assert.equal((await fetch(`${base}/api/session`, { method: 'POST', headers: { 'X-Password': password } })).status, 401);
	assert.equal((await fetch(`${base}/api/session`, { method: 'POST', headers: { 'X-Password': current } })).status, 200);
});

test('session cookie authenticates requests and logout revokes it', async t => {
	const base = await setup(t, async () => ({ status: 200, body: { connected: true } }));
	assert.deepEqual(await (await fetch(`${base}/api/session`)).json(), { authenticated: false, guestEnabled: false, guestPasswordRequired: false });
	assert.equal((await fetch(`${base}/api/session`, { method: 'POST', headers: { 'X-Password': 'wrong' } })).status, 401);
	const login = await fetch(`${base}/api/session`, { method: 'POST', headers: { 'X-Password': password } });
	assert.equal(login.status, 200);
	const cookie = login.headers.get('set-cookie').split(';')[0];
	assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Max-Age=2592000/);
	assert.equal((await fetch(`${base}/api/state`, { headers: { Cookie: cookie } })).status, 200);
	assert.deepEqual(await (await fetch(`${base}/api/session`, { headers: { Cookie: cookie } })).json(), { authenticated: true, guestEnabled: false, guestPasswordRequired: false });
	assert.equal((await fetch(`${base}/api/session`, { method: 'DELETE', headers: { Cookie: cookie } })).status, 200);
	assert.equal((await fetch(`${base}/api/state`, { headers: { Cookie: cookie } })).status, 401);
});

test('cross-origin actions are rejected before contacting the game', async t => {
	const base = await setup(t, () => { throw new Error('Must not execute'); });
	const response = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'X-Password': password, Origin: 'https://example.com', 'Content-Type': 'application/json' }, body: '{}' });
	assert.equal(response.status, 403);
});

test('invalid, oversized and unsupported request bodies cannot reach the game', async t => {
	const base = await setup(t, () => { throw new Error('Must not execute'); });
	const headers = { 'X-Password': password, 'Content-Type': 'application/json' };
	for (const body of ['null', '[]', 'broken']) assert.equal((await fetch(`${base}/api/action`, { method: 'POST', headers, body })).status, 400);
	assert.equal((await fetch(`${base}/api/action`, { method: 'POST', headers, body: JSON.stringify({ text: 'a'.repeat(17000) }) })).status, 413);
	assert.equal((await fetch(`${base}/api/action`, { method: 'POST', headers: { 'X-Password': password }, body: '{}' })).status, 415);
});

test('upstream stale-state errors are preserved without retrying actions', async t => {
	let calls = 0;
	const base = await setup(t, async (path, method, body) => {
		calls++;
		assert.equal(path, '/action');
		assert.equal(method, 'POST');
		assert.equal(body.id, 'request-id');
		return { status: 409, body: { error: 'Screen changed' } };
	});
	const response = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'X-Password': password, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'request-id' }) });
	assert.equal(response.status, 409);
	assert.deepEqual(await response.json(), { error: 'Screen changed' });
	assert.equal(calls, 1);
});

test('missing mod returns a useful offline response without exposing local errors', async t => {
	const base = await setup(t, async () => { throw new Error('private-path-and-token'); });
	const response = await fetch(`${base}/api/state`, { headers: { 'X-Password': password } });
	assert.equal(response.status, 503);
	assert.match((await response.json()).error, /Bridge unavailable/);
});

test('repeated bad passwords are throttled', async t => {
	const base = await setup(t, async () => ({ status: 200, body: {} }));
	for (let attempt = 0; attempt < 5; attempt++) assert.equal((await fetch(`${base}/api/state`)).status, 401);
	const throttled = await fetch(`${base}/api/state`);
	assert.equal(throttled.status, 429);
	assert.ok(Number(throttled.headers.get('retry-after')) > 0);
	// Different IP can still authenticate normally
	assert.equal((await fetch(`${base}/api/state`, { headers: { 'X-Forwarded-For': '203.0.113.5', 'X-Password': password } })).status, 200);
});

test('capabilities are discoverable and gateway helpers reach the bridge as generic inputs', async t => {
	const calls = [];
	const base = await setup(t, async (path, method, body) => { calls.push({ path, method, body }); return { status: 200, body: path === '/capabilities' ? { version: 1 } : { ok: true } }; });
	const headers = { 'X-Password': password, 'Content-Type': 'application/json' };
	assert.deepEqual(await (await fetch(`${base}/api/capabilities`, { headers })).json(), { version: 1 });
	assert.equal(calls[0].method, 'GET');
	const click = { action: 'click-slot', id: 'id', session: 'session', controlEpoch: 0, revision: 'reviewed', slot: 4, mode: 'right', fingerprint: 'item' };
	assert.equal((await fetch(`${base}/api/action`, { method: 'POST', headers, body: JSON.stringify(click) })).status, 200);
	assert.equal(calls[1].body.action, 'container-input');
	assert.deepEqual(calls[1].body.clicks, [{ slot: 4, button: 1, input: 'PICKUP' }]);
	assert.equal(calls[1].body.expect[1].value, 'item');
});

test('connect validates and forwards a server address to the bridge', async t => {
	const calls = [];
	const base = await setup(t, async (path, method, body) => { calls.push({ path, method, body }); return { status: 202, body: { ok: true } }; });
	const headers = { 'X-Password': password, 'Content-Type': 'application/json' };
	const response = await fetch(`${base}/api/connect`, { method: 'POST', headers, body: JSON.stringify({ address: 'play.example.net:25565' }) });
	assert.equal(response.status, 202);
	assert.deepEqual(calls[0], { path: '/connect', method: 'POST', body: { address: 'play.example.net:25565' } });
	assert.equal((await fetch(`${base}/api/connect`, { method: 'POST', headers, body: JSON.stringify({ address: 'play example.net' }) })).status, 400);
});

test('disconnect forwards to the bridge', async t => {
	const calls = [];
	const base = await setup(t, async (path, method, body) => { calls.push({ path, method, body }); return { status: 202, body: { ok: true } }; });
	const response = await fetch(`${base}/api/disconnect`, { method: 'POST', headers: { 'X-Password': password, 'Content-Type': 'application/json' }, body: '{}' });
	assert.equal(response.status, 202);
	assert.deepEqual(calls, [{ path: '/disconnect', method: 'POST', body: {} }]);
});

test('suggest validates and forwards chat completion requests to the bridge', async t => {
	const calls = [];
	const base = await setup(t, async (path, method, body) => {
		calls.push({ path, method, body });
		if (body.text === '/old') return { status: 404, body: { error: 'Not found' } };
		return { status: 200, body: { start: 1, end: 3, items: [{ text: 'ah' }], usage: '/ah <search|sell>' } };
	});
	const headers = { 'X-Password': password, 'Content-Type': 'application/json' };
	const ok = await fetch(`${base}/api/suggest`, { method: 'POST', headers, body: JSON.stringify({ text: '/ah', cursor: 3, explicit: false }) });
	assert.equal(ok.status, 200);
	assert.deepEqual(await ok.json(), { start: 1, end: 3, items: [{ text: 'ah' }], usage: '/ah <search|sell>' });
	assert.deepEqual(calls[0], { path: '/suggest', method: 'POST', body: { text: '/ah', cursor: 3, explicit: false } });
	const fallback = await fetch(`${base}/api/suggest`, { method: 'POST', headers, body: JSON.stringify({ text: '/old', cursor: 4 }) });
	assert.equal(fallback.status, 200);
	assert.deepEqual(await fallback.json(), { start: 4, end: 4, items: [] });
	assert.equal((await fetch(`${base}/api/suggest`, { method: 'POST', headers, body: JSON.stringify({ text: 'a'.repeat(257) }) })).status, 400);
});
