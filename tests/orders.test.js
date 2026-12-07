import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveredQuantity, deliveredOrder } from '../src/server/shared/orders.js';
import { runAutoSell } from '../src/server/api/auto-sell.js';
import { createOrderGame } from './order-fixture.js';
import { randomUUID } from 'node:crypto';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';
import { fixture } from './fixture.js';

const target = { itemId: 'minecraft:deepslate', name: 'Deepslate', count: 64, maxStackSize: 64, tooltip: ['Deepslate'] };
function setup(delivered = 128, returnToParent = false) {
	const state = fixture(); state.enabled = true;
	for (const item of state.inventory) Object.assign(item, { itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: 'empty' });
	Object.assign(state.screen, { interactive: false, inventory: true, gameplay: true, carried: { count: 0 } });
	return createOrderGame({ state, delivered, returnToParent });
}

test('delivered quantity parsing handles compact amounts and skips zero or empty orders', () => {
	assert.equal(deliveredQuantity({ tooltip: ['0/10K Delivered'] }), 0);
	assert.equal(deliveredQuantity({ tooltip: ['1.2K/10K Delivered'] }), 1200);
	assert.equal(deliveredQuantity({ tooltip: ['1M/1M Delivered'] }), 1000000);
	assert.equal(deliveredOrder({ ...target, playerInventory: false, tooltip: ['0/10K Delivered'] }, target.itemId), false);
	assert.equal(deliveredOrder({ ...target, playerInventory: false, tooltip: ['1M/1M Delivered', 'Empty'] }, target.itemId), false);
});

test('collection selects delivered matching orders, ignores controls and fills only empty inventory slots', async () => {
	const game = setup(); Object.assign(game.state.inventory[0], { itemId: 'minecraft:pickaxe', name: 'Tool', count: 1 });
	const progress = [];
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep,
		onProgress({ stepProgress }) { if (stepProgress) progress.push(stepProgress); }
	});
	assert.deepEqual(progress.filter(state => ['orders-taking', 'orders-storing', 'orders-collected'].includes(state.phase)), [
		{ phase: 'orders-taking', current: 0, total: 35, count: 0 },
		{ phase: 'orders-storing', current: 0, total: 35, count: 0 },
		{ phase: 'orders-collected', current: 1, total: 35, count: 64 },
		{ phase: 'orders-taking', current: 1, total: 35, count: 64 },
		{ phase: 'orders-storing', current: 1, total: 35, count: 64 },
		{ phase: 'orders-collected', current: 2, total: 35, count: 128 }
	]);
	assert.equal(result.collected, 128); assert.equal(game.state.inventory[0].itemId, 'minecraft:pickaxe');
	assert.equal(game.state.inventory[1].count, 64); assert.equal(game.state.inventory[2].count, 64);
	assert.equal(game.state.screen.gameplay, true); assert.equal(game.state.screen.carried.count, 0);
	assert.ok(game.calls.some(call => call.title === 'Orders -> Your Orders' && call.clicks?.[0].slot === 2));
	assert.equal(game.calls.some(call => ['Sell', 'Drop'].includes(call.label)), false);
	assert.equal(game.calls.some(call => call.action === 'command' && call.text.startsWith('ah sell')), false);
});

test('collection retries an ignored order or Collect click once on the same menu', async () => {
	const game = setup(64);
	const action = game.remote.action;
	const attempts = new Map();
	const navigationSlots = new Map([['Orders -> Your Orders', 2], ['Orders -> Edit Order', 15]]);
	game.remote.action = (state, name, fields) => {
		const slot = navigationSlots.get(state.screen.title);
		if (slot !== undefined && name === 'container-input' && fields.clicks[0].slot === slot) {
			const count = (attempts.get(state.screen.title) || 0) + 1;
			attempts.set(state.screen.title, count);
			if (count === 1) return { ok: true, state };
			assert.ok(fields.expect.some(guard => guard.path.at(-1) === 'fingerprint'));
		}
		return action(state, name, fields);
	};
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep, timing: { ...defaultSellTiming, responseTimeoutMs: 100 } });
	assert.equal(result.collected, 64);
	assert.deepEqual([...attempts.values()], [2, 2]);
});

test('auto sell collects on exhaustion and returns to listing, then completes when deliveries are empty', async () => {
	const game = setup();
	const result = await runAutoSell({ remote: game.remote, target, price: 45000, autoCollect: true, sleep: game.sleep });
	assert.equal(result.listed, 2); assert.equal(result.collected, 128);
	assert.equal(game.calls.filter(call => call.action === 'command' && call.text.startsWith('ah sell')).length, 2);
	assert.equal(game.state.screen.gameplay, true);
});

test('auto sell lists after each capped collection, or fills available slots before listing', async () => {
	for (const [collectStackLimit, emptySlots, beforeListing] of [[1, 36, 1], [9, 36, 9], [18, 5, 5], [0, 36, 10]]) {
		const game = setup(640);
		for (const item of game.state.inventory.slice(emptySlots, 36)) Object.assign(item, { itemId: 'minecraft:pickaxe', name: 'Tool', count: 1 });
		const result = await runAutoSell({ remote: game.remote, target, price: 45000, autoCollect: true, collectStackLimit, sleep: game.sleep });
		const firstListing = game.calls.findIndex(call => call.text === 'ah sell 45k');
		const pickups = game.calls.slice(0, firstListing).filter(call => call.title === 'Orders -> Collect Items' && call.clicks?.[0].slot === 0);
		assert.equal(pickups.length, beforeListing);
		assert.deepEqual(result, { listed: 10, collected: 640 });
	}
});

test('a partial delivery uses one collection slot even when it cannot fill a listing', async () => {
	const game = setup(16);
	let slotsCollected;
	const result = await runAutoSell({ remote: game.remote, target, price: 45000, autoCollect: true, collectStackLimit: 1, sleep: game.sleep, onProgress: progress => { slotsCollected = progress.slotsCollected; } });
	assert.deepEqual(result, { listed: 0, collected: 16 });
	assert.equal(slotsCollected, 1);
	assert.equal(game.calls.filter(call => call.text === 'order').length, 1);
});

test('the hotbar policy limits staging to empty slots or swaps occupied slots into the backpack', async () => {
	for (const [hotbarMode, emptySlots, listed] of [['empty', 1, 2], ['empty', 0, 0], ['swap', 0, 2]]) {
		const game = setup();
		const protectedSlots = game.state.inventory.slice(0, 9 - emptySlots);
		for (const item of protectedSlots) Object.assign(item, { itemId: 'minecraft:pickaxe', name: 'Tool', count: 1 });
		for (const index of [9, 10]) Object.assign(game.state.inventory[index], target);
		const result = await runAutoSell({ remote: game.remote, target, price: 45000, hotbarMode, sleep: game.sleep });
		assert.equal(result.listed, listed);
		assert.equal(game.state.inventory.filter(item => item.itemId === 'minecraft:pickaxe').length, protectedSlots.length);
		const swaps = game.calls.flatMap(call => call.clicks || []).filter(click => click.input === 'SWAP');
		if (hotbarMode === 'empty') {
			assert.ok(swaps.every(click => click.button === 8));
			assert.ok(game.state.inventory.slice(0, protectedSlots.length).every(item => item.itemId === 'minecraft:pickaxe'));
		} else {
			const firstListing = game.calls.findIndex(call => call.text === 'ah sell 45k');
			assert.equal(game.calls.slice(0, firstListing).flatMap(call => call.clicks || []).filter(click => click.input === 'SWAP').length, 2);
		}
	}
});

test('auto sell closes order parent menus before returning to listing', async () => {
	const game = setup(64, true);
	const result = await runAutoSell({ remote: game.remote, target, price: 45000, autoCollect: true, collectStackLimit: 1, sleep: game.sleep });
	assert.equal(result.collected, 64);
	assert.equal(result.listed, 1);
	const listing = game.calls.findIndex(call => call.text === 'ah sell 45k');
	assert.deepEqual(game.calls.slice(0, listing).filter(call => call.action === 'close-screen').map(call => call.title), [
		'Orders -> Collect Items', 'Orders -> Edit Order', 'Orders -> Your Orders', 'Orders (Page 1)'
	]);
	assert.equal(game.state.screen.gameplay, true);
});

test('zero delivered items finish without clicking the zero order or taking items', async () => {
	const game = setup(0);
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep });
	assert.equal(result.collected, 0);
	assert.equal(game.calls.some(call => call.title === 'Orders -> Your Orders' && [0, 1, 2].includes(call.clicks?.[0].slot)), false);
});

test('collection stops with a full inventory without overwriting items', async () => {
	const game = setup();
	for (const item of game.state.inventory) if (item.index < 36) Object.assign(item, { itemId: 'minecraft:pickaxe', name: 'Tool', count: 1 });
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep });
	assert.equal(result.collected, 0); assert.equal(game.calls.some(call => call.text === 'order'), false);
	assert.ok(game.state.inventory.filter(item => item.index < 36).every(item => item.itemId === 'minecraft:pickaxe'));
});

test('empty order collection closes a parent that reopens after gameplay appears', async () => {
	const game = setup(0);
	const action = game.remote.action;
	game.remote.action = async (state, name, fields) => {
		const result = await action(state, name, fields);
		if (name === 'close-screen' && state.screen.title === 'Orders -> Your Orders') {
			setTimeout(() => { game.menu('Orders (Page 1)'); game.publish(); }, 1000);
		}
		return result;
	};
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep });
	assert.equal(result.collected, 0);
	assert.ok(game.calls.some(call => call.action === 'close-screen' && call.title === 'Orders (Page 1)'));
	assert.equal(game.state.screen.gameplay, true);
});

test('collection retries a cursor-guard rejection after filling the hotbar', async () => {
	const game = setup(640);
	const action = game.remote.action;
	let rejected = false;
	game.remote.action = (state, name, fields) => {
		if (!rejected && state.screen.title === 'Orders -> Collect Items' && name === 'container-input' &&
			fields.clicks[0].slot === 0 && state.inventory.slice(0, 9).every(item => item.count === 64)) {
			rejected = true;
			const empty = game.state.screen.carried;
			game.state.screen.carried = { ...target };
			game.publish();
			setImmediate(() => { game.state.screen.carried = empty; game.publish(); });
			throw new Error('Precondition failed: ["screen","carried","count"]');
		}
		return action(state, name, fields);
	};
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep });
	assert.equal(rejected, true);
	assert.equal(result.collected, 640);
	assert.equal(game.state.inventory[9].count, 64);
	assert.equal(game.state.screen.carried.count, 0);
});

test('collection retries placement once the rejected cursor stack reappears', async () => {
	const game = setup();
	const action = game.remote.action;
	let rejected = false;
	game.remote.action = (state, name, fields) => {
		if (!rejected && state.screen.title === 'Orders -> Collect Items' && name === 'container-input' &&
			state.screen.slots[fields.clicks[0].slot]?.playerInventory) {
			rejected = true;
			const carried = game.state.screen.carried;
			game.state.screen.carried = { count: 0 };
			game.publish();
			setImmediate(() => { game.state.screen.carried = carried; game.publish(); });
			throw new Error('Precondition failed: ["screen","carried","count"]');
		}
		return action(state, name, fields);
	};
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', sleep: game.sleep });
	assert.equal(rejected, true);
	assert.equal(result.collected, 128);
	assert.equal(game.state.screen.carried.count, 0);
});

test('Stop interrupts collection while carrying an item and Resume returns it before continuing', async () => {
	const game = setup(); const controller = new AbortController();
	const stopped = runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', signal: controller.signal, sleep(ms, signal) { if (game.state.screen.carried.count) controller.abort(); signal?.throwIfAborted(); } });
	await assert.rejects(stopped, error => error.name === 'AbortError');
	assert.equal(game.state.screen.carried.count, 64);
	const result = await runAutoSell({ remote: game.remote, target, price: 1, mode: 'collect', recoverCarried: true, sleep: game.sleep });
	assert.equal(result.collected, 128); assert.equal(game.state.screen.carried.count, 0);
	assert.equal(game.state.inventory.reduce((sum, item) => sum + item.count, 0), 128);
});


test('Orders SDK pushes collection progress, excludes Sell and restores status on reconnect', async t => {
	const game = setup(); game.menu('Orders -> Your Orders');
	const server = createGateway({ password: 'foobar', async bridge(path, method, body) {
		if (path === '/action') return { status: 200, body: game.apply(body.action, body) };
		if (path === '/stop') { game.state.enabled = false; game.state.controlEpoch++; game.publish(); }
		return { status: 200, body: structuredClone(game.state) };
	}, async stream(path, onData, signal) {
		const close = game.remote.subscribe(onData); onData(structuredClone(game.state));
		await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); close();
	} });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const baseUrl = `http://127.0.0.1:${server.address().port}`;
	const remote = createRemote({ baseUrl, password: 'foobar' });
	t.after(async () => { remote.close(); await server.dispatch('stop', {}); await server.orders.settled(); server.closeSockets(); server.closeAllConnections(); server.close(); });
	let pushed;
	await remote.connect({ onOrders(value) { pushed = value; } });
	const timing = { ...defaultSellTiming, containerMs: 10, containerJitterMs: 0, navigationMs: 0, navigationJitterMs: 0, closeMs: 0, closeJitterMs: 0, commandMs: 10, commandJitterMs: 0, actionMs: 0, actionJitterMs: 0, hotbarMs: 0, hotbarJitterMs: 0 };
	const start = await remote.collectOrders({ itemId: target.itemId, name: target.name, tooltip: target.tooltip }, timing);
	assert.equal(start.running, true);
	const conflict = await server.dispatch('sell-start', { id: randomUUID() });
	assert.equal(conflict.status, 409);
	await server.orders.settled();
	const status = await remote.orderStatus();
	assert.equal(status.collected, 128); assert.equal(status.phase, 'complete');
	assert.equal(pushed.collected, 128); assert.equal(pushed.running, false);
	remote.close();
	const restored = createRemote({ baseUrl, password: 'foobar' }); t.after(() => restored.close());
	await restored.connect({ onOrders(value) { pushed = value; } });
	assert.equal(pushed.id, start.id); assert.equal(pushed.phase, 'complete');
});
