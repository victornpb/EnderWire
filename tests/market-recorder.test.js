import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarketRecorder } from '../src/server/api/market-recorder.js';
import { createMarketStore } from '../src/server/api/market-store.js';
import { createGateway } from '../src/server/api/server.js';
import { createMarketGame } from './market-fixture.js';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const filters = { query: 'deepslate', details: '', stackSize: null, from: 0, to: Number.MAX_SAFE_INTEGER, variant: null, scanId: null, limit: 1000 };

test('manual auction pages record while controls are disabled and exclude all UI/inventory slots', async t => {
	const game = createMarketGame(); const store = createMarketStore(); let status;
	const recorder = createMarketRecorder({ channel: game.channel, store, isScanning: () => false, settleMs: 0, onStatus(value) { status = value; } }); t.after(() => recorder.close());
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' });
	game.state.enabled = false;
	Object.assign(game.state.screen.slots[47], { tooltip: ['Filter', '$ 999'] });
	Object.assign(game.state.screen.slots[53], { tooltip: ['Next page', '$ 999'] });
	Object.assign(game.state.screen.slots[54], { name: 'Deepslate', itemId: 'minecraft:deepslate', count: 64, tooltip: ['Deepslate', '$ 999'] });
	game.publish(); await pause(15);
	const catalog = await store.catalog({ query: 'deepslate', search: '', from: 0, to: Date.now() });
	assert.equal(catalog.observations, 3); assert.equal(status.observed, 3);
	const rows = (await store.history(filters)).observations;
	assert.equal(rows.length, 2); assert.ok(rows.every(row => row.source === 'manual' && row.slot < 45));
	assert.equal(game.calls.length, 1);
	game.state.chat.push({ id: 55, text: 'Unrelated chat' }); game.publish(); await pause(15);
	assert.equal((await store.history(filters)).observations.length, 2);
});

test('quick page changes capture both pages and reopening creates a fresh observation', async t => {
	const game = createMarketGame(); const store = createMarketStore();
	const recorder = createMarketRecorder({ channel: game.channel, store, isScanning: () => false, settleMs: 500 }); t.after(() => recorder.close());
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' });
	await game.bridge('/action', 'POST', { action: 'container-input', clicks: [{ slot: 53 }] });
	await game.bridge('/action', 'POST', { action: 'close-screen' });
	let rows = (await store.history(filters)).observations;
	assert.equal(rows.length, 4); assert.equal(new Set(rows.map(row => row.scanId)).size, 1);
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' });
	await game.bridge('/action', 'POST', { action: 'close-screen' });
	rows = (await store.history(filters)).observations;
	assert.equal(rows.length, 6); assert.equal(new Set(rows.map(row => row.scanId)).size, 2);
});

test('bot-owned pages, confirmation menus and unchanged post-bot pages are not passively duplicated', async t => {
	const game = createMarketGame(); const store = createMarketStore(); let scanning = true;
	const recorder = createMarketRecorder({ channel: game.channel, store, isScanning: () => scanning, settleMs: 0 }); t.after(() => recorder.close());
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' }); await pause(15);
	scanning = false; game.publish(); await pause(15);
	assert.equal((await store.history(filters)).observations.length, 0);
	game.state.screen.title = 'Confirm Purchase'; game.publish(); await pause(15);
	assert.equal((await store.history(filters)).observations.length, 0);
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' }); await pause(15);
	assert.equal((await store.history(filters)).observations.length, 2);
});

test('production-style recorder keeps its shared stream alive with no browsers connected', async t => {
	const game = createMarketGame(); const store = createMarketStore();
	const server = createGateway({ password: 'foobar', bridge: game.bridge, stream: game.stream, marketStore: store, recordMarket: true });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' });
	await pause(450);
	assert.equal((await store.history(filters)).observations.length, 2);
	assert.equal(server.market.snapshot().capture.observed, 3);
	assert.equal(game.calls.length, 1);
});

test('auction menus on another server are ignored by the recorder', async t => {
	const game = createMarketGame();
	game.state.serverAddress = 'example.org';
	const store = createMarketStore();
	const recorder = createMarketRecorder({ channel: game.channel, store, isScanning: () => false, settleMs: 0 });
	t.after(() => recorder.close());
	await game.bridge('/action', 'POST', { action: 'command', text: 'ah deepslate' });
	await game.bridge('/action', 'POST', { action: 'close-screen' });
	assert.equal((await store.history(filters)).observations.length, 0);
});
