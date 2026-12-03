<template>
	<section class="sell-view" aria-label="Auto sell">
		<div class="panel-heading"><h1>Auto Sell</h1><div class="sell-heading-status"><span v-if="run.running" class="state-pill online">Auto sell enabled</span><span v-else class="state-pill muted">Auto sell disabled</span><button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button></div></div>
		<div id="sell-help" class="info-popover sell-help" popover role="note" aria-label="How auto sell works"><p>Each directive matches the item type, name and tooltip. Matching partial stacks are combined before listing. When a directive fills its allocation, it waits for a matching listing to sell. Auto sell runs on the Node server and continues when you refresh or close this page.</p></div>
		<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
		<div class="dark-panel sell-controls"><div class="sell-buttons">
				<template v-if="run.running"><button class="game-button stop-button" aria-pressed="true" @click="$emit('stop')">Stop auto sell</button></template>
				<button v-else-if="resumeDraft" class="game-button" :disabled="!available || !timingValid || editor.open" title="Continue with the previous totals" @click="$emit('resume')">Resume last run</button>
				<button v-else class="game-button" aria-pressed="false" :disabled="!canStart || editor.open" @click="$emit('start')">
					<span v-if="resumable">Start new run</span>
					<span v-else>Start auto sell</span>
				</button>
			</div>
			<div class="sell-status">
				<div class="sell-activity">
					<div class="sell-phase" role="status" :tabindex="run.phase === 'error' ? 0 : undefined">
						<strong v-if="run.running && run.countdown?.kind === 'purchase'">Purchase received. Waiting to relist.</strong>
						<strong v-else-if="run.phase.startsWith('orders-')">Collecting delivered orders</strong>
						<strong v-else-if="run.phase === 'idle'">Ready to start auto sell.</strong>
						<strong v-else-if="run.phase === 'checking-auction'">Checking Your Items</strong>
						<strong v-else-if="run.phase === 'opening'">Opening inventory</strong>
						<strong v-else-if="run.phase === 'combining'">Combining partial stacks</strong>
						<strong v-else-if="run.phase === 'packing' || run.phase === 'selecting'">Preparing hotbar slot {{ run.slot + 1 }}</strong>
						<strong v-else-if="run.phase === 'listing' || run.phase === 'awaiting'">Listing stack from slot {{ run.slot + 1 }}</strong>
						<strong v-else-if="run.phase === 'full'" class="sale-wait"><UiIcon name="hourglass" /><span>Auction house full. Waiting for a sale.</span></strong>
						<strong v-else-if="run.phase === 'waiting-slots'" class="sale-wait"><UiIcon name="hourglass" /><span>Waiting for a sale to free an allocated slot.</span></strong>
						<strong v-else-if="run.phase === 'complete'">Completed enabled directives.</strong>
						<strong v-else-if="resumable && !resumeDraft && carried?.count">Place the held stack before starting a new run.</strong>
						<strong v-else-if="run.phase === 'stopped' && resumeDraft">Auto sell stopped. Edit the sale to start a new run.</strong>
						<strong v-else-if="run.phase === 'stopped'">Auto sell stopped. A new run will use your edits.</strong>
						<strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong>
						<strong v-else-if="run.running">Preparing to sell</strong>
					</div>
					<JobCountdown v-if="showCountdown" :run="run" label="Auto sell countdown" compact />
				</div>
			</div>
		</div>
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
			<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="locked || !editor.open" :selected="selectedSlot" @select="select" />
			<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="locked || !editor.open" :selected="selectedSlot" :equipped-index="state.player.selectedSlot" hotbar @select="select" /></div>
		</div>
		<div class="directive-list">
			<div class="panel-heading"><h2>Sell directives</h2><button type="button" class="game-button" :disabled="locked || editor.open || allocated >= config.settings.total" @click="openEditor()">Add item to sell</button></div>
			<p v-if="!locked && !editor.open && allocated >= config.settings.total" class="muted">All auction slots are allocated. Reduce an allocation or increase the total to add another item.</p>
			<p v-if="!config.directives.length && !editor.open" class="muted">Add an item from your inventory to set its price and slot allocation.</p>
			<article v-for="{ item, stats, matching, active } in cardEntries" :key="item?.id ?? 'new'" class="dark-panel directive-card" :class="{ inactive: item && !item.enabled, active, waiting: run.running && item?.enabled && stats?.phase === 'waiting' }" :aria-current="active ? 'true' : undefined">
				<template v-if="item">
					<div class="sell-target">
						<img v-if="icons[item.selection.iconKey]" :src="icons[item.selection.iconKey]" alt="">
						<div class="target-details">
							<strong :title="item.selection.name">{{ item.form.stackSize }} {{ item.selection.name }}</strong>
							<p>{{ salePrice(item.form) }} per stack &middot; {{ item.slots }} allocated</p>
						</div>
					</div>
					<div class="directive-actions">
						<label><input type="checkbox" role="switch" :aria-label="'Enable ' + item.selection.name" :checked="item.enabled" :disabled="run.starting || editor.open" @change="toggle(item, $event)"><span v-if="item.enabled">Enabled</span><span v-else>Disabled</span></label>
						<button type="button" class="game-button compact-button" :aria-label="'Edit ' + item.selection.name" :disabled="locked || editor.open" @click="openEditor(item)">Edit</button>
						<button type="button" class="game-button compact-button" :aria-label="'Delete ' + item.selection.name" :disabled="locked || editor.open" @click="$emit('update:directives', config.directives.filter(directive => directive.id !== item.id))">Delete</button>
					</div>
					<template v-if="stats">
						<p v-if="stats.phase === 'complete'" class="directive-status directive-completed" role="status">
							<strong class="state-pill online">Done</strong>
							<span v-if="stats.reason === 'hotbar-full'">No usable hotbar slots</span>
							<span v-else-if="stats.reason === 'full'">Inventory full</span>
							<span v-else-if="stats.reason === 'empty'">No more delivered orders to collect</span>
							<span v-else-if="stats.reason === 'limit'">Collected items did not make a full stack</span>
							<span v-else>No more matching stacks to list</span>
						</p>
						<p v-else-if="active" class="directive-status muted">Active</p>
						<p v-else-if="item.enabled && run.running && stats.phase === 'waiting'" class="directive-status muted">Waiting for an auction slot</p>
					</template>
					<dl class="directive-totals">
						<div><dt>Stacks listed</dt><dd>{{ stats?.listed ?? 0 }}</dd></div>
						<div><dt>Items collected</dt><dd>{{ stats?.collected ?? 0 }}</dd></div>
						<div><dt>Matching stacks</dt><dd>{{ matching }}</dd></div>
						<div v-if="stats"><dt>Slots used</dt><dd>{{ stats.occupied }}</dd></div>
					</dl>
				</template>
				<div v-if="editor.open && editor.id === (item?.id ?? null)" class="sell-setup">
					<h2 v-if="editor.id">Edit sell directive</h2>
					<h2 v-else>Add sell directive</h2>
					<form class="sell-form" @submit.prevent="saveDirective">
						<div class="sale-fields">
							<label for="sell-stack">Stack</label>
							<input id="sell-stack" type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="locked" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)">
							<label for="sell-price">Price <span>$</span></label>
							<input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="locked" @input="update('price', $event.target.value)">
							<label for="sell-slots">Auction slots</label>
							<input id="sell-slots" type="number" min="1" :max="slotLimit" step="1" v-model.number="editor.slots" required>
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
									<button type="button" class="text-button clear-target" aria-label="Clear sell target" title="Clear sell target" :disabled="locked" @click="select(null)"><UiIcon name="close" /></button>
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
						<div class="directive-actions sell-section">
							<button type="submit" class="game-button" :disabled="!canSave">Save directive</button>
							<button type="button" class="game-button" @click="editor.open = false">Cancel</button>
						</div>
						<p v-if="duplicate" class="error sell-section">A directive already sells this item.</p>
					</form>
					<div class="command-preview"><template v-if="pricing.value && selected">Command per stack: <code>/ah sell {{ formatAuctionPrice(pricing.value.listed) }}</code></template></div>
				</div>
			</article>
		</div>

		<section class="dark-panel auction-panel" aria-label="Tracked auction slots">
			<details class="auction-summary" open>
				<summary>
					<span class="auction-title"><UiIcon name="inventory" /><strong>Auction slots</strong></span>
					<span v-if="auction" class="auction-counts">
						<span><strong>{{ auction.used }}</strong> tracked</span>
						<span><strong>{{ auction.free }}</strong> available</span>
					</span>
				</summary>
				<div v-if="auction" class="auction-body" :class="{ 'has-listings': auctionRows.length }">
					<ul class="auction-grid" aria-label="Slot breakdown">
						<li v-for="(item, index) in auction.items" :key="index" class="auction-tile occupied" :title="item.count + ' ' + item.name">
							<img v-if="icons[item.iconKey]" :src="icons[item.iconKey]" alt="">
							<UiIcon v-else name="inventory" aria-hidden="true" />
							<span v-if="item.count > 1" class="auction-stack-count" aria-hidden="true">{{ item.count }}</span>
							<span class="sr-only">{{ item.count }} {{ item.name }}</span>
						</li>
						<li v-for="index in auction.free" :key="'free-' + index" class="auction-tile available" title="Available"><span class="sr-only">Available</span></li>
						<li v-for="index in unavailableSlots" :key="'unavailable-' + index" class="auction-tile unavailable" title="Unavailable"><span class="sr-only">Unavailable</span></li>
					</ul>
					<ul v-if="auctionRows.length" class="auction-listings" aria-label="Tracked listings">
						<li v-for="row in auctionRows" :key="row.key">
							<strong>{{ row.count }} {{ row.name }}</strong>
							<span v-if="row.slots > 1" class="muted">{{ row.slots }} listings</span>
							<span v-if="row.price != null" class="auction-price">{{ money(row.price) }}</span>
						</li>
					</ul>
					<div class="auction-meta muted">
						<span v-if="auction.full">Auction house reported full</span>
						<span v-else-if="auction.scanned">{{ auction.empty }} empty in game</span>
						<span v-else>Estimated capacity</span>
						<span v-if="!run.running">Last recorded</span>
					</div>
				</div>
				<p v-else class="auction-body muted">Slot activity appears when Auto Sell starts.</p>
			</details>
		</section>
		<details class="dark-panel sell-settings" :open="config.settingsOpen"><summary @click.prevent="$emit('settings-toggle', !config.settingsOpen)">Sell settings</summary><fieldset class="auction-fields" :disabled="locked || editor.open">
			<legend>Auction slots</legend>
			<label>Total auction slots <input type="number" min="1" max="100" :value="config.settings.total" @input="updateSettings('total', $event.target.valueAsNumber)"></label>
			<p>{{ allocated }} of {{ config.settings.total }} slots allocated.</p>
			<label><input type="checkbox" :checked="config.settings.borrow" @change="updateSettings('borrow', $event.target.checked)">Allow directives to use spare slots</label>
			<label><input type="checkbox" :checked="config.settings.inspect" @change="updateSettings('inspect', $event.target.checked)">Check Your Items before each listing round</label>
			<p v-if="!settingsValid || allocated > config.settings.total" class="error">Set a valid total that covers every directive's allocation.</p>
		</fieldset>
		<fieldset :disabled="locked">
			<label for="sell-hotbar-mode">Hotbar</label>
			<select id="sell-hotbar-mode" :value="config.settings.hotbarMode" @change="updateSettings('hotbarMode', $event.target.value)">
				<option value="empty">Empty slots only</option>
				<option value="swap">Allow swaps in all slots</option>
			</select>
		</fieldset><fieldset class="timing-fields" :disabled="locked"><legend>Timing (milliseconds)</legend><div class="timing-row timing-heading"><span>Delay</span><span>Base</span><span>Random extra</span></div><div v-for="row in timingRows" :key="row.key" class="timing-row"><span>{{ row.label }}</span><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' base delay'" :value="run.timing[row.key + 'Ms']" @input="updateTiming(row.key + 'Ms', $event.target.valueAsNumber)"><input type="number" min="0" max="300000" step="50" :aria-label="row.label + ' random extra'" :value="run.timing[row.key + 'JitterMs']" @input="updateTiming(row.key + 'JitterMs', $event.target.valueAsNumber)"></div><label class="timing-timeout">Confirmation timeout<input type="number" min="100" max="120000" step="100" :value="run.timing.responseTimeoutMs" @input="updateTiming('responseTimeoutMs', $event.target.valueAsNumber)"></label><p class="muted">Confirmation timeout is the maximum wait for chat or inventory to confirm an action. If it expires, auto sell stops without retrying.</p><p class="muted">Each wait uses the base plus a random amount from zero to the configured extra. Zero extra disables randomness. Stop to edit; Resume applies the new timing.</p><p v-if="!timingValid" class="error">Use whole milliseconds within the displayed limits.</p></fieldset></details>
	</section>
</template>
<script setup>
import { computed, reactive } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';
import JobCountdown from './JobCountdown.vue';
import SlotGrid from './SlotGrid.vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, defaultSellForm, formatAuctionPrice, sameAuctionItem, validateAuctionSlots } from '../../../shared/auction.js';
import { supportsBridge } from '../../../shared/bridge.js';
import { createRequestId } from '../request-id.js';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, config: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean });
const emit = defineEmits(['start', 'stop', 'resume', 'toggle', 'update:timing', 'settings-toggle', 'update:settings', 'update:directives']);
const editor = reactive({ open: false, id: null, selection: null, slots: 1, form: { ...defaultSellForm } });
const selected = computed(() => editor.selection);
const form = computed(() => editor.form);
const timingRows = [{ key: 'menu', label: 'Open / close inventory' }, { key: 'action', label: 'Item moves / hotbar selection' }, { key: 'listing', label: 'Between listings' }, { key: 'purchase', label: 'After a purchase' }];
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
const settingsValid = computed(() => { try { validateAuctionSlots(props.config.settings); return true; } catch { return false; } });
const allocated = computed(() => props.config.directives.reduce((total, item) => total + item.slots, 0));
const slotLimit = computed(() => Math.max(0, props.config.settings.total - allocated.value + (props.config.directives.find(item => item.id === editor.id)?.slots || 0)));
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const carried = computed(() => props.state.screen?.carried);
const auction = computed(() => props.run.session === props.state.session ? props.run.auction : null);
const unavailableSlots = computed(() => auction.value ? Math.max(0, props.run.settings.total - auction.value.used - auction.value.free) : 0);
const auctionRows = computed(() => {
	const rows = new Map();
	for (const item of auction.value?.items ?? []) {
		const key = JSON.stringify([item.name, item.count, item.iconKey, item.price]);
		const row = rows.get(key);
		if (row) row.slots++;
		else rows.set(key, { ...item, key, slots: 1 });
	}
	return [...rows.values()];
});
const locked = computed(() => props.run.running || props.run.starting);
const selectedSlot = computed(() => editor.open ? selected.value?.slot ?? selected.value?.index : -1);
const target = computed(() => selected.value ? { ...selected.value, count: form.value.stackSize } : null);
const matchingCount = computed(() => Number.isInteger(target.value?.count) && target.value.count > 0 ? countAuctionStacks(props.state.inventory, target.value) : 0);
const cards = computed(() => props.config.directives.map(item => {
	const previous = props.run.directives?.find(directive => directive.id === item.id);
	const stats = props.run.session === props.state.session && previous && sameAuctionItem(item.selection, previous.selection) ? props.run.directiveStatus?.[item.id] : undefined;
	const matching = props.run.running && stats ? stats.remaining : countAuctionStacks(props.state.inventory, { ...item.selection, count: item.form.stackSize });
	return { item, stats, matching, active: item.enabled && props.run.running && props.run.activeDirectiveId === item.id };
}));
const cardEntries = computed(() => editor.open && !editor.id ? [...cards.value, { item: null }] : cards.value);
const resumable = computed(() => !locked.value && props.run.id && props.run.session === props.state.session && ['stopped', 'error'].includes(props.run.phase));
const resumeDraft = computed(() => {
	const previous = props.run.directives;
	return resumable.value && previous?.length === props.config.directives.length && previous.some(item => item.enabled)
		&& Object.keys(props.config.settings).every(key => props.config.settings[key] === props.run.settings[key])
		&& props.config.directives.every((item, index) => {
			const saved = previous[index];
			return item.id === saved.id && item.enabled === saved.enabled && item.slots === saved.slots && sameAuctionItem(item.selection, saved.selection)
				&& Object.keys(defaultSellForm).every(key => item.form[key] === saved.form[key]);
		});
});
const showCountdown = computed(() => props.run.running && props.run.countdown && (props.run.countdown.kind === 'purchase' || props.run.countdown.durationMs >= 1000));
const supported = computed(() => supportsBridge(props.state, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen']));
const pricing = computed(() => { try { return { value: calculateAuctionPrice(form.value.price, form.value.tax, form.value.basis) }; } catch (error) { return { value: null, error: error.message }; } });
const duplicate = computed(() => selected.value && props.config.directives.some(item => item.id !== editor.id && sameAuctionItem(item.selection, selected.value)));
const canSave = computed(() => selected.value && !locked.value && !duplicate.value && pricing.value.value
	&& Number.isInteger(form.value.stackSize) && form.value.stackSize >= 1 && form.value.stackSize <= selected.value.maxStackSize
	&& Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= slotLimit.value);
const canStart = computed(() => (props.enabled || (props.available && resumable.value)) && !locked.value
	&& cards.value.some(({ item, matching }) => item.enabled && (matching || item.form.autoCollect))
	&& !carried.value?.count && supported.value && timingValid.value && settingsValid.value && allocated.value <= props.config.settings.total);
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) { return '$' + formatter.format(value); }
function salePrice(form) { return money(calculateAuctionPrice(form.price, form.tax, form.basis).listed); }
function update(field, value) { editor.form[field] = value; }
function updateTiming(field, value) { emit('update:timing', { ...props.run.timing, [field]: value }); }
function updateSettings(field, value) { emit('update:settings', { ...props.config.settings, [field]: value }); }
function select(item) {
	if (locked.value || (item && !item.count)) return;
	editor.selection = item;
	if (item) editor.form.stackSize = item.count;
}
function openEditor(item) {
	Object.assign(editor, { open: true, id: item?.id ?? null, selection: item?.selection ?? null, slots: item?.slots ?? 1, form: { ...defaultSellForm, ...item?.form } });
}
function saveDirective() {
	if (!canSave.value) return;
	const previous = props.config.directives.find(item => item.id === editor.id);
	const directive = { id: editor.id || createRequestId(), enabled: previous?.enabled ?? true, selection: editor.selection, slots: editor.slots, form: editor.form };
	emit('update:directives', previous ? props.config.directives.map(item => item === previous ? directive : item) : [...props.config.directives, directive]);
	editor.open = false;
}
function toggle(item, event) {
	const enabled = event.target.checked;
	event.target.checked = item.enabled;
	emit('toggle', { id: item.id, enabled });
}
</script>
<style scoped>
.directive-list, .auction-fields { display: grid; gap: var(--gap-sm); }
.directive-card { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.directive-card.active { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent); }
.directive-card.waiting { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent-dim); }
.directive-card.inactive { background: var(--bg); }
.directive-card.inactive > .sell-target, .directive-card.inactive .directive-totals { opacity: var(--sell-disabled-opacity); }
.directive-card > .sell-target { flex: 1; min-width: 0; border: 0; background: none; min-height: 0; padding: 0; }
.directive-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.directive-actions label { display: flex; align-items: center; gap: var(--gap-xs); }
.directive-actions label input { width: auto; min-height: 0; }
.directive-status { flex-basis: 100%; font-size: var(--control-label-size); }
.directive-completed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.sell-settings fieldset + fieldset { margin-top: var(--gap); }
.auction-fields input[type="number"] { max-width: var(--tax-input-width); }
.auction-panel { padding: 0; border: 1px solid var(--line); border-radius: var(--gap-sm); }
.auction-summary summary { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); min-height: var(--touch); padding: var(--gap-sm) var(--gap); cursor: pointer; list-style: none; }
.auction-summary summary::-webkit-details-marker { display: none; }
.auction-summary summary::after { content: ''; width: var(--auction-chevron-size); height: var(--auction-chevron-size); border: solid var(--muted); border-width: 0 1px 1px 0; transform: rotate(-45deg); }
.auction-summary summary:not(:has(.auction-counts))::after { margin-inline-start: auto; }
.auction-summary summary:focus-visible { outline: var(--slot-edge) solid var(--accent); outline-offset: calc(-1 * var(--slot-edge)); }
.auction-summary[open] summary::after { transform: rotate(45deg); }
.auction-title { display: flex; align-items: center; gap: var(--gap-sm); }
.auction-title svg { color: var(--accent); }
.auction-counts { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); margin-inline-start: auto; color: var(--muted); font-size: var(--status-size); }
.auction-counts strong { color: var(--text); font-variant-numeric: tabular-nums; }
.auction-body { display: grid; gap: var(--gap-sm); padding: var(--gap-sm) var(--gap) var(--gap); border-top: 1px solid var(--line); }
.auction-grid, .auction-listings { list-style: none; padding: 0; margin: 0; }
.auction-grid { display: flex; flex-wrap: wrap; gap: var(--gap-xs); }
.auction-tile { position: relative; display: grid; place-items: center; inline-size: var(--auction-slot-size); block-size: var(--auction-slot-size); border: 1px solid var(--line); border-radius: var(--radius-sm); }
.auction-tile.occupied { border-color: var(--accent-dim); background: color-mix(in srgb, var(--accent) 10%, var(--bg)); }
.auction-tile img { inline-size: var(--auction-slot-icon-size); block-size: var(--auction-slot-icon-size); image-rendering: pixelated; }
.auction-tile svg { color: var(--accent); }
.auction-stack-count { position: absolute; inset: auto var(--gap-xs) var(--gap-xs) auto; font: var(--font-small); font-weight: bold; text-shadow: var(--count-shadow); }
.auction-tile.available { background: var(--input); }
.auction-tile.available::after, .auction-tile.unavailable::after { content: ''; background: var(--line); block-size: var(--slot-edge); inline-size: var(--gap-xs); border-radius: var(--radius-sm); }
.auction-tile.unavailable { background: var(--bg); }
.auction-tile.unavailable::after { inline-size: var(--gap-sm); transform: rotate(-45deg); }
.auction-listings { display: grid; }
.auction-listings li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-xs) var(--gap-sm); min-width: 0; padding: var(--gap-xs) 0; border-bottom: 1px solid var(--line); font-size: var(--control-label-size); overflow-wrap: anywhere; }
.auction-listings li:last-child { border-bottom: 0; }
.auction-listings li strong { flex: 1; min-width: 0; }
.auction-price { color: var(--price-listed); }
.auction-meta { grid-column: 1 / -1; display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--gap-xs) var(--gap-lg); padding-top: var(--gap-sm); border-top: 1px solid var(--line); font-size: var(--status-size); }
@container (min-width: 600px) {
	.auction-body.has-listings { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); column-gap: var(--gap); align-items: start; }
	.auction-listings { padding-inline-start: var(--gap); border-inline-start: 1px solid var(--line); }
}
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
.collect-limit { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.sell-buttons { display: grid; grid-template-columns: minmax(0, 1fr); }
.sell-buttons .game-button { justify-self: start; }
.sell-buttons .game-button { min-width: 0; padding-inline: var(--gap-xs); font-size: var(--nav-size); }
.sell-controls { display: flex; flex-direction: column; gap: var(--gap-sm); }
.sell-heading-status { display: flex; align-items: center; gap: var(--gap-sm); }
.sell-view { container-type: inline-size; display: flex; flex-direction: column; gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; width: 100%; }
.sell-setup { flex-basis: 100%; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); align-items: start; }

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
.directive-totals { flex-basis: 100%; display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: var(--gap-xs); padding-top: var(--gap-xs); margin: 0; border-top: 1px solid var(--line); text-align: center; }
.directive-totals dt { color: var(--muted); font-size: var(--status-size); }
.directive-totals dd { text-align: center; font-weight: bold; font-variant-numeric: tabular-nums; }
.sell-inventory { width: min(100%, var(--sell-inventory-width)); max-width: 100%; align-self: center; padding: var(--gap-sm); overflow: hidden; }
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
