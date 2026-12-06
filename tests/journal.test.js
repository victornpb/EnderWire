import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJournal, recordJournal } from '../src/server/api/journal.js';
import { createGateway } from '../src/server/api/server.js';
import { createRemote } from '../src/server/app/src/remote.js';
import { fixture } from './fixture.js';

function temporary(t) {
	const directory = mkdtempSync(join(tmpdir(), 'mcremote-journal-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	return directory;
}

test('separate append-only files retain all observed chat beyond the live window and deduplicate after restart', t => {
	const directory = temporary(t);
	const journal = createJournal(directory);
	const state = fixture(); state.chat = [];
	for (let id = 1; id <= 260; id++) {
		state.chat.push({ id, time: 1700000000000 + id, kind: 'chat', text: 'Message ' + id });
		state.chat = state.chat.slice(-200);
		journal.chat(state); journal.chat(state);
	}
	journal.event('Auto sell started.');
	const chatFile = join(directory, 'chat.jsonl');
	const eventFile = join(directory, 'event.jsonl');
	assert.equal(readFileSync(chatFile, 'utf8').trim().split('\n').length, 260);
	assert.equal(JSON.parse(readFileSync(eventFile, 'utf8').trim()).stream, 'event');
	appendFileSync(chatFile, '{"incomplete":');
	const restarted = createJournal(directory);
	restarted.chat(state);
	assert.equal(readFileSync(chatFile, 'utf8').trim().split('\n').length, 260);
	state.chat = [{ id: 261, time: 1700000000261, kind: 'system', text: 'Saved after restart' }];
	restarted.chat(state);
	const rows = readFileSync(chatFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
	assert.equal(rows.length, 261);
	assert.equal(rows.at(-1).text, 'Saved after restart');
	assert.equal(restarted.snapshot().entries.length, 200);
	assert.equal(restarted.snapshot().entries.at(-1).id, 262);
});

test('event recording ignores countdown-only refreshes and records state transitions once', () => {
	const journal = createJournal(); let push;
	const listeners = [];
	const service = { subscribe(listener) { listeners.push(listener); listener({ id: null, phase: 'idle' }); return () => {}; } };
	const recorder = recordJournal({ journal, channel: () => ({ subscribe(listener) { push = listener; return { close() {} }; } }), sell: service, orders: service, market: service });
	const state = fixture();
	push(state); push(state);
	listeners[0]({ id: 'job', phase: 'full', listed: 2, collected: 0, error: '', countdown: null });
	listeners[0]({ id: 'job', phase: 'full', listed: 2, collected: 0, error: '', countdown: { remainingMs: 500 } });
	const events = journal.snapshot().entries.filter(entry => entry.stream === 'event');
	assert.equal(events.filter(entry => entry.text.includes('Auto sell: full')).length, 1);
	assert.equal(events.filter(entry => entry.text.startsWith('Minecraft player connected')).length, 1);
	push(null); push(null);
	assert.equal(journal.snapshot().entries.filter(entry => entry.text === 'Minecraft bridge disconnected.').length, 1);
	recorder.close();
});

test('gateway records without browsers, authenticates history and pushes it on reconnect', async t => {
	const directory = temporary(t);
	const journal = createJournal(directory);
	const state = fixture(); state.chat = [];
	let push;
	const server = createGateway({ password: 'foobar', journal,
		async bridge() { return { status: 200, body: { ok: true } }; },
		async stream(path, onData, signal) { push = onData; onData(state); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); }
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise(resolve => { server.closeSockets(); server.closeAllConnections(); server.close(resolve); }));
	state.chat.push({ id: 1, time: Date.now(), kind: 'chat', text: 'Recorded with no browser' }); push(state);
	const baseUrl = `http://127.0.0.1:${server.address().port}`;
	assert.equal((await fetch(baseUrl + '/api/journal')).status, 401);
	const history = await (await fetch(baseUrl + '/api/journal', { headers: { 'X-Password': 'foobar' } })).json();
	assert.ok(history.entries.some(entry => entry.text === 'Recorded with no browser'));
	await server.dispatch('stop', {});
	let latest;
	const remote = createRemote({ baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	await remote.connect({ onJournal(value) { latest = value; } });
	assert.ok(latest.entries.some(entry => entry.text === 'Recorded with no browser'));
	remote.close();
	state.chat.push({ id: 2, time: Date.now(), kind: 'system', text: 'Still recording' }); push(state);
	assert.equal(readFileSync(join(directory, 'chat.jsonl'), 'utf8').trim().split('\n').length, 2);
	assert.ok(readFileSync(join(directory, 'event.jsonl'), 'utf8').includes('stop requested.'));
});


test('a chat-file failure stays visible while the independent event stream works and clears on recovery', t => {
	const directory = temporary(t);
	const journal = createJournal(directory);
	const path = join(directory, 'chat.jsonl');
	mkdirSync(path);
	const state = fixture();
	assert.throws(() => journal.chat(state));
	assert.match(journal.snapshot().error, /Could not save chat log/);
	journal.event('Event file is still working.');
	assert.match(journal.snapshot().error, /Could not save chat log/);
	rmSync(path, { recursive: true });
	journal.chat(state);
	assert.equal(journal.snapshot().error, '');
	assert.equal(readFileSync(path, 'utf8').trim().split('\n').length, state.chat.length);
});


test('chat colour runs survive file logging and restart without changing plain text', t => {
	const directory = temporary(t);
	const state = fixture();
	state.chat = [{ id: 42, time: Date.now(), kind: 'chat', text: '[Trade] Merchant: hello', textRich: [{ text: '[Trade] ', color: '#55ff55', bold: true }, { text: 'Merchant: ', color: '#ffaa00' }, { text: 'hello', color: '#ffffff', italic: true }] }];
	const journal = createJournal(directory); journal.chat(state);
	const saved = JSON.parse(readFileSync(join(directory, 'chat.jsonl'), 'utf8').trim());
	assert.equal(saved.text, state.chat[0].text);
	assert.deepEqual(saved.textRich, state.chat[0].textRich);
	const restored = createJournal(directory);
	assert.deepEqual(restored.snapshot().entries[0].textRich, state.chat[0].textRich);
	restored.chat(state);
	assert.equal(restored.snapshot().entries.length, 1);
});

test('journal history paginates backward across large chunked files and through the gateway RPC', async t => {
	const directory = temporary(t);
	const journal = createJournal(directory);
	const state = fixture(); state.chat = [];
	const pad = 'x'.repeat(240);
	for (let id = 1; id <= 520; id++) {
		state.chat = [{ id, time: 1700000000000 + id * 1000, kind: 'chat', text: `History #${id} ${pad}` }];
		journal.chat(state);
		if (id % 50 === 0) journal.event(`Checkpoint ${id}`);
	}

	const snap = journal.snapshot();
	assert.equal(snap.entries.length, 200);
	assert.equal(snap.hasMore, true);

	// Walk backward page by page all the way to id 1.
	let cursor = snap.entries[0].id;
	const collected = [...snap.entries];
	let pages = 0;
	while (true) {
		const page = journal.history({ beforeId: cursor, limit: 100, streams: ['chat', 'event'] });
		pages++;
		assert.ok(page.entries.length > 0);
		assert.ok(page.entries.every(entry => entry.id < cursor));
		for (let i = 1; i < page.entries.length; i++) assert.ok(page.entries[i].id > page.entries[i - 1].id);
		collected.unshift(...page.entries);
		cursor = page.entries[0].id;
		if (!page.hasMore) break;
	}
	assert.ok(pages >= 3);
	assert.equal(collected[0].id, 1);
	assert.equal(collected.length, 520 + 10);

	// Stream filtering returns only requested stream.
	const onlyEvents = journal.history({ beforeId: snap.entries[0].id, limit: 50, streams: ['event'] });
	assert.ok(onlyEvents.entries.length > 0);
	assert.ok(onlyEvents.entries.every(entry => entry.stream === 'event'));

	// End-to-end WebSocket RPC via createRemote.journalHistory.
	const server = createGateway({ password: 'foobar', journal,
		async bridge() { return { status: 200, body: { ok: true } }; },
		async stream(path, onData, signal) { onData(state); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); }
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise(resolve => { server.closeSockets(); server.closeAllConnections(); server.close(resolve); }));
	const baseUrl = `http://127.0.0.1:${server.address().port}`;
	const remote = createRemote({ baseUrl, password: 'foobar' });
	t.after(() => remote.close());
	await remote.connect({});
	const rpcPage = await remote.journalHistory({ beforeId: snap.entries[0].id, limit: 50, streams: ['chat'] });
	assert.equal(rpcPage.entries.length, 50);
	assert.equal(rpcPage.hasMore, true);
	assert.ok(rpcPage.entries.every(entry => entry.stream === 'chat' && entry.id < snap.entries[0].id));
});
