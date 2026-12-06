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
	await expect(tabs.getByRole('button')).toHaveText(['Control', 'Inventory', 'DonutSMP', 'Chat', 'Control Panel']);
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
		[tabs, 'Control', '/control'],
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
