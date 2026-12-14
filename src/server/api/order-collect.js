import { orderMenus, deliveredOrder, orderPageKey } from '../shared/orders.js';
import { sameAuctionItem, isAuctionValueLine } from '../shared/auction.js';
import { expectValue } from '../shared/bridge.js';
import { delay } from '../shared/async.js';

export async function collectOrders({ target, read, dispatch, waitFor, onProgress, signal, paceAction, paceContainer, returnForSale = false, slotLimit = 0 }) {
	let collected = 0;
	let filledSlots = 0;
	const initial = await read();
	const emptySlots = initial.inventory.filter(isEmptySlot).length;
	const slotsToFill = Math.min(slotLimit || emptySlots, emptySlots);
	const tried = new Set();
	function isEmptySlot(item) { return item.index >= 0 && item.index < 36 && !item.count; }
	function progress(phase) {
		const stepProgress = { phase, current: filledSlots, total: slotsToFill, count: collected };
		onProgress({ phase, collected, stepProgress });
	}
	function guards(state, item) {
		return [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'title'], state.screen.title), expectValue(['screen', 'carried', 'count'], 0), expectValue(['screen', 'slots', item.slot, 'itemId'], item.itemId), expectValue(['screen', 'slots', item.slot, 'name'], item.name)];
	}
	async function press(state, item, extraGuards = []) {
		if (!item) throw new Error('The expected order menu button is unavailable');
		await dispatch('container-input', { expect: [...guards(state, item), ...extraGuards], clicks: [{ slot: item.slot, input: 'PICKUP', button: 0 }] }, 'navigation');
	}
	async function menu(title) {
		return (await waitFor(state => state.screen.interactive && state.screen.title === title, undefined, 'Order menu did not open: ' + title)).state;
	}
	async function openFrom(state, item, title) {
		const { generation, title: sourceTitle } = state.screen;
		const opened = screen => screen.interactive && screen.title === title;
		const timeout = 'Order menu did not open: ' + title;
		const unchanged = screen => screen.interactive && screen.title === sourceTitle && screen.generation === generation;
		await press(state, item);
		try {
			const openedState = await menu(title);
			await paceContainer();
			return openedState;
		} catch (error) {
			if (error.message !== timeout) throw error;
			signal?.throwIfAborted();
			const latest = await read();
			if (opened(latest.screen)) return latest;
			// A dropped navigation click can be retried while the original button is still in place.
			const button = latest.screen.slots[item.slot];
			if (!unchanged(latest.screen) || latest.screen.carried.count || button?.fingerprint !== item.fingerprint) throw error;
			await press(latest, item, [expectValue(['screen', 'slots', item.slot, 'fingerprint'], item.fingerprint)]);
			const openedState = await menu(title);
			await paceContainer();
			return openedState;
		}
	}
	async function openOwn() {
		let state = await read();
		if (state.screen.carried.count) throw new Error('Place the carried stack before opening orders');
		if (state.screen.interactive) await close(state);
		else if (state.paused) await dispatch('resume-game');
		progress('orders-opening');
		await dispatch('command', { text: 'order' }, 'command');
		state = (await waitFor(next => next.screen.interactive && orderMenus.market.test(next.screen.title), undefined, 'The Orders menu did not open')).state;
		await paceContainer();
		await press(state, state.screen.slots.find(item => !item.playerInventory && item.name === 'Your Orders' && item.itemId === 'minecraft:chest'));
		state = await menu(orderMenus.own);
		await paceContainer();
		return state;
	}
	async function nextPage(state) {
		const next = state.screen.slots.find(item => !item.playerInventory && item.name === 'Next page' && item.itemId === 'minecraft:arrow');
		if (!next) return null;
		const generation = state.screen.generation; const before = orderPageKey(state.screen); const title = state.screen.title;
		await press(state, next);
		const timeout = 'The order next-page button did not change the page';
		try {
			const nextState = (await waitFor(nextState => {
				if (!nextState.screen.interactive || nextState.screen.title !== title) throw new Error('Unexpected order page opened');
				return nextState.screen.generation !== generation || orderPageKey(nextState.screen) !== before;
			}, undefined, timeout)).state;
			await paceContainer();
			return nextState;
		} catch (error) {
			if (error.message === timeout) return null;
			throw error;
		}
	}
	async function close(state) {
		state ??= await read();
		const parents = {
			[orderMenus.collect]: [orderMenus.edit, orderMenus.own],
			[orderMenus.edit]: [orderMenus.own],
			[orderMenus.own]: []
		};
		while (state.screen.interactive) {
			const { generation, title } = state.screen;
			const parentTitles = parents[title];
			await dispatch('close-screen', { expect: [expectValue(['screen', 'generation'], generation), expectValue(['screen', 'title'], title), expectValue(['screen', 'carried', 'count'], 0)] });
			state = (await waitFor(next => {
				const screen = next.screen;
				if (screen.carried.count) throw new Error('Place the carried stack before closing orders');
				if (!screen.interactive) return true;
				if (screen.generation === generation) return false;
				// Closing a nested order menu can return to a parent menu instead of gameplay.
				if (parentTitles && (parentTitles.includes(screen.title) || orderMenus.market.test(screen.title))) return true;
				throw new Error('Unexpected screen after closing order menu: ' + screen.title);
			}, undefined, 'Order menu did not close: ' + title)).state;
			if (state.screen.gameplay && parentTitles) {
				// The native close can briefly expose gameplay before the server sends the parent menu.
				await delay(1500, signal);
				state = await read();
				const { screen } = state;
				if (screen.carried.count || (!screen.gameplay &&
					(!screen.interactive || (!parentTitles.includes(screen.title) && !orderMenus.market.test(screen.title))))) {
					throw new Error('Unexpected screen after closing order menu: ' + screen.title);
				}
			}
		}
	}
	if (!slotsToFill) { await close(initial); return { collected, reason: 'full' }; }
	while (true) {
		signal?.throwIfAborted();
		let state = await read();
		if (!state.inventory.some(isEmptySlot)) { await close(state); return { collected, reason: 'full' }; }
		state = await openOwn();
		const pages = new Set(); let order; let orderKey;
		while (true) {
			const key = orderPageKey(state.screen); if (pages.has(key)) break; pages.add(key);
			order = state.screen.slots.find(item => deliveredOrder(item, target.itemId) && !tried.has(key + ':' + item.slot));
			if (order) { orderKey = key + ':' + order.slot; break; }
			state = await nextPage(state); if (!state) break;
		}
		if (!order) { await close(); return { collected, reason: 'empty' }; }
		tried.add(orderKey);
		progress('orders-editing');
		state = await openFrom(state, order, orderMenus.edit);
		const collect = state.screen.slots.find(item => !item.playerInventory && item.name === 'Collect' && item.itemId === 'minecraft:chest');
		if (!collect || collect.tooltip.includes('Empty')) continue;
		progress('orders-opening-collection');
		state = await openFrom(state, collect, orderMenus.collect);
		const collectedPages = new Set();
		let pickupRefreshed = false;
		while (true) {
			state = await read();
			if (state.screen.title !== orderMenus.collect || !state.screen.interactive) {
				if (returnForSale && collected && !state.screen.carried.count && (state.screen.gameplay || [orderMenus.edit, orderMenus.own].includes(state.screen.title))) break;
				throw new Error('The collection menu changed');
			}
			const destination = state.inventory.find(isEmptySlot);
			if (!destination) { await close(); return { collected, reason: 'full' }; }
			// The bottom row contains Sell/Drop/navigation, not stored order items.
			const found = state.screen.slots.find(item => !item.playerInventory && item.slot < 45 && item.count && item.itemId === target.itemId);
			const source = found ? { ...found } : null;
			if (!source) {
				const key = orderPageKey(state.screen); if (collectedPages.has(key)) break; collectedPages.add(key);
				state = await nextPage(state); if (!state) break;
				pickupRefreshed = false;
				continue;
			}
			progress('orders-taking');
			const sourcePath = ['screen', 'slots', source.slot];
			const pickup = {
				expect: [...guards(state, source), expectValue([...sourcePath, 'fingerprint'], source.fingerprint), expectValue(['inventory', destination.index, 'count'], 0)],
				clicks: [{ slot: source.slot, input: 'PICKUP', button: 0 }]
			};
			try {
				await dispatch('container-input', pickup);
			} catch (error) {
				const sourceChanged = ['fingerprint', 'itemId', 'name'].some(field => error.message === 'Precondition failed: ' + JSON.stringify([...sourcePath, field]));
				const cursorChanged = error.message === 'Precondition failed: ["screen","carried","count"]';
				if (pickupRefreshed || (!sourceChanged && !cursorChanged)) throw error;
				// These checks failed before a click. Wait for the new snapshot, then select a fresh source and destination.
				pickupRefreshed = true;
				await paceAction();
				await waitFor(next => {
					if (!next.screen.interactive || next.screen.generation !== state.screen.generation || next.screen.title !== orderMenus.collect) throw error;
					return !next.screen.carried.count && (!sourceChanged || next.screen.slots[source.slot]?.fingerprint !== source.fingerprint);
				}, undefined, 'The collection menu did not settle after the pickup was rejected');
				continue;
			}
			state = (await waitFor(next => next.screen.title === orderMenus.collect && next.screen.carried.count === source.count && sameAuctionItem(next.screen.carried, source), undefined, 'Order item pickup did not complete')).state;
			const slot = state.screen.slots.find(item => item.playerInventory && item.inventoryIndex === destination.index);
			if (!slot || state.inventory[destination.index].count) throw new Error('The destination inventory slot is no longer empty');
			progress('orders-storing');
			const { sequence, screen: { generation } } = state;
			const placement = fresh => {
				const cursor = fresh.screen.carried;
				if (!fresh.screen.interactive || fresh.screen.generation !== generation || fresh.screen.title !== orderMenus.collect || cursor.count !== source.count || !sameAuctionItem(cursor, source) || fresh.inventory[destination.index].count) throw new Error('The carried order stack changed before placement');
				const expect = [expectValue(['screen', 'generation'], generation), expectValue(['screen', 'title'], orderMenus.collect), expectValue(['inventory', destination.index, 'count'], 0), expectValue(['screen', 'carried', 'count'], cursor.count), expectValue(['screen', 'carried', 'itemId'], cursor.itemId), expectValue(['screen', 'carried', 'name'], cursor.name)];
				for (let index = 0; index < cursor.tooltip.length; index++) if (!isAuctionValueLine(cursor.tooltip[index])) expect.push(expectValue(['screen', 'carried', 'tooltip', index], cursor.tooltip[index]));
				return { expect, clicks: [{ slot: slot.slot, input: 'PICKUP', button: 0 }] };
			};
			const pickedSourceFingerprint = state.screen.slots[source.slot]?.fingerprint;
			try {
				await dispatch('container-input', placement);
			} catch (error) {
				if (pickupRefreshed || error.message !== 'Precondition failed: ["screen","carried","count"]') throw error;
				// The guard rejected the click. Only continue after observing where the stack settled.
				pickupRefreshed = true;
				const { result } = await waitFor(next => {
					const { screen } = next;
					if (!screen.interactive || screen.generation !== generation || screen.title !== orderMenus.collect) throw error;
					if (next.sequence <= sequence || next.inventory[destination.index].count) return false;
					if (screen.carried.count === source.count && sameAuctionItem(screen.carried, source)) return 'carried';
					if (!screen.carried.count && pickedSourceFingerprint !== source.fingerprint &&
						screen.slots[source.slot]?.fingerprint === source.fingerprint) return 'returned';
					return false;
				}, undefined, 'The order stack did not settle after the placement was rejected');
				if (result === 'returned') continue;
				await dispatch('container-input', placement);
			}
			state = (await waitFor(next => !next.screen.carried.count && next.inventory[destination.index].count === source.count && sameAuctionItem(next.inventory[destination.index], source), undefined, 'Order item placement did not complete')).state;
			collected += source.count;
			filledSlots++;
			pickupRefreshed = false;
			progress('orders-collected');
			if (filledSlots >= slotsToFill) {
				await close(state);
				return { collected, reason: state.inventory.some(isEmptySlot) ? 'limit' : 'full' };
			}
		}
	}
}
