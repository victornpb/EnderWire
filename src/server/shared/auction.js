import { defaultSellRunLimit, validateSellRunLimit } from './sell-run-limit.js';
import { CONTAINER_MAX_RADIUS, CONTAINER_MIN_RADIUS, CONTAINER_MOVE_STYLES, CONTAINER_NATURALNESS_LEVELS, CONTAINER_TURN_SPEEDS, DEFAULT_CONTAINER_RADIUS, SHULKER_UNPACK_MODES } from './containers.js';

export const defaultSellForm = Object.freeze({ price: '45k', tax: 2, basis: 'before', stackSize: 64, autoCollect: false, collectStackLimit: null, autoRefill: false, refillStackLimit: null });
export const collectionSlotOptions = Object.freeze([1, 9, 18, 27, 36, 0]);
export const defaultAuctionSlots = Object.freeze({ total: 6, borrow: false, inspectOnStart: false, inspectOnRelist: false, inspectOnMismatch: false, hotbarMode: 'swap' });
export const defaultContainerSettings = Object.freeze({
	containerRadius: DEFAULT_CONTAINER_RADIUS,
	recheckContainersOnStart: false,
	includeEnderChests: false,
	useShulkersInChests: false,
	shulkerUnpackMode: 'deferred',
	returnShulkersToChest: true,
	containerTurnSpeed: 'natural',
	containerMoveStyle: 'walk',
	containerNaturalness: 'medium',
	containerReturnToOrigin: false
});

function resolveInspectSettings(settings) {
	const legacy = typeof settings?.inspect === 'boolean' ? settings.inspect : undefined;
	return {
		inspectOnStart: settings?.inspectOnStart ?? legacy ?? defaultAuctionSlots.inspectOnStart,
		inspectOnRelist: settings?.inspectOnRelist ?? legacy ?? defaultAuctionSlots.inspectOnRelist,
		inspectOnMismatch: settings?.inspectOnMismatch ?? defaultAuctionSlots.inspectOnMismatch
	};
}

export function resolveCollectStackLimit(collectStackLimit, slots) {
	return collectStackLimit === null || collectStackLimit === undefined
		? Math.max(1, Number(slots) || 1)
		: collectStackLimit;
}

export function defaultRelistThreshold(slots) {
	return Math.ceil(slots / 2);
}

export function restoreSellConfig(directives, settings) {
	const previous = directives.find(item => item.enabled && item.form.hotbarMode !== undefined) ?? directives[0];
	const { inspect, ...rest } = settings ?? {};
	const restoredSettings = { ...defaultAuctionSlots, hotbarMode: previous?.form.hotbarMode ?? defaultAuctionSlots.hotbarMode, ...rest, ...resolveInspectSettings(settings) };
	if (settings?.runLimit) restoredSettings.runLimit = settings.runLimit;
	return {
		settings: restoredSettings,
		directives: directives.map(({ form: { hotbarMode, ...form }, ...item }) => ({ ...item, relistThreshold: item.relistThreshold ?? null, form }))
	};
}

export function validateAuctionSlots(settings) {
	if (!Number.isInteger(settings?.total) || settings.total < 1 || settings.total > 100) throw new Error('Set total auction slots to a whole number from 1 to 100');
	const { inspectOnStart, inspectOnRelist, inspectOnMismatch } = resolveInspectSettings(settings);
	if (typeof settings.borrow !== 'boolean' || typeof inspectOnStart !== 'boolean' || typeof inspectOnRelist !== 'boolean' || typeof inspectOnMismatch !== 'boolean') throw new Error('Invalid auction slot settings');
	if (!['empty', 'swap'].includes(settings.hotbarMode)) throw new Error('Choose a hotbar mode');
	const containerRadius = settings.containerRadius === undefined ? defaultContainerSettings.containerRadius : settings.containerRadius;
	if (!Number.isInteger(containerRadius) || containerRadius < CONTAINER_MIN_RADIUS || containerRadius > CONTAINER_MAX_RADIUS) throw new Error(`Set container search radius between ${CONTAINER_MIN_RADIUS} and ${CONTAINER_MAX_RADIUS} blocks`);
	const recheckContainersOnStart = settings.recheckContainersOnStart === undefined ? defaultContainerSettings.recheckContainersOnStart : settings.recheckContainersOnStart;
	if (typeof recheckContainersOnStart !== 'boolean') throw new Error('Invalid container refill settings');
	const includeEnderChests = settings.includeEnderChests === undefined ? defaultContainerSettings.includeEnderChests : settings.includeEnderChests;
	if (typeof includeEnderChests !== 'boolean') throw new Error('Invalid Ender Chest setting');
	const useShulkersInChests = settings.useShulkersInChests === undefined ? defaultContainerSettings.useShulkersInChests : settings.useShulkersInChests;
	if (typeof useShulkersInChests !== 'boolean') throw new Error('Invalid shulkers-in-chests setting');
	const shulkerUnpackMode = settings.shulkerUnpackMode === undefined ? defaultContainerSettings.shulkerUnpackMode : settings.shulkerUnpackMode;
	if (!SHULKER_UNPACK_MODES.includes(shulkerUnpackMode)) throw new Error('Choose a valid shulker unpack order');
	const returnShulkersToChest = settings.returnShulkersToChest === undefined ? defaultContainerSettings.returnShulkersToChest : settings.returnShulkersToChest;
	if (typeof returnShulkersToChest !== 'boolean') throw new Error('Invalid return-shulkers-to-chest setting');
	const containerTurnSpeed = settings.containerTurnSpeed === undefined ? defaultContainerSettings.containerTurnSpeed : settings.containerTurnSpeed;
	if (!CONTAINER_TURN_SPEEDS.includes(containerTurnSpeed)) throw new Error('Choose a valid container turn speed');
	const containerMoveStyle = settings.containerMoveStyle === undefined ? defaultContainerSettings.containerMoveStyle : settings.containerMoveStyle;
	if (!CONTAINER_MOVE_STYLES.includes(containerMoveStyle)) throw new Error('Choose a valid container movement style');
	const containerNaturalness = settings.containerNaturalness === undefined ? defaultContainerSettings.containerNaturalness : settings.containerNaturalness;
	if (!CONTAINER_NATURALNESS_LEVELS.includes(containerNaturalness)) throw new Error('Choose a valid container movement naturalness');
	const containerReturnToOrigin = settings.containerReturnToOrigin === undefined ? defaultContainerSettings.containerReturnToOrigin : settings.containerReturnToOrigin;
	if (typeof containerReturnToOrigin !== 'boolean') throw new Error('Invalid container return-to-origin setting');
	return { total: settings.total, borrow: settings.borrow, inspectOnStart, inspectOnRelist, inspectOnMismatch, hotbarMode: settings.hotbarMode, containerRadius, recheckContainersOnStart, includeEnderChests, useShulkersInChests, shulkerUnpackMode, returnShulkersToChest, containerTurnSpeed, containerMoveStyle, containerNaturalness, containerReturnToOrigin, runLimit: validateSellRunLimit(settings.runLimit ?? defaultSellRunLimit) };
}

export function parsePrice(text) {
	if (typeof text !== 'string') throw new Error('Enter a price, such as 45000 or 45k');
	if (text.length > 40) throw new Error('Price is too long');
	const match = /^(\d+(?:\.\d+)?)([kmb]?)$/i.exec(text.trim());
	if (!match) throw new Error('Use a number with an optional k, m or b suffix');
	const multiplier = { '': 1, k: 1000, m: 1_000_000, b: 1_000_000_000 }[match[2].toLowerCase()];
	const [whole, fraction = ''] = match[1].split('.');
	const numerator = BigInt(whole + fraction) * BigInt(multiplier);
	const divisor = 10n ** BigInt(fraction.length);
	if (numerator % divisor !== 0n || numerator / divisor < 1n || numerator / divisor > 1_000_000_000_000n) throw new Error('Price must be a whole dollar from 1 to 1 trillion');
	return Number(numerator / divisor);
}

export function formatAuctionPrice(amount) {
	if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000_000) throw new Error('Invalid listing price');
	for (const [suffix, multiplier] of [['b', 1_000_000_000], ['m', 1_000_000], ['k', 1000]]) {
		if (amount >= multiplier) return String(Math.round(amount / (multiplier / 10)) / 10) + suffix;
	}
	return String(amount);
}

export function calculateAuctionPrice(text, taxPercent, basis) {
	const amount = parsePrice(text);
	if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) throw new Error('Tax must be between 0 and 100 percent');
	if (!['before', 'after'].includes(basis)) throw new Error('Choose before or after tax');
	const requested = basis === 'before' ? amount : Math.round(amount / (1 + taxPercent / 100));
	const listed = parsePrice(formatAuctionPrice(requested));
	if (listed < 1) throw new Error('Listed price must be at least $1');
	const tax = Math.round(listed * taxPercent) / 100;
	return { listed, tax, final: Math.round((listed + tax) * 100) / 100 };
}

export function sameAuctionItem(item, target) {
	if (!item || !target || item.itemId !== target.itemId || item.name !== target.name) return false;
	if (!Array.isArray(item.tooltip) || !Array.isArray(target.tooltip)) return true;
	function description(lines) { return lines.filter(line => !isAuctionValueLine(line)); }
	return JSON.stringify(description(item.tooltip)) === JSON.stringify(description(target.tooltip));
}

export function isAuctionValueLine(line) { return /^~\$\s*[\d,.]+[kmbt]?$/i.test(line.trim()); }

export function matchesAuctionItem(item, target) {
	return Boolean(item && item.index >= 0 && item.index < 36 && item.count > 0 && sameAuctionItem(item, target));
}

export function countAuctionStacks(inventory, target) {
	return Math.floor(inventory.filter(item => matchesAuctionItem(item, target)).reduce((count, item) => count + item.count, 0) / target.count);
}

export function matchesAuctionStack(item, target) {
	return Boolean(item && item.index >= 0 && item.index < 36 && item.count === target.count && matchesAuctionItem(item, target));
}

export function auctionChat(entry) {
	if (entry.kind !== 'system') return null;
	const text = entry.text.trim();
	if (text === 'You have too many listed items') return { type: 'full' };
	if (/^You earned \$\s*[\d,.]+[KMB]? from auction$/i.test(text)) return { type: 'auction-payout' };
	const listed = /^You listed ([1-9]\d*) (.+) for \$\s*[\d,.]+[KMB]? \*?\(\+\$\s*[\d,.]+[KMB]? tax\)\*?$/.exec(text);
	if (listed && Number.isSafeInteger(Number(listed[1]))) return { type: 'listed', count: Number(listed[1]), name: listed[2] };
	const purchase = /^\S+ bought your (.+) for \$\s*([\d,.]+[KMB]?)$/.exec(text);
	if (purchase) return { type: 'purchase', name: purchase[1], price: purchase[2].replaceAll(',', '').toLowerCase() };
	return null;
}
