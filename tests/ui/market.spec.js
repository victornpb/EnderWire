import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	const state = fixture(); state.enabled = true;
	await page.request.post('/__fixture', { data: { state, marketMode: true } });
	await page.goto('/'); await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
	await page.getByLabel('Item name or type').fill('deepslate');
	await page.getByLabel('Pages to browse').fill('2');
	await page.getByLabel('Stack size (optional)').fill('');
	await page.getByLabel('Auction sorting').selectOption('lowest-price');
	await page.getByText('Recorded observations', { exact: true }).click();
});

test('Market browses pages, filters exact items, sorts by unit price and restores recorded results on refresh', async ({ page }) => {
	await page.getByRole('button', { name: 'Search auction', exact: true }).click();
	await expect(page.locator('.market-status')).toContainText('Market search completed', { timeout: 20000 });
	await expect(page.locator('.listing')).toHaveCount(4);
	await expect(page.getByRole('columnheader', { name: 'Price / item', exact: true })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'Price / stack', exact: true })).toBeVisible();
	await expect(page.locator('.listing').first()).toContainText('x16');
	await expect(page.locator('.market-results')).not.toContainText('Cobbled Deepslate');
	await page.getByLabel('Sort results by').selectOption('total-price');
	await expect(page.locator('.listing').first()).toContainText('x1');
	await page.reload();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
	await expect(page.locator('.listing')).toHaveCount(4);
	await expect(page.getByLabel('Sort results by')).toHaveValue('total-price');
	await page.getByRole('button', { name: 'Load price history' }).click();
	await expect(page.getByRole('heading', { name: 'Stored price history' })).toBeVisible();
	await expect(page.locator('.listing')).not.toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('optional stack filter and auction sorting are applied, and full tooltips are available', async ({ page }) => {
	await page.getByLabel('Stack size (optional)').fill('64');
	await page.getByLabel('Auction sorting').selectOption('highest-price');
	await page.getByRole('button', { name: 'Search auction', exact: true }).click();
	await expect(page.locator('.market-status')).toContainText('Market search completed', { timeout: 20000 });
	await expect(page.locator('.listing')).toHaveCount(2);
	await expect(page.locator('.market-status')).toContainText('Highest Price');
	await page.locator('.listing').first().getByRole('button').click();
	await expect(page.locator('.row-detail .tooltip-lines')).toContainText('Deepslate');
});

test('Market fields and enchantment requirements survive refresh without starting a scan', async ({ page }) => {
	await page.getByLabel('Item name or type').fill('netherite pickaxe');
	await page.getByText('Enchantments and item requirements', { exact: true }).click();
	await page.getByLabel('Required tooltip lines').fill('Efficiency 5\nMending');
	await page.getByLabel('Pages to browse').fill('7');
	await page.getByLabel('Stack size (optional)').fill('1');
	await page.reload(); await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
	await expect(page.getByLabel('Required tooltip lines')).toHaveValue('Efficiency 5\nMending');
	await expect(page.getByLabel('Item name or type')).toHaveValue('netherite pickaxe');
	await expect(page.getByLabel('Pages to browse')).toHaveValue('7');
	await expect(page.getByLabel('Stack size (optional)')).toHaveValue('1');
});

test('Stop cancels Market browsing and retains the Market tab', async ({ page }) => {
	await page.getByRole('button', { name: 'Search auction', exact: true }).click();
	await page.getByRole('button', { name: 'Stop search', exact: true }).click();
	await expect(page.locator('.market-status')).toContainText('Market search stopped');
	await expect(page.getByRole('heading', { name: 'Market', exact: true })).toBeVisible();
});


test('stored library opens recorded items without issuing a game action', async ({ page }) => {
	await page.getByLabel('Find stored items').fill('cobbled');
	await page.getByRole('button', { name: 'Refresh library' }).click();
	await expect(page.locator('.catalog-table tbody tr')).toHaveCount(1);
	await page.locator('.catalog-table tbody tr').getByRole('button').click();
	await expect(page.getByRole('heading', { name: 'Stored price history' })).toBeVisible();
	await expect(page.locator('.listing').first()).toContainText('Cobbled Deepslate');
	const result = await (await page.request.get('/__fixture')).json();
	expect(result.calls).toHaveLength(0);
});

test('dense grouped rows compare earlier scans and period filters update analytics and persist', async ({ page }) => {
	const now = Date.now();
	const row = (id, scanId, at, price) => ({ id, scanId, observedAt: at, page: 1, slot: 0, itemId: 'minecraft:diamond', name: 'Diamond', quantity: 10, price, priceCents: price * 100, unitPrice: price / 10, details: [], tooltip: ['Diamond', '$ ' + price], variant: 'diamond-analytics', iconUrl: '' });
	await page.request.post('/__fixture', { data: { marketRows: [row('d1', 'diamond-old', now - 3600000, 100), row('d2', 'diamond-old', now - 3600000, 100), row('d3', 'diamond-new', now - 60000, 50), row('d4', 'diamond-new', now - 60000, 50)] } });
	await page.getByLabel('Item name or type').fill('diamond');
	await page.getByRole('button', { name: 'Load price history' }).click();
	await expect(page.locator('.listing')).toHaveCount(2);
	await expect(page.locator('.listing').first()).toContainText('50%');
	await expect(page.locator('.listing').first()).toContainText('$48');
	await expect(page.getByRole('img', { name: 'Historical median unit prices' })).toBeVisible();
	const rowHeight = await page.locator('.listing').first().evaluate(element => element.getBoundingClientRect().height);
	expect(rowHeight).toBeLessThan(60);
	await page.getByRole('combobox', { name: 'Period', exact: true }).selectOption('5m');
	await expect(page.locator('.listing')).toHaveCount(1);
	await expect(page.locator('.listing').first()).not.toContainText('50%');
	await page.reload(); await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
	await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toHaveValue('5m');
	await page.getByRole('combobox', { name: 'Period', exact: true }).selectOption('custom');
	await expect(page.getByLabel('From date and time')).toBeVisible();
	await page.getByLabel('From date and time').fill('2026-11-30T10:00');
	await page.getByLabel('To date and time').fill('2026-12-01T23:59');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test('Market uses document scrolling over both tables and keeps horizontal table scrolling on mobile', async ({ page }) => {
	const now = Date.now();
	const row = (index, name, variant) => ({ id: 'scroll-' + index, scanId: 'scroll-scan', observedAt: now, page: 1, slot: 0, itemId: 'minecraft:stone', name, quantity: 1, price: index + 10, priceCents: (index + 10) * 100, unitPrice: index + 10, details: [], tooltip: [name, '$ ' + (index + 10)], variant, iconUrl: '' });
	const records = Array.from({ length: 80 }, (_, index) => row(index, 'Scroll Stone', 'scroll-stone'));
	for (let index = 80; index < 115; index++) records.push(row(index, 'Scroll Block ' + index, 'scroll-block-' + index));
	await page.request.post('/__fixture', { data: { marketRows: records } });
	await page.getByLabel('Item name or type').fill('Scroll Stone');
	await page.getByRole('button', { name: 'Load price history' }).click();
	await expect(page.locator('.listing')).toHaveCount(50);
	await expect(page.locator('.catalog-table tbody tr')).toHaveCount(25);
	await expect(page.getByRole('button', { name: 'Next stored items', exact: true })).toBeEnabled();
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 844 });
		for (const selector of ['.library-scroll', '.market-results']) {
			const table = page.locator(selector);
			await table.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
			const box = await table.boundingBox();
			await page.mouse.move(box.x + box.width / 2, Math.max(1, box.y) + 80);
			const before = await page.evaluate(() => scrollY);
			await page.mouse.wheel(0, 240);
			await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
			expect(await table.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	}
	await page.setViewportSize({ width: 390, height: 844 });
	const horizontal = await page.locator('.market-results').evaluate(element => { element.scrollLeft = 100; return element.scrollLeft; });
	expect(horizontal).toBeGreaterThan(0);
});


test('distribution is the primary view and shows quantity-weighted prices with interactive bins', async ({ page }) => {
	await page.getByText('Recorded observations', { exact: true }).click();
	const now = Date.now();
	const row = (id, scanId, at, slot, quantity, price) => ({ id, scanId, observedAt: at, page: 1, slot, itemId: 'minecraft:granite', name: 'Granite', quantity, price, priceCents: price * 100, unitPrice: price / quantity, details: [], tooltip: ['Granite', '$ ' + price], variant: 'distribution-granite', iconUrl: '' });
	await page.request.post('/__fixture', { data: { marketRows: [row('g-old', 'g-old', now - 3600000, 0, 64, 640), row('g1', 'g-new', now - 60000, 0, 1, 20), row('g2', 'g-new', now - 60000, 1, 9, 90)] } });
	await page.getByLabel('Item name or type').fill('granite');
	await page.getByRole('button', { name: 'Load price history' }).click();
	await expect(page.locator('.distribution .summary').last()).toContainText('Observed items in this group1');
	await expect(page.locator('.distribution .summary').last()).toContainText('Avg / item (weighted)$20');
	await expect(page.getByRole('img', { name: 'Observed quantity by unit price' })).toBeVisible();
	await expect(page.locator('.offer-details')).not.toHaveAttribute('open');
	await page.getByLabel('Distribution stack quantity').selectOption('9');
	await expect(page.locator('.distribution .summary').last()).toContainText('Avg / item (weighted)$10');
	await expect(page.locator('.resale-summary')).toContainText('$86.4');
	await page.locator('.histogram rect').first().click();
	await expect(page.locator('.bin-info')).toContainText('9 observed items');
	await page.getByLabel('Distribution sample').selectOption('all');
	await page.getByLabel('Distribution stack quantity').selectOption('64');
	await expect(page.locator('.distribution .summary').last()).toContainText('Observed items in this group64');
	await expect(page.locator('.resale-summary')).toContainText('$614.4');
	await page.getByLabel('Bar height').selectOption('observations');
	await page.getByLabel('Price scale').selectOption('log');
	await expect(page.locator('.distribution')).toContainText('logarithmic scale');
	for (const width of [390, 1280]) { await page.setViewportSize({ width, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
});
