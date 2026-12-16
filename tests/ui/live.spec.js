import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('browser uses same-port control and screenshot sockets without HTTP polling', async ({ page, request }) => {
	const state = fixture();
	Object.assign(state.screen, { interactive: false, gameplay: true });
	await request.post('/__fixture', { data: { state } });
	await page.addInitScript(() => localStorage.setItem('enderwire:show-preview-bitrate', 'true'));
	const requests = [];
	const sockets = [];
	page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()); });
	page.on('websocket', socket => sockets.push(new URL(socket.url())));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true })).toBeEnabled();
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(page.getByAltText('Live Minecraft game view')).toBeVisible();
	const displayedFps = page.getByLabel('Displayed preview FPS');
	await expect(displayedFps).toHaveText('1 FPS');
	await expect(page.getByLabel('Average preview bitrate')).toHaveText(/^[1-9][0-9]* (kbps|Mbps)$/);
	await expect(displayedFps).toHaveText('0 FPS');
	expect(requests.map(url => new URL(url).pathname)).toEqual(['/api/session', '/api/session']);
	expect(sockets.map(url => url.pathname)).toEqual(['/api/control', '/api/screenshots']);
	expect(sockets.every(url => url.port === '3101')).toBe(true);
});

test('refresh restores the browser session and Lock clears it', async ({ page, context }) => {
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	const menu = page.getByRole('button', { name: 'Menu', exact: true });
	await expect(menu).toBeVisible();
	const cookie = (await context.cookies()).find(cookie => cookie.name === 'enderwire_session');
	expect(cookie.httpOnly).toBe(true); expect(cookie.sameSite).toBe('Strict');
	expect(await page.evaluate(() => localStorage.getItem('password'))).toBeNull();
	await page.reload();
	await expect(menu).toBeVisible();
	await expect(page.getByLabel('Password', { exact: true })).not.toBeVisible();
	await menu.click();
	await page.getByRole('button', { name: 'Log out', exact: true }).click();
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
	expect((await context.cookies()).some(cookie => cookie.name === 'enderwire_session')).toBe(false);
});

test('new chat appears as a translucent click-through toast at the top', async ({ page, request }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Collapse chat', exact: true }).click();
	const overlay = page.getByRole('log', { name: 'New messages', exact: true });
	await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
	await expect(overlay.locator('.chat-toast')).toHaveCount(0);
	await request.post('/__fixture', { data: { chat: 'Overlay delivery test' } });
	await expect(overlay).toContainText('Overlay delivery test');
	expect(await overlay.evaluate(element => getComputedStyle(element).pointerEvents)).toBe('none');
	const bounds = await overlay.boundingBox();
	expect(bounds.y).toBeLessThan(40);
	const toast = overlay.locator('.chat-toast');
	await expect(toast).toHaveCSS('opacity', '1');
	expect(await toast.evaluate(element => getComputedStyle(element).backgroundColor)).toMatch(/rgba\(.+, 0\.\d+\)/);
	await page.screenshot({ path: '.local/chat-toast.png', fullPage: true });
	await expect(overlay.locator('.chat-toast')).toHaveCount(0, { timeout: 10000 });
});

test('streaming scaling mode switches image-rendering and persists', async ({ page, request }) => {
	const state = fixture();
	Object.assign(state.screen, { interactive: false, gameplay: true });
	await request.post('/__fixture', { data: { state } });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	const view = page.getByAltText('Live Minecraft game view');
	await expect(view).toBeVisible();
	await expect(view).toHaveCSS('image-rendering', 'auto');

	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await page.locator('.advanced-streaming summary').click();
	const scalingSelect = page.getByRole('combobox', { name: 'Preview scaling', exact: true });
	await expect(scalingSelect).toHaveValue('bilinear');

	await scalingSelect.selectOption('nearest');
	await page.getByRole('button', { name: 'Apply preview settings', exact: true }).click();
	await expect(view).toHaveCSS('image-rendering', 'pixelated');

	await scalingSelect.selectOption('area');
	await page.getByRole('button', { name: 'Apply preview settings', exact: true }).click();
	await expect(view).toHaveCSS('image-rendering', 'auto');

	await page.reload();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await expect(page.getByAltText('Live Minecraft game view')).toHaveCSS('image-rendering', 'auto');
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Preview scaling', exact: true })).toHaveValue('area');
});
