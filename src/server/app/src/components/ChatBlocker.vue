<template>
	<div v-if="blocker" class="chat-blocker" :class="'tone-' + blocker.tone" role="status">
		<span class="chat-blocker-msg">{{ blocker.message }}</span>
		<button type="button" class="chat-blocker-btn" :disabled="busy" @pointerdown.prevent @mousedown.prevent @click="$emit('resolve')">
			<span>{{ blocker.action }}</span>
			<kbd v-if="!mobile" class="chat-blocker-kbd">Enter</kbd>
		</button>
	</div>
</template>
<script setup>
defineProps({
	blocker: { type: Object, default: null },
	busy: Boolean,
	mobile: Boolean
});
defineEmits(['resolve']);
</script>
<style scoped>
.chat-blocker {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: var(--radius-sm);
	background: #141414;
	font-size: 11px;
	color: var(--muted);
}
.chat-blocker.tone-accent { border-color: #7d6027; background: color-mix(in srgb, #3b2e14 55%, #141414); color: #ffebc0; }
.chat-blocker.tone-positive { border-color: #3d6d42; background: color-mix(in srgb, #203b23 55%, #141414); color: #d8f8db; }
.chat-blocker.tone-danger { border-color: #853838; background: color-mix(in srgb, #431c1c 55%, #141414); color: #ffd2d2; }
.chat-blocker-msg {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.chat-blocker-btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
	min-height: 22px;
	padding: 2px 8px;
	border: 1px solid color-mix(in srgb, currentColor 38%, transparent);
	border-radius: 2px;
	background: color-mix(in srgb, currentColor 14%, transparent);
	color: inherit;
	font-size: 11px;
	line-height: 1.2;
	cursor: pointer;
}
.chat-blocker-btn:hover:not(:disabled) {
	background: color-mix(in srgb, currentColor 24%, transparent);
	border-color: currentColor;
	color: var(--white);
}
.chat-blocker-btn:disabled { opacity: .5; cursor: not-allowed; }
.chat-blocker-kbd {
	padding: 0 4px;
	border: 1px solid color-mix(in srgb, currentColor 32%, transparent);
	border-radius: 2px;
	background: rgba(0, 0, 0, .3);
	font-family: 'Game UI', monospace;
	font-size: 10px;
	opacity: .85;
}
</style>
