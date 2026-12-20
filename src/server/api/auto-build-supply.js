import { randomUUID } from 'node:crypto';
import { delay } from '../shared/async.js';
import { supportsBridge } from '../shared/bridge.js';
import { isDonutSmp } from '../shared/donutsmp.js';
import { inspectContainers } from './container-refill.js';
import { CONTAINER_MAX_RADIUS } from '../shared/containers.js';
import { stockBuildMaterials } from './auto-build-chests.js';
import { collectOrders } from './order-collect.js';
import { buyBuildMaterial } from './auto-build-auction.js';
import { defaultSellTiming, sellDelayMs } from '../shared/sell-timing.js';

const empty = () => ({ active: false, phase: 'idle', request: 0, itemId: '', count: 0, error: '', details: '', steps: [], containers: [], inspecting: false, paused: false });

function largestStack(state, itemId) {
	return Math.max(0, ...state.inventory.filter(item => item.index >= 0 && item.index < 36 && item.itemId === itemId).map(item => item.count));
}

function sameSession(state, initial) {
	return state?.connected && state.enabled && state.session === initial.session && state.controlEpoch === initial.controlEpoch;
}

function buildOptions(preferences) {
	return {
		skipWater: preferences.autoBuildSkipWater, skipLava: preferences.autoBuildSkipLava,
		allowGive: preferences.autoBuildAllowGive, collectChests: preferences.autoBuildCollectChests,
		collectOrders: preferences.autoBuildCollectOrders, buyAuction: preferences.autoBuildBuyAuction,
		stashInventory: preferences.autoBuildStashInventory, fillContainers: preferences.autoBuildFillContainers
	};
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
						publish({ active: false, inspecting: false, paused: false, phase: result.status < 400 ? 'stopped' : 'error',
							error: result.status < 400 ? '' : result.body.error });
					}
					return result;
				});
		}
		return running.stop;
	}
	async function setPaused(operation) {
		const running = job;
		if (running && (!running.initial || running.inspection || running.control || running.stop))
			return { status: 409, body: { error: 'Auto Build is busy.' } };
		if (running) running.control = true;
		const paused = operation === 'pause';
		const wasPaused = running?.paused;
		if (running && paused && !wasPaused) running.paused = Date.now();
		try {
			const response = await bridge('/state', 'GET');
			if (response.status >= 400) return response;
			const state = response.body;
			if (!state.autoBuild?.active || (running && !sameSession(state, running.initial)))
				return { status: 409, body: { error: 'No Auto Build run is active in this world.' } };
			const result = await send(state, 'auto-build', { operation,
				...(paused ? {} : { settings: buildOptions(settings.snapshot()) }) });
			if (running && result.status < 400 && !running.stop) {
				if (!paused && wasPaused) {
					running.pausedTime += Date.now() - wasPaused;
					running.paused = 0;
				}
				publish({ paused, ...(paused ? {} : { error: '' }) });
			}
			return result;
		} finally {
			if (running) {
				running.control = false;
				if (paused && !status.paused) running.paused = wasPaused;
			}
		}
	}
	async function action(body) {
		const operation = body?.operation;
		if (operation === 'stop') return job ? cancel() : stopNative();
		if (operation === 'pause' || operation === 'resume') return setPaused(operation);
		const inspection = operation === 'inspect-containers';
		if (operation !== 'start' && !inspection) return { status: 400, body: { error: 'Unsupported Auto Build operation.' } };
		const preferences = settings.snapshot();
		if (!preferences.autoBuildEnabled) return { status: 409, body: { error: 'Enable Auto Build in Settings first.' } };
		if (job) return { status: 409, body: { error: 'Auto Build is already running.' } };
		if (inspection && !preferences.autoBuildContainers.some(container => container.enabled))
			return { status: 409, body: { error: 'Select at least one storage container to check.' } };
		const inspectKeys = Array.isArray(body.keys) ? body.keys.filter(key => preferences.autoBuildContainers.some(entry => entry.key === key && entry.enabled)) : null;
		if (inspection && inspectKeys?.length === 0) return { status: 409, body: { error: 'Select that container before checking it.' } };
		const running = { controller: new AbortController(), inspection, paused: 0, pausedTime: 0, inspectKeys };
		job = running;
		status = { ...empty(), containers: status.containers, active: true, inspecting: inspection, phase: 'starting' };
		const options = buildOptions(preferences);
		running.start = (async () => {
			const response = await bridge('/state', 'GET');
			if (response.status >= 400) return response;
			const state = response.body;
			if (!state.connected || !state.enabled) return { status: 409, body: { error: 'Join a world and enable controls first.' } };
			if (!supportsBridge(state, ['auto-build'])) return { status: 409, body: { error: 'Update the EnderWire mod to use Auto Build.' } };
			running.controller.signal.throwIfAborted();
			if (inspection) {
				if (state.autoBuild?.active || !state.screen?.gameplay)
					return { status: 409, body: { error: 'Stop the build and close the current screen before checking storage.' } };
				running.initial = state;
				return { status: 200, body: { ok: true } };
			}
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
			publish({ active: false, inspecting: false, phase: 'error', error: result.body.error });
			return result;
		}
		publish({ phase: inspection ? 'container-checking' : 'building' });
		void run(running)
			.then(() => { if (!running.controller.signal.aborted) publish({ active: false, inspecting: false, paused: false, phase: 'complete' }); })
			.catch(error => {
				if (!running.controller.signal.aborted) publish({ active: false, inspecting: false, paused: false, phase: 'error', error: error.message || 'Auto Build supply failed.' });
			})
			.finally(() => { if (job === running && !running.stop) job = undefined; });
		return result;
	}

	async function run(running) {
		const { initial, controller, inspection, inspectKeys } = running;
		const signal = controller.signal;
		let current = initial;
		let request = 0;
		function observe(state) {
			if (state && state.session === current?.session && state.sequence < current.sequence) return;
			current = state;
		}
		const upstream = channel('/events').subscribe(observe);
		async function read() {
			while (running.paused) await delay(100, signal);
			signal.throwIfAborted();
			if (!sameSession(current, initial)) throw new Error('Auto Build stopped because the game session or controls changed.');
			return current;
		}
		const remote = {
			state: read,
			async action(state, name, fields, abortSignal = signal) {
				await read();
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
			const deadline = Date.now() - running.pausedTime + timeout;
			while (true) {
				const state = await read();
				const result = predicate(state);
				if (result) return { state, result };
				const remaining = deadline - (Date.now() - running.pausedTime);
				if (remaining <= 0) throw new Error(message);
				await delay(Math.min(100, remaining), signal);
			}
		}
		try {
			if (inspection) {
				const tracker = new Map(settings.snapshot().autoBuildContainers.map(entry => [entry.key, entry]));
				await inspectContainers({ remote, tracker, timing: defaultSellTiming, radius: CONTAINER_MAX_RADIUS,
					signal, read, dispatch, waitFor, keys: inspectKeys, onProgress: progress, paceInspect: () => pace('chestInspect'),
					onContainerUpdate: container => publish({ containers: [...status.containers.filter(entry => entry.key !== container.key), container] }) });
				return;
			}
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
					const preferences = settings.snapshot();
					const options = buildOptions(preferences);
					const donut = isDonutSmp(state);
					const give = options.allowGive;
					const failures = [];
					async function trySource(name, action) {
						try { return await action(); }
						catch (error) {
							const latest = await read();
							if (!latest.screen?.gameplay || latest.screen.carried.count) throw error;
							failures.push(name + ': ' + error.message);
							return null;
						}
					}
					let have = largestStack(state, itemId);
					if (have < count && (options.collectChests || options.stashInventory && (give || donut && (options.collectOrders || options.buyAuction)))) {
						const storage = await trySource('Storage', () => stockBuildMaterials({ remote, read, dispatch, waitFor, build, containers: preferences.autoBuildContainers, stash: options.stashInventory,
							collect: options.collectChests, onProgress: progress, signal }));
						have = largestStack(await read(), itemId);
						if (have < count && give && storage?.stashed) {
							await dispatch('auto-build', { operation: 'materials-retry', materialsRequest: request });
							progress({ phase: 'building' });
							continue;
						}
					}
					if (have < count && donut && options.collectOrders) {
						await trySource('Orders', () => collectOrders({ target: { itemId, count: 1 }, slotLimit: Math.min(4, count - have), read, dispatch, waitFor, signal,
							onProgress: progress, paceAction: () => pace('action'), paceContainer: () => pace('container') }));
						have = largestStack(await read(), itemId);
					}
					if (have < count && donut && options.buyAuction) {
						const rule = preferences.autoBuildAuctionRules.find(entry => entry.itemId === itemId && entry.maxPrice > 0);
						if (!rule) throw new Error('Set an auction rule with a positive price cap for ' + itemId + '.');
						progress({ phase: 'auction' });
						await buyBuildMaterial({ read, dispatch, itemId, count, maxPrice: rule.maxPrice,
							preferredQuantity: Math.max(count, rule.preferredQuantity), signal,
							authorize({ quantity, ceiling }) {
								const latest = settings.snapshot();
								const currentRule = latest.autoBuildAuctionRules.find(entry => entry.itemId === itemId);
								return latest.autoBuildBuyAuction && currentRule?.maxPrice >= ceiling
									&& Math.max(count, currentRule.preferredQuantity) >= quantity;
							} });
						have = largestStack(await read(), itemId);
					}
					if (have < count) {
						const unsupported = !donut && (options.collectOrders || options.buyAuction) ? ' Orders and auctions require a DonutSMP connection.' : '';
						const details = failures.length ? ' ' + failures.join(' ') : '';
						throw new Error('Need ' + count + ' ' + itemId + ' in one inventory stack.' + unsupported + details);
					}
					await dispatch('auto-build', { operation: 'materials-ready', materialsRequest: request });
					progress({ phase: 'building', details: 'Supplied ' + itemId + '.' });
				} catch (error) {
					signal.throwIfAborted();
					const latest = await read();
					const policy = settings.snapshot().autoBuildMissingMaterials === 'skip'
						&& latest.screen?.gameplay && !latest.screen.carried.count ? 'skip' : 'pause';
					const reason = (error.message || 'Could not obtain the requested materials.').slice(0, 400);
					await dispatch('auto-build', { operation: 'materials-unavailable', materialsRequest: request, policy, reason });
					if (policy === 'pause') {
						running.paused = Date.now();
						publish({ paused: true });
					}
					progress({ phase: policy === 'pause' ? 'materials-paused' : 'building',
						details: (policy === 'pause' ? 'Paused: ' : 'Skipped: ') + reason });
				}
			}
		} finally { upstream.close(); }
	}

	return { action, snapshot, active: () => Boolean(job), controlsGame: () => Boolean(job && (!job.paused || job.stop || job.control)), cancel };
}
