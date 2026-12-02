import { WebSocketServer, WebSocket } from 'ws';

export function attachSockets(server, { authenticate, hasSession, sessionId, request: dispatch, channel, sell, orders, market, journal }) {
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
			ws.sessionId = sessionId(request);
			let subscription;
			let unsubscribeJournal; let unsubscribeSell; let unsubscribeOrders; let unsubscribeMarket;
			let fps = 10;
			let nextFrame = 0;
			let pending = 0;
			let alive = true;
			const knownIcons = new Map();
			let latestState;
			const timeout = setTimeout(() => ws.close(4401, 'Authentication required'), 5000);
			const heartbeat = setInterval(() => { if (cookieAuthenticated && !hasSession(request)) { ws.close(4401, 'Session ended'); return; } if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 15_000);
			ws.on('pong', () => { alive = true; });
			function send(value) {
				if (ws.readyState !== WebSocket.OPEN) return;
				if (ws.bufferedAmount > 2_000_000) { ws.close(4408, 'Client is too slow'); return; }
				ws.send(JSON.stringify(value));
			}
			function sendFrame(packet) {
				const now = performance.now();
				const limited = fps < channel('/frames').rate();
				if ((limited && now < nextFrame) || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 0) return;
				const interval = 1000 / fps;
				if (!limited) nextFrame = 0;
				else if (nextFrame === 0) nextFrame = now + interval;
				else nextFrame = Math.max(nextFrame + interval, now + 1);
				ws.send(packet, { binary: true });
			}
			function state(data) {
				if (latestState?.session === data.session && data.sequence < latestState.sequence) data = latestState;
				latestState = data;
				const icons = {};
				const iconKeys = Object.keys(data.icons || {});
				for (const key of knownIcons.keys()) if (!Object.hasOwn(data.icons || {}, key)) knownIcons.delete(key);
				for (const [key, image] of Object.entries(data.icons || {})) {
					if (knownIcons.get(key) !== image) { icons[key] = image; knownIcons.set(key, image); }
				}
				return { ...data, icons, iconKeys };
			}
			ws.on('message', async (bytes, binary) => {
				let message;
				try { if (binary) throw new Error(); message = JSON.parse(bytes.toString()); if (!message || Array.isArray(message) || typeof message !== 'object') throw new Error(); }
				catch { ws.close(4400, 'Expected a JSON object'); return; }
				if (!authenticated) {
					cookieAuthenticated = hasSession(request);
					const status = cookieAuthenticated ? 200 : authenticate(request.socket.remoteAddress, message.password);
					if (message.type !== 'auth' || status !== 200) { send({ type: 'error', error: status === 429 ? 'Too many authentication attempts' : 'Password is invalid' }); ws.close(4401, 'Authentication failed'); return; }
					if (path === '/api/screenshots') {
						if (!Number.isInteger(message.fps) || message.fps < 1 || message.fps > 20) { ws.close(4400, 'FPS must be an integer from 1 to 20'); return; }
						fps = message.fps;
					}
					authenticated = true; clearTimeout(timeout);
					send({ type: 'ready' });
					if (path === '/api/control') { unsubscribeJournal = journal.subscribe(value => send({ type: 'journal', journal: value })); unsubscribeSell = sell.subscribe(value => send({ type: 'sell', sell: value })); unsubscribeOrders = orders.subscribe(value => send({ type: 'orders', orders: value })); unsubscribeMarket = market.subscribe(value => send({ type: 'market', market: value })); }
					subscription = channel(path === '/api/control' ? '/events' : '/frames').subscribe(value => {
						if (!value) { send({ type: 'offline', error: 'Bridge disconnected. Load the updated mod.' }); return; }
						if (path === '/api/control') send({ type: 'state', state: state(value) });
						else sendFrame(value);
					}, fps);
					return;
				}
				if (cookieAuthenticated && !hasSession(request)) { ws.close(4401, 'Session ended'); return; }
				if (path === '/api/screenshots') {
					if (message.type !== 'configure' || !Number.isInteger(message.fps) || message.fps < 1 || message.fps > 20) { ws.close(4400, 'FPS must be an integer from 1 to 20'); return; }
					fps = message.fps; nextFrame = 0;
					try { await subscription.setFps(fps); send({ type: 'configured', fps }); }
					catch { send({ type: 'error', error: 'Could not configure preview rate' }); }
					return;
				}
				if (path !== '/api/control' || message.type !== 'request' || typeof message.id !== 'string' || message.id.length > 80 || !['state', 'capabilities', 'action', 'enable', 'stop', 'sell-start', 'sell-resume', 'sell-status', 'orders-collect', 'orders-resume', 'orders-status', 'market-start', 'market-status', 'market-history', 'market-catalog'].includes(message.method) || (!['state', 'capabilities', 'sell-status', 'orders-status', 'market-status'].includes(message.method) && (!message.body || Array.isArray(message.body) || typeof message.body !== 'object'))) { ws.close(4400, 'Invalid request'); return; }
				if (pending >= 32) { send({ type: 'response', id: message.id, status: 429, body: { error: 'Too many pending requests' } }); return; }
				pending++;
				try {
					const result = await dispatch(message.method, message.body);
					const body = message.method === 'state' ? state(result.body) : result.body.state ? { ...result.body, state: state(result.body.state) } : result.body;
					send({ type: 'response', id: message.id, status: result.status, body });
				} catch (error) { send({ type: 'response', id: message.id, status: error.status || 503, body: { error: error.publicMessage || 'Bridge unavailable. Load the mod and check MC_GAME_DIR in .env.' } }); }
				finally { pending--; }
			});
			ws.on('close', () => { clearTimeout(timeout); clearInterval(heartbeat); subscription?.close(); unsubscribeJournal?.(); unsubscribeSell?.(); unsubscribeOrders?.(); unsubscribeMarket?.(); });
		});
	});
	server.on('close', () => { for (const ws of sockets.clients) ws.terminate(); sockets.close(); });
	function close() { for (const ws of sockets.clients) ws.terminate(); }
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
