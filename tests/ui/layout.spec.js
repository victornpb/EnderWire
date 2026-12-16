import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test('connection status recovers after a dropped socket without leaving a stale alert', async ({ page }) => {
	const state = fixture();
	let socket;
	let connections = 0;
	await page.routeWebSocket('**/api/control', ws => {
		socket = ws;
		ws.onMessage(bytes => {
			if (JSON.parse(bytes).type !== 'auth') return;
			connections++;
			ws.send(JSON.stringify({ type: 'ready' }));
			if (connections === 1) ws.send(JSON.stringify({ type: 'state', state }));
		});
	});
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page.locator('.game-status')).toHaveText('Game running');
	await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
	socket.close();
	await expect(page.locator('.connection')).toContainText(/reconnecting/i);
	await expect(page.locator('.game-status')).toHaveCount(0);
	await expect.poll(() => connections).toBe(2);
	socket.send(JSON.stringify({ type: 'state', state }));
	await expect(page.locator('.game-status')).toHaveText('Game running');
	await expect(page.getByText('Reconnecting...', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('alert')).toHaveCount(0);
	socket.send(JSON.stringify({ type: 'state', state: { ...state, connected: false } }));
	await expect(page.locator('.connection')).toContainText('Player offline');
});

test('controls status follows stop and enable without a persistent notice', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/stop', route => { state.enabled = false; return route.fulfill({ json: { ok: true } }); });
	await page.route('**/api/enable', route => { state.enabled = true; return route.fulfill({ json: { ok: true } }); });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page.locator('.control-status')).toHaveCount(0);
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
	await expect(page.locator('.control-status')).toHaveCount(0);
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(page.locator('.control-status')).toHaveText('Controls disabled');
	await page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true }).click();
	await expect(page.locator('.control-status')).toHaveCount(0);
	await expect(page.locator('.message-bar')).toHaveCount(0);
});

test('all views fit narrow and wide screens with coordinates only on Control', async ({ page, request }) => {
	await page.route('**/api/market-catalog', route => route.fulfill({ json: { items: [], references: [], total: 0 } }));
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	await page.getByLabel('Enable Auto Sell tab').check();
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await page.evaluate(() => document.fonts.ready);
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await page.getByRole('button', { name: 'Control settings', exact: true }).click();
	const showCoordinates = page.getByLabel('Show coordinates', { exact: true });
	if (!await showCoordinates.isChecked()) await showCoordinates.check();
	await page.keyboard.press('Escape');
	for (const width of [320, 390, 768, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		for (const name of ['Inventory', 'Live', 'Buy Auction', 'Auto Sell', 'Market', 'Orders', 'Chat']) {
			if (['Buy Auction', 'Auto Sell', 'Market', 'Orders'].includes(name)) {
				await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
				await page.getByRole('navigation', { name: 'DonutSMP views' }).getByRole('button', { name, exact: true }).click();
			} else await page.getByRole('navigation', { name: 'Remote views' }).getByRole('button', { name, exact: true }).click();
			if (width === 1440 && ['Live', 'Auto Sell'].includes(name)) await page.screenshot({ path: `.local/layout-${name.toLowerCase()}-${width}.png`, fullPage: true });
			await expect(page.locator('.coordinates')).toHaveCount(name === 'Live' ? 1 : 0);

			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} at ${width}px`).toBe(true);
		}
		await page.getByRole('button', { name: 'Inventory', exact: true }).click();
		const modes = page.getByRole('group', { name: 'Click mode' }).getByRole('button');
		await expect(modes).toHaveCount(5);
		const rows = await modes.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
		expect(new Set(rows).size, `Tap button rows at ${width}px`).toBe(1);
		await expect(page.getByRole('alert')).toHaveCount(0);
		await page.screenshot({ path: `.local/layout-inventory-${width}.png`, fullPage: true });
	}
});

test('DonutSMP views disappear when the player switches servers', async ({ page, request }) => {
	await request.post('/__fixture', { data: { settings: { autoSellEnabled: false } } });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	const donutTab = page.getByRole('button', { name: 'DonutSMP', exact: true });
	await donutTab.click();
	await expect(page.getByRole('navigation', { name: 'DonutSMP views' }).getByRole('button')).toHaveCount(3);
	await page.request.post('/__fixture', { data: { state: { ...fixture(), session: 'other-session', serverAddress: 'example.org' } } });
	await expect(donutTab).toHaveCount(0);
	await expect(page.getByRole('navigation', { name: 'Remote views' }).getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');
});
