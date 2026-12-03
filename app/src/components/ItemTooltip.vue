<template>
	<Teleport to="body" :disabled="local"><div v-if="item?.count > 0" ref="tooltip" class="item-tooltip" role="tooltip" :style="position"><TooltipLines :item="item" /></div></Teleport>
</template>
<script setup>
import { computed, onUpdated, reactive, useTemplateRef } from 'vue';
import TooltipLines from './TooltipLines.vue';
const props = defineProps({ local: Boolean, item: { type: Object, default: null }, x: { type: Number, default: 0 }, y: { type: Number, default: 0 } });
const element = useTemplateRef('tooltip');
const size = reactive({ width: 240, height: 80 });
const position = computed(() => {
	let left = props.x + 14;
	if (left + size.width > window.innerWidth - 8) left = props.x - size.width - 14;
	return { left: `${Math.max(8, left)}px`, top: `${Math.max(8, Math.min(props.y - 12, window.innerHeight - size.height - 8))}px` };
});
onUpdated(() => {
	if (!element.value) return;
	const rect = element.value.getBoundingClientRect();
	if (rect.width !== size.width) size.width = rect.width;
	if (rect.height !== size.height) size.height = rect.height;
});
</script>
<style scoped>
.item-tooltip { position: fixed; z-index: var(--tooltip-layer); pointer-events: none; background: var(--tooltip); color: var(--text); border: var(--tooltip-frame); box-shadow: var(--tooltip-shadow); padding: var(--gap-sm); max-width: min(var(--tooltip-max-width), calc(100vw - var(--gap))); max-height: calc(100dvh - var(--gap)); overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; font: var(--font); text-shadow: var(--count-shadow); }
.item-tooltip p:first-child { margin-bottom: var(--gap-xs); color: var(--white); }
.item-tooltip p:empty { min-height: var(--gap); }
</style>
