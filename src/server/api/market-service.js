import { isDonutSmp } from '../shared/donutsmp.js';
import { randomUUID } from 'node:crypto';
import { defaultSellTiming, validateSellTiming } from '../shared/sell-timing.js';
import { auctionPage, auctionSearchText, auctionSorts, validateMarketForm, marketMatches } from '../shared/market.js';
import { supportsBridge, expectValue } from '../shared/bridge.js';
import { delay } from '../shared/async.js';
import { recordMarketPage, auctionSorting } from './market-listing.js';
import { createMarketStore } from './market-store.js';

export function createMarketService({ bridge, channel, store = createMarketStore(), sleep = delay, random = Math.random }) {
	let job = { capture: { pages: 0, observed: 0, lastAt: null, error: '' }, id: null, version: 0, phase: 'idle', running: false, page: 0, observed: 0, results: [], error: '', reason: '', countdown: null, form: { query: '', pages: 3, stackSize: null, details: '', auctionSort: 'lowest-price' }, actualSort: '', startedAt: null, finishedAt: null };
	const saved = store.latest();
	if (saved) job = { ...job, ...saved, running: false, countdown: null, phase: saved.running ? 'stopped' : saved.phase, version: saved.version + 1 };
	let starting = false; let generation = 0; let controller; let finished = Promise.resolve();
	const accepted = new Set(); const listeners = new Set();
	function snapshot() { const value = structuredClone(job); if (value.countdown) value.countdown.remainingMs = Math.max(0, value.countdown.endsAt - Date.now()); return value; }
	function publish(fields) { job = { ...job, ...fields, version: job.version + 1 }; for (const listener of listeners) listener(snapshot()); }
	function error(message, status = 409) { return Object.assign(new Error(message), { status, publicMessage: message }); }
	return {
		snapshot,
		captureStatus(value) { publish({ capture: value }); try { store.save(snapshot()); } catch (error) { publish({ capture: { ...value, error: error.message } }); } },
		active() { return starting || job.running; },
		subscribe(listener) { listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); },
		cancel() { generation++; controller?.abort(); },
		async settled() { await finished; },
		catalog: request => store.catalog(request),
		history: request => store.history(request),
		icon: hash => store.readIcon(hash),
		async start(request) {
			if (!request || typeof request.id !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(request.id)) throw error('Invalid market request', 400);
			if (accepted.has(request.id)) { if (job.id === request.id) return snapshot(); throw error('Duplicate market search rejected'); }
			if (starting || job.running) throw error('A market search is already running');
			let form; let timing;
			try { form = validateMarketForm(request.form); timing = validateSellTiming(request.timing ?? defaultSellTiming); } catch (cause) { throw error(cause.message, 400); }
			starting = true; const attempt = generation;
			try {
				const response = await bridge('/state', 'GET');
				if (response.status >= 400) throw error('Could not read Minecraft state');
				const initial = response.body;
				if (attempt !== generation) throw error('Market search was canceled');
				if (!isDonutSmp(initial)) throw error('Connect to DonutSMP to use the Market.');
				if (!initial.enabled) throw error('Enable controls before searching the market');
				if (initial.screen.carried.count) throw error('Place the carried stack before searching the market');
				if (!supportsBridge(initial, ['command', 'container-input', 'close-screen'])) throw error('The current bridge does not support market browsing');
				controller = new AbortController(); const activeController = controller; const signal = activeController.signal;
				let current = initial; let failure; let revision = 0; const wake = new Set();
				function observe(state) {
					if (state && current && state.session === current.session && state.sequence < current.sequence) return;
					current = state; revision++;
					if (!isDonutSmp(state) || !state.enabled || state.session !== initial.session || state.controlEpoch !== initial.controlEpoch) failure = new Error('Market search stopped: connection or controls changed');
					if (!isDonutSmp(state)) activeController.abort(failure);
					for (const resolve of [...wake]) resolve();
				}
				function read() { signal.throwIfAborted(); if (failure) throw failure; if (current.screen.carried.count) throw new Error('Market search stopped: an item is on the cursor'); return current; }
				async function waitFor(predicate, message) {
					const deadline = Date.now() + timing.responseTimeoutMs;
					while (true) {
						const before = revision; const state = read(); if (predicate(state)) return state;
						if (Date.now() >= deadline) throw new Error(message);
						await new Promise((resolve, reject) => {
							function cleanup() { clearTimeout(timer); wake.delete(notify); signal.removeEventListener('abort', abort); }
							function notify() { cleanup(); resolve(); }
							function abort() { cleanup(); reject(signal.reason); }
							const timer = setTimeout(() => { cleanup(); reject(new Error(message)); }, Math.max(0, deadline - Date.now()));
							wake.add(notify); signal.addEventListener('abort', abort, { once: true });
							if (signal.aborted) abort(); else if (revision !== before) notify();
						});
					}
				}
				async function dispatch(action, fields = {}, timingKind) {
					const kind = timingKind || (action === 'container-input' ? 'navigation' : action === 'close-screen' ? 'close' : action === 'command' ? 'command' : 'container');
					const ms = timing[kind + 'Ms'] + Math.floor(random() * (timing[kind + 'JitterMs'] + 1));
					publish({ countdown: { kind, durationMs: ms, endsAt: Date.now() + ms } });
					try { await sleep(ms, signal); signal.throwIfAborted(); } finally { publish({ countdown: null }); }
					const state = read();
					const result = await bridge('/action', 'POST', { ...fields, action, id: randomUUID(), session: state.session, controlEpoch: state.controlEpoch, revision: state.revision });
					if (result.status >= 400) throw new Error(result.body.error || 'Auction navigation failed');
					if (result.body.state) observe(result.body.state);
					if (kind === 'command' || kind === 'container') {
						const settleMs = timing.containerMs + Math.floor(random() * (timing.containerJitterMs + 1));
						publish({ countdown: { kind: 'container', durationMs: settleMs, endsAt: Date.now() + settleMs } });
						try { await sleep(settleMs, signal); signal.throwIfAborted(); } finally { publish({ countdown: null }); }
					}
				}
				async function press(state, item) {
					if (!item) throw new Error('Auction navigation button is unavailable');
					await dispatch('container-input', { expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'title'], state.screen.title), expectValue(['screen', 'carried', 'count'], 0), expectValue(['screen', 'slots', item.slot, 'fingerprint'], item.fingerprint)], clicks: [{ slot: item.slot, input: 'PICKUP', button: 0 }] });
				}
				const upstream = channel('/events').subscribe(observe);
				accepted.add(request.id); if (accepted.size > 2048) accepted.delete(accepted.values().next().value);
				publish({ id: request.id, running: true, phase: 'opening', page: 0, observed: 0, results: [], error: '', reason: '', form, actualSort: '', startedAt: Date.now(), finishedAt: null, countdown: null });
				store.scan({ type: 'start', scanId: job.id, observedAt: job.startedAt, form }); store.save(snapshot());
				const result = snapshot();
				finished = Promise.resolve().then(async () => {
					try {
						let state = read();
						if (state.screen.interactive) await dispatch('close-screen'); else if (state.paused) await dispatch('resume-game');
						const search = auctionSearchText(form.query);
						await dispatch('command', { text: 'ah ' + search });
						state = await waitFor(next => auctionPage(next.screen) === 1, 'Auction search did not open');
						publish({ phase: 'sorting' });
						for (let clicks = 0; clicks < auctionSorts.length; clicks++) {
							const currentSort = auctionSorting(state.screen);
							publish({ actualSort: currentSort.sort });
							if (currentSort.sort === form.auctionSort) break;
							await press(state, currentSort.button);
							state = await waitFor(next => auctionPage(next.screen) === 1 && auctionSorting(next.screen).sort !== currentSort.sort, 'Auction sorting did not change');
						}
						if (auctionSorting(state.screen).sort !== form.auctionSort) throw new Error('Could not select the requested auction sorting');
						publish({ actualSort: form.auctionSort, phase: 'scanning' });
						for (let page = 1; page <= form.pages; page++) {
							state = read();
							if (auctionPage(state.screen) !== page || auctionSorting(state.screen).sort !== form.auctionSort) throw new Error('Auction page or sorting changed during the scan');
							const rows = recordMarketPage(state, store, { scanId: job.id, source: 'search' });
							publish({ page, observed: job.observed + rows.length, results: [...job.results, ...rows.filter(row => marketMatches(row, form))] }); store.save(snapshot());
							if (!rows.length) { publish({ reason: 'end' }); break; }
							if (page === form.pages) { publish({ reason: 'page-limit' }); break; }
							const next = state.screen.slots.find(item => !item.playerInventory && item.slot === 53 && item.itemId === 'minecraft:arrow' && item.name === 'Next page');
							if (!next) { publish({ reason: 'end' }); break; }
							await press(state, next);
							const timeout = 'The auction next-page button did not advance';
							try { state = await waitFor(nextState => {
								const actual = auctionPage(nextState.screen); if (actual === null || actual !== page && actual !== page + 1) throw new Error('Unexpected auction menu opened');
								return actual === page + 1;
							}, timeout); } catch (cause) { if (cause.message !== timeout) throw cause; publish({ reason: 'end' }); break; }
						}
						state = read(); if (auctionPage(state.screen) !== null) await dispatch('close-screen');
						publish({ phase: 'complete' });
					} catch (cause) { publish({ phase: cause.name === 'AbortError' ? 'stopped' : 'error', error: cause.name === 'AbortError' ? '' : cause.message }); }
					finally {
						upstream.close(); wake.clear(); publish({ running: false, countdown: null, finishedAt: Date.now() });
						store.scan({ type: 'finish', scanId: job.id, observedAt: job.finishedAt, phase: job.phase, pages: job.page, observed: job.observed, matched: job.results.length, error: job.error }); store.save(snapshot());
					}
				});
				return result;
			} finally { starting = false; }
		}
	};
}
