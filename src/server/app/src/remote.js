import { createLiveTransport } from './transport.js';
import { createP2pTransport } from './p2p-transport.js';
import { createRequestId } from './request-id.js';
import { delay } from '../../shared/async.js';
export { createRequestId } from './request-id.js';

export function createRemote({ baseUrl = '', password, p2p = null, fetchImpl = globalThis.fetch }) {
	let live;
	const subscribers = new Set();
	async function request(path, body, signal) {
		if (live) return live.request(path, body, signal);
		const endpoint = path === 'auto-build-status' ? 'auto-build' : path === 'block-ip' || path === 'blocked-ips' ? 'blocked-ips' : path === 'access-history' ? 'access/history' : path === 'save-settings' ? 'settings' : path === 'journal-history' ? 'journal/history' : path === 'market-catalog' ? 'market/catalog' : path === 'market-history' ? 'market/history' : ['market-start', 'market-status'].includes(path) ? 'market' : ['orders-collect', 'orders-status'].includes(path) ? 'orders' : path === 'orders-resume' ? 'orders/resume' : path === 'sell-configure' ? 'sell/configure' : path === 'sell-resume' ? 'sell/resume' : path === 'sell-toggle' ? 'sell/toggle' : path === 'sell-refresh' ? 'sell/refresh' : path === 'sell-containers' ? 'sell/containers' : path === 'sell-refresh-containers' ? 'sell/containers/refresh' : path === 'sell-analytics' ? 'sell/analytics' : path === 'sell-skip-cooldown' ? 'sell/skip-cooldown' : path === 'suggest' ? 'suggest' : ['sell-start', 'sell-status'].includes(path) ? 'sell' : path;
		return requestHttp(endpoint, body, signal);
	}
	async function requestHttp(endpoint, body, signal) {
		const response = await fetchImpl(`${baseUrl}/api/${endpoint}`, {
			method: body === undefined ? 'GET' : 'POST',
			headers: { 'X-Password': password, 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
			cache: 'no-store'
		});
		if (response.status === 404 && endpoint === 'touch-layouts') throw new Error('Restart the app server to enable server-side touch layouts.');
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
		return result;
	}
	function guard(state) {
		if (!state.connected) throw new Error('Player is disconnected');
		return { id: createRequestId(), session: state.session, controlEpoch: state.controlEpoch, revision: state.revision };
	}
	const remote = {
		isP2p: Boolean(p2p),
		async connect({ onState = () => {}, onIpGuard = () => {}, onAccess = () => {}, onSettings = () => {}, onJournal = () => {}, onSell = () => {}, onOrders = () => {}, onMarket = () => {}, onP2p = () => {}, onUpdate = () => {}, onStatus = () => {}, onLoginStep = () => {} } = {}) {
			live?.close();
			const callbacks = {
				onIpGuard, onAccess, onSettings, onJournal, onSell, onOrders, onMarket, onP2p, onUpdate, onLoginStep,
				onState(state) { onState(state); for (const listener of subscribers) listener(state); },
				onStatus(online, error) { onStatus(online, error); if (!online) for (const listener of subscribers) listener(null); }
			};
			live = p2p
				? createP2pTransport({ password, ...p2p, ...callbacks })
				: createLiveTransport({ baseUrl, password, ...callbacks });
			try { return await live.ready; }
			catch (error) { live.close(); live = undefined; throw error; }
		},
		close() { for (const listener of subscribers) listener(null); subscribers.clear(); live?.close(); },
		subscribe(listener) { subscribers.add(listener); return () => subscribers.delete(listener); },
		frames(options) { if (!live) throw new Error('Connect before subscribing to screenshots'); return live.frames(options); },
		state: async signal => live ? live.state() : request('state', undefined, signal),
		touchLayouts: () => live ? live.request('touch-layouts', undefined) : requestHttp('touch-layouts'),
		saveTouchLayout: (device, orientation, layout) => live ? live.request('save-touch-layout', { device, orientation, layout }) : requestHttp('touch-layouts', { device, orientation, layout }),
		saveTouchLayoutOptions: (device, orientation, options) => live ? live.request('save-touch-layout', { device, orientation, options }) : requestHttp('touch-layouts', { device, orientation, options }),
		disconnectGuest: id => live ? live.request('disconnect-guest', { id }) : fetchImpl(`${baseUrl}/api/guests?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).then(r => r.json()),
		disconnectAllGuests: () => live ? live.request('disconnect-all-guests', undefined) : fetchImpl(`${baseUrl}/api/guests?all=1`, { method: 'DELETE' }).then(r => r.json()),
		ipLookup: ip => live ? live.request('ip-lookup', { ip }) : fetchImpl(`${baseUrl}/api/ip-lookup?ip=${encodeURIComponent(ip)}`).then(r => r.json()),
		p2pStatus: signal => request('p2p-status', undefined, signal),
		rotateP2pRoom: signal => request('p2p-rotate', {}, signal),
		updateStatus: signal => request('update-status', undefined, signal),
		checkUpdates: signal => request('check-updates', {}, signal),
		networkConfig: signal => request('network-config', undefined, signal),
		saveNetworkConfig: (patch, signal) => request('save-network-config', patch, signal),
		setOwnerPassword: (password, signal) => request('set-owner-password', { password }, signal),
		enable: (state, signal) => request('enable', guard(state), signal),
		stop: () => request('stop', {}),
		suggestChat: (text, cursor, explicit = false) => request('suggest', { text, cursor, explicit }),
		connectServer: (address, signal) => request('connect', { address }, signal),
		disconnect: () => request('disconnect', {}),
		autoBuildStatus: signal => request('auto-build-status', undefined, signal),
		startSell: (config, signal) => request('sell-start', { ...config, id: createRequestId() }, signal),
		configureSell: config => request('sell-configure', config),
		refreshSellAuction: config => request('sell-refresh', config),
		updateSellContainers: config => request('sell-containers', config),
		refreshSellContainers: config => request('sell-refresh-containers', config),
		sellAnalytics: (params, signal) => request('sell-analytics', params ?? {}, signal),
		skipSellCooldown: jobId => request('sell-skip-cooldown', { jobId }),
		toggleSell: (jobId, directiveId, enabled) => request('sell-toggle', { jobId, directiveId, enabled }),
		resumeSell: (jobId, timing, signal) => request('sell-resume', { id: createRequestId(), jobId, timing }, signal),
		collectOrders: (selection, timing, signal) => request('orders-collect', { id: createRequestId(), selection, timing }, signal),
		resumeOrders: (jobId, timing, signal) => request('orders-resume', { id: createRequestId(), jobId, timing }, signal),
		startMarket: (form, timing, signal) => request('market-start', { id: createRequestId(), form, timing }, signal),
		marketStatus: signal => request('market-status', undefined, signal),
		marketCatalog: (filters, signal) => request('market-catalog', filters, signal),
		auctionHistory: (operation, signal) => request('auction-history', operation, signal),
		journalHistory: (params, signal) => request('journal-history', params, signal),
		accessHistory: (params, signal) => request('access-history', params, signal),
		blockedIps: signal => request('blocked-ips', undefined, signal),
		blockIp: (ip, options = {}, signal) => request('block-ip', { ip, ...options }, signal),
		unblockIp: (ip, signal) => request('unblock-ip', { ip }, signal),
		settings: signal => request('settings', undefined, signal),
		saveSettings: (patch, signal) => request('save-settings', patch, signal),
		marketHistory: (filters, signal) => request('market-history', filters, signal),
		orderStatus: signal => request('orders-status', undefined, signal),
		sellStatus: signal => request('sell-status', undefined, signal),
		capabilities: signal => request('capabilities', undefined, signal),
		action: (state, action, fields = {}, signal) => request('action', { ...fields, ...guard(state), action }, signal),
		input: (state, fields, signal) => request('action', { ...fields, ...guard(state), action: 'input' }, signal)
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
