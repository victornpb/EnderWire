import test from 'node:test';
import assert from 'node:assert/strict';
import { buyBuildMaterial } from '../src/server/api/auto-build-auction.js';

function auction({ price = '40,000', confirmationPrice = price } = {}) {
	const itemId = 'minecraft:diamond';
	const game = { connected: true, serverAddress: 'donutsmp.net', inventory: [{ index: 0, count: 0, maxStackSize: 64 }] };
	const listing = { slot: 0, itemId, name: 'Diamond', count: 16, fingerprint: 'listed', tooltip: ['Diamond', '$ ' + price] };
	const buttons = [
		{ ...listing, slot: 13, fingerprint: 'reviewed', tooltip: ['Diamond', 'Price: $' + confirmationPrice] },
		{ slot: 15, itemId: 'minecraft:lime_stained_glass_pane', name: 'Confirm', count: 1, fingerprint: 'confirm' }
	];
	const clicks = [];
	function screen(title, generation, slots = []) {
		game.screen = { title, generation, stateId: 1, interactive: Boolean(slots.length), gameplay: !slots.length, slots, carried: { count: 0 } };
	}
	screen('Game', 1);
	return { clicks, itemId, count: 1, maxPrice: 40_000, read: async () => structuredClone(game), dispatch: async (action, fields) => {
		if (action === 'command') {
			assert.equal(fields.text, 'ah diamond');
			screen('Auction (Page 1)', 2, [listing]);
		} else if (action === 'close-screen') screen('Game', 5);
		else {
			const slot = fields.clicks[0].slot;
			clicks.push(slot);
			if (slot === 0) screen('Confirm Purchase', 3, buttons);
			else {
				assert.equal(slot, 15);
				assert.ok(fields.expect.some(guard => guard.path.join('.') === 'screen.slots.13.fingerprint' && guard.value === 'reviewed'));
				game.inventory[0] = { index: 0, itemId, count: 16 };
				screen('Game', 4);
			}
		}
	} };
}

test('Auto Build confirms a purchase only after verifying the reviewed item and exact price', async () => {
	const game = auction();
	await buyBuildMaterial({ ...game, preferredQuantity: 16 });
	assert.deepEqual(game.clicks, [0, 15]);
});

test('Auto Build leaves changed confirmation prices and ambiguous price caps unpurchased', async () => {
	const changed = auction({ confirmationPrice: '40,001' });
	await assert.rejects(buyBuildMaterial({ ...changed, preferredQuantity: 16 }), /price changed/);
	assert.deepEqual(changed.clicks, [0]);
	const abbreviated = auction({ price: '40K' });
	await assert.rejects(buyBuildMaterial({ ...abbreviated, preferredQuantity: 16 }), /quantity and price limits/);
	assert.deepEqual(abbreviated.clicks, []);
});
