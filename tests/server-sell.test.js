import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGateway } from '../api/server.js';
import { createRemote } from '../app/src/remote.js';
import { defaultSellTiming } from '../shared/sell-timing.js';
import { fixture } from './fixture.js';

const selection = { itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate) { const end = Date.now() + 12000; while (!predicate()) { if (Date.now() > end) throw new Error('Timed out waiting for Node auto sell'); await pause(10); } }
async function setup(t, { recordMarket = false, delayEnable = false } = {}) {
	const state = fixture(); state.enabled = true;
	Object.assign(state.screen, { interactive: false, gameplay: true, inventory: true });
	Object.assign(state.inventory[9], { itemId: 'minecraft:deepslate', stackKey: 'deepslate64', maxStackSize: 64, tooltip: ['Deepslate'], name: 'Deepslate', count: 64, fingerprint: 'deepslate64' });
	const listeners = new Set();
	const game = { state, full: true, calls: [], listeners };
	function publish() { state.sequence = (state.sequence || 0) + 1; for (const listener of listeners) listener(structuredClone(state)); }
	game.chat = text => { state.chat.push({ id: state.chat.at(-1).id + 1, kind: 'system', text }); publish(); };
	const server = createGateway({ password: 'foobar', recordMarket,
		async bridge(path, method, body) {
			game.calls.push({ path, body });
			if (path === '/state') return { status: 200, body: structuredClone(state) };
			if (path === '/enable') state.enabled = true;
			if (path === '/stop') { state.enabled = false; state.controlEpoch++; }
			if (path === '/action') {
				if (body.action === 'open-inventory') Object.assign(state.screen, { interactive: true, gameplay: false, inventory: true });
				if (body.action === 'close-screen') Object.assign(state.screen, { interactive: false, gameplay: true });
				if (body.action === 'container-input') {
					for (const entry of body.expect || []) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
					const click = body.clicks[0]; const sourceIndex = state.screen.slots[click.slot].inventoryIndex;
					const source = state.inventory[sourceIndex]; const destination = state.inventory[click.button];
					state.inventory[click.button] = { ...source, index: click.button, hotbarIndex: click.button };
					state.inventory[sourceIndex] = { ...destination, index: sourceIndex };
				}
				if (body.action === 'select-hotbar') state.player.selectedSlot = body.slot;
				if (body.action === 'command') {
					for (const entry of body.expect) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
					assert.equal(body.text, 'ah sell 45k');
					if (game.full) game.chat('You have too many listed items');
					else { Object.assign(state.inventory[state.player.selectedSlot], { count: 0, fingerprint: 'empty' }); game.chat('You listed 64 Deepslate for $ 45K (+$ 900 tax)'); }
				}
			}
			if (path === '/action' && body.action === 'container-input') state.screen.stateId++;
			if (path === '/enable' && delayEnable) setTimeout(publish, 25); else publish();
			return { status: 200, body: { ok: true, state: structuredClone(state) } };
		},
		async stream(path, onData, signal) {
			assert.equal(path, '/events'); listeners.add(onData); onData(structuredClone(state));
			await new Promise(resolve => signal.addEventListener('abort', () => { listeners.delete(onData); resolve(); }, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(async () => { await server.dispatch('stop', {}); await server.sell.settled(); server.closeSockets(); server.closeAllConnections(); server.close(); });
	return { ...game, server, baseUrl: `http://127.0.0.1:${server.address().port}`, chat: game.chat, setFull(value) { game.full = value; } };
}

test('Node continues selling with every browser disconnected and restores the result on reconnect', async t => {
	const game = await setup(t);
	let status;
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	await remote.connect({ onSell: value => { status = value; } });
	const start = await remote.startSell({ selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 } });
	await waitFor(() => status.phase === 'full');
	remote.close(); await pause(30);
	assert.equal(game.listeners.size, 1);
	assert.equal(game.server.sell.snapshot().running, true);
	game.setFull(false); game.chat('SlimeyBob bought your Deepslate for $ 45K');
	await game.server.sell.settled();
	assert.equal(game.server.sell.snapshot().listed, 1);
	const restored = createRemote({ baseUrl: game.baseUrl, password: 'foobar' }); t.after(() => restored.close());
	await restored.connect({ onSell: value => { status = value; } });
	assert.equal(status.id, start.id); assert.equal(status.phase, 'complete'); assert.equal(status.running, false);
	assert.equal(game.calls.filter(call => call.body?.action === 'command').length, 2);
});

test('Node rejects conflicting manual actions and duplicate starts, and global Stop cancels the job', async t => {
	const game = await setup(t);
	const headers = { 'X-Password': 'foobar', 'Content-Type': 'application/json' };
	const request = { id: randomUUID(), selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 } };
	const first = await fetch(game.baseUrl + '/api/sell', { method: 'POST', headers, body: JSON.stringify(request) });
	assert.equal(first.status, 200);
	const duplicate = await fetch(game.baseUrl + '/api/sell', { method: 'POST', headers, body: JSON.stringify(request) });
	assert.equal((await duplicate.json()).id, request.id);
	const conflicting = await fetch(game.baseUrl + '/api/action', { method: 'POST', headers, body: JSON.stringify({ action: 'select-hotbar', slot: 6 }) });
	assert.equal(conflicting.status, 409);
	await waitFor(() => game.server.sell.snapshot().phase === 'full');
	assert.equal((await fetch(game.baseUrl + '/api/stop', { method: 'POST', headers, body: '{}' })).status, 200);
	await game.server.sell.settled();
	assert.equal(game.server.sell.snapshot().phase, 'stopped'); assert.equal(game.server.sell.snapshot().running, false);
	assert.equal(game.calls.filter(call => call.body?.action === 'command').length, 1);
});

test('server validates the selected stack and price before dispatching any inventory action', async t => {
	const game = await setup(t);
	await assert.rejects(game.server.sell.start({ id: randomUUID(), selection: { ...selection, name: 'missing' }, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 } }), /selected stack changed/);
	await assert.rejects(game.server.sell.start({ id: randomUUID(), selection, form: { price: 'bad-price', tax: 2, basis: 'before', stackSize: 64 } }), /number/);
	assert.equal(game.calls.filter(call => call.path === '/action').length, 0);
});

test('Resume revalidates inventory, enables controls and retains the confirmed listing count', async t => {
	const game = await setup(t); game.setFull(false);
	Object.assign(game.state.inventory[10], game.state.inventory[9], { index: 10 });
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' }); t.after(() => remote.close());
	await remote.connect();
	const first = await remote.startSell({ selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 } });
	await waitFor(() => game.server.sell.snapshot().listed === 1);
	await remote.stop(); await game.server.sell.settled();
	assert.equal(game.state.enabled, false);
	const resumed = await remote.resumeSell(first.id, { ...defaultSellTiming, purchaseMs: 6000, purchaseJitterMs: 0 });
	assert.equal(resumed.timing.purchaseMs, 6000);
	assert.equal(resumed.listed, 1); assert.equal(resumed.target.fingerprint, 'deepslate64');
	assert.equal(game.state.enabled, true);
	await game.server.sell.settled();
	assert.equal(game.server.sell.snapshot().listed, 2);
	assert.equal(game.server.sell.snapshot().phase, 'complete');
	await assert.rejects(remote.resumeSell(resumed.id), /no stopped/);
});


test('Resume waits for enabled push state when the background recorder caches a disabled snapshot', async t => {
	const game = await setup(t, { recordMarket: true, delayEnable: true });
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	const timing = { ...defaultSellTiming, menuMs: 0, menuJitterMs: 0, actionMs: 0, actionJitterMs: 0, listingMs: 0, listingJitterMs: 0 };
	const first = await remote.startSell({ selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 }, timing });
	await waitFor(() => game.server.sell.snapshot().phase === 'full');
	await remote.stop(); await game.server.sell.settled();
	assert.equal(game.listeners.size, 1);
	await remote.resumeSell(first.id);
	await waitFor(() => game.server.sell.snapshot().phase === 'full');
	assert.equal(game.server.sell.snapshot().running, true);
	assert.equal(game.calls.filter(call => call.body?.action === 'command').length, 2);
});

test('DonutSMP operations reject other and unidentified servers without dispatching game actions', async t => {
	const game = await setup(t);
	const sellRequest = { selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 } };
	for (const serverAddress of ['donutsmp.net.example.org', undefined]) {
		game.state.serverAddress = serverAddress;
		await assert.rejects(game.server.dispatch('sell-start', { id: randomUUID(), ...sellRequest }), /Connect to DonutSMP/);
		await assert.rejects(game.server.dispatch('orders-collect', { id: randomUUID(), ...sellRequest }), /Connect to DonutSMP/);
		await assert.rejects(game.server.dispatch('market-start', { id: randomUUID(), form: { query: 'deepslate', pages: 1, stackSize: null, details: '', auctionSort: 'lowest-price' } }), /Connect to DonutSMP/);
		for (const method of ['market-catalog', 'market-history']) {
			assert.equal((await game.server.dispatch(method, {})).status, 409);
		}
	}
	assert.ok(game.calls.every(call => call.path === '/state'));
});
