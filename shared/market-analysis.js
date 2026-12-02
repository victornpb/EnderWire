export function priceStats(values) {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	function percentile(fraction) { const position = (sorted.length - 1) * fraction; const low = Math.floor(position); return sorted[low] + (sorted[Math.ceil(position)] - sorted[low]) * (position - low); }
	return { min: sorted[0], lower: percentile(0.25), median: percentile(0.5), upper: percentile(0.75), max: sorted.at(-1) };
}

export function summarizeMarket(rows) {
	const variants = new Map();
	function lowBulkMedian(prices) {
		const sorted = [...prices].sort((a, b) => a - b);
		return priceStats(sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 2)))).median;
	}
	for (const row of rows) {
		if (!variants.has(row.variant)) variants.set(row.variant, { variant: row.variant, name: row.name, itemId: row.itemId, details: row.details, iconUrl: row.iconUrl, observations: 0, quantities: new Set(), latestAt: 0, scans: new Map() });
		const group = variants.get(row.variant); group.iconUrl ||= row.iconUrl; group.observations++; group.quantities.add(row.quantity); group.latestAt = Math.max(group.latestAt, row.observedAt);
		if (!group.scans.has(row.scanId)) group.scans.set(row.scanId, { id: row.scanId, at: row.observedAt, prices: [], stackPrices: [] });
		const scan = group.scans.get(row.scanId); scan.at = Math.max(scan.at, row.observedAt); scan.prices.push(row.unitPrice); scan.stackPrices.push(row.price);
	}
	return [...variants.values()].map(group => {
		const scans = [...group.scans.values()].map(scan => ({ id: scan.id, at: scan.at, observations: scan.prices.length, ...priceStats(scan.prices), minStack: Math.min(...scan.stackPrices), bulkMedian: lowBulkMedian(scan.prices), bulkStackMedian: lowBulkMedian(scan.stackPrices) })).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
		const prior = priceStats(scans.slice(0, -1).map(scan => scan.median));
		const priorBulk = priceStats(scans.slice(0, -1).map(scan => scan.bulkMedian));
		const priorBulkStack = priceStats(scans.slice(0, -1).map(scan => scan.bulkStackMedian));
		const current = scans.at(-1);
		return { ...group, quantities: [...group.quantities].sort((a, b) => a - b), scanCount: scans.length, scans: scans.slice(-100), current, baseline: prior?.median ?? null, discount: prior ? (1 - current.min / prior.median) * 100 : null, bulkBaseline: priorBulk?.median ?? null, bulkIncrease: priorBulk ? (current.bulkMedian / priorBulk.median - 1) * 100 : null, bulkStackBaseline: priorBulkStack?.median ?? null, bulkStackIncrease: priorBulkStack ? (current.bulkStackMedian / priorBulkStack.median - 1) * 100 : null };
	});
}

export function marketDeal(row, group, fee) {
	const prior = group?.scans.filter(scan => scan.id !== row.scanId && scan.at < row.observedAt);
	const stats = priceStats(prior?.map(scan => scan.median) || []);
	if (!stats) return null;
	const resale = stats.median * row.quantity;
	const net = resale * (1 - fee / 100);
	return { baseline: stats.median, scans: prior.length, discount: (1 - row.unitPrice / stats.median) * 100, margin: net - row.price, resale };
}

export function groupMarketRows(rows) {
	const groups = new Map();
	for (const row of rows) {
		const key = JSON.stringify([row.scanId, row.variant, row.quantity, row.priceCents]);
		if (!groups.has(key)) groups.set(key, { ...row, occurrences: 0 });
		const group = groups.get(key); group.occurrences++; group.observedAt = Math.max(group.observedAt, row.observedAt);
	}
	return [...groups.values()];
}
