import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test('touch layout editor separates desktop/mobile and portrait/landscape and supports save, cancel, and reset defaults', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen = { ...state.screen, gameplay: true, interactive: false, title: 'Game' };
	await page.route('**/api/state', route => route.fulfill({ json: state }));

	const saves = [];
	let stored = { desktop: { portrait: null, landscape: null }, mobile: { portrait: null, landscape: null } };
	await page.route('**/api/touch-layouts', route => {
		if (route.request().method() === 'GET') return route.fulfill({ json: stored });
		const body = route.request().postDataJSON();
		saves.push(body);
		stored = { ...stored, [body.device]: { ...stored[body.device], [body.orientation]: body.layout } };
		return route.fulfill({ json: stored });
	});

	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/live');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();

	// Enable touch controls on desktop
	const settingsBtn = page.getByRole('button', { name: 'Control settings', exact: true });
	const settingsMenu = page.getByRole('group', { name: 'Control settings', exact: true });
	await settingsBtn.click();
	const touchBtn = settingsMenu.getByRole('group', { name: 'Input layout' }).getByRole('button', { name: 'Touch', exact: true });
	if (await touchBtn.getAttribute('aria-pressed') !== 'true') await touchBtn.click();
	const openEditor = async () => {
		if (!(await settingsMenu.isVisible())) await settingsBtn.click();
		await settingsMenu.getByRole('button', { name: 'Customize', exact: true }).click();
	};

	// Outside edit mode, controls scale proportionally when resizing the browser window
	const stage = page.locator('.world-layout');
	const stageWide = await stage.boundingBox();
	const jumpWide = await page.getByRole('button', { name: 'Jump', exact: true }).boundingBox();
	const ratioWide = jumpWide.width / stageWide.width;
	await page.setViewportSize({ width: 920, height: 580 });
	const stageSmall = await stage.boundingBox();
	const jumpSmall = await page.getByRole('button', { name: 'Jump', exact: true }).boundingBox();
	expect(jumpSmall.width).toBeLessThan(jumpWide.width - 15);
	expect(jumpSmall.width / stageSmall.width).toBeCloseTo(ratioWide, 2);
	await page.setViewportSize({ width: 1280, height: 800 });

	// Open Edit layout on Desktop · Landscape
	await openEditor();
	const editBar = page.getByRole('group', { name: 'Edit touch layout', exact: true });
	await expect(editBar).toBeVisible();
	await expect(editBar).toContainText('Desktop · Landscape');
	await expect(editBar.getByRole('button', { name: 'Reset defaults', exact: true })).toBeVisible();
	await expect(editBar.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
	await expect(editBar.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
	// Controls scale proportionally with the stage grid and stay non-overlapping across resizes
	const stickWide = await page.getByRole('button', { name: 'Adjust Movement thumbstick', exact: true }).boundingBox();
	const mineWide = await page.getByRole('button', { name: 'Adjust Attack / mine', exact: true }).boundingBox();
	const useWide = await page.getByRole('button', { name: 'Adjust Use / place', exact: true }).boundingBox();
	expect(Math.min(mineWide.x + mineWide.width, useWide.x + useWide.width)).toBeLessThanOrEqual(Math.max(mineWide.x, useWide.x) + 1);
	await page.screenshot({ path: '.local/touch-edit-desktop.png' });

	await page.setViewportSize({ width: 960, height: 600 });
	await expect.poll(async () => (await page.getByRole('button', { name: 'Adjust Movement thumbstick', exact: true }).boundingBox()).width).toBeLessThan(stickWide.width);
	const mineSmall = await page.getByRole('button', { name: 'Adjust Attack / mine', exact: true }).boundingBox();
	const useSmall = await page.getByRole('button', { name: 'Adjust Use / place', exact: true }).boundingBox();
	expect(Math.min(mineSmall.x + mineSmall.width, useSmall.x + useSmall.width)).toBeLessThanOrEqual(Math.max(mineSmall.x, useSmall.x) + 1);
	await page.setViewportSize({ width: 1280, height: 800 });

	// Nudge Jump and Cancel — should NOT save to server
	const jumpTarget = page.getByRole('button', { name: 'Jump', exact: true });
	await jumpTarget.focus();
	await page.keyboard.press('ArrowLeft');
	await editBar.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(editBar).toHaveCount(0);
	expect(saves).toHaveLength(0);

	// Edit again, move Jump, and Save — saves to desktop.landscape
	await openEditor();
	await page.getByRole('button', { name: 'Jump', exact: true }).focus();
	await page.keyboard.press('ArrowLeft');
	await editBar.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(editBar).toHaveCount(0);
	expect(saves).toHaveLength(1);
	expect(saves[0].device).toBe('desktop');
	expect(saves[0].orientation).toBe('landscape');
	expect(saves[0].layout).not.toBeNull();

	// Reset defaults + Cancel preserves saved desktop.landscape; Reset defaults + Save clears it (null)
	await openEditor();
	await editBar.getByRole('button', { name: 'Reset defaults', exact: true }).click();
	await editBar.getByRole('button', { name: 'Cancel', exact: true }).click();
	expect(saves).toHaveLength(1);
	expect(stored.desktop.landscape).not.toBeNull();

	await openEditor();
	await editBar.getByRole('button', { name: 'Reset defaults', exact: true }).click();
	await editBar.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(editBar).toHaveCount(0);
	expect(saves).toHaveLength(2);
	expect(saves[1]).toEqual({ device: 'desktop', orientation: 'landscape', layout: null });

	// Switch to Desktop · Portrait and verify separate orientation slot
	await page.setViewportSize({ width: 640, height: 960 });
	await openEditor();
	await expect(editBar).toContainText('Desktop · Portrait');
	await page.screenshot({ path: '.local/touch-edit-portrait.png' });
	await editBar.getByRole('button', { name: 'Save', exact: true }).click();
	expect(saves.at(-1).device).toBe('desktop');
	expect(saves.at(-1).orientation).toBe('portrait');
});
