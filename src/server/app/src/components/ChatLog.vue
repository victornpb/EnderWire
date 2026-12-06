<template>
	<div class="chat-log-shell" :class="{ compact }">
		<div ref="chat-log" class="chat-log" :class="{ compact }" role="log" aria-label="Minecraft chat" aria-live="polite" tabindex="0" @scroll="trackScroll">
			<div v-if="loadingMore" class="chat-history-status" role="status">Loading older messages...</div>
			<button v-else-if="hasMore && (filters.chat || filters.event)" class="chat-load-older" type="button" @click="requestLoadMore">Load older messages</button>
			<p v-if="!filters.chat && !filters.event" class="chat-empty muted">Select a stream to show history.</p>
			<p v-else-if="!visibleMessages.length" class="chat-empty muted">{{ hasTextFilter ? 'No matching entries.' : 'No entries in the selected streams.' }}</p>
			<div v-for="message in visibleMessages" :key="message.id" class="message" :class="[message.kind, message.stream]">
				<time>{{ time(message.time) }}</time>
				<span class="message-body"><span v-if="message.stream === 'event'" class="source">Log</span><ChatMessage :message="message" /></span>
			</div>
		</div>
		<button v-if="showJump" class="jump-latest" type="button" @click="jumpToLatest">
			<UiIcon name="expand" />
			<span>Latest</span>
		</button>
	</div>
</template>
<script setup>
import { computed, onBeforeUpdate, onMounted, onUnmounted, onUpdated, ref, useTemplateRef } from 'vue';
import ChatMessage from './ChatMessage.vue';
import UiIcon from './UiIcon.vue';
const props = defineProps({ filters: { type: Object, required: true }, messages: { type: Array, required: true }, compact: Boolean, hasMore: Boolean, loadingMore: Boolean });
const emit = defineEmits(['load-more']);
const hasTextFilter = computed(() => Boolean(String(props.filters.text || '').trim()));
const visibleMessages = computed(() => {
	const query = String(props.filters.text || '').trim().toLowerCase();
	const exclude = props.filters.mode === 'not-contains';
	return props.messages.filter(message => {
		if (!props.filters[message.stream]) return false;
		if (!query) return true;
		const matched = String(message.text || '').toLowerCase().includes(query);
		return exclude ? !matched : matched;
	});
});
const log = useTemplateRef('chat-log');
const showJump = ref(false);
let following = true;
let observer;
let lastWidth = 0;
let lastHeight = 0;
let prevScrollHeight = 0;
let prevScrollTop = 0;
let lastRenderedFirstId;
function syncJump() {
	const element = log.value;
	if (!element) return;
	const distance = element.scrollHeight - (element.scrollTop + element.clientHeight);
	showJump.value = !following && distance > 80;
}
function requestLoadMore() {
	if (!props.hasMore || props.loadingMore) return;
	following = false;
	emit('load-more');
}
function maybeLoadMore() {
	const element = log.value;
	if (!element || !props.hasMore || props.loadingMore) return;
	if (!props.filters.chat && !props.filters.event) return;
	if (element.scrollHeight > element.clientHeight + 20 && element.scrollTop <= 80) {
		emit('load-more');
	}
}
function trackScroll(checkLoad = true) {
	const element = log.value;
	if (!element) return;
	if (element.clientWidth !== lastWidth || element.clientHeight !== lastHeight) {
		lastWidth = element.clientWidth;
		lastHeight = element.clientHeight;
		if (following) {
			element.scrollTop = element.scrollHeight;
			showJump.value = false;
			return;
		}
	}
	following = element.scrollTop + element.clientHeight >= element.scrollHeight - 40;
	syncJump();
	if (checkLoad && !following) maybeLoadMore();
}
function jumpToLatest() {
	const element = log.value;
	if (!element) return;
	following = true;
	showJump.value = false;
	element.scrollTop = element.scrollHeight;
}
onMounted(() => {
	lastWidth = log.value.clientWidth;
	lastHeight = log.value.clientHeight;
	lastRenderedFirstId = visibleMessages.value[0]?.id;
	log.value.scrollTop = log.value.scrollHeight;
	observer = new ResizeObserver(() => {
		const element = log.value;
		if (!element) return;
		lastWidth = element.clientWidth;
		lastHeight = element.clientHeight;
		if (following) {
			element.scrollTop = element.scrollHeight;
			showJump.value = false;
		} else {
			syncJump();
		}
	});
	observer.observe(log.value);
});
onBeforeUpdate(() => {
	const element = log.value;
	if (element) {
		prevScrollHeight = element.scrollHeight;
		prevScrollTop = element.scrollTop;
	}
	trackScroll(false);
});
onUpdated(() => {
	const element = log.value;
	if (!element) return;
	const nextFirstId = visibleMessages.value[0]?.id;
	if (following) {
		element.scrollTop = element.scrollHeight;
		showJump.value = false;
	} else if (lastRenderedFirstId !== undefined && nextFirstId !== undefined && nextFirstId < lastRenderedFirstId) {
		const delta = element.scrollHeight - prevScrollHeight;
		if (delta > 0) element.scrollTop = prevScrollTop + delta;
		syncJump();
	} else {
		syncJump();
	}
	lastRenderedFirstId = nextFirstId;
});
onUnmounted(() => observer?.disconnect());
function time(value) {
	const d = new Date(value);
	const now = new Date();
	const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
	const clock = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	return sameDay ? clock : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${clock}`;
}
</script>
<style scoped>
.chat-log-shell {
	position: relative;
	flex: 1;
	min-height: 0;
	min-width: 0;
	display: flex;
	flex-direction: column;
	container-type: inline-size;
}
.chat-log {
	flex: 1;
	min-height: 0;
	height: var(--chat-height);
	overflow-y: auto;
	overflow-anchor: none;
	overscroll-behavior: contain;
	overflow-wrap: anywhere;
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 8px 10px;
	font-size: var(--chat-log-size);
	line-height: 1.45;
	scrollbar-width: thin;
	scrollbar-color: #3a3a3a transparent;
}
.chat-log.compact {
	height: var(--compact-chat-height);
	gap: 2px;
	padding: 5px 8px;
	font-size: var(--chat-preview-size);
	line-height: 1.38;
}
.chat-empty {
	margin: auto;
	padding: 16px 12px;
	text-align: center;
	font-size: 12px;
}
.chat-load-older,
.chat-history-status {
	align-self: center;
	margin: 2px 0 6px;
	padding: 2px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 999px;
	background: #1a1a1a;
	color: var(--muted);
	font-size: 10.5px;
	line-height: 1.4;
	flex: none;
}
.chat-load-older:hover {
	background: #242424;
	border-color: var(--muted);
	color: var(--white);
}
.message {
	padding: 2px 6px;
	border-radius: 3px;
	white-space: pre-wrap;
	text-shadow: 1px 1px #000;
}
.message:hover {
	background: rgb(255 255 255 / 3.5%);
}
.compact .message {
	padding: 1px 4px;
}
.message.event {
	color: var(--muted);
	border-left: 2px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 0 3px 3px 0;
	padding-left: 7px;
}
.message.event.error {
	color: var(--error);
	border-left-color: color-mix(in srgb, var(--error) 65%, transparent);
}
.message.event.warning {
	color: var(--accent);
	border-left-color: color-mix(in srgb, var(--accent-dim) 80%, transparent);
}
.message time {
	color: #7c7c7c;
	font-size: 10px;
	font-variant-numeric: tabular-nums;
	margin-right: 7px;
	white-space: nowrap;
	user-select: none;
}
.compact .message time {
	font-size: 9.5px;
	margin-right: 6px;
}
.source {
	display: inline-block;
	vertical-align: 1px;
	padding: 0 5px;
	margin-right: 6px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #202020;
	color: var(--muted);
	font-size: 9.5px;
	line-height: 1.35;
	letter-spacing: .04em;
	text-transform: uppercase;
	text-shadow: none;
}
.message.event.error .source {
	border-color: color-mix(in srgb, var(--error) 50%, transparent);
	color: var(--error);
	background: #261414;
}
.message.event.warning .source {
	border-color: color-mix(in srgb, var(--accent-dim) 70%, transparent);
	color: var(--accent);
	background: #242112;
}
.jump-latest {
	position: absolute;
	left: 50%;
	bottom: 8px;
	transform: translateX(-50%);
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-height: 24px;
	padding: 2px 10px;
	border: 1px solid var(--accent-dim);
	border-radius: 999px;
	background: #1a1a14;
	color: var(--accent);
	font-size: 11px;
	box-shadow: 0 4px 12px rgb(0 0 0 / 55%);
}
.jump-latest :deep(svg) { width: 12px; height: 12px; }
.jump-latest:hover {
	background: #272517;
	border-color: var(--accent);
	color: var(--white);
}
.compact .jump-latest {
	left: auto;
	right: 8px;
	bottom: 5px;
	transform: none;
	min-height: 22px;
	padding: 1px 8px;
	font-size: 10.5px;
}

@container (min-width: 560px) {
	.chat-log:not(.compact) {
		padding: 10px 14px;
		gap: 2px;
	}
	.chat-log:not(.compact) .message {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: baseline;
		column-gap: 10px;
		padding: 3px 8px;
	}
	.chat-log:not(.compact) .message.event {
		padding-left: 8px;
	}
	.chat-log:not(.compact) .message time {
		margin-right: 0;
	}
}
</style>
