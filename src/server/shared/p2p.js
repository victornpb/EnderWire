const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const ROOM_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{5,63}$/;
const SIGNAL_PREFIX = 'ew1:';
const MAX_MESSAGE_BYTES = 8_000_000;
const FLAG_BINARY = 0x01;
const FLAG_FINAL = 0x02;

export const P2P_CHUNK_SIZE = 15_000;
export const DEFAULT_P2P_WEB_URL = 'https://victornpb.github.io/EnderWire/';
export const DEFAULT_P2P_TRACKERS = Object.freeze([
	'wss://tracker.openwebtorrent.com',
	'wss://tracker.webtorrent.dev',
	'wss://tracker.novage.com.ua:443/announce'
]);
export const DEFAULT_P2P_ICE_SERVERS = Object.freeze([
	{ urls: 'stun:stun.l.google.com:19302' },
	{ urls: 'stun:stun1.l.google.com:19302' },
	{ urls: 'stun:stun.cloudflare.com:3478' }
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes) {
	if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
	let binary = '';
	for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}

function base64ToBytes(encoded) {
	if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(encoded, 'base64'));
	const binary = atob(encoded);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

const ICE_GATHER_TIMEOUT_MS = 4_500;
const ICE_SRFLX_SETTLE_MS = 500;
const ICE_SRFLX_MAX_MS = 1_200;

// Both peers send a single SDP, so late STUN candidates cannot be added later.
// Finish early once public (srflx/relay) candidates have settled instead of
// waiting several seconds for dead/virtual network interfaces to time out STUN.
export async function gatherIceAfter(pc, action) {
	let hardTimer;
	let settleTimer;
	let srflxMaxTimer;
	let finish;
	let settled = false;
	let actionDone = false;
	let gatheringComplete = false;
	let hasPublicCandidate = false;
	const gathered = new Promise(resolve => {
		finish = () => {
			if (settled) return;
			settled = true;
			resolve();
		};
	});
	function armPublicSettle() {
		if (settled || !actionDone || !hasPublicCandidate) return;
		clearTimeout(settleTimer);
		settleTimer = setTimeout(finish, ICE_SRFLX_SETTLE_MS);
		if (!srflxMaxTimer) {
			srflxMaxTimer = setTimeout(finish, ICE_SRFLX_MAX_MS);
		}
	}
	const timeout = new Promise((_, reject) => {
		hardTimer = setTimeout(() => reject(new Error('ICE gathering timed out.')), ICE_GATHER_TIMEOUT_MS);
	});
	pc.onicegatheringstatechange = () => {
		if (pc.iceGatheringState === 'complete') {
			gatheringComplete = true;
			if (actionDone) finish();
		}
	};
	pc.onicecandidate = event => {
		if (!event?.candidate) {
			gatheringComplete = true;
			if (actionDone) finish();
			return;
		}
		const cand = typeof event.candidate.candidate === 'string' ? event.candidate.candidate : '';
		if (/\btyp\s+(?:srflx|relay)\b/i.test(cand)) {
			hasPublicCandidate = true;
		}
		if (hasPublicCandidate && actionDone) armPublicSettle();
	};
	try {
		await Promise.race([action(), timeout]);
		actionDone = true;
		if (gatheringComplete || pc.iceGatheringState === 'complete') return;
		if (hasPublicCandidate) armPublicSettle();
		await Promise.race([gathered, timeout.catch(() => {})]);
	} finally {
		clearTimeout(hardTimer);
		clearTimeout(settleTimer);
		clearTimeout(srflxMaxTimer);
		pc.onicegatheringstatechange = null;
		pc.onicecandidate = null;
	}
}

export function normalizeP2pRoomCode(value) {
	if (typeof value !== 'string') return '';
	const normalized = value.trim().toLowerCase().replace(/\s+/g, '');
	return ROOM_CODE_PATTERN.test(normalized) ? normalized : '';
}

export function generateP2pRoomCode() {
	const bytes = new Uint8Array(12);
	globalThis.crypto.getRandomValues(bytes);
	let raw = '';
	for (let i = 0; i < bytes.length; i++) raw += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
	return `ew-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeP2pWebUrl(value) {
	if (typeof value !== 'string') return DEFAULT_P2P_WEB_URL;
	const trimmed = value.trim();
	if (!trimmed) return DEFAULT_P2P_WEB_URL;
	try {
		const url = new URL(trimmed);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_P2P_WEB_URL;
		url.hash = '';
		url.search = '';
		return url.toString();
	} catch {
		return DEFAULT_P2P_WEB_URL;
	}
}

export function buildP2pShareUrl(webUrl, roomCode, publicKey = '') {
	const code = normalizeP2pRoomCode(roomCode);
	const base = normalizeP2pWebUrl(webUrl);
	if (!code) return base;
	return `${base}#p2p=${encodeURIComponent(code)}${publicKey ? `&pk=${encodeURIComponent(publicKey)}` : ''}`;
}

export function buildP2pTranscript(roomCode, offerId, offerSdp, answerSdp) {
	return textEncoder.encode(`enderwire:p2p:identity:v1\n${JSON.stringify([roomCode, offerId, offerSdp, answerSdp])}`);
}

export async function verifyP2pAnswer(publicKey, signature, roomCode, offerId, offerSdp, answerSdp) {
	try {
		const decode = value => {
			const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
			const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
			return Uint8Array.from(binary, char => char.charCodeAt(0));
		};
		const key = await crypto.subtle.importKey('raw', decode(publicKey), { name: 'Ed25519' }, false, ['verify']);
		return await crypto.subtle.verify({ name: 'Ed25519' }, key, decode(signature), buildP2pTranscript(roomCode, offerId, offerSdp, answerSdp));
	} catch { return false; }
}

export function randomPeerId(prefix = '-EW0001-') {
	const bytes = new Uint8Array(20 - prefix.length);
	globalThis.crypto.getRandomValues(bytes);
	let id = prefix;
	for (let i = 0; i < bytes.length; i++) id += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
	return id.slice(0, 20);
}

export function randomOfferId() {
	const bytes = new Uint8Array(16);
	globalThis.crypto.getRandomValues(bytes);
	return bytesToBase64(bytes);
}

export async function deriveRoomSecrets(roomCode) {
	const normalized = normalizeP2pRoomCode(roomCode);
	if (!normalized) throw new Error('Invalid P2P room code.');
	const subtle = globalThis.crypto.subtle;
	const hashDigest = new Uint8Array(await subtle.digest('SHA-256', textEncoder.encode(`enderwire:p2p:v1:hash:${normalized}`)));
	const infoHashBytes = hashDigest.subarray(0, 20);
	let infoHash = '';
	for (let i = 0; i < infoHashBytes.length; i++) infoHash += String.fromCharCode(infoHashBytes[i]);
	const keyBytes = await subtle.digest('SHA-256', textEncoder.encode(`enderwire:p2p:v1:key:${normalized}`));
	const aesKey = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
	return { roomCode: normalized, infoHash, aesKey };
}

export async function encryptSignalPayload(aesKey, plaintext) {
	const iv = new Uint8Array(12);
	globalThis.crypto.getRandomValues(iv);
	const cipher = new Uint8Array(await globalThis.crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv },
		aesKey,
		textEncoder.encode(String(plaintext))
	));
	const combined = new Uint8Array(iv.length + cipher.length);
	combined.set(iv, 0);
	combined.set(cipher, iv.length);
	return SIGNAL_PREFIX + bytesToBase64(combined);
}

export async function decryptSignalPayload(aesKey, payload) {
	if (typeof payload !== 'string' || !payload.startsWith(SIGNAL_PREFIX)) throw new Error('Invalid signaling payload');
	const combined = base64ToBytes(payload.slice(SIGNAL_PREFIX.length));
	if (combined.length < 13) throw new Error('Truncated signaling payload');
	const iv = combined.subarray(0, 12);
	const cipher = combined.subarray(12);
	const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipher);
	return textDecoder.decode(plain);
}

export function createChannelEncoder(chunkSize = P2P_CHUNK_SIZE) {
	let nextId = 1;
	return function encode(data, isBinary = false) {
		const payload = isBinary
			? (data instanceof Uint8Array ? data : new Uint8Array(data))
			: textEncoder.encode(String(data));
		const msgId = nextId >>> 0;
		nextId = (nextId + 1) >>> 0;
		if (payload.length === 0) {
			const frame = new Uint8Array(5);
			frame[0] = (isBinary ? FLAG_BINARY : 0) | FLAG_FINAL;
			frame[1] = (msgId >>> 24) & 0xff;
			frame[2] = (msgId >>> 16) & 0xff;
			frame[3] = (msgId >>> 8) & 0xff;
			frame[4] = msgId & 0xff;
			return [frame];
		}
		const chunks = [];
		for (let offset = 0; offset < payload.length; offset += chunkSize) {
			const end = Math.min(offset + chunkSize, payload.length);
			const isFinal = end >= payload.length;
			const frame = new Uint8Array(5 + (end - offset));
			frame[0] = (isBinary ? FLAG_BINARY : 0) | (isFinal ? FLAG_FINAL : 0);
			frame[1] = (msgId >>> 24) & 0xff;
			frame[2] = (msgId >>> 16) & 0xff;
			frame[3] = (msgId >>> 8) & 0xff;
			frame[4] = msgId & 0xff;
			frame.set(payload.subarray(offset, end), 5);
			chunks.push(frame);
		}
		return chunks;
	};
}

export function createChannelDecoder(onMessage) {
	const inflight = new Map();
	return function push(raw) {
		const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
		if (bytes.length < 5) throw new Error('Corrupt P2P frame');
		const flags = bytes[0];
		const isBinary = (flags & FLAG_BINARY) !== 0;
		const isFinal = (flags & FLAG_FINAL) !== 0;
		const msgId = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
		const slice = bytes.subarray(5);
		const existing = inflight.get(msgId);
		if (!existing && isFinal) {
			if (slice.length > MAX_MESSAGE_BYTES) throw new Error('P2P message too large');
			onMessage(isBinary ? slice : textDecoder.decode(slice), isBinary);
			return;
		}
		let entry = existing;
		if (!entry) {
			if (inflight.size >= 8) inflight.clear();
			entry = { isBinary, size: 0, parts: [] };
			inflight.set(msgId, entry);
		}
		entry.size += slice.length;
		if (entry.size > MAX_MESSAGE_BYTES) {
			inflight.delete(msgId);
			throw new Error('P2P message too large');
		}
		entry.parts.push(slice);
		if (!isFinal) return;
		inflight.delete(msgId);
		const assembled = new Uint8Array(entry.size);
		let offset = 0;
		for (const part of entry.parts) {
			assembled.set(part, offset);
			offset += part.length;
		}
		onMessage(entry.isBinary ? assembled : textDecoder.decode(assembled), entry.isBinary);
	};
}
