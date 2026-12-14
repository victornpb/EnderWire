<template>
	<label class="quality-row">
		<span>Resolution</span>
		<select v-model.number="draft.width" :disabled="disabled" :aria-label="label + ' width'">
			<option v-if="!widthPresets.includes(draft.width)" :value="draft.width">{{ draft.width }} px wide</option>
			<option v-for="width in widthPresets" :key="width" :value="width">{{ width }} px wide</option>
		</select>
	</label>
	<label class="quality-row">
		<span>Frame rate</span>
		<select v-model.number="draft.fps" :disabled="disabled" :aria-label="label + ' FPS'">
			<option v-if="!rates.includes(draft.fps)" :value="draft.fps">{{ draft.fps }} FPS</option>
			<option v-for="fps in rates" :key="fps" :value="fps">{{ fps }} FPS</option>
		</select>
	</label>
	<label class="quality-row">
		<span>Scaling</span>
		<select v-model="draft.scaling" :disabled="disabled" :aria-label="label + ' scaling'">
			<option value="bilinear">Smooth (Bilinear)</option>
			<option value="area">Soft (Area)</option>
			<option value="nearest">Pixelated (Nearest)</option>
		</select>
	</label>
	<label class="quality-row">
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
.quality-row {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr);
	align-items: center;
	gap: 8px;
	color: var(--muted);
	font-size: 11.5px;
}
select {
	appearance: none;
	-webkit-appearance: none;
	width: 100%;
	min-height: 30px;
	padding: 4px 24px 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #0c0c0c url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23b5b5b5' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E") no-repeat right 7px center / 10px 10px;
	color: var(--white);
	font-size: 11.5px;
	cursor: pointer;
}
select:hover:not(:disabled) { border-color: var(--muted); }
select option { background: #151515; color: var(--text); }
.quality-control { display: flex; align-items: center; gap: 8px; min-width: 0; }
.quality-control input {
	flex: 1;
	width: 0;
	min-height: 0;
	padding: 0;
	border: 0;
	background: transparent;
	accent-color: var(--accent);
	cursor: pointer;
}
.quality-value {
	text-align: end;
	color: var(--white);
	font-size: 11.5px;
	font-variant-numeric: tabular-nums;
	min-width: 4ch;
}
</style>
