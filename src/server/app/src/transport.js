import { defaultPreviewSettings, validatePreviewSettings } from '../../shared/preview.js';
import { BRIDGE_OFFLINE_MESSAGE } from '../../shared/bridge.js';
import { createRequestId } from './request-id.js';
import { decodeFrame } from './frame.js';

export function createLiveTransport({ baseUrl, password, onState, onIpGuard = () => {}, onAccess = () => {}, onSettings = () => {}, onJournal = () => {}, onSell = () => {}, onOrders = () => {}, onMarket = () => {}, onP2p = () => {}, onUpdate = () => {}, onStatus = () => {}, onLoginStep = () => {}, WebSocketImpl = globalThis.WebSocket }) {
	const endpoint = new URL(baseUrl || globalThis.location.origin);
	endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
	endpoint.pathname = '/api/control'; endpoint.search = ''; endpoint.hash = '';
	const pending = new Map();
	const frameSubscriptions = new Set();
	let socket;
	let latest;
	let retry;
	let closed = false;
	let authenticated = false;
	let online = false;
	let resolveReady;
	let rejectReady;
	const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
	const deadline = setTimeout(() => {
		onLoginStep('Timed out waiting for the local gateway to finish sign-in.');
		rejectReady(new Error(BRIDGE_OFFLINE_MESSAGE));
	}, 6000);
	function connect() {
		if (closed) return;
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
		onLoginStep('Opening the local gateway WebSocket.');
		socket = new WebSocketImpl(endpoint);
		socket.addEventListener('open', () => {
			onLoginStep('WebSocket open. Waiting for gateway authentication.');
			socket.send(JSON.stringify({ type: 'auth', password }));
		});
		socket.addEventListener('message', event => {
			let message;
			try { message = JSON.parse(event.data); }
			catch { socket.close(4400, 'Invalid response'); return; }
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
				onStatus(false, message.error); rejectReady(new Error(message.error)); return;
			}
			if (message.type === 'state') {
				online = true; latest = apply('state', message); onState(latest); onStatus(true); clearTimeout(deadline); resolveReady(latest); return;
			}
			if (message.type === 'response') {
				// Even an aborted request can advance the connection's patch baseline.
				const state = message.stateUpdate && apply('state', message.stateUpdate);
				const entry = pending.get(message.id);
				if (!entry) return;
				pending.delete(message.id); entry.cleanup();
				if (state) {
					if (message.body === undefined) message.body = state;
					else {
						if (!entry.session || entry.session === latest?.session) latest = state;
						message.body.state = latest;
					}
				}
				if (message.status >= 400) entry.reject(new Error(message.body.error || 'Request failed'));
				else entry.resolve(message.body);
			}
		});
		socket.addEventListener('error', () => onLoginStep('The local WebSocket reported a connection error.'));
		socket.addEventListener('close', event => {
			authenticated = false;
			online = false;
			for (const entry of pending.values()) { entry.cleanup(); entry.reject(new Error('Connection lost; action outcome may be unknown. Review state before continuing.')); }
			pending.clear();
			if (closed) return;
			onLoginStep('Local WebSocket closed (code ' + event.code + ').');
			onStatus(false, 'Gateway connection lost — reconnecting... Possible causes: Minecraft closed or crashed, or the gateway stopped. Restart Minecraft or run /enderwire start in chat.');
			if (event.code === 4401 || event.code === 4403) { closed = true; clearTimeout(deadline); rejectReady(new Error(event.code === 4403 ? 'Access from this IP address is blocked.' : 'Password is invalid')); return; }
			retry = setTimeout(connect, 1000);
		});
	}
	connect();
	return {
		ready,
		state() { if (!authenticated || !online || !latest) throw new Error('Push connection is offline'); return latest; },
		request(method, body, signal) {
			if (!authenticated || socket.readyState !== WebSocketImpl.OPEN) return Promise.reject(new Error('Push connection is offline'));
			if (pending.size >= 32) return Promise.reject(new Error('Too many pending requests'));
			if (signal?.aborted) return Promise.reject(signal.reason);
			return new Promise((resolve, reject) => {
				const id = createRequestId();
				function fail(error) { pending.delete(id); cleanup(); reject(error); }
				function abort() { fail(signal.reason); }
				const timeout = setTimeout(() => fail(new Error('Action response timed out; inspect state before continuing')), 6000);
				function cleanup() { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
				pending.set(id, { resolve, reject, cleanup, session: body?.session });
				signal?.addEventListener('abort', abort, { once: true });
				try { socket.send(JSON.stringify({ type: 'request', id, method, body })); }
				catch (error) { fail(error); }
			});
		},
		frames({ onFrame, onError = () => {}, ...options }) {
			let settings = validatePreviewSettings({ ...defaultPreviewSettings, ...options });
			const url = new URL(endpoint); url.pathname = '/api/screenshots';
			let disposed = false;
			let frameSocket;
			let timer;
			function open() {
				if (disposed) return;
				frameSocket = new WebSocketImpl(url);
				frameSocket.binaryType = 'arraybuffer';
				frameSocket.addEventListener('open', () => frameSocket.send(JSON.stringify({ type: 'auth', password, ...settings })));
				frameSocket.addEventListener('error', () => {});
				frameSocket.addEventListener('message', event => {
					if (typeof event.data !== 'string') {
						try { onFrame(decodeFrame(event.data)); }
						catch (error) { onError(error.message); }
						return;
					}
					let message;
					try { message = JSON.parse(event.data); }
					catch { frameSocket.close(4400, 'Invalid frame'); return; }
					if (message.type === 'offline' || message.type === 'error') onError(message.error);
				});
				frameSocket.addEventListener('close', event => { if (!disposed && event.code !== 4401 && event.code !== 4403) timer = setTimeout(open, 1000); });
			}
			open();
			function close() { disposed = true; clearTimeout(timer); frameSocket?.close(); frameSubscriptions.delete(close); }
			frameSubscriptions.add(close);
			return {
				close,
				configure(options) {
					settings = validatePreviewSettings(options);
					if (!disposed && frameSocket.readyState === WebSocketImpl.OPEN) frameSocket.send(JSON.stringify({ type: 'configure', ...settings }));
				}
			};
		},
		close() {
			closed = true; clearTimeout(deadline); clearTimeout(retry);
			for (const close of frameSubscriptions) close();
			for (const entry of pending.values()) { entry.cleanup(); entry.reject(new Error('Connection closed')); }
			pending.clear(); socket?.close();
		}
	};
}
