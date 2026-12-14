import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createGateway } from '../src/server/api/server.js';
import { readEvents, readFrames } from '../src/server/api/socket.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { fixture, framePacket } from './fixture.js';
import { decodeFrame } from '../src/server/app/src/frame.js';

async function waitFor(predicate) {
	const deadline = performance.now() + 2000;
	while (!predicate()) { if (performance.now() >= deadline) throw new Error('Timed out waiting for socket update'); await new Promise(resolve => setTimeout(resolve, 5)); }
}

async function setup(t, action) {
	const state = fixture(); state.enabled = true; state.sequence = 1;
	const subscriptions = new Map();
	const starts = [];
	const calls = [];
	const server = createGateway({ password: 'foobar',
		async bridge(path, method, body) {
			if (path === '/message') return { status: 200, body: { ok: true } };
			calls.push({ path, method, body });
			if (action) return action(path, body, state);
			return { status: 200, body: { ok: true, state, changes: [] } };
		},
		async stream(path, onData, signal) {
			starts.push(path); subscriptions.set(path, onData);
			if (path === '/events') onData(state);
			await new Promise(resolve => signal.addEventListener('abort', () => { subscriptions.delete(path); resolve(); }, { once: true }));
		}
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const baseUrl = `http://127.0.0.1:${server.address().port}`;
	return { state, server, baseUrl, calls, starts, subscriptions, push(path, value) { subscriptions.get(path)(value); } };
}

test('control socket pushes state and sends actions without repeated state requests', async t => {
	const context = await setup(t);
	const updates = [];
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'foobar' }); t.after(() => remote.close());
	await remote.connect({ onState: state => updates.push(state) });
	assert.equal((await remote.state()).player.name, 'Player');
	await remote.state(); await remote.state();
	assert.equal(context.calls.length, 0);
	const next = structuredClone(context.state); next.sequence++; next.player.health = 12;
	context.push('/events', next);
	await new Promise(resolve => setTimeout(resolve, 20));
	assert.equal((await remote.state()).player.health, 12);
	assert.equal(updates.length, 2);
	assert.equal(updates[1].icons.diamond, context.state.icons.diamond);
	const result = await remote.action(await remote.state(), 'select-hotbar', { slot: 3 });
	assert.equal(context.calls.length, 1);
	assert.equal(context.calls[0].body.slot, 3);
	assert.equal(result.state.icons.diamond, context.state.icons.diamond);
});

test('control socket sends state changes and journal additions without repeating snapshots', async t => {
	const context = await setup(t);
	const socket = new WebSocket(context.baseUrl.replace('http:', 'ws:') + '/api/control');
	t.after(() => socket.close());
	const messages = [];
	const messagesOf = type => messages.filter(message => message.type === type);
	socket.on('message', bytes => messages.push(JSON.parse(bytes)));
	await once(socket, 'open');
	socket.send(JSON.stringify({ type: 'auth', password: 'foobar' }));
	await waitFor(() => messagesOf('state').length === 1);
	assert.deepEqual(messagesOf('state')[0].state, context.state);

	const next = structuredClone(context.state);
	next.sequence++;
	next.player.health = 12;
	delete next.icons.diamond;
	context.push('/events', next);
	await waitFor(() => messagesOf('state').length === 2);
	const patch = { set: { sequence: next.sequence, player: next.player }, icons: { set: {}, remove: ['diamond'] } };
	assert.deepEqual(messagesOf('state')[1], { type: 'state', patch });
	context.push('/events', next);
	socket.send(JSON.stringify({ type: 'request', id: 'action', method: 'action', body: {
		id: 'action', session: next.session, controlEpoch: next.controlEpoch, revision: next.revision, action: 'select-hotbar', slot: 3
	} }));
	await waitFor(() => messagesOf('response').length === 1);
	assert.equal(messagesOf('state').length, 2);
	assert.deepEqual(messagesOf('response')[0].stateUpdate, {});
	const journal = messagesOf('journal');
	assert.ok(journal.at(-1).patch.entries.append.length);

	const restarted = { ...next, session: 'new-session', sequence: 1 };
	context.push('/events', restarted);
	await waitFor(() => messagesOf('state').length === 3);
	assert.deepEqual(messagesOf('state')[2].state, restarted);
});

test('periodic state refresh restores a full baseline and subsequent events remain deltas', async t => {
	const now = t.mock.method(Date, 'now', () => 100_000);
	const context = await setup(t);
	const socket = new WebSocket(context.baseUrl.replace('http:', 'ws:') + '/api/control');
	t.after(() => socket.close());
	const received = [];
	socket.on('message', bytes => {
		const message = JSON.parse(bytes);
		if (message.type === 'state' || message.type === 'offline') received.push(message);
	});
	await once(socket, 'open');
	socket.send(JSON.stringify({ type: 'auth', password: 'foobar' }));
	await waitFor(() => received.length === 1);
	const next = { ...context.state, sequence: 2, player: { ...context.state.player, health: 12 } };

	now.mock.mockImplementation(() => 159_999);
	context.push('/events', next);
	await waitFor(() => received.length === 2);
	assert.deepEqual(received[1].patch.set, { sequence: 2, player: next.player });

	now.mock.mockImplementation(() => 160_000);
	context.push('/events', next);
	await waitFor(() => received.length === 3);
	assert.deepEqual(received[2], { type: 'state', state: next });

	const later = { ...next, sequence: 3 };
	context.push('/events', later);
	await waitFor(() => received.length === 4);
	assert.deepEqual(received[3], { type: 'state', patch: { set: { sequence: 3 } } });

	context.push('/events', null);
	await waitFor(() => received.length === 5);
	assert.equal(received[4].type, 'offline');
	context.push('/events', later);
	await waitFor(() => received.length === 6);
	assert.deepEqual(received[5], { type: 'state', state: later });
});

test('control and screenshot sockets share one port and keep screenshot traffic separate', async t => {
	const context = await setup(t);
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'foobar' }); t.after(() => remote.close());
	await remote.connect();
	assert.deepEqual(context.starts, ['/events']);
	const frame = new Promise(resolve => {
		const subscription = remote.frames({ fps: 10, onFrame: value => { subscription.close(); resolve(value); } });
		t.after(() => subscription.close());
	});
	while (!context.subscriptions.has('/frames')) await new Promise(resolve => setTimeout(resolve, 5));
	context.push('/frames', framePacket());
	const received = await frame;
	assert.equal(received.session, 'test-session');
	assert.deepEqual([...received.jpeg.subarray(0, 2)], [255, 216]);
	assert.deepEqual(context.starts, ['/events', '/frames']);
	assert.deepEqual(context.calls.map(call => [call.path, call.body.fps]), [['/preview', 10]]);
});

test('multiple viewers share one upstream state subscription', async t => {
	const context = await setup(t);
	const first = createRemote({ baseUrl: context.baseUrl, password: 'foobar' });
	const second = createRemote({ baseUrl: context.baseUrl, password: 'foobar' });
	t.after(() => { first.close(); second.close(); });
	await first.connect(); await second.connect();
	assert.deepEqual(context.starts, ['/events']);
});

test('screenshot packets stay binary and viewers share the highest requested encoder settings', async t => {
	const context = await setup(t);
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'foobar' }); t.after(() => remote.close());
	await remote.connect();
	const first = remote.frames({ fps: 2, scaling: 'nearest', onFrame: () => {} }); t.after(() => first.close());
	await waitFor(() => context.subscriptions.has('/frames'));
	const socket = new WebSocket(context.baseUrl.replace('http:', 'ws:') + '/api/screenshots'); t.after(() => socket.close());
	await once(socket, 'open'); socket.send(JSON.stringify({ type: 'auth', password: 'foobar', fps: 30, width: 1277, quality: 1, scaling: 'bilinear' }));
	await waitFor(() => context.calls.at(-1)?.body.fps === 30);
	const received = new Promise(resolve => socket.on('message', (packet, binary) => { if (binary) resolve(packet); }));
	const packet = framePacket(); context.push('/frames', packet);
	assert.deepEqual(await received, packet);
	first.configure({ fps: 47, width: 641, quality: 100, scaling: 'area' });
	await waitFor(() => context.calls.at(-1)?.body.fps === 47);
	assert.deepEqual(context.calls.at(-1).body, { fps: 47, width: 1277, quality: 100, scaling: 'area' });
	first.close();
	await waitFor(() => context.calls.at(-1)?.body.quality === 1);
	assert.deepEqual(context.calls.at(-1).body, { fps: 30, width: 1277, quality: 1, scaling: 'bilinear' });
	assert.equal(context.starts.filter(path => path === '/frames').length, 1);
});

test('invalid preview settings never open a preview stream', async t => {
	const context = await setup(t);
	for (const invalid of [{ fps: 1.5 }, { width: 1921 }, { quality: '35' }, { quality: 0 }, { quality: 101 }, { scaling: 'lanczos' }]) {
		const socket = new WebSocket(context.baseUrl.replace('http:', 'ws:') + '/api/screenshots');
		await once(socket, 'open');
		const closed = once(socket, 'close');
		socket.send(JSON.stringify({ type: 'auth', password: 'foobar', fps: 10, width: 960, quality: 65, ...invalid }));
		assert.equal((await closed)[0], 4400);
	}
	assert.deepEqual(context.starts, ['/events']); assert.equal(context.calls.length, 0);
});

test('binary frame parser handles fragmented packets, heartbeats and malformed lengths', async () => {
	const packet = framePacket({ capturedAt: 123 });
	const prefix = Buffer.alloc(4); prefix.writeUInt32BE(packet.length);
	const content = Buffer.concat([Buffer.alloc(4), prefix, packet]);
	const stream = new ReadableStream({ start(controller) { for (let offset = 0; offset < content.length; offset += 7) controller.enqueue(content.subarray(offset, offset + 7)); controller.close(); } });
	const received = [];
	await readFrames(new Response(stream, { headers: { 'Content-Type': 'application/x-frame-stream' } }), value => received.push(value));
	assert.deepEqual(received, [packet]);
	const decoded = decodeFrame(packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength));
	assert.equal(decoded.capturedAt, 123); assert.equal(decoded.session, 'test-session');
	assert.deepEqual([...decoded.jpeg.subarray(0, 2)], [255, 216]);
	assert.throws(() => decodeFrame(new ArrayBuffer(4)), /Invalid binary frame/);
	const broken = new Uint8Array(8); new DataView(broken.buffer).setUint32(0, 100);
	assert.throws(() => decodeFrame(broken.buffer), /metadata length/);
	const huge = Buffer.alloc(4); huge.writeUInt32BE(8_000_001);
	await assert.rejects(readFrames(new Response(huge, { headers: { 'Content-Type': 'application/x-frame-stream' } }), () => {}), /Frame too large/);
});

test('wrong websocket password never adds a bridge stream or dispatches an action', async t => {
	const context = await setup(t);
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'wrong' }); t.after(() => remote.close());
	await assert.rejects(remote.connect(), /Password is invalid/);
	assert.deepEqual(context.starts, ['/events']); assert.equal(context.calls.length, 0);
});

test('overlapping input requests reach the mod in sequence order', async t => {
	let finishFirst;
	const firstReply = new Promise(resolve => { finishFirst = resolve; });
	const seen = [];
	const context = await setup(t, async (path, body, state) => {
		seen.push(body.sequence);
		if (body.sequence === 0) await firstReply;
		return { status: 200, body: { ok: true, state } };
	});
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'foobar' });
	t.after(() => { finishFirst(); remote.close(); });
	await remote.connect();
	const state = await remote.state();
	const fields = { controller: 'controller', controls: [], leaseMs: 350, yawDelta: 3, pitchDelta: 1 };
	const first = remote.input(state, { ...fields, sequence: 0 });
	const second = remote.input(state, { ...fields, sequence: 1 });
	await waitFor(() => seen.length === 1);
	await new Promise(resolve => setTimeout(resolve, 20));
	assert.deepEqual(seen, [0]);
	finishFirst();
	await Promise.all([first, second]);
	assert.deepEqual(seen, [0, 1]);
});

test('cross-origin websocket upgrade is rejected', async t => {
	const context = await setup(t);
	const socket = new WebSocket(context.baseUrl.replace('http:', 'ws:') + '/api/control', { origin: 'https://example.com' });
	socket.on('error', () => {});
	const [, response] = await once(socket, 'unexpected-response');
	assert.equal(response.statusCode, 403); response.resume(); socket.terminate();
	assert.deepEqual(context.starts, ['/events']);
});

test('disconnect rejects a pending action and does not replay it after reconnecting', async t => {
	let dispatch;
	const started = new Promise(resolve => { dispatch = resolve; });
	const context = await setup(t, async () => { dispatch(); return new Promise(() => {}); });
	const remote = createRemote({ baseUrl: context.baseUrl, password: 'foobar' }); t.after(() => remote.close());
	await remote.connect();
	const result = remote.action(await remote.state(), 'command', { text: 'ah' });
	const rejected = assert.rejects(result, /outcome may be unknown/);
	await started; context.server.closeSockets(); await rejected;
	await new Promise(resolve => setTimeout(resolve, 1150));
	assert.equal(context.calls.length, 1);
	assert.equal((await remote.state()).connected, true);
});

test('event decoder handles split chunks and ignores heartbeat messages', async () => {
	const encoder = new TextEncoder();
	const body = new ReadableStream({ start(controller) { for (const value of [': heartbeat\n\n', 'data: {"value":', '1}\n\ndata: {"value":2}\n\n']) controller.enqueue(encoder.encode(value)); controller.close(); } });
	const values = [];
	await readEvents(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }), value => values.push(value));
	assert.deepEqual(values, [{ value: 1 }, { value: 2 }]);
});
