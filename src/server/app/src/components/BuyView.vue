<template>
	<section class="buy-view" :class="{ 'is-live': page !== null }" aria-labelledby="buy-title" data-local-keys>
		<div class="buy-header">
			<div class="buy-title-row" :class="{ 'sr-only': page !== null }">
				<h1 id="buy-title">Buy Auction</h1>
				<div v-if="page === null" class="search-actions">
					<button class="buy-btn buy-btn-ghost search-shortcut" type="button" @click="showSavedSearches('bookmarks')"><UiIcon name="bookmark" /><span>Bookmarks</span></button>
					<button v-if="!searchHistory.entries.length" class="buy-btn buy-btn-ghost search-shortcut" type="button" @click="showSavedSearches('recent')"><UiIcon name="history" /><span>Recent searches</span></button>
					<button v-if="activeFilters" class="buy-btn buy-btn-ghost filter-clear" type="button" title="Clear filters" @click="clearFilters">Clear</button>
				</div>
			</div>
			<form class="buy-search" @submit.prevent="submitSearch">
				<div class="search-field">
					<label class="sr-only" for="buy-item-query">Item name</label>
					<UiIcon name="search" class="search-icon" />
					<input id="buy-item-query" v-model="filters.query" type="search" maxlength="80" placeholder="Search DonutSMP auction..." required>
					<button class="buy-btn buy-btn-primary search-submit" :disabled="!enabled || !filters.query.trim()">Search</button>
				</div>
				<div v-if="page !== null" class="search-actions">
					<button class="buy-btn buy-btn-ghost search-shortcut" type="button" @click="showSavedSearches('bookmarks')"><UiIcon name="bookmark" /><span>Bookmarks</span></button>
					<button class="buy-btn buy-btn-ghost search-shortcut" type="button" aria-label="Show all recent searches" title="Recent searches" @click="showSavedSearches('recent')"><UiIcon name="history" /><span>Recent</span></button>
					<button class="buy-btn buy-btn-danger close-auction" type="button" :disabled="!enabled" @click="closeAuction"><UiIcon name="close" /><span>Close auction</span></button>
				</div>
			</form>
			<p v-if="page === null && !savedSearchGroups.length" class="buy-empty">Search for an item to open the live auction.</p>
		</div>
		<div v-if="page === null && savedSearchGroups.length" class="saved-suggestions">
			<section v-for="group in savedSearchGroups" :key="group.id" class="saved-group" :aria-labelledby="'auction-suggestions-' + group.id">
				<div class="saved-heading">
					<h2 :id="'auction-suggestions-' + group.id">{{ group.label }}</h2>
					<button class="text-button saved-more" type="button" :aria-label="'Show all ' + group.label.toLowerCase()" @click="showSavedSearches(group.id)">More</button>
				</div>
				<AuctionSavedSearchList :group="group" :entries="group.entries" :range-columns="rangeColumns" :enabled="enabled" @open="repeatSearch" @remove="removeSavedSearch" />
			</section>
		</div>
		<dialog ref="saved-search-dialog" class="saved-dialog" aria-labelledby="auction-saved-title" @close="closeSavedSearchesDialog">
			<template v-if="activeSavedGroup">
				<div class="saved-dialog-header">
					<h2 id="auction-saved-title">{{ activeSavedGroup.label }}</h2>
					<div class="saved-dialog-actions">
						<button v-if="activeSavedGroup.id === 'recent' && activeSavedGroup.entries.length && !searchHistory.confirmClearRecent" class="buy-btn buy-btn-ghost filter-clear" type="button" @click="searchHistory.confirmClearRecent = true">Clear all recents</button>
						<button class="buy-btn buy-btn-icon" type="button" aria-label="Close saved searches" @click="savedSearchDialog.close()"><UiIcon name="close" /></button>
					</div>
				</div>
				<div v-if="activeSavedGroup.id === 'recent' && activeSavedGroup.entries.length && searchHistory.confirmClearRecent" class="saved-dialog-confirm" role="group" aria-label="Confirm clearing recent searches">
					<span>Clear all recent searches?</span>
					<div class="saved-dialog-confirm-actions">
						<button class="buy-btn buy-btn-ghost" type="button" @click="searchHistory.confirmClearRecent = false">Cancel</button>
						<button class="buy-btn buy-btn-danger" type="button" @click="clearRecentSearches">Confirm clear</button>
					</div>
				</div>
				<div v-if="activeSavedGroup.id === 'bookmarks' && page !== null && bookmarkQuery" class="saved-dialog-bookmark-bar">
					<div class="bookmark-bar-info">
						<span class="bookmark-bar-label">Current view</span>
						<strong>{{ bookmarkQuery }}</strong>
					</div>
					<button v-if="currentBookmark" class="buy-btn buy-btn-ghost bookmark-bar-active" type="button" aria-pressed="true" @click="toggleBookmark"><UiIcon name="bookmark-filled" /><span>Saved</span></button>
					<button v-else class="buy-btn buy-btn-primary" type="button" @click="toggleBookmark"><UiIcon name="bookmark-plus" /><span>Save</span></button>
				</div>
				<div class="saved-dialog-body">
					<AuctionSavedSearchList v-if="activeSavedGroup.entries.length" :group="activeSavedGroup" :entries="activeSavedGroup.entries" :range-columns="rangeColumns" :enabled="enabled" :bookmarkable="activeSavedGroup.id === 'recent'" :reorderable="activeSavedGroup.id === 'bookmarks'" full @open="repeatSearch" @remove="removeSavedSearch" @bookmark="bookmarkSavedSearch" @move="moveBookmark" @label="labelBookmark" />
					<p v-else class="buy-empty">No saved entries.</p>
				</div>
			</template>
		</dialog>
		<p v-if="searchHistory.failed" class="buy-empty buy-sync-error" role="status">Saved searches could not sync with the server.</p>
		<div v-if="page !== null" class="buy-workspace">
			<div class="buy-bar">
				<div class="buy-filters" role="group" aria-label="Listing filters">
					<div class="filter-toolbar">
						<button class="filter-button" type="button" :aria-expanded="filters.panel === 'display'" aria-controls="auction-display-options" @click="openFilterPanel('display', 'auction-display-options', $event)"><UiIcon name="settings" /><span>Display options</span></button>
						<button v-if="activeSortColumn" class="filter-chip" type="button" :aria-label="'Remove sorting by ' + activeSortColumn.label + ', ' + sortDirection(activeSortColumn)" title="Restore auction order" @click="filters.sort = 'slot'">
							{{ activeSortColumn.label }} <span v-if="filters.sort === activeSortColumn.asc">&uarr;</span><span v-else>&darr;</span> &times;
						</button>
						<button v-if="filters.itemType" class="filter-chip" type="button" :aria-label="'Remove item type ' + filters.itemType.name" @click="filters.itemType = null">{{ filters.itemType.name }} &times;</button>
						<button v-if="filters.quantity !== ''" class="filter-chip" type="button" :aria-label="'Remove quantity ' + filters.quantity" @click="filters.quantity = ''">Qty {{ filters.quantity }} &times;</button>
						<button v-for="option in filters.enchantments" :key="option" class="filter-chip" type="button" :aria-label="'Remove ' + option" @click="toggleEnchantment(option)">{{ option }} &times;</button>
						<button v-if="filters.shulkers" class="filter-chip" type="button" aria-label="Remove Exclude shulkers filter" @click="filters.shulkers = false">Exclude shulkers &times;</button>
						<button v-for="column in activeRangeColumns" :key="column.id" class="filter-chip" type="button" :aria-label="'Remove ' + column.label + ' filter'" :title="'Remove ' + column.label + ' filter'" @click="filters.ranges[column.id] = { min: '', max: '' }">{{ column.label }} <AuctionRangeValue :range="filters.ranges[column.id]" :format="column.range" /> &times;</button>
						<button v-if="activeFilters" class="filter-clear" type="button" title="Clear filters" @click="clearFilters">Clear</button>
						<button v-if="marketToolbarTarget" class="filter-button market-link-btn" type="button" :title="marketToolbarTitle" @click="openToolbarInMarket"><UiIcon name="market" /><span>Market</span></button>
						<button v-if="bookmarkQuery" class="filter-button bookmark-button" type="button" :aria-label="currentBookmark ? 'Bookmarked' : 'Bookmark view'" :title="currentBookmark ? 'Remove bookmark' : 'Bookmark view'" :aria-pressed="Boolean(currentBookmark)" @click="toggleBookmark">
							<UiIcon :name="currentBookmark ? 'bookmark-filled' : 'bookmark-plus'" />
						</button>
					</div>
					<div id="auction-column-menu" class="filter-panel column-menu" popover @toggle="syncFilterPanel">
						<div v-if="activePanelColumn" class="popover-body">
							<div class="column-menu-header">
								<strong>{{ activePanelColumn.label }}</strong>
								<button v-if="sortDirection(activePanelColumn) || activePanelColumn.isFiltered()" class="column-reset" type="button" @click="resetColumn(activePanelColumn)">Reset</button>
							</div>
							<div class="column-sort-group" role="group" :aria-label="'Sort ' + activePanelColumn.label">
								<button class="filter-button sort-choice" type="button" :aria-label="'Sort by ' + activePanelColumn.label + ' ascending'" :aria-pressed="filters.sort === activePanelColumn.asc" @click="toggleSort(activePanelColumn.asc)">
									<span>Ascending</span><span aria-hidden="true">&uarr;</span>
								</button>
								<button class="filter-button sort-choice" type="button" :aria-label="'Sort by ' + activePanelColumn.label + ' descending'" :aria-pressed="filters.sort === activePanelColumn.desc" @click="toggleSort(activePanelColumn.desc)">
									<span>Descending</span><span aria-hidden="true">&darr;</span>
								</button>
							</div>
							<div class="column-filter-section">
								<template v-if="activePanelColumn.id === 'item'">
									<input v-model="filters.typeSearch" type="search" aria-label="Find item types" placeholder="Find an item type">
									<div class="filter-options">
										<button class="filter-button" type="button" :aria-pressed="filters.itemType === null" @click="selectType(null)">All items</button>
										<button v-for="type in visibleItemTypes" :key="type.id" class="filter-button" type="button" :aria-pressed="filters.itemType?.id === type.id" @click="selectType(type)">{{ type.name }} <small>{{ type.count }}</small></button>
									</div>
									<p v-if="!visibleItemTypes.length" class="buy-empty">No matching item types on this page.</p>
								</template>
								<template v-else-if="activePanelColumn.id === 'enchantments'">
									<input v-model="filters.enchantmentSearch" type="search" aria-label="Find enchantments" placeholder="Find an enchantment">
									<div class="filter-options">
										<button v-for="option in visibleEnchantments" :key="option" class="filter-button" type="button" :aria-pressed="filters.enchantments.includes(option)" @click="toggleEnchantment(option)">{{ option }}</button>
									</div>
									<p v-if="visibleEnchantments.length" class="buy-empty">Listings must match every selected enchantment.</p>
									<p v-else class="buy-empty">No matching enchantments on this page.</p>
								</template>
								<template v-else-if="activePanelColumn.id === 'quantity'">
									<div class="filter-ranges">
										<label class="qty-field">Stack size <input v-model.number="filters.quantity" class="buy-quantity" type="number" min="1" max="99" step="1" placeholder="Any"></label>
										<label class="filter-check"><input v-model="filters.shulkers" type="checkbox"> Exclude shulkers</label>
									</div>
								</template>
								<template v-else-if="activePanelColumn.range">
									<fieldset class="buy-filter-group">
										<legend>{{ activePanelColumn.range.label }}</legend>
										<div class="range-inputs">
											<label>Min <input v-model.number="filters.ranges[activePanelColumn.id].min" class="buy-quantity" :aria-label="'Minimum ' + activePanelColumn.range.unit" type="number" min="0" :max="activePanelColumn.range.max" step="any" placeholder="Any"></label>
											<label>Max <input v-model.number="filters.ranges[activePanelColumn.id].max" class="buy-quantity" :aria-label="'Maximum ' + activePanelColumn.range.unit" type="number" min="0" :max="activePanelColumn.range.max" step="any" placeholder="Any"></label>
										</div>
									</fieldset>
								</template>
							</div>
						</div>
					</div>
					<div id="auction-display-options" class="filter-panel display-menu" popover @toggle="syncFilterPanel">
						<div class="popover-body">
							<div class="display-group">
								<span class="display-section-title">Sort</span>
								<label class="display-row">
									<span class="display-row-label">Sort by</span>
									<select v-model="filters.sort" aria-label="Sort by">
										<option value="slot">Auction order</option>
										<optgroup v-for="column in columns" :key="column.id" :label="column.label">
											<option :value="column.asc">{{ column.label }} &uarr;</option>
											<option :value="column.desc">{{ column.label }} &darr;</option>
										</optgroup>
									</select>
								</label>
							</div>
							<div class="display-group">
								<span class="display-section-title">Display</span>
								<label class="display-row">
									<span class="display-row-label">Filtered listings</span>
									<select v-model="filters.visibility" aria-label="Filtered listings"><option value="hide">Hide</option><option value="dim">Dim</option></select>
								</label>
								<label class="display-row">
									<span class="display-row-label">Durability display</span>
									<select v-model="filters.durabilityDisplay" aria-label="Durability display" @change="saveDurabilityDisplay"><option value="percent">Percentage</option><option value="points">Remaining / max</option><option value="both">Both</option></select>
								</label>
								<div class="display-row">
									<span id="auction-thumb-label" class="display-row-label">Thumbnail size</span>
									<div class="segmented-group" role="group" aria-labelledby="auction-thumb-label">
										<button v-for="option in iconSizeOptions" :key="option.id" class="seg-button" type="button" :aria-pressed="displayPrefs.iconSize === option.id" :aria-label="option.title" :title="option.title" @click="setIconSize(option.id)">{{ option.label }}</button>
									</div>
								</div>
								<label class="switch-row">
									<span>Show price indicators</span>
									<input v-model="marketStats.indicators" class="toggle-switch" type="checkbox" role="switch" @change="saveMarketStats">
								</label>
							</div>
							<div class="display-group">
								<span id="auction-columns-label" class="display-section-title">Columns</span>
								<div class="column-switches" role="group" aria-labelledby="auction-columns-label">
									<label v-for="column in toggleableColumns" :key="column.id" class="switch-row compact-switch">
										<span>{{ column.label }}</span>
										<input class="toggle-switch" type="checkbox" role="switch" :checked="!displayPrefs.hiddenColumns.includes(column.id)" @change="toggleColumnVisibility(column.id)">
									</label>
								</div>
								<label class="switch-row special-switch">
									<span class="special-switch-label">
										<span>Market median price</span>
										<small>For this quantity</small>
									</span>
									<input v-model="displayPrefs.showMarketMedian" class="toggle-switch" type="checkbox" role="switch" @change="saveMarketMedian">
								</label>
							</div>
						</div>
					</div>
				</div>
				<nav class="buy-pagination buy-pagination-top" aria-label="Auction pagination top">
					<p class="page-status" role="status">Page {{ page }} &middot; {{ matchingCount }} of {{ listings.length }} match</p>
					<div class="pager-group">
						<button class="buy-btn buy-btn-pager" type="button" aria-label="Previous page" title="Previous page" :disabled="!canClick || !previous" @click="$emit('click-slot', previous)"><UiIcon name="chevron-left" /><span>Prev</span></button>
						<button class="buy-btn buy-btn-pager" type="button" aria-label="Next page" title="Next page" :disabled="!canClick || !next" @click="$emit('click-slot', next)"><span>Next</span><UiIcon name="chevron-right" /></button>
					</div>
				</nav>
			</div>
			<div v-if="listings.length" class="buy-table-scroll" tabindex="0" aria-label="Scroll auction listings">
				<table class="buy-table" :class="'thumb-' + displayPrefs.iconSize" role="table" aria-label="Auction listings">
					<thead role="rowgroup">
						<tr role="row">
							<th v-for="column in visibleColumns" :key="column.id" scope="col" :aria-label="column.label" :aria-sort="sortDirection(column)" :class="'col-' + column.id">
								<button class="column-trigger" type="button" :aria-label="column.label" :aria-expanded="filters.panel === column.id" aria-controls="auction-column-menu" :class="{ active: column.isFiltered() || Boolean(sortDirection(column)) }" @click="openFilterPanel(column.id, 'auction-column-menu', $event)">
									<span class="column-label">{{ column.label }}</span>
									<span v-if="sortDirection(column)" class="col-ind sort-indicator" :class="sortDirection(column)" aria-hidden="true"></span>
									<span v-if="column.isFiltered()" class="col-ind filter-indicator" aria-hidden="true"></span>
								</button>
							</th>
							<th v-if="displayPrefs.showMarketMedian" scope="col" class="market-stats">Market median <small>For this quantity</small></th>
							<th scope="col" aria-label="Action" class="col-action"></th>
						</tr>
					</thead>
					<tbody role="rowgroup">
						<tr v-for="row in rows" :key="row.key" role="row" :class="{ dimmed: row.filtered }">
							<td v-if="showQuantity" role="cell" class="buy-number buy-qty"><button class="buy-cell-button qty-pill" type="button" :aria-label="'Filter by quantity ' + row.quantity" :aria-pressed="filters.quantity === row.quantity" @click="filters.quantity = row.quantity">{{ row.quantity }}</button></td>
							<th scope="row" role="rowheader" class="buy-item">
								<button class="buy-item-label" type="button" :title="row.tooltip" @click="selectListingItem(row)">
									<span v-if="displayPrefs.iconSize !== 'none'" class="item-slot buy-icon"><img v-if="icons[row.iconKey]" :src="icons[row.iconKey]" alt=""></span>
									<strong>{{ row.name }}</strong>
								</button>
							</th>
							<td role="cell" class="buy-number buy-price">
								<span>${{ row.rawPrice }}</span>
								<span v-if="marketStats.indicators && row.marketStats?.comparison < 0" class="price-comparison below-median" title="Below market median"><span aria-hidden="true">&darr;</span><span class="sr-only">Below market median</span></span>
								<span v-else-if="marketStats.indicators && row.marketStats?.comparison > 0" class="price-comparison above-median" title="Above market median"><span aria-hidden="true">&uarr;</span><span class="sr-only">Above market median</span></span>
							</td>
							<td v-if="showUnitPrice" role="cell" class="buy-number buy-secondary"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.unitPrice) }}</td>
							<td v-if="showStackPrice" role="cell" class="buy-number buy-secondary"><template v-if="row.stackPrice !== null"><span v-if="row.approximate">&asymp;</span>{{ money.format(row.stackPrice) }} <small class="stack-size">({{ row.stackSize }})</small></template><span v-else class="cell-dash">&mdash;</span></td>
							<td v-if="showEnchantments" role="cell" class="buy-enchantments">
								<template v-if="row.enchantments.length">
									<template v-for="(enchantment, index) in row.enchantments" :key="enchantment">
										<span v-if="index" class="ench-sep">, </span><button class="buy-cell-button ench-tag" type="button" :aria-label="'Filter by ' + enchantment" :aria-pressed="filters.enchantments.includes(enchantment)" @click="toggleEnchantment(enchantment)">{{ enchantment }}</button>
									</template>
								</template>
								<span v-else class="cell-dash">&mdash;</span>
							</td>
							<td v-if="showDurability" role="cell">
								<div v-if="row.durability" class="durability">
									<meter :value="row.durability.remaining" :max="row.durability.max" :low="row.durability.max * 0.25" :high="row.durability.max * 0.5" :optimum="row.durability.max" aria-label="Remaining durability"></meter>
									<span v-if="filters.durabilityDisplay === 'percent'">{{ percent.format(row.durability.percent) }}</span>
									<span v-else-if="filters.durabilityDisplay === 'points'">{{ row.durability.remaining }} / {{ row.durability.max }}</span>
									<span v-else>{{ percent.format(row.durability.percent) }} <small class="durability-points">({{ row.durability.remaining }} / {{ row.durability.max }})</small></span>
								</div>
								<span v-else class="cell-dash">&mdash;</span>
							</td>
							<td v-if="showSelfDestruct" role="cell" class="buy-timer"><span v-if="row.selfDestruct" :class="{ urgent: row.selfDestruct.seconds < 10800 }">{{ row.selfDestruct.label }}</span><span v-else class="cell-dash">&mdash;</span></td>
							<td v-if="displayPrefs.showMarketMedian" role="cell" class="market-stats">
								<template v-if="row.marketStats">
									<span>{{ money.format(row.marketStats.median) }}</span>
									<small v-if="row.marketStats.change !== null" title="Median change from the previous scan" :class="{ rising: row.marketStats.change > 0, falling: row.marketStats.change < 0 }">{{ trend.format(row.marketStats.change) }}</small>
								</template>
								<span v-else-if="marketStats.loading" class="cell-dash">Loading</span>
								<span v-else-if="marketStats.failed" class="cell-dash">Unavailable</span>
								<span v-else class="cell-dash">No history</span>
							</td>
							<td role="cell" class="buy-action"><div class="row-actions"><button class="buy-btn buy-btn-market" type="button" :aria-label="'View ' + row.name + ' in Market'" :title="'View ' + row.name + ' (x' + row.quantity + ') in Market'" @click="openRowInMarket(row)"><UiIcon name="market" /></button><button class="buy-btn buy-btn-buy" :aria-label="'Buy ' + row.name" :disabled="!canClick" @click="$emit('click-slot', { ...row.selection, buy: true, listing: { name: row.name, quantity: row.quantity, rawPrice: row.rawPrice, iconKey: row.iconKey } })">Buy</button></div></td>
						</tr>
					</tbody>
				</table>
			</div>
			<nav v-if="rows.length" class="buy-pagination buy-pagination-bottom" aria-label="Auction pagination bottom">
				<p class="page-status">Page {{ page }}</p>
				<div class="pager-group">
					<button class="buy-btn buy-btn-pager" type="button" aria-label="Previous page" title="Previous page" :disabled="!canClick || !previous" @click="$emit('click-slot', previous)"><UiIcon name="chevron-left" /><span>Prev</span></button>
					<button class="buy-btn buy-btn-pager" type="button" aria-label="Next page" title="Next page" :disabled="!canClick || !next" @click="$emit('click-slot', next)"><span>Next</span><UiIcon name="chevron-right" /></button>
				</div>
			</nav>
			<section v-if="showPageSummary" class="page-summary" aria-labelledby="auction-page-summary">
				<h2 id="auction-page-summary">This page has no listings that match your filters</h2>
				<div class="page-summary-actions">
					<button class="buy-btn buy-btn-ghost" type="button" @click="clearFilters">Clear all filters</button>
					<button class="buy-btn buy-btn-primary" type="button" :disabled="!canClick || !next" @click="$emit('click-slot', next)">Next page</button>
				</div>
				<div class="page-summary-preview">
					<h3 id="auction-page-items">Items on page {{ page }}</h3>
					<ul class="page-items" aria-labelledby="auction-page-items">
						<li v-for="type in pageItemTypes" :key="type.id">
							<span v-if="icons[type.iconKey]" class="buy-icon"><img :src="icons[type.iconKey]" alt=""></span>
							<span class="page-item-label">
								<strong>{{ type.name }}</strong>
								<small v-if="type.count === 1">1 listing</small>
								<small v-else>{{ type.count }} listings</small>
							</span>
						</li>
					</ul>
				</div>
			</section>
			<p v-if="!listings.length" class="buy-empty buy-workspace-empty">No listings with a readable price on this page.</p>
		</div>
	</section>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, useTemplateRef, watch } from 'vue';
import { auctionEnchantments, auctionPage, marketMatches, marketVariantKey, readAuctionListing } from '../../../shared/market.js';
import AuctionRangeValue from './AuctionRangeValue.vue';
import AuctionSavedSearchList from './AuctionSavedSearchList.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, enabled: Boolean, route: { type: Object, default: () => ({ query: '', search: '', version: 0 }) }, loadMarketStats: { type: Function, required: true }, loadMarketIcon: { type: Function, required: true }, requestHistory: { type: Function, required: true } });
const emit = defineEmits(['search', 'click-slot', 'close', 'sync-route', 'open-market']);

const durabilityKey = `${__APP_SLUG_NAME__}:auction-durability-display`;
const marketStatsKey = `${__APP_SLUG_NAME__}:auction-show-market-stats`;
const marketMedianKey = `${__APP_SLUG_NAME__}:auction-show-market-median`;
const iconSizeKey = `${__APP_SLUG_NAME__}:auction-icon-size`;
const hiddenColumnsKey = `${__APP_SLUG_NAME__}:auction-hidden-columns`;
const searchHistoryKey = `${__APP_SLUG_NAME__}:auction-recent-searches`;
const recentSearchLimit = 20;
const iconSizeOptions = [
	{ id: 'none', label: 'Off', title: 'Hide thumbnails' },
	{ id: 'sm', label: 'S', title: 'Small thumbnails' },
	{ id: 'md', label: 'M', title: 'Medium thumbnails' },
	{ id: 'lg', label: 'L', title: 'Large thumbnails' }
];
const toggleableColumnIds = ['quantity', 'unitPrice', 'stackPrice', 'enchantments', 'durability', 'selfDestruct'];
let durabilityDisplay = 'percent';
let showPriceIndicators = false;
let showMarketMedian = false;
let savedIconSize = window.matchMedia('(max-width: 680px), (pointer: coarse)').matches ? 'md' : 'lg';
let savedHiddenColumns = [];
try {
	const saved = localStorage.getItem(durabilityKey);
	if (['percent', 'points', 'both'].includes(saved)) durabilityDisplay = saved;
	showPriceIndicators = localStorage.getItem(marketStatsKey) === 'true';
	showMarketMedian = localStorage.getItem(marketMedianKey) === 'true';
	const savedSize = localStorage.getItem(iconSizeKey);
	if (iconSizeOptions.some(option => option.id === savedSize)) savedIconSize = savedSize;
	const parsedHidden = JSON.parse(localStorage.getItem(hiddenColumnsKey));
	if (Array.isArray(parsedHidden)) savedHiddenColumns = parsedHidden.filter(id => toggleableColumnIds.includes(id));
} catch { }
const displayPrefs = reactive({ iconSize: savedIconSize, hiddenColumns: savedHiddenColumns, showMarketMedian });
function setIconSize(size) {
	displayPrefs.iconSize = size;
	try { localStorage.setItem(iconSizeKey, size); } catch { }
}
function saveMarketMedian() {
	try { localStorage.setItem(marketMedianKey, String(displayPrefs.showMarketMedian)); } catch { }
}
function toggleColumnVisibility(id) {
	const index = displayPrefs.hiddenColumns.indexOf(id);
	if (index < 0) displayPrefs.hiddenColumns.push(id);
	else displayPrefs.hiddenColumns.splice(index, 1);
	try { localStorage.setItem(hiddenColumnsKey, JSON.stringify(displayPrefs.hiddenColumns)); } catch { }
}
const columns = [
	{ id: 'quantity', label: 'Qty', value: row => row.quantity, isFiltered: () => filters.quantity !== '' || filters.shulkers },
	{ id: 'item', label: 'Item', value: row => row.name, isFiltered: () => filters.itemType !== null },
	{ id: 'price', label: 'Price', value: row => row.price, range: { label: 'Price ($)', unit: 'price', prefix: '$' } },
	{ id: 'unitPrice', label: 'Per item', value: row => row.unitPrice, range: { label: 'Per item ($)', unit: 'price per item', prefix: '$', suffix: '/item' } },
	{ id: 'stackPrice', label: 'Per stack', value: row => row.stackPrice, range: { label: 'Per stack ($)', unit: 'price per stack', prefix: '$', suffix: '/stack' } },
	{ id: 'enchantments', label: 'Enchantments', value: row => row.enchantments.length ? row.enchantments.join(', ') : null, isFiltered: () => filters.enchantments.length > 0 },
	{ id: 'durability', label: 'Durability', value: row => row.durability?.percent * 100, range: { label: 'Durability (%)', unit: 'durability percent', max: 100, suffix: '%' } },
	{ id: 'selfDestruct', label: 'Self-destruct', value: row => row.selfDestruct?.seconds / 3600, range: { label: 'Self-destruct (hours)', unit: 'self-destruct hours', suffix: 'h', plus: true } }
].map(column => ({
	asc: column.id + '-asc',
	desc: column.id + '-desc',
	isFiltered: () => hasRange(filters.ranges[column.id]),
	...column
}));
const toggleableColumns = columns.filter(column => toggleableColumnIds.includes(column.id));
const rangeColumns = columns.filter(column => column.range);
const emptyRanges = () => Object.fromEntries(rangeColumns.map(column => [column.id, { min: '', max: '' }]));
const filters = reactive({ query: '', itemType: null, shulkers: false, quantity: '', visibility: 'hide', sort: 'slot', ranges: emptyRanges(), enchantments: [], durabilityDisplay, panel: '', typeSearch: '', enchantmentSearch: '' });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const trend = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const marketStats = reactive({ indicators: showPriceIndicators, loading: false, failed: false, byVariant: new Map() });
const searchHistory = reactive({ entries: [], bookmarks: [], activeQuery: '', trackRecent: false, dialogGroup: '', confirmClearRecent: false, failed: false });
const savedSearchDialog = useTemplateRef('saved-search-dialog');
const searchGroups = computed(() => [
	{ id: 'recent', label: 'Recent searches', openLabel: 'Repeat search for ', removeLabel: 'Remove recent search for ', entries: searchHistory.entries },
	{ id: 'bookmarks', label: 'Bookmarked views', openLabel: 'Open bookmark for ', removeLabel: 'Remove bookmark for ', entries: searchHistory.bookmarks }
]);
const savedSearchGroups = computed(() => searchGroups.value.filter(group => group.entries.length));
const activeSavedGroup = computed(() => searchGroups.value.find(group => group.id === searchHistory.dialogGroup));
const iconRequests = new AbortController();
let historyQueue = Promise.resolve();
function loadLegacySearches() {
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
	try { localStorage.setItem(marketStatsKey, String(marketStats.indicators)); } catch { }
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
const searchSettings = computed(() => ({
	filters: searchFilters.value,
	view: { sort: filters.sort, visibility: filters.visibility, durabilityDisplay: filters.durabilityDisplay, marketStats: marketStats.indicators }
}));
const activeSortColumn = computed(() => columns.find(column => sortDirection(column)));
const activePanelColumn = computed(() => columns.find(column => column.id === filters.panel));
const bookmarkQuery = computed(() => searchHistory.activeQuery || filters.query.trim());
const currentBookmark = computed(() => {
	const query = bookmarkQuery.value.toLowerCase();
	const { filters, view } = searchSettings.value;
	return searchHistory.bookmarks.find(entry => entry.query.toLowerCase() === query &&
		JSON.stringify(entry.filters) === JSON.stringify(filters) && JSON.stringify(entry.view) === JSON.stringify(view));
});
function syncRecentSearches(operation) {
	historyQueue = historyQueue.then(async () => {
		const { entries, bookmarks } = await props.requestHistory(operation);
		searchHistory.entries = entries;
		searchHistory.bookmarks = bookmarks || [];
		searchHistory.failed = false;
		return true;
	}).catch(() => {
		searchHistory.failed = true;
		return false;
	});
	return historyQueue;
}
function saveRecentSearch(query, settings, icon) {
	void syncRecentSearches({ operation: 'save', query, ...settings, icon });
}
function removeSavedSearch({ id, query }) {
	if (id) {
		void syncRecentSearches({ operation: 'unbookmark', id });
		return;
	}
	if (searchHistory.activeQuery === query) searchHistory.trackRecent = false;
	void syncRecentSearches({ operation: 'remove', query });
}
function clearRecentSearches() {
	searchHistory.confirmClearRecent = false;
	searchHistory.trackRecent = false;
	void syncRecentSearches({ operation: 'clear' });
}
function closeSavedSearchesDialog() {
	searchHistory.dialogGroup = '';
	searchHistory.confirmClearRecent = false;
}
function moveBookmark(id, targetId) {
	void syncRecentSearches({ operation: 'move-bookmark', id, targetId });
}
function labelBookmark(id, label) {
	void syncRecentSearches({ operation: 'label-bookmark', id, label });
}
function toggleBookmark() {
	if (currentBookmark.value) {
		removeSavedSearch(currentBookmark.value);
		return;
	}
	void bookmarkSavedSearch({ query: bookmarkQuery.value, ...searchSettings.value, icon: recentSearchIcon.value });
}
async function bookmarkSavedSearch({ query, filters, view, icon }) {
	const saved = await syncRecentSearches({ operation: 'bookmark', query, filters, view, icon });
	if (saved && !icon) await loadSavedSearchIcons();
}
async function loadRecentSearches() {
	if (!await syncRecentSearches({ operation: 'list' })) return;
	for (const entry of loadLegacySearches()) {
		if (!await syncRecentSearches({ ...entry, operation: 'import' })) return;
	}
	try { localStorage.removeItem(searchHistoryKey); } catch { }
	await loadSavedSearchIcons();
}
async function loadSavedSearchIcons() {
	for (const entry of [...searchHistory.entries, ...searchHistory.bookmarks]) {
		if (iconRequests.signal.aborted) return;
		if (entry.icon) continue;
		const itemId = entry.filters.itemType?.id;
		try {
			const icon = await props.loadMarketIcon(entry.filters.itemType?.name || entry.query, itemId, iconRequests.signal);
			if (icon && !iconRequests.signal.aborted) await syncRecentSearches({ operation: 'icon', id: entry.id, query: entry.query, itemId, icon });
		} catch { }
	}
}

function hasRange({ min, max }) {
	return Number.isFinite(min) || Number.isFinite(max);
}
const activeRangeColumns = computed(() => rangeColumns.filter(column => column.isFiltered()));
const activeFilters = computed(() => filters.shulkers || filters.quantity !== '' || activeRangeColumns.value.length > 0 || filters.itemType !== null || filters.enchantments.length > 0);

let openPanel;
let filterButton;
let dismissedButton;

function closeFilterPanel() {
	openPanel?.hidePopover();
	openPanel = null;
	filterButton = null;
	filters.panel = '';
	flushBuyRouteSync();
}
function trackTriggerDismiss(event) {
	dismissedButton = openPanel?.matches(':popover-open') && filterButton && event.target instanceof Node && filterButton.contains(event.target)
		? filterButton
		: null;
}
function syncFilterPanel(event) {
	if (event.newState === 'closed' && event.currentTarget === openPanel && !openPanel.matches(':popover-open')) closeFilterPanel();
}
function positionFilterPanel() {
	if (!openPanel || !filterButton) return;
	const anchor = filterButton.getBoundingClientRect();
	const doc = filterButton.ownerDocument.documentElement;
	const vv = window.visualViewport;
	const vw = vv?.width || doc.clientWidth;
	const vh = vv?.height || doc.clientHeight;
	const vx = vv?.offsetLeft || 0;
	const vy = vv?.offsetTop || 0;
	const panelRect = openPanel.getBoundingClientRect();
	const panelWidth = Math.ceil(panelRect.width || openPanel.offsetWidth);
	const panelHeight = Math.ceil(panelRect.height || openPanel.offsetHeight);
	const pad = 8;
	const left = vw <= 640
		? Math.max(vx + pad, vx + Math.round((vw - panelWidth) / 2))
		: Math.max(vx + pad, Math.min(Math.round(anchor.left), vx + vw - panelWidth - pad));
	const belowTop = Math.round(anchor.bottom) + 4;
	const aboveTop = Math.round(anchor.top) - panelHeight - 4;
	let top;
	if (belowTop + panelHeight <= vy + vh - pad) top = belowTop;
	else if (aboveTop >= vy + pad) top = aboveTop;
	else top = Math.max(vy + pad, Math.min(belowTop, vy + vh - panelHeight - pad));
	openPanel.style.left = left + 'px';
	openPanel.style.top = top + 'px';
}
onMounted(() => {
	window.addEventListener('pointerdown', trackTriggerDismiss, true);
	window.addEventListener('scroll', positionFilterPanel, true);
	window.addEventListener('resize', positionFilterPanel);
	window.visualViewport?.addEventListener('resize', positionFilterPanel);
	window.visualViewport?.addEventListener('scroll', positionFilterPanel);
	void loadRecentSearches();
});
onUnmounted(() => {
	clearTimeout(routeSyncTimer);
	iconRequests.abort();
	window.removeEventListener('pointerdown', trackTriggerDismiss, true);
	window.removeEventListener('scroll', positionFilterPanel, true);
	window.removeEventListener('resize', positionFilterPanel);
	window.visualViewport?.removeEventListener('resize', positionFilterPanel);
	window.visualViewport?.removeEventListener('scroll', positionFilterPanel);
});
async function openFilterPanel(panel, panelId, event) {
	const button = event.currentTarget;
	const wasOpen = dismissedButton === button || (filterButton === button && openPanel?.matches(':popover-open'));
	dismissedButton = null;
	closeFilterPanel();
	if (wasOpen) return;
	filters.panel = panel;
	filterButton = button;
	await nextTick();
	if (filterButton !== button || !button.isConnected) return;
	openPanel = button.ownerDocument.getElementById(panelId);
	openPanel.showPopover({ source: button });
	positionFilterPanel();
	if (panel !== 'display' && !window.matchMedia('(pointer: coarse)').matches) {
		[...openPanel.querySelectorAll('input:not([type="checkbox"])')].find(control => control.getClientRects().length)?.focus({ preventScroll: true });
	}
}
function sortDirection(column) {
	if (filters.sort === column.asc) return 'ascending';
	if (filters.sort === column.desc) return 'descending';
	return undefined;
}
function toggleSort(sortValue) {
	filters.sort = filters.sort === sortValue ? 'slot' : sortValue;
}
function resetColumn(column) {
	if (sortDirection(column)) filters.sort = 'slot';
	if (column.id === 'item') filters.itemType = null;
	else if (column.id === 'quantity') { filters.quantity = ''; filters.shulkers = false; }
	else if (column.id === 'enchantments') filters.enchantments = [];
	else if (column.range) filters.ranges[column.id] = { min: '', max: '' };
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
const rangeParamKeys = {
	price: ['priceMin', 'priceMax'],
	unitPrice: ['unitMin', 'unitMax'],
	stackPrice: ['stackMin', 'stackMax'],
	durability: ['durMin', 'durMax'],
	selfDestruct: ['sdMin', 'sdMax']
};
const validSorts = new Set(['slot', ...columns.flatMap(column => [column.asc, column.desc])]);
let hydratingRoute = false;
let routeLoadedQuery = '';
let routeSyncTimer;

function flushBuyRouteSync() {
	clearTimeout(routeSyncTimer);
	routeSyncTimer = undefined;
	if (hydratingRoute) return;
	const activeQuery = searchHistory.activeQuery || routeLoadedQuery;
	const qs = buildBuySearchParams();
	if (!activeQuery && !qs) {
		emit('sync-route', { query: '', search: '', push: false });
		return;
	}
	emit('sync-route', { query: activeQuery, search: qs, push: false });
}

function buildBuySearchParams() {
	const params = new URLSearchParams();
	if (filters.sort && filters.sort !== 'slot') params.set('sort', filters.sort);
	if (filters.itemType?.id) {
		const slug = filters.itemType.id.replace(/^minecraft:/, '');
		params.set('type', slug);
		const defaultName = slug.replaceAll('_', ' ').toLowerCase();
		if (filters.itemType.name && filters.itemType.name.trim().toLowerCase() !== defaultName) {
			params.set('typeName', filters.itemType.name.trim());
		}
	}
	if (filters.quantity !== '' && Number.isInteger(Number(filters.quantity))) params.set('qty', String(filters.quantity));
	if (filters.shulkers) params.set('shulkers', 'exclude');
	for (const ench of filters.enchantments) params.append('ench', ench);
	if (filters.visibility === 'dim') params.set('vis', 'dim');
	for (const column of rangeColumns) {
		const [minKey, maxKey] = rangeParamKeys[column.id];
		const range = filters.ranges[column.id];
		if (Number.isFinite(range.min)) params.set(minKey, String(range.min));
		if (Number.isFinite(range.max)) params.set(maxKey, String(range.max));
	}
	return params.toString();
}

function parseFiniteParam(params, key) {
	const raw = params.get(key);
	if (raw === null || raw.trim() === '') return '';
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : '';
}

function applyBuyRoute(route) {
	if (!route) return;
	const params = new URLSearchParams(route.search || '');
	const query = String(route.query || '').trim();
	hydratingRoute = true;
	try {
		routeLoadedQuery = query;
		filters.query = query;
		if (query) searchHistory.activeQuery = query;
		else searchHistory.activeQuery = '';
		const sort = params.get('sort');
		filters.sort = sort && validSorts.has(sort) ? sort : 'slot';
		const typeSlug = params.get('type');
		if (typeSlug) {
			const id = typeSlug.includes(':') ? typeSlug : `minecraft:${typeSlug}`;
			const fallbackName = id.replace(/^minecraft:/, '').replaceAll('_', ' ').replace(/\b\w/g, ch => ch.toUpperCase());
			filters.itemType = { id, name: params.get('typeName') || fallbackName };
		} else {
			filters.itemType = null;
		}
		const qtyRaw = params.get('qty');
		const qtyNum = qtyRaw && /^\d+$/.test(qtyRaw) ? Number(qtyRaw) : NaN;
		filters.quantity = Number.isInteger(qtyNum) && qtyNum >= 1 && qtyNum <= 99 ? qtyNum : '';
		filters.shulkers = params.get('shulkers') === 'exclude';
		filters.enchantments = [...new Set(params.getAll('ench').map(e => e.trim()).filter(Boolean))];
		filters.visibility = params.get('vis') === 'dim' ? 'dim' : 'hide';
		const nextRanges = emptyRanges();
		for (const column of rangeColumns) {
			const [minKey, maxKey] = rangeParamKeys[column.id];
			nextRanges[column.id] = {
				min: parseFiniteParam(params, minKey),
				max: parseFiniteParam(params, maxKey)
			};
		}
		filters.ranges = nextRanges;
	} finally {
		hydratingRoute = false;
	}
}

watch(() => props.route?.version, () => {
	if (props.route?.version) applyBuyRoute(props.route);
}, { immediate: true });

function submitSearch() {
	const nextQuery = filters.query.trim();
	if (page.value === null && (!routeLoadedQuery || nextQuery.toLowerCase() !== routeLoadedQuery.toLowerCase())) {
		clearFilters();
	}
	search();
}
function search() {
	const query = filters.query.trim();
	if (!props.enabled || !query) return;
	closeFilterPanel();
	filters.typeSearch = '';
	filters.enchantmentSearch = '';
	routeLoadedQuery = query;
	searchHistory.activeQuery = query;
	searchHistory.trackRecent = true;
	saveRecentSearch(query, searchSettings.value);
	clearTimeout(routeSyncTimer);
	routeSyncTimer = undefined;
	emit('sync-route', { query, search: buildBuySearchParams(), push: true });
	emit('search', query);
}
function closeAuction() {
	clearTimeout(routeSyncTimer);
	routeSyncTimer = undefined;
	routeLoadedQuery = '';
	searchHistory.activeQuery = '';
	emit('sync-route', { query: '', search: '', push: true });
	emit('close');
}
const marketToolbarTarget = computed(() => {
	const qty = filters.quantity !== '' && Number.isInteger(Number(filters.quantity)) ? Number(filters.quantity) : null;
	if (filters.itemType?.id) {
		return { itemId: filters.itemType.id, name: filters.itemType.name, variant: null, quantity: qty };
	}
	const query = bookmarkQuery.value;
	if (!query) return null;
	const exactMatch = listings.value.find(row => marketMatches(row, { query, stackSize: null, details: '' }));
	if (exactMatch) {
		return { itemId: exactMatch.itemId, name: exactMatch.name, variant: null, quantity: qty };
	}
	return { search: query };
});
const marketToolbarTitle = computed(() => {
	const target = marketToolbarTarget.value;
	if (!target) return '';
	if (target.itemId) return `View ${target.name}${target.quantity ? ' (x' + target.quantity + ')' : ''} in Market`;
	return `Search "${target.search}" in Market`;
});
function openToolbarInMarket() {
	if (!marketToolbarTarget.value) return;
	emit('open-market', marketToolbarTarget.value);
}
function openRowInMarket(row) {
	const hasExtraDetails = Array.isArray(row.details) && row.details.length > 0;
	const slug = row.itemId.replace(/^minecraft:/, '').toLowerCase();
	const customName = row.name.trim().toLowerCase().replaceAll(' ', '_') !== slug;
	emit('open-market', {
		itemId: row.itemId,
		name: row.name,
		variant: hasExtraDetails || customName ? marketVariantKey(row) : null,
		quantity: row.quantity
	});
}
function repeatSearch(entry) {
	if (savedSearchDialog.value.open) savedSearchDialog.value.close();
	Object.assign(filters, JSON.parse(JSON.stringify(entry.filters)), { query: entry.query });
	if (entry.view) {
		const { sort, visibility, durabilityDisplay, marketStats: showStats } = entry.view;
		Object.assign(filters, { sort, visibility, durabilityDisplay });
		marketStats.indicators = showStats;
		saveDurabilityDisplay();
		saveMarketStats();
	}
	search();
}
async function showSavedSearches(groupId) {
	closeFilterPanel();
	searchHistory.confirmClearRecent = false;
	searchHistory.dialogGroup = groupId;
	await nextTick();
	savedSearchDialog.value?.showModal();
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
	return icon?.length <= 8192 && icon.startsWith('data:image/png;base64,') ? icon : '';
});
watch([searchSettings, recentSearchIcon], ([settings, icon]) => {
	if (page.value !== null && searchHistory.trackRecent) saveRecentSearch(searchHistory.activeQuery, settings, icon);
});
watch(searchSettings, () => {
	if (hydratingRoute) return;
	clearTimeout(routeSyncTimer);
	if (filters.panel) return;
	routeSyncTimer = setTimeout(flushBuyRouteSync, 80);
}, { deep: true });

const needsMarketStats = computed(() => marketStats.indicators || displayPrefs.showMarketMedian);
const statsRequest = computed(() => {
	if (!needsMarketStats.value || !listings.value.length) return '';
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
	const activeRanges = activeRangeColumns.value;
	return listings.value.map(row => {
		const stats = needsMarketStats.value ? marketStats.byVariant.get(marketVariantKey(row)) : null;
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
	const column = activeSortColumn.value;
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
const showQuantity = computed(() => !displayPrefs.hiddenColumns.includes('quantity'));
const showSelfDestruct = computed(() => !displayPrefs.hiddenColumns.includes('selfDestruct') && (rows.value.some(row => row.selfDestruct) || filters.panel === 'selfDestruct' || columns.find(column => column.id === 'selfDestruct').isFiltered()));
const showEnchantments = computed(() => !displayPrefs.hiddenColumns.includes('enchantments') && listings.value.some(row => row.enchantments.length));
const showDurability = computed(() => !displayPrefs.hiddenColumns.includes('durability') && listings.value.some(row => row.durability));
const hasStackPricing = computed(() => {
	const results = rows.value.length ? rows.value : listings.value;
	return results.some(row => row.stackSize !== 1);
});
const hasPartialStack = computed(() => {
	const results = rows.value.length ? rows.value : listings.value;
	return results.some(row => row.stackPrice !== null && row.quantity !== row.stackSize);
});
const showUnitPrice = computed(() => !displayPrefs.hiddenColumns.includes('unitPrice') && hasStackPricing.value);
const showStackPrice = computed(() => !displayPrefs.hiddenColumns.includes('stackPrice') && (hasPartialStack.value || filters.panel === 'stackPrice' || columns.find(column => column.id === 'stackPrice').isFiltered()));
const visibleColumns = computed(() => {
	const optionalColumns = {
		quantity: showQuantity.value,
		selfDestruct: showSelfDestruct.value,
		enchantments: showEnchantments.value,
		durability: showDurability.value,
		unitPrice: showUnitPrice.value,
		stackPrice: showStackPrice.value
	};
	return columns.filter(column => optionalColumns[column.id] !== false);
});
</script>

<style scoped>
.buy-view {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 16px;
	min-width: 0;
	container-type: inline-size;
}
.buy-view.is-live { gap: 8px; }

/* Header & Search Bar */
.buy-header {
	display: grid;
	gap: 10px;
	width: min(100%, 660px);
	justify-self: center;
	padding-top: 8px;
}
.buy-view.is-live .buy-header {
	width: 100%;
	max-width: none;
	justify-self: stretch;
	padding-top: 0;
	gap: 0;
}
.buy-title-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 6px 12px;
}
.buy-title-row h1 {
	font-size: 18px;
	color: var(--white);
	letter-spacing: .01em;
}
.buy-title-row .buy-btn {
	min-height: 28px;
	padding: 3px 9px;
	font-size: 11.5px;
}

.buy-search {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 8px;
}
.search-field {
	position: relative;
	display: flex;
	align-items: center;
	flex: 1 1 260px;
	min-width: 0;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
}
.search-field:focus-within {
	border-color: var(--accent-dim);
}
.search-icon {
	position: absolute;
	left: 10px;
	width: 15px;
	height: 15px;
	color: var(--muted);
	pointer-events: none;
}
.search-field input {
	flex: 1 1 0;
	min-width: 0;
	min-height: 36px;
	padding: 6px 8px 6px 32px;
	border: 0;
	background: transparent;
	color: var(--white);
	font-size: 13px;
}
.search-field input:focus-visible { outline: none; }
.buy-view.is-live .search-field input { min-height: 32px; font-size: 12.5px; }
.search-submit {
	flex: none;
	min-height: 28px;
	margin: 3px;
	padding: 0 12px;
}
.buy-view.is-live .search-submit { min-height: 26px; padding: 0 10px; }

.search-actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	flex: none;
}

/* Flat Obsidian Utility Buttons */
.buy-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 32px;
	padding: 4px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	font-size: var(--market-label-size);
	white-space: nowrap;
}
.buy-btn :deep(svg) { width: 14px; height: 14px; flex: none; }
.buy-btn:hover:not(:disabled) {
	background: #303030;
	border-color: var(--muted);
	color: var(--white);
}
.buy-btn-primary {
	background: #2d2b18;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.buy-btn-primary:hover:not(:disabled) {
	background: #3d3a1e;
	border-color: var(--accent);
	color: var(--white);
}
.buy-btn-ghost {
	background: transparent;
	border-color: color-mix(in srgb, var(--line) 75%, transparent);
	color: var(--muted);
}
.buy-btn-ghost:hover:not(:disabled) {
	background: var(--market-hover);
	border-color: var(--muted);
	color: var(--white);
}
.buy-btn-danger {
	background: #3a1a1a;
	border-color: #7c3535;
	color: #ffc8c8;
}
.buy-btn-danger:hover:not(:disabled) {
	background: #5a2020;
	border-color: var(--error);
	color: var(--white);
}
.buy-btn-icon {
	width: 30px;
	min-height: 30px;
	padding: 0;
	background: transparent;
	border-color: transparent;
	color: var(--muted);
}
.buy-btn-icon:hover:not(:disabled) {
	background: var(--market-hover);
	border-color: transparent;
	color: var(--white);
}
.buy-btn-pager {
	min-height: 28px;
	padding: 2px 8px;
	font-size: 11px;
	background: #202020;
	border-color: color-mix(in srgb, var(--line) 80%, transparent);
	color: var(--text);
}
.buy-btn-pager :deep(svg) { width: 13px; height: 13px; }
.buy-btn-buy {
	min-height: 30px;
	padding: 2px 12px;
	background: #203b23;
	border-color: #3d6d42;
	color: #d8f8db;
	font-size: 12px;
}
.buy-btn-buy:hover:not(:disabled) {
	background: #2c5430;
	border-color: var(--online);
	color: var(--white);
}
.row-actions {
	display: inline-flex;
	align-items: center;
	gap: 4px;
}
.buy-btn-market {
	min-height: 30px;
	width: 28px;
	padding: 0;
	background: #141414;
	border-color: color-mix(in srgb, var(--line) 80%, transparent);
	color: var(--muted);
}
.buy-btn-market :deep(svg) { width: 14px; height: 14px; }
.buy-btn-market:hover:not(:disabled) {
	background: color-mix(in srgb, var(--accent) 14%, #181818);
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
	color: var(--accent);
}

/* Saved Suggestions (Idle State) */
.saved-suggestions {
	display: grid;
	justify-self: center;
	gap: 16px;
	width: min(100%, 660px);
	font-size: var(--market-label-size);
}
.saved-group {
	display: grid;
	gap: 7px;
	min-width: 0;
}
.saved-heading {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding-bottom: 5px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 32%, transparent);
}
.saved-heading h2 {
	margin: 0;
	color: color-mix(in srgb, var(--muted) 82%, transparent);
	font-size: 10.5px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.saved-more {
	min-height: 22px;
	padding: 0 6px;
	color: color-mix(in srgb, var(--accent) 85%, var(--muted));
	font-size: 11px;
	border-radius: 3px;
}
.saved-more:hover { background: var(--market-hover); color: var(--accent); }

/* Saved Searches Dialog */
.saved-dialog {
	position: fixed;
	inset: 0;
	margin: auto;
	padding: 0;
	width: min(560px, calc(100% - 2 * var(--gap-sm)));
	height: fit-content;
	max-height: min(82dvh, calc(100dvh - 2 * var(--gap)));
	overflow: hidden;
	overscroll-behavior: contain;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	font-size: var(--market-label-size);
}
.saved-dialog[open] {
	display: flex;
	flex-direction: column;
}
.saved-dialog-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 6px 8px;
	padding: 10px 12px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	flex: none;
}
.saved-dialog-header h2 {
	margin: 0;
	font-size: 14px;
	color: var(--white);
}
.saved-dialog-actions {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-inline-start: auto;
}
.saved-dialog-confirm {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
	padding: 8px 12px;
	background: #241515;
	border-bottom: 1px solid color-mix(in srgb, var(--error) 35%, var(--line));
	color: #ffd8d8;
	font-size: 11.5px;
	flex: none;
}
.saved-dialog-confirm-actions {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-inline-start: auto;
}
.saved-dialog-bookmark-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 8px 12px;
	background: #181818;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	flex: none;
}
.bookmark-bar-info {
	display: grid;
	gap: 1px;
	min-width: 0;
}
.bookmark-bar-label {
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .04em;
	text-transform: uppercase;
}
.bookmark-bar-info strong {
	font-weight: normal;
	color: var(--white);
	font-size: 12px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.bookmark-bar-active {
	border-color: color-mix(in srgb, var(--accent-dim) 80%, transparent);
	color: var(--accent);
}
.saved-dialog-body {
	flex: 1 1 auto;
	min-height: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
	-webkit-overflow-scrolling: touch;
	touch-action: pan-y;
	padding: 10px 12px;
}
.saved-dialog::backdrop {
	background: var(--modal-backdrop);
	touch-action: none;
}

.buy-sync-error { justify-self: center; }

/* Live Auction Workspace */
.buy-workspace {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	min-width: 0;
	background: #161616;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
}
.buy-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px 14px;
	padding: 8px 10px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.buy-filters, .buy-pagination, .buy-table { font-size: var(--market-label-size); }
.buy-filters {
	display: flex;
	align-items: center;
	flex: 1 1 auto;
	min-width: 0;
	overflow-y: visible;
}
.filter-toolbar {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	flex: 1 1 auto;
	min-width: 0;
}
.filter-options, .filter-ranges {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
}
.buy-filters label { display: flex; align-items: center; gap: 6px; }
.buy-filters input[type='checkbox']:not(.toggle-switch) { width: 1em; height: 1em; min-height: 0; margin: 0; padding: 0; accent-color: var(--accent); }

.filter-button, .filter-chip, .filter-clear {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-height: 28px;
	padding: 2px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #202020;
	color: var(--text);
	font-size: 11.5px;
	text-align: left;
	white-space: nowrap;
}
.filter-button :deep(svg) { width: 13px; height: 13px; color: var(--muted); flex: none; }
.filter-button[aria-expanded='true'],
.filter-button[aria-pressed='true'],
.filter-chip {
	background: color-mix(in srgb, var(--accent) 11%, #1b1b1b);
	color: var(--accent);
	border-color: color-mix(in srgb, var(--accent-dim) 80%, transparent);
}
.filter-button[aria-expanded='true'] :deep(svg),
.filter-button[aria-pressed='true'] :deep(svg) { color: var(--accent); }
.filter-button:hover, .filter-chip:hover, .filter-clear:hover {
	border-color: var(--muted);
	color: var(--white);
}
.filter-chip:hover { color: var(--accent); border-color: var(--accent); }
.filter-button small { color: var(--muted); padding-inline-start: 2px; }
.filter-clear {
	background: transparent;
	border-color: transparent;
	color: var(--muted);
}
.filter-clear:hover {
	background: var(--market-hover);
	border-color: transparent;
}
.market-link-btn {
	margin-inline-start: auto;
	color: var(--text);
}
.market-link-btn:hover {
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
	color: var(--accent);
}
.bookmark-button {
	margin-inline-start: auto;
	width: 28px;
	padding: 0;
	justify-content: center;
}
.market-link-btn + .bookmark-button { margin-inline-start: 0; }
.bookmark-button :deep(svg) { width: 15px; height: 15px; }

/* Popovers */
.filter-panel {
	display: block;
	padding: 0;
	min-width: 0;
	border: 1px solid var(--line);
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
}
.filter-panel[popover] {
	position: fixed;
	inset: auto;
	right: auto;
	bottom: auto;
	margin: 0;
	width: min(296px, calc(100vw - 16px));
	height: auto;
	max-height: min(70dvh, 480px);
	overflow-y: auto;
	overflow-x: hidden;
	overscroll-behavior: contain;
	-webkit-overflow-scrolling: touch;
	touch-action: pan-y;
	border-radius: 4px;
}
.filter-panel[popover]:not(:popover-open) { display: none; }
.filter-panel.display-menu[popover] { width: min(320px, calc(100vw - 16px)); }
.popover-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 12px;
	min-width: 0;
}
.column-menu-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.column-menu-header strong {
	font-size: 12px;
	font-weight: normal;
	color: var(--white);
}
.column-reset {
	padding: 2px 6px;
	border: 0;
	border-radius: 2px;
	background: transparent;
	color: var(--accent);
	font-size: 11px;
}
.column-reset:hover { background: var(--market-hover); }
.column-sort-group {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 6px;
}
.sort-choice {
	justify-content: space-between;
	width: 100%;
}
.column-filter-section {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-top: 8px;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.qty-field { display: grid; gap: 4px; width: 100%; color: var(--muted); font-size: 11px; }

/* Display Options Groups & Toggle Switches */
.display-group {
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.display-group + .display-group {
	padding-top: 10px;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.display-section-title {
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.display-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	color: var(--muted);
	font-size: 11.5px;
}
.display-row-label { white-space: nowrap; }
.display-group select {
	min-height: 30px;
	min-width: 136px;
	padding: 3px 8px;
	border: 1px solid var(--line);
	border-radius: 2px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 11.5px;
}
.segmented-group {
	display: inline-grid;
	grid-auto-flow: column;
	grid-auto-columns: 1fr;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	overflow: hidden;
	background: #0c0c0c;
}
.seg-button {
	min-width: 32px;
	min-height: 28px;
	padding: 2px 8px;
	border: 0;
	border-left: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	white-space: nowrap;
}
.seg-button:first-child { border-left: 0; }
.seg-button:hover { color: var(--white); background: var(--market-hover); }
.seg-button[aria-pressed='true'] {
	background: color-mix(in srgb, var(--accent) 16%, #1b1b1b);
	color: var(--accent);
}
.column-switches {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 7px 14px;
}
.switch-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	color: var(--text);
	font-size: 11.5px;
	cursor: pointer;
}
.compact-switch { font-size: 11px; min-width: 0; }
.compact-switch > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.special-switch {
	padding-top: 8px;
	border-top: 1px dashed color-mix(in srgb, var(--line) 60%, transparent);
}
.special-switch-label {
	display: grid;
	gap: 1px;
	min-width: 0;
}
.special-switch-label small {
	color: var(--muted);
	font-size: 10px;
}
.toggle-switch {
	appearance: none;
	-webkit-appearance: none;
	position: relative;
	flex: none;
	width: 30px;
	height: 17px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 2px;
	background: #242424;
	cursor: pointer;
	vertical-align: middle;
}
.toggle-switch::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 11px;
	height: 11px;
	border-radius: 1px;
	background: var(--muted);
}
.toggle-switch:checked {
	background: color-mix(in srgb, var(--accent) 22%, #1d1d12);
	border-color: var(--accent-dim);
}
.toggle-switch:checked::after {
	left: 15px;
	background: var(--accent);
}
.filter-panel input[type='search'],
.filter-panel input[type='number'] {
	min-height: 32px;
	padding: 4px 8px;
	border: 1px solid var(--line);
	border-radius: 2px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
}
.filter-panel input[type='search'] { width: 100%; }
.filter-check { cursor: pointer; font-size: 12px; }
.buy-filter-group {
	display: flex;
	flex-direction: column;
	gap: 6px;
	width: 100%;
	min-width: 0;
	margin: 0;
	padding: 0;
	border: 0;
}
.buy-filter-group legend {
	padding: 0;
	margin-bottom: 2px;
	color: var(--muted);
	font-size: 11px;
	letter-spacing: .03em;
}
.range-inputs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.range-inputs label { display: flex; flex-direction: column; align-items: stretch; gap: 4px; color: var(--muted); font-size: 11px; }
.buy-quantity { width: 100%; min-width: 84px; }

/* Pagination */
.buy-pagination {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 8px;
}
.buy-pagination-top {
	flex: none;
	padding-left: 10px;
	border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.buy-pagination-bottom {
	justify-content: space-between;
	padding: 8px 10px;
	background: #1b1b1b;
	border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.page-status {
	color: var(--muted);
	font-size: 11.5px;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.pager-group {
	display: inline-flex;
	align-items: center;
	gap: 4px;
}

/* Auction Table */
.buy-table-scroll {
	min-width: 0;
	overflow-x: auto;
	overflow-y: hidden;
}
.buy-table {
	width: 100%;
	border-collapse: collapse;
	text-align: left;
}
.buy-table th, .buy-table td {
	padding: 5px 8px;
	vertical-align: middle;
}
.buy-table th:first-child, .buy-table td:first-child { padding-inline-start: 10px; }
.buy-table th:last-child, .buy-table td:last-child { padding-inline-end: 10px; }
.buy-table thead {
	background: #131313;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.buy-table thead th {
	padding-block: 4px;
	color: var(--muted);
	font-size: 11px;
	font-weight: normal;
	letter-spacing: .02em;
	white-space: nowrap;
	vertical-align: middle;
}
.column-trigger {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-height: 28px;
	margin: -2px -5px;
	padding: 3px 5px;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: inherit;
	font-size: inherit;
	letter-spacing: inherit;
	white-space: nowrap;
	text-align: left;
}
.column-trigger:hover,
.column-trigger[aria-expanded='true'] {
	background: var(--market-hover);
	color: var(--white);
}
.column-trigger.active { color: var(--text); }
.column-trigger[aria-expanded='true'] { color: var(--accent); }
.column-label { white-space: nowrap; line-height: 1.2; }
.col-ind {
	display: inline-block;
	flex: none;
	background: var(--accent);
}
.sort-indicator { width: 8px; height: 8px; }
.sort-indicator.ascending { clip-path: polygon(50% 18%, 94% 82%, 6% 82%); }
.sort-indicator.descending { clip-path: polygon(6% 18%, 94% 18%, 50% 82%); }
.filter-indicator {
	width: 9px;
	height: 9px;
	clip-path: polygon(5% 12%, 95% 12%, 62% 54%, 62% 84%, 38% 94%, 38% 54%);
}

.buy-table tbody tr {
	border-top: 1px solid rgb(255 255 255 / 6%);
}
.buy-table tbody tr:first-child { border-top: 0; }
.buy-table tbody tr:nth-child(even) { background: rgb(255 255 255 / 2%); }
.buy-table tbody tr:hover,
.buy-table tbody tr:has(:focus-visible) {
	background: var(--buy-row-hover);
	outline: 1px solid var(--accent-dim);
	outline-offset: -1px;
}
.buy-table tbody tr.dimmed { opacity: var(--buy-dim-opacity); }

.buy-item-label, .buy-cell-button {
	padding: 0;
	border: 0;
	background: transparent;
	text-align: left;
	overflow-wrap: anywhere;
}
.buy-qty { width: 1%; }
.qty-pill {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 26px;
	padding: 2px 6px;
	border-radius: 2px;
	background: rgb(255 255 255 / 5%);
	color: var(--text);
	font-size: 11.5px;
	text-align: center;
}
.qty-pill:hover, .qty-pill:focus-visible, .qty-pill[aria-pressed='true'] {
	background: color-mix(in srgb, var(--accent) 16%, transparent);
	color: var(--accent);
	text-decoration: none;
}

.buy-item { min-width: 150px; }
.buy-item-label {
	display: flex;
	align-items: center;
	gap: 9px;
	color: var(--white);
	overflow-wrap: break-word;
	word-break: normal;
}
.buy-item-label strong { font-weight: normal; font-size: 12.5px; line-height: 1.25; }
.buy-item-label:hover strong, .buy-item-label:focus-visible strong {
	color: var(--accent);
	text-decoration: underline;
}
.buy-icon {
	width: var(--buy-icon-size);
	height: var(--buy-icon-size);
	flex: none;
	border-radius: 2px;
}
.buy-table .item-slot.buy-icon {
	box-shadow: inset 1px 1px #373737, inset -1px -1px #c1c1c1;
}
.thumb-sm .buy-icon { width: 24px; height: 24px; }
.thumb-md .buy-icon { width: 32px; height: 32px; }
.thumb-lg .buy-icon { width: var(--buy-icon-size); height: var(--buy-icon-size); }
.buy-icon img { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; }

.buy-price { color: var(--accent); font-weight: bold; font-size: 12.5px; }
.price-comparison { margin-inline-start: 4px; font-weight: bold; }
.below-median { color: var(--online); }
.above-median { color: var(--error); }
.buy-number { white-space: nowrap; font-variant-numeric: tabular-nums; }
.buy-secondary { color: #cfcfcf; }
.stack-size, .durability-points { display: block; font-size: 10.5px; color: var(--muted); }
.cell-dash, .buy-empty { color: var(--muted); }
.buy-workspace-empty { padding: 24px 12px; text-align: center; }

.buy-enchantments { line-height: 1.5; }
.ench-sep { color: var(--muted); }
.ench-tag {
	padding: 1px 4px;
	border-radius: 2px;
	color: #d8c8ff;
}
.ench-tag:hover, .ench-tag:focus-visible, .ench-tag[aria-pressed='true'] {
	background: color-mix(in srgb, var(--accent) 16%, transparent);
	color: var(--accent);
	text-decoration: none;
}

.durability {
	display: grid;
	gap: 3px;
	white-space: nowrap;
	font-variant-numeric: tabular-nums;
	font-size: 11px;
}
.durability meter {
	width: 72px;
	height: 8px;
	min-width: 0;
}

.buy-timer { white-space: nowrap; font-variant-numeric: tabular-nums; color: #d8d8d8; }
.buy-timer .urgent { color: #f5b96b; }

.market-stats { white-space: nowrap; font-variant-numeric: tabular-nums; }
.market-stats small { display: block; font-size: 10.5px; color: var(--muted); }
.market-stats .rising { color: var(--online); }
.market-stats .falling { color: var(--error); }
.buy-action { text-align: right; width: 1%; }

/* No-Match Summary */
.page-summary {
	display: grid;
	justify-items: center;
	gap: 14px;
	margin-top: 4px;
	padding: 24px 14px;
	text-align: center;
	border-top: 1px solid rgb(255 255 255 / 6%);
}
.page-summary h2 { margin: 0; font-size: 14px; color: var(--accent); }
.page-summary-preview { display: grid; gap: 8px; min-width: 0; margin-top: 6px; }
.page-summary h3 { margin: 0; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
.page-summary-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.page-summary-actions .buy-btn {
	min-height: 36px;
	padding: 6px 15px;
	font-size: 12.5px;
}
.page-items { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 0; padding: 0; list-style: none; }
.page-items li {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 5px 10px 5px 6px;
	background: #1f1f1f;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	text-align: left;
	transition: background-color .12s ease, border-color .12s ease;
}
.page-items li:hover {
	background: #404040;
	border-color: color-mix(in srgb, var(--muted) 65%, transparent);
}
.page-items .buy-icon { width: 32px; height: 32px; }
.page-item-label { display: grid; min-width: 0; font-size: 11.5px; overflow-wrap: anywhere; }
.page-item-label strong { font-weight: normal; color: var(--white); }
.page-item-label small { color: var(--muted); font-size: 10.5px; }

/* Responsive Compaction */
@container (max-width: 780px) {
	.buy-pagination-top {
		flex: 1 1 100%;
		justify-content: space-between;
		padding-left: 0;
		padding-top: 6px;
		border-left: 0;
		border-top: 1px solid color-mix(in srgb, var(--line) 45%, transparent);
	}
}
@container (max-width: 680px) {
	.buy-enchantments { white-space: nowrap; }
	.buy-table thead th.col-action,
	.buy-table tbody td.buy-action {
		position: sticky;
		right: 0;
		z-index: 1;
		box-shadow: -6px 0 10px -4px rgb(0 0 0 / 70%), inset 1px 0 0 rgb(255 255 255 / 7%);
	}
	.buy-table thead th.col-action { background: #131313; }
	.buy-table tbody tr td.buy-action { background: #161616; }
	.buy-table tbody tr:nth-child(even) td.buy-action { background: #1b1b1b; }
	.buy-table tbody tr:hover td.buy-action,
	.buy-table tbody tr:has(:focus-visible) td.buy-action { background: var(--buy-row-hover); }
}
@media (max-width: 640px), (pointer: coarse) {
	.filter-panel[popover] {
		width: min(340px, calc(100vw - 16px));
		max-height: min(72dvh, 480px);
	}
	.filter-panel[popover]::backdrop { background: rgb(0 0 0 / 48%); }
	.filter-panel input[type='search'],
	.filter-panel input[type='number'],
	.display-group select {
		min-height: 36px;
		font-size: 13px;
	}
	.filter-panel .filter-button {
		min-height: 34px;
		padding: 4px 10px;
		font-size: 12px;
	}
	.seg-button { min-height: 32px; min-width: 36px; font-size: 12px; }
	.display-row, .switch-row { font-size: 12px; }
	.compact-switch { font-size: 11.5px; }
	.filter-check { padding-block: 4px; font-size: 12.5px; }
}
@container (max-width: 640px) {
	.filter-toolbar {
		flex-wrap: nowrap;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: none;
		-webkit-overflow-scrolling: touch;
	}
	.filter-toolbar::-webkit-scrollbar { display: none; }
	.filter-toolbar > * { flex: none; }
	.filter-toolbar .bookmark-button { display: none; }
}
@container (max-width: 560px) {
	.buy-view.is-live { gap: 6px; }
	.buy-header { padding-top: 4px; gap: 6px; }
	.buy-title-row h1 { font-size: 16px; }
	.buy-search { gap: 5px; }
	.search-field { flex: 1 1 100%; }
	.buy-search .search-actions { width: 100%; flex-wrap: nowrap; gap: 4px; }
	.buy-title-row .search-actions { flex-wrap: nowrap; gap: 4px; }
	.search-actions .close-auction { margin-inline-start: auto; }
	.buy-btn { min-height: 27px; padding: 2px 8px; font-size: 11px; }
	.buy-bar { padding: 5px 7px; gap: 5px; }
	.filter-toolbar { gap: 4px; }
	.filter-button, .filter-chip, .filter-clear { min-height: 26px; padding: 2px 7px; font-size: 10.5px; gap: 4px; }
	.buy-pagination-top { flex-wrap: nowrap; gap: 6px; padding-top: 5px; }
	.page-status { font-size: 10.5px; }
	.buy-btn-pager { min-height: 26px; padding: 2px 6px; font-size: 10.5px; gap: 3px; }
	.buy-pagination-bottom { padding: 6px 8px; }
	.buy-table th, .buy-table td { padding: 4px 6px; }
	.buy-table th:first-child, .buy-table td:first-child { padding-inline-start: 7px; }
	.buy-table th:last-child, .buy-table td:last-child { padding-inline-end: 7px; }
	.buy-item { min-width: 112px; max-width: 150px; }
	.buy-item-label { gap: 6px; }
	.buy-item-label strong { font-size: 11.5px; line-height: 1.15; }
	.buy-price { font-size: 11.5px; }
	.buy-btn-buy { min-height: 30px; padding: 2px 9px; font-size: 11px; }
}
@container (max-width: 360px) {
	.search-actions .buy-btn { padding: 2px 6px; gap: 3px; font-size: 10px; }
	.search-actions .buy-btn :deep(svg) { width: 12px; height: 12px; }
	.buy-btn-pager span { display: none; }
	.buy-btn-pager { padding: 2px 6px; }
}
</style>
