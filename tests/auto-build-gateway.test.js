import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createGateway } from '../src/server/api/server.js';
import { fixture } from './fixture.js';

test('gateway starts Auto Build in single-player, supplies a request, and sends native stop', async t => {
	const state = fixture();
	Object.assign(state, { enabled: true, multiplayer: false, sequence: 1, autoBuild: { active: false } });
	delete state.serverAddress;
	state.capabilities.actions.push('auto-build');
	Object.assign(state.screen, { gameplay: true, interactive: false });
	const actions = [];
	let emit = () => {};
	const server = createGateway({
		password: 'owner',
		bridge: async (path, method, body) => {
			if (path === '/action' && body.action === 'auto-build') {
				actions.push(body);
				if (body.operation === 'start') state.autoBuild = {
					active: true, phase: 'materials', materialsRequest: 7, missingItem: 'minecraft:diamond', missingCount: 16
				};
				if (body.operation === 'materials-unavailable') {
					if (body.policy === 'pause') Object.assign(state.autoBuild, { phase: 'paused', paused: true });
					else state.autoBuild = { active: true, phase: 'building', skippedBlocks: 1 };
				}
				if (body.operation === 'resume') Object.assign(state.autoBuild, { phase: 'materials', paused: false, materialsRequest: 8 });
				if (body.operation === 'materials-ready') state.autoBuild = { active: true, phase: 'building' };
				if (body.operation === 'stop') state.autoBuild = { active: false, phase: 'idle' };
				state.sequence++;
				emit(structuredClone(state));
				return { status: 200, body: { state: structuredClone(state) } };
			}
			return { status: 200, body: structuredClone(state) };
		},
		stream: async (path, send, signal) => {
			if (path === '/events') { emit = send; emit(structuredClone(state)); }
			if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = 'http://127.0.0.1:' + server.address().port;
	const headers = { 'X-Password': 'owner', 'Content-Type': 'application/json' };
	const post = (path, body) => fetch(base + '/api/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
	const autoBuild = operation => post('action', { action: 'auto-build', operation });
	async function until(predicate) {
		const deadline = Date.now() + 4000;
		while (!predicate() && Date.now() < deadline) await delay(25);
		assert.ok(predicate());
	}
	assert.equal((await autoBuild('start')).status, 409);
	assert.equal((await post('settings', { autoBuildEnabled: true, autoBuildSkipLava: false })).status, 200);
	assert.equal((await autoBuild('start')).status, 200);
	await until(() => actions.some(action => action.operation === 'materials-ready'));
	assert.deepEqual(actions[0].settings, {
		strictLayers: false, removeWrong: false, removeExtra: false, autoTool: true,
		groupingRadius: 5, maxWalkBetweenPlacements: 3, skipWater: true, skipLava: false, allowGive: false, collectChests: false,
		collectOrders: false, buyAuction: false, stashInventory: false, fillContainers: false, ignoreItems: [] });
	assert.equal(actions[1].materialsRequest, 7);
	assert.equal((await autoBuild('stop')).status, 200);
	await until(() => actions.some(action => action.operation === 'stop'));
	assert.equal(state.autoBuild.active, false);

	state.inventory[0].count = 0;
	assert.equal((await post('settings', { autoBuildIgnoreItems: ['minecraft:dirt', 'bad id', 'minecraft:dirt'] })).status, 200);
	assert.equal((await post('settings', { autoBuildExcludeBuyItems: ['minecraft:obsidian'] })).status, 200);
	assert.equal((await post('settings', { autoBuildIgnoreItems: 'nope' })).status, 400);
	assert.equal((await autoBuild('start')).status, 200);
	await until(() => state.autoBuild.paused === true);
	assert.equal(actions.findLast(action => action.operation === 'materials-unavailable').policy, 'pause');
	assert.deepEqual(actions.findLast(action => action.operation === 'start').settings.ignoreItems, ['minecraft:dirt']);
	assert.equal((await post('settings', { autoBuildStrictLayers: true, autoBuildRemoveWrong: true,
		autoBuildRemoveExtra: true, autoBuildAutoTool: false })).status, 200);
	state.inventory[0].count = 16;
	assert.equal((await autoBuild('resume')).status, 200);
	await until(() => actions.some(action => action.operation === 'materials-ready' && action.materialsRequest === 8));
	const resumed = actions.findLast(action => action.operation === 'resume').settings;
	assert.equal(resumed.strictLayers, true);
	assert.equal(resumed.removeWrong, true);
	assert.equal(resumed.removeExtra, true);
	assert.equal(resumed.autoTool, false);
	assert.deepEqual(resumed.ignoreItems, ['minecraft:dirt']);
	const savedSettings = await (await fetch(base + '/api/settings', { headers })).json();
	assert.deepEqual(savedSettings.autoBuildIgnoreItems, ['minecraft:dirt']);
	assert.deepEqual(savedSettings.autoBuildExcludeBuyItems, ['minecraft:obsidian']);
	assert.equal((await autoBuild('stop')).status, 200);

	state.inventory[0].count = 0;
	assert.equal((await post('settings', { autoBuildMissingMaterials: 'skip' })).status, 200);
	assert.equal((await autoBuild('start')).status, 200);
	await until(() => state.autoBuild.skippedBlocks === 1);
	assert.equal(actions.findLast(action => action.operation === 'materials-unavailable').policy, 'skip');
	assert.equal(state.autoBuild.active, true);
	assert.equal((await autoBuild('stop')).status, 200);
});

test('Auto Build debug endpoint validates owner queries and forwards options', async t => {
	const state = fixture();
	const calls = [];
	const server = createGateway({
		password: 'owner',
		bridge: async (path, method, body) => {
			calls.push({ path, method, body });
			return { status: 200, body: { received: body } };
		},
		stream: async (_path, _send, signal) => {
			if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = 'http://127.0.0.1:' + server.address().port;
	const get = (query = '', headers = {}) => fetch(base + '/api/auto-build/debug' + query, { headers });
	const owner = { 'X-Password': 'owner' };
	const options = '?center=player&radius=4&history=20&steps=3&planOffset=10&planLimit=50&probe=-1,2,3&inventory=1';
	const unauthorized = await get(options, { Cookie: 'enderwire_session=invalid' });
	assert.equal(unauthorized.status, 401);
	assert.equal(unauthorized.headers.get('cache-control'), 'no-store');
	assert.equal((await get(options, owner)).status, 200);
	assert.deepEqual(calls.at(-1), {
		path: '/auto-build/debug', method: 'POST',
		body: { center: 'player', radius: 4, history: 20, steps: 3, planOffset: 10, planLimit: 50, probe: '-1,2,3', inventory: true }
	});
	for (const query of ['?unknown=1', '?radius=7', '?radius=1&radius=2', '?probe=1,2', '?inventory=2']) {
		assert.equal((await get(query, owner)).status, 400, query);
	}
	const method = await fetch(base + '/api/auto-build/debug', {
		method: 'POST', headers: { ...owner, 'Content-Type': 'application/json' }, body: '{}'
	});
	assert.equal(method.status, 405);
	assert.equal(method.headers.get('cache-control'), 'no-store');
	assert.equal(calls.length, 1);
});

test('retry-target, replan, and step require Auto Build to be paused', async t => {
	const state = fixture();
	Object.assign(state, { enabled: true, multiplayer: false, sequence: 1, autoBuild: { active: true, phase: 'building', paused: false } });
	delete state.serverAddress;
	state.capabilities.actions.push('auto-build');
	const actions = [];
	const server = createGateway({
		password: 'owner',
		bridge: async (path, method, body) => {
			if (path === '/state') return { status: 200, body: structuredClone(state) };
			if (path === '/action' && body.action === 'auto-build') {
				actions.push(body);
				return { status: 200, body: { state: structuredClone(state) } };
			}
			return { status: 200, body: structuredClone(state) };
		},
		stream: async (_path, _send, signal) => {
			if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = 'http://127.0.0.1:' + server.address().port;
	const headers = { 'X-Password': 'owner', 'Content-Type': 'application/json' };
	const post = operation => fetch(base + '/api/action', { method: 'POST', headers, body: JSON.stringify({ action: 'auto-build', operation }) });
	for (const operation of ['retry-target', 'replan', 'step']) assert.equal((await post(operation)).status, 409, operation);
	assert.equal(actions.length, 0);
	state.autoBuild.paused = true;
	state.autoBuild.phase = 'paused';
	for (const operation of ['retry-target', 'replan', 'step']) assert.equal((await post(operation)).status, 200, operation);
	assert.deepEqual(actions.map(action => action.operation), ['retry-target', 'replan', 'step']);
});
