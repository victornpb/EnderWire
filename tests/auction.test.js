import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSellTiming, validateSellTiming } from '../src/server/shared/sell-timing.js';
import { fixture } from './fixture.js';
import { parsePrice, calculateAuctionPrice, matchesAuctionStack, matchesAuctionItem, countAuctionStacks, auctionChat, formatAuctionPrice } from '../src/server/shared/auction.js';
import { runAutoSell } from '../src/server/api/auto-sell.js';

const stack = { stackKey: 'deepslate', maxStackSize: 64, itemId: 'minecraft:deepslate', name: 'Deepslate', count: 64, fingerprint: 'deepslate-64', iconKey: 'deepslate', tooltip: ['Deepslate'] };
const pause = () => new Promise(resolve => setTimeout(resolve, 10));
function simulation(indices, onSell) {
	const state = fixture(); state.protocolVersion = 9; state.enabled = true;
	state.screen = { ...state.screen, interactive: false, inventory: true, gameplay: true, title: 'Game' };
	for (const item of state.inventory) Object.assign(item, { count: 0, itemId: 'minecraft:air', name: '', fingerprint: 'empty' });
	for (const index of indices) Object.assign(state.inventory[index], stack);
	const listeners = new Set(); const calls = []; const delays = [];
	function publish() { state.sequence = (state.sequence || 0) + 1; for (const listener of listeners) listener(state); }
	function chat(text, kind = 'system') { state.chat.push({ id: state.chat.at(-1).id + 1, kind, text }); publish(); }
	function sold(slot) { state.inventory[slot] = { index: slot, count: 0, itemId: 'minecraft:air', name: '', fingerprint: 'empty' }; chat('You listed 64 Deepslate for $ 45K (+$ 900 tax)'); }
	const remote = {
		async state() { return state; },
		subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
		async action(snapshot, action, fields) {
			for (const entry of fields.expect || []) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
			calls.push({ action, ...fields, ...(action === 'command' ? { slot: state.player.selectedSlot } : {}) });
			if (action === 'open-inventory') Object.assign(state.screen, { interactive: true, inventory: true, gameplay: false });
			if (action === 'close-screen') {
				if (state.screen.carried.count) {
					const index = state.inventory.findIndex(item => !item.count && item.index < 36);
					state.inventory[index] = { ...state.screen.carried, index }; state.screen.carried = { count: 0, fingerprint: 'cursor-empty' };
				}
				Object.assign(state.screen, { interactive: false, gameplay: true });
			}
			if (action === 'container-input') {
				assert.equal(state.screen.interactive, true);
				for (const click of fields.clicks) {
					const sourceIndex = state.screen.slots[click.slot].inventoryIndex;
					const item = state.inventory[sourceIndex];
					if (click.input === 'SWAP') {
						const destination = state.inventory[click.button];
						state.inventory[click.button] = { ...item, index: click.button };
						state.inventory[sourceIndex] = { ...destination, index: sourceIndex };
					} else {
						assert.equal(click.input, 'PICKUP');
						const carried = state.screen.carried;
						if (!carried.count) { const taken = click.button ? Math.ceil(item.count / 2) : item.count; state.screen.carried = { ...item, count: taken }; item.count -= taken; }
						else {
							const amount = Math.min(carried.count, 64 - item.count, click.button === 1 ? 1 : 64);
							if (!item.count) Object.assign(item, carried, { index: sourceIndex, count: 0 });
							item.count += amount; carried.count -= amount;
						}
						item.fingerprint = item.count ? 'deepslate-' + item.count : 'empty';
						state.screen.carried.fingerprint = state.screen.carried.count ? 'deepslate-' + state.screen.carried.count : 'cursor-empty';
					}
				}
			}
			if (action === 'container-input') state.screen.stateId++;
			if (action === 'select-hotbar') state.player.selectedSlot = fields.slot;
			if (action === 'command') {
				assert.equal(state.screen.gameplay, true); assert.equal(fields.text, 'ah sell 45k');
				const slot = state.player.selectedSlot;
				if (onSell) onSell({ state, calls, chat, sold, slot }); else sold(slot);
			}
			publish();
			return { state, ok: true };
		}
	};
	return { state, calls, delays, chat, publish, remote, listeners, async sleep(ms, signal) { signal?.throwIfAborted(); delays.push(ms); } };
}

test('price form matches before-tax example and reverses after-tax totals', () => {
	assert.deepEqual(calculateAuctionPrice('45k', 2, 'before'), { listed: 45000, tax: 900, final: 45900 });
	assert.deepEqual(calculateAuctionPrice('45.9K', 2, 'after'), { listed: 45000, tax: 900, final: 45900 });
	assert.equal(parsePrice('1.001k'), 1001); assert.equal(parsePrice('1.5m'), 1500000);
	for (const value of ['0', '-1', '1.2', '45,000', 'Infinity', '45k ah sell 1']) assert.throws(() => parsePrice(value));
	assert.throws(() => calculateAuctionPrice('45k', NaN, 'before'));
});

test('exact system chat formats are recognized and player chat is ignored', () => {
	assert.equal(auctionChat({ kind: 'system', text: 'You have too many listed items' }).type, 'full');
	assert.deepEqual(auctionChat({ kind: 'system', text: 'You earned $ 17.6K from auction' }), { type: 'auction-payout' });
	assert.equal(auctionChat({ kind: 'chat', text: 'You earned $ 17.6K from auction' }), null);
	assert.equal(auctionChat({ kind: 'system', text: 'SlimeyBob bought your Deepslate for $ 45K' }).type, 'purchase');
	assert.deepEqual(auctionChat({ kind: 'system', text: 'You listed 64 Deepslate for $ 45K (+$ 900 tax)' }), { type: 'listed', count: 64, name: 'Deepslate' });
	assert.deepEqual(auctionChat({ kind: 'system', text: 'You listed 64 Deepslate for $ 8.8K *(+$ 176 tax)*' }), { type: 'listed', count: 64, name: 'Deepslate' });
	assert.equal(auctionChat({ kind: 'chat', text: 'SlimeyBob bought your Deepslate for $ 45K' }), null);
});

test('fills empty hotbar slots before selling, then refills and preserves unrelated items', async () => {
	const game = simulation(Array.from({ length: 11 }, (_, index) => 9 + index));
	Object.assign(game.state.inventory[0], { itemId: 'minecraft:pickaxe', name: 'Pickaxe', count: 1, fingerprint: 'tool' });
	const result = await runAutoSell({ remote: game.remote, target: stack, price: 45000, hotbarMode: 'empty', sleep: game.sleep, random: () => 0.5 });
	assert.equal(result.listed, 11);
	const firstSale = game.calls.findIndex(call => call.action === 'command');
	assert.deepEqual(game.calls.slice(0, firstSale).filter(call => call.action === 'container-input').map(call => call.clicks[0].button), [1, 2, 3, 4, 5, 6, 7, 8]);
	assert.deepEqual(game.calls.filter(call => call.action === 'command').map(call => call.slot), [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3]);
	assert.equal(game.state.inventory.filter(item => item.fingerprint === 'tool').length, 1);
	assert.ok(game.delays.every(ms => [500, 625, 1750].includes(ms))); assert.equal(game.listeners.size, 0);
});

test('whole-stack matching excludes partial stacks and different tooltip details', async () => {
	const game = simulation([9]);
	Object.assign(game.state.inventory[10], stack, { count: 32, fingerprint: 'deepslate-32' });
	Object.assign(game.state.inventory[11], stack, { fingerprint: 'renamed-deepslate-64', iconKey: 'renamed-deepslate', stackKey: 'renamed', tooltip: ['Deepslate', 'Custom variant'] });
	assert.equal(matchesAuctionStack(game.state.inventory[10], stack), false);
	const result = await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep });
	assert.equal(result.listed, 1); assert.equal(game.state.inventory[10].count, 32); assert.equal(game.state.inventory[11].count, 64);
});

test('a purchase resumes normal listing until another full message actually arrives', async () => {
	let reached; const full = new Promise(resolve => { reached = resolve; }); const phases = [];
	const game = simulation([9, 10], context => { if (context.calls.filter(call => call.action === 'command').length === 1) context.chat('You have too many listed items'); else context.sold(context.slot); });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { phases.push(value.phase); if (value.phase === 'full') reached(); } });
	await full; await pause();
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	game.chat('SlimeyBob bought your Deepslate for $ 45K');
	assert.equal((await running).listed, 2);
	assert.equal(game.calls.filter(call => call.action === 'command').length, 3);
	assert.equal(phases.filter((phase, index) => phase === 'full' && phases[index - 1] !== 'full').length, 1);
});

test('a new actual full message after a successful replacement pauses again', async () => {
	let notify; let full = new Promise(resolve => { notify = resolve; }); let previous;
	const game = simulation([9, 10], context => {
		const count = context.calls.filter(call => call.action === 'command').length;
		if (count === 1 || count === 3) context.chat('You have too many listed items');
		else context.sold(context.slot);
	});
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { if (value.phase === 'full' && previous !== 'full') notify(); previous = value.phase; } });
	await full;
	full = new Promise(resolve => { notify = resolve; });
	game.chat('SlimeyBob bought your Deepslate for $ 45K');
	await full; await pause();
	assert.equal(game.calls.filter(call => call.action === 'command').length, 3);
	game.chat('AnotherBuyer bought your Stone for $ 1K');
	assert.equal((await running).listed, 2);
	assert.equal(game.calls.filter(call => call.action === 'command').length, 4);
});

test('stop interrupts a full-house wait without retrying the sell command', async () => {
	const game = simulation([9], context => context.chat('You have too many listed items'));
	const controller = new AbortController(); let full;
	const reached = new Promise(resolve => { full = resolve; });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, signal: controller.signal, onProgress(value) { if (value.phase === 'full') full(); } });
	const rejected = assert.rejects(running, error => error.name === 'AbortError');
	await reached; controller.abort(); await rejected;
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1); assert.equal(game.listeners.size, 0);
});

test('hotbar staging recovers when an Orders parent replaces the inventory', async () => {
	const game = simulation([9]);
	const action = game.remote.action;
	let reopened = false;
	game.remote.action = async (...args) => {
		const result = await action(...args);
		if (args[1] === 'open-inventory' && !reopened) {
			reopened = true;
			Object.assign(game.state.screen, { inventory: false, title: 'Orders -> Your Orders', generation: 2 });
			game.publish();
		}
		return result;
	};
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 1);
	assert.deepEqual(game.calls.slice(0, 3).map(call => call.action), ['open-inventory', 'close-screen', 'open-inventory']);
});

for (const title of ['Auction House', 'Orders -> Your Orders']) test('hotbar selection closes a late ' + title + ' reopen before listing', async () => {
	const game = simulation([0]);
	const action = game.remote.action;
	let reopened = false;
	game.remote.action = async (state, name, fields) => {
		if (name === 'select-hotbar' && !reopened) {
			reopened = true;
			Object.assign(game.state.screen, { gameplay: false, interactive: true, inventory: false, title, generation: 2, slots: title === 'Auction House' ? [{ itemId: 'minecraft:chest', name: 'Your Items', playerInventory: false }] : [] });
			game.publish();
			throw new Error('Close the current screen before selecting a hotbar slot');
		}
		return action(state, name, fields);
	};
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 1);
	assert.deepEqual(game.calls.map(call => call.action), ['close-screen', 'select-hotbar', 'command']);
});

test('a tool picked up before selling is skipped instead of being listed', async () => {
	const game = simulation([9]);
	const action = game.remote.action;
	game.remote.action = async (...args) => {
		const result = await action(...args);
		if (args[1] === 'select-hotbar') { Object.assign(game.state.inventory[0], { itemId: 'minecraft:pickaxe', name: 'Pickaxe', count: 1, fingerprint: 'picked-up-tool' }); game.publish(); }
		return result;
	};
	await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep });
	assert.equal(game.calls.filter(call => call.action === 'command').length, 0);
});

test('inventory removal alone cannot advance to the next sale without server confirmation', async () => {
	const game = simulation([9, 10], context => { Object.assign(context.state.inventory[context.slot], { count: 0, fingerprint: 'empty' }); });
	const controller = new AbortController(); let awaiting;
	const reached = new Promise(resolve => { awaiting = resolve; });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, signal: controller.signal, onProgress(value) { if (value.phase === 'awaiting') awaiting(); } });
	const rejected = assert.rejects(running, error => error.name === 'AbortError');
	await reached; await pause(); assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	controller.abort(); await rejected;
});

test('a player-session change ends a full-house wait and prevents further dispatch', async () => {
	const game = simulation([9], context => context.chat('You have too many listed items'));
	let full;
	const reached = new Promise(resolve => { full = resolve; });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { if (value.phase === 'full') full(); } });
	const rejected = assert.rejects(running, /connection or controls changed/);
	await reached; game.state.session = 'another-world'; game.publish(); await rejected;
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
});

test('an item replaced between the last Node read and native dispatch fails its atomic guard', async () => {
	const game = simulation([9]);
	const action = game.remote.action;
	game.remote.action = async (...args) => {
		if (args[1] === 'command') Object.assign(game.state.inventory[0], { itemId: 'minecraft:pickaxe', name: 'Pickaxe', count: 1, fingerprint: 'new-tool' });
		return action(...args);
	};
	await assert.rejects(runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep }));
	assert.equal(game.calls.filter(call => call.action === 'command').length, 0);
	assert.equal(game.state.inventory[0].fingerprint, 'new-tool');
});

test('sell prices use shorthand with at most one decimal and totals use that exact amount', () => {
	for (const [amount, expected] of [[45000, '45k'], [2000000, '2m'], [99900, '99.9k'], [123456, '123.5k'], [1234567890, '1.2b'], [999, '999']]) assert.equal(formatAuctionPrice(amount), expected);
	assert.deepEqual(calculateAuctionPrice('123456', 2, 'before'), { listed: 123500, tax: 2470, final: 125970 });
	const after = calculateAuctionPrice('45k', 2, 'after');
	assert.equal(after.listed, 44100); assert.equal(after.final, 44982);
	assert.equal(parsePrice(formatAuctionPrice(after.listed)), after.listed);
});

test('listing confirmation plus full message keeps the confirmed sale and waits for capacity', async () => {
	const game = simulation([9, 10], context => {
		context.sold(context.slot);
		if (context.calls.filter(call => call.action === 'command').length === 1) context.chat('You have too many listed items');
	});
	let reached; const full = new Promise(resolve => { reached = resolve; });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { if (value.phase === 'full') { assert.equal(value.listed, 1); reached(); } } });
	await full; await pause();
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	game.chat('SlimeyBob bought your Deepslate for $ 45K');
	assert.equal((await running).listed, 2);
});

test('full message with changed held stack waits safely and continues with matching inventory', async () => {
	const game = simulation([9, 10], context => {
		if (context.calls.filter(call => call.action === 'command').length === 1) {
			Object.assign(context.state.inventory[context.slot], { itemId: 'minecraft:pickaxe', name: 'Pickaxe', count: 1, fingerprint: 'tool' });
			context.chat('You have too many listed items');
		} else context.sold(context.slot);
	});
	let reached; const full = new Promise(resolve => { reached = resolve; });
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { if (value.phase === 'full') reached(); } });
	await full; await pause();
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	game.chat('SlimeyBob bought your Deepslate for $ 45K');
	assert.equal((await running).listed, 1);
	assert.equal(game.state.inventory[0].fingerprint, 'tool');
});

test('full message completes when no matching stacks remain anywhere in inventory', async () => {
	const phases = [];
	const game = simulation([9], context => {
		Object.assign(context.state.inventory[context.slot], { count: 0, fingerprint: 'empty' });
		context.chat('You have too many listed items');
	});
	await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { phases.push(value); } });
	assert.equal(phases.at(-1).phase, 'complete'); assert.equal(phases.at(-1).remaining, 0);
	assert.equal(game.listeners.size, 0);
});

test('a full-house wait completes if remaining matching inventory is removed', async () => {
	const game = simulation([9, 10], context => context.chat('You have too many listed items'));
	let reached; const full = new Promise(resolve => { reached = resolve; }); const phases = [];
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, onProgress(value) { phases.push(value); if (value.phase === 'full') reached(); } });
	await full;
	for (const item of game.state.inventory) if (item.fingerprint === stack.fingerprint) Object.assign(item, { count: 0, fingerprint: 'empty' });
	game.publish(); await running;
	assert.equal(phases.at(-1).phase, 'complete');
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
});

test('matching hotbar stacks are sold before opening inventory or staging backpack stacks', async () => {
	const game = simulation([0, 1, 2, 3, 4, 5, 6, 7, 9, 10]);
	Object.assign(game.state.inventory[8], { itemId: 'minecraft:pickaxe', count: 1, fingerprint: 'tool' });
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 10);
	const firstPacking = game.calls.findIndex(call => call.action === 'open-inventory');
	assert.equal(game.calls.slice(0, firstPacking).filter(call => call.action === 'command').length, 8);
	assert.equal(game.calls.slice(0, firstPacking).some(call => call.action === 'container-input'), false);
	assert.equal(game.state.inventory[8].fingerprint, 'tool');
});

test('a hotbar containing only matching stacks never opens inventory', async () => {
	const game = simulation([0, 1, 2, 3, 4, 5, 6, 7, 8]);
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 9);
	assert.equal(game.calls.some(call => ['open-inventory', 'container-input', 'close-screen'].includes(call.action)), false);
});

test('a managed hotbar round yields when the auction becomes full after a confirmed listing', async () => {
	const game = simulation([0, 1], ({ sold, slot, chat }) => {
		sold(slot);
		chat('You have too many listed items');
	});
	const result = await runAutoSell({ remote: game.remote, target: stack, price: 45000, listingLimit: 2, sleep: game.sleep });
	assert.deepEqual(result, { listed: 1, collected: 0, full: true });
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	assert.equal(game.state.inventory[1].count, 64);
});

test('timing settings validate each delay and jitter without coercion', () => {
	for (const value of [null, {}, { ...defaultSellTiming, actionMs: -1 }, { ...defaultSellTiming, listingJitterMs: 0.5 }, { ...defaultSellTiming, purchaseMs: '3000' }, { ...defaultSellTiming, responseTimeoutMs: 0 }, { ...defaultSellTiming, extra: 1 }]) assert.throws(() => validateSellTiming(value));
	assert.deepEqual(validateSellTiming(defaultSellTiming), defaultSellTiming);
});

test('separate hotbar and listing delays apply their own configurable randomness', async () => {
	const game = simulation([0, 1]); const countdowns = [];
	const timing = { ...defaultSellTiming, commandMs: 0, commandJitterMs: 0, hotbarMs: 50, hotbarJitterMs: 20, listingMs: 100, listingJitterMs: 40 };
	await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, timing, random: () => 0.5, onProgress(value) { if (value.countdown) countdowns.push(value.countdown); } });
	assert.deepEqual(game.delays, [60, 120, 60, 120]);
	assert.deepEqual(countdowns.map(value => value.kind), ['hotbar', 'listing', 'hotbar', 'listing']);
	assert.ok(countdowns.every(value => Number.isSafeInteger(value.endsAt)));
});

test('purchase reaction countdown blocks replacements and Stop aborts it', async () => {
	const game = simulation([0], context => context.chat('You have too many listed items'));
	const controller = new AbortController(); let full; let waiting; let finishDelay;
	const reachedFull = new Promise(resolve => { full = resolve; });
	const reachedDelay = new Promise(resolve => { waiting = resolve; });
	const timing = { ...defaultSellTiming, containerMs: 0, containerJitterMs: 0, closeMs: 0, closeJitterMs: 0, commandMs: 0, commandJitterMs: 0, actionMs: 0, actionJitterMs: 0, hotbarMs: 0, hotbarJitterMs: 0, listingMs: 0, listingJitterMs: 0, purchaseMs: 5000, purchaseJitterMs: 0 };
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, timing, signal: controller.signal,
		onProgress(value) { if (value.phase === 'full') full(); if (value.countdown?.kind === 'purchase') { assert.ok(value.countdown.durationMs >= 4900); waiting(); } },
		sleep(ms, signal) { return new Promise((resolve, reject) => { finishDelay = resolve; signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }); }
	});
	const rejected = assert.rejects(running, error => error.name === 'AbortError');
	await reachedFull; game.chat('SlimeyBob bought your Deepslate for $ 45K'); await reachedDelay;
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
	controller.abort(); await rejected; finishDelay();
	assert.equal(game.calls.filter(call => call.action === 'command').length, 1);
});

test('container inspection and closing use separate delays from item moves', async () => {
	const game = simulation([9]);
	const timing = { ...defaultSellTiming, containerMs: 800, containerJitterMs: 0, closeMs: 30, closeJitterMs: 0, commandMs: 40, commandJitterMs: 0, actionMs: 20, actionJitterMs: 0, hotbarMs: 20, hotbarJitterMs: 0, listingMs: 40, listingJitterMs: 0 };
	await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, timing });
	assert.deepEqual(game.delays, [800, 20, 30, 20, 40, 40]);
});

test('partial stacks combine into full listings and preserve the remainder', async () => {
	const game = simulation([0]);
	for (const [index, count] of [[9, 20], [10, 30], [11, 25]]) Object.assign(game.state.inventory[index], stack, { count, fingerprint: 'deepslate-' + count });
	assert.equal(countAuctionStacks(game.state.inventory, stack), 2);
	const result = await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep });
	assert.equal(result.listed, 2);
	assert.equal(game.state.inventory.filter(item => matchesAuctionItem(item, stack)).reduce((sum, item) => sum + item.count, 0), 11);
	assert.equal(game.state.screen.carried.count, 0);
	assert.ok(game.calls.some(call => call.clicks?.some(click => click.input === 'PICKUP')));
});

test('insufficient partial items and different tooltip details are left untouched', async () => {
	const game = simulation([0]);
	Object.assign(game.state.inventory[9], stack, { count: 30, fingerprint: 'deepslate-30' });
	Object.assign(game.state.inventory[10], stack, { count: 40, fingerprint: 'renamed-40', iconKey: 'renamed', stackKey: 'renamed', tooltip: ['Deepslate', 'Custom variant'] });
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 1);
	assert.equal(game.state.inventory[9].count, 30); assert.equal(game.state.inventory[10].count, 40);
	assert.equal(game.calls.some(call => call.clicks?.some(click => click.input === 'PICKUP')), false);
});

test('partial stacks with different icon hashes combine when their auction descriptions match', async () => {
	const game = simulation([0]);
	for (const [index, count] of [[9, 63], [10, 16], [11, 32], [12, 9], [13, 8]]) Object.assign(game.state.inventory[index], stack, { count, fingerprint: 'deepslate-' + count, iconKey: 'value-render-' + count });
	assert.equal(countAuctionStacks(game.state.inventory, stack), 3);
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 3);
	assert.equal(game.state.screen.carried.count, 0);
});

test('server count-dependent value lore is ignored while other tooltip differences remain distinct', async () => {
	const game = simulation([]);
	for (const [index, count] of [[9, 63], [10, 16], [11, 32], [12, 9], [13, 7]]) Object.assign(game.state.inventory[index], stack, { count, fingerprint: 'deepslate-' + count, stackKey: 'native-' + count, iconKey: 'icon-' + count, tooltip: ['Deepslate', '~$ ' + count * 13] });
	const target = { ...stack, tooltip: ['Deepslate', '~$ 832'] };
	assert.equal(countAuctionStacks(game.state.inventory, target), 1);
	assert.equal(matchesAuctionItem({ ...game.state.inventory[9], tooltip: ['Deepslate', 'Custom variant', '~$ 819'] }, target), false);
	assert.equal((await runAutoSell({ remote: game.remote, target, price: 45000, sleep: game.sleep })).listed, 1);
	assert.equal(game.state.inventory.filter(item => matchesAuctionItem(item, target)).reduce((sum, item) => sum + item.count, 0), 63);
	assert.equal(game.state.screen.carried.count, 0);
});

test('inventory progress accepts correct slot contents when the server menu counter stays unchanged', async () => {
	const game = simulation([9, 10]); const action = game.remote.action;
	game.remote.action = async (...args) => {
		const before = game.state.screen.stateId;
		const result = await action(...args);
		game.state.screen.stateId = before;
		return result;
	};
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 2);
});

test('inventory waits for affected slot contents, regardless of the server counter', async () => {
	const game = simulation([9]); const action = game.remote.action;
	let finish; let reached; const sent = new Promise(resolve => { reached = resolve; }); let first = true;
	game.remote.action = async (...args) => {
		if (args[1] !== 'container-input' || !first) return action(...args);
		first = false;
		finish = () => { void action(...args); };
		reached(); return { ok: true, state: game.state };
	};
	const running = runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep });
	await sent; await pause();
	assert.equal(game.calls.some(call => call.action === 'command'), false);
	finish(); assert.equal((await running).listed, 1);
});

test('bulk combining sends one native click per action and applies the configured delay to each', async () => {
	const game = simulation([]);
	for (const [index, count] of [[9, 50], [10, 25]]) Object.assign(game.state.inventory[index], stack, { count, fingerprint: 'deepslate-' + count });
	const timing = { ...defaultSellTiming, actionMs: 75, actionJitterMs: 0 };
	const delays = [];
	const progress = [];
	await runAutoSell({ remote: game.remote, target: stack, price: 45000, timing, onProgress({ stepProgress }) { if (stepProgress) progress.push(stepProgress); }, sleep(ms) { delays.push({ ms, action: game.calls.at(-1) }); } });
	const pickups = delays.filter(entry => entry.action.action === 'container-input' && entry.action.clicks[0].input === 'PICKUP');
	assert.equal(pickups.length, 3);
	assert.ok(pickups.every(entry => entry.action.clicks.length === 1 && entry.ms === 75));
	assert.equal(game.state.screen.carried.count, 0);
	assert.deepEqual(progress, [{ current: 1, total: 3 }, { current: 2, total: 3 }, { current: 3, total: 3 }]);
});

test('a cosmetic value update cannot invalidate an inventory move', async () => {
	const game = simulation([9]); const action = game.remote.action;
	game.remote.action = async (...args) => {
		if (args[1] === 'container-input') {
			game.state.inventory[9].fingerprint = 'new-price-component';
			game.state.inventory[9].tooltip = ['Deepslate', '~$ 1K'];
		}
		return action(...args);
	};
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep })).listed, 1);
});

test('resuming with a matching carried stack returns it through menu close before continuing', async () => {
	const game = simulation([]);
	Object.assign(game.state.screen, { interactive: true, inventory: true, gameplay: false, carried: { ...stack } });
	assert.equal((await runAutoSell({ remote: game.remote, target: stack, price: 45000, sleep: game.sleep, recoverCarried: true })).listed, 1);
	assert.equal(game.calls[0].action, 'close-screen');
	assert.equal(game.state.screen.carried.count, 0);
});

test('auto sell splits a 64-stack into two 32 listings with two combining clicks', async () => {
	const game = simulation([9], context => {
		Object.assign(context.state.inventory[context.slot], { count: 0, fingerprint: 'empty' });
		context.chat('You listed 32 Deepslate for $ 45K (+$ 900 tax)');
	});
	const result = await runAutoSell({ remote: game.remote, target: { ...stack, count: 32 }, price: 45000, sleep: game.sleep });
	assert.equal(result.listed, 2);
	const pickup = game.calls.filter(call => call.clicks?.[0].input === 'PICKUP');
	assert.equal(pickup.length, 2); assert.equal(pickup[0].clicks[0].button, 1);
	assert.equal(game.state.screen.carried.count, 0);
});

test('combining survives cosmetic value lore shifting a later tooltip line on the carried stack', async () => {
	const bottle = { stackKey: 'bottle', maxStackSize: 64, itemId: 'minecraft:ominous_bottle', name: 'Ominous Bottle', count: 1, fingerprint: 'bottle-1', iconKey: 'bottle', tooltip: ['Ominous Bottle', 'Bad Omen 3 (01:40:00)'] };
	const game = simulation([], context => {
		Object.assign(context.state.inventory[context.slot], { count: 0, fingerprint: 'empty' });
		context.chat('You listed 1 Ominous Bottle for $ 35K (+$ 700 tax)');
	});
	Object.assign(game.state.inventory[0], bottle, { count: 64, fingerprint: 'bottle-64' });
	for (let index = 1; index < 9; index++) Object.assign(game.state.inventory[index], stack, { index });
	const action = game.remote.action;
	let shifted = false;
	game.remote.action = async (snapshot, name, fields) => {
		if (name === 'container-input' && game.state.screen.carried.count && !shifted) {
			shifted = true;
			game.state.screen.carried.tooltip = ['Ominous Bottle', 'Bad Omen 3 (01:40:00)'];
			throw new Error('Precondition failed: ["screen","carried","tooltip",2]');
		}
		const result = await action(snapshot, name, fields);
		if (name === 'container-input' && game.state.screen.carried.count && !shifted) {
			game.state.screen.carried.tooltip = ['Ominous Bottle', '~$ 2.2M', 'Bad Omen 3 (01:40:00)'];
		}
		return result;
	};
	const result = await runAutoSell({ remote: game.remote, target: bottle, price: 45000, listingLimit: 1, sleep: game.sleep });
	assert.equal(shifted, true);
	assert.equal(result.listed, 1);
	assert.equal(game.state.screen.carried.count, 0);
});

test('combining still rejects when a tooltip precondition fails due to an actual item change', async () => {
	const bottle = { stackKey: 'bottle', maxStackSize: 64, itemId: 'minecraft:ominous_bottle', name: 'Ominous Bottle', count: 1, fingerprint: 'bottle-1', iconKey: 'bottle', tooltip: ['Ominous Bottle', 'Bad Omen 3 (01:40:00)'] };
	const game = simulation([]);
	Object.assign(game.state.inventory[0], bottle, { count: 64, fingerprint: 'bottle-64' });
	for (let index = 1; index < 9; index++) Object.assign(game.state.inventory[index], stack, { index });
	const action = game.remote.action;
	game.remote.action = async (snapshot, name, fields) => {
		if (name === 'container-input' && game.state.screen.carried.count) {
			game.state.screen.carried.tooltip = ['Ominous Bottle', 'Bad Omen 5 (01:40:00)'];
			throw new Error('Precondition failed: ["screen","carried","tooltip",1]');
		}
		return action(snapshot, name, fields);
	};
	await assert.rejects(runAutoSell({ remote: game.remote, target: bottle, price: 45000, listingLimit: 1, sleep: game.sleep }), /Items changed before an inventory click/);
});
