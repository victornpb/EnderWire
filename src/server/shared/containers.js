import { sameAuctionItem } from './auction.js';

export const CONTAINER_MIN_RADIUS = 2;
export const CONTAINER_MAX_RADIUS = 48;
export const DEFAULT_CONTAINER_RADIUS = 16;
export const CONTAINER_TURN_SPEEDS = Object.freeze(['slow', 'natural', 'fast']);
export const CONTAINER_MOVE_STYLES = Object.freeze(['walk', 'sprint', 'sneak']);
export const CONTAINER_NATURALNESS_LEVELS = Object.freeze(['low', 'medium', 'high']);

export function containerKey(entry) {
	if (!entry) return '';
	if (typeof entry.key === 'string' && entry.key) return entry.key;
	return `${entry.dimension || 'minecraft:overworld'}:${entry.x},${entry.y},${entry.z}`;
}

export function normalizeContainerItem(item) {
	if (!item || typeof item.itemId !== 'string' || typeof item.name !== 'string' || !Number.isInteger(item.count) || item.count < 1) return null;
	return {
		itemId: item.itemId,
		name: item.name,
		tooltip: Array.isArray(item.tooltip) ? item.tooltip.filter(line => typeof line === 'string') : [item.name],
		count: item.count,
		iconKey: typeof item.iconKey === 'string' ? item.iconKey : '',
		maxStackSize: Number.isInteger(item.maxStackSize) && item.maxStackSize >= 1 ? item.maxStackSize : 64
	};
}

export function normalizeTrackedContainer(entry) {
	if (!entry || !Number.isInteger(entry.x) || !Number.isInteger(entry.y) || !Number.isInteger(entry.z)) return null;
	const dimension = typeof entry.dimension === 'string' && entry.dimension ? entry.dimension : 'minecraft:overworld';
	const key = containerKey({ ...entry, dimension });
	const doubleChest = Boolean(entry.doubleChest && Number.isInteger(entry.otherX) && Number.isInteger(entry.otherY) && Number.isInteger(entry.otherZ));
	return {
		key,
		blockId: typeof entry.blockId === 'string' ? entry.blockId : 'minecraft:chest',
		kind: ['chest', 'shulker', 'barrel', 'ender_chest'].includes(entry.kind) ? entry.kind : 'chest',
		name: typeof entry.name === 'string' && entry.name ? entry.name : 'Container',
		label: typeof entry.label === 'string' ? entry.label.trim().slice(0, 40) : '',
		dimension,
		x: entry.x,
		y: entry.y,
		z: entry.z,
		aimX: Number.isFinite(entry.aimX) ? entry.aimX : (doubleChest ? (entry.x + entry.otherX) / 2 + 0.5 : entry.x + 0.5),
		aimY: Number.isFinite(entry.aimY) ? entry.aimY : entry.y + 0.5,
		aimZ: Number.isFinite(entry.aimZ) ? entry.aimZ : (doubleChest ? (entry.z + entry.otherZ) / 2 + 0.5 : entry.z + 0.5),
		doubleChest,
		...(doubleChest ? { otherX: entry.otherX, otherY: entry.otherY, otherZ: entry.otherZ } : {}),
		enabled: entry.enabled === true,
		scanned: entry.scanned === true,
		checkedAt: Number.isFinite(entry.checkedAt) ? entry.checkedAt : null,
		unreachable: entry.unreachable === true,
		unreachableReason: typeof entry.unreachableReason === 'string' ? entry.unreachableReason : '',
		items: Array.isArray(entry.items) ? entry.items.map(normalizeContainerItem).filter(Boolean) : []
	};
}

export function summarizeContainerSlots(slots) {
	const items = [];
	for (const slot of slots ?? []) {
		if (slot.playerInventory || !slot.count) continue;
		const normalized = normalizeContainerItem(slot);
		if (!normalized) continue;
		const existing = items.find(entry => sameAuctionItem(entry, normalized));
		if (existing) existing.count += normalized.count;
		else items.push({ ...normalized });
	}
	items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	return items;
}

export function countContainerMatchingItems(container, target) {
	if (!container?.items?.length || !target) return 0;
	let total = 0;
	for (const item of container.items) {
		if (sameAuctionItem(item, target)) total += item.count;
	}
	return total;
}

export function countContainerStacks(container, target) {
	if (!target || !Number.isInteger(target.count) || target.count < 1) return 0;
	return Math.floor(countContainerMatchingItems(container, target) / target.count);
}

export function mergeNearbyContainers(tracked, nearbyList, { radius = DEFAULT_CONTAINER_RADIUS, includeEnderChests = false } = {}) {
	const map = new Map();
	const byOther = new Map();
	function indexTracked(entry) {
		const normalized = normalizeTrackedContainer(entry);
		if (!normalized) return;
		map.set(normalized.key, normalized);
		if (normalized.doubleChest) {
			byOther.set(`${normalized.dimension}:${normalized.otherX},${normalized.otherY},${normalized.otherZ}`, normalized);
		}
	}
	if (tracked instanceof Map) {
		for (const v of tracked.values()) indexTracked(v);
	} else if (Array.isArray(tracked)) {
		for (const entry of tracked) indexTracked(entry);
	} else if (tracked && typeof tracked === 'object') {
		for (const entry of Object.values(tracked)) indexTracked(entry);
	}
	const result = [];
	const seen = new Set();
	for (const raw of nearbyList ?? []) {
		if (!raw || (Number.isFinite(raw.distance) && raw.distance > radius)) continue;
		if (!includeEnderChests && raw.kind === 'ender_chest') continue;
		const key = containerKey(raw);
		if (seen.has(key)) continue;
		seen.add(key);
		const otherKey = raw.doubleChest && Number.isInteger(raw.otherX) && Number.isInteger(raw.otherY) && Number.isInteger(raw.otherZ)
			? `${raw.dimension || 'minecraft:overworld'}:${raw.otherX},${raw.otherY},${raw.otherZ}`
			: '';
		const existing = map.get(key) || byOther.get(key) || (otherKey ? (map.get(otherKey) || byOther.get(otherKey)) : null);
		const base = normalizeTrackedContainer({
			...existing,
			...raw,
			key,
			label: existing?.label ?? raw.label ?? '',
			enabled: existing ? existing.enabled : false,
			scanned: existing ? existing.scanned : false,
			checkedAt: existing ? existing.checkedAt : null,
			unreachable: existing ? existing.unreachable : false,
			unreachableReason: existing?.unreachableReason ?? '',
			items: existing ? existing.items : []
		});
		if (base) {
			result.push({ ...base, distance: Number.isFinite(raw.distance) ? raw.distance : 0, nearby: true });
		}
	}
	result.sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key));
	return result;
}

export function matchesContainerBlock(hit, container) {
	if (!hit || hit.type !== 'block' || !container) return false;
	if (hit.x === container.x && hit.y === container.y && hit.z === container.z) return true;
	if (container.doubleChest && hit.x === container.otherX && hit.y === container.otherY && hit.z === container.otherZ) return true;
	return false;
}
