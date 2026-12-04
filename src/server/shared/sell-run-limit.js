export const defaultSellRunLimit = Object.freeze({ mode: 'until-empty', value: 60 });

export function validateSellRunLimit(limit) {
	if (!limit || typeof limit !== 'object' || Array.isArray(limit) || !['until-empty', 'time', 'listings'].includes(limit.mode)) throw new Error('Choose when auto sell should stop');
	if (!Number.isInteger(limit.value)) throw new Error('Run limit must be a whole number');
	if (limit.mode === 'time' && (limit.value < 1 || limit.value > 1440)) throw new Error('Time limit must be between 1 and 1440 minutes');
	if (limit.mode === 'listings' && (limit.value < 1 || limit.value > 100000)) throw new Error('Listing limit must be between 1 and 100000');
	if (limit.mode === 'until-empty' && limit.value !== defaultSellRunLimit.value) throw new Error('Invalid until-empty run limit');
	return { mode: limit.mode, value: limit.value };
}
