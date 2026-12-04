import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.js';
import { createSellService } from '../src/server/api/sell-service.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSellPreferences } from '../src/server/api/sell-preferences.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';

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

test('old directive hotbar settings migrate to the global setting on restore', () => {
	const saved = {
		settings: { total: 18, borrow: true, inspect: false },
		directives: [
			{ id: 'disabled', enabled: false, form: { hotbarMode: 'swap', stackSize: 64 } },
			{ id: 'enabled', enabled: true, form: { hotbarMode: 'empty', stackSize: 1 } }
		]
	};
	const status = createSellService({ preferences: { read: () => saved } }).snapshot();
	assert.deepEqual(status.settings, { ...saved.settings, hotbarMode: 'empty' });
	assert.deepEqual(status.directives.map(item => item.form), [{ stackSize: 64 }, { stackSize: 1 }]);
});
