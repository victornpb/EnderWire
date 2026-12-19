<template>
	<details class="sell-analytics" :open="open" @toggle="$emit('update:open', $event.target.open)">
		<summary class="auction-column-header">
			<h3><UiIcon name="market" />Sales report</h3>
			<span v-if="report?.summary" class="header-summary">
				<strong class="auction-price">{{ money(report.summary.revenue) }}</strong>
				<span class="muted">&middot; {{ report.summary.soldCount }} sold</span>
			</span>
			<UiIcon name="expand" />
		</summary>

		<div class="report-body">
			<!-- Top Scope & Filter Strip -->
			<div class="report-toolbar">
				<div class="seg-group" role="tablist" aria-label="Report time range">
					<button
						v-for="opt in RANGES"
						:key="opt.id"
						type="button"
						role="tab"
						class="seg-btn"
						:class="{ active: filters.range === opt.id }"
						:aria-selected="filters.range === opt.id"
						@click="setRange(opt.id)"
					>{{ opt.label }}</button>
				</div>

				<div class="toolbar-right">
					<select
						v-if="filters.range === 'session' && report?.sessions?.length"
						v-model="filters.sessionId"
						class="report-select"
						aria-label="Select session"
						@change="fetchReport"
					>
						<option value="">Latest session</option>
						<option v-for="s in report.sessions" :key="s.id" :value="s.id">
							{{ formatSessionOption(s) }}
						</option>
					</select>

					<select
						v-if="report?.itemOptions?.length"
						v-model="filters.itemId"
						class="report-select"
						aria-label="Filter by item"
						@change="fetchReport"
					>
						<option value="">All items</option>
						<option v-for="it in report.itemOptions" :key="it.key" :value="it.key">{{ it.name }}</option>
					</select>

					<button
						type="button"
						class="text-button report-refresh"
						aria-label="Refresh sales report"
						title="Refresh sales report"
						:aria-busy="loading"
						:disabled="loading"
						@click="fetchReport"
					><UiIcon name="refresh" /></button>
				</div>
			</div>

			<p v-if="error" class="error report-error">{{ error }}</p>

			<template v-if="report">
				<!-- Hero Revenue + Compact Metrics Strip -->
				<div class="summary-strip">
					<div class="hero-metric">
						<span class="metric-label">Total earned</span>
						<div class="hero-value-row">
							<strong class="hero-amount">{{ money(report.summary.revenue) }}</strong>
							<span v-if="report.summary.revenuePerHour > 0" class="rate-pill">{{ money(report.summary.revenuePerHour) }}/hr</span>
						</div>
						<span class="metric-sub muted">
							<template v-if="filters.range === 'session' && report.selectedSession">
								{{ formatDateTime(report.selectedSession.startedAt) }} &middot; {{ formatDuration(report.summary.durationMs) }}
							</template>
							<template v-else>
								{{ report.summary.sessionCount }} {{ report.summary.sessionCount === 1 ? 'session' : 'sessions' }} in range
							</template>
						</span>
					</div>

					<dl class="sub-metrics">
						<div class="sub-metric">
							<dt>Sold</dt>
							<dd><strong>{{ report.summary.soldCount.toLocaleString() }}</strong> <span class="muted">({{ report.summary.soldItems.toLocaleString() }} items)</span></dd>
						</div>
						<div class="sub-metric">
							<dt>Listed</dt>
							<dd><strong>{{ report.summary.listedCount.toLocaleString() }}</strong> <span v-if="report.summary.listedValue > 0" class="muted">({{ money(report.summary.listedValue) }})</span></dd>
						</div>
						<div class="sub-metric">
							<dt>Avg sale</dt>
							<dd><strong>{{ report.summary.avgSalePrice > 0 ? money(report.summary.avgSalePrice) : '—' }}</strong></dd>
						</div>
						<div class="sub-metric">
							<dt>Sell-through</dt>
							<dd><strong>{{ report.summary.listedCount > 0 ? report.summary.sellThroughPct + '%' : '—' }}</strong></dd>
						</div>
					</dl>
				</div>

				<!-- Interactive Timeline Chart -->
				<section class="chart-panel" aria-label="Sales over time">
					<header class="chart-header">
						<div class="chart-heading">
							<h4>Activity over time</h4>
							<div v-if="chartMetric === 'both'" class="chart-legend">
								<span><i class="leg-dot listed"></i>Listed</span>
								<span><i class="leg-dot sold"></i>Sold</span>
							</div>
							<div v-else-if="chartMetric === 'revenue'" class="chart-legend">
								<span><i class="leg-dot rev"></i>Earned</span>
								<span><i class="leg-line"></i>Cumulative</span>
							</div>
						</div>
						<div class="seg-group seg-sm">
							<button type="button" class="seg-btn" :class="{ active: chartMetric === 'revenue' }" @click="chartMetric = 'revenue'">Revenue</button>
							<button type="button" class="seg-btn" :class="{ active: chartMetric === 'sold' }" @click="chartMetric = 'sold'">Sold</button>
							<button type="button" class="seg-btn" :class="{ active: chartMetric === 'both' }" @click="chartMetric = 'both'">Listed vs Sold</button>
						</div>
					</header>

					<div v-if="!hasChartActivity" class="chart-empty muted">
						No timestamped sales or listings in this range yet.
					</div>
					<div v-else class="chart-stage" @pointerleave="hoveredIdx = -1">
						<svg class="chart-svg" viewBox="0 0 600 170" role="img" aria-label="Auto Sell timeline chart">
							<defs>
								<linearGradient id="sell-rev-grad" x1="0" y1="0" x2="0" y2="1">
									<stop offset="0%" stop-color="#4fd664" stop-opacity="0.92" />
									<stop offset="100%" stop-color="#2a8a3b" stop-opacity="0.35" />
								</linearGradient>
								<linearGradient id="sell-cum-grad" x1="0" y1="0" x2="0" y2="1">
									<stop offset="0%" stop-color="#f6c453" stop-opacity="0.16" />
									<stop offset="100%" stop-color="#f6c453" stop-opacity="0" />
								</linearGradient>
							</defs>

							<!-- Gridlines & Y axis -->
							<g v-for="(tick, tIdx) in yTicks" :key="'yt-' + tIdx" class="chart-grid">
								<line x1="54" :y1="tick.y" x2="586" :y2="tick.y" />
								<text x="48" :y="tick.y + 3.5" text-anchor="end" class="axis-label">{{ tick.label }}</text>
							</g>

							<!-- Cumulative revenue area + line (Revenue mode) -->
							<template v-if="chartMetric === 'revenue' && cumulativeArea">
								<path :d="cumulativeArea" fill="url(#sell-cum-grad)" />
								<polyline :points="cumulativeLine" class="cum-line" />
							</template>

							<!-- Bars -->
							<g v-for="(bar, bIdx) in chartBars" :key="'b-' + bIdx" @pointerenter="hoveredIdx = bIdx">
								<rect :x="bar.hitX" y="14" :width="bar.hitW" height="126" class="hit-col" :class="{ active: hoveredIdx === bIdx }" />
								<template v-if="chartMetric === 'both'">
									<rect v-if="bar.listedH > 0" :x="bar.x" :y="140 - bar.listedH" :width="bar.halfW" :height="bar.listedH" rx="1.5" class="bar-listed" />
									<rect v-if="bar.soldH > 0" :x="bar.x + bar.halfW + 1.5" :y="140 - bar.soldH" :width="bar.halfW" :height="bar.soldH" rx="1.5" class="bar-sold" />
								</template>
								<rect
									v-else-if="bar.primaryH > 0"
									:x="bar.x"
									:y="140 - bar.primaryH"
									:width="bar.w"
									:height="bar.primaryH"
									rx="1.5"
									:fill="chartMetric === 'revenue' ? 'url(#sell-rev-grad)' : '#4fd664'"
									class="bar-main"
									:class="{ active: hoveredIdx === bIdx }"
								/>
							</g>

							<!-- Vertical crosshair -->
							<line v-if="hoveredBar" :x1="hoveredBar.cx" y1="14" :x2="hoveredBar.cx" y2="140" class="crosshair" />

							<!-- X axis labels -->
							<text v-for="(lbl, lIdx) in xLabels" :key="'xl-' + lIdx" :x="lbl.x" y="158" text-anchor="middle" class="axis-label">{{ lbl.label }}</text>
						</svg>

						<!-- Floating Tooltip -->
						<div v-if="hoveredBucket && hoveredBar" class="chart-tooltip" :style="tooltipStyle">
							<div class="tt-time">{{ formatBucketRange(hoveredBucket) }}</div>
							<div class="tt-row"><span>Earned</span><strong class="earned">{{ money(hoveredBucket.revenue) }}</strong></div>
							<div class="tt-row"><span>Sold</span><strong>{{ hoveredBucket.soldCount }} <span class="muted">({{ hoveredBucket.soldItems }} items)</span></strong></div>
							<div class="tt-row"><span>Listed</span><strong>{{ hoveredBucket.listedCount }}</strong></div>
						</div>
					</div>
				</section>

				<!-- Breakdown Tabs -->
				<div class="report-tabs">
					<button type="button" class="tab-btn" :class="{ active: activeTab === 'items' }" @click="activeTab = 'items'">
						By item <span class="tab-count">{{ report.items.length }}</span>
					</button>
					<button type="button" class="tab-btn" :class="{ active: activeTab === 'sessions' }" @click="activeTab = 'sessions'">
						Sessions <span class="tab-count">{{ report.sessions.length }}</span>
					</button>
					<button type="button" class="tab-btn" :class="{ active: activeTab === 'log' }" @click="activeTab = 'log'">
						Activity log <span class="tab-count">{{ report.recentEvents.length }}</span>
					</button>

					<div v-if="activeTab === 'log'" class="seg-group seg-sm log-filter">
						<button type="button" class="seg-btn" :class="{ active: filters.eventType === 'all' }" @click="setEventType('all')">All</button>
						<button type="button" class="seg-btn" :class="{ active: filters.eventType === 'sold' }" @click="setEventType('sold')">Sold</button>
						<button type="button" class="seg-btn" :class="{ active: filters.eventType === 'listed' }" @click="setEventType('listed')">Listed</button>
					</div>
				</div>

				<!-- Tab 1: By Item -->
				<div v-if="activeTab === 'items'" class="tab-pane">
					<p v-if="!report.items.length" class="muted empty-pane">No item activity recorded for this range.</p>
					<table v-else class="data-table">
						<thead>
							<tr>
								<th>Item</th>
								<th class="num">Listed</th>
								<th class="num">Sold</th>
								<th class="num">Avg</th>
								<th class="num">Earned</th>
								<th class="share-col">Share</th>
							</tr>
						</thead>
						<tbody>
							<tr
								v-for="row in report.items"
								:key="row.key"
								class="row-click"
								:class="{ selected: filters.itemId === row.key }"
								title="Click to filter report by this item"
								@click="toggleItemFilter(row.key)"
							>
								<td class="item-td">
									<img v-if="resolveIcon(row)" :src="resolveIcon(row)" alt="">
									<UiIcon v-else name="inventory" aria-hidden="true" />
									<div class="item-meta">
										<strong>{{ row.name }}</strong>
										<span v-if="row.soldItems > 0" class="muted">{{ row.soldItems.toLocaleString() }} items</span>
									</div>
								</td>
								<td class="num">{{ row.listedCount.toLocaleString() }}</td>
								<td class="num">{{ row.soldCount.toLocaleString() }}</td>
								<td class="num muted">{{ row.avgPrice > 0 ? money(row.avgPrice) : '—' }}</td>
								<td class="num earned">{{ money(row.revenue) }}</td>
								<td class="share-col">
									<div class="share-track"><div class="share-fill" :style="{ width: Math.min(100, row.sharePct) + '%' }"></div></div>
									<span class="muted share-num">{{ row.sharePct }}%</span>
								</td>
							</tr>
						</tbody>
					</table>
				</div>

				<!-- Tab 2: Sessions -->
				<div v-else-if="activeTab === 'sessions'" class="tab-pane">
					<p v-if="!report.sessions.length" class="muted empty-pane">No Auto Sell sessions recorded yet.</p>
					<table v-else class="data-table">
						<thead>
							<tr>
								<th>Started</th>
								<th>Duration</th>
								<th>Status</th>
								<th class="num">Listed</th>
								<th class="num">Sold</th>
								<th class="num">Earned</th>
							</tr>
						</thead>
						<tbody>
							<tr
								v-for="s in report.sessions"
								:key="s.id"
								class="row-click"
								:class="{ selected: filters.range === 'session' && report.selectedSessionId === s.id }"
								title="Click to view this session"
								@click="openSession(s.id)"
							>
								<td>{{ formatDateTime(s.startedAt) }}</td>
								<td class="muted">{{ formatDuration((s.endedAt ?? Date.now()) - s.startedAt) }}</td>
								<td><span class="status-chip" :class="'st-' + s.status">{{ s.status === 'running' ? 'Live' : s.status }}</span></td>
								<td class="num">{{ s.listedCount.toLocaleString() }}</td>
								<td class="num">{{ s.soldCount.toLocaleString() }}</td>
								<td class="num earned">{{ money(s.revenue) }}</td>
							</tr>
						</tbody>
					</table>
				</div>

				<!-- Tab 3: Activity Log -->
				<div v-else class="tab-pane">
					<p v-if="!report.recentEvents.length" class="muted empty-pane">No listings or sales recorded in this range yet.</p>
					<ul v-else class="feed-list">
						<li v-for="ev in report.recentEvents" :key="ev.id" class="feed-item">
							<span class="ev-chip" :class="'ev-' + ev.type">{{ ev.type === 'sold' ? 'Sold' : 'Listed' }}</span>
							<img v-if="resolveIcon(ev)" :src="resolveIcon(ev)" alt="" class="ev-icon">
							<UiIcon v-else name="inventory" class="ev-icon" aria-hidden="true" />
							<div class="ev-desc">
								<strong>{{ ev.name }}</strong>
								<span class="muted">&times;{{ ev.count }}</span>
								<span v-if="ev.buyer" class="muted">to {{ ev.buyer }}</span>
							</div>
							<span class="ev-val" :class="{ earned: ev.type === 'sold' }">
								{{ ev.type === 'sold' ? '+' + money(ev.amount ?? ev.price ?? 0) : (ev.price != null ? money(ev.price) : '—') }}
							</span>
							<span class="ev-when muted" :title="formatDateTime(ev.time)">{{ formatRelative(ev.time) }}</span>
						</li>
					</ul>
				</div>

				<p v-if="report.includesLegacy && filters.range === 'all'" class="muted legacy-note">
					All-time totals include historical pre-report totals preserved from your saved directives.
				</p>
			</template>
		</div>
	</details>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	open: Boolean,
	loadAnalytics: { type: Function, default: null },
	icons: { type: Object, required: true },
	directives: { type: Array, default: () => [] },
	runRunning: Boolean,
	runListed: { type: Number, default: 0 },
	runSold: { type: Number, default: 0 }
});

defineEmits(['update:open']);

const RANGES = [
	{ id: 'session', label: 'Session' },
	{ id: 'today', label: 'Today' },
	{ id: '7d', label: '7D' },
	{ id: '30d', label: '30D' },
	{ id: 'all', label: 'All time' }
];

const filters = reactive({
	range: 'today',
	sessionId: '',
	itemId: '',
	eventType: 'all'
});
const activeTab = ref('items');
const chartMetric = ref('revenue');
const hoveredIdx = ref(-1);
const loading = ref(false);
const error = ref('');
const report = ref(null);
let fetchTimer = null;

const compactMoney = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) {
	if (!Number.isFinite(value)) return '$0';
	return '$' + compactMoney.format(value);
}

function resolveIcon(row) {
	if (!row) return '';
	if (row.iconKey && props.icons[row.iconKey]) return props.icons[row.iconKey];
	const dir = props.directives.find(d => (row.itemId && d.selection?.itemId === row.itemId) || d.selection?.name === row.name);
	return dir?.icon || '';
}

function formatDuration(ms) {
	const totalSec = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(totalSec / 3600);
	const m = Math.floor((totalSec % 3600) / 60);
	const s = totalSec % 60;
	if (h > 0) return `${h}h ${m}m`;
	if (m > 0) return `${m}m ${s}s`;
	return `${s}s`;
}

function formatDateTime(ms) {
	return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatRelative(ms) {
	const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (sec < 10) return 'now';
	if (sec < 60) return `${sec}s ago`;
	const min = Math.floor(sec / 60);
	if (min < 60) return `${min}m ago`;
	const hr = Math.floor(min / 60);
	if (hr < 24) return `${hr}h ago`;
	return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatSessionOption(s) {
	const tag = s.status === 'running' ? '[Live] ' : '';
	return `${tag}${formatDateTime(s.startedAt)} · ${s.soldCount} sold · ${money(s.revenue)}`;
}

function formatBucketRange(b) {
	if (!b) return '';
	if (filters.range === '7d' || filters.range === '30d' || filters.range === 'all') return b.label;
	const a = new Date(b.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	const c = new Date(b.end).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	return `${a} – ${c}`;
}

async function fetchReport() {
	if (!props.loadAnalytics) return;
	loading.value = true;
	error.value = '';
	try {
		report.value = await props.loadAnalytics({
			range: filters.range,
			sessionId: filters.range === 'session' && filters.sessionId ? filters.sessionId : undefined,
			itemId: filters.itemId || undefined,
			eventType: filters.eventType
		});
	} catch (err) {
		error.value = err?.message || 'Could not load sales report';
	} finally {
		loading.value = false;
	}
}

function scheduleFetch() {
	if (!props.open) return;
	clearTimeout(fetchTimer);
	fetchTimer = setTimeout(fetchReport, 1500);
}

function setRange(next) {
	filters.range = next;
	if (next !== 'session') filters.sessionId = '';
	hoveredIdx.value = -1;
	fetchReport();
}

function setEventType(next) {
	filters.eventType = next;
	fetchReport();
}

function toggleItemFilter(key) {
	filters.itemId = filters.itemId === key ? '' : key;
	fetchReport();
}

function openSession(id) {
	filters.range = 'session';
	filters.sessionId = id;
	activeTab.value = 'items';
	hoveredIdx.value = -1;
	fetchReport();
}

watch(() => props.open, isOpen => {
	if (isOpen) fetchReport();
}, { immediate: true });

// Only refresh when an actual listing, sale, or session state change happens (never on high-frequency ticks).
watch(() => [props.runRunning, props.runListed, props.runSold], () => {
	if (props.open) scheduleFetch();
});

const buckets = computed(() => report.value?.buckets ?? []);
const hasChartActivity = computed(() => buckets.value.some(b => b.revenue > 0 || b.soldCount > 0 || b.listedCount > 0));
const hoveredBucket = computed(() => hoveredIdx.value >= 0 ? buckets.value[hoveredIdx.value] ?? null : null);

const maxChartValue = computed(() => {
	let max = 0;
	for (const b of buckets.value) {
		if (chartMetric.value === 'revenue') max = Math.max(max, b.revenue);
		else if (chartMetric.value === 'sold') max = Math.max(max, b.soldCount);
		else max = Math.max(max, b.soldCount, b.listedCount);
	}
	return Math.max(1, max);
});

const yTicks = computed(() => {
	const max = maxChartValue.value;
	return [0, 0.5, 1].map(frac => {
		const val = max * frac;
		return {
			y: 140 - frac * 120,
			label: chartMetric.value === 'revenue' ? money(val) : String(Math.round(val))
		};
	});
});

const chartBars = computed(() => {
	const list = buckets.value;
	if (!list.length) return [];
	const plotX = 56;
	const plotW = 528;
	const slotW = plotW / list.length;
	const max = maxChartValue.value;
	const barW = Math.max(3, Math.min(26, slotW * 0.64));
	const halfW = Math.max(2, (barW - 1.5) / 2);
	return list.map((b, idx) => {
		const cx = plotX + (idx + 0.5) * slotW;
		const primaryVal = chartMetric.value === 'revenue' ? b.revenue : b.soldCount;
		return {
			cx,
			hitX: plotX + idx * slotW,
			hitW: slotW,
			x: cx - barW / 2,
			w: barW,
			halfW,
			primaryH: primaryVal > 0 ? Math.max(3, (primaryVal / max) * 120) : 0,
			soldH: b.soldCount > 0 ? Math.max(3, (b.soldCount / max) * 120) : 0,
			listedH: b.listedCount > 0 ? Math.max(3, (b.listedCount / max) * 120) : 0
		};
	});
});

const hoveredBar = computed(() => hoveredIdx.value >= 0 ? chartBars.value[hoveredIdx.value] ?? null : null);

const cumulativePoints = computed(() => {
	const list = buckets.value;
	const bars = chartBars.value;
	if (list.length < 2 || bars.length !== list.length) return [];
	let total = 0;
	const vals = list.map(b => (total += b.revenue));
	if (total <= 0) return [];
	return vals.map((v, i) => ({
		x: bars[i].cx,
		y: 140 - (v / total) * 114
	}));
});

const cumulativeLine = computed(() => cumulativePoints.value.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
const cumulativeArea = computed(() => {
	const pts = cumulativePoints.value;
	if (pts.length < 2) return '';
	const line = pts.map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
	return `M ${pts[0].x.toFixed(1)} 140 ${line} L ${pts[pts.length - 1].x.toFixed(1)} 140 Z`;
});

const tooltipStyle = computed(() => {
	if (!hoveredBar.value) return {};
	const pct = (hoveredBar.value.cx / 600) * 100;
	return pct > 62
		? { right: `${Math.max(2, 100 - pct + 2)}%` }
		: { left: `${Math.min(72, pct + 2)}%` };
});

const xLabels = computed(() => {
	const list = buckets.value;
	const bars = chartBars.value;
	if (!list.length) return [];
	const step = Math.max(1, Math.ceil(list.length / 7));
	const out = [];
	for (let i = 0; i < list.length; i += step) {
		out.push({ x: bars[i].cx, label: list[i].label });
	}
	return out;
});
</script>

<style scoped>
.sell-analytics {
	min-width: 0;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #151515;
	overflow: hidden;
}
.auction-column-header {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: var(--touch);
	padding: 6px 10px;
	background: #1a1a1a;
	color: var(--muted);
	font-size: var(--status-size);
	list-style: none;
	cursor: pointer;
}
.auction-column-header::-webkit-details-marker { display: none; }
.auction-column-header h3 {
	display: flex;
	align-items: center;
	gap: 7px;
	margin: 0 auto 0 0;
	color: var(--white);
	font-size: 13px;
	font-weight: normal;
}
.auction-column-header h3 :deep(svg) { width: 15px; height: 15px; color: var(--accent); }
.auction-column-header > :deep(svg) { width: 15px; height: 15px; flex: none; color: var(--muted); transition: transform .15s ease; }
details:not([open]) > .auction-column-header > :deep(svg) { transform: rotate(-90deg); }
.header-summary { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-variant-numeric: tabular-nums; }

.report-body {
	display: grid;
	gap: 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	padding: 12px;
}

.report-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.toolbar-right { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }

.seg-group {
	display: inline-flex;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	overflow: hidden;
	background: #111;
}
.seg-btn {
	width: auto !important;
	min-height: 26px !important;
	padding: 2px 10px !important;
	border: 0 !important;
	border-right: 1px solid color-mix(in srgb, var(--line) 55%, transparent) !important;
	border-radius: 0 !important;
	background: transparent !important;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
}
.seg-sm .seg-btn { min-height: 22px !important; padding: 1px 8px !important; font-size: 10.5px; }
.seg-btn:last-child { border-right: 0 !important; }
.seg-btn:hover { color: var(--white); background: #1c1c1c !important; }
.seg-btn.active { background: #262519 !important; color: var(--accent); }

.report-select {
	width: auto !important;
	max-width: 215px;
	min-height: 26px !important;
	padding: 2px 8px !important;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #1a1a1a;
	color: var(--text);
	font-size: 11px;
}
.report-refresh {
	width: 26px !important; height: 26px !important; min-width: 26px !important; min-height: 26px !important;
	padding: 0 !important; display: inline-grid; place-items: center;
}
.report-refresh :deep(svg) { width: 14px; height: 14px; }
.report-error { margin: 0; font-size: 11.5px; }

/* Hero Revenue + Metrics Strip */
.summary-strip {
	display: grid;
	grid-template-columns: minmax(170px, 1fr) minmax(0, 1.8fr);
	gap: 12px;
	align-items: center;
	padding: 12px 14px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #1a1a1a;
}
@media (max-width: 640px) {
	.summary-strip { grid-template-columns: 1fr; }
}
.hero-metric { display: grid; gap: 3px; }
.metric-label { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.hero-value-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.hero-amount { font-size: 24px; line-height: 1.1; font-weight: normal; color: var(--online); font-variant-numeric: tabular-nums; }
.rate-pill {
	padding: 1px 6px;
	border-radius: 2px;
	background: #172b1a;
	border: 1px solid #2b5430;
	color: var(--online);
	font-size: 10.5px;
	font-variant-numeric: tabular-nums;
}
.metric-sub { font-size: 11px; font-variant-numeric: tabular-nums; }

.sub-metrics {
	margin: 0;
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 8px 16px;
	padding-left: 14px;
	border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
@media (max-width: 640px) {
	.sub-metrics { padding-left: 0; padding-top: 10px; border-left: 0; border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
}
.sub-metric { display: grid; gap: 1px; }
.sub-metric dt { font-size: 10.5px; color: var(--muted); }
.sub-metric dd { margin: 0; font-size: 12.5px; color: var(--white); font-variant-numeric: tabular-nums; }
.sub-metric dd strong { font-weight: normal; }
.sub-metric dd span { font-size: 11px; }

/* Timeline Chart */
.chart-panel {
	display: grid;
	gap: 8px;
	padding: 10px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #111;
}
.chart-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.chart-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.chart-heading h4 { margin: 0; font-size: 12px; font-weight: normal; color: var(--white); }
.chart-legend { display: inline-flex; align-items: center; gap: 10px; font-size: 10.5px; color: var(--muted); }
.chart-legend span { display: inline-flex; align-items: center; gap: 5px; }
.leg-dot { width: 8px; height: 8px; border-radius: 1px; display: inline-block; }
.leg-dot.rev, .leg-dot.sold { background: #4fd664; }
.leg-dot.listed { background: #7ce2f5; opacity: 0.75; }
.leg-line { width: 12px; height: 2px; background: #f6c453; display: inline-block; }

.chart-empty { padding: 28px 10px; text-align: center; font-size: 11.5px; }
.chart-stage { position: relative; }
.chart-svg { display: block; width: 100%; height: auto; max-height: 185px; }
.chart-grid line { stroke: rgba(255, 255, 255, 0.06); stroke-width: 1; }
.axis-label { fill: var(--muted); font-size: 9.5px; font-variant-numeric: tabular-nums; }
.hit-col { fill: transparent; cursor: crosshair; }
.hit-col.active { fill: rgba(255, 255, 255, 0.04); }
.bar-main.active { filter: brightness(1.18); }
.bar-sold { fill: #4fd664; }
.bar-listed { fill: #7ce2f5; opacity: 0.7; }
.cum-line { fill: none; stroke: #f6c453; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; opacity: 0.85; pointer-events: none; }
.crosshair { stroke: rgba(255, 255, 255, 0.25); stroke-width: 1; stroke-dasharray: 2 2; pointer-events: none; }

.chart-tooltip {
	position: absolute;
	top: 8px;
	z-index: 3;
	min-width: 148px;
	padding: 7px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 3px;
	background: rgba(16, 16, 16, 0.96);
	box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
	font-size: 11px;
	pointer-events: none;
	display: grid;
	gap: 3px;
}
.tt-time { color: var(--white); font-size: 10.5px; padding-bottom: 3px; border-bottom: 1px solid color-mix(in srgb, var(--line) 50%, transparent); }
.tt-row { display: flex; justify-content: space-between; gap: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.tt-row strong { font-weight: normal; color: var(--white); }

/* Tabs & Tables */
.report-tabs {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	padding-bottom: 6px;
}
.tab-btn {
	width: auto !important;
	min-height: 26px !important;
	padding: 2px 10px !important;
	border: 1px solid transparent;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	font-size: 11.5px;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	cursor: pointer;
}
.tab-btn:hover { color: var(--white); background: #1d1d1d; }
.tab-btn.active { background: #1e1e1e; border-color: color-mix(in srgb, var(--line) 85%, transparent); color: var(--white); }
.tab-count { font-size: 10px; color: var(--muted); font-variant-numeric: tabular-nums; }
.log-filter { margin-left: auto; }

.tab-pane { overflow-x: auto; max-height: 290px; overflow-y: auto; }
.empty-pane { margin: 10px 0; font-size: 11.5px; }

.data-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.data-table th {
	text-align: left;
	font-weight: normal;
	color: var(--muted);
	font-size: 10.5px;
	padding: 6px 8px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	position: sticky;
	top: 0;
	background: #151515;
}
.data-table td {
	padding: 7px 8px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 38%, transparent);
	color: var(--text);
	vertical-align: middle;
}
.data-table th.num, .data-table td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.row-click { cursor: pointer; }
.row-click:hover td { background: #1d1d1d; }
.row-click.selected td { background: #262519; }

.item-td { display: flex; align-items: center; gap: 8px; min-width: 145px; }
.item-td img, .item-td :deep(svg) { width: 20px; height: 20px; flex: none; object-fit: contain; image-rendering: pixelated; }
.item-meta { display: grid; gap: 1px; min-width: 0; }
.item-meta strong { font-weight: normal; color: var(--white); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-meta span { font-size: 10px; }

.share-col { width: 100px; white-space: nowrap; }
.share-track { display: inline-block; width: 48px; height: 5px; background: #262626; border-radius: 1px; overflow: hidden; vertical-align: middle; margin-right: 6px; }
.share-fill { height: 100%; background: var(--online); }
.share-num { font-size: 10.5px; font-variant-numeric: tabular-nums; }

.status-chip {
	display: inline-block;
	padding: 1px 6px;
	border-radius: 2px;
	font-size: 10px;
	text-transform: uppercase;
	background: #242424;
	color: var(--muted);
	border: 1px solid var(--line);
}
.st-running { background: #19311c; color: var(--online); border-color: #2e5932; }
.st-complete { background: #1d291f; color: #9de8a5; border-color: #315436; }
.st-error { background: #381818; color: var(--error); border-color: #6b2b2b; }

.feed-list { list-style: none; margin: 0; padding: 0; display: grid; }
.feed-item {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 8px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 38%, transparent);
	font-size: 11.5px;
}
.ev-chip {
	flex: none;
	min-width: 44px;
	text-align: center;
	padding: 1px 5px;
	border-radius: 2px;
	font-size: 9.5px;
	text-transform: uppercase;
}
.ev-sold { background: #19311c; color: var(--online); border: 1px solid #2e5932; }
.ev-listed { background: #162930; color: #7ce2f5; border: 1px solid #2a5563; }
.ev-icon { width: 18px; height: 18px; flex: none; object-fit: contain; image-rendering: pixelated; }
.ev-desc { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px; }
.ev-desc strong { font-weight: normal; color: var(--white); }
.ev-val { font-variant-numeric: tabular-nums; white-space: nowrap; }
.ev-when { font-size: 10.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.earned { color: var(--online); }
.legacy-note { margin: 0; font-size: 10.5px; }
</style>
