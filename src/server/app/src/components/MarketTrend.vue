<template>
	<section ref="container" class="heatmap-card" aria-label="Price heatmap over time">
		<header class="hm-header">
			<div class="hm-title-group">
				<h3>Price heatmap over time</h3>
				<span v-if="periodDelta !== null" class="delta-pill" :class="{ up: periodDelta > 0, down: periodDelta < 0 }">
					{{ periodDelta > 0 ? '+' : '' }}{{ percent(periodDelta) }}
				</span>
				<span v-if="shownCount > 0" class="hm-meta">
					{{ shownCount }} listings<template v-if="trimmedCount > 0"> · {{ trimmedCount }} trimmed</template>
				</span>
			</div>
			<div class="hm-controls">
				<div v-if="allStackOptions.length > 1" class="qty-pills" role="group" aria-label="Stack size for price heatmap">
					<button type="button" class="pill-btn" :class="{ active: local.quantity === 'all' }" :aria-pressed="local.quantity === 'all'" @click="selectQuantity('all')">All</button>
					<button v-for="opt in quickStackOptions" :key="opt.quantity" type="button" class="pill-btn" :class="{ active: local.quantity === opt.quantity }" :aria-pressed="local.quantity === opt.quantity" :title="opt.count + ' listings'" @click="selectQuantity(opt.quantity)">x{{ opt.quantity }}</button>
					<select v-if="extraStackOptions.length" class="extra-qty-select" :class="{ active: isExtraQuantity }" :value="isExtraQuantity ? local.quantity : ''" aria-label="Other stack sizes" @change="$event.target.value && selectQuantity(Number($event.target.value))">
						<option value="" disabled>Other</option>
						<option v-for="opt in extraStackOptions" :key="opt.quantity" :value="opt.quantity">x{{ opt.quantity }} ({{ opt.count }})</option>
					</select>
				</div>
				<button type="button" class="pill-btn line-toggle" :class="{ active: local.showLines }" :aria-pressed="local.showLines" title="Toggle floor and sellable trend lines" @click="local.showLines = !local.showLines">Lines</button>
				<button type="button" class="pill-btn trim-toggle" :class="{ active: local.trimOpen || trimActive }" :aria-expanded="local.trimOpen" @click="local.trimOpen = !local.trimOpen">
					<span>Trim</span>
					<span v-if="trimActive" class="trim-dot" aria-hidden="true"></span>
				</button>
			</div>
		</header>

		<div v-if="local.trimOpen" class="trim-panel">
			<div class="trim-group">
				<div class="trim-head">
					<span>Time range</span>
					<output>{{ shortTime(timeBounds.low, timeSpanFull) }} → {{ shortTime(timeBounds.high, timeSpanFull) }}</output>
				</div>
				<div class="dual-range">
					<label>
						<span>From</span>
						<input type="range" min="0" max="95" step="1" :value="local.tFrom" aria-label="Trim time start" @input="setTime('tFrom', Number($event.target.value))">
					</label>
					<label>
						<span>To</span>
						<input type="range" min="5" max="100" step="1" :value="local.tTo" aria-label="Trim time end" @input="setTime('tTo', Number($event.target.value))">
					</label>
				</div>
			</div>
			<div class="trim-group trim-divider">
				<div class="trim-head">
					<span>Price range (percentile)</span>
					<output>{{ money(priceBounds.low) }} → {{ money(priceBounds.high) }} ({{ local.pFrom }}%–{{ local.pTo }}%)</output>
				</div>
				<div class="dual-range">
					<label>
						<span>Low</span>
						<input type="range" min="0" max="90" step="1" :value="local.pFrom" aria-label="Trim low prices" @input="setPrice('pFrom', Number($event.target.value))">
					</label>
					<label>
						<span>High</span>
						<input type="range" min="10" max="100" step="1" :value="local.pTo" aria-label="Trim high prices" @input="setPrice('pTo', Number($event.target.value))">
					</label>
				</div>
			</div>
			<button type="button" class="reset-btn" :disabled="!trimActive" @click="resetTrim">Reset</button>
		</div>

		<div v-if="!inRangeObs.length" class="hm-empty">
			<span class="empty-dot" aria-hidden="true"></span>
			<p v-if="!baseObs.length">Browse the auction to record price history for this item.</p>
			<p v-else>No listings inside the trimmed time &amp; price bounds. <button type="button" class="inline-reset" @click="resetTrim">Reset trim</button></p>
		</div>

		<template v-else>
			<div class="hm-stage">
				<svg
					ref="svgEl"
					class="hm-svg"
					:viewBox="'0 0 ' + local.width + ' ' + chartHeight"
					role="img"
					aria-label="Price heatmap over time"
					@mousemove="onPointerMove"
					@mouseleave="onPointerLeave"
					@click="onPointerClick"
				>
					<!-- Background gridlines -->
					<g v-for="tick in yTicks" :key="'y-' + tick.value">
						<line class="grid-line" :x1="left" :x2="right" :y1="tick.y" :y2="tick.y" />
						<text class="axis-label" :x="left - 8" :y="tick.y + 4" text-anchor="end">{{ money(tick.value) }}</text>
					</g>
					<g v-for="tick in xTicks" :key="'x-' + tick.index">
						<line class="grid-line grid-v" :x1="tick.x" :x2="tick.x" :y1="top" :y2="bottom" />
						<text class="axis-label" :x="tick.x" :y="bottom + 18" :text-anchor="tick.anchor">{{ tick.label }}</text>
					</g>

					<text class="axis-title" x="14" :y="(top + bottom) / 2" text-anchor="middle" :transform="'rotate(-90 14 ' + ((top + bottom) / 2) + ')'">{{ unitLabel }}</text>

					<!-- Heatmap cells -->
					<g class="cells">
						<rect
							v-for="cell in grid.cells"
							:key="cell.key"
							:x="cell.x"
							:y="cell.y"
							:width="cell.w"
							:height="cell.h"
							:fill="cellColor(cell.ratio)"
							rx="2"
							class="hm-cell"
							:class="{ hot: activeCursor && activeCursor.col === cell.col && activeCursor.row === cell.row }"
						/>
					</g>

					<!-- Optional Floor & Sellable trend overlay lines -->
					<g v-if="local.showLines && overlayLines.sellPath">
						<polyline v-if="overlayLines.floorPath" :points="overlayLines.floorPath" class="floor-line" />
						<polyline :points="overlayLines.sellPath" class="sell-line" />
					</g>

					<!-- 2D Hover / Pinned Crosshair Cursor -->
					<g v-if="activeCursor" class="cursor-layer" pointer-events="none">
						<line class="crosshair" :x1="activeCursor.x" :x2="activeCursor.x" :y1="top" :y2="bottom" />
						<line class="crosshair" :x1="left" :x2="right" :y1="activeCursor.y" :y2="activeCursor.y" />
						<rect
							v-if="activeCellRect"
							class="cell-focus"
							:x="activeCellRect.x"
							:y="activeCellRect.y"
							:width="activeCellRect.w"
							:height="activeCellRect.h"
							rx="2"
						/>
						<!-- Y-axis Price Cursor Tag -->
						<g :transform="`translate(24, ${Math.max(top + 2, Math.min(bottom - 16, activeCursor.y - 8))})`">
							<rect x="0" y="0" :width="left - 28" height="16" rx="2" class="cursor-tag-bg" />
							<text :x="left - 32" y="11.5" text-anchor="end" class="cursor-tag-text">{{ money(activeCursor.price) }}</text>
						</g>
						<!-- X-axis Time Cursor Tag -->
						<g :transform="`translate(${Math.max(left, Math.min(right - 92, activeCursor.x - 46))}, ${bottom + 4})`">
							<rect x="0" y="0" width="92" height="17" rx="2" class="cursor-tag-bg" />
							<text x="46" y="12" text-anchor="middle" class="cursor-tag-text">{{ shortTime(activeCursor.time, timeSpanTrimmed) }}</text>
						</g>
					</g>

					<!-- Transparent interactive hit overlay -->
					<rect :x="left" :y="top" :width="plotWidth" :height="plotHeight" fill="transparent" class="plot-hit" />
				</svg>
			</div>

			<footer class="hm-footer">
				<div v-if="activeCursor" class="inspector-row">
					<span class="insp-time">{{ fullTime(activeCursor.time) }}</span>
					<span class="insp-chip"><em>Cursor</em> <strong class="val-gold">{{ money(activeCursor.price) }}</strong></span>
					<span class="insp-chip">
						<em>Cell</em>
						<strong>{{ activeCellData ? activeCellData.count : 0 }} {{ (activeCellData?.count || 0) === 1 ? 'listing' : 'listings' }}</strong>
						<small v-if="activeCellData" class="muted">({{ money(activeCellData.pLow) }}–{{ money(activeCellData.pHigh) }})</small>
					</span>
					<span v-if="activeColSummary" class="insp-chip"><em>Floor</em> <strong class="val-green">{{ money(activeColSummary.floor) }}</strong></span>
					<span v-if="activeColSummary" class="insp-chip"><em>Sell around</em> <strong class="val-blue">{{ money(activeColSummary.sell) }}</strong></span>
					<span v-if="activeColSummary" class="insp-chip muted">{{ activeColSummary.count }} total</span>
				</div>
				<div v-else class="legend-row">
					<span class="heat-legend">
						<span>Low</span>
						<i class="heat-bar" aria-hidden="true"></i>
						<span>Dense</span>
					</span>
					<span v-if="local.showLines"><i class="swatch sell-swatch" aria-hidden="true"></i>Sell around</span>
					<span v-if="local.showLines"><i class="swatch floor-swatch" aria-hidden="true"></i>Floor</span>
					<span class="legend-hint">Hover to inspect · Click to pin cursor</span>
				</div>
			</footer>
		</template>
	</section>
</template>

<script setup>
import { computed, reactive, watch, onMounted, onUnmounted, useTemplateRef } from 'vue';

const props = defineProps({
	observations: { type: Array, default: () => [] },
	priceBasis: { type: String, default: 'item' },
	selectedQuantity: { type: [Number, String], default: null },
});
const emit = defineEmits(['quantity', 'active-quantity']);

const local = reactive({
	width: 820,
	quantity: null,
	showLines: true,
	trimOpen: false,
	tFrom: 0,
	tTo: 100,
	pFrom: 0,
	pTo: 90,
	hover: null,
	pinned: null,
});

const container = useTemplateRef('container');
const svgEl = useTemplateRef('svgEl');
let resize;

onMounted(() => {
	resize = new ResizeObserver(entries => {
		const next = Math.max(280, Math.floor(entries[0].contentRect.width));
		if (next) local.width = next;
	});
	if (container.value) resize.observe(container.value);
});
onUnmounted(() => resize?.disconnect());

const allStackOptions = computed(() => {
	const counts = new Map();
	for (const row of props.observations) {
		counts.set(row.quantity, (counts.get(row.quantity) || 0) + 1);
	}
	return [...counts.entries()]
		.map(([quantity, count]) => ({ quantity, count }))
		.sort((a, b) => a.quantity - b.quantity);
});

// Pick the most common stack sizes first (always surfacing full stacks / singles) instead of slicing the smallest numbers.
const quickStackOptions = computed(() => {
	const all = allStackOptions.value;
	if (all.length <= 5) return all;
	const byPopularity = [...all].sort((a, b) => b.count - a.count || b.quantity - a.quantity);
	const chosen = new Map();
	for (const entry of byPopularity.slice(0, 4)) chosen.set(entry.quantity, entry);
	// Always keep singles (x1) and full stacks (x64 or max stack) if present.
	const single = all.find(o => o.quantity === 1);
	if (single && !chosen.has(1)) chosen.set(1, single);
	const full = all.find(o => o.quantity === 64) || all.at(-1);
	if (full && !chosen.has(full.quantity)) chosen.set(full.quantity, full);
	return [...chosen.values()].sort((a, b) => a.quantity - b.quantity);
});

const extraStackOptions = computed(() => {
	const quickSet = new Set(quickStackOptions.value.map(o => o.quantity));
	return allStackOptions.value.filter(o => !quickSet.has(o.quantity));
});

const isExtraQuantity = computed(() =>
	typeof local.quantity === 'number' && extraStackOptions.value.some(o => o.quantity === local.quantity)
);

// Sync with URL-selected quantity when provided, otherwise default to the most common stack size.
watch([allStackOptions, () => props.selectedQuantity], ([opts, wanted]) => {
	if (!opts.length) {
		local.quantity = wanted ?? 'all';
		return;
	}
	if (wanted === 'all') {
		local.quantity = 'all';
	} else if (typeof wanted === 'number' && opts.some(o => o.quantity === wanted)) {
		local.quantity = wanted;
	} else if (local.quantity === null || (local.quantity !== 'all' && !opts.some(o => o.quantity === local.quantity))) {
		const dominant = [...opts].sort((a, b) => b.count - a.count || b.quantity - a.quantity)[0];
		local.quantity = dominant.quantity;
	}
	local.hover = null;
	local.pinned = null;
}, { immediate: true });

watch(() => local.quantity, value => emit('active-quantity', value), { immediate: true });

function selectQuantity(q) {
	local.quantity = q;
	local.hover = null;
	local.pinned = null;
	emit('quantity', q);
}

const unitLabel = computed(() => {
	if (props.priceBasis === 'stack' && typeof local.quantity === 'number') return `Price / x${local.quantity}`;
	return props.priceBasis === 'stack' ? 'Price / stack' : 'Price / item';
});

function rowPrice(row) {
	if (props.priceBasis === 'stack') return row.price;
	return row.unitPrice;
}

const baseObs = computed(() => {
	const list = local.quantity === 'all' || local.quantity === null
		? props.observations
		: props.observations.filter(row => row.quantity === local.quantity);
	return list
		.map(row => ({ at: row.observedAt, price: rowPrice(row), scanId: row.scanId }))
		.filter(row => Number.isFinite(row.at) && Number.isFinite(row.price))
		.sort((a, b) => a.at - b.at);
});

const fullTimeRange = computed(() => {
	if (!baseObs.value.length) return { min: 0, max: 1 };
	const min = baseObs.value[0].at;
	const max = baseObs.value.at(-1).at;
	return { min, max: max > min ? max : min + 60000 };
});
const timeSpanFull = computed(() => fullTimeRange.value.max - fullTimeRange.value.min);

const timeBounds = computed(() => {
	const { min, max } = fullTimeRange.value;
	const span = max - min;
	return {
		low: min + span * (local.tFrom / 100),
		high: min + span * (local.tTo / 100),
	};
});
const timeSpanTrimmed = computed(() => Math.max(1, timeBounds.value.high - timeBounds.value.low));

const timeFiltered = computed(() =>
	baseObs.value.filter(row => row.at >= timeBounds.value.low - 1 && row.at <= timeBounds.value.high + 1)
);

function quantile(sorted, fraction) {
	if (!sorted.length) return 0;
	const pos = (sorted.length - 1) * fraction;
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const priceBounds = computed(() => {
	const prices = timeFiltered.value.map(r => r.price).sort((a, b) => a - b);
	if (!prices.length) return { low: 0, high: 1 };
	const low = quantile(prices, local.pFrom / 100);
	const high = quantile(prices, local.pTo / 100);
	return { low, high: high > low ? high : low * 1.05 + 1 };
});

const inRangeObs = computed(() =>
	timeFiltered.value.filter(row => row.price >= priceBounds.value.low - 1e-6 && row.price <= priceBounds.value.high + 1e-6)
);

const shownCount = computed(() => inRangeObs.value.length);
const trimmedCount = computed(() => Math.max(0, baseObs.value.length - inRangeObs.value.length));
const trimActive = computed(() => local.tFrom > 0 || local.tTo < 100 || local.pFrom > 0 || local.pTo !== 90);

function setTime(key, value) {
	if (key === 'tFrom') {
		local.tFrom = Math.min(value, local.tTo - 5);
	} else {
		local.tTo = Math.max(value, local.tFrom + 5);
	}
	local.pinned = null;
}
function setPrice(key, value) {
	if (key === 'pFrom') {
		local.pFrom = Math.min(value, local.pTo - 5);
	} else {
		local.pTo = Math.max(value, local.pFrom + 5);
	}
	local.pinned = null;
}
function resetTrim() {
	local.tFrom = 0;
	local.tTo = 100;
	local.pFrom = 0;
	local.pTo = 90;
	local.pinned = null;
}

const chartHeight = 250;
const left = 78;
const right = computed(() => Math.max(left + 120, local.width - 18));
const top = 12;
const bottom = 214;
const plotWidth = computed(() => right.value - left);
const plotHeight = bottom - top;

const distinctVisits = computed(() => new Set(inRangeObs.value.map(r => r.scanId || Math.floor(r.at / 60000))).size);
const colCount = computed(() => {
	const maxFit = Math.max(6, Math.floor(plotWidth.value / 24));
	const visits = distinctVisits.value;
	if (visits >= 2 && visits <= 14) return Math.min(maxFit, visits);
	return Math.min(maxFit, 24);
});
const rowCount = 12;

const grid = computed(() => {
	const cols = colCount.value;
	const rows = rowCount;
	const tMin = timeBounds.value.low;
	const tSpan = Math.max(1, timeBounds.value.high - tMin);
	const pMin = priceBounds.value.low;
	const pSpan = Math.max(0.01, priceBounds.value.high - pMin);

	const counts = Array.from({ length: cols }, () => Array(rows).fill(0));
	const colPrices = Array.from({ length: cols }, () => []);

	for (const obs of inRangeObs.value) {
		const c = Math.min(cols - 1, Math.max(0, Math.floor(((obs.at - tMin) / tSpan) * cols)));
		const r = Math.min(rows - 1, Math.max(0, Math.floor(((obs.price - pMin) / pSpan) * rows)));
		counts[c][r]++;
		colPrices[c].push(obs.price);
	}

	let maxCount = 0;
	for (let c = 0; c < cols; c++) {
		for (let r = 0; r < rows; r++) if (counts[c][r] > maxCount) maxCount = counts[c][r];
	}

	const colW = plotWidth.value / cols;
	const rowH = plotHeight / rows;
	const padX = colW > 14 ? 2 : 1;
	const padY = 1.5;

	const cells = [];
	const cellMap = new Map();
	for (let c = 0; c < cols; c++) {
		for (let r = 0; r < rows; r++) {
			const count = counts[c][r];
			if (!count) continue;
			const x = left + c * colW + padX / 2;
			const y = bottom - (r + 1) * rowH + padY / 2;
			const pLow = pMin + (r / rows) * pSpan;
			const pHigh = pMin + ((r + 1) / rows) * pSpan;
			const entry = {
				key: `${c}-${r}`,
				col: c,
				row: r,
				count,
				ratio: maxCount > 0 ? count / maxCount : 0,
				x,
				y,
				w: Math.max(2, colW - padX),
				h: Math.max(2, rowH - padY),
				pLow,
				pHigh,
			};
			cells.push(entry);
			cellMap.set(entry.key, entry);
		}
	}

	const colSummaries = colPrices.map((list, c) => {
		if (!list.length) return null;
		const sorted = [...list].sort((a, b) => a - b);
		const floor = sorted[0];
		const sell = quantile(sorted, 0.35);
		return {
			col: c,
			cx: left + (c + 0.5) * colW,
			count: sorted.length,
			floor,
			sell,
		};
	});

	return { cols, rows, colW, rowH, cells, cellMap, colSummaries, maxCount, pMin, pSpan, tMin, tSpan };
});

function priceToY(price) {
	const { pMin, pSpan } = grid.value;
	return bottom - ((price - pMin) / pSpan) * plotHeight;
}

const overlayLines = computed(() => {
	const active = grid.value.colSummaries.filter(Boolean);
	if (active.length < 2) return { floorPath: '', sellPath: '' };
	const floorPath = active.map(c => `${c.cx.toFixed(1)},${priceToY(c.floor).toFixed(1)}`).join(' ');
	const sellPath = active.map(c => `${c.cx.toFixed(1)},${priceToY(c.sell).toFixed(1)}`).join(' ');
	return { floorPath, sellPath };
});

const periodDelta = computed(() => {
	const active = grid.value.colSummaries.filter(Boolean);
	if (active.length < 2) return null;
	const first = active[0].sell;
	const last = active.at(-1).sell;
	if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(last)) return null;
	return ((last - first) / first) * 100;
});

const yTicks = computed(() =>
	Array.from({ length: 5 }, (_, i) => {
		const frac = i / 4;
		const value = grid.value.pMin + frac * grid.value.pSpan;
		return { value, y: bottom - frac * plotHeight };
	})
);

const xTicks = computed(() => {
	const maxLabels = Math.max(2, Math.min(5, Math.floor(plotWidth.value / 115)));
	return Array.from({ length: maxLabels }, (_, i) => {
		const frac = i / (maxLabels - 1);
		const at = grid.value.tMin + frac * grid.value.tSpan;
		const anchor = i === 0 ? 'start' : i === maxLabels - 1 ? 'end' : 'middle';
		return { index: i, x: left + frac * plotWidth.value, anchor, label: shortTime(at, timeSpanTrimmed.value) };
	});
});

function cellColor(ratio) {
	const t = Math.pow(Math.max(0.05, Math.min(1, ratio)), 0.72);
	if (t < 0.45) {
		const k = t / 0.45;
		return `rgba(${Math.round(36 + k * 54)}, ${Math.round(92 + k * 78)}, ${Math.round(165 + k * 75)}, ${(0.28 + k * 0.36).toFixed(2)})`;
	}
	if (t < 0.78) {
		const k = (t - 0.45) / 0.33;
		return `rgba(${Math.round(90 + k * 90)}, ${Math.round(170 + k * 52)}, ${Math.round(240 - k * 25)}, ${(0.64 + k * 0.22).toFixed(2)})`;
	}
	const k = (t - 0.78) / 0.22;
	return `rgba(${Math.round(180 + k * 75)}, ${Math.round(222 + k * 30)}, ${Math.round(215 - k * 85)}, ${(0.86 + k * 0.12).toFixed(2)})`;
}

function cursorFromEvent(event) {
	const el = svgEl.value;
	if (!el) return null;
	const rect = el.getBoundingClientRect();
	if (!rect.width || !rect.height) return null;
	const sx = ((event.clientX - rect.left) / rect.width) * local.width;
	const sy = ((event.clientY - rect.top) / rect.height) * chartHeight;
	if (sx < left || sx > right.value || sy < top || sy > bottom) return null;
	const col = Math.min(grid.value.cols - 1, Math.max(0, Math.floor((sx - left) / grid.value.colW)));
	const row = Math.min(grid.value.rows - 1, Math.max(0, Math.floor((bottom - sy) / grid.value.rowH)));
	const time = grid.value.tMin + ((sx - left) / plotWidth.value) * grid.value.tSpan;
	const price = grid.value.pMin + ((bottom - sy) / plotHeight) * grid.value.pSpan;
	return { x: sx, y: sy, col, row, time, price };
}

function onPointerMove(event) { local.hover = cursorFromEvent(event); }
function onPointerLeave() { local.hover = null; }
function onPointerClick(event) {
	const pt = cursorFromEvent(event);
	if (!pt) { local.pinned = null; return; }
	if (local.pinned && local.pinned.col === pt.col && local.pinned.row === pt.row) local.pinned = null;
	else local.pinned = pt;
}

const activeCursor = computed(() => local.hover || local.pinned);
const activeCellData = computed(() => activeCursor.value ? grid.value.cellMap.get(`${activeCursor.value.col}-${activeCursor.value.row}`) || null : null);
const activeCellRect = computed(() => {
	if (!activeCursor.value) return null;
	const { col, row } = activeCursor.value;
	const { colW, rowH } = grid.value;
	const padX = colW > 14 ? 2 : 1;
	const padY = 1.5;
	return {
		x: left + col * colW + padX / 2,
		y: bottom - (row + 1) * rowH + padY / 2,
		w: Math.max(2, colW - padX),
		h: Math.max(2, rowH - padY),
	};
});
const activeColSummary = computed(() => activeCursor.value ? grid.value.colSummaries[activeCursor.value.col] || null : null);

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
.heatmap-card {
	display: flex;
	flex-direction: column;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.hm-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.hm-title-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.hm-title-group h3 {
	margin: 0;
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
}
.hm-meta {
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
.hm-controls {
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
.extra-qty-select {
	min-height: 24px;
	padding: 2px 18px 2px 6px;
	border: 1px solid transparent;
	border-radius: 2px;
	background-color: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	appearance: none;
	background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%);
	background-position: calc(100% - 9px) 50%, calc(100% - 5px) 50%;
	background-size: 4px 4px, 4px 4px;
	background-repeat: no-repeat;
	cursor: pointer;
}
.extra-qty-select:hover { color: var(--white); background-color: #222; }
.extra-qty-select.active {
	background-color: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.line-toggle, .trim-toggle {
	background: #101010;
	border-color: color-mix(in srgb, var(--line) 75%, transparent);
}
.trim-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--accent);
}

/* Dual-End Range Trimmers */
.trim-panel {
	display: grid;
	grid-template-columns: minmax(180px, 1fr) minmax(180px, 1fr) auto;
	align-items: center;
	gap: 10px 14px;
	padding: 8px 12px;
	background: #101010;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.trim-group {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
}
.trim-divider {
	border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	padding-left: 14px;
}
.trim-head {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 4px 8px;
	font-size: 11px;
	color: var(--muted);
}
.trim-head output {
	color: var(--accent);
	font-variant-numeric: tabular-nums;
}
.dual-range {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 8px;
}
.dual-range label {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 10px;
	color: var(--muted);
}
.dual-range input[type='range'] {
	width: 100%;
	min-height: 18px;
	padding: 0;
	border: 0;
	background: transparent;
	accent-color: var(--accent);
}
.reset-btn {
	min-height: 28px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #181818;
	color: var(--text);
	font-size: 11px;
}
.reset-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }

.hm-empty {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 16px 12px;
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
.inline-reset {
	background: none;
	border: 0;
	padding: 0;
	color: var(--accent);
	text-decoration: underline;
	font-size: inherit;
}

.hm-stage {
	padding: 6px 6px 2px;
	background: #0f0f0f;
}
.hm-svg {
	display: block;
	width: 100%;
	height: auto;
	overflow: visible;
	user-select: none;
}
.plot-hit { cursor: crosshair; }
.grid-line {
	stroke: color-mix(in srgb, var(--line) 42%, transparent);
	stroke-dasharray: 2 4;
}
.grid-v { opacity: 0.55; }
.axis-label, .axis-title {
	fill: var(--muted);
	font: var(--font-code);
	font-size: 11px;
}
.hm-cell { transition: opacity .1s ease; }
.cell-focus {
	fill: none;
	stroke: var(--accent);
	stroke-width: 1.5;
}
.sell-line {
	fill: none;
	stroke: #e8f4ff;
	stroke-width: 1.7;
	stroke-linejoin: round;
	stroke-linecap: round;
	opacity: 0.9;
}
.floor-line {
	fill: none;
	stroke: var(--online);
	stroke-width: 1.4;
	stroke-dasharray: 4 3;
	stroke-linejoin: round;
	opacity: 0.9;
}
.crosshair {
	stroke: color-mix(in srgb, var(--accent) 65%, transparent);
	stroke-width: 1;
	stroke-dasharray: 3 3;
}
.cursor-tag-bg {
	fill: #1f1f14;
	stroke: color-mix(in srgb, var(--accent) 70%, transparent);
	stroke-width: 1;
}
.cursor-tag-text {
	fill: var(--accent);
	font: var(--font-code);
	font-size: 10px;
}

.hm-footer {
	display: flex;
	align-items: center;
	min-height: 34px;
	padding: 6px 12px;
	background: #161616;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	font-size: 11px;
}
.inspector-row, .legend-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 14px;
	width: 100%;
	color: var(--muted);
}
.insp-time {
	color: var(--accent);
	font-variant-numeric: tabular-nums;
	margin-right: auto;
}
.insp-chip {
	display: inline-flex;
	align-items: baseline;
	gap: 5px;
	font-variant-numeric: tabular-nums;
}
.insp-chip em { font-style: normal; color: var(--muted); }
.insp-chip strong { font-weight: normal; color: var(--white); }
.val-gold { color: var(--accent) !important; }
.val-blue { color: var(--price-listed) !important; }
.val-green { color: var(--online) !important; }

.heat-legend {
	display: inline-flex;
	align-items: center;
	gap: 6px;
}
.heat-bar {
	display: inline-block;
	width: 58px;
	height: 8px;
	border-radius: 2px;
	background: linear-gradient(90deg, rgba(42, 100, 175, 0.35), rgba(110, 190, 255, 0.78), rgba(255, 245, 135, 0.96));
	border: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.swatch {
	display: inline-block;
	width: 10px;
	height: 2px;
	margin-right: 5px;
	vertical-align: middle;
}
.sell-swatch { background: #e8f4ff; }
.floor-swatch { border-top: 2px dashed var(--online); height: 0; }
.legend-hint {
	margin-left: auto;
	color: color-mix(in srgb, var(--muted) 75%, transparent);
}

@media (max-width: 760px) {
	.trim-panel { grid-template-columns: 1fr; }
	.trim-divider { border-left: 0; border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); padding: 8px 0 0; }
}
@media (max-width: 600px) {
	.legend-hint { display: none; }
	.insp-time { flex-basis: 100%; }
}
</style>
