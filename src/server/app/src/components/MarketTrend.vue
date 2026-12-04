<template>
	<figure v-if="points.length > 1" class="trend"><figcaption>Median asking price per item, by scan <span>{{ money(low) }} - {{ money(high) }}</span></figcaption><svg viewBox="0 0 900 100" role="img" aria-label="Historical median unit prices"><path d="M10 90H890M10 10H890" class="grid" /><polyline :points="line" /><circle v-for="point in points" :key="point.id" :cx="point.x" :cy="point.y" r="4"><title>{{ time(point.at) }}: {{ money(point.median) }} ({{ point.observations }} observations)</title></circle></svg><div class="ends"><time>{{ time(scans[0].at) }}</time><time>{{ time(scans[scans.length - 1].at) }}</time></div></figure>
</template>
<script setup>
import { computed } from 'vue';
const props = defineProps({ scans: { type: Array, required: true } });
const low = computed(() => Math.min(...props.scans.map(scan => scan.median)));
const high = computed(() => Math.max(...props.scans.map(scan => scan.median)));
const points = computed(() => props.scans.map((scan, index) => ({ ...scan, x: 10 + index / Math.max(1, props.scans.length - 1) * 880, y: high.value === low.value ? 50 : 90 - (scan.median - low.value) / (high.value - low.value) * 80 })));
const line = computed(() => points.value.map(point => point.x + ',' + point.y).join(' '));
const currency = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
function money(value) { return '$' + currency.format(value); }
function time(value) { return new Date(value).toLocaleString(); }
</script>
<style scoped>
.trend { margin: 0; color: var(--muted); font-size: var(--market-meta-size); }
figcaption, .ends { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--gap-sm); }
svg { width: 100%; height: var(--market-chart-height); display: block; overflow: visible; }
polyline { fill: none; stroke: var(--price-listed); stroke-width: 2; }
circle { fill: var(--price-listed); }
.grid { stroke: var(--line); fill: none; stroke-dasharray: 3 5; }
</style>
