import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, createUpdateChecker } from '../src/server/api/update-checker.js';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { fixture } from './fixture.js';

test('compareVersions handles stable and pre-release versions accurately', () => {
	assert.equal(compareVersions('0.0.109', '0.0.108') > 0, true);
	assert.equal(compareVersions('v0.1.0', '0.0.108') > 0, true);
	assert.equal(compareVersions('0.0.108', '0.0.108'), 0);
	assert.equal(compareVersions('0.0.107', '0.0.108') < 0, true);
	assert.equal(compareVersions('0.0.109-beta.1', '0.0.108') > 0, true);
	assert.equal(compareVersions('0.0.108-beta.1', '0.0.108') < 0, true);
	assert.equal(compareVersions('0.0.109-beta.2', '0.0.109-beta.1') > 0, true);
});

test('update checker ignores drafts and pre-releases unless opted in, and pushes updates to owner clients', async t => {
	const releases = [
		{ tag_name: 'v0.2.0', draft: true, prerelease: false, html_url: 'https://github.com/victornpb/EnderWire/releases/tag/v0.2.0' },
		{ tag_name: 'v0.1.1-beta.1', draft: false, prerelease: true, html_url: 'https://github.com/victornpb/EnderWire/releases/tag/v0.1.1-beta.1' },
		{ tag_name: 'v0.1.0', draft: false, prerelease: false, html_url: 'https://github.com/victornpb/EnderWire/releases/tag/v0.1.0' }
	];
	const mockFetch = async () => ({ ok: true, status: 200, json: async () => releases });

	const announced = [];
	const checker = createUpdateChecker({
		currentVersion: '0.1.0',
		fetchImpl: mockFetch,
		getSettings: () => ({ checkForUpdates: true, includePrerelease: false }),
		onAvailable: status => announced.push(status)
	});

	// On v0.1.0 with includePrerelease=false: v0.1.1-beta.1 is ignored, v0.1.0 is current -> not available
	const stable = await checker.check({ includePrerelease: false });
	assert.equal(stable.latestVersion, '0.1.0');
	assert.equal(stable.latestPrerelease, false);
	assert.equal(stable.available, false);
	assert.equal(announced.length, 0);

	// Opting into pre-releases detects v0.1.1-beta.1 as available beta
	const beta = await checker.check({ includePrerelease: true });
	assert.equal(beta.latestVersion, '0.1.1-beta.1');
	assert.equal(beta.latestPrerelease, true);
	assert.equal(beta.available, true);
	assert.equal(beta.releaseUrl, 'https://github.com/victornpb/EnderWire/releases/tag/v0.1.1-beta.1');
	assert.equal(announced.length, 1);

	// Gateway integration: pushes update status to owner WebSocket and supports manual check + disable
	const server = createGateway({
		password: 'owner',
		updateVersion: '0.0.108',
		updateFetch: mockFetch,
		bridge: async () => ({ status: 200, body: fixture() }),
		stream: async (path, send, signal) => {
			if (path === '/events') send(fixture());
			await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = `http://127.0.0.1:${server.address().port}`;

	const updates = [];
	const remote = createRemote({ baseUrl: base, password: 'owner' });
	t.after(() => remote.close());
	await remote.connect({ onUpdate: value => updates.push(structuredClone(value)) });

	const checked = await remote.checkUpdates();
	assert.equal(checked.available, true);
	assert.equal(checked.latestVersion, '0.1.0');
	assert.equal(checked.latestPrerelease, false);
	assert.equal(updates.at(-1).latestVersion, '0.1.0');

	// Opting into beta via global settings triggers a fresh check and finds v0.1.1-beta.1
	await remote.saveSettings({ includePrerelease: true });
	for (let i = 0; i < 40 && updates.at(-1)?.latestVersion !== '0.1.1-beta.1'; i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	assert.equal(updates.at(-1).latestVersion, '0.1.1-beta.1');
	assert.equal(updates.at(-1).latestPrerelease, true);

	// Disabling checkForUpdates clears available status
	await remote.saveSettings({ checkForUpdates: false });
	assert.equal(server.updateChecker.snapshot().available, false);
});
