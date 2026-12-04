import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuctionHistory } from '../src/server/api/auction-history.js';
import { createSellPreferences } from '../src/server/api/sell-preferences.js';

test('a fresh auction history seeds portable bookmarks once', t => {
	const directory = mkdtempSync(join(tmpdir(), 'auction-history-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const path = join(directory, 'history.json');
	const open = () => createAuctionHistory(createSellPreferences(path));
	const seeded = open()({ operation: 'list' });

	assert.deepEqual(seeded.entries, []);
	assert.deepEqual(seeded.bookmarks.map(({ query, label }) => [query, label]), [
		['Ender Pearl', ''], ['Totem', ''], ['Cook', 'Cooked Food'], ['Plank', 'Wood Planks'],
		['Log', 'Wood Logs'], ['Iron Ingot', ''], ['glass', 'Glass'], ['Diamond Pickaxe', ''], ['Shard Pickaxe', '']
	]);
	const withIcons = seeded.bookmarks.filter(bookmark => bookmark.icon);
	assert.equal(withIcons.length, 6);
	for (const { icon } of withIcons) {
		assert.match(icon, /^data:image\/png;base64,/);
		assert.equal(Buffer.from(icon.split(',')[1], 'base64').toString('hex', 0, 8), '89504e470d0a1a0a');
	}

	const reopened = open();
	assert.deepEqual(reopened({ operation: 'list' }), seeded);
	const [first, second] = seeded.bookmarks;
	reopened({ operation: 'move-bookmark', id: second.id, targetId: first.id });
	assert.deepEqual(open()({ operation: 'list' }).bookmarks.slice(0, 2), [second, first]);
	reopened({ operation: 'label-bookmark', id: second.id, label: '  Cheap picks  ' });
	assert.deepEqual(open()({ operation: 'list' }).bookmarks[0], { ...second, label: 'Cheap picks' });
	reopened({ operation: 'label-bookmark', id: second.id, label: '   ' });
	assert.deepEqual(open()({ operation: 'list' }).bookmarks[0], { ...second, label: '' });
	for (const { id } of seeded.bookmarks) reopened({ operation: 'unbookmark', id });
	assert.deepEqual(open()({ operation: 'list' }).bookmarks, []);
});

test('recent searches keep the latest 20 and exclude bookmarked views', () => {
	const history = createAuctionHistory();
	const filters = { itemType: null, quantity: '', shulkers: false, enchantments: [], ranges: Object.fromEntries(
		['price', 'unitPrice', 'stackPrice', 'durability', 'selfDestruct'].map(key => [key, { min: '', max: '' }])
	) };
	const view = { sort: 'slot', visibility: 'hide', durabilityDisplay: 'percent', marketStats: false };
	for (let index = 0; index <= 20; index++) history({ operation: 'save', query: 'Search ' + index, filters, view });
	const { entries } = history({ operation: 'list' });
	assert.equal(entries.length, 20);
	assert.equal(entries.at(-1).query, 'Search 1');

	const search = { query: 'Search 20', filters, view };
	const saved = history({ operation: 'bookmark', ...search });
	assert.equal(saved.entries.length, 19);
	assert.equal(history({ operation: 'save', ...search }).entries.length, 19);
	assert.equal(history({ operation: 'save', ...search, filters: { ...filters, quantity: 64 } }).entries.length, 20);
	assert.deepEqual(history({ operation: 'clear' }), { entries: [], bookmarks: saved.bookmarks });
});
