import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('main tabs and DonutSMP views restore from their URLs', async ({ page, browser, request }) => {
	await request.post('/__fixture', { data: { state: fixture(), settings: { autoSellEnabled: false } } });
	await page.goto('/donutsmp/buy');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const tabs = page.getByRole('navigation', { name: 'Remote views' });
	const donutTabs = page.getByRole('navigation', { name: 'DonutSMP views' });
	await expect(donutTabs.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');
	await expect(tabs.getByRole('button')).toHaveText(['Live', 'Inventory', 'DonutSMP', 'Chat', 'Control Panel']);
	await expect(donutTabs.getByRole('button')).toHaveText(['Buy Auction', 'Market', 'Orders']);
	const header = page.locator('header[aria-label="Session and game settings"]');
	await header.getByRole('button', { name: 'Menu', exact: true }).click();
	await expect(header.getByRole('button', { name: 'Picture-in-picture' })).toBeVisible();
	await page.keyboard.press('Escape');

	// Direct /donutsmp/sell falls back to /donutsmp/buy while Auto Sell is disabled.
	await page.goto('/donutsmp/sell');
	await expect(page).toHaveURL('/donutsmp/buy');
	await expect(donutTabs.getByRole('button', { name: 'Auto Sell', exact: true })).toHaveCount(0);

	// Enabling Auto Sell in Control Panel reveals the tab and enables its route.
	await tabs.getByRole('button', { name: 'Control Panel', exact: true }).click();
	await page.getByRole('navigation', { name: 'Control Panel sections' }).getByRole('button', { name: /Automation/ }).click();
	await page.getByLabel('Enable Auto Sell tab').check();
	await tabs.getByRole('button', { name: 'DonutSMP', exact: true }).click();
	await expect(donutTabs.getByRole('button')).toHaveText(['Buy Auction', 'Market', 'Auto Sell', 'Orders']);

	for (const [nav, name, path] of [
		[donutTabs, 'Auto Sell', '/donutsmp/sell'],
		[donutTabs, 'Orders', '/donutsmp/orders'],
		[donutTabs, 'Market', '/donutsmp/market'],
		[donutTabs, 'Buy Auction', '/donutsmp/buy'],
		[tabs, 'Inventory', '/inventory'],
		[tabs, 'Live', '/live'],
		[tabs, 'Chat', '/chat'],
		[tabs, 'Control Panel', '/control-panel']
	]) {
		const tab = nav.getByRole('button', { name, exact: true });
		await tab.click();
		await expect(page).toHaveURL(path);
		await page.reload();
		await expect(tab).toHaveAttribute('aria-current', 'true');
		await expect(page).toHaveURL(path);
	}
	await expect(page.getByRole('region', { name: 'Control Panel' }).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

	// Global Auto Sell setting is active on a separate browser context with empty localStorage and syncs live.
	const otherContext = await browser.newContext();
	const otherPage = await otherContext.newPage();
	try {
		await otherPage.goto('/donutsmp/sell');
		await otherPage.getByLabel('Password', { exact: true }).fill('foobar');
		await otherPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(otherPage).toHaveURL('/donutsmp/sell');
		await expect(otherPage.getByRole('navigation', { name: 'DonutSMP views' }).getByRole('button', { name: 'Auto Sell', exact: true })).toBeVisible();

		// Disabling on the first browser live-hides Auto Sell on the second browser.
		await page.getByRole('navigation', { name: 'Control Panel sections' }).getByRole('button', { name: /Automation/ }).click();
		await page.getByLabel('Enable Auto Sell tab').uncheck();
		await expect(otherPage).toHaveURL('/donutsmp/buy');
		await expect(otherPage.getByRole('navigation', { name: 'DonutSMP views' }).getByRole('button', { name: 'Auto Sell', exact: true })).toHaveCount(0);
	} finally {
		await otherContext.close();
	}
});

test('DonutSMP routes fall back to Inventory on other servers', async ({ page, request }) => {
	await request.post('/__fixture', { data: { state: { ...fixture(), serverAddress: 'example.org' } } });
	await page.goto('/donutsmp/market');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page).toHaveURL('/inventory');
	await expect(page.getByRole('navigation', { name: 'Remote views' }).getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');
});

test('Market item view labels Buy in Auction and smart-selects /stack vs /item from scanned listings', async ({ page, request }) => {
	const now = Date.now();
	const obs = (id, itemId, name, quantity, price) => ({
		id, scanId: 'smart-basis', observedAt: now, page: 1, slot: 0,
		itemId, name, quantity, price, priceCents: price * 100, unitPrice: price / quantity,
		details: [], tooltip: [name, '$ ' + price], variant: JSON.stringify([itemId, name, []]), iconUrl: ''
	});
	await request.post('/__fixture', {
		data: {
			state: { ...fixture(), enabled: true },
			marketRows: [
				obs('s1', 'minecraft:emerald', 'Emerald', 64, 640),
				obs('s2', 'minecraft:emerald', 'Emerald', 64, 640),
				obs('s3', 'minecraft:emerald', 'Emerald', 64, 640),
				obs('s4', 'minecraft:emerald', 'Emerald', 1, 12),
				obs('i1', 'minecraft:nether_star', 'Nether Star', 1, 500),
				obs('i2', 'minecraft:nether_star', 'Nether Star', 1, 510),
				obs('i3', 'minecraft:nether_star', 'Nether Star', 1, 520),
				obs('i4', 'minecraft:nether_star', 'Nether Star', 64, 30000)
			]
		}
	});

	await page.goto('/donutsmp/market');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const basisGroup = page.getByRole('group', { name: 'Price basis' });
	await page.locator('.catalog-table tbody tr', { hasText: 'Emerald' }).getByRole('button').click();
	await expect(page.getByRole('button', { name: /Buy in Auction/ })).toBeVisible();
	await expect(basisGroup.getByRole('button', { name: 'Stack', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.screenshot({ path: '.local/market-buy-btn.png' });

	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await page.locator('.catalog-table tbody tr', { hasText: 'Nether Star' }).getByRole('button').click();
	await expect(page.getByRole('button', { name: /Buy in Auction/ })).toBeVisible();
	await expect(basisGroup.getByRole('button', { name: 'Item', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Control Panel sections route via URL and fall back for guests', async ({ page, browser, request }) => {
	await request.post('/__fixture', { data: { state: fixture(), settings: { guestEnabled: true, guestPassword: '' } } });
	await page.goto('/control-panel/security');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const cpNav = page.getByRole('navigation', { name: 'Control Panel sections' });
	await expect(page).toHaveURL('/control-panel/security');
	await expect(cpNav.getByRole('button', { name: /Security/ })).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('#cp-connection-history')).toBeVisible();

	for (const [label, path] of [
		[/Guests/, '/control-panel/guests'],
		[/Automation/, '/control-panel/automation'],
		[/General/, '/control-panel']
	]) {
		const btn = cpNav.getByRole('button', { name: label });
		await btn.click();
		await expect(page).toHaveURL(path);
		await page.reload();
		await expect(page).toHaveURL(path);
		await expect(btn).toHaveAttribute('aria-current', 'page');
	}

	await cpNav.getByRole('button', { name: /Security/ }).click();
	await expect(page).toHaveURL('/control-panel/security');
	await page.goBack();
	await expect(page).toHaveURL('/control-panel');
	await expect(cpNav.getByRole('button', { name: /General/ })).toHaveAttribute('aria-current', 'page');
	await page.goForward();
	await expect(page).toHaveURL('/control-panel/security');
	await expect(cpNav.getByRole('button', { name: /Security/ })).toHaveAttribute('aria-current', 'page');

	// /control-panel/general resolves to General
	await page.goto('/control-panel/general');
	await expect(cpNav.getByRole('button', { name: /General/ })).toHaveAttribute('aria-current', 'page');

	// Guest visiting owner-only /control-panel/security falls back to /control-panel
	const guestContext = await browser.newContext();
	const guestPage = await guestContext.newPage();
	try {
		await guestPage.goto('/control-panel/security');
		await guestPage.getByRole('button', { name: 'Guest', exact: true }).click();
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(guestPage).toHaveURL('/control-panel');
		await expect(guestPage.getByRole('navigation', { name: 'Control Panel sections' }).getByRole('button', { name: /General/ })).toHaveAttribute('aria-current', 'page');
	} finally {
		await guestContext.close();
	}
});
