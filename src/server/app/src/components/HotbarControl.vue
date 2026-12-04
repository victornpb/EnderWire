<template>
	<div class="hotbar-control">
		<div class="sr-only">Selected hotbar slot: {{ selected + 1 }}</div>
		<div class="hotbar-slots" role="group" aria-label="Hotbar selection">
			<button v-for="item in items" :key="item.index" class="hotbar-slot item-slot" :class="{ equipped: item.index === selected }" :aria-label="label(item)" :aria-pressed="item.index === selected" :disabled="!enabled" @pointermove="hover(item, $event)" @pointerleave="ui.hover = undefined" @focus="focus(item, $event)" @blur="ui.hover = undefined" @click="$emit('select', item.index)">
				<span class="key">{{ item.index + 1 }}</span><img v-if="item.count && icons[item.iconKey]" :src="icons[item.iconKey]" alt="" draggable="false"><span v-if="item.count > 1" class="count">{{ item.count }}</span>
			</button>
		</div>
	</div>
	<ItemTooltip :item="hovered" :x="ui.x" :y="ui.y" />
</template>
<script setup>
import { computed, reactive } from 'vue';
import ItemTooltip from './ItemTooltip.vue';
const props = defineProps({ items: { type: Array, required: true }, icons: { type: Object, required: true }, selected: { type: Number, required: true }, enabled: Boolean });
defineEmits(['select']);
const ui = reactive({ hover: undefined, x: 0, y: 0 });
const hovered = computed(() => props.items.find(item => item.index === ui.hover));
function hover(item, event) { if (event.pointerType !== 'touch') { ui.hover = item.index; ui.x = event.clientX; ui.y = event.clientY; } }
function focus(item, event) { const rect = event.target.getBoundingClientRect(); ui.hover = item.index; ui.x = rect.right; ui.y = rect.top; }
function label(item) {
	if (item.count) return `Equip hotbar slot ${item.index + 1}: ${item.name}`;
	return `Equip hotbar slot ${item.index + 1}: empty`;
}
</script>
<style scoped>
.hotbar-control { min-width: 0; }
.hotbar-slots { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); border: var(--hud-frame) solid var(--line); }
.hotbar-slot { position: relative; display: grid; place-items: center; aspect-ratio: 1; min-width: 0; padding: 0; border: 0; color: var(--text); }
.hotbar-slot:focus-visible { z-index: 1; }
.hotbar-slot.equipped:disabled { opacity: 1; }
.hotbar-slot img { width: var(--slot-icon-size); height: var(--slot-icon-size); object-fit: contain; pointer-events: none; }
.hotbar-slot .key { position: absolute; top: var(--hud-frame); left: var(--gap-xs); color: var(--slot-label); font: var(--font-small); }
.hotbar-slot.equipped .key { color: var(--white); text-shadow: var(--count-shadow); }
.hotbar-slot .count { position: absolute; bottom: 0; right: var(--gap-xs); font: var(--font-count); text-shadow: var(--count-shadow); }
</style>
