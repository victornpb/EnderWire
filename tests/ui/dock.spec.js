import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page, request }) => {
	const state = fixture(); state.enabled = true; state.screen.interactive = false; state.screen.gameplay = true;
	state.player.effects = [{ id: 'minecraft:night_vision', name: 'Night Vision', amplifier: 0, durationTicks: 200, infinite: true }];
	await request.post('/__fixture', { data: { state, full: false } });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
});

test('first launch opens chat and PiP on desktop and keeps both off on mobile', async ({ page, request }) => {
	// Default Playwright viewport is mobile (390x844): both chat panel and PiP start off.
	await expect(page.getByRole('region', { name: 'Docked chat' })).toHaveCount(0);
	await expect(page.getByRole('region', { name: 'Game picture-in-picture' })).toHaveCount(0);

	// Fresh desktop launch (1440x900) with empty storage: both chat panel and PiP start open.
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.request.delete('/api/session');
	await page.evaluate(() => localStorage.clear());
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page.getByRole('region', { name: 'Docked chat' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Game picture-in-picture' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Game picture-in-picture' })).toHaveCSS('position', 'absolute');

	const dockInput = page.getByRole('region', { name: 'Docked chat' }).getByLabel('Message or slash command', { exact: true });
	await dockInput.focus();
	await expect(dockInput).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dockInput).not.toBeFocused();
});

test('chat follows window orientation while the hotbar always stays horizontal and its header is one row', async ({ page }) => {
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	for (const width of [390, 1440, 390]) {
		await page.setViewportSize({ width, height: 1000 });
		await expect(page.locator('.app-shell')).toHaveClass(width > 1000 ? /dock-right/ : /app-shell(?!.*dock-right)/);
		const body = await page.locator('.app-body').boundingBox();
		const hud = await page.getByRole('contentinfo', { name: 'Player HUD' }).boundingBox();
		const chat = await page.getByRole('region', { name: 'Docked chat' }).boundingBox();
		expect(body.y + body.height).toBeLessThanOrEqual(hud.y + 1);
		if (width < 1000) {
			expect(hud.y + hud.height).toBeLessThanOrEqual(chat.y + 1);
			expect(chat.height).toBeCloseTo(200, 0);
		} else {
			expect(body.x + body.width).toBeLessThanOrEqual(chat.x + 1);
			expect(hud.x + hud.width).toBeLessThanOrEqual(chat.x + 1);
		}
		const slots = await page.getByRole('group', { name: 'Hotbar selection', exact: true }).getByRole('button').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().y));
		expect(new Set(slots).size).toBe(1);
		const header = page.locator('.dock-heading');
		const centers = await header.locator(':scope > strong, :scope > select, :scope > button').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().y + element.getBoundingClientRect().height / 2));
		expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
		await expect(header.getByRole('checkbox')).toHaveCount(0);
		await header.getByRole('button', { name: 'Filter chat', exact: true }).click();
		await expect(page.getByRole('group', { name: 'Chat sources', exact: true }).getByLabel('Event logs', { exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
		await page.screenshot({ path: `.local/dock-auto-${width}.png`, fullPage: true });
	}
	await page.getByLabel('Chat position', { exact: true }).selectOption('right');
	await expect(page.locator('.app-shell')).not.toHaveClass(/dock-right/);
});

test('PiP docks with chat and can switch to a floating window', async ({ page }) => {
	const menu = page.getByRole('button', { name: 'Menu', exact: true });
	const toggle = page.getByRole('button', { name: 'Picture-in-picture', exact: true });
	const chatToggle = page.getByRole('button', { name: 'Toggle chat panel', exact: true });
	const pip = page.getByRole('region', { name: 'Game picture-in-picture' });
	const chat = page.getByRole('region', { name: 'Docked chat' });
	const dockToggle = pip.getByRole('button', { name: 'Dock picture-in-picture', exact: true });
	await page.setViewportSize({ width: 1440, height: 900 });
	await menu.click();
	await chatToggle.click();
	await toggle.click();
	await page.keyboard.press('Escape');
	await expect(pip).toHaveCSS('position', 'absolute');
	const top = await pip.boundingBox();
	const column = await chat.boundingBox();
	expect(top.x + top.width).toBeCloseTo(column.x + column.width);
	expect(top.y + top.height).toBeCloseTo(column.y);
	await expect(chat.getByRole('button', { name: 'Collapse chat' })).toBeInViewport();

	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.locator('.app-shell')).not.toHaveClass(/dock-right/);
	const right = await pip.boundingBox();
	const row = await chat.boundingBox();
	expect(row.x + row.width).toBeCloseTo(right.x);
	expect(row.y + row.height).toBeCloseTo(right.y + right.height);
	await expect(chat.getByRole('button', { name: 'Collapse chat' })).toBeInViewport();

	await pip.hover();
	await expect(dockToggle).toHaveAttribute('aria-pressed', 'true');
	await dockToggle.click();
	await expect(pip).toHaveCSS('position', 'fixed');
	await expect(dockToggle).toBeFocused();
	await dockToggle.click();
	await expect(pip).toHaveCSS('position', 'absolute');

	await menu.click();
	await chatToggle.click();
	await expect(pip).toHaveCSS('position', 'fixed');
	await toggle.click();
	await toggle.click();
	await expect(pip).toHaveCSS('position', 'fixed');
	await chatToggle.click();
	await expect(pip).toHaveCSS('position', 'absolute');
	await page.keyboard.press('Escape');
});

test('drag and keyboard resizing, collapse, position and hotbar choices persist on refresh', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	const menu = page.getByRole('button', { name: 'Menu', exact: true });
	await menu.click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await page.getByLabel('Chat position', { exact: true }).selectOption('bottom');
	let handle = page.getByRole('separator', { name: 'Resize chat', exact: true });
	const initial = await handle.boundingBox();
	await page.mouse.move(initial.x + initial.width / 2, initial.y + initial.height / 2);
	await page.mouse.down(); await page.mouse.move(initial.x + initial.width / 2, initial.y - 100); await page.mouse.up();
	await expect(handle).toHaveAttribute('aria-valuenow', /3\d/);
	await page.getByLabel('Chat position', { exact: true }).selectOption('right');
	handle = page.getByRole('separator', { name: 'Resize chat', exact: true });
	const initialRight = Number(await handle.getAttribute('aria-valuenow'));
	await handle.focus(); await page.keyboard.press('ArrowLeft');
	await expect(handle).toHaveAttribute('aria-valuenow', String(initialRight + 2));
	const right = await handle.boundingBox();
	await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
	await page.mouse.down(); await page.mouse.move(right.x - 100, right.y + right.height / 2); await page.mouse.up();
	const size = await handle.getAttribute('aria-valuenow');
	await menu.click();
	await page.getByRole('button', { name: 'Toggle hotbar', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('group', { name: 'Hotbar selection', exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Collapse chat', exact: true }).click();
	await expect(page.getByRole('separator')).toHaveCount(0);
	await page.reload();
	await expect(menu).toBeVisible();
	await menu.click();
	await expect(page.getByRole('button', { name: 'Toggle hotbar', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('button', { name: 'Toggle chat panel', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle hotbar', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByLabel('Chat position', { exact: true })).toHaveValue('right');
	await expect(page.getByRole('separator')).toHaveAttribute('aria-valuenow', size);
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('effect descriptions and held-item text stay in the status popover', async ({ page }) => {
	await expect(page.getByText('Night Vision', { exact: true })).toBeHidden();
	await expect(page.locator('.held-name')).toHaveCount(0);
	await page.getByRole('button', { name: 'Player status and effects', exact: true }).click();
	await expect(page.getByText('Night Vision', { exact: false })).toBeVisible();
	await expect(page.getByText('Infinite', { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await page.getByLabel('Chat position', { exact: true }).selectOption('right');
	await page.getByRole('button', { name: 'Player status and effects', exact: true }).click();
	await expect(page.getByRole('meter', { name: 'Health', exact: true })).toBeVisible();
});


test('dock and hotbar keyboard controls do not send movement to the game', async ({ page, request }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Live', exact: true }).click();
	await page.getByRole('separator', { name: 'Resize chat', exact: true }).focus();
	await page.keyboard.press('ArrowUp');
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Toggle hotbar', exact: true }).focus();
	await page.keyboard.press('Space');
	await expect(page.getByRole('button', { name: 'Toggle hotbar', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('contentinfo', { name: 'Player HUD', exact: true })).toHaveCount(0);
	const game = await (await request.get('/__fixture')).json();
	expect(game.calls.filter(call => call.action === 'input')).toHaveLength(0);
});


test('compact status and top-bar vitals update and full meters remain available', async ({ page, request }) => {
	const top = page.locator('.topbar');
	await expect(top.getByRole('img', { name: 'Health: 18 of 20', exact: true })).toBeVisible();
	await expect(top.getByRole('img', { name: 'Hunger: 19 of 20', exact: true })).toBeVisible();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toHaveAttribute('data-status-mode', 'compact');
	const initial = await page.getByRole('contentinfo', { name: 'Player HUD' }).boundingBox();
	expect(initial.height).toBeLessThan(60);
	await top.getByRole('button', { name: 'Cycle player status display', exact: true }).click();
	await expect(page.getByRole('meter', { name: 'Armor', exact: true })).toBeVisible();
	await top.getByRole('button', { name: 'Cycle player status display', exact: true }).click();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toHaveAttribute('data-status-mode', 'hidden');
	await expect(page.locator('.player-hud .player-vitals')).toHaveCount(0);
	await expect(page.getByRole('group', { name: 'Hotbar selection', exact: true })).toBeVisible();
	await top.getByRole('button', { name: 'Cycle player status display', exact: true }).click();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toHaveAttribute('data-status-mode', 'off');
	await expect(page.getByRole('contentinfo', { name: 'Player HUD', exact: true })).toHaveCount(0);
	await top.getByRole('button', { name: 'Cycle player status display', exact: true }).click();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toHaveAttribute('data-status-mode', 'compact');
	await expect(page.getByRole('contentinfo', { name: 'Player HUD', exact: true })).toBeVisible();
	const { state } = await (await request.get('/__fixture')).json();
	state.enabled = true; state.player.health = 3; state.player.food = 4;
	await request.post('/__fixture', { data: { state } });
	await expect(top.getByRole('img', { name: 'Health: 3 of 20', exact: true })).toBeVisible();
	await expect(top.getByRole('img', { name: 'Hunger: 4 of 20', exact: true })).toBeVisible();
	await page.reload();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toBeVisible();
	await expect(top.getByRole('button', { name: 'Cycle player status display', exact: true })).toHaveAttribute('data-status-mode', 'compact');
});


test('top bar toggles the complete hotbar and chat and follows the equipped slot', async ({ page }) => {
	const top = page.locator('.topbar');
	await expect(page.locator('.player-hud .hud-toggle')).toHaveCount(0);
	const menu = top.getByRole('button', { name: 'Menu', exact: true });
	const hotbar = top.getByRole('button', { name: 'Toggle hotbar', exact: true });
	await menu.click();
	await expect(hotbar.locator('img')).toBeVisible();
	await expect(hotbar).toContainText('1');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Equip hotbar slot 3: empty', exact: true }).click();
	await menu.click();
	await expect(hotbar).toContainText('3');
	await expect(hotbar.locator('img')).toHaveCount(0);
	await hotbar.click();
	await expect(page.getByRole('contentinfo', { name: 'Player HUD' })).toHaveCount(0);
	await hotbar.click();
	await expect(page.getByRole('contentinfo', { name: 'Player HUD' })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Hide hotbar', exact: true }).click();
	await expect(page.getByRole('contentinfo', { name: 'Player HUD' })).toHaveCount(0);
	await menu.click();
	await hotbar.click();
	await expect(page.getByRole('contentinfo', { name: 'Player HUD' })).toBeVisible();
	await top.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await expect(page.getByRole('region', { name: 'Docked chat' })).toBeVisible();
	await top.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await expect(page.getByRole('region', { name: 'Docked chat' })).toHaveCount(0);
	await top.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('region', { name: 'Docked chat' })).toBeVisible();
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	await menu.click();
	await top.getByRole('button', { name: 'Toggle chat panel', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('region', { name: 'Docked chat' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Live chat', exact: true })).toHaveCount(0);
	await page.screenshot({ path: '.local/top-panel-toggles.png', fullPage: true });
});

test('chat command history supports ArrowUp/ArrowDown on desktop and focused Up/Down buttons on mobile', async ({ page }) => {
	// Desktop ArrowUp / ArrowDown in docked chat (no mobile Up/Down bar).
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.request.delete('/api/session');
	await page.evaluate(() => localStorage.clear());
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	const dockInput = page.getByLabel('Message or slash command', { exact: true });
	await expect(dockInput).toBeEnabled();
	await dockInput.focus();
	await expect(page.getByRole('group', { name: 'Command history' })).toHaveCount(0);

	await dockInput.fill('/ah diamond');
	await dockInput.press('Enter');
	await expect(dockInput).toHaveValue('');
	await expect(dockInput).toBeFocused();
	await dockInput.fill('hello world');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(dockInput).toHaveValue('');
	await expect(dockInput).toBeFocused();

	await dockInput.fill('draft text');
	await dockInput.press('ArrowUp');
	await expect(dockInput).toHaveValue('hello world');
	await dockInput.press('ArrowUp');
	await expect(dockInput).toHaveValue('/ah diamond');
	await dockInput.press('ArrowDown');
	await expect(dockInput).toHaveValue('hello world');
	await dockInput.press('ArrowDown');
	await expect(dockInput).toHaveValue('draft text');

	// Mobile focused Up/Down buttons above the input on both docked chat and full chat page.
	await page.setViewportSize({ width: 390, height: 844 });
	await dockInput.blur();
	await expect(page.getByRole('group', { name: 'Command history' })).toHaveCount(0);
	await dockInput.focus();
	const dockHistory = page.getByRole('group', { name: 'Command history' });
	await expect(dockHistory).toBeVisible();
	await page.screenshot({ path: '.local/mobile-dock-chat-history.png' });
	await dockHistory.getByRole('button', { name: 'Previous command', exact: true }).click();
	await expect(dockInput).toHaveValue('hello world');
	await expect(dockInput).toBeFocused();
	await dockHistory.getByRole('button', { name: 'Previous command', exact: true }).click();
	await expect(dockInput).toHaveValue('/ah diamond');
	await dockHistory.getByRole('button', { name: 'Next command', exact: true }).click();
	await expect(dockInput).toHaveValue('hello world');

	// Also works on the full Chat page.
	await page.getByRole('button', { name: 'Open full chat', exact: true }).click();
	const fullInput = page.getByLabel('Message or slash command', { exact: true });
	await fullInput.focus();
	const fullHistory = page.getByRole('group', { name: 'Command history' });
	await expect(fullHistory).toBeVisible();
	await fullHistory.getByRole('button', { name: 'Previous command', exact: true }).click();
	await expect(fullInput).toHaveValue('/ah diamond');
});

test('scrolling to the top of chat fetches older history pages and preserves scroll position', async ({ page, request }) => {
	const state = fixture();
	state.enabled = true;
	state.screen.interactive = false;
	state.screen.gameplay = true;
	state.chat = [];
	const baseTime = Date.now() - 86_400_000;
	for (let i = 1; i <= 260; i++) {
		state.chat.push({ id: i, time: baseTime + i * 1000, kind: 'chat', text: `Older message #${i}` });
	}
	await request.post('/__fixture', { data: { state, full: false } });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/chat');

	const log = page.getByRole('log', { name: 'Minecraft chat', exact: true });
	await expect(log).toBeVisible();
	const oldestMessage = log.getByText('Older message #1', { exact: true });
	await expect(log).toContainText('Older message #260');
	await expect(oldestMessage).toHaveCount(0);
	await expect(log.getByRole('button', { name: 'Load older messages', exact: true })).toBeVisible();

	// Scroll to top -> automatically fetches older messages back to #1 and preserves scroll anchor.
	await log.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
	await expect(oldestMessage).toHaveCount(1);
	const scrollTopAfter = await log.evaluate(el => el.scrollTop);
	expect(scrollTopAfter).toBeGreaterThan(50);

	// Sending a new live message preserves the already-loaded older history.
	state.chat.push({ id: 261, time: Date.now(), kind: 'chat', text: 'Brand new live message' });
	await request.post('/__fixture', { data: { state } });
	await expect(log).toContainText('Brand new live message');
	await expect(oldestMessage).toHaveCount(1);
});
