import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketDistributions, distributionBins, stackResaleEstimate } from '../src/server/shared/market-distribution.js';
import { createMarketStore } from '../src/server/api/market-store.js';
const item = (id, scanId, at, slot, quantity, price, variant = 'stone') => ({ id, scanId, observedAt: at, page: 1, slot, quantity, price, priceCents: price * 100, unitPrice: price / quantity, variant, name: 'Stone', itemId: 'minecraft:stone', details: [] });

test('distribution weights prices by units, separates variants and samples the latest scan', () => {
	const rows = [item('old', 'old', 1, 0, 64, 640), item('a', 'new', 2, 0, 1, 20), item('b', 'new', 2, 1, 9, 90), item('c', 'new', 2, 2, 1, 9000, 'enchanted')];
	const profiles = marketDistributions(rows); const profile = profiles.find(group => group.variant === 'stone');
	assert.equal(profiles.length, 2); assert.equal(profile.latest.units, 10); assert.equal(profile.latest.average, 11); assert.equal(profile.latest.median, 10);
	assert.equal(profile.latest.min, 10); assert.equal(profile.latest.max, 20); assert.equal(profile.all.units, 74); assert.equal(profile.scans, 2);
	assert.deepEqual(profile.latest.sizes.map(size => size.quantity), [1, 9]);
});

test('refreshed slots are sampled once, preserving identical offers in separate slots', () => {
	const profile = marketDistributions([item('a', 's', 1, 0, 64, 64), item('b', 's', 2, 0, 64, 128), item('c', 's', 2, 1, 64, 128)])[0];
	assert.equal(profile.latest.observations, 2); assert.equal(profile.latest.units, 128); assert.equal(profile.latest.min, 2); assert.equal(profile.all.observations, 3);
	for (const logarithmic of [true, false]) { const bins = distributionBins(profile.all.levels, logarithmic); assert.equal(bins.reduce((sum, bin) => sum + bin.units, 0), 192); assert.equal(bins.reduce((sum, bin) => sum + bin.observations, 0), 3); }
	assert.equal(distributionBins(profile.latest.levels).length, 1);
});

test('history distribution covers all matching records beyond the individual row limit', async () => {
	const store = createMarketStore();
	store.add(Array.from({ length: 1100 }, (_, index) => ({ ...item('row' + index, 'scan', 1, index, 1, index + 1), page: Math.floor(index / 45) + 1 })));
	const history = await store.history({ query: 'stone', details: '', stackSize: null, variant: null, scanId: null, from: 0, to: 10, limit: 1 });
	assert.equal(history.observations.length, 1); assert.equal(history.distributions[0].all.observations, 1100); assert.equal(history.distributions[0].latest.average, 550.5);
});


test('single and bulk prices remain separate and split estimates account for costs and leftovers', () => {
	const sizes = marketDistributions([item('single1', 's', 1, 0, 1, 20), item('single2', 's', 1, 1, 1, 24), item('bulk', 's', 1, 2, 64, 64), item('sixteen', 's', 1, 3, 16, 32)])[0].latest.sizes;
	assert.equal(sizes.find(size => size.quantity === 1).median, 22);
	assert.equal(sizes.find(size => size.quantity === 64).median, 1);
	assert.equal(sizes.find(size => size.quantity === 16).median, 2);
	const trends = marketDistributions([item('s1', 'a', 1, 0, 1, 20), item('s2', 'b', 2, 0, 1, 24), item('bulk1', 'b', 2, 1, 64, 64)])[0].quantityTrends;
	assert.deepEqual(trends.find(group => group.quantity === 1).scans.map(scan => scan.median), [20, 24]);
	assert.equal(trends.find(group => group.quantity === 64).scans[0].median, 1);
	const split = stackResaleEstimate(sizes, 64, 1, 2);
	assert.equal(split.purchase, 64); assert.equal(split.listings, 64); assert.equal(split.gross, 1408); assert.equal(split.margin, 1315.84);
	assert.equal(stackResaleEstimate(sizes, 1, 64, 2), null);
	assert.throws(() => stackResaleEstimate(sizes, 64, 1, NaN), /costs/);
	const remainder = stackResaleEstimate([{ quantity: 64, min: 1, median: 1 }, { quantity: 9, min: 2, median: 2 }], 64, 9, 0);
	assert.equal(remainder.listings, 7); assert.equal(remainder.remainder, 1); assert.equal(remainder.gross, 126);
});
