import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'World', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Move forward', exact: true })).toBeEnabled();
});

test('hotbar selection dispatches its actual zero-based slot', async ({ page }) => {
	let action;
	await page.route('**/api/action', route => { action = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await expect.poll(() => action?.action).toBe('select-hotbar');
	expect(action.slot).toBe(2);
});

test('pointer release stops forward movement and heartbeat renewal', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	const button = page.getByRole('button', { name: 'Move forward', exact: true });
	await button.hover();
	const rect = await button.boundingBox();
	await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
	await page.mouse.down();
	await expect.poll(() => updates.some(update => update.controls?.includes('key.forward'))).toBe(true);
	await page.mouse.up();
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	const count = updates.length;
	await page.waitForTimeout(400);
	expect(updates).toHaveLength(count);
});

test('keyboard movement is released when leaving the World view', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.keyboard.down('w');
	await expect.poll(() => updates.some(update => update.controls?.includes('key.forward'))).toBe(true);
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	await page.keyboard.up('w');
});

test('mining and use buttons send normal held-input controls', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	for (const [label, control] of [['Attack / mine', 'attack'], ['Use / place', 'use']]) {
		const button = page.getByRole('button', { name: label, exact: true });
		await button.scrollIntoViewIfNeeded();
		const rect = await button.boundingBox();
		await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2); await page.mouse.down();
		await expect.poll(() => updates.some(update => update.controls?.includes('key.' + control))).toBe(true);
		await page.mouse.up();
		await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	}
});

test('look buttons send camera deltas and the mobile controls fit', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Look left', exact: true }).click();
	await expect.poll(() => updates.at(-1)?.yawDelta).toBe(-15);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-world.png', fullPage: true });
});

test('capture cursor enables relative looking and mouse actions, then releases with Escape', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Capture cursor', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.pointerLockElement?.classList.contains('game-view'))).toBe(true);
	await page.mouse.move(500, 350);
	await expect.poll(() => updates.some(update => update.yawDelta !== 0 || update.pitchDelta !== 0)).toBe(true);
	await page.mouse.down();
	await expect.poll(() => updates.some(update => update.controls.includes('key.attack'))).toBe(true);
	await page.mouse.up();
	await page.mouse.down({ button: 'right' });
	await expect.poll(() => updates.some(update => update.controls.includes('key.use'))).toBe(true);
	await page.keyboard.press('Escape');
	await page.mouse.up({ button: 'right' });
	await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
});

test('opening a menu releases the captured pointer and held movement', async ({ page }) => {
	const state = fixture(); state.enabled = true; state.screen.gameplay = true; state.screen.interactive = false;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Capture cursor', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
	await page.keyboard.down('w');
	await expect.poll(() => updates.some(update => update.controls.includes('key.forward'))).toBe(true);
	state.screen.interactive = true; state.screen.gameplay = false; state.screen.generation++;
	await expect(page.getByRole('heading', { name: 'Auction House', exact: true, level: 1 })).toBeVisible();
	await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	await page.keyboard.up('w');
});

test('preview FPS can be changed and persists when returning to World', async ({ page }) => {
	await page.getByRole('combobox', { name: 'Preview FPS', exact: true }).selectOption('20');
	await expect(page.locator('.preview-label')).toContainText('20 FPS target');
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'World', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Preview FPS', exact: true })).toHaveValue('20');
});
