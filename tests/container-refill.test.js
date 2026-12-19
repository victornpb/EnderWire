import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';
import { defaultAuctionSlots, defaultSellForm } from '../src/server/shared/auction.js';
import { fixture } from './fixture.js';

const selection = { itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'], maxStackSize: 64, iconKey: 'deepslate' };
const zeroTiming = Object.fromEntries(Object.keys(defaultSellTiming).map(key => [key, key === 'responseTimeoutMs' ? 5000 : 0]));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate, timeoutMs = 10000) {
	const end = Date.now() + timeoutMs;
	while (!(await predicate())) {
		if (Date.now() > end) throw new Error('Timed out waiting for container refill condition');
		await pause(10);
	}
}

function makeContainerSlot(slot, itemId, name, count, tooltip = [name]) {
	return {
		slot, itemId, name, count, tooltip,
		maxStackSize: 64,
		stackKey: `${itemId}:${count}:${slot}`,
		iconKey: itemId,
		fingerprint: `${itemId}:${count}:${slot}:${Math.random().toString(36).slice(2, 7)}`,
		playerInventory: false
	};
}

async function setupWorld(t, { containers = [], sellPreferences } = {}) {
	const state = fixture();
	state.enabled = true;
	state.sequence = 0;
	state.capabilities.nearbyContainers = true;
	state.capabilities.pathfinding = true;
	state.player.x = 0.5;
	state.player.y = 64;
	state.player.z = 0.5;
	state.player.yaw = 0;
	state.player.pitch = 0;
	state.player.dimension = 'minecraft:overworld';
	Object.assign(state.screen, { interactive: false, gameplay: true, inventory: true });

	const worldContainers = new Map();
	for (const entry of containers) {
		worldContainers.set(entry.key, {
			...entry,
			slots: entry.slots.map(s => ({ ...s }))
		});
	}

	function refreshNearby() {
		state.nearbyContainers = [...worldContainers.values()].map(c => ({
			key: c.key,
			blockId: c.blockId || 'minecraft:chest',
			kind: c.kind || 'chest',
			name: c.name || 'Chest',
			dimension: c.dimension || 'minecraft:overworld',
			x: c.x, y: c.y, z: c.z,
			aimX: c.x + 0.5, aimY: c.y + 0.5, aimZ: c.z + 0.5,
			doubleChest: Boolean(c.doubleChest),
			distance: Math.round(Math.hypot(c.x + 0.5 - state.player.x, c.y + 0.5 - (state.player.y + 1.62), c.z + 0.5 - state.player.z) * 100) / 100
		}));
	}
	refreshNearby();

	const playerSlots = state.screen.slots;
	const listeners = new Set();
	const calls = [];
	const openedKeys = [];
	let openContainerKey = null;

	function publish() {
		refreshNearby();
		state.sequence = (state.sequence || 0) + 1;
		for (const listener of listeners) listener(structuredClone(state));
	}

	function updateTargetBlock() {
		// Find closest container within reach that player is roughly facing.
		const eye = { x: state.player.x, y: state.player.y + 1.62, z: state.player.z };
		const radYaw = (state.player.yaw * Math.PI) / 180;
		const radPitch = (state.player.pitch * Math.PI) / 180;
		const dirX = -Math.sin(radYaw) * Math.cos(radPitch);
		const dirY = -Math.sin(radPitch);
		const dirZ = Math.cos(radYaw) * Math.cos(radPitch);

		let hit = { type: 'miss' };
		for (const c of worldContainers.values()) {
			const dx = c.x + 0.5 - eye.x;
			const dy = c.y + 0.5 - eye.y;
			const dz = c.z + 0.5 - eye.z;
			const dist = Math.hypot(dx, dy, dz);
			if (dist > 4.2) continue;
			const dot = (dx * dirX + dy * dirY + dz * dirZ) / dist;
			if (dot > 0.92) {
				hit = { type: 'block', name: c.name, id: c.blockId || 'minecraft:chest', x: c.x, y: c.y, z: c.z };
				break;
			}
		}
		state.target = hit;
	}

	function buildContainerScreen(container) {
		const topSlots = Array.from({ length: 27 }, (_, slot) => {
			const item = container.slots.find(s => s.slot === slot);
			return item ? { ...item, playerInventory: false } : makeContainerSlot(slot, 'minecraft:air', '', 0, []);
		});
		const invSlots = state.inventory.slice(0, 36).map((item, idx) => ({
			...item,
			slot: 27 + idx,
			playerInventory: true,
			inventoryIndex: idx
		}));
		return [...topSlots, ...invSlots];
	}

	const server = createGateway({
		password: 'secret',
		sellPreferences,
		async bridge(path, method, body) {
			calls.push({ path, method, body });
			if (path === '/state') return { status: 200, body: structuredClone(state) };
			if (path === '/enable') state.enabled = true;
			if (path === '/stop') { state.enabled = false; state.controlEpoch++; }
			if (path === '/path') {
				const target = [...worldContainers.values()].find(c => c.x === body.x && c.y === body.y && c.z === body.z);
				if (!target || target.blocked) {
					return { status: 200, body: { reachable: false, reason: 'Blocked path' } };
				}
				const standX = target.x + 0.5;
				const standZ = target.z > state.player.z ? target.z - 1.5 : target.z + 2.5;
				const dist = Math.hypot(target.x + 0.5 - state.player.x, target.z + 0.5 - state.player.z);
				const waypoints = dist > 3.4 ? [{ x: standX, y: target.y, z: standZ, jump: false }] : [];
				return {
					status: 200,
					body: {
						reachable: true,
						waypoints,
						standPos: { x: standX, y: target.y, z: standZ },
						aim: { x: target.x + 0.5, y: target.y + 0.5, z: target.z + 0.5 }
					}
				};
			}
			if (path === '/action') {
				if (body.action === 'input') {
					state.player.yaw += body.yawDelta || 0;
					state.player.pitch = Math.max(-90, Math.min(90, state.player.pitch + (body.pitchDelta || 0)));
					if (Array.isArray(body.controls)) {
						const rad = (state.player.yaw * Math.PI) / 180;
						const fx = -Math.sin(rad), fz = Math.cos(rad);
						const rx = -fz, rz = fx;
						let mx = 0, mz = 0;
						if (body.controls.includes('key.forward')) { mx += fx; mz += fz; }
						if (body.controls.includes('key.back')) { mx -= fx; mz -= fz; }
						if (body.controls.includes('key.right')) { mx += rx; mz += rz; }
						if (body.controls.includes('key.left')) { mx -= rx; mz -= rz; }
						const len = Math.hypot(mx, mz);
						if (len > 0) {
							state.player.x += (mx / len) * 0.65;
							state.player.z += (mz / len) * 0.65;
						}
					}
					updateTargetBlock();
				} else if (body.action === 'key-press' && body.binding === 'key.use') {
					updateTargetBlock();
					if (state.target.type === 'block') {
						const c = [...worldContainers.values()].find(item => item.x === state.target.x && item.y === state.target.y && item.z === state.target.z);
						if (c) {
							openContainerKey = c.key;
							openedKeys.push(c.key);
							Object.assign(state.screen, {
								title: c.name,
								interactive: true,
								gameplay: false,
								inventory: false,
								generation: state.screen.generation + 1,
								slots: buildContainerScreen(c)
							});
						}
					}
				} else if (body.action === 'open-inventory') {
					Object.assign(state.screen, { title: 'Inventory', interactive: true, gameplay: false, inventory: true, slots: playerSlots, generation: state.screen.generation + 1 });
				} else if (body.action === 'close-screen') {
					openContainerKey = null;
					Object.assign(state.screen, { title: 'Game', interactive: false, gameplay: true, inventory: true, slots: playerSlots, generation: state.screen.generation + 1 });
				} else if (body.action === 'select-hotbar') {
					state.player.selectedSlot = body.slot;
				} else if (body.action === 'container-input') {
					for (const entry of body.expect || []) {
						assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
					}
					const click = body.clicks[0];
					const clickedSlot = state.screen.slots[click.slot];
					if (openContainerKey) {
						const c = worldContainers.get(openContainerKey);
						if (click.input === 'QUICK_MOVE' && !clickedSlot.playerInventory) {
							const emptyIdx = state.inventory.findIndex(item => item.index >= 0 && item.index < 36 && !item.count);
							if (emptyIdx >= 0) {
								state.inventory[emptyIdx] = { ...clickedSlot, index: emptyIdx, ...(emptyIdx < 9 ? { hotbarIndex: emptyIdx } : {}) };
								c.slots = c.slots.filter(s => s.slot !== clickedSlot.slot);
							}
							state.screen.slots = buildContainerScreen(c);
						} else if (click.input === 'PICKUP') {
							if (!clickedSlot.playerInventory) {
								// Pick up from container into cursor
								state.screen.carried = { ...clickedSlot };
								c.slots = c.slots.filter(s => s.slot !== clickedSlot.slot);
							} else {
								// Place carried into player inventory
								const invIdx = clickedSlot.inventoryIndex;
								state.inventory[invIdx] = { ...state.screen.carried, index: invIdx, ...(invIdx < 9 ? { hotbarIndex: invIdx } : {}) };
								state.screen.carried = { count: 0, itemId: 'minecraft:air', name: '', tooltip: [], fingerprint: 'cursor-empty' };
							}
							state.screen.slots = buildContainerScreen(c);
						}
					} else if (click.input === 'SWAP') {
						const sourceIndex = clickedSlot.inventoryIndex;
						const source = state.inventory[sourceIndex];
						const dest = state.inventory[click.button];
						state.inventory[click.button] = { ...source, index: click.button, hotbarIndex: click.button };
						state.inventory[sourceIndex] = { ...dest, index: sourceIndex };
					}
				} else if (body.action === 'command') {
					const item = state.inventory[state.player.selectedSlot];
					state.chat.push({ id: state.chat.at(-1).id + 1, kind: 'system', text: `You listed ${item.count} ${item.name} for $ ${body.text.slice(8).toUpperCase()} (+$ 900 tax)` });
					Object.assign(item, { count: 0, itemId: 'minecraft:air', name: '', tooltip: [], fingerprint: 'empty' });
				}
			}
			publish();
			return { status: 200, body: { ok: true, state: structuredClone(state) } };
		},
		async stream(path, onData, signal) {
			listeners.add(onData);
			onData(structuredClone(state));
			await new Promise(resolve => signal.addEventListener('abort', () => { listeners.delete(onData); resolve(); }, { once: true }));
		}
	});

	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const remote = createRemote({ baseUrl: `http://127.0.0.1:${server.address().port}`, password: 'secret' });
	t.after(async () => {
		remote.close();
		await server.dispatch('stop', {});
		await server.sell.settled();
		server.closeSockets();
		server.closeAllConnections();
		server.close();
	});
	return { state, remote, calls, openedKeys, worldContainers, publish };
}

test('auto-sell walks naturally to checked containers, refills matching items, ignores unchecked containers, and caches contents', async t => {
	const { remote, calls, openedKeys, worldContainers } = await setupWorld(t, {
		containers: [
			{
				key: 'minecraft:overworld:0,64,6',
				kind: 'shulker',
				blockId: 'minecraft:red_shulker_box',
				name: 'Red Shulker Box',
				x: 0, y: 64, z: 6,
				slots: [
					makeContainerSlot(0, 'minecraft:deepslate', 'Deepslate', 64),
					makeContainerSlot(1, 'minecraft:deepslate', 'Deepslate', 64)
				]
			},
			{
				key: 'minecraft:overworld:4,64,0',
				kind: 'chest',
				blockId: 'minecraft:chest',
				name: 'Unchecked Chest',
				x: 4, y: 64, z: 0,
				slots: [makeContainerSlot(0, 'minecraft:deepslate', 'Deepslate', 64)]
			}
		]
	});

	// Check only the Red Shulker Box (leave Unchecked Chest unchecked).
	const updated = await remote.updateSellContainers({
		containers: [{
			key: 'minecraft:overworld:0,64,6',
			kind: 'shulker',
			blockId: 'minecraft:red_shulker_box',
			name: 'Red Shulker Box',
			dimension: 'minecraft:overworld',
			x: 0, y: 64, z: 6,
			enabled: true
		}]
	});
	assert.equal(updated.containers.length, 1);
	assert.equal(updated.containers[0].enabled, true);

	const directive = {
		id: 'dir-deepslate',
		enabled: true,
		slots: 2,
		relistThreshold: null,
		selection,
		form: { ...defaultSellForm, autoRefill: true, refillStackLimit: null }
	};

	await remote.startSell({
		directives: [directive],
		settings: { ...defaultAuctionSlots, total: 6, containerRadius: 10 },
		timing: zeroTiming
	});

	let status;
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.running && status.phase === 'complete';
	});
	status = await remote.sellStatus();

	assert.equal(status.phase, 'complete');
	assert.equal(status.listed, 2);
	// Should have walked via input actions and opened ONLY the checked shulker!
	assert.ok(calls.some(c => c.path === '/path'));
	assert.ok(calls.some(c => c.path === '/action' && c.body.action === 'input' && c.body.controls.includes('key.forward')));
	assert.deepEqual(openedKeys, ['minecraft:overworld:0,64,6']);

	// Container tracker should remember that the shulker is now scanned and empty!
	const trackedShulker = status.containers.find(c => c.key === 'minecraft:overworld:0,64,6');
	assert.equal(trackedShulker.scanned, true);
	assert.equal(trackedShulker.items.length, 0);
	assert.equal(worldContainers.get('minecraft:overworld:4,64,0').slots.length, 1);
});

test('rechecking containers scans enabled containers and updates cached contents without starting a sell run', async t => {
	const { state, remote, openedKeys } = await setupWorld(t, {
		containers: [
			{
				key: 'minecraft:overworld:0,64,3',
				kind: 'barrel',
				blockId: 'minecraft:barrel',
				name: 'Stock Barrel',
				x: 0, y: 64, z: 3,
				slots: [
					makeContainerSlot(0, 'minecraft:deepslate', 'Deepslate', 64),
					makeContainerSlot(1, 'minecraft:diamond', 'Diamond', 16)
				]
			}
		]
	});

	await remote.updateSellContainers({
		containers: [{
			key: 'minecraft:overworld:0,64,3',
			kind: 'barrel',
			blockId: 'minecraft:barrel',
			name: 'Stock Barrel',
			dimension: 'minecraft:overworld',
			x: 0, y: 64, z: 3,
			enabled: true
		}]
	});

	await remote.refreshSellContainers({
		session: state.session,
		settings: { ...defaultAuctionSlots, containerRadius: 8 },
		timing: zeroTiming
	});

	let status;
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.refreshingContainers;
	});
	status = await remote.sellStatus();

	assert.equal(status.containerError, '');
	assert.deepEqual(openedKeys, ['minecraft:overworld:0,64,3']);
	const barrel = status.containers.find(c => c.key === 'minecraft:overworld:0,64,3');
	assert.equal(barrel.scanned, true);
	assert.equal(barrel.items.length, 2);
	assert.equal(barrel.items[0].name, 'Deepslate');
	assert.equal(barrel.items[0].count, 64);
	assert.equal(barrel.items[1].name, 'Diamond');
	assert.equal(barrel.items[1].count, 16);
});

test('auto-sell avoids re-exploring scanned empty containers until rechecked', async t => {
	const { remote, openedKeys } = await setupWorld(t, {
		containers: [
			{
				key: 'minecraft:overworld:0,64,3',
				kind: 'chest',
				blockId: 'minecraft:chest',
				name: 'Empty Chest',
				x: 0, y: 64, z: 3,
				slots: []
			},
			{
				key: 'minecraft:overworld:0,64,6',
				kind: 'shulker',
				blockId: 'minecraft:blue_shulker_box',
				name: 'Blue Shulker Box',
				x: 0, y: 64, z: 6,
				slots: [makeContainerSlot(0, 'minecraft:deepslate', 'Deepslate', 64)]
			}
		]
	});

	await remote.updateSellContainers({
		containers: [
			{ key: 'minecraft:overworld:0,64,3', kind: 'chest', name: 'Empty Chest', dimension: 'minecraft:overworld', x: 0, y: 64, z: 3, enabled: true },
			{ key: 'minecraft:overworld:0,64,6', kind: 'shulker', name: 'Blue Shulker Box', dimension: 'minecraft:overworld', x: 0, y: 64, z: 6, enabled: true }
		]
	});

	// First run: explores Empty Chest (closer), sees it's empty, then opens Blue Shulker Box and lists 1 stack.
	const directive = {
		id: 'dir-deepslate',
		enabled: true,
		slots: 2,
		relistThreshold: null,
		selection,
		form: { ...defaultSellForm, autoRefill: true, refillStackLimit: null }
	};
	await remote.startSell({
		directives: [directive],
		settings: { ...defaultAuctionSlots, total: 6, containerRadius: 10 },
		timing: zeroTiming
	});
	let status;
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.running && status.phase === 'complete';
	});
	assert.deepEqual(openedKeys, ['minecraft:overworld:0,64,3', 'minecraft:overworld:0,64,6']);

	// Second run: both containers are already scanned and empty, so it should NOT walk to or open either!
	openedKeys.length = 0;
	await remote.startSell({
		directives: [directive],
		settings: { ...defaultAuctionSlots, total: 6, containerRadius: 10 },
		timing: zeroTiming
	});
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.running && status.phase === 'complete';
	});
	assert.deepEqual(openedKeys, []);
});

test('container refill ignores cosmetic fingerprint changes between stack pickups', async t => {
	const { remote, worldContainers } = await setupWorld(t, {
		containers: [
			{
				key: 'minecraft:overworld:0,64,3',
				kind: 'shulker',
				blockId: 'minecraft:red_shulker_box',
				name: 'Shulker Box',
				x: 0, y: 64, z: 3,
				slots: [
					makeContainerSlot(0, 'minecraft:deepslate', 'Deepslate', 64, ['Deepslate', '~$45k']),
					makeContainerSlot(7, 'minecraft:deepslate', 'Deepslate', 64, ['Deepslate', '~$45k'])
				]
			}
		]
	});

	await remote.updateSellContainers({
		containers: [{
			key: 'minecraft:overworld:0,64,3',
			kind: 'shulker',
			blockId: 'minecraft:red_shulker_box',
			name: 'Shulker Box',
			dimension: 'minecraft:overworld',
			x: 0, y: 64, z: 3,
			enabled: true
		}]
	});

	// Mutate slot 7's fingerprint & cosmetic value line continuously while running.
	const timer = setInterval(() => {
		const slot7 = worldContainers.get('minecraft:overworld:0,64,3')?.slots.find(s => s.slot === 7);
		if (slot7) {
			slot7.fingerprint = 'mutated-' + Math.random().toString(36).slice(2);
			slot7.tooltip = ['Deepslate', '~$' + (40 + Math.floor(Math.random() * 10)) + 'k'];
		}
	}, 5);
	t.after(() => clearInterval(timer));

	await remote.startSell({
		directives: [{
			id: 'dir-deepslate',
			enabled: true,
			slots: 2,
			relistThreshold: null,
			selection,
			form: { ...defaultSellForm, autoRefill: true, refillStackLimit: null }
		}],
		settings: { ...defaultAuctionSlots, total: 6, containerRadius: 8 },
		timing: zeroTiming
	});

	let status;
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.running && status.phase === 'complete';
	});
	status = await remote.sellStatus();
	assert.equal(status.phase, 'complete');
	assert.equal(status.listed, 2);
});

test('single-container on-demand check inspects only the requested container and preserves custom labels', async t => {
	const { state, remote, openedKeys } = await setupWorld(t, {
		containers: [
			{
				key: 'minecraft:overworld:0,64,3',
				kind: 'shulker',
				blockId: 'minecraft:purple_shulker_box',
				name: 'Purple Shulker Box',
				x: 0, y: 64, z: 3,
				slots: [makeContainerSlot(0, 'minecraft:totem_of_undying', 'Totem of Undying', 1)]
			},
			{
				key: 'minecraft:overworld:3,64,0',
				kind: 'chest',
				blockId: 'minecraft:chest',
				name: 'Other Chest',
				x: 3, y: 64, z: 0,
				slots: [makeContainerSlot(0, 'minecraft:diamond', 'Diamond', 10)]
			}
		]
	});

	// Set a custom label on the shulker while leaving it unchecked (enabled: false).
	const labeled = await remote.updateSellContainers({
		containers: [{
			key: 'minecraft:overworld:0,64,3',
			kind: 'shulker',
			blockId: 'minecraft:purple_shulker_box',
			name: 'Purple Shulker Box',
			label: 'Totem Stash',
			dimension: 'minecraft:overworld',
			x: 0, y: 64, z: 3,
			enabled: false
		}]
	});
	assert.equal(labeled.containers[0].label, 'Totem Stash');
	assert.equal(labeled.containers[0].enabled, false);

	// Force-check ONLY the purple shulker on demand.
	await remote.refreshSellContainers({
		session: state.session,
		keys: ['minecraft:overworld:0,64,3'],
		settings: { ...defaultAuctionSlots, containerRadius: 8, containerTurnSpeed: 'fast', containerMoveStyle: 'sprint', containerNaturalness: 'low' },
		timing: zeroTiming
	});

	let status;
	await waitFor(async () => {
		status = await remote.sellStatus();
		return !status.refreshingContainers;
	});
	status = await remote.sellStatus();

	assert.equal(status.containerError, '');
	assert.deepEqual(openedKeys, ['minecraft:overworld:0,64,3']);
	const shulker = status.containers.find(c => c.key === 'minecraft:overworld:0,64,3');
	assert.equal(shulker.label, 'Totem Stash');
	assert.equal(shulker.scanned, true);
	assert.equal(shulker.items[0].name, 'Totem of Undying');
});

test('nested shulker box detection matches target items in shulker tooltips and validates settings', async () => {
	const { countContainerMatchingItems, isShulkerBoxItem, shulkerContainsTarget } = await import('../src/server/shared/containers.js');
	const { defaultAuctionSlots, validateAuctionSlots } = await import('../src/server/shared/auction.js');

	const shulkerWithCane = {
		itemId: 'minecraft:lime_shulker_box',
		name: 'Lime Shulker Box',
		count: 1,
		tooltip: ['Lime Shulker Box', 'Sugar Cane x64', 'Sugar Cane x64', 'and 25 more...']
	};
	const shulkerWithOther = {
		itemId: 'minecraft:shulker_box',
		name: 'Shulker Box',
		count: 1,
		tooltip: ['Shulker Box', 'Cobblestone x64']
	};
	const caneTarget = { itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 64, tooltip: ['Sugar Cane'] };

	assert.equal(isShulkerBoxItem(shulkerWithCane), true);
	assert.equal(shulkerContainsTarget(shulkerWithCane, caneTarget), true);
	assert.equal(shulkerContainsTarget(shulkerWithOther, caneTarget), false);

	const chest = { items: [shulkerWithCane, shulkerWithOther] };
	assert.equal(countContainerMatchingItems(chest, caneTarget, { includeNestedShulkers: false }), 0);
	assert.equal(countContainerMatchingItems(chest, caneTarget, { includeNestedShulkers: true }), 128);

	const shulkerWithHiddenTotems = {
		itemId: 'minecraft:shulker_box',
		name: 'Shulker Box',
		count: 1,
		tooltip: ['Shulker Box', '~$ 401K', 'Contains 27 stack(s)', 'Left Shift: view contents'],
		contents: [{ itemId: 'minecraft:totem_of_undying', name: 'Totem of Undying', count: 27, maxStackSize: 1, iconKey: 'totem' }]
	};
	const totemTarget = { itemId: 'minecraft:totem_of_undying', name: 'Totem of Undying', count: 1, tooltip: ['Totem of Undying'] };
	assert.equal(shulkerContainsTarget(shulkerWithHiddenTotems, totemTarget), true);

	const validated = validateAuctionSlots({ ...defaultAuctionSlots, useShulkersInChests: true, shulkerUnpackMode: 'eager', returnShulkersToChest: false });
	assert.equal(validated.useShulkersInChests, true);
	assert.equal(validated.shulkerUnpackMode, 'eager');
	assert.equal(validated.returnShulkersToChest, false);
});

test('shifted container constellation matching recovers checked state, labels, and cached contents across random (X, Z) offsets', async () => {
	const { findShiftedContainerMatches, mergeNearbyContainers } = await import('../src/server/shared/containers.js');

	const baseRoom = [
		{ x: 100, y: -53, z: 200, kind: 'chest', doubleChest: true, otherX: 100, otherY: -53, otherZ: 201, enabled: true, label: 'Cane 1', scanned: true, items: [{ itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 3456 }] },
		{ x: 101, y: -53, z: 200, kind: 'chest', doubleChest: true, otherX: 101, otherY: -53, otherZ: 201, enabled: true, label: 'Cane 2', scanned: true, items: [{ itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 1728 }] },
		{ x: 102, y: -53, z: 200, kind: 'chest', doubleChest: true, otherX: 102, otherY: -53, otherZ: 201, enabled: false, label: '', scanned: false, items: [] },
		{ x: 100, y: -52, z: 200, kind: 'chest', doubleChest: true, otherX: 100, otherY: -52, otherZ: 201, enabled: true, label: 'Top 1', scanned: true, items: [] }
	].map(c => ({
		...c,
		dimension: 'minecraft:overworld',
		key: `minecraft:overworld:${c.x},${c.y},${c.z}`,
		blockId: 'minecraft:chest',
		name: 'Double Chest'
	}));

	// Simulate DonutSMP shifting every chunk by a large random (dx, dz) offset on reconnect.
	const dx = 187792;
	const dz = -94217;
	const shiftedNearby = baseRoom.map(c => ({
		dimension: c.dimension,
		key: `minecraft:overworld:${c.x + dx},${c.y},${c.z + dz}`,
		kind: c.kind,
		blockId: c.blockId,
		name: c.name,
		doubleChest: c.doubleChest,
		x: c.x + dx,
		y: c.y,
		z: c.z + dz,
		otherX: c.otherX + dx,
		otherY: c.otherY,
		otherZ: c.otherZ + dz
	}));

	const shifted = findShiftedContainerMatches(baseRoom, shiftedNearby);
	assert.ok(shifted);
	assert.equal(shifted.dx, dx);
	assert.equal(shifted.dz, dz);
	assert.equal(shifted.matches.size, 4);

	const merged = mergeNearbyContainers(baseRoom, shiftedNearby);
	assert.equal(merged.length, 4);
	const byKey = new Map(merged.map(c => [c.key, c]));
	const c0 = byKey.get(shiftedNearby[0].key);
	const c2 = byKey.get(shiftedNearby[2].key);
	const c3 = byKey.get(shiftedNearby[3].key);
	assert.equal(c0.enabled, true);
	assert.equal(c0.label, 'Cane 1');
	assert.equal(c0.scanned, true);
	assert.equal(c0.items[0].count, 3456);
	assert.equal(c2.enabled, false);
	assert.equal(c3.label, 'Top 1');

	// A completely different room layout must NOT false-match.
	const differentRoom = [
		{ dimension: 'minecraft:overworld', key: 'minecraft:overworld:5000,-53,5000', kind: 'barrel', blockId: 'minecraft:barrel', name: 'Barrel', doubleChest: false, x: 5000, y: -53, z: 5000 },
		{ dimension: 'minecraft:overworld', key: 'minecraft:overworld:5005,-53,5000', kind: 'shulker', blockId: 'minecraft:shulker_box', name: 'Shulker Box', doubleChest: false, x: 5005, y: -53, z: 5000 }
	];
	assert.equal(findShiftedContainerMatches(baseRoom, differentRoom), null);
});
