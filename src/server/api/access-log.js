import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeIp } from './client-ip.js';

const CHUNK_SIZE = 65536;
const LIVE_LIMIT = 100;

function readTail(file, limit = LIVE_LIMIT) {
	if (!existsSync(file)) return { items: [], maxId: 0, hasMore: false };
	const raw = readFileSync(file, 'utf8');
	const lines = raw.split('\n').filter(Boolean);
	let maxId = 0;
	const parsed = [];
	for (const line of lines) {
		try {
			const entry = JSON.parse(line);
			if (Number.isInteger(entry?.id) && entry.id > maxId) maxId = entry.id;
			parsed.push(entry);
		} catch { }
	}
	const hasMore = parsed.length > limit;
	return { items: hasMore ? parsed.slice(-limit) : parsed, maxId, hasMore };
}

function readFileBefore(file, beforeId, limit) {
	if (!existsSync(file)) return { items: [], hasMore: false };
	const size = statSync(file).size;
	if (size === 0) return { items: [], hasMore: false };
	const fd = openSync(file, 'r');
	const collected = [];
	let hasMore = false;
	let pos = size;
	let carry = '';
	try {
		while (pos > 0 && !hasMore) {
			const readLen = Math.min(CHUNK_SIZE, pos);
			pos -= readLen;
			const buf = Buffer.allocUnsafe(readLen);
			readSync(fd, buf, 0, readLen, pos);
			const chunk = buf.toString('utf8') + carry;
			const parts = chunk.split('\n');
			carry = pos > 0 ? parts.shift() : '';
			for (let i = parts.length - 1; i >= 0; i--) {
				const line = parts[i].trim();
				if (!line) continue;
				let entry;
				try { entry = JSON.parse(line); } catch { continue; }
				if (beforeId !== null && entry.id >= beforeId) continue;
				if (collected.length < limit) collected.push(entry);
				else { hasMore = true; break; }
			}
		}
		if (!hasMore && carry.trim()) {
			try {
				const entry = JSON.parse(carry.trim());
				if (beforeId === null || entry.id < beforeId) {
					if (collected.length < limit) collected.push(entry);
					else hasMore = true;
				}
			} catch { }
		}
	} finally {
		closeSync(fd);
	}
	collected.reverse();
	return { items: collected, hasMore };
}

export function createAccessLog(filePath) {
	const listeners = new Set();
	const active = new Map();
	let entries = [];
	let archive = [];
	let sequence = 0;
	let hasMoreOnDisk = false;
	if (filePath) {
		mkdirSync(dirname(filePath), { recursive: true });
		const tail = readTail(filePath, LIVE_LIMIT);
		entries = tail.items;
		sequence = tail.maxId;
		hasMoreOnDisk = tail.hasMore;
	}
	function snapshot() {
		return {
			active: [...active.values()].map(item => ({ ...item })).sort((a, b) => b.connectedAt - a.connectedAt),
			entries: structuredClone(entries),
			hasMore: hasMoreOnDisk || archive.length > 0
		};
	}
	function publish() {
		const value = snapshot();
		for (const listener of [...listeners]) listener(value);
	}
	function record({ role = 'owner', event, ip = '', userAgent = '', channel = 'session', detail = '', attempt, sessionTag = '', isP2p = false }) {
		const entry = {
			id: sequence + 1,
			time: Date.now(),
			role: role === 'guest' ? 'guest' : 'owner',
			event: String(event || 'event'),
			ip: normalizeIp(ip),
			userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 200) : '',
			channel: String(channel || 'session'),
			...(isP2p ? { isP2p: true } : {}),
			...(detail ? { detail: String(detail).slice(0, 200) } : {}),
			...(typeof attempt === 'string' ? { attempt: attempt.slice(0, 120) } : {}),
			...(sessionTag ? { sessionTag: String(sessionTag).slice(0, 16) } : {})
		};
		if (filePath) {
			try { appendFileSync(filePath, JSON.stringify(entry) + '\n'); }
			catch { }
		}
		sequence++;
		entries.push(entry);
		if (entries.length > LIVE_LIMIT) {
			const shifted = entries.shift();
			if (filePath) hasMoreOnDisk = true;
			else archive.push(shifted);
		}
		publish();
		return entry;
	}
	function history({ beforeId = null, limit = 100 } = {}) {
		const capped = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 100));
		const cursor = Number.isInteger(beforeId) && beforeId > 0 ? beforeId : null;
		if (filePath) {
			const result = readFileBefore(filePath, cursor, capped);
			return { entries: result.items, hasMore: result.hasMore };
		}
		const all = [...archive, ...entries].filter(item => cursor === null || item.id < cursor);
		const hasMore = all.length > capped;
		const page = hasMore ? all.slice(all.length - capped) : all;
		return { entries: structuredClone(page), hasMore };
	}
	function setActive(id, info) {
		if (!info) {
			if (active.delete(id)) publish();
			return;
		}
		active.set(id, {
			id,
			role: info.role === 'guest' ? 'guest' : 'owner',
			ip: normalizeIp(info.ip),
			userAgent: typeof info.userAgent === 'string' ? info.userAgent.slice(0, 200) : '',
			connectedAt: info.connectedAt || Date.now(),
			watchingStream: Boolean(info.watchingStream),
			sessionId: info.sessionId || '',
			isP2p: Boolean(info.isP2p)
		});
		publish();
	}
	function updateActive(id, patch) {
		const current = active.get(id);
		if (!current) return;
		Object.assign(current, patch);
		publish();
	}
	return {
		snapshot,
		history,
		record,
		setActive,
		updateActive,
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); }
	};
}
