import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

const deepslate = 'data:image/png;base64,' + readFileSync(new URL('../assets/deepslate.png', import.meta.url)).toString('base64');
test.beforeEach(async ({ page }) => {
	const state = fixture(); state.enabled = true;
	Object.assign(state.inventory[9], { itemId: 'minecraft:deepslate', stackKey: 'deepslate64', maxStackSize: 64, name: 'Deepslate', count: 64, fingerprint: 'deepslate64', iconKey: 'deepslate', tooltip: ['Deepslate'] });
	state.icons.deepslate = deepslate;
	await page.request.post('/__fixture', { data: { state, full: false } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Sell', exact: true }).click();
	await page.getByRole('group', { name: 'Sell backpack', exact: true }).getByRole('button', { name: 'Slot 27: Deepslate, 64', exact: true }).click();
});

test('selectable Sell slots use the pointer cursor', async ({ page }) => {
	const item = page.getByRole('group', { name: 'Sell backpack', exact: true }).getByRole('button', { name: 'Slot 27: Deepslate, 64', exact: true });
	await expect(item).toHaveCSS('cursor', 'pointer');
});

test('Sell form calculates before/after tax prices and fits desktop and mobile', async ({ page }) => {
	await expect(page.locator('.sell-status')).toContainText('Ready');
	await expect(page.locator('.price-summary')).toContainText('$45K');
	await expect(page.locator('.price-summary')).toContainText('+$900');
	await expect(page.locator('.price-summary')).toContainText('$45.9K');
	await expect(page.getByRole('button', { name: 'Start auto sell', exact: true })).toBeEnabled();
	await page.getByRole('radio', { name: 'After tax', exact: true }).check();
	await page.getByLabel('Price $', { exact: true }).fill('45.9k');
	await expect(page.locator('.command-preview')).toContainText('/ah sell 45k');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-sell.png', fullPage: true });
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.screenshot({ path: '.local/desktop-sell.png', fullPage: true });
});

test('Sell keeps a compact inventory above the form and help in a dismissible info popover', async ({ page }) => {
	const help = page.getByRole('note', { name: 'How auto sell works', exact: true });
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 1000 });
		await expect(page.getByText('Listed prices use shorthand', { exact: false })).toHaveCount(0);
		await expect(help).toBeHidden();
		const inventory = await page.locator('.sell-inventory').boundingBox();
		const form = await page.locator('.sell-form').boundingBox();
		expect(inventory.y + inventory.height).toBeLessThan(form.y);
		expect(inventory.width).toBeLessThanOrEqual(420);
		await expect(page.getByRole('timer')).toHaveCount(0);
		await page.getByRole('button', { name: 'How auto sell works', exact: true }).click();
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

test('Node keeps selling across refresh and restores its full-house wait', async ({ page }) => {
	test.setTimeout(30000);
	await page.request.post('/__fixture', { data: { full: true } });
	await page.getByRole('button', { name: 'Start auto sell', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auction house full', { timeout: 15000 });
	await expect(page.getByRole('button', { name: 'Start auto sell', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Stop auto sell', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('Auto sell enabled', { exact: true })).toBeVisible();
	const hourglass = page.locator('.waiting .wait-icon');
	await expect(hourglass).toBeVisible();
	expect(await hourglass.locator('.sand-fall').evaluate(element => getComputedStyle(element).animationName)).toMatch(/^falling-sand/);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await expect(hourglass.locator('.sand-fall')).toHaveCSS('animation-name', 'none');
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.locator('.sell-controls').screenshot({ path: '.local/sell-waiting.png' });
	await expect(page.getByRole('heading', { name: 'Sell', exact: true })).toBeVisible();
	let game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.map(call => call.action)).toEqual(['close-screen', 'open-inventory', 'container-input', 'close-screen', 'select-hotbar', 'command']);
	for (let index = 1; index < game.calls.length; index++) {
		const minimum = ['open-inventory', 'close-screen'].includes(game.calls[index - 1].action) ? 750 : 90;
		expect(game.calls[index].time - game.calls[index - 1].time).toBeGreaterThanOrEqual(minimum);
	}
	await page.reload();
	await expect(page.locator('.sell-status')).toContainText('Auction house full');
	await page.request.post('/__fixture', { data: { full: false, chat: 'SlimeyBob bought your Deepslate for $ 45K' } });
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 15000 });
	await expect(page.locator('.sell-status')).toContainText('1 stacks listed');
	game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.filter(call => call.action === 'command').length).toBe(2);
});

test('Stop auto sell cancels packing and no subsequent sell command is sent', async ({ page }) => {
	await page.getByRole('button', { name: 'Start auto sell', exact: true }).click();
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'container-input'), { timeout: 10000 }).toBe(true);
	await page.getByRole('button', { name: 'Stop auto sell', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auto sell stopped');
	await expect(page.getByRole('button', { name: 'Stop auto sell', exact: true })).toHaveCount(0);
	await expect(page.getByText('Auto sell disabled', { exact: true })).toBeVisible();
	await expect(page.locator('.wait-icon')).toHaveCount(0);
	await page.waitForTimeout(1500);
	const game = await (await page.request.get('/__fixture')).json();
	expect(game.calls.some(call => call.action === 'command')).toBe(false);
	expect(game.calls.at(-1).action).toBe('stop');
});

test('Sell toggles Start and Stop with its enabled state and preserves Resume', async ({ page }) => {
	await expect(page.locator('.sell-status')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Stop auto sell', exact: true })).toHaveCount(0);
	await expect(page.getByText('Auto sell disabled', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Start auto sell', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await page.getByRole('button', { name: 'Start auto sell', exact: true }).click();
	await expect.poll(async () => (await (await page.request.get('/__fixture')).json()).calls.some(call => call.action === 'container-input'), { timeout: 10000 }).toBe(true);
	await page.getByRole('button', { name: 'Stop auto sell', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auto sell stopped');
	await expect(page.getByRole('button', { name: 'Stop auto sell', exact: true })).toHaveCount(0);
	await expect(page.getByText('Auto sell disabled', { exact: true })).toBeVisible();
	await expect(page.locator('.wait-icon')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Resume auto sell', exact: true })).toBeEnabled();
	await page.reload();
	await page.getByRole('button', { name: 'Sell', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Resume auto sell', exact: true })).toBeEnabled();
	await page.getByRole('button', { name: 'Resume auto sell', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 15000 });
	await expect(page.locator('.sell-status')).toContainText('1 stacks listed');
});

test('custom purchase delay counts down across refresh before a replacement listing', async ({ page }) => {
	await expect(page.getByLabel('Open / close inventory base delay', { exact: true })).toBeHidden();
	await page.getByText('Sell settings', { exact: true }).click();
	await page.getByLabel('Item moves / hotbar selection base delay', { exact: true }).fill('50');
	await page.getByLabel('Item moves / hotbar selection random extra', { exact: true }).fill('0');
	await page.getByLabel('Between listings base delay', { exact: true }).fill('50');
	await page.getByLabel('Between listings random extra', { exact: true }).fill('0');
	await page.getByLabel('After a purchase base delay', { exact: true }).fill('4000');
	await page.getByLabel('After a purchase random extra', { exact: true }).fill('0');
	await page.request.post('/__fixture', { data: { full: true } });
	await page.getByRole('button', { name: 'Start auto sell', exact: true }).click();
	await expect(page.locator('.sell-status')).toContainText('Auction house full');
	await page.request.post('/__fixture', { data: { full: false, chat: 'SlimeyBob bought your Deepslate for $ 45K' } });
	await expect(page.getByRole('timer')).toContainText('Purchase received');
	await expect(page.getByRole('timer')).toContainText(/\d\.\d s/);
	await expect(page.locator('.sell-status').getByRole('timer')).toBeVisible();
	const dial = page.getByRole('progressbar', { name: 'Delay remaining', exact: true });
	const dialBox = await dial.boundingBox();
	expect(dialBox.width).toBeLessThanOrEqual(32);
	expect(dialBox.height).toBe(dialBox.width);
	const remaining = Number(await dial.getAttribute('aria-valuenow'));
	await expect.poll(async () => Number(await dial.getAttribute('aria-valuenow'))).toBeLessThan(remaining);
	await page.locator('.sell-controls').screenshot({ path: '.local/sell-delay.png' });
	const before = await (await page.request.get('/__fixture')).json();
	expect(before.job.timing.purchaseMs).toBe(4000);
	expect(before.calls.filter(call => call.action === 'command').length).toBe(1);
	await page.reload();
	await expect(page.getByRole('timer')).toContainText('Purchase received');
	await expect(page.locator('.sell-status')).toContainText('Completed', { timeout: 12000 });
	const after = await (await page.request.get('/__fixture')).json();
	expect(after.calls.filter(call => call.action === 'command').length).toBe(2);
});

test('all edited Sell fields and Settings state survive refresh without starting a job', async ({ page }) => {
	await page.getByLabel('Collect delivered orders when sellable inventory runs out').check();
	await page.getByLabel('Price $', { exact: true }).fill('15.3k');
	await page.getByRole('radio', { name: 'After tax', exact: true }).check();
	await page.getByLabel('Tax', { exact: true }).fill('3');
	await page.getByLabel('Items per listing', { exact: true }).fill('32');
	await page.getByText('Sell settings', { exact: true }).click();
	await page.getByLabel('After a purchase random extra', { exact: true }).fill('15000');
	await page.reload();
	await page.getByRole('button', { name: 'Sell', exact: true }).click();
	await expect(page.getByLabel('Collect delivered orders when sellable inventory runs out')).toBeChecked();
	await expect(page.getByLabel('Price $', { exact: true })).toHaveValue('15.3k');
	await expect(page.getByRole('radio', { name: 'After tax', exact: true })).toBeChecked();
	await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('3');
	await expect(page.getByLabel('Items per listing', { exact: true })).toHaveValue('32');
	await expect(page.getByLabel('After a purchase random extra', { exact: true })).toBeVisible();
	await expect(page.getByLabel('After a purchase random extra', { exact: true })).toHaveValue('15000');
	await expect(page.locator('.sell-target')).toContainText('Deepslate');
});

test('saved Deepslate selection recognises partial stacks despite different keys and value lore', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	for (const item of state.inventory) { item.count = 0; item.itemId = 'minecraft:air'; }
	for (const [index, count] of [[9, 63], [10, 16], [11, 32], [12, 9], [13, 7]]) Object.assign(state.inventory[index], { itemId: 'minecraft:deepslate', name: 'Deepslate', count, iconKey: 'render-' + count, stackKey: 'native-' + count, fingerprint: 'stack-' + count, tooltip: ['Deepslate', '~$ ' + count * 13], maxStackSize: 64 });
	await page.request.post('/__fixture', { data: { state, full: false } });
	await page.reload();
	await page.getByRole('button', { name: 'Sell', exact: true }).click();
	await expect(page.locator('.sell-target')).toContainText('1 matching stacks in inventory');
	await expect(page.getByRole('button', { name: 'Start auto sell', exact: true })).toBeEnabled();
});
