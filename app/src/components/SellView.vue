<template>
	<section class="sell-view" aria-label="Auto sell">
		<h1 class="sr-only">Auto Sell</h1>
		<div id="sell-help" class="info-popover sell-help" popover role="note" aria-label="How auto sell works"><p>Each directive matches the item type, name and tooltip. Matching partial stacks are combined before listing. When a directive fills its allocation, it waits for a matching listing to sell. Auto sell runs on the Node server and continues when you refresh or close this page.</p></div>
		<div class="sell-layout">
			<div class="game-panel sell-inventory" :class="{ collapsed: !panel.inventoryOpen }">
				<button type="button" class="text-button inventory-toggle" aria-label="Inventory preview" :aria-expanded="panel.inventoryOpen" aria-controls="sell-inventory-preview" @click="toggleInventory">
					<span v-if="!panel.inventoryOpen">Inventory preview</span><UiIcon name="expand" />
				</button>
				<div id="sell-inventory-preview" class="inventory-preview">
					<section v-if="container" class="sell-container" aria-label="Open container">
						<h2>{{ container.title }}</h2>
						<SlotGrid v-if="containerSlots.length" :items="containerSlots" :icons="icons" label="Container slots" layout disabled :tooltips="false" />
						<div v-if="container.buttons.length" class="sell-menu-buttons">
							<button v-for="button in container.buttons" :key="button.id" type="button" class="game-button" disabled>{{ button.label }}</button>
						</div>
					</section>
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
					<template v-if="container">
						<SlotGrid v-if="playerSlots.length" :items="playerSlots" :icons="icons" label="Player inventory slots" :equipped-index="state.player.selectedSlot" layout disabled :tooltips="false" />
					</template>
					<template v-else>
						<SlotGrid :items="backpack" :icons="icons" label="Live backpack" disabled :tooltips="false" />
						<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Live hotbar" :equipped-index="state.player.selectedSlot" hotbar disabled :tooltips="false" /></div>
					</template>
				</div>
			</div>
			<div class="sell-panels">
				<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
				<section class="dark-panel auction-panel sell-controls" aria-label="Tracked auction slots">
					<header class="auction-header">
						<h2 class="auction-title"><UiIcon name="inventory" />Auction slots</h2>
						<span v-if="run.running" class="state-pill online">Auto sell enabled</span>
						<span v-else class="state-pill muted">Auto sell disabled</span>
						<div class="auction-actions">
							<button v-if="run.running" class="game-button stop-button" aria-pressed="true" @click="$emit('stop')">Stop auto sell</button>
							<button v-else-if="resumeDraft" class="game-button" :disabled="!available || !timingValid || editor.open" title="Continue with the previous totals" @click="$emit('resume')">Resume last run</button>
							<button v-else class="game-button" aria-pressed="false" :disabled="!canStart || editor.open" @click="$emit('start')">
								<span v-if="resumable">Start new run</span>
								<span v-else>Start auto sell</span>
							</button>
							<button type="button" class="text-button auction-toggle" aria-label="Auction slot details" :aria-expanded="panel.open" aria-controls="sell-auction-body" @click="panel.open = !panel.open"><UiIcon name="expand" /></button>
						</div>
					</header>
					<div v-show="panel.open" id="sell-auction-body" class="auction-body">
						<div class="auction-slots">
							<ul v-if="auction" class="auction-grid" aria-label="Slot breakdown">
								<li v-for="(item, index) in auction.items" :key="index" class="auction-tile occupied" :title="item.count + ' ' + item.name">
									<img v-if="icons[item.iconKey]" :src="icons[item.iconKey]" alt="">
									<UiIcon v-else name="inventory" aria-hidden="true" />
									<span v-if="item.count > 1" class="auction-stack-count" aria-hidden="true">{{ item.count }}</span>
									<span class="sr-only">{{ item.count }} {{ item.name }}</span>
								</li>
								<li v-for="index in auction.free" :key="'free-' + index" class="auction-tile available" :class="{ spare: index > allocatedFreeSlots }" :title="index <= allocatedFreeSlots ? 'Available allocated slot' : 'Free unallocated slot'">
									<span v-if="index <= allocatedFreeSlots" class="sr-only">Available allocated slot</span>
									<span v-else class="sr-only">Free unallocated slot</span>
								</li>
								<li v-for="index in unavailableSlots" :key="'unavailable-' + index" class="auction-tile unavailable" title="Unavailable"><span class="sr-only">Unavailable</span></li>
							</ul>
							<p v-else class="muted auction-empty">Refresh auction slots to check Your Items.</p>
							<footer class="auction-footer">
								<div class="auction-summary">
									<button v-if="auctionRows.length" type="button" class="text-button auction-counts" popovertarget="sell-tracked-listings" aria-label="Show tracked listings">
										<span><strong>{{ auction.used }}</strong> listed</span>
										<span>and <strong>{{ auction.free }}</strong> available</span>
									</button>
									<div v-else-if="auction" class="auction-counts">
										<span><strong>{{ auction.used }}</strong> listed</span>
										<span>and <strong>{{ auction.free }}</strong> available</span>
									</div>
									<p class="auction-allocation muted">{{ allocated }} / {{ config.settings.total }} slots allocated</p>
								</div>
								<button type="button" class="text-button auction-refresh" aria-label="Refresh auction slots" :title="typeof run.refreshingAuction === 'boolean' ? 'Refresh auction slots' : 'Refresh requires the updated server'" :aria-busy="run.refreshingAuction || run.phase === 'checking-auction'" :disabled="!canRefresh" @click="$emit('refresh-auction')"><UiIcon name="refresh" /></button>
							</footer>
						</div>
						<div class="auction-activity">
							<div v-if="currentDirective || run.activity?.length || run.listed" class="current-directive">
								<div v-if="currentDirective" class="sell-target">
									<img v-if="currentDirective.icon" :src="currentDirective.icon" alt="">
									<UiIcon v-else name="inventory" />
									<div class="target-details">
										<strong :title="currentDirective.item.selection.name">{{ currentDirective.item.form.stackSize }} {{ currentDirective.item.selection.name }}</strong>
										<p><span class="auction-price">{{ salePrice(currentDirective.item.form) }}</span> per stack &middot; {{ currentDirective.item.slots }} allocated</p>
									</div>
								</div>
								<SellActivityTimeline :key="run.id" :activity="run.activity" :directives="run.directives" :slot="run.slot" :listed="run.listed" :counting-down="showCountdown" />
							</div>
							<footer class="auction-footer sell-status">
								<div class="sell-phase" role="status" :tabindex="run.phase === 'error' ? 0 : undefined">
									<strong v-if="run.running && run.countdown?.kind === 'purchase'">Purchase received. Waiting to relist.</strong>
									<strong v-else-if="run.refreshingAuction && !run.running">Checking Your Items</strong>
									<strong v-else-if="run.auctionError" class="error">{{ run.auctionError }}</strong>
									<strong v-else-if="run.phase.startsWith('orders-')">Collecting delivered orders</strong>
									<strong v-else-if="run.phase === 'checking-auction'">Checking Your Items</strong>
									<strong v-else-if="run.phase === 'idle'">Ready to start auto sell.</strong>
									<strong v-else-if="run.refreshingAuction">Auction refresh queued</strong>
									<strong v-else-if="run.phase === 'opening'">Opening inventory</strong>
									<strong v-else-if="run.phase === 'closing'">Closing inventory</strong>
									<strong v-else-if="run.phase === 'combining'">Combining partial stacks</strong>
									<strong v-else-if="run.phase === 'packing' || run.phase === 'selecting'">Preparing hotbar slot {{ run.slot + 1 }}</strong>
									<strong v-else-if="run.phase === 'listing' || run.phase === 'awaiting'">Listing stack from slot {{ run.slot + 1 }}</strong>
									<strong v-else-if="run.phase === 'full'" class="sale-wait"><UiIcon name="hourglass" /><span>Auction house full. Waiting for a sale.</span></strong>
									<strong v-else-if="run.phase === 'waiting-slots'" class="sale-wait"><UiIcon name="hourglass" /><span v-if="waitingThreshold === 1">Waiting for a sale to free an allocated slot.</span><span v-else>Waiting for {{ waitingThreshold }} allocated slots to free up.</span></strong>
									<strong v-else-if="run.phase === 'complete'">Completed enabled directives.</strong>
									<strong v-else-if="resumable && !resumeDraft && carried?.count">Place the held stack before starting a new run.</strong>
									<strong v-else-if="run.phase === 'stopped' && resumeDraft">Auto sell stopped. Edit the sale to start a new run.</strong>
									<strong v-else-if="run.phase === 'stopped'">Auto sell stopped. A new run will use your edits.</strong>
									<strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong>
									<strong v-else-if="run.running">Preparing to sell</strong>
								</div>
								<JobCountdown v-if="showCountdown" :run="run" label="Auto sell countdown" compact />
							</footer>
						</div>
					</div>
					<ul v-if="auctionRows.length" id="sell-tracked-listings" class="info-popover auction-listings" popover aria-label="Tracked listings">
						<li v-for="row in auctionRows" :key="row.key">
							<strong>{{ row.count }} {{ row.name }}</strong>
							<span v-if="row.slots > 1" class="muted">{{ row.slots }} listings</span>
							<span v-if="row.price != null" class="auction-price">{{ money(row.price) }}</span>
						</li>
					</ul>
				</section>
				<div class="directive-list">
					<div class="panel-heading directive-heading">
						<h2>Sell directives</h2>
						<div class="directive-heading-actions">
							<button type="button" class="game-button" :disabled="locked || allocated >= config.settings.total" @click="openEditor()">Add item to sell</button>
							<button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button>
						</div>
					</div>
					<p v-if="!locked && !editor.open && allocated >= config.settings.total" class="muted">All auction slots are allocated. Reduce an allocation or increase the total to add another item.</p>
					<p v-if="!config.directives.length && !editor.open" class="muted">Add an item from your inventory to set its price and slot allocation.</p>
					<div v-if="cards.length" class="directive-grid">
						<article v-for="{ item, stats, matching, active, icon } in cards" :key="item.id" class="dark-panel directive-card" :class="{ inactive: !item.enabled, active, waiting: run.running && item.enabled && stats?.phase === 'waiting' }" :aria-current="active ? 'true' : undefined">
							<div class="sell-target">
								<img v-if="icon" :src="icon" alt="">
								<UiIcon v-else name="inventory" />
								<div class="target-details">
									<h3 :title="item.selection.name">{{ item.form.stackSize }} {{ item.selection.name }}</h3>
									<p><strong class="auction-price">{{ salePrice(item.form) }}</strong> per stack</p>
								</div>
							</div>
							<dl class="directive-totals">
								<div><dt>Stacks listed</dt><dd>{{ stats?.listed ?? 0 }}</dd></div>
								<div><dt>Items collected</dt><dd>{{ stats?.collected ?? 0 }}</dd></div>
								<div><dt>Matching stacks</dt><dd>{{ matching }}</dd></div>
								<div v-if="stats"><dt>Slots used</dt><dd>{{ stats.occupied }} / {{ item.slots }}</dd></div>
								<div v-else><dt>Slots allocated</dt><dd>{{ item.slots }}</dd></div>
							</dl>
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
								<p v-else-if="item.enabled && run.running && stats.phase === 'waiting'" class="directive-status muted">
									<template v-if="(item.relistThreshold ?? defaultRelistThreshold(item.slots)) === 1">Waiting for an auction slot</template>
									<template v-else>Waiting for {{ item.relistThreshold ?? defaultRelistThreshold(item.slots) }} free slots</template>
								</p>
							</template>
							<footer class="directive-actions">
								<label><input type="checkbox" role="switch" :aria-label="'Enable ' + item.selection.name" :checked="item.enabled" :disabled="run.starting || (run.refreshingAuction && !run.running) || editor.open" @change="toggle(item, $event)"><span v-if="item.enabled">Enabled</span><span v-else>Disabled</span></label>
								<button type="button" class="game-button compact-button" :aria-label="'Edit ' + item.selection.name" :disabled="locked" @click="openEditor(item)">Edit</button>
								<button type="button" class="game-button compact-button" :aria-label="'Delete ' + item.selection.name" :disabled="locked || editor.open" @click="$emit('update:directives', config.directives.filter(directive => directive.id !== item.id))">Delete</button>
							</footer>
						</article>
					</div>
				</div>
				<p class="muted"><button type="button" class="text-button" @click="$emit('open-control-panel')">Change sell delays in Control Panel</button></p>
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
				</fieldset></details>
			</div>
		</div>
		<dialog ref="editor-dialog" class="dark-panel sell-setup" aria-labelledby="sell-editor-title" @close="editor.open = false">
			<h2 v-if="editor.id" id="sell-editor-title">Edit sell directive</h2>
			<h2 v-else id="sell-editor-title">Add sell directive</h2>
			<section class="game-panel sell-picker" aria-label="Pick an item">
				<h3>Pick an item</h3>
				<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="locked" :selected="selectedSlot" local-tooltip @select="select" />
				<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="locked" :selected="selectedSlot" hotbar local-tooltip @select="select" /></div>
			</section>
			<form class="sell-form" @submit.prevent="saveDirective">
				<div class="sale-fields">
					<label for="sell-stack">Stack</label>
					<input id="sell-stack" type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="locked" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)">
					<label for="sell-price">Price <span>$</span></label>
					<input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="locked" @input="update('price', $event.target.value)">
					<label for="sell-slots">Auction slots</label>
					<input id="sell-slots" type="number" min="1" :max="slotLimit" step="1" :value="editor.slots" :disabled="locked" required @input="updateAllocation($event.target.valueAsNumber)">
					<label for="sell-relist">Free slots to relist</label>
					<select id="sell-relist" v-model="editor.relistThreshold" :disabled="locked">
						<option :value="null">Half ({{ defaultRelistThreshold(editorSlots) }})</option>
						<option v-for="slots in editorSlots" :key="slots" :value="slots">{{ slots }}</option>
					</select>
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
							<img v-if="editorIcon" :src="editorIcon" alt="">
							<UiIcon v-else name="inventory" />
							<div class="target-details">
								<strong :title="selected.name">{{ form.stackSize }} {{ selected.name }}</strong>
								<p>{{ matchingCount }} matching stacks</p>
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
					<button type="button" class="game-button" @click="editorDialog.close()">Cancel</button>
				</div>
				<p v-if="duplicate" class="error sell-section">A directive already sells this item.</p>
			</form>
			<div class="command-preview"><template v-if="pricing.value && selected">Command per stack: <code>/ah sell {{ formatAuctionPrice(pricing.value.listed) }}</code></template></div>
		</dialog>
	</section>
</template>
<script setup>
import { computed, reactive, useTemplateRef } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';
import JobCountdown from './JobCountdown.vue';
import SellActivityTimeline from './SellActivityTimeline.vue';
import SlotGrid from './SlotGrid.vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, defaultRelistThreshold, defaultSellForm, formatAuctionPrice, matchesAuctionItem, sameAuctionItem, validateAuctionSlots } from '../../../shared/auction.js';
import { supportsBridge } from '../../../shared/bridge.js';
import { createRequestId } from '../request-id.js';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, config: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean, canRefreshAuction: Boolean });
const emit = defineEmits(['start', 'stop', 'resume', 'toggle', 'settings-toggle', 'update:settings', 'update:directives', 'open-control-panel', 'refresh-auction']);
const editorDialog = useTemplateRef('editor-dialog');
const inventoryPreferenceKey = `${__APP_SLUG_NAME__}:sell-inventory-open`;
const panel = reactive({ open: true, inventoryOpen: false });
try { panel.inventoryOpen = localStorage.getItem(inventoryPreferenceKey) === 'true'; } catch { }

function toggleInventory() {
	panel.inventoryOpen = !panel.inventoryOpen;
	try { localStorage.setItem(inventoryPreferenceKey, String(panel.inventoryOpen)); } catch { }
}
const editor = reactive({ open: false, id: null, selection: null, icon: '', slots: 1, relistThreshold: null, form: { ...defaultSellForm } });
const selected = computed(() => editor.selection);
const editorIcon = computed(() => selected.value ? directiveIcon(selected.value, editor.icon) : '');
const form = computed(() => editor.form);
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
const settingsValid = computed(() => { try { validateAuctionSlots(props.config.settings); return true; } catch { return false; } });
const allocated = computed(() => props.config.directives.reduce((total, item) => total + item.slots, 0));
const slotLimit = computed(() => Math.max(0, props.config.settings.total - allocated.value + (props.config.directives.find(item => item.id === editor.id)?.slots || 0)));
const editorSlots = computed(() => Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= slotLimit.value ? editor.slots : 1);
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const container = computed(() => {
	const screen = props.state.screen;
	return screen?.interactive && !screen.inventory ? screen : null;
});
const containerSlots = computed(() => container.value?.slots.filter(item => !item.playerInventory) ?? []);
const playerSlots = computed(() => container.value?.slots.filter(item => item.playerInventory) ?? []);
const carried = computed(() => props.state.screen?.carried);
const auction = computed(() => props.run.auction && props.run.auction.session === props.state.session ? props.run.auction : null);
const allocatedFreeSlots = computed(() => {
	if (!auction.value) return 0;
	const listings = auction.value.items;
	const hasListingIdentity = !listings.length || Object.hasOwn(listings[0], 'itemId');
	return props.config.directives.reduce((total, item) => {
		const occupied = hasListingIdentity ? listings.filter(listing => sameAuctionItem(listing, item.selection)).length
			: props.run.directiveStatus?.[item.id]?.occupied ?? 0;
		return total + Math.max(0, item.slots - occupied);
	}, 0);
});
const unavailableSlots = computed(() => auction.value ? Math.max(0, auction.value.total - auction.value.used - auction.value.free) : 0);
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
const locked = computed(() => props.run.running || props.run.starting || props.run.refreshingAuction);
const canRefresh = computed(() => props.canRefreshAuction && supported.value && !editor.open && !carried.value?.count && !props.run.refreshingAuction && props.run.phase !== 'checking-auction' && (props.run.running || settingsValid.value && timingValid.value));
const selectedSlot = computed(() => editor.open ? selected.value?.slot ?? selected.value?.index : -1);
const target = computed(() => selected.value ? { ...selected.value, count: form.value.stackSize } : null);
const matchingCount = computed(() => Number.isInteger(target.value?.count) && target.value.count > 0 ? countAuctionStacks(props.state.inventory, target.value) : 0);
const cards = computed(() => props.config.directives.map(item => {
	const previous = props.run.directives?.find(directive => directive.id === item.id);
	const stats = props.run.session === props.state.session && previous && sameAuctionItem(item.selection, previous.selection) ? props.run.directiveStatus?.[item.id] : undefined;
	const matching = props.run.running && stats ? stats.remaining : countAuctionStacks(props.state.inventory, { ...item.selection, count: item.form.stackSize });
	return { item, stats, matching, icon: directiveIcon(item.selection, item.icon), active: item.enabled && props.run.running && props.run.activeDirectiveId === item.id };
}));
const currentDirective = computed(() => {
	if (!props.run.running || ['complete', 'error', 'stopped'].includes(props.run.phase)) return null;
	const pending = cards.value.filter(({ item, stats }) => item.enabled && stats?.phase !== 'complete');
	return pending.find(({ item, active }) => active || item.id === props.run.activityDirectiveId)
		|| pending.find(({ stats }) => stats?.phase === 'waiting') || pending[0];
});
const waitingThreshold = computed(() => {
	const item = currentDirective.value?.item;
	return item ? item.relistThreshold ?? defaultRelistThreshold(item.slots) : 1;
});
const resumable = computed(() => !locked.value && props.run.id && props.run.session === props.state.session && ['stopped', 'error'].includes(props.run.phase));
const resumeDraft = computed(() => {
	const previous = props.run.directives;
	return resumable.value && previous?.length === props.config.directives.length && previous.some(item => item.enabled)
		&& Object.keys(props.config.settings).every(key => props.config.settings[key] === props.run.settings[key])
		&& props.config.directives.every((item, index) => {
			const saved = previous[index];
			return item.id === saved.id && item.enabled === saved.enabled && item.slots === saved.slots && sameAuctionItem(item.selection, saved.selection)
				&& (item.relistThreshold ?? null) === (saved.relistThreshold ?? null)
				&& Object.keys(defaultSellForm).every(key => item.form[key] === saved.form[key]);
		});
});
const showCountdown = computed(() => Boolean(props.run.running && props.run.countdown && (props.run.countdown.kind === 'purchase' || props.run.countdown.durationMs >= 1000)));
const supported = computed(() => supportsBridge(props.state, ['container-input', 'command', 'select-hotbar', 'open-inventory', 'close-screen']));
const pricing = computed(() => { try { return { value: calculateAuctionPrice(form.value.price, form.value.tax, form.value.basis) }; } catch (error) { return { value: null, error: error.message }; } });
const duplicate = computed(() => selected.value && props.config.directives.some(item => item.id !== editor.id && sameAuctionItem(item.selection, selected.value)));
const canSave = computed(() => selected.value && !locked.value && !duplicate.value && pricing.value.value
	&& Number.isInteger(form.value.stackSize) && form.value.stackSize >= 1 && form.value.stackSize <= selected.value.maxStackSize
	&& Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= slotLimit.value
	&& (editor.relistThreshold === null || editor.relistThreshold <= editor.slots));
const canStart = computed(() => (props.enabled || (props.available && resumable.value)) && !locked.value
	&& cards.value.some(({ item, matching }) => item.enabled && (matching || item.form.autoCollect))
	&& !carried.value?.count && supported.value && timingValid.value && settingsValid.value && allocated.value <= props.config.settings.total);
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) { return '$' + formatter.format(value); }
function salePrice(form) { return money(calculateAuctionPrice(form.price, form.tax, form.basis).listed); }
function directiveIcon(selection, savedIcon) {
	const liveIcon = props.icons[selection.iconKey];
	if (liveIcon) return liveIcon;
	const matchingStack = props.state.inventory.find(item => props.icons[item.iconKey] && matchesAuctionItem(item, selection));
	return matchingStack ? props.icons[matchingStack.iconKey] : savedIcon;
}
function update(field, value) { editor.form[field] = value; }
function updateAllocation(slots) {
	editor.slots = slots;
	if (Number.isInteger(slots) && slots >= 1 && editor.relistThreshold > slots) editor.relistThreshold = slots;
}
function updateSettings(field, value) { emit('update:settings', { ...props.config.settings, [field]: value }); }
function select(item) {
	if (!editor.open || locked.value || (item && !item.count)) return;
	editor.selection = item;
	editor.icon = '';
	if (item) editor.form.stackSize = item.count;
}
function openEditor(item) {
	Object.assign(editor, { open: true, id: item?.id ?? null, selection: item?.selection ?? null, icon: item?.icon ?? '', slots: item?.slots ?? 1, relistThreshold: item?.relistThreshold ?? null, form: { ...defaultSellForm, ...item?.form } });
	editorDialog.value.showModal();
}
function saveDirective() {
	if (!canSave.value) return;
	const previous = props.config.directives.find(item => item.id === editor.id);
	const directive = { id: editor.id || createRequestId(), enabled: previous?.enabled ?? true, selection: editor.selection, icon: editorIcon.value, slots: editor.slots, relistThreshold: editor.relistThreshold, form: editor.form };
	emit('update:directives', previous ? props.config.directives.map(item => item === previous ? directive : item) : [...props.config.directives, directive]);
	editorDialog.value.close();
}
function toggle(item, event) {
	const enabled = event.target.checked;
	event.target.checked = item.enabled;
	emit('toggle', { id: item.id, enabled });
}
</script>
<style scoped>
.directive-list, .auction-fields { display: grid; gap: var(--gap-sm); }
.directive-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--sell-card-width)), 1fr)); gap: var(--gap-sm); }
.directive-card { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
.directive-card > .directive-actions { margin-top: auto; border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.directive-card .directive-actions label { margin-inline-end: auto; }
.directive-card.active { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent); }
.directive-card.waiting { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent-dim); }
.directive-card.inactive { background: var(--bg); }
.directive-card.inactive > .sell-target, .directive-card.inactive .directive-totals { opacity: var(--sell-disabled-opacity); }
.directive-card > .sell-target { min-width: 0; border: 0; background: none; min-height: 0; padding: 0; }
.directive-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.directive-actions label { display: flex; align-items: center; gap: var(--gap-xs); }
.directive-actions label input { width: auto; min-height: 0; }
.directive-status { font-size: var(--control-label-size); }
.directive-completed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.sell-settings fieldset + fieldset { margin-top: var(--gap); }
.auction-fields input[type="number"] { max-width: var(--tax-input-width); }
.sell-view .auction-panel { padding: 0; border: 1px solid var(--line); border-radius: var(--gap-sm); }
.auction-header { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-xs) var(--gap-sm); min-height: var(--touch); padding: var(--gap-xs) var(--gap-sm) var(--gap-xs) var(--gap); }
.auction-title { display: flex; align-items: center; gap: var(--gap-sm); }
.auction-title svg { color: var(--accent); }
.auction-actions { display: flex; align-items: center; gap: var(--gap-xs); margin-inline-start: auto; }
.auction-actions .game-button, .auction-toggle, .auction-refresh { min-height: var(--auction-control-size); padding: var(--gap-xs); }
.auction-actions .game-button { font-size: var(--nav-size); }
.auction-actions .stop-button:hover { background: var(--danger); color: var(--white); }
.auction-toggle[aria-expanded='false'] svg { transform: rotate(-90deg); }
.auction-body { display: grid; gap: var(--gap-sm); padding: var(--gap-sm); border-top: 1px solid var(--line); }
.auction-slots, .auction-activity { display: flex; flex-direction: column; gap: var(--gap-sm); min-width: 0; }
.auction-slots { padding-inline: var(--gap-sm); }
.auction-grid { display: grid; grid-template-columns: repeat(6, minmax(0, var(--auction-slot-size))); gap: var(--gap-xs); list-style: none; padding: 0; margin: 0; }
.auction-tile { position: relative; display: grid; place-items: center; aspect-ratio: 1; border: 1px solid var(--line); border-radius: var(--radius-sm); }
.auction-tile.occupied { border-color: var(--accent); background: var(--bg); }
.auction-tile img { inline-size: var(--auction-slot-icon-size); block-size: var(--auction-slot-icon-size); max-inline-size: 100%; object-fit: contain; image-rendering: pixelated; filter: brightness(var(--auction-item-brightness)); }
.auction-tile svg { color: var(--accent); }
.auction-stack-count { position: absolute; inset: auto var(--gap-xs) var(--radius-sm) auto; font: var(--font-small); font-weight: bold; text-shadow: var(--count-shadow); }
.auction-tile.available, .auction-tile.unavailable { background: var(--dark-border); }
.auction-tile.available { color: var(--online); border-color: currentColor; border-style: dashed; }
.auction-tile.available.spare { color: var(--auction-spare-color); border-style: solid; }
.auction-tile.available::after, .auction-tile.unavailable::after { content: ''; background: var(--line); block-size: var(--slot-edge); inline-size: var(--gap-xs); border-radius: var(--radius-sm); }
.auction-tile.available::after { background: currentColor; }
.auction-footer { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-xs); min-height: var(--auction-footer-height); margin-top: auto; border-top: 1px solid var(--line); padding-top: var(--gap-xs); }
.auction-counts { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); color: var(--muted); font-size: var(--status-size); min-height: 0; padding: var(--gap-xs); }
.auction-allocation { padding-inline: var(--gap-xs); font-size: var(--status-size); }
.auction-counts strong { color: var(--text); font-variant-numeric: tabular-nums; }
.auction-refresh { margin-inline-start: auto; border: 1px solid var(--line); }
.auction-empty { padding-block: var(--gap-sm); font-size: var(--control-label-size); }
.auction-listings { list-style: none; }
.auction-listings li { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); padding-block: var(--gap-xs); overflow-wrap: anywhere; }
.auction-listings li + li { border-top: 1px solid var(--line); }
.auction-price { color: var(--price-listed); }
.auction-activity { border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.current-directive { display: grid; gap: var(--gap-sm); align-content: start; }
.current-directive .sell-target { max-width: 100%; min-height: 0; border: 0; background: none; }
.sell-target img { image-rendering: pixelated; }
.sell-target svg { padding: var(--gap-xs); color: var(--muted); }
.current-directive .target-details > * { white-space: normal; overflow-wrap: anywhere; }
@container (min-width: 600px) {
	.auction-body { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); min-block-size: var(--auction-body-height); }
	.auction-activity { border-top: 0; border-inline-start: 1px solid var(--line); padding: var(--radius-sm) 0 0 var(--gap-sm); }
	.current-directive { padding-inline: var(--gap-xl) var(--gap-sm); }
}
.sell-settings summary { cursor: pointer; }
.sell-settings[open] summary { margin-bottom: var(--gap); }
.auto-collect { display: flex; align-items: center; gap: var(--gap-sm); }
.auto-collect input { width: auto; min-height: 0; }
.sell-section { grid-column: 1 / -1; display: grid; gap: var(--gap-sm); border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.sell-section.directive-actions { display: flex; }
.sell-section h2 { font-size: var(--control-label-size); }
.collect-limit { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.sell-view { container: sell-view / inline-size; width: 100%; }
.sell-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; }
.sell-panels { container-type: inline-size; display: grid; gap: var(--panel-gap); min-width: 0; }
@container sell-view (min-width: 900px) {
	.sell-layout { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); grid-template-areas: 'panels inventory'; align-items: start; max-width: calc(var(--sell-content-width) + var(--sell-inventory-width) + var(--panel-gap)); }
	.sell-panels { grid-area: panels; }
	.sell-layout .sell-inventory { --inventory-toggle-space: 0px; grid-area: inventory; align-self: start; }
	.sell-layout .sell-inventory.collapsed { padding-block: var(--gap-sm); }
	.sell-layout .inventory-toggle { display: none; }
	.sell-layout .collapsed .inventory-preview { display: block; }
}
.sell-setup { position: fixed; inset: 0; margin: auto; width: min(var(--sell-editor-width), calc(100% - 2 * var(--gap))); max-height: calc(100dvh - 2 * var(--gap)); overflow-y: auto; color: var(--text); container-type: inline-size; }
.sell-setup[open] { display: grid; gap: var(--gap); }
.sell-setup::backdrop { background: var(--modal-backdrop); }
.sell-picker { width: min(100%, var(--sell-inventory-width)); justify-self: center; padding: var(--gap-sm); }
.sell-picker h3 { margin-bottom: var(--gap-sm); }
.sell-container { display: grid; gap: var(--gap-sm); margin-bottom: var(--gap-sm); }
.sell-menu-buttons { display: flex; flex-wrap: wrap; gap: var(--gap-xs); }

.sell-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
.sale-fields { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.sale-fields > label { display: flex; gap: var(--gap-sm); }
.price-basis { grid-column: 2; }
.sell-summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-sm); min-width: 0; }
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
.sell-target img, .sell-target svg { width: var(--cursor-size); height: var(--cursor-size); flex: none; }
.target-details { min-width: 0; }
.target-details > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clear-target { flex: none; margin-inline-start: auto; padding-inline: var(--gap-xs); }
.clear-target svg { width: var(--icon-size); height: var(--icon-size); padding: 0; }
.sell-target p, .command-preview { font-size: var(--control-label-size); color: var(--muted); }
.command-preview { min-block-size: 1lh; }
.command-preview code { color: var(--accent); }
.sell-status { padding-inline: var(--gap-sm); font-size: var(--control-label-size); }
.sell-phase { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--accent); }
.sale-wait { display: flex; align-items: center; gap: var(--gap-xs); }
.directive-totals { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap-xs) var(--gap-sm); margin: 0; color: var(--muted); font-size: var(--status-size); }
.directive-totals > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--gap-xs); }
.directive-totals dd { font-variant-numeric: tabular-nums; white-space: nowrap; }
.sell-inventory { --inventory-toggle-space: calc(var(--touch) + var(--gap-xs)); position: relative; width: min(100%, var(--sell-inventory-width)); max-width: 100%; justify-self: center; padding: var(--gap-sm); overflow: hidden; }
.inventory-toggle { position: absolute; inset-block-start: var(--gap-sm); inset-inline-end: var(--gap-sm); width: var(--touch); min-height: var(--cursor-size); padding: 0; }
.sell-inventory.collapsed { padding-block: var(--radius-sm); }
.collapsed .inventory-toggle { position: static; width: 100%; min-height: var(--gap-lg); justify-content: space-between; padding-inline: var(--gap-xs); }
.inventory-toggle[aria-expanded='true'] svg { transform: rotate(180deg); }
.collapsed .inventory-preview { display: none; }
.inventory-preview > .inventory-heading:first-child, .sell-container > h2 { padding-inline-end: var(--inventory-toggle-space); }
.sell-container > h2 { min-width: 0; overflow-wrap: anywhere; display: flex; align-items: center; min-height: var(--cursor-size); }
.directive-heading { flex-wrap: wrap; }
.directive-heading-actions { display: flex; align-items: center; gap: var(--gap-xs); margin-inline-start: auto; }
.sell-info { anchor-name: --sell-help; }
.sell-help p + p { margin-top: var(--gap-sm); }
@supports (top: anchor(bottom)) { .sell-help { position-anchor: --sell-help; inset: auto; top: anchor(bottom); right: anchor(right); margin-top: var(--gap-xs); } }
.inventory-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-sm); min-height: var(--cursor-size); margin-bottom: var(--gap-sm); }
.carried-stack { flex: none; position: relative; display: flex; align-items: flex-end; padding-inline-start: var(--gap-sm); color: var(--white); }
.held-item { container-type: inline-size; position: relative; display: grid; place-items: center; width: var(--cursor-size); height: var(--cursor-size); }
.held-item img { width: var(--slot-icon-size); height: var(--slot-icon-size); object-fit: contain; }
.stack-count { position: absolute; inset-inline-end: 0; bottom: 0; font: var(--font-count); font-size: var(--slot-count-size); text-shadow: var(--count-shadow); }
.stack-pointer { position: absolute; inset-inline-start: 0; bottom: 0; z-index: 1; filter: drop-shadow(var(--count-shadow)); }
.sell-hotbar { margin-top: var(--gap-sm); }
@container (max-width: 540px) { .sell-form { grid-template-columns: minmax(0, 1fr); } }
</style>
