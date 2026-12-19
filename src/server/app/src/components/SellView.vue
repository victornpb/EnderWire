<template>
	<section class="sell-view" aria-label="Auto sell">
		<h1 class="sr-only">Auto Sell</h1>
		<div id="sell-help" class="sell-popover sell-help" popover role="note" aria-label="How auto sell works"><div class="sell-popover-body"><p>Each directive matches the item type, name and tooltip. Matching partial stacks are combined before listing. When a directive fills its allocation, it waits for a matching listing to sell. Auto sell runs on the Node server and continues when you refresh or close this page.</p></div></div>
		<div class="sell-layout">
			<section class="auction-panel sell-controls" aria-label="Tracked auction slots">
				<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
				<div id="sell-auction-body" class="auction-body">
					<details class="auction-activity" :open="panel.activityOpen" @toggle="setPanel('activityOpen', $event.target.open)">
						<summary class="auction-column-header">
							<h3>Auto Sell Activity <span v-if="run.running" class="run-badge online">Live</span><span v-else class="run-badge muted">Idle</span></h3>
							<button v-if="run.running" class="sell-btn sell-btn-danger header-stop" type="button" aria-pressed="true" @click.stop="$emit('stop')">Stop</button>
							<button v-else-if="resumeDraft" class="sell-btn sell-btn-positive header-run-action" type="button" :disabled="!available || !timingValid || editor.open" title="Continue with the previous totals" @click.stop="$emit('resume')">Resume</button>
							<button v-else class="sell-btn sell-btn-positive header-run-action" type="button" aria-pressed="false" :disabled="!canStart || editor.open" @click.stop="$emit('start')">Start</button>
							<UiIcon name="expand" />
						</summary>
						<div class="auction-content">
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
									<strong v-if="run.running && run.countdown?.kind === 'purchase'">Waiting for relist cooldown.</strong>
									<strong v-else-if="run.refreshingAuction && !run.running">Checking Your Items</strong>
									<strong v-else-if="run.refreshingContainers && !run.running">Checking nearby containers</strong>
									<strong v-else-if="run.auctionError" class="error">{{ run.auctionError }}</strong>
									<strong v-else-if="run.containerError" class="error">{{ run.containerError }}</strong>
									<strong v-else-if="run.phase.startsWith('orders-')">Collecting delivered orders</strong>
									<strong v-else-if="run.phase === 'checking-containers'">Checking nearby containers</strong>
									<strong v-else-if="run.phase === 'container-walking'">Walking to container</strong>
									<strong v-else-if="run.phase === 'container-opening'">Opening container</strong>
									<strong v-else-if="run.phase.startsWith('container-')">Refilling from container</strong>
									<strong v-else-if="run.phase === 'checking-auction'">Checking Your Items</strong>
									<strong v-else-if="run.phase === 'idle'">Ready to start auto sell.</strong>
									<strong v-else-if="run.refreshingAuction">Auction refresh queued</strong>
									<strong v-else-if="run.refreshingContainers">Container recheck queued</strong>
									<strong v-else-if="run.phase === 'opening'">Opening inventory</strong>
									<strong v-else-if="run.phase === 'closing'">Closing inventory</strong>
									<strong v-else-if="run.phase === 'combining'">Combining partial stacks</strong>
									<strong v-else-if="run.phase === 'packing' || run.phase === 'selecting'">Preparing hotbar slot {{ run.slot + 1 }}</strong>
									<strong v-else-if="run.phase === 'listing' || run.phase === 'awaiting'">Listing stack from slot {{ run.slot + 1 }}</strong>
									<strong v-else-if="run.phase === 'full'" class="sale-wait"><UiIcon name="hourglass" /><span>Auction house full. Waiting for a sale.</span></strong>
									<strong v-else-if="run.phase === 'waiting-slots'" class="sale-wait"><UiIcon name="hourglass" /><span v-if="waitingThreshold === 1">Waiting for a sale to free an allocated slot.</span><span v-else>Waiting for {{ waitingThreshold }} allocated slots to free up.</span></strong>
									<strong v-else-if="run.phase === 'complete' && run.completionReason === 'time'">Run ended at the time limit.</strong>
									<strong v-else-if="run.phase === 'complete' && run.completionReason === 'listings'">Run ended at the listing limit.</strong>
									<strong v-else-if="run.phase === 'complete'">Completed enabled directives.</strong>
									<strong v-else-if="resumable && !resumeDraft && carried?.count">Place the held stack before starting a new run.</strong>
									<strong v-else-if="run.phase === 'stopped' && resumeDraft">Auto sell stopped. Edit the sale to start a new run.</strong>
									<strong v-else-if="run.phase === 'stopped'">Auto sell stopped. A new run will use your edits.</strong>
									<strong v-else-if="run.phase === 'error'" class="error">{{ run.error }}</strong>
									<strong v-else-if="run.running">Preparing to sell</strong>
								</div>
								<div v-if="showCountdown" class="sell-countdown-group">
									<JobCountdown :run="run" label="Auto sell countdown" compact />
									<button v-if="canSkipCooldown" class="sell-btn sell-skip-btn" type="button" title="Skip relist cooldown" aria-label="Skip relist cooldown" @click="$emit('skip-cooldown')"><UiIcon name="skip" /></button>
								</div>
							</footer>
						</div>
					</details>
					<details class="auction-slots" :open="panel.auctionSlotsOpen" @toggle="setPanel('auctionSlotsOpen', $event.target.open)">
						<summary class="auction-column-header">
							<h3><UiIcon name="inventory" />Auction slots</h3>
							<span>{{ allocated }} / {{ config.settings.total }}</span>
							<UiIcon name="expand" />
						</summary>
						<div class="auction-content">
							<ul v-if="auction" class="auction-grid" aria-label="Slot breakdown" tabindex="0">
								<li v-for="(item, index) in auctionItems" :key="index" class="auction-tile occupied" :class="{ sold: item.sold }" :aria-label="auctionItemTitle(item)" tabindex="0" @mouseenter="showAuctionTooltip($event, item)" @mouseleave="hideAuctionTooltip" @focus="showAuctionTooltip($event, item)" @blur="hideAuctionTooltip">
									<img v-if="item.icon" :src="item.icon" alt="">
									<UiIcon v-else name="inventory" aria-hidden="true" />
									<span v-if="item.sold" class="auction-sold-badge" aria-hidden="true"></span>
									<span v-if="item.count > 1" class="auction-stack-count" aria-hidden="true">{{ item.count }}</span>
									<span class="sr-only">{{ item.count }} {{ item.name }}<span v-if="item.sold">, sold and awaiting auction check</span></span>
								</li>
								<li v-for="index in auction.free" :key="'free-' + index" class="auction-tile available" :class="{ spare: index > allocatedFreeSlots }" :aria-label="index <= allocatedFreeSlots ? 'Available allocated slot' : 'Free unallocated slot'" tabindex="0" @mouseenter="showAuctionTooltip($event, { tooltipKind: index <= allocatedFreeSlots ? 'allocated' : 'free' })" @mouseleave="hideAuctionTooltip" @focus="showAuctionTooltip($event, { tooltipKind: index <= allocatedFreeSlots ? 'allocated' : 'free' })" @blur="hideAuctionTooltip">
									<span v-if="index <= allocatedFreeSlots" class="sr-only">Available allocated slot</span>
									<span v-else class="sr-only">Free unallocated slot</span>
								</li>
								<li v-for="index in unavailableSlots" :key="'unavailable-' + index" class="auction-tile unavailable" aria-label="Unavailable" tabindex="0" @mouseenter="showAuctionTooltip($event, { tooltipKind: 'unavailable' })" @mouseleave="hideAuctionTooltip" @focus="showAuctionTooltip($event, { tooltipKind: 'unavailable' })" @blur="hideAuctionTooltip"><span class="sr-only">Unavailable</span></li>
							</ul>
							<p v-else class="muted auction-empty">Refresh auction slots to check Your Items.</p>
							<div v-if="auctionTooltip.item" class="auction-tooltip" role="tooltip" :style="{ left: auctionTooltip.left + 'px', top: auctionTooltip.top + 'px' }">
								<template v-if="auctionTooltip.item.tooltipKind === 'allocated'">
									<strong>Available slot</strong><span class="auction-tooltip-muted">Allocated for auto sell</span>
								</template>
								<template v-else-if="auctionTooltip.item.tooltipKind === 'free'">
									<strong>Free slot</strong><span class="auction-tooltip-muted">Not allocated for auto sell</span>
								</template>
								<template v-else-if="auctionTooltip.item.tooltipKind === 'unavailable'"><strong>Unavailable slot</strong></template>
								<template v-else>
									<strong>{{ auctionTooltip.item.count }} {{ auctionTooltip.item.name }}</strong>
									<span v-if="auctionTooltip.item.price != null"><b>Price</b><span>{{ money(auctionTooltip.item.price) }}</span></span>
									<span v-if="auctionTooltip.item.timeLeft"><b>Time left</b><span>{{ auctionTooltip.item.timeLeft }}</span></span>
									<span v-if="auctionTooltip.item.sold" class="auction-tooltip-sold">Sold, awaiting auction check</span>
								</template>
							</div>
							<footer class="auction-footer">
								<div class="auction-summary">
									<button v-if="auctionRows.length" type="button" class="text-button auction-counts" popovertarget="sell-tracked-listings" aria-label="Show tracked listings">
										<span class="auction-primary-counts"><span><strong class="auction-listed-count">{{ auction.listed }}</strong> listed</span><span v-if="auction.uncertain" class="auction-uncertain"><strong>{{ auction.uncertain }}</strong> sold</span><span><strong class="auction-available-count">{{ allocatedFreeSlots }}</strong> available</span></span>
										<span class="auction-allocation muted">{{ allocated }} / {{ config.settings.total }} slots allocated</span>
									</button>
									<div v-else-if="auction" class="auction-counts">
										<span class="auction-primary-counts"><span><strong class="auction-listed-count">{{ auction.listed }}</strong> listed</span><span v-if="auction.uncertain" class="auction-uncertain"><strong>{{ auction.uncertain }}</strong> sold</span><span><strong class="auction-available-count">{{ allocatedFreeSlots }}</strong> available</span></span>
										<span class="auction-allocation muted">{{ allocated }} / {{ config.settings.total }} slots allocated</span>
									</div>
								</div>
								<button type="button" class="text-button auction-refresh" aria-label="Refresh auction slots" :title="typeof run.refreshingAuction === 'boolean' ? 'Refresh auction slots' : 'Refresh requires the updated server'" :aria-busy="run.refreshingAuction || run.phase === 'checking-auction'" :disabled="!canRefresh" @click="$emit('refresh-auction')"><UiIcon name="refresh" /></button>
							</footer>
						</div>
					</details>
				</div>
				<ul v-if="auctionRows.length" id="sell-tracked-listings" class="sell-popover auction-listings" popover aria-label="Tracked listings">
					<li v-for="row in auctionRows" :key="row.key">
						<strong>{{ row.count }} {{ row.name }}</strong>
						<span v-if="row.slots > 1" class="muted">{{ row.slots }} listings</span>
						<span v-if="row.price != null" class="auction-price">{{ money(row.price) }}</span>
					</li>
				</ul>
			</section>
			<div class="sell-sidebar">
				<div class="sell-inventory" :class="{ collapsed: !panel.inventoryOpen }">
					<button type="button" class="text-button inventory-toggle" aria-label="Inventory preview" :aria-expanded="panel.inventoryOpen" aria-controls="sell-inventory-preview" @click="toggleInventory">
						<span v-if="!panel.inventoryOpen">Inventory</span><UiIcon name="expand" />
					</button>
					<div id="sell-inventory-preview" class="inventory-preview">
						<section v-if="container" class="sell-container" aria-label="Open container">
							<h2>{{ container.title }}</h2>
							<SlotGrid v-if="containerSlots.length" :items="containerSlots" :icons="icons" label="Container slots" layout disabled :tooltips="false" />
							<div v-if="container.buttons.length" class="sell-menu-buttons">
								<button v-for="button in container.buttons" :key="button.id" type="button" class="sell-btn sell-btn-sm" disabled>{{ button.label }}</button>
							</div>
						</section>
						<div class="player-inventory" :class="{ 'game-closed': !inventoryOpen }">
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
				</div>
				<div class="directive-list">
					<header class="auction-column-header directive-header">
						<h3>Sell directives</h3>
						<button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button>
						<span>{{ cards.length }}</span>
						<button type="button" class="sell-btn sell-btn-sm directive-header-add" aria-label="Add sell directive" :disabled="locked || editor.open" :title="locked ? 'Stop auto sell or wait for the auction refresh to finish.' : 'Add sell directive'" @click="openEditor()">+ Add</button>
						<button type="button" class="text-button directive-toggle" aria-label="Toggle sell directives" :aria-expanded="panel.directivesOpen" aria-controls="sell-directives-content" @click="setPanel('directivesOpen', !panel.directivesOpen)">
							<UiIcon name="expand" />
						</button>
					</header>
					<div v-show="panel.directivesOpen" id="sell-directives-content" class="auction-content">
						<p v-if="!cards.length" class="muted">No sell directives yet. Add an item to configure its price and auction slots.</p>
						<div class="directive-grid">
							<article v-for="{ item, stats, matching, active, icon, overCapacity } in cards" :key="item.id" class="directive-card" :class="{ inactive: !item.enabled, active, waiting: run.running && item.enabled && stats?.phase === 'waiting' }" :aria-current="active ? 'true' : undefined">
								<header class="directive-header-row">
									<div class="sell-target directive-target">
										<div class="directive-item-icon">
											<img v-if="icon" :src="icon" alt="">
											<UiIcon v-else name="inventory" aria-hidden="true" />
											<span class="directive-stack-size">
												<span aria-hidden="true">{{ item.form.stackSize }}</span>
												<span class="sr-only">Stack size {{ item.form.stackSize }}</span>
											</span>
										</div>
										<div class="target-details">
											<h3 :title="item.selection.name">{{ item.selection.name }}</h3>
											<p class="directive-matching">Matching stacks <strong>{{ matching }}</strong></p>
										</div>
									</div>
									<p class="directive-price"><strong class="auction-price">{{ salePrice(item.form) }}</strong><span>per stack</span></p>
								</header>
								<div class="directive-details">
									<dl class="directive-totals">
										<dt :class="{ 'over-capacity': overCapacity }">Auction slots</dt>
										<dd :class="{ 'over-capacity': overCapacity }">{{ item.slots === 1 ? '1 slot' : `${item.slots} slots` }}<span v-if="overCapacity"> (over capacity)</span></dd>
										<dt>Resell waits</dt><dd><template v-if="(item.relistThreshold ?? defaultRelistThreshold(item.slots)) === 1">1 sale</template><template v-else>{{ item.relistThreshold ?? defaultRelistThreshold(item.slots) }} sales</template></dd>
										<dt>Collect orders</dt>
										<dd v-if="!item.form.autoCollect">No</dd>
										<dd v-else-if="item.form.collectStackLimit === null || item.form.collectStackLimit === undefined">{{ item.slots === 1 ? '1 slot (auto)' : `${item.slots} slots (auto)` }}</dd>
										<dd v-else-if="item.form.collectStackLimit === 0">Fill inventory</dd>
										<dd v-else-if="item.form.collectStackLimit === 1">1 slot</dd>
										<dd v-else>{{ item.form.collectStackLimit }} slots</dd>
										<dt>Collect containers</dt>
										<dd v-if="!item.form.autoRefill">No</dd>
										<dd v-else-if="item.form.refillStackLimit === null || item.form.refillStackLimit === undefined">{{ item.slots === 1 ? '1 slot (auto)' : `${item.slots} slots (auto)` }}</dd>
										<dd v-else-if="item.form.refillStackLimit === 0">Fill inventory</dd>
										<dd v-else-if="item.form.refillStackLimit === 1">1 slot</dd>
										<dd v-else>{{ item.form.refillStackLimit }} slots</dd>
									</dl>
										<button type="button" class="text-button compact-button directive-stats-button" :popovertarget="'directive-stats-' + item.id" :aria-label="'Stats for ' + item.selection.name">Stats</button>
								</div>
								<template v-if="stats">
									<p v-if="stats.phase === 'complete'" class="directive-status directive-completed" role="status">
										<strong class="state-pill online">Done</strong>
										<span v-if="stats.reason === 'hotbar-full'">No usable hotbar slots</span>
										<span v-else-if="stats.reason === 'full'">Inventory full</span>
										<span v-else-if="stats.reason === 'empty'">No more delivered orders to collect</span>
										<span v-else-if="stats.reason === 'container-empty'">No more matching items in checked containers</span>
										<span v-else-if="stats.reason === 'limit'">Collected items did not make a full stack</span>
										<span v-else>No more matching stacks to list</span>
									</p>
									<p v-else-if="active" class="directive-status muted">Active</p>
									<p v-else-if="item.enabled && run.running && stats.phase === 'waiting'" class="directive-status sale-pending">
										<template v-if="(item.relistThreshold ?? defaultRelistThreshold(item.slots)) === 1">Waiting for an auction slot</template>
										<template v-else>Waiting for {{ item.relistThreshold ?? defaultRelistThreshold(item.slots) }} free slots</template>
									</p>
								</template>
								<footer class="directive-actions">
									<template v-if="panel.deleteDirectiveId === item.id">
										<button type="button" class="sell-btn sell-btn-sm" @click="panel.deleteDirectiveId = null">Cancel</button>
										<button type="button" class="sell-btn sell-btn-sm sell-btn-danger directive-confirm-delete" :aria-label="'Confirm delete ' + item.selection.name" :disabled="!canEditDirective(item) || editor.open" @click="deleteDirective(item.id)">Delete</button>
									</template>
									<template v-else>
										<button type="button" class="sell-btn sell-btn-sm sell-btn-ghost directive-delete" :aria-label="'Delete ' + item.selection.name" :disabled="!canEditDirective(item) || editor.open" @click="panel.deleteDirectiveId = item.id">Delete</button>
										<button type="button" class="sell-btn sell-btn-sm sell-btn-ghost" :aria-label="'Edit ' + item.selection.name" :disabled="!canEditDirective(item)" @click="openEditor(item)">Edit</button>
										<label class="directive-switch" :title="overCapacity ? 'Free auction slots before enabling this directive.' : undefined"><span v-if="item.enabled">Enabled</span><span v-else>Disabled</span><input class="sell-toggle" type="checkbox" role="switch" :aria-label="'Enable ' + item.selection.name" :checked="item.enabled" :disabled="run.starting || (run.refreshingAuction && !run.running) || editor.open || overCapacity" @change="toggle(item, $event)"></label>
									</template>
								</footer>
								<div :id="'directive-stats-' + item.id" class="sell-popover directive-stats" popover>
									<div class="sell-popover-body">
										<dl>
											<dt>Stacks listed</dt><dd>{{ stats?.listed ?? 0 }}</dd>
											<dt>Slots collected</dt><dd>{{ stats?.slotsCollected ?? 0 }}</dd>
											<dt>Total sold</dt><dd>{{ money(stats?.soldAmount ?? 0) }}</dd>
										</dl>
									</div>
								</div>
							</article>
							<button type="button" class="text-button directive-add" :disabled="locked" :title="locked ? 'Stop auto sell or wait for the auction refresh to finish.' : undefined" @click="openEditor()">Add item to sell</button>
						</div>
						<footer v-if="locked && !editor.open" class="auction-footer">
							<span class="directive-disabled-note">Adding items is unavailable while auto sell is active or auction slots are refreshing.</span>
						</footer>
					</div>
				</div>
			</div>
			<div class="sell-panels">
				<SellContainersPanel
					:open="panel.containersOpen"
					:supported="containersSupported"
					:containers="nearbyContainers"
					:player="state.player"
					:icons="icons"
					:directives="config.directives"
					:radius="config.settings.containerRadius ?? 16"
					:refreshing="run.refreshingContainers || run.phase === 'checking-containers'"
					:can-refresh="canRefreshContainers"
					:active-key="run.activeContainerKey"
					:active-path="run.activeContainerPath"
					:error="run.containerError"
					@update:open="setPanel('containersOpen', $event)"
					@update:containers="$emit('update:containers', $event)"
					@refresh="$emit('refresh-containers', $event)"
				/>
				<SellAnalyticsPanel
					:open="panel.analyticsOpen"
					:load-analytics="loadAnalytics"
					:icons="icons"
					:directives="config.directives"
					:run-running="run.running"
					:run-listed="run.listed"
					:run-sold="totalSoldAmount"
					@update:open="setPanel('analyticsOpen', $event)"
				/>
				<details class="sell-settings" :open="panel.settingsOpen">
					<summary class="auction-column-header" @click.prevent="toggleSettingsPanel">
						<h3>Sell settings</h3>
						<UiIcon name="expand" />
					</summary>
					<div class="auction-content">
						<div class="settings-list">
							<div class="setting-row">
								<div>
									<label for="sell-total-slots">Total auction slots</label>
									<p id="sell-slot-allocation" class="setting-note muted">{{ allocated }} of {{ config.settings.total }} slots allocated.</p>
								</div>
								<input id="sell-total-slots" type="number" min="1" max="100" aria-describedby="sell-slot-allocation" :value="config.settings.total" :disabled="locked || editor.open" @input="updateSettings('total', $event.target.valueAsNumber)">
								<p v-if="!settingsValid || allocated > config.settings.total" class="setting-error error">Set a valid total that covers every directive's allocation.</p>
							</div>
							<label class="setting-row">
								<span>Allow directives to use spare slots</span>
								<input class="sell-toggle" type="checkbox" :checked="config.settings.borrow" :disabled="locked || editor.open" @change="updateSettings('borrow', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Check Your Items when starting</span>
								<input class="sell-toggle" type="checkbox" :checked="config.settings.inspectOnStart" :disabled="locked || editor.open" @change="updateSettings('inspectOnStart', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Check Your Items before relisting</span>
								<input class="sell-toggle" type="checkbox" :checked="config.settings.inspectOnRelist" :disabled="locked || editor.open" @change="updateSettings('inspectOnRelist', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Resync Your Items on mismatch</span>
								<input class="sell-toggle" type="checkbox" :checked="config.settings.inspectOnMismatch" :disabled="locked || editor.open" @change="updateSettings('inspectOnMismatch', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Recheck containers when starting</span>
								<input class="sell-toggle" type="checkbox" :checked="Boolean(config.settings.recheckContainersOnStart)" :disabled="locked || editor.open" @change="updateSettings('recheckContainersOnStart', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Include Ender Chests in nearby containers</span>
								<input class="sell-toggle" type="checkbox" :checked="Boolean(config.settings.includeEnderChests)" :disabled="locked || editor.open" @change="updateSettings('includeEnderChests', $event.target.checked)">
							</label>
							<div class="setting-row">
								<div>
									<label for="sell-container-radius">Container search radius (blocks)</label>
									<p class="setting-note muted">Limits how far auto sell looks for chests and shulkers.</p>
								</div>
								<input id="sell-container-radius" type="number" min="2" max="48" step="1" :value="config.settings.containerRadius ?? 16" :disabled="locked || editor.open" @input="updateSettings('containerRadius', $event.target.valueAsNumber)">
							</div>
							<div class="setting-row">
								<label for="sell-container-turn">Container camera turn speed</label>
								<select id="sell-container-turn" :value="config.settings.containerTurnSpeed ?? 'natural'" :disabled="locked || editor.open" @change="updateSettings('containerTurnSpeed', $event.target.value)">
									<option value="slow">Slow &amp; deliberate</option>
									<option value="natural">Natural</option>
									<option value="fast">Fast &amp; efficient</option>
								</select>
							</div>
							<div class="setting-row">
								<label for="sell-container-move">Container movement style</label>
								<select id="sell-container-move" :value="config.settings.containerMoveStyle ?? 'walk'" :disabled="locked || editor.open" @change="updateSettings('containerMoveStyle', $event.target.value)">
									<option value="walk">Walk</option>
									<option value="sprint">Sprint on straightaways</option>
									<option value="sneak">Sneak (careful)</option>
								</select>
							</div>
							<div class="setting-row">
								<label for="sell-container-naturalness">Human-like movement variation</label>
								<select id="sell-container-naturalness" :value="config.settings.containerNaturalness ?? 'medium'" :disabled="locked || editor.open" @change="updateSettings('containerNaturalness', $event.target.value)">
									<option value="low">Low (crisp)</option>
									<option value="medium">Medium (balanced)</option>
									<option value="high">High (relaxed)</option>
								</select>
							</div>
							<label class="setting-row">
								<span>Return to starting spot after refilling</span>
								<input class="sell-toggle" type="checkbox" :checked="Boolean(config.settings.containerReturnToOrigin)" :disabled="locked || editor.open" @change="updateSettings('containerReturnToOrigin', $event.target.checked)">
							</label>
							<label class="setting-row">
								<div>
									<span>Unpack shulker boxes inside chests</span>
									<p class="setting-note muted">Take matching shulker boxes from chests and place them on the ground to collect items.</p>
								</div>
								<input class="sell-toggle" type="checkbox" :checked="Boolean(config.settings.useShulkersInChests)" :disabled="locked || editor.open" @change="updateSettings('useShulkersInChests', $event.target.checked)">
							</label>
							<div v-if="config.settings.useShulkersInChests" class="setting-row">
								<div>
									<label for="sell-shulker-unpack-mode">Shulker unpack order</label>
									<p class="setting-note muted">Deferred takes loose items from chests first; Eager unpacks shulkers as soon as it finds them.</p>
								</div>
								<select id="sell-shulker-unpack-mode" :value="config.settings.shulkerUnpackMode ?? 'deferred'" :disabled="locked || editor.open" @change="updateSettings('shulkerUnpackMode', $event.target.value)">
									<option value="deferred">Deferred (loose items first)</option>
									<option value="eager">Eager (unpack right away)</option>
								</select>
							</div>
							<label v-if="config.settings.useShulkersInChests" class="setting-row">
								<div>
									<span>Put shulker boxes back in chest</span>
									<p class="setting-note muted">Break the placed shulker box after collecting and return it to its source chest.</p>
								</div>
								<input class="sell-toggle" type="checkbox" :checked="config.settings.returnShulkersToChest !== false" :disabled="locked || editor.open" @change="updateSettings('returnShulkersToChest', $event.target.checked)">
							</label>
							<div class="setting-row hotbar-setting">
								<label for="sell-hotbar-mode">Hotbar</label>
								<select id="sell-hotbar-mode" :value="config.settings.hotbarMode" :disabled="locked" @change="updateSettings('hotbarMode', $event.target.value)">
									<option value="empty">Empty slots only</option>
									<option value="swap">Allow swaps in all slots</option>
								</select>
							</div>
							<div class="setting-row run-limit-setting">
								<label for="sell-run-limit-mode">Run auto sell until</label>
								<select id="sell-run-limit-mode" :value="config.settings.runLimit.mode" :disabled="locked || editor.open" @change="updateRunLimitMode($event.target.value)">
									<option value="until-empty">It runs out of items</option>
									<option value="time">A time limit</option>
									<option value="listings">A number of listings</option>
								</select>
							</div>
							<div v-if="config.settings.runLimit.mode === 'time'" class="setting-row run-limit-value">
								<label for="sell-run-limit-time">Time limit (minutes)</label>
								<input id="sell-run-limit-time" type="number" min="1" max="1440" step="1" :value="config.settings.runLimit.value" :disabled="locked || editor.open" @input="updateRunLimitValue($event.target.valueAsNumber)">
							</div>
							<div v-else-if="config.settings.runLimit.mode === 'listings'" class="setting-row run-limit-value">
								<label for="sell-run-limit-listings">Listing limit</label>
								<input id="sell-run-limit-listings" type="number" min="1" max="100000" step="1" :value="config.settings.runLimit.value" :disabled="locked || editor.open" @input="updateRunLimitValue($event.target.valueAsNumber)">
							</div>
						</div>
						<footer class="auction-footer">
							<button type="button" class="text-button sell-delay-link" @click="$emit('open-settings')">Change sell delays in Settings</button>
						</footer>
					</div>
				</details>
			</div>
		</div>
		<dialog ref="editor-dialog" class="sell-setup" aria-labelledby="sell-editor-title" @close="editor.open = false">
			<header class="sell-modal-header">
				<h2 v-if="editor.id" id="sell-editor-title">Edit sell directive</h2>
				<h2 v-else id="sell-editor-title">Add sell directive</h2>
				<button type="button" class="sell-btn sell-btn-icon" aria-label="Close" @click="editorDialog.close()"><UiIcon name="close" /></button>
			</header>
			<form class="sell-form-shell" @submit.prevent="saveDirective">
				<div class="sell-modal-body">
					<section v-if="!selected" class="sell-picker" aria-label="Pick an item">
						<h3>Pick an item</h3>
						<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="editorLocked" :selected="selectedSlot" local-tooltip @select="select" />
						<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="editorLocked" :selected="selectedSlot" hotbar local-tooltip @select="select" /></div>
					</section>
					<div class="sell-form">
						<div class="sell-left-col">
							<div v-if="selected" class="market-quote-block" aria-label="Market price suggestion">
								<div class="market-quote-head">
									<span class="market-quote-title">Realistic sell</span>
									<span v-if="marketSuggestions" class="market-quote-meta">{{ marketSuggestions.observations }} seen</span>
									<button type="button" class="sell-btn sell-btn-sm market-open-btn" title="Open full market details for this item" @click="openEditorInMarket"><UiIcon name="market" /><span>Market</span></button>
									<button type="button" class="sell-btn sell-btn-sm market-refresh-btn" :class="{ spinning: marketQuote.refreshing }" :disabled="!canRefreshMarket || marketQuote.refreshing || editorLocked" title="Quickly open /ah search and check page 1" @click="refreshEditorMarket"><UiIcon name="refresh" /><span>{{ marketQuote.refreshing ? 'Checking...' : 'Refresh' }}</span></button>
								</div>
								<div v-if="marketSuggestions" class="market-quote-chips">
									<button type="button" class="market-chip" :disabled="editorLocked" title="Apply realistic competitive single-item sell price" @click="applyMarketSuggestion(1, marketSuggestions.singlePrice)">
										<span class="market-chip-qty">1x</span>
										<strong>{{ money(marketSuggestions.singlePrice) }}<template v-if="marketSuggestions.singleHigh > marketSuggestions.singlePrice * 1.03"> – {{ money(marketSuggestions.singleHigh) }}</template></strong>
									</button>
									<button v-if="marketSuggestions.stackPrice" type="button" class="market-chip" :disabled="editorLocked" title="Apply realistic competitive full-stack sell price" @click="applyMarketSuggestion(marketSuggestions.maxStack, marketSuggestions.stackPrice)">
										<span class="market-chip-qty">{{ marketSuggestions.maxStack }}x</span>
										<strong>{{ money(marketSuggestions.stackPrice) }}<template v-if="marketSuggestions.stackHigh && marketSuggestions.stackHigh > marketSuggestions.stackPrice * 1.03"> – {{ money(marketSuggestions.stackHigh) }}</template></strong>
									</button>
								</div>
								<p v-else-if="marketQuote.loading" class="market-quote-note">Checking recorded market prices...</p>
								<p v-else-if="marketQuote.error" class="error market-quote-note">{{ marketQuote.error }}</p>
								<p v-else class="market-quote-note">No market data yet. Refresh to check page 1.</p>
							</div>
							<div class="sale-fields">
								<label for="sell-stack">Stack</label>
								<input id="sell-stack" type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="editorLocked" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)">
								<label for="sell-price">Price <span>$</span></label>
								<input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="editorLocked" @input="update('price', $event.target.value)">
								<fieldset class="price-basis" :disabled="editorLocked">
									<legend class="sr-only">Price basis</legend>
									<label :class="{ active: form.basis === 'before' }"><input type="radio" name="price-basis" :checked="form.basis === 'before'" @change="update('basis', 'before')">Before tax</label>
									<label :class="{ active: form.basis === 'after' }"><input type="radio" name="price-basis" :checked="form.basis === 'after'" @change="update('basis', 'after')">After tax</label>
								</fieldset>
								<label for="sell-tax">Tax</label>
								<div class="tax-input"><input id="sell-tax" type="number" min="0" max="100" step="0.1" :value="form.tax" :disabled="editorLocked" @input="update('tax', $event.target.valueAsNumber)"><span>%</span></div>
							</div>
						</div>
						<div class="sell-summary">
							<div class="target-picker">
								<div class="sell-target" :title="selected ? 'Hover to change sell target' : undefined">
									<template v-if="selected">
										<img v-if="editorIcon" :src="editorIcon" alt="">
										<UiIcon v-else name="inventory" />
										<div class="target-details">
											<strong :title="selected.name">{{ form.stackSize }} {{ selected.name }}</strong>
											<p>{{ matchingCount }} matching stacks</p>
										</div>
										<button type="button" class="text-button clear-target" aria-label="Clear sell target" title="Clear sell target" :disabled="editorLocked" @click="select(null)"><UiIcon name="close" /></button>
									</template>
									<p v-else>Select an item from the inventory above.</p>
								</div>
								<div v-if="selected" class="target-picker-tooltip" aria-label="Change sell target">
									<h3>Change item</h3>
									<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="editorLocked" :selected="selectedSlot" local-tooltip @select="select" />
									<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="editorLocked" :selected="selectedSlot" hotbar local-tooltip @select="select" /></div>
								</div>
							</div>
							<dl v-if="pricing.value" class="price-summary"><dt>Listed price</dt><dd>{{ money(pricing.value.listed) }}</dd><dt class="tax">Tax</dt><dd class="tax">+{{ money(pricing.value.tax) }}</dd><dt class="final">Final price</dt><dd class="final">{{ money(pricing.value.final) }}</dd></dl>
							<p v-else class="error" role="alert">{{ pricing.error }}</p>
							<div class="command-preview"><template v-if="pricing.value && selected">Command per stack: <code>/ah sell {{ formatAuctionPrice(pricing.value.listed) }}</code></template></div>
						</div>
						<div class="sell-options">
							<section class="sell-section listing-options">
								<div class="section-copy">
									<h2>Listing controls</h2>
									<p class="muted">Reserve auction space and choose when a slot can be reused.</p>
								</div>
								<div class="listing-fields">
									<label for="sell-slots" title="How many auction slots this directive may use at once.">Auction slots</label>
									<input id="sell-slots" type="number" min="1" :max="maxEditorSlots" step="1" :value="editor.slots" :disabled="editorLocked" required @input="updateAllocation($event.target.valueAsNumber)">
									<label for="sell-relist" title="Wait until this many of this directive's auction slots are free before listing more.">Relist when free</label>
									<select id="sell-relist" v-model="editor.relistThreshold" :disabled="editorLocked">
										<option :value="null">Half ({{ defaultRelistThreshold(editorSlots) }})</option>
										<option v-for="slots in editorSlots" :key="slots" :value="slots">{{ slots }}</option>
									</select>
								</div>
							</section>
							<section class="sell-section restock-options">
								<div class="section-copy">
									<h2>Restock inventory</h2>
								</div>
								<div class="restock-group">
									<label class="auto-collect"><span>Collect delivered orders</span><input class="sell-toggle" type="checkbox" aria-label="Collect delivered orders when sellable inventory runs out" :checked="form.autoCollect" :disabled="editorLocked" @change="update('autoCollect', $event.target.checked)"></label>
									<label v-if="form.autoCollect" class="collect-limit"><span>Amount</span>
										<select aria-label="Auto collect" :value="form.collectStackLimit ?? ''" :disabled="editorLocked" @change="update('collectStackLimit', $event.target.value === '' ? null : Number($event.target.value))">
											<option value="">Same as auctioned ({{ editorSlots }})</option>
											<option v-for="slots in collectionSlotOptions" :key="slots" :value="slots">
												<template v-if="slots === 0">Fill inventory</template>
												<template v-else-if="slots === 1">1 Slot</template>
												<template v-else>{{ slots }} Slots</template>
											</option>
										</select>
									</label>
								</div>
								<div class="restock-group">
									<label class="auto-collect"><span>Collect items from chests nearby</span><input class="sell-toggle" type="checkbox" :checked="Boolean(form.autoRefill)" :disabled="editorLocked" @change="update('autoRefill', $event.target.checked)"></label>
									<label v-if="form.autoRefill" class="collect-limit"><span>Amount</span>
										<select aria-label="Refill limit" :value="form.refillStackLimit ?? ''" :disabled="editorLocked" @change="update('refillStackLimit', $event.target.value === '' ? null : Number($event.target.value))">
											<option value="">Same as auctioned ({{ editorSlots }})</option>
											<option v-for="slots in collectionSlotOptions" :key="slots" :value="slots">
												<template v-if="slots === 0">Fill inventory</template>
												<template v-else-if="slots === 1">1 Slot</template>
												<template v-else>{{ slots }} Slots</template>
											</option>
										</select>
									</label>
								</div>
							</section>
						</div>
						<p v-if="duplicate" class="error sell-section">A directive already sells this item.</p>
					</div>
				</div>
				<footer class="sell-modal-footer">
					<p v-if="!editor.id && !editor.enabled" class="slot-note warning-note">This directive will be saved disabled because all auction slots are currently in use.</p>
					<div class="sell-modal-actions">
						<button type="button" class="sell-btn" @click="editorDialog.close()">Cancel</button>
						<button type="submit" class="sell-btn sell-btn-accent" :disabled="!canSave">Save directive</button>
					</div>
				</footer>
			</form>
		</dialog>
	</section>
</template>
<script setup>
import { computed, reactive, useTemplateRef, watch } from 'vue';
import { validateSellTiming } from '../../../shared/sell-timing.js';
import JobCountdown from './JobCountdown.vue';
import SellActivityTimeline from './SellActivityTimeline.vue';
import SellAnalyticsPanel from './SellAnalyticsPanel.vue';
import SellContainersPanel from './SellContainersPanel.vue';
import SlotGrid from './SlotGrid.vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, collectionSlotOptions, countAuctionStacks, defaultRelistThreshold, defaultSellForm, formatAuctionPrice, matchesAuctionItem, sameAuctionItem, validateAuctionSlots } from '../../../shared/auction.js';
import { DEFAULT_CONTAINER_RADIUS, mergeNearbyContainers } from '../../../shared/containers.js';
import { supportsBridge } from '../../../shared/bridge.js';
import { createRequestId } from '../request-id.js';

const props = defineProps({ state: { type: Object, required: true }, icons: { type: Object, required: true }, config: { type: Object, required: true }, run: { type: Object, required: true }, enabled: Boolean, available: Boolean, canRefreshAuction: Boolean, canRefreshMarket: Boolean, canSkipCooldown: Boolean, loadMarketQuote: { type: Function, default: null }, refreshMarketQuote: { type: Function, default: null }, loadAnalytics: { type: Function, default: null } });
const emit = defineEmits(['start', 'stop', 'resume', 'toggle', 'settings-toggle', 'update:settings', 'update:directives', 'update:disabled-directive', 'open-settings', 'open-market', 'refresh-auction', 'refresh-containers', 'update:containers', 'skip-cooldown']);
const editorDialog = useTemplateRef('editor-dialog');
const inventoryPreferenceKey = `${__APP_SLUG_NAME__}:sell-inventory-open`;
const panelsPreferenceKey = `${__APP_SLUG_NAME__}:sell-panels`;
function loadSavedPanels() {
	try {
		const raw = localStorage.getItem(panelsPreferenceKey);
		const parsed = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch { return {}; }
}
const savedPanels = loadSavedPanels();
let savedInventoryPreference = null;
try { savedInventoryPreference = localStorage.getItem(inventoryPreferenceKey); } catch { }
const defaultInventoryOpen = window.matchMedia('(min-width: 900px)').matches;
const panel = reactive({
	inventoryOpen: savedPanels.inventoryOpen ?? (savedInventoryPreference === null ? defaultInventoryOpen : savedInventoryPreference === 'true'),
	activityOpen: savedPanels.activityOpen ?? true,
	auctionSlotsOpen: savedPanels.auctionSlotsOpen ?? true,
	directivesOpen: savedPanels.directivesOpen ?? true,
	containersOpen: savedPanels.containersOpen ?? false,
	analyticsOpen: savedPanels.analyticsOpen ?? true,
	settingsOpen: savedPanels.settingsOpen ?? Boolean(props.config.settingsOpen),
	deleteDirectiveId: null
});
const auctionTooltip = reactive({ item: null, left: 0, top: 0 });
function savePanels() {
	try {
		localStorage.setItem(panelsPreferenceKey, JSON.stringify({
			inventoryOpen: panel.inventoryOpen,
			activityOpen: panel.activityOpen,
			auctionSlotsOpen: panel.auctionSlotsOpen,
			directivesOpen: panel.directivesOpen,
			containersOpen: panel.containersOpen,
			analyticsOpen: panel.analyticsOpen,
			settingsOpen: panel.settingsOpen
		}));
	} catch { }
}
function setPanel(key, value) {
	if (panel[key] === Boolean(value)) return;
	panel[key] = Boolean(value);
	savePanels();
}

function toggleInventory() {
	panel.inventoryOpen = !panel.inventoryOpen;
	try { localStorage.setItem(inventoryPreferenceKey, String(panel.inventoryOpen)); } catch { }
	savePanels();
}
function toggleSettingsPanel() {
	panel.settingsOpen = !panel.settingsOpen;
	savePanels();
	emit('settings-toggle', panel.settingsOpen);
}
const editor = reactive({ open: false, id: null, enabled: true, selection: null, icon: '', slots: 1, relistThreshold: null, form: { ...defaultSellForm } });
const selected = computed(() => editor.selection);
const editorIcon = computed(() => selected.value ? directiveIcon(selected.value, editor.icon) : '');
const form = computed(() => editor.form);
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
const settingsValid = computed(() => { try { validateAuctionSlots(props.config.settings); return true; } catch { return false; } });
const allocated = computed(() => props.config.directives.reduce((total, item) => total + (item.enabled ? item.slots : 0), 0));
const totalSoldAmount = computed(() => Object.values(props.run.directiveStatus ?? {}).reduce((sum, s) => sum + (s?.soldAmount ?? 0), 0));
const slotLimit = computed(() => {
	const current = props.config.directives.find(item => item.id === editor.id);
	return Math.max(0, props.config.settings.total - allocated.value + (current?.enabled ? current.slots : 0));
});
const maxEditorSlots = computed(() => editor.enabled ? slotLimit.value : props.config.settings.total);
const editorSlots = computed(() => Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= maxEditorSlots.value ? editor.slots : 1);
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const inventoryOpen = computed(() => Boolean(props.state.screen?.interactive));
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
	const allocatedFree = props.config.directives.reduce((total, item) => {
		if (!item.enabled) return total;
		const occupied = hasListingIdentity ? listings.filter(listing => sameAuctionItem(listing, item.selection)).length
			: props.run.directiveStatus?.[item.id]?.occupied ?? 0;
		return total + Math.max(0, item.slots - occupied);
	}, 0);
	return Math.min(allocatedFree, auction.value.free);
});
const unavailableSlots = computed(() => auction.value ? Math.max(0, auction.value.total - auction.value.used - auction.value.uncertain - auction.value.free) : 0);
const auctionItems = computed(() => (auction.value?.items ?? []).map(item => {
	let icon = props.icons[item.iconKey];
	if (!icon) {
		const directive = props.config.directives.find(entry => sameAuctionItem(item, entry.selection));
		icon = directive?.icon;
	}
	if (!icon) {
		const inventoryItem = props.state.inventory.find(entry => entry.itemId === item.itemId && entry.name === item.name && props.icons[entry.iconKey]);
		if (inventoryItem) icon = props.icons[inventoryItem.iconKey];
	}
	return { ...item, icon };
}));
const auctionRows = computed(() => {
	const rows = new Map();
	for (const item of auction.value?.items ?? []) {
		const key = JSON.stringify([item.name, item.count, item.iconKey, item.price, item.sold]);
		const row = rows.get(key);
		if (row) row.slots++;
		else rows.set(key, { ...item, key, slots: 1 });
	}
	return [...rows.values()];
});
const locked = computed(() => props.run.running || props.run.starting || props.run.refreshingAuction || props.run.refreshingContainers);
function canEditDirective(item) {
	return !locked.value || Boolean(props.run.running && !props.run.starting && !props.run.refreshingAuction && !props.run.refreshingContainers && item && !item.enabled && item.id !== props.run.activeDirectiveId);
}
const editorLocked = computed(() => !canEditDirective(props.config.directives.find(item => item.id === editor.id)));
const canRefresh = computed(() => props.canRefreshAuction && supported.value && !editor.open && !carried.value?.count && !props.run.refreshingAuction && !props.run.refreshingContainers && props.run.phase !== 'checking-auction' && (props.run.running || settingsValid.value && timingValid.value));
const containersSupported = computed(() => Boolean(props.state.capabilities?.nearbyContainers || Array.isArray(props.state.nearbyContainers)));
const nearbyContainers = computed(() => mergeNearbyContainers(props.run.containers ?? [], props.state.nearbyContainers ?? [], { radius: props.config.settings.containerRadius ?? DEFAULT_CONTAINER_RADIUS, includeEnderChests: Boolean(props.config.settings.includeEnderChests) }));
const checkedContainerCount = computed(() => nearbyContainers.value.filter(entry => entry.enabled).length);
const canRefreshContainers = computed(() => props.canRefreshAuction && containersSupported.value && !editor.open && !carried.value?.count && !props.run.refreshingContainers && !props.run.refreshingAuction && props.run.phase !== 'checking-containers' && (props.run.running || settingsValid.value && timingValid.value));
const selectedSlot = computed(() => editor.open ? selected.value?.slot ?? selected.value?.index : -1);
const target = computed(() => selected.value ? { ...selected.value, count: form.value.stackSize } : null);
const matchingCount = computed(() => Number.isInteger(target.value?.count) && target.value.count > 0 ? countAuctionStacks(props.state.inventory, target.value) : 0);
const directiveLastUsedKey = 'sell-directive-last-used';
function loadDirectiveLastUsed() {
	try {
		const raw = JSON.parse(localStorage.getItem(directiveLastUsedKey) || '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch { return {}; }
}
const directiveLastUsed = reactive(loadDirectiveLastUsed());
function touchDirective(id, ts = Date.now()) {
	if (!id) return;
	directiveLastUsed[id] = ts;
	try { localStorage.setItem(directiveLastUsedKey, JSON.stringify({ ...directiveLastUsed })); } catch { }
}
watch(() => [props.run.activeDirectiveId, props.run.activityDirectiveId], ([activeId, activityId]) => {
	if (!props.run.running) return;
	const now = Date.now();
	if (activeId) touchDirective(activeId, now);
	else if (activityId) touchDirective(activityId, now);
}, { immediate: true });
watch(() => props.run.running, running => {
	if (!running) return;
	const now = Date.now();
	for (const item of props.config.directives) {
		if (item.enabled) touchDirective(item.id, now);
	}
});

const cards = computed(() => props.config.directives.map((item, order) => {
	const previous = props.run.directives?.find(directive => directive.id === item.id);
	const stats = previous && sameAuctionItem(item.selection, previous.selection) ? props.run.directiveStatus?.[item.id] : undefined;
	const matching = props.run.running && stats ? stats.remaining : countAuctionStacks(props.state.inventory, { ...item.selection, count: item.form.stackSize });
	const overCapacity = !item.enabled && allocated.value + item.slots > props.config.settings.total;
	const active = item.enabled && props.run.running && props.run.activeDirectiveId === item.id;
	const lastUsed = Number(directiveLastUsed[item.id] || 0);
	return { item, stats, matching, overCapacity, icon: directiveIcon(item.selection, item.icon), active, lastUsed, order };
}).sort((a, b) => {
	if (a.active !== b.active) return a.active ? -1 : 1;
	if (a.item.enabled !== b.item.enabled) return a.item.enabled ? -1 : 1;
	if (b.lastUsed !== a.lastUsed) return b.lastUsed - a.lastUsed;
	return a.order - b.order;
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
const canSave = computed(() => selected.value && !editorLocked.value && !duplicate.value && pricing.value.value
	&& Number.isInteger(form.value.stackSize) && form.value.stackSize >= 1 && form.value.stackSize <= selected.value.maxStackSize
	&& Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= maxEditorSlots.value
	&& (editor.relistThreshold === null || editor.relistThreshold <= editor.slots));
const canStart = computed(() => (props.enabled || (props.available && resumable.value)) && !locked.value
	&& cards.value.some(({ item, matching }) => item.enabled && (matching || item.form.autoCollect || (item.form.autoRefill && checkedContainerCount.value > 0)))
	&& !carried.value?.count && supported.value && timingValid.value && settingsValid.value && allocated.value <= props.config.settings.total);
const formatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
function money(value) { return '$' + formatter.format(value); }
function showAuctionTooltip(event, item) {
	const rect = event.currentTarget.getBoundingClientRect();
	auctionTooltip.item = item;
	auctionTooltip.left = rect.left + rect.width / 2;
	auctionTooltip.top = rect.bottom + 8;
}
function hideAuctionTooltip() { auctionTooltip.item = null; }
function auctionItemTitle(item) {
	const price = item.price == null ? '' : ' - ' + money(item.price);
	const timeLeft = item.timeLeft ? ' - ' + item.timeLeft : '';
	return item.sold ? item.count + ' ' + item.name + price + timeLeft + ' - Sold, awaiting auction check' : item.count + ' ' + item.name + price + timeLeft;
}
function salePrice(form) { return money(calculateAuctionPrice(form.price, form.tax, form.basis).listed); }
function directiveIcon(selection, savedIcon) {
	const liveIcon = props.icons[selection.iconKey];
	if (liveIcon) return liveIcon;
	const matchingStack = props.state.inventory.find(item => props.icons[item.iconKey] && matchesAuctionItem(item, selection));
	return matchingStack ? props.icons[matchingStack.iconKey] : savedIcon;
}
const marketQuote = reactive({ loading: false, refreshing: false, data: null, error: '' });
let marketQuoteAbort;
watch([() => editor.open, selected], async ([open, selection]) => {
	marketQuoteAbort?.abort();
	marketQuote.data = null;
	marketQuote.error = '';
	if (!open || !selection || !props.loadMarketQuote) { marketQuote.loading = false; return; }
	const controller = new AbortController();
	marketQuoteAbort = controller;
	marketQuote.loading = true;
	try {
		const quote = await props.loadMarketQuote(selection, controller.signal);
		if (!controller.signal.aborted) marketQuote.data = quote;
	} catch (error) {
		if (!controller.signal.aborted) marketQuote.error = error?.message || 'Market lookup failed';
	} finally {
		if (!controller.signal.aborted) marketQuote.loading = false;
	}
}, { immediate: true });
const marketSuggestions = computed(() => {
	const data = marketQuote.data;
	const unit = data?.singleLow ?? data?.unitPrice;
	if (!Number.isFinite(unit) || unit <= 0 || !selected.value) return null;
	const singlePrice = Math.max(1, Math.round(unit));
	const singleHigh = Number.isFinite(data?.singleHigh) ? Math.max(singlePrice, Math.round(data.singleHigh)) : singlePrice;
	const maxStack = selected.value.maxStackSize || 64;
	const rawStack = maxStack > 1 ? (data?.stackLow ?? (unit * maxStack)) : null;
	const stackPrice = Number.isFinite(rawStack) && rawStack > 0 ? Math.max(1, Math.round(rawStack)) : null;
	const stackHigh = stackPrice && Number.isFinite(data?.stackHigh) ? Math.max(stackPrice, Math.round(data.stackHigh)) : null;
	return { singlePrice, singleHigh, maxStack, stackPrice, stackHigh, observations: data.observations || 0 };
});
function openEditorInMarket() {
	if (!selected.value) return;
	const quote = marketQuote.data;
	const payload = {
		itemId: quote?.itemId || selected.value.itemId || '',
		name: quote?.name || selected.value.name || '',
		variant: quote?.variant ?? null,
		quantity: Number.isInteger(editor.form.stackSize) && editor.form.stackSize > 0 ? editor.form.stackSize : null,
		search: selected.value.name || ''
	};
	editorDialog.value?.close();
	emit('open-market', payload);
}
async function refreshEditorMarket() {
	if (!selected.value || !props.refreshMarketQuote || marketQuote.refreshing || !props.canRefreshMarket) return;
	marketQuote.refreshing = true;
	marketQuote.error = '';
	try {
		const quote = await props.refreshMarketQuote(selected.value);
		if (quote) marketQuote.data = quote;
	} catch (error) {
		marketQuote.error = error?.message || 'Refresh failed';
	} finally {
		marketQuote.refreshing = false;
	}
}
function applyMarketSuggestion(stackSize, amount) {
	if (editorLocked.value || !selected.value) return;
	editor.form.stackSize = stackSize;
	editor.form.basis = 'after';
	editor.form.price = formatAuctionPrice(amount);
}

function update(field, value) { editor.form[field] = value; }
function updateAllocation(slots) {
	editor.slots = slots;
	if (Number.isInteger(slots) && slots >= 1 && editor.relistThreshold > slots) editor.relistThreshold = slots;
}
function updateSettings(field, value) { emit('update:settings', { ...props.config.settings, [field]: value }); }
function updateRunLimitMode(mode) {
	const value = mode === 'time' ? 60 : mode === 'listings' ? 100 : 60;
	updateSettings('runLimit', { mode, value });
}
function updateRunLimitValue(value) { updateSettings('runLimit', { ...props.config.settings.runLimit, value }); }
function select(item) {
	if (!editor.open || editorLocked.value || (item && !item.count)) return;
	editor.selection = item;
	editor.icon = '';
	if (item) editor.form.stackSize = item.count;
}
function openEditor(item) {
	if (!canEditDirective(item)) return;
	Object.assign(editor, { open: true, id: item?.id ?? null, enabled: item?.enabled ?? allocated.value < props.config.settings.total, selection: item?.selection ?? null, icon: item?.icon ?? '', slots: item?.slots ?? 1, relistThreshold: item?.relistThreshold ?? null, form: { ...defaultSellForm, ...item?.form } });
	editorDialog.value.showModal();
}
function saveDirective() {
	if (!canSave.value) return;
	const previous = props.config.directives.find(item => item.id === editor.id);
	const directive = { id: editor.id || createRequestId(), enabled: previous?.enabled ?? editor.enabled, selection: editor.selection, icon: editorIcon.value, slots: editor.slots, relistThreshold: editor.relistThreshold, form: editor.form };
	touchDirective(directive.id);
	if (props.run.running) emit('update:disabled-directive', { id: editor.id, replacement: directive });
	else emit('update:directives', previous ? props.config.directives.map(item => item === previous ? directive : item) : [...props.config.directives, directive]);
	editorDialog.value.close();
}
function deleteDirective(id) {
	if (!canEditDirective(props.config.directives.find(item => item.id === id)) || editor.open || panel.deleteDirectiveId !== id) return;
	panel.deleteDirectiveId = null;
	if (props.run.running) emit('update:disabled-directive', { id, replacement: null });
	else emit('update:directives', props.config.directives.filter(directive => directive.id !== id));
}
function toggle(item, event) {
	const enabled = event.target.checked;
	event.target.checked = item.enabled;
	if (enabled) touchDirective(item.id);
	emit('toggle', { id: item.id, enabled });
}
</script>
<style scoped>
/* Flat Obsidian Buttons & Controls */
.sell-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 30px;
	padding: 4px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	font-size: 12px;
	white-space: nowrap;
}
.sell-btn:hover:not(:disabled) {
	background: #303030;
	border-color: var(--muted);
	color: var(--white);
}
.sell-btn-sm {
	min-height: 26px;
	padding: 2px 9px;
	font-size: 11px;
}
.sell-btn-positive {
	background: #203b23;
	border-color: #3d6d42;
	color: #d8f8db;
}
.sell-btn-positive:hover:not(:disabled) {
	background: #2c5430;
	border-color: var(--online);
	color: var(--white);
}
.sell-btn-accent {
	background: #2d2b18;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.sell-btn-accent:hover:not(:disabled) {
	background: #3d3a1e;
	border-color: var(--accent);
	color: var(--white);
}
.sell-btn-danger {
	background: #431c1c;
	border-color: #853838;
	color: #ffd2d2;
}
.sell-btn-danger:hover:not(:disabled) {
	background: var(--danger);
	border-color: var(--error);
	color: var(--white);
}
.sell-btn-ghost {
	background: transparent;
	border-color: transparent;
	color: var(--muted);
}
.sell-btn-ghost:hover:not(:disabled) {
	background: var(--market-hover);
	border-color: transparent;
	color: var(--white);
}
.sell-btn-icon {
	width: 28px;
	height: 28px;
	min-height: 28px;
	padding: 0;
	background: transparent;
	border-color: transparent;
	color: var(--muted);
}
.sell-btn-icon :deep(svg) { width: 15px; height: 15px; }
.sell-btn-icon:hover:not(:disabled) {
	background: var(--market-hover);
	border-color: transparent;
	color: var(--white);
}

/* Toggle Switch */
.sell-toggle {
	appearance: none;
	-webkit-appearance: none;
	position: relative;
	flex: none;
	width: 32px;
	height: 18px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 2px;
	background: #242424;
	cursor: pointer;
	vertical-align: middle;
}
.sell-toggle::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 12px;
	height: 12px;
	border-radius: 1px;
	background: var(--muted);
}
.sell-toggle:checked {
	background: color-mix(in srgb, var(--accent) 22%, #1d1d12);
	border-color: var(--accent-dim);
}
.sell-toggle:checked::after {
	left: 16px;
	background: var(--accent);
}
.directive-switch .sell-toggle:checked {
	background: color-mix(in srgb, var(--online) 22%, #132214);
	border-color: #3d6d42;
}
.directive-switch .sell-toggle:checked::after {
	background: var(--online);
}
.sell-toggle:disabled { opacity: var(--sell-disabled-opacity); cursor: default; }

/* WebKit-Safe Solid Popovers */
.sell-popover {
	display: block;
	margin: 0;
	padding: 0;
	max-width: min(320px, calc(100vw - 16px));
	height: auto;
	max-height: 60dvh;
	overflow-y: auto;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	font-size: 12px;
}
.sell-popover:not(:popover-open) { display: none; }
.sell-popover-body { padding: 10px 12px; }
.sell-help p { line-height: 1.5; color: var(--text); }
.sell-help p + p { margin-top: var(--gap-sm); }
@supports (top: anchor(bottom)) {
	.sell-help {
		position-anchor: --sell-help;
		inset: auto;
		top: anchor(bottom);
		right: anchor(right);
		margin-top: 6px;
		position-try-fallbacks: flip-inline, flip-block;
	}
}

/* Main Workspace Layout */
.sell-view { container: sell-view / inline-size; width: 100%; }
.sell-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; }
.sell-panels { container-type: inline-size; display: grid; gap: var(--panel-gap); min-width: 0; }
.sell-sidebar { container-type: inline-size; display: grid; gap: var(--panel-gap); align-content: start; min-width: 0; }
@container sell-view (min-width: 900px) {
	.sell-layout {
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		grid-template-rows: auto 1fr;
		grid-template-areas: 'auction inventory' 'panels inventory';
		align-items: start;
		max-width: calc(var(--sell-content-width) + var(--sell-inventory-width) + var(--panel-gap));
	}
	.auction-panel { grid-area: auction; }
	.sell-panels { grid-area: panels; }
	.sell-sidebar { grid-area: inventory; align-self: start; }
}

/* Top Cards: Activity & Auction Slots */
.sell-view .auction-panel { container-type: inline-size; display: grid; gap: var(--panel-gap); min-width: 0; padding: 0; border: 0; background: transparent; }
.auction-body { display: grid; align-items: start; gap: var(--panel-gap); }
.auction-slots, .auction-activity, .directive-list, .sell-containers, .sell-settings {
	min-width: 0;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #151515;
	overflow: hidden;
}
.auction-column-header {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: var(--touch);
	padding: 6px 10px;
	background: #1a1a1a;
	color: var(--muted);
	font-size: var(--status-size);
	list-style: none;
	cursor: pointer;
}
.auction-column-header::-webkit-details-marker { display: none; }
.auction-column-header h3 {
	display: flex;
	align-items: center;
	gap: 7px;
	margin: 0 auto 0 0;
	color: var(--white);
	font-size: 13px;
	font-weight: normal;
}
.auction-column-header h3 :deep(svg) { width: 15px; height: 15px; color: var(--accent); }
.auction-column-header .run-badge {
	padding: 1px 6px;
	border: 1px solid color-mix(in srgb, currentColor 55%, transparent);
	border-radius: 999px;
	background: color-mix(in srgb, currentColor 10%, transparent);
	font: var(--font-small);
	text-transform: uppercase;
	letter-spacing: .04em;
}
.auction-column-header .online { color: var(--online); }
.auction-column-header .header-stop,
.auction-column-header .header-run-action {
	min-width: 4.5rem;
	min-height: 28px;
	padding: 2px 12px;
	font-size: 11.5px;
}
.auction-column-header > :deep(svg) { width: 15px; height: 15px; flex: none; color: var(--muted); transition: transform .15s ease; }
details:not([open]) > .auction-column-header > :deep(svg) { transform: rotate(-90deg); }
.auction-content {
	display: flex;
	flex-direction: column;
	gap: var(--gap-sm);
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	padding: var(--gap-sm);
}
details:not([open]) > .auction-content { display: none; }
details:not([open])::details-content { display: none; }

@container (min-width: 600px) {
	.auction-body { grid-template-columns: minmax(0, 8fr) minmax(0, 4fr); }
	.auction-body > details[open] { align-self: stretch; }
	.auction-body > details[open]::details-content { display: flex; flex-direction: column; block-size: calc(100% - var(--touch)); }
	.auction-body > details[open] .auction-content { flex: 1; }
	.auction-column-header { block-size: var(--touch); }
}

.current-directive { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-sm); align-content: start; }
.current-directive .sell-target { max-width: 100%; min-height: 0; border: 0; padding: 2px 0; background: none; }
.current-directive .target-details > * { white-space: normal; overflow-wrap: anywhere; }

.auction-footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-xs);
	min-height: var(--auction-footer-height);
	margin-top: auto;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	padding-top: var(--gap-xs);
}
.sell-status { flex-wrap: wrap; font-size: 12px; }
.sell-countdown-group { display: inline-flex; align-items: center; gap: 6px; }
.sell-skip-btn { display: inline-flex; align-items: center; justify-content: center; padding: 3px 6px; min-height: 24px; }
.sell-skip-btn svg { width: 13px; height: 13px; }
.sell-phase { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--accent); }
.sell-phase strong { font-weight: normal; }
.sale-wait { display: flex; align-items: center; gap: 5px; }
.sale-wait :deep(svg) { width: 14px; height: 14px; }

/* Auction Slots Grid */
.auction-grid {
	display: grid;
	grid-template-columns: repeat(6, minmax(0, var(--auction-slot-size)));
	align-content: start;
	gap: var(--gap-xs);
	max-block-size: var(--auction-timeline-height);
	overflow-y: auto;
	overscroll-behavior-y: contain;
	list-style: none;
	padding: 0;
	margin: 0;
}
.auction-tile {
	position: relative;
	display: grid;
	place-items: center;
	aspect-ratio: 1;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	cursor: help;
}
.auction-tile:focus-visible { outline: var(--slot-edge) solid var(--accent); outline-offset: var(--slot-edge); z-index: 4; }
.auction-tile.occupied { border-color: var(--accent); background: #232320; }
.auction-tile.sold { border-color: var(--danger); background: #261616; }
.auction-tile img { inline-size: var(--auction-slot-icon-size); block-size: var(--auction-slot-icon-size); max-inline-size: 100%; object-fit: contain; image-rendering: pixelated; filter: brightness(var(--auction-item-brightness)); }
.auction-tile :deep(svg) { color: var(--accent); }
.auction-sold-badge { position: absolute; inset-block-start: 0; inset-inline-end: 0; inline-size: var(--auction-step-status-size); block-size: var(--auction-step-status-size); background: var(--danger); clip-path: polygon(100% 0, 0 0, 100% 100%); pointer-events: none; z-index: 3; }
.auction-stack-count { position: absolute; inset: auto 3px 2px auto; font: var(--font-small); font-weight: bold; text-shadow: var(--count-shadow); }
.auction-tile.available, .auction-tile.unavailable { background: #0e0e0e; }
.auction-tile.available { color: var(--online); border-color: currentColor; border-style: solid; background: #101810; }
.auction-tile.available.spare { color: var(--auction-spare-color); border-style: dotted; background: transparent; }
.auction-tile.available::after, .auction-tile.unavailable::after { content: ''; background: var(--line); block-size: var(--slot-edge); inline-size: var(--gap-xs); border-radius: var(--radius-sm); }
.auction-tile.available::after { background: currentColor; }
.auction-tile.available.spare::after { display: none; }

.auction-tooltip {
	position: fixed;
	z-index: var(--tooltip-layer);
	display: grid;
	gap: var(--gap-xs);
	min-inline-size: 9rem;
	max-inline-size: min(220px, 60vw);
	padding: 8px 10px;
	border: 1px solid var(--tooltip-border);
	border-radius: 3px;
	background: var(--tooltip);
	box-shadow: var(--tooltip-shadow);
	color: var(--text);
	font-size: var(--status-size);
	line-height: 1.3;
	text-align: start;
	text-shadow: var(--count-shadow);
	white-space: normal;
	pointer-events: none;
	transform: translateX(-50%);
}
.auction-tooltip strong { display: block; color: var(--white); font-size: var(--status-size); }
.auction-tooltip > span:not(.auction-tooltip-sold) { display: grid; grid-template-columns: 1fr auto; gap: 10px; }
.auction-tooltip b { color: var(--muted); font-weight: normal; }
.auction-tooltip-muted { color: var(--muted); }
.auction-tooltip-sold { color: var(--danger); }

.auction-counts {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 2px;
	color: var(--muted);
	font-size: var(--status-size);
	min-height: 0;
	padding: 2px 4px;
	border-radius: 3px;
	text-align: start;
}
button.auction-counts:hover { background: var(--market-hover); color: var(--text); }
.auction-primary-counts { display: flex; flex-wrap: wrap; gap: 2px 8px; }
.auction-allocation { font-size: var(--status-size); }
.auction-counts strong { color: var(--text); font-variant-numeric: tabular-nums; }
.auction-uncertain, .auction-uncertain strong { color: var(--danger); }
.auction-listed-count { color: var(--accent) !important; }
.auction-available-count { color: var(--online) !important; }
.auction-refresh {
	margin-inline-start: auto;
	width: 28px;
	height: 28px;
	min-height: 28px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	background: #202020;
	color: var(--muted);
}
.auction-refresh :deep(svg) { width: 15px; height: 15px; }
.auction-refresh:hover:not(:disabled) { background: #2c2c2c; border-color: var(--muted); color: var(--white); }
.auction-empty { padding-block: 8px; font-size: 12px; }
.auction-listings { list-style: none; padding: 8px 12px; }
.auction-listings li { display: flex; flex-wrap: wrap; gap: 4px 10px; padding-block: 5px; overflow-wrap: anywhere; }
.auction-listings li + li { border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.auction-price { color: var(--price-listed); }

/* Dark Obsidian Live Inventory Preview */
.sell-inventory {
	--board: transparent;
	--slot-bg: #272727;
	--slot-hover: #363636;
	--slot-shadow: inset 1px 1px #141414, inset -1px -1px #363636;
	--slot-label: #7a7a7a;
	--slot-radius: 2px;
	--equipped-bg: #1c3a42;
	--equipped-border: #7ce2f5;
	--equipped-ring: inset 0 0 0 2px var(--equipped-border);
	--inventory-toggle-space: calc(var(--touch) + var(--gap-xs));
	position: relative;
	width: min(100%, var(--sell-inventory-width));
	max-width: 100%;
	justify-self: center;
	padding: 10px;
	background: #181818;
	color: var(--text);
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	overflow: hidden;
}
.sell-inventory :deep(.slots) { gap: 2px; }
.inventory-toggle {
	position: absolute;
	inset-block-start: 6px;
	inset-inline-end: 6px;
	z-index: 2;
	min-width: 28px;
	min-height: 28px;
	padding: 0 6px;
	border-radius: 3px;
	color: var(--muted);
	font-size: 12px;
}
.inventory-toggle:hover { background: var(--market-hover); color: var(--white); }
.inventory-toggle :deep(svg) { width: 15px; height: 15px; transition: transform .15s ease; }
.sell-inventory.collapsed { padding: 3px 8px; }
.collapsed .inventory-toggle {
	position: static;
	width: 100%;
	min-height: 24px;
	justify-content: space-between;
	padding-inline: 2px;
	color: var(--text);
}
.inventory-toggle[aria-expanded='true'] :deep(svg) { transform: rotate(180deg); }
.collapsed .inventory-preview { display: none; }
.inventory-preview > .inventory-heading:first-child,
.sell-container > h2 { padding-inline-end: var(--inventory-toggle-space); }
.player-inventory.game-closed { opacity: .45; filter: saturate(.45); }
.sell-container { display: grid; gap: 6px; margin-bottom: 10px; }
.sell-container > h2,
.inventory-heading > h2 {
	font-size: 11px;
	letter-spacing: .04em;
	text-transform: uppercase;
	color: var(--muted);
}
.sell-container > h2 { min-width: 0; overflow-wrap: anywhere; display: flex; align-items: center; min-height: var(--cursor-size); }
.sell-menu-buttons { display: flex; flex-wrap: wrap; gap: 5px; }
.inventory-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: var(--cursor-size); margin-bottom: 6px; }
.carried-stack { flex: none; position: relative; display: flex; align-items: flex-end; padding-inline-start: var(--gap-sm); color: var(--white); }
.held-item { container-type: inline-size; position: relative; display: grid; place-items: center; width: var(--cursor-size); height: var(--cursor-size); }
.held-item img { width: var(--slot-icon-size); height: var(--slot-icon-size); object-fit: contain; }
.stack-count { position: absolute; inset-inline-end: 0; bottom: 0; font: var(--font-count); font-size: var(--slot-count-size); text-shadow: var(--count-shadow); }
.stack-pointer { position: absolute; inset-inline-start: 0; bottom: 0; z-index: 1; filter: drop-shadow(var(--count-shadow)); }
.sell-hotbar { margin-top: 8px; }

/* Sell Directives Section & Cards */
.directive-header { cursor: default; }
.directive-header h3 { margin-inline-end: 0; }
.directive-header > span { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
.directive-header-add { flex: none; }
.directive-header .info-button,
.directive-toggle {
	inline-size: 26px;
	block-size: 26px;
	min-height: 26px;
	flex: none;
	padding: 0;
	border-radius: 3px;
}
.directive-header .info-button:hover,
.directive-toggle:hover { background: var(--market-hover); color: var(--white); }
.directive-toggle[aria-expanded='false'] :deep(svg) { transform: rotate(-90deg); }
.sell-info { anchor-name: --sell-help; }

.directive-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--sell-card-width)), 1fr)); gap: 8px; }
.directive-card {
	display: flex;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
	padding: 10px 12px;
	background: #1b1b1b;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 4px;
}
.directive-card.active {
	border-color: var(--accent);
	box-shadow: inset 0 0 0 1px var(--accent);
}
.directive-card.waiting {
	border-color: var(--accent-dim);
	box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-dim) 65%, transparent);
}
.directive-card.inactive {
	background: #131313;
	border-color: color-mix(in srgb, var(--line) 55%, transparent);
}
.directive-card.inactive .directive-target,
.directive-card.inactive .directive-totals > :not(.over-capacity),
.directive-card.inactive .directive-price { opacity: var(--sell-disabled-opacity); }

.directive-header-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
.directive-card .directive-target { min-width: 0; border: 0; background: none; min-height: 0; padding: 0; }
.directive-item-icon {
	position: relative;
	display: grid;
	place-items: center;
	flex: none;
	width: 38px;
	height: 38px;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	background: #242424;
	box-shadow: inset 0 1px 3px rgb(0 0 0 / 45%);
}
.directive-item-icon img { width: 30px; height: 30px; object-fit: contain; image-rendering: pixelated; }
.directive-item-icon :deep(svg) { width: 22px; height: 22px; padding: 0; color: var(--muted); }
.directive-stack-size {
	position: absolute;
	inset-inline-end: 2px;
	inset-block-end: 1px;
	color: var(--white);
	text-shadow: 1px 1px #000, -1px 0 #000, 0 -1px #000;
	font-size: 10px;
	font-variant-numeric: tabular-nums;
	line-height: 1;
}
.directive-target h3 { font-size: 13px; color: var(--white); white-space: normal; overflow-wrap: anywhere; }
.directive-target .directive-matching { font-size: 11px; white-space: normal; color: var(--muted); }
.directive-matching strong { color: var(--text); font-variant-numeric: tabular-nums; }
.directive-price { display: grid; text-align: end; color: var(--muted); font-size: 11px; white-space: nowrap; }
.directive-price strong { font-size: 19px; font-weight: normal; font-variant-numeric: tabular-nums; line-height: 1.1; }

.directive-details { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.directive-totals { display: grid; grid-template-columns: auto auto; gap: 1px 10px; margin: 0; color: var(--muted); font-size: 11px; }
.directive-totals dd { color: var(--text); font-variant-numeric: tabular-nums; text-align: start; white-space: nowrap; }
.directive-totals .over-capacity { color: var(--error); white-space: normal; }
.directive-stats-button {
	min-height: 24px;
	padding: 2px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	background: #151515;
	color: var(--muted);
	font-size: 11px;
}
.directive-stats-button:hover { background: #262626; border-color: var(--muted); color: var(--white); }
.directive-stats { position-area: top span-right; position-try-fallbacks: flip-block, flip-inline; }
.directive-stats dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 16px; margin: 0; }
.directive-stats dt { color: var(--muted); }
.directive-stats dd { color: var(--white); font-variant-numeric: tabular-nums; }

.directive-status { font-size: 11.5px; }
.sale-pending { color: var(--accent); }
.directive-completed { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.directive-completed .state-pill { padding: 1px 6px; border-radius: 999px; font-size: 10px; }

.directive-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.directive-card > .directive-actions {
	margin-top: auto;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	padding-top: 8px;
}
.directive-delete:hover:not(:disabled) { color: var(--error); background: color-mix(in srgb, var(--danger) 18%, transparent); }
.directive-switch {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	min-height: 26px;
	margin-inline-start: auto;
	font-size: 11.5px;
	color: var(--muted);
	cursor: pointer;
	user-select: none;
}
.directive-switch:has(input:checked) { color: var(--text); }

.directive-grid .directive-add {
	display: grid;
	place-items: center;
	min-height: 44px;
	padding: 12px;
	border: 1px dashed color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: #131313;
	color: var(--muted);
	font-size: 12px;
}
.directive-grid .directive-add:hover:not(:disabled) {
	border-color: var(--accent-dim);
	background: #1b1a14;
	color: var(--accent);
}
.directive-disabled-note { color: var(--muted); font-size: 11.5px; text-align: end; }

/* Sell Settings Accordion */
.settings-list { font-size: 12px; }
.setting-row {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 4px 12px;
	min-height: 36px;
	padding-block: 7px;
}
.setting-row + .setting-row { border-top: 1px solid color-mix(in srgb, var(--line) 50%, transparent); }
.setting-row label { cursor: pointer; }
.setting-row input[type="number"],
.setting-row select {
	min-height: 30px;
	padding: 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
}
.setting-row input[type="number"] { inline-size: 88px; font-variant-numeric: tabular-nums; }
.setting-row select {
	appearance: none;
	-webkit-appearance: none;
	padding-inline-end: 24px;
	background: #0c0c0c url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23b5b5b5' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E") no-repeat right 7px center / 10px 10px;
	cursor: pointer;
}
.setting-row select option { background: #151515; color: var(--text); }
.setting-note { font-size: 11px; }
.setting-error { grid-column: 1 / -1; font-size: 11.5px; }
.hotbar-setting { display: flex; flex-wrap: wrap; justify-content: space-between; }
.hotbar-setting select { inline-size: auto; max-inline-size: 100%; }
.sell-delay-link {
	min-height: 26px;
	padding: 2px 6px;
	border-radius: 3px;
	font-size: 11.5px;
	color: var(--accent);
}
.sell-delay-link:hover { background: var(--market-hover); }

/* Add / Edit Sell Directive Modal */
.sell-setup {
	position: fixed;
	inset: 0;
	margin: auto;
	padding: 0;
	width: min(var(--sell-editor-width), calc(100% - 16px));
	height: fit-content;
	max-height: min(88dvh, calc(100dvh - 16px));
	overflow: hidden;
	overscroll-behavior: contain;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	container-type: inline-size;
}
.sell-setup[open] {
	display: flex;
	flex-direction: column;
}
.sell-setup::backdrop { background: var(--modal-backdrop); touch-action: none; }
.sell-modal-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 10px 12px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	flex: none;
}
.sell-modal-header h2 { margin: 0; font-size: 14px; color: var(--white); font-weight: normal; }
.sell-form-shell {
	display: flex;
	flex-direction: column;
	flex: 1 1 auto;
	min-height: 0;
}
.sell-modal-body {
	flex: 1 1 auto;
	min-height: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
	-webkit-overflow-scrolling: touch;
	padding: 12px;
	display: grid;
	gap: 14px;
}
.sell-modal-footer {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 8px;
	padding: 10px 12px;
	background: #1b1b1b;
	border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	flex: none;
}
.sell-modal-actions { display: flex; align-items: center; gap: 6px; margin-inline-start: auto; }

/* Dark Obsidian Item Picker inside Modal */
.sell-picker,
.target-picker-tooltip {
	--board: transparent;
	--slot-bg: #272727;
	--slot-hover: #363636;
	--slot-shadow: inset 1px 1px #141414, inset -1px -1px #363636;
	--slot-label: #7a7a7a;
	--slot-radius: 2px;
	--equipped-bg: #1c3a42;
	--equipped-border: #7ce2f5;
	--equipped-ring: inset 0 0 0 2px var(--equipped-border);
	background: #1a1a1a;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	padding: 10px;
}
.sell-picker :deep(.slots),
.target-picker-tooltip :deep(.slots) { gap: 2px; }
.sell-picker { width: min(100%, var(--sell-inventory-width)); justify-self: center; }
.sell-picker h3,
.target-picker-tooltip h3 {
	margin: 0 0 8px;
	font-size: 11px;
	letter-spacing: .04em;
	text-transform: uppercase;
	color: var(--muted);
}

/* Modal Form Controls */
.sell-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; font-size: 12px; }
.sell-form input[type="number"],
.sell-form input:not([type]),
.sell-form select {
	min-height: 32px;
	padding: 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
}
.sell-form select {
	appearance: none;
	-webkit-appearance: none;
	padding-inline-end: 24px;
	background: #0c0c0c url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23b5b5b5' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E") no-repeat right 7px center / 10px 10px;
	cursor: pointer;
}
.sell-form select option { background: #151515; color: var(--text); }
.sale-fields { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; }
.sale-fields > label { display: flex; gap: 4px; color: var(--muted); }
.price-basis {
	grid-column: 2;
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	overflow: hidden;
	background: #0c0c0c;
	padding: 0;
	margin: 0;
	gap: 0;
}
.price-basis label {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 28px;
	padding: 2px 6px;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
	white-space: nowrap;
}
.price-basis label + label { border-left: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
.price-basis label.active {
	background: color-mix(in srgb, var(--accent) 16%, #1b1b1b);
	color: var(--accent);
}
.price-basis input[type="radio"] {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	min-height: 0;
	opacity: 0;
	margin: 0;
	cursor: pointer;
}
.tax-input { display: flex; align-items: center; gap: 6px; color: var(--muted); }
.tax-input input { max-width: 88px; }

.sell-summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; }
.sell-left-col { display: grid; gap: 12px; min-width: 0; align-content: start; }
.target-picker { position: relative; min-width: 0; }
.target-picker-tooltip {
	display: none;
	position: absolute;
	z-index: 3;
	inset-block-start: calc(100% + 4px);
	inset-inline: 0;
	min-width: min(100%, var(--sell-inventory-width));
	box-shadow: var(--pip-shadow);
}
.target-picker:hover .target-picker-tooltip,
.target-picker:focus-within .target-picker-tooltip { display: grid; gap: 6px; }

.sell-target {
	display: flex;
	gap: 8px;
	align-items: center;
	min-height: 54px;
	padding: 8px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	background: #101010;
}
.sell-target img, .sell-target svg { width: 34px; height: 34px; flex: none; image-rendering: pixelated; }
.sell-target svg { padding: 4px; color: var(--muted); }
.target-details { min-width: 0; }
.target-details > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.target-details strong { font-weight: normal; color: var(--white); }
.clear-target { flex: none; margin-inline-start: auto; width: 26px; height: 26px; min-height: 26px; padding: 0; border-radius: 3px; color: var(--muted); }
.clear-target:hover { background: var(--market-hover); color: var(--white); }
.clear-target svg { width: 15px; height: 15px; padding: 0; }
.sell-target p, .command-preview { font-size: 11.5px; color: var(--muted); }

.price-summary {
	display: grid;
	grid-template-columns: 1fr auto;
	gap: 4px 10px;
	margin: 0;
	padding: 8px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	border-radius: 3px;
	background: #101010;
	color: var(--price-listed);
	font-size: 12px;
}
dd { text-align: right; margin: 0; font-variant-numeric: tabular-nums; }
.tax { color: var(--price-tax); }
.final { color: var(--price-final); font-weight: bold; padding-top: 5px; border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
.command-preview { min-block-size: 1lh; font-size: 11px; color: var(--muted); }
.command-preview code { padding: 1px 5px; border-radius: 2px; background: #1e1e1e; color: var(--text); font-family: inherit; }

.market-quote-block {
	display: grid;
	gap: 7px;
	margin-bottom: 2px;
}
.market-quote-head {
	display: flex;
	align-items: center;
	gap: 6px;
}
.market-quote-title {
	font-size: 11px;
	text-transform: uppercase;
	letter-spacing: .04em;
	color: var(--muted);
}
.market-quote-meta {
	font-size: 10.5px;
	color: var(--muted);
	margin-inline-start: auto;
}
.market-open-btn,
.market-refresh-btn {
	margin-inline-start: auto;
}
.market-quote-meta + .market-open-btn,
.market-open-btn + .market-refresh-btn {
	margin-inline-start: 0;
}
.market-open-btn svg,
.market-refresh-btn svg {
	width: 12px;
	height: 12px;
}
.market-refresh-btn.spinning svg {
	animation: sell-spin 1s linear infinite;
}
@keyframes sell-spin {
	to { transform: rotate(360deg); }
}
.market-quote-chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.market-chip {
	flex: 1 1 0;
	display: inline-flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-height: 28px;
	padding: 3px 8px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 45%, var(--line));
	border-radius: 3px;
	background: #161616;
	color: var(--text);
	font-size: 11.5px;
	cursor: pointer;
}
.market-chip:hover:not(:disabled) {
	background: #201f15;
	border-color: var(--accent);
	color: var(--white);
}
.market-chip:disabled { opacity: .5; cursor: not-allowed; }
.market-chip-qty { color: var(--muted); font-size: 11px; }
.market-chip strong { font-weight: normal; color: var(--price-listed); font-variant-numeric: tabular-nums; }
.market-quote-note {
	margin: 0;
	font-size: 11px;
	color: var(--muted);
}

.sell-options { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sell-section {
	grid-column: 1 / -1;
	display: grid;
	gap: 8px;
	border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	padding-top: 10px;
}
.sell-options > .sell-section { grid-column: auto; min-width: 0; align-content: start; }
.sell-section h2 { margin: 0; font-size: 12.5px; color: var(--white); font-weight: normal; }
.listing-options { grid-template-columns: minmax(0, 1fr); }
.section-copy { display: grid; gap: 2px; }
.section-copy p { margin: 0; font-size: 11px; line-height: 1.4; }
.listing-fields { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
.listing-fields label { color: var(--muted); font-size: 11.5px; }
.listing-fields label[title] { cursor: help; }
.listing-fields input[type="number"] { width: 88px; font-variant-numeric: tabular-nums; }
.restock-options { align-content: start; gap: 12px; }
.restock-group {
	display: grid;
	gap: 6px;
}
.auto-collect {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	color: var(--text);
	font-size: 11.5px;
	line-height: 1.35;
	cursor: pointer;
}
.collect-limit {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	color: var(--muted);
	font-size: 11.5px;
}
.warning-note { max-width: 34ch; margin: 0 auto 0 0; color: var(--price-tax); font-size: 11px; text-align: start; }

/* Refill Containers Panel */
.containers-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-sm);
}
.containers-hint { font-size: 11.5px; line-height: 1.35; flex: 1; min-width: 180px; }
.containers-toolbar-actions { display: inline-flex; align-items: center; gap: 4px; }
.container-empty-note, .container-error-note { margin: 0; font-size: 12px; }
.container-list {
	list-style: none;
	margin: 0;
	padding: 0;
	display: grid;
	gap: 6px;
	max-block-size: 240px;
	overflow-y: auto;
	overscroll-behavior-y: contain;
	scrollbar-width: thin;
}
.container-row {
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	background: #101010;
	padding: 6px 8px;
}
.container-row.enabled { border-color: color-mix(in srgb, var(--online) 55%, var(--line)); background: #121812; }
.container-row.unreachable { border-color: color-mix(in srgb, var(--error) 60%, var(--line)); }
.container-check {
	display: flex;
	align-items: flex-start;
	gap: 8px;
	cursor: pointer;
}
.container-check input[type="checkbox"] {
	margin-top: 2px;
	flex: none;
	accent-color: var(--online);
	cursor: pointer;
}
.container-meta { display: grid; gap: 2px; min-width: 0; flex: 1; }
.container-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--white); }
.container-title-line strong { font-weight: normal; }
.container-kind {
	padding: 0 5px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 2px;
	background: #1e1e1e;
	color: var(--muted);
	font-size: 10px;
	text-transform: capitalize;
}
.container-coords { font-size: 11px; font-variant-numeric: tabular-nums; margin-left: auto; }
.container-contents { font-size: 11px; overflow-wrap: anywhere; }
.container-items-summary { color: var(--text); }

@container (max-width: 560px) {
	.sell-form { grid-template-columns: minmax(0, 1fr); }
	.sell-options { grid-template-columns: minmax(0, 1fr); }
	.warning-note { max-width: none; margin: 0; }
}
</style>
