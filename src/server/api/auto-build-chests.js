import { walkToAndOpenContainer } from './container-refill.js';
import { expectValue } from '../shared/bridge.js';
import { CONTAINER_MAX_RADIUS, mergeNearbyContainers, summarizeContainerSlots } from '../shared/containers.js';
import { defaultSellTiming } from '../shared/sell-timing.js';

const mainInventory = state => state.inventory.filter(slot => slot.index >= 0 && slot.index < 36);
const hasSpace = state => mainInventory(state).some(slot => !slot.count);
const hasCapacityForItem = (state, itemId) => hasSpace(state)
	|| mainInventory(state).some(slot => slot.itemId === itemId && slot.count < slot.maxStackSize);
const largest = (state, itemId) => Math.max(0, ...mainInventory(state).filter(slot => slot.itemId === itemId).map(slot => slot.count));
const total = (state, itemId) => mainInventory(state).filter(slot => slot.itemId === itemId).reduce((sum, slot) => sum + slot.count, 0);

export async function stockBuildMaterials({ remote, read, dispatch, waitFor, build, containers = [], stash, collect, onProgress = () => {}, onContainerUpdate = () => {}, signal }) {
	const initial = await read();
	const itemId = build.missingItem;
	const needs = new Map();
	for (const entry of Array.isArray(build.materialNeeds) ? build.materialNeeds : []) {
		if (entry && typeof entry.itemId === 'string' && Number.isInteger(entry.count) && entry.count > 0)
			needs.set(entry.itemId, Math.max(needs.get(entry.itemId) || 0, Math.min(99, entry.count)));
	}
	if (itemId && Number.isInteger(build.missingCount) && build.missingCount > 0)
		needs.set(itemId, Math.max(needs.get(itemId) || 0, build.missingCount));
	if (!needs.size) return { count: 0, stashed: false };
	const orderedNeeds = [...needs].sort(([a], [b]) => Number(b === itemId) - Number(a === itemId));
	const protectedItems = new Set([itemId, ...needs.keys(), ...(build.requiredItems || [])]);
	const nearby = mergeNearbyContainers(containers, initial.nearbyContainers, { radius: CONTAINER_MAX_RADIUS }).filter(container => container.enabled
		&& ['chest', 'barrel'].includes(container.kind)
		&& container.dimension === initial.player.dimension);
	function cachedMatches(container) {
		let score = 0;
		for (const item of container.items || []) if (needs.has(item.itemId)) score += item.count;
		return score;
	}
	// Visit known sources first. If their saved contents are stale or insufficient,
	// continue through every enabled nearby container once before reporting a miss.
	const candidates = [...nearby];
	const cachedRequested = container => (container.items || []).some(item => item.itemId === itemId && item.count > 0);
	candidates.sort((a, b) => Number(cachedRequested(b)) - Number(cachedRequested(a)) || cachedMatches(b) - cachedMatches(a)
		|| Number(Boolean(a.scanned)) - Number(Boolean(b.scanned))
		|| Math.hypot(a.aimX - initial.player.x, a.aimY - initial.player.y, a.aimZ - initial.player.z)
			- Math.hypot(b.aimX - initial.player.x, b.aimY - initial.player.y, b.aimZ - initial.player.z));
	let count = largest(initial, itemId);
	if (!initial.screen.gameplay || initial.screen.carried.count) throw new Error('Close the current menu before retrieving building materials.');
	if (!build.buildBounds) return { count, stashed: false };
	if (!candidates.length) {
		if (collect) {
			if (nearby.length) throw new Error('Saved container checks show no current layer materials. Use Check all to refresh storage contents.');
			throw new Error('No enabled nearby storage container is available. Select a chest or barrel in the Auto Build storage list and keep it within 48 blocks.');
		}
		return { count, stashed: false };
	}
	let stashed = false;
	const needsItem = (state, id, target) => id === itemId ? largest(state, id) < target : total(state, id) < target;
	const remaining = () => [...needs].filter(([id, target]) => needsItem(latest, id, target));
	let latest = initial;
	while (candidates.length && remaining().length) {
		signal?.throwIfAborted();
		const state = latest = await read();
		const canCollect = collect && [...needs].some(([id, target]) => needsItem(state, id, target) && hasCapacityForItem(state, id));
		const canStash = stash && !hasSpace(state);
		if (!canCollect && !canStash) break;
		let container = candidates.shift();
		const emit = (phase, fields = {}) => onProgress({ phase, container, activeContainerKey: container.key, itemId, count: largest(latest, itemId), ...fields });
		emit('container-walking');
		const opened = await walkToAndOpenContainer({
			container, remote, read, dispatch, waitFor, signal, timing: defaultSellTiming, radius: CONTAINER_MAX_RADIUS,
			onPhase: (phase, nav) => emit(phase, { activeContainerPath: nav?.waypoints || [] })
		});
		if (!opened.opened) {
			emit('container-unavailable', { details: opened.reason });
			continue;
		}
		const generation = opened.state.screen.generation;
		const storageSize = container.doubleChest ? 54 : 27;
		function storage(state) {
			const screen = state.screen;
			if (!screen.interactive || screen.generation !== generation || screen.carried.count)
				throw new Error('The storage menu changed during material transfer.');
			const slots = screen.slots.filter(slot => !slot.playerInventory);
			if (slots.length !== storageSize) throw new Error('The storage menu has an unexpected slot layout.');
			return slots;
		}
		async function move(slot) {
			await dispatch('container-input', fresh => {
				storage(fresh);
				const current = fresh.screen.slots.find(entry => entry.slot === slot.slot);
				if (!current || current.fingerprint !== slot.fingerprint || current.playerInventory !== slot.playerInventory)
					throw new Error('The source stack changed before the storage transfer.');
				return {
					expect: [
						expectValue(['screen', 'generation'], generation),
						expectValue(['screen', 'carried', 'count'], 0),
						expectValue(['screen', 'slots', slot.slot, 'fingerprint'], slot.fingerprint)
					],
					clicks: [{ slot: slot.slot, input: 'QUICK_MOVE', button: 0 }]
				};
			});
		}
		try {
			let open = await read();
			let slots = storage(open);
			function remember() {
				const updated = { ...container, scanned: true, checkedAt: Date.now(), unreachable: false, unreachableReason: '', items: summarizeContainerSlots(slots) };
				onContainerUpdate(updated);
				return updated;
			}
			container = remember();
			if (!hasSpace(open) && stash) {
				const cargo = mainInventory(open).filter(slot => slot.count && slot.index >= 9 && !protectedItems.has(slot.itemId))
					.sort((a, b) => b.count - a.count);
				for (const item of cargo) {
					const destinations = slots.filter(slot => slot.active !== false && !slot.count).length;
					if (!destinations) break;
					const source = open.screen.slots.find(slot => slot.playerInventory && slot.inventoryIndex === item.index
						&& slot.fingerprint === item.fingerprint);
					if (!source) continue;
					await move(source);
					open = (await waitFor(next => next.inventory[item.index]?.count < item.count, 1800, 'Could not verify that the stack moved into storage.')).state;
					slots = storage(open);
					const transferred = item.count - open.inventory[item.index].count;
					stashed = true;
					latest = open;
					container = remember();
					emit('container-stashed', { details: 'Stored ' + transferred + ' ' + item.name + ' at ' + container.x + ', ' + container.y + ', ' + container.z + '.' });
					if (hasSpace(open)) break;
				}
			}
			if (collect) {
				for (const [needId, target] of orderedNeeds) {
					if (needId !== itemId && needs.has(itemId) && needsItem(open, itemId, needs.get(itemId))) break;
					while (needsItem(open, needId, target) && hasCapacityForItem(open, needId)) {
						const sources = slots.filter(slot => slot.active !== false && slot.itemId === needId && slot.count && slot.fingerprint);
						sources.sort((a, b) => Math.abs(a.count - target) - Math.abs(b.count - target));
						const source = sources[0];
						if (!source) break;
						await move(source);
						open = (await waitFor(next => next.screen.generation === generation
							&& next.screen.slots[source.slot]?.count < source.count, 1800, 'Could not verify the material transfer from storage.')).state;
						slots = storage(open);
						latest = open;
						container = remember();
						emit('container-collected', { details: 'Collected ' + (source.count - open.screen.slots[source.slot].count) + ' ' + source.name + '.' });
					}
				}
			}
		} finally {
			if (!signal?.aborted) {
				const open = await read();
				if (open.screen.interactive && open.screen.generation === generation && !open.screen.carried.count) {
					await dispatch('close-screen', {
						expect: [expectValue(['screen', 'generation'], generation), expectValue(['screen', 'carried', 'count'], 0)]
					});
					await waitFor(next => next.screen.gameplay, 2500, 'Storage menu did not close.');
				}
			}
		}
	}
	return { count: largest(latest, itemId), stashed };
}
