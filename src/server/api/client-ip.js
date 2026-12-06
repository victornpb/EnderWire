import { isIP } from 'node:net';

export function normalizeIp(address) {
	if (typeof address !== 'string' || !address) return 'unknown';
	return address.startsWith('::ffff:') ? address.slice(7) : address;
}

function validIp(value) {
	if (typeof value !== 'string') return '';
	const address = value.trim();
	return isIP(address) ? normalizeIp(address) : '';
}

function forwardedIp(headers) {
	for (const name of ['cf-connecting-ip', 'true-client-ip', 'x-real-ip']) {
		const address = validIp(headers[name]);
		if (address) return address;
	}
	if (typeof headers['x-forwarded-for'] === 'string') {
		for (const value of headers['x-forwarded-for'].split(',')) {
			const address = validIp(value);
			if (address) return address;
		}
	}
	return '';
}

export function resolveClientIp(request) {
	const direct = normalizeIp(request?.socket?.remoteAddress);
	return forwardedIp(request?.headers || {}) || direct;
}
