import { isIP } from 'node:net';
import { normalizeIp } from './client-ip.js';

export const defaultIpProtection = Object.freeze({
	cooldownEnabled: true,
	cooldownMaxAttempts: 5,
	cooldownSeconds: 60,
	autoBlockEnabled: true,
	autoBlockAttempts: 15,
	autoBlockMinutes: 60
});

export function normalizeIpProtection(raw) {
	const value = raw && typeof raw === 'object' ? raw : {};
	return {
		cooldownEnabled: typeof value.cooldownEnabled === 'boolean' ? value.cooldownEnabled : defaultIpProtection.cooldownEnabled,
		cooldownMaxAttempts: Number.isInteger(value.cooldownMaxAttempts) && value.cooldownMaxAttempts >= 1 && value.cooldownMaxAttempts <= 100
			? value.cooldownMaxAttempts : defaultIpProtection.cooldownMaxAttempts,
		cooldownSeconds: Number.isInteger(value.cooldownSeconds) && value.cooldownSeconds >= 5 && value.cooldownSeconds <= 86400
			? value.cooldownSeconds : defaultIpProtection.cooldownSeconds,
		autoBlockEnabled: typeof value.autoBlockEnabled === 'boolean' ? value.autoBlockEnabled : defaultIpProtection.autoBlockEnabled,
		autoBlockAttempts: Number.isInteger(value.autoBlockAttempts) && value.autoBlockAttempts >= 2 && value.autoBlockAttempts <= 500
			? value.autoBlockAttempts : defaultIpProtection.autoBlockAttempts,
		autoBlockMinutes: Number.isInteger(value.autoBlockMinutes) && value.autoBlockMinutes >= 0 && value.autoBlockMinutes <= 43200
			? value.autoBlockMinutes : defaultIpProtection.autoBlockMinutes
	};
}

export function validateIpProtectionPatch(patch, current) {
	if (!patch || Array.isArray(patch) || typeof patch !== 'object') {
		const error = new Error('ipProtection must be an object.');
		error.status = 400; error.publicMessage = error.message; throw error;
	}
	const next = { ...current };
	if (Object.hasOwn(patch, 'cooldownEnabled')) {
		if (typeof patch.cooldownEnabled !== 'boolean') { const e = new Error('cooldownEnabled must be a boolean.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.cooldownEnabled = patch.cooldownEnabled;
	}
	if (Object.hasOwn(patch, 'cooldownMaxAttempts')) {
		const n = Number(patch.cooldownMaxAttempts);
		if (!Number.isInteger(n) || n < 1 || n > 100) { const e = new Error('cooldownMaxAttempts must be an integer between 1 and 100.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.cooldownMaxAttempts = n;
	}
	if (Object.hasOwn(patch, 'cooldownSeconds')) {
		const n = Number(patch.cooldownSeconds);
		if (!Number.isInteger(n) || n < 5 || n > 86400) { const e = new Error('cooldownSeconds must be an integer between 5 and 86400.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.cooldownSeconds = n;
	}
	if (Object.hasOwn(patch, 'autoBlockEnabled')) {
		if (typeof patch.autoBlockEnabled !== 'boolean') { const e = new Error('autoBlockEnabled must be a boolean.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.autoBlockEnabled = patch.autoBlockEnabled;
	}
	if (Object.hasOwn(patch, 'autoBlockAttempts')) {
		const n = Number(patch.autoBlockAttempts);
		if (!Number.isInteger(n) || n < 2 || n > 500) { const e = new Error('autoBlockAttempts must be an integer between 2 and 500.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.autoBlockAttempts = n;
	}
	if (Object.hasOwn(patch, 'autoBlockMinutes')) {
		const n = Number(patch.autoBlockMinutes);
		if (!Number.isInteger(n) || n < 0 || n > 43200) { const e = new Error('autoBlockMinutes must be an integer between 0 and 43200.'); e.status = 400; e.publicMessage = e.message; throw e; }
		next.autoBlockMinutes = n;
	}
	return next;
}

export function parseValidIp(value) {
	if (typeof value !== 'string') return '';
	const normalized = normalizeIp(value.trim());
	return normalized !== 'unknown' && isIP(normalized) ? normalized : '';
}

function formatDuration(seconds) {
	if (seconds < 60) return `${seconds}s`;
	const mins = Math.ceil(seconds / 60);
	return mins === 1 ? '1 minute' : `${mins} minutes`;
}

export function createIpGuard({ preferences, getPolicy = () => defaultIpProtection, now = () => Date.now() } = {}) {
	const blocked = new Map();
	const attempts = new Map();
	const logThrottle = new Map();
	const listeners = new Set();

	const saved = preferences?.read();
	if (Array.isArray(saved?.blocked)) {
		const currentNow = now();
		for (const item of saved.blocked) {
			const ip = parseValidIp(item?.ip);
			if (!ip) continue;
			const expiresAt = typeof item.expiresAt === 'number' && Number.isFinite(item.expiresAt) ? item.expiresAt : null;
			if (expiresAt !== null && expiresAt <= currentNow) continue;
			blocked.set(ip, {
				ip,
				source: item.source === 'auto' ? 'auto' : 'manual',
				reason: typeof item.reason === 'string' ? item.reason.slice(0, 200) : '',
				createdAt: typeof item.createdAt === 'number' ? item.createdAt : currentNow,
				expiresAt
			});
		}
	}

	function persist() {
		preferences?.save({ blocked: [...blocked.values()] });
	}

	function prune(currentNow = now()) {
		let changed = false;
		for (const [ip, item] of blocked) {
			if (item.expiresAt !== null && item.expiresAt <= currentNow) {
				blocked.delete(ip);
				changed = true;
			}
		}
		if (changed) persist();
		for (const [ip, entry] of attempts) {
			if (entry.windowUntil <= currentNow && entry.cooldownUntil <= currentNow) {
				attempts.delete(ip);
			}
		}
		return changed;
	}

	function snapshot() {
		const currentNow = now();
		prune(currentNow);
		const blockedList = [...blocked.values()]
			.map(item => ({ ...item }))
			.sort((a, b) => b.createdAt - a.createdAt);
		const cooldownList = [];
		for (const [ip, entry] of attempts) {
			if (entry.cooldownUntil > currentNow) {
				cooldownList.push({
					ip,
					failures: entry.failures,
					cooldownUntil: entry.cooldownUntil
				});
			}
		}
		cooldownList.sort((a, b) => b.cooldownUntil - a.cooldownUntil);
		return { blocked: blockedList, cooldowns: cooldownList };
	}

	function publish() {
		const value = snapshot();
		for (const listener of [...listeners]) listener(value);
	}

	function getBlock(address) {
		const ip = parseValidIp(address);
		if (!ip) return null;
		const currentNow = now();
		const item = blocked.get(ip);
		if (!item) return null;
		if (item.expiresAt !== null && item.expiresAt <= currentNow) {
			blocked.delete(ip);
			persist();
			publish();
			return null;
		}
		return item;
	}

	function check(address) {
		const ip = parseValidIp(address);
		if (!ip) return { allowed: true };
		const currentNow = now();
		const block = getBlock(ip);
		if (block) {
			const retryAfterSec = block.expiresAt !== null ? Math.max(1, Math.ceil((block.expiresAt - currentNow) / 1000)) : null;
			return {
				allowed: false,
				status: 403,
				code: 'blocked',
				retryAfterSec,
				error: retryAfterSec ? `Access from this IP is blocked. Try again in ${formatDuration(retryAfterSec)}.` : 'Access from this IP address is blocked.'
			};
		}
		const policy = getPolicy();
		if (policy.cooldownEnabled) {
			const entry = attempts.get(ip);
			if (entry && entry.cooldownUntil > currentNow) {
				const retryAfterSec = Math.max(1, Math.ceil((entry.cooldownUntil - currentNow) / 1000));
				return {
					allowed: false,
					status: 429,
					code: 'cooldown',
					retryAfterSec,
					error: `Too many failed attempts. Try again in ${formatDuration(retryAfterSec)}.`
				};
			}
		}
		return { allowed: true };
	}

	function recordSuccess(address) {
		const ip = parseValidIp(address);
		if (!ip) return;
		const hadCooldown = (attempts.get(ip)?.cooldownUntil || 0) > now();
		if (attempts.delete(ip) && hadCooldown) publish();
	}

	function recordFailure(address) {
		const ip = parseValidIp(address);
		if (!ip) return { status: 401, code: 'failed', error: 'Invalid password' };
		const currentNow = now();
		const policy = getPolicy();
		const windowMs = Math.max(policy.cooldownSeconds * 2000, 15 * 60_000);
		const prior = attempts.get(ip);
		const failures = prior && prior.windowUntil > currentNow ? prior.failures + 1 : 1;

		if (policy.autoBlockEnabled && failures >= policy.autoBlockAttempts) {
			attempts.delete(ip);
			const expiresAt = policy.autoBlockMinutes > 0 ? currentNow + policy.autoBlockMinutes * 60_000 : null;
			const entry = {
				ip,
				source: 'auto',
				reason: `Auto-blocked after ${failures} failed login attempts`,
				createdAt: currentNow,
				expiresAt
			};
			blocked.set(ip, entry);
			persist();
			publish();
			const retryAfterSec = expiresAt !== null ? Math.max(1, Math.ceil((expiresAt - currentNow) / 1000)) : null;
			return {
				status: 403,
				code: 'auto-blocked',
				blockedEntry: { ...entry },
				retryAfterSec,
				error: retryAfterSec ? `Too many failed attempts. IP blocked for ${formatDuration(retryAfterSec)}.` : 'Too many failed attempts. This IP address has been blocked.'
			};
		}

		let cooldownUntil = 0;
		let triggeredCooldown = false;
		if (policy.cooldownEnabled && failures >= policy.cooldownMaxAttempts) {
			cooldownUntil = currentNow + policy.cooldownSeconds * 1000;
			triggeredCooldown = true;
		}
		attempts.set(ip, { failures, windowUntil: currentNow + windowMs, cooldownUntil });
		if (attempts.size > 2000) attempts.delete(attempts.keys().next().value);
		if (triggeredCooldown) publish();

		return {
			status: 401,
			code: triggeredCooldown ? 'cooldown-started' : 'failed',
			failures,
			cooldownSeconds: triggeredCooldown ? policy.cooldownSeconds : 0
		};
	}

	function block(address, { reason = 'Blocked manually', source = 'manual', minutes = 0 } = {}) {
		const ip = parseValidIp(address);
		if (!ip) {
			const error = new Error('Enter a valid IPv4 or IPv6 address.');
			error.status = 400; error.publicMessage = error.message; throw error;
		}
		const currentNow = now();
		const expiresAt = Number.isInteger(minutes) && minutes > 0 ? currentNow + minutes * 60_000 : null;
		const entry = {
			ip,
			source: source === 'auto' ? 'auto' : 'manual',
			reason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 200) : 'Blocked manually',
			createdAt: currentNow,
			expiresAt
		};
		blocked.set(ip, entry);
		attempts.delete(ip);
		persist();
		publish();
		return { ...entry };
	}

	function unblock(address) {
		const ip = parseValidIp(address);
		if (!ip) {
			const error = new Error('Enter a valid IPv4 or IPv6 address.');
			error.status = 400; error.publicMessage = error.message; throw error;
		}
		const removedBlock = blocked.delete(ip);
		const removedAttempt = attempts.delete(ip);
		if (removedBlock) persist();
		if (removedBlock || removedAttempt) publish();
		return { ip, removedBlock, removedAttempt };
	}

	function shouldLogBlocked(address, intervalMs = 30_000) {
		const ip = parseValidIp(address) || String(address || 'unknown');
		const currentNow = now();
		const last = logThrottle.get(ip) || 0;
		if (currentNow - last < intervalMs) return false;
		logThrottle.set(ip, currentNow);
		if (logThrottle.size > 1000) logThrottle.delete(logThrottle.keys().next().value);
		return true;
	}

	return {
		snapshot,
		isBlocked: address => Boolean(getBlock(address)),
		check,
		recordSuccess,
		recordFailure,
		block,
		unblock,
		shouldLogBlocked,
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); }
	};
}
