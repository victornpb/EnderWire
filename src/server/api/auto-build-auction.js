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

export async function buyBuildMaterial({ read, dispatch, itemId, count, maxPrice, preferredQuantity = count, authorize, signal }) {
	if (!Number.isSafeInteger(maxPrice) || maxPrice < 1) throw new Error('Set a positive maximum auction purchase price for this material.');
	if (!Number.isInteger(count) || count < 1 || count > 99) throw new Error('Invalid minimum material quantity.');
	if (!Number.isInteger(preferredQuantity) || preferredQuantity < count || preferredQuantity > 99)
		throw new Error('Preferred auction quantity must be at least the missing quantity.');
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
	async function turnPage(state, step) {
		const page = auctionPage(state.screen);
		const slotNumber = step > 0 ? 53 : 45;
		const name = step > 0 ? 'Next page' : 'Previous page';
		const button = state.screen.slots.find(slot => !slot.playerInventory && slot.slot === slotNumber
			&& slot.itemId === 'minecraft:arrow' && slot.name === name && slot.fingerprint);
		if (!button) return null;
		await dispatch('container-input', guardedClick(state, button));
		const next = await waitFor(value => auctionPage(value.screen) === page + step, 'Auction page did not change.');
		ownedGeneration = next.screen.generation;
		return next;
	}

	try {
		await dispatch('command', { text: 'ah ' + auctionSearchText(itemId) });
		let search = await waitFor(state => auctionPage(state.screen) === 1 && state.screen.generation !== initial.screen.generation, 'Auction search did not open.');
		ownedGeneration = search.screen.generation;
		const candidates = [];
		const seenPages = new Set();
		for (let pageCount = 0; pageCount < 4 && search && !seenPages.has(auctionPage(search.screen)); pageCount++) {
			const page = auctionPage(search.screen);
			seenPages.add(page);
			for (const slot of search.screen.slots) {
				if (slot.itemId !== itemId || !slot.fingerprint) continue;
				let listing;
				try { listing = readAuctionListing(slot); } catch { continue; }
				if (!listing || listing.quantity < count || listing.quantity > preferredQuantity || !hasSpace(search, itemId, listing)) continue;
				const ceiling = listing.price + (listing.approximate ? listing.priceResolution : 0);
				if (ceiling <= maxPrice) candidates.push({ slot, listing, ceiling, page });
			}
			if (pageCount === 3) break;
			search = await turnPage(search, 1);
		}
		candidates.sort((a, b) => {
			const preferredA = Math.abs(a.listing.quantity - preferredQuantity);
			const preferredB = Math.abs(b.listing.quantity - preferredQuantity);
			return preferredA - preferredB || a.ceiling - b.ceiling || a.listing.quantity - b.listing.quantity;
		});
		const candidate = candidates[0];
		if (!candidate) throw new Error('No listing within the quantity and price limits was found on the first four auction pages.');
		search = await read();
		while (auctionPage(search.screen) > candidate.page) {
			search = await turnPage(search, -1);
			if (!search) throw new Error('Could not return to the selected auction page.');
		}
		if (auctionPage(search.screen) !== candidate.page) throw new Error('Auction page changed before purchase review.');
		const currentListing = search.screen.slots.find(slot => slot.slot === candidate.slot.slot
			&& slot.fingerprint === candidate.slot.fingerprint && slot.itemId === itemId);
		if (!currentListing) throw new Error('Auction listing changed before purchase review.');
		await dispatch('container-input', guardedClick(search, currentListing));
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
		const purchase = guardedClick(review, confirm[0], [
			expectValue(['screen', 'slots', product[0].slot, 'fingerprint'], product[0].fingerprint)
		]);
		await dispatch('container-input', authorize ? () => {
			if (!authorize({ quantity: candidate.listing.quantity, ceiling: candidate.ceiling }))
				throw new Error('The material auction rule changed before purchase.');
			return purchase;
		} : purchase);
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
