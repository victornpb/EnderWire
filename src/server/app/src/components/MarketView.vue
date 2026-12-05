<template>
	<section class="market-view" aria-label="Market">
		<header class="market-header">
			<div class="market-title-row">
				<h1>Market</h1>
				<div class="market-status" :class="'phase-' + run.phase" role="status">
					<span class="status-dot" aria-hidden="true"></span>
					<strong v-if="run.phase === 'idle'">Ready</strong>
					<strong v-else-if="run.phase === 'opening'">Opening auction search</strong>
					<strong v-else-if="run.phase === 'sorting'">Selecting auction sorting</strong>
					<strong v-else-if="run.phase === 'scanning'">Browsing auction pages</strong>
					<strong v-else-if="run.phase === 'complete'">Market search completed</strong>
					<strong v-else-if="run.phase === 'stopped'">Market search stopped. Captured prices are saved.</strong>
					<strong v-else class="error">{{ run.error }}</strong>
					<span v-if="run.id" class="status-detail">{{ run.page }}/{{ run.form.pages }} pages · {{ run.observed }} obs</span>
					<span v-if="actualSort" class="status-tag">{{ actualSort }}</span>
					<JobCountdown :run="run" label="Market search countdown" />
				</div>
				<span v-if="run.startedAt" class="last-scan-meta">Last scan {{ shortTime(run.startedAt) }}</span>
				<button type="button" class="icon-help-btn" popovertarget="market-capture-info" aria-label="Automatic recording info" title="Automatic auction recording">?</button>
				<div id="market-capture-info" class="info-pop" popover>
					<div class="popover-body">
						<strong>Automatic auction recording</strong>
						<p>Auction pages opened in game are recorded automatically while the Node server is running. UI buttons are excluded.</p>
						<p v-if="run.capture?.lastAt" class="capture-stat">{{ run.capture.observed }} observations captured automatically.</p>
						<p class="capture-zone">Timezone: {{ zone }}. Period filter applies to the library, charts, and comparisons.</p>
					</div>
				</div>
			</div>

			<div class="period-bar" role="group" aria-label="History time window">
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

		<p v-if="run.capture?.error" class="capture-error" role="alert">Automatic auction recording: {{ run.capture.error }}</p>

		<form class="scan-card" @submit.prevent="submitSearch">
			<div class="search-row">
				<div class="search-field">
					<label class="sr-only" for="market-item-query">Item name or type</label>
					<UiIcon name="search" class="search-icon" />
					<input id="market-item-query" :value="form.query" maxlength="80" required placeholder="Item name or type (e.g. Deepslate, netherite pickaxe)..." :disabled="run.running" @input="update('query', $event.target.value)">
				</div>
				<div class="search-actions">
					<button class="mkt-btn mkt-btn-ghost" type="button" :disabled="historyLoading || !valid" @click="history"><UiIcon name="history" /><span>Load price history</span></button>
					<button class="mkt-btn mkt-btn-primary" :disabled="!enabled || !valid"><UiIcon name="search" /><span>Search auction</span></button>
					<button class="mkt-btn mkt-btn-danger" type="button" :disabled="!run.running" @click="$emit('stop')"><UiIcon name="stop" /><span>Stop search</span></button>
				</div>
			</div>

			<div class="scan-options-row">
				<label class="opt-field opt-num">
					<span>Pages to browse</span>
					<input type="number" min="1" max="100" step="1" :value="form.pages" :disabled="run.running" @input="update('pages', $event.target.valueAsNumber)">
				</label>
				<label class="opt-field opt-num">
					<span>Stack size (optional)</span>
					<input type="number" min="1" max="99" step="1" :value="form.stackSize" placeholder="Any" :disabled="run.running" @input="update('stackSize', $event.target.value === '' ? null : $event.target.valueAsNumber)">
				</label>
				<label class="opt-field opt-sort">
					<span>Auction sorting</span>
					<select :value="form.auctionSort" :disabled="run.running" @change="update('auctionSort', $event.target.value)">
						<option v-for="sortOption in auctionSorts" :key="sortOption.id" :value="sortOption.id">{{ sortOption.label }}</option>
					</select>
				</label>
				<details class="requirements" :open="Boolean(form.details)">
					<summary>Enchantments and item requirements<span v-if="form.details.trim()" class="req-badge">Active</span></summary>
					<div class="req-body">
						<label>Required tooltip lines<textarea :value="form.details" rows="3" maxlength="2000" placeholder="Efficiency 5&#10;Unbreaking 3&#10;Mending" :disabled="run.running" @input="update('details', $event.target.value)"></textarea></label>
						<p class="muted note">One complete tooltip line per requirement, ignoring letter case. Leave empty for all variants.</p>
					</div>
				</details>
			</div>
		</form>

		<section v-if="!detailOpen" class="obsidian-card stored-panel" aria-label="Stored items">
			<header class="card-header">
				<div class="card-title-group">
					<h2>Stored items</h2>
					<span class="count-pill">{{ libraryRows.length }}<template v-if="libraryRows.length !== catalog.total"> / {{ catalog.total }}</template> variants</span>
					<div class="seg-mini" role="group" aria-label="Library scope">
						<button type="button" class="seg-mini-btn" :class="{ active: !local.onlyWatched }" :aria-pressed="!local.onlyWatched" @click="local.onlyWatched = false">All</button>
						<button type="button" class="seg-mini-btn" :class="{ active: local.onlyWatched }" :aria-pressed="local.onlyWatched" @click="local.onlyWatched = true">Watched ({{ watchedInCatalogCount }})</button>
					</div>
				</div>
				<div class="card-header-actions">
					<button v-if="hasResults" class="mkt-btn mkt-btn-sm mkt-btn-primary" type="button" @click="local.view = 'detail'">
						<span>{{ activeProfile ? activeProfile.name : 'View results' }}</span>
						<UiIcon name="chevron-right" />
					</button>
					<button class="mkt-btn mkt-btn-sm mkt-btn-accent" type="button" title="Scans each watched item using the Pages to browse setting" :disabled="!enabled || !watchlistItemCount || watchlistRun.running" @click="$emit('refresh-watchlist', view.watchlist)">
						<UiIcon name="refresh" />
						<span v-if="watchlistRun.running">Scanning {{ watchlistRun.index }}/{{ watchlistRun.total }}: {{ watchlistRun.current }}</span>
						<span v-else>Refresh watchlist ({{ watchlistItemCount }})</span>
					</button>
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="catalogLoading" @click="$emit('catalog')"><UiIcon name="refresh" /><span>Refresh</span></button>
				</div>
			</header>

			<div class="library">
				<form class="screener-bar" @submit.prevent="$emit('catalog')">
					<label class="screener-search">
						<span class="sr-only">Find stored items</span>
						<UiIcon name="search" class="search-icon-sm" />
						<input :value="view.catalogSearch" aria-label="Find stored items" placeholder="Find stored items..." @input="setting('catalogSearch', $event.target.value)">
					</label>
					<label class="inline-field">
						<span>Category</span>
						<select :value="view.libraryCategory" @change="setting('libraryCategory', $event.target.value)">
							<option value="all">All</option>
							<option value="tools">Tools</option>
							<option value="armor">Armor</option>
							<option value="blocks">Blocks</option>
							<option value="other">Other</option>
						</select>
					</label>
					<label class="inline-field">
						<span>Sort</span>
						<select :value="view.librarySort" @change="setting('librarySort', $event.target.value)">
							<option value="recent">Recent</option>
							<option value="increase">Bulk increase</option>
							<option value="discount">Price drop</option>
							<option value="name">Name</option>
						</select>
					</label>
					<div class="seg-mini" role="group" aria-label="Price display">
						<button type="button" class="seg-mini-btn" :class="{ active: view.libraryPriceBasis === 'item' }" :aria-pressed="view.libraryPriceBasis === 'item'" @click="setting('libraryPriceBasis', 'item')">/ item</button>
						<button type="button" class="seg-mini-btn" :class="{ active: view.libraryPriceBasis === 'stack' }" :aria-pressed="view.libraryPriceBasis === 'stack'" @click="setting('libraryPriceBasis', 'stack')">/ stack</button>
					</div>
					<div class="screener-toggles">
						<label class="switch-label">
							<input type="checkbox" class="switch-input" :checked="view.hideFilledShulkers" @change="setting('hideFilledShulkers', $event.target.checked)">
							<span class="switch-track" aria-hidden="true"></span>
							<span>Hide filled shulkers</span>
						</label>
						<label class="switch-label">
							<input type="checkbox" class="switch-input" :checked="view.hideEnchanted" @change="setting('hideEnchanted', $event.target.checked)">
							<span class="switch-track" aria-hidden="true"></span>
							<span>Hide enchanted</span>
						</label>
						<label class="inline-field rows-select">
							<span>Rows</span>
							<select :value="view.libraryPageSize" @change="setting('libraryPageSize', Number($event.target.value))">
								<option :value="25">25</option>
								<option :value="50">50</option>
								<option :value="100">100</option>
							</select>
						</label>
					</div>
				</form>

				<p v-if="catalogLoading" class="empty-state">Loading stored items...</p>
				<p v-else-if="!libraryRows.length" class="empty-state">
					<template v-if="local.onlyWatched && catalog.items.length">No watched items match the current filters. <button type="button" class="inline-link" @click="local.onlyWatched = false">Show all stored items</button></template>
					<template v-else>No stored items in this window. Search the auction to capture prices.</template>
				</p>
				<div v-else class="table-scroll library-scroll">
					<table class="market-table catalog-table">
						<caption class="sr-only">Stored item variants</caption>
						<thead>
							<tr>
								<th class="col-item">Item / variant</th>
								<th class="col-spark">Trend</th>
								<th class="numeric" title="Median price among the lowest-priced half of listings in the latest scan">Bulk low / {{ view.libraryPriceBasis }}</th>
								<th class="numeric" title="Median prior-scan bulk-low price">Prior bulk</th>
								<th class="numeric" title="Change between current and prior bulk-low prices">Bulk change</th>
								<th class="numeric">Lowest ask</th>
								<th class="numeric">Scans</th>
								<th>Last seen</th>
								<th class="watch-col">Watch</th>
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
								<td class="numeric price-primary">{{ money(bulkCurrent(item)) }}</td>
								<td class="numeric">
									<span v-if="bulkBaseline(item) !== null">{{ money(bulkBaseline(item)) }}</span>
									<span v-else class="muted">--</span>
								</td>
								<td class="numeric">
									<span v-if="bulkIncrease(item) !== null" class="change-chip" :class="{ positive: bulkIncrease(item) > 0, negative: bulkIncrease(item) < 0 }">
										{{ bulkIncrease(item) > 0 ? '+' : '' }}{{ percent(bulkIncrease(item)) }}
									</span>
									<span v-else class="muted">--</span>
								</td>
								<td class="numeric">{{ money(view.libraryPriceBasis === 'item' ? item.current.min : item.current.minStack) }}</td>
								<td class="numeric muted">{{ item.scanCount }}</td>
								<td class="date" :title="time(item.latestAt)">{{ shortTime(item.latestAt) }}</td>
								<td class="watch-cell">
									<label class="watch-toggle" :class="{ watched: watchlisted(item) }" @click.stop>
										<input type="checkbox" :checked="watchlisted(item)" :aria-label="'Watch ' + item.name" @change="toggleWatch(item, $event.target.checked)">
										<UiIcon :name="watchlisted(item) ? 'bookmark-filled' : 'bookmark'" />
									</label>
								</td>
							</tr>
						</tbody>
					</table>
				</div>

				<div v-if="libraryPageCount > 1" class="pagination">
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage === 0" aria-label="First stored items page" @click="local.libraryPage = 0">|&lt;</button>
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage === 0" aria-label="Previous stored items page" @click="local.libraryPage = libraryPage - 1">&lt;</button>
					<label class="inline-field">
						<span>Page</span>
						<select :value="libraryPage" @change="local.libraryPage = Number($event.target.value)">
							<option v-for="index in libraryPageCount" :key="index" :value="index - 1">{{ index }} / {{ libraryPageCount }}</option>
						</select>
					</label>
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Next stored items page" @click="local.libraryPage = libraryPage + 1">&gt;</button>
					<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="libraryPage + 1 >= libraryPageCount" aria-label="Last stored items page" @click="local.libraryPage = libraryPageCount - 1">&gt;|</button>
					<span class="page-meta">{{ libraryRows.length }} matching variants</span>
				</div>
				<p v-if="catalog.total > catalog.items.length" class="library-note">Narrow the filters to browse the remaining stored variants.</p>
			</div>
		</section>

		<section v-else class="obsidian-card results-panel" aria-label="Price analytics and history">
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
							<h2 v-if="historyMode">Stored price history</h2>
							<h2 v-else>Search results</h2>
							<span v-if="activeProfile" class="active-variant-badge">
								{{ activeProfile.name }}<template v-if="activeProfile.details.length"> · {{ activeProfile.details.join(' / ') }}</template>
							</span>
						</div>
						<span class="results-submeta">
							{{ distributionCount }} observations<template v-if="activeProfile"> · {{ activeProfile.scans }} {{ activeProfile.scans === 1 ? 'scan' : 'scans' }}</template>
						</span>
					</div>
				</div>
				<div class="card-header-actions">
					<button v-if="activeCatalogItem" type="button" class="mkt-btn mkt-btn-sm mkt-btn-ghost" :class="{ 'is-watched': watchlisted(activeCatalogItem) }" :aria-pressed="watchlisted(activeCatalogItem)" @click="toggleWatch(activeCatalogItem, !watchlisted(activeCatalogItem))">
						<UiIcon :name="watchlisted(activeCatalogItem) ? 'bookmark-filled' : 'bookmark-plus'" />
						<span>{{ watchlisted(activeCatalogItem) ? 'Watched' : 'Watch' }}</span>
					</button>
					<button v-if="historyMode" class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" @click="latest">Latest scan</button>
					<button v-if="view.variant" class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" @click="setting('variant', null)">All matching variants</button>
				</div>
			</header>

			<div v-if="form.stackSize !== null" class="stack-filter-banner">
				<span>Results are filtered to stacks of x{{ form.stackSize }}.</span>
				<button class="inline-link" type="button" :disabled="run.running" @click="compareQuantities">Compare all stack quantities</button>
			</div>

			<div class="results-body">
				<div v-if="kpiStats" class="kpi-strip">
					<div class="kpi-card">
						<span class="kpi-label">Latest median / item</span>
						<div class="kpi-value-row">
							<strong class="kpi-val val-blue">{{ money(kpiStats.median) }}</strong>
							<span v-if="kpiStats.delta !== null" class="change-chip" :class="{ positive: kpiStats.delta > 0, negative: kpiStats.delta < 0 }">
								{{ kpiStats.delta > 0 ? '+' : '' }}{{ percent(kpiStats.delta) }}
							</span>
						</div>
						<span class="kpi-sub">
							<template v-if="kpiStats.baseline !== null">Prior median {{ money(kpiStats.baseline) }}</template>
							<template v-else>First scan in window</template>
						</span>
					</div>

					<div class="kpi-card">
						<span class="kpi-label">Lowest ask / item</span>
						<div class="kpi-value-row">
							<strong class="kpi-val val-green">{{ money(kpiStats.min) }}</strong>
							<span v-if="kpiStats.discountFromMedian > 0" class="change-chip positive">-{{ percent(kpiStats.discountFromMedian) }}</span>
						</div>
						<span class="kpi-sub">
							<template v-if="kpiStats.cheapestQty">Best on x{{ kpiStats.cheapestQty }} stack</template>
							<template v-else>Cheapest listing in latest scan</template>
						</span>
					</div>

					<div class="kpi-card">
						<span class="kpi-label">Typical range (IQR)</span>
						<div class="kpi-value-row">
							<strong class="kpi-val">{{ money(kpiStats.lower) }} – {{ money(kpiStats.upper) }}</strong>
						</div>
						<span class="kpi-sub">{{ kpiStats.observations }} listings · {{ kpiStats.units }} units</span>
					</div>

					<button v-if="kpiStats.bestFlip && kpiStats.bestFlip.margin > 0" type="button" class="kpi-card kpi-card-action" @click="jumpToBestFlip">
						<span class="kpi-label">Top bulk flip</span>
						<div class="kpi-value-row">
							<strong class="kpi-val val-green">+{{ money(kpiStats.bestFlip.margin) }}</strong>
							<span class="change-chip positive">+{{ percent(kpiStats.bestFlip.percent) }}</span>
						</div>
						<span class="kpi-sub">Buy x{{ kpiStats.bestFlip.buyQty }} → Resell x{{ kpiStats.bestFlip.sellQty }}</span>
					</button>
					<div v-else class="kpi-card">
						<span class="kpi-label">Period range</span>
						<div class="kpi-value-row">
							<strong class="kpi-val">{{ money(kpiStats.periodMin) }} – {{ money(kpiStats.periodMax) }}</strong>
						</div>
						<span class="kpi-sub">Across {{ kpiStats.scans }} {{ kpiStats.scans === 1 ? 'scan' : 'scans' }}</span>
					</div>
				</div>

				<MarketTrend
					v-if="activeProfile || trendScans.length"
					:scans="trendScans"
					:quantity-trends="activeProfile?.quantityTrends || []"
					:price-basis="view.distributionPriceBasis"
				/>

				<MarketDistribution
					ref="distChart"
					:quantity="view.distributionQuantity"
					:buy-quantity="view.distributionBuyQuantity"
					:sell-quantity="view.distributionSellQuantity"
					:costs="view.fee"
					:profiles="distributionProfiles"
					:scope="view.distributionScope"
					:scale="view.distributionScale"
					:grouping="view.distributionGrouping"
					:plot-mode="view.distributionPlot"
					:price-basis="view.distributionPriceBasis"
					:price-from="view.distributionPriceFrom"
					:price-to="view.distributionPriceTo"
					:trim-percentile="view.distributionTrimPercentile"
					@setting="setting"
					@variant="local.selectedProfileVariant = $event"
				/>

				<details class="offer-details">
					<summary class="offer-summary">
						<span>Recorded observations</span>
						<span class="count-pill">{{ rows.length }}</span>
						<span v-if="dealsCount > 0" class="change-chip positive">{{ dealsCount }} below prior</span>
					</summary>

					<div class="offer-body">
						<div class="result-controls">
							<label class="inline-field">
								<span>Sort results by</span>
								<select :value="sortBy" @change="$emit('sort', $event.target.value)">
									<option value="unit-price">Price per item</option>
									<option value="total-price">Total price</option>
									<option value="quantity">Stack size</option>
									<option value="observed-at">Observed time</option>
									<option value="discount">Below prior median</option>
									<option value="margin">Estimated margin</option>
								</select>
							</label>
							<label class="inline-field">
								<span>Direction</span>
								<select :value="direction" @change="$emit('direction', $event.target.value)">
									<option value="asc">Ascending</option>
									<option value="desc">Descending</option>
								</select>
							</label>
							<label class="inline-field">
								<span>Rows per page</span>
								<select :value="view.pageSize" @change="setting('pageSize', Number($event.target.value))">
									<option :value="25">25</option>
									<option :value="50">50</option>
									<option :value="100">100</option>
								</select>
							</label>
							<div class="filter-toggles">
								<label class="switch-label">
									<input type="checkbox" class="switch-input" :checked="view.grouped" @change="setting('grouped', $event.target.checked)">
									<span class="switch-track" aria-hidden="true"></span>
									<span>Group identical observations within each scan</span>
								</label>
								<label class="switch-label">
									<input type="checkbox" class="switch-input" :checked="view.onlyDeals" @change="setting('onlyDeals', $event.target.checked)">
									<span class="switch-track" aria-hidden="true"></span>
									<span>Below prior median only</span>
								</label>
							</div>
						</div>

						<p v-if="historyLoading" class="empty-state">Loading stored observations...</p>
						<p v-else-if="!rows.length" class="empty-state">No matching observations. Change the filters or capture more pages.</p>
						<p v-if="historyTruncated" class="library-note">Table contains the latest 1,000 matching observations. Library comparisons include all records in the selected window.</p>

						<div v-if="rows.length" class="table-scroll market-results">
							<table class="market-table">
								<caption class="sr-only">Market price observations</caption>
								<thead>
									<tr>
										<th class="col-item">Item / variant</th>
										<th class="numeric" :aria-sort="ariaSort('quantity')"><button type="button" @click="sort('quantity')">Qty<span v-if="sortBy === 'quantity'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
										<th class="numeric" :aria-sort="ariaSort('unit-price')"><button type="button" @click="sort('unit-price')">Price / item<span v-if="sortBy === 'unit-price'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
										<th class="numeric" :aria-sort="ariaSort('total-price')"><button type="button" @click="sort('total-price')">Price / stack<span v-if="sortBy === 'total-price'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
										<th class="numeric">Price / {{ view.compareSize }} units</th>
										<th class="numeric" :aria-sort="ariaSort('discount')"><button type="button" @click="sort('discount')">Below prior<span v-if="sortBy === 'discount'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
										<th class="numeric" :aria-sort="ariaSort('margin')"><button type="button" @click="sort('margin')">Est. margin<span v-if="sortBy === 'margin'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
										<th class="numeric">Seen</th>
										<th :aria-sort="ariaSort('observed-at')"><button type="button" @click="sort('observed-at')">Observed<span v-if="sortBy === 'observed-at'" class="sort-arrow" aria-hidden="true">{{ direction === 'asc' ? '↑' : '↓' }}</span></button></th>
									</tr>
								</thead>
								<tbody>
									<template v-for="item in paged" :key="item.id">
										<tr class="listing" :class="{ chosen: local.selected === item.id }">
											<td class="col-item">
												<button class="item-link" type="button" :aria-expanded="local.selected === item.id" @click="local.selected = local.selected === item.id ? null : item.id">
													<img v-if="item.iconUrl" :src="item.iconUrl" alt="">
													<span v-else class="item-placeholder" aria-hidden="true"></span>
													<span class="item-text">
														<span class="item-name">{{ item.name }}</span>
														<small v-if="item.details.length" :title="item.details.join(' / ')">{{ item.details.join(' / ') }}</small>
														<small v-else>{{ shortId(item.itemId) }}</small>
													</span>
												</button>
											</td>
											<td class="numeric qty-cell">x{{ item.quantity }}</td>
											<td class="numeric unit-price"><span v-if="item.approximate">~</span>{{ money(item.unitPrice) }}</td>
											<td class="numeric"><span v-if="item.approximate">~</span>{{ money(item.price) }}</td>
											<td class="numeric muted"><span v-if="item.approximate">~</span>{{ money(item.unitPrice * view.compareSize) }}</td>
											<td class="numeric" :class="{ positive: item.deal?.discount > 0, negative: item.deal?.discount < 0 }">
												<span v-if="item.deal">{{ percent(item.deal.discount) }}</span>
												<span v-else class="muted">--</span>
											</td>
											<td class="numeric" :class="{ positive: item.deal?.margin > 0, error: item.deal?.margin < 0 }">
												<span v-if="item.deal">{{ money(item.deal.margin) }}</span>
												<span v-else class="muted">--</span>
											</td>
											<td class="numeric muted">{{ item.occurrences }}</td>
											<td class="date" :title="time(item.observedAt)">{{ shortTime(item.observedAt) }}</td>
										</tr>
										<tr v-if="local.selected === item.id" class="row-detail">
											<td colspan="9">
												<div class="expanded">
													<TooltipLines :item="item" />
													<div class="detail-meta">
														<p><strong>{{ item.itemId }}</strong> · page {{ item.page }}</p>
														<p>Observed {{ time(item.observedAt) }}</p>
														<p v-if="item.deal">Reference baseline: <strong class="val-blue">{{ money(item.deal.baseline) }}</strong> / item across {{ item.deal.scans }} earlier scans.</p>
														<p v-else>No earlier comparable scan in the library window.</p>
														<p>{{ item.occurrences }} {{ item.occurrences === 1 ? 'observation' : 'observations' }} in this row.</p>
													</div>
												</div>
											</td>
										</tr>
									</template>
								</tbody>
							</table>
						</div>

						<div v-if="rows.length" class="pagination">
							<span class="page-meta">Page {{ page + 1 }} / {{ pageCount }}</span>
							<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="page === 0" @click="local.page = page - 1">Previous results</button>
							<button class="mkt-btn mkt-btn-sm mkt-btn-ghost" type="button" :disabled="page + 1 >= pageCount" @click="local.page = page + 1">Next results</button>
						</div>
					</div>
				</details>

				<details class="market-help">
					<summary>About recorded offers</summary>
					<p class="muted note">Price / stack uses the listed quantity. Price comparisons use earlier scan medians for this item variant. Estimates use asking prices and do not confirm demand, availability or completed sales. A leading ~ means the server abbreviated the source price.</p>
				</details>
			</div>
		</section>
	</section>
</template>

<script setup>
import { computed, reactive, watch, onMounted, useTemplateRef } from 'vue';
import { auctionSorts, marketMatches, sortMarket, validateMarketForm } from '../../../shared/market.js';
import { marketPeriods, marketPeriodBounds } from '../../../shared/market-period.js';
import { groupMarketRows, marketDeal, summarizeMarket } from '../../../shared/market-analysis.js';
import { marketDistributions, stackResaleEstimate } from '../../../shared/market-distribution.js';
import JobCountdown from './JobCountdown.vue';
import TooltipLines from './TooltipLines.vue';
import MarketDistribution from './MarketDistribution.vue';
import MarketTrend from './MarketTrend.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	form: { type: Object, required: true },
	run: { type: Object, required: true },
	enabled: Boolean,
	historyMode: Boolean,
	historyLoading: Boolean,
	historyTruncated: Boolean,
	distributions: { type: Array, required: true },
	history: { type: Array, required: true },
	sortBy: { type: String, required: true },
	direction: { type: String, required: true },
	view: { type: Object, required: true },
	catalog: { type: Object, required: true },
	catalogLoading: Boolean,
	watchlistRun: { type: Object, required: true },
});

const emit = defineEmits(['update:form', 'search', 'stop', 'history', 'latest', 'sort', 'direction', 'setting', 'catalog', 'browse', 'refresh-watchlist']);
const local = reactive({
	view: (props.historyMode || props.run.running || props.run.results.length > 0) ? 'detail' : 'library',
	libraryPage: 0,
	page: 0,
	selected: null,
	onlyWatched: false,
	selectedProfileVariant: '',
});
const distChart = useTemplateRef('distChart');

const quickPeriods = [
	{ id: '1h', short: '1h' },
	{ id: '6h', short: '6h' },
	{ id: '24h', short: '24h' },
	{ id: '7d', short: '7d' },
	{ id: '30d', short: '30d' },
	{ id: 'all', short: 'All' },
];

onMounted(() => emit('catalog'));

const hasResults = computed(() => Boolean(props.historyMode || props.run.running || props.run.results.length > 0 || props.distributions.length > 0));
const detailOpen = computed(() => local.view === 'detail');

watch(() => props.run.running, (running, wasRunning) => {
	if (running && !wasRunning && !props.watchlistRun.running) local.view = 'detail';
});
watch(() => props.historyMode, active => {
	if (active) local.view = 'detail';
});

function scrollTop() { document.querySelector('.app-body')?.scrollTo({ top: 0, behavior: 'instant' }); }
function update(key, value) { local.page = 0; emit('update:form', { ...props.form, [key]: value }); }
function setting(key, value) { local.page = 0; local.libraryPage = 0; emit('setting', key, value); }
function submitSearch() { local.page = 0; local.view = 'detail'; emit('search'); }
function compareQuantities() { update('stackSize', null); history(); }
function history() { local.page = 0; local.view = 'detail'; emit('history'); }
function latest() { local.page = 0; emit('latest'); }
function browse(item) { local.page = 0; local.selected = null; local.selectedProfileVariant = item.variant; local.view = 'detail'; emit('browse', item); scrollTop(); }
function backToLibrary() { local.view = 'library'; emit('catalog'); scrollTop(); }
function watchlisted(item) { return props.view.watchlist.some(entry => entry.variant === item.variant); }
function toggleWatch(item, checked) {
	const list = props.view.watchlist.filter(entry => entry.variant !== item.variant);
	if (checked) list.push({ variant: item.variant, itemId: item.itemId, name: item.name });
	setting('watchlist', list);
}
function sort(key) {
	if (props.sortBy === key) emit('direction', props.direction === 'asc' ? 'desc' : 'asc');
	else {
		emit('sort', key);
		emit('direction', ['discount', 'margin', 'observed-at'].includes(key) ? 'desc' : 'asc');
	}
	local.page = 0;
}
function ariaSort(key) { if (props.sortBy !== key) return 'none'; return props.direction === 'asc' ? 'ascending' : 'descending'; }

const valid = computed(() => { try { validateMarketForm(props.form); return true; } catch { return false; } });
const bounds = computed(() => { try { return marketPeriodBounds(props.view.period, Math.max(Date.now(), props.run.results.at(-1)?.observedAt || 0), props.view.from, props.view.to); } catch { return null; } });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const filtered = computed(() => (props.historyMode ? props.history : props.run.results).filter(item => bounds.value && item.observedAt >= bounds.value.from && item.observedAt <= bounds.value.to && marketMatches(item, props.form) && (!props.view.variant || item.variant === props.view.variant)));
const distributionProfiles = computed(() => props.historyMode ? props.distributions.filter(profile => !props.view.variant || profile.variant === props.view.variant) : marketDistributions(filtered.value));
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
const activeItemIcon = computed(() => activeCatalogItem.value?.iconUrl || filtered.value.find(r => r.variant === activeVariant.value && r.iconUrl)?.iconUrl || '');

const fallbackSummaries = computed(() => (filtered.value.length ? summarizeMarket(filtered.value) : []));
const trendScans = computed(() => {
	const fromLib = activeCatalogItem.value?.scans;
	if (fromLib && fromLib.length > 1) return fromLib;
	const summary = activeVariant.value
		? fallbackSummaries.value.find(s => s.variant === activeVariant.value)
		: fallbackSummaries.value[0];
	if (summary?.scans?.length) return summary.scans;
	return fromLib || [];
});

const kpiStats = computed(() => {
	const profile = activeProfile.value;
	if (!profile) return null;
	const latestDist = profile.latest;
	const allDist = profile.all;
	const catalogSummary = activeCatalogItem.value || fallbackSummaries.value.find(s => s.variant === profile.variant);
	const median = catalogSummary?.current?.median ?? latestDist.median;
	const baseline = catalogSummary?.baseline ?? null;
	const delta = baseline && baseline > 0 ? ((median - baseline) / baseline) * 100 : null;
	const discountFromMedian = median > 0 ? ((median - latestDist.min) / median) * 100 : 0;
	let cheapestQty = null;
	for (const size of latestDist.sizes) {
		if (size.min <= latestDist.min + 1e-6) { cheapestQty = size.quantity; break; }
	}
	const scopeSizes = profile[props.view.distributionScope]?.sizes || latestDist.sizes;
	let bestFlip = null;
	if (scopeSizes.length > 1) {
		for (const buy of scopeSizes) {
			for (const sell of scopeSizes) {
				if (buy.quantity <= sell.quantity) continue;
				try {
					const est = stackResaleEstimate(scopeSizes, buy.quantity, sell.quantity, props.view.fee);
					if (est && (!bestFlip || est.margin > bestFlip.margin)) bestFlip = { ...est, buyQty: buy.quantity, sellQty: sell.quantity };
				} catch { /* ignore */ }
			}
		}
	}
	return {
		median,
		weightedMedian: latestDist.median,
		baseline,
		delta,
		min: latestDist.min,
		discountFromMedian,
		cheapestQty,
		lower: latestDist.lower,
		upper: latestDist.upper,
		observations: latestDist.observations,
		units: latestDist.units,
		periodMin: allDist.min,
		periodMax: allDist.max,
		scans: profile.scans,
		bestFlip,
	};
});

function jumpToBestFlip() {
	distChart.value?.applyBestFlip();
}

const rows = computed(() => {
	const base = props.view.grouped ? groupMarketRows(filtered.value) : filtered.value.map(row => ({ ...row, occurrences: 1 }));
	const enriched = base.map(row => ({ ...row, deal: marketDeal(row, library.value.get(row.variant), props.view.fee) })).filter(row => !props.view.onlyDeals || row.deal?.discount > 0);
	if (['discount', 'margin'].includes(props.sortBy)) {
		return enriched.sort((a, b) => {
			const av = a.deal?.[props.sortBy];
			const bv = b.deal?.[props.sortBy];
			if (av === undefined) return bv === undefined ? 0 : 1;
			if (bv === undefined) return -1;
			return (av - bv) * (props.direction === 'asc' ? 1 : -1);
		});
	}
	return sortMarket(enriched, props.sortBy, props.direction);
});

const dealsCount = computed(() => rows.value.filter(row => row.deal?.discount > 0).length);
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / props.view.pageSize)));
const page = computed(() => Math.min(local.page, pageCount.value - 1));
const paged = computed(() => rows.value.slice(page.value * props.view.pageSize, (page.value + 1) * props.view.pageSize));

function category(item) {
	const id = item.itemId.split(':').at(-1);
	if (/(helmet|chestplate|leggings|boots|elytra|shield)$/.test(id)) return 'armor';
	if (/(pickaxe|axe|shovel|hoe|sword|trident|bow|crossbow|fishing_rod|shears|flint_and_steel|brush)$/.test(id)) return 'tools';
	if (/(block|ore|stone|dirt|sand|log|planks|brick|glass|concrete|wool|terracotta|slab|stairs|fence|wall)$/.test(id) || id.endsWith('_block') || id.endsWith('_ore')) return 'blocks';
	return 'other';
}
function isFilledShulker(item) { return item.itemId.endsWith('shulker_box') && item.details.some(line => /^Contains\s+[1-9]\d*\s+stack/i.test(line)); }
function isEnchanted(item) { return item.details.some(line => /^(?:Protection|Fire Protection|Blast Protection|Projectile Protection|Feather Falling|Respiration|Aqua Affinity|Thorns|Depth Strider|Frost Walker|Soul Speed|Swift Sneak|Sharpness|Smite|Bane of Arthropods|Knockback|Fire Aspect|Looting|Sweeping Edge|Efficiency|Silk Touch|Fortune|Power|Punch|Flame|Infinity|Luck of the Sea|Lure|Loyalty|Impaling|Riptide|Channeling|Multishot|Quick Charge|Piercing|Unbreaking|Mending|Curse of Binding|Curse of Vanishing|Density|Breach|Wind Burst)(?:\s|$)/i.test(line) || /^[A-Za-z][A-Za-z '’+-]*\s+(?:[1-9]|[IVXLCDM]+)$/i.test(line)); }
function bulkCurrent(item) { return props.view.libraryPriceBasis === 'stack' ? item.current.bulkStackMedian : item.current.bulkMedian; }
function bulkBaseline(item) { return props.view.libraryPriceBasis === 'stack' ? item.bulkStackBaseline : item.bulkBaseline; }
function bulkIncrease(item) { return props.view.libraryPriceBasis === 'stack' ? item.bulkStackIncrease : item.bulkIncrease; }

const watchedInCatalogCount = computed(() => props.catalog.items.filter(item => watchlisted(item)).length);

const libraryRows = computed(() =>
	props.catalog.items
		.filter(item =>
			(!local.onlyWatched || watchlisted(item))
			&& (!props.view.hideFilledShulkers || !isFilledShulker(item))
			&& (!props.view.hideEnchanted || !isEnchanted(item))
			&& (props.view.libraryCategory === 'all' || category(item) === props.view.libraryCategory)
		)
		.sort((a, b) =>
			props.view.librarySort === 'name' ? a.name.localeCompare(b.name)
				: props.view.librarySort === 'discount' ? (b.discount ?? -Infinity) - (a.discount ?? -Infinity)
					: props.view.librarySort === 'increase' ? (bulkIncrease(b) ?? -Infinity) - (bulkIncrease(a) ?? -Infinity)
						: b.latestAt - a.latestAt
		)
);

const libraryPageCount = computed(() => Math.max(1, Math.ceil(libraryRows.value.length / props.view.libraryPageSize)));
const libraryPage = computed(() => Math.min(local.libraryPage, libraryPageCount.value - 1));
const libraryPaged = computed(() => libraryRows.value.slice(libraryPage.value * props.view.libraryPageSize, (libraryPage.value + 1) * props.view.libraryPageSize));
const watchlistItemCount = computed(() => new Set(props.view.watchlist.map(entry => entry.itemId)).size);
const actualSort = computed(() => auctionSorts.find(sortItem => sortItem.id === props.run.actualSort)?.label);

function sparkPath(item) {
	const scans = item.scans;
	if (!scans || scans.length < 2) return '';
	const recent = scans.slice(-12);
	const values = recent.map(s => (props.view.libraryPriceBasis === 'stack' ? s.bulkStackMedian : s.bulkMedian) ?? s.median);
	const lo = Math.min(...values);
	const hi = Math.max(...values);
	return values.map((v, i) => {
		const x = 2 + (i / (values.length - 1)) * 52;
		const y = hi === lo ? 9 : 15 - ((v - lo) / (hi - lo)) * 12;
		return `${x.toFixed(1)},${y.toFixed(1)}`;
	}).join(' ');
}
function sparkTone(item) {
	const inc = bulkIncrease(item);
	if (inc === null) return 'spark-neutral';
	if (inc > 1) return 'spark-up';
	if (inc < -1) return 'spark-down';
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

/* Header & Global Period Bar */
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
.market-status {
	display: inline-flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	padding: 3px 8px;
	border-radius: 2px;
	background: #161616;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	font-size: 11px;
	color: var(--muted);
}
.market-status strong { font-weight: normal; color: var(--text); }
.status-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--muted);
	flex: none;
}
.phase-opening .status-dot,
.phase-sorting .status-dot,
.phase-scanning .status-dot {
	background: var(--accent);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent);
}
.phase-complete .status-dot { background: var(--online); }
.phase-stopped .status-dot { background: var(--price-tax); }
.phase-error .status-dot { background: var(--error); }
.status-detail { font-variant-numeric: tabular-nums; }
.status-tag {
	padding: 0 5px;
	border-radius: 2px;
	background: #232323;
	color: var(--accent);
}
.last-scan-meta {
	font-size: 11px;
	color: var(--muted);
}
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

.info-pop {
	display: block;
	height: auto;
	inset: auto;
	margin: auto;
	padding: 0;
	max-width: min(340px, calc(100vw - 32px));
	background: #151515;
	color: var(--text);
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	box-shadow: 0 12px 32px rgb(0 0 0 / 70%);
}
.info-pop:not(:popover-open) { display: none; }
.popover-body {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 12px 14px;
	font-size: 12px;
	line-height: 1.5;
}
.popover-body strong { color: var(--accent); font-weight: normal; }
.popover-body p { margin: 0; color: var(--muted); }
.capture-stat { color: var(--online) !important; }
.capture-zone { font-size: 11px; }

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
	padding: 2px 8px;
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
.opt-field select,
.inline-field select {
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
	min-height: 34px;
	padding: 5px 12px;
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
.mkt-btn-accent {
	background: color-mix(in srgb, var(--price-listed) 14%, #151515);
	border-color: color-mix(in srgb, var(--price-listed) 45%, transparent);
	color: var(--price-listed);
}
.mkt-btn-accent:hover:not(:disabled) {
	background: color-mix(in srgb, var(--price-listed) 22%, #171717);
	border-color: var(--price-listed);
	color: var(--white);
}
.mkt-btn-danger {
	background: color-mix(in srgb, var(--danger) 24%, #181212);
	border-color: color-mix(in srgb, var(--error) 45%, transparent);
	color: var(--error);
}
.mkt-btn-danger:hover:not(:disabled) {
	background: color-mix(in srgb, var(--danger) 40%, #1a1212);
	border-color: var(--error);
	color: var(--white);
}
.mkt-btn.is-watched {
	color: var(--accent);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}

/* Search & Scan Card */
.scan-card {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
}
.search-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.search-field {
	position: relative;
	flex: 1 1 260px;
	display: flex;
	align-items: center;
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
	width: 100%;
	min-height: 34px;
	padding: 5px 10px 5px 32px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 2px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 13px;
}
.search-field input:focus { border-color: color-mix(in srgb, var(--accent) 65%, transparent); }
.search-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}

.scan-options-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 14px;
	padding-top: 8px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.opt-field {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	color: var(--muted);
	white-space: nowrap;
}
.opt-field input {
	min-height: 28px;
	padding: 3px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0d0d0d;
	color: var(--text);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
}
.opt-num input { width: 68px; }
.opt-sort select { min-width: 128px; }

.requirements {
	margin-left: auto;
	font-size: 11px;
	color: var(--muted);
}
.requirements[open] {
	flex: 1 0 100%;
	margin-left: 0;
	padding-top: 4px;
}
.requirements summary {
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	color: var(--muted);
	user-select: none;
}
.requirements summary:hover { color: var(--text); }
.req-badge {
	padding: 1px 6px;
	border-radius: 2px;
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	color: var(--accent);
	font-size: 10px;
}
.req-body {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin-top: 8px;
	padding: 10px;
	background: #0f0f0f;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	border-radius: 2px;
}
.req-body label { display: flex; flex-direction: column; gap: 4px; color: var(--text); font-size: 12px; }
.req-body textarea {
	min-height: 68px;
	padding: 6px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0a0a0a;
	font-size: 12px;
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
	font-size: 14px;
	font-weight: normal;
	color: var(--white);
}
.card-header-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.count-pill {
	padding: 1px 6px;
	border-radius: 2px;
	background: #111;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	font-size: 11px;
	color: var(--muted);
	font-variant-numeric: tabular-nums;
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
	padding: 2px 7px;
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

/* Screener Bar */
.library { display: flex; flex-direction: column; }
.screener-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 10px;
	padding: 8px 12px;
	background: #121212;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.screener-search {
	position: relative;
	flex: 1 1 180px;
	min-width: 150px;
	display: flex;
	align-items: center;
}
.search-icon-sm {
	position: absolute;
	left: 8px;
	width: 13px;
	height: 13px;
	color: var(--muted);
	pointer-events: none;
}
.screener-search input {
	width: 100%;
	min-height: 28px;
	padding: 3px 8px 3px 26px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #0c0c0c;
	color: var(--text);
	font-size: 12px;
}
.inline-field {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	color: var(--muted);
	white-space: nowrap;
}
.screener-toggles {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	margin-left: auto;
}

/* Toggle Switch */
.switch-label {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 7px;
	font-size: 11px;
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
	border-radius: 999px;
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
	border-radius: 50%;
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

/* Tables */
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
	height: 36px;
	vertical-align: middle;
}
.market-table th {
	background: #171717;
	color: var(--muted);
	font-size: 11px;
	font-weight: normal;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.market-table th button {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	color: inherit;
	background: none;
	border: 0;
	padding: 0;
	text-align: inherit;
	font-size: inherit;
}
.market-table th button:hover { color: var(--white); }
.market-table th[aria-sort='ascending'],
.market-table th[aria-sort='descending'] { color: var(--accent); }
.sort-arrow { color: var(--accent); font-size: 11px; }
.market-table .numeric { text-align: right; font-variant-numeric: tabular-nums; }
.market-table tbody tr { background: #141414; }
.market-table tbody tr:nth-child(even) { background: #171717; }
.market-table tbody tr:hover { background: #1f1f1f; }
.market-table tbody tr.chosen { background: color-mix(in srgb, var(--accent) 10%, #151515); }

.market-table .col-item {
	position: sticky;
	left: 0;
	z-index: 2;
	width: 220px;
	min-width: 190px;
	max-width: 240px;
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
	line-height: 1.2;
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

.price-primary, .unit-price { color: var(--price-listed); }
.qty-cell { color: var(--accent); }
.date { color: var(--muted); font-size: 11px; }
.positive { color: var(--online); }
.negative { color: var(--error); }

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

.watch-col, .watch-cell { text-align: center !important; width: 54px; }
.watch-toggle {
	position: relative;
	display: inline-grid;
	place-items: center;
	width: 26px;
	height: 26px;
	border-radius: 2px;
	color: var(--muted);
	cursor: pointer;
}
.watch-toggle:hover { background: #262626; color: var(--white); }
.watch-toggle.watched { color: var(--accent); }
.watch-toggle input {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	opacity: 0;
	margin: 0;
	cursor: pointer;
}
.watch-toggle :deep(svg) { width: 15px; height: 15px; pointer-events: none; }

/* Results / Insights Workspace */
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
.stack-filter-banner {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	padding: 6px 12px;
	background: color-mix(in srgb, var(--price-listed) 10%, #141414);
	border-bottom: 1px solid color-mix(in srgb, var(--price-listed) 30%, transparent);
	font-size: 12px;
	color: var(--text);
}
.inline-link {
	background: none;
	border: 0;
	padding: 0;
	color: var(--accent);
	text-decoration: underline;
	font-size: inherit;
}

.results-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 10px 12px 12px;
}

/* KPI Insight Strip */
.kpi-strip {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 8px;
}
.kpi-card {
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 9px 11px;
	background: #181818;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	text-align: left;
	font-variant-numeric: tabular-nums;
}
.kpi-card-action {
	cursor: pointer;
	border-color: color-mix(in srgb, var(--online) 40%, transparent);
	background: color-mix(in srgb, var(--online) 6%, #161616);
	transition: border-color .12s ease, background-color .12s ease;
}
.kpi-card-action:hover {
	border-color: var(--online);
	background: color-mix(in srgb, var(--online) 12%, #181818);
}
.kpi-label { font-size: 11px; color: var(--muted); }
.kpi-value-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.kpi-val { font-size: 16px; font-weight: normal; color: var(--white); }
.val-blue { color: var(--price-listed); }
.val-green { color: var(--online); }
.kpi-sub { font-size: 11px; color: var(--muted); }

/* Recorded Observations Disclosure */
.offer-details {
	background: #121212;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.offer-summary {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	padding: 8px 12px;
	background: #191919;
	cursor: pointer;
	font-size: 13px;
	color: var(--white);
	list-style: none;
}
.offer-summary::-webkit-details-marker { display: none; }
.offer-summary::before {
	content: '▸';
	color: var(--muted);
	display: inline-block;
	transition: transform .12s ease;
}
.offer-details[open] > .offer-summary::before { transform: rotate(90deg); color: var(--accent); }
.offer-body {
	display: flex;
	flex-direction: column;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.result-controls {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 8px 12px;
	background: #141414;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.filter-toggles {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 14px;
	margin-left: auto;
}

.row-detail td {
	position: static;
	height: auto;
	background: #101010 !important;
	padding: 10px 12px;
}
.expanded {
	display: flex;
	flex-wrap: wrap;
	gap: 12px 20px;
	white-space: normal;
}
.detail-meta {
	display: flex;
	flex-direction: column;
	gap: 4px;
	font-size: 12px;
	color: var(--muted);
}
.detail-meta p { margin: 0; }
.detail-meta strong { font-weight: normal; color: var(--white); }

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
	padding: 14px 12px;
	font-size: 12px;
	color: var(--muted);
}
.library-note {
	margin: 0;
	padding: 6px 12px;
	font-size: 11px;
	color: var(--muted);
	background: #121212;
	border-top: 1px solid color-mix(in srgb, var(--line) 50%, transparent);
}

.market-help {
	padding-top: 4px;
	font-size: 11px;
}
.market-help summary { cursor: help; color: var(--muted); }
.market-help p { max-width: 720px; margin: 6px 0 0; line-height: 1.5; }
.note { font-size: 11px; color: var(--muted); }

@container (max-width: 820px) {
	.kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.screener-toggles { margin-left: 0; }
	.filter-toggles { margin-left: 0; }
}
@container (max-width: 600px) {
	.market-table .col-item { width: 150px; min-width: 136px; max-width: 160px; }
	.requirements { margin-left: 0; }
	.period-pills { overflow-x: auto; max-width: 100%; }
}
@container (max-width: 400px) {
	.kpi-strip { grid-template-columns: 1fr; }
	.search-actions { width: 100%; }
	.search-actions .mkt-btn { flex: 1 1 auto; }
}
</style>
