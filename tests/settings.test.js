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
import { DEFAULT_P2P_WEB_URL } from '../src/server/shared/p2p.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { fixture } from './fixture.js';

test('global settings persist across restarts, redact guestPassword from guests, enforce stream/access revocation, and log all connection attempts', async t => {
	const dir = mkdtempSync(join(tmpdir(), 'enderwire-settings-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const settingsFile = join(dir, 'settings.json');
	const accessFile = join(dir, 'connections.jsonl');

	const createServer = () => createGateway({
		password: 'owner',
		guestEnabled: true,
		guestPassword: 'guest',
		settingsPreferences: createSellPreferences(settingsFile),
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

	// Owner sees full defaults including guest & IP protection settings
	const initial = await (await fetch(base + '/api/settings', { headers: ownerHeaders })).json();
	assert.deepEqual(initial, {
		autoSellEnabled: false,
		autoBuildEnabled: false,
		autoBuildSkipWater: true,
		autoBuildSkipLava: true,
		autoBuildAllowGive: false,
		autoBuildMissingMaterials: 'pause',
		autoBuildCollectChests: false,
		autoBuildCollectOrders: false,
		autoBuildBuyAuction: false,
		autoBuildStashInventory: false,
		autoBuildFillContainers: false,
		autoBuildMaxAuctionPrice: 0,
		autoBuildContainers: [],
		autoBuildAuctionRules: [],
		autoBuildIgnoreItems: [],
		autoBuildExcludeBuyItems: [],
		autoBuildExcludeOrderItems: [],
		guestEnabled: true,
		guestPassword: 'guest',
		guestStreamEnabled: true,
		networkScope: 'all',
		checkForUpdates: true,
		includePrerelease: false,
		p2pEnabled: false,
		p2pIdentityEnabled: false,
		p2pRoomCode: '',
		p2pWebUrl: DEFAULT_P2P_WEB_URL,
		ipProtection: {
			cooldownEnabled: true,
			cooldownMaxAttempts: 3,
			cooldownSeconds: 60,
			autoBlockEnabled: true,
			autoBlockAttempts: 5,
			autoBlockMinutes: 60
		},
		knownIps: []
	});

	// Rejects non-boolean
	const bad = await fetch(base + '/api/settings', { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ autoSellEnabled: 'yes' }) });
	assert.equal(bad.status, 400);

	// Failed owner login attempt is logged
	const badOwner = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Password': 'wrong' } });
	assert.equal(badOwner.status, 401);

	// Failed guest login attempt is logged
	const badGuest = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Role': 'guest', 'X-Password': 'wrong' } });
	assert.equal(badGuest.status, 401);

	// Guest can read redacted settings (no guestPassword!) but cannot write or read access history
	const guestLogin = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Role': 'guest', 'X-Password': 'guest' } });
	assert.equal(guestLogin.status, 200);
	const guestCookie = guestLogin.headers.get('set-cookie').split(';')[0];
	const guestRead = await fetch(base + '/api/settings', { headers: { Cookie: guestCookie } });
	assert.equal(guestRead.status, 200);
	assert.deepEqual(await guestRead.json(), { autoSellEnabled: false, guestEnabled: true, guestStreamEnabled: true });
	assert.equal((await fetch(base + '/api/settings', { method: 'POST', headers: { Cookie: guestCookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ autoSellEnabled: true }) })).status, 403);
	assert.equal((await fetch(base + '/api/access', { headers: { Cookie: guestCookie } })).status, 403);
	assert.equal((await fetch(base + '/api/guests', { headers: { Cookie: guestCookie } })).status, 403);

	// Two live owner WebSocket clients receive real-time settings & access updates
	const updatesA = [];
	const updatesB = [];
	const accessUpdates = [];
	const remoteA = createRemote({ baseUrl: base, password: 'owner' });
	const remoteB = createRemote({ baseUrl: base, password: 'owner' });
	t.after(() => { remoteA.close(); remoteB.close(); });
	await remoteA.connect({ onSettings: value => updatesA.push(structuredClone(value)), onAccess: value => accessUpdates.push(structuredClone(value)) });
	await remoteB.connect({ onSettings: value => updatesB.push(structuredClone(value)) });
	assert.equal(updatesA.at(-1).autoSellEnabled, false);
	assert.equal(updatesB.at(-1).autoSellEnabled, false);

	// Guest opens control + screenshots WebSockets
	const guestControl = new WebSocket(base.replace('http:', 'ws:') + '/api/control', { headers: { Cookie: guestCookie } });
	await once(guestControl, 'open');
	const guestMessages = [];
	guestControl.on('message', data => guestMessages.push(JSON.parse(data)));
	guestControl.send(JSON.stringify({ type: 'auth' }));
	while (!guestMessages.some(m => m.type === 'settings') || !guestMessages.some(m => m.type === 'access')) await new Promise(resolve => setTimeout(resolve, 5));
	assert.equal('guestPassword' in guestMessages.find(m => m.type === 'settings').settings, false);
	const guestAccess = guestMessages.find(m => m.type === 'access').access;
	assert.deepEqual(guestAccess, { summary: { total: 3, owners: 2, guests: 1 } });

	const guestStream = new WebSocket(base.replace('http:', 'ws:') + '/api/screenshots', { headers: { Cookie: guestCookie } });
	await once(guestStream, 'open');
	const streamReady = once(guestStream, 'message');
	guestStream.send(JSON.stringify({ type: 'auth', fps: 10, width: 960, quality: 65 }));
	assert.equal(JSON.parse((await streamReady)[0]).type, 'ready');
	await new Promise(resolve => setTimeout(resolve, 30));
	const activeGuest = accessUpdates.at(-1).active.find(item => item.role === 'guest');
	assert.ok(activeGuest);
	assert.equal(activeGuest.watchingStream, true);

	// Disabling guest stream closes guest /api/screenshots (4403) while keeping /api/control open, and blocks new stream attempts
	const streamClosed = once(guestStream, 'close');
	await remoteA.saveSettings({ guestStreamEnabled: false });
	const [streamCloseCode] = await streamClosed;
	assert.equal(streamCloseCode, 4403);
	assert.equal(guestControl.readyState, WebSocket.OPEN);

	const blockedStream = new WebSocket(base.replace('http:', 'ws:') + '/api/screenshots', { headers: { Cookie: guestCookie } });
	await once(blockedStream, 'open');
	const blockedClosed = once(blockedStream, 'close');
	blockedStream.send(JSON.stringify({ type: 'auth', fps: 10, width: 960, quality: 65 }));
	const [blockedCode] = await blockedClosed;
	assert.equal(blockedCode, 4403);

	// Changing guest password revokes active guest control socket
	const controlClosed = once(guestControl, 'close');
	const autoBuildContainers = [{ x: 4, y: 64, z: -2, kind: 'chest', dimension: 'minecraft:overworld', enabled: false, label: 'Building supplies' }];
	const autoBuildAuctionRules = [{ itemId: 'minecraft:stone', preferredQuantity: 32, maxPrice: 750 }];
	await remoteA.saveSettings({ autoSellEnabled: true, autoBuildEnabled: true, autoBuildSkipLava: false, autoBuildMissingMaterials: 'skip', autoBuildMaxAuctionPrice: 40_000, autoBuildContainers, autoBuildAuctionRules, guestPassword: 'new-guest-pw' });
	const [controlCloseCode] = await controlClosed;
	assert.equal(controlCloseCode, 4401);
	await new Promise(resolve => setTimeout(resolve, 30));
	assert.equal(updatesB.at(-1).autoSellEnabled, true);
	assert.equal(updatesB.at(-1).guestPassword, 'new-guest-pw');

	// Disabling guest access blocks new guest login attempts and logs them
	await remoteA.saveSettings({ guestEnabled: false });
	const disabledGuest = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Role': 'guest', 'X-Password': 'new-guest-pw' } });
	assert.equal(disabledGuest.status, 403);

	// Persists settings and full connection history across gateway restart
	remoteA.close();
	remoteB.close();
	cleanup();
	server = createServer();
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const restartedBase = `http://127.0.0.1:${server.address().port}`;
	const afterRestart = await (await fetch(restartedBase + '/api/settings', { headers: ownerHeaders })).json();
	assert.deepEqual(afterRestart, {
		autoSellEnabled: true,
		autoBuildEnabled: true,
		autoBuildSkipWater: true,
		autoBuildSkipLava: false,
		autoBuildAllowGive: false,
		autoBuildMissingMaterials: 'skip',
		autoBuildCollectChests: false,
		autoBuildCollectOrders: false,
		autoBuildBuyAuction: false,
		autoBuildStashInventory: false,
		autoBuildFillContainers: false,
		autoBuildMaxAuctionPrice: 40_000,
		autoBuildContainers: [{ key: 'minecraft:overworld:4,64,-2', kind: 'chest', dimension: 'minecraft:overworld', x: 4, y: 64, z: -2, enabled: false, label: 'Building supplies' }],
		autoBuildAuctionRules,
		autoBuildIgnoreItems: [],
		autoBuildExcludeBuyItems: [],
		autoBuildExcludeOrderItems: [],
		guestEnabled: false,
		guestPassword: 'new-guest-pw',
		guestStreamEnabled: false,
		networkScope: 'all',
		checkForUpdates: true,
		includePrerelease: false,
		p2pEnabled: false,
		p2pIdentityEnabled: false,
		p2pRoomCode: '',
		p2pWebUrl: DEFAULT_P2P_WEB_URL,
		ipProtection: {
			cooldownEnabled: true,
			cooldownMaxAttempts: 3,
			cooldownSeconds: 60,
			autoBlockEnabled: true,
			autoBlockAttempts: 5,
			autoBlockMinutes: 60
		},
		knownIps: []
	});

	const history = await (await fetch(restartedBase + '/api/access', { headers: ownerHeaders })).json();
	const events = history.entries.map(e => `${e.role}:${e.event}`);
	assert.ok(events.includes('owner:login-failed'));
	assert.ok(events.includes('guest:login-failed'));
	assert.ok(events.includes('guest:login-ok'));
	assert.ok(events.includes('guest:connected'));
	assert.ok(events.includes('guest:ws-failed'));
	assert.ok(events.includes('guest:revoked'));
	assert.ok(events.includes('guest:login-blocked'));
});
