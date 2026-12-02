<template>
	<section class="sell-view" aria-label="Auto sell">
		<div class="panel-heading"><h1>Sell</h1><div class="sell-heading-status"><span v-if="run.running" class="state-pill online">Auto sell enabled</span><span v-else class="state-pill muted">Auto sell disabled</span><button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button></div></div>
		<div id="sell-help" class="info-popover sell-help" popover role="note" aria-label="How auto sell works"><p>Matching partial stacks are combined into the selected stack size before selling. Item type, name and tooltip details must match; the server value line is ignored. Matching hotbar stacks are sold first. Refills use empty hotbar slots; occupied slots are swapped only when no empty slots are available. Action delays, listing gaps and the reaction wait after a purchase use your timing settings. A full auction house waits for a new purchase notification. Auto sell runs on the Node server and continues when you refresh or close this page.</p></div>
		<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
		<div class="dark-panel sell-controls"><div class="sell-buttons">
				<template v-if="run.running"><button class="game-button stop-button" aria-pressed="true" @click="$emit('stop')">Stop auto sell</button></template>
				<template v-else><button class="game-button" aria-pressed="false" :disabled="!enabled || !selected || (!matchingCount && !form.autoCollect) || !pricing.value || !supported || !timingValid" @click="start">Start auto sell</button><button v-if="resumable" class="game-button" :disabled="!available || !timingValid" @click="$emit('resume')">Resume auto sell</button></template>
			</div><div class="sell-status" role="status"><OrderPhase v-if="run.phase.startsWith('orders-')" :phase="run.phase" /><strong v-else-if="run.phase === 'idle'">Ready: select an item and start auto sell.</strong><strong v-else-if="run.phase === 'opening'">Opening inventory</strong><strong v-else-if="run.phase === 'combining'">Combining partial stacks</strong><strong v-else-if="run.phase === 'packing'">Filling hotbar slot {{ run.slot + 1 }}</strong><strong v-else-if="run.phase === 'selecting'">Holding hotbar slot {{ run.slot + 1 }}</strong><strong v-else-if="run.phase === 'listing'">Listing hotbar slot {{ run.slot + 1 }}</strong><strong v-else-if="run.phase === 'awaiting'">Waiting for listing confirmation</strong><strong v-else-if="run.phase === 'full'" class="waiting"><svg v-if="run.running" class="wait-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="hourglass" d="M5 3h14M5 21h14M7 3v4c0 2 3 4 5 5-2 1-5 3-5 5v4m10-18v4c0 2-3 4-5 5 2 1 5 3 5 5v4" /><path class="wait-sand" d="M9 6h6l-3 3zm3 9 3 3H9z" /><path class="sand-fall" d="M12 10v4" /></svg>Auction house full. Waiting for items to sell.</strong><strong v-else-if="run.phase === 'complete' && form.autoCollect && run.collectionReason === 'full'">Free an inventory slot to collect more order items.</strong><strong v-else-if="run.phase === 'complete' && form.autoCollect && run.collectionReason === 'empty'">Completed: no more delivered items available.</strong><strong v-else-if="run.phase === 'complete'">Completed: no matching stacks remain in your inventory.</strong><strong v-else-if="run.phase === 'stopped'">Auto sell stopped.</strong><strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong><JobCountdown :run="run" label="Auto sell countdown" /><span>{{ run.listed }} stacks listed</span><span v-if="run.collected">{{ run.collected }} order items collected</span><span v-if="run.id">{{ run.remaining }} matching stacks remaining</span><span v-else>{{ matchingCount }} matching stacks in inventory</span></div></div>
		<div class="sell-setup">
			<div class="game-panel sell-inventory"><h2>Inventory</h2><SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :selected="selectedSlot" @select="select" /><div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :selected="selectedSlot" :equipped-index="state.player.selectedSlot" hotbar @select="select" /></div></div>
			<form class="dark-panel sell-form" @submit.prevent="start">
				<div v-if="selected" class="sell-target"><img v-if="icons[selected.iconKey]" :src="icons[selected.iconKey]" alt=""><div><strong>{{ form.stackSize }} {{ selected.name }}</strong><p>{{ matchingCount }} matching stacks in inventory</p></div></div><p v-else class="muted sell-target-empty">Select the stack type and size to sell from the inventory above.</p>
				<div class="price-fields"><label for="sell-price">Price <span>$</span></label><input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="run.running" @input="update('price', $event.target.value)"><span></span><fieldset :disabled="run.running"><legend class="sr-only">Price basis</legend><label><input type="radio" name="price-basis" :checked="form.basis === 'before'" @change="update('basis', 'before')">Before tax</label><label><input type="radio" name="price-basis" :checked="form.basis === 'after'" @change="update('basis', 'after')">After tax</label></fieldset><label for="sell-tax">Tax</label><div class="tax-input"><input id="sell-tax" type="number" min="0" max="100" step="0.1" :value="form.tax" :disabled="run.running" @input="update('tax', $event.target.valueAsNumber)"><span>%</span></div></div>

				<dl v-if="pricing.value" class="price-summary"><dt>Listed price</dt><dd>{{ money(pricing.value.listed) }}</dd><dt class="tax">Tax</dt><dd class="tax">+{{ money(pricing.value.tax) }}</dd><dt class="final">Final price</dt><dd class="final">{{ money(pricing.value.final) }}</dd></dl>
				<p v-else class="error" role="alert">{{ pricing.error }}</p>
				<label class="stack-size">Stack<input type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="run.running" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)"></label>
				<label class="auto-collect"><input type="checkbox" :checked="form.autoCollect" :disabled="run.running" @change="update('autoCollect', $event.target.checked)">Collect delivered orders when sellable inventory runs out</label>

			</form>
			<div v-if="pricing.value && selected" class="command-preview">Command per stack: <code>/ah sell {{ formatAuctionPrice(pricing.value.listed) }}</code></div>
		</div>

		<details class="dark-panel sell-settings" :open="run.settingsOpen"><summary @click.prevent="$emit('settings-toggle', !run.settingsOpen)">Sell settings</summary><fieldset class="timing-fields" :disabled="run.running"><legend>Timing (milliseconds)</legend><div class="timing-row timing-heading"><span>Delay</span><span>Base</span><span>Random extra</span></div><div v-for="row in timingRows" :key="row.key" class="timing-row"><span>{{ row.label }}</span><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' base delay'" :value="run.timing[row.key + 'Ms']" @input="updateTiming(row.key + 'Ms', $event.target.valueAsNumber)"><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' random extra'" :value="run.timing[row.key + 'JitterMs']" @input="updateTiming(row.key + 'JitterMs', $event.target.valueAsNumber)"></div><label class="timing-timeout">Confirmation timeout<input type="number" min="100" max="120000" step="100" :value="run.timing.responseTimeoutMs" @input="updateTiming('responseTimeoutMs', $event.target.valueAsNumber)"></label><p class="muted">Confirmation timeout is the maximum wait for chat or inventory to confirm an action. If it expires, auto sell stops without retrying.</p><p class="muted">Each wait uses the base plus a random amount from zero to the configured extra. Zero extra disables randomness. Stop to edit; Resume applies the new timing.</p><p v-if="!timingValid" class="error">Use whole milliseconds within the displayed limits.</p></fieldset></details>
	</section>
</template>
<script setup>
import { computed } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';
import JobCountdown from './JobCountdown.vue';
import OrderPhase from './OrderPhase.vue';
import SlotGrid from './SlotGrid.vue';
import { calculateAuctionPrice, countAuctionStacks, formatAuctionPrice } from '../../../shared/auction.js';
import { supportsBridge } from '../../../shared/bridge.js';
const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, selected: { type: Object, default: null }, form: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean });
const emit = defineEmits(['select', 'start', 'stop', 'resume', 'update:timing', 'settings-toggle', 'update:form']);
const timingRows = [{ key: 'menu', label: 'Open / close inventory' }, { key: 'action', label: 'Item moves / hotbar selection' }, { key: 'listing', label: 'Between listings' }, { key: 'purchase', label: 'After a purchase' }];
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
function updateTiming(field, value) { emit('update:timing', { ...props.run.timing, [field]: value }); }
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const selectedSlot = computed(() => props.run.running ? -1 : props.selected?.slot ?? props.selected?.index);
const target = computed(() => props.selected ? { ...props.selected, count: props.form.stackSize } : null);
const matchingCount = computed(() => target.value ? countAuctionStacks(props.state.inventory, target.value) : 0);
const resumable = computed(() => !props.run.running && props.run.id && ['stopped', 'error'].includes(props.run.phase));
const supported = computed(() => supportsBridge(props.state, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen']));
const pricing = computed(() => { try { return { value: calculateAuctionPrice(props.form.price, props.form.tax, props.form.basis) }; } catch (error) { return { value: null, error: error.message }; } });
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) { return '$' + formatter.format(value); }
function update(field, value) { emit('update:form', { ...props.form, [field]: value }); }
function select(item) { if (!props.run.running && item.count) emit('select', item); }
function start() { if (props.enabled && props.selected && timingValid.value && pricing.value.value && !props.run.running) emit('start', { target: target.value, price: pricing.value.value.listed }); }
</script>
<style scoped>
.sell-settings summary { cursor: pointer; }
.sell-settings[open] summary { margin-bottom: var(--gap); }
.timing-fields { grid-column: 1 / -1; display: flex; flex-direction: column; align-items: stretch; }
.timing-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.timing-row input { width: 100%; min-width: 0; }
.timing-timeout { display: flex; align-items: center; justify-content: space-between; gap: var(--gap); }
.timing-timeout input { max-width: var(--tax-input-width); }
.auto-collect { display: flex; align-items: center; gap: var(--gap-sm); }
.auto-collect input { width: auto; min-height: 0; }
.sell-buttons { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.sell-controls { display: flex; flex-direction: column; gap: var(--gap); }
.sell-status { padding: var(--gap-sm); border: var(--slot-edge) solid var(--accent-dim); background: var(--dark-panel); color: var(--accent); }
.sell-heading-status { display: flex; align-items: center; gap: var(--gap-sm); }
.sell-view { container-type: inline-size; display: flex; flex-direction: column; gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; width: 100%; }
.sell-setup { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); align-items: start; }

.sell-form { display: grid; grid-template-columns: 1fr 1fr; gap: var(--gap); align-items: start; }
.price-fields { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.price-fields > label { display: flex; gap: var(--gap-sm); }
fieldset { display: flex; flex-wrap: wrap; gap: var(--gap); border: 0; padding: 0; margin: 0; font-size: var(--control-label-size); }
fieldset label { display: flex; align-items: center; gap: var(--gap-xs); }
fieldset input { width: auto; min-height: 0; }
.tax-input { display: flex; align-items: center; gap: var(--gap-sm); }
.tax-input input { max-width: var(--tax-input-width); }
.price-summary { display: grid; grid-template-columns: 1fr auto; gap: var(--gap-sm); margin: 0; color: var(--price-listed); }
dd { text-align: right; margin: 0; }
.tax { color: var(--price-tax); }
.final { color: var(--price-final); font-weight: bold; padding-top: var(--gap-sm); border-top: 1px solid var(--line); }
.auto-collect, .stack-size, .sell-target, .command-preview, .sell-form > button, .sell-form > .muted { grid-column: 1 / -1; }
.sell-target { display: flex; gap: var(--gap-sm); align-items: center; padding: var(--gap-sm); border: var(--slot-edge) solid var(--line); background: var(--dark-panel); }
.sell-target img { width: var(--cursor-size); height: var(--cursor-size); }
.sell-target-empty { margin: 0; }
.stack-size { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.stack-size input { width: 100%; }
.sell-target, .sell-target-empty { grid-column: 2; grid-row: 1; }
.sell-form .stack-size { grid-column: 1; grid-row: 1; }
.sell-form .price-fields { grid-column: 1; grid-row: 2; }
.sell-form .price-summary { grid-column: 2; grid-row: 2; }
.sell-form .stack-size { order: -1; }
.sell-target p, .command-preview { font-size: var(--control-label-size); color: var(--muted); }
.command-preview code { color: var(--accent); }
.sell-status { display: flex; flex-wrap: wrap; gap: var(--gap-sm) var(--gap); font-size: var(--control-label-size); }
.sell-status > :first-child { flex-basis: 100%; }
.waiting { display: flex; align-items: center; gap: var(--gap-sm); }
.wait-icon { width: var(--icon-size); height: var(--icon-size); flex: none; color: var(--accent); }
.hourglass, .sand-fall { fill: none; stroke: currentColor; stroke-width: var(--wait-stroke); stroke-linecap: round; stroke-linejoin: round; }
.wait-sand { fill: currentColor; }
.sand-fall { animation: falling-sand var(--wait-duration) ease-in-out infinite; }
@keyframes falling-sand { 50% { opacity: .25; } }
@media (prefers-reduced-motion: reduce) { .sand-fall { animation: none; } }
.sell-inventory { width: min(100%, var(--sell-inventory-width)); max-width: 100%; justify-self: center; padding: var(--gap-sm); overflow: hidden; }
.sell-info { anchor-name: --sell-help; }
@supports (top: anchor(bottom)) { .sell-help { position-anchor: --sell-help; inset: auto; top: anchor(bottom); right: anchor(right); margin-top: var(--gap-xs); } }
.sell-inventory h2 { margin-bottom: var(--gap-sm); }
.sell-hotbar { margin-top: var(--gap-sm); }
@container (max-width: 600px) { .sell-form { grid-template-columns: minmax(0, 1fr); } .sell-target, .sell-target-empty, .sell-form .stack-size, .sell-form .price-fields, .sell-form .price-summary { grid-column: 1; grid-row: auto; } }
</style>
