import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer, WebSocket } from 'ws';
import { RTCPeerConnection } from 'werift';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import {
	createChannelDecoder,
	createChannelEncoder,
	decryptSignalPayload,
	deriveRoomSecrets,
	encryptSignalPayload,
	generateP2pRoomCode,
	normalizeP2pRoomCode
} from '../src/server/shared/p2p.js';
import { fixture } from './fixture.js';

function createMockTracker() {
	const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
	const swarms = new Map();
	wss.on('connection', ws => {
		let joinedHash = '';
		let joinedPeerId = '';
		ws.on('message', raw => {
			let msg;
			try { msg = JSON.parse(raw.toString('utf8')); }
			catch { return; }
			if (msg.action !== 'announce' || typeof msg.info_hash !== 'string' || typeof msg.peer_id !== 'string') return;
			let swarm = swarms.get(msg.info_hash);
			if (!swarm) { swarm = new Map(); swarms.set(msg.info_hash, swarm); }
			joinedHash = msg.info_hash;
			joinedPeerId = msg.peer_id;
			swarm.set(msg.peer_id, ws);

			if (msg.answer && msg.to_peer_id && msg.offer_id) {
				const target = swarm.get(msg.to_peer_id);
				if (target && target.readyState === WebSocket.OPEN) {
					target.send(JSON.stringify({
						action: 'announce',
						info_hash: msg.info_hash,
						peer_id: msg.peer_id,
						offer_id: msg.offer_id,
						answer: msg.answer
					}));
				}
				return;
			}

			ws.send(JSON.stringify({ action: 'announce', info_hash: msg.info_hash, interval: 60, complete: 1, incomplete: 1 }));

			if (Array.isArray(msg.offers)) {
				for (const [otherId, otherWs] of swarm) {
					if (otherId === msg.peer_id || otherWs.readyState !== WebSocket.OPEN) continue;
					const offer = msg.offers[0];
					if (!offer) break;
					otherWs.send(JSON.stringify({
						action: 'announce',
						info_hash: msg.info_hash,
						peer_id: msg.peer_id,
						offer_id: offer.offer_id,
						offer: offer.offer
					}));
					break;
				}
			}
		});
		ws.on('close', () => {
			if (joinedHash && joinedPeerId) {
				const swarm = swarms.get(joinedHash);
				if (swarm?.get(joinedPeerId) === ws) swarm.delete(joinedPeerId);
			}
		});
	});
	return {
		wss,
		async ready() {
			await new Promise(resolve => wss.once('listening', resolve));
			return `ws://127.0.0.1:${wss.address().port}`;
		},
		close() {
			for (const ws of wss.clients) ws.terminate();
			wss.close();
		}
	};
}

function makeFramePacket(payloadSize) {
	const meta = Buffer.from(JSON.stringify({ session: 'sess-1', capturedAt: Date.now(), screenGeneration: 1 }), 'utf8');
	const jpeg = new Uint8Array(payloadSize);
	for (let i = 0; i < payloadSize; i++) jpeg[i] = i & 0xff;
	const header = Buffer.alloc(4);
	header.writeUInt32BE(meta.length, 0);
	return Buffer.concat([header, meta, jpeg]);
}

test('shared P2P helpers: room codes, AES-GCM signaling encryption, and multi-chunk framing', async () => {
	const code = generateP2pRoomCode();
	assert.match(code, /^ew-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
	assert.equal(normalizeP2pRoomCode(`  ${code.toUpperCase()}  `), code);
	assert.equal(normalizeP2pRoomCode('bad'), '');

	const secrets = await deriveRoomSecrets(code);
	assert.equal(secrets.infoHash.length, 20);
	const cipher = await encryptSignalPayload(secrets.aesKey, 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n');
	assert.ok(cipher.startsWith('ew1:'));
	assert.equal(await decryptSignalPayload(secrets.aesKey, cipher), 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n');

	const otherSecrets = await deriveRoomSecrets(generateP2pRoomCode());
	await assert.rejects(() => decryptSignalPayload(otherSecrets.aesKey, cipher));

	// Multi-chunk binary + text round-trip
	const encode = createChannelEncoder(1000);
	const received = [];
	const decode = createChannelDecoder((payload, isBinary) => received.push({ payload, isBinary }));
	const bigBinary = new Uint8Array(4321);
	for (let i = 0; i < bigBinary.length; i++) bigBinary[i] = (i * 7) & 0xff;
	const binChunks = encode(bigBinary, true);
	assert.equal(binChunks.length, 5);
	for (const chunk of binChunks) decode(chunk);
	assert.equal(received.length, 1);
	assert.equal(received[0].isBinary, true);
	assert.deepEqual(received[0].payload, bigBinary);

	const bigText = JSON.stringify({ data: 'x'.repeat(2500) });
	const textChunks = encode(bigText, false);
	assert.equal(textChunks.length, 3);
	for (const chunk of textChunks) decode(chunk);
	assert.equal(received.length, 2);
	assert.equal(received[1].isBinary, false);
	assert.equal(received[1].payload, bigText);
});

test('P2P WebRTC remote access is off by default and works end-to-end when enabled', async t => {
	const tracker = createMockTracker();
	const trackerUrl = await tracker.ready();
	t.after(() => tracker.close());

	let sendFrameToGateway;
	const server = createGateway({
		password: 'owner-secret',
		guestEnabled: true,
		guestPassword: 'guest-secret',
		p2pTrackers: [trackerUrl],
		p2pIceServers: [],
		bridge: async () => ({ status: 200, body: fixture() }),
		stream: async (path, send, signal) => {
			if (path === '/events') send(fixture());
			if (path === '/frames') sendFrameToGateway = send;
			await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = `http://127.0.0.1:${server.address().port}`;
	const ownerHeaders = { 'X-Password': 'owner-secret', 'Content-Type': 'application/json' };

	// Off by default
	assert.equal(server.settings.snapshot().p2pEnabled, false);
	assert.equal(server.p2p.snapshot().enabled, false);
	assert.equal(server.p2p.snapshot().state, 'disabled');

	// Enable P2P via settings API (also supported via POST /api/p2p from Minecraft mod)
	const enableRes = await fetch(base + '/api/settings', {
		method: 'POST',
		headers: ownerHeaders,
		body: JSON.stringify({ p2pEnabled: true })
	});
	assert.equal(enableRes.status, 200);
	const enabledSettings = await enableRes.json();
	assert.equal(enabledSettings.p2pEnabled, true);
	assert.ok(normalizeP2pRoomCode(enabledSettings.p2pRoomCode));

	// Wait for host to connect to mock tracker
	for (let i = 0; i < 60 && server.p2p.snapshot().state !== 'ready'; i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	const hostStatus = server.p2p.snapshot();
	assert.equal(hostStatus.state, 'ready');
	assert.equal(hostStatus.trackersConnected, 1);

	// Connect an owner client purely over WebRTC P2P (no HTTP!)
	const p2pUpdates = [];
	let latestAccess = null;
	const remote = createRemote({
		password: 'owner-secret',
		p2p: {
			roomCode: hostStatus.roomCode,
			role: 'owner',
			trackers: [trackerUrl],
			iceServers: [],
			WebSocketImpl: WebSocket,
			RTCPeerConnectionImpl: RTCPeerConnection
		}
	});
	t.after(() => remote.close());
	const initialState = await remote.connect({
		onP2p: value => p2pUpdates.push(value),
		onAccess: value => { latestAccess = value; }
	});
	assert.equal(initialState.connected, true);

	// RPC over P2P DataChannel
	const remoteSettings = await remote.settings();
	assert.equal(remoteSettings.p2pEnabled, true);
	assert.equal(remoteSettings.p2pRoomCode, hostStatus.roomCode);
	const layouts = await remote.touchLayouts();
	assert.ok(layouts && typeof layouts === 'object');

	// Multi-chunk binary screenshot frame (>30KB) over P2P screenshots DataChannel
	const receivedFrames = [];
	const sub = remote.frames({
		fps: 10,
		width: 320,
		quality: 65,
		onFrame: frame => receivedFrames.push(frame)
	});
	t.after(() => sub.close());
	for (let i = 0; i < 60 && !sendFrameToGateway; i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	assert.ok(sendFrameToGateway, 'Expected gateway /frames stream to be subscribed');
	await new Promise(r => setTimeout(r, 100));
	sendFrameToGateway(makeFramePacket(32_000));
	for (let i = 0; i < 60 && receivedFrames.length === 0; i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	assert.equal(receivedFrames.length, 1);
	assert.equal(receivedFrames[0].session, 'sess-1');
	assert.equal(receivedFrames[0].jpeg.byteLength, 32_000);

	// Guest P2P connection: succeeds with guest password, read-only, p2pRoomCode redacted
	const guestRemote = createRemote({
		password: 'guest-secret',
		p2p: {
			roomCode: hostStatus.roomCode,
			role: 'guest',
			trackers: [trackerUrl],
			iceServers: [],
			WebSocketImpl: WebSocket,
			RTCPeerConnectionImpl: RTCPeerConnection
		}
	});
	t.after(() => guestRemote.close());
	const guestState = await guestRemote.connect();
	assert.equal(guestState.connected, true);
	const guestSettings = await guestRemote.settings();
	assert.equal('p2pRoomCode' in guestSettings, false);
	await assert.rejects(() => guestRemote.saveSettings({ p2pEnabled: false }), /read-only/i);

	// Active connections and connection history record P2P transport and stream state
	for (let i = 0; i < 40 && !(latestAccess?.active?.some(item => item.role === 'guest' && item.isP2p)); i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	const activeOwner = latestAccess.active.find(item => item.role === 'owner' && item.isP2p);
	const activeGuest = latestAccess.active.find(item => item.role === 'guest' && item.isP2p);
	assert.ok(activeOwner, 'Expected active P2P owner connection');
	assert.equal(activeOwner.watchingStream, true);
	assert.ok(activeGuest, 'Expected active P2P guest connection');
	assert.equal(activeGuest.watchingStream, false);
	assert.ok(latestAccess.entries.some(item => item.event === 'connected' && item.role === 'owner' && item.isP2p === true));
	assert.ok(latestAccess.entries.some(item => item.event === 'connected' && item.role === 'guest' && item.isP2p === true));

	// Disconnecting a P2P guest logs revoked event with P2P metadata
	await remote.disconnectGuest(activeGuest.sessionId);
	for (let i = 0; i < 40 && latestAccess.active.some(item => item.id === activeGuest.id); i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	assert.ok(latestAccess.entries.some(item => item.event === 'revoked' && item.role === 'guest' && item.isP2p === true && item.ip && item.ip !== 'unknown'));

	// IP lookup handles synthetic 'p2p' peer address cleanly
	const p2pLookup = await remote.ipLookup('p2p');
	assert.equal(p2pLookup.scope, 'p2p');
	assert.ok(p2pLookup.label);

	// Invalid password over P2P is rejected cleanly
	const badRemote = createRemote({
		password: 'wrong-password',
		p2p: {
			roomCode: hostStatus.roomCode,
			role: 'owner',
			trackers: [trackerUrl],
			iceServers: [],
			WebSocketImpl: WebSocket,
			RTCPeerConnectionImpl: RTCPeerConnection
		}
	});
	t.after(() => badRemote.close());
	await assert.rejects(() => badRemote.connect(), /invalid/i);
	for (let i = 0; i < 40 && !latestAccess.entries.some(item => item.event === 'ws-failed' && item.isP2p === true); i++) {
		await new Promise(r => setTimeout(r, 25));
	}
	assert.ok(latestAccess.entries.some(item => item.event === 'ws-failed' && item.isP2p === true));

	// Rotate room code via HTTP API
	const rotateRes = await fetch(base + '/api/p2p/rotate', { method: 'POST', headers: ownerHeaders });
	assert.equal(rotateRes.status, 200);
	const rotated = await rotateRes.json();
	assert.notEqual(rotated.roomCode, hostStatus.roomCode);

	// Disable P2P cleanly via POST /api/p2p
	const disableRes = await fetch(base + '/api/p2p', {
		method: 'POST',
		headers: ownerHeaders,
		body: JSON.stringify({ enabled: false })
	});
	assert.equal(disableRes.status, 200);
	assert.equal(server.p2p.snapshot().enabled, false);
	assert.equal(server.p2p.snapshot().state, 'disabled');
});
