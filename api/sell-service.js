import { isDonutSmp } from '../shared/donutsmp.js';
import { orderMenus, deliveredOrder } from '../shared/orders.js';
import { defaultSellTiming, validateSellTiming } from '../shared/sell-timing.js';
import { randomUUID } from 'node:crypto';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, defaultSellForm, matchesAuctionItem, sameAuctionItem } from '../shared/auction.js';
import { runAutoSell } from './auto-sell.js';
import { supportsBridge } from '../shared/bridge.js';

export function createSellService({ bridge, channel, preferences, run = runAutoSell, mode = 'sell' }) {
	let job = { mode, collected: 0, collectionReason: '', id: null, version: 0, running: false, phase: 'idle', listed: 0, remaining: 0, slot: 0, error: '', target: null, form: { ...defaultSellForm }, price: null, timing: { ...defaultSellTiming }, countdown: null };
	const saved = preferences?.read();
	if (saved) {
		Object.assign(job, { target: saved.target, form: { ...defaultSellForm, ...saved.form }, timing: saved.timing });
		if (saved.lastJob) Object.assign(job, saved.lastJob, { version: saved.lastJob.version + 1, running: false, countdown: null });
	}
	let starting = false;
	let generation = 0;
	let controller;
	let finished = Promise.resolve();
	const listeners = new Set();
	const accepted = new Set();
	function snapshot() { const value = structuredClone(job); if (value.countdown) value.countdown.remainingMs = Math.max(0, value.countdown.endsAt - Date.now()); return value; }
	function publish(fields) { job = { ...job, ...fields, version: job.version + 1 }; for (const listener of [...listeners]) listener(snapshot()); }
	function publicError(message, status = 409) { const error = new Error(message); error.status = status; error.publicMessage = message; return error; }
	const service = {
		snapshot,
		active() { return starting || job.running; },
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); },
		async start(request, resumeFrom) {
			if (mode === 'collect' && request) request = { ...request, form: { price: '1', tax: 0, basis: 'before', stackSize: 1, autoCollect: false } };
			if (!request || typeof request.id !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(request.id) || !request.selection || typeof request.selection.itemId !== 'string' || typeof request.selection.name !== 'string' || !Array.isArray(request.selection.tooltip) || !request.selection.tooltip.every(line => typeof line === 'string') || !request.form) throw publicError('Invalid auto-sell request', 400);
			if (request.form.autoCollect !== undefined && typeof request.form.autoCollect !== 'boolean') throw publicError('autoCollect must be a boolean', 400);
			const hotbarMode = request.form.hotbarMode === undefined ? defaultSellForm.hotbarMode : request.form.hotbarMode;
			if (hotbarMode !== 'empty' && hotbarMode !== 'swap') throw publicError('Choose a hotbar mode', 400);
			const collectStackLimit = request.form.collectStackLimit === undefined ? defaultSellForm.collectStackLimit : request.form.collectStackLimit;
			if (!collectionSlotOptions.includes(collectStackLimit)) throw publicError('Choose 1, 9, 18, 27, or 36 collection slots, or fill inventory', 400);
			if (accepted.has(request.id)) { if (job.id === request.id) return snapshot(); throw publicError('Duplicate auto-sell start rejected'); }
			if (starting || job.running) throw publicError('Auto sell is already running');
			const restarting = request.restartJobId !== undefined;
			if (restarting && (mode !== 'sell' || request.restartJobId !== job.id || !['stopped', 'error'].includes(job.phase))) throw publicError('There is no stopped auto-sell job to replace');
			let pricing; let timing;
			try { timing = validateSellTiming(request.timing ?? defaultSellTiming); pricing = calculateAuctionPrice(request.form.price, request.form.tax, request.form.basis); }
			catch (error) { throw publicError(error.message, 400); }
			starting = true;
			const attempt = generation;
			try {
				const initial = await bridge('/state', 'GET');
				if (initial.status >= 400) throw publicError(initial.body.error || 'Could not read Minecraft state', initial.status);
				if (attempt !== generation) throw publicError('Auto-sell start was canceled');
				if (!isDonutSmp(initial.body)) throw publicError('Connect to DonutSMP to use Auto Sell or Orders.');
				if (!supportsBridge(initial.body, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen'])) throw publicError('Bridge API v1 with guarded inventory and commands is required');
				const source = mode === 'collect' ? initial.body.screen.title === orderMenus.own && initial.body.screen.slots.find(item => deliveredOrder(item, request.selection.itemId)) : initial.body.inventory.find(item => matchesAuctionItem(item, request.selection));
				if (resumeFrom && initial.body.session !== resumeFrom.session) throw publicError('The player session changed. Select the item again.');
				if (restarting && initial.body.session !== job.session) throw publicError('The player session changed. Enable controls before starting auto sell.');
				const fallback = resumeFrom?.target || (mode === 'sell' && request.form.autoCollect && job.target && sameAuctionItem(job.target, request.selection) ? job.target : null);
				const selected = source || fallback;
				if (!selected) throw publicError('The selected stack changed. Select it again.');
				if (!Number.isInteger(request.form.stackSize) || request.form.stackSize < 1 || request.form.stackSize > selected.maxStackSize) throw publicError('Choose a valid stack size', 400);
				const target = { ...selected, count: request.form.stackSize };
				if (initial.body.screen.carried.count && (!resumeFrom || !initial.body.screen.interactive || (mode === 'collect' ? initial.body.screen.carried.itemId !== target.itemId : !sameAuctionItem(initial.body.screen.carried, target)))) throw publicError('Place the carried stack before starting auto sell');
				const form = { price: request.form.price, tax: request.form.tax, basis: request.form.basis, stackSize: request.form.stackSize, hotbarMode, autoCollect: request.form.autoCollect === true, collectStackLimit };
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
				preferences?.save({ target, form, timing });
				controller = new AbortController();
				const activeController = controller;
				const session = initial.body.session;
				const epoch = initial.body.controlEpoch;
				let current = initial.body;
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
					}
				};
				accepted.add(request.id); if (accepted.size > 2048) accepted.delete(accepted.values().next().value);
				publish({ mode, collected: resumeFrom?.collected || 0, collectionReason: '', session: initial.body.session, timing, countdown: null, id: request.id, running: true, phase: 'opening', listed: resumeFrom?.listed || 0, remaining: countAuctionStacks(initial.body.inventory, target), credits: 0, slot: 0, error: '', target: structuredClone(target), form, price: pricing.listed });
				const result = snapshot();
				finished = Promise.resolve().then(async () => {
					try {
						await run({ initialCollected: resumeFrom?.collected || 0, mode, autoCollect: form.autoCollect, collectStackLimit, hotbarMode, timing, recoverCarried: Boolean(resumeFrom), initialListed: resumeFrom?.listed || 0, remote, target: structuredClone(target), price: pricing.listed, signal: activeController.signal, onProgress(progress) { if (!activeController.signal.aborted) publish(progress); } });
					} catch (error) {
						publish({ phase: error.name === 'AbortError' ? 'stopped' : 'error', error: error.message });
						if (!activeController.signal.aborted) {
							activeController.abort(error);
							if (current?.session === session) { try { await bridge('/stop', 'POST', {}); } catch { } }
						}
					} finally {
						upstream.close(); observers.clear(); publish({ running: false, countdown: null });
						const lastJob = ['stopped', 'error'].includes(job.phase) ? { id: job.id, version: job.version, session: job.session, phase: job.phase, listed: job.listed, remaining: job.remaining, error: job.error, collected: job.collected, collectionReason: job.collectionReason } : null;
						preferences?.save({ target: job.target, form: job.form, timing: job.timing, lastJob });
					}
				});
				return result;
			} finally { starting = false; }
		},
		async resume(request) {
			if (!request || request.jobId !== job.id || !job.target || !['stopped', 'error'].includes(job.phase) || starting || job.running) throw publicError('There is no stopped auto-sell job to resume');
			const previous = snapshot();
			return service.start({ id: request.id, selection: { itemId: previous.target.itemId, name: previous.target.name, tooltip: previous.target.tooltip }, form: previous.form, timing: request.timing ?? previous.timing }, previous);
		},
		cancel() { generation++; controller?.abort(); },
		async settled() { await finished; }
	};
	return service;
}
