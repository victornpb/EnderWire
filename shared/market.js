export const auctionSorts = Object.freeze([{ id: 'lowest-price', label: 'Lowest Price' }, { id: 'highest-price', label: 'Highest Price' }, { id: 'recently-listed', label: 'Recently Listed' }]);

export const marketSorts = Object.freeze(['unit-price', 'total-price', 'quantity', 'observed-at']);
export const auctionBookmarkLabelLimit = 40;

export function marketVariantKey({ itemId, name, details }) {
	return JSON.stringify([itemId, name, details]);
}

export function validateMarketForm(form) {
	auctionSearchText(form?.query);
	if (!Number.isInteger(form.pages) || form.pages < 1 || form.pages > 100) throw new Error('Pages must be an integer from 1 to 100');
	if (form.stackSize !== null && (!Number.isInteger(form.stackSize) || form.stackSize < 1 || form.stackSize > 99)) throw new Error('Stack size must be empty or an integer from 1 to 99');
	if (typeof form.details !== 'string' || form.details.length > 2000) throw new Error('Item details must be text, up to 2000 characters');
	if (!auctionSorts.some(sort => sort.id === form.auctionSort)) throw new Error('Invalid auction sorting');
	return { query: form.query.trim(), pages: form.pages, stackSize: form.stackSize, details: form.details.trim(), auctionSort: form.auctionSort };
}

export function marketMatches(item, form) {
	const normalize = value => value.trim().toLowerCase().replaceAll('_', ' ').replace(/\s+/g, ' ');
	const query = normalize(form.query);
	if (normalize(item.name) !== query && normalize(item.itemId) !== query && normalize(item.itemId.replace(/^minecraft:/, '')) !== query) return false;
	if (form.stackSize !== null && item.quantity !== form.stackSize) return false;
	const lines = item.details.map(normalize);
	return form.details.split('\n').map(normalize).filter(Boolean).every(required => lines.includes(required));
}

export function sortMarket(items, sort, direction) {
	const key = { 'unit-price': 'unitPrice', 'total-price': 'price', quantity: 'quantity', 'observed-at': 'observedAt' }[sort];
	if (!key || !['asc', 'desc'].includes(direction)) throw new Error('Invalid results sorting');
	const sign = direction === 'asc' ? 1 : -1;
	return [...items].sort((a, b) => (a[key] - b[key]) * sign || a.id.localeCompare(b.id));
}

export function auctionPage(screen) {
	if (!screen?.interactive || screen.inventory) return null;
	const match = /^Auction \(Page (\d+)\)$/.exec(screen.title);
	return match ? Number(match[1]) : null;
}

export function readAuctionListing(item) {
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
	const price = Number(cents) / 100;
	return { quantity: item.count, price, priceCents: Number(cents), unitPrice: price / item.count, rawPrice, priceResolution: Number(multiplier) / 10 ** (match[2] || '').length, approximate: Boolean(match[3]), details };
}

export function auctionSearchText(query) {
	if (typeof query !== 'string' || !query.trim() || query.length > 80 || /[\x00-\x1f\x7f\xa7]/.test(query)) throw new Error('Enter an item name, up to 80 characters');
	const name = query.trim();
	return /^minecraft:[a-z0-9_]+$/.test(name) ? name.slice(10).replaceAll('_', ' ') : name;
}

const enchantment = /^(?:Protection|Fire Protection|Blast Protection|Projectile Protection|Feather Falling|Respiration|Aqua Affinity|Thorns|Depth Strider|Frost Walker|Soul Speed|Swift Sneak|Sharpness|Smite|Bane of Arthropods|Knockback|Fire Aspect|Looting|Sweeping Edge|Efficiency|Silk Touch|Fortune|Power|Punch|Flame|Infinity|Luck of the Sea|Lure|Loyalty|Impaling|Riptide|Channeling|Multishot|Quick Charge|Piercing|Unbreaking|Mending|Curse of Binding|Curse of Vanishing|Density|Breach|Wind Burst|Lunge)(?:\s+(?:[1-9]\d*|[IVXLCDM]+))?$/i;

export function auctionEnchantments(details) { return details.filter(line => enchantment.test(line.trim())); }
