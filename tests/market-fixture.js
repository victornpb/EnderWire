import { fixture } from './fixture.js';
import { auctionSorts } from '../src/server/shared/market.js';

export function marketItem(name, itemId, count, price, details = []) { return { name, itemId, count, tooltip: [name, ...details, '$ ' + price], fingerprint: JSON.stringify([name, count, price, details]), iconKey: 'diamond', stackKey: 'native-components' }; }
export function createMarketGame({ state = fixture(), pages = [[marketItem('Deepslate', 'minecraft:deepslate', 64, '1.8K'), marketItem('Cobbled Deepslate', 'minecraft:cobbled_deepslate', 64, '800'), marketItem('Deepslate', 'minecraft:deepslate', 1, '100')], [marketItem('Deepslate', 'minecraft:deepslate', 16, '320'), marketItem('Deepslate', 'minecraft:deepslate', 64, '1.6K')]], sort = 'recently-listed', stuck = false } = {}) {
	state.enabled = true; Object.assign(state.screen, { interactive: false, inventory: true, gameplay: true, carried: { count: 0 } });
	const calls = []; const listeners = new Set(); let currentPage = 1; let sorting = sort;
	function menu(page) {
		currentPage = page;
		const slots = Array.from({ length: 90 }, (_, slot) => ({ slot, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: 'empty', playerInventory: slot >= 54 }));
		for (const [slot, item] of (pages[page - 1] || []).entries()) Object.assign(slots[slot], structuredClone(item));
		const filter = { name: 'Filter', itemId: 'minecraft:hopper', count: 1, tooltip: ['Filter', 'Click to change', '', ...auctionSorts.map(option => '\u25aa ' + option.label)], tooltipRich: [[], [], [], ...auctionSorts.map(option => [{ text: '\u25aa ' + option.label, color: sorting === option.id ? '#ffffff' : '#555555' }])], fingerprint: sorting };
		Object.assign(slots[47], filter);
		Object.assign(slots[53], { name: 'Next page', itemId: 'minecraft:arrow', count: 1, tooltip: ['Next page', 'Click to view next page'], fingerprint: 'next' });
		Object.assign(state.screen, { title: 'Auction (Page ' + page + ')', generation: state.screen.generation + 1, interactive: true, inventory: false, gameplay: false, slots });
	}
	function publish() { state.sequence = (state.sequence || 0) + 1; for (const listener of listeners) listener(structuredClone(state)); }
	async function bridge(path, method, body) {
		if (path === '/action') {
			for (const assertion of body.expect || []) if (JSON.stringify(assertion.path.reduce((v, key) => v?.[key], state)) !== JSON.stringify(assertion.value)) throw new Error('Mock auction precondition failed: ' + assertion.path.join('.'));
			calls.push({ ...structuredClone(body), time: Date.now() });
			if (body.action === 'close-screen') Object.assign(state.screen, { interactive: false, gameplay: true, inventory: true });
			else if (body.action === 'command' && body.text.startsWith('ah ')) menu(1);
			else if (body.action === 'container-input') {
				const click = body.clicks[0];
				if (click.slot === 47) { sorting = auctionSorts[(auctionSorts.findIndex(option => option.id === sorting) + 1) % auctionSorts.length].id; menu(1); }
				else if (click.slot === 53) { if (!stuck && currentPage < pages.length) menu(currentPage + 1); }
				else throw new Error('Market must never click a listing');
			} else throw new Error('Unexpected market action: ' + body.action);
		}
		if (path === '/stop') { state.enabled = false; state.controlEpoch++; }
		if (path === '/enable') state.enabled = true;
		publish(); return { status: 200, body: path === '/state' ? structuredClone(state) : { ok: true, state: structuredClone(state) } };
	}
	return { state, calls, bridge, publish, channel() { return { subscribe(listener) { listeners.add(listener); listener(structuredClone(state)); return { close() { listeners.delete(listener); } }; } }; }, async stream(path, onData, signal) { listeners.add(onData); onData(structuredClone(state)); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); listeners.delete(onData); } };
}
