import { createLiveTransport } from './transport.js';
import { createRequestId } from './request-id.js';
import { delay } from '../../shared/async.js';
export { createRequestId } from './request-id.js';

export function createRemote({ baseUrl = '', password, fetchImpl = globalThis.fetch }) {
	let live;
	const subscribers = new Set();
	async function request(path, body, signal) {
		if (live) return live.request(path, body, signal);
		const endpoint = path === 'market-catalog' ? 'market/catalog' : path === 'market-history' ? 'market/history' : ['market-start', 'market-status'].includes(path) ? 'market' : ['orders-collect', 'orders-status'].includes(path) ? 'orders' : path === 'orders-resume' ? 'orders/resume' : path === 'sell-resume' ? 'sell/resume' : path === 'sell-toggle' ? 'sell/toggle' : ['sell-start', 'sell-status'].includes(path) ? 'sell' : path;
		const response = await fetchImpl(`${baseUrl}/api/${endpoint}`, {
			method: body === undefined ? 'GET' : 'POST',
			headers: { 'X-Password': password, 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
			cache: 'no-store'
		});
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
		return result;
	}
	function guard(state) {
		if (!state.connected) throw new Error('Player is disconnected');
		return { id: createRequestId(), session: state.session, controlEpoch: state.controlEpoch, revision: state.revision };
	}
	const remote = {
		async connect({ onState = () => {}, onJournal = () => {}, onSell = () => {}, onOrders = () => {}, onMarket = () => {}, onStatus = () => {} } = {}) {
			live?.close();
			live = createLiveTransport({ baseUrl, password, onJournal, onSell, onOrders, onMarket, onState(state) { onState(state); for (const listener of subscribers) listener(state); }, onStatus(online, error) { onStatus(online, error); if (!online) for (const listener of subscribers) listener(null); } });
			try { return await live.ready; }
			catch (error) { live.close(); live = undefined; throw error; }
		},
		close() { for (const listener of subscribers) listener(null); subscribers.clear(); live?.close(); },
		subscribe(listener) { subscribers.add(listener); return () => subscribers.delete(listener); },
		frames(options) { if (!live) throw new Error('Connect before subscribing to screenshots'); return live.frames(options); },
		state: async signal => live ? live.state() : request('state', undefined, signal),
		enable: (state, signal) => request('enable', guard(state), signal),
		stop: () => request('stop', {}),
		startSell: (config, signal) => request('sell-start', { ...config, id: createRequestId() }, signal),
		toggleSell: (jobId, directiveId, enabled) => request('sell-toggle', { jobId, directiveId, enabled }),
		resumeSell: (jobId, timing, signal) => request('sell-resume', { id: createRequestId(), jobId, timing }, signal),
		collectOrders: (selection, timing, signal) => request('orders-collect', { id: createRequestId(), selection, timing }, signal),
		resumeOrders: (jobId, timing, signal) => request('orders-resume', { id: createRequestId(), jobId, timing }, signal),
		startMarket: (form, timing, signal) => request('market-start', { id: createRequestId(), form, timing }, signal),
		marketStatus: signal => request('market-status', undefined, signal),
		marketCatalog: (filters, signal) => request('market-catalog', filters, signal),
		auctionHistory: (operation, signal) => request('auction-history', operation, signal),
		marketHistory: (filters, signal) => request('market-history', filters, signal),
		orderStatus: signal => request('orders-status', undefined, signal),
		sellStatus: signal => request('sell-status', undefined, signal),
		capabilities: signal => request('capabilities', undefined, signal),
		action: (state, action, fields = {}, signal) => request('action', { ...fields, ...guard(state), action }, signal),
		input: (state, fields, signal) => request('action', { ...fields, ...guard(state), action: 'input' }, signal),
		async run(steps, { signal, onProgress = () => {} } = {}) {
			validateSteps(steps);
			const initial = await remote.state(signal);
			if (!initial.connected || !initial.enabled) throw new Error('Enable remote controls before running a script');
			const session = initial.session;
			const epoch = initial.controlEpoch;
			for (let index = 0; index < steps.length; index++) {
				signal?.throwIfAborted();
				const step = steps[index];
				onProgress(index, steps.length);
				if (step.action === 'wait') { await delay(step.ms, signal); continue; }
				let state;
				const deadline = Date.now() + (step.action === 'wait-screen' ? step.timeoutMs : 0);
				do {
					state = await remote.state(signal);
					if (!state.connected || state.session !== session || !state.enabled || state.controlEpoch !== epoch) throw new Error('Script stopped: connection or controls changed');
					if (step.action !== 'wait-screen' || state.screen.title === step.title) break;
					if (Date.now() >= deadline) throw new Error(`Timed out waiting for screen: ${step.title}`);
					await delay(250, signal);
				} while (true);
				if (step.action === 'wait-screen') continue;
				if (step.screen !== undefined && step.screen !== state.screen.title) throw new Error(`Expected screen: ${step.screen}`);
				const fields = { ...step };
				delete fields.action;
				delete fields.screen;
				delete fields.expect;
				if (step.action === 'click-slot') {
					const slot = state.screen.slots.find(entry => entry.slot === step.slot);
					if (!slot || slot.itemId !== step.expect.itemId || slot.name !== step.expect.name || slot.count !== step.expect.count || JSON.stringify(slot.tooltip) !== JSON.stringify(step.expect.tooltip)) throw new Error(`Slot ${step.slot} does not match the expected item and tooltip`);
					fields.fingerprint = slot.fingerprint;
				}
				await remote.action(state, step.action, fields, signal);
				// The next step observes a later client tick rather than reusing a locally predicted snapshot.
				await delay(800, signal);
			}
			onProgress(steps.length, steps.length);
		}
	};
	return remote;
}

export function createInputController({ remote, getState, hasKeyboardCapture = () => false, onError = () => {} }) {
	const controller = createRequestId();
	const held = new Set();
	const heldKeys = new Set();
	const keyboard = [];
	const aliases = { forward: 'key.forward', back: 'key.back', left: 'key.left', right: 'key.right', jump: 'key.jump', sneak: 'key.sneak', sprint: 'key.sprint', attack: 'key.attack', use: 'key.use' };
	let sequence = 0;
	let yaw = 0;
	let pitch = 0;
	let timer;
	let lookTimer;
	let inFlight = 0;
	let dirty = false;
	let closed = false;
	let session;
	let epoch;
	function scheduleLook() {
		if (!lookTimer) lookTimer = setTimeout(() => {
			lookTimer = undefined;
			if (yaw || pitch) void send(true);
		}, 32);
	}
	async function send(allowOverlap = false) {
		if (inFlight && (!allowOverlap || dirty || keyboard.length || inFlight >= 16)) return;
		if (!dirty && !yaw && !pitch && !held.size && !heldKeys.size && !keyboard.length) return;
		clearTimeout(timer); clearTimeout(lookTimer); lookTimer = undefined;
		const state = getState();
		if (!state.connected || !state.enabled || state.session !== session || state.controlEpoch !== epoch) {
			held.clear(); heldKeys.clear(); keyboard.length = 0; yaw = 0; pitch = 0; dirty = false; clearTimeout(timer); return;
		}
		inFlight++;
		dirty = false;
		const fields = { controller, sequence: sequence++, controls: [...held], leaseMs: 350, yawDelta: Math.max(-180, Math.min(180, yaw)), pitchDelta: Math.max(-90, Math.min(90, pitch)) };
		if (hasKeyboardCapture() || keyboard.length || heldKeys.size) fields.keyboard = keyboard.splice(0, 32);
		yaw = 0; pitch = 0;
		try { await remote.input(state, fields); }
		catch (error) { held.clear(); heldKeys.clear(); keyboard.length = 0; yaw = 0; pitch = 0; dirty = false; if (!closed) onError(error); }
		finally {
			inFlight--;
			if (dirty || keyboard.length) {
				if (!inFlight) timer = setTimeout(send, 0);
			} else if (yaw || pitch) scheduleLook();
			else if (!inFlight && (held.size || heldKeys.size) && !closed) timer = setTimeout(send, 150);
		}
	}
	function bindSession() {
		const state = getState();
		if (!held.size && !heldKeys.size && !keyboard.length && !inFlight) { session = state.session; epoch = state.controlEpoch; }
	}
	function releaseControls() {
		clearTimeout(timer); clearTimeout(lookTimer); lookTimer = undefined;
		held.clear(); yaw = 0; pitch = 0; dirty = true;
		void send();
	}
	function release() {
		for (const scan of heldKeys) keyboard.push({ scan, action: 0, modifiers: 0, text: '' });
		heldKeys.clear();
		releaseControls();
	}
	return {
		key(event) {
			if (closed) return;
			bindSession();
			if (event.scan) {
				const down = heldKeys.has(event.scan);
				if (event.action === 1 ? down : !down) return;
				if (event.action === 1) heldKeys.add(event.scan);
				else if (event.action === 0) heldKeys.delete(event.scan);
			}
			keyboard.push(event);
			dirty = true;
			void send();
		},
		set(name, down) {
			if (closed) return;
			const binding = Object.hasOwn(aliases, name) ? aliases[name] : name;
			if (typeof down !== 'boolean' || typeof binding !== 'string' || !binding || !Object.values(aliases).includes(binding) && !getState().capabilities?.bindings.some(key => key.id === binding)) throw new Error('Invalid input control');
			bindSession();
			if (down) held.add(binding); else held.delete(binding);
			dirty = true; clearTimeout(timer); void send();
		},
		look(yawDelta, pitchDelta) {
			if (closed) return;
			if (!Number.isFinite(yawDelta) || !Number.isFinite(pitchDelta)) throw new Error('Look deltas must be finite numbers');
			bindSession(); yaw += yawDelta; pitch += pitchDelta;
			scheduleLook();
		},
		release, releaseControls,
		close() { closed = true; release(); }
	};
}

export function validateSteps(steps) {
	if (!Array.isArray(steps) || steps.length < 1 || steps.length > 100) throw new Error('A script must contain 1-100 steps');
	for (const step of steps) {
		if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error('Each step must be an object');
		const keys = {
			wait: ['action', 'ms'], 'wait-screen': ['action', 'title', 'timeoutMs'],
			chat: ['action', 'text', 'screen'], command: ['action', 'text', 'screen'],
			'open-inventory': ['action', 'screen'], 'close-screen': ['action', 'screen'],
			'pause-game': ['action', 'screen'], 'resume-game': ['action', 'screen'],
			'select-hotbar': ['action', 'slot', 'screen'],
			'click-slot': ['action', 'screen', 'slot', 'mode', 'hotbarSlot', 'expect'],
			'press-button': ['action', 'screen', 'button', 'label']
		}[step.action];
		if (!keys) throw new Error('Unknown script action');
		if (Object.keys(step).some(key => !keys.includes(key))) throw new Error('Unknown property in script step');
		if (step.screen !== undefined && typeof step.screen !== 'string') throw new Error('screen must be a string');
		if (step.action === 'wait') {
			if (!Number.isInteger(step.ms) || step.ms < 0 || step.ms > 60_000) throw new Error('Wait must be an integer from 0 to 60000 ms');
		} else if (step.action === 'wait-screen') {
			if (typeof step.title !== 'string' || !Number.isInteger(step.timeoutMs) || step.timeoutMs < 250 || step.timeoutMs > 60_000) throw new Error('wait-screen needs title and timeoutMs (250-60000)');
		} else if (!['chat', 'command', 'open-inventory', 'close-screen', 'pause-game', 'resume-game', 'select-hotbar', 'click-slot', 'press-button'].includes(step.action)) {
			throw new Error('Unknown script action');
		}
		if (step.action === 'click-slot') {
			if (typeof step.screen !== 'string' || !Number.isInteger(step.slot) || step.slot < 0 || !['left', 'right', 'quick-move', 'swap', 'drop-one', 'drop-stack'].includes(step.mode)) throw new Error('click-slot needs screen, slot and mode');
			const expected = step.expect;
			if (!expected || typeof expected.itemId !== 'string' || typeof expected.name !== 'string' || !Number.isInteger(expected.count) || expected.count < 0 || !Array.isArray(expected.tooltip) || !expected.tooltip.every(line => typeof line === 'string')) throw new Error('click-slot needs expect: itemId, name, count and complete tooltip');
			if (step.mode === 'swap' && (!Number.isInteger(step.hotbarSlot) || step.hotbarSlot < 0 || step.hotbarSlot > 8)) throw new Error('swap needs hotbarSlot from 0 to 8');
		}
		if (['chat', 'command'].includes(step.action)) {
			const maxLength = step.action === 'command' ? 255 : 256;
			if (typeof step.text !== 'string' || !step.text.trim() || step.text.length > maxLength || /[\x00-\x1f\x7f\u00a7]/.test(step.text) || step.text.trimStart().startsWith('/')) throw new Error('Text must be 1-' + maxLength + ' characters without control codes or a leading slash');
		}
		if (step.action === 'select-hotbar' && (!Number.isInteger(step.slot) || step.slot < 0 || step.slot > 8)) throw new Error('Hotbar slot must be an integer from 0 to 8');
		if (step.action === 'press-button') {
			if (typeof step.screen !== 'string' || !Number.isInteger(step.button) || step.button < 0 || typeof step.label !== 'string') throw new Error('press-button needs screen, button and label');
		}
	}
}
