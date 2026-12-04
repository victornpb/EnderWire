import { isDonutSmp } from '../shared/donutsmp.js';
import { randomUUID } from 'node:crypto';
import { auctionPage } from '../shared/market.js';
import { recordMarketPage } from './market-listing.js';

export function createMarketRecorder({ channel, store, isScanning, onStatus = () => {}, settleMs = 350 }) {
	let pending; let timer; let visit; let lastKey; let ignoredKey; let session;
	const status = { pages: 0, observed: 0, lastAt: null, error: '' };
	function save() {
		clearTimeout(timer); timer = undefined;
		if (!pending || isScanning()) { pending = undefined; return; }
		const { state, key } = pending; pending = undefined;
		if (key === lastKey || key === ignoredKey) return;
		try {
			if (!visit) { visit = randomUUID(); store.scan({ type: 'start', scanId: visit, source: 'manual', observedAt: Date.now(), session: state.session, form: null }); }
			const rows = recordMarketPage(state, store, { scanId: visit, source: 'manual' });
			if (!rows.length) return;
			lastKey = key; status.pages++; status.observed += rows.length; status.lastAt = Date.now(); status.error = ''; onStatus({ ...status });
		} catch (error) { lastKey = key; status.error = error.message; onStatus({ ...status }); }
	}
	function finish() {
		save();
		if (visit) { try { store.scan({ type: 'finish', scanId: visit, source: 'manual', observedAt: Date.now() }); } catch (error) { status.error = error.message; onStatus({ ...status }); } }
		visit = undefined; lastKey = undefined;
	}
	const subscription = channel('/events').subscribe(state => {
		if (!isDonutSmp(state) || auctionPage(state.screen) === null) { finish(); session = undefined; ignoredKey = undefined; return; }
		store.cachePageIcons(state);
		if (session && session !== state.session) finish();
		session = state.session;
		// Icons, chat, cursor motion and player statistics cannot create another price observation.
		const key = JSON.stringify([state.session, state.screen.generation, state.screen.title, state.screen.slots.filter(item => !item.playerInventory && item.slot < 45 && item.count).map(item => [item.slot, item.itemId, item.count, item.fingerprint])]);
		if (isScanning()) { pending = undefined; clearTimeout(timer); finish(); ignoredKey = key; return; }
		if (key === lastKey || key === ignoredKey) return;
		if (pending?.key === key) { pending.state = state; return; }
		if (pending && (pending.state.screen.generation !== state.screen.generation || pending.state.screen.title !== state.screen.title)) save();
		clearTimeout(timer); pending = { key, state }; timer = setTimeout(save, settleMs); timer.unref?.();
	});
	return { close() { subscription.close(); finish(); clearTimeout(timer); } };
}
