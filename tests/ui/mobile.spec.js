import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Auction House', exact: true, level: 1 })).toBeVisible();
});

test('mobile grid fits without horizontal scrolling and displays actual item images and counts', async ({ page }) => {
	await expect(page.getByLabel('Money', { exact: true })).toContainText('$1,250,000');
	await expect(page.locator('.scoreboard')).toHaveCount(0);
	const diamond = page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true });
	await expect(diamond.locator('img')).toBeVisible();
	expect(await diamond.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
	await expect(diamond.locator('.count')).toHaveText('16');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-inventory-v2.png', fullPage: true });
});

test('inventory selection reveals item and transfer/drop controls', async ({ page }) => {
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Diamond', exact: true })).toBeVisible();
	await expect(page.getByText('Count: 16', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Drop one', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Drop stack', exact: true })).toBeVisible();
});

test('changed listing invalidates the selection but unrelated changes do not', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: { ...state, capturedAt: Date.now() } }));
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	const left = page.locator('.item-actions').getByRole('button', { name: 'Left click', exact: true });
	await expect(left).toBeEnabled();
	state.revision = 'another-slot-changed';
	await expect(left).toBeEnabled();
	state.screen.slots[0].fingerprint = 'new-price';
	state.screen.slots[0].tooltip[2] = 'Price: $400,000';
	await expect(left).toBeDisabled();
	await expect(page.getByText('This slot changed. Select it again before acting.')).toBeVisible();
	await page.screenshot({ path: '.local/mobile-container-v2.png', fullPage: true });
});

test('controls work without randomUUID and with different phone/server clocks', async ({ page }) => {
	await page.evaluate(() => Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true }));
	const state = fixture();
	state.enabled = false;
	state.capturedAt = Date.now() - 3_600_000;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	let requestId;
	await page.route('**/api/enable', route => { requestId = route.request().postDataJSON().id; state.enabled = true; return route.fulfill({ json: { ok: true } }); });
	await expect(page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true })).toBeVisible();
	await page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true }).click();
	await expect.poll(() => requestId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect(page.locator('.item-actions').getByRole('button', { name: 'Left click', exact: true })).toBeEnabled();
});

test('pause and resume dispatch distinct normal client actions', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen.interactive = false;
	state.screen.gameplay = true;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { const action = route.request().postDataJSON().action; actions.push(action); state.paused = action === 'pause-game'; return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Pause game', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Resume game', exact: true })).toBeEnabled();
	await expect(page.locator('.game-status')).toHaveText('Game Paused');
	await page.getByRole('button', { name: 'Resume game', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Pause game', exact: true })).toBeEnabled();
	expect(actions).toEqual(['pause-game', 'resume-game']);
	await expect(page.locator('.topbar')).toContainText('Game running');
	state.paused = true; state.worldPaused = true;
	await expect(page.locator('.game-status')).toHaveText('Game Paused');
});

test('click modes let users select a source and destination slot', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { actions.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await expect(page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true })).not.toBeVisible();
	await page.getByRole('group', { name: 'Click mode' }).getByRole('button', { name: 'Left click', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect.poll(() => actions.length).toBe(1);
	await expect(page.getByRole('button', { name: 'Slot 55: empty', exact: true })).toBeVisible();
	await page.waitForTimeout(750);
	await page.getByRole('button', { name: 'Slot 55: empty', exact: true }).click();
	await expect.poll(() => actions.length).toBe(2);
	expect(actions.map(action => [action.action, action.mode, action.slot])).toEqual([['click-slot', 'left', 54], ['click-slot', 'left', 55]]);
});

test('drop stack requires a separate confirmation', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { actions.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await page.getByRole('button', { name: 'Drop stack', exact: true }).click();
	expect(actions).toHaveLength(0);
	await page.getByRole('button', { name: 'Drop 16 items', exact: true }).click();
	await expect.poll(() => actions.length).toBe(1);
	expect(actions[0].mode).toBe('drop-stack');
});

test('desktop layout displays the game board and inspector together', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	const board = await page.locator('.container-panel').boundingBox();
	const inspector = await page.locator('.item-inspector').boundingBox();
	expect(inspector.x).toBeGreaterThan(board.x + board.width);
	await page.screenshot({ path: '.local/desktop-container-v2.png', fullPage: true });
});

test.describe('iOS mobile viewport and landscape fullscreen', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

	test('prevents iOS auto-zoom, serves standalone manifest, and supports collapsible landscape Control fullscreen', async ({ page }) => {
		const viewportContent = await page.locator('meta[name="viewport"]').getAttribute('content');
		expect(viewportContent).toContain('maximum-scale=1.0');
		expect(viewportContent).toContain('viewport-fit=cover');
		expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
		const manifest = await page.request.get('/manifest.webmanifest');
		expect(manifest.status()).toBe(200);
		expect((await manifest.json()).display).toBe('standalone');

		const state = fixture();
		state.enabled = true;
		state.capabilities.keyboardInput = true;
		state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
		await page.route('**/api/state', route => route.fulfill({ json: state }));

		await page.getByRole('button', { name: 'Live', exact: true }).click();
		await expect(page.locator('body')).not.toHaveClass(/landscape-scroll-collapse/);

		// Rotate to landscape (iPhone dimensions).
		await page.setViewportSize({ width: 844, height: 390 });
		await expect(page.locator('.app-shell')).toHaveClass(/landscape-control/);
		await expect(page.locator('body')).toHaveClass(/landscape-scroll-collapse/);
		const normalGameBox = await page.locator('.world-layout').boundingBox();
		await page.screenshot({ path: '.local/ios-landscape-control.png' });

		// Enter immersive fullscreen to hide the nav bar and maximize the game viewport.
		await page.getByRole('button', { name: 'Fullscreen', exact: true }).click();
		await expect(page.locator('.app-shell')).toHaveClass(/landscape-immersive/);
		await expect(page.locator('.toolbar')).toBeHidden();
		await expect(page.getByRole('button', { name: 'Exit fullscreen', exact: true })).toBeVisible();
		const fullscreenGameBox = await page.locator('.world-layout').boundingBox();
		expect(fullscreenGameBox.height).toBeGreaterThan(normalGameBox.height + 20);
		await page.screenshot({ path: '.local/ios-landscape-fullscreen.png' });

		// Exit fullscreen restores the navigation bar.
		await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
		await expect(page.locator('.toolbar')).toBeVisible();

		// Rotate back to portrait clears landscape scroll-collapse cleanly.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator('.app-shell')).not.toHaveClass(/landscape-control/);
		await expect(page.locator('body')).not.toHaveClass(/landscape-scroll-collapse/);

		// In mobile portrait, the OSD sits cleanly above the game video so nothing covers the stream,
		// and growing coords or long block names never wrap or shift the game screen.
		const osdBox = await page.locator('.preview-osd').boundingBox();
		const gameBox = await page.locator('.game-view').boundingBox();
		expect(osdBox.y + osdBox.height).toBeLessThanOrEqual(gameBox.y + 1);
		state.player.x = 60423;
		state.player.y = -53;
		state.player.z = -47255;
		state.target = { type: 'block', name: 'Waxed Weathered Cut Copper Stairs' };
		await expect(page.locator('.preview-target')).toContainText('Waxed Weathered Cut Copper Stairs');
		const gameBoxAfter = await page.locator('.game-view').boundingBox();
		expect(gameBoxAfter.y).toBe(gameBox.y);
		await page.screenshot({ path: '.local/ios-portrait-control.png' });

		// In mobile portrait edit mode, the Reset/Cancel/Save bar is centered over the game screen (game-view), clear of controls,
		// and the Keyboard touch button is present and adjustable alongside the other touch buttons.
		await expect(page.locator('[data-touch-slot="keyboard"]')).toBeVisible();
		await page.getByRole('button', { name: 'Control settings', exact: true }).click();
		await page.getByRole('button', { name: 'Customize', exact: true }).click();
		const editBar = page.getByRole('group', { name: 'Edit touch layout', exact: true });
		await expect(editBar).toBeVisible();
		await expect(page.getByRole('button', { name: 'Adjust Keyboard', exact: true })).toBeVisible();
		const previewBox = await page.locator('.game-view').boundingBox();
		const editBox = await editBar.boundingBox();
		expect(editBox.y + editBox.height / 2).toBeCloseTo(previewBox.y + previewBox.height / 2, 0);
		await page.screenshot({ path: '.local/ios-portrait-edit-layout.png' });
		await editBar.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(editBar).toHaveCount(0);
	});
});

test('Control view overlays FPS, coords, and target on top-left and puts all settings in top-right menu', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));

	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Capture cursor', exact: true })).toBeVisible();
	const readouts = page.locator('.preview-readouts');
	const targetOverlay = page.locator('.preview-target');
	await expect(readouts).toContainText('FPS');
	await expect(readouts).not.toContainText('XYZ');
	await expect(targetOverlay).toContainText('Looking at');
	await expect(targetOverlay).toContainText('Air');
	await page.screenshot({ path: '.local/control-overlay-desktop.png' });

	// Open the unified top-right Control settings menu.
	const menuBtn = page.getByRole('button', { name: 'Control settings', exact: true });
	await menuBtn.click();
	const menu = page.getByRole('group', { name: 'Control settings', exact: true });
	await expect(menu).toBeVisible();
	await expect(menu.getByRole('button', { name: 'Quality', exact: true })).toBeVisible();
	await expect(menu.getByRole('button', { name: 'Release inputs', exact: true })).toBeVisible();
	await expect(menu.getByLabel('Show looking at')).toBeChecked();
	await expect(menu.getByLabel('Show coordinates')).not.toBeChecked();
	await expect(menu.getByLabel('Show FPS')).toBeChecked();
	await expect(menu.getByLabel('Show bitrate')).not.toBeChecked();
	const sensitivity = menu.getByRole('slider', { name: 'Sensitivity', exact: true });
	await expect(menu).toContainText('2.0x');
	await sensitivity.focus();
	for (let step = 0; step < 15; step++) await sensitivity.press('ArrowRight');
	await expect(menu).toContainText('3.5x');
	await page.screenshot({ path: '.local/control-menu-desktop.png' });

	// Toggle HUD readouts individually and verify they update cleanly.
	await menu.getByLabel('Show FPS').uncheck();
	await expect(readouts).toHaveCount(0);
	await menu.getByLabel('Show looking at').uncheck();
	await expect(targetOverlay).toHaveCount(0);

	// Enable coordinates and verify XYZ -> Y-only shows compact "Y 64" without masked placeholders.
	await menu.getByLabel('Show coordinates').check();
	await expect(readouts).toContainText('XYZ');
	await expect(readouts).toContainText('128 / 64 / -32');
	await menu.getByRole('group', { name: 'Coordinate detail' }).getByRole('button', { name: 'Y only', exact: true }).click();
	await expect(readouts.locator('.coordinates')).toHaveText('Y64');
	await menu.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Touch', exact: true }).click();
	await expect(menu.getByRole('button', { name: 'Customize', exact: true })).toBeVisible();
	await menu.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Off', exact: true }).click();
	await expect(page.locator('.input-pane')).toHaveCount(0);

	// Settings Reset all preferences restores defaults without deleting data keys.
	await page.evaluate(() => localStorage.setItem('enderwire:auction-search-history', JSON.stringify(['diamond'])));
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByLabel('Auto-switch on Live').uncheck();
	await page.getByRole('group', { name: 'Auction purchase confirmation' }).getByRole('button', { name: 'Dialog', exact: true }).click();
	const prefsCard = page.locator('.cp-card').filter({ hasText: 'Reset all preferences' });
	await prefsCard.getByRole('button', { name: 'Reset defaults', exact: true }).click();
	await prefsCard.getByRole('button', { name: 'Confirm reset', exact: true }).click();

	await expect(page.locator('.message-bar[role="status"]')).toContainText('All preferences reset to defaults.');
	await expect(page.getByLabel('Auto-switch on Live')).toBeChecked();
	await expect(page.getByRole('group', { name: 'Auction purchase confirmation' }).getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-pressed', 'true');
	expect(await page.evaluate(() => localStorage.getItem('enderwire:auction-search-history'))).toBe('["diamond"]');
	expect(await page.evaluate(() => localStorage.getItem('enderwire:look-sensitivity'))).toBeNull();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await expect(menu.getByLabel('Show coordinates')).not.toBeChecked();
	await expect(menu).toContainText('2.0x');
});
