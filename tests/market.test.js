import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { marketMatches, sortMarket } from '../src/server/shared/market.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';
import { parseMarketListing } from '../src/server/api/market-listing.js';
import { createMarketService } from '../src/server/api/market-service.js';
import { createMarketStore } from '../src/server/api/market-store.js';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { createMarketGame, marketItem } from './market-fixture.js';
const form = { query: 'deepslate', pages: 2, stackSize: null, details: '', auctionSort: 'lowest-price' };
const timing = { ...defaultSellTiming, containerMs: 0, containerJitterMs: 0, navigationMs: 0, navigationJitterMs: 0, closeMs: 0, closeJitterMs: 0, commandMs: 0, commandJitterMs: 0, responseTimeoutMs: 100 };
function parse(item, at = 1) { return parseMarketListing({ ...item, slot: 0, playerInventory: false }, { scanId: 'scan', page: 1, observedAt: at }); }
const historyFilter = { query: 'deepslate', stackSize: null, details: '', from: 0, to: Number.MAX_SAFE_INTEGER, limit: 1000, scanId: null, variant: null };

test('market parses actual Donut prices, preserves variants and filters exact types and optional quantities', () => {
	const row = parse(marketItem('Deepslate', 'minecraft:deepslate', 64, '1.8K'));
	assert.equal(row.price, 1800); assert.equal(row.unitPrice, 28.125); assert.equal(row.priceResolution, 100); assert.equal(row.approximate, true);
	assert.equal(marketMatches(row, form), true);
	assert.equal(marketMatches(row, { ...form, stackSize: 1 }), false);
	assert.equal(marketMatches(parse(marketItem('Cobbled Deepslate', 'minecraft:cobbled_deepslate', 64, '20')), form), false);
	assert.equal(parse(marketItem('Expensive', 'minecraft:stone', 1, '1T')).price, 1000000000000);
	assert.equal(parse(marketItem('Item', 'minecraft:stone', 1, '1,234.50')).price, 1234.5);
	assert.throws(() => parse(marketItem('Bad', 'minecraft:stone', 1, '1K garbage')), /Unsupported/);
	const enchanted = parse(marketItem('Netherite Pickaxe', 'minecraft:netherite_pickaxe', 1, '9K', ['Efficiency 5', 'Mending']));
	assert.equal(marketMatches(enchanted, { ...form, query: 'netherite_pickaxe', details: 'efficiency 5\nMending' }), true);
	assert.equal(marketMatches(enchanted, { ...form, query: 'netherite pickaxe', details: 'Efficiency 4' }), false);
	assert.notEqual(enchanted.variant, parse(marketItem('Netherite Pickaxe', 'minecraft:netherite_pickaxe', 1, '9K', ['Efficiency 4', 'Mending'])).variant);
	assert.equal(row.variant, parse(marketItem('Deepslate', 'minecraft:deepslate', 16, '4K')).variant);
});

test('scan selects requested auction sorting, browses pages and stores every listing while returning only matches', async () => {
	const game = createMarketGame(); const store = createMarketStore(); const waits = [];
	const market = createMarketService({ ...game, store, sleep: async ms => { waits.push(ms); }, random: () => 0.5 });
	await market.start({ id: randomUUID(), form, timing: { ...timing, navigationMs: 10, navigationJitterMs: 10 } }); await market.settled();
	const job = market.snapshot();
	assert.equal(job.phase, 'complete'); assert.equal(job.page, 2); assert.equal(job.observed, 5); assert.equal(job.results.length, 4); assert.equal(job.actualSort, 'lowest-price');
	assert.ok(waits.filter(ms => ms > 0).every(ms => ms === 15)); assert.equal(job.countdown, null);
	assert.deepEqual(sortMarket(job.results, 'unit-price', 'asc').map(row => row.unitPrice), [20, 25, 28.125, 100]);
	assert.equal((await store.history({ ...historyFilter, query: 'cobbled deepslate' })).observations.length, 1);
	assert.equal(game.state.screen.gameplay, true);
	assert.ok(game.calls.filter(call => call.clicks).every(call => [47, 53].includes(call.clicks[0].slot)));
});

test('identical listings on successive numbered pages remain separate observations', async () => {
	const item = marketItem('Deepslate', 'minecraft:deepslate', 64, '1K');
	const game = createMarketGame({ pages: [[item], [item]] }); const market = createMarketService({ ...game });
	await market.start({ id: randomUUID(), form: { ...form, query: 'minecraft:deepslate' }, timing }); await market.settled();
	assert.equal(game.calls.find(call => call.action === 'command').text, 'ah deepslate');
	assert.equal(market.snapshot().results.length, 2); assert.equal(market.snapshot().page, 2);
});

test('last-page timeout completes without rereading or retrying the page', async () => {
	const game = createMarketGame({ stuck: true }); const market = createMarketService({ ...game });
	await market.start({ id: randomUUID(), form, timing }); await market.settled();
	assert.equal(market.snapshot().reason, 'end'); assert.equal(market.snapshot().page, 1);
	assert.equal(game.calls.filter(call => call.clicks?.[0].slot === 53).length, 1);
});

test('Stop cancels the command delay without navigating further', async () => {
	const game = createMarketGame(); const market = createMarketService({ ...game });
	await market.start({ id: randomUUID(), form, timing: { ...timing, commandMs: 5000 } });
	market.cancel(); await market.settled();
	assert.equal(market.snapshot().phase, 'stopped'); assert.equal(market.snapshot().running, false); assert.equal(game.calls.length, 0);
});

test('durable observations, icons and latest scan survive restart and support timestamp filters', async t => {
	const directory = mkdtempSync(join(tmpdir(), 'market-')); t.after(() => rmSync(directory, { recursive: true, force: true }));
	const game = createMarketGame(); const store = createMarketStore(directory); const market = createMarketService({ ...game, store });
	await market.start({ id: randomUUID(), form, timing }); await market.settled();
	const restoredStore = createMarketStore(directory); const restored = createMarketService({ ...game, store: restoredStore });
	assert.equal(restored.snapshot().phase, 'complete'); assert.equal(restored.active(), false);
	const history = await restoredStore.history({ ...historyFilter, limit: 1 });
	assert.equal(history.observations.length, 1); assert.equal(history.matched, 4); assert.equal(history.truncated, true);
	assert.ok(restoredStore.readIcon(history.observations[0].iconUrl.split('/').at(-1).slice(0, -4)).length > 0);
	assert.equal((await restoredStore.history({ ...historyFilter, to: 1 })).observations.length, 0);
	store.save({ ...market.snapshot(), running: true, phase: 'scanning' });
	assert.equal(createMarketService({ ...game, store: createMarketStore(directory) }).snapshot().phase, 'stopped');
});

test('Market SDK pushes status, excludes inventory jobs and provides history after reconnect', async t => {
	const game = createMarketGame(); const server = createGateway({ password: 'foobar', bridge: game.bridge, stream: game.stream });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const remote = createRemote({ baseUrl: `http://127.0.0.1:${server.address().port}`, password: 'foobar' });
	t.after(async () => { remote.close(); await server.dispatch('stop', {}); await server.market.settled(); server.closeSockets(); server.closeAllConnections(); server.close(); });
	let pushed; await remote.connect({ onMarket(value) { pushed = value; } });
	await remote.startMarket(form, { ...timing, commandMs: 5 });
	assert.equal((await server.dispatch('sell-start', {})).status, 409);
	assert.equal((await server.dispatch('orders-collect', {})).status, 409);
	assert.equal((await server.dispatch('action', { action: 'command', text: 'order' })).status, 409);
	await server.market.settled(); await remote.marketStatus();
	assert.equal(pushed.phase, 'complete'); assert.equal(pushed.results.length, 4);
	assert.equal((await remote.marketHistory(historyFilter)).observations.length, 4);
});

test('switching servers interrupts an active market search before the next action', async () => {
	const game = createMarketGame();
	const market = createMarketService({ ...game });
	await market.start({ id: randomUUID(), form, timing: { ...timing, commandMs: 5000 } });
	assert.equal(game.calls.length, 0);
	game.state.serverAddress = 'example.org';
	game.state.session = 'other-session';
	game.publish();
	await market.settled();
	assert.equal(market.snapshot().phase, 'error');
	assert.equal(game.calls.length, 0);
});
