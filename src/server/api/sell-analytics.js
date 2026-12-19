import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_EVENTS = 25000;
const MAX_SESSIONS = 500;

function startOfLocalDay(ms) {
	const d = new Date(ms);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

function formatDayLabel(ms) {
	const d = new Date(ms);
	return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatHourLabel(ms) {
	const d = new Date(ms);
	return d.toLocaleTimeString('en-US', { hour: 'numeric', hour12: true }).replace(' ', '').toLowerCase();
}

function formatMinuteLabel(ms) {
	const d = new Date(ms);
	return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
}

function normalizeEvent(raw) {
	if (!raw || typeof raw !== 'object') return null;
	const type = raw.type === 'sold' ? 'sold' : raw.type === 'listed' ? 'listed' : null;
	if (!type) return null;
	const time = Number.isFinite(raw.time) ? raw.time : Date.now();
	const count = Number.isFinite(raw.count) && raw.count > 0 ? Math.floor(raw.count) : 1;
	const price = Number.isFinite(raw.price) && raw.price >= 0 ? Math.round(raw.price) : null;
	const buyerPrice = Number.isFinite(raw.buyerPrice) && raw.buyerPrice >= 0 ? Math.round(raw.buyerPrice) : null;
	const amount = Number.isFinite(raw.amount) && raw.amount >= 0 ? Math.round(raw.amount) : null;
	return {
		id: typeof raw.id === 'string' && raw.id ? raw.id : randomUUID(),
		type,
		time,
		sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
		directiveId: typeof raw.directiveId === 'string' ? raw.directiveId : null,
		itemId: typeof raw.itemId === 'string' ? raw.itemId : '',
		name: typeof raw.name === 'string' ? raw.name : 'Unknown item',
		iconKey: typeof raw.iconKey === 'string' ? raw.iconKey : '',
		count,
		price,
		buyerPrice,
		amount,
		buyer: typeof raw.buyer === 'string' ? raw.buyer : ''
	};
}

function normalizeSession(raw) {
	if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
	return {
		id: raw.id,
		startedAt: Number.isFinite(raw.startedAt) ? raw.startedAt : Date.now(),
		endedAt: Number.isFinite(raw.endedAt) ? raw.endedAt : null,
		status: typeof raw.status === 'string' ? raw.status : 'complete',
		error: typeof raw.error === 'string' ? raw.error : '',
		listedCount: Number.isFinite(raw.listedCount) ? raw.listedCount : 0,
		listedValue: Number.isFinite(raw.listedValue) ? raw.listedValue : 0,
		soldCount: Number.isFinite(raw.soldCount) ? raw.soldCount : 0,
		soldItems: Number.isFinite(raw.soldItems) ? raw.soldItems : 0,
		revenue: Number.isFinite(raw.revenue) ? raw.revenue : 0
	};
}

function seedLegacyTotals(sellPreferences) {
	const saved = sellPreferences?.read?.();
	if (!saved || typeof saved !== 'object') return {};
	const directivesById = new Map((saved.directives ?? []).map(d => [d.id, d]));
	const out = {};
	for (const [id, entry] of Object.entries(saved.directiveTotals ?? {})) {
		if (!entry || typeof entry !== 'object') continue;
		const listed = Number.isFinite(entry.listed) ? entry.listed : 0;
		const soldAmount = Number.isFinite(entry.soldAmount) ? entry.soldAmount : 0;
		const collected = Number.isFinite(entry.collected) ? entry.collected : 0;
		if (!listed && !soldAmount && !collected) continue;
		const dir = directivesById.get(id);
		out[id] = {
			directiveId: id,
			itemId: dir?.selection?.itemId || '',
			name: dir?.selection?.name || 'Previous Directive',
			iconKey: dir?.selection?.iconKey || '',
			icon: dir?.icon || '',
			listed,
			soldAmount,
			collected
		};
	}
	return out;
}

export function createSellAnalytics(path, { sellPreferences = null } = {}) {
	let data = {
		version: 1,
		sessions: [],
		events: [],
		legacyTotals: {}
	};

	if (path && existsSync(path)) {
		try {
			const parsed = JSON.parse(readFileSync(path, 'utf8'));
			if (parsed && typeof parsed === 'object') {
				data = {
					version: 1,
					sessions: Array.isArray(parsed.sessions) ? parsed.sessions.map(normalizeSession).filter(Boolean) : [],
					events: Array.isArray(parsed.events) ? parsed.events.map(normalizeEvent).filter(Boolean) : [],
					legacyTotals: parsed.legacyTotals && typeof parsed.legacyTotals === 'object' ? parsed.legacyTotals : {}
				};
			}
		} catch {
			// Keep empty structure in memory; never overwrite corrupted file until a valid save occurs.
		}
	} else {
		// Bootstrap read-only historical baseline from existing sell-preferences.json without altering it.
		data.legacyTotals = seedLegacyTotals(sellPreferences);
	}

	function save() {
		if (!path) return;
		try {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path + '.tmp', JSON.stringify(data) + '\n');
			renameSync(path + '.tmp', path);
		} catch { }
	}

	function startSession({ id, startedAt = Date.now() }) {
		if (!id) return null;
		let session = data.sessions.find(s => s.id === id);
		if (!session) {
			session = normalizeSession({ id, startedAt, endedAt: null, status: 'running' });
			data.sessions.push(session);
			if (data.sessions.length > MAX_SESSIONS) {
				data.sessions = data.sessions.slice(-MAX_SESSIONS);
			}
		} else {
			session.status = 'running';
			session.endedAt = null;
			session.error = '';
		}
		save();
		return structuredClone(session);
	}

	function endSession(id, { status = 'complete', error = '', endedAt = Date.now() } = {}) {
		if (!id) return null;
		const session = data.sessions.find(s => s.id === id);
		if (!session) return null;
		session.status = status || 'complete';
		session.error = error || '';
		session.endedAt = endedAt;
		save();
		return structuredClone(session);
	}

	function recordEvent(raw) {
		const event = normalizeEvent(raw);
		if (!event) return null;
		data.events.push(event);
		if (data.events.length > MAX_EVENTS) {
			data.events = data.events.slice(-MAX_EVENTS);
		}
		if (event.sessionId) {
			let session = data.sessions.find(s => s.id === event.sessionId);
			if (!session) {
				session = normalizeSession({ id: event.sessionId, startedAt: event.time, status: 'running' });
				data.sessions.push(session);
			}
			if (event.type === 'listed') {
				session.listedCount += 1;
				if (event.price != null) session.listedValue += event.price;
			} else if (event.type === 'sold') {
				session.soldCount += 1;
				session.soldItems += event.count;
				const earned = event.amount ?? event.price ?? 0;
				session.revenue += earned;
			}
		}
		save();
		return structuredClone(event);
	}

	function buildBuckets(events, range, startMs, endMs) {
		const spanMs = Math.max(1, endMs - startMs);
		let stepMs;
		let labelFn;
		let alignedStart;

		if (range === 'today') {
			stepMs = 60 * 60 * 1000; // 1 hour
			alignedStart = startOfLocalDay(endMs);
			labelFn = formatHourLabel;
		} else if (range === '7d') {
			stepMs = 24 * 60 * 60 * 1000;
			alignedStart = startOfLocalDay(endMs - 6 * 24 * 60 * 60 * 1000);
			labelFn = formatDayLabel;
		} else if (range === '30d') {
			stepMs = 24 * 60 * 60 * 1000;
			alignedStart = startOfLocalDay(endMs - 29 * 24 * 60 * 60 * 1000);
			labelFn = formatDayLabel;
		} else if (range === 'session') {
			if (spanMs <= 20 * 60 * 1000) stepMs = 60 * 1000; // 1 min
			else if (spanMs <= 2 * 60 * 60 * 1000) stepMs = 5 * 60 * 1000; // 5 min
			else if (spanMs <= 8 * 60 * 60 * 1000) stepMs = 15 * 60 * 1000; // 15 min
			else stepMs = 60 * 60 * 1000; // 1 hour
			alignedStart = Math.floor(startMs / stepMs) * stepMs;
			labelFn = formatMinuteLabel;
		} else {
			// all-time: daily buckets covering active event span (up to 60 buckets, otherwise weekly)
			const dayMs = 24 * 60 * 60 * 1000;
			const first = events.length ? events[0].time : endMs;
			const last = events.length ? events[events.length - 1].time : endMs;
			const days = Math.max(1, Math.ceil((last - first) / dayMs) + 1);
			stepMs = days > 60 ? 7 * dayMs : dayMs;
			alignedStart = startOfLocalDay(first);
			labelFn = formatDayLabel;
		}

		const bucketEnd = Math.max(alignedStart + stepMs, Math.ceil(endMs / stepMs) * stepMs);
		const count = Math.min(96, Math.max(1, Math.ceil((bucketEnd - alignedStart) / stepMs)));
		const buckets = Array.from({ length: count }, (_, idx) => {
			const start = alignedStart + idx * stepMs;
			return {
				start,
				end: start + stepMs,
				label: labelFn(start),
				revenue: 0,
				soldCount: 0,
				soldItems: 0,
				listedCount: 0,
				listedValue: 0
			};
		});

		for (const ev of events) {
			const idx = Math.floor((ev.time - alignedStart) / stepMs);
			if (idx < 0 || idx >= buckets.length) continue;
			const b = buckets[idx];
			if (ev.type === 'sold') {
				b.soldCount += 1;
				b.soldItems += ev.count;
				b.revenue += ev.amount ?? ev.price ?? 0;
			} else if (ev.type === 'listed') {
				b.listedCount += 1;
				b.listedValue += ev.price ?? 0;
			}
		}
		return buckets;
	}

	function query({ range = 'session', sessionId = null, itemId = null, eventType = 'all', limit = 120, now = Date.now() } = {}) {
		const validRange = ['session', 'today', '7d', '30d', 'all'].includes(range) ? range : 'session';
		const sessionsDesc = [...data.sessions].sort((a, b) => b.startedAt - a.startedAt);
		const activeSession = sessionsDesc.find(s => s.status === 'running') || sessionsDesc[0] || null;
		const selectedSession = validRange === 'session'
			? (sessionId ? data.sessions.find(s => s.id === sessionId) : activeSession) || null
			: null;

		let startMs = 0;
		let endMs = now;
		if (validRange === 'today') {
			startMs = startOfLocalDay(now);
		} else if (validRange === '7d') {
			startMs = startOfLocalDay(now - 6 * 24 * 60 * 60 * 1000);
		} else if (validRange === '30d') {
			startMs = startOfLocalDay(now - 29 * 24 * 60 * 60 * 1000);
		} else if (validRange === 'session' && selectedSession) {
			startMs = selectedSession.startedAt;
			endMs = selectedSession.endedAt ?? now;
		}

		// Filter events by range & session
		let scoped = data.events.filter(ev => {
			if (validRange === 'session') {
				return selectedSession ? ev.sessionId === selectedSession.id : false;
			}
			if (validRange !== 'all' && ev.time < startMs) return false;
			return true;
		});

		// Collect available items in this scope before applying itemId filter
		const itemOptionsMap = new Map();
		for (const ev of scoped) {
			const key = ev.itemId || ev.name;
			if (!itemOptionsMap.has(key)) itemOptionsMap.set(key, { key, itemId: ev.itemId, name: ev.name, iconKey: ev.iconKey });
		}
		if (validRange === 'all') {
			for (const leg of Object.values(data.legacyTotals)) {
				const key = leg.itemId || leg.name;
				if (!itemOptionsMap.has(key)) itemOptionsMap.set(key, { key, itemId: leg.itemId, name: leg.name, iconKey: leg.iconKey });
			}
		}

		if (itemId) {
			scoped = scoped.filter(ev => (ev.itemId || ev.name) === itemId);
		}

		// Compute summary + per-item breakdown
		let revenue = 0;
		let soldCount = 0;
		let soldItems = 0;
		let listedCount = 0;
		let listedValue = 0;
		const byItem = new Map();

		function getItemRow(key, meta) {
			let row = byItem.get(key);
			if (!row) {
				row = {
					key,
					itemId: meta.itemId || '',
					name: meta.name || 'Unknown item',
					iconKey: meta.iconKey || '',
					listedCount: 0,
					listedValue: 0,
					soldCount: 0,
					soldItems: 0,
					revenue: 0,
					minPrice: null,
					maxPrice: null,
					legacyRevenue: 0,
					legacyListed: 0
				};
				byItem.set(key, row);
			}
			if (!row.iconKey && meta.iconKey) row.iconKey = meta.iconKey;
			return row;
		}

		for (const ev of scoped) {
			const key = ev.itemId || ev.name;
			const row = getItemRow(key, ev);
			if (ev.type === 'listed') {
				listedCount += 1;
				row.listedCount += 1;
				if (ev.price != null) {
					listedValue += ev.price;
					row.listedValue += ev.price;
				}
			} else if (ev.type === 'sold') {
				const earned = ev.amount ?? ev.price ?? 0;
				soldCount += 1;
				soldItems += ev.count;
				revenue += earned;
				row.soldCount += 1;
				row.soldItems += ev.count;
				row.revenue += earned;
				if (earned > 0) {
					row.minPrice = row.minPrice === null ? earned : Math.min(row.minPrice, earned);
					row.maxPrice = row.maxPrice === null ? earned : Math.max(row.maxPrice, earned);
				}
			}
		}

		let includesLegacy = false;
		if (validRange === 'all') {
			for (const leg of Object.values(data.legacyTotals)) {
				const key = leg.itemId || leg.name;
				if (itemId && key !== itemId) continue;
				const row = getItemRow(key, leg);
				// Add pre-analytics historical baseline so all-time totals never drop existing totals.
				if (leg.soldAmount > 0 || leg.listed > 0) {
					includesLegacy = true;
					row.legacyRevenue += leg.soldAmount;
					row.legacyListed += leg.listed;
					row.revenue += leg.soldAmount;
					row.listedCount += leg.listed;
					revenue += leg.soldAmount;
					listedCount += leg.listed;
				}
			}
		}

		const items = [...byItem.values()]
			.map(row => ({
				...row,
				avgPrice: row.soldCount > 0 ? Math.round(row.revenue / row.soldCount) : (row.listedCount > 0 && row.listedValue > 0 ? Math.round(row.listedValue / row.listedCount) : 0),
				sharePct: revenue > 0 ? Math.round((row.revenue / revenue) * 1000) / 10 : 0
			}))
			.sort((a, b) => b.revenue - a.revenue || b.soldCount - a.soldCount || b.listedCount - a.listedCount);

		const durationMs = validRange === 'session' && selectedSession
			? Math.max(1000, (selectedSession.endedAt ?? now) - selectedSession.startedAt)
			: scoped.length >= 2
				? Math.max(1000, scoped[scoped.length - 1].time - scoped[0].time)
				: 0;
		const revenuePerHour = durationMs >= 30_000 ? Math.round((revenue / durationMs) * 3_600_000) : 0;
		const sellThroughPct = listedCount > 0 && soldCount > 0 ? Math.min(100, Math.round((soldCount / listedCount) * 1000) / 10) : 0;

		const buckets = buildBuckets(scoped, validRange, startMs, endMs);

		const filteredFeed = eventType === 'all' ? scoped : scoped.filter(ev => ev.type === eventType);
		const recentEvents = filteredFeed.slice(-Math.max(1, Math.min(500, limit))).reverse();

		const scopedSessions = validRange === 'all'
			? sessionsDesc
			: validRange === 'session'
				? sessionsDesc
				: sessionsDesc.filter(s => s.startedAt >= startMs || (s.endedAt && s.endedAt >= startMs));

		return {
			range: validRange,
			selectedSessionId: selectedSession?.id ?? null,
			selectedSession,
			includesLegacy,
			summary: {
				revenue,
				soldCount,
				soldItems,
				listedCount,
				listedValue,
				avgSalePrice: soldCount > 0 ? Math.round(revenue / soldCount) : 0,
				sellThroughPct,
				revenuePerHour,
				durationMs,
				sessionCount: scopedSessions.length
			},
			buckets,
			items,
			itemOptions: [...itemOptionsMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
			sessions: scopedSessions.slice(0, 50),
			recentEvents
		};
	}

	return {
		startSession,
		endSession,
		recordEvent,
		query
	};
}
