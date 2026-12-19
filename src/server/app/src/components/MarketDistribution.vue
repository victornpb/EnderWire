<template>
	<section ref="plot" class="distribution" aria-label="Price by stack quantity">
		<header class="dist-header">
			<div class="dist-title-group">
				<h3>Price vs stack size</h3>
				<span v-if="profile && chartGroups.length" class="dist-meta">
					{{ number(shownObservations) }} listings<template v-if="hiddenHighCount > 0"> · {{ number(hiddenHighCount) }} high asks hidden</template>
				</span>
			</div>
			<div class="dist-header-right">
				<label v-if="profiles.length > 1" class="inline-select">
					<span class="sr-only">Variant</span>
					<select :value="profile?.variant" aria-label="Variant" @change="selectVariant($event.target.value)">
						<option v-for="entry in profiles" :key="entry.variant" :value="entry.variant">{{ entry.name }}{{ entry.details.length ? ' · ' + entry.details.join(' / ') : '' }}</option>
					</select>
				</label>
				<button type="button" class="help-btn" popovertarget="market-dist-help" aria-label="Chart help" title="How to read this chart">?</button>
				<div id="market-dist-help" class="dist-popover" popover>
					<div class="popover-body">
						<strong>Price vs stack size</strong>
						<p>Stack sizes run left to right; price runs bottom to top. Overpriced listings rarely sell, so the top tail of each stack size is hidden by default using the <strong>Cheapest</strong> slider.</p>
						<p>Use <strong>Dots</strong> + <strong>Cluster</strong> to see where realistic listings bunch up, or switch to <strong>Range</strong> for vertical box plots.</p>
					</div>
				</div>
			</div>
		</header>

		<div v-if="!profile" class="dist-empty">
			<span class="empty-dot" aria-hidden="true"></span>
			<p>Select an item to compare realistic prices across stack sizes.</p>
		</div>

		<template v-else>
			<div class="dist-toolbar">
				<div class="seg-group" role="group" aria-label="Plot">
					<button type="button" class="seg-btn" :class="{ active: plotMode === 'scatter' }" :aria-pressed="plotMode === 'scatter'" @click="$emit('setting', 'distributionPlot', 'scatter')">Dots</button>
					<button type="button" class="seg-btn" :class="{ active: plotMode === 'candles' }" :aria-pressed="plotMode === 'candles'" @click="$emit('setting', 'distributionPlot', 'candles')">Range</button>
				</div>
				<div class="seg-group" role="group" aria-label="Sample">
					<button type="button" class="seg-btn" :class="{ active: scope === 'all' }" :aria-pressed="scope === 'all'" @click="$emit('setting', 'distributionScope', 'all')">Period</button>
					<button type="button" class="seg-btn" :class="{ active: scope === 'latest' }" :aria-pressed="scope === 'latest'" @click="$emit('setting', 'distributionScope', 'latest')">Latest visit</button>
				</div>
				<div class="seg-group" role="group" aria-label="Price display">
					<button type="button" class="seg-btn" :class="{ active: local.priceMode === 'stack' }" :aria-pressed="local.priceMode === 'stack'" :title="'Normalize all stack sizes to equivalent price per x' + refStackSize" @click="setPriceMode('stack')">{{ refStackSize > 1 ? 'Per x' + refStackSize : 'Per stack' }}</button>
					<button type="button" class="seg-btn" :class="{ active: local.priceMode === 'item' }" :aria-pressed="local.priceMode === 'item'" title="Normalize all stack sizes to price per single item" @click="setPriceMode('item')">Per item</button>
					<button type="button" class="seg-btn" :class="{ active: local.priceMode === 'total' }" :aria-pressed="local.priceMode === 'total'" title="Show raw absolute listing price" @click="setPriceMode('total')">Absolute</button>
				</div>
				<div class="toolbar-right">
					<label class="compact-select">
						<span>Scale</span>
						<select :value="scale" aria-label="Price scale" @change="$emit('setting', 'distributionScale', $event.target.value)">
							<option value="auto">Auto</option>
							<option value="linear">Linear</option>
							<option value="log">Log</option>
						</select>
					</label>
				</div>
			</div>

			<div class="slider-strip">
				<label class="slider-field">
					<span class="slider-label">Cheapest</span>
					<input v-model.number="local.topKeep" type="range" min="50" max="100" step="5" aria-label="Show cheapest percentage of offers">
					<output class="slider-val">{{ local.topKeep === 100 ? 'All' : local.topKeep + '%' }}</output>
				</label>
				<label v-if="plotMode === 'scatter'" class="slider-field cluster-divider">
					<span class="slider-label">Cluster</span>
					<input v-model.number="local.cluster" type="range" min="0" max="25" step="1" aria-label="Cluster similar prices">
					<output class="slider-val">{{ local.cluster === 0 ? 'Off' : local.cluster + '%' }}</output>
				</label>
				<span v-if="plotMode === 'scatter' && local.cluster > 0" class="slider-meta">{{ clusteredDotCount }} clusters</span>
			</div>

			<div v-if="!chartGroups.length" class="dist-empty">
				<p>No listings available in this sample.</p>
			</div>

			<template v-else>
				<div class="chart-stage">
					<svg
						ref="svgEl"
						class="price-chart"
						:viewBox="'0 0 ' + local.width + ' ' + chartHeight"
						role="img"
						aria-label="Asking price by stack quantity"
						@mousemove="onPointerMove"
						@mouseleave="onPointerLeave"
					>
						<g v-for="tick in yTicks" :key="tick.value">
							<line class="grid" :x1="left" :x2="right" :y1="tick.y" :y2="tick.y" />
							<text class="axis-label" :x="left - 8" :y="tick.y + 3.5" text-anchor="end">{{ money(tick.value) }}</text>
						</g>
						<text class="axis-title" x="14" :y="(top + bottom) / 2" text-anchor="middle" :transform="'rotate(-90 14 ' + ((top + bottom) / 2) + ')'">{{ priceAxisLabel }}{{ logarithmic ? ' (log)' : '' }}</text>
						<g v-for="(group, index) in chartGroups" :key="group.key" class="price-mark" :class="{ chosen: group === selectedGroup }" @click="$emit('setting', 'distributionQuantity', group.quantity)">
							<line class="row-guide" :x1="x(index)" :x2="x(index)" :y1="top" :y2="bottom" />
							<rect v-if="group === selectedGroup" class="selected-band" :x="x(index) - Math.min(28, step * 0.44)" :y="top" :width="Math.min(56, step * 0.88)" :height="plotHeight" rx="3" />
							<rect class="hit-area" :x="x(index) - step / 2" :y="top" :width="step" :height="plotHeight" />
							<g v-if="plotMode === 'candles'">
								<line class="whisker" :x1="x(index)" :x2="x(index)" :y1="y(group.min)" :y2="y(group.max)" />
								<line class="cap" :x1="x(index) - 6" :x2="x(index) + 6" :y1="y(group.min)" :y2="y(group.min)" />
								<line class="cap" :x1="x(index) - 6" :x2="x(index) + 6" :y1="y(group.max)" :y2="y(group.max)" />
								<rect class="candle" :x="x(index) - candleWidth / 2" :y="y(group.upper)" :width="candleWidth" :height="Math.max(3, y(group.lower) - y(group.upper))" rx="2" />
								<line class="median" :x1="x(index) - candleWidth / 2" :x2="x(index) + candleWidth / 2" :y1="y(group.median)" :y2="y(group.median)" />
							</g>
							<g v-else>
								<g v-for="(point, pointIndex) in group.clusters" :key="pointIndex" class="dot-group">
									<circle class="dot" :class="{ clustered: point.merged > 1 || point.observations > 1, hovered: hoveredCluster?.groupIndex === index && hoveredCluster?.pointIndex === pointIndex }" :cx="x(index) + (local.cluster > 0 ? 0 : jitter(pointIndex, group.clusters.length))" :cy="y(point.price)" :r="dotSize(point.observations)">
										<title v-if="point.merged > 1">{{ group.label }} · {{ money(point.minPrice) }}–{{ money(point.maxPrice) }} (avg {{ money(point.price) }}) / {{ priceUnitLabel }} · {{ number(point.observations) }} listings ({{ point.merged }} prices)</title>
										<title v-else>{{ group.label }} · {{ money(point.price) }} / {{ priceUnitLabel }} · {{ number(point.observations) }} {{ point.observations === 1 ? 'listing' : 'listings' }}</title>
									</circle>
									<text v-if="point.observations > 1 && dotSize(point.observations) >= 8.5" class="dot-count" :x="x(index) + (local.cluster > 0 ? 0 : jitter(pointIndex, group.clusters.length))" :y="y(point.price) + 3.5" text-anchor="middle">{{ point.observations }}</text>
								</g>
							</g>
							<text v-if="labelVisible(index)" class="quantity-label" :class="{ active: group === selectedGroup }" :x="x(index)" :y="bottom + 18" text-anchor="middle">{{ group.label }}</text>
							<title>{{ group.label }}: buy below {{ money(group.lower) }}, sell around {{ money(group.sellPrice) }} / {{ priceUnitLabel }}; {{ number(group.totalObservations) }} listings</title>
						</g>

						<!-- 2D Hover Crosshair Cursor -->
						<g v-if="local.hover" class="cursor-layer" pointer-events="none">
							<line class="crosshair" :x1="local.hover.x" :x2="local.hover.x" :y1="top" :y2="bottom" />
							<line class="crosshair" :x1="left" :x2="right" :y1="local.hover.y" :y2="local.hover.y" />
							<circle
								v-if="hoveredCluster"
								class="dot-focus-ring"
								:cx="hoveredCluster.cx"
								:cy="hoveredCluster.cy"
								:r="hoveredCluster.r + 3.5"
							/>
							<!-- Y-axis Price Tag -->
							<g :transform="`translate(24, ${Math.max(top, Math.min(bottom - 16, local.hover.y - 8))})`">
								<rect x="0" y="0" :width="left - 28" height="16" rx="2" class="cursor-tag-bg" />
								<text :x="left - 32" y="11.5" text-anchor="end" class="cursor-tag-text">{{ money(local.hover.price) }}</text>
							</g>
							<!-- X-axis Stack Size Tag -->
							<g v-if="hoveredGroup" :transform="`translate(${Math.max(left, Math.min(right - 46, x(local.hover.colIndex) - 23))}, ${bottom + 4})`">
								<rect x="0" y="0" width="46" height="17" rx="2" class="cursor-tag-bg" />
								<text x="23" y="12" text-anchor="middle" class="cursor-tag-text">{{ hoveredGroup.label }}</text>
							</g>
						</g>

						<text class="axis-title" :x="(left + right) / 2" :y="chartHeight - 6" text-anchor="middle">Stack size</text>
					</svg>
				</div>

				<div v-if="displayGroup" class="selection-strip">
					<span class="sel-qty">{{ displayGroup.label }}</span>
					<span v-if="local.hover" class="sel-stat"><em>Cursor</em> <strong class="val-gold">{{ money(local.hover.price) }}</strong></span>
					<span v-if="hoveredCluster" class="sel-stat">
						<em>Cluster</em>
						<strong class="val-gold">{{ number(hoveredCluster.point.observations) }} {{ hoveredCluster.point.observations === 1 ? 'listing' : 'listings' }}</strong>
						<small v-if="hoveredCluster.point.merged > 1" class="muted">({{ money(hoveredCluster.point.minPrice) }}–{{ money(hoveredCluster.point.maxPrice) }})</small>
						<small v-else class="muted">(@ {{ money(hoveredCluster.point.price) }})</small>
					</span>
					<template v-else>
						<span class="sel-stat"><em>Floor</em> <strong class="val-low">{{ money(displayGroup.min) }}</strong></span>
						<span class="sel-stat"><em>Buy below</em> <strong class="val-low">{{ money(displayGroup.lower) }}</strong></span>
						<span class="sel-stat"><em>Sell around</em> <strong class="val-median">{{ money(displayGroup.sellPrice) }}</strong></span>
						<span class="sel-stat"><em>Typical</em> <strong>{{ money(displayGroup.median) }}</strong></span>
					</template>
					<span class="sel-stat muted sel-count">{{ number(displayGroup.totalObservations) }} listings</span>
				</div>
			</template>
		</template>
	</section>
</template>

<script setup>
import { computed, reactive, onMounted, onUnmounted, useTemplateRef } from 'vue';

const props = defineProps({
	profiles: { type: Array, required: true },
	scope: { type: String, required: true },
	scale: { type: String, required: true },
	quantity: { type: Number, required: true },
	plotMode: { type: String, required: true },
	priceBasis: { type: String, required: true },
});

const emit = defineEmits(['setting', 'variant']);
const priceModeKey = 'market-dist-price-mode';
function loadPriceMode() {
	try {
		const saved = localStorage.getItem(priceModeKey);
		if (saved === 'stack' || saved === 'item' || saved === 'total') return saved;
	} catch { }
	return 'stack';
}
const local = reactive({ variant: '', width: 820, topKeep: 85, cluster: 6, priceMode: loadPriceMode(), hover: null });
function setPriceMode(mode) {
	local.priceMode = mode;
	try { localStorage.setItem(priceModeKey, mode); } catch { }
}
const plot = useTemplateRef('plot');
const svgEl = useTemplateRef('svgEl');
let resize;

onMounted(() => {
	resize = new ResizeObserver(entries => {
		const next = Math.max(280, Math.floor(entries[0].contentRect.width));
		if (next) local.width = next;
	});
	if (plot.value) resize.observe(plot.value);
});
onUnmounted(() => resize?.disconnect());

function selectVariant(value) {
	local.variant = value;
	emit('variant', value);
}

const profile = computed(() => props.profiles.find(entry => entry.variant === local.variant) || props.profiles[0]);
const sizes = computed(() => profile.value?.[props.scope]?.sizes || []);
const refStackSize = computed(() => {
	const maxQty = sizes.value.reduce((max, s) => Math.max(max, s.quantity || 1), 1);
	if (maxQty > 64) return maxQty;
	if (maxQty > 16) return 64;
	if (maxQty > 1) return 16;
	return 1;
});
const priceAxisLabel = computed(() => {
	if (local.priceMode === 'item') return 'Price / item';
	if (local.priceMode === 'total') return 'Listing price';
	return refStackSize.value > 1 ? `Price / x${refStackSize.value}` : 'Price / stack';
});
const priceUnitLabel = computed(() => {
	if (local.priceMode === 'item') return 'item';
	if (local.priceMode === 'total') return 'listing';
	return refStackSize.value > 1 ? `x${refStackSize.value}` : 'stack';
});

function shownPrice(price, quantity) {
	if (local.priceMode === 'item') return price;
	if (local.priceMode === 'total') return price * quantity;
	return price * refStackSize.value;
}

function weighted(levels, fraction) {
	const total = levels.reduce((sum, item) => sum + item.observations, 0);
	const target = Math.max(0, Math.ceil(total * fraction) - 1);
	let seen = 0;
	for (const item of levels) {
		seen += item.observations;
		if (seen > target) return item.price;
	}
	return levels.at(-1)?.price || 0;
}

// Keep the lowest topKeep% of listings per stack size so absurd unsold high offers never squash the chart.
const filteredGroups = computed(() =>
	sizes.value.map(size => {
		const allLevels = size.levels
			.map(level => ({ ...level, price: shownPrice(level.price, size.quantity) }))
			.sort((a, b) => a.price - b.price);
		if (!allLevels.length) return null;
		const totalObservations = allLevels.reduce((sum, item) => sum + item.observations, 0);
		let levels = allLevels;
		if (local.topKeep < 100 && allLevels.length > 1) {
			const cutoff = weighted(allLevels, local.topKeep / 100);
			const kept = allLevels.filter(level => level.price <= cutoff);
			if (kept.length) levels = kept;
		}
		const observations = levels.reduce((sum, item) => sum + item.observations, 0);
		return {
			key: String(size.quantity),
			label: 'x' + size.quantity,
			quantity: size.quantity,
			levels,
			observations,
			totalObservations,
			hiddenHigh: Math.max(0, totalObservations - observations),
			min: levels[0].price,
			max: levels.at(-1).price,
			lower: weighted(allLevels, 0.25),
			sellPrice: weighted(allLevels, 0.35),
			median: weighted(allLevels, 0.5),
			upper: weighted(levels, 0.75),
		};
	}).filter(Boolean)
);

const shownObservations = computed(() => filteredGroups.value.reduce((sum, g) => sum + g.observations, 0));
const hiddenHighCount = computed(() => filteredGroups.value.reduce((sum, g) => sum + g.hiddenHigh, 0));

const allPrices = computed(() => filteredGroups.value.flatMap(group => [group.min, group.lower, group.median, group.upper, group.max]).filter(Number.isFinite));
const minPrice = computed(() => allPrices.value.length ? Math.min(...allPrices.value) : 0);
const maxPrice = computed(() => allPrices.value.length ? Math.max(...allPrices.value) : 1);
const logarithmic = computed(() => props.scale === 'log' || (props.scale === 'auto' && maxPrice.value / Math.max(0.01, minPrice.value) > 10));

function axisCoord(price) { return logarithmic.value ? Math.log(Math.max(0.01, price)) : price; }

function clusterLevels(levels) {
	if (!levels.length) return [];
	if (local.cluster <= 0) {
		return levels.map(level => ({ price: level.price, minPrice: level.price, maxPrice: level.price, observations: level.observations, merged: 1 }));
	}
	const low = Math.max(0.01, minPrice.value);
	const high = Math.max(low * 1.01, maxPrice.value);
	const span = Math.max(1e-6, axisCoord(high) - axisCoord(low));
	const threshold = (local.cluster / 100) * span;
	const clusters = [];
	let current = null;
	for (const level of levels) {
		const coord = axisCoord(level.price);
		if (!current) {
			current = { weightedSum: level.price * level.observations, observations: level.observations, minPrice: level.price, maxPrice: level.price, merged: 1, center: coord };
			continue;
		}
		if (coord - current.center <= threshold) {
			current.weightedSum += level.price * level.observations;
			current.observations += level.observations;
			current.maxPrice = level.price;
			current.merged++;
			current.center = axisCoord(current.weightedSum / current.observations);
		} else {
			clusters.push({ price: current.weightedSum / current.observations, minPrice: current.minPrice, maxPrice: current.maxPrice, observations: current.observations, merged: current.merged });
			current = { weightedSum: level.price * level.observations, observations: level.observations, minPrice: level.price, maxPrice: level.price, merged: 1, center: coord };
		}
	}
	if (current) {
		clusters.push({ price: current.weightedSum / current.observations, minPrice: current.minPrice, maxPrice: current.maxPrice, observations: current.observations, merged: current.merged });
	}
	return clusters;
}

const chartGroups = computed(() => filteredGroups.value.map(group => ({
	...group,
	clusters: clusterLevels(group.levels),
})));

const clusteredDotCount = computed(() => chartGroups.value.reduce((sum, group) => sum + group.clusters.length, 0));
const maxClusterObs = computed(() => chartGroups.value.reduce((max, group) => Math.max(max, ...group.clusters.map(c => c.observations)), 1));

const selectedGroup = computed(() =>
	chartGroups.value.find(group => group.quantity === props.quantity) || chartGroups.value[0]
);

const left = 84;
const right = computed(() => Math.max(left + 120, local.width - 20));
const plotWidth = computed(() => right.value - left);
const top = 16;
const bottomMargin = 46;
const chartHeight = computed(() => 290);
const bottom = computed(() => chartHeight.value - bottomMargin);
const plotHeight = computed(() => bottom.value - top);
const step = computed(() => plotWidth.value / Math.max(1, chartGroups.value.length));
const candleWidth = computed(() => Math.min(26, Math.max(8, step.value * 0.42)));

function x(index) { return left + step.value * (index + 0.5); }

function y(value) {
	const low = Math.max(0.01, minPrice.value);
	const high = Math.max(low * 1.01, maxPrice.value);
	const a = logarithmic.value ? Math.log(low) : low;
	const b = logarithmic.value ? Math.log(high) : high;
	const v = logarithmic.value ? Math.log(Math.max(0.01, value)) : value;
	return bottom.value - ((v - a) / (b - a)) * plotHeight.value;
}

const yTicks = computed(() => {
	const count = 5;
	return Array.from({ length: count }, (_, index) => {
		const fraction = index / (count - 1);
		const low = Math.max(0.01, minPrice.value);
		const high = Math.max(low * 1.01, maxPrice.value);
		const value = logarithmic.value
			? Math.exp(Math.log(low) + fraction * (Math.log(high) - Math.log(low)))
			: low + fraction * (high - low);
		return { value, y: y(value) };
	});
});

function labelVisible(index) {
	const interval = Math.max(1, Math.ceil(chartGroups.value.length / Math.max(1, Math.floor(plotWidth.value / 36))));
	return index % interval === 0 || index === chartGroups.value.length - 1;
}
function jitter(index, count) { return count < 2 ? 0 : ((index % 5) - 2) * Math.min(2.4, step.value / 14); }
function dotSize(observations) {
	const maxR = Math.min(18, Math.max(8, step.value * 0.36));
	if (observations <= 1) return 4;
	const scaleMax = Math.max(maxClusterObs.value, 16);
	return Math.min(maxR, 4 + Math.sqrt((observations - 1) / (scaleMax - 1)) * (maxR - 4));
}

function yToPrice(sy) {
	const frac = Math.max(0, Math.min(1, (bottom.value - sy) / Math.max(1, plotHeight.value)));
	const low = Math.max(0.01, minPrice.value);
	const high = Math.max(low * 1.01, maxPrice.value);
	if (logarithmic.value) return Math.exp(Math.log(low) + frac * (Math.log(high) - Math.log(low)));
	return low + frac * (high - low);
}

function onPointerMove(event) {
	const el = svgEl.value;
	if (!el || !chartGroups.value.length) return;
	const rect = el.getBoundingClientRect();
	if (!rect.width || !rect.height) return;
	const sx = ((event.clientX - rect.left) / rect.width) * local.width;
	const sy = ((event.clientY - rect.top) / rect.height) * chartHeight.value;
	if (sx < left || sx > right.value || sy < top || sy > bottom.value) {
		local.hover = null;
		return;
	}
	const colIndex = Math.min(chartGroups.value.length - 1, Math.max(0, Math.floor((sx - left) / Math.max(1, step.value))));
	local.hover = { x: sx, y: sy, colIndex, price: yToPrice(sy) };
}
function onPointerLeave() { local.hover = null; }

const hoveredGroup = computed(() => local.hover ? chartGroups.value[local.hover.colIndex] || null : null);
const displayGroup = computed(() => hoveredGroup.value || selectedGroup.value);

const hoveredCluster = computed(() => {
	if (!local.hover || props.plotMode !== 'scatter' || !hoveredGroup.value) return null;
	const colIndex = local.hover.colIndex;
	const group = hoveredGroup.value;
	let best = null;
	for (let i = 0; i < group.clusters.length; i++) {
		const point = group.clusters[i];
		const cx = x(colIndex) + (local.cluster > 0 ? 0 : jitter(i, group.clusters.length));
		const cy = y(point.price);
		const r = dotSize(point.observations);
		const dist = Math.hypot(local.hover.x - cx, local.hover.y - cy);
		const hitRadius = Math.max(r + 8, 14);
		if (dist <= hitRadius && (!best || dist < best.dist)) {
			best = { groupIndex: colIndex, pointIndex: i, point, cx, cy, r, dist };
		}
	}
	return best;
});

const currency = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, notation: 'compact' });
const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
function number(value) { return formatter.format(value); }
function money(value) { return '$' + currency.format(value).replace(/[KMBT]$/, suffix => suffix.toLowerCase()); }
</script>

<style scoped>
.distribution {
	display: flex;
	flex-direction: column;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.dist-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.dist-title-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.dist-title-group h3 {
	margin: 0;
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
}
.dist-meta {
	font-size: 11px;
	color: var(--muted);
	font-variant-numeric: tabular-nums;
}
.dist-header-right {
	display: flex;
	align-items: center;
	gap: 6px;
}
.inline-select select,
.compact-select select {
	min-height: 28px;
	padding: 3px 24px 3px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0d0d0d;
	color: var(--text);
	font-size: 12px;
	appearance: none;
	background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%);
	background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
	background-size: 5px 5px, 5px 5px;
	background-repeat: no-repeat;
}
.inline-select select { max-width: 220px; }
.help-btn {
	display: grid;
	place-items: center;
	width: 24px;
	height: 24px;
	min-height: 24px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 50%;
	background: #101010;
	color: var(--muted);
	font-size: 11px;
}
.help-btn:hover { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 50%, transparent); }
.dist-popover {
	display: block;
	height: auto;
	inset: auto;
	margin: auto;
	padding: 0;
	max-width: min(340px, calc(100vw - 32px));
	background: #151515;
	color: var(--text);
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	box-shadow: 0 12px 32px rgb(0 0 0 / 70%);
}
.dist-popover:not(:popover-open) { display: none; }
.popover-body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 12px 14px;
	font-size: 12px;
	line-height: 1.5;
}
.popover-body strong { color: var(--accent); font-weight: normal; }
.popover-body p { margin: 0; color: var(--muted); }

.dist-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	padding: 8px 12px;
	background: #151515;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.seg-group {
	display: inline-flex;
	padding: 2px;
	background: #0c0c0c;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 2px;
}
.seg-btn {
	min-height: 24px;
	padding: 2px 9px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	white-space: nowrap;
	transition: background-color .12s ease, color .12s ease;
}
.seg-btn:hover { color: var(--white); }
.seg-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #1b1b1b);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.toolbar-right {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-left: auto;
}
.compact-select {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	color: var(--muted);
}

.slider-strip {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 16px;
	padding: 6px 12px;
	background: #121212;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	font-size: 11px;
}
.slider-field {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	flex: 1 1 190px;
	max-width: 280px;
	color: var(--muted);
}
.cluster-divider {
	border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	padding-left: 14px;
}
.slider-label { white-space: nowrap; }
.slider-field input[type='range'] {
	flex: 1;
	min-width: 76px;
	min-height: 18px;
	padding: 0;
	border: 0;
	background: transparent;
	accent-color: var(--accent);
}
.slider-val {
	min-width: 30px;
	text-align: right;
	color: var(--accent);
	font-variant-numeric: tabular-nums;
}
.slider-meta {
	margin-left: auto;
	color: var(--muted);
	font-variant-numeric: tabular-nums;
}

.dist-empty {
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

.chart-stage {
	padding: 6px 6px 2px;
	background: #111;
}
.price-chart {
	display: block;
	width: 100%;
	height: auto;
	overflow: visible;
	cursor: crosshair;
	user-select: none;
}
.crosshair {
	stroke: color-mix(in srgb, var(--accent) 65%, transparent);
	stroke-width: 1;
	stroke-dasharray: 3 3;
}
.dot-focus-ring {
	fill: none;
	stroke: var(--accent);
	stroke-width: 1.5;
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
.grid {
	stroke: color-mix(in srgb, var(--line) 55%, transparent);
	stroke-dasharray: 2 4;
}
.row-guide {
	stroke: color-mix(in srgb, var(--line) 28%, transparent);
	stroke-width: 1;
}
.axis-label, .quantity-label, .axis-title {
	fill: var(--muted);
	font: var(--font-code);
	font-size: 11px;
}
.quantity-label.active { fill: var(--accent); }
.selected-band { fill: color-mix(in srgb, var(--accent) 8%, transparent); }
.whisker, .cap { stroke: var(--price-listed); stroke-width: 1.6; }
.candle {
	fill: color-mix(in srgb, var(--price-listed) 42%, #111);
	stroke: var(--price-listed);
	stroke-width: 1.5;
}
.median { stroke: var(--accent); stroke-width: 2.5; }
.dot {
	fill: var(--price-listed);
	fill-opacity: .8;
	stroke: #111;
	stroke-width: 1.2;
	transition: r .12s ease;
}
.dot.clustered {
	fill-opacity: .88;
	stroke: color-mix(in srgb, var(--white) 28%, #111);
}
.dot-count {
	fill: #0d0d0d;
	font: var(--font-code);
	font-size: 10px;
	font-weight: bold;
	pointer-events: none;
	user-select: none;
}
.price-mark { cursor: pointer; }
.price-mark:hover .candle { fill: color-mix(in srgb, var(--price-listed) 62%, #111); }
.price-mark.chosen .candle {
	fill: color-mix(in srgb, var(--accent) 32%, #1a1a10);
	stroke: var(--accent);
}
.price-mark.chosen .whisker,
.price-mark.chosen .cap { stroke: var(--accent); }
.price-mark.chosen .dot { fill: var(--accent); stroke: #111; }
.hit-area { fill: transparent; }

.selection-strip {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 14px;
	padding: 8px 12px;
	background: #161616;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
}
.sel-qty {
	padding: 1px 7px;
	border-radius: 2px;
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
	font-size: 11px;
}
.sel-stat {
	display: inline-flex;
	align-items: baseline;
	gap: 5px;
}
.sel-stat em { font-style: normal; color: var(--muted); }
.sel-stat strong { font-weight: normal; color: var(--white); }
.sel-stat .val-low { color: var(--online); }
.sel-stat .val-median { color: var(--price-listed); }
.sel-stat .val-gold { color: var(--accent); }
.sel-count { margin-left: auto; }

@media (max-width: 640px) {
	.cluster-divider { border-left: 0; padding-left: 0; }
	.slider-meta { margin-left: 0; }
}
@media (max-width: 480px) {
	.sel-count { margin-left: 0; flex-basis: 100%; }
}
</style>
