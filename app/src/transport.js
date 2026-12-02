import { createRequestId } from './request-id.js';
import { decodeFrame } from './frame.js';

export function createLiveTransport({ baseUrl, password, onState, onJournal = () => {}, onSell = () => {}, onOrders = () => {}, onMarket = () => {}, onStatus = () => {}, WebSocketImpl = globalThis.WebSocket }) {
	const endpoint = new URL(baseUrl || globalThis.location.origin);
	endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
	endpoint.pathname = '/api/control'; endpoint.search = ''; endpoint.hash = '';
	const pending = new Map();
	const frameSubscriptions = new Set();
	const icons = {};
	let socket;
	let latest;
	let retry;
	let closed = false;
	let authenticated = false;
	let online = false;
	let resolveReady;
	let rejectReady;
	const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
	const deadline = setTimeout(() => { rejectReady(new Error('Timed out connecting to the push bridge. Load the updated mod.')); }, 6000);
	function merge(state) {
		if (latest?.session === state.session && state.sequence !== undefined && latest.sequence !== undefined && state.sequence < latest.sequence) return latest;
		Object.assign(icons, state.icons);
		if (state.iconKeys) { const active = new Set(state.iconKeys); for (const key of Object.keys(icons)) if (!active.has(key)) delete icons[key]; }
		const value = { ...state, icons: { ...icons } };
		if (!latest || latest.session !== value.session || value.sequence === undefined || latest.sequence === undefined || value.sequence >= latest.sequence) latest = value;
		return value;
	}
	function connect() {
		if (closed) return;
		socket = new WebSocketImpl(endpoint);
		socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'auth', password })));
		socket.addEventListener('message', event => {
			let message;
			try { message = JSON.parse(event.data); }
			catch { socket.close(4400, 'Invalid response'); return; }
			if (message.type === 'ready') { authenticated = true; return; }
			if (message.type === 'journal') { onJournal(message.journal); return; }
			if (message.type === 'market') { onMarket(message.market); return; }
			if (message.type === 'orders') { onOrders(message.orders); return; }
			if (message.type === 'sell') { onSell(message.sell); return; }
			if (message.type === 'error' || message.type === 'offline') {
				online = false;
				onStatus(false, message.error); rejectReady(new Error(message.error)); return;
			}
			if (message.type === 'state') {
				online = true; merge(message.state); onState(latest); onStatus(true); clearTimeout(deadline); resolveReady(latest); return;
			}
			if (message.type === 'response') {
				const entry = pending.get(message.id);
				if (!entry) return;
				pending.delete(message.id); entry.cleanup();
				if (message.body.state) message.body.state = entry.session && entry.session !== latest?.session ? latest : merge(message.body.state);
				if (message.status >= 400) entry.reject(new Error(message.body.error || 'Request failed'));
				else entry.resolve(message.body);
			}
		});
		socket.addEventListener('error', () => {});
		socket.addEventListener('close', event => {
			authenticated = false;
			online = false;
			for (const entry of pending.values()) { entry.cleanup(); entry.reject(new Error('Connection lost; action outcome may be unknown. Review state before continuing.')); }
			pending.clear();
			if (closed) return;
			onStatus(false, 'Connection lost. Reconnecting...');
			if (event.code === 4401) { closed = true; clearTimeout(deadline); rejectReady(new Error('Password is invalid')); return; }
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
		frames({ fps = 10, onFrame, onError = () => {} }) {
			if (!Number.isInteger(fps) || fps < 1 || fps > 20) throw new Error('FPS must be an integer from 1 to 20');
			const url = new URL(endpoint); url.pathname = '/api/screenshots';
			let disposed = false;
			let frameSocket;
			let timer;
			function open() {
				if (disposed) return;
				frameSocket = new WebSocketImpl(url);
				frameSocket.binaryType = 'arraybuffer';
				frameSocket.addEventListener('open', () => frameSocket.send(JSON.stringify({ type: 'auth', password, fps })));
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
				frameSocket.addEventListener('close', event => { if (!disposed && event.code !== 4401) timer = setTimeout(open, 1000); });
			}
			open();
			function close() { disposed = true; clearTimeout(timer); frameSocket?.close(); frameSubscriptions.delete(close); }
			frameSubscriptions.add(close);
			return {
				close,
				setFps(value) {
					if (!Number.isInteger(value) || value < 1 || value > 20) throw new Error('FPS must be an integer from 1 to 20');
					fps = value;
					if (!disposed && frameSocket.readyState === WebSocketImpl.OPEN) frameSocket.send(JSON.stringify({ type: 'configure', fps }));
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
