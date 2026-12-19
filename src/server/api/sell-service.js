import { isDonutSmp } from '../shared/donutsmp.js';
import { orderMenus, deliveredOrder } from '../shared/orders.js';
import { defaultSellTiming, restoreSellTiming, sellDelayMs, validateSellTiming } from '../shared/sell-timing.js';
import { randomUUID } from 'node:crypto';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, defaultAuctionSlots, defaultContainerSettings, defaultSellForm, matchesAuctionItem, restoreSellConfig, sameAuctionItem, validateAuctionSlots } from '../shared/auction.js';
import { defaultSellRunLimit } from '../shared/sell-run-limit.js';
import { containerKey, findShiftedContainerMatches, matchesContainerBlock, normalizeTrackedContainer, summarizeContainerSlots } from '../shared/containers.js';
import { auctionPage } from '../shared/market.js';
import { runAutoSell } from './auto-sell.js';
import { inspectContainers } from './container-refill.js';
import { appendSellActivity, auctionSlots, finishSellActivity, inspectAuction, runSellDirectives } from './sell-directives.js';
import { delay } from '../shared/async.js';
import { supportsBridge } from '../shared/bridge.js';

export function createSellService({ bridge, channel, preferences, analytics = null, run = runAutoSell, mode = 'sell' }) {
	const saved = preferences?.read();
	const containerTracker = new Map();
	for (const entry of saved?.containers ?? []) {
		const normalized = normalizeTrackedContainer(entry);
		if (normalized) containerTracker.set(normalized.key, normalized);
	}
	let job = { mode, collected: 0, collectionReason: '', id: null, version: 0, running: false, activity: [], refreshingAuction: false, auctionError: '', refreshingContainers: false, containerError: '', activeContainerKey: null, activeContainerPath: null, containers: [...containerTracker.values()], phase: 'idle', listed: 0, remaining: 0, slot: 0, error: '', target: null, form: { ...defaultSellForm }, price: null, timing: { ...defaultSellTiming }, directives: [], settings: { ...defaultAuctionSlots, runLimit: { ...defaultSellRunLimit } }, countdown: null };
	const savedDirectiveStatus = saved?.lastJob?.directiveStatus;
	const totals = new Map(Object.entries(saved?.directiveTotals ?? {}));
	const counterKeys = ['listed', 'collected', 'slotsCollected', 'soldAmount'];
	if (saved) {
		Object.assign(job, { target: saved.target, form: { ...defaultSellForm, ...saved.form }, timing: restoreSellTiming(saved.timing) });
		if (saved.directives) Object.assign(job, restoreSellConfig(saved.directives, saved.settings));
		if (saved.lastJob) Object.assign(job, saved.lastJob, { version: saved.lastJob.version + 1, running: false, countdown: null });
	}
	job.directiveStatus = Object.fromEntries(job.directives.map(item => [item.id, {
		phase: item.phase ?? 'ready',
		reason: item.reason ?? '',
		listed: savedDirectiveStatus?.[item.id]?.listed ?? item.listed ?? 0,
		remaining: savedDirectiveStatus?.[item.id]?.remaining ?? item.remaining ?? 0,
		collected: savedDirectiveStatus?.[item.id]?.collected ?? item.collected ?? 0,
		slotsCollected: savedDirectiveStatus?.[item.id]?.slotsCollected ?? item.slotsCollected ?? 0,
		soldAmount: savedDirectiveStatus?.[item.id]?.soldAmount ?? item.soldAmount ?? 0
	}]));
	for (const item of job.directives) {
		const status = job.directiveStatus[item.id];
		for (const key of counterKeys) status[key] = Math.max(status[key], item[key] ?? 0, totals.get(item.id)?.[key] ?? 0);
		totals.set(item.id, Object.fromEntries(counterKeys.map(key => [key, status[key]])));
	}
	let starting = false;
	let generation = 0;
	let controller;
	let finished = Promise.resolve();
	const listeners = new Set();
	const accepted = new Set();
	const events = new EventTarget();
	let ledger = saved?.ledger;
	let activeDirectives;
	let pendingContainerRefreshKeys = null;
	function snapshot() { const value = structuredClone(job); if (value.countdown) value.countdown.remainingMs = Math.max(0, value.countdown.endsAt - Date.now()); return value; }
	function persist(fields = {}) {
		preferences?.save({ target: job.target, form: job.form, timing: job.timing, directives: job.directives, settings: job.settings, ledger, containers: [...containerTracker.values()], lastJob: null, ...fields, directiveTotals: Object.fromEntries(totals) });
	}
	function onContainerUpdate(entry) {
		const normalized = normalizeTrackedContainer(entry);
		if (!normalized) return;
		containerTracker.set(normalized.key, normalized);
		const containers = [...containerTracker.values()];
		persist();
		publish({ containers });
	}
	function publish(fields) {
		job = { ...job, ...fields, version: job.version + 1 };
		let changed = false;
		for (const [id, status] of Object.entries(fields.directiveStatus ?? {})) {
			const previous = totals.get(id);
			const next = Object.fromEntries(counterKeys.map(key => [key, Math.max(previous?.[key] ?? 0, status[key] ?? 0)]));
			if (counterKeys.some(key => next[key] !== previous?.[key])) {
				totals.set(id, next);
				changed = true;
			}
			Object.assign(status, next);
		}
		if (changed) persist();
		for (const listener of [...listeners]) listener(snapshot());
	}
	function publicError(message, status = 409) { const error = new Error(message); error.status = status; error.publicMessage = message; return error; }
	function sale(selection, form) {
		if (!selection || typeof selection.itemId !== 'string' || typeof selection.name !== 'string' || !Array.isArray(selection.tooltip) || !selection.tooltip.every(line => typeof line === 'string') || !form) throw publicError('Invalid auto-sell item', 400);
		if (form.autoCollect !== undefined && typeof form.autoCollect !== 'boolean') throw publicError('autoCollect must be a boolean', 400);
		const collectStackLimit = form.collectStackLimit === undefined ? defaultSellForm.collectStackLimit : form.collectStackLimit;
		if (collectStackLimit !== null && !collectionSlotOptions.includes(collectStackLimit)) throw publicError('Choose a valid number of collection slots', 400);
		if (form.autoRefill !== undefined && typeof form.autoRefill !== 'boolean') throw publicError('autoRefill must be a boolean', 400);
		const refillStackLimit = form.refillStackLimit === undefined ? defaultSellForm.refillStackLimit : form.refillStackLimit;
		if (refillStackLimit !== null && !collectionSlotOptions.includes(refillStackLimit)) throw publicError('Choose a valid number of refill slots', 400);
		let price;
		try { price = calculateAuctionPrice(form.price, form.tax, form.basis).listed; }
		catch (error) { throw publicError(error.message, 400); }
		return { price, form: { price: form.price, tax: form.tax, basis: form.basis, stackSize: form.stackSize, autoCollect: form.autoCollect === true, collectStackLimit, autoRefill: form.autoRefill === true, refillStackLimit } };
	}
	function connectToGame(initial, activeController) {
		const session = initial.session;
		const epoch = initial.controlEpoch;
		let current = initial;
		const observers = new Set();
		function observe(state) {
			if (state && current && state.session === current.session && state.sequence < current.sequence) return;
			current = isDonutSmp(state) ? state : null;
			if (!current) activeController.abort(new Error('Auto sell stopped: DonutSMP connection lost'));
			for (const observer of [...observers]) observer(current);
		}
		const upstream = channel('/events').subscribe(observe);
		const remote = {
			async state(signal) { signal?.throwIfAborted(); if (!current) throw new Error('Auto sell stopped: DonutSMP connection lost'); if (current.session !== session || current.controlEpoch !== epoch || !current.enabled) throw new Error('Auto sell stopped: connection or controls changed'); return current; },
			subscribe(observer) { observers.add(observer); return () => observers.delete(observer); },
			async action(state, action, fields, signal) {
				signal?.throwIfAborted();
				const result = await bridge('/action', 'POST', { ...fields, id: randomUUID(), session: state.session, controlEpoch: state.controlEpoch, revision: state.revision, action });
				if (result.status >= 400) throw new Error(result.body.error || 'Minecraft action failed');
				if (result.body.state && result.body.state.session === state.session && current?.session === state.session) observe(result.body.state);
				return result.body;
			},
			async findPath(params, signal) {
				signal?.throwIfAborted();
				const result = await bridge('/path', 'POST', params);
				if (result.status >= 400) return { reachable: false, reason: result.body?.error || 'Pathfinding failed' };
				return result.body;
			}
		};
		return { remote, sameSession: () => current?.session === session, close() { upstream.close(); observers.clear(); } };
	}
	const service = {
		snapshot,
		analytics(query) {
			if (!analytics) return { range: 'session', selectedSessionId: null, selectedSession: null, includesLegacy: false, summary: { revenue: 0, soldCount: 0, soldItems: 0, listedCount: 0, listedValue: 0, avgSalePrice: 0, sellThroughPct: 0, revenuePerHour: 0, durationMs: 0, sessionCount: 0 }, buckets: [], items: [], itemOptions: [], sessions: [], recentEvents: [] };
			return analytics.query(query);
		},
		active() { return starting || job.running || job.refreshingAuction || job.refreshingContainers; },
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); },
		configure(request) {
			if (mode === 'sell' && request?.disabledDirective) {
				const { jobId, id, replacement } = request.disabledDirective;
				const index = activeDirectives?.findIndex(item => item.id === id) ?? -1;
				if (starting || !job.running || job.refreshingAuction || jobId !== job.id || index < 0 || activeDirectives[index].enabled || job.activeDirectiveId === id) {
					throw publicError('Only disabled directives that are not processing can be changed during auto sell');
				}
				const current = activeDirectives[index];
				let updated = null;
				let configured = job.directives.filter(item => item.id !== id);
				if (replacement !== null) {
					if (replacement?.id !== id || replacement.enabled !== false || !Number.isInteger(replacement.slots) || replacement.slots < 1 || replacement.slots > job.settings.total) throw publicError('Invalid sell directive or slot allocation', 400);
					const { selection, slots } = replacement;
					const relistThreshold = replacement.relistThreshold ?? null;
					if (relistThreshold !== null && (!Number.isInteger(relistThreshold) || relistThreshold < 1 || relistThreshold > slots)) throw publicError('Set free slots to relist between 1 and the directive allocation', 400);
					const { form, price } = sale(selection, replacement.form);
					if (!Number.isInteger(selection.maxStackSize) || selection.maxStackSize < 1 || selection.maxStackSize > 99 || !Number.isInteger(form.stackSize) || form.stackSize < 1 || form.stackSize > selection.maxStackSize) throw publicError('Choose a valid stack size', 400);
					if (configured.some(item => sameAuctionItem(item.selection, selection))) throw publicError('Each item can have one sell directive', 400);
					const sameItem = sameAuctionItem(current.target, selection);
					const target = { ...selection, count: form.stackSize };
					updated = { ...current, selection, target, form, price, slots, relistThreshold, phase: 'ready', reason: '' };
					configured = job.directives.map(item => item.id === id ? { ...item, selection: target, form, slots, relistThreshold, icon: sameItem ? item.icon : '' } : item);
				}
				const directiveStatus = { ...job.directiveStatus };
				if (!updated) delete directiveStatus[id];
				persist({ directives: configured });
				if (updated) activeDirectives.splice(index, 1, updated);
				else activeDirectives.splice(index, 1);
				publish({ directives: configured, directiveStatus, directiveRevision: (job.directiveRevision ?? 0) + 1 });
				events.dispatchEvent(new Event('change'));
				return snapshot();
			}
			if (mode !== 'sell' || service.active()) throw publicError('Stop auto sell before changing its configuration');
			let settings; let timing;
			try {
				settings = validateAuctionSlots(request?.settings);
				timing = validateSellTiming(request?.timing ?? defaultSellTiming);
			} catch (error) { throw publicError(error.message, 400); }
			if (!Array.isArray(request?.directives)) throw publicError('Invalid auto-sell directives', 400);
			const directives = request.directives.map((item, index) => {
				if (typeof item?.id !== 'string' || !/^[a-z\d-]{1,80}$/i.test(item.id) || typeof item.enabled !== 'boolean' || !Number.isInteger(item.slots) || item.slots < 1 || item.slots > settings.total) throw publicError('Invalid sell directive or slot allocation', 400);
				const relistThreshold = item.relistThreshold ?? null;
				if (relistThreshold !== null && (!Number.isInteger(relistThreshold) || relistThreshold < 1 || relistThreshold > item.slots)) throw publicError('Set free slots to relist between 1 and the directive allocation', 400);
				sale(item.selection, item.form);
				if (request.directives.slice(0, index).some(other => other.id === item.id || sameAuctionItem(other.selection, item.selection))) throw publicError('Each item can have one sell directive', 400);
				return { id: item.id, enabled: item.enabled, selection: item.selection, form: item.form, slots: item.slots, relistThreshold, icon: item.icon || '' };
			});
			if (directives.reduce((sum, item) => sum + (item.enabled ? item.slots : 0), 0) > settings.total) throw publicError('Enable sell directives within the total auction slots', 400);
			const previous = job.directives;
			const configured = directives.map(item => {
				const previousItem = totals.get(item.id) ?? previous.find(other => other.id === item.id);
				return { ...item, listed: previousItem?.listed ?? 0, collected: previousItem?.collected ?? 0, slotsCollected: previousItem?.slotsCollected ?? 0, soldAmount: previousItem?.soldAmount ?? 0, phase: 'ready', reason: '' };
			});
			const directiveStatus = Object.fromEntries(configured.map(item => [item.id, { ...job.directiveStatus[item.id], ...totals.get(item.id) }]));
			job = { ...job, directives: configured, settings, timing, directiveStatus, version: job.version + 1 };
			persist();
			for (const listener of [...listeners]) listener(snapshot());
			return snapshot();
		},
		toggle(request) {
			const directive = activeDirectives?.find(item => item.id === request?.directiveId);
			if (!job.running || job.id !== request?.jobId || !directive || typeof request.enabled !== 'boolean') throw publicError('The active sell directives changed');
			if (request.enabled) {
				const enabledSlots = activeDirectives.reduce((sum, item) => sum + (item.enabled && item.id !== directive.id ? item.slots : 0), 0);
				if (enabledSlots + directive.slots > job.settings.total) throw publicError('Free auction slots before enabling this directive', 400);
			}
			directive.enabled = request.enabled;
			publish({ directives: job.directives.map(item => item.id === directive.id ? { ...item, enabled: directive.enabled } : item) });
			events.dispatchEvent(new Event('change'));
			return snapshot();
		},
		async start(request, resumeFrom) {
			if (mode === 'collect' && request) request = { ...request, form: { price: '1', tax: 0, basis: 'before', stackSize: 1, autoCollect: false } };
			if (!request || typeof request.id !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(request.id)) throw publicError('Invalid auto-sell request', 400);
			const managed = mode === 'sell' && request.directives !== undefined;
			if (accepted.has(request.id)) { if (job.id === request.id) return snapshot(); throw publicError('Duplicate auto-sell start rejected'); }
			if (service.active()) throw publicError('An auto-sell action is already running');
			const restarting = request.restartJobId !== undefined;
			if (restarting && (mode !== 'sell' || request.restartJobId !== job.id || !['stopped', 'error'].includes(job.phase))) throw publicError('There is no stopped auto-sell job to replace');
			let timing; let settings;
			try {
				timing = validateSellTiming(request.timing ?? defaultSellTiming);
				if (managed) settings = validateAuctionSlots(request.settings);
			}
			catch (error) { throw publicError(error.message, 400); }
			let directives;
			if (managed) {
				if (!Array.isArray(request.directives) || !request.directives.length) throw publicError('Add at least one sell directive', 400);
				directives = request.directives.map((item, index) => {
					if (typeof item?.id !== 'string' || !/^[a-z\d-]{1,80}$/i.test(item.id) || typeof item.enabled !== 'boolean' || !Number.isInteger(item.slots) || item.slots < 1 || item.slots > settings.total) throw publicError('Invalid sell directive or slot allocation', 400);
					const relistThreshold = item.relistThreshold ?? null;
					if (relistThreshold !== null && (!Number.isInteger(relistThreshold) || relistThreshold < 1 || relistThreshold > item.slots)) throw publicError('Set free slots to relist between 1 and the directive allocation', 400);
					const entry = sale(item.selection, item.form);
					if (request.directives.slice(0, index).some(other => other.id === item.id || sameAuctionItem(other.selection, item.selection))) throw publicError('Each item can have one sell directive', 400);
					const previous = totals.get(item.id);
					return { ...entry, id: item.id, slots: item.slots, relistThreshold, enabled: item.enabled, selection: item.selection, listed: previous?.listed ?? 0, collected: previous?.collected ?? 0, slotsCollected: previous?.slotsCollected ?? 0, soldAmount: previous?.soldAmount ?? 0, phase: 'ready', reason: '' };
				});
				if (!directives.some(item => item.enabled) || directives.reduce((sum, item) => sum + (item.enabled ? item.slots : 0), 0) > settings.total) throw publicError('Enable a sell directive and keep enabled allocations within your total', 400);
			}
			const single = managed ? null : sale(request.selection, request.form);
			if (single) {
				const hotbarMode = request.form.hotbarMode ?? defaultAuctionSlots.hotbarMode;
				if (!['empty', 'swap'].includes(hotbarMode)) throw publicError('Choose a hotbar mode', 400);
				single.form.hotbarMode = hotbarMode;
			}
			starting = true;
			const attempt = generation;
			try {
				const initial = await bridge('/state', 'GET');
				if (initial.status >= 400) throw publicError(initial.body.error || 'Could not read Minecraft state', initial.status);
				if (attempt !== generation) throw publicError('Auto-sell start was canceled');
				if (!isDonutSmp(initial.body)) throw publicError('Connect to DonutSMP to use Auto Sell or Orders.');
				if (!supportsBridge(initial.body, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen'])) throw publicError('Bridge API v1 with guarded inventory and commands is required');
				if (resumeFrom && initial.body.session !== resumeFrom.session) throw publicError('The player session changed. Select the item again.');
				if (restarting && initial.body.session !== job.session) throw publicError('The player session changed. Enable controls before starting auto sell.');
				function resolveTarget(selection, form, fallback) {
					const source = mode === 'collect' ? initial.body.screen.title === orderMenus.own && initial.body.screen.slots.find(item => deliveredOrder(item, selection.itemId)) : initial.body.inventory.find(item => matchesAuctionItem(item, selection));
					const selected = source || fallback;
					if (!selected) throw publicError('The selected stack changed. Select it again.');
					if (!Number.isInteger(form.stackSize) || form.stackSize < 1 || form.stackSize > selected.maxStackSize) throw publicError('Choose a valid stack size', 400);
					return { ...selected, count: form.stackSize };
				}
				const carried = initial.body.screen.carried;
				if (managed) for (const item of directives) {
					const selection = item.selection;
					if (!Number.isInteger(selection.maxStackSize) || selection.maxStackSize < 1 || selection.maxStackSize > 99) throw publicError('Invalid item stack limit', 400);
					item.target = resolveTarget(selection, item.form, selection);
					item.remaining = countAuctionStacks(initial.body.inventory, item.target);
				}
				const form = single?.form || { ...defaultSellForm };
				const fallback = resumeFrom?.target || (single?.form.autoCollect && job.target && sameAuctionItem(job.target, request.selection) ? job.target : null);
				const target = single ? resolveTarget(request.selection, form, fallback) : null;
				const recoverCarried = Boolean(resumeFrom && carried.count && initial.body.screen.interactive);
				const recoveryTarget = managed ? directives.find(item => item.enabled && sameAuctionItem(carried, item.target))?.target : target;
				if (carried.count && (!recoverCarried || !recoveryTarget || (mode === 'collect' ? carried.itemId !== recoveryTarget.itemId : !sameAuctionItem(carried, recoveryTarget)))) throw publicError('Place the carried stack before starting auto sell');
				if ((resumeFrom || restarting) && !initial.body.enabled) {
					// The shared stream may still cache controls-off state until the enable event arrives.
					initial.body = await new Promise((resolve, reject) => {
						let subscription; let latest; let acknowledged = false;
						const timer = setTimeout(() => finish(publicError('Controls enable confirmation timed out')), timing.responseTimeoutMs);
						function finish(error, state) { clearTimeout(timer); subscription?.close(); if (error) reject(error); else resolve(state); }
						function observe(state) {
							latest = state;
							if (!acknowledged || !state) return;
							if (attempt !== generation || state.session !== initial.body.session || state.controlEpoch > initial.body.controlEpoch) { finish(publicError('Auto-sell start was canceled')); return; }
							if (isDonutSmp(state) && state.enabled && state.controlEpoch === initial.body.controlEpoch) finish(null, state);
						}
						subscription = channel('/events').subscribe(observe);
						void (async () => {
							try {
								const enabled = await bridge('/enable', 'POST', { id: randomUUID(), session: initial.body.session, controlEpoch: initial.body.controlEpoch });
								if (enabled.status >= 400) throw publicError(enabled.body.error || 'Could not enable controls');
								acknowledged = true; observe(latest);
							} catch (error) { finish(error); }
						})();
					});
				}
				if (!initial.body.enabled) throw publicError('Enable controls before starting auto sell');
				if (attempt !== generation) throw publicError('Auto-sell start was canceled');
				const configured = directives?.map(({ target, id, slots, relistThreshold, enabled, form }) => {
					const previous = job.directives?.find(item => item.id === id && sameAuctionItem(item.selection, target));
					const icon = initial.body.icons?.[target.iconKey] ?? previous?.icon;
					return { selection: target, id, slots, relistThreshold, enabled, form, icon };
				});
				activeDirectives = directives;
				if (managed && ledger?.session !== initial.body.session) ledger = { session: initial.body.session, cursor: Math.max(0, ...initial.body.chat.map(entry => entry.id)), listings: [] };
				persist({ target, form, timing, directives: configured, settings });
				controller = new AbortController();
				const activeController = controller;
				const { remote, sameSession, close } = connectToGame(initial.body, activeController);
				accepted.add(request.id); if (accepted.size > 2048) accepted.delete(accepted.values().next().value);
				const directiveStatus = Object.fromEntries((directives ?? []).map(item => [item.id, { ...totals.get(item.id), phase: item.phase, reason: item.reason, remaining: item.remaining }]));
				publish({ mode, collected: resumeFrom?.collected || 0, collectionReason: '', completionReason: '', session: initial.body.session, timing, countdown: null, id: request.id, running: true, phase: mode === 'sell' ? 'preparing' : 'opening', listed: resumeFrom?.listed || 0, remaining: target ? countAuctionStacks(initial.body.inventory, target) : directives.reduce((sum, item) => sum + (item.enabled ? item.remaining : 0), 0), credits: 0, slot: 0, error: '', target, form, price: single?.price ?? null, directives: configured, settings, directiveStatus, activity: resumeFrom?.activity ?? [], auction: null, auctionError: '', activeDirectiveId: null, activityDirectiveId: null });
				if (mode === 'sell') analytics?.startSession({ id: request.id, startedAt: Date.now() });
				const result = snapshot();
				finished = Promise.resolve().then(async () => {
					try {
						const signal = activeController.signal;
						function onProgress(progress) { if (!signal.aborted) publish(progress); }
						const onAnalyticsEvent = event => { if (mode === 'sell') analytics?.recordEvent({ ...event, sessionId: request.id }); };
						if (managed) await runSellDirectives({ remote, directives, settings, runLimit: settings.runLimit, timing, signal, ledger, events, recoverCarried, run, onProgress, activity: job.activity, initialListed: resumeFrom?.listed, initialCollected: resumeFrom?.collected, refreshRequested: () => job.refreshingAuction, containerTracker, onContainerUpdate, containerRefreshRequested: () => job.refreshingContainers, containerRefreshKeys: () => { const keys = pendingContainerRefreshKeys; pendingContainerRefreshKeys = null; return keys; }, onAnalyticsEvent });
						else await run({ ...form, initialCollected: resumeFrom?.collected || 0, mode, timing, runLimit: defaultSellRunLimit, recoverCarried: Boolean(resumeFrom), initialListed: resumeFrom?.listed || 0, remote, target, price: single.price, signal, onProgress, containerTracker, containerRadius: job.settings?.containerRadius ?? defaultContainerSettings.containerRadius, includeEnderChests: Boolean(job.settings?.includeEnderChests), useShulkersInChests: Boolean(job.settings?.useShulkersInChests), shulkerUnpackMode: job.settings?.shulkerUnpackMode ?? 'deferred', returnShulkersToChest: job.settings?.returnShulkersToChest !== false, containerMovement: { turnSpeed: job.settings?.containerTurnSpeed, moveStyle: job.settings?.containerMoveStyle, naturalness: job.settings?.containerNaturalness, returnToOrigin: job.settings?.containerReturnToOrigin }, onContainerUpdate, onListed: () => onAnalyticsEvent({ type: 'listed', time: Date.now(), itemId: target?.itemId || '', name: target?.name || '', iconKey: target?.iconKey || '', count: target?.count || 1, price: single?.price ?? null }) });
					} catch (error) {
						const working = job.activity.find(step => step.status === 'working');
						const finished = working ? finishSellActivity(job.activity, working.id, 'skipped') : job.activity;
						const activity = finished.map(step => step.status === 'queued' ? { ...step, status: 'skipped' } : step);
						const stopped = error.name === 'AbortError';
						publish({
							phase: stopped ? 'stopped' : 'error', error: error.message,
							activity: managed ? appendSellActivity(activity, stopped ? 'run-stopped' : 'run-error', { status: 'completed' }) : activity
						});
						if (!activeController.signal.aborted) {
							activeController.abort(error);
							if (sameSession()) { try { await bridge('/stop', 'POST', {}); } catch { } }
						}
					} finally {
						close(); activeDirectives = null;
						if (mode === 'sell') analytics?.endSession(request.id, { status: job.phase, error: job.error, endedAt: Date.now() });
						publish({ running: false, countdown: null, refreshingAuction: false, refreshingContainers: false, activeContainerKey: null, activeContainerPath: null });
						const lastJob = ['stopped', 'error'].includes(job.phase) ? { id: job.id, version: job.version, session: job.session, phase: job.phase, listed: job.listed, remaining: job.remaining, error: job.error, collected: job.collected, collectionReason: job.collectionReason, directiveStatus: job.directiveStatus, activity: job.activity } : null;
						try {
							persist({ lastJob });
						} catch (error) {
							const message = 'Could not save Auto Sell state: ' + error.message;
							publish({ phase: 'error', error: job.error ? job.error + ' ' + message : message });
						}
					}
				});
				return result;
			} finally { starting = false; }
		},
		skipCooldown(request) {
			if (!job.running || !activeDirectives || request?.jobId !== job.id) throw publicError('The active sell job changed');
			if (job.countdown?.kind === 'purchase') {
				publish({ countdown: null });
				events.dispatchEvent(new Event('skip-cooldown'));
			}
			return snapshot();
		},
		refreshAuction(request) {
			if (job.running) {
				if (!activeDirectives || request?.jobId !== job.id) throw publicError('The active sell job changed');
				if (!job.refreshingAuction && job.phase !== 'checking-auction') {
					publish({ refreshingAuction: true, auctionError: '' });
					events.dispatchEvent(new Event('change'));
				}
				return snapshot();
			}
			if (request?.jobId !== undefined || starting) throw publicError('The active sell job changed');
			if (job.refreshingAuction) return snapshot();
			let total; let timing;
			try {
				({ total } = validateAuctionSlots(request?.settings));
				timing = validateSellTiming(request.timing);
			} catch (error) { throw publicError(error.message, 400); }
			controller = new AbortController();
			const activeController = controller;
			const { signal } = activeController;
			const activity = appendSellActivity(job.activity, 'inspect');
			const scanId = activity.at(-1).id;
			publish({ refreshingAuction: true, auctionError: '', activity });
			finished = Promise.resolve().then(async () => {
				let connection;
				try {
					const initial = await bridge('/state', 'GET');
					signal.throwIfAborted();
					if (initial.status >= 400) throw new Error(initial.body.error || 'Could not read Minecraft state');
					if (!isDonutSmp(initial.body) || !initial.body.enabled || initial.body.session !== request.session) throw new Error('Connect to DonutSMP and enable controls before refreshing auction slots');
					if (!supportsBridge(initial.body, ['container-input', 'command', 'close-screen'])) throw new Error('Bridge API v1 is required to refresh auction slots');
					connection = connectToGame(initial.body, activeController);
					const result = await inspectAuction({ remote: connection.remote, timing, signal, paceContainer: () => delay(sellDelayMs(timing, 'container'), signal), paceNavigation: () => delay(sellDelayMs(timing, 'navigation'), signal), paceClose: () => delay(sellDelayMs(timing, 'close'), signal), paceCommand: () => delay(sellDelayMs(timing, 'command'), signal) });
					signal.throwIfAborted();
					ledger = { session: initial.body.session, listings: result.listings, cursor: result.cursor };
					publish({ auction: auctionSlots(ledger, total, { scanned: true, empty: result.empty }), activity: finishSellActivity(job.activity, scanId, 'completed') });
				} catch (error) {
					publish({
						activity: finishSellActivity(job.activity, scanId, 'skipped'),
						...(error.name !== 'AbortError' && { auctionError: error.message })
					});
				} finally {
					connection?.close();
					publish({ refreshingAuction: false });
				}
			});
			return snapshot();
		},
		setContainers(request) {
			if (mode !== 'sell') throw publicError('Containers are only available for auto sell', 400);
			const list = Array.isArray(request?.containers) ? request.containers : request?.key ? [request] : null;
			if (!list || !list.length || list.length > 256) throw publicError('Provide one or more containers to update', 400);
			for (const entry of list) {
				if (!entry || (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') || (entry.label !== undefined && typeof entry.label !== 'string')) throw publicError('Invalid container selection', 400);
				const key = containerKey(entry);
				const otherKey = entry.doubleChest && Number.isInteger(entry.otherX) && Number.isInteger(entry.otherY) && Number.isInteger(entry.otherZ)
					? `${entry.dimension || 'minecraft:overworld'}:${entry.otherX},${entry.otherY},${entry.otherZ}`
					: '';
				const existing = containerTracker.get(key) || (otherKey ? containerTracker.get(otherKey) : null);
				if (otherKey && existing && existing.key === otherKey && otherKey !== key) containerTracker.delete(otherKey);
				const nextEnabled = entry.enabled !== undefined ? entry.enabled : (existing?.enabled ?? false);
				const nextLabel = entry.label !== undefined ? entry.label.trim().slice(0, 40) : (existing?.label ?? '');
				const merged = normalizeTrackedContainer({
					...existing,
					...entry,
					key,
					enabled: nextEnabled,
					label: nextLabel,
					scanned: existing ? existing.scanned : false,
					checkedAt: existing ? existing.checkedAt : null,
					unreachable: nextEnabled ? false : (existing?.unreachable ?? false),
					items: existing ? existing.items : []
				});
				if (!merged) throw publicError('Invalid container coordinates', 400);
				containerTracker.set(merged.key, merged);
			}
			const containers = [...containerTracker.values()];
			persist();
			publish({ containers });
			events.dispatchEvent(new Event('change'));
			return snapshot();
		},
		refreshContainers(request) {
			const keys = Array.isArray(request?.keys) && request.keys.length && request.keys.every(k => typeof k === 'string') ? [...new Set(request.keys)] : null;
			if (job.running) {
				if (!activeDirectives || request?.jobId !== job.id) throw publicError('The active sell job changed');
				if (!job.refreshingContainers && job.phase !== 'checking-containers') {
					pendingContainerRefreshKeys = keys;
					publish({ refreshingContainers: true, containerError: '' });
					events.dispatchEvent(new Event('change'));
				}
				return snapshot();
			}
			if (request?.jobId !== undefined || starting) throw publicError('The active sell job changed');
			if (job.refreshingContainers || job.refreshingAuction) return snapshot();
			let validated; let timing;
			try {
				validated = validateAuctionSlots(request?.settings ?? job.settings);
				timing = validateSellTiming(request?.timing ?? job.timing);
			} catch (error) { throw publicError(error.message, 400); }
			const radius = validated.containerRadius;
			const includeEnderChests = validated.includeEnderChests;
			const movement = {
				turnSpeed: validated.containerTurnSpeed,
				moveStyle: validated.containerMoveStyle,
				naturalness: validated.containerNaturalness,
				returnToOrigin: validated.containerReturnToOrigin
			};
			controller = new AbortController();
			const activeController = controller;
			const { signal } = activeController;
			const activity = appendSellActivity(job.activity, 'inspect-containers');
			const scanId = activity.at(-1).id;
			publish({ refreshingContainers: true, containerError: '', activity });
			finished = Promise.resolve().then(async () => {
				let connection;
				try {
					const initial = await bridge('/state', 'GET');
					signal.throwIfAborted();
					if (initial.status >= 400) throw new Error(initial.body.error || 'Could not read Minecraft state');
					if (!isDonutSmp(initial.body) || !initial.body.enabled || initial.body.session !== request.session) throw new Error('Connect to DonutSMP and enable controls before checking containers');
					if (!supportsBridge(initial.body, ['container-input', 'input', 'key-press', 'close-screen'])) throw new Error('Bridge API v1 with input controls is required to check containers');
					connection = connectToGame(initial.body, activeController);
					for (const entry of containerTracker.values()) {
						if (keys ? keys.includes(entry.key) : entry.enabled) entry.unreachable = false;
					}
					const waitForContainer = async (predicate, timeoutMs = timing.responseTimeoutMs, timeoutMessage = 'Container action timed out') => {
						const waitEnd = Date.now() + timeoutMs;
						while (true) {
							const next = await connection.remote.state(signal);
							const res = predicate(next);
							if (res) return { state: next, result: res };
							if (Date.now() >= waitEnd) throw new Error(timeoutMessage);
							await delay(Math.min(60, waitEnd - Date.now()), signal);
						}
					};
					const dispatchContainer = async (action, fields = {}, kind) => {
						const delayMs = sellDelayMs(timing, kind || 'action');
						if (delayMs) await delay(delayMs, signal);
						const fresh = await connection.remote.state(signal);
						const payload = typeof fields === 'function' ? fields(fresh) : fields;
						return connection.remote.action(fresh, action, payload, signal);
					};
					const result = await inspectContainers({
						remote: connection.remote, tracker: containerTracker, timing, radius, includeEnderChests, movement, keys, signal,
						read: () => connection.remote.state(signal),
						dispatch: dispatchContainer,
						waitFor: waitForContainer,
						paceInspect: () => delay(sellDelayMs(timing, 'chestInspect'), signal),
						onContainerUpdate,
						onProgress({ stepProgress, activeContainerKey, activeContainerPath }) {
							const updatedActivity = stepProgress ? job.activity.map(entry => entry.id === scanId ? { ...entry, progress: stepProgress } : entry) : job.activity;
							publish({ activity: updatedActivity, activeContainerKey: activeContainerKey ?? null, activeContainerPath: activeContainerPath ?? null });
						}
					});
					signal.throwIfAborted();
					if (!result.checked && !result.unreachable) throw new Error(keys ? 'Selected container is no longer within range' : 'Check at least one nearby container before rechecking');
					publish({ containers: [...containerTracker.values()], activity: finishSellActivity(job.activity, scanId, 'completed') });
				} catch (error) {
					publish({
						activity: finishSellActivity(job.activity, scanId, 'skipped'),
						...(error.name !== 'AbortError' && { containerError: error.message })
					});
				} finally {
					connection?.close();
					publish({ refreshingContainers: false, activeContainerKey: null, activeContainerPath: null });
				}
			});
			return snapshot();
		},
		async resume(request) {
			if (!request || request.jobId !== job.id || !(job.target || job.directives?.length) || !['stopped', 'error'].includes(job.phase) || service.active()) throw publicError('There is no stopped auto-sell job to resume');
			const previous = snapshot();
			if (previous.directives?.length) return service.start({ id: request.id, directives: previous.directives, settings: previous.settings, timing: request.timing ?? previous.timing }, previous);
			return service.start({ id: request.id, selection: { itemId: previous.target.itemId, name: previous.target.name, tooltip: previous.target.tooltip }, form: previous.form, timing: request.timing ?? previous.timing }, previous);
		},
		cancel() { generation++; controller?.abort(); },
		close() { passiveSubscription?.close(); clearTimeout(activeManual?.timer); activeManual = null; },
		async settled() { await finished; }
	};
	let lastAimed = null;
	let activeManual = null;
	function findAimedContainer(state) {
		if (!state?.target || state.target.type !== 'block' || !Array.isArray(state.nearbyContainers)) return null;
		return state.nearbyContainers.find(raw => matchesContainerBlock(state.target, raw)) ?? null;
	}
	function isManualContainerScreen(state) {
		if (!state?.screen?.interactive || state.screen.inventory) return false;
		if (auctionPage(state.screen) !== null) return false;
		if (Object.values(orderMenus).includes(state.screen.title)) return false;
		return true;
	}
	function flushManualContainer() {
		if (!activeManual) return;
		clearTimeout(activeManual.timer);
		activeManual.timer = null;
		const pending = activeManual.pendingState;
		if (!pending) return;
		activeManual.pendingState = null;
		const raw = activeManual.container;
		const key = containerKey(raw);
		const otherKey = raw.doubleChest && Number.isInteger(raw.otherX) && Number.isInteger(raw.otherY) && Number.isInteger(raw.otherZ)
			? `${raw.dimension || 'minecraft:overworld'}:${raw.otherX},${raw.otherY},${raw.otherZ}`
			: '';
		const existing = containerTracker.get(key) || (otherKey ? containerTracker.get(otherKey) : null);
		if (otherKey && existing && existing.key === otherKey && otherKey !== key) containerTracker.delete(otherKey);
		const items = summarizeContainerSlots(pending.screen.slots);
		onContainerUpdate({
			...existing,
			...raw,
			key,
			enabled: existing ? existing.enabled : false,
			label: existing?.label ?? '',
			scanned: true,
			checkedAt: Date.now(),
			unreachable: false,
			unreachableReason: '',
			items
		});
	}
	let lastShiftCheckKey = '';
	function syncShiftedContainers(state) {
		const nearbyList = Array.isArray(state?.nearbyContainers) ? state.nearbyContainers : [];
		if (nearbyList.length < 2 || !containerTracker.size) return;
		const checkKey = `${state.session}:${nearbyList[0]?.key}:${nearbyList.length}`;
		if (checkKey === lastShiftCheckKey) return;
		lastShiftCheckKey = checkKey;
		let exact = 0;
		for (const raw of nearbyList) {
			if (containerTracker.has(containerKey(raw))) exact++;
		}
		if (exact >= nearbyList.length * 0.5) return;
		const shifted = findShiftedContainerMatches([...containerTracker.values()], nearbyList);
		if (!shifted || !shifted.matches.size) return;
		let changed = false;
		for (const raw of nearbyList) {
			const newKey = containerKey(raw);
			const saved = shifted.matches.get(newKey);
			if (!saved || saved.key === newKey) continue;
			if (!containerTracker.has(newKey)) {
				const migrated = normalizeTrackedContainer({
					...saved,
					...raw,
					key: newKey,
					enabled: saved.enabled,
					label: saved.label,
					scanned: saved.scanned,
					checkedAt: saved.checkedAt,
					unreachable: false,
					unreachableReason: '',
					items: saved.items
				});
				if (migrated) {
					containerTracker.delete(saved.key);
					containerTracker.set(newKey, migrated);
					changed = true;
				}
			}
		}
		if (changed) {
			const containers = [...containerTracker.values()];
			persist();
			publish({ containers });
		}
	}
	const passiveSubscription = mode === 'sell' && channel ? channel('/events').subscribe(state => {
		if (!state?.connected) {
			flushManualContainer();
			activeManual = null;
			lastAimed = null;
			lastShiftCheckKey = '';
			return;
		}
		syncShiftedContainers(state);
		if (service.active()) {
			clearTimeout(activeManual?.timer);
			activeManual = null;
			lastAimed = null;
			return;
		}
		if (state.screen?.gameplay) {
			if (activeManual) {
				flushManualContainer();
				activeManual = null;
			}
			const aimed = findAimedContainer(state);
			if (aimed) lastAimed = { container: aimed, session: state.session, at: Date.now() };
			else if (lastAimed && (lastAimed.session !== state.session || Date.now() - lastAimed.at > 1500)) lastAimed = null;
			return;
		}
		if (isManualContainerScreen(state)) {
			if (!activeManual || activeManual.session !== state.session || activeManual.generation !== state.screen.generation) {
				flushManualContainer();
				const aimed = findAimedContainer(state) || (lastAimed && lastAimed.session === state.session && Date.now() - lastAimed.at <= 1500 ? lastAimed.container : null);
				if (!aimed) { activeManual = null; return; }
				activeManual = { session: state.session, generation: state.screen.generation, container: aimed, lastHash: '', pendingState: null, timer: null };
			}
			const items = summarizeContainerSlots(state.screen.slots);
			const hash = JSON.stringify(items.map(i => [i.itemId, i.name, i.count, i.iconKey]));
			if (hash === activeManual.lastHash) return;
			activeManual.lastHash = hash;
			activeManual.pendingState = state;
			clearTimeout(activeManual.timer);
			activeManual.timer = setTimeout(flushManualContainer, 250);
			activeManual.timer.unref?.();
			return;
		}
		if (activeManual) {
			flushManualContainer();
			activeManual = null;
		}
	}) : null;
	return service;
}
