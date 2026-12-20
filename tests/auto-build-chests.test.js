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
		read, remote: {}, stash: true, collect: true, containers: [{ ...location, x: 1, enabled: true }, { ...location, enabled: true }],
		build: { missingItem: obsidian, missingCount: 1, desiredCount: 16, requiredItems: ['minecraft:stone'],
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
