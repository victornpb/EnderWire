import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, fsyncSync, createReadStream, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { marketDistributions } from '../shared/market-distribution.js';
import { summarizeMarket } from '../shared/market-analysis.js';
import { marketMatches, marketVariantKey } from '../shared/market.js';

export function createMarketStore(directory, cacheDirectory = directory && join(directory, 'icons')) {
	const memory = []; let latest = null; let itemIcons = {}; const cachedIconUrls = new Map();
	if (directory) { mkdirSync(directory, { recursive: true }); mkdirSync(cacheDirectory, { recursive: true }); if (existsSync(join(directory, 'latest.json'))) latest = JSON.parse(readFileSync(join(directory, 'latest.json'), 'utf8')); if (existsSync(join(directory, 'item-icons.json'))) itemIcons = JSON.parse(readFileSync(join(directory, 'item-icons.json'), 'utf8')); }
	function append(file, value) {
		if (!directory) { if (file === 'observations.jsonl') memory.push(...value); return; }
		const fd = openSync(join(directory, file), 'a');
		try { appendFileSync(fd, (Array.isArray(value) ? value : [value]).map(row => JSON.stringify(row)).join('\n') + '\n'); fsyncSync(fd); }
		finally { closeSync(fd); }
	}
	async function* records() {
		if (!directory) { yield* memory; return; }
		const file = join(directory, 'observations.jsonl'); if (!existsSync(file)) return;
		const size = statSync(file).size; if (!size) return;
		const lines = createInterface({ input: createReadStream(file, { end: size - 1 }), crlfDelay: Infinity });
		try { for await (const line of lines) if (line) yield JSON.parse(line); } finally { lines.close(); }
	}
	return {
		latest() { return structuredClone(latest); },
		save(snapshot) {
			if (directory) { writeFileSync(join(directory, 'latest.json.tmp'), JSON.stringify(snapshot) + '\n'); renameSync(join(directory, 'latest.json.tmp'), join(directory, 'latest.json')); }
			latest = structuredClone(snapshot);
		},
		scan(event) { append('scans.jsonl', { schema: 1, ...event }); },
		add(rows) { if (rows.length) append('observations.jsonl', rows); },
		icon(data) {
			if (!directory || typeof data !== 'string' || !data.startsWith('data:image/png;base64,')) return '';
			const bytes = Buffer.from(data.slice(22), 'base64'); const hash = createHash('sha256').update(bytes).digest('hex');
			const file = join(cacheDirectory, hash + '.png'); if (!existsSync(file)) writeFileSync(file, bytes);
			return '/api/market/icons/' + hash + '.png';
		},
		cachePageIcons(state) {
			if (!state?.screen?.interactive || !Array.isArray(state.screen.slots) || !/^Auction \(Page \d+\)$/.test(state.screen.title)) return;
			let changed = false;
			for (const item of state.screen.slots) {
				if (item.playerInventory || item.slot >= 45 || !item.count || !item.itemId || !item.iconKey) continue;
				let iconUrl = cachedIconUrls.get(item.iconKey);
				if (!iconUrl) { iconUrl = this.icon(state.icons?.[item.iconKey]); if (iconUrl) cachedIconUrls.set(item.iconKey, iconUrl); }
				if (iconUrl && itemIcons[item.itemId] !== iconUrl) { itemIcons[item.itemId] = iconUrl; changed = true; }
			}
			if (changed && directory) { writeFileSync(join(directory, 'item-icons.json.tmp'), JSON.stringify(itemIcons) + '\n'); renameSync(join(directory, 'item-icons.json.tmp'), join(directory, 'item-icons.json')); }
		},
		readIcon(hash) { if (!directory || !/^[a-f0-9]{64}$/.test(hash)) return null; const file = join(cacheDirectory, hash + '.png'); return existsSync(file) ? readFileSync(file) : null; },
		async catalog(request) {
			if (request?.variants !== undefined) {
				if (!Array.isArray(request.variants) || request.variants.length > 45 || request.variants.some(key => typeof key !== 'string' || !key)) throw new Error('Invalid market variants');
				const variants = new Set(request.variants);
				const rows = [];
				for await (const row of records()) if (variants.has(marketVariantKey(row))) rows.push(row);
				return { stats: summarizeMarket(rows).map(group => {
					const median = group.current.median;
					const previous = group.scans.at(-2)?.median;
					return { key: marketVariantKey(group), median, change: previous ? median / previous - 1 : null };
				}) };
			}
			if (!request || typeof request.query !== 'string' || typeof request.search !== 'string' || request.search.length > 100 || !Number.isSafeInteger(request.from) || request.from < 0 || !Number.isSafeInteger(request.to) || request.to < request.from) throw new Error('Invalid catalog filters');
			const search = request.search.trim().toLowerCase(); const rows = []; const observedIcons = new Map(Object.entries(itemIcons));
			for await (const row of records()) if (row.observedAt >= request.from && row.observedAt <= request.to) { rows.push(row); if (row.iconUrl) observedIcons.set(row.itemId, row.iconUrl); }
			const groups = summarizeMarket(rows).map(group => ({ ...group, iconUrl: group.iconUrl || observedIcons.get(group.itemId) || '' })).sort((a, b) => b.latestAt - a.latestAt || a.name.localeCompare(b.name));
			const items = groups.filter(group => !search || (group.name + ' ' + group.itemId + ' ' + group.details.join(' ')).toLowerCase().includes(search));
			const references = groups.filter(group => marketMatches({ ...group, quantity: 1 }, { query: request.query, stackSize: null, details: '' }));
			return { items: items.slice(0, 500), references, total: items.length, observations: rows.length };
		},
		async history(request) {
			if (!request || request.variant !== null && typeof request.variant !== 'string' || typeof request.query !== 'string' || typeof request.details !== 'string' || (request.stackSize !== null && (!Number.isInteger(request.stackSize) || request.stackSize < 1 || request.stackSize > 99)) || !Number.isInteger(request.limit) || request.limit < 1 || request.limit > 1000 || !Number.isSafeInteger(request.from) || request.from < 0 || !Number.isSafeInteger(request.to) || request.to < request.from || request.scanId !== null && typeof request.scanId !== 'string') throw new Error('Invalid market history filters');
			let matched = 0; const rows = []; const distributionRows = [];
			function accept(row) {
				if (request.variant !== null && row.variant !== request.variant || row.observedAt < request.from || row.observedAt > request.to || request.scanId !== null && row.scanId !== request.scanId || !marketMatches(row, request)) return;
				matched++; distributionRows.push(row); rows.push(row); if (rows.length > request.limit) rows.shift();
			}
			for await (const row of records()) accept(row);
			return { observations: rows, matched, truncated: matched > rows.length, distributions: marketDistributions(distributionRows) };
		}
	};
}
