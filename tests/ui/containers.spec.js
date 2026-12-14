import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture(); state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page.getByRole('heading', { name: 'Auction House', exact: true, level: 1 })).toBeVisible();
});

test('container hover shows the complete in-game tooltip without selecting', async ({ page }) => {
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).hover();
	await expect(page.getByRole('tooltip')).toContainText('Seller: Example');
	await expect(page.getByRole('tooltip')).toContainText('Price: $40,000');
	await expect(page.getByRole('heading', { name: 'Selected item', exact: true })).not.toBeVisible();
	await page.mouse.move(1, 1);
	await expect(page.getByRole('tooltip')).not.toBeVisible();
});

test('the item inspector swaps directly with numbered hotbar slots', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const calls = [];
	await page.route('**/api/action', route => {
		calls.push(route.request().postDataJSON());
		return route.fulfill({ json: { ok: true, state } });
	});
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	const swap = page.getByRole('group', { name: 'Swap with hotbar', exact: true });
	await expect(swap.getByRole('button')).toHaveCount(9);
	await swap.getByRole('button', { name: 'Swap with hotbar slot 1', exact: true }).click();
	await swap.getByRole('button', { name: 'Swap with hotbar slot 9', exact: true }).click();
	await expect.poll(() => calls.map(call => [call.action, call.slot, call.mode, call.hotbarSlot])).toEqual([
		['click-slot', 0, 'swap', 0],
		['click-slot', 0, 'swap', 8]
	]);
});

test('Interact explains disabled controls and closed inventory without shifting the board', async ({ page }) => {
	const state = fixture(); state.enabled = false;
	state.screen.interactive = false; state.screen.inventory = false; state.screen.gameplay = true;
	const calls = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/enable', route => { state.enabled = true; return route.fulfill({ json: { ok: true, state } }); });
	await page.route('**/api/action', route => {
		const body = route.request().postDataJSON(); calls.push(body);
		if (body.action === 'open-inventory') { state.screen.interactive = true; state.screen.inventory = true; state.screen.gameplay = false; state.screen.generation++; }
		return route.fulfill({ json: { ok: true, state, changes: [] } });
	});
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	const feedback = page.getByRole('status', { name: 'Inventory interaction status' });
	await expect(feedback).toContainText('Controls are disabled');
	const slot = page.getByRole('group', { name: 'Backpack', exact: true }).getByRole('button').first();
	await slot.click();
	expect(calls).toHaveLength(0);
	expect(await slot.evaluate(element => getComputedStyle(element).cursor)).toBe('not-allowed');
	await feedback.getByRole('button', { name: 'Enable controls', exact: true }).click();
	await expect(feedback).toContainText('Inventory is closed');
	await slot.click();
	expect(calls).toHaveLength(0);
	await expect(feedback.getByRole('button')).toHaveCount(0);
	const inventory = page.locator('.inventory-panel');
	const inventoryTop = await inventory.evaluate(element => element.offsetTop);
	await page.getByRole('button', { name: 'Open inventory', exact: true }).click();
	await expect(feedback).toHaveText('Inventory is open and ready.');
	expect(await inventory.evaluate(element => element.offsetTop)).toBe(inventoryTop);
	await slot.click();
	await expect.poll(() => calls.length).toBe(2);
	expect(calls.map(call => call.action)).toEqual(['open-inventory', 'container-interact']);
});

test('the Inventory tab shows the container until it is closed', async ({ page }) => {
	const views = page.getByRole('navigation', { name: 'Remote views' });
	await expect(views.getByRole('button', { name: 'Container', exact: true })).toHaveCount(0);
	await expect(views.getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');
	await expect(page.getByRole('group', { name: 'Container slots', exact: true })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Player inventory slots', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Selected item' })).toBeVisible();
	const state = fixture(); state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => {
		expect(route.request().postDataJSON().action).toBe('close-screen');
		state.screen.interactive = false;
		return route.fulfill({ json: { ok: true, state } });
	});
	await page.getByRole('button', { name: 'Close menu', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Open inventory', exact: true })).toBeEnabled();
	await expect(page.getByRole('group', { name: 'Backpack', exact: true })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Container slots', exact: true })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Selected item' })).toHaveCount(0);
	await expect(views.getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');
});

test('Interact sends slot-based left, right, and shift-click gestures', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const calls = [];
	await page.route('**/api/action', route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, state, changes: [] } }); });
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	const slot = page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true });
	await slot.click(); await expect.poll(() => calls.length).toBe(1);
	await slot.click({ button: 'right' }); await expect.poll(() => calls.length).toBe(2);
	await slot.click({ modifiers: ['Shift'] }); await expect.poll(() => calls.length).toBe(3);
	expect(calls.map(call => [call.action, call.button, call.shift])).toEqual([['container-interact', 'left', false], ['container-interact', 'right', false], ['container-interact', 'left', true]]);
});

test('right-drag records slots in order and releases in the destination', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const calls = [];
	await page.route('**/api/action', route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, state, changes: [] } }); });
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	const group = page.getByRole('group', { name: 'Container slots', exact: true });
	const first = await group.getByRole('button').nth(0).boundingBox();
	const second = await group.getByRole('button').nth(1).boundingBox();
	const third = await group.getByRole('button').nth(2).boundingBox();
	await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2); await page.mouse.down({ button: 'right' });
	await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
	await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2); await page.mouse.up({ button: 'right' });
	await expect.poll(() => calls.length).toBe(1);
	expect(calls[0].path.map(point => point.slot)).toEqual([0, 1, 2]);
	expect(calls[0].button).toBe('right');
});

test('Interact forwards double-click and hovered hotbar/drop keys as slot actions', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const calls = [];
	await page.route('**/api/action', route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, state, changes: [] } }); });
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	const slot = page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true });
	await slot.dblclick();
	await expect.poll(() => calls.length).toBe(2);
	expect(calls[1].doubleClick).toBe(true);
	await slot.hover();
	await page.keyboard.press('3');
	await expect.poll(() => calls.length).toBe(3);
	expect(calls[2].key).toBe('hotbar');
	expect(calls[2].hotbarSlot).toBe(2);
	await page.keyboard.press('Control+q');
	await expect.poll(() => calls.length).toBe(4);
	expect(calls[3].key).toBe('drop');
	expect(calls[3].control).toBe(true);
});

test('Interact keeps carried-item hovering local to the browser', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const calls = [];
	await page.route('**/api/action', route => {
		calls.push(route.request().postDataJSON());
		state.screen.carried = { ...state.screen.slots[0], fingerprint: 'cursor-diamond' };
		return route.fulfill({ json: { ok: true, state, changes: [], carriedChange: { before: 'cursor-empty', after: 'cursor-diamond' } } });
	});
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	await expect(page.locator('.carried-cursor')).toBeVisible();
	const group = page.getByRole('group', { name: 'Container slots', exact: true });
	await group.getByRole('button').nth(1).hover();
	await group.getByRole('button').nth(2).hover();
	await page.waitForTimeout(150);
	expect(calls.length).toBe(1);
	expect(calls[0].carriedFingerprint).toBe('cursor-empty');
	expect(calls[0].path).toEqual([{ slot: 0, fingerprint: 'listing1' }]);
	expect(calls[0].x).toBeUndefined(); expect(calls[0].y).toBeUndefined();
});

for (const width of [390, 1280]) {
	test(`carried stack status does not move inventory slots at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const state = fixture(); state.enabled = true;
		await page.route('**/api/state', route => route.fulfill({ json: state }));
		await page.route('**/api/action', route => { state.screen.carried = { ...state.screen.slots[0] }; return route.fulfill({ json: { ok: true, state, changes: [] } }); });
		await page.getByRole('button', { name: 'Interact', exact: true }).click();
		const slot = page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true });
		await slot.scrollIntoViewIfNeeded();
		const before = await slot.boundingBox();
		await slot.click();
		await expect(page.locator('.cursor-strip')).toBeVisible();
		const after = await slot.boundingBox();
		expect(after).toEqual(before);
	});
}

test('containers auto-switch only from Control, return on close, and respect Settings option', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.capabilities.menuPointer = true;
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const views = page.getByRole('navigation', { name: 'Remote views' });

	// Non-Control tabs (e.g. Chat) must not be stolen when a container opens.
	await views.getByRole('button', { name: 'Chat', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Live chat', exact: true })).toBeVisible();
	state.screen.interactive = true;
	state.screen.gameplay = false;
	state.screen.generation++;
	state.screen.title = 'Chest';
	await page.waitForTimeout(600);
	await expect(page.getByRole('heading', { name: 'Live chat', exact: true })).toBeVisible();

	// On Control, opening a container auto-switches to Inventory (even with menuPointer) and returns when closed.
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await views.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(views.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');
	await page.waitForTimeout(500);
	state.screen.interactive = true;
	state.screen.gameplay = false;
	state.screen.generation++;
	state.screen.title = 'Ender Chest';
	await expect(page.getByRole('heading', { name: 'Ender Chest', exact: true, level: 1 })).toBeVisible();
	await expect(views.getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');

	state.screen.interactive = false;
	state.screen.gameplay = true;
	await expect(views.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');

	// Disabling Auto-switch on Control keeps the user on Control.
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	const autoSwitch = page.getByLabel('Auto-switch on Live');
	await expect(autoSwitch).toBeChecked();
	await autoSwitch.uncheck();
	await expect(autoSwitch).not.toBeChecked();

	await views.getByRole('button', { name: 'Live', exact: true }).click();
	state.screen.interactive = true;
	state.screen.gameplay = false;
	state.screen.generation++;
	state.screen.title = 'Barrel';
	await page.waitForTimeout(600);
	await expect(views.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');
});

test('auction page offer can enable auto-opening Buy Auction and still returns to Control', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const views = page.getByRole('navigation', { name: 'Remote views' });
	const donutViews = page.getByRole('navigation', { name: 'DonutSMP views' });

	await views.getByRole('button', { name: 'Live', exact: true }).click();
	await page.waitForTimeout(500);

	// First auction page opens Inventory with both View as table and Always view as table buttons.
	state.screen.interactive = true;
	state.screen.gameplay = false;
	state.screen.generation++;
	state.screen.title = 'Auction (Page 1)';
	await expect(page.getByRole('button', { name: 'View as table', exact: true })).toBeVisible();
	const alwaysBtn = page.getByRole('button', { name: 'Always view as table', exact: true });
	await expect(alwaysBtn).toBeVisible();
	await alwaysBtn.click();

	await expect(donutViews.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');

	// Closing the auction returns to Control since we were auto-switched from Control.
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await expect(views.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');

	// Next auction page jumps directly to Buy Auction without stopping at Inventory.
	state.screen.interactive = true;
	state.screen.gameplay = false;
	state.screen.generation++;
	state.screen.title = 'Auction (Page 1)';
	await expect(donutViews.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');

	// Closing returns to Control again.
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await expect(views.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');
});

test('Buy Auction purchase confirmation dialog mode confirms in-place without leaving Buy Auction', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	const auctionSlots = Array.from({ length: 54 }, (_, slot) => ({ slot, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: `ah${slot}`, playerInventory: false, active: true, x: 8 + (slot % 9) * 18, y: 18 + Math.floor(slot / 9) * 18 }));
	auctionSlots[0] = { ...auctionSlots[0], itemId: 'minecraft:diamond', name: 'Diamond', count: 16, maxStackSize: 64, tooltip: ['Diamond', '$ 40K'], fingerprint: 'listing-diamond', iconKey: 'diamond' };
	const confirmSlots = Array.from({ length: 27 }, (_, slot) => ({ slot, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: `cf${slot}`, playerInventory: false, active: true, x: 8 + (slot % 9) * 18, y: 18 + Math.floor(slot / 9) * 18 }));
	confirmSlots[11] = { ...confirmSlots[11], itemId: 'minecraft:red_stained_glass_pane', name: 'Cancel', count: 1, tooltip: ['Cancel'], fingerprint: 'cancel-btn', iconKey: 'pickaxe' };
	confirmSlots[13] = { ...confirmSlots[13], itemId: 'minecraft:diamond', name: 'Diamond', count: 16, tooltip: ['Diamond', 'Price: $40K', 'Seller: Example'], fingerprint: 'confirm-item', iconKey: 'diamond' };
	confirmSlots[15] = { ...confirmSlots[15], itemId: 'minecraft:lime_stained_glass_pane', name: 'Confirm', count: 1, tooltip: ['Confirm'], fingerprint: 'confirm-btn', iconKey: 'diamond' };
	Object.assign(state.screen, { title: 'Auction (Page 1)', generation: state.screen.generation + 1, interactive: true, gameplay: false, inventory: false, slots: auctionSlots });
	const calls = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => {
		const body = route.request().postDataJSON();
		calls.push(body);
		if (body.action === 'container-input' && body.clicks?.[0]?.slot === 0) {
			Object.assign(state.screen, { title: 'Confirm Purchase', generation: state.screen.generation + 1, stateId: state.screen.stateId + 1, slots: confirmSlots });
		} else if (body.action === 'container-input' && body.clicks?.[0]?.slot === 15) {
			state.screen.interactive = false;
			state.screen.gameplay = true;
		}
		return route.fulfill({ json: { ok: true, state } });
	});

	const views = page.getByRole('navigation', { name: 'Remote views' });
	const donutViews = page.getByRole('navigation', { name: 'DonutSMP views' });

	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('group', { name: 'Auction purchase confirmation' }).getByRole('button', { name: 'Dialog', exact: true }).click();
	await page.screenshot({ path: '.local/settings-containers.png', fullPage: true });

	await views.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await donutViews.getByRole('button', { name: 'Buy Auction', exact: true }).click();
	await page.getByRole('button', { name: 'Buy Diamond', exact: true }).click();

	const dialog = page.getByRole('dialog', { name: 'Confirm Purchase' });
	await expect(dialog).toBeVisible();
	await expect(donutViews.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');
	await expect(dialog).toContainText('Diamond');
	await expect(dialog).toContainText('Qty 16');
	await expect(dialog).toContainText('$40K');
	await page.screenshot({ path: '.local/buy-confirm-dialog.png', fullPage: true });

	await dialog.getByRole('button', { name: 'Confirm purchase', exact: true }).click();
	await expect(dialog).not.toBeVisible();
	await expect(donutViews.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');
	expect(calls.map(call => call.clicks?.[0]?.slot)).toEqual([0, 15]);
});

test('inventory has a close button and Escape cancels the carried item through menu close', async ({ page }) => {
	const state = fixture(); state.enabled = true; state.screen.inventory = true; state.screen.title = 'Inventory'; state.screen.generation++;
	state.screen.carried = { ...state.inventory[0], count: 8 };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const calls = [];
	await page.route('**/api/action', route => { calls.push(route.request().postDataJSON()); state.screen.interactive = false; state.screen.carried.count = 0; return route.fulfill({ json: { ok: true, state } }); });
	await expect(page.getByRole('button', { name: 'Close inventory', exact: true })).toBeEnabled();
	await expect(page.getByRole('group', { name: 'Armor, offhand and crafting slots' })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Backpack', exact: true })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Player inventory slots', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Cancel / close (Esc)', exact: true })).toBeEnabled();
	await page.keyboard.press('Escape');
	await expect.poll(() => calls[0]?.action).toBe('close-screen');
	await expect(page.getByRole('button', { name: 'Cancel / close (Esc)', exact: true })).not.toBeVisible();
});

test('hotbar selection is immediate and never emits an attack input', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	state.screen.gameplay = true; state.screen.interactive = false;
	const calls = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { const action = route.request().postDataJSON(); calls.push(action); state.player.selectedSlot = action.slot; return route.fulfill({ json: { ok: true, state } }); });
	await page.getByRole('button', { name: 'Equip hotbar slot 2: empty', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 2: empty', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true })).toBeEnabled({ timeout: 300 });
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await expect.poll(() => calls.length).toBe(2);
	expect(calls.every(call => call.action === 'select-hotbar')).toBe(true);
});
