<template>
	<div v-if="events.length || listed" ref="scrollport" class="activity-scroll" :class="{ scrolled: state.scrolled }" tabindex="0" role="region" aria-label="Auto Sell timeline" @scroll.passive="trackScroll">
		<ol class="activity-timeline" aria-label="Auto Sell activity">
			<li v-for="event in events" :key="event.id" :class="[event.kind, event.status]" :aria-current="event.status === 'working' ? 'step' : undefined">
				<UiIcon v-if="event.status === 'working' && countingDown" name="hourglass" class="step-hourglass" />
				<svg v-else-if="event.status === 'working'" class="step-spinner" viewBox="0 0 16 16" aria-hidden="true">
					<circle class="spinner-track" cx="8" cy="8" r="6" />
					<circle cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="62 38" stroke-linecap="round" />
				</svg>
				<span v-if="event.kind === 'inspect'">Check Your Items for auction slots</span>
				<span v-else-if="event.kind === 'inspect-containers'">Check nearby containers</span>
				<span v-else-if="event.kind === 'inventory-open'">Open inventory</span>
				<span v-else-if="event.kind === 'inventory-close'">Close inventory</span>
				<span v-else-if="event.kind === 'stage-hotbar'">Prepare hotbar</span>
				<span v-else-if="event.kind === 'listing-batch'">
					Listing <template v-if="event.progress">{{ event.progress.current }}/{{ event.progress.total }} &middot; </template>{{ event.count }} {{ event.name }} from hotbar
				</span>
				<span v-else-if="event.kind === 'collect'">
					<template v-if="event.progress?.count">Collect {{ event.progress.count }} {{ event.name }}</template>
					<template v-else-if="event.name">Collect {{ event.name }}</template>
					<template v-else>Collect delivered orders</template>
				</span>
				<span v-else-if="event.kind === 'refill-container'">
					<template v-if="event.progress?.count">Refill {{ event.progress.count }} {{ event.name }} from containers</template>
					<template v-else-if="event.name">Refill {{ event.name }} from containers</template>
					<template v-else>Refill from nearby containers</template>
				</span>
				<span v-else-if="event.kind === 'wait-slot'">Wait for auction slots</span>
				<span v-else-if="event.kind === 'relist-delay'">Wait for relist cooldown</span>
				<template v-else-if="event.kind === 'purchase'">
					<span v-if="event.count > 1">{{ event.count }} purchases received</span>
					<span v-else>Purchase received</span>
				</template>
				<span v-else-if="event.kind === 'run-complete'">Auto sell completed</span>
				<span v-else-if="event.kind === 'run-stopped'">Auto sell stopped</span>
				<span v-else-if="event.kind === 'run-error'">Auto sell stopped with an error</span>
				<small v-if="event.progress?.total && (event.kind === 'collect' || event.kind === 'refill-container' || event.kind === 'inspect-containers' || event.status === 'working' && event.kind !== 'listing-batch')" class="step-status">{{ event.progress.current }}/{{ event.progress.total }}</small>
				<small v-if="event.status === 'working' && event.kind === 'listing-batch'" class="step-status">
					<template v-if="event.progress?.phase === 'selecting'">Select hotbar slot {{ event.progress.slot + 1 }}</template>
					<template v-else-if="event.progress?.phase === 'listing'">Listing for ${{ formatAuctionPrice(event.price) }}</template>
					<template v-else-if="event.progress?.phase === 'awaiting'">Waiting for listing confirmation</template>
					<template v-else>Preparing to list</template>
				</small>
				<small v-else-if="event.status === 'working' && event.kind === 'stage-hotbar'" class="step-status">
					<template v-if="event.progress?.phase === 'combining'">Combine partial stacks <span v-if="event.progress.assembly">{{ event.progress.assembly.current }}/{{ event.progress.assembly.total }}</span></template>
					<template v-else-if="event.progress">Move stack to hotbar slot {{ event.progress.slot + 1 }}</template>
				</small>
				<small v-else-if="event.status === 'working' && event.kind === 'collect'" class="step-status">
					<template v-if="event.progress?.phase === 'orders-opening'">Opening orders</template>
					<template v-else-if="event.progress?.phase === 'orders-editing'">Opening order details</template>
					<template v-else-if="event.progress?.phase === 'orders-opening-collection'">Opening delivered items</template>
					<template v-else-if="event.progress?.phase === 'orders-taking'">Taking stack</template>
					<template v-else-if="event.progress?.phase === 'orders-storing'">Storing stack</template>
					<template v-else>Collecting</template>
				</small>
				<small v-else-if="event.status === 'working' && event.kind === 'refill-container'" class="step-status">
					<template v-if="event.progress?.phase === 'container-walking'">Walking to {{ event.progress.containerName || 'container' }}</template>
					<template v-else-if="event.progress?.phase === 'container-opening'">Opening {{ event.progress.containerName || 'container' }}</template>
					<template v-else-if="event.progress?.phase === 'container-taking'">Taking stack</template>
					<template v-else-if="event.progress?.phase === 'container-storing'">Storing stack</template>
					<template v-else>Refilling</template>
				</small>
				<small v-else-if="event.status === 'working' && event.kind === 'inspect-containers'" class="step-status">
					<template v-if="event.progress?.phase === 'container-walking'">Walking to {{ event.progress.name || 'container' }}</template>
					<template v-else-if="event.progress?.phase === 'container-opening'">Opening {{ event.progress.name || 'container' }}</template>
					<template v-else>Checking containers</template>
				</small>
				<small v-else-if="event.status === 'working' && !event.progress" class="step-status">In progress</small>
				<small v-else-if="event.status === 'queued'" class="step-status">Upcoming</small>
				<small v-else-if="event.status === 'skipped'" class="step-status">Skipped</small>
				<span v-else-if="event.status === 'completed' && event.kind !== 'purchase'" class="sr-only">Completed</span>
			</li>
			<li v-if="!events.length && listed">
				<span v-if="listed === 1">1 stack listed</span>
				<span v-else>{{ listed }} stacks listed</span>
			</li>
		</ol>
	</div>
</template>
<script setup>
import { computed, onMounted, onUnmounted, onUpdated, reactive, useTemplateRef } from 'vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, formatAuctionPrice, resolveCollectStackLimit } from '../../../shared/auction.js';

const props = defineProps({ activity: Array, directives: Array, slot: Number, listed: Number, countingDown: Boolean });
const collectionPhases = {
	'orders-open': 'orders-opening', 'orders-edit': 'orders-editing', 'orders-open-collection': 'orders-opening-collection',
	'orders-take': 'orders-taking', 'orders-store': 'orders-storing', 'orders-collected': 'orders-collected'
};
const events = computed(() => {
	const rows = [];
	let collection;
	let listing;
	const legacyListing = { 'open-inventory': 'preparing', pack: 'preparing', combine: 'preparing', select: 'selecting', list: 'listing' };
	// A sell run started before the gateway update can still publish separate collection events.
	for (const event of props.activity ?? []) {
		const listingPhase = legacyListing[event.kind];
		if (listingPhase) {
			if (event.status === 'queued' || event.status === 'skipped') continue;
			collection = null;
			const directive = props.directives?.find(item => item.id === event.directiveId);
			if (!directive) continue;
			if (!listing || listing.directiveId !== event.directiveId) {
				const { form, selection, slots } = directive;
				listing = {
					id: event.id, kind: 'listing-batch', directiveId: event.directiveId, status: event.status,
					name: selection.name, count: form.stackSize, price: calculateAuctionPrice(form.price, form.tax, form.basis).listed,
					progress: { current: 0, total: slots }
				};
				rows.push(listing);
			}
			listing.status = event.status;
			listing.progress.phase = listingPhase;
			listing.progress.slot = props.slot;
			if (event.kind === 'list' && event.status === 'completed') {
				listing.progress.current++;
				listing.progress.total = Math.max(listing.progress.current, listing.progress.total);
			}
			continue;
		}
		listing = null;
		const phase = collectionPhases[event.kind];
		if (!phase) {
			collection = null;
			const previous = rows.at(-1);
			if (event.kind === 'purchase' && previous?.kind === 'purchase') {
				rows[rows.length - 1] = { ...previous, count: (previous.count ?? 1) + (event.count ?? 1) };
			} else rows.push(event);
			continue;
		}
		if (!collection || collection.directiveId !== event.directiveId || event.kind === 'orders-open') {
			const directive = props.directives?.find(item => item.id === event.directiveId);
			collection = {
				id: event.id, kind: 'collect', directiveId: event.directiveId, name: directive?.selection.name ?? event.name,
				progress: { count: 0, current: 0, total: resolveCollectStackLimit(directive?.form.collectStackLimit, directive?.slots) }
			};
			rows.push(collection);
		}
		collection.status = event.status;
		collection.progress.phase = phase;
		if (event.kind === 'orders-collected') {
			collection.progress.current++;
			collection.progress.count += event.count;
		}
	}
	return rows;
});
const scrollport = useTemplateRef('scrollport');
const state = reactive({ scrolled: false });
let following = true;
let observed;
const resize = new ResizeObserver(syncScroll);

function trackScroll() {
	const element = scrollport.value;
	if (!element?.clientHeight) return;
	following = element.scrollHeight - element.clientHeight - element.scrollTop <= 2;
	state.scrolled = element.scrollTop > 0;
}

function syncScroll() {
	const element = scrollport.value;
	if (element !== observed) {
		resize.disconnect();
		if (element) resize.observe(element);
		observed = element;
	}
	if (!element?.clientHeight) return;
	if (following) element.scrollTop = element.scrollHeight;
	state.scrolled = element.scrollTop > 0;
}

onMounted(syncScroll);
onUpdated(syncScroll);
onUnmounted(() => resize.disconnect());
</script>
<style scoped>
.activity-scroll {
	max-block-size: var(--auction-timeline-height);
	overflow-y: auto;
	overscroll-behavior-y: contain;
	scrollbar-width: thin;
	scrollbar-color: #3a3a3a transparent;
}
.activity-scroll.scrolled { mask-image: linear-gradient(to bottom, transparent, black var(--gap-sm)); }
.activity-scroll:focus-visible { outline: var(--slot-edge) solid var(--accent); outline-offset: calc(-1 * var(--slot-edge)); }
.activity-timeline { list-style: none; position: relative; margin: 0; padding: 0 0 0 calc(var(--cursor-size) + var(--gap)); color: var(--text); font-size: var(--status-size); line-height: 1.35; }
.activity-timeline::before { content: ''; position: absolute; inset-block: 0; inset-inline-start: calc(var(--gap-sm) + var(--cursor-size) / 2); border-inline-start: var(--slot-edge) solid color-mix(in srgb, var(--line) 75%, transparent); }
.activity-timeline li { --step-color: var(--text); color: var(--step-color); display: flex; flex-wrap: wrap; align-content: center; align-items: center; column-gap: var(--gap-sm); position: relative; min-height: var(--auction-step-height); overflow-wrap: anywhere; }
.activity-timeline li::before, .step-spinner, .step-hourglass { --marker-size: var(--auction-step-size); position: absolute; inset-inline-start: calc(var(--gap-sm) - var(--gap) - (var(--cursor-size) + var(--marker-size) - var(--slot-edge)) / 2); top: 50%; transform: translateY(-50%); inline-size: var(--marker-size); block-size: var(--marker-size); border-radius: 50%; }
.activity-timeline li:not(.working)::before { content: ''; border: var(--slot-edge) solid currentColor; background: radial-gradient(circle, currentColor 25%, #151515 30%); }
.activity-timeline :is(.queued, .skipped)::before { background: #151515; }
.step-spinner, .step-hourglass { --marker-size: var(--auction-spinner-size); background: #151515; }
.step-spinner { fill: none; stroke: currentColor; stroke-width: var(--slot-edge); animation: activity-spin .8s linear infinite; }
.spinner-track { opacity: .25; }
.activity-timeline :is(.purchase, .run-complete) { --step-color: var(--online); }
.activity-timeline .inspect, .activity-timeline .inspect-containers { --step-color: var(--price-tax); }
.activity-timeline .listing-batch { --step-color: var(--price-listed); }
.activity-timeline .collect, .activity-timeline .refill-container { --step-color: var(--auction-collection-color); }
.activity-timeline :is(.wait-slot, .relist-delay) { --step-color: var(--accent); }
.activity-timeline .run-error { --step-color: var(--error); }
.activity-timeline :is(.queued, .skipped) { color: color-mix(in srgb, var(--step-color) 30%, var(--muted)); }
@keyframes activity-spin { to { transform: translateY(-50%) rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .step-spinner { animation-duration: 1.6s; } }
.step-status { color: var(--muted); font-size: var(--auction-step-status-size); }
</style>
