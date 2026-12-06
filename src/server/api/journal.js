import { appendFileSync, closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

export function createJournal(directory) {
	const entries = [];
	const archive = [];
	const seen = new Set();
	const listeners = new Set();
	let sequence = 0;
	let hasMoreOnDisk = false;
	const errors = new Map();
	function readFileBefore(file, beforeId, limit) {
		if (!existsSync(file)) return { items: [], hasMore: false };
		const fd = openSync(file, 'r');
		try {
			const size = fstatSync(fd).size;
			const chunkSize = 65_536;
			let pos = size;
			let carry = Buffer.alloc(0);
			const found = [];
			let hasMore = false;
			while (pos > 0 && !hasMore) {
				const readStart = Math.max(0, pos - chunkSize);
				const length = pos - readStart;
				const chunk = Buffer.alloc(length);
				readSync(fd, chunk, 0, length, readStart);
				pos = readStart;
				const combined = carry.length ? Buffer.concat([chunk, carry]) : chunk;
				let end = combined.length;
				const firstNewline = pos > 0 ? combined.indexOf(10) : -1;
				const floor = pos > 0 ? (firstNewline >= 0 ? firstNewline + 1 : combined.length) : 0;
				for (let idx = combined.lastIndexOf(10, end - 1); ; ) {
					const lineStart = idx >= floor ? idx + 1 : floor;
					if (end > lineStart) {
						const text = combined.subarray(lineStart, end).toString('utf8').trim();
						if (text) {
							try {
								const entry = JSON.parse(text);
								if (beforeId == null || entry.id < beforeId) {
									if (found.length < limit) found.push(entry);
									else { hasMore = true; break; }
								}
							} catch { }
						}
					}
					if (idx < floor) break;
					end = idx;
					idx = end > 0 ? combined.lastIndexOf(10, end - 1) : -1;
				}
				carry = pos > 0 ? combined.subarray(0, floor) : Buffer.alloc(0);
			}
			found.reverse();
			return { items: found, hasMore };
		} finally { closeSync(fd); }
	}
	if (directory) {
		mkdirSync(directory, { recursive: true });
		for (const stream of ['chat', 'event']) {
			const file = join(directory, stream + '.jsonl');
			if (!existsSync(file)) continue;
			const fd = openSync(file, 'r+');
			try {
				const size = fstatSync(fd).size;
				const offset = Math.max(0, size - 1_048_576);
				if (offset > 0) hasMoreOnDisk = true;
				const bytes = Buffer.alloc(size - offset);
				readSync(fd, bytes, 0, bytes.length, offset);
				const end = bytes.lastIndexOf(10);
				if (offset && end < 0) throw new Error('Log entry exceeds the startup read window: ' + file);
				// A process interruption can leave one unfinished JSON line.
				if (end < bytes.length - 1) ftruncateSync(fd, offset + end + 1);
				const start = offset ? bytes.indexOf(10) + 1 : 0;
				for (const line of bytes.subarray(start, end + 1).toString('utf8').split('\n')) {
					if (!line) continue;
					const entry = JSON.parse(line);
					entries.push(entry); sequence = Math.max(sequence, entry.id);
					if (entry.stream === 'chat') seen.add(JSON.stringify([entry.session, entry.sourceId, entry.time]));
				}
			} finally { closeSync(fd); }
		}
	}
	entries.sort((a, b) => a.id - b.id);
	if (entries.length > 200) {
		hasMoreOnDisk = true;
		entries.splice(0, entries.length - 200);
	}
	function snapshot() { return { entries: structuredClone(entries), hasMore: hasMoreOnDisk || archive.length > 0, error: [...errors.values()].join(' ') }; }
	function publish() { for (const listener of listeners) listener(snapshot()); }
	function history({ beforeId = null, limit = 100, streams = ['chat', 'event'] } = {}) {
		const cappedLimit = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 100));
		const activeStreams = (Array.isArray(streams) ? streams : ['chat', 'event']).filter(s => s === 'chat' || s === 'event');
		if (!activeStreams.length) return { entries: [], hasMore: false };
		const cursor = Number.isInteger(beforeId) && beforeId > 0 ? beforeId : null;
		if (directory) {
			const merged = [];
			let anyMore = false;
			for (const stream of activeStreams) {
				const result = readFileBefore(join(directory, stream + '.jsonl'), cursor, cappedLimit);
				merged.push(...result.items);
				if (result.hasMore) anyMore = true;
			}
			merged.sort((a, b) => a.id - b.id);
			const hasMore = anyMore || merged.length > cappedLimit;
			const page = merged.length > cappedLimit ? merged.slice(merged.length - cappedLimit) : merged;
			return { entries: page, hasMore };
		}
		const all = [...archive, ...entries].filter(entry => activeStreams.includes(entry.stream) && (cursor === null || entry.id < cursor));
		all.sort((a, b) => a.id - b.id);
		const hasMore = all.length > cappedLimit;
		const page = hasMore ? all.slice(all.length - cappedLimit) : all;
		return { entries: structuredClone(page), hasMore };
	}
	function append(stream, kind, text, session, time, sourceId, textRich) {
		const entry = { id: sequence + 1, time, recordedAt: Date.now(), stream, kind, text, session, sourceId };
		if (textRich) entry.textRich = structuredClone(textRich);
		try { if (directory) appendFileSync(join(directory, stream + '.jsonl'), JSON.stringify(entry) + '\n'); }
		catch (error) { errors.set(stream, 'Could not save ' + stream + ' log: ' + error.message); publish(); throw error; }
		errors.delete(stream); errors.delete('recorder');
		sequence++; entries.push(entry);
		if (entries.length > 200) {
			const shifted = entries.shift();
			if (directory) hasMoreOnDisk = true;
			else archive.push(shifted);
		}
		publish(); return entry;
	}
	return {
		snapshot,
		history,
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); },
		failure(message) { if (!errors.size) { errors.set('recorder', message); publish(); } },
		chat(state) {
			for (const message of state.chat) {
				const key = JSON.stringify([state.session, message.id, message.time]);
				if (seen.has(key)) continue;
				append('chat', message.kind, message.text, state.session, message.time, message.id, message.textRich);
				seen.add(key);
				if (seen.size > 10000) seen.delete(seen.values().next().value);
			}
		},
		event(text, { kind = 'info', session = null } = {}) { return append('event', kind, text, session, Date.now(), null); }
	};
}

export function recordJournal({ journal, channel, sell, orders, market }) {
	let previous;
	const unsubscribers = [];
	function record(action) { try { action(); } catch (error) { journal.failure('Log recording failed: ' + error.message); } }
	const subscription = channel('/events').subscribe(state => {
		record(() => {
			if (!state) { if (previous) journal.event('Minecraft bridge disconnected.', { kind: 'warning' }); previous = null; return; }
			journal.chat(state);
			if (!previous || previous.session !== state.session || previous.connected !== state.connected) journal.event(state.connected ? 'Minecraft player connected: ' + state.player.name : 'Minecraft player disconnected.', { session: state.session });
			if (!previous || previous.enabled !== state.enabled) journal.event(state.enabled ? 'Remote controls enabled.' : 'Remote controls disabled.', { session: state.session });
			if (previous && previous.paused !== state.paused) journal.event(state.paused ? 'Game pause menu opened.' : 'Game resumed.', { session: state.session });
			previous = { session: state.session, connected: state.connected, enabled: state.enabled, paused: state.paused };
		});
	});
	for (const [name, service] of [['Auto sell', sell], ['Order collection', orders], ['Market search', market]]) {
		let last;
		unsubscribers.push(service.subscribe(job => record(() => {
			const key = JSON.stringify([job.id, job.phase, job.listed, job.collected, job.page, job.error]);
			if (key === last) return;
			if (job.id) {
				let text = name + ': ' + job.phase.replaceAll('-', ' ') + '.';
				if (name === 'Auto sell') text += ' ' + job.listed + ' stacks listed.';
				if (name === 'Order collection') text += ' ' + job.collected + ' items collected.';
				if (name === 'Market search') text += ' Page ' + job.page + '.';
				if (job.error) text += ' ' + job.error;
				journal.event(text, { kind: job.error ? 'error' : 'info' });
			}
			last = key;
		})));
	}
	record(() => journal.event('Log recording started.'));
	return { close() { subscription.close(); for (const unsubscribe of unsubscribers) unsubscribe(); record(() => journal.event('Log recording stopped.')); } };
}
