import test from 'node:test';
import assert from 'node:assert/strict';
import { stockBuildMaterials } from '../src/server/api/auto-build-chests.js';

test('Auto Build stashes a spare stack in outside storage and collects materials using guarded quick moves', async () => {
	const dimension = 'minecraft:overworld';
	const obsidian = 'minecraft:obsidian';
	const inventory = Array.from({ length: 36 }, (_, index) => ({
		index, itemId: index === 10 ? 'minecraft:stick' : 'minecraft:stone', count: 32,
		name: index === 10 ? 'Stick' : 'Stone', fingerprint: 'player-' + index
	}));
	const blocks = Array.from({ length: 27 }, (_, slot) => ({ slot, count: 0, fingerprint: 'box-' + slot }));
	blocks[0] = { ...blocks[0], count: 16, itemId: obsidian, name: 'Obsidian' };
	blocks[1] = { ...blocks[1], count: 64, itemId: 'minecraft:glass', name: 'Glass' };
	const location = { x: 2, y: 64, z: 0, dimension, kind: 'chest' };
	const state = {
		player: { x: 1, y: 64, z: 0, dimension }, target: { type: 'block', ...location },
		inventory, nearbyContainers: [{ ...location, x: 1 }, location]
	};
	function screen(gameplay, generation) {
		state.screen = { interactive: !gameplay, gameplay, generation, stateId: 1, carried: { count: 0 },
			slots: gameplay ? [] : [...blocks, ...inventory.map(item => ({ ...item, slot: 27 + item.index, inventoryIndex: item.index, playerInventory: true }))] };
	}
	screen(true, 1);
	const progress = [];
	const transfers = [];
	const read = async () => structuredClone(state);
	const result = await stockBuildMaterials({
		read, remote: {}, stash: true, collect: true, containers: [{ ...location, x: 1, enabled: false }, { ...location, enabled: true }],
		build: { missingItem: obsidian, missingCount: 1, desiredCount: 16, requiredItems: ['minecraft:stone'],
			materialNeeds: [{ itemId: 'minecraft:glass', count: 64 }, { itemId: obsidian, count: 1 }],
			buildBounds: { minX: 0, maxX: 1, minY: 64, maxY: 64, minZ: 0, maxZ: 0 } },
		onProgress: update => progress.push(update),
		waitFor: async predicate => {
			const snapshot = await read();
			assert.ok(predicate(snapshot));
			return { state: snapshot };
		},
		dispatch: async (action, fields) => {
			if (typeof fields === 'function') fields = fields(await read());
			if (action === 'key-press') {
				assert.ok(fields.expect.some(guard => guard.path.join('.') === 'target.x' && guard.value === 2));
				screen(false, 2);
			} else if (action === 'close-screen') screen(true, 3);
			else {
				const [{ slot, input }] = fields.clicks;
				assert.equal(input, 'QUICK_MOVE');
				assert.ok(fields.expect.some(guard => guard.path.join('.') === 'screen.slots.' + slot + '.fingerprint'));
				assert.ok(!fields.expect.some(guard => guard.path.join('.') === 'screen.stateId'));
				transfers.push(slot);
				if (slot === 37) inventory[10] = { ...inventory[10], count: 0 };
				else {
					assert.equal(slot, 0);
					inventory[10] = { ...inventory[10], itemId: obsidian, count: 16 };
					blocks[0] = { ...blocks[0], count: 0 };
				}
				screen(false, 2);
			}
		}
	});
	assert.deepEqual(transfers, [37, 0]);
	assert.deepEqual(result, { count: 16, stashed: true });
	assert.match(progress.find(entry => entry.phase === 'container-stashed').details, /Stored 32 Stick at 2, 64, 0/);
	assert.equal(state.screen.gameplay, true);
});

test('Auto Build uses cached relevant chests and collects into a partial stack when the inventory has no empty slots', async () => {
	const dimension = 'minecraft:overworld';
	const obsidian = 'minecraft:obsidian';
	const inventory = Array.from({ length: 36 }, (_, index) => ({
		index, itemId: index === 0 ? obsidian : 'minecraft:stone', count: index === 0 ? 12 : 64,
		maxStackSize: 64, name: index === 0 ? 'Obsidian' : 'Stone', fingerprint: 'player-' + index
	}));
	const blocks = Array.from({ length: 27 }, (_, slot) => ({ slot, count: 0, fingerprint: 'box-' + slot }));
	for (let slot = 0; slot < 17; slot++) blocks[slot] = { ...blocks[slot], count: 64, itemId: obsidian, maxStackSize: 64, name: 'Obsidian' };
	const location = { x: 2, y: 64, z: 0, dimension, kind: 'chest', key: `${dimension}:2,64,0`, enabled: true,
		scanned: true, checkedAt: Date.now(), items: [{ itemId: obsidian, count: 1088, name: 'Obsidian' }] };
	const state = { player: { x: 1, y: 64, z: 0, dimension }, target: { type: 'block', ...location }, inventory,
		nearbyContainers: [location] };
	function screen(gameplay, generation) {
		state.screen = { interactive: !gameplay, gameplay, generation, stateId: 1, carried: { count: 0 },
			slots: gameplay ? [] : [...blocks, ...inventory.map(item => ({ ...item, slot: 27 + item.index, inventoryIndex: item.index, playerInventory: true }))] };
	}
	screen(true, 1);
	const transfers = [];
	const result = await stockBuildMaterials({
		read: async () => structuredClone(state), remote: {}, stash: false, collect: true, containers: [location],
		build: { missingItem: obsidian, missingCount: 23, materialNeeds: [{ itemId: obsidian, count: 23 }],
			buildBounds: { minX: 0, maxX: 0, minY: 64, maxY: 64, minZ: 0, maxZ: 0 } },
		waitFor: async predicate => {
			const snapshot = structuredClone(state);
			assert.ok(predicate(snapshot));
			return { state: snapshot };
		},
		dispatch: async (action, fields) => {
			if (typeof fields === 'function') fields = fields(structuredClone(state));
			if (action === 'key-press') screen(false, 2);
			else if (action === 'close-screen') screen(true, 3);
			else {
				const [{ slot, input }] = fields.clicks;
				assert.equal(input, 'QUICK_MOVE');
				assert.equal(slot, 0);
				transfers.push(slot);
				inventory[0] = { ...inventory[0], count: 64 };
				blocks[0] = { ...blocks[0], count: 12 };
				screen(false, 2);
			}
		}
	});
	assert.deepEqual(transfers, [0]);
	assert.equal(result.count, 64);
	assert.equal(state.screen.gameplay, true);
});
