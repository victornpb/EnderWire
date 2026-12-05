<template>
	<section ref="plot" class="distribution" aria-label="Price by stack quantity">
		<header class="dist-header">
			<div class="dist-title-group">
				<h3>Price by stack size</h3>
				<span v-if="profile && chartGroups.length" class="dist-meta">
					{{ number(totalObservations) }} obs · {{ chartGroups.length }} {{ grouping === 'exact' ? 'sizes' : 'groups' }}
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
						<strong>Reading stack size prices</strong>
						<p>Each row is a stack quantity or quantity range, with price increasing left to right. Range boxes show the minimum, middle half (25th–75th), gold median line, and maximum recorded price. Dots show observed prices; larger dots mean more records.</p>
						<p>Price range and outlier trim sliders affect this chart only; the recorded observations table remains unchanged. Listings reflect asking prices, not completed sales.</p>
					</div>
				</div>
			</div>
		</header>

		<div v-if="!profile" class="dist-empty">
			<span class="empty-dot" aria-hidden="true"></span>
			<p>Capture prices or select a stored item to compare stack sizes.</p>
		</div>

		<template v-else>
			<div class="dist-toolbar">
				<div class="seg-group" role="group" aria-label="Sample">
					<button type="button" class="seg-btn" :class="{ active: scope === 'latest' }" :aria-pressed="scope === 'latest'" @click="$emit('setting', 'distributionScope', 'latest')">Latest scan</button>
					<button type="button" class="seg-btn" :class="{ active: scope === 'all' }" :aria-pressed="scope === 'all'" @click="$emit('setting', 'distributionScope', 'all')">Period</button>
				</div>
				<div class="seg-group" role="group" aria-label="Price basis">
					<button type="button" class="seg-btn" :class="{ active: priceBasis === 'item' }" :aria-pressed="priceBasis === 'item'" @click="$emit('setting', 'distributionPriceBasis', 'item')">/ item</button>
					<button type="button" class="seg-btn" :class="{ active: priceBasis === 'stack' }" :aria-pressed="priceBasis === 'stack'" @click="$emit('setting', 'distributionPriceBasis', 'stack')">/ stack</button>
				</div>
				<div class="seg-group" role="group" aria-label="Plot">
					<button type="button" class="seg-btn" :class="{ active: plotMode === 'candles' }" :aria-pressed="plotMode === 'candles'" @click="$emit('setting', 'distributionPlot', 'candles')">Range</button>
					<button type="button" class="seg-btn" :class="{ active: plotMode === 'scatter' }" :aria-pressed="plotMode === 'scatter'" @click="$emit('setting', 'distributionPlot', 'scatter')">Dots</button>
				</div>
				<div class="toolbar-selects">
					<label class="compact-select">
						<span>Groups</span>
						<select :value="grouping" aria-label="Quantity groups" @change="$emit('setting', 'distributionGrouping', $event.target.value)">
							<option value="exact">Exact</option>
							<option value="bands">Ranges</option>
						</select>
					</label>
					<label class="compact-select">
						<span>Scale</span>
						<select :value="scale" aria-label="Price scale" @change="$emit('setting', 'distributionScale', $event.target.value)">
							<option value="auto">Auto</option>
							<option value="linear">Linear</option>
							<option value="log">Log</option>
						</select>
					</label>
					<button type="button" class="filter-toggle-btn" :class="{ active: filterActive || local.filtersOpen }" :aria-expanded="local.filtersOpen" @click="local.filtersOpen = !local.filtersOpen">
						<span>Filter</span>
						<span v-if="filterActive" class="filter-dot" aria-hidden="true"></span>
					</button>
				</div>
			</div>

			<div v-if="plotMode === 'scatter'" class="cluster-bar">
				<label class="cluster-field">
					<span class="cluster-label">Cluster similar prices</span>
					<input v-model.number="local.cluster" type="range" min="0" max="25" step="1" aria-label="Cluster similar prices">
					<output class="cluster-val">{{ local.cluster === 0 ? 'Off' : local.cluster + '%' }}</output>
				</label>
				<span v-if="local.cluster > 0" class="cluster-meta">{{ clusteredDotCount }} {{ clusteredDotCount === 1 ? 'cluster' : 'clusters' }} from {{ rawDotCount }} prices</span>
				<button v-if="local.cluster > 0" type="button" class="reset-btn cluster-reset" @click="local.cluster = 0">Off</button>
			</div>

			<div v-if="local.filtersOpen || filterActive" class="price-filters">
				<label class="range-field">
					<span class="range-head">Min <output>{{ money(rangeMin) }}</output></span>
					<input type="range" min="0" max="100" step="1" :value="priceFrom" aria-label="Minimum chart price" @input="setRange('distributionPriceFrom', Number($event.target.value))">
				</label>
				<label class="range-field">
					<span class="range-head">Max <output>{{ money(rangeMax) }}</output></span>
					<input type="range" min="0" max="100" step="1" :value="priceTo" aria-label="Maximum chart price" @input="setRange('distributionPriceTo', Number($event.target.value))">
				</label>
				<label class="range-field percentile-field">
					<span class="range-head">Center <output>{{ 100 - trimPercentile * 2 }}%</output></span>
					<input type="range" min="0" max="49" step="1" :value="trimPercentile" aria-label="Percentile outlier trim" @input="$emit('setting', 'distributionTrimPercentile', Number($event.target.value))">
				</label>
				<button type="button" class="reset-btn" :disabled="!filterActive" @click="resetPriceFilter">Reset</button>
			</div>

			<div v-if="!chartGroups.length" class="dist-empty">
				<p>No prices remain in this range. <button type="button" class="inline-reset" @click="resetPriceFilter">Reset price filter</button></p>
			</div>

			<template v-else>
				<div class="chart-stage">
					<svg class="price-chart" :viewBox="'0 0 ' + local.width + ' ' + chartHeight" role="img" aria-label="Asking price per item by stack quantity">
						<g v-for="tick in xTicks" :key="tick.value">
							<line class="grid" :x1="tick.x" :x2="tick.x" :y1="top" :y2="bottom" />
							<text class="axis-label" :x="tick.x" :y="bottom + 18" :text-anchor="tick.anchor">{{ money(tick.value) }}</text>
						</g>
						<text class="axis-title" x="14" :y="(top + bottom) / 2" text-anchor="middle" :transform="'rotate(-90 14 ' + ((top + bottom) / 2) + ')'">Stack quantity</text>
						<g v-for="(group, index) in chartGroups" :key="group.key" class="price-mark" :class="{ chosen: group === selectedGroup }" @click="$emit('setting', 'distributionQuantity', group.quantity)">
							<line class="row-guide" :x1="left" :x2="right" :y1="y(index)" :y2="y(index)" />
							<rect v-if="group === selectedGroup" class="selected-band" :x="left" :y="y(index) - Math.min(22, step * 0.44)" :width="plotWidth" :height="Math.min(44, step * 0.88)" rx="3" />
							<rect class="hit-area" :x="left" :y="y(index) - step / 2" :width="plotWidth" :height="step" />
							<g v-if="plotMode === 'candles'">
								<line class="whisker" :x1="x(group.min)" :x2="x(group.max)" :y1="y(index)" :y2="y(index)" />
								<line class="cap" :x1="x(group.min)" :x2="x(group.min)" :y1="y(index) - 6" :y2="y(index) + 6" />
								<line class="cap" :x1="x(group.max)" :x2="x(group.max)" :y1="y(index) - 6" :y2="y(index) + 6" />
								<rect class="candle" :x="x(group.lower)" :y="y(index) - candleHeight / 2" :width="Math.max(3, x(group.upper) - x(group.lower))" :height="candleHeight" rx="2" />
								<line class="median" :x1="x(group.median)" :x2="x(group.median)" :y1="y(index) - candleHeight / 2" :y2="y(index) + candleHeight / 2" />
							</g>
							<g v-else>
								<g v-for="(point, pointIndex) in group.clusters" :key="pointIndex" class="dot-group">
									<circle class="dot" :class="{ clustered: point.merged > 1 || point.observations > 1 }" :cx="x(point.price)" :cy="y(index) + (local.cluster > 0 ? 0 : jitter(pointIndex, group.clusters.length))" :r="dotSize(point.observations)">
										<title v-if="point.merged > 1">{{ group.label }} · {{ money(point.minPrice) }}–{{ money(point.maxPrice) }} (avg {{ money(point.price) }}) / {{ priceBasis }} · {{ number(point.observations) }} obs ({{ point.merged }} prices)</title>
										<title v-else>{{ group.label }} · {{ money(point.price) }} / {{ priceBasis }} · {{ number(point.observations) }} obs</title>
									</circle>
									<text v-if="point.observations > 1 && dotSize(point.observations) >= 8.5" class="dot-count" :x="x(point.price)" :y="y(index) + (local.cluster > 0 ? 0 : jitter(pointIndex, group.clusters.length)) + 3.5" text-anchor="middle">{{ point.observations }}</text>
								</g>
							</g>
							<text v-if="labelVisible(index)" class="quantity-label" :class="{ active: group === selectedGroup }" :x="left - 10" :y="y(index) + 4" text-anchor="end">{{ group.label }}</text>
							<title>{{ group.label }}: median {{ money(group.median) }}, range {{ money(group.min) }}–{{ money(group.max) }} / {{ priceBasis }}; {{ number(group.observations) }} observations</title>
						</g>
						<text class="axis-title" :x="(left + right) / 2" :y="chartHeight - 6" text-anchor="middle">{{ priceBasis === 'item' ? 'Price / item' : 'Price / stack' }}{{ logarithmic ? ' (log scale)' : '' }}</text>
					</svg>
				</div>

				<div v-if="selectedGroup" class="selection-strip">
					<span class="sel-qty">{{ selectedGroup.label }}</span>
					<span class="sel-stat"><em>Low</em> <strong class="val-low">{{ money(selectedGroup.min) }}</strong></span>
					<span class="sel-stat"><em>25th</em> <strong>{{ money(selectedGroup.lower) }}</strong></span>
					<span class="sel-stat"><em>Median</em> <strong class="val-median">{{ money(selectedGroup.median) }}</strong></span>
					<span class="sel-stat"><em>75th</em> <strong>{{ money(selectedGroup.upper) }}</strong></span>
					<span class="sel-stat"><em>High</em> <strong>{{ money(selectedGroup.max) }}</strong></span>
					<span class="sel-stat muted sel-count">{{ number(selectedGroup.observations) }} listings</span>
				</div>
			</template>

			<details v-if="sizes.length > 1" class="resale-panel" :open="local.resaleOpen" @toggle="local.resaleOpen = $event.target.open">
				<summary class="resale-summary">
					<span class="resale-title">Bulk resale calculator</span>
					<span v-if="resale" class="resale-badge" :class="{ positive: resale.margin > 0, negative: resale.margin < 0 }">
						{{ resale.margin >= 0 ? '+' : '' }}{{ money(resale.margin) }} ({{ resale.percent >= 0 ? '+' : '' }}{{ decimal(resale.percent) }}%)
					</span>
					<span v-else-if="bestFlip && bestFlip.margin > 0" class="resale-badge positive">
						Best: x{{ bestFlip.buyQty }} → x{{ bestFlip.sellQty }} (+{{ decimal(bestFlip.percent) }}%)
					</span>
				</summary>
				<div class="resale-body">
					<div class="resale-controls">
						<label class="resale-field">
							<span>Buy stack</span>
							<select :value="buyQuantity" @change="$emit('setting', 'distributionBuyQuantity', Number($event.target.value))">
								<option v-for="size in sizes" :key="size.quantity" :value="size.quantity">x{{ size.quantity }} (low {{ money(size.min) }}/ea)</option>
							</select>
						</label>
						<label class="resale-field">
							<span>Resell as</span>
							<select :value="sellQuantity" @change="$emit('setting', 'distributionSellQuantity', Number($event.target.value))">
								<option v-for="size in sizes" :key="size.quantity" :value="size.quantity">x{{ size.quantity }} (med {{ money(size.median) }}/ea)</option>
							</select>
						</label>
						<label class="resale-field fee-field">
							<span>Fee %</span>
							<input type="number" min="0" max="100" step="0.1" :value="costs" @input="$emit('setting', 'fee', $event.target.valueAsNumber)">
						</label>
						<button v-if="bestFlip" type="button" class="best-flip-btn" @click="applyBestFlip">Use best flip</button>
					</div>

					<div v-if="resale" class="resale-grid">
						<div class="resale-metric">
							<span>Buy cost</span>
							<strong>{{ money(resale.purchase) }}</strong>
							<small>x{{ buyQuantity }} @ {{ money(resale.buyUnit) }}/ea</small>
						</div>
						<div class="resale-metric">
							<span>Est. net revenue</span>
							<strong>{{ money(resale.net) }}</strong>
							<small>{{ resale.listings }}× x{{ sellQuantity }} @ {{ money(resale.sellUnit) }}/ea<template v-if="resale.remainder"> · {{ resale.remainder }} left</template></small>
						</div>
						<div class="resale-metric">
							<span>Est. profit</span>
							<strong :class="{ positive: resale.margin > 0, negative: resale.margin < 0 }">{{ resale.margin >= 0 ? '+' : '' }}{{ money(resale.margin) }}</strong>
							<small>After {{ decimal(costs) }}% costs</small>
						</div>
						<div class="resale-metric">
							<span>Return</span>
							<strong :class="{ positive: resale.percent > 0, negative: resale.percent < 0 }">{{ resale.percent >= 0 ? '+' : '' }}{{ decimal(resale.percent) }}%</strong>
							<small>Asking-price estimate</small>
						</div>
					</div>
					<p v-else class="resale-invalid">Select a larger Buy stack than Resell stack to calculate a bulk split.</p>
				</div>
			</details>
		</template>
	</section>
</template>

<script setup>
import { computed, reactive, onMounted, onUnmounted, useTemplateRef } from 'vue';
import { stackResaleEstimate } from '../../../shared/market-distribution.js';

const props = defineProps({
	profiles: { type: Array, required: true },
	scope: { type: String, required: true },
	scale: { type: String, required: true },
	quantity: { type: Number, required: true },
	buyQuantity: { type: Number, required: true },
	sellQuantity: { type: Number, required: true },
	costs: { type: Number, required: true },
	grouping: { type: String, required: true },
	plotMode: { type: String, required: true },
	priceBasis: { type: String, required: true },
	priceFrom: { type: Number, required: true },
	priceTo: { type: Number, required: true },
	trimPercentile: { type: Number, required: true },
});

const emit = defineEmits(['setting', 'variant']);
const local = reactive({ variant: '', width: 820, filtersOpen: false, resaleOpen: false, cluster: 0 });
const plot = useTemplateRef('plot');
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
const totalObservations = computed(() => chartGroups.value.reduce((sum, group) => sum + group.observations, 0));
const filterActive = computed(() => props.priceFrom > 0 || props.priceTo < 100 || props.trimPercentile > 0);

const bands = [
	{ label: '1', min: 1, max: 1 },
	{ label: '2–8', min: 2, max: 8 },
	{ label: '9–16', min: 9, max: 16 },
	{ label: '17–32', min: 17, max: 32 },
	{ label: '33–48', min: 33, max: 48 },
	{ label: '49–64', min: 49, max: 64 },
	{ label: '65+', min: 65, max: 99 },
];

const rawGroups = computed(() => {
	if (props.grouping === 'exact') {
		return sizes.value.map(size => ({
			...size,
			key: String(size.quantity),
			label: 'x' + size.quantity,
			quantity: size.quantity,
			levels: size.levels.map(level => ({ ...level, price: shownPrice(level.price, size.quantity) })),
		}));
	}
	return bands.map(band => {
		const included = sizes.value.filter(size => size.quantity >= band.min && size.quantity <= band.max);
		const levels = new Map();
		for (const size of included) {
			for (const level of size.levels) {
				const price = shownPrice(level.price, size.quantity);
				if (!levels.has(price)) levels.set(price, { ...level, price });
				else {
					levels.get(price).observations += level.observations;
					levels.get(price).units += level.units;
				}
			}
		}
		const values = [...levels.values()].sort((a, b) => a.price - b.price);
		if (!values.length) return null;
		return {
			key: band.label,
			label: band.label,
			quantity: included[0].quantity,
			levels: values,
			observations: values.reduce((sum, item) => sum + item.observations, 0),
			units: included.reduce((sum, item) => sum + item.units, 0),
			min: values[0].price,
			max: values.at(-1).price,
			lower: weighted(values, 0.25),
			median: weighted(values, 0.5),
			upper: weighted(values, 0.75),
		};
	}).filter(Boolean);
});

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

function shownPrice(price, quantity) { return props.priceBasis === 'stack' ? price * quantity : price; }
const domainPrices = computed(() => [...new Set(rawGroups.value.flatMap(group => group.levels.map(level => level.price)))].sort((a, b) => a - b));
const domainMin = computed(() => domainPrices.value[0] || 0);
const domainMax = computed(() => domainPrices.value.at(-1) || domainMin.value);

function sliderPrice(percent) {
	if (domainMin.value > 0 && domainMax.value > 0) {
		return Math.exp(Math.log(domainMin.value) + (Math.log(domainMax.value) - Math.log(domainMin.value)) * percent / 100);
	}
	return domainMin.value + (domainMax.value - domainMin.value) * percent / 100;
}

const rangeMin = computed(() => sliderPrice(props.priceFrom));
const rangeMax = computed(() => sliderPrice(props.priceTo));

function setRange(key, value) {
	if (key === 'distributionPriceFrom' && value > props.priceTo) emit('setting', 'distributionPriceTo', value);
	if (key === 'distributionPriceTo' && value < props.priceFrom) emit('setting', 'distributionPriceFrom', value);
	emit('setting', key, value);
}

function resetPriceFilter() {
	emit('setting', 'distributionPriceFrom', 0);
	emit('setting', 'distributionPriceTo', 100);
	emit('setting', 'distributionTrimPercentile', 0);
}

const offerLevels = computed(() => {
	const levels = new Map();
	for (const group of rawGroups.value) {
		for (const level of group.levels) {
			if (!levels.has(level.price)) levels.set(level.price, { ...level });
			else levels.get(level.price).observations += level.observations;
		}
	}
	return [...levels.values()].sort((a, b) => a.price - b.price);
});

const percentileBounds = computed(() => {
	const tail = props.trimPercentile / 100;
	return { low: weighted(offerLevels.value, tail), high: weighted(offerLevels.value, 1 - tail) };
});

const filteredGroups = computed(() => rawGroups.value.map(group => {
	const low = Math.max(rangeMin.value, percentileBounds.value.low);
	const high = Math.min(rangeMax.value, percentileBounds.value.high);
	const levels = group.levels.filter(level => level.price >= low && level.price <= high);
	if (!levels.length) return null;
	return {
		...group,
		levels,
		observations: levels.reduce((sum, level) => sum + level.observations, 0),
		units: levels.reduce((sum, level) => sum + level.units, 0),
		min: levels[0].price,
		max: levels.at(-1).price,
		lower: weighted(levels, 0.25),
		median: weighted(levels, 0.5),
		upper: weighted(levels, 0.75),
	};
}).filter(Boolean));

const allPrices = computed(() => filteredGroups.value.flatMap(group => [group.min, group.lower, group.median, group.upper, group.max]).filter(Number.isFinite));
const minPrice = computed(() => allPrices.value.length ? Math.min(...allPrices.value) : domainMin.value);
const maxPrice = computed(() => allPrices.value.length ? Math.max(...allPrices.value) : domainMax.value);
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

const rawDotCount = computed(() => chartGroups.value.reduce((sum, group) => sum + group.levels.length, 0));
const clusteredDotCount = computed(() => chartGroups.value.reduce((sum, group) => sum + group.clusters.length, 0));
const maxClusterObs = computed(() => chartGroups.value.reduce((max, group) => Math.max(max, ...group.clusters.map(c => c.observations)), 1));

const selectedGroup = computed(() =>
	chartGroups.value.find(group =>
		props.grouping === 'exact'
			? group.quantity === props.quantity
			: bands.some(band => band.label === group.key && props.quantity >= band.min && props.quantity <= band.max)
	) || chartGroups.value[0]
);

const resale = computed(() => {
	try { return stackResaleEstimate(sizes.value, props.buyQuantity, props.sellQuantity, props.costs); }
	catch { return null; }
});

const bestFlip = computed(() => {
	if (sizes.value.length < 2) return null;
	let best = null;
	for (const buy of sizes.value) {
		for (const sell of sizes.value) {
			if (buy.quantity <= sell.quantity) continue;
			try {
				const est = stackResaleEstimate(sizes.value, buy.quantity, sell.quantity, props.costs);
				if (est && (!best || est.margin > best.margin)) best = { ...est, buyQty: buy.quantity, sellQty: sell.quantity };
			} catch { /* ignore invalid fee */ }
		}
	}
	return best;
});

function applyBestFlip() {
	if (!bestFlip.value) return;
	emit('setting', 'distributionBuyQuantity', bestFlip.value.buyQty);
	emit('setting', 'distributionSellQuantity', bestFlip.value.sellQty);
	local.resaleOpen = true;
}

defineExpose({ applyBestFlip, openResale: () => { local.resaleOpen = true; } });

const left = 74;
const right = computed(() => Math.max(left + 120, local.width - 20));
const plotWidth = computed(() => right.value - left);
const top = 14;
const bottomMargin = 46;
const chartHeight = computed(() => Math.max(210, Math.min(420, top + chartGroups.value.length * 44 + bottomMargin)));
const bottom = computed(() => chartHeight.value - bottomMargin);
const plotHeight = computed(() => bottom.value - top);
const step = computed(() => plotHeight.value / Math.max(1, chartGroups.value.length));
const candleHeight = computed(() => Math.min(22, Math.max(8, step.value * 0.46)));

function x(value) {
	const low = Math.max(0.01, minPrice.value);
	const high = Math.max(low * 1.01, maxPrice.value);
	const a = logarithmic.value ? Math.log(low) : low;
	const b = logarithmic.value ? Math.log(high) : high;
	const v = logarithmic.value ? Math.log(Math.max(0.01, value)) : value;
	return left + ((v - a) / (b - a)) * plotWidth.value;
}

const xTicks = computed(() => {
	const count = local.width < 460 ? 4 : 5;
	return Array.from({ length: count }, (_, index) => {
		const fraction = index / (count - 1);
		const low = Math.max(0.01, minPrice.value);
		const high = Math.max(low * 1.01, maxPrice.value);
		const value = logarithmic.value
			? Math.exp(Math.log(low) + fraction * (Math.log(high) - Math.log(low)))
			: low + fraction * (high - low);
		const anchor = index === 0 ? 'start' : index === count - 1 ? 'end' : 'middle';
		return { value, x: x(value), anchor };
	});
});

function y(index) { return bottom.value - step.value * (index + 0.5); }
function labelVisible(index) {
	const interval = Math.max(1, Math.ceil(chartGroups.value.length / Math.max(1, Math.floor(plotHeight.value / 20))));
	return index % interval === 0 || index === chartGroups.value.length - 1;
}
function jitter(index, count) { return count < 2 ? 0 : ((index % 5) - 2) * Math.min(2.4, step.value / 14); }
function dotSize(observations) {
	const maxR = Math.min(18, Math.max(8, step.value * 0.42));
	if (observations <= 1) return 4;
	const scaleMax = Math.max(maxClusterObs.value, 16);
	return Math.min(maxR, 4 + Math.sqrt((observations - 1) / (scaleMax - 1)) * (maxR - 4));
}

const currency = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, notation: 'compact' });
const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const decFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function number(value) { return formatter.format(value); }
function decimal(value) { return decFmt.format(value); }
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
.compact-select select,
.resale-field select,
.resale-field input {
	min-height: 28px;
	padding: 3px 24px 3px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0d0d0d;
	color: var(--text);
	font-size: 12px;
}
.inline-select select,
.compact-select select,
.resale-field select {
	appearance: none;
	background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%);
	background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
	background-size: 5px 5px, 5px 5px;
	background-repeat: no-repeat;
}
.resale-field input {
	padding: 3px 8px;
	width: 100%;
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
	padding: 2px 8px;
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
.toolbar-selects {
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
.filter-toggle-btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-height: 28px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0d0d0d;
	color: var(--muted);
	font-size: 11px;
}
.filter-toggle-btn:hover { color: var(--white); border-color: var(--line); }
.filter-toggle-btn.active {
	color: var(--accent);
	border-color: color-mix(in srgb, var(--accent) 50%, transparent);
	background: color-mix(in srgb, var(--accent) 10%, #101010);
}
.filter-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--accent);
}

.cluster-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 6px 12px;
	background: #121212;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	font-size: 11px;
}
.cluster-field {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	flex: 1 1 240px;
	max-width: 360px;
	color: var(--muted);
}
.cluster-label { white-space: nowrap; }
.cluster-field input[type='range'] {
	flex: 1;
	min-width: 90px;
	min-height: 18px;
	padding: 0;
	border: 0;
	background: transparent;
	accent-color: var(--accent);
}
.cluster-val {
	min-width: 30px;
	text-align: right;
	color: var(--accent);
	font-variant-numeric: tabular-nums;
}
.cluster-meta {
	color: var(--muted);
	font-variant-numeric: tabular-nums;
}
.cluster-reset {
	margin-left: auto;
	min-height: 24px;
	padding: 2px 8px;
}

.price-filters {
	display: grid;
	grid-template-columns: minmax(110px, 1fr) minmax(110px, 1fr) minmax(120px, 1fr) auto;
	align-items: center;
	gap: 8px 14px;
	padding: 8px 12px;
	background: #101010;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.range-field {
	display: flex;
	flex-direction: column;
	gap: 3px;
	font-size: 11px;
	color: var(--muted);
}
.range-head {
	display: flex;
	justify-content: space-between;
	gap: 6px;
}
.range-head output {
	color: var(--accent);
	font-variant-numeric: tabular-nums;
}
.range-field input[type='range'] {
	width: 100%;
	min-height: 18px;
	padding: 0;
	border: 0;
	background: transparent;
	accent-color: var(--accent);
}
.percentile-field {
	border-left: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	padding-left: 14px;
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
.inline-reset {
	background: none;
	border: 0;
	padding: 0;
	color: var(--accent);
	text-decoration: underline;
	font-size: inherit;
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
.sel-stat .val-median { color: var(--accent); }
.sel-count { margin-left: auto; }

.resale-panel {
	border-top: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	background: #151515;
}
.resale-summary {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	cursor: pointer;
	font-size: 12px;
	color: var(--text);
	list-style: none;
}
.resale-summary::-webkit-details-marker { display: none; }
.resale-summary::before {
	content: '▸';
	color: var(--muted);
	margin-right: 6px;
	display: inline-block;
	transition: transform .12s ease;
}
.resale-panel[open] > .resale-summary::before { transform: rotate(90deg); color: var(--accent); }
.resale-title { margin-right: auto; }
.resale-badge {
	padding: 1px 7px;
	border-radius: 2px;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	background: #1e1e1e;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	color: var(--muted);
}
.resale-badge.positive {
	color: var(--online);
	background: color-mix(in srgb, var(--online) 12%, #141414);
	border-color: color-mix(in srgb, var(--online) 40%, transparent);
}
.resale-badge.negative {
	color: var(--error);
	background: color-mix(in srgb, var(--error) 12%, #141414);
	border-color: color-mix(in srgb, var(--error) 40%, transparent);
}
.resale-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 10px 12px 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	background: #121212;
}
.resale-controls {
	display: flex;
	flex-wrap: wrap;
	align-items: end;
	gap: 8px 10px;
}
.resale-field {
	display: flex;
	flex-direction: column;
	gap: 3px;
	flex: 1 1 140px;
	font-size: 11px;
	color: var(--muted);
}
.resale-field.fee-field { flex: 0 1 82px; }
.best-flip-btn {
	min-height: 28px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
	border-radius: 2px;
	background: color-mix(in srgb, var(--accent) 12%, #161616);
	color: var(--accent);
	font-size: 11px;
	white-space: nowrap;
}
.best-flip-btn:hover { background: color-mix(in srgb, var(--accent) 20%, #161616); }

.resale-grid {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 8px;
}
.resale-metric {
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: 8px 10px;
	background: #171717;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	border-radius: 2px;
	font-variant-numeric: tabular-nums;
}
.resale-metric span { font-size: 11px; color: var(--muted); }
.resale-metric strong { font-size: 14px; font-weight: normal; color: var(--white); }
.resale-metric small { font-size: 10px; color: var(--muted); }
.resale-metric strong.positive { color: var(--online); }
.resale-metric strong.negative { color: var(--error); }
.resale-invalid { margin: 0; font-size: 12px; color: var(--muted); }

@media (max-width: 760px) {
	.toolbar-selects { margin-left: 0; width: 100%; }
	.price-filters { grid-template-columns: 1fr 1fr; }
	.percentile-field { grid-column: 1 / -1; border-left: 0; border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); padding: 8px 0 0; }
	.resale-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 480px) {
	.sel-count { margin-left: 0; flex-basis: 100%; }
}
</style>
