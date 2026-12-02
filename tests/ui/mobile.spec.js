import { test, expect } from './setup.js';
import { fixture } from '../fixture.js';

test.beforeEach(async ({ page }) => {
	await page.goto('/');
	await page.getByLabel('Password', { exact: true }).fill('foobar');
	await page.getByRole('button', { name: 'Connect to your client' }).click();
	await page.getByRole('button', { name: 'Inventory', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Inventory', exact: true, level: 1 })).toBeVisible();
});

test('mobile grid fits without horizontal scrolling and displays actual item images and counts', async ({ page }) => {
	await expect(page.getByLabel('Money', { exact: true })).toContainText('$1,250,000');
	await expect(page.locator('.scoreboard')).toHaveCount(0);
	const diamond = page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true });
	await expect(diamond.locator('img')).toBeVisible();
	expect(await diamond.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
	await expect(diamond.locator('.count')).toHaveText('16');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: '.local/mobile-inventory-v2.png', fullPage: true });
});

test('inventory selection reveals item and transfer/drop controls', async ({ page }) => {
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Diamond', exact: true })).toBeVisible();
	await expect(page.getByText('Count: 16', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Drop one', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Drop stack', exact: true })).toBeVisible();
});

test('changed listing invalidates the selection but unrelated changes do not', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: { ...state, capturedAt: Date.now() } }));
	await page.getByRole('button', { name: 'Container', exact: true }).click();
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	const left = page.locator('.item-actions').getByRole('button', { name: 'Left click', exact: true });
	await expect(left).toBeEnabled();
	state.revision = 'another-slot-changed';
	await expect(left).toBeEnabled();
	state.screen.slots[0].fingerprint = 'new-price';
	state.screen.slots[0].tooltip[2] = 'Price: $400,000';
	await expect(left).toBeDisabled();
	await expect(page.getByText('This slot changed. Select it again before acting.')).toBeVisible();
	await page.screenshot({ path: '.local/mobile-container-v2.png', fullPage: true });
});

test('controls work without randomUUID and with different phone/server clocks', async ({ page }) => {
	await page.evaluate(() => Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true }));
	const state = fixture();
	state.enabled = false;
	state.capturedAt = Date.now() - 3_600_000;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	let requestId;
	await page.route('**/api/enable', route => { requestId = route.request().postDataJSON().id; state.enabled = true; return route.fulfill({ json: { ok: true } }); });
	await expect(page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true })).toBeVisible();
	await page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true }).click();
	await expect.poll(() => requestId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect(page.locator('.item-actions').getByRole('button', { name: 'Left click', exact: true })).toBeEnabled();
});

test('pause and resume dispatch distinct normal client actions', async ({ page }) => {
	const state = fixture();
	state.enabled = true;
	state.screen.interactive = false;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { const action = route.request().postDataJSON().action; actions.push(action); state.paused = action === 'pause-game'; return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Pause game', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Resume game', exact: true })).toBeEnabled();
	await expect(page.locator('.topbar')).toContainText('Pause menu open - world running');
	await page.getByRole('button', { name: 'Resume game', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Pause game', exact: true })).toBeEnabled();
	expect(actions).toEqual(['pause-game', 'resume-game']);
	await expect(page.locator('.topbar')).toContainText('Game running');
	state.paused = true; state.worldPaused = true;
	await expect(page.locator('.topbar')).toContainText('Game paused');
});

test('click modes let users select a source and destination slot', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { actions.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await expect(page.locator('.session-controls').getByRole('button', { name: 'Enable controls', exact: true })).not.toBeVisible();
	await page.getByRole('group', { name: 'Click mode' }).getByRole('button', { name: 'Left click', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await expect.poll(() => actions.length).toBe(1);
	await expect(page.getByRole('button', { name: 'Slot 55: empty', exact: true })).toBeVisible();
	await page.waitForTimeout(750);
	await page.getByRole('button', { name: 'Slot 55: empty', exact: true }).click();
	await expect.poll(() => actions.length).toBe(2);
	expect(actions.map(action => [action.action, action.mode, action.slot])).toEqual([['click-slot', 'left', 54], ['click-slot', 'left', 55]]);
});

test('drop stack requires a separate confirmation', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	const actions = [];
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.route('**/api/action', route => { actions.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 54: Diamond, 16', exact: true }).click();
	await page.getByRole('button', { name: 'Drop stack', exact: true }).click();
	expect(actions).toHaveLength(0);
	await page.getByRole('button', { name: 'Drop 16 items', exact: true }).click();
	await expect.poll(() => actions.length).toBe(1);
	expect(actions[0].mode).toBe('drop-stack');
});

test('desktop layout displays the game board and inspector together', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.getByRole('button', { name: 'Container', exact: true }).click();
	await page.getByRole('button', { name: 'Inspect', exact: true }).click();
	await page.getByRole('button', { name: 'Slot 0: Diamond, 16', exact: true }).click();
	const board = await page.locator('.container-panel').boundingBox();
	const inspector = await page.locator('.item-inspector').boundingBox();
	expect(inspector.x).toBeGreaterThan(board.x + board.width);
	await page.screenshot({ path: '.local/desktop-container-v2.png', fullPage: true });
});

test('malformed scripts cannot be reviewed or executed', async ({ page }) => {
	const state = fixture(); state.enabled = true;
	await page.route('**/api/state', route => route.fulfill({ json: state }));
	await page.getByRole('button', { name: 'Scripts', exact: true }).click();
	await page.getByLabel('Sequence JSON').fill('[{"action":"wait","ms":"1000"}]');
	await page.getByRole('button', { name: 'Review sequence' }).click();
	await expect(page.getByRole('alert')).toContainText('Wait must be an integer');
	await expect(page.getByRole('button', { name: 'Run sequence', exact: true })).not.toBeVisible();
});
