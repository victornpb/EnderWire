<template>
	<label><span>Frame rate</span>
		<select v-model.number="draft.fps" :disabled="disabled" :aria-label="label + ' FPS'">
			<option v-if="!rates.includes(draft.fps)" :value="draft.fps">{{ draft.fps }} FPS</option>
			<option v-for="fps in rates" :key="fps" :value="fps">{{ fps }} FPS</option>
		</select>
	</label>
	<label><span>Resolution</span>
		<select v-model.number="draft.width" :disabled="disabled" :aria-label="label + ' width'">
			<option v-if="!widthPresets.includes(draft.width)" :value="draft.width">{{ draft.width }} px wide</option>
			<option v-for="width in widthPresets" :key="width" :value="width">{{ width }} px wide</option>
		</select>
	</label>
	<label>
		<span>JPEG quality</span>
		<span class="quality-control">
			<input v-model.number="draft.quality" type="range" v-bind="previewLimits.quality" :aria-valuetext="draft.quality + '%'" :disabled="disabled" :aria-label="label + ' JPEG quality'">
			<span class="quality-value">{{ draft.quality }}%</span>
		</span>
	</label>
</template>

<script setup>
import { previewLimits } from '../../../shared/preview.js';

defineProps({ draft: { type: Object, required: true }, label: { type: String, required: true }, disabled: Boolean, rates: { type: Array, default: () => [1, 2, 5, 7, 10, 12, 15, 20, 30, 45, 60] } });
const widthPresets = [320, 480, 640, 960, 1280, 1600, 1920];
</script>

<style scoped>
label { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr); align-items: center; gap: var(--gap-sm); color: var(--muted); }
select { width: 100%; }
.quality-control { display: flex; align-items: center; gap: var(--gap-xs); min-width: 0; }
.quality-control input { flex: 1; width: 0; min-height: 0; padding: 0; }
.quality-value { text-align: end; font-variant-numeric: tabular-nums; min-width: 4ch; }
</style>
