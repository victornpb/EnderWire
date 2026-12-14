import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGateway } from '../src/server/api/server.js';

function sampleLayout(x = 0.02) {
	return {
		stick: { x, y: 0.65, width: 0.1875, height: 0.3, unit: 'ratio' },
		jump: { x: 0.875, y: 0.7, width: 0.125, height: 0.1333, unit: 'ratio' },
		sneak: { x: 0.875, y: 0.9, width: 0.125, height: 0.1, unit: 'ratio' },
		sprint: { x: 0.729, y: 0.9, width: 0.125, height: 0.1, unit: 'ratio' },
		attack: { x: 0.729, y: 0.533, width: 0.125, height: 0.1667, unit: 'ratio' },
		use: { x: 0.875, y: 0.533, width: 0.125, height: 0.1667, unit: 'ratio' }
	};
}

test('touch layouts stay separate for desktop/mobile and portrait/landscape and migrate legacy files', async t => {
	const legacy = sampleLayout(0.12);
	let persisted = { portrait: legacy, landscape: null };
	const touchLayoutPreferences = {
		read: () => persisted,
		save: value => { persisted = structuredClone(value); }
	};
	const server = createGateway({
		password: 'owner',
		touchLayoutPreferences,
		bridge: async () => ({ status: 200, body: {} }),
		stream: async (_path, _send, signal) => { await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); }
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = `http://127.0.0.1:${server.address().port}`;
	const headers = { 'X-Password': 'owner', 'Content-Type': 'application/json' };

	// Legacy portrait layout migrates into mobile.portrait, leaving desktop slots empty
	const initial = await (await fetch(base + '/api/touch-layouts', { headers })).json();
	assert.deepEqual(initial, {
		desktop: { portrait: null, landscape: null },
		mobile: { portrait: legacy, landscape: null }
	});

	// Save each slot independently without overwriting others
	const desktopLandscape = sampleLayout(0.31);
	const desktopPortrait = sampleLayout(0.42);
	const mobileLandscape = sampleLayout(0.55);

	let res = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'desktop', orientation: 'landscape', layout: desktopLandscape }) });
	assert.equal(res.status, 200);
	res = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'desktop', orientation: 'portrait', layout: desktopPortrait }) });
	assert.equal(res.status, 200);
	res = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'mobile', orientation: 'landscape', layout: mobileLandscape }) });
	assert.equal(res.status, 200);

	const saved = await res.json();
	assert.deepEqual(saved, {
		desktop: { portrait: desktopPortrait, landscape: desktopLandscape },
		mobile: { portrait: legacy, landscape: mobileLandscape }
	});

	// Resetting one slot leaves the other 3 intact
	res = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'desktop', orientation: 'landscape', layout: null }) });
	assert.equal(res.status, 200);
	assert.deepEqual(await res.json(), {
		desktop: { portrait: desktopPortrait, landscape: null },
		mobile: { portrait: legacy, landscape: mobileLandscape }
	});

	// Rejects invalid device or orientation
	const badDevice = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'tablet', orientation: 'portrait', layout: null }) });
	assert.equal(badDevice.status, 400);
	const badOrientation = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'desktop', orientation: 'square', layout: null }) });
	assert.equal(badOrientation.status, 400);

	// Saves per-layout options (transparency & margin) without clobbering button layouts
	res = await fetch(base + '/api/touch-layouts', { method: 'POST', headers, body: JSON.stringify({ device: 'mobile', orientation: 'landscape', options: { transparency: 50, margin: 20 } }) });
	assert.equal(res.status, 200);
	const withOptions = await res.json();
	assert.deepEqual(withOptions.mobile.landscape, mobileLandscape);
	assert.deepEqual(withOptions.options.mobile.landscape, { transparency: 50, margin: 20 });
	assert.equal(withOptions.options.desktop.landscape, null);
});
