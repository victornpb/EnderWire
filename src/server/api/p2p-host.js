import { EventEmitter } from 'node:events';
import { sign as signBytes, createPrivateKey } from 'node:crypto';
import { WebSocket } from 'ws';
import { RTCPeerConnection } from 'werift';
import {
	DEFAULT_P2P_ICE_SERVERS,
	DEFAULT_P2P_TRACKERS,
	DEFAULT_P2P_WEB_URL,
	buildP2pShareUrl,
	createChannelDecoder,
	createChannelEncoder,
	decryptSignalPayload,
	deriveRoomSecrets,
	gatherIceAfter,
	encryptSignalPayload,
	normalizeP2pRoomCode,
	normalizeP2pWebUrl,
	randomPeerId
} from '../shared/p2p.js';

const MAX_P2P_PEERS = 8;
const HANDSHAKE_TIMEOUT_MS = 25_000;
const MIN_ANNOUNCE_INTERVAL_MS = 20_000;
const MAX_ANNOUNCE_INTERVAL_MS = 120_000;
const DEFAULT_ANNOUNCE_INTERVAL_MS = 60_000;
const INITIAL_RETRY_BACKOFF_MS = 2_000;
const MAX_RETRY_BACKOFF_MS = 30 * 60 * 1000; // 30 minutes
const TRACKER_HANDSHAKE_TIMEOUT_MS = 10_000;
const TRACKER_REANNOUNCE_ACK_TIMEOUT_MS = 15_000;
const DISCONNECT_GRACE_MS = 5_000;
const ROTATION_CHANNEL_TIMEOUT_MS = 3_000;

function extractRemoteIpFromSdp(sdp) {
	if (typeof sdp !== 'string') return '';
	// Prefer server-reflexive (srflx) public IP, fall back to host IP
	const srflx = /a=candidate:\S+\s+\d+\s+udp\s+\d+\s+([0-9a-fA-F:.]+)\s+\d+\s+typ\s+srflx/i.exec(sdp);
	if (srflx && srflx[1] && !srflx[1].endsWith('.local')) return srflx[1];
	const host = /a=candidate:\S+\s+\d+\s+udp\s+\d+\s+([0-9a-fA-F:.]+)\s+\d+\s+typ\s+host/i.exec(sdp);
	if (host && host[1] && !host[1].endsWith('.local')) return host[1];
	return '';
}

function createDataChannelAdapter(dc) {
	const emitter = new EventEmitter();
	const encode = createChannelEncoder();
	let closed = false;
	let rotationTimer = null;
	let rotationFinished = false;
	const stateMap = { connecting: 0, open: 1, closing: 2, closed: 3 };
	Object.defineProperties(emitter, {
		readyState: {
			enumerable: true,
			get() {
				if (closed) return 3;
				return stateMap[dc.readyState] ?? 1;
			}
		},
		bufferedAmount: {
			enumerable: true,
			get() {
				return Number.isFinite(dc.bufferedAmount) ? dc.bufferedAmount : 0;
			}
		}
	});
	Object.defineProperty(emitter, 'rotationFinished', { enumerable: true, get: () => rotationFinished });
	const adapter = Object.assign(emitter, {
		isP2p: true,
		send(data, options) {
			if (closed || adapter.readyState !== 1) return;
			const isBinary = Boolean(options?.binary) || (typeof data !== 'string' && !(data instanceof String));
			const chunks = encode(data, isBinary);
			for (const chunk of chunks) {
				if (closed) break;
				try { dc.send(Buffer.from(chunk)); }
				catch { adapter.close(4500, 'Send failed'); break; }
			}
		},
		ping() {},
		close(code = 1000, reason = '') {
			if (closed) return;
			closed = true;
			clearTimeout(rotationTimer);
			try {
				if (dc.readyState === 'open') {
					const notice = encode(JSON.stringify({ type: '__p2p_close', code, reason }), false);
					for (const chunk of notice) dc.send(Buffer.from(chunk));
				}
			} catch { }
			try { dc.close(); } catch { }
			emitter.emit('close', code, reason);
		},
		terminate() {
			if (closed) return;
			closed = true;
			clearTimeout(rotationTimer);
			try { dc.close(); } catch { }
			emitter.emit('close', 1006, 'Terminated');
		},
		finishRotation(payload) {
			if (closed || typeof payload !== 'string') return;
			try {
				if (adapter.readyState === 1) {
					for (const chunk of encode(payload, false)) dc.send(Buffer.from(chunk));
				}
			} catch { }
			closed = true;
			rotationFinished = true;
			emitter.emit('close', 1000, 'Rotated');
			rotationTimer = setTimeout(() => {
				try { dc.close(); } catch { }
				emitter.emit('rotationEnd');
			}, ROTATION_CHANNEL_TIMEOUT_MS);
		}
	});
	const decode = createChannelDecoder((payload, isBinary) => {
		if (closed) return;
		if (!isBinary && typeof payload === 'string') {
			emitter.emit('message', Buffer.from(payload, 'utf8'), false);
		} else {
			emitter.emit('message', Buffer.from(payload), true);
		}
	});
	dc.onmessage = event => {
		if (closed) return;
		try {
			const data = event?.data ?? event;
			if (typeof data === 'string') {
				emitter.emit('message', Buffer.from(data, 'utf8'), false);
			} else {
				const bytes = data instanceof Uint8Array ? data : Buffer.isBuffer(data) ? data : new Uint8Array(data);
				decode(bytes);
			}
		} catch {
			adapter.close(4400, 'Invalid P2P frame');
		}
	};
	dc.onclose = () => {
		if (rotationFinished) {
			clearTimeout(rotationTimer);
			emitter.emit('rotationEnd');
			return;
		}
		if (closed) return;
		closed = true;
		emitter.emit('close', 1000, '');
	};
	dc.onerror = error => {
		emitter.emit('error', error);
	};
	return adapter;
}

export function createP2pHost({
	attachClient,
	trackers = DEFAULT_P2P_TRACKERS,
	iceServers = DEFAULT_P2P_ICE_SERVERS,
	WebSocketImpl = WebSocket,
	RTCPeerConnectionImpl = RTCPeerConnection,
	onReady = () => {},
	onError = () => {}
}) {
	const trackerUrls = [...new Set((trackers || []).filter(url => typeof url === 'string' && /^wss?:\/\//.test(url)))];
	let identity = null;
	let identityEnabled = false;
	let publicKey = '';
	const listeners = new Set();
	const trackerStates = new Map();
	const peers = new Map();
	const seenOffers = new Map();
	let enabled = false;
	let roomCode = '';
	let webUrl = DEFAULT_P2P_WEB_URL;
	let secrets = null;
	let peerId = '';
	let generation = 0;
	let lastError = '';
	let announcedReady = false;

	function connectedTrackerCount() {
		let count = 0;
		for (const item of trackerStates.values()) {
			if (item.ready) count++;
		}
		return count;
	}

	function snapshot() {
		const connected = connectedTrackerCount();
		let state = 'disabled';
		if (enabled) {
			if (connected > 0) state = 'ready';
			else if (trackerUrls.length > 0) state = 'connecting';
			else state = 'error';
		}
		const trackers = trackerUrls.map(url => {
			const st = trackerStates.get(url);
			const status = !enabled ? 'disabled' : st?.ready ? 'connected' : st?.ws ? 'connecting' : 'disconnected';
			return { url, status, error: st?.lastError || '' };
		});
		return {
			enabled,
			state,
			roomCode,
			webUrl,
			shareUrl: enabled && roomCode ? buildP2pShareUrl(webUrl, roomCode, identityEnabled ? publicKey : '') : '',
			identityEnabled,
			identityPublicKey: identityEnabled ? publicKey : '',
			trackersConnected: connected,
			trackersTotal: trackerUrls.length,
			trackers,
			peers: peers.size,
			lastError
		};
	}

	function notify() {
		const value = snapshot();
		if (enabled && value.state === 'ready' && !announcedReady) {
			announcedReady = true;
			try { onReady(value); } catch { }
		}
		for (const listener of [...listeners]) {
			try { listener(value); } catch { }
		}
	}

	function pruneSeenOffers() {
		const now = Date.now();
		for (const [key, value] of seenOffers) {
			if (value.expires <= now) seenOffers.delete(key);
		}
		if (seenOffers.size > 200) seenOffers.clear();
	}

	function sendAnswerToOffer(offer, runGeneration) {
		if (!offer?.answer || runGeneration !== generation) return;
		const payload = JSON.stringify(offer.answer);
		for (const ws of offer.targets) {
			if (offer.sent.has(ws)) continue;
			if (ws.readyState !== WebSocketImpl.OPEN) continue;
			try { ws.send(payload); offer.sent.add(ws); } catch { }
		}
	}

	async function handleOffer(trackerState, message, runGeneration) {
		if (!enabled || runGeneration !== generation || !secrets) return;
		if (!message.offer || typeof message.offer.sdp !== 'string' || typeof message.offer_id !== 'string' || typeof message.peer_id !== 'string') return;
		if (message.peer_id === peerId) return;
		pruneSeenOffers();
		const offerKey = `${message.peer_id}:${message.offer_id}`;
		const existingOffer = seenOffers.get(offerKey);
		if (existingOffer) {
			if (trackerState.ws) existingOffer.targets.add(trackerState.ws);
			sendAnswerToOffer(existingOffer, runGeneration);
			return;
		}
		if (peers.size >= MAX_P2P_PEERS) return;
		const offeringSocket = trackerState.ws;
		const offerRecord = { expires: Date.now() + 60_000, targets: new Set(offeringSocket ? [offeringSocket] : []), sent: new Set(), answer: null };
		seenOffers.set(offerKey, offerRecord);

		let remoteSdp;
		let offerSigned = false;
		try {
			const decryptedOffer = await decryptSignalPayload(secrets.aesKey, message.offer.sdp);
			let offerPayload;
			try { offerPayload = JSON.parse(decryptedOffer); } catch { offerPayload = null; }
			remoteSdp = offerPayload && typeof offerPayload === 'object' ? offerPayload.sdp : decryptedOffer;
			offerSigned = offerPayload?.signed === true;
		} catch {
			seenOffers.delete(offerKey);
			return;
		}
		if (identityEnabled && (!identity || !offerSigned)) { seenOffers.delete(offerKey); return; }
		if (runGeneration !== generation || !enabled) return;
		if (trackerState.ws === offeringSocket && offeringSocket?.readyState === WebSocketImpl.OPEN) {
			trackerState.ready = true;
			trackerState.awaitingAck = false;
			clearTimeout(trackerState.ackTimer);
			trackerState.lastError = '';
			lastError = '';
			notify();
		}

		const remoteIp = extractRemoteIpFromSdp(remoteSdp) || 'p2p';
		const pc = new RTCPeerConnectionImpl({ iceServers: [...iceServers] });
		const entry = {
			id: offerKey,
			pc,
			remoteIp,
			channels: new Set(),
			handshakeTimer: null,
			disconnectedTimer: null,
			closed: false
		};
		peers.set(offerKey, entry);

		function cleanupPeer() {
			if (entry.closed) return;
			entry.closed = true;
			clearTimeout(entry.handshakeTimer);
			clearTimeout(entry.disconnectedTimer);
			for (const adapter of entry.channels) {
				try { adapter.terminate(); } catch { }
			}
			entry.channels.clear();
			try { pc.close(); } catch { }
			if (peers.delete(offerKey)) notify();
		}

		entry.handshakeTimer = setTimeout(() => {
			if (entry.channels.size === 0) cleanupPeer();
		}, HANDSHAKE_TIMEOUT_MS);

		pc.onconnectionstatechange = () => {
			const state = pc.connectionState;
			if (state === 'failed' || state === 'closed') cleanupPeer();
			else if (state === 'disconnected') {
				clearTimeout(entry.disconnectedTimer);
				entry.disconnectedTimer = setTimeout(() => {
					if (!entry.closed && pc.connectionState === 'disconnected') cleanupPeer();
				}, DISCONNECT_GRACE_MS);
			} else clearTimeout(entry.disconnectedTimer);
		};

		pc.ondatachannel = event => {
			if (entry.closed || !enabled || runGeneration !== generation) return;
			const dc = event.channel;
			const label = dc?.label;
			if (label !== 'control' && label !== 'screenshots') {
				try { dc.close(); } catch { }
				return;
			}
			clearTimeout(entry.handshakeTimer);
			const path = label === 'control' ? '/api/control' : '/api/screenshots';
			const adapter = createDataChannelAdapter(dc);
			entry.channels.add(adapter);
			adapter.on('close', () => {
				if (!adapter.rotationFinished) entry.channels.delete(adapter);
				if (label === 'control' && !adapter.rotationFinished && ![...entry.channels].some(item => item.rotationFinished)) cleanupPeer();
			});
			adapter.on('rotationEnd', () => {
				entry.channels.delete(adapter);
				cleanupPeer();
			});
			attachClient(adapter, {
				path,
				ip: remoteIp,
				userAgent: 'P2P WebRTC',
				sessionIdValue: '',
				isP2p: true,
				p2pPeerId: entry.id
			});
			notify();
		};

		try {
			await pc.setRemoteDescription({ type: 'offer', sdp: remoteSdp });
			const answer = await pc.createAnswer();
			await gatherIceAfter(pc, () => pc.setLocalDescription(answer));
			if (entry.closed || !enabled || runGeneration !== generation) {
				cleanupPeer();
				return;
			}
			const localSdp = pc.localDescription?.sdp || answer.sdp;
			let answerPayload = localSdp;
			if (identityEnabled) {
				const { buildP2pTranscript } = await import('../shared/p2p.js');
				const transcript = buildP2pTranscript(secrets.roomCode, message.offer_id, remoteSdp, localSdp);
				answerPayload = JSON.stringify({ sdp: localSdp, signature: signBytes(null, Buffer.from(transcript), createPrivateKey({ key: Buffer.from(identity, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64url') });
			}
			const encryptedAnswer = await encryptSignalPayload(secrets.aesKey, answerPayload);
			offerRecord.answer = {
					action: 'announce',
					info_hash: secrets.infoHash,
					peer_id: peerId,
					to_peer_id: message.peer_id,
					offer_id: message.offer_id,
					answer: { type: 'answer', sdp: encryptedAnswer }
			};
			sendAnswerToOffer(offerRecord, runGeneration);
		} catch (error) {
			cleanupPeer();
			if (runGeneration !== generation) return;
			lastError = error?.message || 'WebRTC answer failed';
			onError(lastError);
		}
	}

	function connectTracker(url, runGeneration) {
		if (!enabled || runGeneration !== generation || !secrets) return;
		const state = trackerStates.get(url) || { url, ws: null, connected: false, ready: false, awaitingAck: false, lastError: '', failures: 0, backoffMs: INITIAL_RETRY_BACKOFF_MS, reconnectTimer: null, announceTimer: null, ackTimer: null };
		trackerStates.set(url, state);
		clearTimeout(state.reconnectTimer);
		clearTimeout(state.announceTimer);

		function sendAnnounce() {
			if (!enabled || runGeneration !== generation || !secrets) return;
			if (!state.ws || state.ws.readyState !== WebSocketImpl.OPEN) return;
			try {
				state.ws.send(JSON.stringify({
					action: 'announce',
					info_hash: secrets.infoHash,
					peer_id: peerId,
					numwant: 0,
					uploaded: 0,
					downloaded: 0,
					left: 1
				}));
				state.awaitingAck = true;
				clearTimeout(state.ackTimer);
				const ackTimeoutMs = state.ready ? TRACKER_REANNOUNCE_ACK_TIMEOUT_MS : TRACKER_HANDSHAKE_TIMEOUT_MS;
				state.ackTimer = setTimeout(() => {
					if (runGeneration !== generation || state.ws !== ws || !state.awaitingAck) return;
					state.awaitingAck = false;
					state.lastError = 'Tracker announce acknowledgement timed out';
					state.ready = false;
					if (connectedTrackerCount() === 0) lastError = state.lastError;
					notify();
					try { ws.terminate?.(); } catch { try { ws.close(); } catch { } }
				}, ackTimeoutMs);
			} catch (error) {
				state.lastError = error?.message || 'Tracker announce failed';
				lastError = state.lastError;
				notify();
				try { ws.close(); } catch { }
			}
		}

		function scheduleAnnounce(delay) {
			clearTimeout(state.announceTimer);
			state.announceTimer = setTimeout(function tick() {
				sendAnnounce();
				if (enabled && runGeneration === generation && state.connected) scheduleAnnounce(delay);
			}, delay);
		}

		let ws;
		try {
			ws = WebSocketImpl === WebSocket
				? new WebSocketImpl(url, { handshakeTimeout: TRACKER_HANDSHAKE_TIMEOUT_MS })
				: new WebSocketImpl(url);
		} catch (error) {
			state.lastError = error?.message || `Could not connect to ${url}`;
			lastError = state.lastError;
			scheduleReconnect();
			return;
		}
		state.ws = ws;

		function scheduleReconnect() {
			clearTimeout(state.announceTimer);
			if (!enabled || runGeneration !== generation) return;
			state.failures++;
			const jitter = 0.85 + Math.random() * 0.3;
			const wait = Math.round(state.backoffMs * jitter);
			state.backoffMs = Math.min(state.backoffMs * 2, MAX_RETRY_BACKOFF_MS);
			state.reconnectTimer = setTimeout(() => connectTracker(url, runGeneration), wait);
		}

		ws.on('open', () => {
			if (!enabled || runGeneration !== generation) { try { ws.close(); } catch { } return; }
				state.connected = true;
			sendAnnounce();
			clearTimeout(state.announceTimer);
			scheduleAnnounce(DEFAULT_ANNOUNCE_INTERVAL_MS);
			notify();
		});

		ws.on('message', raw => {
			if (!enabled || runGeneration !== generation) return;
			let message;
			try { message = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')); }
			catch { return; }
			if (!message || typeof message !== 'object') return;
			if (message['failure reason'] || message.error) {
				state.ready = false;
				state.lastError = String(message['failure reason'] || message.error);
				lastError = state.lastError;
				clearTimeout(state.ackTimer);
				notify();
				try { ws.close(); } catch { }
				return;
			}
			const matchingRoom = !message.info_hash || message.info_hash === secrets?.infoHash;
			const hasAnnounceAck = Number.isFinite(message.interval) || Number.isFinite(message.complete) || Number.isFinite(message.incomplete) || Array.isArray(message.peers);
			if (!message.offer && matchingRoom && hasAnnounceAck) {
				state.ready = true;
				state.awaitingAck = false;
				state.lastError = '';
				state.failures = 0;
				state.backoffMs = INITIAL_RETRY_BACKOFF_MS;
				clearTimeout(state.ackTimer);
				lastError = '';
				notify();
			}
			if (Number.isFinite(message.interval) && message.interval > 0) {
				const nextMs = Math.max(MIN_ANNOUNCE_INTERVAL_MS, Math.min(MAX_ANNOUNCE_INTERVAL_MS, message.interval * 1000));
				clearTimeout(state.announceTimer);
				scheduleAnnounce(nextMs);
			}
			if (message.offer && message.offer_id && message.peer_id) {
				void handleOffer(state, message, runGeneration);
			}
		});

		ws.on('error', error => {
			if (!enabled || runGeneration !== generation) return;
			state.lastError = error?.message || 'Connection failed';
			state.ready = false;
			if (connectedTrackerCount() === 0) lastError = state.lastError || `Tracker error (${url})`;
			notify();
		});

		ws.on('close', () => {
			const wasConnected = state.connected;
			state.connected = false;
			state.awaitingAck = false;
			state.ws = null;
			clearTimeout(state.ackTimer);
			clearTimeout(state.announceTimer);
			state.ready = false;
			if (wasConnected) {
				if (!state.lastError) state.lastError = 'Tracker connection closed';
				if (connectedTrackerCount() === 0) lastError = state.lastError || `Tracker disconnected (${url})`;
				notify();
			}
			scheduleReconnect();
		});
	}

	function teardownTrackersAndPeers() {
		for (const state of trackerStates.values()) {
			clearTimeout(state.reconnectTimer);
			clearTimeout(state.announceTimer);
			clearTimeout(state.ackTimer);
			state.connected = false;
			try { state.ws?.terminate?.(); } catch { try { state.ws?.close?.(); } catch { } }
			state.ws = null;
		}
		trackerStates.clear();
		for (const entry of [...peers.values()]) {
			clearTimeout(entry.handshakeTimer);
			clearTimeout(entry.disconnectedTimer);
			const rotating = [...entry.channels].some(adapter => adapter.rotationFinished);
			for (const adapter of entry.channels) {
				if (adapter.rotationFinished) continue;
				try { adapter.terminate(); } catch { }
			}
			if (!rotating) {
				entry.closed = true;
				entry.channels.clear();
				try { entry.pc.close(); } catch { }
				peers.delete(entry.id);
			} else {
				peers.delete(entry.id);
			}
		}
		seenOffers.clear();
	}

	async function start({ roomCode: nextRoomCode, webUrl: nextWebUrl, identityEnabled: nextIdentityEnabled = false, identity: nextIdentity = null } = {}) {
		const normalizedCode = normalizeP2pRoomCode(nextRoomCode);
		if (!normalizedCode) throw new Error('Invalid P2P room code.');
		const normalizedUrl = normalizeP2pWebUrl(nextWebUrl);
		if (enabled && roomCode === normalizedCode && identity === nextIdentity && identityEnabled === (nextIdentityEnabled === true)) {
			if (webUrl !== normalizedUrl) {
				webUrl = normalizedUrl;
				notify();
			}
			return snapshot();
		}
		generation++;
		const runGeneration = generation;
		teardownTrackersAndPeers();
		enabled = true;
		roomCode = normalizedCode;
		identity = typeof nextIdentity === 'string' ? nextIdentity : null;
		identityEnabled = nextIdentityEnabled === true;
		if (identity) {
			const { createPublicKey } = await import('node:crypto');
			publicKey = createPublicKey(createPrivateKey({ key: Buffer.from(identity, 'base64'), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
		} else publicKey = '';
		webUrl = normalizedUrl;
		lastError = '';
		announcedReady = false;
		peerId = randomPeerId('-EWHST1-');
		secrets = await deriveRoomSecrets(normalizedCode);
		if (runGeneration !== generation) return snapshot();
		notify();
		for (const url of trackerUrls) connectTracker(url, runGeneration);
		return snapshot();
	}

	function stop() {
		generation++;
		enabled = false;
		secrets = null;
		lastError = '';
		announcedReady = false;
		teardownTrackersAndPeers();
		notify();
	}

	function subscribe(listener) {
		listeners.add(listener);
		listener(snapshot());
		return () => listeners.delete(listener);
	}

	return { start, stop, snapshot, subscribe };
}
