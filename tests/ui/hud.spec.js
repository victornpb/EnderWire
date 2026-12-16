import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture(); state.enabled = true;
	state.screen.inventory = true; state.screen.title = 'Inventory';
	const offhand = state.inventoryTop.find(item => item.role === 'offhand');
	Object.assign(offhand, state.inventory[0], { role: 'offhand', index: 45, slot: 45, x: 77, y: 62 });
	delete offhand.hotbarIndex;
	state.screen.gameplay = true; state.screen.interactive = false;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { const body = route.request().postDataJSON(); if (body.action === 'select-hotbar') state.player.selectedSlot = body.slot; return route.fulfill({ json: { ok: true, state, changes: [] } }); });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
});

test('HUD stays between the main pane and dock across tabs and highlights the equipped slot', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 844 });
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await page.getByLabel('Chat position', { exact: true }).selectOption('bottom');
	const hud = page.getByRole('contentinfo', { name: 'Player HUD' });
	const before = await hud.boundingBox();
	expect(before.height).toBeLessThan(125);
	expect(before.y + before.height).toBeLessThanOrEqual(844);
	const dock = await page.getByRole('region', { name: 'Docked chat', exact: true }).boundingBox();
	expect(before.y + before.height).toBeLessThanOrEqual(dock.y + 1);
	await page.getByRole('button', { name: 'Equip hotbar slot 4: empty', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 4: empty', exact: true })).toHaveClass(/equipped/);
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(page.getByRole('group', { name: 'Hotbar', exact: true }).locator('.equipped')).toHaveAttribute('data-menu-slot', '57');
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	const after = await hud.boundingBox();
	expect(after.height).toEqual(before.height);
	await expect(page.getByRole('region', { name: 'Docked chat', exact: true })).toHaveCount(0);
	expect(after.y + after.height).toBeLessThanOrEqual(844);
	const pane = await page.locator('.app-body').boundingBox();
	expect(pane.y + pane.height).toBeLessThanOrEqual(after.y);
});

test('tap modes use distinct cursors and inventory slots keep their spacing', async ({ page }) => {
	const state = fixture(); state.enabled = true; state.screen.inventory = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Close inventory', exact: true })).toBeVisible();
	const slots = page.getByRole('group', { name: 'Backpack', exact: true }).getByRole('button');
	await expect(page.getByRole('group', { name: 'Click mode' }).getByRole('button').first()).toHaveText('Interact');
	await expect(page.getByRole('button', { name: 'Interact', exact: true })).toHaveAttribute('aria-pressed', 'true');
	const cursors = new Set();
	for (const mode of ['Inspect', 'Interact', 'Left click', 'Right click', 'Shift click']) {
		await page.getByRole('button', { name: mode, exact: true }).first().click();
		cursors.add(await slots.first().evaluate(element => getComputedStyle(element).cursor));
	}
	expect(cursors.size).toBe(5);
	const first = await slots.nth(0).boundingBox();
	const second = await slots.nth(1).boundingBox();
	expect(second.x - (first.x + first.width)).toBeCloseTo(2, 0);
	const controls = page.locator('header .session-controls');
	await expect(controls.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
	await expect(page.locator('.top-money')).not.toContainText('Money');
});

test('HUD displays live health, hunger, armor, absorption, air, XP and offhand', async ({ page }) => {
	await page.getByRole('button', { name: 'Cycle player status display', exact: true }).click();
	await expect(page.getByRole('meter', { name: 'Health', exact: true })).toHaveAttribute('aria-valuenow', '18');
	await expect(page.getByRole('meter', { name: 'Hunger', exact: true })).toHaveAttribute('aria-valuenow', '19');
	await expect(page.getByRole('meter', { name: 'Armor', exact: true })).toHaveAttribute('aria-valuenow', '12');
	await expect(page.getByRole('meter', { name: 'Absorption', exact: true })).toHaveAttribute('aria-valuenow', '4');
	await expect(page.getByRole('meter', { name: 'Air', exact: true })).toHaveAttribute('aria-valuenow', '180');
	await expect(page.getByRole('progressbar', { name: 'Experience', exact: true })).toHaveAttribute('aria-valuenow', '65');
	await expect(page.getByRole('img', { name: 'Offhand: Diamond, 16', exact: true })).toBeVisible();
	await page.getByRole('img', { name: 'Offhand: Diamond, 16', exact: true }).hover();
	await expect(page.getByRole('tooltip')).toContainText('Diamond');
});

test('upper inventory has vertical armor, offhand and a square crafting grid with a result slot', async ({ page }) => {
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	const group = page.getByRole('group', { name: 'Armor, offhand and crafting slots', exact: true });
	await expect(group.getByRole('button')).toHaveCount(10);
	const boxes = await group.getByRole('button').evaluateAll(elements => elements.map(element => ({ x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })));
	for (const index of [6, 7, 8]) { expect(boxes[index].x).toBeCloseTo(boxes[5].x, 0); expect(boxes[index].y).toBeGreaterThan(boxes[index - 1].y); }
	expect(boxes[2].x).toBeGreaterThan(boxes[1].x); expect(boxes[2].y).toBeCloseTo(boxes[1].y, 0);
	expect(boxes[3].x).toBeCloseTo(boxes[1].x, 0); expect(boxes[3].y).toBeGreaterThan(boxes[1].y);
	expect(boxes[0].x).toBeGreaterThan(boxes[2].x);
	expect(boxes[9].x).toBeGreaterThan(boxes[5].x);
	for (const box of boxes) expect(box.width).toBeCloseTo(box.height, 0);
	await page.screenshot({ path: '.local/mobile-inventory-hud.png', fullPage: true });
});

test('active status effects update and the air meter hides after resurfacing', async ({ page }) => {
	const state = fixture(); state.enabled = true; state.player.air = 300; state.player.underwater = false;
	state.player.onFire = true; state.player.sprinting = true;
	state.player.effects = [{ id: 'minecraft:poison', name: 'Poison', amplifier: 1, durationTicks: 400, infinite: false }];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await expect(page.getByRole('meter', { name: 'Air', exact: true })).not.toBeVisible();
	const hud = page.getByRole('contentinfo', { name: 'Player HUD' });
	await expect(hud.locator('.conditions')).toBeHidden();
	await page.getByRole('button', { name: 'Player status and effects', exact: true }).click();
	await expect(hud).toContainText('On fire'); await expect(hud).toContainText('Sprinting'); await expect(hud).toContainText('Poison');
	await expect(page.getByRole('meter', { name: 'Health', exact: true }).locator('img[src$="poisoned_full.png"]').first()).toBeVisible();
});

test('armor, offhand, crafting inputs and result use their native menu slot IDs', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	state.screen.inventory = true; state.screen.title = 'Inventory'; state.screen.generation++;
	state.inventoryTop = state.inventoryTop.map(item => ({ ...item, slot: item.index }));
	state.screen.slots = state.inventoryTop;
	const calls = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, state, changes: [] } }); });
	await expect(page.getByRole('button', { name: 'Close inventory', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Interact', exact: true }).click();
	const group = page.getByRole('group', { name: 'Armor, offhand and crafting slots', exact: true });
	for (const slot of [5, 45, 1, 0]) await group.locator(`[data-menu-slot="${slot}"]`).click();
	await expect.poll(() => calls.length).toBe(4);
	expect(calls.map(call => call.path[0].slot)).toEqual([5, 45, 1, 0]);
	expect(calls.every(call => call.action === 'container-interact')).toBe(true);
});
