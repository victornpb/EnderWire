import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.js';
import { createSellService } from '../src/server/api/sell-service.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSellPreferences } from '../src/server/api/sell-preferences.js';
import { defaultSellTiming, parseSellDuration, restoreSellTiming, validateSellTiming } from '../src/server/shared/sell-timing.js';

test('delay inputs accept milliseconds and compound durations within the server limit', () => {
	for (const [input, ms] of [['1000', 1000], ['5s', 5000], ['3m', 180000], ['1h', 3600000], ['1h30m', 5400000], ['1m 5s 250ms', 65250]]) {
		assert.equal(parseSellDuration(input), ms);
		assert.equal(validateSellTiming({ ...defaultSellTiming, purchaseMs: ms, responseTimeoutMs: ms }).purchaseMs, ms);
	}
	for (const input of ['', '-1s', '1.5s', '5min', '1h30', '1s2s']) assert.ok(Number.isNaN(parseSellDuration(input)));
	assert.throws(() => validateSellTiming({ ...defaultSellTiming, purchaseMs: parseSellDuration('25h') }));
});

test('sell preferences survive recreating the server store and return independent snapshots', () => {
	const folder = mkdtempSync(join(tmpdir(), 'sell-preferences-'));
	try {
		const path = join(folder, 'settings.json');
		const store = createSellPreferences(path);
		const value = { form: { price: '15.3k', tax: 2, basis: 'after', stackSize: 64 }, timing: { ...defaultSellTiming, purchaseJitterMs: 15000 }, target: { itemId: 'minecraft:deepslate', count: 64, stackKey: 'native-id' } };
		assert.equal(store.read(), null); store.save(value);
		const restored = createSellPreferences(path);
		assert.deepEqual(restored.read(), value);
		const changed = restored.read(); changed.form.price = '1';
		assert.equal(restored.read().form.price, '15.3k');
	} finally { rmSync(folder, { recursive: true, force: true }); }
});

test('legacy menu timing restores to the current canonical timing fields', () => {
	const restored = restoreSellTiming({ menuMs: 11, menuJitterMs: 12, actionMs: 13, actionJitterMs: 14, listingMs: 15, listingJitterMs: 16, purchaseMs: 17, purchaseJitterMs: 18, responseTimeoutMs: 19 });
	assert.equal(restored.containerMs, 11); assert.equal(restored.containerJitterMs, 12);
	assert.equal(restored.closeMs, 11); assert.equal(restored.closeJitterMs, 12);
	assert.equal(restored.commandMs, 11); assert.equal(restored.commandJitterMs, 12);
	assert.equal(restored.actionMs, 13); assert.equal(restored.responseTimeoutMs, 19);
	assert.equal(Object.hasOwn(restored, 'menuMs'), false);
});

test('a stopped job restores for explicit Resume without automatically executing actions', async () => {
	const state = fixture(); state.enabled = true;
	const target = state.inventory[0];
	let saved = { target, form: { price: '15.3k', tax: 2, basis: 'after', stackSize: target.count }, timing: defaultSellTiming, lastJob: { id: randomUUID(), version: 40, session: state.session, phase: 'error', listed: 1, remaining: 1, error: 'previous timeout' } };
	let calls = 0;
	const service = createSellService({ preferences: { read: () => saved, save: value => { saved = value; } },
		async bridge() { calls++; return { status: 200, body: structuredClone(state) }; },
		channel() { return { subscribe() { return { close() {} }; } }; },
		async run(options) { assert.equal(options.initialListed, 1); assert.equal(options.recoverCarried, true); options.onProgress({ phase: 'complete', listed: 2 }); }
	});
	assert.equal(service.snapshot().running, false); assert.equal(service.snapshot().listed, 1); assert.equal(calls, 0);
	await service.resume({ id: randomUUID(), jobId: service.snapshot().id }); await service.settled();
	assert.equal(service.snapshot().listed, 2); assert.equal(saved.lastJob, null);
});

test('stopped directive counters remain cumulative after service restart', () => {
	const selection = { itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate'], maxStackSize: 64 };
	const saved = {
		directives: [{ id: 'deepslate', enabled: true, selection, form: { price: '15.3k', tax: 2, basis: 'after', stackSize: 64 }, slots: 2 }],
		settings: { total: 6, borrow: false, inspect: false, hotbarMode: 'swap' },
		lastJob: {
			id: randomUUID(), version: 40, phase: 'stopped', directiveStatus: {
				deepslate: { phase: 'ready', reason: '', listed: 17, remaining: 4, collected: 3, slotsCollected: 2, soldAmount: 260100 }
			}
		}
	};
	const status = createSellService({ preferences: { read: () => saved } }).snapshot();
	assert.deepEqual(status.directiveStatus.deepslate, saved.lastJob.directiveStatus.deepslate);
});

test('old directive hotbar settings migrate to the global setting on restore', () => {
	const saved = {
		settings: { total: 18, borrow: true, inspect: false },
		directives: [
			{ id: 'disabled', enabled: false, form: { hotbarMode: 'swap', stackSize: 64 } },
			{ id: 'enabled', enabled: true, form: { hotbarMode: 'empty', stackSize: 1 } }
		]
	};
	const status = createSellService({ preferences: { read: () => saved } }).snapshot();
	assert.deepEqual(status.settings, { total: 18, borrow: true, inspectOnStart: false, inspectOnRelist: false, inspectOnMismatch: false, hotbarMode: 'empty' });
	assert.deepEqual(status.directives.map(item => item.form), [{ stackSize: 64 }, { stackSize: 1 }]);
});

test('legacy inspect setting migrates to inspectOnStart and inspectOnRelist on restore', () => {
	const saved = {
		settings: { total: 12, borrow: false, inspect: true, hotbarMode: 'swap' },
		directives: [{ id: 'deepslate', enabled: true, form: { stackSize: 64 } }]
	};
	const status = createSellService({ preferences: { read: () => saved } }).snapshot();
	assert.deepEqual(status.settings, { total: 12, borrow: false, inspectOnStart: true, inspectOnRelist: true, inspectOnMismatch: false, hotbarMode: 'swap' });
});
