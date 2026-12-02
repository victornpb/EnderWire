import { fixture } from './fixture.js';

export function createOrderGame({ state = fixture(), delivered = 128, returnToParent = false } = {}) {
	const calls = []; const delays = []; const listeners = new Set();
	let available = delivered;
	const empty = () => ({ itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: 'empty' });
	const deepslate = count => ({ itemId: 'minecraft:deepslate', name: 'Deepslate', count, maxStackSize: 64, tooltip: ['Deepslate', '~$ ' + count * 13], fingerprint: 'deepslate-' + count, iconKey: 'deepslate' });
	function menu(title, refresh = false) {
		const generation = (state.screen.generation || 0) + (refresh ? 0 : 1);
		const slots = Array.from({ length: 90 }, (_, slot) => ({ ...empty(), slot, active: true, playerInventory: slot >= 54, x: 8 + slot % 9 * 18, y: 18 + Math.floor(slot / 9) * 18 }));
		for (let slot = 54; slot < 90; slot++) {
			const local = slot - 54; const index = local < 27 ? local + 9 : local - 27;
			Object.assign(slots[slot], state.inventory[index], { slot, inventoryIndex: index, playerInventory: true });
		}
		function put(slot, itemId, name, tooltip) { Object.assign(slots[slot], { itemId, name, count: 1, tooltip, fingerprint: name + tooltip.join('|') }); }
		if (title === 'Orders (Page 1)') put(51, 'minecraft:chest', 'Your Orders', ['Your Orders', 'Click to view']);
		if (title === 'Orders -> Your Orders') {
			put(0, 'minecraft:deepslate', 'Deepslate', ['Deepslate', '0/10K Delivered']);
			put(1, 'minecraft:dirt', 'Dirt', ['Dirt', '1K/10K Delivered']);
			put(2, 'minecraft:deepslate', 'Deepslate', ['Deepslate', '128/10K Delivered', ...(available ? [] : ['Empty'])]);
			put(16, 'minecraft:gray_stained_glass_pane', 'New Order', ['New Order', 'Click to create new order']);
			put(51, 'minecraft:chest', 'Your Orders', ['Your Orders', 'Click to view']);
		}
		if (title === 'Orders -> Edit Order') {
			put(13, 'minecraft:red_terracotta', 'Cancel', ['Cancel', 'Click to cancel this order']);
			put(15, 'minecraft:chest', 'Collect', ['Collect', 'Click to collect items', ...(available ? ['Deepslate x64'] : ['Empty'])]);
		}
		if (title === 'Orders -> Collect Items') {
			if (available) Object.assign(slots[0], deepslate(Math.min(64, available)));
			put(51, 'minecraft:emerald', 'Sell', ['Sell', 'Click to sell this page']);
			put(52, 'minecraft:dropper', 'Drop', ['Drop', 'Click to drop this page']);
		}
		state.screen = { ...state.screen, title, generation, slots, interactive: true, inventory: title === 'Inventory', gameplay: false };
	}
	function publish() { state.sequence = (state.sequence || 0) + 1; for (const observer of listeners) observer(structuredClone(state)); }
	function apply(action, fields) {
		for (const entry of fields.expect || []) {
			const actual = entry.path.reduce((value, key) => value?.[key], state);
			if (JSON.stringify(actual) !== JSON.stringify(entry.value)) throw new Error('Mock precondition failed: ' + entry.path.join('.'));
		}
		calls.push({ action, ...structuredClone(fields), title: state.screen.title });
		if (action === 'command' && fields.text === 'order') menu('Orders (Page 1)');
		else if (action === 'command' && fields.text.startsWith('ah sell ')) {
			const held = state.inventory[state.player.selectedSlot]; const count = held.count; const name = held.name;
			state.inventory[state.player.selectedSlot] = { ...empty(), index: state.player.selectedSlot };
			state.chat.push({ id: state.chat.at(-1).id + 1, time: Date.now(), kind: 'system', text: 'You listed ' + count + ' ' + name + ' for $ 45K (+$ 900 tax)' });
		} else if (action === 'open-inventory') menu('Inventory');
		else if (action === 'select-hotbar') state.player.selectedSlot = fields.slot;
		else if (action === 'close-screen') {
			if (state.screen.carried.count) {
				const slot = state.inventory.find(item => item.index < 36 && !item.count);
				Object.assign(slot, state.screen.carried, { index: slot.index }); state.screen.carried = empty();
			}
			const parent = returnToParent && {
				'Orders -> Collect Items': 'Orders -> Edit Order',
				'Orders -> Edit Order': 'Orders -> Your Orders',
				'Orders -> Your Orders': 'Orders (Page 1)'
			}[state.screen.title];
			if (parent) menu(parent);
			else Object.assign(state.screen, { interactive: false, gameplay: true, inventory: true, title: 'Game', generation: state.screen.generation + 1 });
		} else if (action === 'container-input') {
			for (const click of fields.clicks) {
				const source = state.screen.slots[click.slot];
				if (state.screen.inventory && source.playerInventory && click.input === 'SWAP') {
					const index = source.inventoryIndex;
					const hotbar = click.button;
					const previous = state.inventory[hotbar];
					state.inventory[hotbar] = { ...state.inventory[index], index: hotbar };
					state.inventory[index] = { ...previous, index };
					menu(state.screen.title, true);
				} else if (source.playerInventory) {
					if (state.inventory[source.inventoryIndex].count || !state.screen.carried.count) throw new Error('Collection destination was not empty');
					state.inventory[source.inventoryIndex] = { ...state.screen.carried, index: source.inventoryIndex };
					state.screen.carried = empty(); menu(state.screen.title, true);
				} else if (source.name === 'Your Orders') menu('Orders -> Your Orders');
				else if (state.screen.title === 'Orders -> Your Orders' && source.slot === 2) menu('Orders -> Edit Order');
				else if (source.name === 'New Order') menu('Orders -> New Order');
				else if (source.name === 'Collect') menu('Orders -> Collect Items');
				else if (state.screen.title === 'Orders -> Collect Items' && source.slot < 45 && source.count) {
					state.screen.carried = { ...source }; available -= source.count; menu(state.screen.title, true);
				} else throw new Error('Unexpected order click: ' + source.name);
			}
		}
		publish(); return { ok: true, state: structuredClone(state) };
	}
	return { state, calls, delays, apply, publish, menu, remote: { async state() { return structuredClone(state); }, subscribe(observer) { listeners.add(observer); return () => listeners.delete(observer); }, async action(state, action, fields) { return apply(action, fields); } }, async sleep(ms, signal) { signal?.throwIfAborted(); delays.push(ms); } };
}
