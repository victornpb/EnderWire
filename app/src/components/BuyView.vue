<template>
	<section class="dark-panel buy-view" aria-labelledby="buy-title" data-local-keys>
		<div class="panel-heading"><h1 id="buy-title">Buy Auction</h1><button v-if="page !== null" class="game-button" type="button" :disabled="!enabled" @click="$emit('close')">Close auction</button></div>
		<form class="buy-search" @submit.prevent="search">
			<label>Item name <input v-model="filters.query" type="search" maxlength="80" placeholder="Search DonutSMP auction" required></label>
			<button class="game-button" :disabled="!enabled || !filters.query.trim()">Search</button>
		</form>
		<template v-if="page !== null">
			<div class="buy-filters" role="group" aria-label="Listing filters">
				<div class="filter-toolbar">
					<button class="filter-button" type="button" :aria-expanded="filters.panel === 'types'" aria-controls="auction-item-types" @click="togglePanel('types')">Item type</button>
					<button v-if="enchantmentOptions.length" class="filter-button" type="button" :aria-expanded="filters.panel === 'enchantments'" aria-controls="auction-enchantments" @click="togglePanel('enchantments')">Enchantments</button>
					<button class="filter-button" type="button" :aria-expanded="filters.panel === 'more'" aria-controls="auction-more-filters" @click="togglePanel('more')">More filters</button>
					<label class="filter-sort">Sort <select v-model="filters.sort" aria-label="Sort"><option value="slot">Auction order</option><option value="price">Lowest price</option><option value="unitPrice">Lowest per item</option><option value="stackPrice">Lowest per stack</option><option value="lowest-durability">Lowest durability</option><option value="highest-durability">Highest durability</option><option value="shortest">Shortest self-destruct time</option><option value="longest">Longest self-destruct time</option></select></label>
				</div>
				<div v-if="activeFilters" class="filter-selection">
					<button v-if="filters.itemType" class="filter-chip" type="button" :aria-label="'Remove item type ' + filters.itemType.name" @click="filters.itemType = null">{{ filters.itemType.name }} &times;</button>
					<button v-for="option in filters.enchantments" :key="option" class="filter-chip" type="button" :aria-label="'Remove ' + option" @click="toggleEnchantment(option)">{{ option }} &times;</button>
					<button v-if="hasMoreFilters" class="filter-chip more-chip" type="button" @click="togglePanel('more')">Range, size or shulker filters</button>
					<button class="filter-clear" type="button" @click="clearFilters">Clear filters</button>
				</div>
				<div v-show="filters.panel === 'types'" id="auction-item-types" class="filter-panel">
					<input v-model="filters.typeSearch" type="search" aria-label="Find item types" placeholder="Find an item type">
					<div class="filter-options">
						<button class="filter-button" type="button" :aria-pressed="filters.itemType === null" @click="selectType(null)">All items</button>
						<button v-for="type in visibleItemTypes" :key="type.id" class="filter-button" type="button" :aria-pressed="filters.itemType?.id === type.id" @click="selectType(type)">{{ type.name }} <small>{{ type.count }}</small></button>
					</div>
					<p v-if="!visibleItemTypes.length" class="buy-empty">No matching item types on this page.</p>
				</div>
				<div v-show="filters.panel === 'enchantments'" id="auction-enchantments" class="filter-panel">
					<input v-model="filters.enchantmentSearch" type="search" aria-label="Find enchantments" placeholder="Find an enchantment">
					<div class="filter-options">
						<button v-for="option in visibleEnchantments" :key="option" class="filter-button" type="button" :aria-pressed="filters.enchantments.includes(option)" @click="toggleEnchantment(option)">{{ option }}</button>
					</div>
					<p v-if="visibleEnchantments.length" class="buy-empty">Listings must match every selected enchantment.</p>
					<p v-else class="buy-empty">No matching enchantments on this page.</p>
				</div>
				<div v-show="filters.panel === 'more'" id="auction-more-filters" class="filter-panel">
					<div class="filter-ranges">
						<label>Stack size <input v-model.number="filters.quantity" class="buy-quantity" type="number" min="1" max="99" step="1" placeholder="Any"></label>
						<label><input v-model="filters.shulkers" type="checkbox"> Exclude shulkers</label>
					</div>
					<div class="filter-ranges">
					<fieldset class="buy-filter-group">
						<legend>Durability (%)</legend>
						<label>Min <input v-model.number="filters.minDurability" class="buy-quantity" aria-label="Minimum durability percent" type="number" min="0" max="100" step="any" placeholder="Any"></label>
						<label>Max <input v-model.number="filters.maxDurability" class="buy-quantity" aria-label="Maximum durability percent" type="number" min="0" max="100" step="any" placeholder="Any"></label>
					</fieldset>
					<fieldset class="buy-filter-group">
						<legend>Self-destruct (hours)</legend>
						<label>Min <input v-model.number="filters.minHours" class="buy-quantity" aria-label="Minimum self-destruct hours" type="number" min="0" step="any" placeholder="Any"></label>
						<label>Max <input v-model.number="filters.maxHours" class="buy-quantity" aria-label="Maximum self-destruct hours" type="number" min="0" step="any" placeholder="Any"></label>
					</fieldset>
					</div>
					<div class="filter-ranges filter-display">
						<label>Filtered listings <select v-model="filters.visibility" aria-label="Filtered listings"><option value="hide">Hide</option><option value="dim">Dim</option></select></label>
						<label>Durability display <select v-model="filters.durabilityDisplay" aria-label="Durability display" @change="saveDurabilityDisplay"><option value="percent">Percentage</option><option value="points">Remaining / max</option><option value="both">Both</option></select></label>
					</div>
				</div>
			</div>
			<div class="buy-pagination">
				<p role="status">Page {{ page }} &middot; {{ matchingCount }} of {{ listings.length }} match</p>
				<button class="game-button" :disabled="!canClick || !previous" @click="$emit('click-slot', previous)">Previous page</button>
				<button class="game-button" :disabled="!canClick || !next" @click="$emit('click-slot', next)">Next page</button>
			</div>
			<div v-if="rows.length" class="buy-table-scroll" tabindex="0" aria-label="Scroll auction listings">
				<table class="buy-table" role="table" aria-label="Auction listings">
					<thead role="rowgroup"><tr role="row"><th scope="col">Qty</th><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Per item</th><th scope="col">Per stack</th><th scope="col">Enchantments</th><th scope="col">Durability</th><th v-if="showSelfDestruct" scope="col">Self-destruct</th><th scope="col" aria-label="Action"></th></tr></thead>
					<tbody role="rowgroup">
						<tr v-for="row in rows" :key="row.key" role="row" :class="{ dimmed: row.filtered }">
							<td role="cell" class="buy-number">{{ row.quantity }}</td>
							<th scope="row" role="rowheader" class="buy-item">
								<div class="buy-item-label" :title="row.tooltip">
									<span class="item-slot buy-icon"><img v-if="icons[row.iconKey]" :src="icons[row.iconKey]" alt=""></span>
									<strong>{{ row.name }}</strong>
								</div>
							</th>
							<td role="cell" class="buy-number buy-price">${{ row.rawPrice }}</td>
							<td role="cell" class="buy-number"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.unitPrice) }}</td>
							<td role="cell" class="buy-number"><template v-if="row.stackPrice !== null"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.stackPrice) }} <small>({{ row.stackSize }})</small></template><span v-else>&mdash;</span></td>
							<td role="cell"><span v-if="row.enchantments.length">{{ row.enchantments.join(', ') }}</span><span v-else>&mdash;</span></td>
							<td role="cell">
								<div v-if="row.durability" class="durability">
									<meter :value="row.durability.remaining" :max="row.durability.max" :low="row.durability.max * 0.25" :high="row.durability.max * 0.5" :optimum="row.durability.max" aria-label="Remaining durability"></meter>
									<span v-if="filters.durabilityDisplay === 'percent'">{{ percent.format(row.durability.percent) }}</span>
									<span v-else-if="filters.durabilityDisplay === 'points'">{{ row.durability.remaining }} / {{ row.durability.max }}</span>
									<span v-else>{{ percent.format(row.durability.percent) }} ({{ row.durability.remaining }} / {{ row.durability.max }})</span>
								</div>
								<span v-else>&mdash;</span>
							</td>
							<td v-if="showSelfDestruct" role="cell"><span v-if="row.selfDestruct">{{ row.selfDestruct.label }}</span><span v-else>&mdash;</span></td>
							<td role="cell" class="buy-action"><button class="game-button" :aria-label="'Buy ' + row.name" :disabled="!canClick" @click="$emit('click-slot', row.selection)">Buy</button></td>
						</tr>
					</tbody>
				</table>
			</div>
			<p v-else-if="listings.length" class="buy-empty">No listings match these filters.</p>
			<p v-else class="buy-empty">No listings with a readable price on this page.</p>
		</template>
		<p v-else class="buy-empty">Search for an item to open the live auction.</p>
	</section>
</template>

<script setup>
import { computed, reactive } from 'vue';
import { auctionEnchantments, auctionPage, readAuctionListing } from '../../../shared/market.js';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, enabled: Boolean });
const emit = defineEmits(['search', 'click-slot', 'close']);

const durabilityKey = `${__APP_SLUG_NAME__}:auction-durability-display`;
let durabilityDisplay = 'percent';
try {
	const saved = localStorage.getItem(durabilityKey);
	if (['percent', 'points', 'both'].includes(saved)) durabilityDisplay = saved;
} catch { }
const filters = reactive({ query: '', itemType: null, shulkers: false, quantity: '', visibility: 'hide', sort: 'slot', minHours: '', maxHours: '', enchantments: [], durabilityDisplay, minDurability: '', maxDurability: '', panel: '', typeSearch: '', enchantmentSearch: '' });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
function saveDurabilityDisplay() {
	try { localStorage.setItem(durabilityKey, filters.durabilityDisplay); } catch { }
}
const page = computed(() => auctionPage(props.state.screen));
const canClick = computed(() => props.enabled && props.state.screen?.carried.count === 0);

const hasMoreFilters = computed(() => filters.shulkers || [filters.quantity, filters.minHours, filters.maxHours, filters.minDurability, filters.maxDurability].some(value => value !== ''));
const activeFilters = computed(() => hasMoreFilters.value || filters.itemType !== null || filters.enchantments.length > 0);

function togglePanel(panel) {
	filters.panel = filters.panel === panel ? '' : panel;
}
function selectType(type) {
	filters.itemType = type;
	filters.typeSearch = '';
	filters.panel = '';
}
function toggleEnchantment(option) {
	const index = filters.enchantments.indexOf(option);
	if (index < 0) filters.enchantments.push(option);
	else filters.enchantments.splice(index, 1);
}
function clearFilters() {
	Object.assign(filters, { itemType: null, enchantments: [], shulkers: false, quantity: '', minHours: '', maxHours: '', minDurability: '', maxDurability: '' });
}
function search() {
	filters.panel = '';
	filters.typeSearch = '';
	filters.enchantmentSearch = '';
	filters.itemType = null;
	filters.enchantments = [];
	emit('search', filters.query);
}

const origin = computed(() => ({
	session: props.state.session, controlEpoch: props.state.controlEpoch, generation: props.state.screen?.generation,
	title: props.state.screen?.title, stateId: props.state.screen?.stateId
}));

const navigation = computed(() => {
	const result = {};
	if (page.value === null) return result;
	for (const item of props.state.screen.slots) {
		if (item.playerInventory || item.itemId !== 'minecraft:arrow' || !item.fingerprint) continue;
		const selection = { ...origin.value, slot: item.slot, fingerprint: item.fingerprint };
		if (item.name === 'Previous page') result.previous = selection;
		if (item.name === 'Next page') result.next = selection;
	}
	return result;
});
const previous = computed(() => navigation.value.previous);
const next = computed(() => navigation.value.next);

const listings = computed(() => {
	if (page.value === null) return [];
	const result = [];
	for (const item of props.state.screen.slots) {
		if (!item.fingerprint) continue;
		let price;
		try { price = readAuctionListing(item); }
		catch (error) { if (!(error instanceof Error)) throw error; continue; }
		if (!price) continue;
		const stackSize = Number.isInteger(item.maxStackSize) && item.maxStackSize > 1 ? item.maxStackSize : null;
		const timer = price.details.find(line => /^Self Destruct:/i.test(line))?.slice('Self Destruct:'.length).trim();
		const duration = timer && /^(?:(\d+)d\s*)?(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/i.exec(timer);
		const selfDestruct = duration ? {
			label: timer,
			seconds: Number(duration[1] || 0) * 86400 + Number(duration[2] || 0) * 3600 + Number(duration[3] || 0) * 60 + Number(duration[4] || 0)
		} : null;
		const { remaining, max } = item.durability || {};
		const durability = Number.isInteger(max) && max > 0 && Number.isInteger(remaining) && remaining >= 0 && remaining <= max
			? { remaining, max, percent: remaining / max }
			: null;
		result.push({
			...price,
			key: JSON.stringify([origin.value.session, origin.value.generation, origin.value.title, item.slot, item.fingerprint]),
			slot: item.slot, itemId: item.itemId, name: item.name, iconKey: item.iconKey, tooltip: item.tooltip.join('\n'),
			stackSize, stackPrice: stackSize === null ? null : (price.price * stackSize) / price.quantity,
			enchantments: auctionEnchantments(price.details), selfDestruct, durability,
			shulker: /^minecraft:(?:[a-z_]+_)?shulker_box$/.test(item.itemId),
			selection: { ...origin.value, slot: item.slot, fingerprint: item.fingerprint }
		});
	}
	return result;
});

const itemTypes = computed(() => {
	const types = new Map();
	if (filters.itemType) types.set(filters.itemType.id, { ...filters.itemType, count: 0 });
	for (const row of listings.value) {
		if (!types.has(row.itemId)) types.set(row.itemId, { id: row.itemId, name: row.name, count: 0 });
		types.get(row.itemId).count++;
	}
	return [...types.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
});
const enchantmentOptions = computed(() => [...new Set([
	...filters.enchantments, ...listings.value.flatMap(row => row.enchantments)
])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
const visibleItemTypes = computed(() => {
	const query = filters.typeSearch.trim().toLowerCase();
	return itemTypes.value.filter(type => type.name.toLowerCase().includes(query) || type.id.includes(query));
});
const visibleEnchantments = computed(() => {
	const query = filters.enchantmentSearch.trim().toLowerCase();
	return enchantmentOptions.value.filter(option => option.toLowerCase().includes(query));
});
const filteredRows = computed(() => {
	const min = Number.isFinite(filters.minHours) ? filters.minHours * 3600 : null;
	const max = Number.isFinite(filters.maxHours) ? filters.maxHours * 3600 : null;
	const minDurability = Number.isFinite(filters.minDurability) ? filters.minDurability / 100 : null;
	const maxDurability = Number.isFinite(filters.maxDurability) ? filters.maxDurability / 100 : null;
	return listings.value.map(row => ({
		...row,
		filtered: (filters.itemType !== null && row.itemId !== filters.itemType.id) ||
			(filters.shulkers && row.shulker) ||
			(filters.quantity !== '' && row.quantity !== filters.quantity) ||
			(min !== null && (!row.selfDestruct || row.selfDestruct.seconds < min)) ||
			(max !== null && (!row.selfDestruct || row.selfDestruct.seconds > max)) ||
			(minDurability !== null && (!row.durability || row.durability.percent < minDurability)) ||
			(maxDurability !== null && (!row.durability || row.durability.percent > maxDurability)) ||
			!filters.enchantments.every(enchantment => row.enchantments.includes(enchantment))
	}));
});
const matchingCount = computed(() => filteredRows.value.filter(row => !row.filtered).length);
const rows = computed(() => filteredRows.value.filter(row => filters.visibility === 'dim' || !row.filtered).sort((a, b) => {
	const sort = filters.sort;
	if (sort === 'slot') return a.slot - b.slot;
	const timed = sort === 'shortest' || sort === 'longest';
	if (timed || sort === 'lowest-durability' || sort === 'highest-durability') {
		const left = timed ? a.selfDestruct?.seconds : a.durability?.percent;
		const right = timed ? b.selfDestruct?.seconds : b.durability?.percent;
		if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined) || a.slot - b.slot;
		const direction = sort === 'longest' || sort === 'highest-durability' ? -1 : 1;
		return (left - right) * direction || a.slot - b.slot;
	}
	return (a[sort] ?? Infinity) - (b[sort] ?? Infinity) || a.slot - b.slot;
}));
const showSelfDestruct = computed(() => rows.value.some(row => row.selfDestruct));
</script>

<style scoped>
.buy-view { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); padding: var(--gap); min-width: 0; container-type: inline-size; }
.buy-search, .buy-pagination { display: flex; align-items: end; flex-wrap: wrap; gap: var(--gap-sm) var(--gap); }
.buy-search label { flex: 1 1 var(--market-field-width); display: grid; gap: var(--gap-xs); }
.buy-search input { width: 100%; min-width: 0; }
.buy-table-scroll { min-width: 0; overflow-x: auto; overflow-y: hidden; }
.buy-filters, .buy-pagination, .buy-table { font-size: var(--market-label-size); }
.buy-filters { display: grid; gap: var(--gap-sm); min-width: 0; }
.filter-toolbar, .filter-options, .filter-selection, .filter-ranges { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.buy-filters label { display: flex; align-items: center; gap: var(--gap-xs); }
.filter-sort { margin-inline-start: auto; }
.filter-button, .filter-chip, .filter-clear {
	min-height: var(--dock-control);
	padding: var(--gap-xs) var(--gap-sm);
	border: 1px solid var(--line);
	border-radius: var(--radius-sm);
	background: var(--input);
	color: var(--text);
	text-align: left;
}
.filter-button[aria-expanded='true'], .filter-button[aria-pressed='true'], .filter-chip {
	color: var(--accent);
	border-color: var(--accent-dim);
}
.filter-button:hover, .filter-chip:hover, .filter-clear:hover { border-color: var(--muted); }
.filter-button small { color: var(--muted); padding-inline-start: var(--gap-xs); }
.filter-clear { background: transparent; color: var(--muted); }
.filter-panel {
	display: grid;
	gap: var(--gap-sm);
	padding: var(--gap-sm);
	min-width: 0;
	border: 1px solid var(--line);
	background: var(--input);
}
.filter-panel input[type='search'] { width: 100%; }
.buy-filter-group {
	display: flex;
	flex-wrap: wrap;
	gap: var(--gap-xs) var(--gap-sm);
	min-width: 0;
	padding: var(--gap-xs);
	border: 1px solid var(--line);
}
.buy-filter-group legend { color: var(--muted); }
.filter-display { padding-top: var(--gap-sm); border-top: 1px solid var(--line); }
.buy-quantity { width: var(--tax-input-width); }
.buy-pagination { align-items: center; }
.buy-pagination p { margin-right: auto; }
.buy-table { width: 100%; border-collapse: collapse; text-align: left; }
.buy-table th, .buy-table td { padding: var(--buy-row-padding); vertical-align: middle; }
.buy-table thead th { color: var(--muted); }
.buy-table tbody tr { border-top: 1px solid var(--line); }
.buy-table tbody tr:nth-child(even) { background: var(--market-stripe); }
.buy-table tbody tr:hover { background: var(--market-hover); }
.buy-item-label { display: flex; align-items: center; gap: var(--gap-sm); overflow-wrap: anywhere; }
.buy-icon { width: var(--buy-icon-size); height: var(--buy-icon-size); flex: none; }
.buy-icon img { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; }
.buy-price { color: var(--accent); font-weight: bold; }
.buy-number { white-space: nowrap; font-variant-numeric: tabular-nums; }
.buy-number small, .buy-empty, .dimmed > :not(.buy-action) { color: var(--muted); }
.dimmed .buy-item img { opacity: var(--buy-dim-opacity); }
.durability { display: grid; gap: var(--gap-xs); min-width: var(--buy-meter-width); white-space: nowrap; font-variant-numeric: tabular-nums; }
.durability meter { width: 100%; }
.buy-action { text-align: right; }
.buy-action .game-button { min-height: var(--buy-icon-size); padding: var(--buy-row-padding) var(--gap-sm); }
</style>
