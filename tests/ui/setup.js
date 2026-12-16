import { fixture } from '../fixture.js';
import { test as base, expect } from '@playwright/test';

// Existing HTTP fixtures describe the simulated mod. The adapter exposes them as push events and RPC replies.
export const test = base.extend({
	page: async ({ page }, use) => {
		await page.request.post('/__fixture', { data: { state: fixture(), full: false } });
		const timers = new Set();
		await page.routeWebSocket('**/api/control', ws => {
			let timer;
			async function request(method, body) {
				return page.evaluate(async ({ method, body }) => {
					const endpoint = method === 'save-settings' ? 'settings' : method === 'save-touch-layout' ? 'touch-layouts' : method;
					const response = await fetch(`/api/${endpoint}`, { method: ['state', 'journal', 'touch-layouts', 'settings'].includes(method) ? 'GET' : 'POST', headers: { 'X-Password': 'foobar', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
					return { status: response.status, body: await response.json() };
				}, { method, body });
			}
			async function push() {
				try { const result = await request('state'); ws.send(JSON.stringify({ type: 'state', state: result.body })); const journal = await request('journal'); ws.send(JSON.stringify({ type: 'journal', journal: journal.body })); }
				catch { return; }
			}
			ws.onMessage(async bytes => {
				try {
				const message = JSON.parse(bytes);
				if (message.type === 'auth') {
					ws.send(JSON.stringify({ type: 'ready' })); await push();
					timer = setInterval(push, 400); timers.add(timer);
				} else {
					const result = await request(message.method, message.body);
					const response = { type: 'response', id: message.id, ...result };
					if (message.method === 'state' && result.status < 400) {
						response.stateUpdate = { state: result.body };
						delete response.body;
					} else if (result.body.state) {
						const { state, ...body } = result.body;
						response.body = body;
						response.stateUpdate = { state };
					}
					ws.send(JSON.stringify(response));
					await push();
				}
				} catch { ws.close(); }
			});
			ws.onClose(() => { clearInterval(timer); timers.delete(timer); });
		});
		await page.routeWebSocket('**/api/screenshots', ws => { ws.onMessage(() => ws.send(JSON.stringify({ type: 'ready' }))); });
		await use(page);
		for (const timer of timers) clearInterval(timer);
	}
});
export { expect };
