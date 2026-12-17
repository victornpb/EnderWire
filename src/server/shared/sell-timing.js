export const defaultSellTiming = Object.freeze({ containerMs: 1000, containerJitterMs: 1500, chestInspectMs: 180, chestInspectJitterMs: 220, navigationMs: 500, navigationJitterMs: 1000, closeMs: 250, closeJitterMs: 500, commandMs: 250, commandJitterMs: 500, actionMs: 250, actionJitterMs: 500, hotbarMs: 250, hotbarJitterMs: 500, listingMs: 250, listingJitterMs: 750, purchaseMs: 30000, purchaseJitterMs: 90000, responseTimeoutMs: 10000 });

export function restoreSellTiming(value) {
	const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
	return Object.fromEntries(Object.keys(defaultSellTiming).map(key => {
		const legacyPrefix = ['container', 'close', 'command'].find(prefix => key.startsWith(prefix));
		const legacyKey = legacyPrefix ? 'menu' + key.slice(legacyPrefix.length) : null;
		const valueKey = Object.hasOwn(source, key) ? key : legacyKey;
		return [key, valueKey && Object.hasOwn(source, valueKey) ? source[valueKey] : defaultSellTiming[key]];
	}));
}

export function sellDelayMs(timing, kind, random = Math.random) {
	return timing[kind + 'Ms'] + Math.floor(random() * (timing[kind + 'JitterMs'] + 1));
}

export function parseSellDuration(value) {
	const text = String(value).trim();
	if (/^\d+$/.test(text)) return Number(text);
	const units = /^(?:(\d+)h\s*)?(?:(\d+)m(?!s)\s*)?(?:(\d+)s\s*)?(?:(\d+)ms)?$/i.exec(text);
	if (!text || !units) return NaN;
	return Number(units[1] ?? 0) * 3600000 + Number(units[2] ?? 0) * 60000 + Number(units[3] ?? 0) * 1000 + Number(units[4] ?? 0);
}

export function validateSellTiming(timing) {
	if (!timing || typeof timing !== 'object' || Array.isArray(timing) || Object.keys(timing).length !== Object.keys(defaultSellTiming).length) throw new Error('Invalid sell timing settings');
	for (const key of Object.keys(defaultSellTiming)) {
		const maximum = 86400000;
		const minimum = key === 'responseTimeoutMs' ? 100 : 0;
		if (!Number.isInteger(timing[key]) || timing[key] < minimum || timing[key] > maximum) throw new Error(key + ' must be an integer from ' + minimum + ' to ' + maximum + ' ms');
	}
	return { ...timing };
}
