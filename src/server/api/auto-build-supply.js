import { randomUUID } from 'node:crypto';
import { delay } from '../shared/async.js';
import { supportsBridge } from '../shared/bridge.js';
import { isDonutSmp } from '../shared/donutsmp.js';
import { stockBuildMaterials } from './auto-build-chests.js';
import { collectOrders } from './order-collect.js';
import { buyBuildMaterial } from './auto-build-auction.js';
import { defaultSellTiming, sellDelayMs } from '../shared/sell-timing.js';

const empty = () => ({ active: false, phase: 'idle', request: 0, itemId: '', count: 0, error: '', details: '', steps: [] });

function largestStack(state, itemId) {
	return Math.max(0, ...state.inventory.filter(item => item.index >= 0 && item.index < 36 && item.itemId === itemId).map(item => item.count));
}

function sameSession(state, initial) {
	return state?.connected && state.enabled && state.session === initial.session && state.controlEpoch === initial.controlEpoch;
}

export function createAutoBuildSupply({ bridge, channel, settings }) {
	let status = empty();
	let job;
	function snapshot() { return structuredClone(status); }
	function publish(patch) { status = { ...status, ...patch }; }
	function progress(update) {
		const { phase, details, container, activeContainerKey, activeContainerPath } = update;
		publish({ phase, details: details || '', container: container || null,
			activeContainerKey: activeContainerKey || null, activeContainerPath: activeContainerPath || [],
			steps: details ? [...status.steps.slice(-59), { text: details, at: Date.now() }] : status.steps });
	}
	async function send(state, action, fields) {
		return bridge('/action', 'POST', { ...fields, action, id: randomUUID(),
			session: state.session, controlEpoch: state.controlEpoch, revision: state.revision });
	}
	async function stopNative(initial) {
		const response = await bridge('/state', 'GET');
		if (response.status >= 400) return response;
		const state = response.body;
		if ((initial && !sameSession(state, initial)) || !state.autoBuild?.active)
			return { status: 200, body: { ok: true } };
		return send(state, 'auto-build', { operation: 'stop' });
	}
	function cancel() {
		if (!job) return Promise.resolve({ status: 200, body: { ok: true } });
		const running = job;
		if (!running.stop) {
			running.controller.abort();
			publish({ phase: 'stopping' });
			running.stop = running.start.catch(() => {}).then(() => running.initial
				? stopNative(running.initial) : { status: 200, body: { ok: true } })
				.catch(error => ({ status: 502, body: { error: error.message } }))
				.then(result => {
					if (job === running) {
						job = undefined;
						publish({ active: false, phase: result.status < 400 ? 'stopped' : 'error',
							error: result.status < 400 ? '' : result.body.error });
					}
					return result;
				});
		}
		return running.stop;
	}
	async function action(body) {
		if (body?.operation === 'stop') return job ? cancel() : stopNative();
		if (body?.operation !== 'start') return { status: 400, body: { error: 'Unsupported Auto Build operation.' } };
		const preferences = settings.snapshot();
		if (!preferences.autoBuildEnabled) return { status: 409, body: { error: 'Enable Auto Build in Settings before starting.' } };
		if (job) return { status: 409, body: { error: 'Auto Build is already running.' } };
		const running = { controller: new AbortController() };
		job = running;
		status = { ...empty(), active: true, phase: 'starting' };
		const options = {
			skipWater: preferences.autoBuildSkipWater, skipLava: preferences.autoBuildSkipLava,
			allowGive: preferences.autoBuildAllowGive, collectChests: preferences.autoBuildCollectChests,
			collectOrders: preferences.autoBuildCollectOrders, buyAuction: preferences.autoBuildBuyAuction,
			stashInventory: preferences.autoBuildStashInventory, fillContainers: preferences.autoBuildFillContainers
		};
		running.start = (async () => {
			const response = await bridge('/state', 'GET');
			if (response.status >= 400) return response;
			const state = response.body;
			if (!state.connected || !state.enabled) return { status: 409, body: { error: 'Join a world and enable controls first.' } };
			if (!supportsBridge(state, ['auto-build'])) return { status: 409, body: { error: 'Update the EnderWire mod to use Auto Build.' } };
			running.controller.signal.throwIfAborted();
			const result = await send(state, 'auto-build', { operation: 'start', settings: options });
			if (result.status < 400) running.initial = result.body.state || state;
			return result;
		})();
		let result;
		try { result = await running.start; }
		catch (error) { result = { status: 409, body: { error: error.message } }; }
		if (running.controller.signal.aborted) return { status: 409, body: { error: 'Auto Build was stopped.' } };
		if (result.status >= 400) {
			job = undefined;
			publish({ active: false, phase: 'error', error: result.body.error });
			return result;
		}
		publish({ phase: 'building' });
		void run(running, options, preferences.autoBuildMaxAuctionPrice)
			.then(() => { if (!running.controller.signal.aborted) publish({ active: false, phase: 'complete' }); })
			.catch(error => {
				if (!running.controller.signal.aborted) publish({ active: false, phase: 'error', error: error.message || 'Auto Build supply failed.' });
			})
			.finally(() => { if (job === running && !running.stop) job = undefined; });
		return result;
	}

	async function run({ initial, controller }, options, maxPrice) {
		const signal = controller.signal;
		let current = initial;
		let request = 0;
		function observe(state) {
			if (state && state.session === current?.session && state.sequence < current.sequence) return;
			current = state;
		}
		const upstream = channel('/events').subscribe(observe);
		async function read() {
			signal.throwIfAborted();
			if (!sameSession(current, initial)) throw new Error('Auto Build stopped because the game session or controls changed.');
			return current;
		}
		const remote = {
			state: read,
			async action(state, name, fields, abortSignal = signal) {
				abortSignal.throwIfAborted();
				if (!sameSession(state, initial)) throw new Error('The Minecraft session changed.');
				const result = await send(state, name, fields);
				if (result.status >= 400) throw new Error(result.body?.error || 'The Minecraft action failed.');
				if (result.body?.state && sameSession(current, initial)) observe(result.body.state);
				return result.body;
			},
			async findPath(params) {
				await read();
				const result = await bridge('/path', 'POST', params);
				return result.status >= 400 ? { reachable: false, reason: result.body?.error } : result.body;
			}
		};
		const pace = kind => delay(sellDelayMs(defaultSellTiming, kind), signal);
		async function dispatch(name, fields = {}, kind = 'action') {
			await pace(kind);
			const state = await read();
			return remote.action(state, name, typeof fields === 'function' ? fields(state) : fields);
		}
		async function waitFor(predicate, timeout = defaultSellTiming.responseTimeoutMs, message = 'Waiting for Minecraft timed out.') {
			const deadline = Date.now() + timeout;
			while (true) {
				const state = await read();
				const result = predicate(state);
				if (result) return { state, result };
				if (Date.now() >= deadline) throw new Error(message);
				await delay(Math.min(100, Math.max(0, deadline - Date.now())), signal);
			}
		}
		try {
			while (true) {
				const state = await read();
				const build = state.autoBuild;
				if (!build?.active) return;
				if (build.phase !== 'materials' || build.materialsRequest === request) {
					await delay(175, signal);
					continue;
				}
				request = build.materialsRequest;
				const itemId = build.missingItem;
				const count = build.missingCount;
				publish({ request, itemId, count, error: '' });
				try {
					if (!Number.isSafeInteger(request) || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(itemId || '')
						|| !Number.isInteger(count) || count < 1 || count > 99) throw new Error('Invalid material request.');
					progress({ phase: 'materials' });
					const donut = isDonutSmp(state);
					const give = state.multiplayer === false || options.allowGive;
					let have = largestStack(state, itemId);
					if (have < count && (options.collectChests || options.stashInventory && (give || donut && (options.collectOrders || options.buyAuction)))) {
						const storage = await stockBuildMaterials({ remote, read, dispatch, waitFor, build, stash: options.stashInventory,
							collect: options.collectChests, onProgress: progress, signal });
						have = largestStack(await read(), itemId);
						if (have < count && give && storage.stashed) {
							await dispatch('auto-build', { operation: 'materials-retry', materialsRequest: request });
							progress({ phase: 'building' });
							continue;
						}
					}
					if (have < count && donut && options.collectOrders) {
						await collectOrders({ target: { itemId, count: 1 }, slotLimit: Math.min(4, count - have), read, dispatch, waitFor, signal,
							onProgress: progress, paceAction: () => pace('action'), paceContainer: () => pace('container') });
						have = largestStack(await read(), itemId);
					}
					if (have < count && donut && options.buyAuction) {
						progress({ phase: 'auction' });
						await buyBuildMaterial({ read, dispatch, itemId, count, maxPrice, signal });
						have = largestStack(await read(), itemId);
					}
					if (have < count) {
						const unsupported = !donut && (options.collectOrders || options.buyAuction) ? ' Orders and auctions require a DonutSMP connection.' : '';
						throw new Error('Need ' + count + ' ' + itemId + ' in one inventory stack.' + unsupported);
					}
					await dispatch('auto-build', { operation: 'materials-ready', materialsRequest: request });
					progress({ phase: 'building', details: 'Supplied ' + itemId + '.' });
				} catch (error) {
					if (!signal.aborted) {
						const reason = (error.message || 'Could not obtain the requested materials.').slice(0, 400);
						try { await dispatch('auto-build', { operation: 'materials-failed', materialsRequest: request, reason }); } catch { }
					}
					throw error;
				}
			}
		} finally { upstream.close(); }
	}

	return { action, snapshot, active: () => Boolean(job), cancel };
}
