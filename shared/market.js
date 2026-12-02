export const auctionSorts = Object.freeze([{ id: 'lowest-price', label: 'Lowest Price' }, { id: 'highest-price', label: 'Highest Price' }, { id: 'recently-listed', label: 'Recently Listed' }]);

export const marketSorts = Object.freeze(['unit-price', 'total-price', 'quantity', 'observed-at']);

export function validateMarketForm(form) {
	if (!form || typeof form.query !== 'string' || !form.query.trim() || form.query.length > 80 || /[\r\n\x00-\x1f]/.test(form.query)) throw new Error('Enter an item name, up to 80 characters');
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
