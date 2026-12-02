<template>
	<span v-for="(run, index) in runs" :key="index" :style="{ color: run.color }" :class="{ bold: run.bold, italic: run.italic, underlined: run.underlined, strikethrough: run.strikethrough }">{{ run.text }}</span>
</template>
<script setup>
defineProps({ runs: { type: Array, required: true } });
</script>
<style scoped>
.bold { font-weight: bold; }
.italic { font-style: italic; }
.underlined { text-decoration: underline; }
.strikethrough { text-decoration: line-through; }
.underlined.strikethrough { text-decoration: underline line-through; }
</style>
