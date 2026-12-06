import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('Control Panel manages guest access, password, stream permission, active guests, and connection history', async ({ page, browser, request }) => {
	const state = fixture();
	state.session = 'guest-panel-session';
	state.enabled = true;
	await request.post('/__fixture', {
		data: {
			state,
			settings: { autoSellEnabled: false, guestEnabled: false, guestPassword: '', guestStreamEnabled: true }
		}
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/control-panel');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const guestCard = page.locator('#cp-guest-access');
	const historyCard = page.locator('#cp-connection-history');
	await expect(guestCard).toBeVisible();
	await expect(historyCard).toBeVisible();
	await expect(guestCard.getByLabel('Enable guest access')).not.toBeChecked();
	await expect(guestCard.getByLabel('Allow guests to watch stream')).toBeChecked();
	await expect(guestCard).toContainText('No guests currently connected.');

	// Enable guest access and set a guest password
	await guestCard.getByLabel('Enable guest access').check();
	await guestCard.getByLabel('Guest password', { exact: true }).fill('guest-pass-123');
	await guestCard.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Guest password updated.')).toBeVisible();

	// Separate browser context acts as a guest
	const guestContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const guestPage = await guestContext.newPage();
	try {
		await guestPage.goto('/');
		await guestPage.getByRole('button', { name: 'Guest', exact: true }).click();

		// Wrong password fails and shows up in owner's Connection History
		await guestPage.getByLabel('Password', { exact: true }).fill('wrong-guest');
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(guestPage.getByRole('alert')).toContainText(/Guest authentication failed/i);
		await expect(historyCard.getByRole('log', { name: 'Connection history' })).toContainText('Invalid password');

		// Correct password connects; guest gets stream + Control tab by default when allowed
		await guestPage.getByLabel('Password', { exact: true }).fill('guest-pass-123');
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		const guestTabs = guestPage.getByRole('navigation', { name: 'Remote views' });
		await expect(guestTabs.getByRole('button', { name: 'Control', exact: true })).toBeVisible();
		await expect(guestCard).toContainText('1 connected');
		await expect(guestCard.getByRole('list', { name: 'Connected guests' })).toContainText('127.0.0.1');
		await expect(guestCard.getByRole('list', { name: 'Connected guests' })).toContainText('Watching stream');

		// Guest cannot see the Guest Access or Connection History cards on Control Panel
		await guestTabs.getByRole('button', { name: 'Control Panel', exact: true }).click();
		await expect(guestPage.locator('#cp-guest-access')).toHaveCount(0);
		await expect(guestPage.locator('#cp-connection-history')).toHaveCount(0);

		// Owner disables guest stream viewing -> Control tab & PiP vanish immediately on guest
		await guestCard.getByLabel('Allow guests to watch stream').uncheck();
		await expect(guestTabs.getByRole('button', { name: 'Control', exact: true })).toHaveCount(0);
		await expect(guestCard.getByRole('list', { name: 'Connected guests' })).not.toContainText('Watching stream');

		// Owner disconnects the guest directly from Control Panel
		await guestCard.getByRole('button', { name: 'Disconnect', exact: true }).click();
		await expect(guestCard).toContainText('No guests currently connected.');
		await expect(historyCard.getByRole('log', { name: 'Connection history' })).toContainText('Disconnected by owner');

		// Owner disables guest access -> new guest login is blocked and recorded
		await guestCard.getByLabel('Enable guest access').uncheck();
		await guestPage.goto('/');
		await guestPage.getByRole('button', { name: 'Guest', exact: true }).click();
		await guestPage.getByLabel('Password', { exact: true }).fill('guest-pass-123');
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(guestPage.getByRole('alert')).toContainText(/Guest access is disabled/i);
		await expect(historyCard.getByRole('log', { name: 'Connection history' })).toContainText('Guest access disabled');
	} finally {
		await guestContext.close();
	}
});
