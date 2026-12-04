import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareAction } from '../src/server/api/actions.js';

const gesture = { action: 'container-interact', generation: 4, carriedFingerprint: 'empty', carriedCount: 0, button: 'left', shift: false, doubleClick: false, path: [{ slot: 3, fingerprint: 'diamond' }] };

test('Node translates desktop gestures to native inputs and exact snapshot guards', () => {
	const pickup = prepareAction(gesture);
	assert.equal(pickup.action, 'container-input');
	assert.deepEqual(pickup.clicks, [{ slot: 3, button: 0, input: 'PICKUP' }]);
	assert.deepEqual(pickup.expect, [
		{ path: ['screen', 'generation'], value: 4 },
		{ path: ['screen', 'interactive'], value: true },
		{ path: ['screen', 'carried', 'fingerprint'], value: 'empty' },
		{ path: ['screen', 'carried', 'count'], value: 0 },
		{ path: ['screen', 'slots', 3, 'fingerprint'], value: 'diamond' }
	]);
	assert.equal(prepareAction({ ...gesture, button: 'right' }).clicks[0].button, 1);
	assert.equal(prepareAction({ ...gesture, shift: true }).clicks[0].input, 'QUICK_MOVE');
	assert.equal(prepareAction({ ...gesture, carriedCount: 16, doubleClick: true }).clicks[0].input, 'PICKUP_ALL');
	assert.deepEqual(prepareAction({ ...gesture, path: [{ slot: -1 }] }).clicks, []);
	assert.deepEqual(prepareAction({ ...gesture, path: [{ slot: -999 }] }).clicks, []);
	assert.equal(prepareAction({ ...gesture, carriedCount: 1, path: [{ slot: -999 }] }).clicks[0].slot, -999);
});

test('a drag after a recent click distributes instead of collecting all matching items', () => {
	const result = prepareAction({ ...gesture, carriedCount: 16, doubleClick: true, path: [3, 4].map(slot => ({ slot, fingerprint: 'stack' })) });
	assert.deepEqual(result.clicks.map(click => click.input), ['QUICK_CRAFT', 'QUICK_CRAFT', 'QUICK_CRAFT', 'QUICK_CRAFT']);
});

test('drag distributes with native quick-craft start, unique additions and finish', () => {
	const result = prepareAction({ ...gesture, carriedCount: 16, button: 'right', path: [3, 4, 3, 5, -1].map(slot => ({ slot, fingerprint: 'stack' })) });
	assert.deepEqual(result.clicks, [
		{ slot: -999, button: 4, input: 'QUICK_CRAFT' },
		{ slot: 3, button: 5, input: 'QUICK_CRAFT' },
		{ slot: 4, button: 5, input: 'QUICK_CRAFT' },
		{ slot: 5, button: 5, input: 'QUICK_CRAFT' },
		{ slot: -999, button: 6, input: 'QUICK_CRAFT' }
	]);
});

test('keyboard and slot clicks use the same generic interface', () => {
	assert.deepEqual(prepareAction({ ...gesture, action: 'container-key', key: 'hotbar', hotbarSlot: 8 }).clicks, [{ slot: 3, button: 8, input: 'SWAP' }]);
	assert.deepEqual(prepareAction({ ...gesture, action: 'container-key', key: 'drop', control: true }).clicks, [{ slot: 3, button: 1, input: 'THROW' }]);
	assert.throws(() => prepareAction({ ...gesture, carriedCount: 1, action: 'container-key', key: 'drop', control: false }));
	const click = prepareAction({ action: 'click-slot', slot: 3, fingerprint: 'item', revision: 'reviewed', mode: 'quick-move' });
	assert.deepEqual(click.clicks, [{ slot: 3, button: 0, input: 'QUICK_MOVE' }]);
	assert.deepEqual(click.expect[0], { path: ['revision'], value: 'reviewed' });
	const raw = { action: 'command', text: 'example', expect: [{ path: ['player', 'selectedSlot'], value: 4 }] };
	assert.equal(prepareAction(raw), raw);
});
