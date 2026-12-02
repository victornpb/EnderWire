export const marketPeriods = Object.freeze([
	{ id: '1m', label: 'Last minute', ms: 60000 },
	{ id: '5m', label: 'Last 5 minutes', ms: 300000 }, { id: '10m', label: 'Last 10 minutes', ms: 600000 }, { id: '15m', label: 'Last 15 minutes', ms: 900000 }, { id: '30m', label: 'Last 30 minutes', ms: 1800000 },
	{ id: '1h', label: 'Last hour', ms: 3600000 }, { id: '3h', label: 'Last 3 hours', ms: 10800000 }, { id: '6h', label: 'Last 6 hours', ms: 21600000 }, { id: '12h', label: 'Last 12 hours', ms: 43200000 },
	{ id: '24h', label: 'Last 24 hours', ms: 86400000 }, { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' },
	{ id: '3d', label: 'Last 3 days', ms: 259200000 }, { id: '7d', label: 'Last 7 days', ms: 604800000 }, { id: '30d', label: 'Last 30 days', ms: 2592000000 }, { id: '90d', label: 'Last 90 days', ms: 7776000000 },
	{ id: 'all', label: 'All time' }, { id: 'custom', label: 'Custom range' }
]);

export function marketPeriodBounds(period, now, from = '', to = '') {
	const entry = marketPeriods.find(item => item.id === period);
	if (!entry || !Number.isSafeInteger(now) || now < 0) throw new Error('Invalid history period');
	if (entry.ms) return { from: Math.max(0, now - entry.ms), to: now };
	if (period === 'all') return { from: 0, to: now };
	if (period === 'today' || period === 'yesterday') {
		const date = new Date(now); const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
		if (period === 'today') return { from: start.getTime(), to: now };
		return { from: new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1).getTime(), to: start.getTime() - 1 };
	}
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(to)) throw new Error('Choose both custom date and time bounds');
	const first = new Date(from).getTime(); const last = new Date(to).getTime();
	if (!Number.isSafeInteger(first) || first < 0 || !Number.isSafeInteger(last) || last < first) throw new Error('The end of the range must follow its start');
	return { from: first, to: last };
}
