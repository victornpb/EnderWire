<template>
	<span class="range-value">
		<template v-if="range.min !== '' && range.max !== ''">{{ format.prefix }}{{ range.min }}&ndash;{{ format.prefix }}{{ range.max }}{{ format.suffix }}</template>
		<template v-else-if="range.min !== ''"><template v-if="format.plus">+</template><template v-else>&ge;</template>{{ format.prefix }}{{ range.min }}{{ format.suffix }}</template>
		<template v-else>&le;{{ format.prefix }}{{ range.max }}{{ format.suffix }}</template>
	</span>
</template>

<script setup>
defineProps({ range: { type: Object, required: true }, format: { type: Object, required: true } });
</script>

<style scoped>
.range-value { white-space: nowrap; }
</style>
