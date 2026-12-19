import { auctionChat, countAuctionStacks, defaultRelistThreshold, formatAuctionPrice, parsePrice, resolveCollectStackLimit, sameAuctionItem } from '../shared/auction.js';
import { countContainerMatchingItems, mergeNearbyContainers } from '../shared/containers.js';
import { expectValue } from '../shared/bridge.js';
import { delay } from '../shared/async.js';
import { auctionPage } from '../shared/market.js';
import { sellDelayMs } from '../shared/sell-timing.js';
import { inspectContainers } from './container-refill.js';

export async function inspectAuction({ remote, timing, signal, paceContainer, paceNavigation, paceClose, paceCommand }) {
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
	async function action(state, name, fields, pace = async () => {}) {
		await pace();
		await remote.action(state, name, fields, signal);
	}
	async function press(state, item) {
		await action(state, 'container-input', {
			expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'title'], state.screen.title), expectValue(['screen', 'carried', 'count'], 0), expectValue(['screen', 'slots', item.slot, 'fingerprint'], item.fingerprint)],
			clicks: [{ slot: item.slot, input: 'PICKUP', button: 0 }]
		}, paceNavigation);
	}
	async function closeMenu(state) {
		await action(state, 'close-screen', { expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'carried', 'count'], 0)] }, paceClose);
	}
	let state = await remote.state(signal);
	if (state.screen.carried.count) throw new Error('Place the carried stack before checking your auction');
	if (!firstOwnPage(state.screen)) {
		if (!auctionHome(state.screen)) {
			if (state.screen.interactive) await closeMenu(state);
			else if (state.paused) await action(state, 'resume-game', {}, paceContainer);
			state = await waitFor(next => next.screen.gameplay || auctionHome(next.screen), 'Could not reach gameplay or the Auction House to check Your Items');
			if (state.screen.gameplay) {
				await action(state, 'command', { text: 'ah', expect: [expectValue(['screen', 'gameplay'], true), expectValue(['screen', 'carried', 'count'], 0)] }, paceCommand);
				state = await waitFor(next => auctionHome(next.screen), 'The Your Items chest did not appear in the Auction House');
			}
		}
		await paceContainer();
		await press(state, personalChest(state.screen));
		state = await waitFor(next => firstOwnPage(next.screen), 'Personal auction listings did not open on the first page');
		await paceContainer();
	} else await paceContainer();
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
			const priceLine = item.tooltip.find(line => /^\$\s*[\d,.]+[kmb]?/i.test(line.trim()));
			const priceMatch = priceLine && /^\$\s*([\d,.]+[kmb]?)/i.exec(priceLine.trim());
			const timeIndex = item.tooltip.findIndex(line => /^Time Left:/i.test(line.trim()));
			const timeMatch = timeIndex >= 0 && /^Time Left:\s*(.*)$/i.exec(item.tooltip[timeIndex].trim());
			const timeLeft = timeMatch?.[1] || (timeIndex >= 0 ? item.tooltip[timeIndex + 1] ?? null : null);
			const timeValueIndex = timeIndex >= 0 && !timeMatch?.[1] ? timeIndex + 1 : -1;
			const tooltip = item.tooltip.filter((line, index) => !/^\$\s*/.test(line.trim()) && index !== timeIndex && index !== timeValueIndex);
			listings.push({
				itemId: item.itemId, name: item.name, count: item.count, iconKey: item.iconKey,
				price: priceMatch ? parsePrice(priceMatch[1].replaceAll(',', '')) : null, timeLeft, tooltip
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
		await paceContainer();
	}
	const cursor = Math.max(0, ...state.chat.map(entry => entry.id));
	await closeMenu(state);
	// DonutSMP can reopen the auction browser when Your Items closes.
	let gameplaySince;
	const reopenWindow = Math.min(500, timing.responseTimeoutMs / 2);
	state = await waitFor(next => {
		if (next.screen.carried.count || !next.screen.gameplay) {
			gameplaySince = undefined;
			return !next.screen.carried.count && auctionHome(next.screen);
		}
		// The close response can show gameplay before the server reopens the parent.
		gameplaySince ??= Date.now();
		return Date.now() - gameplaySince >= reopenWindow;
	}, 'Could not leave Your Items after checking your auction');
	if (auctionHome(state.screen)) {
		await closeMenu(state);
		await waitFor(next => next.screen.gameplay && !next.screen.carried.count, 'Could not close the Auction House after checking your auction');
	}
	if (!listings.length && !empty && !locked) throw new Error('No auction slots were found in Your Items');
	return { listings, cursor, empty };
}

export function auctionSlots(ledger, total, { full = false, scanned = false, empty = null } = {}) {
	const { session, listings } = ledger;
	const listed = listings.filter(item => !item.sold).length;
	const used = listed;
	const uncertain = listings.filter(item => item.sold).length;
	const free = full ? 0 : Math.max(0, Math.min(total - used - uncertain, empty ?? Infinity));
	return { session, total, used, listed, uncertain, free, full, scanned, empty, items: listings.map(({ itemId, name, tooltip, count, iconKey, price, timeLeft, sold = false }) => ({ itemId, name, tooltip, count, iconKey, price, timeLeft, sold })) };
}

export function appendSellActivity(activity, kind, fields = {}) {
	const status = fields.status ?? 'working';
	const firstQueued = activity.findIndex(entry => entry.status === 'queued');
	const index = status === 'queued' || firstQueued === -1 ? activity.length : firstQueued;
	const previous = index > 0 ? activity[index - 1] : null;
	if (kind === 'purchase' && previous?.kind === 'purchase') {
		const directiveId = previous.directiveId === fields.directiveId ? previous.directiveId : null;
		return activity.map((entry, position) => position === index - 1
			? { ...entry, directiveId, count: (entry.count ?? 1) + 1 } : entry);
	}
	const id = Math.max(0, ...activity.map(entry => entry.id)) + 1;
	const step = { id, kind, ...fields, status };
	return [...activity.slice(0, index), step, ...activity.slice(index)].slice(-40);
}

export function finishSellActivity(activity, id, status) {
	return activity.map(entry => {
		if (entry.id !== id) return entry;
		if (entry.kind === 'stage-hotbar') {
			const { progress, ...record } = entry;
			return { ...record, status };
		}
		if (!['collect', 'refill-container', 'inspect-containers', 'listing-batch'].includes(entry.kind) || !entry.progress) return { ...entry, status };
		const { phase, slot, assembly, ...progress } = entry.progress;
		return { ...entry, status, progress };
	});
}

export async function runSellDirectives({ remote, directives, settings, timing, runLimit = { mode: 'until-empty', value: 60 }, signal, ledger, events, onProgress, run, recoverCarried, activity = [], initialListed = 0, initialCollected = 0, refreshRequested = () => false, containerTracker = null, onContainerUpdate = () => {}, containerRefreshRequested = () => false, containerRefreshKeys = () => null, onAnalyticsEvent = () => {} }) {
	const deadline = runLimit.mode === 'time' ? Date.now() + runLimit.value * 60 * 1000 : Infinity;
	let listedThisRun = initialListed;
	let collectedThisRun = initialCollected;
	function totalListed() { return listedThisRun; }
	function limitReached() { return Date.now() >= deadline || runLimit.mode === 'listings' && totalListed() >= runLimit.value; }
	function finishAtLimit() {
		advanceStep();
		activity = appendSellActivity(activity, 'run-complete', { status: 'completed' });
		progress('complete', { completionReason: runLimit.mode });
	}
	let changed = 0;
	const wake = new Set();
	function notify() { changed++; for (const listener of wake) listener(); }
	const unsubscribe = remote.subscribe(notify);
	events.addEventListener('change', notify);
	let retryAt = 0;
	let purchaseDelay = 0;
	let skipRelistCooldown = false;
	function onSkipCooldown() {
		if (!retryAt && !payoutCooldown) return;
		skipRelistCooldown = true;
		retryAt = 0;
		payoutCooldown = false;
		if (step?.kind === 'relist-delay') finishStep('skipped');
		notify();
	}
	events.addEventListener('skip-cooldown', onSkipCooldown);
	let full = false;
	let waitingForSlots = false;
	let refreshAfterPurchase = false;
	let purchasesSinceScan = 0;
	let payoutRefresh = false;
	let payoutCooldown = false;
	let mismatchRefresh = false;
	let mismatchResynced = false;
	let active = null;
	let step = null;
	const listingSteps = {
		opening: 'inventory-open', closing: 'inventory-close', combining: 'stage-hotbar', packing: 'stage-hotbar',
		selecting: 'listing-batch', listing: 'listing-batch', awaiting: 'listing-batch'
	};
	let scanned = false;
	let containersScanned = false;
	let auctionEmpty = null;
	const refilling = new Set();
	function canRefillDirective(item, state) {
		if (!item.form.autoRefill || !containerTracker) return false;
		const now = Date.now();
		const nearby = mergeNearbyContainers(containerTracker, state.nearbyContainers, { radius: settings.containerRadius, includeEnderChests: settings.includeEnderChests });
		const includeNestedShulkers = Boolean(settings.useShulkersInChests);
		return nearby.some(c => c.enabled && !c.unreachable && (!c.scanned || countContainerMatchingItems(c, item.target, { includeNestedShulkers }) > 0 || (c.checkedAt && now - c.checkedAt >= 10000)));
	}
	function hasEnabledContainers(state) {
		if (!containerTracker) return false;
		return mergeNearbyContainers(containerTracker, state.nearbyContainers, { radius: settings.containerRadius, includeEnderChests: settings.includeEnderChests }).some(c => c.enabled);
	}
	function freeSlots() { return Math.max(0, Math.min(settings.total - ledger.listings.length, auctionEmpty ?? Infinity)); }
	function occupied(directive) { return ledger.listings.filter(item => sameAuctionItem(item, directive.target)).length; }
	function unfilledAllocation(item) { return Math.max(0, item.slots - occupied(item)); }
	function relistThreshold(item) { return item.relistThreshold ?? defaultRelistThreshold(item.slots); }
	function unfilledAllocations() {
		return directives.reduce((sum, item) => sum + (item.enabled && item.phase !== 'complete' ? unfilledAllocation(item) : 0), 0);
	}
	function soldSlots() { return ledger.listings.filter(item => item.sold).length; }
	function finishStep(status = step?.kind === 'wait-slot' || (step?.kind === 'listing-batch' && !step.progress?.current)
		? 'skipped' : 'completed') {
		if (!step) return;
		activity = finishSellActivity(activity, step.id, status);
		step = null;
	}
	const upcomingSteps = {
		'inventory-open': ['stage-hotbar', 'listing-batch'],
		'stage-hotbar': ['inventory-close', 'listing-batch'],
		'inventory-close': ['listing-batch'],
		'relist-delay': [settings.inspectOnRelist ? 'inspect' : 'listing-batch']
	};
	function advanceStep(item, kind) {
		const directiveId = item?.id ?? null;
		if (step && step.directiveId === directiveId && step.kind === kind) return;
		finishStep();
		const planned = activity.filter(entry => entry.status === 'queued' && entry.directiveId === directiveId);
		function getStep(kind, status) {
			const queued = planned.find(entry => entry.kind === kind);
			if (queued) return { ...queued, status };
			const target = kind === 'listing-batch' && item ? { name: item.target.name, count: item.target.count, price: item.price }
				: (kind === 'collect' || kind === 'refill-container') && item ? { name: item.target.name } : {};
			activity = appendSellActivity(activity, kind, { directiveId, status, ...target });
			return activity.findLast(entry => entry.kind === kind && entry.status === status && entry.directiveId === directiveId);
		}
		step = kind ? getStep(kind, 'working') : null;
		const nextKinds = kind === 'inspect' && item?.remaining ? ['listing-batch']
			: kind === 'relist-delay' && !item ? [] : upcomingSteps[kind] ?? [];
		const upcoming = nextKinds.map(next => getStep(next, 'queued'));
		const selected = new Set([step?.id, ...upcoming.map(entry => entry.id)]);
		const previous = activity.filter(entry => !selected.has(entry.id))
			.map(entry => entry.status === 'queued' ? { ...entry, status: 'skipped' } : entry);
		activity = [...previous, ...(step ? [step] : []), ...upcoming].slice(-40);
	}
	function progress(phase, fields = {}) {
		onProgress({
			phase, activeDirectiveId: active?.id ?? null, activityDirectiveId: step?.directiveId ?? null, activity, countdown: null, ...fields,
			listed: listedThisRun,
			collected: collectedThisRun,
			remaining: directives.reduce((sum, item) => sum + (item.enabled ? item.remaining : 0), 0),
			directiveStatus: Object.fromEntries(directives.map(item => [item.id, { phase: item.phase, reason: item.reason, listed: item.listed, remaining: item.remaining, collected: item.collected, slotsCollected: item.slotsCollected ?? 0, occupied: occupied(item), soldAmount: item.soldAmount ?? 0 }])),
			auction: auctionSlots(ledger, settings.total, { full, scanned, empty: auctionEmpty })
		});
	}
	async function paceAuction(kind) {
		const durationMs = sellDelayMs(timing, kind);
		if (!durationMs) return;
		progress('checking-auction', { countdown: { kind, durationMs, endsAt: Date.now() + durationMs } });
		try { await delay(durationMs, signal); }
		finally { progress('checking-auction'); }
	}
	function purchases(state) {
		for (const entry of state.chat) {
			if (entry.id <= ledger.cursor) continue;
			ledger.cursor = entry.id;
			const sale = auctionChat(entry);
			if (sale?.type === 'auction-payout') {
				if (settings.inspectOnRelist || settings.inspectOnMismatch) payoutRefresh = true;
				continue;
			}
			if (sale?.type !== 'purchase') continue;
			const candidates = ledger.listings.filter(item => !item.sold && item.name === sale.name && (item.chatId ?? 0) < entry.id);
			let amount;
			try { amount = parsePrice(sale.price); } catch { }
			const priced = amount === undefined ? [] : candidates.filter(item => [item.price, item.buyerPrice, item.compactBuyerPrice].includes(amount));
			const equivalent = priced.length ? priced : candidates.filter(item => item.price === null);
			const sameItems = candidates.length && candidates.every(item => sameAuctionItem(item, candidates[0]));
			const candidate = equivalent.at(-1) || (sameItems ? candidates.at(-1) : null);
			const match = candidate && (equivalent.length === 1 || equivalent.every(item => sameAuctionItem(item, candidate)) || sameItems) ? candidate : null;
			if (match) {
				match.sold = true;
				purchasesSinceScan++;
				mismatchResynced = false;
			}
			else if (settings.inspectOnRelist || settings.inspectOnMismatch) {
				// A sale can refer to a listing absent from the local ledger.
				payoutRefresh = true;
			}
			const owners = match
				? directives.filter(item => sameAuctionItem(match, item.target))
				: !candidates.length && (full || settings.inspectOnRelist || settings.inspectOnStart) ? directives.filter(item => item.target.name === sale.name) : [];
			const owner = owners.length === 1 ? owners[0] : null;
			if (candidate || full || settings.inspectOnRelist) {
				full = false;
				// Chat confirms the sale; Your Items or local reconciliation frees the slot after the relist threshold.
				refreshAfterPurchase = true;
			}
			if (owner) {
				if (amount !== undefined) owner.soldAmount = (owner.soldAmount ?? 0) + amount;
				activity = appendSellActivity(activity, 'purchase', { directiveId: owner.id, status: 'completed' });
			}
			onAnalyticsEvent({
				type: 'sold',
				time: Date.now(),
				directiveId: owner?.id ?? null,
				itemId: match?.itemId ?? owner?.target?.itemId ?? '',
				name: match?.name ?? owner?.target?.name ?? sale.name,
				iconKey: match?.iconKey ?? owner?.target?.iconKey ?? '',
				count: match?.count ?? owner?.target?.count ?? 1,
				price: match?.price ?? owner?.price ?? null,
				buyerPrice: match?.buyerPrice ?? null,
				amount: amount ?? match?.price ?? owner?.price ?? null,
				buyer: sale.buyer || ''
			});
		}
	}
	function wait(version, timeoutMs) {
		return new Promise((resolve, reject) => {
			const timer = timeoutMs === undefined ? undefined : setTimeout(done, timeoutMs);
			function clean() { clearTimeout(timer); wake.delete(done); signal.removeEventListener('abort', abort); }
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
			if (limitReached()) { finishAtLimit(); return; }
			const version = changed;
			const state = await remote.state(signal);
			purchases(state);
			const manualContainerRefresh = containerRefreshRequested();
			const requestedKeys = manualContainerRefresh ? containerRefreshKeys() : null;
			const containerMovement = {
				turnSpeed: settings.containerTurnSpeed,
				moveStyle: settings.containerMoveStyle,
				naturalness: settings.containerNaturalness,
				returnToOrigin: settings.containerReturnToOrigin
			};
			const startContainerScan = Boolean(settings.recheckContainersOnStart && !containersScanned && containerTracker && directives.some(item => item.enabled && item.form.autoRefill) && hasEnabledContainers(state));
			if (!recoverCarried && containerTracker && (manualContainerRefresh || startContainerScan)) {
				for (const entry of containerTracker.values()) {
					if (requestedKeys ? requestedKeys.includes(entry.key) : entry.enabled) entry.unreachable = false;
				}
				advanceStep(directives.find(item => item.enabled && item.phase !== 'complete') ?? directives[0], 'inspect-containers');
				progress('checking-containers');
				const waitForContainer = async (predicate, timeoutMs = timing.responseTimeoutMs, timeoutMessage = 'Container action timed out') => {
					const waitEnd = Date.now() + timeoutMs;
					while (true) {
						const next = await remote.state(signal);
						const res = predicate(next);
						if (res) return { state: next, result: res };
						if (Date.now() >= waitEnd) throw new Error(timeoutMessage);
						await delay(Math.min(60, waitEnd - Date.now()), signal);
					}
				};
				const dispatchContainer = async (action, fields = {}, kind) => {
					const delayMs = sellDelayMs(timing, kind || 'action');
					if (delayMs) await delay(delayMs, signal);
					const fresh = await remote.state(signal);
					const payload = typeof fields === 'function' ? fields(fresh) : fields;
					return remote.action(fresh, action, payload, signal);
				};
				await inspectContainers({
					remote, tracker: containerTracker, timing, radius: settings.containerRadius, includeEnderChests: settings.includeEnderChests, movement: containerMovement, keys: requestedKeys, signal,
					read: () => remote.state(signal),
					dispatch: dispatchContainer,
					waitFor: waitForContainer,
					paceInspect: () => delay(sellDelayMs(timing, 'chestInspect'), signal),
					onContainerUpdate,
					onProgress({ phase: cPhase, stepProgress, activeContainerKey, activeContainerPath }) {
						if (step?.kind === 'inspect-containers' && stepProgress) {
							step = { ...step, progress: stepProgress };
							activity = activity.map(entry => entry.id === step.id ? step : entry);
						}
						progress(cPhase, { activeContainerKey: activeContainerKey ?? null, activeContainerPath: activeContainerPath ?? null });
					}
				});
				containersScanned = true;
				// Re-open any directives that had completed due to empty containers if matching stock was found.
				for (const item of directives) {
					if (item.enabled && item.phase === 'complete' && item.form.autoRefill && canRefillDirective(item, await remote.state(signal))) {
						item.phase = 'ready';
						item.reason = '';
					}
				}
				finishStep();
				progress('checking-containers', { refreshingContainers: false, activeContainerKey: null, activeContainerPath: null });
				continue;
			}
			for (const item of directives) {
				const inventory = settings.hotbarMode === 'swap' ? state.inventory : state.inventory.filter(slot => slot.index >= 9 || sameAuctionItem(slot, item.target) && slot.count === item.target.count);
				item.remaining = countAuctionStacks(inventory, item.target);
				if (recoverCarried && sameAuctionItem(state.screen.carried, item.target)) item.remaining++;
				if (item.enabled && item.phase !== 'complete' && !item.remaining && !item.form.autoCollect && !canRefillDirective(item, state)) item.phase = 'complete';
			}
			const pending = directives.filter(item => item.enabled && item.phase !== 'complete');
			const manualRefresh = refreshRequested();
			if (!pending.length && (!manualRefresh || recoverCarried)) {
				advanceStep();
				activity = appendSellActivity(activity, 'run-complete', { status: 'completed' });
				progress('complete');
				return;
			}
			const room = !full && freeSlots() > 0;
			if (!room) refilling.clear();
			const spareSlots = settings.borrow ? Math.max(0, freeSlots() - unfilledAllocations()) : 0;
			const ownsRoom = item => {
				const available = Math.min(unfilledAllocation(item), freeSlots());
				return available > 0 && (refilling.has(item.id) || available >= relistThreshold(item));
			};
			const canBorrow = item => !unfilledAllocation(item) && spareSlots >= relistThreshold(item);
			const next = (recoverCarried && pending.find(item => sameAuctionItem(state.screen.carried, item.target)))
				|| pending.find(item => !item.remaining && (canRefillDirective(item, state) || item.form.autoCollect))
				|| (room && (pending.find(ownsRoom) || pending.find(canBorrow)));
			const relist = refreshAfterPurchase && pending.find(item => item.remaining && purchasesSinceScan >= relistThreshold(item)
				&& (item.slots - ledger.listings.filter(listing => !listing.sold && sameAuctionItem(listing, item.target)).length >= relistThreshold(item)
					|| settings.borrow && ledger.listings.filter(listing => listing.sold && directives.some(owner =>
						owner.phase === 'complete' && sameAuctionItem(listing, owner.target))).length >= relistThreshold(item)));
			const cooldownDirective = relist || ((retryAt || payoutCooldown) && next?.remaining ? next : null);
			if (cooldownDirective && !manualRefresh && !mismatchRefresh && !payoutRefresh && !recoverCarried && !skipRelistCooldown) {
				if (step?.kind === 'wait-slot') finishStep('completed');
				if (!retryAt) {
					purchaseDelay = sellDelayMs(timing, 'purchase');
					retryAt = Date.now() + purchaseDelay;
				}
				const waitMs = retryAt - Date.now();
				if (waitMs > 0) {
					advanceStep(cooldownDirective, 'relist-delay');
					progress('relist-delay', { countdown: { kind: 'purchase', endsAt: retryAt, durationMs: purchaseDelay } });
					await wait(version, Math.min(waitMs, Math.max(0, deadline - Date.now())));
					continue;
				}
				retryAt = 0;
				payoutCooldown = false;
			}
			skipRelistCooldown = false;
			// Reconcile sales from disabled directives without starting a relist cooldown for them.
			const purchaseRefreshReady = relist || refreshAfterPurchase && ledger.listings.some(listing =>
				listing.sold && directives.some(item => !item.enabled && sameAuctionItem(listing, item.target)));
			if (!recoverCarried && (manualRefresh || mismatchRefresh || payoutRefresh || settings.inspectOnRelist && (purchaseRefreshReady || (waitingForSlots && next?.remaining)) || settings.inspectOnStart && !scanned)) {
				const checkingPayout = payoutRefresh;
				payoutRefresh = false;
				mismatchRefresh = false;
				advanceStep(next ?? pending[0], 'inspect');
				progress('checking-auction');
				const snapshot = await inspectAuction({ remote, timing, signal, paceContainer: () => paceAuction('container'), paceNavigation: () => paceAuction('navigation'), paceClose: () => paceAuction('close'), paceCommand: () => paceAuction('command') });
				if (checkingPayout) payoutCooldown = true;
				ledger.listings = snapshot.listings;
				ledger.cursor = snapshot.cursor;
				auctionEmpty = snapshot.empty;
				purchasesSinceScan = 0;
				scanned = true;
				full = false;
				waitingForSlots = false;
				refreshAfterPurchase = false;
				finishStep();
				progress('checking-auction', { refreshingAuction: false });
				continue;
			}
			if (!recoverCarried && purchaseRefreshReady && !settings.inspectOnRelist) {
				const removed = ledger.listings.filter(listing => listing.sold).length;
				ledger.listings = ledger.listings.filter(listing => !listing.sold);
				if (auctionEmpty !== null) auctionEmpty += removed;
				purchasesSinceScan = 0;
				refreshAfterPurchase = false;
				full = false;
				waitingForSlots = false;
				continue;
			}
			if (!next) {
				waitingForSlots = true;
				for (const item of pending) item.phase = 'waiting';
				advanceStep(pending[0], 'wait-slot');
				const waiting = pending[0];
				const total = relistThreshold(waiting);
				const current = Math.min(total, ledger.listings.filter(item => item.sold && sameAuctionItem(item, waiting.target)).length);
				step = { ...step, progress: { current, total } };
				activity = activity.map(entry => entry.id === step.id ? step : entry);
				progress(room || refreshAfterPurchase ? 'waiting-slots' : 'full');
				await wait(version, Number.isFinite(deadline) ? Math.max(0, deadline - Date.now()) : undefined);
				continue;
			}
			if (next.remaining && room) waitingForSlots = false;
			active = next;
			const ownSlots = unfilledAllocation(next);
			const canRefill = room && (ownsRoom(next) || canBorrow(next));
			// Finish filling the allocation even when the hotbar requires more than one batch.
			if (canRefill && ownSlots) refilling.add(next.id);
			const hotbar = state.inventory.filter(slot => slot.index < 9);
			const ready = hotbar.filter(slot => slot.count === next.target.count && sameAuctionItem(slot, next.target)).length;
			const hotbarSlots = settings.hotbarMode === 'swap' ? hotbar.length : ready + hotbar.filter(slot => !slot.count).length;
			// Use already prepared stacks first. Stage at most one hotbar per round.
			const remainingLimit = runLimit.mode === 'listings' ? runLimit.value - totalListed() : Infinity;
			if (remainingLimit <= 0) { finishAtLimit(); return; }
			const batchLimit = recoverCarried ? 1 : Math.max(1, Math.min(ready || hotbarSlots, freeSlots(), ownSlots + spareSlots, next.remaining || Infinity, remainingLimit));
			const initialListed = next.listed;
			const result = await run({
				remote, target: next.target, price: next.price, signal, timing, listingLimit: batchLimit, runLimit,
				autoCollect: next.form.autoCollect, collectStackLimit: resolveCollectStackLimit(next.form.collectStackLimit, next.slots),
				autoRefill: next.form.autoRefill, refillStackLimit: resolveCollectStackLimit(next.form.refillStackLimit, next.slots),
				containerTracker, containerRadius: settings.containerRadius, includeEnderChests: settings.includeEnderChests,
				useShulkersInChests: Boolean(settings.useShulkersInChests), shulkerUnpackMode: settings.shulkerUnpackMode ?? 'deferred', returnShulkersToChest: settings.returnShulkersToChest !== false,
				containerMovement, onContainerUpdate,
				hotbarMode: settings.hotbarMode,
				recoverCarried, initialListed, initialCollected: next.collected, initialSlotsCollected: next.slotsCollected,
				canList: () => next.enabled && canRefill && freeSlots() > 0 && !refreshRequested() && !containerRefreshRequested() && !mismatchRefresh && !payoutRefresh && !(recoverCarried && settings.inspectOnStart) && (occupied(next) < next.slots || settings.borrow && freeSlots() > unfilledAllocations()),
				onListed(state, chatId) {
					const { itemId, name, count, tooltip, iconKey } = next.target;
					const buyerPrice = Math.min(1_000_000_000_000, Math.round(next.price * (1 + next.form.tax / 100)));
					ledger.listings.push({ itemId, name, count, tooltip, iconKey, price: next.price, timeLeft: null, buyerPrice, compactBuyerPrice: parsePrice(formatAuctionPrice(buyerPrice)), chatId });
					if (auctionEmpty !== null) auctionEmpty--;
					onAnalyticsEvent({
						type: 'listed',
						time: Date.now(),
						directiveId: next.id,
						itemId,
						name,
						iconKey,
						count,
						price: next.price,
						buyerPrice
					});
					purchases(state);
				},
				onProgress({ phase, listed, collected, slotsCollected, remaining, completionReason, collectionReason, stepProgress, slot, ...fields }) {
					advanceStep(next, phase.startsWith('orders-') ? 'collect' : phase.startsWith('container-') ? 'refill-container' : listingSteps[phase]);
					if (step?.kind === 'listing-batch') {
						step = { ...step, progress: { current: listed - initialListed, total: batchLimit, phase, slot } };
						activity = activity.map(entry => entry.id === step.id ? step : entry);
					} else if (step?.kind === 'stage-hotbar') {
						step = { ...step, progress: { phase, slot, assembly: stepProgress ?? step.progress?.assembly } };
						activity = activity.map(entry => entry.id === step.id ? step : entry);
					} else if ((step?.kind === 'collect' || step?.kind === 'refill-container') && stepProgress) {
						step = { ...step, progress: stepProgress };
						activity = activity.map(entry => entry.id === step.id ? step : entry);
					}
					listedThisRun += listed - next.listed;
					collectedThisRun += collected - next.collected;
					Object.assign(next, { phase, listed, collected, slotsCollected, remaining, reason: completionReason || collectionReason });
					progress(phase === 'complete' ? 'preparing' : phase, { ...fields, slot });
				}
			});
			if (result.limited || limitReached()) { finishAtLimit(); return; }
			finishStep();
			if (!unfilledAllocation(next) || result.full) refilling.delete(next.id);
			recoverCarried = false;
			active = null;
			if (result.listed > initialListed) mismatchResynced = false;
			if (result.full) {
				if (settings.inspectOnMismatch && !mismatchResynced) {
					mismatchRefresh = true;
					mismatchResynced = true;
				} else {
					full = true;
					waitingForSlots = true;
				}
			}
		}
	} finally {
		unsubscribe();
		events.removeEventListener('change', notify);
		events.removeEventListener('skip-cooldown', onSkipCooldown);
	}
}
