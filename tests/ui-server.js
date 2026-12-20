import { createMarketStore } from '../src/server/api/market-store.js';
import { createMarketGame } from './market-fixture.js';
import { createOrderGame } from './order-fixture.js';
import { defaultAuctionSlots } from '../src/server/shared/auction.js';
import { defaultSellTiming } from '../src/server/shared/sell-timing.js';
import { createJournal } from '../src/server/api/journal.js';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createGateway } from '../src/server/api/server.js';
import { fixture, framePacket } from './fixture.js';

process.env.ENDERWIRE_APP_DIR = resolve('.temp/server-stage/app');

let state = fixture();
let ordersGame; let marketGame;
const auction = { full: false, calls: [], playerSlots: null };
function auctionMenu(title, slots) {
	Object.assign(state.screen, { title, slots, interactive: true, inventory: false, gameplay: false, generation: state.screen.generation + 1 });
}

const subscribers = new Map();
const marketStore = createMarketStore();
const journal = createJournal();
const server = createGateway({ marketStore, journal, password: 'foobar', async bridge(path, method, body) {
	if (path === '/enable') state.enabled = true;
	if (path === '/stop') { state.enabled = false; state.controlEpoch++; }
	if (path === '/action' && marketGame) { const result = await marketGame.bridge(path, method, body); for (const subscriber of subscribers.get('/events') || []) subscriber(structuredClone(state)); return result; }
	if (path === '/action' && ordersGame) { const result = ordersGame.apply(body.action, body); state.sequence = (state.sequence || 0) + 1; for (const subscriber of subscribers.get('/events') || []) subscriber(structuredClone(state)); return { status: 200, body: result }; }
	if (path === '/action' && body.action === 'chat') state.chat.push({ id: state.chat.length + 1, time: Date.now(), kind: 'chat', text: body.text });
	if (path === '/action' && body.action === 'pause-game') state.paused = true;
	if (path === '/action' && body.action === 'resume-game') state.paused = false;
	if (path === '/action' && body.action === 'select-hotbar') state.player.selectedSlot = body.slot;
	if (path === '/action') {
		auction.calls.push({ ...body, time: Date.now() });
		if (body.action === 'auto-build' && body.operation === 'start') {
			state.autoBuild = { active: true, phase: 'building', status: 'Building Y=64', completed: 8, total: 20,
				target: { x: 129, y: 64, z: -32 }, steps: [{ text: 'Verified stone at 128, 64, -32.', at: Date.now() }],
				materials: {
					total: [{ itemId: 'minecraft:stone', count: 12 }, { itemId: 'minecraft:diamond', count: 8 }],
					layers: [
						{ y: 64, materials: [{ itemId: 'minecraft:stone', count: 12 }] },
						{ y: 65, materials: [{ itemId: 'minecraft:diamond', count: 8 }] }
					]
				} };
		}
		if (body.action === 'auto-build' && body.operation === 'pause')
			Object.assign(state.autoBuild, { paused: true, phase: 'paused', status: 'Paused.' });
		if (body.action === 'auto-build' && body.operation === 'resume')
			Object.assign(state.autoBuild, { paused: false, phase: 'building', status: 'Resumed.' });
		if (body.action === 'auto-build' && body.operation === 'stop')
			Object.assign(state.autoBuild, { active: false, phase: 'idle', status: 'Stopped.' });
		if (body.action === 'open-inventory') Object.assign(state.screen, { interactive: true, inventory: true, gameplay: false, generation: state.screen.generation + 1 });
		if (body.action === 'close-screen' && auction.playerSlots) {
			Object.assign(state.screen, { title: 'Game', slots: auction.playerSlots });
			auction.playerSlots = null;
		}
		if (body.action === 'close-screen') Object.assign(state.screen, { interactive: false, inventory: true, gameplay: true, generation: state.screen.generation + 1 });
		if (body.action === 'container-input') {
			for (const entry of body.expect || []) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
			const click = body.clicks[0];
			if (auction.playerSlots && state.screen.title === 'Auction House') {
				assert.equal(click.slot, 0);
				auctionMenu('Your Items', [
					{ ...state.inventory[9], slot: 0 },
					{ slot: 1, itemId: 'minecraft:gray_stained_glass_pane', name: 'List', count: 1, tooltip: ['List', 'Click to sell an item'] }
				]);
			} else {
				const sourceIndex = state.screen.slots[click.slot].inventoryIndex;
				const source = state.inventory[sourceIndex]; const destination = state.inventory[click.button];
				state.inventory[click.button] = { ...source, index: click.button, hotbarIndex: click.button };
				state.inventory[sourceIndex] = { ...destination, index: sourceIndex };
			}
		}
		if (body.action === 'command') {
			for (const entry of body.expect || []) assert.deepEqual(entry.path.reduce((value, key) => value?.[key], state), entry.value);
			if (body.text === 'ah') {
				auction.playerSlots = state.screen.slots;
				auctionMenu('Auction House', [{ slot: 0, itemId: 'minecraft:chest', name: 'Your Items', count: 1, fingerprint: 'your-items' }]);
			} else if (auction.full) state.chat.push({ id: state.chat.at(-1).id + 1, time: Date.now(), kind: 'system', text: 'You have too many listed items' });
			else { Object.assign(state.inventory[state.player.selectedSlot], { count: 0, fingerprint: 'empty', name: '', itemId: 'minecraft:air' }); state.chat.push({ id: state.chat.at(-1).id + 1, time: Date.now(), kind: 'system', text: 'You listed 64 Deepslate for $ 45K (+$ 900 tax)' }); }
		}
	}
	if (path === '/stop') auction.calls.push({ action: 'stop', time: Date.now() });
	if (path === '/preview') return { status: 200, body: { ok: true } };
	if (path === '/action' && body.action === 'container-input') state.screen.stateId++;
	state.capturedAt = Date.now();
	state.sequence = (state.sequence || 0) + 1;
	for (const subscriber of subscribers.get('/events') || []) subscriber(structuredClone(state));
	return { status: 200, body: path === '/state' ? structuredClone(state) : { ok: true, state: structuredClone(state), changes: [] } };
}, async stream(path, onData, signal) {
	if (!subscribers.has(path)) subscribers.set(path, new Set());
	subscribers.get(path).add(onData);
	if (path === '/events') onData(structuredClone(state));
	else onData(framePacket({ session: state.session }));
	await new Promise(resolve => signal.addEventListener('abort', () => { subscribers.get(path).delete(onData); resolve(); }, { once: true }));
} });
const handler = server.listeners('request')[0];
server.removeAllListeners('request');
await server.sell.configure({ directives: [], settings: { ...defaultAuctionSlots }, timing: { ...defaultSellTiming } });
server.on('request', async (request, response) => {
	if (request.url !== '/__fixture') { handler(request, response); return; }
	if (request.method === 'POST') {
		const chunks = []; for await (const chunk of request) chunks.push(chunk);
		const body = JSON.parse(Buffer.concat(chunks));
		if (body.state) {
			const resetSettings = body.state.session !== state.session;
			await server.dispatch('stop', {}); await Promise.all([server.sell.settled(), server.orders.settled(), server.market.settled(), server.autoBuild.cancel()]); ordersGame = null; marketGame = null; state = body.state; journal.chat(state); auction.calls.length = 0; auction.playerSlots = null;
			if (resetSettings) {
				server.settings.update({ autoSellEnabled: false, autoBuildEnabled: false, autoBuildSkipWater: true, autoBuildSkipLava: true, autoBuildAllowGive: false, autoBuildContainers: [], autoBuildAuctionRules: [], guestEnabled: false, guestPassword: '', guestStreamEnabled: true, ipProtection: { cooldownEnabled: true, cooldownMaxAttempts: 3, cooldownSeconds: 60, autoBlockEnabled: true, autoBlockAttempts: 5, autoBlockMinutes: 60 } });
				await server.sell.configure({ directives: [], settings: { ...defaultAuctionSlots }, timing: { ...defaultSellTiming } });
				for (const item of server.ipGuard.snapshot().blocked) server.ipGuard.unblock(item.ip);
				for (const item of server.ipGuard.snapshot().cooldowns) server.ipGuard.unblock(item.ip);
			}
		}
		if (body.settings) server.settings.update(body.settings);
		if (body.marketRows) marketStore.add(body.marketRows);
		if (body.marketMode) marketGame = createMarketGame({ state });
		if (body.ordersMode) ordersGame = createOrderGame({ state, delivered: body.delivered ?? 128 });
		if (typeof body.full === 'boolean') auction.full = body.full;
		if (body.chat) { state.chat.push({ id: state.chat.at(-1).id + 1, time: Date.now(), kind: 'system', text: body.chat }); journal.chat(state); }
		state.sequence = (state.sequence || 0) + 1;
		for (const subscriber of subscribers.get('/events') || []) subscriber(structuredClone(state));
	}
	response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ state, settings: server.settings.snapshot(), calls: marketGame ? marketGame.calls : ordersGame ? ordersGame.calls : auction.calls, market: server.market.snapshot(), orders: server.orders.snapshot(), job: server.sell.snapshot() }));
});
server.listen(3101, '127.0.0.1');
