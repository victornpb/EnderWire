<template>
	<section ref="plot" class="distribution" aria-label="Price by stack quantity">
		<div class="chart-heading"><h3>Price by stack size</h3><label v-if="profiles.length > 1">Variant<select :value="profile?.variant" @change="local.variant = $event.target.value"><option v-for="entry in profiles" :key="entry.variant" :value="entry.variant">{{ entry.name }} {{ entry.details.join(' / ') }}</option></select></label></div>
		<p v-if="!profile" class="muted empty">Capture prices or select a stored item.</p>
		<template v-else>
			<div class="chart-controls">
				<label>Sample<select :value="scope" @change="$emit('setting', 'distributionScope', $event.target.value)"><option value="latest">Latest scan</option><option value="all">Selected period</option></select></label>
				<label>Quantity groups<select :value="grouping" @change="$emit('setting', 'distributionGrouping', $event.target.value)"><option value="exact">Exact stack sizes</option><option value="bands">Quantity ranges</option></select></label>
				<label>Price basis<select :value="priceBasis" @change="$emit('setting', 'distributionPriceBasis', $event.target.value)"><option value="item">Price / item</option><option value="stack">Price / stack</option></select></label>
				<label>Plot<select :value="plotMode" @change="$emit('setting', 'distributionPlot', $event.target.value)"><option value="candles">Price range</option><option value="scatter">Price observations</option></select></label>
				<label>Price scale<select :value="scale" @change="$emit('setting', 'distributionScale', $event.target.value)"><option value="auto">Auto</option><option value="linear">Linear</option><option value="log">Log</option></select></label>
				<details class="chart-help"><summary aria-label="Chart help" title="Chart help">ⓘ</summary><p>Each column is a stack quantity or quantity range. Candles show the minimum, middle half, median, and maximum recorded price. Dots show observed prices; larger dots represent more observations. Price and percentile filters change this chart and its summary only; the recorded offers table remains unchanged. Listings are not completed sales or available market volume.</p></details>
			</div>
			<div class="price-filters"><strong>Price range</strong><label>Min <output>{{ money(rangeMin) }}</output><input type="range" min="0" max="100" step="1" :value="priceFrom" aria-label="Minimum chart price" @input="setRange('distributionPriceFrom', Number($event.target.value))"></label><label>Max <output>{{ money(rangeMax) }}</output><input type="range" min="0" max="100" step="1" :value="priceTo" aria-label="Maximum chart price" @input="setRange('distributionPriceTo', Number($event.target.value))"></label><button class="text-button reset-filter" @click="resetPriceFilter">Reset</button><label class="percentile-filter">Keep center <output>{{ 100 - trimPercentile * 2 }}% of offers</output><input type="range" min="0" max="49" step="1" :value="trimPercentile" aria-label="Percentile outlier trim" @input="$emit('setting', 'distributionTrimPercentile', Number($event.target.value))"><small>Trims {{ trimPercentile }}% from each end</small></label></div>
			<p v-if="!chartGroups.length" class="muted empty">No prices remain in this range. Widen the price filter.</p>
			<svg v-else class="price-chart" :viewBox="'0 0 ' + local.width + ' ' + chartHeight" role="img" aria-label="Asking price per item by stack quantity">
				<g v-for="tick in yTicks" :key="tick.value"><line class="grid" :x1="left" :x2="right" :y1="tick.y" :y2="tick.y"/><text class="axis-label" :x="left - 8" :y="tick.y + 4" text-anchor="end">{{ money(tick.value) }}</text></g>
				<text class="axis-title" x="16" :y="chartHeight / 2" :transform="'rotate(-90 16 ' + chartHeight / 2 + ')'">{{ priceBasis === 'item' ? 'Price / item' : 'Price / stack' }}</text>
				<g v-for="(group, index) in chartGroups" :key="group.key" class="price-mark" :class="{ chosen: group === selectedGroup }" @click="$emit('setting', 'distributionQuantity', group.quantity)">
					<g v-if="plotMode === 'candles'">
						<line class="whisker" :x1="x(index)" :x2="x(index)" :y1="y(group.max)" :y2="y(group.min)"/><line class="cap" :x1="x(index) - 8" :x2="x(index) + 8" :y1="y(group.max)" :y2="y(group.max)"/><line class="cap" :x1="x(index) - 8" :x2="x(index) + 8" :y1="y(group.min)" :y2="y(group.min)"/><rect class="candle" :x="x(index) - candleWidth / 2" :y="y(group.upper)" :width="candleWidth" :height="Math.max(2, y(group.lower) - y(group.upper))" rx="2"/><line class="median" :x1="x(index) - candleWidth / 2" :x2="x(index) + candleWidth / 2" :y1="y(group.median)" :y2="y(group.median)"/>
					</g>
					<g v-else><circle v-for="(point, pointIndex) in group.levels" :key="pointIndex" class="dot" :cx="x(index) + jitter(pointIndex, group.levels.length)" :cy="y(point.price)" :r="dotSize(point.observations)" :title="money(point.price) + ' / item - ' + number(point.observations) + ' observations'"/></g>
					<rect class="hit-area" :x="x(index) - step / 2" :y="top" :width="step" :height="plotHeight"/><text v-if="labelVisible(index)" class="quantity-label" :x="x(index)" :y="bottom + 22" text-anchor="middle">{{ group.label }}</text>
					<title>{{ group.label }}: median {{ money(group.median) }}, range {{ money(group.min) }}–{{ money(group.max) }} per item; {{ number(group.observations) }} observations</title>
				</g>
				<text class="axis-title" :x="(left + right) / 2" :y="chartHeight - 8" text-anchor="middle">Stack quantity</text>
			</svg>
			<div v-if="chartGroups.length" class="legend"><span v-if="plotMode === 'candles'"><i class="legend-candle"></i>Middle 50%; line is median; whiskers are min–max</span><span v-else><i class="legend-dot"></i>Observed prices; larger dots mean more records</span><span>{{ number(totalObservations) }} filtered observations</span></div>
			<div v-if="selectedGroup" class="selection"><strong>{{ selectedGroup.label }}</strong><span>Median {{ money(selectedGroup.median) }} / {{ priceBasis }}</span><span>{{ number(selectedGroup.observations) }} listings</span></div>
			<details v-if="sizes.length > 1" class="resale-help"><summary>Bulk resale estimate</summary><div class="estimate-controls"><label>Buy<select :value="buyQuantity" @change="$emit('setting', 'distributionBuyQuantity', Number($event.target.value))"><option v-for="size in sizes" :key="size.quantity" :value="size.quantity">x{{ size.quantity }}</option></select></label><label>Resell<select :value="sellQuantity" @change="$emit('setting', 'distributionSellQuantity', Number($event.target.value))"><option v-for="size in sizes" :key="size.quantity" :value="size.quantity">x{{ size.quantity }}</option></select></label><label>Costs %<input type="number" min="0" max="100" step="0.1" :value="costs" @input="$emit('setting', 'fee', $event.target.valueAsNumber)"></label></div><p v-if="resale">Buy at {{ money(resale.purchase) }} · estimated spread {{ money(resale.margin) }} ({{ number(resale.percent) }}%) · {{ resale.listings }} listings<span v-if="resale.remainder"> · {{ resale.remainder }} leftover</span></p><p v-else class="muted">Buy quantity must be larger than resell quantity.</p><p class="muted">Estimate uses lowest recorded bulk ask and smaller-stack median, after costs. It assumes every listing sells.</p></details>
		</template>
	</section>
</template>
<script setup>
import { computed, reactive, onMounted, onUnmounted, useTemplateRef } from 'vue';
import { stackResaleEstimate } from '../../../shared/market-distribution.js';
const props = defineProps({ profiles: { type: Array, required: true }, scope: { type: String, required: true }, scale: { type: String, required: true }, quantity: { type: Number, required: true }, buyQuantity: { type: Number, required: true }, sellQuantity: { type: Number, required: true }, costs: { type: Number, required: true }, grouping: { type: String, required: true }, plotMode: { type: String, required: true }, priceBasis: { type: String, required: true }, priceFrom: { type: Number, required: true }, priceTo: { type: Number, required: true }, trimPercentile: { type: Number, required: true } });
const emit = defineEmits(['setting']);
const local = reactive({ variant: '', width: 900 });
const plot = useTemplateRef('plot'); let resize;
onMounted(() => { resize = new ResizeObserver(entries => { local.width = Math.max(320, entries[0].contentRect.width); }); resize.observe(plot.value); });
onUnmounted(() => resize?.disconnect());
const profile = computed(() => props.profiles.find(entry => entry.variant === local.variant) || props.profiles[0]);
const sizes = computed(() => profile.value?.[props.scope]?.sizes || []);
const totalObservations = computed(() => chartGroups.value.reduce((sum, group) => sum + group.observations, 0));
const bands = [{ label: '1', min: 1, max: 1 }, { label: '2–8', min: 2, max: 8 }, { label: '9–16', min: 9, max: 16 }, { label: '17–32', min: 17, max: 32 }, { label: '33–48', min: 33, max: 48 }, { label: '49–64', min: 49, max: 64 }, { label: '65+', min: 65, max: 99 }];
const rawGroups = computed(() => {
	if (props.grouping === 'exact') return sizes.value.map(size => ({ ...size, key: String(size.quantity), label: 'x' + size.quantity, quantity: size.quantity, levels: size.levels.map(level => ({ ...level, price: shownPrice(level.price, size.quantity) })) }));
	return bands.map(band => {
		const included = sizes.value.filter(size => size.quantity >= band.min && size.quantity <= band.max); const levels = new Map();
		for (const size of included) for (const level of size.levels) { const price = shownPrice(level.price, size.quantity); if (!levels.has(price)) levels.set(price, { ...level, price }); else { levels.get(price).observations += level.observations; levels.get(price).units += level.units; } }
		const values = [...levels.values()].sort((a, b) => a.price - b.price); if (!values.length) return null;
		const median = weighted(values, 0.5); const lower = weighted(values, 0.25); const upper = weighted(values, 0.75);
		return { key: band.label, label: band.label, quantity: included[0].quantity, levels: values, observations: values.reduce((sum, item) => sum + item.observations, 0), units: included.reduce((sum, item) => sum + item.units, 0), min: values[0].price, max: values.at(-1).price, lower, upper, median };
	}).filter(Boolean);
});
function weighted(levels, fraction) { const total = levels.reduce((sum, item) => sum + item.observations, 0); const target = Math.max(0, Math.ceil(total * fraction) - 1); let seen = 0; for (const item of levels) { seen += item.observations; if (seen > target) return item.price; } return levels.at(-1)?.price || 0; }
function shownPrice(price, quantity) { return props.priceBasis === 'stack' ? price * quantity : price; }
const domainPrices = computed(() => [...new Set(rawGroups.value.flatMap(group => group.levels.map(level => level.price)))].sort((a, b) => a - b));
const domainMin = computed(() => domainPrices.value[0] || 0); const domainMax = computed(() => domainPrices.value.at(-1) || domainMin.value);
function sliderPrice(percent) { if (domainMin.value > 0 && domainMax.value > 0) return Math.exp(Math.log(domainMin.value) + (Math.log(domainMax.value) - Math.log(domainMin.value)) * percent / 100); return domainMin.value + (domainMax.value - domainMin.value) * percent / 100; }
const rangeMin = computed(() => sliderPrice(props.priceFrom));
const rangeMax = computed(() => sliderPrice(props.priceTo));
function setRange(key, value) {
	if (key === 'distributionPriceFrom' && value > props.priceTo) emit('setting', 'distributionPriceTo', value);
	if (key === 'distributionPriceTo' && value < props.priceFrom) emit('setting', 'distributionPriceFrom', value);
	emit('setting', key, value);
}
function resetPriceFilter() { emit('setting', 'distributionPriceFrom', 0); emit('setting', 'distributionPriceTo', 100); emit('setting', 'distributionTrimPercentile', 0); }
const offerLevels = computed(() => {
	const levels = new Map();
	for (const group of rawGroups.value) for (const level of group.levels) {
		if (!levels.has(level.price)) levels.set(level.price, { ...level });
		else levels.get(level.price).observations += level.observations;
	}
	return [...levels.values()].sort((a, b) => a.price - b.price);
});
const percentileBounds = computed(() => { const tail = props.trimPercentile / 100; return { low: weighted(offerLevels.value, tail), high: weighted(offerLevels.value, 1 - tail) }; });
const chartGroups = computed(() => rawGroups.value.map(group => {
	const low = Math.max(rangeMin.value, percentileBounds.value.low); const high = Math.min(rangeMax.value, percentileBounds.value.high);
	const levels = group.levels.filter(level => level.price >= low && level.price <= high);
	if (!levels.length) return null;
	return { ...group, levels, observations: levels.reduce((sum, level) => sum + level.observations, 0), units: levels.reduce((sum, level) => sum + level.units, 0), min: levels[0].price, max: levels.at(-1).price, lower: weighted(levels, 0.25), median: weighted(levels, 0.5), upper: weighted(levels, 0.75) };
}).filter(Boolean));
const selectedGroup = computed(() => chartGroups.value.find(group => props.grouping === 'exact' ? group.quantity === props.quantity : bands.some(band => band.label === group.key && props.quantity >= band.min && props.quantity <= band.max)) || chartGroups.value[0]);
const resale = computed(() => stackResaleEstimate(sizes.value, props.buyQuantity, props.sellQuantity, props.costs));
const chartHeight = 390; const left = 82; const right = computed(() => local.width - 20); const top = 18; const bottom = 330; const plotHeight = bottom - top;
const step = computed(() => (right.value - left) / Math.max(1, chartGroups.value.length));
const candleWidth = computed(() => Math.min(32, step.value * 0.48));
const allPrices = computed(() => chartGroups.value.flatMap(group => [group.min, group.lower, group.median, group.upper, group.max]).filter(Number.isFinite));
const minPrice = computed(() => allPrices.value.length ? Math.min(...allPrices.value) : domainMin.value); const maxPrice = computed(() => allPrices.value.length ? Math.max(...allPrices.value) : domainMax.value);
const logarithmic = computed(() => props.scale === 'log' || props.scale === 'auto' && maxPrice.value / Math.max(0.01, minPrice.value) > 10);
function y(value) { const low = Math.max(0.01, minPrice.value); const high = Math.max(low * 1.01, maxPrice.value); const a = logarithmic.value ? Math.log(low) : low; const b = logarithmic.value ? Math.log(high) : high; const v = logarithmic.value ? Math.log(Math.max(0.01, value)) : value; return bottom - (v - a) / (b - a) * plotHeight; }
const yTicks = computed(() => Array.from({ length: 5 }, (_, index) => { const fraction = index / 4; const low = Math.max(0.01, minPrice.value); const high = Math.max(low * 1.01, maxPrice.value); const value = logarithmic.value ? Math.exp(Math.log(low) + fraction * (Math.log(high) - Math.log(low))) : low + fraction * (high - low); return { value, y: y(value) }; }));
function x(index) { return left + step.value * (index + 0.5); }
function labelVisible(index) { const interval = Math.max(1, Math.ceil(chartGroups.value.length / Math.max(1, Math.floor((right.value - left) / 54)))); return index % interval === 0 || index === chartGroups.value.length - 1; }
function jitter(index, count) { return count < 2 ? 0 : ((index % 7) - 3) * Math.min(2, step.value / 20); }
function dotSize(observations) { return Math.min(9, 3 + Math.log2(observations + 1)); }
const currency = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, notation: 'compact' }); const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
function number(value) { return formatter.format(value); }
function money(value) { return '$' + currency.format(value).replace(/[KMBT]$/, suffix => suffix.toLowerCase()); }
</script>
<style scoped>
.distribution { display: flex; flex-direction: column; gap: var(--gap-sm); }
.chart-heading, .chart-controls, .selection, .legend, .estimate-controls { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm) var(--gap); }
.chart-heading { justify-content: space-between; }
.chart-heading h3 { font-weight: normal; }
.chart-heading label, .chart-controls label, .estimate-controls label { display: flex; flex-direction: column; gap: var(--gap-xs); font-size: 12px; }
.chart-heading select { max-width: 250px; }
.chart-controls label { flex: 1 1 130px; }
.chart-controls select, .estimate-controls select, .estimate-controls input { width: 100%; }
.price-filters { display: grid; grid-template-columns: auto minmax(100px, 1fr) minmax(100px, 1fr) auto minmax(150px, 1.4fr); align-items: end; gap: var(--gap-sm) var(--gap); padding: var(--gap-sm); border: 1px solid var(--line); background: var(--dark-panel); }
.price-filters > strong { padding-bottom: 7px; color: var(--muted); font-size: 12px; font-weight: normal; }
.price-filters label { display: flex; flex-direction: column; gap: var(--gap-xs); font-size: 12px; }
.price-filters output { color: var(--accent); font-variant-numeric: tabular-nums; }
.price-filters input[type='range'] { width: 100%; min-height: 24px; padding: 0; accent-color: var(--accent); }
.reset-filter { min-height: 32px; }
.percentile-filter { border-left: 1px solid var(--line); padding-left: var(--gap); }
.chart-help { position: relative; margin-left: auto; }
.chart-help summary { list-style: none; cursor: help; color: var(--accent); border: 1px solid var(--line); border-radius: 50%; width: 24px; height: 24px; text-align: center; }
.chart-help summary::-webkit-details-marker, .resale-help summary::-webkit-details-marker { display: none; }
.chart-help p { position: absolute; right: 0; z-index: 4; width: min(320px, calc(100vw - 48px)); padding: var(--gap); background: var(--tooltip); border: 1px solid var(--tooltip-border); color: var(--text); font-size: 12px; line-height: 1.45; box-shadow: 0 4px 14px #0008; }
.price-chart { display: block; width: 100%; height: auto; min-height: 260px; overflow: visible; }
.grid { stroke: var(--line); stroke-dasharray: 3 5; }
.axis-label, .quantity-label, .axis-title { fill: var(--muted); font: var(--font-code); font-size: 12px; }
.whisker, .cap { stroke: var(--price-listed); stroke-width: 2; }
.candle { fill: color-mix(in srgb, var(--price-listed) 65%, transparent); stroke: var(--price-listed); stroke-width: 1.5; }
.median { stroke: var(--accent); stroke-width: 3; }
.dot { fill: var(--price-listed); fill-opacity: .75; stroke: var(--bg); stroke-width: 1; }
.price-mark { cursor: pointer; }
.price-mark.chosen .candle { fill: var(--accent); }
.price-mark.chosen .dot { stroke: var(--accent); stroke-width: 2; }
.hit-area { fill: transparent; }
.legend { justify-content: space-between; color: var(--muted); font-size: 12px; }
.legend-candle { display: inline-block; width: 10px; height: 15px; margin-right: 6px; vertical-align: middle; background: var(--price-listed); border-block: 3px solid var(--accent); }
.legend-dot { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: var(--price-listed); }
.selection { padding-block: var(--gap-sm); border-block: 1px solid var(--line); font-size: 13px; }
.selection strong { color: var(--accent); margin-right: auto; }
.resale-help { border-top: 1px solid var(--line); padding-top: var(--gap-sm); font-size: 12px; }
.resale-help summary { cursor: pointer; color: var(--muted); }
.estimate-controls { margin-block: var(--gap-sm); }
.estimate-controls label { min-width: 100px; }
.resale-help p { margin-block: var(--gap-sm); }
.empty { padding: var(--gap); }
@media (max-width: 760px) { .price-filters { grid-template-columns: 1fr 1fr; } .price-filters > strong { grid-column: 1 / -1; padding-bottom: 0; } .percentile-filter { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--line); padding: var(--gap-sm) 0 0; } .reset-filter { justify-self: start; } }
@media (max-width: 600px) { .price-chart { min-height: 220px; } .chart-controls { display: grid; grid-template-columns: 1fr 1fr; } .chart-controls label { min-width: 0; } .selection { gap: var(--gap-sm); } .selection strong { flex-basis: 100%; } }
</style>
