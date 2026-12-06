<template>
	<section class="market-view" aria-label="Market">
		<header class="market-header">
			<div class="market-title-row">
				<h1>Market</h1>
				<div class="capture-pill" :class="{ active: !capture?.error, errored: Boolean(capture?.error) }" role="status">
					<span class="status-dot" aria-hidden="true"></span>
					<span v-if="capture?.error">Recording error</span>
					<span v-else-if="capture?.lastAt">{{ capture.observed }} recorded</span>
					<span v-else>Auto-recording</span>
				</div>
				<button type="button" class="icon-help-btn" popovertarget="market-capture-info" aria-label="How market data is recorded" title="About market data">?</button>
				<div id="market-capture-info" class="obs-popover" popover>
					<div class="popover-body">
						<strong>Passively captured auction data</strong>
						<p>Auction pages you browse in-game or on Buy Auction are recorded automatically. Overpriced listings that never sell are filtered out of buy/sell estimates and charts by default.</p>
						<p v-if="capture?.lastAt" class="capture-stat">{{ capture.observed }} listings captured this session.</p>
						<p class="capture-zone">Timezone: {{ zone }}. Estimates use asking prices, not completed sales.</p>
					</div>
				</div>
			</div>

			<div class="period-bar" role="group" aria-label="Time window">
				<div class="period-pills">
					<button v-for="preset in quickPeriods" :key="preset.id" type="button" class="period-pill" :class="{ active: view.period === preset.id }" :aria-pressed="view.period === preset.id" @click="setting('period', preset.id)">{{ preset.short }}</button>
				</div>
				<label class="period-select-wrap">
					<span class="sr-only">Period</span>
					<select :value="view.period" aria-label="Period" @change="setting('period', $event.target.value)">
						<option v-for="period in marketPeriods" :key="period.id" :value="period.id">{{ period.label }}</option>
					</select>
				</label>
			</div>
		</header>

		<div v-if="view.period === 'custom'" class="custom-period-bar">
			<label class="date-field">
				<span>From date and time</span>
				<input type="datetime-local" :value="view.from" @change="setting('from', $event.target.value)">
			</label>
			<label class="date-field">
				<span>To date and time</span>
				<input type="datetime-local" :value="view.to" @change="setting('to', $event.target.value)">
			</label>
			<span class="zone-note">{{ zone }}</span>
		</div>

		<p v-if="capture?.error" class="capture-error" role="alert">Automatic auction recording: {{ capture.error }}</p>

		<!-- Master View: Buy / Sell Market Screener -->
		<section v-if="!detailOpen" class="obsidian-card stored-panel" aria-label="Recorded items">
			<header class="catalog-toolbar">
				<label class="catalog-search">
					<span class="sr-only">Search recorded items</span>
					<UiIcon name="search" class="search-icon" />
					<input :value="view.catalogSearch" type="search" aria-label="Search recorded items" placeholder="Search items, IDs, or enchantments..." @input="onSearchInput($event.target.value)">
				</label>

				<div class="catalog-controls">
					<label class="inline-field">
						<span class="sr-only">Category</span>
						<select :value="view.libraryCategory" aria-label="Category" @change="setting('libraryCategory', $event.target.value)">
							<option value="all">All categories</option>
							<option value="tools">Tools &amp; weapons</option>
							<option value="armor">Armor</option>
							<option value="blocks">Blocks</option>
							<option value="other">Other</option>
						</select>
					</label>

					<label class="inline-field">
						<span class="sr-only">Sort items</span>
						<select :value="librarySort" aria-label="Sort items" @change="setting('librarySort', $event.target.value)">
							<option value="active">Most active</option>
							<option value="recent">Recently seen</option>
							<option value="drop">Cheapest vs history</option>
							<option value="rise">Highest vs history</option>
							<option value="name">Name (A–Z)</option>
						</select>
					</label>

					<div class="seg-mini" role="group" aria-label="Price display">
						<button type="button" class="seg-mini-btn" :class="{ active: view.libraryPriceBasis === 'item' }" :aria-pressed="view.libraryPriceBasis === 'item'" @click="setBasis('item')">Item</button>
						<button type="button" class="seg-mini-btn" :class="{ active: view.libraryPriceBasis === 'stack' }" :aria-pressed="view.libraryPriceBasis === 'stack'" @click="setBasis('stack')">Stack</button>
					</div>

					<button type="button" class="mkt-btn mkt-btn-sm mkt-btn-ghost" :class="{ active: activeFilterCount > 0 }" popovertarget="market-catalog-filters" aria-label="Catalog display filters" title="Filter options">
						<UiIcon name="filter" />
						<span>Filters</span>
						<span v-if="activeFilterCount > 0" class="filter-count">{{ activeFilterCount }}</span>
					</button>
					<div id="market-catalog-filters" class="obs-popover" popover>
						<div class="popover-body filter-popover-body">
							<strong>Catalog filters</strong>
							<label class="switch-label">
								<input type="checkbox" class="switch-input" :checked="view.hideFilledShulkers" @change="setting('hideFilledShulkers', $event.target.checked)">
								<span class="switch-track" aria-hidden="true"></span>
								<span>Hide filled shulkers</span>
							</label>
							<label class="switch-label">
								<input type="checkbox" class="switch-input" :checked="view.hideEnchanted" @change="setting('hideEnchanted', $event.target.checked)">
								<span class="switch-track" aria-hidden="true"></span>
								<span>Hide enchanted items</span>
							</label>
							<label class="popover-select-row">
								<span>Rows per page</span>
								<select :value="view.libraryPageSize" @change="setting('libraryPageSize', Number($event.target.value))">
									<option :value="25">25</option>
									<option :value="50">50</option>
									<option :value="100">100</option>
								</select>
							</label>
						</div>
					</div>

					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost icon-only-btn" type="button" :disabled="catalogLoading" aria-label="Refresh recorded items" title="Refresh recorded items" @click="$emit('catalog')">
						<UiIcon name="refresh" />
					</button>

					<button v-if="lastItem" class="mkt-btn mkt-btn-sm mkt-btn-primary" type="button" @click="browse(lastItem)">
						<span>{{ lastItem.name }}</span>
						<UiIcon name="chevron-right" />
					</button>
				</div>
			</header>

			<p v-if="catalogLoading && !catalog.items.length" class="empty-state">Loading recorded items...</p>
			<div v-else-if="!libraryRows.length" class="empty-state">
				<template v-if="view.catalogSearch.trim()">
					No recorded items match "{{ view.catalogSearch.trim() }}".
					<button type="button" class="inline-link" @click="onSearchInput('')">Clear search</button>
				</template>
				<template v-else>
					No listings recorded in this time window yet. Browse the DonutSMP Auction House in-game or on the Buy Auction tab and prices will appear here automatically.
				</template>
			</div>
			<div v-else class="table-scroll library-scroll">
				<table class="market-table catalog-table">
					<caption class="sr-only">Passively recorded auction items</caption>
					<thead>
						<tr>
							<th class="col-item">Item</th>
							<th class="col-spark">Trend</th>
							<th class="numeric" title="Lower-end competitive asking price (good deal threshold)">Buy below</th>
							<th class="numeric" title="Realistic competitive selling price (median of the cheaper half of listings, ignoring unrealistic high asks)">Sell around / {{ view.libraryPriceBasis }}</th>
							<th class="numeric" title="Change in competitive price across this time window">Trend %</th>
							<th class="numeric" title="Total recorded listings in this time window">Listings</th>
							<th>Last seen</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="item in libraryPaged" :key="item.variant" :class="{ chosen: item.variant === activeVariant }">
							<td class="col-item">
								<button class="item-link" type="button" @click="browse(item)">
									<img v-if="item.iconUrl" :src="item.iconUrl" alt="">
									<span v-else class="item-placeholder" aria-hidden="true"></span>
									<span class="item-text">
										<span class="item-name">{{ item.name }}</span>
										<small v-if="item.details.length" :title="item.details.join(' / ')">{{ item.details.join(' / ') }}</small>
										<small v-else>{{ shortId(item.itemId) }}</small>
									</span>
								</button>
							</td>
							<td class="col-spark">
								<svg v-if="sparkPath(item)" class="sparkline" viewBox="0 0 56 18" aria-hidden="true">
									<polyline :points="sparkPath(item)" :class="sparkTone(item)" />
								</svg>
								<span v-else class="muted spark-flat">--</span>
							</td>
							<td class="numeric val-green">{{ money(buyBelowPrice(item)) }}</td>
							<td class="numeric price-primary">{{ money(sellAroundPrice(item)) }}</td>
							<td class="numeric">
								<span v-if="periodChange(item) !== null" class="change-chip" :class="{ positive: periodChange(item) > 0, negative: periodChange(item) < 0 }">
									{{ periodChange(item) > 0 ? '+' : '' }}{{ percent(periodChange(item)) }}
								</span>
								<span v-else class="muted">--</span>
							</td>
							<td class="numeric muted">{{ item.observations }}</td>
							<td class="date" :title="time(item.latestAt)">{{ shortTime(item.latestAt) }}</td>
						</tr>
					</tbody>
				</table>
			</div>

			<div v-if="libraryPageCount > 1" class="pagination">
				<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage === 0" aria-label="First page" @click="local.libraryPage = 0">|&lt;</button>
				<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage === 0" aria-label="Previous page" @click="local.libraryPage = libraryPage - 1">&lt;</button>
				<label class="inline-field">
					<span>Page</span>
					<select :value="libraryPage" @change="local.libraryPage = Number($event.target.value)">
						<option v-for="index in libraryPageCount" :key="index" :value="index - 1">{{ index }} / {{ libraryPageCount }}</option>
					</select>
				</label>
				<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Next page" @click="local.libraryPage = libraryPage + 1">&gt;</button>
				<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Last page" @click="local.libraryPage = libraryPageCount - 1">&gt;|</button>
				<span class="page-meta">{{ libraryRows.length }} matching items</span>
			</div>
		</section>

		<!-- Detail View: Buy / Sell Decision Workspace -->
		<section v-else class="obsidian-card results-panel" aria-label="Item buy and sell insights">
			<header class="card-header results-header">
				<div class="card-title-group">
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost back-btn" type="button" @click="backToLibrary">
						<UiIcon name="chevron-left" />
						<span>Back</span>
					</button>
					<span class="header-divider" aria-hidden="true"></span>
					<img v-if="activeItemIcon" :src="activeItemIcon" class="active-item-icon" alt="">
					<div class="results-title-stack">
						<div class="results-title-line">
							<h2>{{ activeProfile?.name || activeCatalogItem?.name || 'Item insights' }}</h2>
							<span v-if="activeProfile?.details?.length" class="active-variant-badge">{{ activeProfile.details.join(' / ') }}</span>
						</div>
						<span class="results-submeta">
							{{ distributionCount }} listings<template v-if="activeProfile"> · {{ activeProfile.scans }} {{ activeProfile.scans === 1 ? 'snapshot' : 'snapshots' }}</template><template v-if="activeItemId"> · {{ shortId(activeItemId) }}</template>
						</span>
					</div>
				</div>
				<div class="card-header-actions">
					<button v-if="activeItemName" class="mkt-btn mkt-btn-sm mkt-btn-ghost buy-auction-btn" type="button" :title="openBuyTitle" @click="openInBuy">
						<UiIcon name="buy" />
						<span>Buy in Auction</span>
					</button>
					<div class="seg-mini" role="group" aria-label="Price basis">
						<button type="button" class="seg-mini-btn" :class="{ active: view.distributionPriceBasis === 'item' }" :aria-pressed="view.distributionPriceBasis === 'item'" @click="setBasis('item')">Item</button>
						<button type="button" class="seg-mini-btn" :class="{ active: view.distributionPriceBasis === 'stack' }" :aria-pressed="view.distributionPriceBasis === 'stack'" @click="setBasis('stack')">Stack</button>
					</div>
				</div>
			</header>

			<div v-if="historyLoading && !activeProfile" class="empty-state">Loading price history...</div>
			<div v-else class="results-body">
				<div v-if="decisionStats" class="kpi-strip">
					<div class="kpi-card kpi-buy">
						<span class="kpi-label">Good buy zone / {{ decisionStats.unitLabel }}</span>
						<div class="kpi-value-row">
							<strong class="kpi-val val-green">≤ {{ money(decisionStats.buyTarget) }}</strong>
							<span v-if="decisionStats.floorDiscount > 0" class="change-chip positive">-{{ percent(decisionStats.floorDiscount) }}</span>
						</div>
						<span class="kpi-sub">
							Floor {{ money(decisionStats.floor) }}<template v-if="decisionStats.cheapestQty && view.distributionPriceBasis === 'item'"> · cheapest on x{{ decisionStats.cheapestQty }}</template>
						</span>
					</div>

					<div class="kpi-card kpi-sell">
						<span class="kpi-label">Realistic sell price / {{ decisionStats.unitLabel }}</span>
						<div class="kpi-value-row">
							<strong class="kpi-val val-blue">{{ money(decisionStats.sellLow) }}<template v-if="decisionStats.sellHigh > decisionStats.sellLow * 1.03"> – {{ money(decisionStats.sellHigh) }}</template></strong>
							<span v-if="decisionStats.change !== null" class="change-chip" :class="{ positive: decisionStats.change > 0, negative: decisionStats.change < 0 }">
								{{ decisionStats.change > 0 ? '+' : '' }}{{ percent(decisionStats.change) }}
							</span>
						</div>
						<span class="kpi-sub">Competitive asks (ignores unsold high outliers)</span>
					</div>

					<div class="kpi-card" :class="'signal-' + decisionStats.signalTone">
						<span class="kpi-label">Market signal</span>
						<div class="kpi-value-row">
							<strong class="kpi-val">{{ decisionStats.signalTitle }}</strong>
						</div>
						<span class="kpi-sub">{{ decisionStats.signalSub }}</span>
					</div>
				</div>

				<MarketTrend
					:observations="itemObservations"
					:price-basis="view.distributionPriceBasis"
					:selected-quantity="view.heatmapQuantity"
					@quantity="setting('heatmapQuantity', $event)"
					@active-quantity="local.heatmapQty = $event"
				/>

				<MarketDistribution
					:quantity="view.distributionQuantity"
					:profiles="distributionProfiles"
					:scope="view.distributionScope"
					:scale="view.distributionScale"
					:plot-mode="view.distributionPlot"
					:price-basis="view.distributionPriceBasis"
					@setting="setting"
					@variant="local.selectedProfileVariant = $event"
				/>
			</div>
		</section>
	</section>
</template>

<script setup>
import { computed, reactive, onMounted, onUnmounted } from 'vue';
import { marketPeriods, marketPeriodBounds } from '../../../shared/market-period.js';
import { summarizeMarket } from '../../../shared/market-analysis.js';
import MarketDistribution from './MarketDistribution.vue';
import MarketTrend from './MarketTrend.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	capture: { type: Object, default: null },
	historyMode: Boolean,
	historyLoading: Boolean,
	distributions: { type: Array, required: true },
	history: { type: Array, required: true },
	view: { type: Object, required: true },
	catalog: { type: Object, required: true },
	catalogLoading: Boolean,
	lastItem: { type: Object, default: null },
});

const emit = defineEmits(['setting', 'catalog', 'browse', 'close', 'open-buy']);
const local = reactive({
	libraryPage: 0,
	selectedProfileVariant: '',
	heatmapQty: null,
});

const quickPeriods = [
	{ id: '24h', short: '24h' },
	{ id: '7d', short: '7d' },
	{ id: '30d', short: '30d' },
	{ id: 'all', short: 'All' },
];

let searchTimer;
onMounted(() => { if (!props.historyMode) emit('catalog'); });
onUnmounted(() => clearTimeout(searchTimer));

const detailOpen = computed(() => props.historyMode);

function scrollTop() { document.querySelector('.app-body')?.scrollTo({ top: 0, behavior: 'instant' }); }
function setting(key, value) { local.libraryPage = 0; emit('setting', key, value); }
function setBasis(basis) {
	setting('libraryPriceBasis', basis);
	setting('distributionPriceBasis', basis);
}
function onSearchInput(value) {
	setting('catalogSearch', value);
	clearTimeout(searchTimer);
	if (props.catalog.total > props.catalog.items.length || !value.trim()) {
		searchTimer = setTimeout(() => emit('catalog'), 220);
	}
}
function browse(item) {
	local.selectedProfileVariant = item.variant;
	emit('browse', item);
	scrollTop();
}
function backToLibrary() {
	emit('close');
	scrollTop();
}

const bounds = computed(() => { try { return marketPeriodBounds(props.view.period, Date.now(), props.view.from, props.view.to); } catch { return null; } });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const distributionProfiles = computed(() => props.distributions.filter(profile => !props.view.variant || profile.variant === props.view.variant));
const distributionCount = computed(() => distributionProfiles.value.reduce((sum, profile) => sum + profile.all.observations, 0));
const library = computed(() => new Map([...props.catalog.items, ...(props.catalog.references || [])].map(group => [group.variant, group])));

const activeProfile = computed(() => {
	if (!distributionProfiles.value.length) return null;
	if (props.view.variant) {
		const exact = distributionProfiles.value.find(p => p.variant === props.view.variant);
		if (exact) return exact;
	}
	if (local.selectedProfileVariant) {
		const chosen = distributionProfiles.value.find(p => p.variant === local.selectedProfileVariant);
		if (chosen) return chosen;
	}
	return distributionProfiles.value[0];
});

const activeVariant = computed(() => props.view.variant || activeProfile.value?.variant || null);
const activeCatalogItem = computed(() => (activeVariant.value ? library.value.get(activeVariant.value) : null) || null);
const activeItemId = computed(() => activeProfile.value?.itemId || activeCatalogItem.value?.itemId || '');
const activeItemName = computed(() => activeProfile.value?.name || activeCatalogItem.value?.name || '');
const activeItemIcon = computed(() => activeCatalogItem.value?.iconUrl || props.history.find(r => r.variant === activeVariant.value && r.iconUrl)?.iconUrl || '');
const openBuyTitle = computed(() => {
	const qty = typeof local.heatmapQty === 'number' ? ` (x${local.heatmapQty})` : '';
	return `Buy ${activeItemName.value}${qty} in Auction`;
});
function openInBuy() {
	if (!activeItemName.value) return;
	emit('open-buy', {
		name: activeItemName.value,
		itemId: activeItemId.value,
		quantity: typeof local.heatmapQty === 'number' ? local.heatmapQty : null,
		details: activeProfile.value?.details || activeCatalogItem.value?.details || [],
	});
}

const itemObservations = computed(() =>
	props.history.filter(row =>
		bounds.value
		&& row.observedAt >= bounds.value.from
		&& row.observedAt <= bounds.value.to
		&& (!activeVariant.value || row.variant === activeVariant.value)
	)
);

const fallbackSummaries = computed(() => (itemObservations.value.length ? summarizeMarket(itemObservations.value) : []));
const variantScans = computed(() => {
	const fromLib = activeCatalogItem.value?.scans;
	if (fromLib && fromLib.length > 1) return fromLib;
	const summary = activeVariant.value
		? fallbackSummaries.value.find(s => s.variant === activeVariant.value)
		: fallbackSummaries.value[0];
	return summary?.scans || fromLib || [];
});

function quantile(sorted, fraction) {
	if (!sorted.length) return 0;
	const pos = (sorted.length - 1) * fraction;
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const decisionStats = computed(() => {
	const profile = activeProfile.value;
	if (!profile) return null;
	const latestDist = profile.latest;
	const periodDist = profile.all;
	const scans = variantScans.value;
	const latestScan = scans.at(-1);
	const perStack = props.view.distributionPriceBasis === 'stack';

	let unitLabel = 'item';
	let floor = latestDist.min;
	let buyTarget = latestScan?.lower ?? latestDist.lower;
	let sellLow = latestScan?.bulkMedian ?? latestDist.lower;
	let sellHigh = latestScan?.median ?? latestDist.median;
	let change = null;

	if (perStack) {
		const sizes = periodDist.sizes;
		const dominant = sizes.length
			? [...sizes].sort((a, b) => b.observations - a.observations || b.quantity - a.quantity)[0].quantity
			: 1;
		const targetQty = typeof local.heatmapQty === 'number' && sizes.some(s => s.quantity === local.heatmapQty)
			? local.heatmapQty
			: (sizes.find(s => s.quantity === 64)?.quantity ?? dominant);
		unitLabel = targetQty > 1 ? `x${targetQty} stack` : 'stack';

		const matchingObs = itemObservations.value.filter(row => row.quantity === targetQty);
		const byScan = new Map();
		for (const row of matchingObs) {
			const key = row.scanId || 'scan';
			if (!byScan.has(key)) byScan.set(key, { at: row.observedAt, prices: [] });
			const bucket = byScan.get(key);
			bucket.at = Math.max(bucket.at, row.observedAt);
			bucket.prices.push(row.price);
		}
		const orderedScans = [...byScan.values()].sort((a, b) => a.at - b.at);
		const latestPrices = orderedScans.length
			? [...orderedScans.at(-1).prices].sort((a, b) => a - b)
			: matchingObs.map(r => r.price).sort((a, b) => a - b);

		if (latestPrices.length) {
			floor = latestPrices[0];
			buyTarget = quantile(latestPrices, 0.25);
			const lowerHalf = latestPrices.slice(0, Math.max(1, Math.ceil(latestPrices.length / 2)));
			sellLow = quantile(lowerHalf, 0.5);
			sellHigh = quantile(latestPrices, 0.5);
		} else {
			floor = latestScan?.minStack ?? latestDist.min * targetQty;
			buyTarget = latestDist.lower * targetQty;
			sellLow = latestScan?.bulkStackMedian ?? latestDist.lower * targetQty;
			sellHigh = latestDist.median * targetQty;
		}
		if (orderedScans.length > 1) {
			const firstSorted = [...orderedScans[0].prices].sort((a, b) => a - b);
			const firstLower = firstSorted.slice(0, Math.max(1, Math.ceil(firstSorted.length / 2)));
			const firstComp = quantile(firstLower, 0.5);
			if (firstComp > 0) change = ((sellLow - firstComp) / firstComp) * 100;
		}
	} else {
		const firstComp = scans.length > 1 ? (scans[0].bulkMedian ?? scans[0].median) : null;
		const lastComp = scans.length > 1 ? (latestScan.bulkMedian ?? latestScan.median) : null;
		change = firstComp && firstComp > 0 && lastComp ? ((lastComp - firstComp) / firstComp) * 100 : null;
	}

	const floorDiscount = sellLow > 0 ? Math.max(0, ((sellLow - floor) / sellLow) * 100) : 0;

	let cheapestQty = null;
	for (const size of periodDist.sizes) {
		if (size.min <= periodDist.min + 1e-6) { cheapestQty = size.quantity; break; }
	}

	const obs = periodDist.observations;
	const lastAt = periodDist.at || activeCatalogItem.value?.latestAt || Date.now();
	let signalTitle = 'Steady market';
	let signalTone = 'neutral';
	let signalSub = `${obs} listings · last ${shortTime(lastAt)}`;
	if (obs < 5) {
		signalTitle = 'Thin data';
		signalTone = 'muted';
		signalSub = `Only ${obs} ${obs === 1 ? 'listing' : 'listings'} — verify in AH`;
	} else if (change !== null && change <= -10) {
		signalTitle = 'Favorable to buy';
		signalTone = 'buy';
		signalSub = `Down ${percent(Math.abs(change))} over period · ${obs} listings`;
	} else if (change !== null && change >= 10) {
		signalTitle = 'Favorable to sell';
		signalTone = 'sell';
		signalSub = `Up ${percent(change)} over period · ${obs} listings`;
	}

	return {
		unitLabel,
		floor,
		buyTarget,
		sellLow: Math.min(sellLow, sellHigh),
		sellHigh: Math.max(sellLow, sellHigh),
		floorDiscount,
		change,
		cheapestQty,
		signalTitle,
		signalTone,
		signalSub,
	};
});

function category(item) {
	const id = item.itemId.split(':').at(-1);
	if (/(helmet|chestplate|leggings|boots|elytra|shield)$/.test(id)) return 'armor';
	if (/(pickaxe|axe|shovel|hoe|sword|trident|bow|crossbow|fishing_rod|shears|flint_and_steel|brush)$/.test(id)) return 'tools';
	if (/(block|ore|stone|dirt|sand|log|planks|brick|glass|concrete|wool|terracotta|slab|stairs|fence|wall)$/.test(id) || id.endsWith('_block') || id.endsWith('_ore')) return 'blocks';
	return 'other';
}
function isFilledShulker(item) { return item.itemId.endsWith('shulker_box') && item.details.some(line => /^Contains\s+[1-9]\d*\s+stack/i.test(line)); }
function isEnchanted(item) { return item.details.some(line => /^(?:Protection|Fire Protection|Blast Protection|Projectile Protection|Feather Falling|Respiration|Aqua Affinity|Thorns|Depth Strider|Frost Walker|Soul Speed|Swift Sneak|Sharpness|Smite|Bane of Arthropods|Knockback|Fire Aspect|Looting|Sweeping Edge|Efficiency|Silk Touch|Fortune|Power|Punch|Flame|Infinity|Luck of the Sea|Lure|Loyalty|Impaling|Riptide|Channeling|Multishot|Quick Charge|Piercing|Unbreaking|Mending|Curse of Binding|Curse of Vanishing|Density|Breach|Wind Burst)(?:\s|$)/i.test(line) || /^[A-Za-z][A-Za-z '’+-]*\s+(?:[1-9]|[IVXLCDM]+)$/i.test(line)); }

function buyBelowPrice(item) {
	return props.view.libraryPriceBasis === 'stack' ? item.current.minStack : item.current.lower;
}
function sellAroundPrice(item) {
	return props.view.libraryPriceBasis === 'stack' ? item.current.bulkStackMedian : item.current.bulkMedian;
}
function periodChange(item) {
	const scans = item.scans;
	if (!scans || scans.length < 2) return null;
	const key = props.view.libraryPriceBasis === 'stack' ? 'bulkStackMedian' : 'bulkMedian';
	const first = scans[0][key] ?? scans[0].median;
	const last = scans.at(-1)[key] ?? scans.at(-1).median;
	if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(last)) return null;
	return ((last - first) / first) * 100;
}

const librarySort = computed(() => {
	const s = props.view.librarySort;
	if (s === 'increase') return 'rise';
	if (s === 'discount') return 'drop';
	if (s === 'observations') return 'active';
	if (['active', 'recent', 'drop', 'rise', 'name'].includes(s)) return s;
	return 'active';
});

const activeFilterCount = computed(() => Number(Boolean(props.view.hideFilledShulkers)) + Number(Boolean(props.view.hideEnchanted)));

const libraryRows = computed(() => {
	const q = props.view.catalogSearch.trim().toLowerCase();
	return props.catalog.items
		.filter(item =>
			(!q || (item.name + ' ' + item.itemId + ' ' + item.details.join(' ')).toLowerCase().includes(q))
			&& (!props.view.hideFilledShulkers || !isFilledShulker(item))
			&& (!props.view.hideEnchanted || !isEnchanted(item))
			&& (props.view.libraryCategory === 'all' || category(item) === props.view.libraryCategory)
		)
		.sort((a, b) => {
			if (librarySort.value === 'name') return a.name.localeCompare(b.name);
			if (librarySort.value === 'active') return b.observations - a.observations || b.latestAt - a.latestAt;
			if (librarySort.value === 'drop') return (periodChange(a) ?? Infinity) - (periodChange(b) ?? Infinity);
			if (librarySort.value === 'rise') return (periodChange(b) ?? -Infinity) - (periodChange(a) ?? -Infinity);
			return b.latestAt - a.latestAt;
		});
});

const libraryPageCount = computed(() => Math.max(1, Math.ceil(libraryRows.value.length / props.view.libraryPageSize)));
const libraryPage = computed(() => Math.min(local.libraryPage, libraryPageCount.value - 1));
const libraryPaged = computed(() => libraryRows.value.slice(libraryPage.value * props.view.libraryPageSize, (libraryPage.value + 1) * props.view.libraryPageSize));

function sparkPath(item) {
	const scans = item.scans;
	if (!scans || scans.length < 2) return '';
	const recent = scans.slice(-12);
	const key = props.view.libraryPriceBasis === 'stack' ? 'bulkStackMedian' : 'bulkMedian';
	const values = recent.map(s => s[key] ?? s.median);
	const lo = Math.min(...values);
	const hi = Math.max(...values);
	return values.map((v, i) => {
		const x = 2 + (i / (values.length - 1)) * 52;
		const y = hi === lo ? 9 : 15 - ((v - lo) / (hi - lo)) * 12;
		return `${x.toFixed(1)},${y.toFixed(1)}`;
	}).join(' ');
}
function sparkTone(item) {
	const ch = periodChange(item);
	if (ch === null) return 'spark-neutral';
	if (ch > 1) return 'spark-up';
	if (ch < -1) return 'spark-down';
	return 'spark-neutral';
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
function money(value) { return '$' + currency.format(value).replace(/[KMBT]$/, suffix => suffix.toLowerCase()); }
function percent(value) { return number.format(value) + '%'; }
function time(value) { return new Date(value).toLocaleString(); }
function shortTime(value) {
	const d = new Date(value);
	const diff = Date.now() - value;
	if (diff >= 0 && diff < 24 * 3600000) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function shortId(itemId) { return String(itemId || '').replace(/^minecraft:/, ''); }
</script>

<style scoped>
.market-view {
	container-type: inline-size;
	display: flex;
	flex-direction: column;
	gap: 10px;
}

/* Header & Time Window */
.market-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 14px;
	padding-bottom: 6px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.market-title-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 10px;
}
.market-title-row h1 {
	margin: 0;
	font-size: 18px;
	font-weight: normal;
	color: var(--white);
}
.capture-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 3px 8px;
	border-radius: 2px;
	background: #161616;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	font-size: 11px;
	color: var(--muted);
}
.status-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--muted);
	flex: none;
}
.capture-pill.active .status-dot {
	background: var(--online);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--online) 20%, transparent);
}
.capture-pill.errored { color: var(--error); border-color: color-mix(in srgb, var(--error) 45%, transparent); }
.capture-pill.errored .status-dot { background: var(--error); }

.icon-help-btn {
	display: grid;
	place-items: center;
	width: 22px;
	height: 22px;
	min-height: 22px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 50%;
	background: #141414;
	color: var(--muted);
	font-size: 11px;
}
.icon-help-btn:hover { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 50%, transparent); }

/* Solid Popover */
.obs-popover {
	display: block;
	height: auto;
	inset: auto;
	margin: auto;
	padding: 0;
	max-width: min(320px, calc(100vw - 32px));
	background: #151515;
	color: var(--text);
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	box-shadow: 0 12px 32px rgb(0 0 0 / 70%);
}
.obs-popover:not(:popover-open) { display: none; }
.popover-body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 12px 14px;
	font-size: 12px;
	line-height: 1.5;
}
.popover-body strong { color: var(--accent); font-weight: normal; }
.popover-body p { margin: 0; color: var(--muted); }
.capture-stat { color: var(--online) !important; }
.capture-zone { font-size: 11px; }
.filter-popover-body { min-width: 220px; gap: 10px; }
.popover-select-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding-top: 6px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	font-size: 11px;
	color: var(--muted);
}

.period-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.period-pills {
	display: inline-flex;
	padding: 2px;
	background: #0e0e0e;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 2px;
}
.period-pill {
	min-height: 24px;
	padding: 2px 9px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
}
.period-pill:hover { color: var(--white); }
.period-pill.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.period-select-wrap select,
.inline-field select,
.popover-select-row select {
	min-height: 28px;
	padding: 3px 24px 3px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background-color: #0d0d0d;
	color: var(--text);
	font-size: 12px;
	appearance: none;
	background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%);
	background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
	background-size: 5px 5px, 5px 5px;
	background-repeat: no-repeat;
}

.custom-period-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: end;
	gap: 10px 14px;
	padding: 8px 12px;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
}
.date-field {
	display: flex;
	flex-direction: column;
	gap: 3px;
	font-size: 11px;
	color: var(--muted);
}
.date-field input {
	min-height: 30px;
	padding: 3px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0c0c0c;
	font-size: 12px;
	width: auto;
}
.zone-note { font-size: 11px; color: var(--muted); padding-bottom: 6px; }
.capture-error {
	margin: 0;
	padding: 7px 10px;
	border: 1px solid color-mix(in srgb, var(--error) 45%, transparent);
	background: color-mix(in srgb, var(--error) 10%, #151515);
	border-radius: 3px;
	color: var(--error);
	font-size: 12px;
}

/* Flat Obsidian Buttons */
.mkt-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 32px;
	padding: 5px 11px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 2px;
	background: #1c1c1c;
	color: var(--text);
	font-size: 12px;
	line-height: 1;
	white-space: nowrap;
	transition: background-color .12s ease, border-color .12s ease, color .12s ease;
}
.mkt-btn :deep(svg) { width: 14px; height: 14px; }
.mkt-btn:hover:not(:disabled) { background: #262626; border-color: color-mix(in srgb, var(--white) 35%, transparent); color: var(--white); }
.mkt-btn-sm { min-height: 28px; padding: 4px 9px; font-size: 11px; }
.mkt-btn-ghost { background: #141414; }
.mkt-btn-ghost.active {
	border-color: color-mix(in srgb, var(--accent) 50%, transparent);
	color: var(--accent);
}
.mkt-btn-primary {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
	color: var(--accent);
}
.mkt-btn-primary:hover:not(:disabled) {
	background: color-mix(in srgb, var(--accent) 24%, #1a1a1a);
	border-color: var(--accent);
	color: var(--accent);
}
.buy-auction-btn :deep(svg) { color: var(--muted); }
.buy-auction-btn:hover:not(:disabled) :deep(svg) { color: var(--accent); }
.icon-only-btn { width: 28px; padding: 0; }
.filter-count {
	display: inline-grid;
	place-items: center;
	min-width: 15px;
	height: 15px;
	padding: 0 4px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 22%, #181818);
	color: var(--accent);
	font-size: 10px;
}

/* Obsidian Cards */
.obsidian-card {
	display: flex;
	flex-direction: column;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.card-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.card-title-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	min-width: 0;
}
.card-title-group h2 {
	margin: 0;
	font-size: 15px;
	font-weight: normal;
	color: var(--white);
}
.card-header-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}

/* Catalog Toolbar */
.catalog-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 10px;
	padding: 10px 12px;
	background: #181818;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.catalog-search {
	position: relative;
	flex: 1 1 240px;
	min-width: 180px;
	display: flex;
	align-items: center;
}
.search-icon {
	position: absolute;
	left: 10px;
	width: 14px;
	height: 14px;
	color: var(--muted);
	pointer-events: none;
}
.catalog-search input {
	width: 100%;
	min-height: 30px;
	padding: 4px 10px 4px 30px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 2px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
}
.catalog-search input:focus { border-color: color-mix(in srgb, var(--accent) 65%, transparent); }
.catalog-controls {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 8px;
}
.inline-field {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	color: var(--muted);
	white-space: nowrap;
}
.seg-mini {
	display: inline-flex;
	padding: 2px;
	background: #0d0d0d;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 2px;
}
.seg-mini-btn {
	min-height: 22px;
	padding: 2px 8px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1;
	white-space: nowrap;
}
.seg-mini-btn:hover { color: var(--white); }
.seg-mini-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}

/* Toggle Switch */
.switch-label {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 7px;
	font-size: 12px;
	color: var(--muted);
	cursor: pointer;
	user-select: none;
}
.switch-label:hover { color: var(--text); }
.switch-input {
	position: absolute;
	opacity: 0;
	width: 1px;
	height: 1px;
	min-height: 0;
	padding: 0;
	border: 0;
}
.switch-track {
	position: relative;
	width: 28px;
	height: 16px;
	border-radius: 2px;
	background: #0b0b0b;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	flex: none;
	transition: background-color .14s ease, border-color .14s ease;
}
.switch-track::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 10px;
	height: 10px;
	border-radius: 1px;
	background: var(--muted);
	transition: transform .14s ease, background-color .14s ease;
}
.switch-input:checked + .switch-track {
	background: color-mix(in srgb, var(--accent) 20%, #141414);
	border-color: color-mix(in srgb, var(--accent) 65%, transparent);
}
.switch-input:checked + .switch-track::after {
	transform: translateX(12px);
	background: var(--accent);
}
.switch-input:focus-visible + .switch-track { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Catalog Table */
.table-scroll {
	overflow-x: auto;
	overflow-y: hidden;
	max-width: 100%;
}
.market-table {
	width: 100%;
	border-collapse: separate;
	border-spacing: 0;
	font-size: 12px;
	white-space: nowrap;
}
.market-table th,
.market-table td {
	padding: 4px 10px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	text-align: left;
	height: 38px;
	vertical-align: middle;
}
.market-table th {
	background: #171717;
	color: var(--muted);
	font-size: 11px;
	font-weight: normal;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.market-table .numeric { text-align: right; font-variant-numeric: tabular-nums; }
.market-table tbody tr { background: #141414; }
.market-table tbody tr:nth-child(even) { background: #171717; }
.market-table tbody tr:hover { background: #1f1f1f; }
.market-table tbody tr.chosen { background: color-mix(in srgb, var(--accent) 10%, #151515); }

.market-table .col-item {
	position: sticky;
	left: 0;
	z-index: 2;
	width: 240px;
	min-width: 190px;
	max-width: 270px;
	background: inherit;
	border-right: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.market-table thead .col-item {
	z-index: 3;
	background: #171717;
}
.market-table tbody tr.chosen .col-item {
	box-shadow: inset 3px 0 0 var(--accent);
}
.item-link {
	display: flex;
	align-items: center;
	gap: 8px;
	width: 100%;
	min-height: 28px;
	border: 0;
	background: none;
	text-align: left;
	padding: 0;
	color: var(--text);
}
.item-link img,
.item-placeholder {
	width: 22px;
	height: 22px;
	flex: none;
}
.item-link img { image-rendering: pixelated; object-fit: contain; }
.item-placeholder {
	border-radius: 2px;
	background: #222;
	border: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.item-text {
	display: flex;
	flex-direction: column;
	min-width: 0;
	overflow: hidden;
}
.item-name {
	overflow: hidden;
	text-overflow: ellipsis;
	color: var(--white);
	line-height: 1.25;
}
.item-text small {
	overflow: hidden;
	text-overflow: ellipsis;
	color: var(--muted);
	font-size: 10px;
	line-height: 1.2;
}

.col-spark { width: 70px; text-align: center !important; }
.sparkline { display: inline-block; width: 56px; height: 18px; vertical-align: middle; }
.sparkline polyline { fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.sparkline .spark-up { stroke: var(--online); }
.sparkline .spark-down { stroke: var(--error); }
.sparkline .spark-neutral { stroke: var(--price-listed); }
.spark-flat { font-size: 11px; }

.price-primary { color: var(--price-listed); }
.date { color: var(--muted); font-size: 11px; }
.val-blue { color: var(--price-listed); }
.val-green { color: var(--online); }

.change-chip {
	display: inline-flex;
	align-items: center;
	padding: 1px 6px;
	border-radius: 2px;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	background: #202020;
	color: var(--muted);
}
.change-chip.positive {
	color: var(--online);
	background: color-mix(in srgb, var(--online) 12%, #141414);
}
.change-chip.negative {
	color: var(--error);
	background: color-mix(in srgb, var(--error) 12%, #141414);
}

/* Detail View */
.results-header { gap: 8px 12px; }
.back-btn { padding-inline: 8px 10px; }
.header-divider {
	width: 1px;
	height: 20px;
	background: color-mix(in srgb, var(--line) 75%, transparent);
	flex: none;
}
.active-item-icon {
	width: 28px;
	height: 28px;
	image-rendering: pixelated;
	object-fit: contain;
	flex: none;
}
.results-title-stack {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}
.results-title-line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.active-variant-badge {
	padding: 1px 7px;
	border-radius: 2px;
	background: color-mix(in srgb, var(--accent) 14%, #181818);
	border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
	color: var(--accent);
	font-size: 11px;
}
.results-submeta {
	font-size: 11px;
	color: var(--muted);
	font-variant-numeric: tabular-nums;
}

.results-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 10px 12px 12px;
}

/* Buy / Sell Decision Strip */
.kpi-strip {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 8px;
}
.kpi-card {
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 10px 12px;
	background: #181818;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	font-variant-numeric: tabular-nums;
}
.kpi-buy { border-left: 2px solid color-mix(in srgb, var(--online) 75%, transparent); }
.kpi-sell { border-left: 2px solid color-mix(in srgb, var(--price-listed) 75%, transparent); }
.signal-buy .kpi-val { color: var(--online); }
.signal-sell .kpi-val { color: var(--accent); }
.signal-muted .kpi-val { color: var(--muted); }
.kpi-label { font-size: 11px; color: var(--muted); }
.kpi-value-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.kpi-val { font-size: 16px; font-weight: normal; color: var(--white); }
.kpi-sub { font-size: 11px; color: var(--muted); }

.pagination {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 8px;
	padding: 8px 12px;
	background: #151515;
	border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	font-size: 11px;
}
.page-meta { color: var(--muted); margin-left: auto; font-variant-numeric: tabular-nums; }
.empty-state {
	margin: 0;
	padding: 18px 14px;
	font-size: 12px;
	color: var(--muted);
	line-height: 1.5;
}
.inline-link {
	background: none;
	border: 0;
	padding: 0;
	color: var(--accent);
	text-decoration: underline;
	font-size: inherit;
}

@container (max-width: 720px) {
	.kpi-strip { grid-template-columns: 1fr; }
}
@container (max-width: 600px) {
	.market-table .col-item { width: 150px; min-width: 136px; max-width: 164px; }
}
</style>
