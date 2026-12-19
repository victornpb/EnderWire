import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSellPreferences } from '../src/server/api/sell-preferences.js';
import { createSellAnalytics } from '../src/server/api/sell-analytics.js';

test('sell analytics preserves legacy directive totals without modifying sell-preferences.json', () => {
	const dir = mkdtempSync(join(tmpdir(), 'ew-analytics-'));
	try {
		const prefsPath = join(dir, 'sell-preferences.json');
		const analyticsPath = join(dir, 'sell-analytics.json');
		const seedData = {
			directives: [
				{ id: 'dir-cane', selection: { itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', iconKey: 'cane' } }
			],
			directiveTotals: {
				'dir-cane': { listed: 40, soldAmount: 1_000_000, collected: 0 }
			}
		};
		writeFileSync(prefsPath, JSON.stringify(seedData, null, '\t') + '\n');
		const beforeRaw = readFileSync(prefsPath, 'utf8');

		const prefs = createSellPreferences(prefsPath);
		const analytics = createSellAnalytics(analyticsPath, { sellPreferences: prefs });

		const allTime = analytics.query({ range: 'all' });
		assert.equal(allTime.includesLegacy, true);
		assert.equal(allTime.summary.revenue, 1_000_000);
		assert.equal(allTime.summary.listedCount, 40);
		assert.equal(allTime.items[0].name, 'Sugar Cane');

		// Original sell-preferences.json must remain byte-for-byte untouched
		assert.equal(readFileSync(prefsPath, 'utf8'), beforeRaw);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('sell analytics tracks sessions, listings, sales, time buckets, and persists across reload', () => {
	const dir = mkdtempSync(join(tmpdir(), 'ew-analytics-'));
	try {
		const analyticsPath = join(dir, 'sell-analytics.json');
		const analytics = createSellAnalytics(analyticsPath);
		const now = Date.now();
		const yesterday = now - 24 * 60 * 60 * 1000;

		analytics.startSession({ id: 'sess-1', startedAt: yesterday });
		analytics.recordEvent({ type: 'listed', time: yesterday + 1000, sessionId: 'sess-1', itemId: 'minecraft:totem_of_undying', name: 'Totem of Undying', count: 1, price: 15000 });
		analytics.recordEvent({ type: 'sold', time: yesterday + 60000, sessionId: 'sess-1', itemId: 'minecraft:totem_of_undying', name: 'Totem of Undying', count: 1, price: 15000, amount: 15000, buyer: 'Steve' });
		analytics.endSession('sess-1', { status: 'complete', endedAt: yesterday + 120000 });

		analytics.startSession({ id: 'sess-2', startedAt: now - 300000 });
		analytics.recordEvent({ type: 'listed', time: now - 240000, sessionId: 'sess-2', itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 64, price: 25000 });
		analytics.recordEvent({ type: 'listed', time: now - 230000, sessionId: 'sess-2', itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 64, price: 25000 });
		analytics.recordEvent({ type: 'sold', time: now - 120000, sessionId: 'sess-2', itemId: 'minecraft:sugar_cane', name: 'Sugar Cane', count: 64, price: 25000, amount: 25000, buyer: 'Alex' });

		// Reload from disk to verify persistence
		const reloaded = createSellAnalytics(analyticsPath);

		const latestSession = reloaded.query({ range: 'session', now });
		assert.equal(latestSession.selectedSessionId, 'sess-2');
		assert.equal(latestSession.summary.listedCount, 2);
		assert.equal(latestSession.summary.soldCount, 1);
		assert.equal(latestSession.summary.soldItems, 64);
		assert.equal(latestSession.summary.revenue, 25000);
		assert.equal(latestSession.summary.sellThroughPct, 50);

		const oldSession = reloaded.query({ range: 'session', sessionId: 'sess-1', now });
		assert.equal(oldSession.summary.revenue, 15000);
		assert.equal(oldSession.items[0].name, 'Totem of Undying');

		const today = reloaded.query({ range: 'today', now });
		assert.equal(today.summary.revenue, 25000);
		assert.ok(today.buckets.length >= 1);

		const week = reloaded.query({ range: '7d', now });
		assert.equal(week.summary.revenue, 40000);
		assert.equal(week.summary.soldCount, 2);
		assert.equal(week.items.length, 2);

		const filtered = reloaded.query({ range: '7d', itemId: 'minecraft:totem_of_undying', eventType: 'sold', now });
		assert.equal(filtered.summary.revenue, 15000);
		assert.equal(filtered.recentEvents.length, 1);
		assert.equal(filtered.recentEvents[0].buyer, 'Steve');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
