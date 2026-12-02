<template>
	<section class="sell-view" aria-label="Auto sell">
		<div class="panel-heading"><h1>Auto Sell</h1><div class="sell-heading-status"><span v-if="run.running" class="state-pill online">Auto sell enabled</span><span v-else class="state-pill muted">Auto sell disabled</span><button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button></div></div>
		<div id="sell-help" class="info-popover sell-help" popover role="note" aria-label="How auto sell works"><p>Matching partial stacks are combined into the selected stack size before selling. Item type, name and tooltip details must match; the server value line is ignored. Matching hotbar stacks are sold first. Use empty hotbar slots only to preserve occupied slots, or allow swaps to stage up to nine sale stacks. Swapped items move to the backpack. Action delays, listing gaps and the reaction wait after a purchase use your timing settings. A full auction house waits for a new purchase notification. Auto sell runs on the Node server and continues when you refresh or close this page.</p><p>Resume last run keeps the previous totals and uses your current timing. Change the item or sale settings to start a new run and reset the totals.</p></div>
		<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
		<div class="dark-panel sell-controls"><div class="sell-buttons">
				<template v-if="run.running"><button class="game-button stop-button" aria-pressed="true" @click="$emit('stop')">Stop auto sell</button></template>
				<button v-else-if="resumeDraft" class="game-button" :disabled="!available || !timingValid" title="Continue with the previous totals" @click="$emit('resume')">Resume last run</button>
				<button v-else class="game-button" aria-pressed="false" :disabled="!canStart" title="Use the current form and reset the totals" @click="start">
					<span v-if="resumable">Start new run</span>
					<span v-else>Start auto sell</span>
				</button>
			</div>
			<div class="sell-status">
				<div class="sell-activity">
					<div class="sell-phase" role="status" :tabindex="run.phase === 'error' ? 0 : undefined">
					<strong v-if="run.running && run.countdown?.kind === 'purchase'">Purchase received. Waiting to relist.</strong>
						<strong v-else-if="run.phase.startsWith('orders-')">Collecting delivered orders</strong>
						<strong v-else-if="run.phase === 'idle' && !selected">Select an item to sell from your inventory.</strong>
						<strong v-else-if="run.phase === 'idle' && !matchingCount && !form.autoCollect">No matching stacks are ready to list.</strong>
						<strong v-else-if="run.phase === 'idle'">Ready to start auto sell.</strong>
						<strong v-else-if="run.phase === 'opening'">Opening inventory</strong>
						<strong v-else-if="run.phase === 'combining'">Combining partial stacks</strong>
						<strong v-else-if="run.phase === 'packing' || run.phase === 'selecting'">Preparing hotbar slot {{ run.slot + 1 }}</strong>
						<strong v-else-if="run.phase === 'listing' || run.phase === 'awaiting'">Listing stack from slot {{ run.slot + 1 }}</strong>
						<strong v-else-if="run.phase === 'full'" class="sale-wait"><UiIcon name="hourglass" /><span>Auction house full. Waiting for a sale.</span></strong>
						<strong v-else-if="run.phase === 'complete' && run.completionReason === 'hotbar-full'">Free a hotbar slot to list more items.</strong>
						<strong v-else-if="run.phase === 'complete' && form.autoCollect && run.collectionReason === 'full'">Free an inventory slot to collect more order items.</strong>
						<strong v-else-if="run.phase === 'complete' && form.autoCollect && run.collectionReason === 'empty'">Completed: no more delivered items available.</strong>
						<strong v-else-if="run.phase === 'complete' && form.autoCollect && run.collectionReason === 'limit'">Collected items did not make a full listing stack.</strong>
						<strong v-else-if="run.phase === 'complete' && form.hotbarMode === 'empty'">Completed: no more stacks are ready to list.</strong>
						<strong v-else-if="run.phase === 'complete'">Completed: no matching stacks remain in your inventory.</strong>
						<strong v-else-if="resumable && !resumeDraft && carried?.count">Place the held stack before starting a new run.</strong>
						<strong v-else-if="run.phase === 'stopped' && resumeDraft">Auto sell stopped. Edit the sale to start a new run.</strong>
						<strong v-else-if="run.phase === 'stopped'">Auto sell stopped. A new run will use your edits.</strong>
						<strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong>
						<strong v-else-if="run.running">Preparing to sell</strong>
					</div>
					<JobCountdown v-if="showCountdown" :run="run" label="Auto sell countdown" compact />
				</div>
				<dl class="sell-totals">
					<div><dt>Stacks listed</dt><dd>{{ run.listed }}</dd></div>
					<div><dt>Items collected</dt><dd>{{ run.collected ?? 0 }}</dd></div>
					<div><dt>Matching stacks</dt><dd>{{ run.running ? run.remaining : matchingCount }}</dd></div>
				</dl>
			</div>
		</div>
		<div class="sell-setup">
			<div class="game-panel sell-inventory">
				<div class="inventory-heading">
					<h2>Inventory</h2>
					<div v-if="carried?.count" class="carried-stack" role="status" aria-label="Stack on cursor" :title="carried.name">
						<UiIcon class="stack-pointer" name="interact" />
						<div class="held-item">
							<img v-if="icons[carried.iconKey]" :src="icons[carried.iconKey]" alt="">
							<span class="stack-count">{{ carried.count }}</span>
						</div>
						<span class="sr-only">Holding {{ carried.name }}</span>
					</div>
				</div>
				<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="locked" :selected="selectedSlot" @select="select" />
				<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="locked" :selected="selectedSlot" :equipped-index="state.player.selectedSlot" hotbar @select="select" /></div>
			</div>
			<form class="dark-panel sell-form" @submit.prevent="start">
				<div class="sale-fields">
					<label for="sell-stack">Stack</label>
					<input id="sell-stack" type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="locked" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)">
					<label for="sell-price">Price <span>$</span></label>
					<input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="locked" @input="update('price', $event.target.value)">
					<fieldset class="price-basis" :disabled="locked">
						<legend class="sr-only">Price basis</legend>
						<label><input type="radio" name="price-basis" :checked="form.basis === 'before'" @change="update('basis', 'before')">Before tax</label>
						<label><input type="radio" name="price-basis" :checked="form.basis === 'after'" @change="update('basis', 'after')">After tax</label>
					</fieldset>
					<label for="sell-tax">Tax</label>
					<div class="tax-input"><input id="sell-tax" type="number" min="0" max="100" step="0.1" :value="form.tax" :disabled="locked" @input="update('tax', $event.target.valueAsNumber)"><span>%</span></div>
				</div>
				<div class="sell-summary">
					<div class="sell-target">
						<template v-if="selected">
							<img v-if="icons[selected.iconKey]" :src="icons[selected.iconKey]" alt="">
							<div class="target-details">
								<strong :title="selected.name">{{ form.stackSize }} {{ selected.name }}</strong>
								<p>{{ matchingCount }} matching stacks in inventory</p>
							</div>
							<button type="button" class="text-button clear-target" aria-label="Clear sell target" title="Clear sell target" :disabled="locked" @click="$emit('select', null)"><UiIcon name="close" /></button>
						</template>
						<p v-else>Select an item from the inventory above.</p>
					</div>
					<dl v-if="pricing.value" class="price-summary"><dt>Listed price</dt><dd>{{ money(pricing.value.listed) }}</dd><dt class="tax">Tax</dt><dd class="tax">+{{ money(pricing.value.tax) }}</dd><dt class="final">Final price</dt><dd class="final">{{ money(pricing.value.final) }}</dd></dl>
					<p v-else class="error" role="alert">{{ pricing.error }}</p>
				</div>
				<div class="sell-section">
					<h2>Order collection</h2>
					<label class="auto-collect"><input type="checkbox" :checked="form.autoCollect" :disabled="locked" @change="update('autoCollect', $event.target.checked)">Collect delivered orders when sellable inventory runs out</label>
					<label v-if="form.autoCollect" class="collect-limit">Slots per collection
						<select :value="form.collectStackLimit" :disabled="locked" @change="update('collectStackLimit', Number($event.target.value))">
							<option v-for="slots in collectionSlotOptions" :key="slots" :value="slots">
								<template v-if="slots === 0">Fill inventory</template>
								<template v-else>{{ slots }}</template>
							</option>
						</select>
					</label>
				</div>
				<div class="sell-section">
					<div class="section-field">
						<label for="sell-hotbar-mode">Hotbar</label>
						<select id="sell-hotbar-mode" :value="form.hotbarMode" :disabled="locked" @change="update('hotbarMode', $event.target.value)">
							<option value="empty">Empty slots only</option>
							<option value="swap">Allow swaps in all slots</option>
						</select>
					</div>
				</div>
			</form>
			<div class="command-preview"><template v-if="pricing.value && selected">Command per stack: <code>/ah sell {{ formatAuctionPrice(pricing.value.listed) }}</code></template></div>
		</div>

		<details class="dark-panel sell-settings" :open="run.settingsOpen"><summary @click.prevent="$emit('settings-toggle', !run.settingsOpen)">Sell settings</summary><fieldset class="timing-fields" :disabled="locked"><legend>Timing (milliseconds)</legend><div class="timing-row timing-heading"><span>Delay</span><span>Base</span><span>Random extra</span></div><div v-for="row in timingRows" :key="row.key" class="timing-row"><span>{{ row.label }}</span><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' base delay'" :value="run.timing[row.key + 'Ms']" @input="updateTiming(row.key + 'Ms', $event.target.valueAsNumber)"><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' random extra'" :value="run.timing[row.key + 'JitterMs']" @input="updateTiming(row.key + 'JitterMs', $event.target.valueAsNumber)"></div><label class="timing-timeout">Confirmation timeout<input type="number" min="100" max="120000" step="100" :value="run.timing.responseTimeoutMs" @input="updateTiming('responseTimeoutMs', $event.target.valueAsNumber)"></label><p class="muted">Confirmation timeout is the maximum wait for chat or inventory to confirm an action. If it expires, auto sell stops without retrying.</p><p class="muted">Each wait uses the base plus a random amount from zero to the configured extra. Zero extra disables randomness. Stop to edit; Resume applies the new timing.</p><p v-if="!timingValid" class="error">Use whole milliseconds within the displayed limits.</p></fieldset></details>
	</section>
</template>
<script setup>
import { computed } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';
import JobCountdown from './JobCountdown.vue';
import SlotGrid from './SlotGrid.vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, formatAuctionPrice, sameAuctionItem } from '../../../shared/auction.js';
import { supportsBridge } from '../../../shared/bridge.js';
const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, selected: { type: Object, default: null }, form: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean });
const emit = defineEmits(['select', 'start', 'stop', 'resume', 'update:timing', 'settings-toggle', 'update:form']);
const timingRows = [{ key: 'menu', label: 'Open / close inventory' }, { key: 'action', label: 'Item moves / hotbar selection' }, { key: 'listing', label: 'Between listings' }, { key: 'purchase', label: 'After a purchase' }];
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
function updateTiming(field, value) { emit('update:timing', { ...props.run.timing, [field]: value }); }
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const carried = computed(() => props.state.screen?.carried);
const locked = computed(() => props.run.running || props.run.starting);
const selectedSlot = computed(() => locked.value ? -1 : props.selected?.slot ?? props.selected?.index);
const target = computed(() => props.selected ? { ...props.selected, count: props.form.stackSize } : null);
const matchingCount = computed(() => target.value ? countAuctionStacks(props.state.inventory, target.value) : 0);
const resumable = computed(() => !props.run.running && props.run.id && props.run.session === props.state.session && ['stopped', 'error'].includes(props.run.phase));
const resumeDraft = computed(() => {
	const previous = props.run.previousRun;
	return resumable.value && previous && sameAuctionItem(props.selected, previous.target)
		&& ['price', 'tax', 'basis', 'stackSize', 'hotbarMode', 'autoCollect'].every(field => props.form[field] === previous.form[field])
		&& (!props.form.autoCollect || props.form.collectStackLimit === previous.form.collectStackLimit);
});
const showCountdown = computed(() => props.run.running && props.run.countdown && (props.run.countdown.kind === 'purchase' || props.run.countdown.durationMs >= 1000));
const supported = computed(() => supportsBridge(props.state, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen']));
const pricing = computed(() => { try { return { value: calculateAuctionPrice(props.form.price, props.form.tax, props.form.basis) }; } catch (error) { return { value: null, error: error.message }; } });
const canStart = computed(() => (props.enabled || (props.available && resumable.value)) && !locked.value
	&& props.selected && Number.isInteger(props.form.stackSize) && props.form.stackSize >= 1
	&& props.form.stackSize <= props.selected.maxStackSize && (matchingCount.value || props.form.autoCollect)
	&& !carried.value?.count && pricing.value.value && supported.value && timingValid.value);
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) { return '$' + formatter.format(value); }
function update(field, value) { emit('update:form', { ...props.form, [field]: value }); }
function select(item) { if (!locked.value && item.count) emit('select', item); }
function start() { if (canStart.value && !resumeDraft.value) emit('start', { target: target.value }); }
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
.sell-section { grid-column: 1 / -1; display: grid; gap: var(--gap-sm); border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.sell-section h2 { font-size: var(--control-label-size); }
.collect-limit, .section-field { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.sell-buttons { display: grid; grid-template-columns: minmax(0, 1fr); }
.sell-buttons .game-button { justify-self: start; }
.sell-buttons .game-button { min-width: 0; padding-inline: var(--gap-xs); font-size: var(--nav-size); }
.sell-controls { display: flex; flex-direction: column; gap: var(--gap-sm); }
.sell-heading-status { display: flex; align-items: center; gap: var(--gap-sm); }
.sell-view { container-type: inline-size; display: flex; flex-direction: column; gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; width: 100%; }
.sell-setup { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); align-items: start; }

.sell-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
.sale-fields { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.sale-fields > label { display: flex; gap: var(--gap-sm); }
.price-basis { grid-column: 2; }
.sell-summary { display: grid; gap: var(--gap-sm); min-width: 0; }
fieldset { display: flex; flex-wrap: wrap; gap: var(--gap); border: 0; padding: 0; margin: 0; font-size: var(--control-label-size); }
fieldset label { display: flex; align-items: center; gap: var(--gap-xs); }
fieldset input { width: auto; min-height: 0; }
.tax-input { display: flex; align-items: center; gap: var(--gap-sm); }
.tax-input input { max-width: var(--tax-input-width); }
.price-summary { display: grid; grid-template-columns: 1fr auto; gap: var(--gap-sm); margin: 0; color: var(--price-listed); }
dd { text-align: right; margin: 0; }
.tax { color: var(--price-tax); }
.final { color: var(--price-final); font-weight: bold; padding-top: var(--gap-sm); border-top: 1px solid var(--line); }
.sell-target { display: flex; gap: var(--gap-sm); align-items: center; min-height: calc(max(var(--touch), 2lh) + 2 * (var(--gap-sm) + var(--slot-edge))); padding: var(--gap-sm); border: var(--slot-edge) solid var(--line); background: var(--dark-panel); }
.sell-target img { width: var(--cursor-size); height: var(--cursor-size); flex: none; }
.target-details { min-width: 0; }
.target-details > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clear-target { margin-inline-start: auto; }
.sell-target p, .command-preview { font-size: var(--control-label-size); color: var(--muted); }
.command-preview { min-block-size: 1lh; }
.command-preview code { color: var(--accent); }
.sell-status { display: grid; gap: var(--gap-xs); padding: var(--gap-sm); border: var(--slot-edge) solid var(--accent-dim); background: var(--dark-panel); font-size: var(--control-label-size); }
.sell-activity { display: flex; align-items: center; gap: var(--gap-sm); block-size: 2lh; }
.sell-phase { flex: 1; min-width: 0; max-height: 100%; overflow: auto; overflow-wrap: anywhere; color: var(--accent); }
.sale-wait { display: flex; align-items: center; gap: var(--gap-xs); }
.sell-totals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--gap-xs); padding-top: var(--gap-xs); margin: 0; border-top: 1px solid var(--line); text-align: center; }
.sell-totals dt { color: var(--muted); font-size: var(--status-size); }
.sell-totals dd { text-align: center; font-weight: bold; font-variant-numeric: tabular-nums; }
.sell-inventory { width: min(100%, var(--sell-inventory-width)); max-width: 100%; justify-self: center; padding: var(--gap-sm); overflow: hidden; }
.sell-info { anchor-name: --sell-help; }
.sell-help p + p { margin-top: var(--gap-sm); }
@supports (top: anchor(bottom)) { .sell-help { position-anchor: --sell-help; inset: auto; top: anchor(bottom); right: anchor(right); margin-top: var(--gap-xs); } }
.inventory-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-sm); min-height: var(--cursor-size); margin-bottom: var(--gap-sm); }
.carried-stack { position: relative; display: flex; align-items: flex-end; padding-inline-start: var(--gap-sm); color: var(--white); }
.held-item { position: relative; display: grid; place-items: center; width: var(--cursor-size); height: var(--cursor-size); }
.held-item img { width: var(--slot-icon-size); height: var(--slot-icon-size); object-fit: contain; }
.stack-count { position: absolute; inset-inline-end: 0; bottom: 0; font: var(--font-count); text-shadow: var(--count-shadow); }
.stack-pointer { position: absolute; inset-inline-start: 0; bottom: 0; z-index: 1; filter: drop-shadow(var(--count-shadow)); }
.sell-hotbar { margin-top: var(--gap-sm); }
@container (max-width: 600px) { .sell-form { grid-template-columns: minmax(0, 1fr); } }
</style>
