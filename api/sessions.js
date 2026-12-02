import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';

export function createSessions(path, password) {
	const passwordHash = createHash('sha256').update(password).digest('hex');
	let entries = [];
	if (path && existsSync(path)) {
		const saved = JSON.parse(readFileSync(path, 'utf8'));
		if (saved.passwordHash === passwordHash) entries = saved.entries.filter(([, expires]) => expires > Date.now());
	}
	const sessions = new Map(entries);
	function save() {
		if (!path) return;
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path + '.tmp', JSON.stringify({ passwordHash, entries: [...sessions] }) + '\n', { mode: 0o600 });
		renameSync(path + '.tmp', path);
	}
	// Persist pruning and password invalidation before accepting connections.
	if (path && existsSync(path)) save();
	return {
		get size() { return sessions.size; },
		get(id) { return sessions.get(id); },
		keys() { return sessions.keys(); },
		[Symbol.iterator]() { return sessions[Symbol.iterator](); },
		set(id, expires) { sessions.set(id, expires); save(); },
		delete(id) { if (sessions.delete(id)) save(); }
	};
}
