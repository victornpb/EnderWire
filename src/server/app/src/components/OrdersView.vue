<template>
	<section class="orders-view" aria-label="Orders">
		<div class="panel-heading"><h1>Orders</h1></div>
		<div class="dark-panel orders-controls"><div class="orders-buttons"><button class="game-button" :disabled="!enabled" @click="$emit('command', 'order')">Open orders</button><button class="game-button" :disabled="!enabled || !yourOrders" @click="$emit('click', yourOrders)">Your Orders</button><button class="game-button" :disabled="!enabled || !newOrder" @click="$emit('click', newOrder)">New order</button><button class="game-button" :disabled="!enabled || !canCollect" @click="$emit('collect', selected)">Collect delivered items</button><button class="game-button stop-button" :disabled="!run.running" @click="$emit('stop')">Stop collection</button><button class="game-button" :disabled="!available || !resumable" @click="$emit('resume')">Resume collection</button></div><div class="order-status" role="status"><strong v-if="run.phase === 'idle'">Open Your Orders and select an order with delivered items.</strong><OrderPhase v-else-if="run.phase.startsWith('orders-')" :phase="run.phase" /><strong v-else-if="run.phase === 'complete' && run.collectionReason === 'full'">Collection finished: inventory is full.</strong><strong v-else-if="run.phase === 'complete'">Collection finished: no more delivered items available.</strong><strong v-else-if="run.phase === 'stopped'">Order collection stopped.</strong><strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong><strong v-else>Preparing collection</strong><JobCountdown :run="run" label="Order collection countdown" /><span>{{ run.collected }} items collected</span></div></div>
		<div v-if="selected" class="dark-panel selected-order"><h2>{{ selected.name }}</h2><TooltipLines :item="selected" /></div>
		<section v-if="isOrders && state.screen.interactive" class="order-menu">
			<div class="view-actions">
				<h2>{{ state.screen.title }}</h2>
				<button class="game-button" :disabled="!enabled" @click="$emit('close')"><UiIcon name="close" />Close orders</button>
			</div>
			<div class="game-panel container-panel">
				<SlotGrid v-if="items.length" :items="items" :icons="icons" label="Order menu" :selected="selected?.slot" layout @select="$emit('select', $event)" />
			</div>
			<button v-if="selected" class="game-button open-selected" :disabled="!enabled" @click="$emit('click', selected)">Click selected item</button>
		</section>
		<p class="muted">Collecting matches the item type, skips orders with zero delivered items, and uses empty inventory slots. Your saved container, navigation, close, command and item-move delays apply. Use New order to open the server's order creation menu.</p>
	</section>
</template>
<script setup>
import { computed } from 'vue';
import { deliveredOrder, orderMenus } from '../../../shared/orders.js';
import SlotGrid from './SlotGrid.vue';
import TooltipLines from './TooltipLines.vue';
import JobCountdown from './JobCountdown.vue';
import OrderPhase from './OrderPhase.vue';
import UiIcon from './UiIcon.vue';
const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, selected: { type: Object, default: null }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean });
defineEmits(['command', 'click', 'collect', 'stop', 'resume', 'select', 'close']);
const isOrders = computed(() => props.state.screen?.title.startsWith('Orders'));
const items = computed(() => isOrders.value ? props.state.screen.slots.filter(item => !item.playerInventory) : []);
const yourOrders = computed(() => items.value.find(item => item.name === 'Your Orders' && item.itemId === 'minecraft:chest'));
const newOrder = computed(() => items.value.find(item => item.name === 'New Order'));
const canCollect = computed(() => props.state.screen?.title === orderMenus.own && props.selected && deliveredOrder(props.selected, props.selected.itemId));
const resumable = computed(() => props.run.id && ['stopped', 'error'].includes(props.run.phase));
</script>
<style scoped>
.orders-view, .orders-controls, .order-status { display: flex; flex-direction: column; gap: var(--gap); }
.orders-buttons { display: flex; flex-wrap: wrap; gap: var(--gap-sm); }
.order-menu { display: flex; flex-direction: column; gap: var(--panel-gap); width: 100%; max-width: var(--board-width); align-self: center; }
.open-selected { align-self: start; }
.selected-order h2 { margin-bottom: var(--gap-sm); }
</style>
