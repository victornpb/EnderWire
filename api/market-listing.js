import { auctionPage, auctionSorts, marketVariantKey, readAuctionListing } from '../shared/market.js';
import { createHash, randomUUID } from 'node:crypto';

export function parseMarketListing(item, { scanId, page, observedAt, iconUrl = '' }) {
	const listing = readAuctionListing(item);
	if (!listing) return null;
	const variant = createHash('sha256').update(marketVariantKey({ ...listing, itemId: item.itemId, name: item.name })).digest('hex');
	return { schema: 1, id: randomUUID(), scanId, observedAt, page, slot: item.slot, itemId: item.itemId, name: item.name, ...listing, tooltip: [...item.tooltip], ...(item.tooltipRich?.length ? { tooltipRich: item.tooltipRich } : {}), variant, stackKey: item.stackKey || '', fingerprint: item.fingerprint, iconUrl };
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
	const page = auctionPage(state.screen);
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
