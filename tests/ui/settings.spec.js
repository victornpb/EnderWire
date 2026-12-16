import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('Settings manages guest access, password, stream permission, active guests, and connection history', async ({ page, browser, request }) => {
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
	await page.goto('/settings');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const cpNav = page.getByRole('navigation', { name: 'Settings sections' });
	const connIndicator = page.locator('.top-connections');
	await expect(connIndicator).toHaveCount(0);
	await cpNav.getByRole('button', { name: /Security/ }).click();
	const guestCard = page.locator('#cp-guest-access');
	const activeCard = page.locator('#cp-active-connections');
	const historyCard = page.locator('#cp-connection-history');
	await expect(guestCard).toBeVisible();
	await expect(historyCard).toHaveCount(0);
	await expect(guestCard.getByLabel('Enable guest access')).not.toBeChecked();
	await expect(guestCard.getByLabel('Allow guests to watch stream')).toBeChecked();

	// Connections separates guest activity from access settings.
	await cpNav.getByRole('button', { name: /Connections/ }).click();
	await activeCard.getByRole('button', { name: /^All/ }).click();
	await expect(activeCard.getByRole('list', { name: 'Active connections' })).toContainText('Owner');
	await expect(activeCard.getByRole('list', { name: 'Active connections' })).toContainText('You');
	await activeCard.getByRole('button', { name: /^Guests/ }).click();
	await expect(activeCard).toContainText('No guests currently connected.');
	await cpNav.getByRole('button', { name: /Security/ }).click();

	// Enable guest access and set a guest password
	await guestCard.getByLabel('Enable guest access').check();
	await guestCard.getByLabel('Guest password', { exact: true }).fill('guest-pass-123');
	await guestCard.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Guest password updated.')).toBeVisible();

	// Separate browser context acts as a guest
	const guestContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const guestPage = await guestContext.newPage();
	const guestAccessFrames = [];
	guestPage.on('websocket', ws => {
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string') return;
			try {
				const msg = JSON.parse(payload);
				if (msg.type === 'access') guestAccessFrames.push(msg);
			} catch {}
		});
	});
	try {
		await guestPage.goto('/');
		await guestPage.getByRole('button', { name: 'Guest', exact: true }).click();

		// Wrong password fails and shows up in owner's Connection History (Security tab)
		await guestPage.getByLabel('Password', { exact: true }).fill('wrong-guest');
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		await expect(guestPage.getByRole('alert')).toContainText(/Guest authentication failed/i);
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await expect(historyCard.getByRole('log', { name: 'Connection history' })).toContainText('Invalid password');
		const attemptWrap = historyCard.locator('.history-attempt-wrap').first();
		await attemptWrap.hover();
		await expect(attemptWrap.getByRole('tooltip')).toContainText('wrong-guest');

		// Correct password connects; guest gets stream + Control tab by default when allowed
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await guestPage.getByLabel('Password', { exact: true }).fill('guest-pass-123');
		await guestPage.getByRole('button', { name: 'Connect to your client' }).click();
		const guestTabs = guestPage.getByRole('navigation', { name: 'Remote views' });
		await expect(guestTabs.getByRole('button', { name: 'Live', exact: true })).toBeVisible();
		await expect(activeCard).toContainText('Guests (1)');
		await activeCard.getByRole('button', { name: /^Guests/ }).click();
		await expect(activeCard.getByRole('list', { name: 'Connected guests' })).toContainText('127.0.0.1');
		await expect(activeCard.getByRole('list', { name: 'Connected guests' })).toContainText('Watching stream');

		// Connection toaster appears for owner with role + browser/device (never IP)
		const toastStack = page.getByRole('status', { name: 'Connection notifications' });
		await expect(toastStack).toBeVisible();
		await expect(toastStack).toContainText(/(Connected|Started watching).*Guest/i);
		await expect(toastStack).toContainText('Chrome on Windows PC');
		await expect(toastStack).not.toContainText('127.0.0.1');
		await page.waitForTimeout(200);
		await page.screenshot({ path: '.local/access-toast.png' });
		await expect(guestPage.getByRole('status', { name: 'Connection notifications' })).toHaveCount(0);

		// Header indicator appears once >1 client is connected (owner + guest = 2)
		await expect(connIndicator).toBeVisible();
		await expect(connIndicator).toHaveText('2');
		// Guest also sees the count indicator and can open the counts-only breakdown (no IPs/details leaked)
		const guestConnIndicator = guestPage.locator('.top-connections');
		await expect(guestConnIndicator).toBeVisible();
		await expect(guestConnIndicator).toHaveText('2');
		await guestConnIndicator.click();
		const guestConnPop = guestPage.locator('#guest-connections-popover');
		await expect(guestConnPop).toBeVisible();
		await expect(guestConnPop).toContainText('2 connected');
		await expect(guestConnPop).toContainText('Owners');
		await expect(guestConnPop).toContainText('Guests');
		await expect(guestConnPop).not.toContainText('127.0.0.1');
		await guestPage.screenshot({ path: '.local/guest-connections-popover.png' });
		await guestConnIndicator.click();
		expect(guestAccessFrames.length).toBeGreaterThan(0);
		for (const frame of guestAccessFrames) {
			const serialized = JSON.stringify(frame);
			expect(serialized).not.toContain('127.0.0.1');
			expect(serialized).not.toContain('userAgent');
			expect(serialized).not.toContain('yourConnId');
			expect(serialized).not.toContain('"entries"');
			expect(serialized).not.toContain('"active"');
		}

		// Verify indicator from Inventory on desktop & mobile, then click it to jump to Security (all connections + history)
		const ownerTabs = page.getByRole('navigation', { name: 'Remote views' });
		await ownerTabs.getByRole('button', { name: 'Inventory', exact: true }).click();
		await page.screenshot({ path: '.local/header-connections-desktop.png' });
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(connIndicator).toBeVisible();
		await page.screenshot({ path: '.local/header-connections-mobile.png' });
		await page.setViewportSize({ width: 1280, height: 900 });
		await connIndicator.click();
		await expect(activeCard).toBeVisible();
		await expect(historyCard).toBeVisible();
		await activeCard.getByRole('button', { name: /^All/ }).click();
		await expect(activeCard.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');
		const allList = activeCard.getByRole('list', { name: 'Active connections' });
		await expect(allList).toContainText('Owner');
		await expect(allList).toContainText('You');
		await expect(allList).toContainText('Guest');
		await page.screenshot({ path: '.local/security-connections.png' });

		// Filter Security active connections down to Guests only, then back to All
		await activeCard.getByRole('button', { name: /^Guests/ }).click();
		await expect(activeCard.getByRole('list', { name: 'Connected guests' })).not.toContainText('Owner');
		await expect(activeCard.getByRole('list', { name: 'Connected guests' })).toContainText('Guest');
		await activeCard.getByRole('button', { name: /^All/ }).click();
		await cpNav.getByRole('button', { name: /Security/ }).click();

		// Guest cannot see the Guests or Security tabs on Settings
		await guestPage.getByRole('button', { name: 'Menu', exact: true }).click();
		await guestPage.getByRole('button', { name: 'Settings', exact: true }).click();
		const guestCpNav = guestPage.getByRole('navigation', { name: 'Settings sections' });
		await expect(guestCpNav.getByRole('button', { name: /Guests/ })).toHaveCount(0);
		await expect(guestCpNav.getByRole('button', { name: /Security/ })).toHaveCount(0);
		await guestCpNav.getByRole('button', { name: /Automation/ }).click();
		await expect(guestPage.getByText('Sell delays', { exact: true })).toHaveCount(0);

		// Owner disables guest stream viewing -> Control tab & PiP vanish immediately on guest
		await guestCpNav.getByRole('button', { name: /Automation/ }).click();
		await cpNav.getByRole('button', { name: /Security/ }).click();
		await guestCard.getByLabel('Allow guests to watch stream').uncheck();
		await expect(guestTabs.getByRole('button', { name: 'Live', exact: true })).toHaveCount(0);
		await expect(guestPage.getByRole('alert')).toHaveCount(0);
		await expect(toastStack).toContainText(/Stopped watching.*Guest/i);
		await toastStack.getByRole('button').first().click();
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await expect(historyCard).toBeVisible();
		await cpNav.getByRole('button', { name: /Security/ }).click();

		// Owner disconnects the guest directly from Settings -> header indicator disappears again
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await activeCard.getByRole('button', { name: 'Disconnect', exact: true }).click();
		await activeCard.getByRole('button', { name: /^Guests/ }).click();
		await expect(activeCard).toContainText('No guests currently connected.');
		await expect(toastStack).toContainText(/Disconnected.*Guest/i);
		await expect(toastStack).not.toContainText('127.0.0.1');
		await expect(connIndicator).toHaveCount(0);
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await expect(historyCard.getByRole('log', { name: 'Connection history' })).toContainText('Disconnected by owner');

		// Owner disables guest access -> new guest login is blocked and recorded
		await cpNav.getByRole('button', { name: /Security/ }).click();
		await guestCard.getByLabel('Enable guest access').uncheck();
		await guestPage.goto('/');
		await guestPage.getByRole('button', { name: 'Guest', exact: true }).click();
		await expect(guestPage.getByRole('alert')).toContainText(/Guest access is disabled/i);
	} finally {
		await guestContext.close();
	}
});

test('Settings IP Protection configures cooldown/auto-block and blocks/unblocks IPs from connections and history', async ({ page, browser, request }) => {
	const state = fixture();
	state.session = 'ip-protection-session';
	state.enabled = true;
	await request.post('/__fixture', {
		data: {
			state,
			settings: {
				autoSellEnabled: false,
				guestEnabled: true,
				guestPassword: 'guest-ip-pw',
				guestStreamEnabled: true,
				ipProtection: { cooldownEnabled: true, cooldownMaxAttempts: 5, cooldownSeconds: 60, autoBlockEnabled: true, autoBlockAttempts: 15, autoBlockMinutes: 60 }
			}
		}
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/settings');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	const cpNav = page.getByRole('navigation', { name: 'Settings sections' });
	const guestCard = page.locator('#cp-guest-access');
	const activeCard = page.locator('#cp-active-connections');
	const ipCard = page.locator('#cp-ip-protection');
	const historyCard = page.locator('#cp-connection-history');
	await expect(cpNav).toBeVisible();
	await page.screenshot({ path: '.local/settings-desktop.png' });
	await cpNav.getByRole('button', { name: /Security/ }).click();
	await expect(ipCard).toBeVisible();
	await expect(guestCard).toBeVisible();
	await page.screenshot({ path: '.local/settings-security.png' });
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
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await activeCard.getByRole('button', { name: /^Guests/ }).click();
		await expect(activeCard.getByRole('list', { name: 'Connected guests' })).toContainText('198.51.100.42');

		// Block from connected guests list
		await activeCard.getByRole('button', { name: 'Block IP 198.51.100.42', exact: true }).click();
		await expect(activeCard).toContainText('No guests currently connected.');
		await cpNav.getByRole('button', { name: /Security/ }).click();
		await expect(blockedList).toContainText('198.51.100.42');

		// Unblock from Connection History row, then re-block from Connection History row
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		const historyLog = historyCard.getByRole('log', { name: 'Connection history' });
		await historyLog.getByRole('button', { name: 'Unblock IP 198.51.100.42', exact: true }).first().click();
		await cpNav.getByRole('button', { name: /Security/ }).click();
		await expect(ipCard).toContainText('No IP addresses are currently blocked.');
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await historyLog.getByRole('button', { name: 'Block IP 198.51.100.42', exact: true }).first().click();
		await cpNav.getByRole('button', { name: /Security/ }).click();
		await expect(blockedList).toContainText('198.51.100.42');
		await cpNav.getByRole('button', { name: /Connections/ }).click();

		// Filter Connection History via popover menu toggles, search box, click-to-lookup IP popover, and Filter IP action
		await page.route('**/api/ip-lookup*', async route => {
			const url = new URL(route.request().url());
			if (url.searchParams.get('ip') === '198.51.100.42') {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ ip: '198.51.100.42', scope: 'external', country: 'United States', region: 'California', city: 'San Jose', isp: 'Example Telecom', asn: 'AS64500', timezone: 'America/Los_Angeles' })
				});
				return;
			}
			await route.continue();
		});
		const filterBtn = historyCard.getByRole('button', { name: 'Filter connection history', exact: true });
		const filterMenu = historyCard.getByRole('group', { name: 'Connection history filters', exact: true });
		const searchInput = historyCard.getByLabel('Search connection history');
		await filterBtn.click();
		await expect(filterMenu).toBeVisible();
		await page.screenshot({ path: '.local/history-filter-menu.png' });
		await filterMenu.getByLabel('Localhost', { exact: true }).uncheck();
		await filterMenu.getByLabel('LAN', { exact: true }).uncheck();
		await expect(historyLog).toContainText('198.51.100.42');
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await expect(historyLog).not.toContainText('127.0.0.1');
		await filterBtn.click();
		await filterMenu.getByLabel('External', { exact: true }).uncheck();
		await expect(historyCard).toContainText('No matching connection events.');
		await filterMenu.getByRole('button', { name: 'Reset all toggles', exact: true }).click();
		await filterBtn.click();
		await expect(historyLog).toContainText('127.0.0.1');

		// Click IP in Active Connections -> opens IP lookup popover, mark IP as known
		const activeConnCard = page.locator('#cp-active-connections');
		const ipLookupDialog = page.getByRole('dialog', { name: 'IP lookup', exact: true });
		await activeConnCard.getByRole('button', { name: '127.0.0.1', exact: true }).first().click();
		await expect(ipLookupDialog).toBeVisible();
		await expect(ipLookupDialog).toContainText('Localhost (loopback)');
		await ipLookupDialog.getByRole('button', { name: 'Mark known', exact: true }).click();
		await expect(ipLookupDialog.getByRole('button', { name: 'Unmark known', exact: true })).toBeVisible();
		await expect(activeConnCard).toContainText('Known');
		await ipLookupDialog.getByRole('button', { name: 'Close IP lookup', exact: true }).click();
		await expect(ipLookupDialog).toHaveCount(0);
		// Hide known IPs filter hides 127.0.0.1 and persists across reload in browser storage
		await filterBtn.click();
		await filterMenu.getByLabel('Hide known IPs', { exact: true }).check();
		await expect(filterMenu.getByLabel('Hide known IPs', { exact: true })).toBeChecked();
		await page.reload();
		await page.getByRole('button', { name: 'Menu', exact: true }).click();
		await page.getByRole('button', { name: 'Settings', exact: true }).click();
		await cpNav.getByRole('button', { name: /Connections/ }).click();
		await expect(historyLog).not.toContainText('127.0.0.1');
		await expect(historyLog).toContainText('198.51.100.42');
		await filterBtn.click();
		await expect(filterMenu.getByLabel('Hide known IPs', { exact: true })).toBeChecked();
		await filterMenu.getByLabel('Hide known IPs', { exact: true }).uncheck();
		await filterBtn.click();
		await expect(historyLog).toContainText('127.0.0.1');
		await activeConnCard.getByRole('button', { name: '127.0.0.1', exact: true }).first().click();
		await ipLookupDialog.getByRole('button', { name: 'Unmark known', exact: true }).click();
		await ipLookupDialog.getByRole('button', { name: 'Close IP lookup', exact: true }).click();

		// Click external IP in Connection History -> looks up IP, and Filter IP filters history
		await historyLog.getByRole('button', { name: '198.51.100.42', exact: true }).first().click();
		await expect(ipLookupDialog).toBeVisible();
		await expect(ipLookupDialog).toContainText('Reserved range');
		await page.screenshot({ path: '.local/settings-security.png' });
		await ipLookupDialog.getByRole('button', { name: 'Filter IP', exact: true }).click();
		await expect(searchInput).toHaveValue('198.51.100.42');
		await expect(historyLog).not.toContainText('127.0.0.1');
		await historyLog.getByRole('button', { name: '198.51.100.42', exact: true }).first().click();
		await ipLookupDialog.getByRole('button', { name: 'Clear IP filter', exact: true }).click();
		await expect(searchInput).toHaveValue('');
		await searchInput.fill('Spam bot');
		await expect(historyLog).toContainText('Spam bot');
		await historyCard.getByRole('button', { name: 'Clear search', exact: true }).click();
		await expect(searchInput).toHaveValue('');

		// Click event name to filter strictly by that event, then clear via chip
		await historyLog.getByRole('button', { name: 'Connected', exact: true }).first().click();
		await expect(historyCard.getByRole('button', { name: 'Clear event filter Connected', exact: true })).toBeVisible();
		await expect(historyLog).not.toContainText('Disconnected');
		await expect(historyLog).not.toContainText('IP Blocked');
		await historyCard.getByRole('button', { name: 'Clear event filter Connected', exact: true }).click();
		await expect(historyLog).toContainText('Disconnected');

		await page.setViewportSize({ width: 390, height: 844 });
		await activeConnCard.scrollIntoViewIfNeeded();
		await page.screenshot({ path: '.local/settings-security-mobile.png' });
		await historyCard.scrollIntoViewIfNeeded();
		await page.screenshot({ path: '.local/settings-history-mobile.png' });
		await cpNav.getByRole('button', { name: /General/ }).click();
		await page.screenshot({ path: '.local/settings-mobile.png' });
	} finally {
		await remoteGuestContext.close();
	}
});

test('guest remote view hides sign-in banner while keeping disabled controls', async ({ page, request }) => {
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
	const viewTab = page.getByRole('button', { name: /Live|Remote View|Control/, exact: true }).first();
	await viewTab.click();

	await expect(page.getByRole('region', { name: 'Game view' })).toBeVisible();
	await expect(page.getByText(/Sign in to move/i)).toHaveCount(0);
	await expect(page.getByRole('status', { name: 'Control status' })).toHaveCount(0);
	await expect(page.getByRole('group', { name: 'Movement thumbstick' })).toHaveAttribute('aria-disabled', 'true');
	await expect(page.getByRole('button', { name: 'Capture cursor' })).toHaveCount(0);
	await expect(page.locator('.top-connections')).toHaveCount(0);
	await page.screenshot({ path: '.local/guest-remote-view.png' });
});
