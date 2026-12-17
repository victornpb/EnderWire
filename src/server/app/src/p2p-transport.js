import { defaultPreviewSettings, validatePreviewSettings } from '../../shared/preview.js';
import { BRIDGE_OFFLINE_MESSAGE } from '../../shared/bridge.js';
import {
	DEFAULT_P2P_ICE_SERVERS,
	DEFAULT_P2P_TRACKERS,
	createChannelDecoder,
	createChannelEncoder,
	decryptSignalPayload,
	verifyP2pAnswer,
	deriveRoomSecrets,
	gatherIceAfter,
	encryptSignalPayload,
	normalizeP2pRoomCode,
	randomOfferId,
	randomPeerId
} from '../../shared/p2p.js';
import { createRequestId } from './request-id.js';
import { decodeFrame } from './frame.js';

const ATTEMPT_TIMEOUT_MS = 14_000;
const CONNECT_TIMEOUT_MS = 35_000;

function sendEncoded(dc, encode, data, isBinary = false) {
	if (!dc || dc.readyState !== 'open') return false;
	const chunks = encode(data, isBinary);
	for (const chunk of chunks) {
		if (dc.readyState !== 'open') return false;
		dc.send(chunk);
	}
	return true;
}

export function createP2pTransport({
	roomCode,
	identityPublicKey = '',
	password = '',
	role = 'owner',
	trackers = DEFAULT_P2P_TRACKERS,
	iceServers = DEFAULT_P2P_ICE_SERVERS,
	onState = () => {},
	onIpGuard = () => {},
	onAccess = () => {},
	onSettings = () => {},
	onJournal = () => {},
	onSell = () => {},
	onOrders = () => {},
	onMarket = () => {},
	onP2p = () => {},
	onUpdate = () => {},
	onStatus = () => {},
	onLoginStep = () => {},
	WebSocketImpl = globalThis.WebSocket,
	RTCPeerConnectionImpl = globalThis.RTCPeerConnection
}) {
	const normalizedRoom = normalizeP2pRoomCode(roomCode);
	const trackerUrls = [...new Set((trackers || []).filter(url => typeof url === 'string' && /^wss?:\/\//.test(url)))];
	const pending = new Map();
	const frameSubscriptions = new Set();
	let pc = null;
	let controlDc = null;
	let controlEncode = createChannelEncoder();
	let trackerSockets = [];
	let latest;
	let retry;
	let closed = false;
	let authenticated = false;
	let online = false;
	let closeCode = 0;
	let closeReason = '';
	let resolveReady;
	let rejectReady;
	const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
	let attemptTimer;
	let disconnectTimer;
	const deadline = setTimeout(() => {
		onLoginStep('P2P sign-in reached its time limit.');
		rejectReady(new Error(identityPublicKey
			? 'Could not verify the gateway identity from this trusted invite. Check that the correct gateway is running and that identity verification is enabled.'
			: 'Could not reach host over P2P. Make sure Minecraft is running, P2P remote access is enabled, and the room code is correct.'));
	}, CONNECT_TIMEOUT_MS);

	if (!normalizedRoom) {
		clearTimeout(deadline);
		rejectReady(new Error('Enter a valid P2P room code.'));
	} else if (typeof RTCPeerConnectionImpl !== 'function') {
		clearTimeout(deadline);
		rejectReady(new Error('WebRTC is not supported in this browser.'));
	}

	function closeTrackers() {
		for (const ws of trackerSockets) {
			try { ws.close(); } catch { }
		}
		trackerSockets = [];
	}

	async function connect() {
		if (closed || !normalizedRoom || typeof RTCPeerConnectionImpl !== 'function') return;
		clearTimeout(retry);
		clearTimeout(attemptTimer);
		clearTimeout(disconnectTimer);
		closeTrackers();
		const previousPc = pc;
		pc = null;
		try { previousPc?.close(); } catch { }
		controlDc = null;
		closeCode = 0;
		closeReason = '';

		const snapshots = new Map();
		function apply(type, message) {
			const patch = message.patch;
			let value = message[type] ?? snapshots.get(type);
			if (patch) {
				value = { ...value, ...patch.set };
				for (const key of patch.remove || []) delete value[key];
				if (patch.icons) {
					value.icons = { ...value.icons, ...patch.icons.set };
					for (const key of patch.icons.remove) delete value.icons[key];
				}
				if (patch.entries) value.entries = [...value.entries.slice(patch.entries.drop), ...patch.entries.append];
				if (patch.results) value.results = [...value.results, ...patch.results];
			}
			snapshots.set(type, value);
			return value;
		}

		onLoginStep('Preparing encrypted P2P signaling.');
		let secrets;
		try {
			secrets = await deriveRoomSecrets(normalizedRoom);
		} catch (error) {
			closed = true;
			clearTimeout(deadline);
			rejectReady(error);
			return;
		}
		if (closed) return;

		let currentPc;
		let dc;
		try {
			currentPc = new RTCPeerConnectionImpl({ iceServers: [...iceServers] });
			pc = currentPc;
			dc = currentPc.createDataChannel('control', { ordered: true });
		} catch {
			if (currentPc && pc === currentPc) {
				pc = null;
				try { currentPc.close(); } catch { }
			}
			if (!closed) {
				onLoginStep('Could not create the WebRTC peer or data channel. Retrying.');
				onStatus(false, 'P2P setup failed — retrying...');
				retry = setTimeout(() => { void connect(); }, 1500);
			}
			return;
		}
		dc.binaryType = 'arraybuffer';
		controlDc = dc;
		controlEncode = createChannelEncoder();
		let answerApplied = false;
		let handledClose = false;

		function handleDisconnect() {
			if (handledClose || pc !== currentPc) return;
			handledClose = true;
			clearTimeout(attemptTimer);
			clearTimeout(disconnectTimer);
			pc = null;
			closeTrackers();
			authenticated = false;
			online = false;
			for (const entry of pending.values()) {
				entry.cleanup();
				entry.reject(new Error('Connection lost; action outcome may be unknown. Review state before continuing.'));
			}
			pending.clear();
			try { currentPc.close(); } catch { }
			if (closed) return;
			if (closeCode === 4401 || closeCode === 4403) {
				closed = true;
				clearTimeout(deadline);
				rejectReady(new Error(closeReason || (closeCode === 4403 ? 'Access denied.' : 'Password is invalid')));
				return;
			}
			onStatus(false, 'P2P connection lost — reconnecting...');
			retry = setTimeout(() => { void connect(); }, 1500);
		}

		attemptTimer = setTimeout(() => {
			onLoginStep('This WebRTC attempt timed out. Retrying.');
			handleDisconnect();
		}, ATTEMPT_TIMEOUT_MS);

		const decode = createChannelDecoder((payload, isBinary) => {
			if (isBinary || typeof payload !== 'string') return;
			let message;
			try { message = JSON.parse(payload); }
			catch { try { dc.close(); } catch { } return; }
			if (message.type === '__p2p_close') {
				closeCode = Number(message.code) || 0;
				closeReason = typeof message.reason === 'string' ? message.reason : '';
				return;
			}
			if (message.type === 'ready') { authenticated = true; onLoginStep('Authenticated. Waiting for initial game state.'); return; }
			if (message.type === 'ip-guard') { onIpGuard(apply('ip-guard', message)); return; }
			if (message.type === 'access') { onAccess(apply('access', message)); return; }
			if (message.type === 'settings') { onSettings(apply('settings', message)); return; }
			if (message.type === 'journal') { onJournal(apply('journal', message)); return; }
			if (message.type === 'market') { onMarket(apply('market', message)); return; }
			if (message.type === 'orders') { onOrders(apply('orders', message)); return; }
			if (message.type === 'sell') { onSell(apply('sell', message)); return; }
			if (message.type === 'p2p') { onP2p(apply('p2p', message)); return; }
			if (message.type === 'update') { onUpdate(apply('update', message)); return; }
			if (message.type === 'error' || message.type === 'offline') {
				onLoginStep('The gateway reported a sign-in or game connection error.');
				online = false;
				if (!closeReason && typeof message.error === 'string') closeReason = message.error;
				onStatus(false, message.error);
				rejectReady(new Error(message.error || BRIDGE_OFFLINE_MESSAGE));
				return;
			}
			if (message.type === 'state') {
				clearTimeout(attemptTimer);
				online = true;
				latest = apply('state', message);
				onState(latest);
				onStatus(true);
				clearTimeout(deadline);
				resolveReady(latest);
				return;
			}
			if (message.type === 'response') {
				const state = message.stateUpdate && apply('state', message.stateUpdate);
				const entry = pending.get(message.id);
				if (!entry) return;
				pending.delete(message.id);
				entry.cleanup();
				if (state) {
					if (message.body === undefined) message.body = state;
					else {
						if (!entry.session || entry.session === latest?.session) latest = state;
						message.body.state = latest;
					}
				}
				if (message.status >= 400) entry.reject(new Error(message.body?.error || 'Request failed'));
				else entry.resolve(message.body);
			}
		});

		dc.onopen = () => {
			if (closed || pc !== currentPc) return;
			closeTrackers();
			onLoginStep('WebRTC data channel open. Waiting for gateway authentication.');
			const userAgent = typeof globalThis.navigator?.userAgent === 'string' ? globalThis.navigator.userAgent : '';
			sendEncoded(dc, controlEncode, JSON.stringify({ type: 'auth', password, role, userAgent }), false);
		};
		dc.onmessage = event => {
			if (closed || pc !== currentPc) return;
			try {
				const data = event?.data ?? event;
				if (typeof data === 'string') {
					// Fallback if a raw string arrives
					const message = JSON.parse(data);
					if (message?.type === 'error') onStatus(false, message.error);
				} else {
					const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
					decode(bytes);
				}
			} catch {
				try { dc.close(); } catch { }
			}
		};
		dc.onclose = handleDisconnect;
		dc.onerror = () => {};
		currentPc.onconnectionstatechange = () => {
			if (closed || pc !== currentPc) return;
			clearTimeout(disconnectTimer);
			if (currentPc.connectionState === 'disconnected') disconnectTimer = setTimeout(handleDisconnect, 5000);
			if (currentPc.connectionState === 'failed' || currentPc.connectionState === 'closed') {
				onLoginStep('WebRTC connection state: ' + currentPc.connectionState + '.');
				handleDisconnect();
			}
		};

		const clientPeerId = randomPeerId('-EWCLI1-');
		const offerId = randomOfferId();
		let currentOfferSdp = '';
		let announcePayload = '';
		const pendingTrackerSends = [];

		function sendOfferToTracker(ws, index) {
			if (closed || answerApplied || pc !== currentPc || !announcePayload) return;
			try {
				ws.send(announcePayload);
				onLoginStep('Offer sent to tracker ' + (index + 1) + '. Waiting for a gateway answer.');
			} catch {
				onLoginStep('Could not send the offer to tracker ' + (index + 1) + '.');
			}
		}

		onLoginStep('Contacting signaling trackers and gathering network candidates.');
		for (const [index, url] of trackerUrls.entries()) {
			let ws;
			try { ws = new WebSocketImpl(url); }
			catch { onLoginStep('Tracker ' + (index + 1) + ' could not be opened.'); continue; }
			trackerSockets.push(ws);
			let sentOffer = false;
			const trySend = () => {
				if (sentOffer || !announcePayload || closed || answerApplied || pc !== currentPc) return;
				if (ws.readyState !== 1) return;
				sentOffer = true;
				sendOfferToTracker(ws, index);
			};
			pendingTrackerSends.push(trySend);
			const onOpen = () => {
				if (closed || answerApplied || pc !== currentPc) { try { ws.close(); } catch { } return; }
				trySend();
			};
			const onMessage = async event => {
				if (closed || answerApplied || pc !== currentPc) return;
				const raw = event?.data ?? event;
				let message;
				try { message = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')); }
				catch { return; }
				if (!message || message.offer_id !== offerId || !message.answer || typeof message.answer.sdp !== 'string') return;
				let answerSdp;
				let signature = '';
				try {
					const decoded = await decryptSignalPayload(secrets.aesKey, message.answer.sdp);
					try { const payload = JSON.parse(decoded); answerSdp = payload.sdp; signature = payload.signature || ''; }
					catch { answerSdp = decoded; }
				}
				catch { return; }
				if (identityPublicKey && !(await verifyP2pAnswer(identityPublicKey, signature, secrets.roomCode, offerId, currentOfferSdp, answerSdp))) {
					if (!closed && !answerApplied && pc === currentPc) onLoginStep('Gateway answer ignored because its identity signature could not be verified.');
					return;
				}
				if (closed || answerApplied || pc !== currentPc) return;
				answerApplied = true;
				if (identityPublicKey) onLoginStep('Gateway identity signature verified.');
				onLoginStep('Gateway answer received. Checking network paths.');
				try {
					await currentPc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
				} catch {
					answerApplied = false;
					onLoginStep('WebRTC could not apply the gateway answer.');
				}
			};
			const onError = () => {
				if (!closed && !answerApplied && pc === currentPc) onLoginStep('Tracker ' + (index + 1) + ' reported a connection error.');
			};
			if (typeof ws.addEventListener === 'function') {
				ws.addEventListener('open', onOpen);
				ws.addEventListener('message', onMessage);
				ws.addEventListener('error', onError);
			} else if (typeof ws.on === 'function') {
				ws.on('open', onOpen);
				ws.on('message', onMessage);
				ws.on('error', onError);
			}
		}

		let encryptedOffer;
		try {
			const offer = await currentPc.createOffer();
			await gatherIceAfter(currentPc, () => currentPc.setLocalDescription(offer));
			if (closed || pc !== currentPc) return;
			currentOfferSdp = currentPc.localDescription?.sdp || offer.sdp;
			encryptedOffer = await encryptSignalPayload(secrets.aesKey, identityPublicKey ? JSON.stringify({ sdp: currentOfferSdp, signed: true }) : currentOfferSdp);
		} catch (error) {
			if (closed || pc !== currentPc) return;
			handleDisconnect();
			return;
		}

		if (closed || pc !== currentPc) return;
		announcePayload = JSON.stringify({
			action: 'announce',
			info_hash: secrets.infoHash,
			peer_id: clientPeerId,
			numwant: 1,
			uploaded: 0,
			downloaded: 0,
			left: 1,
			offers: [{ offer_id: offerId, offer: { type: 'offer', sdp: encryptedOffer } }]
		});
		for (const trySend of pendingTrackerSends) trySend();
	}

	if (normalizedRoom && typeof RTCPeerConnectionImpl === 'function') void connect();

	return {
		ready,
		isP2p: true,
		state() { if (!authenticated || !online || !latest) throw new Error('Push connection is offline'); return latest; },
		request(method, body, signal) {
			if (!authenticated || !controlDc || controlDc.readyState !== 'open') return Promise.reject(new Error('Push connection is offline'));
			if (pending.size >= 32) return Promise.reject(new Error('Too many pending requests'));
			if (signal?.aborted) return Promise.reject(signal.reason);
			return new Promise((resolve, reject) => {
				const id = createRequestId();
				function fail(error) { pending.delete(id); cleanup(); reject(error); }
				function abort() { fail(signal.reason); }
				const timeout = setTimeout(() => fail(new Error('Action response timed out; inspect state before continuing')), 8000);
				function cleanup() { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
				pending.set(id, { resolve, reject, cleanup, session: body?.session });
				signal?.addEventListener('abort', abort, { once: true });
				try {
					const ok = sendEncoded(controlDc, controlEncode, JSON.stringify({ type: 'request', id, method, body }), false);
					if (!ok) fail(new Error('Push connection is offline'));
				} catch (error) { fail(error); }
			});
		},
		frames({ onFrame, onError = () => {}, ...options }) {
			let settings = validatePreviewSettings({ ...defaultPreviewSettings, ...options });
			let disposed = false;
			let frameDc = null;
			let frameEncode = createChannelEncoder();
			let timer;
			let streamCloseCode = 0;

			function open() {
				if (disposed || closed) return;
				if (!pc || pc.connectionState !== 'connected') {
					timer = setTimeout(open, 500);
					return;
				}
				streamCloseCode = 0;
				frameEncode = createChannelEncoder();
				try {
					frameDc = pc.createDataChannel('screenshots', { ordered: true });
				} catch {
					timer = setTimeout(open, 1000);
					return;
				}
				frameDc.binaryType = 'arraybuffer';
				const decode = createChannelDecoder((payload, isBinary) => {
					if (disposed) return;
					if (isBinary) {
						try { onFrame(decodeFrame(payload instanceof Uint8Array ? payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) : payload)); }
						catch (error) { onError(error.message); }
						return;
					}
					let message;
					try { message = JSON.parse(payload); }
					catch { try { frameDc?.close(); } catch { } return; }
					if (message.type === '__p2p_close') {
						streamCloseCode = Number(message.code) || 0;
						return;
					}
					if (message.type === 'offline' || message.type === 'error') onError(message.error);
				});
				frameDc.onopen = () => {
					if (disposed) { try { frameDc?.close(); } catch { } return; }
					sendEncoded(frameDc, frameEncode, JSON.stringify({ type: 'auth', password, role, ...settings }), false);
				};
				frameDc.onmessage = event => {
					if (disposed) return;
					try {
						const data = event?.data ?? event;
						const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
						decode(bytes);
					} catch {
						try { frameDc?.close(); } catch { }
					}
				};
				frameDc.onerror = () => {};
				frameDc.onclose = () => {
					if (!disposed && !closed && streamCloseCode !== 4401 && streamCloseCode !== 4403) {
						timer = setTimeout(open, 1000);
					}
				};
			}

			open();
			function close() {
				disposed = true;
				clearTimeout(timer);
				try { frameDc?.close(); } catch { }
				frameSubscriptions.delete(close);
			}
			frameSubscriptions.add(close);
			return {
				close,
				configure(nextOptions) {
					settings = validatePreviewSettings(nextOptions);
					if (!disposed && frameDc && frameDc.readyState === 'open') {
						sendEncoded(frameDc, frameEncode, JSON.stringify({ type: 'configure', ...settings }), false);
					}
				}
			};
		},
		close() {
			closed = true;
			clearTimeout(deadline);
			clearTimeout(retry);
			clearTimeout(attemptTimer);
			clearTimeout(disconnectTimer);
			closeTrackers();
			for (const close of frameSubscriptions) close();
			for (const entry of pending.values()) { entry.cleanup(); entry.reject(new Error('Connection closed')); }
			pending.clear();
			try { controlDc?.close(); } catch { }
			try { pc?.close(); } catch { }
		}
	};
}
