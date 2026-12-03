<template>
	<section class="dock-chat" :class="{ right: position === 'right' }" aria-label="Docked chat" data-local-keys>
		<div class="dock-resize" role="separator" tabindex="0" aria-label="Resize chat" :aria-orientation="orientation" :aria-valuenow="size" aria-valuemin="10" aria-valuemax="60" @pointerdown="beginResize" @pointermove="resize" @pointerup="endResize" @pointercancel="endResize" @lostpointercapture="endResize" @keydown.stop="resizeKey"></div>
		<header class="dock-heading"><strong>Chat</strong><label class="sr-only" for="chat-position">Chat position</label><select id="chat-position" :value="dock.position" title="Portrait windows always dock chat at the bottom." @change="$emit('change', 'position', $event.target.value)"><option value="auto">Auto</option><option value="bottom">Bottom</option><option value="right">Right</option></select><ChatFilters :filters="filters" @filter="(...args) => $emit('filter', ...args)" /><button class="text-button" aria-label="Open full chat" title="Open full chat" @click="$emit('full')"><UiIcon name="chat" /></button><button class="text-button" aria-label="Collapse chat" title="Collapse chat" @click="$emit('change', 'collapsed', true)"><UiIcon name="collapse" /></button></header>
		<div class="dock-content"><ChatLog :messages="messages" :filters="filters" compact /><form class="composer" @submit.prevent="$emit('send')"><label class="sr-only" for="dock-message">Message or slash command</label><input ref="message-input" id="dock-message" :value="message" maxlength="256" placeholder="Chat or /command" :disabled="!enabled" autocomplete="off" @input="$emit('message', $event.target.value)"><button class="game-button" :disabled="!enabled || !message.trim()">Send</button></form></div>
	</section>
</template>
<script setup>
import { computed, reactive, useTemplateRef } from 'vue';
import ChatLog from './ChatLog.vue';
import ChatFilters from './ChatFilters.vue';
import UiIcon from './UiIcon.vue';
const props = defineProps({ position: { type: String, required: true }, dock: { type: Object, required: true }, messages: { type: Array, required: true }, filters: { type: Object, required: true }, message: { type: String, required: true }, enabled: Boolean });
const emit = defineEmits(['change', 'resize', 'save', 'full', 'filter', 'message', 'send']);
const messageInput = useTemplateRef('message-input');
const drag = reactive({ pointer: null });
const size = computed(() => props.dock[props.position]);
const orientation = computed(() => props.position === 'right' ? 'vertical' : 'horizontal');
function beginResize(event) { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.pointer = event.pointerId; }
function resize(event) {
	if (drag.pointer !== event.pointerId) return;
	const value = props.position === 'right' ? (innerWidth - event.clientX) / innerWidth * 100 : (innerHeight - event.clientY) / innerHeight * 100;
	emit('resize', props.position, Math.max(10, Math.min(60, value)));
}
function endResize() { if (drag.pointer === null) return; drag.pointer = null; emit('save'); }
function resizeKey(event) {
	let value = size.value;
	if (['ArrowLeft', 'ArrowUp'].includes(event.key)) value += 2;
	else if (['ArrowRight', 'ArrowDown'].includes(event.key)) value -= 2;
	else if (event.key === 'Home') value = 10;
	else if (event.key === 'End') value = 60;
	else return;
	event.preventDefault(); emit('change', props.position, Math.max(10, Math.min(60, value)));
}
function focusMessage() { messageInput.value?.focus(); }
defineExpose({ focusMessage });
</script>
<style scoped>
.dock-chat { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: calc(var(--gap-xs) + var(--dock-grip)) var(--gap-sm) var(--gap-xs); overflow: hidden; }
.dock-heading { display: flex; align-items: center; gap: var(--gap-xs); flex-wrap: nowrap; flex: none; }
.dock-heading strong { margin-right: auto; font-size: var(--control-label-size); min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dock-heading select, .dock-heading .text-button { min-height: var(--dock-control); padding: var(--gap-xs); font-size: var(--control-label-size); }
.dock-heading .text-button { width: var(--dock-control); flex: none; }
.dock-content { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.dock-content :deep(.chat-log) { height: auto; min-height: 0; flex: 1; padding-block: var(--gap-xs); }
.composer { padding-top: var(--gap-xs); flex: none; }
.composer input, .composer .game-button { min-height: var(--dock-control); padding: var(--gap-xs) var(--gap-sm); font-size: var(--control-label-size); }
.dock-resize { position: absolute; z-index: 1; top: 0; left: 0; right: 0; height: var(--dock-grip); cursor: ns-resize; touch-action: none; background: var(--line); }
.dock-resize:focus-visible, .dock-resize:hover { background: var(--accent-dim); outline: none; }
.right .dock-resize { right: auto; bottom: 0; width: var(--dock-grip); height: auto; cursor: ew-resize; }
.right { padding-top: var(--gap-xs); padding-left: var(--gap-sm); }
.right .dock-heading .text-button:last-child :deep(svg) { transform: rotate(90deg); }

</style>
