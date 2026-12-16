import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

function marketRow(id, scanId, observedAt, slot, name, quantity, price, variant) {
	return {
		id, scanId, observedAt, page: 1, slot, itemId: 'minecraft:' + name.toLowerCase().replaceAll(' ', '_'),
		name, quantity, price, priceCents: price * 100, unitPrice: price / quantity,
		details: [], tooltip: [name, '$ ' + price], variant, iconUrl: ''
	};
}

async function openMarketItem(page, query, name) {
	await page.getByLabel('Search recorded items', { exact: true }).fill(query);
	const row = page.locator('.catalog-table tbody tr').filter({ hasText: name });
	await expect(row).toHaveCount(1);
	await row.getByRole('button').click();
	await expect(page.locator('.results-title-line h2')).toHaveText(name);
}

test.beforeEach(async ({ page, request }) => {
	const state = fixture();
	state.enabled = true;
	state.screen.interactive = false;
	state.screen.gameplay = true;
	await request.post('/__fixture', { data: { state, full: false } });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
});

test('recorded library opens item history without issuing a game action', async ({ page, request }) => {
	const row = marketRow('cobbled-1', 'cobbled-scan', Date.now(), 0, 'Cobbled Deepslate', 32, 640, 'cobbled-deepslate');
	await request.post('/__fixture', { data: { marketRows: [row] } });
	await page.getByRole('button', { name: 'Refresh recorded items', exact: true }).click();
	await openMarketItem(page, 'cobbled', 'Cobbled Deepslate');
	await expect(page.getByRole('region', { name: 'Price heatmap over time' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Price by stack quantity' })).toBeVisible();
	const result = await (await page.request.get('/__fixture')).json();
	expect(result.calls).toHaveLength(0);
});

test('period filters update item history and persist after refresh', async ({ page, request }) => {
	const now = Date.now();
	const rows = [
		marketRow('diamond-old-1', 'diamond-old', now - 3_600_000, 0, 'Diamond', 10, 100, 'diamond'),
		marketRow('diamond-old-2', 'diamond-old', now - 3_600_000, 1, 'Diamond', 10, 100, 'diamond'),
		marketRow('diamond-new-1', 'diamond-new', now - 60_000, 0, 'Diamond', 10, 50, 'diamond'),
		marketRow('diamond-new-2', 'diamond-new', now - 60_000, 1, 'Diamond', 10, 50, 'diamond')
	];
	await request.post('/__fixture', { data: { marketRows: rows } });
	await page.getByRole('button', { name: 'Refresh recorded items', exact: true }).click();
	await openMarketItem(page, 'diamond', 'Diamond');
	await expect(page.locator('.heatmap-card .hm-meta')).toContainText('4 listings');
	await page.getByLabel('Period', { exact: true }).selectOption('5m');
	await expect(page.locator('.heatmap-card .hm-meta')).toContainText('2 listings');
	await page.reload();
	await expect(page.getByRole('navigation', { name: 'Remote views' })).toBeVisible();
	await page.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await page.getByRole('button', { name: 'Market', exact: true }).click();
	await expect(page.getByLabel('Period', { exact: true })).toHaveValue('5m');
});

test('catalog pagination and historical charts fit narrow screens', async ({ page, request }) => {
	const now = Date.now();
	const rows = Array.from({ length: 80 }, (_, index) => marketRow(
		'scroll-stone-' + index, 'scroll-stone-scan', now, index, 'Scroll Stone', 1, index + 10, 'scroll-stone'
	));
	for (let index = 0; index < 60; index++) rows.push(marketRow(
		'scroll-item-' + index, 'scroll-scan-' + index, now, 0, 'Scroll Block ' + index, 1, index + 20, 'scroll-block-' + index
	));
	await request.post('/__fixture', { data: { marketRows: rows } });
	await page.getByRole('button', { name: 'Refresh recorded items', exact: true }).click();
	await page.getByLabel('Search recorded items', { exact: true }).fill('Scroll');
	await expect(page.locator('.catalog-table tbody tr')).toHaveCount(50);
	await expect(page.getByRole('button', { name: 'Next page', exact: true })).toBeEnabled();
	await openMarketItem(page, 'Scroll Stone', 'Scroll Stone');
	await expect(page.locator('.price-chart')).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	const table = page.locator('.library-scroll');
	const horizontal = await table.evaluate(element => { element.scrollLeft = 100; return element.scrollLeft; });
	if (await table.evaluate(element => element.scrollWidth > element.clientWidth)) expect(horizontal).toBeGreaterThan(0);
});

test('price distribution compares stack sizes, ranges and logarithmic prices', async ({ page, request }) => {
	const now = Date.now();
	const rows = [
		marketRow('granite-1', 'granite-scan', now, 0, 'Granite', 1, 20, 'granite'),
		marketRow('granite-9', 'granite-scan', now, 1, 'Granite', 9, 90, 'granite')
	];
	await request.post('/__fixture', { data: { marketRows: rows } });
	await page.getByRole('button', { name: 'Refresh recorded items', exact: true }).click();
	await openMarketItem(page, 'granite', 'Granite');
	const distribution = page.getByRole('region', { name: 'Price by stack quantity' });
	const marks = distribution.locator('.price-mark');
	await expect(marks).toHaveCount(2);
	await expect(marks.nth(0).locator('title').last()).toContainText('x1:');
	await expect(marks.nth(1).locator('title').last()).toContainText('x9:');
	await distribution.getByRole('button', { name: 'Range', exact: true }).click();
	await expect(distribution.locator('.candle')).toHaveCount(2);
	await distribution.getByLabel('Price scale', { exact: true }).selectOption('log');
	await expect(distribution.locator('.axis-title').last()).toContainText('(log scale)');
});
