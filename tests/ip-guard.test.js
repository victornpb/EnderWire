import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createGateway } from '../src/server/api/server.js';
import { createSellPreferences } from '../src/server/api/sell-preferences.js';
import { createAccessLog } from '../src/server/api/access-log.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { fixture } from './fixture.js';

test('per-IP login cooldown, auto-block, manual block/unblock, self-block protection, and persistence', async t => {
	const dir = mkdtempSync(join(tmpdir(), 'enderwire-ip-guard-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const settingsFile = join(dir, 'settings.json');
	const blockedFile = join(dir, 'blocked-ips.json');
	const accessFile = join(dir, 'connections.jsonl');

	const createServer = () => createGateway({
		password: 'owner',
		guestEnabled: true,
		guestPassword: 'guest',
		settingsPreferences: createSellPreferences(settingsFile),
		blockedIpsPreferences: createSellPreferences(blockedFile),
		accessLog: createAccessLog(accessFile),
		bridge: async () => ({ status: 200, body: fixture() }),
		stream: async (path, send, signal) => {
			if (path === '/events') send(fixture());
			await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});

	let server = createServer();
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const cleanup = () => { server.closeSockets(); server.closeAllConnections(); server.close(); };
	t.after(() => cleanup());
	const base = `http://127.0.0.1:${server.address().port}`;
	const ownerHeaders = { 'X-Password': 'owner', 'Content-Type': 'application/json' };

	// Configure low thresholds for fast deterministic testing: cooldown after 2, auto-block after 4
	const cfgRes = await fetch(base + '/api/settings', {
		method: 'POST',
		headers: ownerHeaders,
		body: JSON.stringify({
			ipProtection: {
				cooldownEnabled: true,
				cooldownMaxAttempts: 2,
				cooldownSeconds: 30,
				autoBlockEnabled: true,
				autoBlockAttempts: 4,
				autoBlockMinutes: 60
			}
		})
	});
	assert.equal(cfgRes.status, 200);

	// 1) Cooldown per IP: IP A hits cooldown after 2 failed attempts while IP B is unaffected
	const ipA = { 'X-Forwarded-For': '203.0.113.10', 'X-Password': 'wrong' };
	assert.equal((await fetch(base + '/api/state', { headers: ipA })).status, 401);
	assert.equal((await fetch(base + '/api/state', { headers: ipA })).status, 401);
	const cooled = await fetch(base + '/api/state', { headers: ipA });
	assert.equal(cooled.status, 429);
	assert.ok(Number(cooled.headers.get('retry-after')) > 0);
	// Different IP is not in cooldown
	assert.equal((await fetch(base + '/api/state', { headers: { 'X-Forwarded-For': '203.0.113.11', 'X-Password': 'owner' } })).status, 200);

	// Owner can clear cooldown via DELETE /api/blocked-ips
	assert.equal((await fetch(base + '/api/blocked-ips?ip=203.0.113.10', { method: 'DELETE', headers: ownerHeaders })).status, 200);
	assert.equal((await fetch(base + '/api/state', { headers: { 'X-Forwarded-For': '203.0.113.10', 'X-Password': 'owner' } })).status, 200);

	// 2) Auto-block after 4 failures (with cooldown disabled so we can trigger 4 rapid failures)
	await fetch(base + '/api/settings', { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ ipProtection: { cooldownEnabled: false } }) });
	const ipAttacker = { 'X-Forwarded-For': '198.51.100.77', 'X-Password': 'nope' };
	for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/api/state', { headers: ipAttacker })).status, 401);
	const autoBlocked = await fetch(base + '/api/state', { headers: ipAttacker });
	assert.equal(autoBlocked.status, 403);
	// Even with the right password, auto-blocked IP is rejected
	assert.equal((await fetch(base + '/api/state', { headers: { 'X-Forwarded-For': '198.51.100.77', 'X-Password': 'owner' } })).status, 403);

	// 3) Manual block disconnects an active guest WebSocket and rejects new HTTP & WS upgrades
	const guestLogin = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Role': 'guest', 'X-Password': 'guest', 'X-Forwarded-For': '192.0.2.55' } });
	assert.equal(guestLogin.status, 200);
	const guestCookie = guestLogin.headers.get('set-cookie').split(';')[0];

	// Guests cannot read or modify blocked-ips
	assert.equal((await fetch(base + '/api/blocked-ips', { headers: { Cookie: guestCookie, 'X-Forwarded-For': '192.0.2.55' } })).status, 403);
	assert.equal((await fetch(base + '/api/blocked-ips', { method: 'POST', headers: { Cookie: guestCookie, 'X-Forwarded-For': '192.0.2.55', 'Content-Type': 'application/json' }, body: JSON.stringify({ ip: '192.0.2.99' }) })).status, 403);

	const guestWs = new WebSocket(base.replace('http:', 'ws:') + '/api/control', { headers: { Cookie: guestCookie, 'X-Forwarded-For': '192.0.2.55' } });
	await once(guestWs, 'open');
	const guestReady = once(guestWs, 'message');
	guestWs.send(JSON.stringify({ type: 'auth' }));
	assert.equal(JSON.parse((await guestReady)[0]).type, 'ready');

	// Owner connects via live remote and receives live ip-guard updates
	const ipGuardUpdates = [];
	const remote = createRemote({ baseUrl: base, password: 'owner' });
	t.after(() => remote.close());
	await remote.connect({ onIpGuard: value => ipGuardUpdates.push(structuredClone(value)) });
	assert.ok(ipGuardUpdates.at(-1).blocked.some(item => item.ip === '198.51.100.77' && item.source === 'auto'));

	// Self-block protection: owner cannot block their own current IP (127.0.0.1)
	await assert.rejects(() => remote.blockIp('127.0.0.1'), /own current IP/i);

	// Manually block the connected guest IP -> guest socket closes with 4403
	const guestClosed = once(guestWs, 'close');
	await remote.blockIp('192.0.2.55', { reason: 'Suspicious guest' });
	const [closeCode] = await guestClosed;
	assert.equal(closeCode, 4403);

	// Blocked IP is rejected on HTTP and WebSocket upgrade
	assert.equal((await fetch(base + '/api/session', { headers: { 'X-Forwarded-For': '192.0.2.55' } })).status, 403);
	const blockedWs = new WebSocket(base.replace('http:', 'ws:') + '/api/control', { headers: { 'X-Forwarded-For': '192.0.2.55' } });
	const [wsErr] = await once(blockedWs, 'error');
	assert.match(wsErr.message, /403/);

	// 4) Persists across gateway restart
	remote.close();
	cleanup();
	server = createServer();
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const restartedBase = `http://127.0.0.1:${server.address().port}`;
	const afterRestart = await (await fetch(restartedBase + '/api/blocked-ips', { headers: ownerHeaders })).json();
	assert.ok(afterRestart.blocked.some(item => item.ip === '192.0.2.55' && item.source === 'manual'));
	assert.ok(afterRestart.blocked.some(item => item.ip === '198.51.100.77' && item.source === 'auto'));

	// Unblock restores access
	assert.equal((await fetch(restartedBase + '/api/blocked-ips?ip=192.0.2.55', { method: 'DELETE', headers: ownerHeaders })).status, 200);
	assert.equal((await fetch(restartedBase + '/api/session', { headers: { 'X-Forwarded-For': '192.0.2.55' } })).status, 200);
});
