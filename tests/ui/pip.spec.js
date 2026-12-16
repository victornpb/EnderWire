import { test, expect } from './setup.js';
import { fixture, framePacket } from '../fixture.js';

test('PiP renders cleanly when waiting, docked, floating, resized, and adjusting quality', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));

	const settings = [];
	let sendFrame;
	await page.routeWebSocket('**/api/screenshots', ws => {
		sendFrame = () => ws.send(framePacket({ session: state.session }));
		ws.onMessage(bytes => {
			settings.push(JSON.parse(bytes));
			ws.send(JSON.stringify({ type: 'ready' }));
		});
	});

	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	// Open PiP from the docked chat header button
	const pip = page.getByRole('region', { name: 'Game picture-in-picture' });
	await expect(pip).toBeVisible();
	await expect(pip).toHaveCSS('position', 'absolute');
	await expect(pip.getByText('Waiting for game view...')).toBeVisible();
	await page.screenshot({ path: '.local/pip-waiting.png' });

	// Deliver a live frame and hover docked PiP
	await expect.poll(() => Boolean(sendFrame)).toBe(true);
	sendFrame();
	await expect(pip.getByAltText('Live Minecraft game view')).toBeVisible();
	await pip.hover();
	await expect(pip.locator('.pip-expand')).toHaveCount(0);
	await page.screenshot({ path: '.local/pip-docked-desktop.png' });

	// Clicking the docked PiP surface opens Control without Streaming settings, and leaving Control restores PiP
	await pip.getByRole('button', { name: 'Open Live view', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-current', 'true');
	await expect(pip).toHaveCount(0);
	await expect(page.getByRole('group', { name: 'Streaming settings', exact: true })).toBeHidden();
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(pip).toBeVisible();
	await expect(pip).toHaveCSS('position', 'absolute');

	// Navigating directly to Control tab and back also preserves PiP
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(pip).toHaveCount(0);
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(pip).toBeVisible();
	await pip.hover();

	// Float PiP, verify drag & resize, capture hovered floating state
	const dockToggle = pip.getByRole('button', { name: 'Dock picture-in-picture', exact: true });
	await dockToggle.click();
	await expect(pip).toHaveCSS('position', 'fixed');
	await expect(dockToggle).toHaveAttribute('aria-pressed', 'false');

	const grip = pip.getByRole('button', { name: 'Resize picture-in-picture from bottom-right' });
	await expect(grip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

	async function drag(locator, dx, dy, y = 0.5) {
		const box = await locator.boundingBox();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height * y);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height * y + dy);
		await page.mouse.up();
	}

	const initial = await pip.boundingBox();
	await drag(pip, -140, -120);
	const moved = await pip.boundingBox();
	expect(moved.x).toBeCloseTo(initial.x - 140);
	expect(moved.y).toBeCloseTo(initial.y - 120);

	await drag(grip, 32, 18, 0.75);
	const resized = await pip.boundingBox();
	expect(resized.width).toBeCloseTo(moved.width + 32);

	await pip.hover();
	await expect(pip.locator('.pip-expand')).toBeVisible();
	await page.screenshot({ path: '.local/pip-floating-desktop.png' });

	// Tuck PiP to the right edge — stays partially offscreen with a guaranteed visible sliver + restore tab
	await drag(pip, 900, 0);
	const tuckedRight = await pip.boundingBox();
	expect(tuckedRight.x + tuckedRight.width).toBeGreaterThan(1280);
	expect(1280 - tuckedRight.x).toBeGreaterThanOrEqual(48);
	const restoreTab = pip.getByRole('button', { name: 'Restore picture-in-picture', exact: true });
	await expect(restoreTab).toBeVisible();
	await page.screenshot({ path: '.local/pip-tucked-right.png' });

	// Click restore tab to bring PiP cleanly back onscreen
	await restoreTab.click();
	await expect(restoreTab).toHaveCount(0);
	await expect.poll(async () => {
		const b = await pip.boundingBox();
		return b.x >= 0 && b.x + b.width <= 1280;
	}).toBe(true);

	// Tuck to the left edge and verify safe peek there too
	await drag(pip, -1600, 0);
	const tuckedLeft = await pip.boundingBox();
	expect(tuckedLeft.x).toBeLessThan(0);
	expect(tuckedLeft.x + tuckedLeft.width).toBeGreaterThanOrEqual(48);
	await expect(restoreTab).toBeVisible();
	await restoreTab.click();
	await expect(restoreTab).toHaveCount(0);
	await expect.poll(async () => {
		const b = await pip.boundingBox();
		return b.x >= 0 && b.x + b.width <= 1280;
	}).toBe(true);
	// Move back near right-center for the quality popover screenshot
	await drag(pip, 640, 0);
	await pip.hover();

	// Open quality popover, verify positioning + controls, screenshot
	await pip.getByRole('button', { name: 'PiP streaming quality' }).click();
	const pipQuality = page.getByRole('form', { name: 'Picture-in-picture quality' });
	await expect(pipQuality).toBeVisible();
	const pipBounds = await pip.boundingBox();
	await expect.poll(async () => {
		const menuBounds = await pipQuality.boundingBox();
		return menuBounds.x > 0 && menuBounds.x + menuBounds.width <= pipBounds.x;
	}).toBe(true);
	await page.screenshot({ path: '.local/pip-quality-popover.png' });
	await pipQuality.getByRole('combobox', { name: 'PiP FPS' }).selectOption('10');
	await pipQuality.getByRole('button', { name: 'Apply PiP settings' }).click();
	await expect(pipQuality).toBeHidden();
	await expect.poll(() => settings.at(-1)?.fps).toBe(10);

	// Re-dock and test mobile 390px layout
	await pip.hover();
	await dockToggle.click();
	await expect(pip).toHaveCSS('position', 'absolute');
	await page.setViewportSize({ width: 390, height: 844 });
	await pip.hover();
	await page.screenshot({ path: '.local/pip-docked-mobile.png' });
});

test('PiP supports touch tap-to-toggle controls and two-finger pinch-to-resize', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => localStorage.setItem('enderwire:dock', JSON.stringify({ position: 'auto', bottom: 20, right: 25, collapsed: false, hudCollapsed: false, statusMode: 'compact' })));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Picture-in-picture', exact: true }).click();
	const pip = page.getByRole('region', { name: 'Game picture-in-picture' });
	await expect(pip).toBeVisible();
	await expect(pip).not.toHaveClass(/controls-open/);

	// Docked PiP: first touch tap reveals controls without leaving Inventory
	await pip.locator('.pip-dock-open').dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0 });
	await pip.locator('.pip-dock-open').dispatchEvent('click');
	await expect(pip).toHaveClass(/controls-open/);
	await expect(page.getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');

	// Undock to floating PiP
	await pip.getByRole('button', { name: 'Dock picture-in-picture', exact: true }).click();
	await expect(pip).toHaveCSS('position', 'fixed');

	// Tap outside hides controls immediately
	await page.getByRole('heading', { name: 'Inventory', exact: true, level: 1 }).dispatchEvent('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0 });
	await expect(pip).not.toHaveClass(/controls-open/);

	// Touch tap on floating PiP toggles controls on and back off
	const box = await pip.boundingBox();
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	await pip.dispatchEvent('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: cx, clientY: cy, button: 0 });
	await pip.dispatchEvent('pointerup', { pointerId: 10, pointerType: 'touch', clientX: cx, clientY: cy, button: 0 });
	await expect(pip).toHaveClass(/controls-open/);

	await pip.dispatchEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: cx, clientY: cy, button: 0 });
	await pip.dispatchEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: cx, clientY: cy, button: 0 });
	await expect(pip).not.toHaveClass(/controls-open/);

	// Two-finger pinch in shrinks the PiP, then pinch out enlarges it
	const beforePinch = await pip.boundingBox();
	await pip.dispatchEvent('pointerdown', { pointerId: 20, pointerType: 'touch', clientX: cx - 50, clientY: cy, button: 0 });
	await pip.dispatchEvent('pointerdown', { pointerId: 21, pointerType: 'touch', clientX: cx + 50, clientY: cy, button: 0 });
	await pip.dispatchEvent('pointermove', { pointerId: 20, pointerType: 'touch', clientX: cx - 30, clientY: cy });
	await pip.dispatchEvent('pointermove', { pointerId: 21, pointerType: 'touch', clientX: cx + 30, clientY: cy });
	await pip.dispatchEvent('pointerup', { pointerId: 21, pointerType: 'touch', clientX: cx + 30, clientY: cy });
	await pip.dispatchEvent('pointerup', { pointerId: 20, pointerType: 'touch', clientX: cx - 30, clientY: cy });
	const shrunk = await pip.boundingBox();
	expect(shrunk.width).toBeLessThan(beforePinch.width - 60);

	const sx = shrunk.x + shrunk.width / 2;
	const sy = shrunk.y + shrunk.height / 2;
	await pip.dispatchEvent('pointerdown', { pointerId: 30, pointerType: 'touch', clientX: sx - 25, clientY: sy, button: 0 });
	await pip.dispatchEvent('pointerdown', { pointerId: 31, pointerType: 'touch', clientX: sx + 25, clientY: sy, button: 0 });
	await pip.dispatchEvent('pointermove', { pointerId: 30, pointerType: 'touch', clientX: sx - 45, clientY: sy });
	await pip.dispatchEvent('pointermove', { pointerId: 31, pointerType: 'touch', clientX: sx + 45, clientY: sy });
	await pip.dispatchEvent('pointerup', { pointerId: 31, pointerType: 'touch', clientX: sx + 45, clientY: sy });
	await pip.dispatchEvent('pointerup', { pointerId: 30, pointerType: 'touch', clientX: sx - 45, clientY: sy });
	const enlarged = await pip.boundingBox();
	expect(enlarged.width).toBeGreaterThan(shrunk.width + 80);
});
