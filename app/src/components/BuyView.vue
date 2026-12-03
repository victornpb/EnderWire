<template>
	<section class="buy-view" aria-labelledby="buy-title" data-local-keys>
		<div class="dark-panel buy-panel">
			<div class="panel-heading"><h1 id="buy-title">Buy Auction</h1><button v-if="page !== null" class="game-button" type="button" :disabled="!enabled" @click="$emit('close')">Close auction</button></div>
			<form class="buy-search" @submit.prevent="search">
				<label>Item name <input v-model="filters.query" type="search" maxlength="80" placeholder="Search DonutSMP auction" required></label>
				<button class="game-button" :disabled="!enabled || !filters.query.trim()">Search</button>
			</form>
			<p v-if="page === null && !searchHistory.entries.length" class="buy-empty">Search for an item to open the live auction.</p>
		</div>
		<component :is="listings.length ? 'details' : 'section'" v-if="searchHistory.entries.length" class="recent-searches">
			<summary v-if="listings.length">Recent searches</summary>
			<h2 v-else>Recent searches</h2>
			<ul>
				<li v-for="(entry, index) in searchHistory.entries" :key="entry.query">
					<button class="recent-search" type="button" :aria-label="'Repeat search for ' + entry.query" :aria-describedby="'auction-recent-filters-' + index" :disabled="!enabled" @click="repeatSearch(entry)">
						<span class="item-slot buy-icon recent-slot" aria-hidden="true">
							<img v-if="entry.icon" :src="entry.icon" alt="">
							<UiIcon v-else name="inventory" />
							<span v-if="entry.filters.quantity !== ''" class="recent-count">{{ entry.filters.quantity }}</span>
						</span>
						<span class="recent-details">
							<strong>{{ entry.query }}</strong>
							<span :id="'auction-recent-filters-' + index" class="recent-filters">
								<span v-if="entry.filters.itemType && entry.filters.itemType.name.toLowerCase() !== entry.query.toLowerCase()">{{ entry.filters.itemType.name }}</span>
								<span v-if="entry.filters.quantity !== ''" class="sr-only">Qty {{ entry.filters.quantity }}</span>
								<span v-if="entry.filters.shulkers">Exclude shulkers</span>
								<span v-for="enchantment in entry.filters.enchantments" :key="enchantment">{{ enchantment }}</span>
								<template v-for="column in rangeColumns" :key="column.id">
									<span v-if="entry.filters.ranges[column.id].min !== ''">{{ column.range.label }} &ge; {{ entry.filters.ranges[column.id].min }}</span>
									<span v-if="entry.filters.ranges[column.id].max !== ''">{{ column.range.label }} &le; {{ entry.filters.ranges[column.id].max }}</span>
								</template>
							</span>
						</span>
					</button>
					<button class="text-button recent-remove" type="button" :aria-label="'Remove recent search for ' + entry.query" :title="'Remove recent search for ' + entry.query" @click="removeRecentSearch(entry.query)"><UiIcon name="close" /></button>
				</li>
			</ul>
		</component>
		<div v-if="page !== null" class="dark-panel buy-panel">
			<div class="buy-filters" role="group" aria-label="Listing filters">
				<div class="filter-toolbar">
					<button class="filter-button" type="button" :aria-expanded="filters.displayOptions" aria-controls="auction-display-options" @click="filters.displayOptions = !filters.displayOptions">Display options</button>
					<button v-if="filters.sort !== 'slot'" class="filter-clear" type="button" @click="filters.sort = 'slot'">Restore auction order</button>
					<button v-if="filters.itemType" class="filter-chip" type="button" :aria-label="'Remove item type ' + filters.itemType.name" @click="filters.itemType = null">{{ filters.itemType.name }} &times;</button>
					<button v-if="filters.quantity !== ''" class="filter-chip" type="button" :aria-label="'Remove quantity ' + filters.quantity" @click="filters.quantity = ''">Qty {{ filters.quantity }} &times;</button>
					<button v-for="option in filters.enchantments" :key="option" class="filter-chip" type="button" :aria-label="'Remove ' + option" @click="toggleEnchantment(option)">{{ option }} &times;</button>
					<button v-if="activeFilters && !showPageSummary" class="filter-clear" type="button" @click="clearFilters">Clear filters</button>
				</div>
				<div id="auction-item-types" class="filter-panel" popover @toggle="syncFilterPanel">
					<input v-model="filters.typeSearch" type="search" aria-label="Find item types" placeholder="Find an item type">
					<div class="filter-options">
						<button class="filter-button" type="button" :aria-pressed="filters.itemType === null" @click="selectType(null)">All items</button>
						<button v-for="type in visibleItemTypes" :key="type.id" class="filter-button" type="button" :aria-pressed="filters.itemType?.id === type.id" @click="selectType(type)">{{ type.name }} <small>{{ type.count }}</small></button>
					</div>
					<p v-if="!visibleItemTypes.length" class="buy-empty">No matching item types on this page.</p>
				</div>
				<div id="auction-enchantments" class="filter-panel" popover @toggle="syncFilterPanel">
					<input v-model="filters.enchantmentSearch" type="search" aria-label="Find enchantments" placeholder="Find an enchantment">
					<div class="filter-options">
						<button v-for="option in visibleEnchantments" :key="option" class="filter-button" type="button" :aria-pressed="filters.enchantments.includes(option)" @click="toggleEnchantment(option)">{{ option }}</button>
					</div>
					<p v-if="visibleEnchantments.length" class="buy-empty">Listings must match every selected enchantment.</p>
					<p v-else class="buy-empty">No matching enchantments on this page.</p>
				</div>
				<div id="auction-more-filters" class="filter-panel" popover @toggle="syncFilterPanel">
					<div v-if="filters.panel === 'quantity'" class="filter-ranges">
						<label>Stack size <input v-model.number="filters.quantity" class="buy-quantity" type="number" min="1" max="99" step="1" placeholder="Any"></label>
						<label><input v-model="filters.shulkers" type="checkbox"> Exclude shulkers</label>
					</div>
					<div v-else class="filter-ranges">
						<fieldset v-for="column in rangeColumns" v-show="filters.panel === column.id" :key="column.id" class="buy-filter-group">
							<legend>{{ column.range.label }}</legend>
							<label>Min <input v-model.number="filters.ranges[column.id].min" class="buy-quantity" :aria-label="'Minimum ' + column.range.unit" type="number" min="0" :max="column.range.max" step="any" placeholder="Any"></label>
							<label>Max <input v-model.number="filters.ranges[column.id].max" class="buy-quantity" :aria-label="'Maximum ' + column.range.unit" type="number" min="0" :max="column.range.max" step="any" placeholder="Any"></label>
						</fieldset>
					</div>
				</div>
				<div v-show="filters.displayOptions" id="auction-display-options" class="filter-panel">
					<div class="filter-ranges">
						<label><input v-model="marketStats.enabled" type="checkbox" @change="saveMarketStats"> Show market stats</label>
						<label>Filtered listings <select v-model="filters.visibility" aria-label="Filtered listings"><option value="hide">Hide</option><option value="dim">Dim</option></select></label>
						<label>Durability display <select v-model="filters.durabilityDisplay" aria-label="Durability display" @change="saveDurabilityDisplay"><option value="percent">Percentage</option><option value="points">Remaining / max</option><option value="both">Both</option></select></label>
					</div>
				</div>
			</div>
			<nav class="buy-pagination" aria-label="Auction pagination top">
				<p role="status">Page {{ page }} &middot; {{ matchingCount }} of {{ listings.length }} match</p>
				<button class="game-button" :disabled="!canClick || !previous" @click="$emit('click-slot', previous)">Previous page</button>
				<button class="game-button" :disabled="!canClick || !next" @click="$emit('click-slot', next)">Next page</button>
			</nav>
			<div v-if="listings.length" class="buy-table-scroll" tabindex="0" aria-label="Scroll auction listings">
				<table class="buy-table" role="table" aria-label="Auction listings">
					<thead role="rowgroup">
						<tr role="row">
							<th v-for="column in visibleColumns" :key="column.id" scope="col" :aria-label="column.label" :aria-sort="sortDirection(column)">
								<div class="column-controls">
									<span class="column-label">{{ column.label }}</span>
									<div class="column-buttons">
										<button class="column-button column-sort" type="button" :aria-label="'Sort by ' + column.label" :title="'Sort by ' + column.label" @click="sortColumn(column)">
											<span class="sort-icon" aria-hidden="true"></span>
										</button>
										<button class="column-button column-filter" type="button" :aria-label="'Filter by ' + column.label" :title="'Filter by ' + column.label" :aria-expanded="filters.panel === column.panel" :aria-controls="column.panelId" :class="{ active: column.isFiltered() }" @click="openColumnFilter(column, $event)">
											<span class="filter-icon" aria-hidden="true"></span>
										</button>
									</div>
								</div>
							</th>
							<th v-if="marketStats.enabled" scope="col" class="market-stats">Market median <small>For this quantity</small></th>
							<th scope="col" aria-label="Action"></th>
						</tr>
					</thead>
					<tbody role="rowgroup">
						<tr v-for="row in rows" :key="row.key" role="row" :class="{ dimmed: row.filtered }">
							<td role="cell" class="buy-number"><button class="buy-cell-button" type="button" :aria-label="'Filter by quantity ' + row.quantity" :aria-pressed="filters.quantity === row.quantity" @click="filters.quantity = row.quantity">{{ row.quantity }}</button></td>
							<th scope="row" role="rowheader" class="buy-item">
								<button class="buy-item-label" type="button" :title="row.tooltip" @click="selectListingItem(row)">
									<span class="item-slot buy-icon"><img v-if="icons[row.iconKey]" :src="icons[row.iconKey]" alt=""></span>
									<strong>{{ row.name }}</strong>
								</button>
							</th>
							<td role="cell" class="buy-number buy-price">
								<span>${{ row.rawPrice }}</span>
								<span v-if="row.marketStats?.comparison < 0" class="price-comparison below-median" title="Below market median"><span aria-hidden="true">&darr;</span><span class="sr-only">Below market median</span></span>
								<span v-else-if="row.marketStats?.comparison > 0" class="price-comparison above-median" title="Above market median"><span aria-hidden="true">&uarr;</span><span class="sr-only">Above market median</span></span>
							</td>
							<td v-if="showStackPricing" role="cell" class="buy-number"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.unitPrice) }}</td>
							<td v-if="showStackPricing" role="cell" class="buy-number"><template v-if="row.stackPrice !== null"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.stackPrice) }} <small class="stack-size">({{ row.stackSize }})</small></template><span v-else>&mdash;</span></td>
							<td v-if="showEnchantments" role="cell">
								<template v-if="row.enchantments.length">
									<template v-for="(enchantment, index) in row.enchantments" :key="enchantment">
										<span v-if="index">, </span><button class="buy-cell-button" type="button" :aria-label="'Filter by ' + enchantment" :aria-pressed="filters.enchantments.includes(enchantment)" @click="toggleEnchantment(enchantment)">{{ enchantment }}</button>
									</template>
								</template>
								<span v-else>&mdash;</span>
							</td>
							<td v-if="showDurability" role="cell">
								<div v-if="row.durability" class="durability">
									<meter :value="row.durability.remaining" :max="row.durability.max" :low="row.durability.max * 0.25" :high="row.durability.max * 0.5" :optimum="row.durability.max" aria-label="Remaining durability"></meter>
									<span v-if="filters.durabilityDisplay === 'percent'">{{ percent.format(row.durability.percent) }}</span>
									<span v-else-if="filters.durabilityDisplay === 'points'">{{ row.durability.remaining }} / {{ row.durability.max }}</span>
									<span v-else>{{ percent.format(row.durability.percent) }} <small class="durability-points">({{ row.durability.remaining }} / {{ row.durability.max }})</small></span>
								</div>
								<span v-else>&mdash;</span>
							</td>
							<td v-if="showSelfDestruct" role="cell"><span v-if="row.selfDestruct">{{ row.selfDestruct.label }}</span><span v-else>&mdash;</span></td>
							<td v-if="marketStats.enabled" role="cell" class="market-stats">
								<template v-if="row.marketStats">
									<span>{{ money.format(row.marketStats.median) }}</span>
									<small v-if="row.marketStats.change !== null" title="Median change from the previous scan" :class="{ rising: row.marketStats.change > 0, falling: row.marketStats.change < 0 }">{{ trend.format(row.marketStats.change) }}</small>
								</template>
								<span v-else-if="marketStats.loading">Loading</span>
								<span v-else-if="marketStats.failed">Unavailable</span>
								<span v-else>No history</span>
							</td>
							<td role="cell" class="buy-action"><button class="game-button" :aria-label="'Buy ' + row.name" :disabled="!canClick" @click="$emit('click-slot', row.selection)">Buy</button></td>
						</tr>
					</tbody>
				</table>
			</div>
			<nav v-if="rows.length" class="buy-pagination" aria-label="Auction pagination bottom">
				<p>Page {{ page }}</p>
				<button class="game-button" type="button" :disabled="!canClick || !previous" @click="$emit('click-slot', previous)">Previous page</button>
				<button class="game-button" type="button" :disabled="!canClick || !next" @click="$emit('click-slot', next)">Next page</button>
			</nav>
			<section v-if="showPageSummary" class="page-summary" aria-labelledby="auction-page-summary">
				<h2 id="auction-page-summary">This page has no listings that match your filters</h2>
				<div class="page-summary-preview">
					<h3 id="auction-page-items">Items on this page</h3>
					<ul class="page-items" aria-labelledby="auction-page-items">
						<li v-for="type in pageItemTypes" :key="type.id">
							<span v-if="icons[type.iconKey]" class="item-slot buy-icon"><img :src="icons[type.iconKey]" alt=""></span>
							<span class="page-item-label">
								<strong>{{ type.name }}</strong>
								<small v-if="type.count === 1">1 listing</small>
								<small v-else>{{ type.count }} listings</small>
							</span>
						</li>
					</ul>
				</div>
				<div class="page-summary-actions">
					<button class="filter-button" type="button" @click="clearFilters">Clear all filters</button>
					<button class="game-button" type="button" :disabled="!canClick || !next" @click="$emit('click-slot', next)">Next page</button>
				</div>
			</section>
			<p v-if="!listings.length" class="buy-empty">No listings with a readable price on this page.</p>
		</div>
	</section>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, watch } from 'vue';
import { auctionEnchantments, auctionPage, marketMatches, marketVariantKey, readAuctionListing } from '../../../shared/market.js';
import UiIcon from './UiIcon.vue';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, enabled: Boolean, loadMarketStats: { type: Function, required: true }, loadMarketIcon: { type: Function, required: true } });
const emit = defineEmits(['search', 'click-slot', 'close']);

const durabilityKey = `${__APP_SLUG_NAME__}:auction-durability-display`;
const marketStatsKey = `${__APP_SLUG_NAME__}:auction-show-market-stats`;
const searchHistoryKey = `${__APP_SLUG_NAME__}:auction-recent-searches`;
const recentSearchLimit = 8;
let durabilityDisplay = 'percent';
let showMarketStats = false;
try {
	const saved = localStorage.getItem(durabilityKey);
	if (['percent', 'points', 'both'].includes(saved)) durabilityDisplay = saved;
	showMarketStats = localStorage.getItem(marketStatsKey) === 'true';
} catch { }
const columns = [
	{ id: 'quantity', label: 'Qty', asc: 'quantity', desc: 'quantity-desc', value: row => row.quantity, isFiltered: () => filters.quantity !== '' || filters.shulkers },
	{ id: 'item', label: 'Item', asc: 'item', desc: 'item-desc', value: row => row.name, panel: 'types', panelId: 'auction-item-types', isFiltered: () => filters.itemType !== null },
	{ id: 'price', label: 'Price', asc: 'price', desc: 'price-desc', value: row => row.price, range: { label: 'Price ($)', unit: 'price' } },
	{ id: 'unitPrice', label: 'Per item', asc: 'unitPrice', desc: 'unitPrice-desc', value: row => row.unitPrice, range: { label: 'Per item ($)', unit: 'price per item' } },
	{ id: 'stackPrice', label: 'Per stack', asc: 'stackPrice', desc: 'stackPrice-desc', value: row => row.stackPrice, range: { label: 'Per stack ($)', unit: 'price per stack' } },
	{ id: 'enchantments', label: 'Enchantments', asc: 'enchantments', desc: 'enchantments-desc', value: row => row.enchantments.length ? row.enchantments.join(', ') : null, panelId: 'auction-enchantments', isFiltered: () => filters.enchantments.length > 0 },
	{ id: 'durability', label: 'Durability', asc: 'lowest-durability', desc: 'highest-durability', value: row => row.durability?.percent * 100, range: { label: 'Durability (%)', unit: 'durability percent', max: 100 } },
	{ id: 'selfDestruct', label: 'Self-destruct', asc: 'shortest', desc: 'longest', value: row => row.selfDestruct?.seconds / 3600, range: { label: 'Self-destruct (hours)', unit: 'self-destruct hours' } }
].map(column => ({
	panel: column.id,
	panelId: 'auction-more-filters',
	isFiltered: () => {
		const { min, max } = filters.ranges[column.id];
		return Number.isFinite(min) || Number.isFinite(max);
	},
	...column
}));
const rangeColumns = columns.filter(column => column.range);
const emptyRanges = () => Object.fromEntries(rangeColumns.map(column => [column.id, { min: '', max: '' }]));
const filters = reactive({ query: '', itemType: null, shulkers: false, quantity: '', visibility: 'hide', sort: 'slot', ranges: emptyRanges(), enchantments: [], durabilityDisplay, panel: '', displayOptions: false, typeSearch: '', enchantmentSearch: '' });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const trend = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const marketStats = reactive({ enabled: showMarketStats, loading: false, failed: false, byVariant: new Map() });
const searchHistory = reactive({ entries: loadRecentSearches(), activeQuery: '' });
const iconRequests = new AbortController();
function loadRecentSearches() {
	try {
		const entries = JSON.parse(localStorage.getItem(searchHistoryKey));
		if (Array.isArray(entries)) return entries.filter(entry => typeof entry?.query === 'string' &&
			entry.filters && Array.isArray(entry.filters.enchantments) &&
			rangeColumns.every(column => entry.filters.ranges?.[column.id])).slice(0, recentSearchLimit);
	} catch { }
	return [];
}
function saveDurabilityDisplay() {
	try { localStorage.setItem(durabilityKey, filters.durabilityDisplay); } catch { }
}
function saveMarketStats() {
	try { localStorage.setItem(marketStatsKey, String(marketStats.enabled)); } catch { }
}
const page = computed(() => auctionPage(props.state.screen));
const canClick = computed(() => props.enabled && props.state.screen?.carried.count === 0);

const searchFilters = computed(() => ({
	itemType: filters.itemType && { id: filters.itemType.id, name: filters.itemType.name },
	quantity: filters.quantity,
	shulkers: filters.shulkers,
	enchantments: [...filters.enchantments],
	ranges: Object.fromEntries(rangeColumns.map(column => [column.id, { ...filters.ranges[column.id] }]))
}));
function persistRecentSearches() {
	try { localStorage.setItem(searchHistoryKey, JSON.stringify(searchHistory.entries)); } catch { }
}
function saveRecentSearch(query, selection, icon) {
	const existing = searchHistory.entries.find(entry => entry.query.toLowerCase() === query.toLowerCase());
	const previous = searchHistory.entries.filter(entry => entry !== existing);
	const savedIcon = existing?.filters.itemType?.id === selection.itemType?.id ? existing?.icon : '';
	searchHistory.entries = [{ query, filters: selection, icon: icon || savedIcon || '' }, ...previous].slice(0, recentSearchLimit);
	persistRecentSearches();
}
function removeRecentSearch(query) {
	if (searchHistory.activeQuery === query) searchHistory.activeQuery = '';
	searchHistory.entries = searchHistory.entries.filter(entry => entry.query !== query);
	persistRecentSearches();
}
async function loadRecentIcons() {
	for (const entry of searchHistory.entries) {
		if (iconRequests.signal.aborted) return;
		if (entry.icon) continue;
		const itemId = entry.filters.itemType?.id;
		try {
			const icon = await props.loadMarketIcon(itemId || entry.query, iconRequests.signal);
			const current = searchHistory.entries.find(candidate => candidate.query === entry.query);
			if (icon && !iconRequests.signal.aborted && current && !current.icon && current.filters.itemType?.id === itemId) {
				current.icon = icon;
				persistRecentSearches();
			}
		} catch { }
	}
}

const hasMoreFilters = computed(() => filters.shulkers || filters.quantity !== '' || rangeColumns.some(column => column.isFiltered()));
const activeFilters = computed(() => hasMoreFilters.value || filters.itemType !== null || filters.enchantments.length > 0);

let openPanel;
let filterButton;

function closeFilterPanel() {
	openPanel?.hidePopover();
	openPanel = null;
	filterButton = null;
	filters.panel = '';
}
function syncFilterPanel(event) {
	if (event.newState === 'closed' && event.currentTarget === openPanel && !openPanel.matches(':popover-open')) closeFilterPanel();
}
function positionFilterPanel() {
	if (!openPanel || !filterButton) return;
	const anchor = filterButton.getBoundingClientRect();
	const { clientWidth, clientHeight } = filterButton.ownerDocument.documentElement;
	const { offsetWidth, offsetHeight } = openPanel;
	const left = Math.max(0, Math.min(anchor.left, clientWidth - offsetWidth));
	const top = anchor.bottom + offsetHeight <= clientHeight ? anchor.bottom : Math.max(0, anchor.top - offsetHeight);
	openPanel.style.left = left + 'px';
	openPanel.style.top = top + 'px';
}
onMounted(() => {
	window.addEventListener('scroll', positionFilterPanel, true);
	window.addEventListener('resize', positionFilterPanel);
	void loadRecentIcons();
});
onUnmounted(() => {
	iconRequests.abort();
	window.removeEventListener('scroll', positionFilterPanel, true);
	window.removeEventListener('resize', positionFilterPanel);
});
async function openColumnFilter(column, event) {
	const button = event.currentTarget;
	const wasOpen = filterButton === button && openPanel?.matches(':popover-open');
	closeFilterPanel();
	if (wasOpen) return;
	filters.panel = column.panel;
	filterButton = button;
	await nextTick();
	if (filterButton !== button || !button.isConnected) return;
	openPanel = button.ownerDocument.getElementById(column.panelId);
	openPanel.showPopover({ source: button });
	positionFilterPanel();
	[...openPanel.querySelectorAll('input')].find(input => input.getClientRects().length)?.focus({ preventScroll: true });
}
function sortDirection(column) {
	if (filters.sort === column.asc) return 'ascending';
	if (filters.sort === column.desc) return 'descending';
	return undefined;
}
function sortColumn(column) {
	filters.sort = filters.sort === column.asc ? column.desc : column.asc;
}
function selectType(type) {
	filters.itemType = type;
	filters.typeSearch = '';
	closeFilterPanel();
}
function selectListingItem(row) {
	filters.query = row.name;
	selectType({ id: row.itemId, name: row.name });
}
function toggleEnchantment(option) {
	const index = filters.enchantments.indexOf(option);
	if (index < 0) filters.enchantments.push(option);
	else filters.enchantments.splice(index, 1);
}
function clearFilters() {
	Object.assign(filters, { itemType: null, enchantments: [], shulkers: false, quantity: '', ranges: emptyRanges() });
}
function search() {
	const query = filters.query.trim();
	if (!props.enabled || !query) return;
	closeFilterPanel();
	filters.typeSearch = '';
	filters.enchantmentSearch = '';
	searchHistory.activeQuery = query;
	saveRecentSearch(query, searchFilters.value);
	emit('search', query);
}
function repeatSearch(entry) {
	Object.assign(filters, JSON.parse(JSON.stringify(entry.filters)), { query: entry.query });
	search();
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
		const label = item.name.toLowerCase();
		if (item.slot === 45 && label === 'previous page') result.previous = selection;
		if (item.slot === 53 && label === 'next page') result.next = selection;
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
		const stackSize = Number.isInteger(item.maxStackSize) && item.maxStackSize > 0 ? item.maxStackSize : null;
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
			stackSize, stackPrice: stackSize > 1 ? (price.price * stackSize) / price.quantity : null,
			enchantments: auctionEnchantments(price.details), selfDestruct, durability,
			shulker: /^minecraft:(?:[a-z_]+_)?shulker_box$/.test(item.itemId),
			selection: { ...origin.value, slot: item.slot, fingerprint: item.fingerprint }
		});
	}
	return result;
});

const recentSearchIcon = computed(() => {
	const query = searchHistory.activeQuery;
	if (!query) return '';
	const itemType = filters.itemType;
	const listing = listings.value.find(row => itemType
		? row.itemId === itemType.id
		: marketMatches(row, { query, stackSize: null, details: '' }));
	const icon = props.icons[listing?.iconKey];
	return icon?.startsWith('data:image/png;base64,') ? icon : '';
});
watch([searchFilters, recentSearchIcon], ([selection, icon]) => {
	if (page.value !== null && searchHistory.activeQuery) saveRecentSearch(searchHistory.activeQuery, selection, icon);
});

const statsRequest = computed(() => {
	if (!marketStats.enabled || !listings.value.length) return '';
	return JSON.stringify([...new Set(listings.value.map(marketVariantKey))].sort());
});
watch(statsRequest, async (request, previous, onCleanup) => {
	marketStats.byVariant.clear();
	marketStats.loading = Boolean(request);
	marketStats.failed = false;
	if (!request) return;
	const controller = new AbortController();
	onCleanup(() => controller.abort());
	try {
		const { stats } = await props.loadMarketStats(JSON.parse(request), controller.signal);
		if (!controller.signal.aborted) marketStats.byVariant = new Map(stats.map(stat => [stat.key, stat]));
	} catch {
		if (!controller.signal.aborted) marketStats.failed = true;
	} finally {
		if (!controller.signal.aborted) marketStats.loading = false;
	}
}, { immediate: true });

const itemTypes = computed(() => {
	const types = new Map();
	if (filters.itemType) types.set(filters.itemType.id, { ...filters.itemType, count: 0 });
	for (const row of listings.value) {
		if (!types.has(row.itemId)) types.set(row.itemId, { id: row.itemId, name: row.name, count: 0 });
		const type = types.get(row.itemId);
		type.count++;
		if (!type.iconKey && props.icons[row.iconKey]) type.iconKey = row.iconKey;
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
	const activeRanges = rangeColumns.filter(column => column.isFiltered());
	return listings.value.map(row => {
		const stats = marketStats.enabled ? marketStats.byVariant.get(marketVariantKey(row)) : null;
		const median = stats ? stats.median * row.quantity : null;
		return {
			...row,
			marketStats: stats ? { median, change: stats.change, comparison: row.priceCents - Math.round(median * 100) } : null,
			filtered: (filters.itemType !== null && row.itemId !== filters.itemType.id) ||
				(filters.shulkers && row.shulker) ||
				(filters.quantity !== '' && row.quantity !== filters.quantity) ||
				activeRanges.some(column => {
					const { min, max } = filters.ranges[column.id];
					const value = column.value(row);
					return !Number.isFinite(value) || (Number.isFinite(min) && value < min) || (Number.isFinite(max) && value > max);
				}) ||
				!filters.enchantments.every(enchantment => row.enchantments.includes(enchantment))
		};
	});
});
const matchingCount = computed(() => filteredRows.value.filter(row => !row.filtered).length);
const showPageSummary = computed(() => listings.value.length > 0 && matchingCount.value === 0);
const pageItemTypes = computed(() => itemTypes.value.filter(type => type.count > 0));
const rows = computed(() => {
	const column = columns.find(column => sortDirection(column));
	const direction = column && filters.sort === column.desc ? -1 : 1;
	return filteredRows.value.filter(row => filters.visibility === 'dim' || !row.filtered).sort((a, b) => {
		if (!column) return a.slot - b.slot;
		const left = column.value(a);
		const right = column.value(b);
		const leftMissing = left == null || Number.isNaN(left);
		const rightMissing = right == null || Number.isNaN(right);
		if (leftMissing || rightMissing) return Number(leftMissing) - Number(rightMissing) || a.slot - b.slot;
		const order = typeof left === 'string' ? left.localeCompare(right, 'en', { numeric: true }) : left - right;
		return order * direction || a.slot - b.slot;
	});
});
const showSelfDestruct = computed(() => rows.value.some(row => row.selfDestruct) || filters.panel === 'selfDestruct' || columns.find(column => column.id === 'selfDestruct').isFiltered());
const showEnchantments = computed(() => listings.value.some(row => row.enchantments.length));
const showDurability = computed(() => listings.value.some(row => row.durability));
const showStackPricing = computed(() => {
	const results = rows.value.length ? rows.value : listings.value;
	return results.some(row => row.stackSize !== 1);
});
const visibleColumns = computed(() => {
	const optionalColumns = {
		selfDestruct: showSelfDestruct.value,
		enchantments: showEnchantments.value,
		durability: showDurability.value,
		unitPrice: showStackPricing.value,
		stackPrice: showStackPricing.value
	};
	return columns.filter(column => optionalColumns[column.id] !== false);
});
</script>

<style scoped>
.buy-view, .buy-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); min-width: 0; }
.buy-view { container-type: inline-size; }
.buy-search, .buy-pagination { display: flex; align-items: end; flex-wrap: wrap; gap: var(--gap-sm) var(--gap); }
.buy-search label { flex: 1 1 var(--market-field-width); display: grid; gap: var(--gap-xs); }
.buy-search input { width: 100%; min-width: 0; }
.recent-searches { justify-self: center; width: min(100%, var(--buy-suggestions-width)); font-size: var(--market-label-size); text-align: center; }
.recent-searches:where(section) { padding-block: var(--gap-sm); }
.recent-searches summary { color: var(--muted); cursor: pointer; }
.recent-searches h2 { margin: 0; color: var(--muted); font-size: inherit; }
.recent-searches ul { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--gap-sm); list-style: none; padding: 0; margin: var(--gap-sm) 0 0; }
.recent-searches li { display: flex; align-items: center; max-width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--market-stripe); }
.recent-searches li:hover, .recent-searches li:focus-within { background: var(--market-hover); }
.recent-search { display: flex; flex: 1; align-items: center; gap: var(--gap-sm); min-width: 0; padding: var(--gap-xs) var(--gap-sm) var(--gap-xs) var(--gap-xs); border: 0; background: transparent; text-align: left; overflow-wrap: anywhere; }
.recent-search:hover strong { color: var(--accent); }
.recent-details { display: grid; min-width: 0; gap: var(--gap-xs); }
.recent-slot.buy-icon { position: relative; display: grid; place-items: center; width: var(--dock-control); height: var(--dock-control); color: var(--bg); }
.recent-count { position: absolute; right: var(--gap-xs); bottom: 0; color: var(--white); font: var(--font-count); font-size: var(--control-label-size); text-shadow: var(--count-shadow); }
.recent-remove { flex: 0 0 var(--dock-control); min-height: var(--dock-control); margin-inline-end: var(--gap-xs); padding: 0; border-radius: var(--radius-sm); color: var(--muted); }
.recent-remove:hover, .recent-remove:focus-visible { background: var(--market-hover); color: var(--text); }
.recent-filters { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); color: var(--muted); }
.recent-filters:empty { display: none; }
.buy-table-scroll { min-width: 0; overflow-x: auto; overflow-y: hidden; }
.buy-filters, .buy-pagination, .buy-table { font-size: var(--market-label-size); }
.buy-filters { display: grid; gap: var(--gap-sm); min-width: 0; }
.filter-toolbar, .filter-options, .filter-ranges { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.buy-filters label { display: flex; align-items: center; gap: var(--gap-xs); }
.buy-filters input[type='checkbox'] { width: 1em; height: 1em; min-height: 0; margin: 0; padding: 0; }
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
	color: var(--text);
}
.filter-panel[popover] {
	position: fixed;
	inset: auto;
	margin: 0;
	width: max-content;
	max-width: calc(100vw - var(--gap));
	max-height: min(50vh, var(--market-field-width));
	overflow: auto;
	border-radius: var(--radius-sm);
}
.filter-panel[popover]:not(:popover-open) { display: none; }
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
.buy-quantity { width: var(--tax-input-width); }
.buy-pagination { align-items: center; }
.buy-pagination p { margin-right: auto; }
.page-summary { display: grid; justify-items: center; gap: var(--gap); padding: var(--gap-lg) var(--gap-sm); text-align: center; }
.page-summary h2 { margin: 0; color: var(--accent); }
.page-summary-preview { display: grid; gap: var(--gap-sm); min-width: 0; }
.page-summary h3 { margin: 0; color: var(--muted); font-size: var(--market-label-size); }
.page-summary-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--gap-sm); }
.page-items { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--gap-sm); margin: 0; padding: 0; list-style: none; }
.page-items li { display: flex; align-items: center; gap: var(--gap-xs); padding: var(--gap-xs) var(--gap-sm); background: var(--market-stripe); border-radius: var(--radius-sm); text-align: left; }
.page-items .buy-icon { width: var(--market-dense-icon); height: var(--market-dense-icon); }
.page-item-label { display: grid; min-width: 0; font-size: var(--market-label-size); overflow-wrap: anywhere; }
.page-item-label small { color: var(--muted); }
.buy-table { width: 100%; border-collapse: collapse; text-align: left; }
.buy-table th, .buy-table td { padding: var(--buy-row-padding); vertical-align: middle; }
.buy-table thead { background: var(--market-stripe); }
.buy-table thead th { color: var(--muted); vertical-align: top; }
.column-controls { display: grid; justify-items: start; }
.column-label { white-space: nowrap; }
.column-controls:hover { color: var(--text); }
.column-buttons { display: flex; }
.column-button {
	display: grid;
	place-items: center;
	min-width: var(--market-dense-icon);
	min-height: var(--market-dense-icon);
	padding: 0;
	border: 0;
	border-radius: var(--radius-sm);
	background: transparent;
	color: inherit;
	white-space: nowrap;
}
.column-button:hover, .column-button[aria-expanded='true'], .column-filter.active, th[aria-sort] .column-sort {
	background: var(--market-hover);
	color: var(--accent);
}
.sort-icon, .filter-icon { width: 1em; height: 1em; background: currentColor; }
.sort-icon { clip-path: polygon(50% 10%, 80% 42%, 20% 42%, 50% 10%, 50% 90%, 20% 58%, 80% 58%, 50% 90%); }
th[aria-sort='ascending'] .sort-icon { clip-path: polygon(50% 20%, 90% 75%, 10% 75%); }
th[aria-sort='descending'] .sort-icon { clip-path: polygon(10% 25%, 90% 25%, 50% 80%); }
.filter-icon { clip-path: polygon(5% 15%, 95% 15%, 62% 55%, 62% 80%, 38% 90%, 38% 55%); }
.buy-table tbody tr { border-top: 1px solid var(--line); }
.buy-table tbody tr:nth-child(even) { background: var(--market-stripe); }
.buy-table tbody tr:hover, .buy-table tbody tr:has(:focus-visible) {
	background: var(--buy-row-hover);
	outline: 1px solid var(--accent-dim);
	outline-offset: -1px;
}
.buy-item-label, .buy-cell-button { padding: 0; border: 0; background: transparent; text-align: left; overflow-wrap: anywhere; }
.buy-item-label { display: flex; align-items: center; gap: var(--gap-sm); }
.buy-item-label:hover strong, .buy-item-label:focus-visible strong, .buy-cell-button:hover, .buy-cell-button:focus-visible, .buy-cell-button[aria-pressed='true'] { color: var(--accent); text-decoration: underline; }
.buy-icon { width: var(--buy-icon-size); height: var(--buy-icon-size); flex: none; }
.buy-icon img { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; }
.buy-price { color: var(--accent); font-weight: bold; }
.price-comparison { margin-inline-start: var(--gap-xs); }
.below-median { color: var(--online); }
.above-median { color: var(--error); }
.buy-number { white-space: nowrap; font-variant-numeric: tabular-nums; }
.stack-size, .durability-points { display: block; }
.buy-number small, .buy-empty { color: var(--muted); }
.buy-table tbody tr.dimmed { opacity: var(--buy-dim-opacity); }
.durability { display: grid; gap: var(--gap-xs); white-space: nowrap; font-variant-numeric: tabular-nums; }
.durability meter { width: 100%; max-width: var(--buy-meter-width); min-width: 0; }
.durability-points { color: var(--muted); }
.market-stats { white-space: nowrap; font-variant-numeric: tabular-nums; }
.market-stats small { display: block; color: var(--muted); }
.market-stats .rising { color: var(--online); }
.market-stats .falling { color: var(--error); }
.buy-action { text-align: right; }
.buy-action .game-button { min-height: var(--buy-icon-size); padding: var(--buy-row-padding) var(--gap-sm); }
</style>
