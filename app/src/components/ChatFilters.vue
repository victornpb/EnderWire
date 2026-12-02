<template>
	<button class="text-button square-button" :style="{ anchorName }" :popovertarget="menuId" aria-label="Filter chat" title="Filter chat"><UiIcon name="filter" /></button>
	<div :id="menuId" class="info-popover chat-filter-menu" :style="{ positionAnchor: anchorName }" popover role="group" aria-label="Chat sources" data-local-keys><label><input type="checkbox" :checked="filters.chat" @change="$emit('filter', 'chat', $event.target.checked)">Chat messages</label><label><input type="checkbox" :checked="filters.event" @change="$emit('filter', 'event', $event.target.checked)">Event logs</label></div>
</template>
<script setup>
import { useId } from 'vue';
import UiIcon from './UiIcon.vue';
defineProps({ filters: { type: Object, required: true } });
defineEmits(['filter']);
const menuId = useId();
const anchorName = `--chat-filter-${menuId}`;
</script>
<style scoped>
@supports (top: anchor(bottom)) { .chat-filter-menu { inset: auto; top: anchor(bottom); right: anchor(right); margin-top: var(--gap-xs); position-try-fallbacks: flip-block, flip-inline; } }
.chat-filter-menu label { display: flex; align-items: center; gap: var(--gap-sm); min-height: var(--touch); }
.chat-filter-menu input { width: auto; min-height: 0; }
</style>
