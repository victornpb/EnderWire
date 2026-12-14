<template>
	<div v-if="open && (items.length || usage)" class="chat-suggestions" role="listbox" aria-label="Chat suggestions">
		<div v-if="usage && !items.length" class="chat-suggestion-usage">{{ usage }}</div>
		<ul v-if="items.length" ref="list" class="chat-suggestion-list">
			<li v-for="(item, index) in items" :key="item.text + ':' + index" role="option" :aria-selected="index === selected">
				<button type="button" class="chat-suggestion-item" :class="{ selected: index === selected }" @pointerdown.prevent @mousedown.prevent @click="$emit('select', index)" @mouseenter="$emit('hover', index)">
					<span class="chat-suggestion-text">{{ item.text }}</span>
					<span v-if="item.tooltip" class="chat-suggestion-tip">{{ item.tooltip }}</span>
					<kbd v-if="index === selected && !mobile" class="chat-suggestion-kbd">Tab</kbd>
				</button>
			</li>
		</ul>
		<div v-if="usage && items.length" class="chat-suggestion-usage has-items">{{ usage }}</div>
	</div>
</template>
<script setup>
import { nextTick, useTemplateRef, watch } from 'vue';
const props = defineProps({
	open: Boolean,
	items: { type: Array, required: true },
	selected: { type: Number, default: 0 },
	usage: { type: String, default: '' },
	mobile: Boolean
});
defineEmits(['select', 'hover']);
const list = useTemplateRef('list');
watch(() => [props.open, props.selected, props.items.length], () => {
	if (!props.open || !props.items.length) return;
	void nextTick(() => {
		const el = list.value?.children?.[props.selected];
		el?.scrollIntoView?.({ block: 'nearest' });
	});
});
</script>
<style scoped>
.chat-suggestions {
	position: absolute;
	left: 0;
	right: 0;
	bottom: calc(100% + 4px);
	z-index: 20;
	display: flex;
	flex-direction: column;
	background: #111;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: var(--radius-sm);
	box-shadow: 0 6px 18px rgba(0, 0, 0, .55);
	overflow: hidden;
}
.chat-suggestion-list {
	list-style: none;
	margin: 0;
	padding: 3px;
	max-height: 184px;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: 1px;
}
.chat-suggestion-item {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 10px;
	width: 100%;
	padding: 4px 8px;
	border: 0;
	border-left: 2px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--text);
	font-family: 'Game UI', monospace;
	font-size: 12px;
	line-height: 1.3;
	text-align: left;
	cursor: pointer;
}
.chat-suggestion-item:hover,
.chat-suggestion-item.selected {
	background: color-mix(in srgb, var(--accent) 14%, #1a1a1a);
	border-left-color: var(--accent);
	color: var(--accent);
}
.chat-suggestion-text {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.chat-suggestion-tip {
	font-size: 11px;
	color: var(--muted);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	flex-shrink: 1;
}
.chat-suggestion-kbd {
	flex: none;
	margin-left: auto;
	padding: 0 4px;
	border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
	border-radius: 2px;
	background: rgba(0, 0, 0, .35);
	font-family: 'Game UI', monospace;
	font-size: 10px;
	line-height: 1.4;
	color: var(--accent);
	opacity: .85;
}
.chat-suggestion-usage {
	padding: 4px 10px;
	font-family: 'Game UI', monospace;
	font-size: 11px;
	color: var(--muted);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.chat-suggestion-usage.has-items {
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	background: color-mix(in srgb, var(--input) 50%, transparent);
}
</style>
