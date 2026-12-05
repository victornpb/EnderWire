<template>
	<fieldset class="timing-fields" :disabled="disabled">
		<legend>Sell delays</legend>
		<div class="timing-row timing-heading"><span>Delay</span><span>Base</span><span>Random extra</span></div>
		<div v-for="row in timingRows" :key="row.key" class="timing-row">
			<span>{{ row.label }}</span>
			<input type="text" v-model="draft[row.key + 'Ms']" :aria-label="row.label + ' base delay'">
			<input type="text" v-model="draft[row.key + 'JitterMs']" :aria-label="row.label + ' random extra'">
		</div>
		<label class="timing-timeout">Confirmation timeout<input type="text" v-model="draft.responseTimeoutMs"></label>
		<p class="muted">Enter milliseconds or a duration like 5s, 3m, or 1h30m. Each field accepts up to 24h.</p>
		<p class="muted">Confirmation timeout is the maximum wait for chat or inventory to confirm an action. If it expires, auto sell stops without retrying.</p>
		<p class="muted">Each wait uses the base plus a random amount from zero to the configured extra. Zero extra disables randomness. Save applies timing changes to Sell, Orders and Market.</p>
		<p v-if="!timingValid" class="error">Enter a valid duration. Confirmation timeout must be at least 100ms.</p>
		<div class="timing-actions">
			<button type="button" class="game-button" :disabled="!timingValid" @click="save">Save delays</button>
			<button type="button" class="game-button" @click="cancel">Cancel</button>
			<button type="button" class="text-button" @click="reset">Reset defaults</button>
		</div>
	</fieldset>
</template>
<script setup>
import { computed, reactive, watch } from 'vue';
import { defaultSellTiming, parseSellDuration, restoreSellTiming, validateSellTiming } from '../../../shared/sell-timing.js';

const props = defineProps({ timing: { type: Object, required: true }, disabled: Boolean });
const emit = defineEmits(['update:timing']);
const draft = reactive(formatTiming(restoreSellTiming(props.timing)));
const timingRows = [{ key: 'container', label: 'Container inspection' }, { key: 'navigation', label: 'Navigation clicks' }, { key: 'close', label: 'Close inventory' }, { key: 'command', label: 'Type command' }, { key: 'action', label: 'Item moves' }, { key: 'hotbar', label: 'Hotbar selection' }, { key: 'listing', label: 'Between listings' }, { key: 'purchase', label: 'After a purchase' }];
const parsedTiming = computed(() => Object.fromEntries(Object.entries(draft).map(([field, value]) => [field, parseSellDuration(value)])));
const timingValid = computed(() => { try { validateSellTiming(parsedTiming.value); return true; } catch { return false; } });
watch(() => props.timing, cancel, { deep: true });
function formatTiming(timing) {
	return Object.fromEntries(Object.entries(timing).map(([field, value]) => {
		let remaining = value;
		let text = '';
		for (const [unit, size] of [['h', 3600000], ['m', 60000], ['s', 1000], ['ms', 1]]) {
			const amount = Math.floor(remaining / size);
			if (amount) text += amount + unit;
			remaining %= size;
		}
		return [field, text || '0ms'];
	}));
}
function save() {
	if (!timingValid.value) return;
	const timing = parsedTiming.value;
	Object.assign(draft, formatTiming(timing));
	emit('update:timing', timing);
}
function cancel() { Object.assign(draft, formatTiming(restoreSellTiming(props.timing))); }
function reset() { Object.assign(draft, formatTiming(defaultSellTiming)); }
</script>
<style scoped>
.timing-fields { display: flex; flex-direction: column; align-items: stretch; gap: var(--gap-sm); }
.timing-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.timing-row input { width: 100%; min-width: 0; }
.timing-timeout { display: flex; align-items: center; justify-content: space-between; gap: var(--gap); }
.timing-timeout input { max-width: var(--tax-input-width); }
.timing-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
</style>
