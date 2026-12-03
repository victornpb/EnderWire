import { auctionChat, countAuctionStacks, formatAuctionPrice, parsePrice, sameAuctionItem } from '../shared/auction.js';
import { expectValue } from '../shared/bridge.js';
import { delay } from '../shared/async.js';
import { auctionPage } from '../shared/market.js';
import { sellDelayMs } from '../shared/sell-timing.js';

async function inspectAuction({ remote, timing, signal, paceMenu }) {
	const emptySlot = item => item.itemId === 'minecraft:gray_stained_glass_pane' && item.name === 'List' && item.tooltip.includes('Click to sell an item');
	const lockedSlot = item => item.itemId === 'minecraft:red_stained_glass_pane' && item.name === 'Locked';
	const personalChest = screen => screen.slots.find(item => !item.playerInventory && item.itemId === 'minecraft:chest' && item.name === 'Your Items');
	const listingSlots = 45;
	const ownTitle = /^(?:Auction (?:->|\u2192|-) )?Your Items(?: \(Page (\d+)\))?$/;
	const pageButton = (screen, name) => screen.slots.find(item => !item.playerInventory && item.itemId === 'minecraft:arrow' && item.name.toLowerCase() === name);
	const auctionHome = screen => screen.interactive && (auctionPage(screen) !== null || screen.title === 'Auction House') && personalChest(screen);
	const ownItems = screen => screen.interactive && !screen.inventory && ownTitle.test(screen.title) && screen.slots.some(item => !item.playerInventory && item.slot < listingSlots && item.count);
	const firstOwnPage = screen => ownItems(screen) && !pageButton(screen, 'previous page') && Number(ownTitle.exec(screen.title)[1] || 1) === 1;
	const pageContents = screen => screen.slots.filter(item => !item.playerInventory).map(item => item.fingerprint).join('|');
	async function waitFor(predicate, message) {
		const deadline = Date.now() + timing.responseTimeoutMs;
		while (true) {
			const state = await remote.state(signal);
			if (predicate(state)) return state;
			if (Date.now() >= deadline) throw new Error(message);
			await delay(Math.min(100, deadline - Date.now()), signal);
		}
	}
	async function action(state, name, fields) {
		await remote.action(state, name, fields, signal);
		await paceMenu();
	}
	async function press(state, item) {
		await action(state, 'container-input', {
			expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'title'], state.screen.title), expectValue(['screen', 'carried', 'count'], 0), expectValue(['screen', 'slots', item.slot, 'fingerprint'], item.fingerprint)],
			clicks: [{ slot: item.slot, input: 'PICKUP', button: 0 }]
		});
	}
	async function closeMenu(state) {
		await action(state, 'close-screen', { expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'carried', 'count'], 0)] });
	}
	let state = await remote.state(signal);
	if (state.screen.carried.count) throw new Error('Place the carried stack before checking your auction');
	if (!firstOwnPage(state.screen)) {
		if (!auctionHome(state.screen)) {
			if (state.screen.interactive) await closeMenu(state);
			else if (state.paused) await action(state, 'resume-game');
			state = await waitFor(next => next.screen.gameplay || auctionHome(next.screen), 'Could not reach gameplay or the Auction House to check Your Items');
			if (state.screen.gameplay) {
				await action(state, 'command', { text: 'ah', expect: [expectValue(['screen', 'gameplay'], true), expectValue(['screen', 'carried', 'count'], 0)] });
				state = await waitFor(next => auctionHome(next.screen), 'The Your Items chest did not appear in the Auction House');
			}
		}
		await press(state, personalChest(state.screen));
		state = await waitFor(next => firstOwnPage(next.screen), 'Personal auction listings did not open on the first page');
	}
	const listings = [];
	let empty = 0;
	let locked = 0;
	for (let page = 1; ; page++) {
		let unlocked = 0;
		for (const item of state.screen.slots) {
			if (item.playerInventory || item.slot >= listingSlots || !item.count) continue;
			if (lockedSlot(item)) { locked++; continue; }
			unlocked++;
			if (emptySlot(item)) { empty++; continue; }
			if (item.tooltip.some(line => /^expired\b/i.test(line))) continue;
			const tooltip = item.tooltip.at(-2) === 'Time Left:' ? item.tooltip.slice(0, -2) : item.tooltip;
			listings.push({
				itemId: item.itemId, name: item.name, count: item.count, iconKey: item.iconKey, price: null,
				tooltip: tooltip.filter(line => !line.startsWith('$ '))
			});
		}
		// Locked panes mark the end of this account's listing slots, even when Next Page is still available.
		if (unlocked < listingSlots) break;
		const nextPage = pageButton(state.screen, 'next page');
		if (!nextPage) break;
		if (page === 100) throw new Error('Personal auction listings exceeded the page limit');
		const { generation } = state.screen;
		const contents = pageContents(state.screen);
		await press(state, nextPage);
		state = await waitFor(({ screen }) => {
			if (!ownItems(screen)) return false;
			const number = ownTitle.exec(screen.title)[1];
			if (number) return Number(number) === page + 1;
			return pageButton(screen, 'previous page') && (screen.generation !== generation || pageContents(screen) !== contents);
		}, 'Personal auction page did not advance');
	}
	const cursor = Math.max(0, ...state.chat.map(entry => entry.id));
	await closeMenu(state);
	// DonutSMP can reopen the auction browser when Your Items closes.
	state = await waitFor(next => !next.screen.carried.count && (next.screen.gameplay || auctionHome(next.screen)), 'Could not leave Your Items after checking your auction');
	if (auctionHome(state.screen)) {
		await closeMenu(state);
		await waitFor(next => next.screen.gameplay && !next.screen.carried.count, 'Could not close the Auction House after checking your auction');
	}
	if (!listings.length && !empty && !locked) throw new Error('No auction slots were found in Your Items');
	return { listings, cursor, empty };
}

export async function runSellDirectives({ remote, directives, settings, timing, signal, ledger, events, onProgress, run, recoverCarried }) {
	let changed = 0;
	const wake = new Set();
	function notify() { changed++; for (const listener of wake) listener(); }
	const unsubscribe = remote.subscribe(notify);
	events.addEventListener('change', notify);
	let retryAt = 0;
	let full = false;
	let waitingForSlots = false;
	let refreshAfterPurchase = false;
	let active = null;
	let scanned = false;
	let auctionEmpty = null;
	function freeSlots() { return Math.max(0, Math.min(settings.total - ledger.listings.length, auctionEmpty ?? Infinity)); }
	function occupied(directive) { return ledger.listings.filter(item => sameAuctionItem(item, directive.target)).length; }
	function unfilledAllocations() {
		return directives.reduce((sum, item) => sum + (item.enabled && item.phase !== 'complete' ? Math.max(0, item.slots - occupied(item)) : 0), 0);
	}
	function progress(phase, fields = {}) {
		onProgress({
			phase, activeDirectiveId: active?.id ?? null, countdown: null, ...fields,
			listed: directives.reduce((sum, item) => sum + item.listed, 0),
			collected: directives.reduce((sum, item) => sum + item.collected, 0),
			remaining: directives.reduce((sum, item) => sum + (item.enabled ? item.remaining : 0), 0),
			directiveStatus: Object.fromEntries(directives.map(item => [item.id, { phase: item.phase, reason: item.reason, listed: item.listed, remaining: item.remaining, collected: item.collected, occupied: occupied(item) }])),
			auction: { used: ledger.listings.length, free: full ? 0 : freeSlots(), full, scanned, empty: auctionEmpty, items: ledger.listings.map(({ name, count, iconKey, price }) => ({ name, count, iconKey, price })) }
		});
	}
	async function paceAuctionMenu() {
		const durationMs = sellDelayMs(timing, 'menu');
		if (!durationMs) return;
		progress('checking-auction', { countdown: { kind: 'menu', durationMs, endsAt: Date.now() + durationMs } });
		try { await delay(durationMs, signal); }
		finally { progress('checking-auction'); }
	}
	function purchases(state) {
		for (const entry of state.chat) {
			if (entry.id <= ledger.cursor) continue;
			ledger.cursor = entry.id;
			const sale = auctionChat(entry);
			if (sale?.type !== 'purchase') continue;
			const candidates = ledger.listings.filter(item => item.name === sale.name);
			let amount;
			try { amount = parsePrice(sale.price); } catch { }
			const priced = amount === undefined ? [] : candidates.filter(item => [item.price, item.buyerPrice, item.compactBuyerPrice].includes(amount));
			const equivalent = priced.length ? priced : candidates.filter(item => item.price === null);
			const match = equivalent[0];
			if (match && equivalent.every(item => sameAuctionItem(item, match))) {
				ledger.listings.splice(ledger.listings.indexOf(match), 1);
				if (auctionEmpty !== null) auctionEmpty++;
			}
			if (waitingForSlots && (match || full || settings.inspect)) {
				full = false;
				refreshAfterPurchase = settings.inspect;
				retryAt = Math.max(retryAt, Date.now() + sellDelayMs(timing, 'purchase'));
			}
		}
	}
	function wait(version) {
		return new Promise((resolve, reject) => {
			function clean() { wake.delete(done); signal.removeEventListener('abort', abort); }
			function done() { clean(); resolve(); }
			function abort() { clean(); reject(signal.reason); }
			wake.add(done);
			signal.addEventListener('abort', abort, { once: true });
			if (signal.aborted) abort();
			else if (changed !== version) done();
		});
	}
	try {
		while (true) {
			const state = await remote.state(signal);
			purchases(state);
			for (const item of directives) {
				const inventory = settings.hotbarMode === 'swap' ? state.inventory : state.inventory.filter(slot => slot.index >= 9 || sameAuctionItem(slot, item.target) && slot.count === item.target.count);
				item.remaining = countAuctionStacks(inventory, item.target);
				if (recoverCarried && sameAuctionItem(state.screen.carried, item.target)) item.remaining++;
				if (item.enabled && item.phase !== 'complete' && !item.remaining && !item.form.autoCollect) item.phase = 'complete';
			}
			const pending = directives.filter(item => item.enabled && item.phase !== 'complete');
			if (!pending.length) { progress('complete'); return; }
			const waitMs = retryAt - Date.now();
			if (waitMs > 0) {
				progress('waiting-slots', { countdown: { kind: 'purchase', endsAt: retryAt, durationMs: waitMs } });
				await delay(waitMs, signal);
				continue;
			}
			const room = !full && freeSlots() > 0;
			const reserved = unfilledAllocations();
			const next = (recoverCarried && pending.find(item => sameAuctionItem(state.screen.carried, item.target)))
				|| pending.find(item => !item.remaining && item.form.autoCollect)
				|| (room && (pending.find(item => occupied(item) < item.slots)
				|| (settings.borrow && freeSlots() > reserved ? pending[0] : null)));
			if (settings.inspect && !recoverCarried && (!scanned || refreshAfterPurchase || (waitingForSlots && next?.remaining))) {
				progress('checking-auction');
				const snapshot = await inspectAuction({ remote, timing, signal, paceMenu: paceAuctionMenu });
				ledger.listings = snapshot.listings;
				ledger.cursor = snapshot.cursor;
				auctionEmpty = snapshot.empty;
				scanned = true;
				full = false;
				waitingForSlots = false;
				refreshAfterPurchase = false;
				continue;
			}
			if (!next) {
				waitingForSlots = true;
				for (const item of pending) item.phase = 'waiting';
				const version = changed;
				const latest = await remote.state(signal);
				if (latest.chat.some(entry => entry.id > ledger.cursor)) continue;
				progress(room ? 'waiting-slots' : 'full');
				await wait(version);
				continue;
			}
			if (next.remaining && room) waitingForSlots = false;
			active = next;
			const result = await run({
				remote, target: next.target, price: next.price, signal, timing, listingLimit: 1,
				autoCollect: next.form.autoCollect, collectStackLimit: next.form.collectStackLimit, hotbarMode: settings.hotbarMode,
				recoverCarried, initialListed: next.listed, initialCollected: next.collected,
				canList: () => next.enabled && room && !(recoverCarried && settings.inspect) && (occupied(next) < next.slots || settings.borrow && freeSlots() > unfilledAllocations()),
				onListed() {
					const { itemId, name, count, tooltip, iconKey } = next.target;
					const buyerPrice = Math.min(1_000_000_000_000, Math.round(next.price * (1 + next.form.tax / 100)));
					ledger.listings.push({ itemId, name, count, tooltip, iconKey, price: next.price, buyerPrice, compactBuyerPrice: parsePrice(formatAuctionPrice(buyerPrice)) });
					if (auctionEmpty !== null) auctionEmpty--;
				},
				onProgress({ phase, listed, collected, remaining, completionReason, collectionReason, ...fields }) {
					Object.assign(next, { phase, listed, collected, remaining, reason: completionReason || collectionReason });
					progress(phase === 'complete' ? 'opening' : phase, fields);
				}
			});
			recoverCarried = false;
			active = null;
			if (result.full) { full = true; waitingForSlots = true; }
		}
	} finally {
		unsubscribe();
		events.removeEventListener('change', notify);
	}
}
