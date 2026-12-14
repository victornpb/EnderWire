<template>
	<div class="hotbar-control">
		<div class="sr-only">Selected hotbar slot: {{ selected + 1 }}</div>
		<div class="hotbar-slots" role="group" aria-label="Hotbar selection" @pointerdown="startSwipe" @pointermove="moveSwipe" @pointerup="endSwipe" @pointercancel="cancelSwipe" @wheel.prevent="wheelSlot">
			<button v-for="item in items" :key="item.index" type="button" class="hotbar-slot" :class="{ equipped: item.index === displaySelected }" :aria-label="label(item)" :aria-pressed="item.index === displaySelected" :disabled="!enabled" @pointermove="hover(item, $event)" @pointerleave="ui.hover = undefined" @focus="focus(item, $event)" @blur="ui.hover = undefined" @click="selectSlot(item.index)">
				<span class="key">{{ item.index + 1 }}</span><img v-if="item.count && icons[item.iconKey]" :src="icons[item.iconKey]" alt="" draggable="false"><span v-if="item.count > 1" class="count">{{ item.count }}</span>
			</button>
		</div>
	</div>
	<ItemTooltip :item="hovered" :x="ui.x" :y="ui.y" />
</template>
<script setup>
import { computed, reactive, watch } from 'vue';
import ItemTooltip from './ItemTooltip.vue';
const props = defineProps({ items: { type: Array, required: true }, icons: { type: Object, required: true }, selected: { type: Number, required: true }, enabled: Boolean });
const emit = defineEmits(['select']);
const ui = reactive({ hover: undefined, x: 0, y: 0, previewSlot: null });
const hovered = computed(() => props.items.find(item => item.index === ui.hover));
const displaySelected = computed(() => ui.previewSlot !== null ? ui.previewSlot : props.selected);
let swipe = null;
let lastSwipeAt = 0;
let wheelTimer = null;
let confirmTimer = null;
watch(() => props.selected, () => {
	clearTimeout(confirmTimer);
	if (!swipe?.active) ui.previewSlot = null;
});
function commitPreview(target) {
	clearTimeout(confirmTimer);
	if (target === null || target === props.selected) {
		ui.previewSlot = null;
		return;
	}
	ui.previewSlot = target;
	emit('select', target);
	confirmTimer = setTimeout(() => {
		if (!swipe?.active) ui.previewSlot = null;
	}, 1200);
}
function startSwipe(event) {
	if (!props.enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
	clearTimeout(confirmTimer);
	swipe = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, active: false, slot: displaySelected.value };
}
function moveSwipe(event) {
	if (!swipe || swipe.id !== event.pointerId) return;
	const dx = event.clientX - swipe.startX;
	const dy = event.clientY - swipe.startY;
	if (!swipe.active) {
		if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
		swipe.active = true;
		swipe.lastX = event.clientX;
		ui.previewSlot = swipe.slot;
		try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
	}
	const stepPx = 24;
	const delta = event.clientX - swipe.lastX;
	if (Math.abs(delta) >= stepPx) {
		const steps = Math.trunc(delta / stepPx);
		swipe.lastX += steps * stepPx;
		swipe.slot = Math.max(0, Math.min(8, swipe.slot + steps));
		ui.previewSlot = swipe.slot;
	}
}
function endSwipe(event) {
	if (!swipe || swipe.id !== event.pointerId) return;
	const wasActive = swipe.active;
	const finalSlot = swipe.slot;
	swipe = null;
	if (wasActive) {
		lastSwipeAt = Date.now();
		commitPreview(finalSlot);
	}
}
function cancelSwipe(event) {
	if (!swipe || swipe.id !== event.pointerId) return;
	if (swipe.active) lastSwipeAt = Date.now();
	swipe = null;
	clearTimeout(confirmTimer);
	ui.previewSlot = null;
}
function selectSlot(index) {
	if (Date.now() - lastSwipeAt < 120) return;
	clearTimeout(wheelTimer);
	commitPreview(index);
}
function wheelSlot(event) {
	if (!props.enabled) return;
	const delta = event.deltaY || event.deltaX;
	if (!delta) return;
	clearTimeout(confirmTimer);
	const base = ui.previewSlot !== null ? ui.previewSlot : props.selected;
	ui.previewSlot = Math.max(0, Math.min(8, base + (delta > 0 ? 1 : -1)));
	clearTimeout(wheelTimer);
	wheelTimer = setTimeout(() => {
		commitPreview(ui.previewSlot);
	}, 90);
}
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
	touch-action: pan-y;
	user-select: none;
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
@media (pointer: coarse), (max-width: 760px), (max-height: 500px) {
	.hotbar-slots { gap: 1px; padding: 1px; }
}
</style>
