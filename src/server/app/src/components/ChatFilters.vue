<template>
	<button class="chat-filter-trigger" :class="{ active: hasActiveFilter }" type="button" :style="{ anchorName }" :popovertarget="menuId" aria-label="Filter chat" title="Filter chat"><UiIcon name="filter" /></button>
	<div :id="menuId" class="chat-filter-menu" :class="{ 'prefer-top': preferTop }" :style="{ positionAnchor: anchorName }" popover role="group" aria-label="Chat sources" data-local-keys>
		<div class="chat-filter-body">
			<div class="chat-filter-heading" aria-hidden="true">Chat sources</div>
			<label class="chat-switch-row">
				<span>Chat messages</span>
				<input class="chat-toggle" type="checkbox" :checked="filters.chat" @change="$emit('filter', 'chat', $event.target.checked)">
			</label>
			<label class="chat-switch-row">
				<span>Event logs</span>
				<input class="chat-toggle" type="checkbox" :checked="filters.event" @change="$emit('filter', 'event', $event.target.checked)">
			</label>
			<div class="chat-filter-heading chat-filter-heading-sub" aria-hidden="true">Message text</div>
			<div class="chat-mode-group" role="group" aria-label="Text filter mode">
				<button type="button" class="chat-mode-btn" :class="{ active: textMode === 'contains' }" :aria-pressed="textMode === 'contains'" @click="$emit('filter', 'mode', 'contains')">Contains</button>
				<button type="button" class="chat-mode-btn" :class="{ active: textMode === 'not-contains' }" :aria-pressed="textMode === 'not-contains'" @click="$emit('filter', 'mode', 'not-contains')">Not containing</button>
			</div>
			<div class="chat-text-wrap">
				<input class="chat-text-input" type="text" :value="filters.text || ''" aria-label="Filter messages by text" placeholder="Filter text..." autocomplete="off" spellcheck="false" @input="$emit('filter', 'text', $event.target.value)">
				<button v-if="filters.text" type="button" class="chat-text-clear" aria-label="Clear text filter" title="Clear text filter" @click="$emit('filter', 'text', '')"><UiIcon name="close" /></button>
			</div>
		</div>
	</div>
</template>
<script setup>
import { computed, useId } from 'vue';
import UiIcon from './UiIcon.vue';
const props = defineProps({ filters: { type: Object, required: true }, preferTop: Boolean });
defineEmits(['filter']);
const menuId = useId();
const anchorName = `--chat-filter-${menuId}`;
const textMode = computed(() => props.filters.mode === 'not-contains' ? 'not-contains' : 'contains');
const hasActiveFilter = computed(() => !props.filters.chat || !props.filters.event || Boolean(String(props.filters.text || '').trim()));
</script>
<style scoped>
.chat-filter-trigger {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	min-height: 26px;
	padding: 0;
	border: 1px solid transparent;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	flex: none;
}
.chat-filter-trigger :deep(svg) { width: 14px; height: 14px; }
.chat-filter-trigger:hover {
	background: var(--market-hover);
	color: var(--white);
}
.chat-filter-trigger.active {
	color: var(--accent);
	background: color-mix(in srgb, var(--accent) 12%, transparent);
	border-color: color-mix(in srgb, var(--accent-dim) 55%, transparent);
}
.chat-filter-trigger.active::after {
	content: '';
	position: absolute;
	top: 3px;
	right: 3px;
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: var(--accent);
	pointer-events: none;
}

.chat-filter-menu {
	display: block;
	padding: 0;
	margin: 0;
	width: min(244px, calc(100vw - 16px));
	height: auto;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	font-size: 12px;
	overflow: hidden;
}
.chat-filter-menu:not(:popover-open) { display: none; }
@supports (top: anchor(bottom)) {
	.chat-filter-menu {
		inset: auto;
		top: anchor(bottom);
		right: anchor(right);
		margin-top: 6px;
		position-try-fallbacks: flip-block, flip-inline;
	}
	.chat-filter-menu.prefer-top {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 6px;
	}
}
.chat-filter-body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
}
.chat-filter-heading {
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .06em;
	text-transform: uppercase;
	padding-bottom: 6px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.chat-switch-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	min-height: 24px;
	color: var(--text);
	font-size: 12px;
	cursor: pointer;
	user-select: none;
}
.chat-switch-row:hover { color: var(--white); }
.chat-toggle {
	appearance: none;
	-webkit-appearance: none;
	position: relative;
	flex: none;
	width: 30px;
	height: 17px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 999px;
	background: #242424;
	cursor: pointer;
	vertical-align: middle;
}
.chat-toggle::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 11px;
	height: 11px;
	border-radius: 50%;
	background: var(--muted);
}
.chat-toggle:checked {
	background: color-mix(in srgb, var(--accent) 22%, #1d1d12);
	border-color: var(--accent-dim);
}
.chat-toggle:checked::after {
	left: 15px;
	background: var(--accent);
}
.chat-filter-heading-sub {
	margin-top: 2px;
}
.chat-mode-group {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 4px;
}
.chat-mode-btn {
	min-height: 24px;
	padding: 2px 6px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #1c1c1c;
	color: var(--muted);
	font-size: 11px;
	line-height: 1.2;
	white-space: nowrap;
	cursor: pointer;
}
.chat-mode-btn:hover {
	color: var(--white);
	border-color: color-mix(in srgb, var(--muted) 45%, var(--line));
}
.chat-mode-btn.active {
	background: color-mix(in srgb, var(--accent) 15%, #1d1d12);
	border-color: color-mix(in srgb, var(--accent-dim) 70%, transparent);
	color: var(--accent);
}
.chat-text-wrap {
	position: relative;
	display: flex;
	align-items: center;
}
.chat-text-input {
	width: 100%;
	min-width: 0;
	min-height: 28px;
	padding: 4px 26px 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #101010;
	color: var(--text);
	font-size: 12px;
	line-height: 1.3;
}
.chat-text-input::placeholder {
	color: color-mix(in srgb, var(--muted) 75%, transparent);
}
.chat-text-input:focus {
	outline: none;
	border-color: var(--accent-dim);
}
.chat-text-clear {
	position: absolute;
	right: 3px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 20px;
	height: 20px;
	min-height: 20px;
	padding: 0;
	border: 0;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	cursor: pointer;
}
.chat-text-clear :deep(svg) { width: 12px; height: 12px; }
.chat-text-clear:hover {
	color: var(--white);
	background: var(--market-hover);
}
</style>
