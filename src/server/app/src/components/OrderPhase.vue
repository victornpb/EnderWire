<template>
	<strong v-if="phase === 'orders-opening'">Opening Your Orders</strong><strong v-else-if="phase === 'orders-editing'">Opening Edit Order</strong><strong v-else-if="phase === 'orders-opening-collection'">Opening Collect Items</strong><strong v-else-if="phase === 'orders-taking'">Picking up delivered items</strong><strong v-else-if="phase === 'orders-storing'">Placing items in an empty inventory slot</strong><strong v-else-if="phase === 'orders-collected'">Collecting delivered items</strong>
</template>
<script setup>
defineProps({ phase: { type: String, required: true } });
</script>
