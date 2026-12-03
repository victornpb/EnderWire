<template>
	<fieldset class="timing-fields" :disabled="disabled">
		<legend>Sell delays (milliseconds)</legend>
		<div class="timing-row timing-heading"><span>Delay</span><span>Base</span><span>Random extra</span></div>
		<div v-for="row in timingRows" :key="row.key" class="timing-row">
			<span>{{ row.label }}</span>
			<input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' base delay'" :value="timing[row.key + 'Ms']" @input="update(row.key + 'Ms', $event.target.valueAsNumber)">
			<input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' random extra'" :value="timing[row.key + 'JitterMs']" @input="update(row.key + 'JitterMs', $event.target.valueAsNumber)">
		</div>
		<label class="timing-timeout">Confirmation timeout<input type="number" min="100" max="120000" step="100" :value="timing.responseTimeoutMs" @input="update('responseTimeoutMs', $event.target.valueAsNumber)"></label>
		<p class="muted">Confirmation timeout is the maximum wait for chat or inventory to confirm an action. If it expires, auto sell stops without retrying.</p>
		<p class="muted">Each wait uses the base plus a random amount from zero to the configured extra. Zero extra disables randomness. Stop to edit; Resume applies the new timing.</p>
		<p v-if="!timingValid" class="error">Use whole milliseconds within the displayed limits.</p>
	</fieldset>
</template>
<script setup>
import { computed } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';

const props = defineProps({ timing: { type: Object, required: true }, disabled: Boolean });
const emit = defineEmits(['update:timing']);
const timingRows = [{ key: 'menu', label: 'Open / close inventory' }, { key: 'action', label: 'Item moves / hotbar selection' }, { key: 'listing', label: 'Between listings' }, { key: 'purchase', label: 'After a purchase' }];
const timingValid = computed(() => { try { validateSellTiming(props.timing); return true; } catch { return false; } });
function update(field, value) { emit('update:timing', { ...props.timing, [field]: value }); }
</script>
<style scoped>
.timing-fields { display: flex; flex-direction: column; align-items: stretch; gap: var(--gap-sm); }
.timing-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.timing-row input { width: 100%; min-width: 0; }
.timing-timeout { display: flex; align-items: center; justify-content: space-between; gap: var(--gap); }
.timing-timeout input { max-width: var(--tax-input-width); }
</style>
