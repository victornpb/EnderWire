<template>
	<div class="inventory-top">
		<div class="player-preview">
			<span class="player-name" :title="playerName">{{ playerName }}</span>
		</div>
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
const slots = computed(() => props.items.map(item => ({ ...item, emptyIcon: ghosts[item.role] ? `${import.meta.env.BASE_URL || '/'}game/sprites/container/slot/${ghosts[item.role]}.png` : undefined })));
</script>
<style scoped>
.inventory-top { position: relative; width: 100%; }
.inventory-top :deep(.slots) { background: transparent; }
.player-preview {
	position: absolute;
	/* Use the slot grid's 176 by 82 frame to align with the armor column. */
	left: calc(100% * 28 / 176);
	top: calc(100% * 8 / 82);
	width: calc(100% * 47 / 176);
	height: calc(100% * 72 / 82);
	display: grid;
	place-items: center;
	padding: var(--gap-xs);
	background: #121212;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	box-shadow: inset 0 2px 6px rgb(0 0 0 / 50%);
	color: var(--muted);
	pointer-events: none;
}
.player-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; color: var(--muted); }
.craft-label { position: absolute; left: 55%; top: 2%; font-size: 10.5px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); pointer-events: none; }
</style>
