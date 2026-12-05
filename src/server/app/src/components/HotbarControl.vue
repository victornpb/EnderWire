<template>
	<div class="hotbar-control">
		<div class="sr-only">Selected hotbar slot: {{ selected + 1 }}</div>
		<div class="hotbar-slots" role="group" aria-label="Hotbar selection">
			<button v-for="item in items" :key="item.index" type="button" class="hotbar-slot" :class="{ equipped: item.index === selected }" :aria-label="label(item)" :aria-pressed="item.index === selected" :disabled="!enabled" @pointermove="hover(item, $event)" @pointerleave="ui.hover = undefined" @focus="focus(item, $event)" @blur="ui.hover = undefined" @click="$emit('select', item.index)">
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
.hotbar-slots {
	display: grid;
	grid-template-columns: repeat(9, minmax(0, 1fr));
	gap: 2px;
	padding: 2px;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	box-shadow: inset 0 1px 4px rgb(0 0 0 / 55%);
}
.hotbar-slot {
	container-type: inline-size;
	position: relative;
	display: grid;
	place-items: center;
	aspect-ratio: 1;
	min-width: 0;
	padding: 0;
	border: 1px solid transparent;
	border-radius: 2px;
	background: #242424;
	box-shadow: inset 1px 1px #141414, inset -1px -1px #323232;
	color: var(--text);
}
.hotbar-slot:hover:not(:disabled) {
	background: #303030;
	border-color: color-mix(in srgb, var(--line) 95%, transparent);
}
.hotbar-slot:focus-visible { z-index: 2; }
.hotbar-slot:disabled { opacity: .78; }
.hotbar-slot.equipped {
	z-index: 1;
	background: #1c3a42;
	border-color: #7ce2f5;
	box-shadow: inset 0 0 0 1px #7ce2f5, 0 0 8px rgb(124 226 245 / 22%);
}
.hotbar-slot.equipped:disabled { opacity: 1; }
.hotbar-slot img {
	width: 82%;
	height: 82%;
	object-fit: contain;
	pointer-events: none;
}
.hotbar-slot .key {
	position: absolute;
	top: 2px;
	left: 3px;
	color: #767676;
	font: bold min(26cqw, 9.5px)/1 'Game UI', monospace;
	pointer-events: none;
}
.hotbar-slot.equipped .key {
	color: #d8f7ff;
	text-shadow: 1px 1px #000;
}
.hotbar-slot .count {
	position: absolute;
	bottom: 1px;
	right: 2px;
	color: var(--white);
	font: bold min(38cqw, 15px)/1 'Game UI', monospace;
	text-shadow: 1px 1px #000, -1px 0 #000, 0 -1px #000, 1px 0 #000, 0 1px #000;
	pointer-events: none;
}
</style>
