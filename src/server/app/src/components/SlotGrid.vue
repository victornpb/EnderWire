<template>
	<div class="slots" :class="{ positioned: layout }" :style="boardStyle" role="group" :aria-label="label">
		<button v-for="item in items" :key="item.slot ?? item.index" type="button" class="tile item-slot" :class="{ selected: selected === (item.slot ?? item.index), equipped: item.hotbarIndex === equippedIndex, occupied: item.count > 0, inactive: item.active === false, native, dragged: dragged.includes(item.slot) }" :disabled="disabled" :data-menu-slot="item.slot" :style="tileStyle(item)" :aria-label="slotLabel(item)" :aria-pressed="selected === (item.slot ?? item.index)" @pointerdown="pointerDown(item, $event)" @pointermove="hover(item, $event)" @pointerleave="ui.hover = undefined" @focus="focus(item, $event)" @blur="ui.hover = undefined" @click="click(item, $event)" @dblclick="activate(item)" @contextmenu.prevent="secondary(item)">
			<img v-if="item.count > 0 && icons[item.iconKey]" class="item-icon" :src="icons[item.iconKey]" alt="" draggable="false">
			<span v-else-if="item.count > 0" class="loading-icon" aria-hidden="true"></span>
			<img v-else-if="item.emptyIcon" class="item-icon empty-icon" :src="item.emptyIcon" alt="" draggable="false">
			<span v-if="item.count > 0" class="count">{{ item.count }}</span>
			<span v-if="hotbar" class="slot-key">{{ item.index + 1 }}</span>
			<span class="slot-id">{{ item.slot ?? item.index }}</span>
		</button>
	</div>
	<ItemTooltip :local="localTooltip" :item="hovered" :x="ui.x" :y="ui.y" />
</template>

<script setup>
import { computed, reactive } from 'vue';
import ItemTooltip from './ItemTooltip.vue';
const props = defineProps({ items: { type: Array, required: true }, label: { type: String, required: true }, icons: { type: Object, default: () => ({}) }, selected: { type: Number, default: -1 }, equippedIndex: { type: Number, default: -1 }, frame: { type: Object, default: null }, layout: Boolean, hotbar: Boolean, native: Boolean, disabled: Boolean, localTooltip: Boolean, tooltips: { type: Boolean, default: true }, dragged: { type: Array, default: () => [] } });
const emit = defineEmits(['select', 'activate', 'secondary', 'gesture']);
const ui = reactive({ hover: undefined, x: 0, y: 0 });
const hovered = computed(() => props.tooltips ? props.items.find(item => (item.slot ?? item.index) === ui.hover) : null);
function hover(item, event) { if (event.pointerType !== 'touch') { ui.hover = item.slot ?? item.index; ui.x = event.clientX; ui.y = event.clientY; } }
function focus(item, event) { if (!event.target.matches(':focus-visible')) return; const rect = event.target.getBoundingClientRect(); ui.hover = item.slot ?? item.index; ui.x = rect.right; ui.y = rect.top; }
function pointerDown(item, event) { if (props.native) { ui.hover = undefined; emit('gesture', item, event); } }
function click(item, event) { if (!props.native) emit('select', item, event); }
function activate(item) { if (!props.native) emit('activate', item); }
function secondary(item) { if (!props.native) emit('secondary', item); }
const bounds = computed(() => {
	if (props.frame) return props.frame;
	if (!props.layout || !props.items.length) return { x: 0, y: 0, width: 162, height: 18 };
	const x = Math.min(...props.items.map(item => item.x));
	const y = Math.min(...props.items.map(item => item.y));
	return { x, y, width: Math.max(...props.items.map(item => item.x)) - x + 18, height: Math.max(...props.items.map(item => item.y)) - y + 18 };
});
const boardStyle = computed(() => props.layout ? { aspectRatio: `${bounds.value.width} / ${bounds.value.height}` } : {});
function tileStyle(item) {
	if (!props.layout) return {};
	const board = bounds.value;
	return { left: `${(item.x - board.x) / board.width * 100}%`, top: `${(item.y - board.y) / board.height * 100}%`, width: `${18 / board.width * 100}%`, height: `${18 / board.height * 100}%` };
}
function slotLabel(item) {
	if (item.count === 0) return `Slot ${item.slot ?? item.index}: empty`;
	return `Slot ${item.slot ?? item.index}: ${item.name}, ${item.count}`;
}
</script>

<style scoped>
.slots { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: var(--slot-gap); width: 100%; background: var(--board); padding: 0; border-radius: var(--radius-sm); }
.tile { container-type: inline-size; position: relative; display: grid; place-items: center; aspect-ratio: 1; min-width: 0; min-height: 0; padding: 0; border: 0; border-radius: var(--slot-radius); overflow: hidden; touch-action: manipulation; }
.tile:hover:not(.equipped):not(:disabled) { background: var(--slot-hover); }
.tile:disabled { opacity: 1; }
.tile.selected { background: var(--accent-dim); outline: var(--slot-edge) solid var(--accent); outline-offset: calc(-1 * var(--slot-edge)); }
.tile.inactive { opacity: .45; }
.tile.native { touch-action: none; }
.tile.dragged { background: var(--accent-dim); border-color: var(--accent); }
.item-icon { width: var(--slot-icon-size); height: var(--slot-icon-size); image-rendering: pixelated; object-fit: contain; pointer-events: none; }
.count { position: absolute; bottom: 1px; right: 3px; color: var(--white); font: var(--font-count); font-size: var(--slot-count-size); text-shadow: var(--count-shadow); pointer-events: none; }
.slot-key { position: absolute; top: 2px; left: 4px; color: var(--slot-label); font: var(--font-small); font-size: var(--slot-number-size); pointer-events: none; }
.equipped:not(.selected):not(.dragged) .slot-key { color: var(--white); text-shadow: var(--count-shadow); }
.slot-id { position: absolute; top: 2px; right: 3px; font: var(--font-small); font-size: var(--slot-number-size); color: var(--slot-label); opacity: 0; }
.tile:hover .slot-id, .tile:focus-visible .slot-id { opacity: 1; }
.loading-icon { width: 55%; height: 55%; border: 1px dashed var(--muted); border-radius: var(--radius-sm); opacity: .4; }
.empty-icon { opacity: .6; }
.positioned { display: block; position: relative; padding: 0; }
.positioned .tile { container-type: inline-size; position: absolute; border-width: 0; aspect-ratio: auto; }
</style>
