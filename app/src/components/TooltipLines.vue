<template>
	<div v-if="item.tooltipRich" class="tooltip-lines"><p v-for="(runs, index) in item.tooltipRich" :key="index"><RichText :runs="runs" /></p></div>
	<div v-else class="tooltip-lines"><p v-for="(line, index) in item.tooltip" :key="index">{{ line }}</p></div>
</template>
<script setup>
import RichText from './RichText.vue';
defineProps({ item: { type: Object, required: true } });
</script>
<style scoped>
.tooltip-lines { white-space: pre-wrap; }
p { margin: 0; }
p:first-child { margin-bottom: var(--gap-xs); }
p:empty { min-height: var(--gap); }
</style>
