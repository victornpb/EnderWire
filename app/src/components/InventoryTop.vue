<template>
	<div class="inventory-top">
		<div class="player-name">{{ playerName }}</div>
		<span class="craft-label">Crafting</span>
		<SlotGrid :items="slots" :icons="icons" label="Armor, offhand and crafting slots" :selected="selected" :frame="frame" layout :native="native" :tooltips="tooltips" :dragged="dragged" @select="(item, event) => $emit('select', item, event)" @activate="$emit('activate', $event)" @secondary="$emit('secondary', $event)" @gesture="(item, event) => $emit('gesture', item, event)" />
	</div>
</template>
<script setup>
import { computed } from 'vue';
import SlotGrid from './SlotGrid.vue';
const props = defineProps({ items: { type: Array, required: true }, icons: { type: Object, required: true }, playerName: { type: String, required: true }, selected: Number, native: Boolean, tooltips: Boolean, dragged: { type: Array, required: true } });
defineEmits(['select', 'activate', 'secondary', 'gesture']);
const frame = { x: 0, y: 0, width: 176, height: 82 };
const ghosts = { head: 'helmet', chest: 'chestplate', legs: 'leggings', feet: 'boots', offhand: 'shield' };
const slots = computed(() => props.items.map(item => ({ ...item, emptyIcon: ghosts[item.role] ? `/game/sprites/container/slot/${ghosts[item.role]}.png` : undefined })));
</script>
<style scoped>
.inventory-top { position: relative; width: 100%; background: var(--inventory-texture) left top / calc(100% * 256 / 176) calc(100% * 256 / 82) no-repeat; image-rendering: pixelated; }
.inventory-top :deep(.slots) { background: transparent; }
.player-name { position: absolute; left: 15%; top: 10%; width: 27%; height: 82%; display: grid; place-items: center; padding: var(--gap-xs); color: var(--muted); font: var(--font-small); overflow-wrap: anywhere; text-align: center; pointer-events: none; }
.craft-label { position: absolute; left: 55%; top: 2%; font-size: var(--inventory-label-size); color: var(--panel-text); pointer-events: none; }
</style>
