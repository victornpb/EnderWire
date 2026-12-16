import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture(); state.enabled = true;
	for (const item of state.inventory) Object.assign(item, { count: 0, name: '', itemId: 'minecraft:air', tooltip: [], fingerprint: 'empty' });
	Object.assign(state.screen, { interactive: false, inventory: true, gameplay: true, carried: { count: 0 } });
	await page.request.post('/__fixture', { data: { state, ordersMode: true, delivered: 128 } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /Automation/ }).click();
	for (const label of ['Container inspection', 'Navigation clicks', 'Close inventory', 'Type command', 'Item moves', 'Hotbar selection', 'Between listings']) {
		await page.getByLabel(label + ' base delay', { exact: true }).fill('0');
		await page.getByLabel(label + ' random extra', { exact: true }).fill('0');
	}
	await page.getByRole('button', { name: 'Save delays', exact: true }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Orders', exact: true }).click();
});

test('Orders navigates native menus, collects delivered items and remains in its tab', async ({ page }) => {
	await page.getByRole('button', { name: 'Open orders', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Your Orders', exact: true })).toBeEnabled();
	await page.getByRole('button', { name: 'Your Orders', exact: true }).click();
	await expect(page.getByRole('button', { name: 'New order', exact: true })).toBeEnabled();
	await page.getByRole('group', { name: 'Order menu', exact: true }).getByRole('button', { name: 'Slot 2: Deepslate, 1', exact: true }).click();
	await page.getByRole('button', { name: 'Collect delivered items', exact: true }).click();
	await expect(page.locator('.order-status')).toContainText('Collection finished', { timeout: 20000 });
	await expect(page.locator('.order-status')).toContainText('128 items collected');
	await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
	const result = await (await page.request.get('/__fixture')).json();
	expect(result.state.inventory.filter(item => item.itemId === 'minecraft:deepslate').reduce((sum, item) => sum + item.count, 0)).toBe(128);
	expect(result.calls.some(call => call.title === 'Orders -> Collect Items' && call.clicks?.some(click => click.slot >= 45 && click.slot < 54))).toBe(false);
});

test('a zero-delivery order cannot be collected and the New order entry opens the native menu', async ({ page }) => {
	await page.getByRole('button', { name: 'Open orders', exact: true }).click();
	await page.getByRole('button', { name: 'Your Orders', exact: true }).click();
	await page.getByRole('group', { name: 'Order menu', exact: true }).getByRole('button', { name: 'Slot 0: Deepslate, 1', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Collect delivered items', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'New order', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Orders -> New Order', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
