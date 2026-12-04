<template>
	<div class="hud-meter" role="meter" :aria-label="label" :aria-valuenow="value" :aria-valuemin="0" :aria-valuemax="max">
		<div class="meter-label sr-only"><span>{{ label }}</span><span>{{ Math.ceil(value) }}/{{ max }}</span></div>
		<div class="meter-icons" aria-hidden="true"><span v-for="(cell, index) in cells" :key="index"><img :src="empty" alt=""><img v-if="cell.full" :src="full" alt=""><img v-else-if="cell.half" :src="half" alt=""></span></div>
	</div>
</template>
<script setup>
import { computed } from 'vue';
const props = defineProps({ label: { type: String, required: true }, value: { type: Number, required: true }, max: { type: Number, required: true }, unit: { type: Number, default: 2 }, empty: { type: String, required: true }, full: { type: String, required: true }, half: { type: String, required: true } });
const cells = computed(() => Array.from({ length: Math.ceil(props.max / props.unit) }, (_, index) => ({ full: props.value >= (index + 1) * props.unit, half: props.value > index * props.unit })));
</script>
<style scoped>
.hud-meter { min-width: 0; }
.meter-label { display: flex; justify-content: space-between; gap: var(--gap-xs); font: var(--font-small); margin-bottom: var(--hud-frame); text-shadow: var(--count-shadow); }
.meter-icons { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); }
.meter-icons span { position: relative; height: var(--hud-meter-height); }
.meter-icons img { position: absolute; width: var(--hud-meter-height); height: var(--hud-meter-height); top: 0; left: 0; }
</style>
