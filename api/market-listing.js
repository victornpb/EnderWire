import { auctionSorts } from '../shared/market.js';
import { createHash, randomUUID } from 'node:crypto';

export function marketPage(screen) {
	if (!screen.interactive || screen.inventory) return null;
	const match = /^Auction \(Page (\d+)\)$/.exec(screen.title);
	return match ? Number(match[1]) : null;
}

export function parseMarketListing(item, { scanId, page, observedAt, iconUrl = '' }) {
	if (item.playerInventory || item.slot >= 45 || !item.count) return null;
	const priceLines = item.tooltip.filter(line => line.startsWith('$ '));
	if (priceLines.length !== 1) return null;
	const rawPrice = priceLines[0].slice(2).trim();
	const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*([KMBT]?)$/i.exec(rawPrice);
	if (!match) throw new Error('Unsupported auction price: ' + rawPrice);
	const multiplier = { '': 1n, K: 1000n, M: 1000000n, B: 1000000000n, T: 1000000000000n }[match[3].toUpperCase()];
	const cents = (BigInt(match[1].replaceAll(',', '')) * 100n + BigInt((match[2] || '').padEnd(2, '0'))) * multiplier;
	if (cents <= 0 || cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Auction price is outside the supported range');
	if (!Number.isInteger(item.count) || item.count < 1 || item.count > 99) throw new Error('Invalid auction quantity');
	const details = item.tooltip.slice(1).filter(line => line && !line.startsWith('$ ') && !line.startsWith('~$ '));
	const variant = createHash('sha256').update(JSON.stringify([item.itemId, item.name, details])).digest('hex');
	const price = Number(cents) / 100;
	return { schema: 1, id: randomUUID(), scanId, observedAt, page, slot: item.slot, itemId: item.itemId, name: item.name, quantity: item.count, price, priceCents: Number(cents), unitPrice: price / item.count, rawPrice, priceResolution: Number(multiplier) / 10 ** (match[2] || '').length, approximate: Boolean(match[3]), details, tooltip: [...item.tooltip], ...(item.tooltipRich?.length ? { tooltipRich: item.tooltipRich } : {}), variant, stackKey: item.stackKey || '', fingerprint: item.fingerprint, iconUrl };
}


export function auctionSorting(screen) {
	const button = screen.slots.find(item => !item.playerInventory && item.slot === 47 && item.name === 'Filter' && item.itemId === 'minecraft:hopper');
	if (!button) throw new Error('Auction sorting control is unavailable');
	const active = auctionSorts.filter(sort => {
		const index = button.tooltip.indexOf('\u25aa ' + sort.label);
		return index >= 0 && button.tooltipRich[index]?.some(segment => segment.text === '\u25aa ' + sort.label && segment.color === '#ffffff');
	});
	if (active.length !== 1) throw new Error('Cannot read the auction sorting selection');
	return { button, sort: active[0].id };
}


export function recordMarketPage(state, store, { scanId, source, observedAt = Date.now() }) {
	const page = marketPage(state.screen);
	if (page === null) throw new Error('Only auction listing pages can be recorded');
	const rows = [];
	for (const item of state.screen.slots) {
		const row = parseMarketListing(item, { scanId, page, observedAt });
		if (!row) continue;
		row.source = source;
		row.iconUrl = store.icon(state.icons?.[item.iconKey]); rows.push(row);
	}
	store.add(rows);
	return rows;
}
