import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createGateway } from '../src/server/api/server.js';

test('guests cannot write, obtain coordinates, or survive owner disconnection', async t => {
	const state = { session: 'game', sequence: 1, player: { x: 10, y: 20, z: 30, name: 'Player' }, target: { x: 11, y: 20, z: 30 } };
	let calls = 0;
	const server = createGateway({ password: 'owner', guestEnabled: true, guestPassword: 'guest',
		bridge: async () => { calls++; return { status: 200, body: state }; },
		stream: async (path, send, signal) => { if (path === '/events') send(state); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); }
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeSockets(); server.closeAllConnections(); server.close(); });
	const base = `http://127.0.0.1:${server.address().port}`;
	const login = await fetch(base + '/api/session', { method: 'POST', headers: { 'X-Role': 'guest', 'X-Password': 'guest' } });
	assert.equal(login.status, 200);
	const cookie = login.headers.get('set-cookie').split(';')[0];
	const headers = { Cookie: cookie };
	const view = await (await fetch(base + '/api/state', { headers })).json();
	assert.deepEqual(view.player, { name: 'Player' });
	assert.deepEqual(view.target, {});
	const before = calls;
	assert.equal((await fetch(base + '/api/stop', { method: 'POST', headers })).status, 403);
	assert.equal((await fetch(base + '/api/disconnect', { method: 'POST', headers })).status, 403);
	assert.equal((await fetch(base + '/api/sell/configure', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ timing: {} }) })).status, 403);
	assert.equal((await fetch(base + '/api/session', { method: 'POST', headers })).status, 403);
	assert.equal(calls, before);
	const socket = new WebSocket(base.replace('http:', 'ws:') + '/api/control', { headers });
	await once(socket, 'open');
	const messages = [];
	socket.on('message', data => messages.push(JSON.parse(data)));
	socket.send(JSON.stringify({ type: 'auth' }));
	while (!messages.some(message => message.type === 'state')) await new Promise(resolve => setTimeout(resolve, 5));
	assert.deepEqual(messages.find(message => message.type === 'state').state.player, { name: 'Player' });
	socket.send(JSON.stringify({ type: 'request', id: '1', method: 'stop', body: {} }));
	while (!messages.some(message => message.id === '1')) await new Promise(resolve => setTimeout(resolve, 5));
	assert.equal(messages.find(message => message.id === '1').status, 403);
	const preview = new WebSocket(base.replace('http:', 'ws:') + '/api/screenshots', { headers });
	await once(preview, 'open');
	const ready = once(preview, 'message');
	preview.send(JSON.stringify({ type: 'auth', fps: 10, width: 960, quality: 65 }));
	assert.equal(JSON.parse((await ready)[0]).type, 'ready');
	const previewClosed = once(preview, 'close');
	const list = await (await fetch(base + '/api/guests', { headers: { 'X-Password': 'owner' } })).json();
	assert.equal(list.guests.length, 1);
	const closed = once(socket, 'close');
	await fetch(base + '/api/guests?id=' + list.guests[0].id, { method: 'DELETE', headers: { 'X-Password': 'owner' } });
	await closed;
	await previewClosed;
	assert.equal((await (await fetch(base + '/api/session', { headers })).json()).authenticated, false);
});
