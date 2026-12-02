import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.capabilities.keyboardInput = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Control', exact: true }).click();
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toBeEnabled();
});

test('hotbar selection dispatches its actual zero-based slot', async ({ page }) => {
	let action;
	await page.route('**/api/action', route => { action = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await expect.poll(() => action?.action).toBe('select-hotbar');
	expect(action.slot).toBe(2);
});

test('thumbstick supports diagonals, clears in the center, and releases on pointer up', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	const button = page.getByRole('group', { name: 'Movement thumbstick' });
	await button.hover();
	const rect = await button.boundingBox();
	await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 4);
	await page.mouse.down();
	await expect.poll(() => updates.some(update => update.controls?.includes('key.forward'))).toBe(true);
	await page.mouse.move(rect.x + rect.width * .75, rect.y + rect.height * .25);
	await expect.poll(() => updates.at(-1)?.controls?.slice().sort()).toEqual(['key.forward', 'key.right']);
	await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height * .75);
	await expect.poll(() => updates.at(-1)?.controls).toEqual(['key.back']);
	await page.mouse.up();
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
	const count = updates.length;
	await page.waitForTimeout(400);
	expect(updates).toHaveLength(count);
});

test('keyboard movement is released when leaving the Control view', async ({ page }) => {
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
	const controls = page.getByRole('button', { name: /^Controls/ });
	await controls.click();
	await controls.click();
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

test('captured keys reach Minecraft and opening a menu keeps the Control view captured', async ({ page }) => {
	const state = fixture(); state.enabled = true; state.screen.gameplay = true; state.screen.interactive = false;
	state.capabilities.keyboardInput = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Capture cursor', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
	await page.keyboard.press('e');
	await expect.poll(() => updates.flatMap(update => update.keyboard || []).filter(event => event.scan === 8)).toEqual([
		{ scan: 8, action: 1, modifiers: 0, text: 'e' },
		{ scan: 8, action: 0, modifiers: 0, text: '' }
	]);
	state.screen.interactive = true; state.screen.gameplay = false; state.screen.generation++;
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
	await page.keyboard.press('Shift+W');
	await page.keyboard.press('Backspace');
	await expect.poll(() => updates.flatMap(update => update.keyboard || []).filter(event => event.scan === 26 || event.scan === 42)).toEqual([
		{ scan: 26, action: 1, modifiers: 3, text: 'W' },
		{ scan: 26, action: 0, modifiers: 3, text: '' },
		{ scan: 42, action: 1, modifiers: 0, text: '' },
		{ scan: 42, action: 0, modifiers: 0, text: '' }
	]);
});

test('preview FPS can be changed and persists when returning to Control', async ({ page }) => {
	await page.getByRole('combobox', { name: 'Preview FPS', exact: true }).selectOption('20');
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Control', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Preview FPS', exact: true })).toHaveValue('20');
});

test('coordinate visibility cycles and persists while the target shows only its name', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	state.target = { type: 'block', name: 'Stone', x: 125, y: 63, z: -30 };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	const coordinates = page.getByRole('button', { name: 'Cycle coordinate visibility', exact: true });
	const target = page.locator('.target-line');
	await expect(coordinates).toContainText('128 / 64 / -32');
	await expect(target).toHaveText('Looking atStone');
	await coordinates.click();
	await expect(coordinates).toContainText('\u2022\u2022\u2022 / 64 / \u2022\u2022\u2022');
	await coordinates.click();
	await expect(coordinates).toContainText('\u2022\u2022\u2022 / \u2022\u2022\u2022 / \u2022\u2022\u2022');
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Control', exact: true }).click();
	await expect(coordinates).toContainText('\u2022\u2022\u2022 / \u2022\u2022\u2022 / \u2022\u2022\u2022');
	await coordinates.click();
	await expect(coordinates).toContainText('128 / 64 / -32');
	await expect(target).toHaveText('Looking atStone');
});

test('hiding the screen blacks out the preview in place', async ({ page }) => {
	const screen = page.locator('.game-view');
	const movement = page.getByRole('group', { name: 'Movement thumbstick' });
	const originalScreen = await screen.boundingBox();
	const originalMovement = await movement.boundingBox();
	await page.getByRole('button', { name: 'Hide screen' }).click();
	await expect(screen).toHaveCSS('background-color', 'rgb(0, 0, 0)');
	await expect(screen.locator('img, .preview-placeholder')).toHaveCount(0);
	expect(await screen.boundingBox()).toEqual(originalScreen);
	expect(await movement.boundingBox()).toEqual(originalMovement);
	await page.getByRole('button', { name: 'Show screen' }).click();
	await expect(screen).not.toHaveClass(/screen-off/);
});

test('arrow keys look while buttons are hidden and WASD still moves', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Controls Touch' }).click();
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toHaveCount(0);
	await page.keyboard.press('ArrowLeft');
	await expect.poll(() => updates.at(-1)?.yawDelta).toBe(-15);
	await page.keyboard.press('ArrowUp');
	await expect.poll(() => updates.at(-1)?.pitchDelta).toBe(-15);
	expect(updates.every(update => !update.controls?.length)).toBe(true);

	await page.keyboard.down('w');
	await expect.poll(() => updates.at(-1)?.controls).toContain('key.forward');
	await page.keyboard.up('w');
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
});

test('overlay and hidden modes leave the full width for the preview', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	const preview = page.getByRole('region', { name: 'Game view' });
	const input = page.getByRole('region', { name: 'Game input' });
	const controls = page.getByRole('button', { name: /^Controls/ });
	await expect(controls).toHaveText('Controls Touch');
	const full = await preview.boundingBox();
	const capture = await page.getByRole('button', { name: 'Capture cursor' }).boundingBox();
	expect(capture.x + capture.width / 2).toBeCloseTo(full.x + full.width / 2);
	expect(capture.y).toBeLessThan(full.y + capture.height);
	expect((await page.getByRole('group', { name: 'Movement thumbstick' }).boundingBox()).height).toBeGreaterThanOrEqual(44);

	await controls.click();
	await expect(controls).toHaveText('Controls Off');
	await expect(input).toHaveCount(0);
	expect((await preview.boundingBox()).width).toBeCloseTo(full.width);

	await controls.click();
	await expect(controls).toHaveText('Controls Panel');
	await expect(page.getByRole('button', { name: 'Move forward' })).toBeVisible();
	const panel = await preview.boundingBox();
	expect(panel.width).toBeLessThan(full.width);
	expect((await input.boundingBox()).x).toBeGreaterThan(panel.x + panel.width);

	await controls.click();
	await expect(controls).toHaveText('Controls Touch');
	expect((await preview.boundingBox()).width).toBeCloseTo(full.width);
});

test('touch overlay supports walking and looking at the same time', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	const session = await page.context().newCDPSession(page);
	const move = await page.getByRole('group', { name: 'Movement thumbstick' }).boundingBox();
	const view = await page.getByRole('region', { name: 'Game view' }).boundingBox();
	const left = { x: move.x + move.width / 2, y: move.y + move.height / 4, id: 0 };
	const right = { x: view.x + view.width * 0.65, y: view.y + view.height * 0.4, id: 1 };

	await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left] });
	await expect.poll(() => updates.at(-1)?.controls).toContain('key.forward');
	await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left, right] });
	await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [left, { ...right, x: right.x + 60 }] });
	await expect.poll(() => updates.some(update => update.yawDelta > 0 && update.controls.includes('key.forward'))).toBe(true);
	await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect.poll(() => updates.at(-1)?.controls).toEqual([]);
});

test('touch controls stay in opposite corners with room to aim in phone landscape', async ({ page }) => {
	await page.setViewportSize({ width: 844, height: 390 });
	const view = await page.getByRole('region', { name: 'Game view' }).boundingBox();
	const stick = await page.getByRole('group', { name: 'Movement thumbstick' }).boundingBox();
	const jump = await page.getByRole('button', { name: 'Jump', exact: true }).boundingBox();
	const mine = await page.getByRole('button', { name: 'Attack / mine' }).boundingBox();
	expect(stick.x - view.x).toBeLessThan(24);
	expect(view.x + view.width - jump.x - jump.width).toBeLessThan(24);
	expect(stick.y + stick.height).toBeCloseTo(jump.y + jump.height);
	expect(mine.y).toBeGreaterThan(view.y);
	expect(stick.x + stick.width).toBeLessThan(view.x + view.width / 2);
	expect(mine.x).toBeGreaterThan(view.x + view.width / 2);
});
