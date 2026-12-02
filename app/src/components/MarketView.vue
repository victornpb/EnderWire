<template>
	<section class="market-view" aria-label="Market">
		<div class="panel-heading"><h1>Market</h1><span v-if="run.startedAt" class="muted">Last scan {{ time(run.startedAt) }}</span></div>
		<form class="dark-panel market-form" @submit.prevent="$emit('search')">
			<div class="fields"><label class="query">Item name or type<input :value="form.query" maxlength="80" required placeholder="Deepslate or netherite pickaxe" :disabled="run.running" @input="update('query', $event.target.value)"></label><label>Pages to browse<input type="number" min="1" max="100" step="1" :value="form.pages" :disabled="run.running" @input="update('pages', $event.target.valueAsNumber)"></label><label>Stack size (optional)<input type="number" min="1" max="99" step="1" :value="form.stackSize" placeholder="Any quantity" :disabled="run.running" @input="update('stackSize', $event.target.value === '' ? null : $event.target.valueAsNumber)"></label><label>Auction sorting<select :value="form.auctionSort" :disabled="run.running" @change="update('auctionSort', $event.target.value)"><option v-for="sort in auctionSorts" :key="sort.id" :value="sort.id">{{ sort.label }}</option></select></label></div>
			<details class="requirements" :open="Boolean(form.details)"><summary>Enchantments and item requirements</summary><label>Required tooltip lines<textarea :value="form.details" rows="3" maxlength="2000" placeholder="Efficiency 5&#10;Unbreaking 3&#10;Mending" :disabled="run.running" @input="update('details', $event.target.value)"></textarea></label><p class="muted">One complete tooltip line per requirement, ignoring letter case. Leave empty for all variants.</p></details>
			<div class="actions"><button class="game-button" :disabled="!enabled || !valid">Search auction</button><button class="game-button stop-button" type="button" :disabled="!run.running" @click="$emit('stop')">Stop search</button><button class="game-button" type="button" :disabled="historyLoading || !valid" @click="history">Load price history</button></div>
		</form>
		<div class="market-status muted" role="status"><strong v-if="run.phase === 'idle'">Enter an item or browse stored items below.</strong><strong v-else-if="run.phase === 'opening'">Opening auction search</strong><strong v-else-if="run.phase === 'sorting'">Selecting auction sorting</strong><strong v-else-if="run.phase === 'scanning'">Browsing auction pages</strong><strong v-else-if="run.phase === 'complete'">Market search completed</strong><strong v-else-if="run.phase === 'stopped'">Market search stopped. Captured prices are saved.</strong><strong v-else class="error">{{ run.error }}</strong><span v-if="run.id">{{ run.page }}/{{ run.form.pages }} pages; {{ run.observed }} observations.</span><span v-if="actualSort">{{ actualSort }}</span><JobCountdown :run="run" label="Market search countdown" /></div>
		<p v-if="run.capture?.error" class="error">Automatic auction recording: {{ run.capture.error }}</p><p v-else class="muted note">Auction pages opened in game are recorded automatically while the Node server is running. UI buttons are excluded. <span v-if="run.capture?.lastAt">{{ run.capture.observed }} observations captured automatically.</span></p>
		<div class="fields period-controls"><label>Period<select :value="view.period" @change="setting('period', $event.target.value)"><option v-for="period in marketPeriods" :key="period.id" :value="period.id">{{ period.label }}</option></select></label><template v-if="view.period === 'custom'"><label>From date and time<input type="datetime-local" :value="view.from" @change="setting('from', $event.target.value)"></label><label>To date and time<input type="datetime-local" :value="view.to" @change="setting('to', $event.target.value)"></label></template><span class="muted note">{{ zone }}. Applies to the library, results and comparisons.</span></div>
		<section class="dark-panel stored-panel" aria-label="Stored items">
			<div class="panel-heading"><h2>Stored items</h2><span class="muted">{{ catalog.total }} variants</span><button class="text-button" @click="local.library = !local.library"><span v-if="local.library">Hide library</span><span v-else>Browse library</span></button></div>
			<div v-if="local.library" class="library">
				<form class="fields catalog-controls" @submit.prevent="$emit('catalog')"><label class="query">Find stored items<input :value="view.catalogSearch" placeholder="Name, type, or enchantment" @input="setting('catalogSearch', $event.target.value)"></label><label>Category<select :value="view.libraryCategory" @change="setting('libraryCategory', $event.target.value)"><option value="all">All categories</option><option value="tools">Tools & weapons</option><option value="armor">Armor</option><option value="blocks">Blocks</option><option value="other">Other</option></select></label><label>Price display<select :value="view.libraryPriceBasis" @change="setting('libraryPriceBasis', $event.target.value)"><option value="item">Per item</option><option value="stack">Per stack</option></select></label><label>Sort<select :value="view.librarySort" @change="setting('librarySort', $event.target.value)"><option value="recent">Recently observed</option><option value="increase">Largest bulk increase</option><option value="discount">Largest price drop</option><option value="name">Item name</option></select></label><button class="game-button" :disabled="catalogLoading">Refresh</button><button class="game-button watchlist-button" type="button" title="Scans each watched item using the Pages to browse setting" :disabled="!enabled || !watchlistItemCount || watchlistRun.running" @click="$emit('refresh-watchlist', view.watchlist)"><span v-if="watchlistRun.running">Scanning {{ watchlistRun.index }}/{{ watchlistRun.total }}: {{ watchlistRun.current }}</span><span v-else>Refresh watchlist ({{ watchlistItemCount }})</span></button></form>
				<div class="catalog-toggles"><label><input type="checkbox" :checked="view.hideFilledShulkers" @change="setting('hideFilledShulkers', $event.target.checked)">Hide filled shulkers</label><label><input type="checkbox" :checked="view.hideEnchanted" @change="setting('hideEnchanted', $event.target.checked)">Hide enchanted items</label><label>Rows<select :value="view.libraryPageSize" @change="setting('libraryPageSize', Number($event.target.value))"><option :value="25">25</option><option :value="50">50</option><option :value="100">100</option></select></label></div>
				<p v-if="catalogLoading" class="muted">Loading stored items...</p><p v-else-if="!catalog.items.length" class="muted">No stored items in this window. Search the auction to capture prices.</p>
				<div v-else class="table-scroll library-scroll"><table class="market-table catalog-table"><caption class="sr-only">Stored item variants</caption><thead><tr><th>Item / variant</th><th class="numeric" title="Median price among the lowest-priced half of listings in the latest scan">Bulk low / {{ view.libraryPriceBasis }}</th><th class="numeric" title="Median prior-scan bulk-low price">Prior bulk / {{ view.libraryPriceBasis }}</th><th class="numeric" title="Change between current and prior bulk-low prices">Bulk change</th><th class="numeric">Lowest ask / {{ view.libraryPriceBasis }}</th><th class="numeric">Scans</th><th>Last seen</th><th>Watch</th></tr></thead><tbody><tr v-for="item in libraryPaged" :key="item.variant" :class="{ chosen: item.variant === view.variant }"><td><button class="item-link" @click="browse(item)"><img v-if="item.iconUrl" :src="item.iconUrl" alt=""><span>{{ item.name }}<small v-if="item.details.length">{{ item.details.join(' / ') }}</small><small v-else>{{ item.itemId }}</small></span></button></td><td class="numeric">{{ money(bulkCurrent(item)) }}</td><td class="numeric"><span v-if="bulkBaseline(item) !== null">{{ money(bulkBaseline(item)) }}</span><span v-else class="muted">--</span></td><td class="numeric" :class="{ positive: bulkIncrease(item) > 0, error: bulkIncrease(item) < 0 }"><span v-if="bulkIncrease(item) !== null">{{ money(bulkCurrent(item) - bulkBaseline(item)) }} ({{ percent(bulkIncrease(item)) }})</span><span v-else class="muted">--</span></td><td class="numeric">{{ money(view.libraryPriceBasis === 'item' ? item.current.min : item.current.minStack) }}</td><td class="numeric">{{ item.scanCount }}</td><td class="date">{{ time(item.latestAt) }}</td><td class="watch-cell"><input type="checkbox" :checked="watchlisted(item)" :aria-label="'Watch ' + item.name" @click.stop @change="toggleWatch(item, $event.target.checked)"></td></tr></tbody></table></div>
				<div v-if="libraryPageCount > 1" class="pagination"><button class="game-button compact-button" :disabled="libraryPage === 0" aria-label="First stored items page" @click="local.libraryPage = 0">|&lt;</button><button class="game-button compact-button" :disabled="libraryPage === 0" aria-label="Previous stored items page" @click="local.libraryPage = libraryPage - 1">&lt;</button><label>Page <select :value="libraryPage" @change="local.libraryPage = Number($event.target.value)"><option v-for="index in libraryPageCount" :key="index" :value="index - 1">{{ index }} / {{ libraryPageCount }}</option></select></label><button class="game-button compact-button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Next stored items page" @click="local.libraryPage = libraryPage + 1">&gt;</button><button class="game-button compact-button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Last stored items page" @click="local.libraryPage = libraryPageCount - 1">&gt;|</button><span>{{ libraryRows.length }} matching variants</span></div>
				<p v-if="catalog.total > catalog.items.length" class="muted">Narrow the filters to browse the remaining stored variants.</p>
			</div>
		</section>
		<section class="dark-panel results-panel">
			<div class="panel-heading"><h2 v-if="historyMode">Stored price history</h2><h2 v-else>Search results</h2><span>{{ distributionCount }} observations</span><button v-if="historyMode" class="text-button" @click="latest">Latest scan</button><button v-if="view.variant" class="text-button" @click="setting('variant', null)">All matching variants</button></div>
			<p v-if="form.stackSize !== null" class="muted note">Results are filtered to stacks of {{ form.stackSize }}. <button class="text-button" :disabled="run.running" @click="compareQuantities">Compare all stack quantities</button></p>
			<MarketDistribution :quantity="view.distributionQuantity" :buy-quantity="view.distributionBuyQuantity" :sell-quantity="view.distributionSellQuantity" :costs="view.fee" :profiles="distributionProfiles" :scope="view.distributionScope" :scale="view.distributionScale" :grouping="view.distributionGrouping" :plot-mode="view.distributionPlot" :price-basis="view.distributionPriceBasis" :price-from="view.distributionPriceFrom" :price-to="view.distributionPriceTo" :trim-percentile="view.distributionTrimPercentile" @setting="setting" />
			<details class="offer-details"><summary>Recorded observations</summary>
			<div class="fields result-controls"><label>Sort results by<select :value="sortBy" @change="$emit('sort', $event.target.value)"><option value="unit-price">Price per item</option><option value="total-price">Total price</option><option value="quantity">Stack size</option><option value="observed-at">Observed time</option><option value="discount">Below prior median</option><option value="margin">Estimated margin</option></select></label><label>Direction<select :value="direction" @change="$emit('direction', $event.target.value)"><option value="asc">Ascending</option><option value="desc">Descending</option></select></label><label>Rows per page<select :value="view.pageSize" @change="setting('pageSize', Number($event.target.value))"><option :value="25">25</option><option :value="50">50</option><option :value="100">100</option></select></label></div>
			<div class="actions filter-toggles"><label><input type="checkbox" :checked="view.grouped" @change="setting('grouped', $event.target.checked)">Group identical observations within each scan</label><label><input type="checkbox" :checked="view.onlyDeals" @change="setting('onlyDeals', $event.target.checked)">Below prior median only</label></div>
			<p v-if="historyLoading" class="muted">Loading stored observations...</p><p v-else-if="!rows.length" class="muted">No matching observations. Change the filters or capture more pages.</p>
			<p v-if="historyTruncated" class="muted">Table contains the latest 1,000 matching observations. Library comparisons include all records in the selected window.</p>
			<div v-if="rows.length" class="table-scroll market-results"><table class="market-table"><caption class="sr-only">Market price observations</caption><thead><tr><th>Item / variant</th><th class="numeric" :aria-sort="ariaSort('quantity')"><button @click="sort('quantity')">Qty</button></th><th class="numeric" :aria-sort="ariaSort('unit-price')"><button @click="sort('unit-price')">Price / item</button></th><th class="numeric" :aria-sort="ariaSort('total-price')"><button @click="sort('total-price')">Price / stack</button></th><th class="numeric">Price / {{ view.compareSize }} units</th><th class="numeric" :aria-sort="ariaSort('discount')"><button @click="sort('discount')">Below prior</button></th><th class="numeric" :aria-sort="ariaSort('margin')"><button @click="sort('margin')">Est. margin</button></th><th class="numeric">Seen</th><th :aria-sort="ariaSort('observed-at')"><button @click="sort('observed-at')">Observed</button></th></tr></thead><tbody><template v-for="item in paged" :key="item.id"><tr class="listing" :class="{ chosen: local.selected === item.id }"><td><button class="item-link" :aria-expanded="local.selected === item.id" @click="local.selected = local.selected === item.id ? null : item.id"><img v-if="item.iconUrl" :src="item.iconUrl" alt=""><span>{{ item.name }}<small v-if="item.details.length" :title="item.details.join(' / ')">{{ item.details.join(' / ') }}</small><small v-else>{{ item.itemId }}</small></span></button></td><td class="numeric">x{{ item.quantity }}</td><td class="numeric unit-price"><span v-if="item.approximate">~</span>{{ money(item.unitPrice) }}</td><td class="numeric"><span v-if="item.approximate">~</span>{{ money(item.price) }}</td><td class="numeric"><span v-if="item.approximate">~</span>{{ money(item.unitPrice * view.compareSize) }}</td><td class="numeric" :class="{ positive: item.deal?.discount > 0 }"><span v-if="item.deal">{{ percent(item.deal.discount) }}</span><span v-else class="muted">--</span></td><td class="numeric" :class="{ positive: item.deal?.margin > 0, error: item.deal?.margin < 0 }"><span v-if="item.deal">{{ money(item.deal.margin) }}</span><span v-else class="muted">--</span></td><td class="numeric muted">{{ item.occurrences }}</td><td class="date" :title="time(item.observedAt)">{{ time(item.observedAt) }}</td></tr><tr v-if="local.selected === item.id" class="row-detail"><td colspan="9"><div class="expanded"><TooltipLines :item="item" /><div class="muted"><p>{{ item.itemId }} / page {{ item.page }}</p><p>Observed {{ time(item.observedAt) }}</p><p v-if="item.deal">Reference: {{ money(item.deal.baseline) }} per item from {{ item.deal.scans }} earlier scans of this variant.</p><p v-else>No earlier comparable scan in the library window.</p><p>{{ item.occurrences }} observations in this row; repeated listings may be present.</p></div></div></td></tr></template></tbody></table></div>
			<div v-if="rows.length" class="pagination"><span>Page {{ page + 1 }} / {{ pageCount }}</span><button class="game-button compact-button" :disabled="page === 0" @click="local.page = page - 1">Previous results</button><button class="game-button compact-button" :disabled="page + 1 >= pageCount" @click="local.page = page + 1">Next results</button></div>
			</details>
			<details class="market-help"><summary>About recorded offers</summary><p class="muted note">Price / stack uses the listed quantity. Price comparisons use earlier scan medians for this item variant. Estimates use asking prices and do not confirm demand, availability or completed sales. A leading ~ means the server abbreviated the source price.</p></details>
		</section>
	</section>
</template>
<script setup>
import { computed, reactive, onMounted } from 'vue';
import { auctionSorts, marketMatches, sortMarket, validateMarketForm } from '../../../shared/market.js';
import { marketPeriods, marketPeriodBounds } from '../../../shared/market-period.js';
import { groupMarketRows, marketDeal } from '../../../shared/market-analysis.js';
import JobCountdown from './JobCountdown.vue';
import TooltipLines from './TooltipLines.vue';
import { marketDistributions } from '../../../shared/market-distribution.js';
import MarketDistribution from './MarketDistribution.vue';
const props = defineProps({ form: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, historyMode: Boolean, historyLoading: Boolean, historyTruncated: Boolean, distributions: { type: Array, required: true }, history: { type: Array, required: true }, sortBy: { type: String, required: true }, direction: { type: String, required: true }, view: { type: Object, required: true }, catalog: { type: Object, required: true }, catalogLoading: Boolean, watchlistRun: { type: Object, required: true } });
const emit = defineEmits(['update:form', 'search', 'stop', 'history', 'latest', 'sort', 'direction', 'setting', 'catalog', 'browse', 'refresh-watchlist']);
const local = reactive({ library: true, libraryPage: 0, page: 0, selected: null });
onMounted(() => emit('catalog'));
function update(key, value) { local.page = 0; emit('update:form', { ...props.form, [key]: value }); }
function setting(key, value) { local.page = 0; local.libraryPage = 0; emit('setting', key, value); }
function compareQuantities() { update('stackSize', null); history(); }
function history() { local.page = 0; emit('history'); }
function latest() { local.page = 0; emit('latest'); }
function browse(item) { local.page = 0; local.selected = null; emit('browse', item); }
function watchlisted(item) { return props.view.watchlist.some(entry => entry.variant === item.variant); }
function toggleWatch(item, checked) { const list = props.view.watchlist.filter(entry => entry.variant !== item.variant); if (checked) list.push({ variant: item.variant, itemId: item.itemId, name: item.name }); setting('watchlist', list); }
function sort(key) { if (props.sortBy === key) emit('direction', props.direction === 'asc' ? 'desc' : 'asc'); else { emit('sort', key); emit('direction', ['discount', 'margin', 'observed-at'].includes(key) ? 'desc' : 'asc'); } local.page = 0; }
function ariaSort(key) { if (props.sortBy !== key) return 'none'; return props.direction === 'asc' ? 'ascending' : 'descending'; }
const valid = computed(() => { try { validateMarketForm(props.form); return true; } catch { return false; } });
const bounds = computed(() => { try { return marketPeriodBounds(props.view.period, Math.max(Date.now(), props.run.results.at(-1)?.observedAt || 0), props.view.from, props.view.to); } catch { return null; } });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const filtered = computed(() => (props.historyMode ? props.history : props.run.results).filter(item => bounds.value && item.observedAt >= bounds.value.from && item.observedAt <= bounds.value.to && marketMatches(item, props.form) && (!props.view.variant || item.variant === props.view.variant)));
const distributionProfiles = computed(() => props.historyMode ? props.distributions.filter(profile => !props.view.variant || profile.variant === props.view.variant) : marketDistributions(filtered.value));
const distributionCount = computed(() => distributionProfiles.value.reduce((sum, profile) => sum + profile.all.observations, 0));
const variants = computed(() => [...new Set(filtered.value.map(item => item.variant))]);
const library = computed(() => new Map([...props.catalog.items, ...(props.catalog.references || [])].map(group => [group.variant, group])));

const rows = computed(() => {
	const base = props.view.grouped ? groupMarketRows(filtered.value) : filtered.value.map(row => ({ ...row, occurrences: 1 }));
	const enriched = base.map(row => ({ ...row, deal: marketDeal(row, library.value.get(row.variant), props.view.fee) })).filter(row => !props.view.onlyDeals || row.deal?.discount > 0);
	if (['discount', 'margin'].includes(props.sortBy)) return enriched.sort((a, b) => { const av = a.deal?.[props.sortBy]; const bv = b.deal?.[props.sortBy]; if (av === undefined) return bv === undefined ? 0 : 1; if (bv === undefined) return -1; return (av - bv) * (props.direction === 'asc' ? 1 : -1); });
	return sortMarket(enriched, props.sortBy, props.direction);
});
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / props.view.pageSize)));
const page = computed(() => Math.min(local.page, pageCount.value - 1));
const paged = computed(() => rows.value.slice(page.value * props.view.pageSize, (page.value + 1) * props.view.pageSize));
function category(item) { const id = item.itemId.split(':').at(-1); if (/(helmet|chestplate|leggings|boots|elytra|shield)$/.test(id)) return 'armor'; if (/(pickaxe|axe|shovel|hoe|sword|trident|bow|crossbow|fishing_rod|shears|flint_and_steel|brush)$/.test(id)) return 'tools'; if (/(block|ore|stone|dirt|sand|log|planks|brick|glass|concrete|wool|terracotta|slab|stairs|fence|wall)$/.test(id) || id.endsWith('_block') || id.endsWith('_ore')) return 'blocks'; return 'other'; }
function isFilledShulker(item) { return item.itemId.endsWith('shulker_box') && item.details.some(line => /^Contains\s+[1-9]\d*\s+stack/i.test(line)); }
function isEnchanted(item) { return item.details.some(line => /^(?:Protection|Fire Protection|Blast Protection|Projectile Protection|Feather Falling|Respiration|Aqua Affinity|Thorns|Depth Strider|Frost Walker|Soul Speed|Swift Sneak|Sharpness|Smite|Bane of Arthropods|Knockback|Fire Aspect|Looting|Sweeping Edge|Efficiency|Silk Touch|Fortune|Power|Punch|Flame|Infinity|Luck of the Sea|Lure|Loyalty|Impaling|Riptide|Channeling|Multishot|Quick Charge|Piercing|Unbreaking|Mending|Curse of Binding|Curse of Vanishing|Density|Breach|Wind Burst)(?:\s|$)/i.test(line) || /^[A-Za-z][A-Za-z '’+-]*\s+(?:[1-9]|[IVXLCDM]+)$/i.test(line)); }
function bulkCurrent(item) { return props.view.libraryPriceBasis === 'stack' ? item.current.bulkStackMedian : item.current.bulkMedian; }
function bulkBaseline(item) { return props.view.libraryPriceBasis === 'stack' ? item.bulkStackBaseline : item.bulkBaseline; }
function bulkIncrease(item) { return props.view.libraryPriceBasis === 'stack' ? item.bulkStackIncrease : item.bulkIncrease; }
const libraryRows = computed(() => props.catalog.items.filter(item => (!props.view.hideFilledShulkers || !isFilledShulker(item)) && (!props.view.hideEnchanted || !isEnchanted(item)) && (props.view.libraryCategory === 'all' || category(item) === props.view.libraryCategory)).sort((a, b) => props.view.librarySort === 'name' ? a.name.localeCompare(b.name) : props.view.librarySort === 'discount' ? (b.discount ?? -Infinity) - (a.discount ?? -Infinity) : props.view.librarySort === 'increase' ? (bulkIncrease(b) ?? -Infinity) - (bulkIncrease(a) ?? -Infinity) : b.latestAt - a.latestAt));
const libraryPageCount = computed(() => Math.max(1, Math.ceil(libraryRows.value.length / props.view.libraryPageSize)));
const libraryPage = computed(() => Math.min(local.libraryPage, libraryPageCount.value - 1));
const libraryPaged = computed(() => libraryRows.value.slice(libraryPage.value * props.view.libraryPageSize, (libraryPage.value + 1) * props.view.libraryPageSize));
const watchlistItemCount = computed(() => new Set(props.view.watchlist.map(entry => entry.itemId)).size);
const actualSort = computed(() => auctionSorts.find(sort => sort.id === props.run.actualSort)?.label);
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
function money(value) { return '$' + currency.format(value).replace(/[KMBT]$/, suffix => suffix.toLowerCase()); }
function percent(value) { return number.format(value) + '%'; }
function time(value) { return new Date(value).toLocaleString(); }
</script>
<style scoped>
.offer-details { display: block; }
.offer-details > summary { cursor: pointer; padding-block: var(--gap-sm); color: var(--muted); }
.offer-details[open] > :not(summary) { margin-block: var(--gap-sm); }
.compare-quantity { display: flex; gap: var(--gap-sm); align-items: center; font-size: var(--market-label-size); }
.compare-quantity input { width: var(--tax-input-width); }
.catalog-toggles { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap) var(--gap-lg); padding-block: var(--gap-xs); font-size: var(--market-label-size); }
.catalog-toggles label { display: flex; align-items: center; gap: var(--gap-xs); }
.catalog-toggles input { width: auto; min-height: 0; }
.catalog-toggles select, .pagination select { min-height: 34px; padding: var(--gap-xs) var(--gap-sm); }
.market-help { border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.market-help summary { cursor: help; color: var(--muted); font-size: var(--market-label-size); }
.market-help p { max-width: 720px; padding-top: var(--gap-sm); }
.market-view { container-type: inline-size; }
.market-view, .market-form, .results-panel, .stored-panel, .library { display: flex; flex-direction: column; gap: var(--gap-sm); }
.fields, .actions, .market-status, .pagination { display: flex; flex-wrap: wrap; align-items: end; gap: var(--gap-sm); }
.fields label { flex: 1; min-width: var(--market-field-width); display: flex; flex-direction: column; gap: var(--gap-xs); font-size: var(--market-label-size); }
.fields .query { flex-grow: 3; }
.fields input, .fields select, .requirements textarea { width: 100%; min-width: 0; }
.requirements summary { cursor: pointer; color: var(--muted); }
.requirements label { display: flex; flex-direction: column; gap: var(--gap-sm); margin-block: var(--gap-sm); }
.market-status { align-items: center; font-size: var(--market-label-size); }
.table-scroll { overflow-x: auto; overflow-y: hidden; max-width: 100%; border: 1px solid var(--line); }
.market-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--market-label-size); white-space: nowrap; }
.market-table th, .market-table td { padding: var(--gap-xs) var(--gap-sm); border-bottom: 1px solid var(--line); text-align: left; height: var(--market-row-height); }
.market-table th { z-index: 2; background: var(--bg); color: var(--muted); font-weight: normal; }
.market-table th button { color: inherit; background: none; border: 0; padding: 0; text-align: inherit; }
.market-table th[aria-sort='ascending'], .market-table th[aria-sort='descending'] { color: var(--accent); }
.market-table .numeric { text-align: right; font-variant-numeric: tabular-nums; }
.watch-cell { text-align: center !important; }
.watch-cell input { width: auto; min-height: 0; }
.market-table tbody tr:nth-child(even) { background: var(--market-stripe); }
.market-table tbody tr:hover, .market-table tr.chosen { background: var(--market-hover); }
.market-table th:first-child, .market-table td:first-child { position: sticky; left: 0; z-index: 1; background: var(--dark-border); }
.market-table th:first-child { z-index: 3; background: var(--bg); }
.item-link { display: flex; align-items: center; gap: var(--gap-sm); width: var(--market-item-width); max-width: var(--market-item-width); min-height: var(--market-row-height); border: none; background: none; text-align: left; padding: 0; color: var(--text); }
.item-link img { width: var(--market-dense-icon); height: var(--market-dense-icon); image-rendering: pixelated; object-fit: contain; flex: none; }
.item-link > span { overflow: hidden; text-overflow: ellipsis; }
.item-link small { display: block; overflow: hidden; text-overflow: ellipsis; color: var(--muted); font-size: var(--market-meta-size); }
.date { color: var(--muted); font-size: var(--market-meta-size); }
.unit-price { color: var(--price-listed); }
.positive { color: var(--online); }
.analytics { display: flex; flex-wrap: wrap; border-block: 1px solid var(--line); padding-block: var(--gap-sm); gap: var(--gap) var(--gap-lg); }
.analytics > div { display: flex; flex-direction: column; gap: var(--gap-xs); }
.analytics span, .note { font-size: var(--market-meta-size); color: var(--muted); }
.analytics strong { font-size: var(--market-label-size); font-weight: normal; }
.filter-toggles { font-size: var(--market-label-size); }
.filter-toggles label { display: flex; align-items: center; gap: var(--gap-xs); }
.filter-toggles input { width: auto; min-height: 0; }
.pagination { align-items: center; font-size: var(--market-label-size); }
.pagination label { display: flex; align-items: center; gap: var(--gap-xs); }
.expanded { display: flex; flex-wrap: wrap; gap: var(--gap-lg); white-space: normal; padding: var(--gap-sm); }
.market-table .row-detail td { position: static; }
@container (max-width: 760px) { .results-panel > .panel-heading { flex-wrap: wrap; } .results-panel > .panel-heading h2 { flex: 1 0 100%; } .item-link { width: var(--market-mobile-item-width); max-width: var(--market-mobile-item-width); } }
</style>
