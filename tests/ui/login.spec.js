import { test, expect } from '@playwright/test';
import { fixture } from '../fixture.js';

test('login page supports owner/guest roles, password reveal, error feedback, and connects cleanly', async ({ page, request }) => {
	await request.post('/__fixture', { data: { state: fixture(), full: false } });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/');

	const password = page.getByLabel('Password', { exact: true });
	const owner = page.getByRole('button', { name: 'Owner', exact: true });
	const guest = page.getByRole('button', { name: 'Guest', exact: true });
	const submit = page.getByRole('button', { name: 'Connect to your client' });

	await expect(owner).toHaveAttribute('aria-pressed', 'true');
	await expect(guest).toHaveAttribute('aria-pressed', 'false');
	await expect(password).toHaveAttribute('type', 'password');
	await expect(page.getByText('Made by Victor')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
	await page.screenshot({ path: '.local/login-desktop-owner.png' });

	await password.fill('wrong-password');
	await page.getByRole('button', { name: 'Show password', exact: true }).click();
	await expect(password).toHaveAttribute('type', 'text');
	await submit.click();
	await expect(page.getByRole('alert')).toContainText(/Password is invalid/i);
	await page.screenshot({ path: '.local/login-desktop-error.png' });

	await guest.click();
	await expect(page.getByRole('alert')).toContainText(/Guest access is disabled/i);
	await expect(owner).toHaveAttribute('aria-pressed', 'true');

	await request.post('/__fixture', { data: { settings: { guestEnabled: true, guestPassword: '' } } });
	await page.reload();
	await guest.click();
	await expect(guest).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('Guest access does not require a password.')).toHaveCount(0);
	await expect(password).toHaveCount(0);
	await expect(page.getByRole('alert')).toHaveCount(0);
	const readOnly = page.getByText('Read-only session', { exact: true });
	const tip = page.getByRole('tooltip');
	await expect(tip).toBeHidden();
	await readOnly.hover();
	await expect(tip).toBeVisible();
	await expect(tip).toHaveText('Read-only view of inventory, chat, and market. Controls are disabled.');
	await page.screenshot({ path: '.local/login-desktop-guest.png' });

	await guest.click();
	await owner.click();
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
	await page.screenshot({ path: '.local/login-mobile.png' });

	await password.fill('foobar');
	await submit.click();
	await expect(page.getByRole('navigation', { name: 'Remote views' })).toBeVisible();
});
