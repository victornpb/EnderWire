import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGateway } from '../src/server/api/server.js';
import { createSellService } from '../src/server/api/sell-service.js';
import { appendSellActivity } from '../src/server/api/sell-directives.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';
import { fixture } from './fixture.js';

const selection = { itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate) { const end = Date.now() + 12000; while (!predicate()) { if (Date.now() > end) throw new Error('Timed out waiting for Node auto sell'); await pause(10); } }
async function setup(t, { sellPreferences, sellImmediately = false, recordMarket = false, delayEnable = false, delayCarriedReturn = 0, unlockedFirstPage = false, returnToAuction = false, personalPrice = '$ 45K (+$ 900 tax)', personalCapacity = 2, existingListing = true } = {}) {
	const state = fixture(); state.enabled = true; state.sequence = 0;
	Object.assign(state.screen, { interactive: false, gameplay: true, inventory: true });
	Object.assign(state.inventory[9], { itemId: 'minecraft:deepslate', stackKey: 'deepslate64', maxStackSize: 64, tooltip: ['Deepslate'], name: 'Deepslate', count: 64, fingerprint: 'deepslate64' });
	const listeners = new Set();
	const game = { state, full: true, calls: [], listeners };
	const playerSlots = state.screen.slots;
	const ownSlot = (slot, itemId, name, tooltip = [name], count = 1) => ({ slot, itemId, name, tooltip, count, fingerprint: itemId + '-' + slot });
	const personalListings = [];
	if (existingListing) personalListings.push(ownSlot(0, 'minecraft:deepslate', 'Deepslate', ['Deepslate', personalPrice, 'Time Left:', '23h 58m'], 64));
	function menu(title, slots) { Object.assign(state.screen, { title, slots, generation: state.screen.generation + 1, interactive: true, gameplay: false, inventory: false }); }
	function auctionHome() { menu('Auction (Page 1)', [ownSlot(0, 'minecraft:chest', 'Your Items')]); }
	const personalTitle = 'Auction -> Your Items';
	function ownPage(second) {
		const slots = Array.from({ length: 54 }, (_, slot) => ownSlot(slot, 'minecraft:air', '', [], 0));
		const empty = slot => ownSlot(slot, 'minecraft:gray_stained_glass_pane', 'List', ['List', 'Click to sell an item']);
		for (let slot = 0; slot < 45; slot++) slots[slot] = !second && unlockedFirstPage ? empty(slot) : ownSlot(slot, 'minecraft:red_stained_glass_pane', 'Locked');
		if (second) {
			slots[0] = empty(0);
			slots[45] = ownSlot(45, 'minecraft:arrow', 'Previous Page');
		} else {
			for (let slot = 0; slot < personalCapacity; slot++) {
				const listing = personalListings[slot];
				slots[slot] = listing ? { ...listing, slot, fingerprint: listing.itemId + '-' + slot } : empty(slot);
			}
		}
		slots[53] = ownSlot(53, 'minecraft:arrow', 'Next Page');
		menu(personalTitle, slots);
	}
	function publish() { state.sequence = (state.sequence || 0) + 1; for (const listener of listeners) listener(structuredClone(state)); }
	game.chat = text => { state.chat.push({ id: state.chat.at(-1).id + 1, kind: 'system', text }); publish(); };
	game.purchase = (name, price, text = 'Buyer bought your ' + name + ' for $ ' + price) => {
		const index = personalListings.findIndex(item => item.name === name);
		assert.notEqual(index, -1);
		personalListings.splice(index, 1);
		game.chat(text);
	};
	const server = createGateway({ password: 'foobar', recordMarket, sellPreferences,
		async bridge(path, method, body) {
			game.calls.push({ path, body, at: Date.now() });
			if (path === '/state') return { status: 200, body: structuredClone(state) };
			if (path === '/enable') state.enabled = true;
			if (path === '/stop') { state.enabled = false; state.controlEpoch++; }
			if (path === '/action') {
				if (body.action === 'open-inventory') Object.assign(state.screen, { title: 'Inventory', interactive: true, gameplay: false, inventory: true });
				if (body.action === 'close-screen') {
					const reopen = state.screen.title === personalTitle && returnToAuction;
					if (reopen === true) auctionHome();
					else if (state.screen.carried.count && delayCarriedReturn) {
						const returning = { ...state.screen.carried };
						setTimeout(() => {
							const slot = state.inventory.findIndex(item => !item.count && item.index < 36);
							state.inventory[slot] = { ...returning, index: slot, ...(slot < 9 ? { hotbarIndex: slot } : {}) };
							state.screen.carried = { count: 0, itemId: 'minecraft:air', name: '', tooltip: [], fingerprint: 'cursor-empty' };
							Object.assign(state.screen, { title: 'Game', interactive: false, gameplay: true, slots: playerSlots });
							publish();
						}, delayCarriedReturn);
					} else {
						if (state.screen.carried.count) {
							const slot = state.inventory.findIndex(item => !item.count && item.index < 36);
							state.inventory[slot] = { ...state.screen.carried, index: slot, ...(slot < 9 ? { hotbarIndex: slot } : {}) };
							state.screen.carried = { count: 0, itemId: 'minecraft:air', name: '', tooltip: [], fingerprint: 'cursor-empty' };
						}
						Object.assign(state.screen, { title: 'Game', interactive: false, gameplay: true, slots: playerSlots });
						if (reopen) setTimeout(() => { auctionHome(); publish(); }, reopen);
					}
				}
				if (body.action === 'container-input') {
					for (const entry of body.expect || []) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
					const click = body.clicks[0]; const sourceIndex = state.screen.slots[click.slot].inventoryIndex;
					if (state.screen.title === 'Auction (Page 1)' && click.slot === 0) {
						ownPage(false);
					} else if (state.screen.title === personalTitle && click.slot === 53) {
						assert.equal(state.screen.slots[45].count, 0, 'The scanner should stop on the first page with locked slots');
						ownPage(true);
					} else {
						const source = state.inventory[sourceIndex]; const destination = state.inventory[click.button];
						state.inventory[click.button] = { ...source, index: click.button, hotbarIndex: click.button };
						state.inventory[sourceIndex] = { ...destination, index: sourceIndex };
					}
				}
				if (body.action === 'select-hotbar') state.player.selectedSlot = body.slot;
				if (body.action === 'command') {
					for (const entry of body.expect) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
					if (body.text === 'ah') auctionHome();
					else {
						const item = state.inventory[state.player.selectedSlot];
						assert.equal(body.text, item.name === 'Anvil' ? 'ah sell 1k' : 'ah sell 45k');
						if (game.full) game.chat('You have too many listed items');
						else {
							personalListings.push(ownSlot(1, item.itemId, item.name, [...item.tooltip, '$ ' + body.text.slice(8)], item.count));
							game.chat('You listed ' + item.count + ' ' + item.name + ' for $ ' + body.text.slice(8).toUpperCase() + ' (+$ 20 tax)');
							Object.assign(item, { count: 0, fingerprint: 'empty' });
							if (sellImmediately) game.purchase(item.name, body.text.slice(8).toUpperCase());
						}
					}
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
	return { ...game, ownPage, publish, server, baseUrl: `http://127.0.0.1:${server.address().port}`, chat: game.chat, setFull(value) { game.full = value; } };
}

test('Node continues selling with every browser disconnected and restores the result on reconnect', async t => {
	const game = await setup(t);
	let status;
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	await remote.connect({ onSell: value => { status = value; } });
	const start = await remote.startSell({ selection, form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 }, timing: fastTiming });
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
	const timing = { ...defaultSellTiming, containerMs: 0, containerJitterMs: 0, navigationMs: 0, navigationJitterMs: 0, closeMs: 0, closeJitterMs: 0, commandMs: 0, commandJitterMs: 0, actionMs: 0, actionJitterMs: 0, hotbarMs: 0, hotbarJitterMs: 0, listingMs: 0, listingJitterMs: 0 };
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

const fastTiming = { ...defaultSellTiming, containerMs: 0, containerJitterMs: 0, navigationMs: 0, navigationJitterMs: 0, closeMs: 0, closeJitterMs: 0, commandMs: 0, commandJitterMs: 0, actionMs: 0, actionJitterMs: 0, hotbarMs: 0, hotbarJitterMs: 0, listingMs: 0, listingJitterMs: 0, purchaseMs: 0, purchaseJitterMs: 0 };
function configureDirectives(game, { deepslate = 2, anvils = 2, total = 2, borrow = false, inspect = false, inspectOnStart = inspect, inspectOnRelist = inspect, inspectOnMismatch = false } = {}) {
	for (let index = 10; index < 9 + deepslate; index++) Object.assign(game.state.inventory[index], game.state.inventory[9], { index });
	for (let index = 20; index < 20 + anvils; index++) Object.assign(game.state.inventory[index], { itemId: 'minecraft:anvil', name: 'Anvil', tooltip: ['Anvil'], maxStackSize: 64, count: 1, fingerprint: 'anvil' });
	game.setFull(false);
	game.publish();
	return { directives: [
		{ id: 'deepslate', selection: game.state.inventory[9], form: { price: '45k', tax: 2, basis: 'before', stackSize: 64 }, slots: 1, enabled: true },
		{ id: 'anvil', selection: game.state.inventory[20], form: { price: '1k', tax: 2, basis: 'before', stackSize: 1 }, slots: 1, enabled: true }
	], settings: { total, borrow, inspectOnStart, inspectOnRelist, inspectOnMismatch, hotbarMode: 'swap' }, timing: fastTiming };
}

test('directive totals survive fresh starts, completion, settings saves and service recreation', async t => {
	let saved;
	const preferences = { read: () => structuredClone(saved), save: value => { saved = structuredClone(value); } };
	const game = await setup(t, { sellPreferences: preferences, existingListing: false });
	const config = configureDirectives(game, { anvils: 0 });
	config.directives = [{ ...structuredClone(config.directives[0]), slots: 2 }];
	config.settings.runLimit = { mode: 'listings', value: 1 };
	for (const listed of [1, 2]) {
		await game.server.sell.start({ ...config, id: randomUUID() });
		await game.server.sell.settled();
		assert.equal(game.server.sell.snapshot().listed, 1);
		assert.equal(game.server.sell.snapshot().completionReason, 'listings');
		assert.equal(game.server.sell.snapshot().activity.at(-1).kind, 'run-complete');
		assert.ok(game.server.sell.snapshot().activity.every(step => !['working', 'queued'].includes(step.status)));
		assert.equal(game.server.sell.snapshot().directiveStatus.deepslate.listed, listed);
		assert.equal(saved.lastJob, null);
		game.server.sell.configure(config);
		assert.equal(createSellService({ preferences }).snapshot().directiveStatus.deepslate.listed, listed);
	}
});

test('disabled directives can be edited and deleted while another directive is running', async t => {
	const game = await setup(t);
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	await remote.connect();
	const config = configureDirectives(game, { total: 1 });
	const [deepslate, anvil] = config.directives;
	anvil.enabled = false;
	const started = await remote.startSell(config);
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'waiting-slots' || status().phase === 'full');
	const change = (id, replacement) => remote.configureSell({ disabledDirective: { jobId: started.id, id, replacement } });
	await assert.rejects(change(deepslate.id, null), /Only disabled directives/);
	await change(anvil.id, { ...anvil, form: { ...anvil.form, price: '2k' } });
	assert.equal(status().directives.find(item => item.id === anvil.id).form.price, '2k');
	await change(anvil.id, null);
	assert.deepEqual(status().directives.map(item => item.id), [deepslate.id]);
	assert.equal(status().running, true);
});

test('the global empty-slots hotbar policy applies to every sell directive', async t => {
	const game = await setup(t);
	const config = configureDirectives(game);
	for (const item of game.state.inventory.slice(0, 9)) Object.assign(item, { itemId: 'minecraft:stone', name: 'Stone', count: 64, tooltip: ['Stone'] });
	game.publish();
	config.settings.hotbarMode = 'empty';
	await game.server.sell.start({ ...config, id: randomUUID() });
	await game.server.sell.settled();
	const status = game.server.sell.snapshot();
	assert.equal(status.listed, 0);
	assert.equal(status.directiveStatus.deepslate.reason, 'hotbar-full');
	assert.equal(status.directiveStatus.anvil.reason, 'hotbar-full');
	assert.ok(status.directives.every(item => !Object.hasOwn(item.form, 'hotbarMode')));
});

for (const prepared of [false, true]) {
	test(`a six-stack listing round ${prepared ? 'uses the prepared hotbar without opening inventory' : 'stages the hotbar with one inventory visit'}`, async t => {
		const game = await setup(t);
		const config = configureDirectives(game, { deepslate: 6, total: 6 });
		config.directives = [{ ...config.directives[0], slots: 6, selection: { ...config.directives[0].selection } }];
		if (prepared) {
			for (let index = 0; index < 6; index++) {
				Object.assign(game.state.inventory[index], game.state.inventory[9 + index], { index });
				Object.assign(game.state.inventory[9 + index], { itemId: 'minecraft:air', count: 0 });
			}
			game.publish();
		}
		const snapshots = [];
		t.after(game.server.sell.subscribe(status => snapshots.push(status)));
		await game.server.sell.start({ ...config, id: randomUUID() });
		await game.server.sell.settled();
		const status = game.server.sell.snapshot();
		assert.equal(status.listed, 6);
		const calls = game.calls.map(call => call.body?.action);
		assert.equal(calls.filter(action => action === 'open-inventory').length, prepared ? 0 : 1);
		assert.equal(calls.filter(action => action === 'close-screen').length, prepared ? 0 : 1);
		assert.deepEqual(status.activity.map(step => step.kind), prepared
			? ['listing-batch', 'run-complete']
			: ['inventory-open', 'stage-hotbar', 'inventory-close', 'listing-batch', 'run-complete']);
		const batch = status.activity.find(step => step.kind === 'listing-batch');
		assert.deepEqual(batch.progress, { current: 6, total: 6 });
		const firstSlot = game.calls.find(call => call.body?.action === 'select-hotbar').body.slot;
		assert.ok(snapshots.some(snapshot => snapshot.activity.some(step => step.id === batch.id
			&& step.progress?.phase === 'selecting' && step.progress.slot === firstSlot)));
		assert.ok(snapshots.some(snapshot => snapshot.activity.some(step => step.id === batch.id
			&& step.progress?.phase === 'listing' && step.price === 45000)));
	});
}

test('each managed sale replenishes its own allocation after its item sells', async t => {
	const game = await setup(t, { existingListing: false });
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	await remote.connect();
	const started = await remote.startSell(configureDirectives(game));
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full' && status().listed === 2);
	await remote.toggleSell(started.id, 'anvil', false);
	game.purchase('Anvil', '1K');
	await waitFor(() => status().auction.used === 1);
	assert.equal(status().auction.scanned, false);
	assert.equal(game.calls.some(call => call.body?.text === 'ah'), false);
	assert.equal(status().directiveStatus.deepslate.listed, 1);
	assert.equal(status().directiveStatus.anvil.listed, 1);
	assert.equal(status().directiveStatus.anvil.soldAmount, 1000);
	assert.equal(status().directiveStatus.deepslate.soldAmount, 0);
	await remote.toggleSell(started.id, 'anvil', true);
	await waitFor(() => status().directiveStatus.anvil.listed === 2);
	const anvilActivity = status().activity.filter(step => step.directiveId === 'anvil');
	assert.deepEqual(anvilActivity.filter(step => ['listing-batch', 'purchase'].includes(step.kind)).map(step => [step.kind, step.status]), [
		['listing-batch', 'completed'], ['purchase', 'completed'], ['listing-batch', 'completed']
	]);
	assert.equal(new Set(anvilActivity.map(step => step.id)).size, anvilActivity.length);
	assert.equal(status().activity.filter(step => step.directiveId === 'deepslate' && step.kind === 'listing-batch').length, 1);
	assert.equal(status().directiveStatus.deepslate.listed, 1);
	game.purchase('Deepslate', '45K');
	await game.server.sell.settled();
	assert.equal(status().directiveStatus.deepslate.listed, 2);
	assert.equal(status().phase, 'complete');
});

for (const [name, relistThreshold, expected] of [['default', null, 2], ['custom', 3, 3]]) {
	test(`a four-slot directive waits for its ${name} relist threshold`, async t => {
		const game = await setup(t, { personalCapacity: 4, existingListing: false });
		const config = configureDirectives(game, { deepslate: 8, anvils: 0, total: 4 });
		config.directives = [{ ...config.directives[0], slots: 4, relistThreshold }];
		config.timing = { ...fastTiming, purchaseMs: 150 };
		await game.server.sell.start({ ...config, id: randomUUID() });
		const status = () => game.server.sell.snapshot();
		await waitFor(() => status().phase === 'full' && status().listed === 4);
		for (let sales = 1; sales < expected; sales++) {
			game.purchase('Deepslate', '45K');
			await waitFor(() => status().phase === 'waiting-slots' && status().auction.uncertain === sales);
			assert.equal(status().countdown, null);
			assert.deepEqual(status().activity.find(step => step.status === 'working')?.progress, { current: sales, total: expected });
			assert.equal(status().listed, 4);
		}
		// A single prepared stack forces the refill to continue across hotbar batches.
		const prepared = game.state.inventory.find(item => item.index >= 9 && item.count === 64 && item.itemId === 'minecraft:deepslate');
		const hotbar = game.state.inventory.find(item => item.index < 9 && !item.count);
		Object.assign(hotbar, prepared, { index: hotbar.index });
		Object.assign(prepared, { itemId: 'minecraft:air', count: 0 });
		game.publish();
		game.purchase('Deepslate', '45K');
		await waitFor(() => status().phase === 'relist-delay' && status().countdown?.kind === 'purchase');
		await waitFor(() => status().phase === 'full' && status().listed === 4 + expected);
		assert.equal(status().auction.used, 4);
	});
}

test('a directive can use a completed directive allocation when borrowing is enabled', async t => {
	const game = await setup(t, { existingListing: false });
	const config = configureDirectives(game, { deepslate: 3, anvils: 1, total: 2, borrow: true });
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full' && status().listed === 2);
	game.purchase('Anvil', '1K');
	await waitFor(() => status().phase === 'full' && status().listed === 3);
	assert.equal(status().directiveStatus.deepslate.occupied, 2);
	assert.equal(status().directiveStatus.anvil.phase, 'complete');
});

test('checking Your Items counts active and empty slots, skips Locked, and guards the chest click', async t => {
	const game = await setup(t);
	const config = configureDirectives(game, { anvils: 2, total: 3, borrow: true, inspect: true });
	const snapshots = [];
	const unsubscribe = game.server.sell.subscribe(status => snapshots.push(status));
	t.after(unsubscribe);
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full' && status().auction?.empty === 0);
	assert.equal(status().auction.used, 2);
	const scan = status().activity[0];
	assert.equal(scan.kind, 'inspect');
	assert.equal(scan.status, 'completed');
	assert.ok(snapshots.some(snapshot => snapshot.phase === 'checking-auction'
		&& snapshot.activity[0]?.id === scan.id && snapshot.activity[0].status === 'working'));
	assert.ok(snapshots.some(snapshot => snapshot.activity.some(step => step.kind === 'listing-batch'
		&& step.directiveId === 'anvil' && step.progress?.phase === 'selecting')));
	assert.equal(status().auction.free, 0);
	assert.equal(status().directiveStatus.deepslate.occupied, 1);
	assert.equal(status().directiveStatus.deepslate.listed, 0);
	assert.equal(status().directiveStatus.anvil.listed, 1);
	assert.deepEqual(status().auction.items.map(item => item.name), ['Deepslate', 'Anvil']);
	assert.deepEqual(status().auction.items.map(item => item.price), [45000, 1000]);
	assert.deepEqual(game.calls.filter(call => call.body?.action === 'command').map(call => call.body.text), ['ah', 'ah sell 1k']);
	assert.equal(game.calls.some(call => call.body?.clicks?.[0]?.slot === 53), false);
});

test('Your Items opens once per listing round and refreshes after a slot wait', async t => {
	const game = await setup(t, { personalCapacity: 3 });
	const config = configureDirectives(game, { anvils: 3, total: 3, inspect: true });
	config.directives[1].slots = 2;
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	const commands = () => game.calls.filter(call => call.body?.action === 'command').map(call => call.body.text);
	await waitFor(() => status().phase === 'full' && status().listed === 2);
	assert.deepEqual(commands(), ['ah', 'ah sell 1k', 'ah sell 1k']);
	game.purchase('Anvil', '1K');
	await waitFor(() => status().phase === 'full' && status().listed === 3);
	assert.deepEqual(commands(), ['ah', 'ah sell 1k', 'ah sell 1k', 'ah', 'ah sell 1k']);
});

test('a purchase arriving with listing confirmation updates the listing step', async t => {
	const game = await setup(t, { sellImmediately: true, existingListing: false, personalCapacity: 1 });
	const config = configureDirectives(game, { deepslate: 2, anvils: 0, total: 1 });
	config.directives = [config.directives[0]];
	const listingUpdates = [];
	t.after(game.server.sell.subscribe(status => {
		if (status.phase === 'listing' && status.listed === 1) listingUpdates.push(status.auction.uncertain);
	}));
	await game.server.sell.start({ ...config, id: randomUUID() });
	await game.server.sell.settled();
	assert.equal(listingUpdates[0], 1);
	assert.equal(game.server.sell.snapshot().listed, 2);
	assert.equal(game.server.sell.snapshot().directiveStatus.deepslate.soldAmount, 90000);
});

test('an auction payout checks actual slots before starting the relist cooldown', async t => {
	const game = await setup(t, { existingListing: false, personalCapacity: 1 });
	const config = configureDirectives(game, { deepslate: 2, anvils: 0, total: 1, inspectOnMismatch: true });
	config.directives = [config.directives[0]];
	config.timing = { ...fastTiming, purchaseMs: 200 };
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full' && status().listed === 1);
	game.purchase('Deepslate', '45K', 'You earned $ 17.6K from auction');
	await waitFor(() => status().phase === 'relist-delay');
	assert.equal(status().auction.free, 1);
	assert.equal(status().directiveStatus.deepslate.soldAmount, 0);
	await waitFor(() => status().listed === 2);
});

test('sales update tracked slots over the socket during the relist countdown', async t => {
	const game = await setup(t, { personalCapacity: 3 });
	const config = configureDirectives(game, { anvils: 4, total: 3, inspect: true });
	config.directives[1].slots = 2;
	config.timing = { ...fastTiming, purchaseMs: 60000 };
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	let status;
	await remote.connect({ onSell: value => { status = value; } });
	const started = await remote.startSell(config);
	await waitFor(() => status.phase === 'full' && status.listed === 2);

	game.purchase('Anvil', '1K');
	await waitFor(() => status.countdown?.kind === 'purchase' && status.auction.uncertain === 1);
	const { endsAt } = status.countdown;
	game.purchase('Anvil', '1K');
	await waitFor(() => status.auction.uncertain === 2);
	assert.equal(status.countdown.endsAt, endsAt);
	assert.equal(status.auction.items.filter(item => item.sold).length, 2);
	assert.equal(status.auction.free, 0);

	await remote.refreshSellAuction({ jobId: started.id });
	await waitFor(() => status.countdown?.kind === 'purchase' && status.auction.free === 2);
	assert.equal(status.auction.uncertain, 0);
	assert.equal(status.countdown.endsAt, endsAt);
	assert.equal(status.listed, 2);
});

test('skipping the relist cooldown immediately relists without skipping future cooldowns', async t => {
	const game = await setup(t, { personalCapacity: 3 });
	const config = configureDirectives(game, { anvils: 4, total: 3, inspect: true });
	config.directives[1].slots = 2;
	config.timing = { ...fastTiming, purchaseMs: 60000 };
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	let status;
	await remote.connect({ onSell: value => { status = value; } });
	const started = await remote.startSell(config);
	await waitFor(() => status.phase === 'full' && status.listed === 2);

	game.purchase('Anvil', '1K');
	await waitFor(() => status.countdown?.kind === 'purchase');

	const skipped = await remote.skipSellCooldown(started.id);
	assert.equal(skipped.countdown, null);
	await waitFor(() => status.listed === 3 && status.phase === 'full');
	assert.ok(status.activity.some(step => step.kind === 'relist-delay' && step.status === 'skipped'));

	game.purchase('Anvil', '1K');
	await waitFor(() => status.countdown?.kind === 'purchase');
	assert.equal(status.listed, 3);
});

test('successive purchases share one activity even with an upcoming step', () => {
	const purchase = { directiveId: 'deepslate', status: 'completed' };
	let activity = appendSellActivity([], 'purchase', purchase);
	activity = appendSellActivity(activity, 'relist-delay', { status: 'queued' });
	activity = appendSellActivity(activity, 'purchase', { ...purchase, directiveId: 'anvil' });
	assert.deepEqual(activity, [
		{ id: 1, kind: 'purchase', directiveId: null, count: 2, status: 'completed' },
		{ id: 2, kind: 'relist-delay', status: 'queued' }
	]);
	activity = appendSellActivity(activity, 'list', { status: 'completed' });
	activity = appendSellActivity(activity, 'purchase', purchase);
	assert.deepEqual(activity.map(step => step.kind), ['purchase', 'list', 'purchase', 'relist-delay']);
});
test('refreshing auction slots scans Your Items without starting a sell job', async t => {
	const game = await setup(t);
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	const { settings, timing } = configureDirectives(game, { total: 3 });
	const result = await remote.refreshSellAuction({ session: game.state.session, settings, timing });
	assert.equal(result.refreshingAuction, true);
	assert.deepEqual(result.activity, [{ id: 1, kind: 'inspect', status: 'working' }]);
	await game.server.sell.settled();
	const status = game.server.sell.snapshot();
	assert.equal(status.phase, 'idle');
	assert.equal(status.refreshingAuction, false);
	assert.equal(status.auctionError, '');
	assert.deepEqual(status.activity, [{ id: 1, kind: 'inspect', status: 'completed' }]);
	assert.equal(status.auction.used, 1);
	assert.equal(status.auction.free, 1);
	assert.deepEqual(game.calls.filter(call => call.body?.action === 'command').map(call => call.body.text), ['ah']);
	assert.equal(game.state.screen.gameplay, true);
});

test('refreshing auction slots wakes a waiting sell job with automatic inspection disabled', async t => {
	const game = await setup(t);
	const config = configureDirectives(game, { total: 3 });
	game.setFull(true);
	const remote = createRemote({ baseUrl: game.baseUrl, password: 'foobar' });
	await remote.connect();
	t.after(() => remote.close());
	const result = await remote.startSell(config);
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full');
	assert.equal(status().auction.scanned, false);
	const steps = () => status().activity.filter(step => step.directiveId === 'deepslate');
	assert.equal(steps().find(step => step.kind === 'listing-batch').status, 'skipped');
	const wait = steps().find(step => step.kind === 'wait-slot');
	assert.equal(wait.status, 'working');
	await remote.refreshSellAuction({ jobId: result.id });
	await waitFor(() => status().phase === 'full' && status().auction.scanned);
	assert.equal(status().running, true);
	assert.equal(status().refreshingAuction, false);
	assert.deepEqual(steps().find(step => step.id === wait.id), { ...wait, status: 'skipped' });
	assert.equal(game.calls.filter(call => call.body?.text === 'ah').length, 1);
});

test('Your Items advances only after a fully unlocked page and handles a title without a page number', async t => {
	const game = await setup(t, { unlockedFirstPage: true });
	const config = configureDirectives(game, { total: 3, inspect: true });
	game.setFull(true);
	game.ownPage(true);
	game.publish();
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full');
	assert.equal(status().auction.empty, 45);
	assert.equal(status().auction.used, 1);
	assert.equal(game.calls.filter(call => call.body?.clicks?.[0]?.slot === 53).length, 1);
});

test('Your Items continues when closing a personal page opens the Auction House', async t => {
	const game = await setup(t, { returnToAuction: 150 });
	const config = configureDirectives(game, { deepslate: 1, anvils: 1, total: 2, inspect: true });
	await game.server.sell.start({ ...config, id: randomUUID() });
	await waitFor(() => game.server.sell.snapshot().listed === 1);
	const actions = game.calls.filter(call => call.path === '/action').map(call => call.body.text || call.body.action);
	assert.deepEqual(actions.slice(0, 5), ['ah', 'container-input', 'close-screen', 'close-screen', 'open-inventory']);
	assert.ok(actions.includes('ah sell 1k'));
});

test('Your Items uses container, navigation, and close delays', async t => {
	const game = await setup(t, { unlockedFirstPage: true, returnToAuction: true });
	const config = configureDirectives(game, { total: 3, inspect: true });
	game.setFull(true);
	config.timing = { ...fastTiming, containerMs: 50, navigationMs: 50, closeMs: 50, commandMs: 50 };
	const countdowns = [];
	const unsubscribe = game.server.sell.subscribe(({ phase, countdown }) => {
		if (phase === 'checking-auction' && countdown) countdowns.push(countdown);
	});
	t.after(unsubscribe);
	await game.server.sell.start({ ...config, id: randomUUID() });
	await waitFor(() => game.server.sell.snapshot().phase === 'full');
	const actions = game.calls.filter(call => call.path === '/action');
	assert.deepEqual(actions.slice(0, 5).map(call => call.body.text || call.body.action), ['ah', 'container-input', 'container-input', 'close-screen', 'close-screen']);
	assert.deepEqual(countdowns.map(({ kind, durationMs }) => [kind, durationMs]), [
		['command', 50], ['container', 50], ['navigation', 50], ['container', 50],
		['navigation', 50], ['container', 50], ['close', 50], ['close', 50]
	]);
});

test('Your Items ignores tooltip prices and sends the price from the directive', async t => {
	const game = await setup(t, { personalPrice: '$ price pending' });
	const config = configureDirectives(game, { total: 2, inspect: true });
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	await waitFor(() => status().phase === 'full' && status().listed === 1);
	assert.equal(status().directiveStatus.deepslate.occupied, 1);
	assert.equal(status().auction.items[0].price, null);
	assert.equal(status().directiveStatus.anvil.listed, 1);
	assert.equal(game.calls.find(call => call.body?.text?.startsWith('ah sell')).body.text, 'ah sell 1k');
});

test('resuming managed directives waits for a carried stack to return before inspecting Your Items', async t => {
	const game = await setup(t, { existingListing: false, delayCarriedReturn: 30 });
	const config = configureDirectives(game, { deepslate: 1, anvils: 1, total: 2, inspect: true });
	game.setFull(true);
	const started = await game.server.sell.start({ ...config, id: randomUUID() });
	await waitFor(() => game.server.sell.snapshot().phase === 'full');
	await game.server.dispatch('stop', {});
	await game.server.sell.settled();

	// Leave the anvil stack carried on the cursor in an open inventory before resuming.
	game.setFull(false);
	const carriedAnvil = { ...game.state.inventory[20] };
	delete carriedAnvil.index;
	Object.assign(game.state.inventory[20], { count: 0, itemId: 'minecraft:air', name: '', tooltip: [], fingerprint: 'empty' });
	Object.assign(game.state.screen, { title: 'Inventory', interactive: true, gameplay: false, inventory: true, generation: game.state.screen.generation + 1, carried: carriedAnvil });
	game.publish();

	await game.server.sell.resume({ id: randomUUID(), jobId: started.id });
	await game.server.sell.settled();
	const status = game.server.sell.snapshot();
	assert.equal(status.phase, 'complete');
	assert.equal(status.error, '');
	assert.equal(status.listed, 2);
	assert.equal(status.directiveStatus.anvil.listed, 1);
	assert.equal(game.state.screen.carried.count, 0);
});

test('inspectOnStart scans only once at startup and relists from guessed state without scanning again', async t => {
	const game = await setup(t, { personalCapacity: 3 });
	const config = configureDirectives(game, { anvils: 3, total: 3, inspectOnStart: true, inspectOnRelist: false, inspectOnMismatch: false });
	config.directives[1].slots = 2;
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	const commands = () => game.calls.filter(call => call.body?.action === 'command').map(call => call.body.text);
	await waitFor(() => status().phase === 'full' && status().listed === 2);
	assert.deepEqual(commands(), ['ah', 'ah sell 1k', 'ah sell 1k']);
	game.purchase('Anvil', '1K');
	await waitFor(() => status().phase === 'full' && status().listed === 3);
	assert.deepEqual(commands(), ['ah', 'ah sell 1k', 'ah sell 1k', 'ah sell 1k']);
});

test('inspectOnMismatch resyncs Your Items when the server unexpectedly reports too many listed items', async t => {
	const game = await setup(t, { personalCapacity: 2, existingListing: true });
	const config = configureDirectives(game, { deepslate: 0, anvils: 2, total: 2, inspectOnStart: false, inspectOnRelist: false, inspectOnMismatch: true });
	config.directives = [config.directives[1]];
	config.directives[0].slots = 2;
	game.setFull(true);
	await game.server.sell.start({ ...config, id: randomUUID() });
	const status = () => game.server.sell.snapshot();
	const commands = () => game.calls.filter(call => call.body?.action === 'command').map(call => call.body.text);
	// First ah sell hits "too many listed items", triggering one Your Items resync; still full does not loop.
	await waitFor(() => status().phase === 'full' && status().auction?.scanned === true);
	assert.equal(commands().filter(text => text === 'ah').length, 1);
	assert.equal(status().auction.used, 1);
	assert.equal(status().auction.empty, 1);
});
