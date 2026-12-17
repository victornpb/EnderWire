<template>
	<fieldset class="timing-card" :disabled="disabled">
		<legend class="sr-only">Sell delays</legend>
		<header class="timing-card-header">
			<div class="timing-card-title">
				<UiIcon name="hourglass" class="timing-card-icon" />
				<h2>Sell delays</h2>
				<span class="timing-card-scope">Sell, Orders &amp; Market</span>
			</div>
			<span v-if="isDirty" class="timing-dirty-pill">Unsaved</span>
		</header>
		<div class="timing-table">
			<div class="timing-row timing-heading" aria-hidden="true">
				<span>Delay</span>
				<span>Base</span>
				<span>Random extra</span>
			</div>
			<div v-for="row in timingRows" :key="row.key" class="timing-row">
				<span class="timing-label">{{ row.label }}</span>
				<div class="timing-cell">
					<span class="mobile-col-label" aria-hidden="true">Base</span>
					<input type="text" class="timing-input" :class="{ invalid: !fieldValid(row.key + 'Ms'), modified: isFieldDirty(row.key + 'Ms') }" v-model="draft[row.key + 'Ms']" :aria-label="row.label + ' base delay'" autocomplete="off">
				</div>
				<div class="timing-cell">
					<span class="mobile-col-label" aria-hidden="true">Random extra</span>
					<input type="text" class="timing-input" :class="{ invalid: !fieldValid(row.key + 'JitterMs'), modified: isFieldDirty(row.key + 'JitterMs') }" v-model="draft[row.key + 'JitterMs']" :aria-label="row.label + ' random extra'" autocomplete="off">
				</div>
			</div>
		</div>
		<div class="timing-timeout-row">
			<div class="timing-timeout-info">
				<label :for="timeoutId">Confirmation timeout</label>
				<p class="timing-note">Maximum wait for chat or inventory to confirm an action before stopping without retrying.</p>
			</div>
			<input :id="timeoutId" type="text" class="timing-input timing-timeout-input" :class="{ invalid: !timeoutValid, modified: isFieldDirty('responseTimeoutMs') }" v-model="draft.responseTimeoutMs" autocomplete="off">
		</div>
		<div class="timing-help">
			<p>Enter milliseconds or durations like <code>5s</code>, <code>3m</code>, or <code>1h30m</code> (up to 24h). Each wait adds a random amount from 0 to the configured extra (<code>0ms</code> disables randomness).</p>
		</div>
		<p v-if="!timingValid" class="timing-error" role="alert">Enter a valid duration. Confirmation timeout must be at least 100ms.</p>
		<footer class="timing-actions">
			<button type="button" class="cp-btn cp-btn-ghost" @click="reset">Reset defaults</button>
			<div class="timing-actions-right">
				<button type="button" class="cp-btn" @click="cancel">Cancel</button>
				<button type="button" class="cp-btn cp-btn-accent" :disabled="!timingValid" @click="save">Save delays</button>
			</div>
		</footer>
	</fieldset>
</template>
<script setup>
import { computed, reactive, useId, watch } from 'vue';
import { defaultSellTiming, parseSellDuration, restoreSellTiming, validateSellTiming } from '../../../shared/sell-timing.js';
import UiIcon from './UiIcon.vue';

const props = defineProps({ timing: { type: Object, required: true }, disabled: Boolean });
const emit = defineEmits(['update:timing']);
const timeoutId = useId();
const savedFormatted = computed(() => formatTiming(restoreSellTiming(props.timing)));
const draft = reactive({ ...savedFormatted.value });
const timingRows = [
	{ key: 'container', label: 'Container inspection' },
	{ key: 'chestInspect', label: 'Chest / shulker inspect' },
	{ key: 'navigation', label: 'Navigation clicks' },
	{ key: 'close', label: 'Close inventory' },
	{ key: 'command', label: 'Type command' },
	{ key: 'action', label: 'Item moves' },
	{ key: 'hotbar', label: 'Hotbar selection' },
	{ key: 'listing', label: 'Between listings' },
	{ key: 'purchase', label: 'After a purchase' }
];
const parsedTiming = computed(() => Object.fromEntries(Object.entries(draft).map(([field, value]) => [field, parseSellDuration(value)])));
const timingValid = computed(() => { try { validateSellTiming(parsedTiming.value); return true; } catch { return false; } });
const timeoutValid = computed(() => {
	const value = parsedTiming.value.responseTimeoutMs;
	return Number.isInteger(value) && value >= 100 && value <= 86400000;
});
const isDirty = computed(() => Object.keys(savedFormatted.value).some(key => isFieldDirty(key)));
function fieldValid(field) {
	const value = parsedTiming.value[field];
	return Number.isInteger(value) && value >= 0 && value <= 86400000;
}
function isFieldDirty(field) {
	return draft[field] !== savedFormatted.value[field];
}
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
.timing-card {
	display: flex;
	flex-direction: column;
	min-width: 0;
	margin: 0;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 6px;
	background: #141414;
	overflow: hidden;
	container-type: inline-size;
}
.timing-card:disabled { opacity: .65; }

.timing-card-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 10px 14px;
	background: #181818;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.timing-card-title {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 2px 8px;
	min-width: 0;
}
.timing-card-icon {
	width: 14px;
	height: 14px;
	color: var(--muted);
	flex: none;
}
.timing-card-title h2 {
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
	letter-spacing: .01em;
}
.timing-card-scope {
	color: var(--muted);
	font-size: 11px;
}
.timing-dirty-pill {
	flex: none;
	padding: 1px 7px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 75%, transparent);
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 12%, #1a1912);
	color: var(--accent);
	font-size: 10px;
	letter-spacing: .03em;
	text-transform: uppercase;
}

.timing-table {
	display: flex;
	flex-direction: column;
}
.timing-row {
	display: grid;
	grid-template-columns: minmax(0, 1.8fr) 128px 128px;
	align-items: center;
	gap: 10px;
	padding: 6px 14px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 35%, transparent);
}
.timing-row:last-child { border-bottom: 0; }
.timing-row:not(.timing-heading):hover { background: rgb(255 255 255 / 2.2%); }
.timing-heading {
	padding: 7px 14px;
	background: #111111;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.timing-label {
	color: var(--text);
	font-size: 12.5px;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
}
.timing-cell {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}
.mobile-col-label { display: none; }

.timing-input {
	width: 100%;
	min-width: 0;
	min-height: 30px;
	padding: 4px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
	transition: border-color .12s ease, box-shadow .12s ease;
}
.timing-input:hover:not(:disabled) { border-color: var(--muted); }
.timing-input:focus-visible { outline: none; border-color: var(--accent-dim); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent); }
.timing-input.modified {
	border-color: color-mix(in srgb, var(--accent-dim) 80%, transparent);
	background: #12110b;
}
.timing-input.invalid {
	border-color: var(--error);
	background: #1c1010;
	color: #ffd5d5;
}

.timing-timeout-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 12px 14px;
	background: #121212;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.timing-timeout-info {
	display: grid;
	gap: 2px;
	min-width: 0;
}
.timing-timeout-info label {
	color: var(--white);
	font-size: 12.5px;
	cursor: pointer;
}
.timing-note {
	color: var(--muted);
	font-size: 11px;
	line-height: 1.4;
}
.timing-timeout-input {
	flex: none;
	width: 128px;
}

.timing-help {
	padding: 9px 14px;
	background: #101010;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
	color: var(--muted);
	font-size: 11px;
	line-height: 1.45;
}
.timing-help code {
	padding: 0 4px;
	border-radius: 2px;
	background: #1e1e1e;
	color: var(--text);
	font-family: inherit;
}

.timing-error {
	padding: 8px 12px;
	background: #241414;
	border-top: 1px solid color-mix(in srgb, var(--error) 45%, var(--line));
	color: var(--error);
	font-size: 11.5px;
}

.timing-actions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
	padding: 10px 14px;
	background: #181818;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.timing-actions-right {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-inline-start: auto;
}
.cp-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 30px;
	padding: 4px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	font-size: 12px;
	white-space: nowrap;
}
.cp-btn:hover:not(:disabled) {
	background: #303030;
	border-color: var(--muted);
	color: var(--white);
}
.cp-btn-accent {
	background: #2d2b18;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.cp-btn-accent:hover:not(:disabled) {
	background: #3d3a1e;
	border-color: var(--accent);
	color: var(--white);
}
.cp-btn-ghost {
	background: transparent;
	border-color: transparent;
	color: var(--muted);
	padding-inline: 8px;
}
.cp-btn-ghost:hover:not(:disabled) {
	background: var(--market-hover);
	border-color: transparent;
	color: var(--white);
}

@container (max-width: 480px) {
	.timing-heading { display: none; }
	.timing-row {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 5px 8px;
		padding: 8px 10px;
	}
	.timing-label {
		grid-column: 1 / -1;
		color: var(--white);
		font-size: 12px;
	}
	.mobile-col-label {
		display: block;
		color: var(--muted);
		font-size: 9.5px;
		letter-spacing: .04em;
		text-transform: uppercase;
	}
	.timing-timeout-row {
		flex-direction: column;
		align-items: stretch;
		gap: 8px;
		padding: 10px;
	}
	.timing-timeout-input { width: 100%; }
	.timing-actions { padding: 8px 10px; }
}
</style>
