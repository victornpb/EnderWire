<template>
	<section class="sell-view" aria-label="Auto sell">
		<h1 class="sr-only">Auto Sell</h1>
		<div id="sell-help" class="info-popover sell-help" popover role="note" aria-label="How auto sell works"><p>Each directive matches the item type, name and tooltip. Matching partial stacks are combined before listing. When a directive fills its allocation, it waits for a matching listing to sell. Auto sell runs on the Node server and continues when you refresh or close this page.</p></div>
		<div class="sell-layout">
			<section class="dark-panel auction-panel sell-controls" aria-label="Tracked auction slots">
				<div v-if="!supported" class="message-bar">Load bridge API v1 to combine and sell matching stacks.</div>
				<div id="sell-auction-body" class="auction-body">
					<details class="auction-activity" open>
						<summary class="auction-column-header">
							<h3>Auto Sell Activity <span v-if="run.running" class="run-badge online">Live</span><span v-else class="run-badge muted">Idle</span></h3>
							<button v-if="run.running" class="game-button stop-button header-stop" type="button" aria-pressed="true" @click.stop="$emit('stop')">Stop</button>
							<button v-else-if="resumeDraft" class="game-button resume-button header-run-action" type="button" :disabled="!available || !timingValid || editor.open" title="Continue with the previous totals" @click.stop="$emit('resume')">Resume</button>
							<button v-else class="game-button resume-button header-run-action" type="button" aria-pressed="false" :disabled="!canStart || editor.open" @click.stop="$emit('start')">Start</button>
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
					</details>
					<details class="auction-slots" open>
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
										<span class="auction-primary-counts"><span><strong class="auction-listed-count">{{ auction.listed }}</strong> listed</span><span><strong class="auction-available-count">{{ auction.free }}</strong> available</span></span>
										<span class="auction-allocation muted">{{ allocated }} / {{ config.settings.total }} slots allocated</span>
										<span v-if="auction.uncertain" class="auction-uncertain"><strong>{{ auction.uncertain }}</strong> sold (awaiting check)</span>
									</button>
									<div v-else-if="auction" class="auction-counts">
										<span class="auction-primary-counts"><span><strong class="auction-listed-count">{{ auction.listed }}</strong> listed</span><span><strong class="auction-available-count">{{ auction.free }}</strong> available</span></span>
										<span class="auction-allocation muted">{{ allocated }} / {{ config.settings.total }} slots allocated</span>
										<span v-if="auction.uncertain" class="auction-uncertain"><strong>{{ auction.uncertain }}</strong> sold (awaiting check)</span>
									</div>
								</div>
								<button type="button" class="text-button auction-refresh" aria-label="Refresh auction slots" :title="typeof run.refreshingAuction === 'boolean' ? 'Refresh auction slots' : 'Refresh requires the updated server'" :aria-busy="run.refreshingAuction || run.phase === 'checking-auction'" :disabled="!canRefresh" @click="$emit('refresh-auction')"><UiIcon name="refresh" /></button>
							</footer>
						</div>
					</details>
				</div>
				<ul v-if="auctionRows.length" id="sell-tracked-listings" class="info-popover auction-listings" popover aria-label="Tracked listings">
					<li v-for="row in auctionRows" :key="row.key">
						<strong>{{ row.count }} {{ row.name }}</strong>
						<span v-if="row.slots > 1" class="muted">{{ row.slots }} listings</span>
						<span v-if="row.price != null" class="auction-price">{{ money(row.price) }}</span>
					</li>
				</ul>
			</section>
			<div class="game-panel sell-inventory" :class="{ collapsed: !panel.inventoryOpen }">
				<button type="button" class="text-button inventory-toggle" aria-label="Inventory preview" :aria-expanded="panel.inventoryOpen" aria-controls="sell-inventory-preview" @click="toggleInventory">
					<span>Inventory</span><UiIcon name="expand" />
				</button>
				<div id="sell-inventory-preview" class="inventory-preview">
					<section v-if="container" class="sell-container" aria-label="Open container">
						<h2>{{ container.title }}</h2>
						<SlotGrid v-if="containerSlots.length" :items="containerSlots" :icons="icons" label="Container slots" layout disabled :tooltips="false" />
						<div v-if="container.buttons.length" class="sell-menu-buttons">
							<button v-for="button in container.buttons" :key="button.id" type="button" class="game-button" disabled>{{ button.label }}</button>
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
			<div class="sell-panels">
				<div class="directive-list">
					<header class="auction-column-header directive-header">
						<h3>Sell directives</h3>
						<button class="text-button info-button sell-info" type="button" popovertarget="sell-help" aria-label="How auto sell works" title="How auto sell works"><span class="info-symbol" aria-hidden="true">i</span></button>
						<span>{{ cards.length }}</span>
						<button type="button" class="text-button directive-toggle" aria-label="Toggle sell directives" :aria-expanded="panel.directivesOpen" aria-controls="sell-directives-content" @click="panel.directivesOpen = !panel.directivesOpen">
							<UiIcon name="expand" />
						</button>
					</header>
					<div v-show="panel.directivesOpen" id="sell-directives-content" class="auction-content">
						<p v-if="!cards.length" class="muted">No sell directives yet. Add an item to configure its price and auction slots.</p>
						<div class="directive-grid">
							<article v-for="{ item, stats, matching, active, icon, overCapacity } in cards" :key="item.id" class="dark-panel directive-card" :class="{ inactive: !item.enabled, active, waiting: run.running && item.enabled && stats?.phase === 'waiting' }" :aria-current="active ? 'true' : undefined">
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
										<dd :class="{ 'over-capacity': overCapacity }">{{ item.slots }}<span v-if="overCapacity"> (over capacity)</span></dd>
										<dt>Resell waits</dt><dd><template v-if="(item.relistThreshold ?? defaultRelistThreshold(item.slots)) === 1">1 sale</template><template v-else>{{ item.relistThreshold ?? defaultRelistThreshold(item.slots) }} sales</template></dd>
										<dt>Collect orders</dt>
										<dd v-if="!item.form.autoCollect">No</dd>
										<dd v-else-if="item.form.collectStackLimit === 0">Fill inventory</dd>
										<dd v-else-if="item.form.collectStackLimit === 1">1 slot</dd>
										<dd v-else>{{ item.form.collectStackLimit }} slots</dd>
									</dl>
										<button type="button" class="text-button compact-button directive-stats-button" :popovertarget="'directive-stats-' + item.id" :aria-label="'Stats for ' + item.selection.name">Stats</button>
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
									<p v-else-if="item.enabled && run.running && stats.phase === 'waiting'" class="directive-status sale-pending">
										<template v-if="(item.relistThreshold ?? defaultRelistThreshold(item.slots)) === 1">Waiting for an auction slot</template>
										<template v-else>Waiting for {{ item.relistThreshold ?? defaultRelistThreshold(item.slots) }} free slots</template>
									</p>
								</template>
								<footer class="directive-actions">
									<template v-if="panel.deleteDirectiveId === item.id">
										<button type="button" class="text-button compact-button" @click="panel.deleteDirectiveId = null">Cancel</button>
										<button type="button" class="game-button compact-button directive-confirm-delete" :aria-label="'Confirm delete ' + item.selection.name" :disabled="!canEditDirective(item) || editor.open" @click="deleteDirective(item.id)">Delete</button>
									</template>
									<template v-else>
										<button type="button" class="text-button compact-button directive-delete" :aria-label="'Delete ' + item.selection.name" :disabled="!canEditDirective(item) || editor.open" @click="panel.deleteDirectiveId = item.id">Delete</button>
										<button type="button" class="text-button compact-button" :aria-label="'Edit ' + item.selection.name" :disabled="!canEditDirective(item)" @click="openEditor(item)">Edit</button>
										<label class="directive-switch" :title="overCapacity ? 'Free auction slots before enabling this directive.' : undefined"><span v-if="item.enabled">Enabled</span><span v-else>Disabled</span><input type="checkbox" role="switch" :aria-label="'Enable ' + item.selection.name" :checked="item.enabled" :disabled="run.starting || (run.refreshingAuction && !run.running) || editor.open || overCapacity" @change="toggle(item, $event)"></label>
									</template>
								</footer>
								<div :id="'directive-stats-' + item.id" class="info-popover directive-stats" popover>
									<dl>
										<dt>Stacks listed</dt><dd>{{ stats?.listed ?? 0 }}</dd>
										<dt>Slots collected</dt><dd>{{ stats?.slotsCollected ?? 0 }}</dd>
										<dt>Total sold</dt><dd>{{ money(stats?.soldAmount ?? 0) }}</dd>
									</dl>
								</div>
							</article>
							<button type="button" class="text-button directive-add" :disabled="locked" :title="locked ? 'Stop auto sell or wait for the auction refresh to finish.' : undefined" @click="openEditor()">Add item to sell</button>
						</div>
						<footer v-if="locked && !editor.open" class="auction-footer">
							<span class="directive-disabled-note">Adding items is unavailable while auto sell is active or auction slots are refreshing.</span>
						</footer>
					</div>
				</div>
				<details class="sell-settings" :open="config.settingsOpen">
					<summary class="auction-column-header" @click.prevent="$emit('settings-toggle', !config.settingsOpen)">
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
								<input type="checkbox" :checked="config.settings.borrow" :disabled="locked || editor.open" @change="updateSettings('borrow', $event.target.checked)">
							</label>
							<label class="setting-row">
								<span>Check Your Items before each listing round</span>
								<input type="checkbox" :checked="config.settings.inspect" :disabled="locked || editor.open" @change="updateSettings('inspect', $event.target.checked)">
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
							<button type="button" class="text-button sell-delay-link" @click="$emit('open-control-panel')">Change sell delays in Control Panel</button>
						</footer>
					</div>
				</details>
			</div>
		</div>
		<dialog ref="editor-dialog" class="dark-panel sell-setup" aria-labelledby="sell-editor-title" @close="editor.open = false">
			<h2 v-if="editor.id" id="sell-editor-title">Edit sell directive</h2>
			<h2 v-else id="sell-editor-title">Add sell directive</h2>
			<section v-if="!selected" class="game-panel sell-picker" aria-label="Pick an item">
				<h3>Pick an item</h3>
				<SlotGrid :items="backpack" :icons="icons" label="Sell backpack" :disabled="editorLocked" :selected="selectedSlot" local-tooltip @select="select" />
				<div class="sell-hotbar"><SlotGrid :items="hotbar" :icons="icons" label="Sell hotbar" :disabled="editorLocked" :selected="selectedSlot" hotbar local-tooltip @select="select" /></div>
			</section>
			<form class="sell-form" @submit.prevent="saveDirective">
				<div class="sale-fields">
					<label for="sell-stack">Stack</label>
					<input id="sell-stack" type="number" min="1" :max="selected?.maxStackSize || 64" step="1" :disabled="editorLocked" :value="form.stackSize" @input="update('stackSize', $event.target.valueAsNumber)">
					<label for="sell-price">Price <span>$</span></label>
					<input id="sell-price" :value="form.price" placeholder="45k" autocomplete="off" :disabled="editorLocked" @input="update('price', $event.target.value)">
					<fieldset class="price-basis" :disabled="editorLocked">
						<legend class="sr-only">Price basis</legend>
						<label><input type="radio" name="price-basis" :checked="form.basis === 'before'" @change="update('basis', 'before')">Before tax</label>
						<label><input type="radio" name="price-basis" :checked="form.basis === 'after'" @change="update('basis', 'after')">After tax</label>
					</fieldset>
					<label for="sell-tax">Tax</label>
					<div class="tax-input"><input id="sell-tax" type="number" min="0" max="100" step="0.1" :value="form.tax" :disabled="editorLocked" @input="update('tax', $event.target.valueAsNumber)"><span>%</span></div>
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
					<section class="sell-section order-options">
						<div class="section-copy">
							<h2>Order collection</h2>
							<p class="muted">Keep selling when matching items are delivered to your orders.</p>
						</div>
						<label class="auto-collect"><input type="checkbox" :checked="form.autoCollect" :disabled="editorLocked" @change="update('autoCollect', $event.target.checked)">Collect delivered orders when sellable inventory runs out</label>
						<label v-if="form.autoCollect" class="collect-limit">Auto collect
							<select :value="form.collectStackLimit" :disabled="editorLocked" @change="update('collectStackLimit', Number($event.target.value))">
								<option v-for="slots in collectionSlotOptions" :key="slots" :value="slots">
									<template v-if="slots === 0">Fill inventory</template>
									<template v-else>{{ slots }} Slots</template>
								</option>
							</select>
						</label>
					</section>
				</div>
				<div class="directive-actions sell-section">
					<p v-if="!editor.id && !editor.enabled" class="slot-note warning-note">This directive will be saved disabled because all auction slots are currently in use.</p>
					<button type="button" class="game-button" @click="editorDialog.close()">Cancel</button>
					<button type="submit" class="game-button" :disabled="!canSave">Save directive</button>
				</div>
				<p v-if="duplicate" class="error sell-section">A directive already sells this item.</p>
			</form>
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
const emit = defineEmits(['start', 'stop', 'resume', 'toggle', 'settings-toggle', 'update:settings', 'update:directives', 'update:disabled-directive', 'open-control-panel', 'refresh-auction']);
const editorDialog = useTemplateRef('editor-dialog');
const inventoryPreferenceKey = `${__APP_SLUG_NAME__}:sell-inventory-open`;
let savedInventoryPreference = null;
try { savedInventoryPreference = localStorage.getItem(inventoryPreferenceKey); } catch { }
const defaultInventoryOpen = window.matchMedia('(min-width: 900px)').matches;
const panel = reactive({ inventoryOpen: savedInventoryPreference === null ? defaultInventoryOpen : savedInventoryPreference === 'true', directivesOpen: true, deleteDirectiveId: null });
const auctionTooltip = reactive({ item: null, left: 0, top: 0 });

function toggleInventory() {
	panel.inventoryOpen = !panel.inventoryOpen;
	try { localStorage.setItem(inventoryPreferenceKey, String(panel.inventoryOpen)); } catch { }
}
const editor = reactive({ open: false, id: null, enabled: true, selection: null, icon: '', slots: 1, relistThreshold: null, form: { ...defaultSellForm } });
const selected = computed(() => editor.selection);
const editorIcon = computed(() => selected.value ? directiveIcon(selected.value, editor.icon) : '');
const form = computed(() => editor.form);
const timingValid = computed(() => { try { validateSellTiming(props.run.timing); return true; } catch { return false; } });
const settingsValid = computed(() => { try { validateAuctionSlots(props.config.settings); return true; } catch { return false; } });
const allocated = computed(() => props.config.directives.reduce((total, item) => total + (item.enabled ? item.slots : 0), 0));
const slotLimit = computed(() => {
	const current = props.config.directives.find(item => item.id === editor.id);
	return Math.max(0, props.config.settings.total - allocated.value + (current?.enabled ? current.slots : 0));
});
const maxEditorSlots = computed(() => editor.enabled ? slotLimit.value : props.config.settings.total);
const editorSlots = computed(() => Number.isInteger(editor.slots) && editor.slots >= 1 && editor.slots <= maxEditorSlots.value ? editor.slots : 1);
const backpack = computed(() => props.state.inventory.filter(item => item.index >= 9 && item.index < 36));
const hotbar = computed(() => props.state.inventory.filter(item => item.index < 9));
const inventoryOpen = computed(() => Boolean(props.state.screen?.interactive && props.state.screen.inventory));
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
const locked = computed(() => props.run.running || props.run.starting || props.run.refreshingAuction);
function canEditDirective(item) {
	return !locked.value || Boolean(props.run.running && !props.run.starting && !props.run.refreshingAuction && item && !item.enabled && item.id !== props.run.activeDirectiveId);
}
const editorLocked = computed(() => !canEditDirective(props.config.directives.find(item => item.id === editor.id)));
const canRefresh = computed(() => props.canRefreshAuction && supported.value && !editor.open && !carried.value?.count && !props.run.refreshingAuction && props.run.phase !== 'checking-auction' && (props.run.running || settingsValid.value && timingValid.value));
const selectedSlot = computed(() => editor.open ? selected.value?.slot ?? selected.value?.index : -1);
const target = computed(() => selected.value ? { ...selected.value, count: form.value.stackSize } : null);
const matchingCount = computed(() => Number.isInteger(target.value?.count) && target.value.count > 0 ? countAuctionStacks(props.state.inventory, target.value) : 0);
const cards = computed(() => props.config.directives.map(item => {
	const previous = props.run.directives?.find(directive => directive.id === item.id);
	const stats = previous && sameAuctionItem(item.selection, previous.selection) ? props.run.directiveStatus?.[item.id] : undefined;
	const matching = props.run.running && stats ? stats.remaining : countAuctionStacks(props.state.inventory, { ...item.selection, count: item.form.stackSize });
	const overCapacity = !item.enabled && allocated.value + item.slots > props.config.settings.total;
	return { item, stats, matching, overCapacity, icon: directiveIcon(item.selection, item.icon), active: item.enabled && props.run.running && props.run.activeDirectiveId === item.id };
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
	&& cards.value.some(({ item, matching }) => item.enabled && (matching || item.form.autoCollect))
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
	emit('toggle', { id: item.id, enabled });
}
</script>
<style scoped>
.directive-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--sell-card-width)), 1fr)); gap: var(--gap-sm); }
.directive-card { display: flex; flex-direction: column; gap: var(--gap-sm); min-width: 0; padding: var(--gap-sm) var(--gap); }
.directive-card > .directive-actions { gap: var(--gap-xs); margin-top: auto; border-top: 1px solid var(--line); padding-top: var(--gap-xs); }
.directive-delete { color: var(--muted); }
.directive-details { display: flex; justify-content: space-between; align-items: center; gap: var(--gap-sm); }
.directive-stats { position-area: top span-right; position-try-fallbacks: flip-block, flip-inline; }
.directive-stats dl { display: grid; grid-template-columns: 1fr auto; gap: var(--gap-xs) var(--gap); margin: 0; }
.directive-delete:hover:not(:disabled) { color: var(--error); }
.directive-confirm-delete { background: var(--danger); }
.directive-card.active { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent); }
.directive-card.waiting { box-shadow: inset 0 0 0 var(--slot-edge) var(--accent-dim); }
.directive-card.inactive { background: var(--bg); }
.directive-card.inactive .directive-target, .directive-card.inactive .directive-totals > :not(.over-capacity), .directive-card.inactive .directive-price { opacity: var(--sell-disabled-opacity); }
.directive-header-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--gap-sm); }
.directive-card .directive-target { min-width: 0; border: 0; background: none; min-height: 0; padding: 0; }
.directive-item-icon { position: relative; display: grid; flex: none; }
.directive-stack-size { position: absolute; inset-inline-end: 0; inset-block-end: 0; color: var(--text); text-shadow: var(--count-shadow); font-size: var(--status-size); font-variant-numeric: tabular-nums; line-height: 1; }
.directive-target h3 { white-space: normal; overflow-wrap: anywhere; }
.directive-switch { display: flex; align-items: center; gap: var(--gap-xs); min-height: var(--touch); margin-inline-start: auto; font-size: var(--control-label-size); }
.directive-switch input { appearance: none; position: relative; inline-size: var(--touch); block-size: var(--gap-lg); min-height: 0; flex: none; margin: 0; padding: 0; border: var(--slot-edge) solid var(--dark-border); background: var(--input); box-shadow: inset 0 var(--slot-edge) var(--button-shadow); cursor: pointer; }
.directive-switch input::before { content: ''; position: absolute; inset-block-start: 50%; inset-inline-start: var(--gap-xs); inline-size: var(--gap); block-size: var(--gap); background: var(--button); box-shadow: inset var(--slot-edge) var(--slot-edge) var(--button-light), inset calc(-1 * var(--slot-edge)) calc(-1 * var(--slot-edge)) var(--button-shadow); transform: translateY(-50%); }
.directive-switch input:checked { border-color: var(--online); }
.directive-switch input:checked::before { inset-inline-start: auto; inset-inline-end: var(--gap-xs); background: var(--online); }
.directive-switch input:disabled { opacity: var(--sell-disabled-opacity); cursor: default; }
.directive-switch input:focus-visible { outline: var(--slot-edge) solid var(--accent); outline-offset: var(--radius-sm); }
.directive-target .directive-matching { font-size: var(--status-size); white-space: normal; }
.directive-matching strong { color: var(--text); }
.directive-price { display: grid; text-align: end; color: var(--muted); font-size: var(--control-label-size); white-space: nowrap; }
.directive-price strong { font-size: var(--gap-lg); font-variant-numeric: tabular-nums; line-height: 1; }
.directive-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.directive-status { font-size: var(--control-label-size); }
.sale-pending { color: var(--accent); }
.directive-completed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.sell-view .auction-panel { container-type: inline-size; display: grid; gap: var(--panel-gap); min-width: 0; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; }
.auction-body { display: grid; align-items: start; gap: var(--panel-gap); }
.auction-slots, .auction-activity, .directive-list, .sell-settings { min-width: 0; border: 1px solid var(--line); background: var(--dark-panel); }
.auction-column-header { display: flex; align-items: center; gap: var(--gap-sm); min-height: var(--touch); padding: var(--gap-sm); color: var(--muted); font-size: var(--status-size); list-style: none; cursor: pointer; }
.auction-column-header::-webkit-details-marker { display: none; }
.auction-column-header h3 { display: flex; align-items: center; gap: var(--gap-sm); margin: 0 auto 0 0; color: var(--text); font-size: var(--control-label-size); }
.auction-column-header h3 svg { color: var(--accent); }
.auction-column-header .run-badge { padding: 2px var(--gap-xs); border: 1px solid currentColor; border-radius: var(--radius-sm); font: var(--font-small); }
.auction-column-header .online { color: var(--online); }
.auction-column-header .header-stop, .auction-column-header .header-run-action { min-width: 5rem; min-height: var(--auction-control-size); padding: var(--gap-xs) var(--gap-sm); font-size: var(--nav-size); }
.auction-column-header > svg { flex: none; color: var(--muted); transition: transform .15s ease; }
details:not([open]) > .auction-column-header > svg { transform: rotate(-90deg); }
.auction-content { display: flex; flex-direction: column; gap: var(--gap-sm); border-top: 1px solid var(--line); padding: var(--gap-sm); }
details:not([open]) > .auction-content { display: none; }
details:not([open])::details-content { display: none; }
.auction-run-actions { display: flex; align-items: center; gap: var(--gap-xs); margin-inline-start: auto; }
.auction-run-actions .game-button, .auction-refresh { min-height: var(--auction-control-size); padding: var(--gap-xs); font-size: var(--nav-size); }
.auction-grid { display: grid; grid-template-columns: repeat(6, minmax(0, var(--auction-slot-size))); align-content: start; gap: var(--gap-xs); max-block-size: var(--auction-timeline-height); overflow-y: auto; overscroll-behavior-y: contain; list-style: none; padding: 0; margin: 0; }
.auction-tile { position: relative; display: grid; place-items: center; aspect-ratio: 1; border: 1px solid var(--line); border-radius: var(--radius-sm); cursor: help; }
.auction-tile:focus-visible { outline: var(--slot-edge) solid var(--accent); outline-offset: var(--slot-edge); z-index: 4; }
.auction-tooltip { position: fixed; z-index: var(--tooltip-layer); display: grid; gap: var(--gap-xs); min-inline-size: 9rem; max-inline-size: min(220px, 60vw); padding: var(--gap-sm); border: 1px solid var(--tooltip-border); background: var(--tooltip); box-shadow: var(--tooltip-shadow); color: var(--text); font-size: var(--status-size); line-height: 1.25; text-align: start; text-shadow: var(--count-shadow); white-space: normal; pointer-events: none; transform: translateX(-50%); }
.auction-tooltip strong { display: block; color: var(--white); font-size: var(--status-size); }
.auction-tooltip > span:not(.auction-tooltip-sold) { display: grid; grid-template-columns: 1fr auto; gap: var(--gap-md); }
.auction-tooltip b { color: var(--muted); font-weight: normal; }
.auction-tooltip-muted { color: var(--muted); }
.auction-tooltip-sold { color: var(--danger); }
.auction-tile.occupied { border-color: var(--accent); background: var(--bg); }
.auction-tile.sold { border-color: var(--danger); }
.auction-tile img { inline-size: var(--auction-slot-icon-size); block-size: var(--auction-slot-icon-size); max-inline-size: 100%; object-fit: contain; image-rendering: pixelated; filter: brightness(var(--auction-item-brightness)); }
.auction-tile svg { color: var(--accent); }
.auction-sold-badge { position: absolute; inset-block-start: 0; inset-inline-end: 0; inline-size: var(--auction-step-status-size); block-size: var(--auction-step-status-size); background: var(--danger); clip-path: polygon(100% 0, 0 0, 100% 100%); pointer-events: none; z-index: 3; }
.auction-stack-count { position: absolute; inset: auto var(--gap-xs) var(--radius-sm) auto; font: var(--font-small); font-weight: bold; text-shadow: var(--count-shadow); }
.auction-tile.available, .auction-tile.unavailable { background: var(--dark-border); }
.auction-tile.available { color: var(--online); border-color: currentColor; border-style: solid; background: var(--dark-border); }
.auction-tile.available.spare { color: var(--auction-spare-color); border-style: dotted; background: transparent; }
.auction-tile.available::after, .auction-tile.unavailable::after { content: ''; background: var(--line); block-size: var(--slot-edge); inline-size: var(--gap-xs); border-radius: var(--radius-sm); }
.auction-tile.available::after { background: currentColor; }
.auction-tile.available.spare::after { display: none; }
.auction-footer { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-xs); min-height: var(--auction-footer-height); margin-top: auto; border-top: 1px solid var(--line); padding-top: var(--gap-xs); }
.auction-counts { display: flex; flex-direction: column; align-items: flex-start; gap: var(--gap-xs); color: var(--muted); font-size: var(--status-size); min-height: 0; padding: var(--gap-xs); text-align: start; }
.auction-primary-counts { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); }
.auction-allocation { font-size: var(--status-size); }
.auction-counts strong { color: var(--text); font-variant-numeric: tabular-nums; }
.auction-uncertain, .auction-uncertain strong { color: var(--danger); }
.auction-listed-count { color: var(--accent) !important; }
.auction-available-count { color: var(--online) !important; }
.auction-refresh { margin-inline-start: auto; border: 1px solid var(--line); }
.auction-empty { padding-block: var(--gap-sm); font-size: var(--control-label-size); }
.auction-listings { list-style: none; }
.auction-listings li { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); padding-block: var(--gap-xs); overflow-wrap: anywhere; }
.auction-listings li + li { border-top: 1px solid var(--line); }
.auction-price { color: var(--price-listed); }
.current-directive { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-sm); align-content: start; }
.current-directive .sell-target { max-width: 100%; min-height: 0; border: 0; background: none; }
.sell-target img { image-rendering: pixelated; }
.sell-target svg { padding: var(--gap-xs); color: var(--muted); }
.current-directive .target-details > * { white-space: normal; overflow-wrap: anywhere; }
@container (min-width: 600px) {
	.auction-body { grid-template-columns: minmax(0, 8fr) minmax(0, 4fr); }
	.auction-body > details[open] { align-self: stretch; }
	.auction-body > details[open]::details-content { display: flex; flex-direction: column; block-size: calc(100% - var(--touch)); }
	.auction-body > details[open] .auction-content { flex: 1; }
	.auction-column-header { block-size: var(--touch); }
}
.settings-list { font-size: var(--control-label-size); }
.setting-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--gap-xs) var(--gap-sm); min-height: var(--touch); padding-block: var(--gap-sm); }
.setting-row + .setting-row { border-top: 1px solid var(--line); }
.setting-row input[type="number"] { inline-size: var(--tax-input-width); }
.setting-row input[type="checkbox"] { inline-size: auto; min-height: 0; margin: 0; }
.setting-note { font-size: var(--status-size); }
.setting-error { grid-column: 1 / -1; }
.hotbar-setting { display: flex; flex-wrap: wrap; justify-content: space-between; }
.hotbar-setting select { inline-size: auto; max-inline-size: 100%; }
.auto-collect { display: flex; align-items: center; gap: var(--gap-sm); }
.auto-collect input { width: auto; min-height: 0; }
.sell-section { grid-column: 1 / -1; display: grid; gap: var(--gap-sm); border-top: 1px solid var(--line); padding-top: var(--gap-sm); }
.sell-section.directive-actions { display: flex; justify-content: flex-end; }
.sell-section h2 { margin: 0; font-size: var(--control-label-size); }
.collect-limit { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); }
.sell-view { container: sell-view / inline-size; width: 100%; }
.sell-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); max-width: var(--sell-content-width); margin-inline: auto; }
.sell-panels { container-type: inline-size; display: grid; gap: var(--panel-gap); min-width: 0; }
@container sell-view (min-width: 900px) {
	.sell-layout { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); grid-template-rows: auto 1fr; grid-template-areas: 'auction inventory' 'panels inventory'; align-items: start; max-width: calc(var(--sell-content-width) + var(--sell-inventory-width) + var(--panel-gap)); }
	.auction-panel { grid-area: auction; }
	.sell-panels { grid-area: panels; }
	.sell-inventory { grid-area: inventory; align-self: start; }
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
.sell-options { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); }
.sell-options > .sell-section { grid-column: auto; min-width: 0; }
.listing-options { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); align-items: start; }
.section-copy { display: grid; gap: var(--gap-xs); }
.section-copy p { margin: 0; font-size: var(--control-label-size); }
.warning-note { max-width: 28ch; margin: 0 auto 0 0; color: var(--price-tax); font-size: var(--status-size); text-align: start; }
.listing-fields { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--gap-sm); }
.listing-fields label { display: flex; gap: var(--gap-sm); }
.listing-fields input[type="number"] { max-width: var(--tax-input-width); }
.listing-fields label[title] { cursor: help; }
.order-options { align-content: start; }
fieldset { display: flex; flex-wrap: wrap; gap: var(--gap); border: 0; padding: 0; margin: 0; font-size: var(--control-label-size); }
fieldset label { display: flex; align-items: center; gap: var(--gap-xs); }
fieldset input { width: auto; min-height: 0; }
.tax-input { display: flex; align-items: center; gap: var(--gap-sm); }
.tax-input input { max-width: var(--tax-input-width); }
.price-summary { display: grid; grid-template-columns: 1fr auto; gap: var(--gap-sm); margin: 0; color: var(--price-listed); }
dd { text-align: right; margin: 0; }
.tax { color: var(--price-tax); }
.final { color: var(--price-final); font-weight: bold; padding-top: var(--gap-sm); border-top: 1px solid var(--line); }
.target-picker { position: relative; min-width: 0; }
.target-picker-tooltip { display: none; position: absolute; z-index: 2; inset-block-start: 100%; inset-inline: 0; min-width: min(100%, var(--sell-inventory-width)); padding: var(--gap-sm); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--dark-panel); box-shadow: var(--tooltip-shadow); }
.target-picker:hover .target-picker-tooltip, .target-picker:focus-within .target-picker-tooltip { display: grid; gap: var(--gap-sm); }
.target-picker-tooltip h3 { margin: 0; font-size: var(--control-label-size); }
.sell-target { display: flex; gap: var(--gap-sm); align-items: center; min-height: calc(max(var(--touch), 2lh) + 2 * (var(--gap-sm) + var(--slot-edge))); padding: var(--gap-sm); border: var(--slot-edge) solid var(--line); background: var(--dark-panel); }
.sell-target img, .sell-target svg { width: var(--cursor-size); height: var(--cursor-size); flex: none; }
.target-details { min-width: 0; }
.target-details > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clear-target { flex: none; margin-inline-start: auto; padding-inline: var(--gap-xs); }
.clear-target svg { width: var(--icon-size); height: var(--icon-size); padding: 0; }
.sell-target p, .command-preview { font-size: var(--control-label-size); color: var(--muted); }
.command-preview { min-block-size: 1lh; margin-top: var(--gap-sm); opacity: .65; }
.command-preview code { color: var(--muted); }
.sell-status { flex-wrap: wrap; font-size: var(--control-label-size); }
.sell-phase { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--accent); }
.sale-wait { display: flex; align-items: center; gap: var(--gap-xs); }
.directive-totals { display: grid; grid-template-columns: auto auto; gap: 0 var(--gap-sm); margin: 0; color: var(--muted); font-size: var(--status-size); }
.directive-totals dd { color: var(--text); font-variant-numeric: tabular-nums; text-align: start; white-space: nowrap; }
.directive-totals .over-capacity { color: var(--error); white-space: normal; }
.sell-inventory { --inventory-toggle-space: calc(var(--touch) + var(--gap-xs)); position: relative; width: min(100%, var(--sell-inventory-width)); max-width: 100%; justify-self: center; padding: var(--gap-sm); overflow: hidden; }
.inventory-toggle { position: absolute; inset-block-start: var(--gap-sm); inset-inline-end: var(--gap-sm); z-index: 2; min-width: var(--touch); min-height: var(--cursor-size); padding: 0 var(--gap-xs); }
.sell-inventory.collapsed { padding-block: var(--radius-sm); }
.collapsed .inventory-toggle { position: static; width: 100%; min-height: var(--gap-lg); justify-content: space-between; padding-inline: var(--gap-xs); }
.inventory-toggle[aria-expanded='true'] svg { transform: rotate(180deg); }
.collapsed .inventory-preview { display: none; }
.inventory-preview > .inventory-heading:first-child, .sell-container > h2 { padding-inline-end: var(--inventory-toggle-space); }
.player-inventory.game-closed { opacity: .45; filter: saturate(.45); }
.sell-container > h2 { min-width: 0; overflow-wrap: anywhere; display: flex; align-items: center; min-height: var(--cursor-size); }
.directive-grid .directive-add { display: grid; place-items: center; min-height: var(--touch); padding: var(--gap); border: 1px dashed var(--line); border-radius: var(--radius-sm); }
.directive-header { cursor: default; }
.directive-header h3 { margin-inline-end: 0; }
.directive-header > span { margin-inline-start: auto; }
.directive-header .info-button, .directive-toggle { inline-size: var(--auction-control-size); block-size: var(--auction-control-size); flex: none; padding: 0; }
.directive-toggle[aria-expanded='false'] svg { transform: rotate(-90deg); }
.sell-delay-link { font-size: var(--status-size); }
.directive-disabled-note { color: var(--muted); font-size: var(--control-label-size); text-align: end; }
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
@container (max-width: 700px) { .sell-options { grid-template-columns: minmax(0, 1fr); } }
@container (max-width: 540px) {
	.sell-form { grid-template-columns: minmax(0, 1fr); }
	.listing-options { grid-template-columns: minmax(0, 1fr); }
	.sell-section.directive-actions { display: grid; grid-template-columns: auto auto; justify-content: end; }
	.warning-note { grid-column: 1 / -1; max-width: none; margin: 0; }
}
</style>
