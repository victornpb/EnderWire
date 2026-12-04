import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStackAssembly } from '../src/server/api/stack-plan.js';

function inventory(counts, emptySlots = 36 - counts.length) {
	return [...counts, ...Array(emptySlots).fill(0)].map((count, index) => ({ index, count, itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'], maxStackSize: 64 }));
}
const target = count => ({ itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'], count, maxStackSize: 64 });
function replay(items, steps) {
	const counts = items.map(item => item.count); let carried = 0;
	for (const step of steps) {
		assert.equal(counts[step.index], step.countBefore); assert.equal(carried, step.cursorBefore);
		if (!carried) {
			const amount = step.button === 1 ? Math.ceil(counts[step.index] / 2) : counts[step.index];
			counts[step.index] -= amount; carried = amount;
		} else {
			const amount = Math.min(carried, 64 - counts[step.index], step.button === 1 ? 1 : carried);
			counts[step.index] += amount; carried -= amount;
		}
		assert.equal(counts[step.index], step.countAfter); assert.equal(carried, step.cursorAfter);
		assert.ok(counts.every(count => count >= 0 && count <= 64));
	}
	assert.equal(carried, 0);
	assert.equal(counts.reduce((sum, count) => sum + count, 0), items.reduce((sum, item) => sum + item.count, 0));
	return counts;
}

test('49 plus half of 30 creates 64 and leaves 15 in two clicks', async () => {
	const items = inventory([49, 30]); const steps = await planStackAssembly(items, target(64));
	assert.equal(steps.length, 2); assert.equal(steps[0].button, 1);
	assert.deepEqual(replay(items, steps).filter(Boolean).sort((a, b) => a - b), [15, 64]);
});

test('exact pairs and native halves avoid individual placement', async () => {
	for (const [counts, desired, clicks] of [[[30, 34], 64, 2], [[64], 32, 2], [[64], 16, 4], [[49], 24, 2], [[64], 49, 5]]) {
		const items = inventory(counts); const steps = await planStackAssembly(items, target(desired));
		assert.ok(steps.length <= clicks); assert.ok(replay(items, steps).includes(desired));
	}
});

test('every smaller stack size can be split from 64 while preserving all items', async () => {
	for (let desired = 1; desired < 64; desired++) {
		const items = inventory([64]); const steps = await planStackAssembly(items, target(desired));
		assert.ok(replay(items, steps).includes(desired)); assert.ok(steps.length <= 12);
	}
});

test('an exact multi-stack combination and repeated bulk packing preserve leftovers', async () => {
	const items = inventory([20, 9, 3, 49]);
	assert.ok(replay(items, await planStackAssembly(items, target(32))).includes(32));
	const piles = inventory([19, 17, 16, 15, 14, 13, 12]);
	for (let attempts = 0; !piles.some(item => item.count === 64); attempts++) {
		assert.ok(attempts < 10);
		const counts = replay(piles, await planStackAssembly(piles, target(64)));
		for (const item of piles) item.count = counts[item.index];
	}
});

function minimumClicks(counts, desired, capacity) {
	const queue = [{ counts, cursor: 0, depth: 0 }]; const seen = new Set([counts.join(',') + ':0']);
	for (let head = 0; head < queue.length; head++) {
		const state = queue[head]; if (!state.cursor && state.counts.includes(desired)) return state.depth;
		for (let index = 0; index < counts.length; index++) for (const button of [0, 1]) {
			const after = [...state.counts]; let cursor = state.cursor;
			if (!cursor) { const take = button ? Math.ceil(after[index] / 2) : after[index]; after[index] -= take; cursor = take; }
			else { const put = Math.min(cursor, capacity - after[index], button ? 1 : cursor); after[index] += put; cursor -= put; }
			const key = after.join(',') + ':' + cursor;
			if (!seen.has(key)) { seen.add(key); queue.push({ counts: after, cursor, depth: state.depth + 1 }); }
		}
	}
	return null;
}

test('global search matches an independent exhaustive minimum-click oracle', async () => {
	for (let left = 1; left <= 6; left++) for (let right = 1; right <= 6; right++) for (let desired = 1; desired <= 6; desired++) {
		if (left === desired || right === desired || left + right < desired) continue;
		const counts = [left, right, 0];
		const items = inventory(counts, 0).map(item => ({ ...item, maxStackSize: 6 }));
		const plan = await planStackAssembly(items, { ...target(desired), maxStackSize: 6 });
		assert.equal(plan.length, minimumClicks(counts, desired, 6), JSON.stringify({ counts, desired }));
	}
});

test('global search uses stacks outside the initial small working set', async () => {
	const items = inventory([63, 61, 59, 49, 30]);
	const plan = await planStackAssembly(items, target(64));
	assert.equal(plan.length, 2);
	assert.ok(replay(items, plan).includes(64));
});

test('planning honours cancellation and never modifies the input inventory', async () => {
	const items = inventory([49, 30]); const before = structuredClone(items);
	const controller = new AbortController(); controller.abort();
	await assert.rejects(planStackAssembly(items, target(64), { signal: controller.signal }), error => error.name === 'AbortError');
	assert.deepEqual(items, before);
});

test('minimum-click results also match exhaustive search when many piles must be combined', async () => {
	for (const [counts, desired, capacity] of [[[1, 1, 1, 1, 1, 1, 0], 6, 6], [[2, 2, 2, 1, 0], 6, 6], [[3, 3, 1, 0], 6, 6], [[2, 2, 2, 2, 0], 7, 8]]) {
		const items = inventory(counts, 0).map(item => ({ ...item, maxStackSize: capacity }));
		const plan = await planStackAssembly(items, { ...target(desired), maxStackSize: capacity });
		assert.equal(plan.length, minimumClicks(counts, desired, capacity), JSON.stringify({ counts, desired }));
	}
});
