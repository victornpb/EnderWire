import { sameAuctionItem } from './auction.js';

export const CONTAINER_MIN_RADIUS = 2;
export const CONTAINER_MAX_RADIUS = 48;
export const DEFAULT_CONTAINER_RADIUS = 16;
export const CONTAINER_TURN_SPEEDS = Object.freeze(['slow', 'natural', 'fast']);
export const CONTAINER_MOVE_STYLES = Object.freeze(['walk', 'sprint', 'sneak']);
export const CONTAINER_NATURALNESS_LEVELS = Object.freeze(['low', 'medium', 'high']);
export const SHULKER_UNPACK_MODES = Object.freeze(['deferred', 'eager']);

export function containerKey(entry) {
	if (!entry) return '';
	if (typeof entry.key === 'string' && entry.key) return entry.key;
	return `${entry.dimension || 'minecraft:overworld'}:${entry.x},${entry.y},${entry.z}`;
}

function normalizeNestedItem(item) {
	if (!item || typeof item.itemId !== 'string' || typeof item.name !== 'string' || !Number.isInteger(item.count) || item.count < 1) return null;
	return {
		itemId: item.itemId,
		name: item.name,
		count: item.count,
		iconKey: typeof item.iconKey === 'string' ? item.iconKey : '',
		maxStackSize: Number.isInteger(item.maxStackSize) && item.maxStackSize >= 1 ? item.maxStackSize : 64
	};
}

export function normalizeContainerItem(item) {
	if (!item || typeof item.itemId !== 'string' || typeof item.name !== 'string' || !Number.isInteger(item.count) || item.count < 1) return null;
	const contents = Array.isArray(item.contents) ? item.contents.map(normalizeNestedItem).filter(Boolean) : [];
	return {
		itemId: item.itemId,
		name: item.name,
		tooltip: Array.isArray(item.tooltip) ? item.tooltip.filter(line => typeof line === 'string') : [item.name],
		count: item.count,
		iconKey: typeof item.iconKey === 'string' ? item.iconKey : '',
		maxStackSize: Number.isInteger(item.maxStackSize) && item.maxStackSize >= 1 ? item.maxStackSize : 64,
		...(contents.length ? { contents } : {})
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

function contentsSignature(item) {
	if (!Array.isArray(item?.contents) || !item.contents.length) return '';
	return item.contents.map(c => `${c.itemId}:${c.name}:${c.count}`).join(';');
}

export function summarizeContainerSlots(slots) {
	const items = [];
	for (const slot of slots ?? []) {
		if (slot.playerInventory || !slot.count) continue;
		const normalized = normalizeContainerItem(slot);
		if (!normalized) continue;
		const sig = contentsSignature(normalized);
		const existing = items.find(entry => sameAuctionItem(entry, normalized) && contentsSignature(entry) === sig);
		if (existing) existing.count += normalized.count;
		else items.push({ ...normalized });
	}
	items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	return items;
}

export function isShulkerBoxItem(item) {
	return Boolean(item && typeof item.itemId === 'string' && /^minecraft:(?:[a-z_]+_)?shulker_box$/i.test(item.itemId));
}

function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function shulkerTooltipCount(item, target) {
	if (!isShulkerBoxItem(item) || !target) return 0;
	// Prefer exact Java DataComponents.CONTAINER contents when available (works even when DonutSMP hides vanilla tooltip lines!).
	if (Array.isArray(item.contents) && item.contents.length) {
		let total = 0;
		const targetName = String(target.name || '').trim().toLowerCase();
		for (const inner of item.contents) {
			if ((target.itemId && inner.itemId === target.itemId) || (targetName && String(inner.name || '').trim().toLowerCase() === targetName)) {
				total += inner.count;
			}
		}
		return total;
	}
	if (!target.name || !Array.isArray(item.tooltip)) return 0;
	const targetName = String(target.name).trim();
	if (!targetName) return 0;
	const nameRe = escapeRegExp(targetName);
	// Matches vanilla "Sugar Cane x64" / "Totem of Undying ×1" or "64x Sugar Cane"
	const afterRe = new RegExp(`^${nameRe}\\s*[x×]\\s*(\\d+)$`, 'i');
	const beforeRe = new RegExp(`^(\\d+)\\s*[x×]\\s*${nameRe}$`, 'i');
	let total = 0;
	for (let i = 1; i < item.tooltip.length; i++) {
		const raw = String(item.tooltip[i] || '').replace(/§[0-9a-fk-or]/gi, '').trim();
		if (!raw) continue;
		const m1 = afterRe.exec(raw);
		if (m1) { total += Math.max(1, Number(m1[1]) || 1); continue; }
		const m2 = beforeRe.exec(raw);
		if (m2) { total += Math.max(1, Number(m2[1]) || 1); }
	}
	return total;
}

export function shulkerContainsTarget(item, target) {
	return shulkerTooltipCount(item, target) > 0;
}

export function countContainerMatchingItems(container, target, { includeNestedShulkers = false } = {}) {
	if (!container?.items?.length || !target) return 0;
	let total = 0;
	for (const item of container.items) {
		if (sameAuctionItem(item, target)) total += item.count;
		else if (includeNestedShulkers && isShulkerBoxItem(item)) total += shulkerTooltipCount(item, target);
	}
	return total;
}

export function countContainerStacks(container, target) {
	if (!target || !Number.isInteger(target.count) || target.count < 1) return 0;
	return Math.floor(countContainerMatchingItems(container, target) / target.count);
}

function containerTypeSig(entry) {
	const dx = entry.doubleChest && Number.isInteger(entry.otherX) ? entry.otherX - entry.x : 0;
	const dz = entry.doubleChest && Number.isInteger(entry.otherZ) ? entry.otherZ - entry.z : 0;
	return `${entry.dimension || 'minecraft:overworld'}|${entry.y}|${entry.kind || 'chest'}|${entry.doubleChest ? 1 : 0}|${dx},${dz}`;
}

export function findShiftedContainerMatches(trackedList, nearbyList) {
	if (!trackedList.length || !nearbyList.length) return null;
	// Group saved containers by (dimension, y, kind, doubleChest, orientation) for fast O(1) lookup.
	const trackedBySig = new Map();
	const trackedByPos = new Map();
	for (const entry of trackedList) {
		const sig = containerTypeSig(entry);
		if (!trackedBySig.has(sig)) trackedBySig.set(sig, []);
		trackedBySig.get(sig).push(entry);
		trackedByPos.set(`${sig}|${entry.x},${entry.z}`, entry);
	}
	// Vote on integer (dx, dz) translation vectors using up to 16 anchor containers from nearbyList.
	const votes = new Map();
	const step = Math.max(1, Math.floor(nearbyList.length / 16));
	for (let i = 0; i < nearbyList.length; i += step) {
		const raw = nearbyList[i];
		const sig = containerTypeSig(raw);
		const candidates = trackedBySig.get(sig);
		if (!candidates) continue;
		for (const saved of candidates) {
			const dx = raw.x - saved.x;
			const dz = raw.z - saved.z;
			if (dx === 0 && dz === 0) continue;
			const vk = `${dx},${dz}`;
			votes.set(vk, (votes.get(vk) || 0) + 1);
		}
	}
	if (!votes.size) return null;
	const topOffsets = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
	let best = null;
	const minMatches = nearbyList.length <= 2 ? nearbyList.length : Math.min(3, nearbyList.length);

	for (const [vk] of topOffsets) {
		const [dx, dz] = vk.split(',').map(Number);
		const matches = new Map();
		const uniqueCols = new Set();
		let score = 0;
		for (const raw of nearbyList) {
			const sig = containerTypeSig(raw);
			const saved = trackedByPos.get(`${sig}|${raw.x - dx},${raw.z - dz}`);
			if (!saved) continue;
			matches.set(containerKey(raw), saved);
			uniqueCols.add(`${raw.x},${raw.z}`);
			// Slightly prefer clusters that have enabled/scanned/labeled data when multiple historical shifted copies exist.
			score += 1 + (saved.enabled ? 0.25 : 0) + (saved.scanned ? 0.25 : 0) + (saved.label ? 0.15 : 0);
		}
		if (matches.size >= minMatches && (uniqueCols.size >= 2 || matches.size >= 4)) {
			if (!best || score > best.score) best = { dx, dz, matches, score };
		}
	}
	return best;
}

export function mergeNearbyContainers(tracked, nearbyList, { radius = DEFAULT_CONTAINER_RADIUS, includeEnderChests = false } = {}) {
	const map = new Map();
	const byOther = new Map();
	const trackedList = [];
	function indexTracked(entry) {
		const normalized = normalizeTrackedContainer(entry);
		if (!normalized) return;
		map.set(normalized.key, normalized);
		trackedList.push(normalized);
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
	const filteredNearby = [];
	const seen = new Set();
	let exactMatches = 0;
	for (const raw of nearbyList ?? []) {
		if (!raw || (Number.isFinite(raw.distance) && raw.distance > radius)) continue;
		if (!includeEnderChests && raw.kind === 'ender_chest') continue;
		const key = containerKey(raw);
		if (seen.has(key)) continue;
		seen.add(key);
		filteredNearby.push(raw);
		const otherKey = raw.doubleChest && Number.isInteger(raw.otherX) && Number.isInteger(raw.otherY) && Number.isInteger(raw.otherZ)
			? `${raw.dimension || 'minecraft:overworld'}:${raw.otherX},${raw.otherY},${raw.otherZ}`
			: '';
		if (map.has(key) || byOther.has(key) || (otherKey && (map.has(otherKey) || byOther.has(otherKey)))) {
			exactMatches++;
		}
	}
	// If DonutSMP shifted world (X, Z) coordinates on reconnect, match the exact 3D constellation of saved chests.
	const shifted = filteredNearby.length >= 2 && exactMatches < filteredNearby.length * 0.5
		? findShiftedContainerMatches(trackedList, filteredNearby)
		: null;

	const result = [];
	for (const raw of filteredNearby) {
		const key = containerKey(raw);
		const otherKey = raw.doubleChest && Number.isInteger(raw.otherX) && Number.isInteger(raw.otherY) && Number.isInteger(raw.otherZ)
			? `${raw.dimension || 'minecraft:overworld'}:${raw.otherX},${raw.otherY},${raw.otherZ}`
			: '';
		const existing = map.get(key) || byOther.get(key) || (otherKey ? (map.get(otherKey) || byOther.get(otherKey)) : null) || shifted?.matches.get(key) || null;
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
