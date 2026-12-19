import { delay } from '../shared/async.js';
import { expectValue } from '../shared/bridge.js';
import { isDonutSmp } from '../shared/donutsmp.js';
import { auctionPage, auctionSearchText, readAuctionListing } from '../shared/market.js';

function guardedClick(state, slot, extra = []) {
	const { screen } = state;
	return {
		expect: [
			expectValue(['screen', 'generation'], screen.generation),
			expectValue(['screen', 'title'], screen.title),
			expectValue(['screen', 'stateId'], screen.stateId),
			expectValue(['screen', 'carried', 'count'], 0),
			expectValue(['screen', 'slots', slot.slot, 'fingerprint'], slot.fingerprint),
			...extra
		],
		clicks: [{ slot: slot.slot, input: 'PICKUP', button: 0 }]
	};
}

function inventoryCount(state, itemId) {
	return state.inventory.filter(slot => slot.index >= 0 && slot.index < 36 && slot.itemId === itemId)
		.reduce((sum, slot) => sum + slot.count, 0);
}

function hasSpace(state, itemId, listing) {
	const slots = state.inventory.filter(slot => slot.index >= 0 && slot.index < 36);
	return slots.some(slot => !slot.count || slot.itemId === itemId && slot.count + listing.quantity <= slot.maxStackSize);
}

export async function buyBuildMaterial({ read, dispatch, itemId, count, maxPrice, signal }) {
	if (!Number.isSafeInteger(maxPrice) || maxPrice < 1) throw new Error('Set a maximum auction purchase price before enabling purchases.');
	if (!/^minecraft:[a-z0-9_]+$/.test(itemId)) throw new Error('Auction search requires a vanilla material.');
	const initial = await read();
	if (!isDonutSmp(initial)) throw new Error('Auction purchases are available on DonutSMP.');
	if (!initial.screen.gameplay || initial.screen.carried.count) throw new Error('Close the current menu before buying materials.');
	const before = inventoryCount(initial, itemId);
	let ownedGeneration;
	async function waitFor(predicate, message) {
		const deadline = Date.now() + 8000;
		while (Date.now() < deadline) {
			signal?.throwIfAborted();
			const state = await read();
			if (predicate(state)) return state;
			await delay(150, signal);
		}
		throw new Error(message);
	}
	try {
		await dispatch('command', { text: 'ah ' + auctionSearchText(itemId) });
		const search = await waitFor(state => auctionPage(state.screen) === 1 && state.screen.generation !== initial.screen.generation, 'Auction search did not open.');
		ownedGeneration = search.screen.generation;
		const candidates = [];
		for (const slot of search.screen.slots) {
			if (slot.itemId !== itemId || !slot.fingerprint) continue;
			let listing;
			try { listing = readAuctionListing(slot); } catch { continue; }
			if (!listing || listing.quantity < count || !hasSpace(search, itemId, listing)) continue;
			const ceiling = listing.price + (listing.approximate ? listing.priceResolution : 0);
			if (ceiling <= maxPrice) candidates.push({ slot, listing, ceiling });
		}
		candidates.sort((a, b) => a.ceiling - b.ceiling || a.listing.quantity - b.listing.quantity);
		const candidate = candidates[0];
		if (!candidate) throw new Error('No listing on the first auction page has enough material within the price cap and available inventory space.');
		await dispatch('container-input', guardedClick(search, candidate.slot));
		const review = await waitFor(state => state.screen.interactive && state.screen.title === 'Confirm Purchase'
			&& state.screen.generation !== ownedGeneration, 'The auction purchase confirmation did not open.');
		ownedGeneration = review.screen.generation;
		const confirm = review.screen.slots.filter(slot => !slot.playerInventory && slot.itemId === 'minecraft:lime_stained_glass_pane'
			&& slot.name === 'Confirm' && slot.count === 1 && slot.fingerprint);
		const product = review.screen.slots.filter(slot => !slot.playerInventory && slot.itemId === itemId
			&& slot.count === candidate.listing.quantity && slot.name === candidate.slot.name && slot.fingerprint);
		if (confirm.length !== 1 || product.length !== 1 || !hasSpace(review, itemId, candidate.listing))
			throw new Error('Could not verify the auction confirmation and inventory space.');
		const prices = product[0].tooltip.filter(line => /^Price:\s*\$/i.test(line));
		if (prices.length !== 1) throw new Error('Could not verify the auction confirmation price.');
		const price = readAuctionListing({ ...product[0], slot: 0, tooltip: [prices[0].replace(/^Price:\s*\$\s*/i, '$ ')] });
		if (price.price !== candidate.listing.price
			|| price.price + (price.approximate ? price.priceResolution : 0) > maxPrice)
			throw new Error('The auction confirmation price changed.');
		await dispatch('container-input', guardedClick(review, confirm[0], [
			expectValue(['screen', 'slots', product[0].slot, 'fingerprint'], product[0].fingerprint)
		]));
		const result = await waitFor(state => inventoryCount(state, itemId) >= before + candidate.listing.quantity,
			'Auction delivery could not be verified. Check inventory before restarting.');
		if (auctionPage(result.screen) !== null) ownedGeneration = result.screen.generation;
	} finally {
		if (ownedGeneration !== undefined && !signal?.aborted) {
			const state = await read();
			if (state.screen.interactive && state.screen.generation === ownedGeneration && !state.screen.carried.count)
				await dispatch('close-screen', { expect: [expectValue(['screen', 'generation'], ownedGeneration)] });
		}
	}
}
