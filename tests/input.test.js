import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputController } from '../src/server/app/src/remote.js';

const state = { connected: true, enabled: true, session: 'session', controlEpoch: 1 };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('native keyboard forwarding requires a tracked press for repeat and release', async t => {
	const calls = [];
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(...(fields.keyboard ?? [])); } }, getState: () => state });
	t.after(() => input.close());
	const key = action => input.key({ scan: 26, action, modifiers: 0, text: action ? 'w' : '' });
	key(-1);
	key(0);
	assert.deepEqual(calls, []);
	key(1);
	key(1);
	key(-1);
	key(0);
	key(-1);
	await pause(20);
	assert.deepEqual(calls.map(event => event.action), [1, -1, 0]);
});

test('releasing a held control sends a newer empty update after an in-flight request', async () => {
	const calls = [];
	let resolveFirst;
	const remote = { input(snapshot, fields) { calls.push(fields); return calls.length === 1 ? new Promise(resolve => { resolveFirst = resolve; }) : Promise.resolve({ ok: true }); } };
	const input = createInputController({ remote, getState: () => state });
	input.set('forward', true);
	assert.deepEqual(calls[0].controls, ['key.forward']);
	input.release();
	assert.equal(calls.length, 1);
	resolveFirst();
	await pause(20);
	assert.deepEqual(calls[1].controls, []);
	assert.ok(calls[1].sequence > calls[0].sequence);
	assert.equal(calls[1].controller, calls[0].controller);
	assert.equal(calls[0].leaseMs, 350);
	input.close();
});

test('held input renews, then stops renewing after release', async () => {
	const calls = [];
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(fields); } }, getState: () => state });
	input.set('use', true);
	await pause(180);
	assert.ok(calls.length >= 2);
	input.release();
	await pause(20);
	const count = calls.length;
	assert.deepEqual(calls.at(-1).controls, []);
	await pause(180);
	assert.equal(calls.length, count);
	input.close();
});

test('a changed control epoch prevents further held input from being renewed', async () => {
	const current = { ...state };
	const calls = [];
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(fields); } }, getState: () => current });
	input.set('forward', true);
	current.controlEpoch++;
	await pause(180);
	assert.equal(calls.length, 1);
	input.close();
});

test('invalid controls and nonfinite look values never reach the mod', () => {
	const calls = [];
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(fields); } }, getState: () => state });
	assert.throws(() => input.set('fly', true), /Invalid input/);
	assert.throws(() => input.look(NaN, 0), /finite/);
	assert.equal(calls.length, 0);
	input.close();
});

test('continuous mouse movement is flushed while the pointer keeps moving', async t => {
	const calls = [];
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(fields); } }, getState: () => state });
	const timer = setInterval(() => input.look(1, 1), 10);
	t.after(() => { clearInterval(timer); input.close(); });
	input.set('forward', true);
	await pause(90);
	assert.ok(calls.some(call => call.yawDelta > 0 && call.controls.includes('key.forward')));
	await pause(90);
	assert.ok(calls.filter(call => call.yawDelta > 0).length >= 2);
	clearInterval(timer);
	input.release(); await pause(20);
	assert.deepEqual(calls.at(-1).controls, []);
});

test('mouse movement keeps sending while earlier replies are delayed', async t => {
	const calls = [];
	const replies = [];
	const remote = { input(snapshot, fields) {
		calls.push(fields);
		return new Promise(resolve => replies.push(resolve));
	} };
	const input = createInputController({ remote, getState: () => state });
	t.after(() => { input.close(); for (const reply of replies) reply(); });
	input.look(3, 1);
	await pause(65);
	input.look(4, 2);
	await pause(65);
	assert.deepEqual(calls.map(call => [call.sequence, call.yawDelta, call.pitchDelta]), [[0, 3, 1], [1, 4, 2]]);
});

test('a future registered key binding works without another SDK control enum', async () => {
	const calls = [];
	const current = { ...state, capabilities: { bindings: [{ id: 'example.new.binding', bound: true }] } };
	const input = createInputController({ remote: { async input(snapshot, fields) { calls.push(fields); } }, getState: () => current });
	input.set('example.new.binding', true);
	assert.deepEqual(calls[0].controls, ['example.new.binding']);
	input.close(); await pause(20);
	assert.deepEqual(calls.at(-1).controls, []);
});
