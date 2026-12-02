import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRemote, validateSteps } from '../app/src/remote.js';

const state = { connected: true, enabled: true, session: 'session', controlEpoch: 2, revision: 'r1', screen: { title: 'Auction House', slots: [{ slot: 0, itemId: 'minecraft:stone', name: 'Stone', count: 64, tooltip: ['Stone', 'Price: 100'], fingerprint: 'item1' }] } };
const step = { action: 'click-slot', screen: 'Auction House', slot: 0, mode: 'left', expect: { itemId: 'minecraft:stone', name: 'Stone', count: 64, tooltip: ['Stone', 'Price: 100'] } };

function client(getState, calls) {
	return createRemote({ password: 'test', async fetchImpl(url, options) {
		if (url.endsWith('/state')) return Response.json(getState());
		calls.push(JSON.parse(options.body));
		return Response.json({ ok: true });
	} });
}

test('script refuses changed price before issuing a click', async () => {
	const changed = structuredClone(state);
	changed.screen.slots[0].tooltip[1] = 'Price: 10000';
	const calls = [];
	await assert.rejects(client(() => changed, calls).run([step]), /does not match/);
	assert.equal(calls.length, 0);
});

test('script stops on a new player session', async () => {
	let reads = 0;
	const calls = [];
	const remote = client(() => ({ ...state, session: ++reads === 1 ? 'session' : 'other' }), calls);
	await assert.rejects(remote.run([step]), /connection or controls changed/);
	assert.equal(calls.length, 0);
});

test('stop epoch cancels a running sequence even if controls were enabled again', async () => {
	let reads = 0;
	const calls = [];
	const remote = client(() => ({ ...state, controlEpoch: ++reads === 1 ? 2 : 3 }), calls);
	await assert.rejects(remote.run([step]), /connection or controls changed/);
	assert.equal(calls.length, 0);
});

test('action keeps the reviewed revision and creates a unique request id', async () => {
	const calls = [];
	await client(() => state, calls).action(state, 'chat', { text: 'hello', revision: 'override', session: 'override' });
	assert.equal(calls[0].revision, 'r1');
	assert.equal(calls[0].session, 'session');
	assert.match(calls[0].id, /^[a-f0-9-]{36}$/);
});

test('an aborted wait dispatches no later actions', async () => {
	const calls = [];
	const controller = new AbortController();
	const promise = client(() => state, calls).run([{ action: 'wait', ms: 5000 }, { action: 'chat', text: 'hello' }], { signal: controller.signal });
	setTimeout(() => controller.abort(), 10);
	await assert.rejects(promise, { name: 'AbortError' });
	assert.equal(calls.length, 0);
});

test('script bounds and item guards reject malformed sequences', () => {
	assert.throws(() => validateSteps([]), /1-100/);
	assert.throws(() => validateSteps(Array(101).fill({ action: 'wait', ms: 1 })), /1-100/);
	assert.throws(() => validateSteps([{ action: 'wait', ms: '1000' }]), /integer/);
	assert.throws(() => validateSteps([{ ...step, expect: { name: 'Stone' } }]), /expect/);
});

test('a malformed later action prevents the entire sequence from starting', async () => {
	const calls = [];
	await assert.rejects(client(() => state, calls).run([{ action: 'chat', text: 'valid' }, { action: 'command', text: '/invalid' }]), /leading slash/);
	assert.equal(calls.length, 0);
});
