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
		await expect(guestPage.getByText('Sell delays', { exact: true })).toHaveCount(0);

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
		await expect(guestPage.getByRole('alert')).toContainText(/Guest access is disabled/i);
	} finally {
		await guestContext.close();
	}
});

test('Control Panel IP Protection configures cooldown/auto-block and blocks/unblocks IPs from connections and history', async ({ page, browser, request }) => {
	const state = fixture();
	state.session = 'ip-protection-session';
	state.enabled = true;
	await request.post('/__fixture', {
		data: {
			state,
			settings: { autoSellEnabled: false, guestEnabled: true, guestPassword: 'guest-ip-pw', guestStreamEnabled: true }
		}
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/control-panel');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const guestCard = page.locator('#cp-guest-access');
	const ipCard = page.locator('#cp-ip-protection');
	const historyCard = page.locator('#cp-connection-history');
	await expect(ipCard).toBeVisible();
	await expect(ipCard.getByLabel('Enable login cooldown')).toBeChecked();
	await expect(ipCard.getByLabel('Auto-block IPs on repeated failures')).toBeChecked();

	// Configure cooldown threshold and save
	await ipCard.getByLabel('Max failed attempts').fill('3');
	await ipCard.getByRole('button', { name: 'Save protection', exact: true }).click();
	await expect(page.getByText('IP protection settings saved.')).toBeVisible();

	// Manual IP block & remove
	await ipCard.getByLabel('IP address to block', { exact: true }).fill('203.0.113.88');
	await ipCard.getByLabel('Block reason', { exact: true }).fill('Spam bot');
	await ipCard.getByRole('button', { name: 'Block IP', exact: true }).click();
	const blockedList = ipCard.getByRole('list', { name: 'Blocked IPs' });
	await expect(blockedList).toContainText('203.0.113.88');
	await expect(blockedList).toContainText('Spam bot');
	await blockedList.getByRole('button', { name: 'Unblock IP 203.0.113.88', exact: true }).click();
	await expect(ipCard).toContainText('No IP addresses are currently blocked.');

	// Guest connects from a distinct forwarded IP -> owner blocks them right from Connected guests
	const remoteGuestContext = await browser.newContext({
		viewport: { width: 1280, height: 800 },
		extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.42' }
	});
	const remoteGuestPage = await remoteGuestContext.newPage();
	try {
		await remoteGuestPage.goto('/');
		await remoteGuestPage.getByRole('button', { name: 'Guest', exact: true }).click();
		await remoteGuestPage.getByLabel('Password', { exact: true }).fill('guest-ip-pw');
		await remoteGuestPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(guestCard.getByRole('list', { name: 'Connected guests' })).toContainText('198.51.100.42');

		// Block from connected guests list
		await guestCard.getByRole('button', { name: 'Block IP 198.51.100.42', exact: true }).click();
		await expect(guestCard).toContainText('No guests currently connected.');
		await expect(blockedList).toContainText('198.51.100.42');

		// Unblock from Connection History row, then re-block from Connection History row
		const historyLog = historyCard.getByRole('log', { name: 'Connection history' });
		await historyLog.getByRole('button', { name: 'Unblock IP 198.51.100.42', exact: true }).first().click();
		await expect(ipCard).toContainText('No IP addresses are currently blocked.');
		await historyLog.getByRole('button', { name: 'Block IP 198.51.100.42', exact: true }).first().click();
		await expect(blockedList).toContainText('198.51.100.42');
	} finally {
		await remoteGuestContext.close();
	}
});

test('guest remote view shows clean read-only stream without sign-in banner or disabled controls', async ({ page, request }) => {
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await request.post('/__fixture', {
		data: { state, full: false, settings: { guestEnabled: true, guestPassword: '', guestCanStream: true } }
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');
	await page.getByRole('button', { name: 'Guest', exact: true }).click();
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	const viewTab = page.getByRole('button', { name: /Remote View|Control/, exact: true }).first();
	await viewTab.click();

	await expect(page.getByRole('region', { name: 'Game view' })).toBeVisible();
	await expect(page.getByText(/Sign in to move/i)).toHaveCount(0);
	await expect(page.getByRole('status', { name: 'Control status' })).toHaveCount(0);
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
	await page.screenshot({ path: '.local/guest-remote-view.png' });
});
