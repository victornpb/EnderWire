import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('main tabs and DonutSMP views restore from their URLs', async ({ page, request }) => {
	await request.post('/__fixture', { data: { state: fixture() } });
	await page.goto('/donutsmp/buy');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const tabs = page.getByRole('navigation', { name: 'Remote views' });
	const donutTabs = page.getByRole('navigation', { name: 'DonutSMP views' });
	await expect(donutTabs.getByRole('button', { name: 'Buy Auction', exact: true })).toHaveAttribute('aria-current', 'true');

	for (const [nav, name, path] of [
		[donutTabs, 'Auto Sell', '/donutsmp/sell'],
		[donutTabs, 'Orders', '/donutsmp/orders'],
		[donutTabs, 'Market', '/donutsmp/market'],
		[donutTabs, 'Buy Auction', '/donutsmp/buy'],
		[tabs, 'Inventory', '/inventory'],
		[tabs, 'Control', '/world'],
		[tabs, 'Scripts', '/scripts'],
		[tabs, 'Chat', '/chat']
	]) {
		const tab = nav.getByRole('button', { name, exact: true });
		await tab.click();
		await expect(page).toHaveURL(path);
		await page.reload();
		await expect(tab).toHaveAttribute('aria-current', 'true');
		await expect(page).toHaveURL(path);
	}

	const scripts = tabs.getByRole('button', { name: 'Scripts', exact: true });
	await scripts.click();
	await page.goBack();
	await expect(page).toHaveURL('/chat');
	await expect(tabs.getByRole('button', { name: 'Chat', exact: true })).toHaveAttribute('aria-current', 'true');
	await page.goForward();
	await expect(page).toHaveURL('/scripts');
	await expect(scripts).toHaveAttribute('aria-current', 'true');
});

test('DonutSMP routes fall back to Inventory on other servers', async ({ page, request }) => {
	await request.post('/__fixture', { data: { state: { ...fixture(), serverAddress: 'example.org' } } });
	await page.goto('/donutsmp/market');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await expect(page).toHaveURL('/inventory');
	await expect(page.getByRole('navigation', { name: 'Remote views' }).getByRole('button', { name: 'Inventory', exact: true })).toHaveAttribute('aria-current', 'true');
});
