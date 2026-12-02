import { matchesAuctionItem, matchesAuctionStack } from '../shared/auction.js';

export async function planStackAssembly(inventory, target, { signal } = {}) {
	const capacity = target.maxStackSize;
	if (!Number.isInteger(capacity) || !Number.isInteger(target.count) || target.count < 1 || target.count > capacity) throw new Error('Invalid stack capacity');
	const parts = inventory.filter(item => matchesAuctionItem(item, target) && !matchesAuctionStack(item, target));
	const working = inventory.filter(item => parts.includes(item) || item.index >= 0 && item.index < 36 && !item.count);
	const total = parts.reduce((sum, item) => sum + item.count, 0);
	if (total < target.count) return null;
	if (total - target.count > (working.length - 1) * capacity) throw new Error('A free inventory slot is needed for this listing size');
	let bestPlan = null;
	const predicted = inventory.map(item => ({ ...item }));
	const seed = [];
	for (let round = 0; round < 36; round++) {
		signal?.throwIfAborted();
		const next = seedPlan(predicted, target);
		if (!next?.length) break;
		seed.push(...next);
		for (const step of next) Object.assign(predicted.find(item => item.index === step.index), target, { index: step.index, count: step.countAfter });
		if (working.some(item => predicted.find(entry => entry.index === item.index).count === target.count)) { bestPlan = seed; break; }
	}
	// A complete transfer needs a pickup and a placement; an existing carried pile has paid for its pickup.
	function heuristic(counts, cursor) {
		if (!cursor && counts.includes(target.count)) return 0;
		const available = cursor ? [...counts, cursor] : counts;
		let sum = 0; let piles = 0;
		for (const count of available.filter(Boolean).sort((a, b) => b - a)) { sum += count; piles++; if (sum >= target.count) break; }
		return Math.max(cursor ? 1 : 2, 2 * (piles - 1) - (cursor ? 1 : 0));
	}
	function priority(a, b) { return a.f - b.f || b.g - a.g; }
	const queue = [];
	function push(node) {
		let index = queue.length; queue.push(node);
		while (index) { const parent = (index - 1) >> 1; if (priority(queue[parent], node) <= 0) break; queue[index] = queue[parent]; index = parent; }
		queue[index] = node;
	}
	function pop() {
		const result = queue[0]; const last = queue.pop();
		if (queue.length) {
			let index = 0;
			while (true) {
				let child = index * 2 + 1; if (child >= queue.length) break;
				if (child + 1 < queue.length && priority(queue[child + 1], queue[child]) < 0) child++;
				if (priority(last, queue[child]) <= 0) break;
				queue[index] = queue[child]; index = child;
			}
			queue[index] = last;
		}
		return result;
	}
	function key(counts, cursor) { return counts.join(',') + ':' + cursor; }
	function concrete(node) {
		const path = [];
		for (let step = node; step.parent; step = step.parent) path.push(step.move);
		const counts = new Map(working.map(item => [item.index, item.count]));
		return path.reverse().map(move => {
			const index = working.find(item => counts.get(item.index) === move.countBefore).index;
			counts.set(index, move.countAfter);
			return { ...move, index };
		});
	}
	// Equal-count piles are interchangeable for pickup/place moves, so slot permutations share one search state.
	const counts = working.map(item => item.count).sort((a, b) => a - b);
	const initial = { counts, cursor: 0, g: 0, f: heuristic(counts, 0), parent: null };
	push(initial);
	const visited = new Map([[key(counts, 0), 0]]);
	let expanded = 0;
	while (queue.length) {
		signal?.throwIfAborted();
		const current = pop();
		if (bestPlan && current.f >= bestPlan.length) break;
		if (visited.get(key(current.counts, current.cursor)) !== current.g) continue;
		for (let slot = 0; slot < current.counts.length; slot++) {
			if (slot && current.counts[slot] === current.counts[slot - 1]) continue;
			const before = current.counts[slot];
			for (const button of [0, 1]) {
				const amount = !current.cursor ? button ? Math.ceil(before / 2) : before : Math.min(current.cursor, capacity - before, button ? 1 : current.cursor);
				if (!amount) continue;
				const count = before + (current.cursor ? amount : -amount);
				const cursor = current.cursor + (current.cursor ? -amount : amount);
				const next = [...current.counts]; next[slot] = count; next.sort((a, b) => a - b);
				const g = current.g + 1; const f = g + heuristic(next, cursor);
				if (bestPlan && f >= bestPlan.length) continue;
				const stateKey = key(next, cursor);
				if (visited.has(stateKey) && visited.get(stateKey) <= g) continue;
				visited.set(stateKey, g);
				const node = { counts: next, cursor, g, f, parent: current, move: { button, countBefore: before, cursorBefore: current.cursor, countAfter: count, cursorAfter: cursor } };
				if (!cursor && next.includes(target.count)) bestPlan = concrete(node);
				else push(node);
			}
		}
		if (++expanded % 1024 === 0) await new Promise(resolve => setImmediate(resolve));
	}
	if (!bestPlan) throw new Error('No click sequence can form this listing size in the available slots');
	return bestPlan;

	function seedPlan(inventory, target) {
		const capacity = target.maxStackSize;
		if (!Number.isInteger(capacity) || !Number.isInteger(target.count) || target.count < 1 || target.count > capacity) throw new Error('Invalid stack capacity');
		const parts = inventory.filter(item => matchesAuctionItem(item, target) && !matchesAuctionStack(item, target)).sort((a, b) => b.count - a.count || a.index - b.index);
		if (parts.reduce((sum, item) => sum + item.count, 0) < target.count) return null;
		const empty = inventory.filter(item => item.index >= 0 && item.index < 36 && !item.count);
		function pickup(count, cursor, button) {
			if (!cursor) { const taken = button ? Math.ceil(count / 2) : count; return [count - taken, taken]; }
			const placed = Math.min(cursor, capacity - count, button ? 1 : cursor);
			return [count + placed, cursor - placed];
		}
		function build(actions) {
			const counts = new Map(inventory.map(item => [item.index, item.count]));
			let cursor = 0;
			return actions.map(({ index, button }) => {
				const countBefore = counts.get(index); const cursorBefore = cursor;
				const result = pickup(countBefore, cursor, button);
				counts.set(index, result[0]); cursor = result[1];
				return { index, button, countBefore, cursorBefore, countAfter: result[0], cursorAfter: cursor };
			});
		}
		function merge(destination, source) {
			const actions = [{ index: source.index, button: 0 }, { index: destination.index, button: 0 }];
			if (source.count + destination.count > capacity) actions.push({ index: source.index, button: 0 });
			return build(actions);
		}
		if (target.count === capacity) {
			for (let left = 0; left < parts.length; left++) {
				for (let right = left + 1; right < parts.length; right++) {
					if (parts[left].count + parts[right].count === capacity) return merge(parts[left], parts[right]);
				}
			}
			// A left-click fills to the native stack limit and keeps the overflow on the cursor.
			return merge(parts[0], parts[1]);
		}
		const half = parts.find(item => Math.floor(item.count / 2) === target.count || Math.ceil(item.count / 2) === target.count);
		if (half && empty.length) return build([{ index: half.index, button: 1 }, { index: empty[0].index, button: 0 }]);
		const sums = Array(target.count + 1).fill(null); sums[0] = [];
		for (const item of parts) {
			for (let sum = target.count; sum >= item.count; sum--) {
				const previous = sums[sum - item.count];
				if (previous && (!sums[sum] || previous.length + 1 < sums[sum].length)) sums[sum] = [...previous, item];
			}
		}
		const exact = sums[target.count];
		if (exact) {
			const actions = [];
			for (const source of exact.slice(1)) actions.push({ index: source.index, button: 0 }, { index: exact[0].index, button: 0 });
			return build(actions);
		}
		const larger = parts.filter(item => item.count > target.count).sort((a, b) => {
			const aHalf = Math.ceil(a.count / 2) === target.count || Math.floor(a.count / 2) === target.count;
			const bHalf = Math.ceil(b.count / 2) === target.count || Math.floor(b.count / 2) === target.count;
			return Number(bHalf) - Number(aHalf) || a.count - b.count;
		});
		const pool = larger.length ? [larger[0]] : parts.slice(0, 2);
		if (pool.reduce((sum, item) => sum + item.count, 0) < target.count) return merge(parts[0], parts[1]);
		for (const item of empty) { if (pool.length === 3) break; pool.push(item); }
		for (const item of parts) { if (pool.length === 3) break; if (!pool.includes(item)) pool.push(item); }
		const nodes = [{ counts: pool.map(item => item.count), cursor: 0, parent: -1 }];
		const seen = new Set([nodes[0].counts.join(',') + ':0']);
		// Search a small working set; each edge is one real click, so breadth-first search favours fewer clicks.
		for (let head = 0; head < nodes.length && nodes.length < 40000; head++) {
			const current = nodes[head];
			for (let slot = 0; slot < pool.length; slot++) {
				for (const button of [0, 1]) {
					const [count, cursor] = pickup(current.counts[slot], current.cursor, button);
					if (count === current.counts[slot] && cursor === current.cursor) continue;
					const counts = [...current.counts]; counts[slot] = count;
					const key = counts.join(',') + ':' + cursor;
					if (seen.has(key)) continue;
					seen.add(key);
					const node = { counts, cursor, parent: head, slot, button };
					nodes.push(node);
					if (!cursor && counts.includes(target.count)) {
						const actions = [];
						for (let step = node; step.parent >= 0; step = nodes[step.parent]) actions.push({ index: pool[step.slot].index, button: step.button });
						return build(actions.reverse());
					}
				}
			}
		}
		// If the bounded search cannot finish, consolidate existing piles before planning again.
		if (parts.length > 1 && parts[0].count + parts[1].count <= target.count) return merge(parts[0], parts[1]);
		return null;
	}
}
