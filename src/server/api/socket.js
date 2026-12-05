import { WebSocketServer, WebSocket } from 'ws';
import { validatePreviewSettings } from '../shared/preview.js';
import { createUpdates } from './socket-updates.js';

const stateRefreshMs = 60_000;

export function attachSockets(server, { authenticate, hasSession, guestSession, redactState, sessionId, request: dispatch, channel, sell, orders, market, journal }) {
	const sockets = new WebSocketServer({ noServer: true, maxPayload: 16_384, perMessageDeflate: false });
	server.on('upgrade', (request, socket, head) => {
		const path = new URL(request.url, 'http://localhost').pathname;
		if (!['/api/control', '/api/screenshots'].includes(path)) { if (server.listenerCount('upgrade') === 1) socket.destroy(); return; }
		const origin = request.headers.origin;
		if (origin) {
			try { const url = new URL(origin); if (!['http:', 'https:'].includes(url.protocol) || url.host !== request.headers.host) throw new Error(); }
			catch { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
		}
		sockets.handleUpgrade(request, socket, head, ws => {
			ws.on('error', () => {});
			let authenticated = false;
			let cookieAuthenticated = false;
			let guest = false;
			ws.sessionId = sessionId(request);
			let subscription;
			let unsubscribeJournal; let unsubscribeSell; let unsubscribeOrders; let unsubscribeMarket;
			let preview;
			let nextFrame = 0;
			let pending = 0;
			let inputTail = Promise.resolve();
			let alive = true;
			const update = createUpdates();
			let stateOffline = false;
			let stateResponsePending = false;
			let nextStateRefresh;
			let latestState;
			const timeout = setTimeout(() => ws.close(4401, 'Authentication required'), 5000);
			const heartbeat = setInterval(() => {
				if (cookieAuthenticated && !hasSession(request) && !guestSession(request)) { ws.close(4401, 'Session ended'); return; }
				if (!alive) { ws.terminate(); return; }
				alive = false;
				if (!stateOffline && stateRefreshDue(Date.now())) publish('state', latestState);
				ws.ping();
			}, 15_000);
			ws.on('pong', () => { alive = true; });
			function send(value) {
				if (ws.readyState !== WebSocket.OPEN) return;
				if (ws.bufferedAmount > 2_000_000) { ws.close(4408, 'Client is too slow'); return; }
				ws.send(JSON.stringify(value));
			}
			function sendFrame(packet) {
				const now = performance.now();
				const { fps } = preview;
				const limited = fps < channel('/frames').rate();
				if ((limited && now < nextFrame) || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 0) return;
				const interval = 1000 / fps;
				if (!limited) nextFrame = 0;
				else if (nextFrame === 0) nextFrame = now + interval;
				else nextFrame = Math.max(nextFrame + interval, now + 1);
				ws.send(packet, { binary: true });
			}
			function stateRefreshDue(now) {
				return nextStateRefresh !== undefined && now >= nextStateRefresh && ws.bufferedAmount === 0 && ws.readyState === WebSocket.OPEN;
			}
			function publish(type, value) {
				const isState = type === 'state';
				if (guest && isState) value = redactState(value);
				const now = isState ? Date.now() : 0;
				const full = isState && (stateOffline || stateRefreshDue(now));
				const change = update(type, value, full);
				if (Object.keys(change).length || (type === 'state' && (stateOffline || stateResponsePending))) send({ type, ...change });
				if (isState) {
					if (change.state || nextStateRefresh === undefined) nextStateRefresh = now + stateRefreshMs;
					stateOffline = false;
					stateResponsePending = false;
				}
			}
			function currentState(data) {
				if (latestState?.session === data.session && data.sequence < latestState.sequence) return latestState;
				latestState = data;
				return data;
			}
			ws.on('message', async (bytes, binary) => {
				let message;
				try { if (binary) throw new Error(); message = JSON.parse(bytes.toString()); if (!message || Array.isArray(message) || typeof message !== 'object') throw new Error(); }
				catch { ws.close(4400, 'Expected a JSON object'); return; }
				if (!authenticated) {
					guest = Boolean(guestSession(request));
					ws.guest = guest;
					cookieAuthenticated = guest || hasSession(request);
					const status = cookieAuthenticated ? 200 : authenticate(request.socket.remoteAddress, message.password);
					if (message.type !== 'auth' || status !== 200) { send({ type: 'error', error: status === 429 ? 'Too many authentication attempts' : 'Password is invalid' }); ws.close(4401, 'Authentication failed'); return; }
					if (path === '/api/screenshots') {
						try { preview = validatePreviewSettings(message); }
						catch (error) { ws.close(4400, error.message); return; }
					}
					authenticated = true; clearTimeout(timeout);
					if (path === '/api/control' && process.env.ENDERWIRE_MINECRAFT_NOTICES === '1') console.log('ENDERWIRE_BROWSER_CONNECTED');
					send({ type: 'ready' });
					if (path === '/api/control') { unsubscribeJournal = journal.subscribe(value => publish('journal', value)); unsubscribeSell = sell.subscribe(value => publish('sell', value)); unsubscribeOrders = orders.subscribe(value => publish('orders', value)); unsubscribeMarket = market.subscribe(value => publish('market', value)); }
					subscription = channel(path === '/api/control' ? '/events' : '/frames').subscribe(value => {
						if (!value) { stateOffline = true; send({ type: 'offline', error: 'Bridge disconnected. Make sure the mod is loaded and running in Minecraft, then run /enderwire status in chat.' }); return; }
						if (path === '/api/control') publish('state', currentState(value));
						else sendFrame(value);
					}, preview);
					return;
				}
				if (cookieAuthenticated && !hasSession(request) && !guestSession(request)) { ws.close(4401, 'Session ended'); return; }
				if (path === '/api/screenshots') {
					if (message.type !== 'configure') { ws.close(4400, 'Expected preview settings'); return; }
					let settings;
					try { settings = validatePreviewSettings(message); }
					catch (error) { ws.close(4400, error.message); return; }
					if (settings.fps !== preview.fps) nextFrame = 0;
					preview = settings;
					try { await subscription.configure(settings); send({ type: 'configured', ...settings }); }
					catch { send({ type: 'error', error: 'Could not configure preview settings' }); }
					return;
				}
				if (path !== '/api/control' || message.type !== 'request' || typeof message.id !== 'string' || message.id.length > 80 || !['state', 'capabilities', 'action', 'enable', 'stop', 'sell-start', 'sell-configure', 'sell-resume', 'sell-toggle', 'sell-refresh', 'sell-status', 'orders-collect', 'orders-resume', 'orders-status', 'market-start', 'market-status', 'market-history', 'market-catalog', 'auction-history'].includes(message.method) || (!['state', 'capabilities', 'sell-status', 'orders-status', 'market-status'].includes(message.method) && (!message.body || Array.isArray(message.body) || typeof message.body !== 'object'))) { ws.close(4400, 'Invalid request'); return; }
				if (guest && !['state', 'capabilities', 'sell-status', 'orders-status', 'market-status', 'market-history', 'market-catalog', 'auction-history'].includes(message.method)) { send({ type: 'response', id: message.id, status: 403, body: { error: 'Guest access is read-only' } }); return; }
				if (guest && message.method === 'auction-history' && message.body.operation !== 'list') { send({ type: 'response', id: message.id, status: 403, body: { error: 'Guest access is read-only' } }); return; }
				if (pending >= 32) { send({ type: 'response', id: message.id, status: 429, body: { error: 'Too many pending requests' } }); return; }
				pending++;
				try {
					const session = latestState?.session;
					let result;
					if (message.method === 'action' && ['input', 'menu-pointer'].includes(message.body.action)) {
						// The mod applies relative deltas and held-key changes in arrival order.
						const input = inputTail.then(() => {
							if (ws.readyState !== WebSocket.OPEN || (cookieAuthenticated && !hasSession(request) && !guestSession(request))) throw new Error('Input connection closed');
							return dispatch(message.method, message.body);
						});
						inputTail = input.catch(() => {});
						result = await input;
					} else result = await dispatch(message.method, message.body);
					const stateBody = message.method === 'state' && result.status < 400;
					const data = stateBody ? result.body : result.body.state;
					let body = result.body;
					let stateUpdate;
					if (data) {
						const current = latestState && session !== latestState.session && data.session !== latestState.session
							? latestState : currentState(data);
						stateUpdate = update('state', guest ? redactState(current) : current);
						if (Object.keys(stateUpdate).length) stateResponsePending = true;
						if (stateBody) body = undefined;
						else {
							body = { ...body };
							delete body.state;
						}
					}
					send({ type: 'response', id: message.id, status: result.status, body, stateUpdate });
				} catch (error) { send({ type: 'response', id: message.id, status: error.status || 503, body: { error: error.publicMessage || 'Bridge unavailable. Load the mod and check minecraftDir in config.json when running from source.' } }); }
				finally { pending--; }
			});
			ws.on('close', () => { if (authenticated && path === '/api/control' && process.env.ENDERWIRE_MINECRAFT_NOTICES === '1') console.log('ENDERWIRE_BROWSER_DISCONNECTED'); clearTimeout(timeout); clearInterval(heartbeat); subscription?.close(); unsubscribeJournal?.(); unsubscribeSell?.(); unsubscribeOrders?.(); unsubscribeMarket?.(); });
		});
	});
	server.on('close', () => { for (const ws of sockets.clients) ws.terminate(); sockets.close(); });
	function close() { for (const ws of sockets.clients) ws.terminate(); }
	close.guests = () => [...new Set([...sockets.clients].filter(ws => ws.guest && ws.readyState === WebSocket.OPEN).map(ws => ws.sessionId))];
	close.revokeSession = id => { if (id) for (const ws of sockets.clients) if (ws.sessionId === id) ws.close(4401, 'Session ended'); };
	return close;
}

export async function readEvents(response, onData) {
	if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) throw new Error('Mod does not support push streams');
	let buffer = '';
	const decoder = new TextDecoder();
	for await (const chunk of response.body) {
		buffer += decoder.decode(chunk, { stream: true });
		if (buffer.length > 8_000_000) throw new Error('Stream event too large');
		let end;
		while ((end = buffer.indexOf('\n\n')) !== -1) {
			const event = buffer.slice(0, end); buffer = buffer.slice(end + 2);
			if (event.startsWith('data: ')) onData(JSON.parse(event.slice(6)));
		}
	}
}

export async function readFrames(response, onFrame) {
	if (!response.ok || !response.headers.get('content-type')?.startsWith('application/x-frame-stream')) throw new Error('Mod does not support binary frame streams');
	let buffer = Buffer.alloc(0);
	for await (const chunk of response.body) {
		buffer = Buffer.concat([buffer, chunk]);
		while (buffer.length >= 4) {
			const length = buffer.readUInt32BE(0);
			if (length > 8_000_000) throw new Error('Frame too large');
			if (buffer.length < 4 + length) break;
			if (length) onFrame(buffer.subarray(4, 4 + length));
			buffer = buffer.subarray(4 + length);
		}
	}
	if (buffer.length) throw new Error('Incomplete frame');
}
