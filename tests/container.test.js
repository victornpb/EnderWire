import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reactive } from 'vue';
import { createContainerController } from '../src/server/app/src/container.js';

const initial = { connected: true, enabled: true, session: 'session', controlEpoch: 1, screen: { generation: 1, carried: { fingerprint: 'cursor-empty', count: 0 } } };
const gesture = { generation: 1, button: 'left', shift: false, control: false, doubleClick: false, path: [{ slot: 0, fingerprint: 'before' }] };
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

test('queued gestures rebase only their preceding gesture changes', async () => {
	let state = initial;
	const calls = [];
	let finishFirst;
	const remote = { action(snapshot, action, fields) { calls.push(structuredClone(fields)); return calls.length === 1 ? new Promise(resolve => { finishFirst = resolve; }) : Promise.resolve({ state, changes: [] }); } };
	const controller = createContainerController({ remote, getState: () => state, setState: next => { state = next; } });
	controller.enqueue(gesture);
	controller.enqueue(reactive({ ...gesture, path: [{ slot: 0, fingerprint: 'before' }, { slot: 1, fingerprint: 'listing-price' }] }));
	finishFirst({ state: { ...state, screen: { ...state.screen, carried: { fingerprint: 'cursor-diamond', count: 16 } } }, changes: [{ slot: 0, before: 'before', after: 'after' }], carriedChange: { before: 'cursor-empty', after: 'cursor-diamond' } });
	await pause();
	assert.equal(calls[1].path[0].fingerprint, 'after');
	assert.equal(calls[1].carriedFingerprint, 'cursor-diamond');
	assert.equal(calls[1].carriedCount, 16);
	assert.equal(calls[1].path[1].fingerprint, 'listing-price');
});

test('a new container cancels queued gestures before dispatch', async () => {
	let state = initial;
	let finishFirst;
	const errors = [];
	const calls = [];
	const controller = createContainerController({ remote: { action(snapshot, action, fields) { calls.push(fields); return new Promise(resolve => { finishFirst = resolve; }); } }, getState: () => state, setState: next => { state = next; }, onError: message => errors.push(message) });
	controller.enqueue(gesture); controller.enqueue(gesture);
	finishFirst({ state: { ...state, screen: { generation: 2 } }, changes: [] });
	await pause();
	assert.equal(calls.length, 1);
	assert.match(errors[0], /Container or controls changed/);
});

test('canceling ignores an already dispatched gesture response and drops unsent gestures', async () => {
	let finish;
	let updates = 0;
	let calls = 0;
	const controller = createContainerController({ remote: { action() { calls++; return new Promise(resolve => { finish = resolve; }); } }, getState: () => initial, setState: () => updates++ });
	controller.enqueue(gesture); controller.enqueue(gesture); controller.cancel();
	finish({ state: initial, changes: [] });
	await pause();
	assert.equal(calls, 1);
	assert.equal(updates, 0);
});

test('a fresh gesture queued after cancellation runs when the previous request finishes', async () => {
	let finish;
	let calls = 0;
	let updates = 0;
	const controller = createContainerController({ remote: { action() { calls++; return calls === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ state: initial, changes: [] }); } }, getState: () => initial, setState: () => updates++ });
	controller.enqueue(gesture);
	controller.cancel();
	controller.enqueue(gesture);
	finish({ state: initial, changes: [] });
	await pause();
	assert.equal(calls, 2);
	assert.equal(updates, 1);
});
