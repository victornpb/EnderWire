import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('chat and commands keep their draft while a Minecraft container is open', async ({ page, request }) => {
	const state = fixture(); state.enabled = true;
	await request.post('/__fixture', { data: { state } });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	const view = page.locator('.chat-view');
	const input = view.getByLabel('Message or slash command');
	for (const draft of ['Keep this message', '/example']) {
		await input.fill(draft);
		await expect(view.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
		await expect(input).toHaveValue(draft);
	}
});

test('docked chat keeps message history, filters and sending across full chat and refresh', async ({ page, request }) => {
	const state = fixture(); state.enabled = true;
	state.screen.gameplay = true; state.screen.interactive = false;
	state.chat = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, time: Date.now(), kind: 'chat', text: `History message ${index + 1}` }));
	await request.post('/__fixture', { data: { state, full: false } });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Buy Auction', exact: true }).click();
	await expect(page.locator('.side-view')).toHaveCount(0);
	const chat = page.getByRole('region', { name: 'Docked chat', exact: true });
	const history = chat.getByRole('log', { name: 'Minecraft chat', exact: true });
	await expect.poll(() => history.locator('.message.chat').count()).toBeGreaterThanOrEqual(30);
	await expect(history).toContainText('History message 1');
	await expect(history).toContainText('History message 30');
	expect(await history.evaluate(element => element.scrollTop + element.clientHeight >= element.scrollHeight - 1)).toBe(true);
	await chat.getByLabel('Message or slash command', { exact: true }).fill('Quick chat delivery');
	await chat.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(history).toContainText('Quick chat delivery');
	await expect(chat.getByLabel('Message or slash command', { exact: true })).toHaveValue('');
	await expect(page.locator('.chat-overlay')).toHaveCount(0);
	await expect(history.locator('.message.event').first()).toBeVisible();
	await chat.getByRole('button', { name: 'Filter chat', exact: true }).click();
	const filters = page.getByRole('group', { name: 'Chat sources', exact: true });
	await filters.getByLabel('Chat messages', { exact: true }).uncheck();
	await expect(history.locator('.message.chat')).toHaveCount(0);
	await expect(history.locator('.message.event').first()).toBeVisible();
	await filters.getByLabel('Event logs', { exact: true }).uncheck();
	await expect(history).toContainText('Select a stream');
	await filters.getByLabel('Chat messages', { exact: true }).check();
	await expect(history).toContainText('Quick chat delivery');
	await expect(history.locator('.message.event')).toHaveCount(0);
	await page.keyboard.press('Escape');
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 1000 });
		const bounds = await history.boundingBox();
		expect(bounds.width).toBeGreaterThan(200);
		expect(bounds.height).toBeGreaterThan(0);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		await chat.screenshot({ path: `.local/quick-chat-${width}.png` });
	}
	await chat.getByRole('button', { name: 'Open full chat', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Live chat', exact: true })).toBeVisible();
	await page.locator('.chat-view').getByRole('button', { name: 'Filter chat', exact: true }).click();
	await expect(page.getByRole('group', { name: 'Chat sources', exact: true }).getByLabel('Event logs', { exact: true })).not.toBeChecked();
	await page.keyboard.press('Escape');
	await page.reload();
	await expect(page.getByRole('navigation', { name: 'Remote views' })).toBeVisible();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	await page.locator('.chat-view').getByRole('button', { name: 'Filter chat', exact: true }).click();
	await expect(page.getByRole('group', { name: 'Chat sources', exact: true }).getByLabel('Event logs', { exact: true })).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('log', { name: 'Minecraft chat', exact: true })).toContainText('Quick chat delivery');
});


test('dedicated chat fills the main pane and preserves message colours and text safely', async ({ page, request }) => {
	const state = fixture(); state.enabled = true;
	const textRich = [{ text: '[Trade] ', color: '#55ff55', bold: true }, { text: 'Merchant', color: '#ffaa00', italic: true, underlined: true }, { text: ': <img src=x onerror=alert(1)>', color: '#ffffff' }];
	state.chat = [{ id: 1001, time: Date.now(), kind: 'chat', text: textRich.map(run => run.text).join(''), textRich }];
	await request.post('/__fixture', { data: { state } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	const view = page.locator('.chat-view');
	await expect(view.locator('.bold').filter({ hasText: '[Trade]' })).toHaveCSS('color', 'rgb(85, 255, 85)');
	await expect(view.locator('.italic.underlined').filter({ hasText: 'Merchant' })).toHaveCSS('color', 'rgb(255, 170, 0)');
	await expect(view.getByRole('log')).toContainText('<img src=x onerror=alert(1)>');
	await expect(view.locator('.chat-text img')).toHaveCount(0);
	for (const [width, height] of [[390, 844], [1440, 1000], [1440, 700]]) {
		await page.setViewportSize({ width, height });
		const pane = await page.locator('.app-body').boundingBox();
		const panel = await view.boundingBox();
		const log = await view.getByRole('log').boundingBox();
		const input = await view.locator('.composer').boundingBox();
		expect(panel.width).toBeGreaterThan(pane.width - 30);
		expect(pane.y + pane.height - input.y - input.height).toBeLessThan(40);
		expect(log.height).toBeGreaterThan(pane.height * 0.45);
		expect(input.y).toBeGreaterThanOrEqual(log.y + log.height);
		expect(await page.locator('.app-body').evaluate(element => element.scrollHeight <= element.clientHeight)).toBe(true);
		await page.screenshot({ path: `.local/full-chat-${width}-${height}.png`, fullPage: true });
	}
});

test('chat follows new messages at its retained limit and leaves older history readable', async ({ page, request }) => {
	const state = fixture(); state.enabled = true;
	state.chat = Array.from({ length: 200 }, (_, index) => ({ id: index + 10000, time: Date.now(), kind: 'chat', text: 'Retained message ' + index }));
	await request.post('/__fixture', { data: { state } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	const log = page.locator('.chat-view').getByRole('log');
	await expect(log).toContainText('Retained message 199');
	await request.post('/__fixture', { data: { chat: 'Latest retained message' } });
	await expect(log.getByText('Latest retained message', { exact: true })).toBeInViewport();
	await page.setViewportSize({ width: 1440, height: 700 });
	await expect(log.getByText('Latest retained message', { exact: true })).toBeInViewport();
	await log.evaluate(element => { element.scrollTop = 100; });
	await expect.poll(() => log.evaluate(element => element.scrollTop)).toBeGreaterThan(80);
	await request.post('/__fixture', { data: { chat: 'New message while reading' } });
	await expect(log).toContainText('New message while reading');
	await expect(log.getByText('New message while reading', { exact: true })).not.toBeInViewport();
});


test('Minecraft colours override category colours and uncoloured runs use the native white default', async ({ page, request }) => {
	const state = fixture(); state.enabled = true;
	state.chat = [
		{ id: 90001, time: Date.now(), kind: 'system', text: 'Native green then default white', textRich: [{ text: 'Native green', color: '#55ff55' }, { text: ' then default white' }] },
		{ id: 90002, time: Date.now(), kind: 'overlay', text: 'Native action bar default', textRich: [{ text: 'Native action bar default' }] },
		{ id: 90003, time: Date.now(), kind: 'system', text: 'Archived plain system message' }
	];
	await request.post('/__fixture', { data: { state } });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	for (const full of [false, true]) {
		if (full) await page.getByRole('button', { name: 'Chat', exact: true }).click();
		const chat = page.getByRole('log', { name: 'Minecraft chat', exact: true });
		await expect(chat.getByText('Native green', { exact: true })).toHaveCSS('color', 'rgb(85, 255, 85)');
		await expect(chat.getByText('then default white', { exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
		await expect(chat.getByText('Native action bar default', { exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
		await expect(chat.getByText('Archived plain system message', { exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
		await expect(chat.locator('.message.event').first()).toHaveCSS('color', 'rgb(181, 181, 181)');
	}
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	const { state: current } = await (await request.get('/__fixture')).json();
	current.chat.push({ id: 90004, time: Date.now(), kind: 'system', text: 'Toast native green and white', textRich: [{ text: 'Toast native green', color: '#55ff55' }, { text: ' and white' }] });
	await request.post('/__fixture', { data: { state: current } });
	const overlay = page.getByRole('log', { name: 'New messages', exact: true });
	await expect(overlay.getByText('Toast native green', { exact: true })).toHaveCSS('color', 'rgb(85, 255, 85)');
	await expect(overlay.getByText('and white', { exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('chat filter popover filters messages containing or not containing text and persists across reload', async ({ page, request }) => {
	const state = fixture();
	state.enabled = true;
	state.chat = [
		{ id: 91001, time: Date.now(), kind: 'chat', text: '[Auction] Sold Diamond Sword for $500' },
		{ id: 91002, time: Date.now(), kind: 'chat', text: '[Ad] Visit /warp shop for cheap iron!' },
		{ id: 91003, time: Date.now(), kind: 'chat', text: 'Alex: want to buy emerald blocks' }
	];
	await request.post('/__fixture', { data: { state, full: false } });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();

	const view = page.locator('.chat-view');
	const log = view.getByRole('log', { name: 'Minecraft chat', exact: true });
	const trigger = view.getByRole('button', { name: 'Filter chat', exact: true });
	await expect(log).toContainText('Sold Diamond Sword');
	await expect(log).toContainText('Visit /warp shop');
	await expect(log).toContainText('want to buy emerald blocks');

	// Filter by Contains (case-insensitive)
	await trigger.click();
	const filters = page.getByRole('group', { name: 'Chat sources', exact: true });
	const textInput = filters.getByLabel('Filter messages by text', { exact: true });
	await textInput.fill('diamond');
	await expect(trigger).toHaveClass(/\bactive\b/);
	await expect(log).toContainText('Sold Diamond Sword');
	await expect(log).not.toContainText('Visit /warp shop');
	await expect(log).not.toContainText('want to buy emerald blocks');

	// Switch to Not containing
	await filters.getByRole('button', { name: 'Not containing', exact: true }).click();
	await textInput.fill('[ad]');
	await expect(log).toContainText('Sold Diamond Sword');
	await expect(log).toContainText('want to buy emerald blocks');
	await expect(log).not.toContainText('Visit /warp shop');

	// Persists across reload
	await page.reload();
	await expect(page.getByRole('navigation', { name: 'Remote views' })).toBeVisible();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	await expect(log).toContainText('Sold Diamond Sword');
	await expect(log).not.toContainText('Visit /warp shop');

	// Clear button restores all messages
	await trigger.click();
	await expect(filters.getByLabel('Filter messages by text', { exact: true })).toHaveValue('[ad]');
	await expect(filters.getByRole('button', { name: 'Not containing', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await filters.getByRole('button', { name: 'Clear text filter', exact: true }).click();
	await expect(log).toContainText('Visit /warp shop');
	await expect(trigger).not.toHaveClass(/\bactive\b/);
});
