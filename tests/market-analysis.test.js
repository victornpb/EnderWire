import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceStats, summarizeMarket, marketDeal, groupMarketRows } from '../src/server/shared/market-analysis.js';
import { marketPeriodBounds, marketPeriods } from '../src/server/shared/market-period.js';
import { createMarketStore } from '../src/server/api/market-store.js';

const row = (id, scanId, price, observedAt, variant = 'stone') => ({ id, scanId, variant, name: 'Stone', itemId: 'minecraft:stone', details: [], iconUrl: '', price, priceCents: price * 100, quantity: 10, unitPrice: price / 10, observedAt });

test('quartiles, grouping and scan-weighted baselines retain quantities and separate variants', () => {
	const rows = [row('a', 'first', 100, 100), row('b', 'first', 100, 101), row('c', 'second', 200, 200), row('d', 'third', 60, 300), row('e', 'third', 999, 300, 'enchanted')];
	const groups = summarizeMarket(rows); const stone = groups.find(item => item.variant === 'stone');
	assert.equal(stone.baseline, 15); assert.equal(stone.discount, 60); assert.equal(stone.scanCount, 3);
	assert.equal(marketDeal(rows[3], stone, 2).margin, 87); assert.equal(marketDeal(rows[3], stone, 2).discount, 60);
	assert.equal(marketDeal(rows[0], stone, 2), null);
	assert.equal(marketDeal(rows[4], groups.find(item => item.variant === 'enchanted'), 2), null);
	const grouped = groupMarketRows(rows); assert.equal(grouped.length, 4); assert.equal(grouped[0].occurrences, 2); assert.equal(grouped[0].quantity, 10);
	assert.deepEqual(priceStats([1, 2, 3, 4]), { min: 1, lower: 1.75, median: 2.5, upper: 3.25, max: 4 });
});

test('periods use exact rolling minutes and local calendar days including yesterday', () => {
	const now = new Date(2026, 11, 1, 13, 24).getTime();
	assert.deepEqual(marketPeriodBounds('5m', now), { from: now - 300000, to: now });
	assert.deepEqual(marketPeriodBounds('today', now), { from: new Date(2026, 11, 1).getTime(), to: now });
	assert.deepEqual(marketPeriodBounds('yesterday', now), { from: new Date(2026, 10, 30).getTime(), to: new Date(2026, 11, 1).getTime() - 1 });
	assert.deepEqual(marketPeriodBounds('custom', now, '2026-11-30T10:00', '2026-12-01T12:00'), { from: new Date(2026, 10, 30, 10).getTime(), to: new Date(2026, 11, 1, 12).getTime() });
	assert.throws(() => marketPeriodBounds('custom', now, '', ''), /Choose both/);
	assert.throws(() => marketPeriodBounds('custom', now, '2026-12-01T10:00', '2026-11-30T10:00'), /follow/);
	assert.ok(marketPeriods.length >= 16);
});

test('catalog discovers stored variants and history filters variant and inclusive timestamps', async () => {
	const store = createMarketStore(); store.add([row('a', 'first', 100, 100), row('b', 'second', 200, 200), row('c', 'second', 300, 200, 'enchanted')]);
	const catalog = await store.catalog({ query: 'stone', search: 'stone', from: 100, to: 200 });
	assert.equal(catalog.total, 2); assert.equal(catalog.observations, 3);
	const history = await store.history({ query: 'stone', stackSize: null, details: '', variant: 'enchanted', scanId: null, from: 200, to: 200, limit: 1000 });
	assert.equal(history.observations.length, 1); assert.equal(history.observations[0].id, 'c');
	assert.equal((await store.catalog({ query: 'stone', search: '', from: 201, to: 300 })).total, 0);
});
