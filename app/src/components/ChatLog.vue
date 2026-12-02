<template>
	<div ref="chat-log" class="chat-log" :class="{ compact }" role="log" aria-label="Minecraft chat" aria-live="polite" tabindex="0" @scroll="trackScroll">
		<p v-if="!filters.chat && !filters.event" class="muted">Select a stream to show history.</p><p v-else-if="!visibleMessages.length" class="muted">No entries in the selected streams.</p>
		<div v-for="message in visibleMessages" :key="message.id" class="message" :class="[message.kind, message.stream]"><time>{{ time(message.time) }}</time><span v-if="message.stream === 'event'" class="source">Log</span><ChatMessage :message="message" /></div>
	</div>
</template>
<script setup>
import { computed, onBeforeUpdate, onMounted, onUnmounted, onUpdated, useTemplateRef } from 'vue';
import ChatMessage from './ChatMessage.vue';
const props = defineProps({ filters: { type: Object, required: true }, messages: { type: Array, required: true }, compact: Boolean });
const visibleMessages = computed(() => props.messages.filter(message => props.filters[message.stream]));
const log = useTemplateRef('chat-log');
let following = true;
let observer;
function trackScroll() { const element = log.value; following = element.scrollTop + element.clientHeight >= element.scrollHeight - 40; }
onMounted(() => {
	log.value.scrollTop = log.value.scrollHeight;
	observer = new ResizeObserver(() => { if (following) log.value.scrollTop = log.value.scrollHeight; });
	observer.observe(log.value);
});
onBeforeUpdate(trackScroll);
onUpdated(() => { if (following) log.value.scrollTop = log.value.scrollHeight; });
onUnmounted(() => observer?.disconnect());
function time(value) { return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
</script>
<style scoped>
.message.event { color: var(--muted); }
.message.event.error { color: var(--error); }
.message.event.warning { color: var(--accent); }
.source { border: 1px solid var(--line); padding-inline: var(--gap-xs); margin-right: var(--gap-sm); font-size: var(--status-size); }
.chat-log { height: var(--chat-height); overflow-y: auto; overflow-wrap: anywhere; display: flex; flex-direction: column; gap: var(--gap-sm); padding: var(--gap-sm) 0; }
.chat-log.compact { height: var(--compact-chat-height); font-size: var(--chat-preview-size); }
.message { white-space: pre-wrap; text-shadow: 1px 1px #000; }
.message time { color: var(--muted); font-size: 10px; margin-right: var(--gap-sm); }
.message.overlay { color: var(--accent); }
</style>
