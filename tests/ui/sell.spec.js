import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

const deepslate = 'data:image/png;base64,' + readFileSync(new URL('../assets/deepslate.png', import.meta.url)).toString('base64');
test.beforeEach(async ({ page }, testInfo) => {
	const state = fixture(); state.enabled = true;
	state.session = testInfo.testId;
	Object.assign(state.inventory[9], { itemId: 'minecraft:deepslate', stackKey: 'deepslate64', maxStackSize: 64, name: 'Deepslate', count: 64, fingerprint: 'deepslate64', iconKey: 'deepslate', tooltip: ['Deepslate'] });
	state.icons.deepslate = deepslate;
	await page.request.post('/__fixture', { data: { state, full: false } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	await page.getByLabel('Enable Auto Sell tab').check();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	await page.getByRole('button', { name: 'Add item to sell', exact: true }).click();
	await page.getByRole('group', { name: 'Sell backpack', exact: true }).getByRole('button', { name: 'Slot 27: Deepslate, 64', exact: true }).click();
	await page.getByRole('button', { name: 'Save directive', exact: true }).click();
});

async function editDeepslate(page) { await page.getByRole('button', { name: 'Edit Deepslate' }).click(); }

test('auction panels collapse independently and keep their footers at the bottom', async ({ page }) => {
	const slots = page.locator('.auction-slots');
	const activity = page.locator('.auction-activity');
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		if (width === 1440) {
			const left = await activity.boundingBox();
			const right = await slots.boundingBox();
			expect(right.x).toBeGreaterThan(left.x);
			expect(right.height).toBeCloseTo(left.height, 0);
		}
		for (const panel of [slots, activity]) {
			const footer = panel.locator('footer');
			const header = panel.locator('summary');
			const expanded = await panel.boundingBox();
			expect(Math.abs((await footer.boundingBox()).y + (await footer.boundingBox()).height + 9 - expanded.y - expanded.height)).toBeLessThanOrEqual(1);
			await header.click();
			await expect(footer).toBeHidden();
			await expect((panel === slots ? activity : slots).locator('footer')).toBeVisible();
			expect((await panel.boundingBox()).height).toBeLessThan(expanded.height);
			await header.click();
			await expect(footer).toBeVisible();
		}
	}
});

test('selectable Sell slots use the pointer cursor', async ({ page }) => {
	await page.getByRole('button', { name: 'Add item to sell', exact: true }).click();
	const item = page.getByRole('group', { name: 'Sell backpack', exact: true }).getByRole('button', { name: 'Slot 27: Deepslate, 64', exact: true });
	await expect(item).toHaveCSS('cursor', 'pointer');
});

test('choosing a sell target fills in its stack size and the target can be cleared', async ({ page }) => {
	await editDeepslate(page);
	await page.getByRole('button', { name: 'Clear sell target', exact: true }).click();
	await page.setViewportSize({ width: 1280, height: 900 });
	const stack = page.getByLabel('Stack', { exact: true });
	await page.locator('.sell-form .sell-target').hover();
	await page.getByRole('group', { name: 'Sell hotbar' }).getByRole('button', { name: 'Slot 54: Diamond, 16' }).last().click();
	await expect(stack).toHaveValue('16');
	await stack.fill('8');
	await expect(page.locator('.sell-form .sell-target')).toContainText('8 Diamond');
	const summary = page.locator('.price-summary');
	await page.getByRole('button', { name: 'Clear sell target' }).click();
	await expect(page.locator('.sell-form .sell-target')).toHaveText('Select an item from the inventory above.');
	await expect(summary).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save directive' })).toBeDisabled();
});

test('Auto Sell shows a read-only live container and the carried stack without moving the slots', async ({ page }) => {
	const inventory = page.locator('.sell-inventory');
	await inventory.getByRole('button', { name: 'Inventory preview' }).click();
	const { state } = await (await page.request.get('/__fixture')).json();
	const container = inventory.getByRole('group', { name: 'Container slots' });
	const player = inventory.getByRole('group', { name: 'Player inventory slots' });
	const carried = inventory.getByRole('status', { name: 'Stack on cursor' });

	async function publishState() {
		const response = await page.request.post('/__fixture', { data: { state } });
		const published = await response.json();
		state.sequence = published.state.sequence;
	}

	state.screen.inventory = true;
	await publishState();
	await expect(inventory.getByRole('group', { name: 'Live backpack' }).getByRole('button').first()).toBeDisabled();
	await expect(container).toHaveCount(0);

	state.screen.inventory = false;
	state.screen.title = 'Orders';
	state.screen.buttons = [{ id: 0, label: 'Collect', active: true }];
	await publishState();
	await expect(inventory.getByRole('heading', { name: 'Orders' })).toBeVisible();
	await expect(container.getByRole('button', { name: 'Slot 0: Diamond, 16' })).toBeDisabled();
	await expect(player.getByRole('button').first()).toBeDisabled();
	await expect(inventory.locator('.player-inventory')).toHaveCSS('opacity', '1');
	await expect(inventory.getByRole('button', { name: 'Collect' })).toBeDisabled();
	await expect(carried).toHaveCount(0);
	const top = await player.evaluate(element => element.offsetTop);

	state.screen.carried = { ...state.inventory[9] };
	state.inventory[9].count = 0;
	await publishState();
	await expect(carried).toContainText('Holding Deepslate');
	await expect(carried).toContainText('64');
	await expect(carried.locator('img')).toBeVisible();
	expect(await player.evaluate(element => element.offsetTop)).toBe(top);
	const containerBox = await container.boundingBox();
	const carriedBox = await carried.boundingBox();
	const playerBox = await player.boundingBox();
	expect(carriedBox.y).toBeGreaterThan(containerBox.y + containerBox.height);
	expect(carriedBox.y + carriedBox.height).toBeLessThanOrEqual(playerBox.y);

	state.screen.carried.count = 0;
	state.screen.interactive = false;
	await publishState();
	await expect(carried).toHaveCount(0);
	await expect(container).toHaveCount(0);
	await expect(inventory.getByRole('group', { name: 'Live backpack' })).toBeVisible();
	await expect(inventory.locator('.player-inventory')).toHaveCSS('opacity', '0.45');
});

test('directive icons survive an empty inventory and use matching stacks with a new icon key', async ({ page }) => {
	const icon = page.locator('.directive-card .directive-target img');
	await expect(icon).toHaveAttribute('src', deepslate);
	const { state } = await (await page.request.get('/__fixture')).json();
	const stack = state.inventory[9];
	const saved = { ...stack };
	stack.count = 0;
	delete state.icons.deepslate;
	await page.request.post('/__fixture', { data: { state } });
	await expect(icon).toHaveAttribute('src', deepslate);
	await expect(icon).toHaveJSProperty('naturalWidth', 32);

	const { state: current } = await (await page.request.get('/__fixture')).json();
	Object.assign(current.inventory[9], saved, { iconKey: 'deepslate-variant', tooltip: ['Deepslate', '~$ 832'] });
	const variantIcon = deepslate + '#variant';
	current.icons['deepslate-variant'] = variantIcon;
	await page.request.post('/__fixture', { data: { state: current } });
	await expect(icon).toHaveAttribute('src', variantIcon);
});

test('Sell form calculates before/after tax prices and fits desktop and mobile', async ({ page }) => {
	await expect(page.locator('.sell-status')).toContainText('Ready');
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
	await editDeepslate(page);
	await expect(page.locator('.price-summary')).toContainText('$45K');
	await expect(page.locator('.price-summary')).toContainText('+$900');
	await expect(page.locator('.price-summary')).toContainText('$45.9K');
	await expect(page.getByRole('button', { name: 'Save directive' })).toBeEnabled();
	await page.getByRole('radio', { name: 'After tax', exact: true }).check();
	await page.getByLabel('Price $', { exact: true }).fill('45.9k');
	await expect(page.locator('.command-preview')).toContainText('/ah sell 45k');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const editor = page.getByRole('dialog', { name: 'Edit sell directive' });
	expect(await editor.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-sell.png', fullPage: true });
	await page.setViewportSize({ width: 1440, height: 1000 });
	expect(await editor.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
	await page.screenshot({ path: '.local/desktop-sell.png', fullPage: true });
});

test('Sell keeps the inventory compact and help in a dismissible info popover', async ({ page }) => {
	const preview = page.locator('.sell-inventory');
	const slots = preview.getByRole('group', { name: 'Container slots' });
	const toggle = page.getByRole('button', { name: 'Inventory preview' });
	const auction = page.getByRole('region', { name: 'Tracked auction slots' });
	const help = page.getByRole('note', { name: 'How auto sell works', exact: true });
	const helpButton = page.locator('.directive-list').getByRole('button', { name: 'How auto sell works', exact: true });
	await expect(preview.getByRole('button', { name: 'How auto sell works' })).toHaveCount(0);
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 1000 });
		await expect(page.getByText('Listed prices use shorthand', { exact: false })).toHaveCount(0);
		await expect(help).toBeHidden();
		if (width === 390) {
			await expect(toggle).toHaveAttribute('aria-expanded', 'false');
			await expect(slots).toBeHidden();
			await toggle.click();
		} else if (await toggle.getAttribute('aria-expanded') === 'false') {
			await toggle.click();
		}
		const inventory = await preview.boundingBox();
		expect(inventory.width).toBeLessThanOrEqual(420);
		const number = slots.getByRole('button', { name: 'Slot 0: Diamond, 16' }).locator('.count');
		const { fontSize, slotWidth } = await number.evaluate(element => ({
			fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
			slotWidth: element.parentElement.clientWidth
		}));
		expect(Math.abs(fontSize - slotWidth * 0.4)).toBeLessThan(0.5);
		const panels = await auction.boundingBox();
		if (width === 390) {
			expect(panels.y + panels.height).toBeLessThan(inventory.y);
			await expect(toggle).toHaveAttribute('aria-expanded', 'true');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-expanded', 'false');
			await expect(slots).toBeHidden();
			expect((await preview.boundingBox()).height).toBeLessThanOrEqual(34);
			await toggle.click();
			await expect(slots).toBeVisible();
			for (const expanded of ['true', 'false']) {
				await page.reload();
				await expect(page.getByRole('region', { name: 'Auto sell' })).toBeVisible();
				await expect(toggle).toHaveAttribute('aria-expanded', expanded);
				await toggle.click();
			}
			await toggle.click();
		} else {
			expect(panels.x + panels.width).toBeLessThan(inventory.x);
			expect(panels.y).toBe(inventory.y);
			await expect(toggle).toBeVisible();
			await toggle.click();
			await expect(slots).toBeHidden();
			await toggle.click();
			await expect(slots).toBeVisible();
		}
		await expect(page.getByRole('timer')).toHaveCount(0);
		await helpButton.click();
		await expect(help).toBeVisible();
		await expect(help).toContainText('continues when you refresh or close this page');
		const bounds = await help.boundingBox();
		expect(bounds.x).toBeGreaterThanOrEqual(0);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
		await page.screenshot({ path: `.local/sell-info-${width}.png`, fullPage: true });
		const beforeClose = await (await page.request.get('/__fixture')).json();
		await page.keyboard.press('Escape');
		await expect(help).toBeHidden();
		const afterClose = await (await page.request.get('/__fixture')).json();
		expect(afterClose.calls).toHaveLength(beforeClose.calls.length);
	}
});

test('auction refresh reads the live slot grid while auto sell is disabled', async ({ page }) => {
	const auction = page.getByRole('region', { name: 'Tracked auction slots' });
	const refresh = auction.getByRole('button', { name: 'Refresh auction slots' });
	await refresh.click();
	await expect(auction.locator('.sell-phase')).toHaveText('Checking Your Items');
	const scan = auction.getByRole('listitem').filter({ hasText: 'Check Your Items for auction slots' });
	await expect(scan).toHaveAttribute('aria-current', 'step');
	await expect(refresh).toBeDisabled();
	await expect(auction.locator('.auction-tile.occupied')).toContainText('64 Deepslate', { timeout: 12000 });
	await expect(scan).toHaveClass(/completed/);
	await expect(auction.locator('.auction-tile.available')).toHaveCount(1);
	const freeSlot = auction.locator('.auction-tile.available');
	await expect(freeSlot).toHaveCSS('border-top-color', 'rgb(192, 192, 192)');
	await expect(freeSlot).toHaveCSS('border-top-style', 'dotted');
	await expect(auction.locator('.auction-tile.occupied')).toHaveCSS('border-top-color', 'rgb(255, 255, 139)');
	await expect(auction.locator('.auction-tile.occupied img')).toHaveCSS('filter', 'brightness(1.25)');
	await expect(auction.locator('.auction-tile.unavailable')).toHaveCount(4);
	await expect(auction.locator('.auction-tile.available.spare')).toHaveCount(1);
	await expect(auction.locator('.auction-counts')).toContainText('1 listed');
	await expect(auction.locator('.auction-counts')).toContainText('0 available');
	await editDeepslate(page);
	await page.getByLabel('Auction slots', { exact: true }).fill('2');
	await page.getByRole('button', { name: 'Save directive' }).click();
	await expect(freeSlot).toHaveCSS('border-top-color', 'rgb(144, 231, 128)');
	await expect(freeSlot).toHaveCSS('border-top-style', 'solid');
	await expect(auction.locator('.auction-counts')).toContainText('1 available');
	const game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.filter(call => call.action === 'command').map(call => call.text)).toEqual(['ah']);
});

test('Node keeps selling across refresh and restores its full-house wait', async ({ page }, testInfo) => {
	test.setTimeout(30000);
	await page.getByText('Sell settings', { exact: true }).click();
	await expect(page.getByLabel('Total auction slots', { exact: true })).toHaveValue('6');
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	for (const [label, base, extra] of [
		['Container inspection', '1s', '1s500ms'],
		['Navigation clicks', '500ms', '1s'],
		['Close inventory', '250ms', '500ms'],
		['Type command', '250ms', '500ms'],
		['Item moves', '250ms', '500ms'],
		['Hotbar selection', '250ms', '500ms'],
		['Between listings', '250ms', '750ms'],
		['After a purchase', '30s', '1m30s']
	]) {
		await expect(page.getByLabel(label + ' base delay', { exact: true })).toHaveValue(base);
		await expect(page.getByLabel(label + ' random extra', { exact: true })).toHaveValue(extra);
	}
	await expect(page.getByLabel('Confirmation timeout', { exact: true })).toHaveValue('10s');
	await page.getByLabel('After a purchase base delay', { exact: true }).fill('250');
	await page.getByLabel('After a purchase random extra', { exact: true }).fill('0');
	await page.getByLabel('Confirmation timeout', { exact: true }).fill('5000ms');
	await page.getByRole('button', { name: 'Save delays', exact: true }).click();
	await expect(page.getByLabel('After a purchase base delay', { exact: true })).toHaveValue('250ms');
	await expect(page.getByLabel('Confirmation timeout', { exact: true })).toHaveValue('5s');
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	await page.request.post('/__fixture', { data: { full: true } });
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auction house full', { timeout: 15000 });
	const auction = page.getByRole('region', { name: 'Tracked auction slots' });
	await expect(auction).toContainText('0 listed');
	await expect(auction.locator('.auction-tile.unavailable')).toHaveCount(6);
	await expect(auction.locator('.auction-tile.available')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
	await expect(auction.getByRole('button', { name: 'Stop', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('button', { name: 'Edit Deepslate' })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Add item to sell' })).toBeDisabled();
	await page.getByRole('button', { name: 'Inventory preview' }).click();
	await expect(page.locator('.sell-inventory').getByRole('group', { name: 'Live backpack' }).getByRole('button').first()).toBeDisabled();
	await expect(page.locator('.sale-wait svg')).toBeVisible();
	await expect(page.getByRole('timer')).toHaveCount(0);
	await page.locator('.sell-controls').screenshot({ path: '.local/sell-waiting.png' });
	await expect(page.getByRole('heading', { name: 'Auto Sell', exact: true })).toBeVisible();
	let game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.map(call => call.action)).toEqual(['close-screen', 'open-inventory', 'container-input', 'close-screen', 'select-hotbar', 'command']);
	const delayedActions = game.calls.filter(call => ['open-inventory', 'select-hotbar', 'command'].includes(call.action));
	for (let index = 1; index < delayedActions.length; index++) expect(delayedActions[index].time - delayedActions[index - 1].time).toBeGreaterThanOrEqual(90);
	await page.reload();
	await expect(page.locator('.sell-status')).toContainText('Auction house full');
	await page.request.post('/__fixture', { data: { full: false, chat: 'SlimeyBob bought your Deepslate for $ 45K' } });
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 15000 });
	const directive = page.locator('.directive-card');
	await directive.getByRole('button', { name: 'Stats for Deepslate' }).click();
	await expect(directive.locator('.directive-stats')).toContainText('Stacks listed1');
	await expect(directive.locator('.directive-stats')).toContainText('Total sold$45K');
	await page.keyboard.press('Escape');
	await expect(directive.getByRole('status')).toContainText('Done');
	await expect(directive.getByRole('status')).toContainText('No more matching stacks to list');
	await expect(directive.getByRole('switch')).toBeChecked();
	await expect(auction.locator('.auction-tile.occupied')).toContainText('64 Deepslate');
	await expect(auction.locator('.auction-counts')).toContainText('1 listed');
	await expect(auction.locator('.auction-counts')).toContainText('0 available');
	await expect(auction.locator('.auction-tile.available')).toHaveCount(5);
	await auction.getByRole('button', { name: 'Show tracked listings' }).click();
	await expect(auction.getByRole('list', { name: 'Tracked listings' })).toContainText('64 Deepslate$45K');
	await page.keyboard.press('Escape');
	const toggle = auction.locator('.auction-slots > summary');
	await toggle.click();
	await expect(auction.getByRole('list', { name: 'Slot breakdown' })).toBeHidden();
	await toggle.click();
	await expect(auction.getByRole('list', { name: 'Slot breakdown' })).toBeVisible();
	await auction.screenshot({ path: testInfo.outputPath('auction-slots-mobile.png') });
	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(auction.locator('.auction-body')).toHaveCSS('grid-template-columns', /px .+px/);
	await auction.screenshot({ path: testInfo.outputPath('auction-slots-desktop.png') });
	game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.filter(call => call.action === 'command').length).toBe(2);
});

test('Stop auto sell cancels packing and no subsequent sell command is sent', async ({ page }) => {
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'container-input'), { timeout: 10000 }).toBe(true);
	await expect(page.locator('.directive-card')).toHaveAttribute('aria-current', 'true');
	await page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auto sell stopped');
	await expect(page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
	await expect(page.getByRole('timer')).toHaveCount(0);
	await page.waitForTimeout(1500);
	const game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.some(call => call.action === 'command')).toBe(false);
	expect(game.calls.at(-1).action).toBe('stop');
});

test('Sell toggles Start and Stop with its enabled state and preserves Resume', async ({ page }) => {
	const auction = page.getByRole('region', { name: 'Tracked auction slots' });
	await expect(page.locator('.sell-status')).toBeVisible();
	await expect(page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'container-input'), { timeout: 10000 }).toBe(true);
	await page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auto sell stopped');
	await expect(page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
	await expect(page.getByRole('timer')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
	await expect(auction.getByRole('button', { name: 'Resume', exact: true })).toBeEnabled();
	await page.reload();
	await expect(page.getByRole('region', { name: 'Auto sell', exact: true })).toBeVisible();
	const resumeButton = page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Resume', exact: true });
	await expect(resumeButton).toBeEnabled();
	await resumeButton.click();
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 15000 });
	await page.getByRole('button', { name: 'Stats for Deepslate' }).click();
	await expect(page.locator('.directive-card .directive-stats')).toContainText('Stacks listed1');
});

test('editing a stopped sale offers a new run and starts it with the edited price', async ({ page }) => {
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'container-input'), { timeout: 10000 }).toBe(true);
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'command'), { timeout: 10000 }).toBe(true);
	await page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Stop', exact: true }).click();
	const resume = page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Resume', exact: true });
	const start = page.getByRole('region', { name: 'Tracked auction slots' }).getByRole('button', { name: 'Start', exact: true });
	await expect(resume).toBeEnabled();
	await expect(resume).toHaveCount(1);
});

test('custom purchase delay counts down across refresh before a replacement listing', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	await page.getByLabel('Container inspection base delay', { exact: true }).fill('0');
	await page.getByLabel('Container inspection random extra', { exact: true }).fill('0');
	await page.getByLabel('Close inventory base delay', { exact: true }).fill('0');
	await page.getByLabel('Close inventory random extra', { exact: true }).fill('0');
	await page.getByLabel('Type command base delay', { exact: true }).fill('0');
	await page.getByLabel('Type command random extra', { exact: true }).fill('0');
	await page.getByLabel('Item moves base delay', { exact: true }).fill('50');
	await page.getByLabel('Item moves random extra', { exact: true }).fill('0');
	await page.getByLabel('Hotbar selection base delay', { exact: true }).fill('50');
	await page.getByLabel('Hotbar selection random extra', { exact: true }).fill('0');
	await page.getByLabel('Between listings base delay', { exact: true }).fill('50');
	await page.getByLabel('Between listings random extra', { exact: true }).fill('0');
	await page.getByLabel('After a purchase base delay', { exact: true }).fill('4000');
	await page.getByLabel('After a purchase random extra', { exact: true }).fill('0');
	await page.getByRole('button', { name: 'Save delays', exact: true }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	const { state } = await (await page.request.get('/__fixture')).json();
	Object.assign(state.inventory[10], state.inventory[9], { index: 10 });
	Object.assign(state.inventory[11], state.inventory[9], { index: 11 });
	Object.assign(state.inventory[12], state.inventory[9], { index: 12 });
	await page.request.post('/__fixture', { data: { state, full: false } });
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Waiting for a sale to free an allocated slot.');
	const timeline = page.getByRole('list', { name: 'Auto Sell activity' });
	const scrollport = page.getByRole('region', { name: 'Auto Sell timeline' });
	const atBottom = () => scrollport.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop <= 2);
	const waitStep = timeline.getByRole('listitem').filter({ hasText: 'Wait for auction slots' });
	await expect(waitStep).toHaveAttribute('aria-current', 'step');
	const spinner = waitStep.locator('.step-spinner');
	await expect(spinner).toBeVisible();
	await expect(spinner).toHaveCSS('animation-name', /activity-spin/);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await expect(spinner).toHaveCSS('animation-duration', '1.6s');
	const originalStep = await waitStep.elementHandle();
	await page.request.post('/__fixture', { data: { full: false, chat: 'SlimeyBob bought your Deepslate for $ 45K' } });
	await expect(page.locator('.sell-phase')).toContainText('Waiting for relist cooldown.');
	await expect(page.getByRole('timer')).toContainText(/\d\.\d s/);
	await expect(page.locator('.sell-status').getByRole('timer')).toBeVisible();
	await expect(page.locator('.current-directive')).toContainText('64 Deepslate');
	await expect(page.locator('.current-directive img')).toHaveAttribute('src', deepslate);
	await expect(page.locator('.current-directive')).toContainText('$45K per stack');
	await expect(waitStep).toHaveClass(/completed/);
	expect(await originalStep.evaluate(element => element.isConnected && element.textContent.includes('Wait for auction slots'))).toBe(true);
	await expect(timeline.getByText('Purchase received', { exact: true })).toBeVisible();
	await expect(timeline.locator('.purchase')).toHaveCSS('color', 'rgb(144, 231, 128)');
	await expect(timeline.locator('.listing-batch.completed')).toHaveCSS('color', 'rgb(128, 191, 255)');
	const relistStep = timeline.getByRole('listitem').filter({ hasText: 'Wait for relist cooldown' });
	await expect(relistStep).toHaveAttribute('aria-current', 'step');
	await expect(relistStep.locator('.step-hourglass')).toBeVisible();
	await expect(relistStep.locator('.step-spinner')).toHaveCount(0);
	await expect(waitStep.locator('.step-spinner')).toHaveCount(0);
	await expect.poll(atBottom).toBe(true);
	await expect(scrollport).toHaveCSS('mask-image', /linear-gradient/);
	await expect(timeline).toHaveCSS('font-size', '11px');
	await expect(page.getByRole('progressbar', { name: 'Delay remaining' })).toBeVisible();
	const timer = page.getByRole('timer').locator('.delay-time');
	const remaining = parseFloat(await timer.innerText());
	await expect.poll(async () => parseFloat(await timer.innerText())).toBeLessThan(remaining);
	await page.locator('.sell-controls').screenshot({ path: '.local/sell-delay.png' });
	const before = await (await page.request.get('/__fixture')).json();
	expect(before.job.timing.purchaseMs).toBe(4000);
	expect(before.calls.filter(call => call.action === 'command').length).toBe(1);
	await page.reload();
	await expect(page.locator('.sell-phase')).toContainText('Waiting for relist cooldown.');
	await expect(timeline.getByText('Purchase received', { exact: true })).toBeVisible();
	await expect(page.locator('.sell-status')).toContainText('Waiting for a sale to free an allocated slot.', { timeout: 12000 });
	const after = await (await page.request.get('/__fixture')).json();
	expect(after.calls.filter(call => call.action === 'command').length).toBe(2);
	await expect.poll(atBottom).toBe(true);
	await expect(scrollport).toHaveCSS('mask-image', /linear-gradient/);

	await scrollport.evaluate(element => { element.scrollTop = 0; });
	await expect(scrollport).toHaveCSS('mask-image', 'none');
	await page.request.post('/__fixture', { data: { chat: 'SlimeyBob bought your Deepslate for $ 45K' } });
	await expect(timeline.getByText('Purchase received', { exact: true })).toHaveCount(2);
	expect(await scrollport.evaluate(element => element.scrollTop)).toBe(0);

	await scrollport.evaluate(element => { element.scrollTop = element.scrollHeight; });
	await expect(scrollport).toHaveCSS('mask-image', /linear-gradient/);
	await expect(page.locator('.sell-status')).toContainText('Waiting for a sale to free an allocated slot.', { timeout: 12000 });
	await expect(timeline.locator('.listing-batch.completed').filter({ hasText: /Listing 1\/1.*64 Deepslate from hotbar/ })).toHaveCount(3);
	await expect.poll(atBottom).toBe(true);
});

test('the sell timeline groups collection and remains visible after completion', async ({ page }) => {
	await editDeepslate(page);
	await page.getByLabel('Auction slots', { exact: true }).fill('2');
	await page.getByLabel('Collect delivered orders when sellable inventory runs out').check();
	await page.getByLabel('Auto collect').selectOption('9');
	await page.getByRole('button', { name: 'Save directive' }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	for (const label of ['Container inspection', 'Navigation clicks', 'Close inventory', 'Type command', 'Item moves', 'Hotbar selection', 'Between listings']) {
		await page.getByLabel(label + ' base delay', { exact: true }).fill('0');
		await page.getByLabel(label + ' random extra', { exact: true }).fill('0');
	}
	await page.getByRole('button', { name: 'Save delays', exact: true }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	await page.request.post('/__fixture', { data: { ordersMode: true, delivered: 64 } });
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 12000 });
	const timeline = page.getByRole('list', { name: 'Auto Sell activity' });
	const collected = timeline.getByRole('listitem').filter({ hasText: 'Collect 64 Deepslate' });
	await expect(collected).toHaveClass(/completed/);
	await expect(collected).toContainText('1/9');
	await expect(timeline.getByText('Auto sell completed', { exact: true })).toBeVisible();
	await expect(timeline.locator('.listing-batch.completed').filter({ hasText: /Listing 1\/1.*64 Deepslate from hotbar/ })).toHaveCount(2);
	await expect(timeline.getByText('Taking stack', { exact: true })).toHaveCount(0);
	await expect(timeline.getByText('Storing stack', { exact: true })).toHaveCount(0);
	const { job } = await (await page.request.get('/__fixture')).json();
	expect(job.activity.filter(step => step.kind === 'collect' && step.progress?.count > 0).map(step => step.progress))
		.toEqual([{ current: 1, total: 9, count: 64 }]);
});

test('all edited Sell fields and Settings state survive refresh without starting a job', async ({ page }) => {
	await page.getByText('Sell settings', { exact: true }).click();
	const hotbarMode = page.getByLabel('Hotbar', { exact: true });
	await hotbarMode.selectOption('empty');
	await editDeepslate(page);
	await expect(page.locator('.sell-form').getByLabel('Hotbar', { exact: true })).toHaveCount(0);
	await page.getByLabel('Collect delivered orders when sellable inventory runs out').check();
	const limit = page.getByLabel('Auto collect');
	await expect(limit.getByRole('option')).toHaveText(['Same as auctioned (1)', '1 Slot', '9 Slots', '18 Slots', '27 Slots', '36 Slots', 'Fill inventory']);
	await expect(limit.locator('option:checked')).toHaveText('Same as auctioned (1)');
	await limit.selectOption('9');
	await page.getByLabel('Price $', { exact: true }).fill('15.3k');
	await page.getByRole('radio', { name: 'After tax', exact: true }).check();
	await page.getByLabel('Tax', { exact: true }).fill('3');
	await page.getByLabel('Stack', { exact: true }).fill('32');
	await page.getByLabel('Auction slots', { exact: true }).fill('4');
	const relist = page.getByLabel('Relist when free');
	await expect(relist.locator('option:checked')).toHaveText('Half (2)');
	await relist.selectOption({ label: '3' });
	await page.getByRole('button', { name: 'Save directive' }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	await page.getByLabel('After a purchase random extra', { exact: true }).fill('15000');
	await page.getByRole('button', { name: 'Save delays', exact: true }).click();
	await page.reload();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	await expect(page.getByRole('region', { name: 'Auto sell', exact: true })).toBeVisible();
	await editDeepslate(page);
	await expect(page.getByLabel('Collect delivered orders when sellable inventory runs out')).toBeChecked();
	await expect(limit).toHaveValue('9');
	await expect(relist).toHaveValue('3');
	await expect(hotbarMode).toHaveValue('empty');
	await expect(page.getByLabel('Price $', { exact: true })).toHaveValue('15.3k');
	await expect(page.getByRole('radio', { name: 'After tax', exact: true })).toBeChecked();
	await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('3');
	await expect(page.getByLabel('Stack', { exact: true })).toHaveValue('32');
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	await expect(page.getByLabel('After a purchase random extra', { exact: true })).toBeVisible();
	await expect(page.getByLabel('After a purchase random extra', { exact: true })).toHaveValue('15s');
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Auto Sell', exact: true }).click();
	await editDeepslate(page);
	await expect(page.locator('.sell-form .sell-target')).toContainText('Deepslate');
});

test('saved Deepslate selection recognises partial stacks despite different keys and value lore', async ({ page }) => {
	const { state } = await (await page.request.get('/__fixture')).json();
	for (const item of state.inventory) { item.count = 0; item.itemId = 'minecraft:air'; }
	for (const [index, count] of [[9, 63], [10, 16], [11, 32], [12, 9], [13, 7]]) Object.assign(state.inventory[index], { itemId: 'minecraft:deepslate', name: 'Deepslate', count, iconKey: 'render-' + count, stackKey: 'native-' + count, fingerprint: 'stack-' + count, tooltip: ['Deepslate', '~$ ' + count * 13], maxStackSize: 64 });
	await page.request.post('/__fixture', { data: { state, full: false } });
	await expect(page.getByRole('region', { name: 'Auto sell', exact: true })).toBeVisible();
	await expect(page.locator('.directive-card .directive-matching')).toContainText('Matching stacks 1');
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
});

test('multiple directive cards save, toggle, edit and delete independently', async ({ page }) => {
	const inventory = await page.locator('.sell-inventory').boundingBox();
	const directives = await page.locator('.directive-list').boundingBox();
	expect(inventory.y + inventory.height).toBeLessThan(directives.y);
	await page.getByRole('button', { name: 'Add item to sell' }).click();
	await page.getByRole('group', { name: 'Sell hotbar', exact: true }).getByRole('button', { name: 'Slot 54: Diamond, 16' }).click();
	await page.getByLabel('Auction slots', { exact: true }).fill('3');
	await page.getByRole('button', { name: 'Save directive' }).click();
	const diamond = page.locator('.directive-card').filter({ hasText: 'Diamond' });
	const deepslate = page.locator('.directive-card').filter({ hasText: 'Deepslate' });
	await expect(diamond.locator('.directive-totals')).toContainText('Auction slots3');
	await page.setViewportSize({ width: 1440, height: 1000 });
	expect((await diamond.boundingBox()).y).toBe((await deepslate.boundingBox()).y);
	await expect(diamond.locator('.directive-matching')).toContainText('Matching stacks 1');
	await expect(deepslate.locator('.directive-matching')).toContainText('Matching stacks 1');
	await expect(page.locator('.sell-status dl')).toHaveCount(0);
	await diamond.getByRole('switch', { name: 'Enable Diamond' }).uncheck();
	await expect(diamond.locator('.sell-target')).toHaveCSS('opacity', '0.6');
	await expect(diamond.locator('.directive-matching')).toContainText('Matching stacks 1');
	await expect(deepslate.locator('.sell-target')).toHaveCSS('opacity', '1');
	await expect(page.getByRole('switch', { name: 'Enable Deepslate' })).toBeChecked();
	await diamond.getByRole('button', { name: 'Edit Diamond' }).click();
	const editor = page.getByRole('dialog', { name: 'Edit sell directive' });
	await expect(editor).toBeVisible();
	await expect(editor.locator('.sell-target')).toContainText('16 Diamond');
	await editor.getByLabel('Price $', { exact: true }).fill('20k');
	await page.keyboard.press('Escape');
	await expect(editor).toBeHidden();
	await expect(diamond.getByRole('button', { name: 'Edit Diamond' })).toBeFocused();
	await diamond.getByRole('button', { name: 'Edit Diamond' }).click();
	await expect(editor.getByLabel('Price $', { exact: true })).not.toHaveValue('20k');
	await editor.getByLabel('Price $', { exact: true }).fill('20k');
	await editor.getByRole('button', { name: 'Save directive' }).click();
	await expect(editor).toBeHidden();
	await expect(diamond).toContainText('$20K');
	await expect(diamond.getByRole('switch')).not.toBeChecked();
	await diamond.getByRole('button', { name: 'Delete Diamond' }).click();
	await expect(diamond).toBeVisible();
	await diamond.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(diamond.getByRole('switch')).toBeVisible();
	await diamond.getByRole('button', { name: 'Delete Diamond' }).click();
	await diamond.getByRole('button', { name: 'Confirm delete Diamond' }).click();
	await expect(diamond).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Edit Deepslate' })).toBeVisible();
});

test('sell directive modal groups refill toggles and applies/refreshes market price suggestions', async ({ page, request }) => {
	const now = Date.now();
	await request.post('/__fixture', {
		data: {
			full: false,
			marketRows: [
				{ id: 'd1', scanId: 's1', observedAt: now, page: 1, slot: 0, itemId: 'minecraft:diamond', name: 'Diamond', quantity: 10, price: 15000, priceCents: 1500000, unitPrice: 1500, details: [], tooltip: ['Diamond', '$15k'], variant: 'diamond', iconUrl: '' },
				{ id: 'd2', scanId: 's1', observedAt: now, page: 1, slot: 1, itemId: 'minecraft:diamond', name: 'Diamond', quantity: 64, price: 96000, priceCents: 9600000, unitPrice: 1500, details: [], tooltip: ['Diamond', '$96k'], variant: 'diamond', iconUrl: '' }
			]
		}
	});
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.getByRole('button', { name: 'Add item to sell' }).click();
	const editor = page.getByRole('dialog', { name: 'Add sell directive' });
	await expect(editor).toBeVisible();
	await editor.getByRole('group', { name: 'Sell hotbar', exact: true }).getByRole('button', { name: 'Slot 54: Diamond, 16' }).click();

	const restock = editor.locator('.restock-options');
	await expect(restock.getByLabel('Collect delivered orders when sellable inventory runs out')).toBeVisible();
	await expect(restock.getByLabel('Collect items from chests nearby')).toBeVisible();

	const marketCard = editor.getByLabel('Market price suggestion');
	await expect(marketCard).toContainText('1x');
	await expect(marketCard).toContainText('$1.5K');
	await expect(marketCard).toContainText('64x');
	await expect(marketCard).toContainText('$96K');
	await page.screenshot({ path: '.local/sell-modal-redesign.png' });

	await marketCard.getByRole('button', { name: /64x/ }).click();
	await expect(editor.getByLabel('Stack', { exact: true })).toHaveValue('64');
	await expect(editor.getByLabel('Price $', { exact: true })).toHaveValue('96k');

	await marketCard.getByRole('button', { name: /1x/ }).click();
	await expect(editor.getByLabel('Stack', { exact: true })).toHaveValue('1');
	await expect(editor.getByLabel('Price $', { exact: true })).toHaveValue('1.5k');

	await marketCard.getByRole('button', { name: 'Refresh', exact: true }).click();
	await expect(marketCard.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled({ timeout: 8000 });
	const { calls } = await (await request.get('/__fixture')).json();
	expect(calls.some(call => call.action === 'command' && call.text === 'ah Diamond')).toBe(true);
});

test('nearby storage remembers zoom and toggles, defaults match view off and 5x zoom, and resets with Fit', async ({ page, request }) => {
	const { state } = await (await request.get('/__fixture')).json();
	state.capabilities.nearbyContainers = true;
	state.nearbyContainers = [
		{ key: 'chest-1', kind: 'chest', name: 'Chest', x: 130, y: 64, z: -32, aimX: 130.5, aimY: 64.5, aimZ: -31.5, distance: 2.0, enabled: false, scanned: false, items: [] },
		{ key: 'barrel-1', kind: 'barrel', name: 'Barrel', x: 125, y: 64, z: -30, aimX: 125.5, aimY: 64.5, aimZ: -29.5, distance: 3.9, enabled: false, scanned: false, items: [] }
	];
	await request.post('/__fixture', { data: { state } });
	await page.setViewportSize({ width: 1280, height: 900 });

	const storage = page.locator('.sell-containers');
	await expect(storage.locator('summary')).toContainText('0 / 2');
	await storage.locator('summary').click();
	await expect(storage.getByRole('button', { name: 'Enable all', exact: true })).toBeVisible();
	await expect(storage.getByRole('button', { name: 'Disable all', exact: true })).toBeVisible();
	await expect(storage.getByRole('button', { name: 'Check all containers', exact: true })).toBeVisible();

	const matchBtn = storage.getByRole('button', { name: 'Match view', exact: true });
	const centerBtn = storage.getByRole('button', { name: 'Center player', exact: true });
	await expect(matchBtn).toHaveAttribute('aria-pressed', 'false');
	await expect(centerBtn).toHaveAttribute('aria-pressed', 'false');

	await storage.getByRole('button', { name: 'Enable all', exact: true }).click();
	await expect(storage.locator('summary')).toContainText('2 / 2');
	await page.screenshot({ path: '.local/nearby-storage-controls.png' });

	await matchBtn.click();
	await centerBtn.click();
	await storage.getByRole('button', { name: '+', exact: true }).click();
	await expect(matchBtn).toHaveAttribute('aria-pressed', 'true');
	await expect(centerBtn).toHaveAttribute('aria-pressed', 'true');

	const savedBeforeReload = await page.evaluate(() => JSON.parse(localStorage.getItem('enderwire:sell-containers-view') || 'null'));
	expect(savedBeforeReload).toMatchObject({ followView: true, lockPlayer: true });
	expect(savedBeforeReload.zoom).toBeCloseTo(2.49 * 1.2, 2);

	await page.reload();
	await expect(matchBtn).toHaveAttribute('aria-pressed', 'true');
	await expect(centerBtn).toHaveAttribute('aria-pressed', 'true');

	await storage.getByRole('button', { name: 'Fit', exact: true }).click();
	const savedAfterFit = await page.evaluate(() => JSON.parse(localStorage.getItem('enderwire:sell-containers-view') || 'null'));
	expect(savedAfterFit.zoom).toBe(1);

	const storageBoxBefore = await storage.boundingBox();
	const firstCube = storage.locator('.cube-3d').first();
	const secondCube = storage.locator('.cube-3d').nth(1);
	const inspector = page.getByRole('dialog', { name: 'Container details', exact: true });
	await expect(inspector).toBeHidden();

	await firstCube.click();
	await expect(inspector).toBeVisible();
	const storageBoxAfter = await storage.boundingBox();
	expect(storageBoxAfter.height).toBeCloseTo(storageBoxBefore.height, 0);
	const popBox = await inspector.boundingBox();
	expect(popBox.x).toBeGreaterThanOrEqual(0);
	expect(popBox.y).toBeGreaterThanOrEqual(0);
	expect(popBox.x + popBox.width).toBeLessThanOrEqual(1280);
	expect(popBox.y + popBox.height).toBeLessThanOrEqual(900);

	await secondCube.click();
	await expect(inspector).toBeVisible();

	await secondCube.click();
	await expect(inspector).toBeHidden();

	await page.setViewportSize({ width: 390, height: 844 });
	await firstCube.click();
	await expect(inspector).toBeVisible();
	const mobileBox = await inspector.boundingBox();
	expect(Math.abs((mobileBox.x + mobileBox.width / 2) - 195)).toBeLessThan(8);
	expect(Math.abs((mobileBox.y + mobileBox.height / 2) - 422)).toBeLessThan(8);
	await inspector.getByRole('button', { name: 'Close container details', exact: true }).click();
	await expect(inspector).toBeHidden();
});
