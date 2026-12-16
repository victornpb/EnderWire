import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

async function openControl(page) {
	const state = fixture();
	state.enabled = true;
	state.capabilities.keyboardInput = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.goto('/live');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page.getByRole('region', { name: 'Game view' })).toBeVisible();
}

test('capture cursor button is larger, centered in the lower third on desktop, and hidden while editing layout', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openControl(page);

	const preview = page.getByRole('region', { name: 'Game view' });
	const captureBtn = page.getByRole('button', { name: 'Capture cursor', exact: true });
	await expect(captureBtn).toBeVisible();

	const full = await preview.boundingBox();
	const capture = await captureBtn.boundingBox();
	expect(capture.x + capture.width / 2).toBeCloseTo(full.x + full.width / 2, 0);
	expect(capture.height).toBeGreaterThanOrEqual(44);
	expect(capture.y + capture.height / 2).toBeGreaterThanOrEqual(full.y + full.height * (2 / 3));
	expect(capture.y + capture.height).toBeLessThanOrEqual(full.y + full.height);
	await page.screenshot({ path: '.local/capture-cursor-desktop.png' });

	// Switch to Touch mode and verify it stays in the lower third and hides during layout edit
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByRole('button', { name: 'Touch', exact: true }).click();
	const touchPreview = await preview.boundingBox();
	const touchCapture = await captureBtn.boundingBox();
	expect(touchCapture.x + touchCapture.width / 2).toBeCloseTo(touchPreview.x + touchPreview.width / 2, 0);
	expect(touchCapture.y + touchCapture.height / 2).toBeGreaterThanOrEqual(touchPreview.y + touchPreview.height * (2 / 3));
	await page.screenshot({ path: '.local/capture-cursor-desktop-touch.png' });

	await page.getByRole('button', { name: 'Customize', exact: true }).click();
	await expect(captureBtn).toHaveCount(0);
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(captureBtn).toBeVisible();
});

test('capture cursor button is hidden when pointer lock is unavailable', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(Element.prototype, 'requestPointerLock', { value: undefined, configurable: true });
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await openControl(page);
	await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
});

test('control status hint explains when Auto Sell is running instead of saying the game is paused', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.paused = false;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.routeWebSocket('**/api/control', ws => {
		ws.onMessage(bytes => {
			const message = JSON.parse(bytes);
			if (message.type === 'auth') {
				ws.send(JSON.stringify({ type: 'ready' }));
				ws.send(JSON.stringify({ type: 'state', state }));
				ws.send(JSON.stringify({ type: 'sell', sell: { id: 'sell-1', version: 1, running: true, phase: 'listing', session: state.session, directives: [] } }));
			}
		});
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/live');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	const banner = page.getByRole('status', { name: 'Control status', exact: true });
	await expect(banner).toContainText('Auto Sell is running');
	await expect(banner).toContainText('Controls unavailable until stopped.');
	await expect(banner.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
	await expect(page.getByText(/Resume the game/i)).toHaveCount(0);
	await page.screenshot({ path: '.local/control-feedback-autosell.png' });

	// Still visible in Touch and Off control modes
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.getByRole('button', { name: 'Touch', exact: true }).click();
	await expect(banner).toBeVisible();
	await page.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Off', exact: true }).click();
	await expect(banner).toBeVisible();
});

test.describe('mobile devices', () => {
	test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

	test('capture cursor button is hidden on mobile portrait and landscape', async ({ page }) => {
		await openControl(page);
		await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
		await page.setViewportSize({ width: 844, height: 390 });
		await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
		await page.screenshot({ path: '.local/capture-cursor-mobile-landscape.png' });
	});
});
