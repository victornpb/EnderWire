import { orderMenus } from '../shared/orders.js';
import { collectOrders } from './order-collect.js';
import { refillFromContainers } from './container-refill.js';
import { planStackAssembly } from './stack-plan.js';
import { defaultSellTiming, sellDelayMs, validateSellTiming } from '../shared/sell-timing.js';
import { delay } from '../shared/async.js';
import { matchesAuctionStack, matchesAuctionItem, sameAuctionItem, isAuctionValueLine, countAuctionStacks, auctionChat, formatAuctionPrice } from '../shared/auction.js';
import { supportsBridge, expectValue } from '../shared/bridge.js';
import { auctionPage } from '../shared/market.js';

export async function runAutoSell({ remote, target, price, signal, onProgress = () => {}, onState = () => {}, random = Math.random, sleep = delay, initialListed = 0, initialCollected = 0, initialSlotsCollected = 0, recoverCarried = false, autoCollect = false, collectStackLimit = 0, autoRefill = false, refillStackLimit = 0, containerTracker = null, containerRadius = 16, includeEnderChests = false, useShulkersInChests = false, shulkerUnpackMode = 'deferred', returnShulkersToChest = true, containerMovement = null, onContainerUpdate = () => {}, hotbarMode = 'swap', mode = 'sell', timing = defaultSellTiming, listingLimit = Infinity, runLimit = { mode: 'until-empty', value: 60 }, canList = () => true, onListed = () => {} }) {
	if (!target || !Number.isInteger(target.count) || target.count < 1 || typeof target.itemId !== 'string' || typeof target.name !== 'string') throw new Error('Select a stack before starting');
	if (!Number.isSafeInteger(price) || price < 1 || price > 1_000_000_000_000) throw new Error('Invalid listing price');
	timing = validateSellTiming(timing);
	const initial = await remote.state(signal);
	if (!supportsBridge(initial, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen'])) throw new Error('Bridge API v1 with guarded inventory and commands is required');
	if (!initial.connected || !initial.enabled) throw new Error('Enable controls before starting auto sell');
	const session = initial.session;
	const epoch = initial.controlEpoch;
	let chatCursor = Math.max(0, ...initial.chat.map(entry => entry.id));
	let listed = initialListed;
	let collected = initialCollected;
	let slotsCollected = initialSlotsCollected;
	let collectionReason = '';
	let completionReason = '';
	let blocked = false;
	let credits = [];
	let fullSerial = 0;
	let lastListing;
	let version = 0;
	let failure;
	let remaining = 0;
	let phase = 'preparing';
	const runDeadline = runLimit.mode === 'time' ? Date.now() + runLimit.value * 60 * 1000 : Infinity;
	function limitReached() { return Date.now() >= runDeadline || listed - initialListed >= listingLimit; }
	function limitedResult() { progress('complete'); return { listed, collected, limited: true, reason: Date.now() >= runDeadline ? 'time' : 'listings' }; }
	function limitError() { const error = new Error('Auto-sell run limit reached'); error.name = 'AutoSellLimitReached'; return error; }
	const wake = new Set();
	let currentSlot = 0;
	function progress(next, slot = currentSlot, countdown = null, stepProgress, extra = {}) { phase = next; currentSlot = slot; onProgress({ phase, slot, listed, remaining, credits: credits.length, countdown, collected, slotsCollected, collectionReason, completionReason, stepProgress, ...extra }); }
	function canUseHotbarSlot(item) { return hotbarMode === 'swap' || !item.count || matchesAuctionStack(item, target); }
	function saleInventory(state) { return state.inventory.filter(item => item.index >= 9 || canUseHotbarSlot(item)); }
	function countRemaining(state) { return countAuctionStacks(saleInventory(state), target); }
	function duration(kind) { return sellDelayMs(timing, kind, random); }
	async function waitDelay(kind, ms) {
		if (!ms) return;
		progress(phase, currentSlot, { kind, endsAt: Date.now() + ms, durationMs: ms });
		try { await sleep(ms, signal); signal?.throwIfAborted(); }
		finally { progress(phase); }
	}
	function observe(state) {
		version++;
		if (!state || !state.connected || !state.enabled || state.session !== session || state.controlEpoch !== epoch) failure = new Error('Auto sell stopped: connection or controls changed');
		if (!failure) {
			remaining = countRemaining(state);
			for (const entry of state.chat) {
				if (entry.id <= chatCursor) continue;
				chatCursor = entry.id;
				const event = auctionChat(entry);
				if (event?.type === 'full') { blocked = true; credits = []; fullSerial++; }
				else if (event?.type === 'purchase' && blocked) credits.push({ readyAt: Date.now() + duration('purchase') });
				else if (event?.type === 'listed' && event.count === target.count && event.name === target.name) lastListing = { id: entry.id, ...event };
			}
		}
		for (const notify of [...wake]) notify();
	}
	async function read() {
		signal?.throwIfAborted();
		const state = await remote.state(signal);
		observe(state);
		if (failure) throw failure;
		return state;
	}
	function game(state) { if (!state.screen.gameplay || state.screen.carried.count) throw new Error('Auto sell stopped: close menus and place the carried stack'); }
	function inventory(state) { if (!state.screen.interactive || !state.screen.inventory || state.screen.carried.count) throw new Error('Auto sell stopped: player inventory or carried stack changed'); }
	function isSellParent(screen) {
		if (!screen.interactive || screen.carried.count) return false;
		if ([orderMenus.edit, orderMenus.own].includes(screen.title) || orderMenus.market.test(screen.title)) return true;
		return (screen.title === 'Auction House' || auctionPage(screen) !== null)
			&& screen.slots.some(item => !item.playerInventory && item.itemId === 'minecraft:chest' && item.name === 'Your Items');
	}
	async function waitFor(predicate, timeoutMs = timing.responseTimeoutMs, timeoutMessage = 'Auction listing confirmation timed out. Check the game before restarting; no command was retried.') {
		const deadline = Math.min(timeoutMs === null ? Infinity : Date.now() + timeoutMs, runDeadline);
		while (true) {
			const currentVersion = version;
			const state = await read();
			const result = predicate(state);
			if (result) return { state, result };
			if (Date.now() >= deadline) throw new Error(timeoutMessage);
			// read() itself observes a snapshot. Only a later push needs to wake this wait.
			if (version > currentVersion + 1) continue;
			await new Promise((resolve, reject) => {
				let timer;
				function cleanup() { clearTimeout(timer); wake.delete(notify); signal?.removeEventListener('abort', abort); }
				function notify() { cleanup(); resolve(); }
				function abort() { cleanup(); reject(signal.reason); }
				wake.add(notify); signal?.addEventListener('abort', abort, { once: true });
				if (Number.isFinite(deadline)) timer = setTimeout(() => { cleanup(); reject(deadline === runDeadline ? limitError() : new Error(timeoutMessage)); }, Math.max(0, deadline - Date.now()));
				if (signal?.aborted) abort();
			});
		}
	}
	const tooltipPrecondition = /^Precondition failed: \[.*,"tooltip",\d+\]$/;
	async function dispatch(action, fields = {}, timingKind) {
		const kind = timingKind || (action === 'open-inventory' ? 'container' : ['close-screen'].includes(action) ? 'close' : ['pause-game', 'resume-game'].includes(action) ? 'container' : action === 'select-hotbar' ? 'hotbar' : action === 'command' ? 'command' : 'action');
		if (action !== 'open-inventory') await waitDelay(kind, duration(kind));
		let response;
		for (let attempt = 0; ; attempt++) {
			const state = await read();
			const payload = typeof fields === 'function' ? fields(state) : fields;
			try {
				response = await remote.action(state, action, payload, signal);
				break;
			} catch (error) {
				if (attempt >= 2 || typeof fields !== 'function' || !tooltipPrecondition.test(error.message)) throw error;
				// Cosmetic value lore can insert or remove a line and shift later tooltip indices before the action runs.
				await sleep(Math.min(250, timing.responseTimeoutMs), signal);
			}
		}
		if (response.state) onState(response.state);
		if (kind === 'container') await waitDelay(kind, duration(kind));
		if (!timingKind && action === 'command') await waitDelay('listing', duration('listing'));
		signal?.throwIfAborted();
		return response;
	}
	function itemGuards(path, item) {
		const guards = [expectValue([...path, 'count'], item.count)];
		if (item.count) {
			guards.push(expectValue([...path, 'itemId'], item.itemId), expectValue([...path, 'name'], item.name));
			for (let index = 0; index < item.tooltip.length; index++) if (!isAuctionValueLine(item.tooltip[index])) guards.push(expectValue([...path, 'tooltip', index], item.tooltip[index]));
		}
		return guards;
	}
	function observedItem(item, expected) { return item.count === expected.count && (!item.count || sameAuctionItem(item, expected)); }
	async function click(state, index, input, button, expected) {
		const slot = state.screen.slots.find(item => item.playerInventory && item.inventoryIndex === index);
		if (!state.screen.interactive || !state.screen.inventory || !slot) throw new Error('The player menu changed before an inventory click');
		const generation = state.screen.generation;
		const indices = [...new Set([index, ...expected.inventory.map(item => item.index)])];
		const beforeCarried = structuredClone(state.screen.carried);
		const beforeInventory = new Map(indices.map(slotIndex => [slotIndex, structuredClone(state.inventory[slotIndex])]));
		await dispatch('container-input', fresh => {
			const currentSlot = fresh.screen.slots.find(item => item.playerInventory && item.inventoryIndex === index);
			if (!fresh.screen.interactive || !fresh.screen.inventory || fresh.screen.generation !== generation || !currentSlot) throw new Error('The player menu changed before an inventory click');
			if (!observedItem(fresh.screen.carried, beforeCarried) || indices.some(slotIndex => !observedItem(fresh.inventory[slotIndex], beforeInventory.get(slotIndex)))) throw new Error('Items changed before an inventory click');
			return {
				expect: [expectValue(['screen', 'generation'], generation), expectValue(['screen', 'inventory'], true), expectValue(['screen', 'interactive'], true), ...itemGuards(['screen', 'carried'], fresh.screen.carried), ...indices.flatMap(slotIndex => itemGuards(['inventory', slotIndex], fresh.inventory[slotIndex]))],
				clicks: [{ slot: currentSlot.slot, input, button }]
			};
		});
		const updated = await waitFor(next => {
			if (!next.screen.interactive || !next.screen.inventory || next.screen.generation !== generation) throw new Error('The player menu changed while waiting for an inventory update');
			return observedItem(next.screen.carried, expected.carried) && expected.inventory.every(item => observedItem(next.inventory[item.index], item));
		}, timing.responseTimeoutMs, 'Inventory update timed out after ' + input + ' in slot ' + index + '. Expected slot counts: ' + expected.inventory.map(item => item.index + '=' + item.count).join(', ') + '; cursor=' + expected.carried.count + '. No click was retried.');
		return updated.state;
	}
	async function assemble(state) {
		while (true) {
			state = await read(); inventory(state);
			progress('combining');
			const plan = await planStackAssembly(saleInventory(state), target, { signal });
			if (!plan) return false;
			for (const [index, step] of plan.entries()) {
				progress('combining', step.index, null, { current: index + 1, total: plan.length });
				state = await read();
				const item = state.inventory[step.index]; const carried = state.screen.carried;
				if (item.count !== step.countBefore || carried.count !== step.cursorBefore || (item.count && !sameAuctionItem(item, target)) || (carried.count && !sameAuctionItem(carried, target))) throw new Error('Items changed while following the stack plan');
				state = await click(state, step.index, 'PICKUP', step.button, { inventory: [{ ...target, index: step.index, count: step.countAfter }], carried: { ...target, count: step.cursorAfter } });
			}
			if (plan.some(step => matchesAuctionStack(state.inventory[step.index], target))) return true;
		}
	}
	function preparedCount(state) {
		return state.inventory.slice(0, 9).filter(item => matchesAuctionStack(item, target)).length;
	}
	function hotbarCapacity(state) {
		return state.inventory.slice(0, 9).filter(canUseHotbarSlot).length;
	}
	async function prepareHotbar() {
		while (true) {
			let state = await read(); inventory(state);
			const needed = Math.min(hotbarCapacity(state), remaining, listingLimit - listed + initialListed) - preparedCount(state);
			if (needed <= 0) return;
			const hotbar = state.inventory.slice(0, 9);
			const empty = hotbar.filter(item => !item.count);
			const destination = empty[0] || hotbar.find(item => canUseHotbarSlot(item) && !matchesAuctionStack(item, target));
			const backpack = state.inventory.slice(9, 36);
			const ready = backpack.find(item => matchesAuctionStack(item, target));
			progress('packing', destination.index);
			if (ready) {
				await click(state, ready.index, 'SWAP', destination.index, { inventory: [{ ...ready, index: destination.index }, { ...destination, index: ready.index }], carried: { count: 0 } });
				continue;
			}
			if (target.count === 1 && empty.length) {
				const pile = [...backpack, ...hotbar.filter(canUseHotbarSlot)].find(item => item.count > 1 && matchesAuctionItem(item, target));
				if (pile) {
					const slots = empty.slice(0, Math.min(needed, pile.count));
					let carried = pile.count;
					state = await click(state, pile.index, 'PICKUP', 0, { inventory: [{ ...pile, count: 0 }], carried: { ...pile, count: carried } });
					for (const slot of slots) {
						progress('packing', slot.index);
						if (state.inventory[slot.index].count) throw new Error('A hotbar slot changed while splitting the stack');
						state = await click(state, slot.index, 'PICKUP', 1, { inventory: [{ ...target, index: slot.index }], carried: { ...pile, count: --carried } });
					}
					if (carried) {
						const rest = (carried > 1 && pile.index < 9 && backpack.find(item => !state.inventory[item.index].count)) || pile;
						if (state.inventory[rest.index].count) throw new Error('The remainder slot changed while splitting the stack');
						await click(state, rest.index, 'PICKUP', 0, { inventory: [{ ...pile, index: rest.index, count: carried }], carried: { count: 0 } });
					}
					continue;
				}
			}
			// Assembly can make a sale stack in any slot. Recount before choosing the next destination.
			if (!await assemble(state)) throw new Error('Could not prepare the remaining sale stacks');
		}
	}
	async function collect() {
		const result = await collectOrders({ target, read, dispatch, waitFor, signal, paceAction: () => waitDelay('action', duration('action')), paceContainer: () => waitDelay('container', duration('container')), returnForSale: mode === 'sell', slotLimit: mode === 'sell' ? collectStackLimit : 0, onProgress(value) { collected = value.collected + collectedBefore; slotsCollected = slotsCollectedBefore + value.stepProgress.current; progress(value.phase, currentSlot, null, value.stepProgress); } });
		collectionReason = result.reason;
		return result;
	}
	async function refillContainers() {
		const result = await refillFromContainers({
			target, remote, tracker: containerTracker, timing, radius: containerRadius, includeEnderChests,
			useShulkersInChests, shulkerUnpackMode, returnShulkersToChest, movement: containerMovement, signal,
			read, dispatch, waitFor, sleep, random,
			paceAction: () => waitDelay('action', duration('action')),
			paceInspect: () => waitDelay('chestInspect', duration('chestInspect')),
			slotLimit: mode === 'sell' ? refillStackLimit : 0,
			onContainerUpdate,
			onProgress(value) {
				collected = value.refilled + collectedBefore;
				slotsCollected = slotsCollectedBefore + value.slotsRefilled;
				progress(value.phase, currentSlot, null, value.stepProgress, {
					activeContainerKey: value.activeContainerKey ?? null,
					activeContainerPath: value.activeContainerPath ?? null
				});
			}
		});
		collectionReason = result.reason === 'empty' ? 'container-empty' : result.reason;
		return result;
	}
	let collectedBefore = initialCollected;
	let slotsCollectedBefore = initialSlotsCollected;
	async function refill() {
		if (autoRefill && containerTracker) {
			collectedBefore = collected;
			slotsCollectedBefore = slotsCollected;
			await refillContainers();
			if (countRemaining(await read()) > 0) return true;
		}
		if (!autoCollect) return false;
		collectedBefore = collected;
		slotsCollectedBefore = slotsCollected;
		await collect();
		return countRemaining(await read()) > 0;
	}
	const unsubscribe = remote.subscribe(observe);
	try {
		let state = await read();
		if (state.screen.carried.count) {
			if (!recoverCarried || !state.screen.interactive || (mode === 'collect' ? state.screen.carried.itemId !== target.itemId : !sameAuctionItem(state.screen.carried, target))) throw new Error('Place the carried stack before starting auto sell');
			const recovered = state.screen.title === orderMenus.collect ? state.screen.carried.count : 0;
			const generation = state.screen.generation;
			const beforeCarried = structuredClone(state.screen.carried);
			await dispatch('close-screen', fresh => {
				if (!fresh.screen.interactive || fresh.screen.generation !== generation || fresh.screen.carried.count !== beforeCarried.count || (mode === 'collect' ? fresh.screen.carried.itemId !== beforeCarried.itemId : !sameAuctionItem(fresh.screen.carried, beforeCarried))) throw new Error('Auto sell stopped: carried stack changed before recovery');
				return { expect: [expectValue(['screen', 'generation'], generation), ...itemGuards(['screen', 'carried'], fresh.screen.carried)] };
			});
			collected += recovered; collectedBefore = collected;
			if (recovered) slotsCollectedBefore = ++slotsCollected;
			({ state } = await waitFor(next => !next.screen.carried.count && (next.screen.gameplay || next.screen.generation !== generation), timing.responseTimeoutMs, 'Carried stack did not return before the timeout.'));
		}
		if (mode === 'collect') { await collect(); progress('complete'); return { listed, collected }; }
		progress('preparing');
		if (state.screen.interactive && !state.screen.inventory) await dispatch('close-screen');
		batches: while (true) {
			if (limitReached()) return limitedResult();
			state = await read();
			remaining = countRemaining(state);
			if (!hotbarCapacity(state) && (remaining || autoCollect || autoRefill)) {
				completionReason = 'hotbar-full';
				progress('complete');
				return { listed, collected };
			}
			if (!remaining) { if (await refill()) continue batches; progress('complete'); return { listed, collected }; }
			if (!canList()) return { listed, collected };
			if (!preparedCount(state)) {
				for (let attempt = 0; ; attempt++) {
					if (!state.screen.interactive) {
						if (state.paused) await dispatch('resume-game');
						progress('opening');
						await dispatch('open-inventory');
					}
					({ state } = await waitFor(next => next.screen.carried.count || next.screen.interactive, timing.responseTimeoutMs, 'Player inventory did not open before the timeout.'));
					const { screen } = state;
					if (screen.interactive && screen.inventory && !screen.carried.count) break;
					if (attempt || !isSellParent(screen)) inventory(state);
					await dispatch('close-screen', { expect: [expectValue(['screen', 'generation'], screen.generation), expectValue(['screen', 'title'], screen.title), expectValue(['screen', 'carried', 'count'], 0)] });
					({ state } = await waitFor(next => next.screen.gameplay && !next.screen.carried.count, timing.responseTimeoutMs, 'Gameplay did not resume after closing the reopened menu.'));
				}
				await prepareHotbar();
			}
			state = await read();
			if (state.screen.interactive) {
				progress('closing');
				await dispatch('close-screen');
			} else if (state.paused) await dispatch('resume-game');
			await waitFor(next => next.screen.gameplay && !next.screen.carried.count, timing.responseTimeoutMs, 'Gameplay did not resume before the timeout.');
			for (let slot = 0; slot < 9; slot++) {
				if (limitReached()) return limitedResult();
				state = await read(); game(state);
				if (!matchesAuctionStack(state.inventory.find(item => item.index === slot), target)) continue;
				while (true) {
					if (limitReached()) return limitedResult();
					state = await read(); game(state);
					if (!remaining) { if (await refill()) continue batches; progress('complete'); return { listed, collected }; }
					if (!matchesAuctionStack(state.inventory.find(item => item.index === slot), target)) break;
					if (!canList()) return { listed, collected };
					if (blocked && listingLimit !== Infinity) return { listed, collected, full: true };
					if (blocked && !credits.length) {
						progress('full', slot);
						await waitFor(next => { game(next); return credits.length > 0 || remaining === 0 || !matchesAuctionStack(next.inventory.find(item => item.index === slot), target); }, null);
						continue;
					}
					if (blocked) {
						const credit = credits[0];
						await waitDelay('purchase', Math.max(0, credit.readyAt - Date.now()));
						state = await read(); game(state);
						if (credits[0] !== credit) continue;
						if (!remaining) { if (await refill()) continue batches; progress('complete'); return { listed, collected }; }
						if (!matchesAuctionStack(state.inventory.find(item => item.index === slot), target)) break;
					}
					progress('selecting', slot);
					try {
						await dispatch('select-hotbar', { slot });
					} catch (error) {
						if (error.message !== 'Close the current screen before selecting a hotbar slot') throw error;
						const { state: reopened } = await waitFor(next => !next.screen.gameplay, timing.responseTimeoutMs, error.message);
						let { screen } = reopened;
						for (let closed = 0; !screen.gameplay; closed++) {
							if (closed === 3 || !isSellParent(screen)) throw error;
							progress('closing', slot);
							await dispatch('close-screen', { expect: [expectValue(['screen', 'generation'], screen.generation), expectValue(['screen', 'title'], screen.title), expectValue(['screen', 'carried', 'count'], 0)] });
							const { state: updated } = await waitFor(next => next.screen.gameplay || next.screen.generation !== screen.generation, timing.responseTimeoutMs, 'Could not close the reopened menu.');
							screen = updated.screen;
						}
						if (screen.carried.count) throw error;
						progress('selecting', slot);
						await dispatch('select-hotbar', { slot });
					}
					state = await read(); game(state);
					if (!matchesAuctionStack(state.inventory.find(item => item.index === slot), target)) break;
					if (state.player.selectedSlot !== slot) throw new Error('Held slot changed; no sell command was sent');
					if (!canList()) return { listed, collected };
					if (blocked && !credits.length) continue;
					if (blocked) credits.shift();
					let outcome;
					for (let cmdAttempt = 0; cmdAttempt < 2; cmdAttempt++) {
						const serial = fullSerial;
						const afterChat = chatCursor;
						progress('listing', slot);
						await dispatch('command', fresh => {
							game(fresh);
							if (fresh.player.selectedSlot !== slot) throw new Error('Held slot changed; no sell command was sent');
							if (!matchesAuctionStack(fresh.inventory[slot], target)) throw new Error('Held stack changed; no sell command was sent');
							return { text: 'ah sell ' + formatAuctionPrice(price), expect: [expectValue(['screen', 'gameplay'], true), expectValue(['screen', 'carried', 'count'], 0), expectValue(['player', 'selectedSlot'], slot), ...itemGuards(['inventory', slot], fresh.inventory[slot])] };
						});
						progress('awaiting', slot);
						try {
							outcome = await waitFor(next => {
								game(next);
								const held = next.inventory.find(item => item.index === slot);
								if (lastListing?.id > afterChat && held.count === 0) return 'listed';
								if (listingLimit === Infinity && !remaining) return 'complete';
								if (fullSerial > serial) return 'full';
								if (!matchesAuctionStack(held, target) && held.count !== 0) throw new Error('Held stack changed while waiting for the auction confirmation. Check the game.');
								return false;
							});
							outcome.serial = serial;
							break;
						} catch (error) {
							if (cmdAttempt === 0 && error.message.startsWith('Auction listing confirmation timed out')) {
								const check = await read();
								const held = check.inventory.find(item => item.index === slot);
								// Only retry if the exact same stack is STILL untouched in the hotbar (server dropped/cooldown-ignored the command).
								if (check.screen.gameplay && !check.screen.carried.count && check.player.selectedSlot === slot && matchesAuctionStack(held, target)) {
									await waitDelay('listing', Math.max(1200, duration('listing')));
									continue;
								}
							}
							throw error;
						}
					}
					if (outcome.result === 'complete') { if (await refill()) continue batches; progress('complete'); return { listed, collected }; }
					if (outcome.result === 'full') {
						if (listingLimit !== Infinity) return { listed, collected, full: true };
						continue;
					}
					if (fullSerial === outcome.serial) { blocked = false; credits = []; }
					listed++; onListed(outcome.state, lastListing.id); progress('listing', slot);
					if (listed - initialListed >= listingLimit || (listingLimit !== Infinity && blocked)) return { listed, collected, full: blocked };
					break;
				}
			}
		}
	} catch (error) {
		if (error.name === 'AutoSellLimitReached') return limitedResult();
		throw error;
	} finally { unsubscribe(); for (const notify of [...wake]) notify(); }
}
