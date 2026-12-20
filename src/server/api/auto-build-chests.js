import { walkToAndOpenContainer } from './container-refill.js';
import { expectValue } from '../shared/bridge.js';
import { CONTAINER_MAX_RADIUS, mergeNearbyContainers } from '../shared/containers.js';
import { defaultSellTiming } from '../shared/sell-timing.js';

function inside(bounds, x, y, z) {
	return bounds && x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY
		&& z >= bounds.minZ && z <= bounds.maxZ;
}

const mainInventory = state => state.inventory.filter(slot => slot.index >= 0 && slot.index < 36);
const hasSpace = state => mainInventory(state).some(slot => !slot.count);
const largest = (state, itemId) => Math.max(0, ...mainInventory(state).filter(slot => slot.itemId === itemId).map(slot => slot.count));

export async function stockBuildMaterials({ remote, read, dispatch, waitFor, build, containers = [], stash, collect, onProgress = () => {}, signal }) {
	const initial = await read();
	const itemId = build.missingItem;
	const protectedItems = new Set([itemId, ...(build.requiredItems || [])]);
	const candidates = mergeNearbyContainers(containers, initial.nearbyContainers, { radius: CONTAINER_MAX_RADIUS }).filter(container => container.enabled
		&& ['chest', 'barrel'].includes(container.kind)
		&& container.dimension === initial.player.dimension
		&& !inside(build.buildBounds, container.x, container.y, container.z)
		&& (!container.doubleChest || !inside(build.buildBounds, container.otherX, container.otherY, container.otherZ)));
	let count = largest(initial, itemId);
	if (!initial.screen.gameplay || initial.screen.carried.count) throw new Error('Close the current menu before retrieving building materials.');
	if (!build.buildBounds) return { count, stashed: false };
	if (!candidates.length) {
		if (collect) throw new Error('No enabled nearby storage container is available. Select a chest or barrel in the Auto Build storage list and keep it within 48 blocks.');
		return { count, stashed: false };
	}
	let stashed = false;
	while (candidates.length && count < build.missingCount) {
		signal?.throwIfAborted();
		const state = await read();
		const free = hasSpace(state);
		if ((free && !collect) || (!free && !stash)) break;
		const distance = container => Math.hypot(container.aimX - state.player.x, container.aimY - state.player.y, container.aimZ - state.player.z);
		candidates.sort((a, b) => distance(a) - distance(b));
		const container = candidates.shift();
		const emit = (phase, fields = {}) => onProgress({ phase, container, activeContainerKey: container.key, itemId, count, ...fields });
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
		async function move(state, slot) {
			await dispatch('container-input', {
				expect: [
					expectValue(['screen', 'generation'], generation),
					expectValue(['screen', 'stateId'], state.screen.stateId),
					expectValue(['screen', 'carried', 'count'], 0),
					expectValue(['screen', 'slots', slot.slot, 'fingerprint'], slot.fingerprint)
				],
				clicks: [{ slot: slot.slot, input: 'QUICK_MOVE', button: 0 }]
			});
		}
		try {
			let open = await read();
			let slots = storage(open);
			if (!hasSpace(open) && stash) {
				const cargo = mainInventory(open).filter(slot => slot.count && slot.index >= 9 && !protectedItems.has(slot.itemId))
					.sort((a, b) => b.count - a.count);
				for (const item of cargo) {
					const destinations = slots.filter(slot => slot.active !== false && !slot.count).length;
					if (!destinations) break;
					const source = open.screen.slots.find(slot => slot.playerInventory && slot.inventoryIndex === item.index
						&& slot.fingerprint === item.fingerprint);
					if (!source) continue;
					await move(open, source);
					open = (await waitFor(next => next.inventory[item.index]?.count < item.count, 1800, 'Could not verify that the stack moved into storage.')).state;
					slots = storage(open);
					const transferred = item.count - open.inventory[item.index].count;
					stashed = true;
					emit('container-stashed', { details: 'Stored ' + transferred + ' ' + item.name + ' at ' + container.x + ', ' + container.y + ', ' + container.z + '.' });
					if (hasSpace(open)) break;
				}
			}
			if (collect && hasSpace(open)) {
				const attempted = new Set();
				while (count < build.missingCount && hasSpace(open)) {
					const sources = slots.filter(slot => slot.active !== false && slot.itemId === itemId && slot.count
						&& slot.fingerprint && !attempted.has(slot.slot));
					sources.sort((a, b) => Math.abs(a.count - (build.desiredCount || build.missingCount))
						- Math.abs(b.count - (build.desiredCount || build.missingCount)));
					const source = sources[0];
					if (!source) break;
					attempted.add(source.slot);
					await move(open, source);
					open = (await waitFor(next => next.screen.generation === generation
						&& next.screen.slots[source.slot]?.count < source.count, 1800, 'Could not verify the material transfer from storage.')).state;
					slots = storage(open);
					count = largest(open, itemId);
					emit('container-collected', { details: 'Collected ' + (source.count - open.screen.slots[source.slot].count) + ' ' + source.name + '.' });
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
	return { count, stashed };
}
