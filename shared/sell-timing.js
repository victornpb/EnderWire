export const defaultSellTiming = Object.freeze({ menuMs: 1000, menuJitterMs: 1500, actionMs: 250, actionJitterMs: 500, listingMs: 250, listingJitterMs: 750, purchaseMs: 30000, purchaseJitterMs: 90000, responseTimeoutMs: 10000 });

export function sellDelayMs(timing, kind, random = Math.random) {
	return timing[kind + 'Ms'] + Math.floor(random() * (timing[kind + 'JitterMs'] + 1));
}

export function validateSellTiming(timing) {
	if (!timing || typeof timing !== 'object' || Array.isArray(timing) || Object.keys(timing).length !== Object.keys(defaultSellTiming).length) throw new Error('Invalid sell timing settings');
	for (const key of Object.keys(defaultSellTiming)) {
		const maximum = key === 'responseTimeoutMs' ? 120000 : 300000;
		const minimum = key === 'responseTimeoutMs' ? 100 : 0;
		if (!Number.isInteger(timing[key]) || timing[key] < minimum || timing[key] > maximum) throw new Error(key + ' must be an integer from ' + minimum + ' to ' + maximum + ' ms');
	}
	return { ...timing };
}
