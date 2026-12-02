import { readFileSync } from 'node:fs';
const diamond = 'data:image/png;base64,' + readFileSync(new URL('assets/diamond.png', import.meta.url)).toString('base64');
const pickaxe = 'data:image/png;base64,' + readFileSync(new URL('assets/netherite_pickaxe.png', import.meta.url)).toString('base64');
const preview = readFileSync(new URL('assets/preview.jpg', import.meta.url));

export function framePacket({ session = 'test-session', capturedAt = Date.now(), jpeg = preview } = {}) {
	const metadata = Buffer.from(JSON.stringify({ session, capturedAt }));
	const header = Buffer.alloc(4); header.writeUInt32BE(metadata.length);
	return Buffer.concat([header, metadata, jpeg]);
}

export function fixture() {
	const items = Array.from({ length: 43 }, (_, index) => ({ index, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: `empty${index}`, ...(index < 9 ? { hotbarIndex: index } : {}), ...(index < 36 ? { slot: index < 9 ? 54 + index : 27 + index - 9 } : {}) }));
	items[0] = { ...items[0], itemId: 'minecraft:diamond', name: 'Diamond', count: 16, tooltip: ['Diamond', 'minecraft:diamond'], fingerprint: 'diamond', iconKey: 'diamond' };
	items[9] = { ...items[9], itemId: 'minecraft:netherite_pickaxe', name: 'Netherite Pickaxe', count: 1, tooltip: ['Netherite Pickaxe', 'Efficiency V', 'Unbreaking III'], fingerprint: 'pickaxe', iconKey: 'pickaxe' };
	const slots = Array.from({ length: 63 }, (_, slot) => {
		const playerInventory = slot >= 27;
		const local = playerInventory ? slot - 27 : slot;
		const inventoryIndex = local < 27 ? local + 9 : local - 27;
		return { slot, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: `slot${slot}`, playerInventory, active: true, x: 8 + local % 9 * 18, y: playerInventory ? 85 + Math.floor(local / 9) * 18 + (local >= 27 ? 4 : 0) : 18 + Math.floor(local / 9) * 18, ...(playerInventory ? { inventoryIndex } : {}), ...(playerInventory && inventoryIndex < 9 ? { hotbarIndex: inventoryIndex } : {}) };
	});
	for (const item of items.filter(item => item.slot !== undefined)) Object.assign(slots[item.slot], item, { slot: item.slot });
	slots[0] = { ...slots[0], itemId: 'minecraft:diamond', name: 'Diamond', count: 16, tooltip: ['Diamond', 'Seller: Example', 'Price: $40,000', 'Click to inspect'], fingerprint: 'listing1', iconKey: 'diamond' };
	return {
		connected: true, serverAddress: 'donutsmp.net', session: 'test-session', revision: 'revision1', controlEpoch: 0, enabled: false, capturedAt: Date.now(), protocolVersion: 10, paused: false, multiplayer: true,
		capabilities: { version: 1, itemIdentity: 'native-stack-v1', guards: ['equals'], actions: ['chat', 'command', 'open-inventory', 'close-screen', 'pause-game', 'resume-game', 'select-hotbar', 'container-input', 'press-button', 'key-press', 'input'], bindings: ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint', 'attack', 'use'].map(name => ({ id: 'key.' + name, bound: true })) },
		icons: { diamond, pickaxe },
		scoreboard: { title: 'DonutSMP', lines: [{ text: 'Money: $1,250,000', value: '' }, { text: 'Shards: 384', value: '' }, { text: 'Playtime: 12h 30m', value: '' }] },
		player: { name: 'Player', health: 18, maxHealth: 20, food: 19, level: 42, xpProgress: 0.65, armor: 12, absorption: 4, air: 180, maxAir: 300, underwater: true, onFire: false, freezing: false, sprinting: false, sneaking: false, swimming: false, gliding: false, blocking: false, effects: [], x: 128.5, y: 64, z: -32, dimension: 'minecraft:overworld', selectedSlot: 0 },
		inventory: items.map(item => ({ ...item, stackKey: item.iconKey || '', maxStackSize: 64 })),
		inventoryTop: [[0, 154, 28, 'craft-result'], [1, 98, 18, 'craft-input'], [2, 116, 18, 'craft-input'], [3, 98, 36, 'craft-input'], [4, 116, 36, 'craft-input'], [5, 8, 8, 'head'], [6, 8, 26, 'chest'], [7, 8, 44, 'legs'], [8, 8, 62, 'feet'], [45, 77, 62, 'offhand']].map(([index, x, y, role]) => ({ index, x, y, role, itemId: 'minecraft:air', name: '', count: 0, tooltip: [], fingerprint: `top${index}` })),
		screen: { title: 'Auction House', generation: 1, interactive: true, gameplay: false, inventory: false, containerId: 1, stateId: 1, slots, buttons: [], carried: { name: '', count: 0, fingerprint: 'cursor-empty' } },
		chat: [{ id: 1, time: Date.now(), kind: 'system', text: 'Connected to your Minecraft session.' }, { id: 2, time: Date.now(), kind: 'chat', text: '<Player> Ready to play' }]
	};
}
