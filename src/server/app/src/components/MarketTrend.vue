<template>
	<section ref="container" class="trend-card" aria-label="Price history over time">
		<header class="trend-header">
			<div class="trend-title-group">
				<h3>Price history</h3>
				<span v-if="activeScans.length > 1 && periodDelta !== null" class="delta-pill" :class="{ up: periodDelta > 0, down: periodDelta < 0 }">
					{{ periodDelta > 0 ? '+' : '' }}{{ percent(periodDelta) }}
				</span>
				<span v-if="activeScans.length > 1" class="trend-meta">
					{{ activeScans.length }} scans · {{ money(low) }}–{{ money(high) }} / {{ unitLabel }}
				</span>
			</div>
			<div class="trend-controls">
				<div v-if="availableQuantities.length > 1" class="qty-pills" role="group" aria-label="Stack size filter for price history">
					<button type="button" class="pill-btn" :class="{ active: local.quantity === 'all' }" :aria-pressed="local.quantity === 'all'" @click="local.quantity = 'all'">All</button>
					<button v-for="qty in availableQuantities" :key="qty" type="button" class="pill-btn" :class="{ active: local.quantity === qty }" :aria-pressed="local.quantity === qty" @click="local.quantity = qty">x{{ qty }}</button>
				</div>
				<button v-if="hasMinSeries" type="button" class="pill-btn floor-toggle" :class="{ active: local.showFloor }" :aria-pressed="local.showFloor" title="Toggle lowest ask (floor) line" @click="local.showFloor = !local.showFloor">
					<i class="swatch floor-swatch" aria-hidden="true"></i>Floor
				</button>
			</div>
		</header>

		<div v-if="activeScans.length < 2" class="trend-empty">
			<span class="empty-dot" aria-hidden="true"></span>
			<p v-if="activeScans.length === 1">1 scan recorded in this period (median {{ money(scalePrice(activeScans[0].median)) }} / {{ unitLabel }}). Capture another scan to see price movement over time.</p>
			<p v-else>Select an item or widen the period to view historical price trends.</p>
		</div>

		<template v-else>
			<div class="trend-stage" @mouseleave="local.hovered = null">
				<svg class="trend-svg" :viewBox="'0 0 ' + local.width + ' ' + chartHeight" role="img" aria-label="Historical median unit prices">
					<defs>
						<linearGradient id="market-trend-fill" x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stop-color="#80bfff" stop-opacity="0.22" />
							<stop offset="100%" stop-color="#80bfff" stop-opacity="0.01" />
						</linearGradient>
					</defs>
					<g v-for="tick in yTicks" :key="tick.value">
						<line class="grid-line" :x1="left" :x2="right" :y1="tick.y" :y2="tick.y" />
						<text class="axis-label" :x="left - 8" :y="tick.y + 4" text-anchor="end">{{ money(tick.value) }}</text>
					</g>
					<path v-if="rangeBandPath" :d="rangeBandPath" class="range-band" />
					<path v-if="iqrBandPath" :d="iqrBandPath" class="iqr-band" />
					<path v-if="areaPath" :d="areaPath" fill="url(#market-trend-fill)" />
					<polyline v-if="local.showFloor && floorLine" :points="floorLine" class="floor-line" />
					<polyline :points="medianLine" class="median-line" />
					<line v-if="inspected" class="crosshair" :x1="inspected.x" :x2="inspected.x" :y1="top" :y2="bottom" />
					<g v-for="(point, index) in points" :key="point.id + '-' + index">
						<circle v-if="local.showFloor && point.floorY !== null" :cx="point.x" :cy="point.floorY" :r="inspected?.id === point.id ? 4 : 2.5" class="floor-dot" />
						<circle :cx="point.x" :cy="point.y" :r="inspected?.id === point.id ? 5.5 : (points.length > 24 ? 2.5 : 3.5)" class="median-dot" :class="{ active: inspected?.id === point.id }">
							<title>{{ fullTime(point.at) }}: median {{ money(point.shownMedian) }} / {{ unitLabel }} ({{ point.observations }} observations)</title>
						</circle>
						<rect class="hit-column" :x="hitLeft(index)" :y="top" :width="hitWidth(index)" :height="plotHeight" @mouseenter="local.hovered = point.id" @click="local.pinned = local.pinned === point.id ? null : point.id" />
					</g>
					<g v-for="tick in xTicks" :key="tick.id">
						<text class="axis-label x-label" :x="tick.x" :y="bottom + 18" :text-anchor="tick.anchor">{{ tick.label }}</text>
					</g>
				</svg>
			</div>

			<footer class="trend-inspector">
				<div v-if="inspected" class="inspector-stats">
					<span class="inspector-time">{{ fullTime(inspected.at) }}</span>
					<span class="stat-chip"><em>Median</em> <strong class="val-median">{{ money(inspected.shownMedian) }}</strong></span>
					<span v-if="inspected.shownMin !== null" class="stat-chip"><em>Low</em> <strong class="val-low">{{ money(inspected.shownMin) }}</strong></span>
					<span v-if="inspected.shownMax !== null" class="stat-chip"><em>High</em> <strong>{{ money(inspected.shownMax) }}</strong></span>
					<span v-if="inspected.shownLower !== null && inspected.shownUpper !== null" class="stat-chip"><em>IQR</em> <strong>{{ money(inspected.shownLower) }}–{{ money(inspected.shownUpper) }}</strong></span>
					<span class="stat-chip muted">{{ inspected.observations }} obs</span>
				</div>
				<div v-else class="inspector-legend">
					<span><i class="swatch median-swatch" aria-hidden="true"></i>Median / {{ unitLabel }}</span>
					<span v-if="local.showFloor && hasMinSeries"><i class="swatch floor-swatch" aria-hidden="true"></i>Lowest ask</span>
					<span v-if="rangeBandPath"><i class="swatch band-swatch" aria-hidden="true"></i>Min–max band</span>
					<span class="inspector-hint">Hover or click any scan to inspect</span>
				</div>
			</footer>
		</template>
	</section>
</template>

<script setup>
import { computed, reactive, watch, onMounted, onUnmounted, useTemplateRef } from 'vue';

const props = defineProps({
	scans: { type: Array, default: () => [] },
	quantityTrends: { type: Array, default: () => [] },
	priceBasis: { type: String, default: 'item' },
});

const local = reactive({ width: 820, quantity: 'all', showFloor: true, hovered: null, pinned: null });
const container = useTemplateRef('container');
let resize;

onMounted(() => {
	resize = new ResizeObserver(entries => {
		const next = Math.max(280, Math.floor(entries[0].contentRect.width));
		if (next) local.width = next;
	});
	if (container.value) resize.observe(container.value);
});
onUnmounted(() => resize?.disconnect());

const availableQuantities = computed(() =>
	props.quantityTrends
		.filter(entry => entry.scans && entry.scans.length > 1)
		.map(entry => entry.quantity)
		.sort((a, b) => a - b)
		.slice(0, 8)
);

watch(availableQuantities, list => {
	if (local.quantity !== 'all' && !list.includes(local.quantity)) local.quantity = 'all';
	local.hovered = null;
	local.pinned = null;
});

watch(() => props.scans, () => {
	local.hovered = null;
	local.pinned = null;
});

const multiplier = computed(() => (props.priceBasis === 'stack' && typeof local.quantity === 'number' ? local.quantity : 1));
const unitLabel = computed(() => (multiplier.value > 1 ? `x${multiplier.value} stack` : 'item'));
function scalePrice(value) { return value * multiplier.value; }

const activeScans = computed(() => {
	if (local.quantity !== 'all') {
		const match = props.quantityTrends.find(entry => entry.quantity === local.quantity);
		if (match?.scans?.length) return match.scans;
	}
	return props.scans || [];
});

const hasMinSeries = computed(() => activeScans.value.some(scan => Number.isFinite(scan.min)));

const chartHeight = 200;
const left = 68;
const right = computed(() => Math.max(left + 80, local.width - 16));
const top = 14;
const bottom = 166;
const plotHeight = bottom - top;

const allValues = computed(() => {
	const vals = [];
	for (const scan of activeScans.value) {
		if (Number.isFinite(scan.median)) vals.push(scalePrice(scan.median));
		if (local.showFloor && Number.isFinite(scan.min)) vals.push(scalePrice(scan.min));
		if (Number.isFinite(scan.max)) vals.push(scalePrice(scan.max));
	}
	return vals;
});

const rawLow = computed(() => (allValues.value.length ? Math.min(...allValues.value) : 0));
const rawHigh = computed(() => (allValues.value.length ? Math.max(...allValues.value) : 0));
const low = computed(() => {
	const medians = activeScans.value.map(s => scalePrice(s.median)).filter(Number.isFinite);
	return medians.length ? Math.min(...medians) : 0;
});
const high = computed(() => {
	const medians = activeScans.value.map(s => scalePrice(s.median)).filter(Number.isFinite);
	return medians.length ? Math.max(...medians) : 0;
});

const yMin = computed(() => {
	const span = rawHigh.value - rawLow.value;
	return span > 0 ? Math.max(0, rawLow.value - span * 0.08) : Math.max(0, rawLow.value * 0.9);
});
const yMax = computed(() => {
	const span = rawHigh.value - rawLow.value;
	return span > 0 ? rawHigh.value + span * 0.08 : Math.max(1, rawHigh.value * 1.1);
});

function yPos(value) {
	if (!Number.isFinite(value)) return bottom;
	const span = Math.max(0.0001, yMax.value - yMin.value);
	return bottom - ((value - yMin.value) / span) * plotHeight;
}

const yTicks = computed(() =>
	Array.from({ length: 4 }, (_, i) => {
		const frac = i / 3;
		const value = yMin.value + frac * (yMax.value - yMin.value);
		return { value, y: yPos(value) };
	})
);

const points = computed(() => {
	const list = activeScans.value;
	const span = Math.max(1, right.value - left);
	const count = list.length;
	return list.map((scan, index) => {
		const x = count === 1 ? left + span / 2 : left + (index / (count - 1)) * span;
		const shownMedian = scalePrice(scan.median);
		const shownMin = Number.isFinite(scan.min) ? scalePrice(scan.min) : null;
		const shownMax = Number.isFinite(scan.max) ? scalePrice(scan.max) : null;
		const shownLower = Number.isFinite(scan.lower) ? scalePrice(scan.lower) : null;
		const shownUpper = Number.isFinite(scan.upper) ? scalePrice(scan.upper) : null;
		return {
			...scan,
			x,
			y: yPos(shownMedian),
			floorY: shownMin !== null ? yPos(shownMin) : null,
			maxY: shownMax !== null ? yPos(shownMax) : null,
			lowerY: shownLower !== null ? yPos(shownLower) : null,
			upperY: shownUpper !== null ? yPos(shownUpper) : null,
			shownMedian,
			shownMin,
			shownMax,
			shownLower,
			shownUpper,
		};
	});
});

function hitLeft(index) {
	const curr = points.value[index].x;
	const prev = index > 0 ? points.value[index - 1].x : left;
	return index === 0 ? left : (prev + curr) / 2;
}
function hitWidth(index) {
	const start = hitLeft(index);
	const curr = points.value[index].x;
	const next = index < points.value.length - 1 ? points.value[index + 1].x : right.value;
	const end = index === points.value.length - 1 ? right.value : (curr + next) / 2;
	return Math.max(6, end - start);
}

const medianLine = computed(() => points.value.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
const floorLine = computed(() => {
	const valid = points.value.filter(p => p.floorY !== null);
	return valid.length > 1 ? valid.map(p => `${p.x.toFixed(1)},${p.floorY.toFixed(1)}`).join(' ') : '';
});

const areaPath = computed(() => {
	if (points.value.length < 2) return '';
	const first = points.value[0];
	const last = points.value.at(-1);
	const topEdge = points.value.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
	return `${topEdge} L${last.x.toFixed(1)} ${bottom} L${first.x.toFixed(1)} ${bottom} Z`;
});

const rangeBandPath = computed(() => {
	const valid = points.value.filter(p => p.floorY !== null && p.maxY !== null && p.maxY !== p.floorY);
	if (valid.length < 2) return '';
	const upper = valid.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.maxY.toFixed(1)}`).join(' ');
	const lower = [...valid].reverse().map(p => `L${p.x.toFixed(1)} ${p.floorY.toFixed(1)}`).join(' ');
	return `${upper} ${lower} Z`;
});

const iqrBandPath = computed(() => {
	const valid = points.value.filter(p => p.lowerY !== null && p.upperY !== null && p.upperY !== p.lowerY);
	if (valid.length < 2) return '';
	const upper = valid.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.upperY.toFixed(1)}`).join(' ');
	const lower = [...valid].reverse().map(p => `L${p.x.toFixed(1)} ${p.lowerY.toFixed(1)}`).join(' ');
	return `${upper} ${lower} Z`;
});

const xTicks = computed(() => {
	const pts = points.value;
	if (pts.length < 2) return [];
	const maxLabels = Math.max(2, Math.min(5, Math.floor((right.value - left) / 110)));
	const indices = new Set([0, pts.length - 1]);
	for (let i = 1; i < maxLabels - 1; i++) {
		indices.add(Math.round((i / (maxLabels - 1)) * (pts.length - 1)));
	}
	const spanMs = pts.at(-1).at - pts[0].at;
	return [...indices].sort((a, b) => a - b).map((idx, pos, arr) => {
		const p = pts[idx];
		const anchor = pos === 0 ? 'start' : pos === arr.length - 1 ? 'end' : 'middle';
		return { id: p.id + '-' + idx, x: p.x, anchor, label: shortTime(p.at, spanMs) };
	});
});

const periodDelta = computed(() => {
	if (activeScans.value.length < 2) return null;
	const first = activeScans.value[0].median;
	const last = activeScans.value.at(-1).median;
	if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(last)) return null;
	return ((last - first) / first) * 100;
});

const inspected = computed(() => {
	const id = local.hovered ?? local.pinned;
	if (!id) return null;
	return points.value.find(p => p.id === id) || null;
});

const compactCurrency = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const pctFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function money(value) { return '$' + compactCurrency.format(value).replace(/[KMBT]$/, s => s.toLowerCase()); }
function percent(value) { return pctFmt.format(value) + '%'; }
function shortTime(ms, spanMs) {
	const d = new Date(ms);
	if (spanMs > 7 * 24 * 3600000) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	if (spanMs > 24 * 3600000) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric' });
	return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function fullTime(ms) { return new Date(ms).toLocaleString(); }
</script>

<style scoped>
.trend-card {
	display: flex;
	flex-direction: column;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.trend-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.trend-title-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.trend-title-group h3 {
	margin: 0;
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
}
.trend-meta {
	font-size: 11px;
	color: var(--muted);
	font-variant-numeric: tabular-nums;
}
.delta-pill {
	display: inline-flex;
	align-items: center;
	padding: 1px 6px;
	border-radius: 2px;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	background: #232323;
	color: var(--muted);
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.delta-pill.up {
	color: var(--online);
	background: color-mix(in srgb, var(--online) 12%, #141414);
	border-color: color-mix(in srgb, var(--online) 40%, transparent);
}
.delta-pill.down {
	color: var(--error);
	background: color-mix(in srgb, var(--error) 12%, #141414);
	border-color: color-mix(in srgb, var(--error) 40%, transparent);
}
.trend-controls {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.qty-pills {
	display: inline-flex;
	flex-wrap: wrap;
	gap: 2px;
	padding: 2px;
	background: #0d0d0d;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 2px;
}
.pill-btn {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-height: 24px;
	padding: 2px 7px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	transition: background-color .12s ease, color .12s ease, border-color .12s ease;
}
.pill-btn:hover { color: var(--white); background: #222; }
.pill-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.floor-toggle {
	background: #101010;
	border-color: color-mix(in srgb, var(--line) 75%, transparent);
}
.floor-toggle.active {
	background: color-mix(in srgb, var(--online) 14%, #121212);
	border-color: color-mix(in srgb, var(--online) 45%, transparent);
	color: var(--online);
}
.trend-empty {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 14px 12px;
	color: var(--muted);
	font-size: 12px;
}
.empty-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--accent-dim);
	flex: none;
}
.trend-stage {
	padding: 8px 6px 2px;
	background: #111;
}
.trend-svg {
	display: block;
	width: 100%;
	height: auto;
	overflow: visible;
}
.grid-line {
	stroke: color-mix(in srgb, var(--line) 55%, transparent);
	stroke-dasharray: 2 4;
}
.axis-label {
	fill: var(--muted);
	font: var(--font-code);
	font-size: 11px;
}
.range-band { fill: color-mix(in srgb, var(--price-listed) 7%, transparent); }
.iqr-band { fill: color-mix(in srgb, var(--price-listed) 14%, transparent); }
.median-line {
	fill: none;
	stroke: var(--price-listed);
	stroke-width: 2;
	stroke-linejoin: round;
	stroke-linecap: round;
}
.floor-line {
	fill: none;
	stroke: var(--online);
	stroke-width: 1.4;
	stroke-dasharray: 4 3;
	stroke-linejoin: round;
	opacity: 0.85;
}
.crosshair {
	stroke: color-mix(in srgb, var(--accent) 55%, transparent);
	stroke-width: 1;
	stroke-dasharray: 3 3;
}
.median-dot {
	fill: #111;
	stroke: var(--price-listed);
	stroke-width: 2;
	transition: r .1s ease;
}
.median-dot.active {
	fill: var(--accent);
	stroke: #111;
	stroke-width: 2;
}
.floor-dot {
	fill: var(--online);
	stroke: #111;
	stroke-width: 1;
}
.hit-column {
	fill: transparent;
	cursor: crosshair;
}
.trend-inspector {
	display: flex;
	align-items: center;
	min-height: 34px;
	padding: 6px 12px;
	background: #161616;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	font-size: 11px;
}
.inspector-stats, .inspector-legend {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 14px;
	width: 100%;
	color: var(--muted);
}
.inspector-time {
	color: var(--accent);
	font-variant-numeric: tabular-nums;
	margin-right: auto;
}
.stat-chip {
	display: inline-flex;
	align-items: baseline;
	gap: 5px;
	font-variant-numeric: tabular-nums;
}
.stat-chip em { font-style: normal; color: var(--muted); }
.stat-chip strong { font-weight: normal; color: var(--white); }
.stat-chip .val-median { color: var(--price-listed); }
.stat-chip .val-low { color: var(--online); }
.inspector-hint {
	margin-left: auto;
	color: color-mix(in srgb, var(--muted) 75%, transparent);
}
.swatch {
	display: inline-block;
	width: 10px;
	height: 2px;
	margin-right: 5px;
	vertical-align: middle;
}
.median-swatch { background: var(--price-listed); height: 2px; }
.floor-swatch { border-top: 2px dashed var(--online); height: 0; }
.band-swatch { height: 8px; background: color-mix(in srgb, var(--price-listed) 26%, transparent); border: 1px solid color-mix(in srgb, var(--price-listed) 55%, transparent); }
@media (max-width: 600px) {
	.inspector-hint { display: none; }
	.inspector-time { flex-basis: 100%; }
}
</style>
