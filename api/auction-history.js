import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { auctionBookmarkLabelLimit, auctionSearchText } from '../shared/market.js';

const defaultBookmarks = JSON.parse(readFileSync(new URL('./default-auction-bookmarks.json', import.meta.url), 'utf8'));
const recentLimit = 20;
const rangeKeys = ['price', 'unitPrice', 'stackPrice', 'durability', 'selfDestruct'];
const sortColumns = ['quantity', 'item', 'enchantments', ...rangeKeys];
const sortOrders = new Set(['slot', ...sortColumns.flatMap(column => [column + '-asc', column + '-desc'])]);
const validIcon = /^(?:data:image\/png;base64,[A-Za-z0-9+/]+={0,2}|\/api\/market\/icons\/[a-f0-9]{64}\.png)$/;

function sameView(left, right) {
	return left.query.toLowerCase() === right.query.toLowerCase() &&
		JSON.stringify(left.filters) === JSON.stringify(right.filters) && JSON.stringify(left.view) === JSON.stringify(right.view);
}

export function createAuctionHistory(preferences) {
	const saved = preferences?.read();
	let history = Array.isArray(saved) ? { entries: saved, bookmarks: [] } : saved || { entries: [], bookmarks: [] };
	const firstUse = preferences && (!saved || Array.isArray(saved));
	if (firstUse) {
		history.bookmarks = defaultBookmarks.map(({ query, label = '', filters, view, icon }) => ({
			id: randomUUID(), query, label: readBookmarkLabel(label), filters: readFilters(filters), view: readView(view), icon: readIcon(icon)
		}));
	}
	history.entries = history.entries.filter(entry => !history.bookmarks.some(bookmark => sameView(bookmark, entry))).slice(0, recentLimit);
	if (firstUse) preferences.save(history);
	function save(next) {
		preferences?.save(next);
		history = next;
		return history;
	}
	return function dispatchHistory(request) {
		const { operation } = request;
		const { entries, bookmarks } = history;
		if (operation === 'list') return history;
		if (operation === 'clear') return save({ entries: [], bookmarks });
		if (operation === 'label-bookmark') {
			if (typeof request.id !== 'string') throw new Error('Invalid auction bookmark');
			const label = readBookmarkLabel(request.label);
			const target = bookmarks.find(bookmark => bookmark.id === request.id);
			if (!target || (target.label || '') === label) return history;
			return save({ entries, bookmarks: bookmarks.map(bookmark => bookmark === target ? { ...bookmark, label } : bookmark) });
		}
		if (operation === 'move-bookmark') {
			const from = bookmarks.findIndex(bookmark => bookmark.id === request.id);
			const to = bookmarks.findIndex(bookmark => bookmark.id === request.targetId);
			if (from < 0 || to < 0 || from === to) return history;
			const ordered = [...bookmarks];
			const [bookmark] = ordered.splice(from, 1);
			ordered.splice(to, 0, bookmark);
			return save({ entries, bookmarks: ordered });
		}
		if (operation === 'unbookmark') {
			if (typeof request.id !== 'string') throw new Error('Invalid auction bookmark');
			return save({ entries, bookmarks: bookmarks.filter(bookmark => bookmark.id !== request.id) });
		}
		if (!['save', 'import', 'remove', 'icon', 'bookmark'].includes(operation)) throw new Error('Invalid auction history operation');
		auctionSearchText(request.query);
		const query = request.query.trim();
		const key = query.toLowerCase();
		const existing = entries.find(entry => entry.query.toLowerCase() === key);
		let next;
		if (operation === 'remove') {
			next = entries.filter(entry => entry !== existing);
		} else if (operation === 'icon') {
			const icon = readIcon(request.icon);
			const target = request.id ? bookmarks.find(bookmark => bookmark.id === request.id && bookmark.query.toLowerCase() === key) : existing;
			if (!icon || !target || target.icon || target.filters.itemType?.id !== request.itemId) return history;
			const source = request.id ? bookmarks : entries;
			const updated = source.map(entry => entry === target ? { ...entry, icon } : entry);
			return save(request.id ? { entries, bookmarks: updated } : { entries: updated, bookmarks });
		} else {
			if (operation === 'import' && (existing || entries.length >= recentLimit)) return history;
			const filters = readFilters(request.filters);
			const view = request.view === undefined ? existing?.view : readView(request.view);
			const savedIcon = existing?.filters.itemType?.id === filters.itemType?.id ? existing?.icon : '';
			const entry = { query, filters, view, icon: readIcon(request.icon) || savedIcon || '' };
			if (operation === 'bookmark') {
				if (bookmarks.some(bookmark => sameView(bookmark, entry))) return history;
				return save({ entries: entries.filter(recent => !sameView(recent, entry)), bookmarks: [{ ...entry, id: randomUUID() }, ...bookmarks] });
			}
			if (bookmarks.some(bookmark => sameView(bookmark, entry))) return history;
			const remaining = entries.filter(item => item !== existing);
			next = operation === 'import' ? [...remaining, entry] : [entry, ...remaining].slice(0, recentLimit);
		}
		return save({ entries: next, bookmarks });
	};
}

function readBookmarkLabel(value) {
	if (typeof value !== 'string') throw new Error('Invalid bookmark label');
	const label = value.trim();
	if (label.length > auctionBookmarkLabelLimit) throw new Error('Bookmark label is too long');
	return label;
}

function readIcon(icon) {
	return typeof icon === 'string' && icon.length <= 8192 && validIcon.test(icon) ? icon : '';
}

function readView(view) {
	if (!view || !sortOrders.has(view.sort) || !['hide', 'dim'].includes(view.visibility) ||
		!['percent', 'points', 'both'].includes(view.durabilityDisplay) || typeof view.marketStats !== 'boolean') {
		throw new Error('Invalid auction display settings');
	}
	const { sort, visibility, durabilityDisplay, marketStats } = view;
	return { sort, visibility, durabilityDisplay, marketStats };
}

function readFilters(filters) {
	if (!filters || typeof filters.shulkers !== 'boolean' ||
		(filters.quantity !== '' && (!Number.isInteger(filters.quantity) || filters.quantity < 1 || filters.quantity > 99)) ||
		!Array.isArray(filters.enchantments) || filters.enchantments.some(value => typeof value !== 'string')) throw new Error('Invalid auction search filters');
	const { itemType, quantity, shulkers, enchantments } = filters;
	if (itemType !== null && (typeof itemType?.id !== 'string' || typeof itemType.name !== 'string')) throw new Error('Invalid auction item type');
	const ranges = {};
	for (const key of rangeKeys) {
		const range = filters.ranges?.[key];
		if (!range || ![range.min, range.max].every(value => value === '' || Number.isFinite(value))) throw new Error('Invalid auction price or item range');
		ranges[key] = { min: range.min, max: range.max };
	}
	return { itemType: itemType && { id: itemType.id, name: itemType.name }, quantity, shulkers, enchantments, ranges };
}
