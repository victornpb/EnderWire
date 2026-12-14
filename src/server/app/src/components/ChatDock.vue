<template>
	<section class="dock-chat" :class="{ right: position === 'right', dragging: drag.pointer !== null }" aria-label="Docked chat" data-local-keys>
		<div class="dock-resize" role="separator" tabindex="0" aria-label="Resize chat" :aria-orientation="orientation" :aria-valuenow="size" aria-valuemin="10" aria-valuemax="60" @pointerdown="beginResize" @pointermove="resize" @pointerup="endResize" @pointercancel="endResize" @lostpointercapture="endResize" @keydown.stop="resizeKey"></div>
		<header class="dock-heading"><strong>Chat</strong><button v-if="canPip" class="dock-pip-btn" :class="{ active: pip }" type="button" aria-label="Toggle picture-in-picture" :aria-pressed="pip" :title="pip ? 'Hide picture-in-picture' : 'Show picture-in-picture'" @click="$emit('toggle-pip')"><UiIcon name="pip" /><span>PiP</span></button><label class="sr-only" for="chat-position">Chat position</label><select id="chat-position" class="dock-select" :value="dock.position" title="Portrait windows always dock chat at the bottom." @change="$emit('change', 'position', $event.target.value)"><option value="auto">Auto</option><option value="bottom">Bottom</option><option value="right">Right</option></select><ChatFilters :filters="filters" :prefer-top="position === 'bottom'" @filter="(...args) => $emit('filter', ...args)" /><button class="dock-icon-btn" type="button" aria-label="Open full chat" title="Open full chat" @click="$emit('full')"><UiIcon name="expand-screen" /></button><button class="dock-icon-btn dock-collapse-btn" type="button" aria-label="Collapse chat" title="Collapse chat" @click="$emit('change', 'collapsed', true)"><UiIcon name="collapse" /></button></header>
		<div class="dock-content">
			<ChatLog :messages="messages" :filters="filters" :has-more="hasMore" :loading-more="loadingMore" compact @load-more="$emit('load-more')" />
			<form class="composer dock-composer" @submit.prevent="$emit('send')">
				<ChatSuggestions :open="focused && suggestions.open" :items="suggestions.items" :selected="suggestions.selected" :usage="suggestions.usage" :mobile="mobile" @select="index => $emit('apply-suggestion', index, messageInput)" @hover="index => $emit('hover-suggestion', index)" />
				<ChatBlocker :blocker="focused ? blocker : null" :busy="busy" :mobile="mobile" @resolve="$emit('resolve-blocker', messageInput)" />
				<div v-if="mobile && focused" class="chat-history-bar" role="group" aria-label="Command history">
					<button type="button" class="history-btn" aria-label="Previous command" title="Previous command" :disabled="!canHistoryUp" @pointerdown.prevent @mousedown.prevent @click="stepHistory(-1)"><UiIcon name="collapse" /></button>
					<button type="button" class="history-btn" aria-label="Next command" title="Next command" :disabled="!canHistoryDown" @pointerdown.prevent @mousedown.prevent @click="stepHistory(1)"><UiIcon name="expand" /></button>
				</div>
				<div class="composer-field">
					<label class="sr-only" for="dock-message">Message or slash command</label>
					<input ref="message-input" id="dock-message" :value="message" maxlength="256" placeholder="Chat or /command" :disabled="!enabled" autocomplete="off" @focus="focused = true; $emit('cursor', $event.target)" @blur="focused = false; $emit('close-suggestions')" @click="$emit('cursor', $event.target)" @keydown="handleKeydown" @input="$emit('message', $event.target.value, $event.target)">
					<button class="composer-send" :disabled="!canSend || !message.trim()" @pointerdown.prevent @mousedown.prevent>Send</button>
				</div>
			</form>
		</div>
	</section>
</template>
<script setup>
import { computed, reactive, ref, useTemplateRef } from 'vue';
import ChatLog from './ChatLog.vue';
import ChatFilters from './ChatFilters.vue';
import ChatSuggestions from './ChatSuggestions.vue';
import ChatBlocker from './ChatBlocker.vue';
import UiIcon from './UiIcon.vue';
const props = defineProps({ position: { type: String, required: true }, dock: { type: Object, required: true }, messages: { type: Array, required: true }, filters: { type: Object, required: true }, message: { type: String, required: true }, suggestions: { type: Object, required: true }, blocker: { type: Object, default: null }, busy: Boolean, enabled: Boolean, canSend: Boolean, canPip: Boolean, pip: Boolean, mobile: Boolean, canHistoryUp: Boolean, canHistoryDown: Boolean, hasMore: Boolean, loadingMore: Boolean });
const emit = defineEmits(['change', 'resize', 'save', 'full', 'filter', 'message', 'send', 'toggle-pip', 'history', 'load-more', 'keydown-chat', 'cursor', 'apply-suggestion', 'hover-suggestion', 'close-suggestions', 'resolve-blocker']);
const messageInput = useTemplateRef('message-input');
const focused = ref(false);
const drag = reactive({ pointer: null });
function stepHistory(direction) {
	emit('history', direction, messageInput.value);
}
function handleKeydown(event) {
	emit('keydown-chat', event, messageInput.value, true);
}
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
.dock-chat {
	flex: 1;
	display: flex;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	padding: var(--dock-grip) 0 0 0;
	overflow: hidden;
	background: #141414;
	container-type: inline-size;
}
.dock-chat.right {
	padding: 0 0 0 var(--dock-grip);
}

.dock-resize {
	position: absolute;
	z-index: 2;
	top: 0;
	left: 0;
	right: 0;
	height: var(--dock-grip);
	cursor: ns-resize;
	touch-action: none;
	background: #1a1a1a;
	border-top: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
}
.dock-resize::after {
	content: '';
	position: absolute;
	left: 50%;
	top: 50%;
	transform: translate(-50%, -50%);
	width: 34px;
	height: 2px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--muted) 45%, transparent);
}
.dock-resize:hover,
.dock-resize:focus-visible,
.dragging .dock-resize {
	border-top-color: var(--accent-dim);
	outline: none;
}
.dock-resize:hover::after,
.dock-resize:focus-visible::after,
.dragging .dock-resize::after {
	background: var(--accent);
}

.right .dock-resize {
	right: auto;
	bottom: 0;
	width: var(--dock-grip);
	height: auto;
	cursor: ew-resize;
	background: #141414;
	border-top: 0;
	border-left: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
}
.right .dock-resize::after {
	width: 2px;
	height: 34px;
}
.right .dock-resize:hover,
.right .dock-resize:focus-visible,
.right.dragging .dock-resize {
	border-left-color: var(--accent-dim);
}

.dock-heading {
	display: flex;
	align-items: center;
	gap: 4px;
	flex-wrap: nowrap;
	flex: none;
	padding: 3px 8px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.right .dock-heading {
	padding: 6px 8px 6px 10px;
}
.dock-heading strong {
	margin-right: auto;
	font-size: 12px;
	font-weight: normal;
	letter-spacing: .02em;
	color: var(--white);
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.dock-pip-btn {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	height: 24px;
	min-height: 24px;
	margin-right: 14px;
	padding: 0 7px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #121212;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	white-space: nowrap;
	flex: none;
}
.dock-pip-btn::after {
	content: '';
	position: absolute;
	right: -10px;
	top: 4px;
	bottom: 4px;
	width: 1px;
	background: color-mix(in srgb, var(--line) 65%, transparent);
	pointer-events: none;
}
.dock-pip-btn :deep(svg) { width: 13px; height: 13px; flex: none; }
.dock-pip-btn:hover {
	background: var(--market-hover);
	border-color: var(--muted);
	color: var(--white);
}
.dock-pip-btn.active {
	background: color-mix(in srgb, var(--accent) 14%, #181818);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.dock-select {
	appearance: none;
	-webkit-appearance: none;
	height: 24px;
	min-height: 24px;
	padding: 0 18px 0 7px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #121212 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23b5b5b5' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E") no-repeat right 5px center / 10px 10px;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	flex: none;
	cursor: pointer;
}
.dock-select:hover {
	color: var(--white);
	border-color: var(--muted);
}
.dock-select option {
	background: #151515;
	color: var(--text);
}
.dock-icon-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	min-height: 24px;
	padding: 0;
	border: 1px solid transparent;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	flex: none;
}
.dock-icon-btn :deep(svg) { width: 14px; height: 14px; }
.dock-icon-btn:hover {
	background: var(--market-hover);
	color: var(--white);
}
.dock-heading :deep(.chat-filter-trigger) {
	width: 24px;
	height: 24px;
	min-height: 24px;
}
.right .dock-select,
.right .dock-pip-btn { height: 26px; min-height: 26px; }
.right .dock-icon-btn,
.right .dock-heading :deep(.chat-filter-trigger) {
	width: 26px;
	height: 26px;
	min-height: 26px;
}
@container (max-width: 265px) {
	.dock-heading { padding-inline: 6px; gap: 3px; }
	.dock-pip-btn { margin-right: 8px; padding: 0 5px; gap: 3px; font-size: 10px; }
	.dock-pip-btn::after { right: -6px; }
	.dock-select { padding: 0 14px 0 5px; background-position: right 3px center; }
	.dock-icon-btn,
	.dock-heading :deep(.chat-filter-trigger) { width: 22px; height: 22px; min-height: 22px; }
}
.dock-collapse-btn :deep(svg) { transform: rotate(180deg); }
.right .dock-collapse-btn :deep(svg) { transform: rotate(90deg); }

.dock-content {
	display: flex;
	flex-direction: column;
	flex: 1;
	min-height: 0;
	min-width: 0;
}
.dock-content :deep(.chat-log) {
	height: auto;
	min-height: 0;
	flex: 1;
}

.dock-composer {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 5px;
	padding: 5px 8px;
	background: #171717;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	flex: none;
}
.chat-history-bar {
	display: flex;
	align-items: center;
	gap: 6px;
}
.history-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 30px;
	height: 26px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #1f1f1f;
	color: var(--text);
	flex: none;
}
.history-btn :deep(svg) { width: 14px; height: 14px; }
.history-btn:hover:not(:disabled) {
	background: #2b2b2b;
	border-color: var(--muted);
	color: var(--white);
}
.right .dock-composer {
	padding: 7px 8px;
}
.composer-field {
	display: flex;
	align-items: stretch;
	flex: 1;
	min-width: 0;
	background: #0c0c0c;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.composer-field:focus-within {
	border-color: var(--accent-dim);
}
.composer-field input {
	flex: 1;
	min-width: 0;
	min-height: 28px;
	padding: 3px 8px;
	border: 0;
	background: transparent;
	color: var(--white);
	font-size: 12px;
	outline: none;
}
.right .composer-field input {
	min-height: 30px;
}
.composer-field input::placeholder {
	color: #707070;
}
.composer-send {
	flex: none;
	min-height: 28px;
	padding: 0 11px;
	border: 0;
	border-left: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	background: #2d2b18;
	color: var(--accent);
	font-size: 11.5px;
	white-space: nowrap;
}
.right .composer-send {
	min-height: 30px;
}
.composer-send:hover:not(:disabled) {
	background: #3d3a1e;
	color: var(--white);
}
.composer-send:disabled {
	background: #191919;
	color: var(--muted);
	opacity: .55;
}
</style>
