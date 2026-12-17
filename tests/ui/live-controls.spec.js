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
	await page.getByRole('button', { name: 'Live', exact: true }).click();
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
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Keys', exact: true }).click();
	await page.getByRole('button', { name: 'Look left', exact: true }).click();
	await expect.poll(() => updates.at(-1)?.yawDelta).toBe(-15);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-control.png', fullPage: true });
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

test('captured keys reach Minecraft and opening a menu keeps the Control view captured', async ({ page, request }) => {
	const state = fixture(); state.enabled = true; state.screen.gameplay = true; state.screen.interactive = false; state.sequence = Date.now();
	state.capabilities.keyboardInput = true;
	await page.unroute('**/api/state');
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /General/ }).click();
	await page.getByLabel('Auto-switch on Live').uncheck();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Capture cursor', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
	await page.keyboard.press('e');
	await expect.poll(() => updates.flatMap(update => update.keyboard || []).filter(event => event.scan === 8)).toEqual([
		{ scan: 8, action: 1, modifiers: 0, text: 'e' },
		{ scan: 8, action: 0, modifiers: 0, text: '' }
	]);
	state.screen.interactive = true; state.screen.gameplay = false; state.screen.generation++; state.sequence++;
	await request.post('/__fixture', { data: { state } });
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Release cursor (Esc)', exact: true })).toBeVisible();
});

test('preview settings persist when returning to Control', async ({ page }) => {
	const streaming = page.getByRole('button', { name: 'Control settings', exact: true });
	await streaming.click();
	const menu = page.getByRole('group', { name: 'Control settings', exact: true });
	const preset = page.getByRole('button', { name: 'Quality', exact: true });
	const menuBounds = await menu.boundingBox();
	await expect(preset).toContainText('Balanced');
	await expect(preset).toHaveAttribute('title', /960 px.*30 FPS.*65% JPEG.*~16 Mbps/);
	await preset.click();
	await expect(page.getByRole('group', { name: 'Streaming quality options', exact: true })).toBeVisible();
	expect(await menu.boundingBox()).toEqual(menuBounds);
	const detailed = page.getByRole('button', { name: /Full width detail/ });
	await expect(detailed).toContainText(/1920 px.*10 FPS.*70% JPEG.*~27 Mbps/);
	await detailed.click();
	await expect(preset).toContainText('Full width detail');
	await expect(page.getByRole('combobox', { name: 'Preview FPS', exact: true })).toHaveCount(0);
	const apply = page.getByRole('button', { name: 'Apply preview settings', exact: true });
	await expect(apply).toHaveCount(0);
	await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('enderwire:preview-settings')))).toEqual({
		fps: 10, width: 1920, quality: 70, scaling: 'bilinear', preset: 'detail'
	});
	await preset.click();
	await page.getByRole('group', { name: 'Streaming quality options', exact: true }).getByRole('button', { name: /^Custom/ }).click();
	const rate = page.getByRole('combobox', { name: 'Preview FPS', exact: true });
	const width = page.getByRole('combobox', { name: 'Preview width', exact: true });
	const quality = page.getByRole('slider', { name: 'Preview JPEG quality', exact: true });
	await expect(rate).toHaveValue('10');
	await expect(rate.getByRole('option', { name: '7 FPS', exact: true })).toHaveCount(1);
	await expect(rate.getByRole('option', { name: '12 FPS', exact: true })).toHaveCount(1);
	await expect(width).toHaveValue('1920');
	await expect(quality).toHaveValue('70');
	const counter = page.getByLabel('Displayed preview FPS');
	await expect(counter).toHaveText('0 FPS');
	await expect(page.getByRole('group', { name: 'Control settings' }).getByLabel('Displayed preview FPS')).toHaveCount(0);
	const showCounter = page.getByRole('checkbox', { name: 'Show FPS', exact: true });
	const showBitrate = page.getByRole('checkbox', { name: 'Show bitrate', exact: true });
	const bitrate = page.getByLabel('Average preview bitrate');
	await expect(bitrate).toHaveCount(0);
	await showBitrate.check();
	await expect(bitrate).toHaveText('0 kbps');
	await showCounter.uncheck();
	await expect(counter).toHaveCount(0);
	await rate.selectOption('45');
	await width.selectOption('1280');
	await quality.press('End');
	await quality.press('ArrowLeft');
	await expect(quality).toHaveAttribute('aria-valuetext', '99%');
	await expect(page.getByRole('group', { name: 'Control settings' }).getByText('99%', { exact: true })).toBeVisible();
	await apply.click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await streaming.click();
	await expect(preset).toContainText('Custom');
	await expect(rate).toHaveValue('45');
	await expect(width).toHaveValue('1280');
	await expect(quality).toHaveValue('99');
	await expect(showCounter).not.toBeChecked();
	await expect(showBitrate).toBeChecked();
	await expect(bitrate).toHaveText('0 kbps');
	await showCounter.check();
	await expect(counter).toHaveText('0 FPS');
});

test('saved zero JPEG quality loads at the supported minimum', async ({ page }) => {
	await page.evaluate(() => localStorage.setItem('enderwire:preview-settings', JSON.stringify({
		fps: 20, width: 640, quality: 0, preset: 'custom'
	})));
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Preview FPS' })).toHaveValue('20');
	await expect(page.getByRole('combobox', { name: 'Preview width' })).toHaveValue('640');
	const quality = page.getByRole('slider', { name: 'Preview JPEG quality' });
	await expect(quality).toHaveAttribute('min', '1');
	await expect(quality).toHaveValue('1');
});

test('coordinate visibility cycles and persists while the target shows only its name', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	state.target = { type: 'block', name: 'Stone', x: 125, y: 63, z: -30 };
	state.sequence = Date.now();
	await page.unroute('**/api/state');
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByLabel('Show coordinates', { exact: true }).check();
	await page.keyboard.press('Escape');
	const coordinates = page.getByRole('button', { name: 'Cycle coordinate visibility', exact: true });
	const target = page.locator('.target-line');
	await expect(coordinates).toContainText('XYZ128 / 64 / -32');
	await expect(target).toHaveText('Looking atStone');
	await coordinates.click();
	await expect(coordinates).toHaveText('Y64');
	await coordinates.click();
	await expect(coordinates).toContainText('XYZ128 / 64 / -32');
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(coordinates).toContainText('XYZ128 / 64 / -32');
	await coordinates.click();
	await expect(coordinates).toHaveText('Y64');
	await expect(target).toHaveText('Looking atStone');
});

test('hiding the screen blacks out the preview in place', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const screen = page.locator('.game-view');
	const movement = page.getByRole('group', { name: 'Movement thumbstick' });
	const originalScreen = await screen.boundingBox();
	const originalMovement = await movement.boundingBox();
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByLabel('Live stream', { exact: true }).uncheck();
	await page.keyboard.press('Escape');
	await expect(screen).toHaveCSS('background-color', 'rgb(0, 0, 0)');
	await expect(screen.locator('img, .preview-placeholder')).toHaveCount(0);
	const hiddenScreen = await screen.boundingBox();
	expect(hiddenScreen.width).toEqual(originalScreen.width);
	expect(hiddenScreen.height).toEqual(originalScreen.height);
	expect(await movement.boundingBox()).toEqual(originalMovement);
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByLabel('Live stream', { exact: true }).check();
	await page.keyboard.press('Escape');
	await expect(screen).not.toHaveClass(/screen-off/);
});

test('arrow keys look while buttons are hidden and WASD still moves', async ({ page }) => {
	const updates = [];
	await page.route('**/api/action', route => { updates.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Off', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toHaveCount(0);
	await page.evaluate(() => document.activeElement?.blur());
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
	const settings = page.getByRole('button', { name: 'Control settings', exact: true });
	await settings.click();
	const inputLayout = page.getByRole('group', { name: 'Input layout' });
	await expect(inputLayout.getByRole('button', { name: 'Touch', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Escape');
	const full = await preview.boundingBox();
	const capture = await page.getByRole('button', { name: 'Capture cursor' }).boundingBox();
	expect(capture.x + capture.width / 2).toBeCloseTo(full.x + full.width / 2);
	expect(capture.height).toBeGreaterThanOrEqual(44);
	expect(capture.y + capture.height / 2).toBeGreaterThanOrEqual(full.y + full.height * (2 / 3));
	expect(capture.y + capture.height).toBeLessThanOrEqual(full.y + full.height);
	await page.screenshot({ path: '.local/capture-cursor-desktop.png' });
	expect((await page.getByRole('group', { name: 'Movement thumbstick' }).boundingBox()).height).toBeGreaterThanOrEqual(44);

	await settings.click();
	await inputLayout.getByRole('button', { name: 'Off', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(input).toHaveCount(0);
	expect((await preview.boundingBox()).width).toBeCloseTo(full.width);

	await settings.click();
	await inputLayout.getByRole('button', { name: 'Keys', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Move forward' })).toBeVisible();
	const panel = await preview.boundingBox();
	expect(panel.width).toBeLessThan(full.width);
	expect((await input.boundingBox()).x).toBeGreaterThan(panel.x + panel.width);

	await settings.click();
	await inputLayout.getByRole('button', { name: 'Touch', exact: true }).click();
	await page.keyboard.press('Escape');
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
	expect(stick.y + stick.height).toBeGreaterThan(jump.y + jump.height);
	expect(mine.y).toBeGreaterThan(view.y);
	expect(stick.x + stick.width).toBeLessThan(view.x + view.width / 2);
	expect(mine.x).toBeGreaterThan(view.x + view.width / 2);
});

test('picture-in-picture moves, resizes, and temporarily overrides stream quality', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const settings = [];
	await page.routeWebSocket('**/api/screenshots', ws => {
		ws.onMessage(bytes => {
			const { width, fps, quality } = JSON.parse(bytes);
			settings.push({ width, fps, quality });
		});
	});
	const control = page.getByRole('button', { name: 'Live', exact: true });
	const inventory = page.getByRole('button', { name: 'Inventory', exact: true });
	await inventory.click();
	const saved = { width: 1280, fps: 20, quality: 30 };
	await page.evaluate(settings => localStorage.setItem('enderwire:preview-settings', JSON.stringify(settings)), saved);
	await control.click();
	await expect.poll(() => settings.at(-1)).toEqual(saved);

	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Picture-in-picture', exact: true }).click();
	const pip = page.getByRole('region', { name: 'Game picture-in-picture' });
	await inventory.click();
	await expect(pip).toBeVisible();
	await expect.poll(() => settings.at(-1)).toEqual({ width: 640, fps: 10, quality: 55 });
	await inventory.click();
	await expect(pip).toBeVisible();

	async function drag(locator, dx, dy, y = 0.5) {
		const box = await locator.boundingBox();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height * y);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height * y + dy);
		await page.mouse.up();
	}
	const grip = pip.getByRole('button', { name: 'Resize picture-in-picture from bottom-right' });
	await expect(grip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	const initial = await pip.boundingBox();
	await drag(pip, -30, -100);
	const moved = await pip.boundingBox();
	expect(moved.x).toBeCloseTo(initial.x - 30);
	expect(moved.y).toBeCloseTo(initial.y - 100);
	await drag(grip, 32, 18, 0.75);
	const resized = await pip.boundingBox();
	expect(resized.width).toBeCloseTo(moved.width + 32);
	expect(resized.height).toBeCloseTo(moved.height + 18);

	for (const [corner, dx, dy] of [['top-left', 16, 9], ['top-right', -16, 9], ['bottom-left', 16, -9]]) {
		const before = await pip.boundingBox();
		await drag(pip.getByRole('button', { name: 'Resize picture-in-picture from ' + corner }), dx, dy, corner.startsWith('top') ? 0.25 : 0.75);
		const after = await pip.boundingBox();
		expect(after.width).toBeCloseTo(before.width - 16);
		expect(after.height).toBeCloseTo(before.height - 9);
	}

	await drag(pip, -1200, -900);
	const tucked = await pip.boundingBox();
	expect(tucked.x).toBeLessThan(0);
	expect(tucked.y).toBe(0);
	await pip.getByRole('button', { name: 'Restore picture-in-picture' }).click();
	await expect.poll(async () => (await pip.boundingBox()).x).toBeGreaterThanOrEqual(0);

	await pip.hover();
	const openStreaming = pip.getByRole('button', { name: 'Open Live view', exact: true });
	await expect(openStreaming).toHaveCSS('opacity', '1');
	await openStreaming.click();
	await expect(pip).toBeHidden();
	await expect(control).toHaveAttribute('aria-current', 'true');
	await expect.poll(() => settings.at(-1)).toEqual(saved);

	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	const menu = page.getByRole('group', { name: 'Control settings', exact: true });
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await inventory.click();
	await drag(pip, 0, 400);
	await pip.hover();
	await pip.getByRole('button', { name: 'PiP streaming quality' }).click();
	const pipQuality = page.getByRole('form', { name: 'Picture-in-picture quality' });
	await expect(pipQuality).toBeVisible();
	const menuBounds = await pipQuality.boundingBox();
	const viewportHeight = await page.evaluate(() => innerHeight);
	expect(menuBounds.y).toBeGreaterThanOrEqual(0);
	expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(viewportHeight);
	const fps = pipQuality.getByRole('combobox', { name: 'PiP FPS' });
	await expect(fps.getByRole('option')).toHaveText(['1 FPS', '2 FPS', '5 FPS', '7 FPS', '10 FPS', '12 FPS', '15 FPS', '20 FPS']);
	await fps.selectOption('12');
	await pipQuality.getByRole('combobox', { name: 'PiP width' }).selectOption('480');
	await pipQuality.getByRole('slider', { name: 'PiP JPEG quality' }).press('ArrowRight');
	await pipQuality.getByRole('button', { name: 'Apply PiP settings' }).click();
	await expect(pipQuality).toBeHidden();
	await expect.poll(() => settings.at(-1)).toEqual({ width: 480, fps: 12, quality: 56 });

	// Resizing PiP to >= 480px switches to the large PiP profile and remembers both separately.
	const smallBox = await pip.boundingBox();
	await drag(grip, 240, 135, 0.75);
	const largeBox = await pip.boundingBox();
	expect(largeBox.width).toBeGreaterThanOrEqual(480);
	await expect.poll(() => settings.at(-1)).toEqual({ width: 960, fps: 10, quality: 55 });

	await pip.hover();
	await pip.getByRole('button', { name: 'PiP streaming quality' }).click();
	await fps.selectOption('15');
	await pipQuality.getByRole('combobox', { name: 'PiP width' }).selectOption('1280');
	await pipQuality.getByRole('button', { name: 'Apply PiP settings' }).click();
	await expect(pipQuality).toBeHidden();
	await expect.poll(() => settings.at(-1)).toEqual({ width: 1280, fps: 15, quality: 55 });

	// Shrinking back below 480px restores the remembered small PiP settings.
	await drag(grip, -(largeBox.width - smallBox.width), -(largeBox.height - smallBox.height), 0.75);
	await expect.poll(async () => (await pip.boundingBox()).width).toBeLessThan(480);
	await expect.poll(() => settings.at(-1)).toEqual({ width: 480, fps: 12, quality: 56 });

	await pip.hover();
	await pip.getByRole('button', { name: 'PiP streaming quality' }).click();
	await pipQuality.getByRole('button', { name: 'Reset to default' }).click();
	await expect(fps).toHaveValue('10');
	await expect.poll(() => settings.at(-1)).toEqual({ width: 640, fps: 10, quality: 55 });
	await page.keyboard.press('Escape');

	await pip.hover();
	await pip.getByRole('button', { name: 'Close picture-in-picture' }).click();
	await expect(pip).toBeHidden();
	await expect(inventory).toHaveAttribute('aria-current', 'true');
	await control.click();
	await expect.poll(() => settings.at(-1)).toEqual(saved);
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('enderwire:preview-settings')))).toEqual(saved);
});
