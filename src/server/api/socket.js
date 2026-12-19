import { WebSocketServer, WebSocket } from 'ws';
import { createHash, randomBytes } from 'node:crypto';
import { validatePreviewSettings } from '../shared/preview.js';
import { BRIDGE_OFFLINE_MESSAGE, BRIDGE_UNAVAILABLE_MESSAGE } from '../shared/bridge.js';
import { createUpdates } from './socket-updates.js';

const stateRefreshMs = 60_000;

function sessionTag(id) {
	if (!id) return '';
	return createHash('sha256').update(String(id)).digest('hex').slice(0, 8);
}

export function attachSockets(server, { authenticate, authenticateGuest, isGuestEnabled = () => false, isNetworkAllowed = () => true, hasSession, guestSession, redactState, redactSettings, sessionId, resolveClientIp = request => request.socket.remoteAddress || '', request: dispatch, channel, sell, orders, market, journal, settings, ipGuard, accessLog, p2p, updateChecker, onConnection = () => {} }) {
	const sockets = new WebSocketServer({ noServer: true, maxPayload: 131_072, perMessageDeflate: false });
	const clients = new Set();
	function syncStreamStatus() {
		if (!accessLog) return;
		const streamSessions = new Set();
		const streamPeers = new Set();
		const streamIps = new Set();
		for (const client of clients) {
			if (client.readyState === WebSocket.OPEN && client.authenticated && client.path === '/api/screenshots') {
				if (client.sessionId) streamSessions.add(client.sessionId);
				else if (client.p2pPeerId) streamPeers.add(client.p2pPeerId);
				else if (client.ip) streamIps.add(client.ip);
			}
		}
		for (const client of clients) {
			if (client.readyState === WebSocket.OPEN && client.authenticated && client.path === '/api/control' && client.connId) {
				const watching = client.sessionId
					? streamSessions.has(client.sessionId)
					: client.p2pPeerId
						? streamPeers.has(client.p2pPeerId)
						: streamIps.has(client.ip);
				accessLog.updateActive(client.connId, { watchingStream: watching });
			}
		}
	}
	function attachClient(ws, { path, request = null, ip = '', userAgent = '', sessionIdValue = '', isP2p = false, p2pPeerId = '' }) {
		clients.add(ws);
		ws.on('error', () => {});
		let authenticated = false;
		let cookieAuthenticated = false;
		let guest = false;
		ws.sessionId = sessionIdValue;
		ws.path = path;
		ws.ip = ip;
		ws.userAgent = userAgent;
		ws.isP2p = isP2p;
		ws.p2pPeerId = p2pPeerId;
		ws.connId = path === '/api/control' ? randomBytes(6).toString('hex') : '';
		ws.authenticated = false;
		ws.closeDetail = '';
		let subscription;
		let unsubscribeIpGuard; let unsubscribeAccess; let unsubscribeSettings; let unsubscribeJournal; let unsubscribeSell; let unsubscribeOrders; let unsubscribeMarket; let unsubscribeP2p; let unsubscribeUpdate;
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
		const timeout = setTimeout(() => ws.close(4401, 'Authentication required'), isP2p ? 15_000 : 5000);
		const heartbeat = setInterval(() => {
			if (cookieAuthenticated && request && !hasSession(request) && !guestSession(request)) { ws.close(4401, 'Session ended'); return; }
			if (!isP2p) {
				if (!alive) { ws.terminate(); return; }
				alive = false;
			}
			if (!stateOffline && stateRefreshDue(Date.now())) publish('state', latestState);
			if (!isP2p) ws.ping();
		}, 15_000);
		if (!isP2p) ws.on('pong', () => { alive = true; });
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
			if (guest && type === 'settings' && redactSettings) value = redactSettings(value);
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
			if (latestState && latestState.session === data.session && data.sequence < latestState.sequence) return latestState;
			latestState = data;
			return data;
		}
		ws.on('message', async (bytes, binary) => {
			let message;
			try { if (binary) throw new Error(); message = JSON.parse(bytes.toString()); if (!message || Array.isArray(message) || typeof message !== 'object') throw new Error(); }
			catch { ws.close(4400, 'Expected a JSON object'); return; }
			if (!authenticated) {
				if (isP2p && typeof message.userAgent === 'string' && message.userAgent.trim()) {
					ws.userAgent = message.userAgent.trim().slice(0, 200);
				}
				const wantsGuest = !request && message.role === 'guest';
				guest = request ? Boolean(guestSession(request)) : wantsGuest;
				ws.guest = guest;
				cookieAuthenticated = Boolean(request) && (guest || hasSession(request));
				let authResult = cookieAuthenticated ? { status: 200 } : { status: 503 };
				if (!cookieAuthenticated) {
					if (wantsGuest) {
						if (!isGuestEnabled()) authResult = { status: 403, error: 'Guest access is disabled' };
						else if (authenticateGuest) {
							try {
								const raw = await authenticateGuest(ws.ip, message.password);
								authResult = typeof raw === 'number' ? { status: raw } : (raw || { status: 503 });
							} catch { authResult = { status: 503 }; }
						} else authResult = { status: 403, error: 'Guest access is disabled' };
					} else {
						try {
							const raw = await authenticate(ws.ip, message.password);
							authResult = typeof raw === 'number' ? { status: raw } : (raw || { status: 503 });
						} catch { authResult = { status: 503 }; }
					}
				}
				if (message.type !== 'auth' || authResult.status !== 200) {
					const st = message.type !== 'auth' ? 401 : authResult.status;
					const eventName = authResult.code === 'auto-blocked' ? 'ip-blocked' : st === 429 || st === 403 ? 'login-blocked' : 'ws-failed';
					const detail = authResult.code === 'auto-blocked' ? authResult.blockedEntry?.reason : st === 429 ? 'Login cooldown' : st === 403 ? (authResult.error || 'Blocked IP') : 'Invalid password';
					accessLog?.record({
						role: guest ? 'guest' : 'owner',
						event: eventName,
						ip: ws.ip,
						userAgent: ws.userAgent,
						channel: path === '/api/screenshots' ? 'stream' : 'control',
						detail,
						isP2p: ws.isP2p,
						...(detail === 'Invalid password' && message.type === 'auth' ? { attempt: String(message.password || '') } : {})
					});
					send({ type: 'error', error: authResult.error || (st === 429 ? 'Too many authentication attempts' : st === 503 ? BRIDGE_UNAVAILABLE_MESSAGE : 'Password is invalid') });
					ws.close(st === 403 ? 4403 : 4401, 'Authentication failed');
					return;
				}
				if (path === '/api/screenshots') {
					if (guest && settings && settings.snapshot().guestStreamEnabled === false) {
						accessLog?.record({ role: 'guest', event: 'ws-failed', ip: ws.ip, userAgent: ws.userAgent, channel: 'stream', detail: 'Stream disabled for guests', sessionTag: sessionTag(ws.sessionId), isP2p: ws.isP2p });
						send({ type: 'error', error: 'Stream viewing is disabled for guests' });
						ws.close(4403, 'Stream viewing is disabled for guests');
						return;
					}
					try { preview = validatePreviewSettings(message); }
					catch (error) { ws.close(4400, error.message); return; }
				}
				authenticated = true; ws.authenticated = true; clearTimeout(timeout);
				if (path === '/api/control' && process.env.ENDERWIRE_MINECRAFT_NOTICES === '1') console.log(`ENDERWIRE_BROWSER_CONNECTED:${guest ? 'guest' : 'owner'}`);
				send({ type: 'ready', role: guest ? 'guest' : 'owner' });
				if (path === '/api/control') {
					if (process.env.ENDERWIRE_MINECRAFT_NOTICES !== '1') onConnection(`[EnderWire] ${guest ? 'Guest' : 'Owner'} connected${ws.isP2p ? ' via P2P' : ''}.`);
					accessLog?.setActive(ws.connId, { role: guest ? 'guest' : 'owner', ip: ws.ip, userAgent: ws.userAgent, connectedAt: Date.now(), watchingStream: false, sessionId: guest ? (ws.sessionId || ws.connId) : '', isP2p: ws.isP2p });
					accessLog?.record({ role: guest ? 'guest' : 'owner', event: 'connected', ip: ws.ip, userAgent: ws.userAgent, channel: 'control', sessionTag: sessionTag(ws.sessionId), isP2p: ws.isP2p });
					syncStreamStatus();
					if (!guest) {
						unsubscribeAccess = accessLog?.subscribe(value => publish('access', { ...value, yourConnId: ws.connId }));
						unsubscribeIpGuard = ipGuard?.subscribe(value => publish('ip-guard', { ...value, yourIp: ws.ip }));
						unsubscribeP2p = p2p?.subscribe(value => publish('p2p', value));
						unsubscribeUpdate = updateChecker?.subscribe(value => publish('update', value));
					} else {
						let lastGuestSummary = '';
						unsubscribeAccess = accessLog?.subscribe(value => {
							const active = Array.isArray(value?.active) ? value.active : [];
							const guests = active.filter(item => item.role === 'guest').length;
							const owners = active.length - guests;
							const summary = { total: active.length, owners, guests };
							const serialized = `${summary.total}:${summary.owners}:${summary.guests}`;
							if (serialized === lastGuestSummary) return;
							lastGuestSummary = serialized;
							publish('access', { summary });
						});
					}
					unsubscribeSettings = settings?.subscribe(value => publish('settings', value)); unsubscribeJournal = journal.subscribe(value => publish('journal', value)); unsubscribeSell = sell.subscribe(value => publish('sell', value)); unsubscribeOrders = orders.subscribe(value => publish('orders', value)); unsubscribeMarket = market.subscribe(value => publish('market', value));
				} else {
					syncStreamStatus();
				}
				subscription = channel(path === '/api/control' ? '/events' : '/frames').subscribe(value => {
					if (!value) { stateOffline = true; send({ type: 'offline', error: BRIDGE_OFFLINE_MESSAGE }); return; }
					if (path === '/api/control') publish('state', currentState(value));
					else sendFrame(value);
				}, preview);
				return;
			}
			if (cookieAuthenticated && request && !hasSession(request) && !guestSession(request)) { ws.close(4401, 'Session ended'); return; }
			if (path === '/api/screenshots') {
				if (message.type !== 'configure') { ws.close(4400, 'Expected preview settings'); return; }
				let nextPreview;
				try { nextPreview = validatePreviewSettings(message); }
				catch (error) { ws.close(4400, error.message); return; }
				if (nextPreview.fps !== preview.fps) nextFrame = 0;
				preview = nextPreview;
				try { await subscription.configure(nextPreview); send({ type: 'configured', ...nextPreview }); }
				catch { send({ type: 'error', error: 'Could not configure preview settings' }); }
				return;
			}
			if (path !== '/api/control' || message.type !== 'request' || typeof message.id !== 'string' || message.id.length > 80 || !['state', 'capabilities', 'action', 'connect', 'disconnect', 'enable', 'stop', 'suggest', 'sell-start', 'sell-configure', 'sell-resume', 'sell-toggle', 'sell-refresh', 'sell-containers', 'sell-refresh-containers', 'sell-analytics', 'sell-skip-cooldown', 'sell-status', 'orders-collect', 'orders-resume', 'orders-status', 'auto-build-status', 'market-start', 'market-status', 'market-history', 'market-catalog', 'auction-history', 'journal-history', 'settings', 'save-settings', 'access', 'access-history', 'blocked-ips', 'block-ip', 'unblock-ip', 'touch-layouts', 'save-touch-layout', 'disconnect-guest', 'disconnect-all-guests', 'ip-lookup', 'p2p-status', 'p2p-rotate', 'network-config', 'save-network-config', 'set-owner-password', 'update-status', 'check-updates'].includes(message.method) || (!['state', 'capabilities', 'sell-status', 'sell-analytics', 'orders-status', 'auto-build-status', 'market-status', 'settings', 'access', 'blocked-ips', 'touch-layouts', 'disconnect-all-guests', 'p2p-status', 'p2p-rotate', 'network-config', 'update-status', 'check-updates'].includes(message.method) && (!message.body || Array.isArray(message.body) || typeof message.body !== 'object'))) { ws.close(4400, 'Invalid request'); return; }
			if (guest && !['state', 'capabilities', 'sell-status', 'sell-analytics', 'orders-status', 'market-status', 'market-history', 'market-catalog', 'auction-history', 'journal-history', 'settings', 'touch-layouts'].includes(message.method)) { send({ type: 'response', id: message.id, status: 403, body: { error: 'Guest access is read-only' } }); return; }
			if (guest && message.method === 'auction-history' && message.body.operation !== 'list') { send({ type: 'response', id: message.id, status: 403, body: { error: 'Guest access is read-only' } }); return; }
			if (pending >= 32) { send({ type: 'response', id: message.id, status: 429, body: { error: 'Too many pending requests' } }); return; }
			pending++;
			try {
				const session = latestState?.session;
				let result;
				if (message.method === 'action' && ['input', 'menu-pointer'].includes(message.body.action)) {
					// The mod applies relative deltas and held-key changes in arrival order.
					const input = inputTail.then(() => {
						if (ws.readyState !== WebSocket.OPEN || (cookieAuthenticated && request && !hasSession(request) && !guestSession(request))) throw new Error('Input connection closed');
						return dispatch(message.method, message.body, { clientIp: ws.ip, userAgent: ws.userAgent });
					});
					inputTail = input.catch(() => {});
					result = await input;
				} else result = await dispatch(message.method, message.body, { clientIp: ws.ip, userAgent: ws.userAgent, ...(ws.isP2p ? { p2pAdapter: ws } : {}), requestId: message.id });
				const stateBody = message.method === 'state' && result.status < 400;
				const data = stateBody ? result.body : ['p2p-status', 'p2p-rotate'].includes(message.method) ? undefined : result.body.state;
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
				if (guest && message.method === 'settings' && redactSettings) body = redactSettings(body);
				if (!result.rotationFinished) send({ type: 'response', id: message.id, status: result.status, body, stateUpdate });
			} catch (error) { send({ type: 'response', id: message.id, status: error.status || 503, body: { error: error.publicMessage || BRIDGE_UNAVAILABLE_MESSAGE } }); }
			finally { pending--; }
		});
		ws.on('close', () => {
			clients.delete(ws);
			if (authenticated && path === '/api/control' && process.env.ENDERWIRE_MINECRAFT_NOTICES === '1') console.log(`ENDERWIRE_BROWSER_DISCONNECTED:${guest ? 'guest' : 'owner'}`);
			clearTimeout(timeout); clearInterval(heartbeat);
			subscription?.close(); unsubscribeIpGuard?.(); unsubscribeAccess?.(); unsubscribeSettings?.(); unsubscribeJournal?.(); unsubscribeSell?.(); unsubscribeOrders?.(); unsubscribeMarket?.(); unsubscribeP2p?.(); unsubscribeUpdate?.();
			if (authenticated && path === '/api/control') {
				if (process.env.ENDERWIRE_MINECRAFT_NOTICES !== '1') onConnection(`[EnderWire] ${guest ? 'Guest' : 'Owner'} disconnected.`);
				accessLog?.setActive(ws.connId, null);
				accessLog?.record({ role: guest ? 'guest' : 'owner', event: 'disconnected', ip: ws.ip, userAgent: ws.userAgent, channel: 'control', detail: ws.closeDetail || '', sessionTag: sessionTag(ws.sessionId), isP2p: ws.isP2p });
			} else if (authenticated && path === '/api/screenshots') {
				syncStreamStatus();
			}
		});
	}
	server.on('upgrade', (request, socket, head) => {
		const path = new URL(request.url, 'http://localhost').pathname;
		if (!['/api/control', '/api/screenshots'].includes(path)) { if (server.listenerCount('upgrade') === 1) socket.destroy(); return; }
		const origin = request.headers.origin;
		if (origin) {
			try { const url = new URL(origin); if (!['http:', 'https:'].includes(url.protocol) || url.host !== request.headers.host) throw new Error(); }
			catch { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
		}
		const upgradeIp = resolveClientIp(request);
		if (!isNetworkAllowed(upgradeIp)) {
			socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
			return;
		}
		if (ipGuard?.isBlocked(upgradeIp)) {
			if (ipGuard.shouldLogBlocked(upgradeIp)) {
				accessLog?.record({ role: guestSession(request) ? 'guest' : 'owner', event: 'ws-failed', ip: upgradeIp, userAgent: request.headers['user-agent'] || '', channel: path === '/api/screenshots' ? 'stream' : 'control', detail: 'Blocked IP' });
			}
			socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
			return;
		}
		sockets.handleUpgrade(request, socket, head, ws => {
			attachClient(ws, {
				path,
				request,
				ip: resolveClientIp(request),
				userAgent: request.headers['user-agent'] || '',
				sessionIdValue: sessionId(request),
				isP2p: false
			});
		});
	});
	server.on('close', () => { for (const ws of [...clients]) ws.terminate(); sockets.close(); });
	function close() { for (const ws of [...clients]) ws.terminate(); }
	close.attachClient = attachClient;
	close.guests = () => {
		const bySession = new Map();
		for (const ws of clients) {
			if (!ws.guest || !ws.authenticated || ws.readyState !== WebSocket.OPEN) continue;
			const key = ws.sessionId || ws.connId;
			const existing = bySession.get(key) || { id: ws.sessionId || ws.connId, connectedAt: Date.now(), ip: ws.ip, userAgent: ws.userAgent, watchingStream: false, isP2p: Boolean(ws.isP2p) };
			if (ws.path === '/api/screenshots') existing.watchingStream = true;
			bySession.set(key, existing);
		}
		return [...bySession.values()];
	};
	close.revokeSession = (id, detail = 'Session ended') => {
		if (!id) return null;
		let revoked = null;
		for (const ws of [...clients]) {
			if (ws.sessionId === id || ws.connId === id) {
				if (!revoked || ws.path === '/api/control') {
					revoked = { ip: ws.ip, userAgent: ws.userAgent, isP2p: Boolean(ws.isP2p) };
				}
				ws.closeDetail = detail;
				ws.close(4401, detail);
			}
		}
		return revoked;
	};
	close.revokeAllGuests = (detail = 'Guest session ended') => {
		let count = 0;
		for (const ws of [...clients]) {
			if (ws.guest) {
				if (ws.path === '/api/control') count++;
				ws.closeDetail = detail;
				ws.close(4401, detail);
			}
		}
		return count;
	};
	close.revokeIp = (targetIp, detail = 'IP blocked') => {
		if (!targetIp) return;
		for (const ws of [...clients]) {
			if (ws.ip === targetIp) {
				ws.closeDetail = detail;
				ws.close(4403, detail);
			}
		}
	};
	close.revokeDisallowedNetwork = (isAllowed, detail = 'Network access restricted') => {
		if (typeof isAllowed !== 'function') return;
		for (const ws of [...clients]) {
			if (!ws.isP2p && !isAllowed(ws.ip)) {
				ws.closeDetail = detail;
				ws.close(4403, detail);
			}
		}
	};
	close.revokeGuestStreams = () => {
		for (const ws of [...clients]) {
			if (ws.guest && ws.path === '/api/screenshots' && ws.readyState === WebSocket.OPEN) {
				ws.send(JSON.stringify({ type: 'error', error: 'Stream viewing is disabled for guests' }));
				ws.close(4403, 'Stream viewing is disabled for guests');
			}
		}
	};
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
