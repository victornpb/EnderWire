export function marketDistributions(rows) {
	const variants = new Map();
	for (const row of rows) {
		if (!variants.has(row.variant)) variants.set(row.variant, { variant: row.variant, name: row.name, itemId: row.itemId, details: row.details, scans: new Map() });
		const group = variants.get(row.variant);
		if (!group.scans.has(row.scanId)) group.scans.set(row.scanId, []);
		group.scans.get(row.scanId).push(row);
	}
	function distribution(sample, split = true) {
		const levels = new Map(); const sizes = new Map();
		let units = 0; let value = 0; let at = 0;
		for (const row of sample) {
			if (!levels.has(row.unitPrice)) levels.set(row.unitPrice, { price: row.unitPrice, units: 0, observations: 0 });
			const level = levels.get(row.unitPrice); level.units += row.quantity; level.observations++;
			if (split) { if (!sizes.has(row.quantity)) sizes.set(row.quantity, []); sizes.get(row.quantity).push(row); }
			units += row.quantity; value += row.price; at = Math.max(at, row.observedAt);
		}
		const prices = [...levels.values()].sort((a, b) => a.price - b.price);
		function quantile(fraction) {
			const target = Math.max(0, Math.ceil(sample.length * fraction) - 1); let seen = 0;
			for (const level of prices) { seen += level.observations; if (seen > target) return level.price; }
			return prices.at(-1).price;
		}
		let cumulative = 0; let lowMedian; let highMedian;
		for (const level of prices) { cumulative += level.units; if (lowMedian === undefined && cumulative > Math.floor((units - 1) / 2)) lowMedian = level.price; if (cumulative > Math.floor(units / 2)) { highMedian = level.price; break; } }
		return { levels: prices, units, value, observations: sample.length, at, min: prices[0].price, lower: quantile(0.25), upper: quantile(0.75), max: prices.at(-1).price, average: value / units, median: (lowMedian + highMedian) / 2, sizes: [...sizes].sort((a, b) => a[0] - b[0]).map(([quantity, records]) => ({ quantity, ...distribution(records, false) })) };
	}
	return [...variants.values()].map(group => {
		const scans = [...group.scans].map(([id, sample]) => ({ id, sample, at: sample.reduce((at, row) => Math.max(at, row.observedAt), 0) })).sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
		// A refreshed page can report the same slot repeatedly within one manual browsing session.
		const latestSlots = new Map();
		for (const row of scans[0].sample) { const key = row.page + ':' + row.slot; const previous = latestSlots.get(key); if (!previous || row.observedAt >= previous.observedAt) latestSlots.set(key, row); }
		const quantityTrends = new Map();
		for (const scan of scans) {
			const slots = new Map();
			for (const row of scan.sample) { const key = row.page + ':' + row.slot; const previous = slots.get(key); if (!previous || row.observedAt >= previous.observedAt) slots.set(key, row); }
			for (const size of distribution([...slots.values()]).sizes) {
				if (!quantityTrends.has(size.quantity)) quantityTrends.set(size.quantity, []);
				quantityTrends.get(size.quantity).push({ id: scan.id, at: size.at, observations: size.observations, median: size.median, min: size.min, max: size.max });
			}
		}
		return { variant: group.variant, name: group.name, itemId: group.itemId, details: group.details, scans: scans.length, quantityTrends: [...quantityTrends].map(([quantity, points]) => ({ quantity, scans: points.sort((a, b) => a.at - b.at) })), latest: distribution([...latestSlots.values()]), all: distribution(scans.flatMap(scan => scan.sample)) };
	});
}

export function distributionBins(levels, logarithmic = false, count = 16) {
	if (!levels.length) return [];
	const min = levels[0].price; const max = levels.at(-1).price;
	if (min === max) return [{ from: min, to: max, units: levels.reduce((sum, level) => sum + level.units, 0), observations: levels.reduce((sum, level) => sum + level.observations, 0) }];
	const transform = value => logarithmic ? Math.log(value) : value;
	const inverse = value => logarithmic ? Math.exp(value) : value;
	const start = transform(min); const step = (transform(max) - start) / count;
	const bins = Array.from({ length: count }, (_, index) => ({ from: inverse(start + index * step), to: inverse(start + (index + 1) * step), units: 0, observations: 0 }));
	for (const level of levels) { const bin = bins[Math.min(count - 1, Math.max(0, Math.floor((transform(level.price) - start) / step)))]; bin.units += level.units; bin.observations += level.observations; }
	return bins;
}


export function stackResaleEstimate(sizes, buyQuantity, sellQuantity, costs) {
	if (!Number.isFinite(costs) || costs < 0 || costs > 100) throw new Error('Resale costs must be between 0 and 100 percent');
	const buy = sizes.find(size => size.quantity === buyQuantity); const sell = sizes.find(size => size.quantity === sellQuantity);
	if (!buy || !sell || buyQuantity <= sellQuantity) return null;
	const listings = Math.floor(buyQuantity / sellQuantity); const remainder = buyQuantity % sellQuantity;
	const purchase = buy.min * buyQuantity; const gross = sell.median * sellQuantity * listings;
	const net = gross * (1 - costs / 100); const margin = net - purchase;
	return { purchase, gross, net, margin, percent: margin / purchase * 100, listings, remainder, buyUnit: buy.min, sellUnit: sell.median };
}
