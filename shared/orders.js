export const orderMenus = Object.freeze({ market: /^Orders \(Page \d+\)$/, own: 'Orders -> Your Orders', edit: 'Orders -> Edit Order', collect: 'Orders -> Collect Items' });

export function deliveredQuantity(item) {
	for (const line of item.tooltip) {
		const match = /^(\d+(?:\.\d+)?)([KMB]?)\/(\d+(?:\.\d+)?)([KMB]?) Delivered$/i.exec(line);
		if (!match) continue;
		const [whole, fraction = ''] = match[1].split('.');
		const amount = BigInt(whole + fraction) * ({ '': 1n, K: 1000n, M: 1000000n, B: 1000000000n }[match[2].toUpperCase()]);
		const divisor = 10n ** BigInt(fraction.length);
		return amount % divisor === 0n && amount / divisor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount / divisor) : null;
	}
	return null;
}

export function deliveredOrder(item, itemId) {
	return !item.playerInventory && item.itemId === itemId && deliveredQuantity(item) > 0 && !item.tooltip.includes('Empty');
}

export function orderPageKey(screen) { return JSON.stringify(screen.slots.filter(item => !item.playerInventory && item.count).map(item => [item.slot, item.fingerprint])); }
