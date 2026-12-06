import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from '../src/server/api/server.js';

test('remembered sessions survive gateway restarts, logout persists, and password changes invalidate them', async t => {
	const directory = mkdtempSync(join(tmpdir(), 'session-test-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const sessionPath = join(directory, 'sessions.json');
	let server;
	t.after(() => { server?.closeAllConnections(); server?.close(); });
	async function start(password) {
		if (server) {
			server.closeAllConnections();
			await new Promise(resolve => server.close(resolve));
		}
		server = createGateway({ password, sessionPath, bridge: async () => ({ status: 200, body: {} }) });
		await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
		return `http://127.0.0.1:${server.address().port}/api/session`;
	}
	let url = await start('first-password');
	const response = await fetch(url, { method: 'POST', headers: { 'X-Password': 'first-password' } });
	const headers = { Cookie: response.headers.get('set-cookie').split(';')[0] };
	url = await start('first-password');
	assert.deepEqual(await (await fetch(url, { headers })).json(), { authenticated: true, guestEnabled: false, guestPasswordRequired: false });
	await fetch(url, { method: 'DELETE', headers });
	url = await start('first-password');
	assert.deepEqual(await (await fetch(url, { headers })).json(), { authenticated: false, guestEnabled: false, guestPasswordRequired: false });
	const login = await fetch(url, { method: 'POST', headers: { 'X-Password': 'first-password' } });
	headers.Cookie = login.headers.get('set-cookie').split(';')[0];
	url = await start('second-password');
	assert.deepEqual(await (await fetch(url, { headers })).json(), { authenticated: false, guestEnabled: false, guestPasswordRequired: false });
	url = await start('first-password');
	assert.deepEqual(await (await fetch(url, { headers })).json(), { authenticated: false, guestEnabled: false, guestPasswordRequired: false });
});
