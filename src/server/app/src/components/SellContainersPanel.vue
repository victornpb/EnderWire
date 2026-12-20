<template>
	<details class="sell-containers" :open="open" @toggle="$emit('update:open', $event.target.open)">
		<summary class="auction-column-header">
			<h3><UiIcon name="inventory" />Nearby storage</h3>
			<span>{{ checkedCount }} / {{ containers.length }}</span>
			<UiIcon name="expand" />
		</summary>
		<div class="auction-content">
			<div class="containers-toolbar">
				<div class="containers-bulk-group" role="group" aria-label="Bulk container selection">
					<button type="button" class="sell-btn sell-btn-sm" :disabled="selectionDisabled || !containers.length || checkedCount === containers.length" @click="setAll(true)">Enable all</button>
					<button type="button" class="sell-btn sell-btn-sm" :disabled="selectionDisabled || !checkedCount" @click="setAll(false)">Disable all</button>
				</div>
				<button type="button" class="sell-btn sell-btn-sm containers-check-btn" :class="{ spinning: refreshing }" aria-label="Check all containers" title="Walk to all checked containers and rescan their contents" :aria-busy="refreshing" :disabled="!canRefresh || !checkedCount" @click="$emit('refresh')"><UiIcon name="refresh" /><span>Check all</span></button>
			</div>

			<p v-if="!supported" class="muted container-empty-note">Update the EnderWire mod to discover and refill from nearby containers.</p>
			<p v-else-if="!containers.length" class="muted container-empty-note">No chests, shulker boxes, or barrels found within {{ radius }} blocks.</p>

			<fieldset v-if="showSelectionList && supported && containers.length" class="nearby-selection" :disabled="selectionDisabled">
				<legend>Use for material collection and storage</legend>
				<label v-for="entry in containers" :key="entry.key">
					<input type="checkbox" :checked="entry.enabled" @change="toggleEnabled(entry, $event.target.checked)">
					<span>{{ entry.label || entry.name }} <small class="muted">({{ entry.x }}, {{ entry.y }}, {{ entry.z }})</small></span>
				</label>
			</fieldset>

			<!-- Simplified Interactive 3D Viewport -->
			<div v-if="supported && (containers.length || showSelectionList)" class="viewport-3d-shell">
				<div class="viewport-hud">
					<div class="viewport-toggles">
						<button type="button" class="vp-btn" :class="{ active: followView }" :aria-pressed="followView" title="Keep 3D camera synced to your Minecraft facing direction" @click="toggleFollowView">Match view</button>
						<button type="button" class="vp-btn" :class="{ active: lockPlayer }" :aria-pressed="lockPlayer" title="Lock 3D camera center on your player" @click="lockPlayer = !lockPlayer">Center player</button>
					</div>
					<div class="viewport-zoom-group" role="group" aria-label="Viewport zoom and reset">
						<button type="button" class="vp-btn" title="Reset view and zoom to fit" @click="resetView">Fit</button>
						<button type="button" class="vp-btn vp-icon" title="Zoom out" @click="adjustZoom(1 / 1.2)">&minus;</button>
						<button type="button" class="vp-btn vp-icon" title="Zoom in" @click="adjustZoom(1.2)">+</button>
					</div>
				</div>
				<div v-if="hoveredEntry" class="viewport-hover-bar" aria-live="polite">
					<div class="hover-top">
						<strong>{{ hoveredEntry.label || hoveredEntry.name }}</strong>
						<span class="muted">{{ hoveredEntry.distance.toFixed(1) }}m<template v-if="coordsText(hoveredEntry)"> &middot; {{ coordsText(hoveredEntry) }}</template></span>
						<span v-if="hoveredEntry.key === activeKey" class="hover-pill active">Interacting</span>
						<span v-else-if="hoveredEntry.unreachable" class="hover-pill err">Unreachable</span>
						<span v-else-if="!hoveredEntry.scanned" class="hover-pill unk">Unknown</span>
						<span v-else-if="hoveredEntry.enabled" class="hover-pill on">Checked</span>
					</div>
					<div class="hover-summary">
						<span v-if="!hoveredEntry.scanned" class="hover-unknown">Contents unknown (?) &mdash; click to inspect</span>
						<span v-else-if="!hoveredEntry.items.length" class="muted">Empty</span>
						<span v-else class="hover-items">{{ formatHoverSummary(hoveredEntry.items) }}</span>
					</div>
				</div>

				<svg
					class="viewport-3d"
					:class="{ dragging: drag.active }"
					viewBox="0 0 520 520"
					role="img"
					aria-label="Interactive 3D view of nearby containers"
					@pointerdown="onPointerDown"
					@pointermove="onPointerMove"
					@pointerup="onPointerUp"
					@pointercancel="onPointerUp"
					@wheel="onWheel"
				>
					<!-- Floor grid matching configured max radius -->
					<g class="floor-grid">
						<line v-for="(seg, idx) in floorLines" :key="'fl-' + idx" :x1="seg.x1" :y1="seg.y1" :x2="seg.x2" :y2="seg.y2" :class="{ axis: seg.axis, border: seg.border }" />
						<polygon v-if="radiusRingPoints" :points="radiusRingPoints" class="radius-ring-3d" />
					</g>
					<!-- Compass markers on floor edges -->
					<text v-for="c in compassMarkers" :key="c.label" :x="c.x" :y="c.y" text-anchor="middle" class="compass-3d">{{ c.label }}</text>

					<g v-if="buildMarker" :transform="`translate(${buildMarker.sx} ${buildMarker.sy})`">
						<circle r="5" class="build-target-marker" />
						<text x="9" y="3" class="build-target-label">Build target</text>
					</g>

					<!-- Depth-sorted 3D items (player + containers) -->
					<template v-for="item in sceneItems" :key="item.id">
						<!-- 3D Player Dummy Model -->
						<g v-if="item.kind === 'player'" class="player-3d">
							<polygon :points="item.conePoints" class="player-cone" />
							<polygon :points="item.ringPoints" class="player-ring" />
							<polygon
								v-for="(face, fIdx) in item.faces"
								:key="'p-' + fIdx"
								:points="face.points"
								:fill="face.fill"
								class="player-face"
							/>
							<circle v-for="(eye, eIdx) in item.eyes" :key="'eye-' + eIdx" :cx="eye.sx" :cy="eye.sy" r="1.35" class="player-eye" />
						</g>

						<!-- Container 3D prism -->
						<g
							v-else
							class="cube-3d"
							:class="{
								enabled: item.entry.enabled,
								active: activeKey === item.entry.key,
								unknown: !item.entry.scanned,
								hovered: hoveredKey === item.entry.key,
								selected: selectedKey === item.entry.key,
								unreachable: item.entry.unreachable
							}"
							tabindex="0"
							role="button"
							:aria-label="entryTooltip(item.entry)"
							@pointerenter="hoveredKey = item.entry.key"
							@pointerleave="hoveredKey === item.entry.key && (hoveredKey = null)"
							@click.stop="onBlockClick($event, item.entry)"
							@keydown.enter.prevent="openInspector(item.entry, $event.currentTarget)"
							@keydown.space.prevent="openInspector(item.entry, $event.currentTarget)"
						>
							<title>{{ entryTooltip(item.entry) }}</title>
							<polygon
								v-for="(face, fIdx) in item.faces"
								:key="fIdx"
								:points="face.points"
								:fill="face.fill"
								class="cube-face"
							/>
							<!-- Content / status badge centered on block -->
							<g v-if="item.badge" :transform="`translate(${item.cx}, ${item.cy})`" class="cube-badge-group">
								<rect :x="-item.badge.w / 2" y="-7.5" :width="item.badge.w" height="15" rx="3" :class="['cube-badge-bg', item.badge.cls]" />
								<text y="3.5" text-anchor="middle" :class="['cube-badge-text', item.badge.cls]">{{ item.badge.text }}</text>
							</g>
							<text v-if="item.entry.label" :x="item.cx" :y="item.cy + 16" text-anchor="middle" class="cube-label-3d">{{ item.entry.label.slice(0, 12) }}</text>
						</g>
					</template>

					<!-- Interacting container outline, live walking path & aim beam rendered above all containers and badges -->
					<g v-if="activeSceneItem" class="active-outline-3d">
						<polygon
							v-for="(face, fIdx) in activeSceneItem.faces"
							:key="'ao-halo-' + fIdx"
							:points="face.points"
							class="active-outline-halo"
						/>
						<polygon
							v-for="(face, fIdx) in activeSceneItem.faces"
							:key="'ao-' + fIdx"
							:points="face.points"
							class="active-outline-edge"
						/>
					</g>
					<g v-if="livePathPoints" class="live-path-3d">
						<polyline :points="livePathPoints" class="path-line-glow" />
						<polyline :points="livePathPoints" class="path-line-casing" />
						<polyline :points="livePathPoints" class="path-line" />
						<circle
							v-for="(pt, pIdx) in livePathDots.slice(1)"
							:key="'wp-' + pIdx"
							:cx="pt.sx"
							:cy="pt.sy"
							:r="pIdx === livePathDots.length - 2 ? 4.2 : 2.6"
							:class="pIdx === livePathDots.length - 2 ? 'path-dest' : 'path-dot'"
						/>
					</g>
					<g v-if="activeAimLine" class="aim-line-group">
						<line :x1="activeAimLine.x1" :y1="activeAimLine.y1" :x2="activeAimLine.x2" :y2="activeAimLine.y2" class="aim-line-casing" />
						<line :x1="activeAimLine.x1" :y1="activeAimLine.y1" :x2="activeAimLine.x2" :y2="activeAimLine.y2" class="aim-line-3d" />
					</g>
				</svg>

				<div class="viewport-legend">
					<span><i class="leg-box enabled"></i>Checked</span>
					<span><i class="leg-box unknown"></i>Unknown (?)</span>
					<span><i class="leg-box stock"></i>Has stock</span>
					<span v-if="activeKey"><i class="leg-box active"></i>Target</span>
					<div class="leg-right">
						<span v-if="playerCoordsText" class="muted">{{ playerCoordsText }}</span>
						<button type="button" class="containers-help-btn" popovertarget="containers-view-help" aria-label="3D view controls" title="Controls">?</button>
					</div>
				</div>
				<div id="containers-view-help" class="containers-help-popover" popover role="note" aria-label="3D view controls" data-local-keys>
					<div class="containers-help-title">Controls</div>
					<dl class="containers-help-list">
						<dt>Drag</dt><dd>Orbit camera</dd>
						<dt>Shift + Scroll</dt><dd>Zoom in / out</dd>
						<dt>Click</dt><dd>Inspect container</dd>
						<dt>Shift + Click</dt><dd>Toggle collecting</dd>
					</dl>
				</div>
			</div>

			<!-- Container Details Popover (Desktop) / Modal (Mobile) -->
			<section
				ref="inspectorPopover"
				class="storage-popover"
				:class="{ ignored: selectedEntry && !selectedEntry.enabled, active: selectedEntry?.key === activeKey }"
				popover
				role="dialog"
				aria-label="Container details"
				data-local-keys
				@toggle="onInspectorToggle"
			>
				<template v-if="selectedEntry">
					<header class="storage-card-head">
						<div class="storage-title-row">
							<span class="storage-swatch" :style="{ background: selectedEntry.fill }" aria-hidden="true"></span>
							<form v-if="editingLabel" class="storage-rename-form" @submit.prevent="commitLabel" @pointerdown.stop @click.stop>
								<input
									ref="labelInputRef"
									v-model="labelDraft"
									type="text"
									maxlength="40"
									:placeholder="selectedEntry.name"
									aria-label="Container label"
									@keydown.escape.stop.prevent="editingLabel = false"
									@blur="commitLabel"
								>
							</form>
							<button v-else type="button" class="storage-title-btn" title="Click to rename" @pointerdown.stop @click.stop="startRename">
								<span>{{ selectedEntry.label || selectedEntry.name }}</span>
								<svg class="rename-pen" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.8 1.9a1.5 1.5 0 0 1 2.1 2.1l-7.9 7.9-3.1.8.8-3.1 8.1-7.7Zm1.1 1.1a.4.4 0 0 0-.6 0L4.8 10.5l-.4 1.4 1.4-.4 7.5-7.5a.4.4 0 0 0 0-.6Z"/></svg>
							</button>
							<span v-if="selectedEntry.label && !editingLabel" class="storage-type-tag muted">{{ selectedEntry.name }}</span>
						</div>
						<div class="storage-head-right">
							<div class="storage-mode-toggle" role="group" aria-label="Container collection mode" @pointerdown.stop>
								<button type="button" class="storage-mode-btn ignore" :class="{ active: !selectedEntry.enabled }" :aria-pressed="!selectedEntry.enabled" @click="toggleEnabled(selectedEntry, false)">Ignore</button>
								<button type="button" class="storage-mode-btn collect" :class="{ active: selectedEntry.enabled }" :aria-pressed="selectedEntry.enabled" @click="toggleEnabled(selectedEntry, true)">Collect</button>
							</div>
							<button type="button" class="storage-close" aria-label="Close container details" @click="closeInspector"><UiIcon name="close" /></button>
						</div>
					</header>

					<p v-if="selectedEntry.unreachable" class="storage-error error">{{ selectedEntry.unreachableReason || 'Could not reach or open on last attempt' }}</p>

					<div class="storage-body">
						<div v-if="!selectedEntry.scanned" class="storage-state storage-state-unknown">
							<span class="storage-state-icon unknown" aria-hidden="true">?</span>
							<div class="storage-state-copy">
								<strong>Contents unknown</strong>
								<span class="muted">Click Check now to inspect this container.</span>
							</div>
						</div>
						<div v-else-if="!selectedItems.length" class="storage-empty-box">
							<strong>Empty container</strong>
							<span class="muted">No items inside when last checked.</span>
						</div>
						<ul v-else class="storage-slots" aria-label="Container contents" @pointerleave="hideSlotTooltip()">
							<li
								v-for="(item, idx) in selectedItems"
								:key="idx"
								class="storage-slot"
								:class="{ matching: item.matching }"
								tabindex="0"
								:aria-label="slotAriaLabel(item)"
								@pointerenter="showSlotTooltip($event, item)"
								@pointerleave="hideSlotTooltip()"
								@focus="showSlotTooltip($event, item)"
								@blur="hideSlotTooltip()"
							>
								<img v-if="itemIcon(item)" :src="itemIcon(item)" alt="">
								<UiIcon v-else name="inventory" aria-hidden="true" />
								<span class="slot-count">{{ item.count }}</span>
							</li>
						</ul>
					</div>

					<div v-if="selectedEntry.scanned && selectedEntry.totalItems > 0" class="storage-stats">
						<span class="storage-stat-items">
							<strong>{{ compactNum(selectedEntry.totalItems) }}</strong> <span class="muted">items</span><template v-if="selectedEntry.matchingTotal > 0"> <span class="muted">&middot;</span> <span class="stat-match">{{ selectedEntry.matchingTotal === selectedEntry.totalItems ? 'all matching' : `${compactNum(selectedEntry.matchingTotal)} matching` }}</span></template>
						</span>
						<span v-if="selectedMatchedValue > 0" class="storage-stat-value">$ {{ compactMoney(selectedMatchedValue) }}</span>
					</div>

					<footer class="storage-actions">
						<div class="storage-meta-foot muted">
							<span>{{ (selectedEntry.distance ?? 0).toFixed(1) }}m<template v-if="coordsText(selectedEntry)"> &middot; {{ coordsText(selectedEntry) }}</template></span>
							<span><template v-if="selectedEntry.checkedAt">Checked {{ formatCheckedAt(selectedEntry.checkedAt) }}</template><template v-else>Not checked</template></span>
						</div>
						<button
							v-if="selectedEntry.key === activeKey"
							type="button"
							class="sell-btn sell-btn-sm storage-interacting-btn"
							disabled
						>
							<UiIcon name="refresh" class="spin" />Interacting
						</button>
						<button
							v-else
							type="button"
							class="sell-btn sell-btn-sm"
							:class="{ 'sell-btn-accent': !selectedEntry.scanned || selectedEntry.unreachable }"
							:disabled="!canRefresh"
							@click="$emit('refresh', [selectedEntry.key])"
						>
							<UiIcon name="refresh" />Check now
						</button>
					</footer>

					<div
						v-if="slotTooltip.item"
						ref="slotTooltipRef"
						class="storage-slot-tooltip"
						role="tooltip"
						:style="{ left: slotTooltip.left + 'px', top: slotTooltip.top + 'px', visibility: slotTooltip.ready ? 'visible' : 'hidden' }"
					>
						<strong>{{ slotTooltip.item.name }}</strong>
						<span class="muted">{{ formatSlotCount(slotTooltip.item) }}</span>
						<span v-if="slotTooltip.item.sellValue > 0" class="tooltip-price">$ {{ compactMoney(slotTooltip.item.sellValue) }}</span>
						<div v-if="isShulkerBoxItem(slotTooltip.item)" class="tooltip-shulker-contents">
							<template v-if="slotTooltip.item.contents?.length">
								<div v-for="(inner, iIdx) in slotTooltip.item.contents" :key="iIdx" class="tooltip-shulker-row" :class="{ matching: matchesAnyDirective(inner) }">
									<img v-if="itemIcon(inner)" :src="itemIcon(inner)" alt="">
									<span class="tooltip-shulker-name">{{ inner.name }}</span>
									<span class="tooltip-shulker-qty">&times;{{ inner.count }}</span>
								</div>
							</template>
							<span v-else-if="shulkerFallbackLines(slotTooltip.item).length" class="muted">{{ shulkerFallbackLines(slotTooltip.item).join(' · ') }}</span>
							<span v-else class="muted">Empty shulker</span>
						</div>
					</div>
				</template>
			</section>

			<p v-if="error" class="error container-error-note">{{ error }}</p>
		</div>
	</details>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';
import { calculateAuctionPrice, sameAuctionItem } from '../../../shared/auction.js';
import { isShulkerBoxItem, shulkerContainsTarget } from '../../../shared/containers.js';

const props = defineProps({
	open: Boolean,
	showSelectionList: Boolean,
	selectionDisabled: Boolean,
	buildTarget: { type: Object, default: null },
	supported: Boolean,
	containers: { type: Array, required: true },
	player: { type: Object, required: true },
	icons: { type: Object, required: true },
	directives: { type: Array, default: () => [] },
	radius: { type: Number, default: 16 },
	refreshing: Boolean,
	canRefresh: Boolean,
	activeKey: { type: String, default: null },
	activePath: { type: Array, default: null },
	error: { type: String, default: '' }
});

const emit = defineEmits(['update:open', 'update:containers', 'refresh']);

const showCoordsKey = `${__APP_SLUG_NAME__}:show-preview-coords`;
const coordsModeKey = `${__APP_SLUG_NAME__}:redact-coordinates`;
const privacy = reactive({ showCoords: false, coordsMode: 'all' });

function syncPrivacy() {
	try {
		privacy.showCoords = localStorage.getItem(showCoordsKey) === 'true';
		const mode = localStorage.getItem(coordsModeKey);
		privacy.coordsMode = mode === 'height' ? 'height' : 'all';
	} catch { }
}
syncPrivacy();
onMounted(() => {
	window.addEventListener('storage', syncPrivacy);
	window.addEventListener('focus', syncPrivacy);
	window.addEventListener('resize', repositionInspector);
	window.addEventListener('scroll', repositionInspector, true);
});
onUnmounted(() => {
	window.removeEventListener('storage', syncPrivacy);
	window.removeEventListener('focus', syncPrivacy);
	window.removeEventListener('resize', repositionInspector);
	window.removeEventListener('scroll', repositionInspector, true);
});

function coordsText(entry) {
	if (!privacy.showCoords || !entry) return '';
	if (privacy.coordsMode === 'height') return `Y ${Math.floor(entry.y)}`;
	return `${Math.floor(entry.x)}, ${Math.floor(entry.y)}, ${Math.floor(entry.z)}`;
}

const playerCoordsText = computed(() => coordsText(props.player));

function formatHoverSummary(items) {
	const top = items.slice(0, 3).map(item => `${compactNum(item.count)} ${item.name}`);
	if (items.length > 3) top.push(`+${items.length - 3} more`);
	return top.join(', ');
}

const VIEW_PREFS_KEY = `${__APP_SLUG_NAME__}:sell-containers-view`;
const DEFAULT_ZOOM = Number((1.2 ** 5).toFixed(2));
function loadViewPrefs() {
	try {
		const saved = JSON.parse(localStorage.getItem(VIEW_PREFS_KEY) || 'null');
		if (saved && typeof saved === 'object') {
			return {
				followView: typeof saved.followView === 'boolean' ? saved.followView : false,
				lockPlayer: typeof saved.lockPlayer === 'boolean' ? saved.lockPlayer : false,
				zoom: Number.isFinite(saved.zoom) && saved.zoom >= 0.35 && saved.zoom <= 8.0 ? saved.zoom : DEFAULT_ZOOM
			};
		}
	} catch { }
	return { followView: false, lockPlayer: false, zoom: DEFAULT_ZOOM };
}
const initialViewPrefs = loadViewPrefs();

const selectedKey = ref(null);
const hoveredKey = ref(null);
const followView = ref(initialViewPrefs.followView);
const lockPlayer = ref(initialViewPrefs.lockPlayer);
const labelDraft = ref('');
const editingLabel = ref(false);
const labelInputRef = ref(null);
const inspectorPopover = ref(null);
const mobilePopoverQuery = typeof matchMedia === 'function' ? matchMedia('(max-width: 640px), (pointer: coarse)') : null;
let anchorRect = null;
let dismissedKey = null;
const slotTooltip = reactive({ item: null, left: 0, top: 0, ready: false });
const slotTooltipRef = ref(null);
const camera = reactive({ yaw: 35, pitch: 28, zoom: initialViewPrefs.zoom, initialized: false });
function saveViewPrefs() {
	try {
		localStorage.setItem(VIEW_PREFS_KEY, JSON.stringify({
			followView: followView.value,
			lockPlayer: lockPlayer.value,
			zoom: camera.zoom
		}));
	} catch { }
}
watch([followView, lockPlayer, () => camera.zoom], saveViewPrefs);
const drag = reactive({ active: false, moved: false, captured: false, pointerId: null, startX: 0, startY: 0, startYaw: 0, startPitch: 0 });

const SHULKER_COLORS = {
	white: '#d8dde0', orange: '#e08030', magenta: '#c54ec2', light_blue: '#5da9e0',
	yellow: '#e6c543', lime: '#7cc440', pink: '#e38ab0', gray: '#60666c',
	light_gray: '#9ea3a8', cyan: '#2d939c', purple: '#9352c9', blue: '#4269c9',
	brown: '#8a5d3b', green: '#5a8236', red: '#c4423b', black: '#3b3b44'
};

function containerFill(entry) {
	if (entry.kind === 'ender_chest') return '#1c5c5c';
	if (entry.kind === 'shulker') {
		const id = (entry.blockId || '').replace(/^minecraft:/, '');
		for (const [color, hex] of Object.entries(SHULKER_COLORS)) {
			if (id.startsWith(color + '_')) return hex;
		}
		return '#9b6bc7';
	}
	if (entry.kind === 'barrel') return '#8d6442';
	return '#c5903c';
}

function shadeHex(hex, factor) {
	const clean = hex.replace('#', '');
	const num = parseInt(clean, 16);
	const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
	const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
	const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
	return `rgb(${r}, ${g}, ${b})`;
}

function matchingDirective(item) {
	let fallback = null;
	for (const d of props.directives) {
		if (d.selection && sameAuctionItem(item, d.selection)) {
			if (d.enabled !== false) return d;
			fallback ??= d;
		}
	}
	return fallback;
}

function matchesAnyDirective(item) {
	if (matchingDirective(item)) return true;
	if (isShulkerBoxItem(item)) {
		return props.directives.some(d => d.selection && shulkerContainsTarget(item, d.selection));
	}
	return false;
}

function shulkerFallbackLines(item) {
	if (!Array.isArray(item?.tooltip) || item.tooltip.length <= 1) return [];
	return item.tooltip.slice(1).filter(line => line && !/^~\$/.test(line.trim()) && !/left shift/i.test(line));
}

function directiveSellValue(item, directive = matchingDirective(item)) {
	if (!directive?.form || !item?.count) return 0;
	try {
		const { listed } = calculateAuctionPrice(directive.form.price, directive.form.tax, directive.form.basis);
		const stackSize = Math.max(1, Number(directive.form.stackSize) || 1);
		return (item.count / stackSize) * listed;
	} catch {
		return 0;
	}
}

const compactMoneyFormatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
function compactMoney(value) {
	return compactMoneyFormatter.format(value).toLowerCase();
}

function itemIcon(item) {
	if (!item) return '';
	if (props.icons[item.iconKey]) return props.icons[item.iconKey];
	const directive = props.directives.find(d => d.selection && sameAuctionItem(item, d.selection));
	return directive?.icon || '';
}

function compactNum(n) {
	if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
	return String(n);
}

function snapToPlayer() {
	camera.yaw = (Number(props.player?.yaw) || 0) + 180;
	camera.pitch = 26;
}

function toggleFollowView() {
	followView.value = !followView.value;
	if (followView.value) snapToPlayer();
}

function resetView() {
	camera.zoom = 1;
	if (followView.value) snapToPlayer();
	else {
		camera.yaw = 35;
		camera.pitch = 28;
	}
}

watch(() => props.open, isOpen => {
	if (isOpen && !camera.initialized) {
		camera.initialized = true;
		if (followView.value) snapToPlayer();
	}
	if (!isOpen) closeInspector();
}, { immediate: true });

watch(() => props.player?.yaw, yaw => {
	if (followView.value && !drag.active && Number.isFinite(yaw)) {
		camera.yaw = yaw + 180;
	}
});

const playerY = computed(() => Math.floor(props.player?.y ?? 0));

const enriched = computed(() => props.containers.map(entry => {
	const dx = Math.round(entry.aimX - props.player.x);
	const dy = Math.round(entry.y - playerY.value);
	const dz = Math.round(entry.aimZ - props.player.z);
	const verbose = [];
	if (dz !== 0) verbose.push(`${Math.abs(dz)} ${dz < 0 ? 'North' : 'South'}`);
	if (dx !== 0) verbose.push(`${Math.abs(dx)} ${dx > 0 ? 'East' : 'West'}`);
	if (dy !== 0) verbose.push(`${Math.abs(dy)} ${dy > 0 ? 'above' : 'below'}`);
	const relVerbose = (verbose.length ? verbose.join(', ') : 'right beside you') + ` (${entry.distance.toFixed(1)}m)`;
	let matchingTotal = 0;
	let totalItems = 0;
	for (const item of entry.items ?? []) {
		totalItems += item.count;
		if (matchesAnyDirective(item)) matchingTotal += item.count;
	}
	return { ...entry, dy, relVerbose, fill: containerFill(entry), matchingTotal, totalItems };
}));

const checkedCount = computed(() => props.containers.filter(c => c.enabled).length);
const selectedEntry = computed(() => enriched.value.find(c => c.key === selectedKey.value) ?? null);
const selectedItems = computed(() => {
	const items = selectedEntry.value?.items ?? [];
	const matching = [];
	const rest = [];
	for (const item of items) {
		const directive = matchingDirective(item);
		const enrichedItem = {
			...item,
			matching: Boolean(directive),
			sellValue: directive ? directiveSellValue(item, directive) : 0
		};
		if (enrichedItem.matching) matching.push(enrichedItem);
		else rest.push(enrichedItem);
	}
	return [...matching, ...rest];
});
const selectedMatchedValue = computed(() => selectedItems.value.reduce((sum, item) => sum + item.sellValue, 0));

function formatSlotCount(item) {
	const countText = `${item.count.toLocaleString()} ${item.count === 1 ? 'item' : 'items'}`;
	if (item.maxStackSize > 1 && item.count >= item.maxStackSize) {
		const stacks = Math.floor(item.count / item.maxStackSize);
		return `${stacks.toLocaleString()} ${stacks === 1 ? 'stack' : 'stacks'} (${countText})`;
	}
	return countText;
}

function slotAriaLabel(item) {
	const parts = [`${item.name}: ${formatSlotCount(item)}`];
	if (item.sellValue > 0) parts.push(`$${compactMoney(item.sellValue)}`);
	return parts.join(', ');
}

async function showSlotTooltip(event, item) {
	const rect = event.currentTarget.getBoundingClientRect();
	slotTooltip.item = item;
	slotTooltip.ready = false;
	await nextTick();
	const el = slotTooltipRef.value;
	if (!el || !slotTooltip.item) return;
	const margin = 8;
	const gap = 8;
	const vw = document.documentElement.clientWidth;
	const vh = document.documentElement.clientHeight;
	const width = el.offsetWidth;
	const height = el.offsetHeight;
	let left = rect.left + (rect.width - width) / 2;
	left = Math.max(margin, Math.min(vw - width - margin, Math.round(left)));
	let top = rect.top - height - gap;
	if (top < margin) top = rect.bottom + gap;
	top = Math.max(margin, Math.min(vh - height - margin, Math.round(top)));
	slotTooltip.left = left;
	slotTooltip.top = top;
	slotTooltip.ready = true;
}

function hideSlotTooltip() {
	slotTooltip.item = null;
	slotTooltip.ready = false;
}
const hoveredEntry = computed(() => enriched.value.find(c => c.key === hoveredKey.value) ?? null);

watch(selectedKey, () => {
	labelDraft.value = selectedEntry.value?.label || '';
	editingLabel.value = false;
});

watch(() => Boolean(selectedEntry.value), exists => {
	if (!exists) closeInspector();
});

// Center of mass of containers + player so the 3D scene frames neatly in the viewport.
const sceneFrame = computed(() => {
	const px = props.player?.x ?? 0;
	const py = props.player?.y ?? 0;
	const pz = props.player?.z ?? 0;
	let minX = 0, maxX = 0, minY = 0, maxY = 1.5, minZ = 0, maxZ = 0;
	for (const c of enriched.value) {
		const rx = c.aimX - px;
		const ry = c.y - py;
		const rz = c.aimZ - pz;
		minX = Math.min(minX, rx - 0.6); maxX = Math.max(maxX, rx + 0.6);
		minY = Math.min(minY, ry); maxY = Math.max(maxY, ry + 1);
		minZ = Math.min(minZ, rz - 0.6); maxZ = Math.max(maxZ, rz + 0.6);
	}
	const cx = lockPlayer.value ? 0 : (minX + maxX) / 2;
	const cy = lockPlayer.value ? 0.75 : (minY + maxY) / 2;
	const cz = lockPlayer.value ? 0 : (minZ + maxZ) / 2;
	const span = Math.max(5.5, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
	const halfGrid = Math.max(2, Math.round(Number(props.radius) || 16));
	const baseScale = (265 / span) * camera.zoom;
	return { cx, cy, cz, scale: baseScale, halfGrid };
});

function project3D(x, y, z, frame) {
	const radYaw = (camera.yaw * Math.PI) / 180;
	const radPitch = (camera.pitch * Math.PI) / 180;
	const cosY = Math.cos(radYaw), sinY = Math.sin(radYaw);
	const cosP = Math.cos(radPitch), sinP = Math.sin(radPitch);

	const rx = x - frame.cx;
	const ry = y - frame.cy;
	const rz = z - frame.cz;

	// Rotate around Y (Minecraft: +Z south, +X east)
	const x1 = rx * cosY + rz * sinY;
	const z1 = -rx * sinY + rz * cosY;
	// Tilt around X
	const y2 = ry * cosP - z1 * sinP;
	const z2 = ry * sinP + z1 * cosP;

	return {
		sx: 260 + x1 * frame.scale,
		sy: 260 - y2 * frame.scale,
		depth: z2
	};
}

function pts(list) {
	return list.map(p => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ');
}

const floorLines = computed(() => {
	const frame = sceneFrame.value;
	const g = frame.halfGrid;
	const step = g <= 16 ? 1 : g <= 32 ? 2 : 4;
	const lines = [];
	for (let i = -g; i <= g; i += step) {
		const isBorder = i === -g || i === g;
		const a = project3D(i, 0, -g, frame);
		const b = project3D(i, 0, g, frame);
		lines.push({ x1: a.sx, y1: a.sy, x2: b.sx, y2: b.sy, axis: i === 0, border: isBorder });
		const c = project3D(-g, 0, i, frame);
		const d = project3D(g, 0, i, frame);
		lines.push({ x1: c.sx, y1: c.sy, x2: d.sx, y2: d.sy, axis: i === 0, border: isBorder });
	}
	if (g % step !== 0) {
		for (const edge of [-g, g]) {
			const a = project3D(edge, 0, -g, frame);
			const b = project3D(edge, 0, g, frame);
			lines.push({ x1: a.sx, y1: a.sy, x2: b.sx, y2: b.sy, axis: false, border: true });
			const c = project3D(-g, 0, edge, frame);
			const d = project3D(g, 0, edge, frame);
			lines.push({ x1: c.sx, y1: c.sy, x2: d.sx, y2: d.sy, axis: false, border: true });
		}
	}
	return lines;
});

const radiusRingPoints = computed(() => {
	const frame = sceneFrame.value;
	const r = frame.halfGrid;
	const ring = [];
	for (let i = 0; i < 36; i++) {
		const angle = (i / 36) * Math.PI * 2;
		ring.push(project3D(Math.cos(angle) * r, 0.01, Math.sin(angle) * r, frame));
	}
	return pts(ring);
});

const compassMarkers = computed(() => {
	const frame = sceneFrame.value;
	const r = frame.halfGrid + Math.max(0.8, frame.halfGrid * 0.08);
	return [
		{ label: 'N', ...project3D(0, 0, -r, frame) },
		{ label: 'S', ...project3D(0, 0, r, frame) },
		{ label: 'E', ...project3D(r, 0, 0, frame) },
		{ label: 'W', ...project3D(-r, 0, 0, frame) }
	].map(p => ({ label: p.label, x: p.sx, y: p.sy }));
});

const buildMarker = computed(() => {
	const target = props.buildTarget;
	const player = props.player;
	if (!target || !player || ![target.x, target.y, target.z, player.x, player.y, player.z].every(Number.isFinite)) return null;
	return project3D(target.x + .5 - player.x, target.y + .5 - player.y, target.z + .5 - player.z, sceneFrame.value);
});

const livePathDots = computed(() => {
	if (!Array.isArray(props.activePath) || !props.activePath.length) return [];
	const frame = sceneFrame.value;
	const px = props.player?.x ?? 0;
	const py = props.player?.y ?? 0;
	const pz = props.player?.z ?? 0;
	return [
		project3D(0, 0.08, 0, frame),
		...props.activePath.map(wp => project3D(wp.x - px, wp.y - py + 0.08, wp.z - pz, frame))
	];
});

const livePathPoints = computed(() => livePathDots.value.length > 1 ? pts(livePathDots.value) : '');

const activeAimLine = computed(() => {
	if (!props.activeKey) return null;
	const target = enriched.value.find(c => c.key === props.activeKey);
	if (!target) return null;
	const frame = sceneFrame.value;
	const px = props.player?.x ?? 0;
	const py = props.player?.y ?? 0;
	const pz = props.player?.z ?? 0;
	const from = livePathDots.value.length ? livePathDots.value[livePathDots.value.length - 1] : project3D(0, 0.4, 0, frame);
	const to = project3D(target.aimX - px, target.aimY - py, target.aimZ - pz, frame);
	return { x1: from.sx, y1: from.sy, x2: to.sx, y2: to.sy };
});

const sceneItems = computed(() => {
	const frame = sceneFrame.value;
	const px = props.player?.x ?? 0;
	const py = props.player?.y ?? 0;
	const pz = props.player?.z ?? 0;
	const items = [];

	// Camera view vector (from scene toward camera) to cull back-faces cleanly.
	const radYaw = (camera.yaw * Math.PI) / 180;
	const radPitch = (camera.pitch * Math.PI) / 180;
	const camDirX = -Math.sin(radYaw) * Math.cos(radPitch);
	const camDirY = Math.sin(radPitch);
	const camDirZ = Math.cos(radYaw) * Math.cos(radPitch);

	// 3D Minecraft Dummy Model at (0, 0, 0) oriented along player.yaw
	const pyaw = ((Number(props.player?.yaw) || 0) * Math.PI) / 180;
	const fx = -Math.sin(pyaw), fz = Math.cos(pyaw);
	const rx = fz, rz = -fx;
	const pCenter = project3D(0, 0.9, 0, frame);
	const ringPts = [];
	for (let i = 0; i < 12; i++) {
		const a = (i / 12) * Math.PI * 2;
		ringPts.push(project3D(Math.cos(a) * 0.42, 0.03, Math.sin(a) * 0.42, frame));
	}
	const conePts = [
		project3D(0, 0.03, 0, frame),
		project3D(fx * 1.15 + rx * 0.5, 0.03, fz * 1.15 + rz * 0.5, frame),
		project3D(fx * 1.3, 0.03, fz * 1.3, frame),
		project3D(fx * 1.15 - rx * 0.5, 0.03, fz * 1.15 - rz * 0.5, frame)
	];
	function buildDummyPart(xMin, xMax, zMin, zMax, yBot, yTop, baseHex, overrides = {}) {
		const pt = (lx, ly, lz) => project3D(rx * lx + fx * lz, ly, rz * lx + fz * lz, frame);
		const corners = [
			pt(xMin, yBot, zMin), // 0 back-left-bot
			pt(xMax, yBot, zMin), // 1 back-right-bot
			pt(xMax, yTop, zMin), // 2 back-right-top
			pt(xMin, yTop, zMin), // 3 back-left-top
			pt(xMin, yBot, zMax), // 4 front-left-bot
			pt(xMax, yBot, zMax), // 5 front-right-bot
			pt(xMax, yTop, zMax), // 6 front-right-top
			pt(xMin, yTop, zMax)  // 7 front-left-top
		];
		const defs = [
			{ idx: [3, 2, 6, 7], n: [0, 1, 0], shade: 1.1, hex: overrides.top || baseHex },
			{ idx: [0, 4, 5, 1], n: [0, -1, 0], shade: 0.55, hex: baseHex },
			{ idx: [4, 5, 6, 7], n: [fx, 0, fz], shade: 1.0, hex: overrides.front || baseHex },
			{ idx: [0, 1, 2, 3], n: [-fx, 0, -fz], shade: 0.72, hex: overrides.back || baseHex },
			{ idx: [1, 5, 6, 2], n: [rx, 0, rz], shade: 0.85, hex: baseHex },
			{ idx: [0, 4, 7, 3], n: [-rx, 0, -rz], shade: 0.78, hex: baseHex }
		];
		const faces = [];
		for (const d of defs) {
			if (d.n[0] * camDirX + d.n[1] * camDirY + d.n[2] * camDirZ > 0) {
				faces.push({ points: pts(d.idx.map(i => corners[i])), fill: shadeHex(d.hex, d.shade) });
			}
		}
		const center = pt((xMin + xMax) / 2, (yBot + yTop) / 2, (zMin + zMax) / 2);
		return { depth: center.depth, faces };
	}
	const dummyParts = [
		buildDummyPart(-0.19, -0.02, -0.10, 0.10, 0.03, 0.68, '#3b5998'), // left leg
		buildDummyPart(0.02, 0.19, -0.10, 0.10, 0.03, 0.68, '#3b5998'),   // right leg
		buildDummyPart(-0.20, 0.20, -0.11, 0.11, 0.68, 1.32, '#2bb8d6'),  // torso
		buildDummyPart(-0.34, -0.21, -0.09, 0.09, 0.72, 1.30, '#d8b490', { top: '#2bb8d6' }), // left arm
		buildDummyPart(0.21, 0.34, -0.09, 0.09, 0.72, 1.30, '#d8b490', { top: '#2bb8d6' }),   // right arm
		buildDummyPart(-0.19, 0.19, -0.19, 0.19, 1.32, 1.72, '#e2c09f', { top: '#4e3624', back: '#4e3624' }) // head
	];
	dummyParts.sort((a, b) => a.depth - b.depth);
	const playerFaces = dummyParts.flatMap(p => p.faces);
	const headFrontVisible = fx * camDirX + fz * camDirZ > 0.08;
	const playerEyes = headFrontVisible ? [
		project3D(rx * -0.08 + fx * 0.20, 1.54, rz * -0.08 + fz * 0.20, frame),
		project3D(rx * 0.08 + fx * 0.20, 1.54, rz * 0.08 + fz * 0.20, frame)
	] : [];
	items.push({
		id: 'player',
		kind: 'player',
		depth: pCenter.depth,
		ringPoints: pts(ringPts),
		conePoints: pts(conePts),
		faces: playerFaces,
		eyes: playerEyes
	});

	for (const entry of enriched.value) {
		const pad = 0.06;
		const x0 = (entry.doubleChest ? Math.min(entry.x, entry.otherX) : entry.x) - px + pad;
		const x1 = (entry.doubleChest ? Math.max(entry.x, entry.otherX) : entry.x) + 1 - px - pad;
		const y0 = entry.y - py + pad;
		const y1 = entry.y + 1 - py - pad;
		const z0 = (entry.doubleChest ? Math.min(entry.z, entry.otherZ) : entry.z) - pz + pad;
		const z1 = (entry.doubleChest ? Math.max(entry.z, entry.otherZ) : entry.z) + 1 - pz - pad;

		const v = [
			project3D(x0, y0, z0, frame), // 0
			project3D(x1, y0, z0, frame), // 1
			project3D(x1, y1, z0, frame), // 2
			project3D(x0, y1, z0, frame), // 3
			project3D(x0, y0, z1, frame), // 4
			project3D(x1, y0, z1, frame), // 5
			project3D(x1, y1, z1, frame), // 6
			project3D(x0, y1, z1, frame)  // 7
		];

		const faceDefs = [
			{ idx: [3, 2, 6, 7], n: [0, 1, 0], shade: 1.12 },   // top (+Y)
			{ idx: [0, 4, 5, 1], n: [0, -1, 0], shade: 0.55 },  // bottom (-Y)
			{ idx: [4, 5, 6, 7], n: [0, 0, 1], shade: 0.92 },   // south (+Z)
			{ idx: [0, 1, 2, 3], n: [0, 0, -1], shade: 0.82 },  // north (-Z)
			{ idx: [1, 5, 6, 2], n: [1, 0, 0], shade: 0.72 },   // east (+X)
			{ idx: [0, 4, 7, 3], n: [-1, 0, 0], shade: 0.78 }   // west (-X)
		];

		const faces = [];
		let bestBadgeFace = null;
		let bestBadgeDot = -1;
		for (const f of faceDefs) {
			const dot = f.n[0] * camDirX + f.n[1] * camDirY + f.n[2] * camDirZ;
			if (dot > 0) {
				const corners = f.idx.map(i => v[i]);
				faces.push({
					points: pts(corners),
					fill: shadeHex(entry.fill, f.shade)
				});
				// Place the content badge on the most front-facing visible side face so neighboring chests don't clip it.
				const sideBonus = f.n[1] === 0 ? 0.35 : 0;
				if (dot + sideBonus > bestBadgeDot) {
					bestBadgeDot = dot + sideBonus;
					bestBadgeFace = corners;
				}
			}
		}

		const center = project3D((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, frame);
		const badgeX = bestBadgeFace ? bestBadgeFace.reduce((s, p) => s + p.sx, 0) / 4 : center.sx;
		const badgeY = bestBadgeFace ? bestBadgeFace.reduce((s, p) => s + p.sy, 0) / 4 : center.sy;
		let badge = null;
		if (entry.unreachable) badge = { text: '!', cls: 'err', w: 16 };
		else if (!entry.scanned) badge = { text: '?', cls: entry.enabled ? 'unk-prominent' : 'unk', w: 17 };
		else if (entry.matchingTotal > 0) {
			const text = compactNum(entry.matchingTotal);
			badge = { text, cls: 'match', w: Math.max(18, text.length * 7 + 8) };
		} else if (entry.totalItems === 0) badge = { text: '0', cls: 'empty', w: 16 };
		else {
			const text = compactNum(entry.totalItems);
			badge = { text, cls: 'other', w: Math.max(18, text.length * 7 + 8) };
		}

		items.push({
			id: entry.key,
			kind: 'container',
			entry,
			depth: center.depth,
			cx: badgeX,
			cy: badgeY,
			faces,
			badge
		});
	}

	// Painter's algorithm: farthest first (lowest depth first -> drawn behind).
	items.sort((a, b) => a.depth - b.depth);
	return items;
});

const activeSceneItem = computed(() => (
	props.activeKey
		? sceneItems.value.find(item => item.kind === 'container' && item.entry.key === props.activeKey) || null
		: null
));

function onPointerDown(event) {
	if (event.button !== 0) return;
	dismissedKey = inspectorPopover.value?.matches(':popover-open') ? selectedKey.value : null;
	drag.active = true;
	drag.moved = false;
	drag.captured = false;
	drag.pointerId = event.pointerId;
	drag.startX = event.clientX;
	drag.startY = event.clientY;
	drag.startYaw = camera.yaw;
	drag.startPitch = camera.pitch;
}

function onPointerMove(event) {
	if (!drag.active) return;
	const dx = event.clientX - drag.startX;
	const dy = event.clientY - drag.startY;
	if (!drag.moved && Math.hypot(dx, dy) > 5) {
		drag.moved = true;
		followView.value = false;
		if (!drag.captured) {
			drag.captured = true;
			event.currentTarget.setPointerCapture?.(drag.pointerId);
		}
	}
	if (!drag.moved) return;
	camera.yaw = drag.startYaw + dx * 0.55;
	camera.pitch = Math.max(10, Math.min(78, drag.startPitch + dy * 0.45));
}

function onPointerUp(event) {
	if (drag.captured) {
		try { event.currentTarget.releasePointerCapture?.(drag.pointerId); } catch { }
	}
	drag.active = false;
	drag.captured = false;
}

function onWheel(event) {
	if (!event.shiftKey && !event.altKey) return;
	event.preventDefault();
	const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
	if (!delta) return;
	adjustZoom(delta < 0 ? 1.15 : 1 / 1.15);
}

function adjustZoom(factor) {
	camera.zoom = Math.max(0.35, Math.min(8.0, camera.zoom * factor));
}

function onBlockClick(event, entry) {
	if (drag.moved) return;
	if (event.shiftKey) {
		dismissedKey = null;
		toggleEnabled(entry, !entry.enabled);
		return;
	}
	if (dismissedKey === entry.key) {
		dismissedKey = null;
		return;
	}
	dismissedKey = null;
	openInspector(entry, event.currentTarget);
}

async function openInspector(entry, targetEl) {
	const popover = inspectorPopover.value;
	if (selectedKey.value === entry.key && popover?.matches(':popover-open')) {
		closeInspector();
		return;
	}
	selectedKey.value = entry.key;
	anchorRect = targetEl?.getBoundingClientRect?.() ?? null;
	await nextTick();
	if (popover && !popover.matches(':popover-open')) {
		try { popover.showPopover?.(); } catch { }
	}
	positionInspector();
}

function closeInspector() {
	selectedKey.value = null;
	editingLabel.value = false;
	slotTooltip.item = null;
	anchorRect = null;
	const popover = inspectorPopover.value;
	if (popover?.matches(':popover-open')) {
		try { popover.hidePopover?.(); } catch { }
	}
}

function onInspectorToggle(event) {
	if (event.newState === 'closed') {
		selectedKey.value = null;
		editingLabel.value = false;
		slotTooltip.item = null;
		anchorRect = null;
	}
}

function positionInspector() {
	const popover = inspectorPopover.value;
	if (!popover || !popover.matches(':popover-open')) return;
	if (mobilePopoverQuery?.matches) {
		popover.style.left = '';
		popover.style.top = '';
		return;
	}
	const margin = 10;
	const gap = 10;
	const vw = document.documentElement.clientWidth;
	const vh = document.documentElement.clientHeight;
	const width = popover.offsetWidth;
	const height = popover.offsetHeight;
	if (!anchorRect) {
		popover.style.left = Math.max(margin, Math.round((vw - width) / 2)) + 'px';
		popover.style.top = Math.max(margin, Math.round((vh - height) / 2)) + 'px';
		return;
	}
	let left;
	let top;
	if (vw - anchorRect.right >= width + gap + margin) {
		left = anchorRect.right + gap;
		top = anchorRect.top + (anchorRect.height - height) / 2;
	} else if (anchorRect.left >= width + gap + margin) {
		left = anchorRect.left - width - gap;
		top = anchorRect.top + (anchorRect.height - height) / 2;
	} else {
		left = anchorRect.left + (anchorRect.width - width) / 2;
		if (vh - anchorRect.bottom >= height + gap + margin) top = anchorRect.bottom + gap;
		else if (anchorRect.top >= height + gap + margin) top = anchorRect.top - height - gap;
		else top = (vh - height) / 2;
	}
	left = Math.max(margin, Math.min(vw - width - margin, Math.round(left)));
	top = Math.max(margin, Math.min(vh - height - margin, Math.round(top)));
	popover.style.left = left + 'px';
	popover.style.top = top + 'px';
}

function repositionInspector() {
	if (inspectorPopover.value?.matches(':popover-open')) positionInspector();
}

function containerPatch(entry, patch) {
	return {
		key: entry.key,
		dimension: entry.dimension,
		x: entry.x,
		y: entry.y,
		z: entry.z,
		kind: entry.kind,
		blockId: entry.blockId,
		name: entry.name,
		doubleChest: Boolean(entry.doubleChest),
		...(entry.doubleChest ? { otherX: entry.otherX, otherY: entry.otherY, otherZ: entry.otherZ } : {}),
		...patch
	};
}

function toggleEnabled(entry, enabled) {
	if (props.selectionDisabled) return;
	emit('update:containers', [containerPatch(entry, { enabled })]);
}

function setAll(enabled) {
	if (!props.containers.length) return;
	emit('update:containers', props.containers.map(entry => containerPatch(entry, { enabled })));
}

async function startRename() {
	if (!selectedEntry.value) return;
	labelDraft.value = selectedEntry.value.label || '';
	editingLabel.value = true;
	await nextTick();
	labelInputRef.value?.focus();
	labelInputRef.value?.select();
}

function commitLabel() {
	if (!editingLabel.value || !selectedEntry.value) return;
	editingLabel.value = false;
	const next = labelDraft.value.trim();
	if (next !== (selectedEntry.value.label || '')) {
		emit('update:containers', [containerPatch(selectedEntry.value, { label: next })]);
	}
}

function formatCheckedAt(timestamp) {
	const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
	if (seconds < 10) return 'just now';
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	return `${Math.floor(minutes / 60)}h ago`;
}

function entryTooltip(e) {
	const name = e.label || e.name;
	const loc = coordsText(e) ? ` (${coordsText(e)})` : ` (${e.distance.toFixed(1)}m)`;
	const status = e.unreachable ? 'Unreachable' : !e.scanned ? 'Unknown (?)' : e.items.length ? formatHoverSummary(e.items) : 'Empty';
	return `${name}${loc} — ${status}${e.enabled ? ' [Checked]' : ''}`;
}
</script>

<style scoped>
.nearby-selection { display: grid; gap: 6px; max-height: 190px; overflow: auto; margin: 0 0 10px; padding: 8px 10px; border: 1px solid #34414a; border-radius: 6px; }
.nearby-selection label { display: flex; align-items: center; gap: 8px; }
.build-target-marker { fill: #9de191; stroke: #182128; stroke-width: 2; }
.build-target-label { fill: #e5f6e1; stroke: #182128; stroke-width: 2px; paint-order: stroke; font-size: 12px; }

.sell-containers {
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

.containers-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
}
.containers-bulk-group {
	display: inline-flex;
	align-items: center;
}
.containers-bulk-group .sell-btn {
	background: #1a1a1a;
	border-radius: 0;
}
.containers-bulk-group .sell-btn:first-child { border-radius: 3px 0 0 3px; }
.containers-bulk-group .sell-btn:last-child { border-radius: 0 3px 3px 0; margin-left: -1px; }
.containers-bulk-group .sell-btn:hover:not(:disabled) { position: relative; z-index: 1; }
.containers-check-btn { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; }
.containers-check-btn :deep(svg) { width: 12px; height: 12px; }
.containers-check-btn.spinning :deep(svg) { animation: container-spin 1s linear infinite; }
.containers-help-btn {
	anchor-name: --containers-help-btn;
	width: 20px !important;
	height: 20px !important;
	min-width: 20px !important;
	min-height: 20px !important;
	padding: 0 !important;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #17181c;
	color: var(--muted);
	font-size: 10.5px;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
}
.containers-help-btn:hover { background: var(--market-hover); border-color: var(--muted); color: var(--white); }
.containers-help-popover {
	position: fixed;
	position-anchor: --containers-help-btn;
	inset: auto;
	bottom: anchor(top);
	right: anchor(right);
	margin: 0 0 6px;
	padding: 10px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	min-width: 210px;
}
.containers-help-popover:not(:popover-open) { display: none; }
.containers-help-title {
	font-size: 11.5px;
	color: var(--white);
	margin-bottom: 6px;
}
.containers-help-list {
	margin: 0;
	display: grid;
	grid-template-columns: auto 1fr;
	gap: 4px 12px;
	font-size: 11px;
	align-items: baseline;
}
.containers-help-list dt { color: var(--accent); white-space: nowrap; }
.containers-help-list dd { margin: 0; color: var(--muted); }
@keyframes container-spin { to { transform: rotate(360deg); } }
.container-empty-note, .container-error-note { margin: 0; font-size: 12px; }

/* 3D Viewport */
.viewport-3d-shell {
	position: relative;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 4px;
	background: radial-gradient(circle at 50% 45%, #16181c 0%, #0b0c0e 100%);
	overflow: hidden;
}
.viewport-hud {
	position: absolute;
	top: 8px;
	left: 8px;
	right: 8px;
	z-index: 2;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	pointer-events: none;
}
.viewport-toggles,
.viewport-zoom-group {
	display: inline-flex;
	align-items: center;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: rgba(14, 15, 18, 0.78);
	backdrop-filter: blur(6px);
	overflow: hidden;
	pointer-events: auto;
}
.vp-btn {
	width: auto !important;
	min-width: 24px;
	min-height: 24px !important;
	padding: 2px 8px !important;
	border: 0 !important;
	border-radius: 0 !important;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
}
.vp-btn + .vp-btn {
	border-left: 1px solid color-mix(in srgb, var(--line) 65%, transparent) !important;
}
.vp-btn.vp-icon {
	padding: 2px 0 !important;
	min-width: 26px;
	text-align: center;
}
.vp-btn:hover { background: rgba(255, 255, 255, 0.06); color: var(--white); }
.vp-btn.active { background: color-mix(in srgb, var(--accent) 18%, rgba(20, 19, 12, 0.9)); color: var(--accent); }
.viewport-hover-bar {
	position: absolute;
	bottom: 36px;
	left: 8px;
	z-index: 2;
	max-width: calc(100% - 16px);
	display: grid;
	gap: 2px;
	padding: 5px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: rgba(14, 15, 18, 0.92);
	backdrop-filter: blur(6px);
	font-size: 11px;
	color: var(--white);
	pointer-events: none;
}
.hover-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.hover-top strong { font-weight: normal; }
.hover-summary { font-size: 10.5px; color: var(--text); }
.hover-unknown { color: #f0b84c; }
.hover-items { color: #d8f3dc; }
.hover-pill {
	padding: 0 5px;
	border-radius: 3px;
	font-size: 9.5px;
	text-transform: uppercase;
	letter-spacing: 0.03em;
}
.hover-pill.on { background: #19381d; color: #7ae582; }
.hover-pill.unk { background: #3b2d10; color: #f6c453; }
.hover-pill.err { background: #4a1818; color: #ff9c9c; }
.hover-pill.active { background: #113a47; color: #5ee6ff; }

.active-outline-3d { pointer-events: none; }
.active-outline-halo { fill: none; stroke: rgba(8, 15, 25, 0.78); stroke-width: 4.5; stroke-linejoin: round; }
.active-outline-edge { fill: none; stroke: #4ce0ff; stroke-width: 2.3; stroke-linejoin: round; filter: drop-shadow(0 0 4px rgba(76, 224, 255, 0.75)); }

.live-path-3d { pointer-events: none; }
.path-line-glow { fill: none; stroke: rgba(56, 189, 248, 0.38); stroke-width: 7; stroke-linecap: round; stroke-linejoin: round; }
.path-line-casing { fill: none; stroke: rgba(8, 15, 25, 0.75); stroke-width: 4.4; stroke-linecap: round; stroke-linejoin: round; }
.path-line { fill: none; stroke: #4ce0ff; stroke-width: 2.4; stroke-dasharray: 6 4; stroke-linecap: round; stroke-linejoin: round; animation: path-march 0.9s linear infinite; }
.path-dot { fill: #7dd3fc; stroke: #0c1520; stroke-width: 1.2; }
.path-dest { fill: #0c1520; stroke: #4ce0ff; stroke-width: 2.2; }
.aim-line-group { pointer-events: none; }
.aim-line-casing { stroke: rgba(8, 15, 25, 0.7); stroke-width: 3.2; stroke-linecap: round; }
.aim-line-3d { stroke: #4ce0ff; stroke-width: 1.7; stroke-dasharray: 2 3; opacity: 0.9; }
@keyframes path-march { to { stroke-dashoffset: -20; } }

.viewport-3d {
	display: block;
	width: 100%;
	height: auto;
	aspect-ratio: 1 / 1;
	cursor: grab;
	user-select: none;
	touch-action: none;
}
.viewport-3d.dragging { cursor: grabbing; }

.floor-grid line { stroke: rgba(255, 255, 255, 0.055); stroke-width: 1; }
.floor-grid line.axis { stroke: rgba(255, 255, 255, 0.14); }
.floor-grid line.border { stroke: rgba(255, 255, 255, 0.12); }
.radius-ring-3d { fill: none; stroke: rgba(56, 189, 248, 0.32); stroke-width: 1.25; stroke-dasharray: 5 4; pointer-events: none; }
.compass-3d { fill: var(--muted); font-size: 10px; font-weight: bold; pointer-events: none; }

.player-3d { pointer-events: none; }
.player-cone { fill: rgba(56, 189, 248, 0.14); stroke: rgba(56, 189, 248, 0.28); stroke-width: 0.8; }
.player-ring { fill: rgba(56, 189, 248, 0.12); stroke: #38bdf8; stroke-width: 1; }
.player-face { stroke: rgba(8, 15, 25, 0.65); stroke-width: 0.75; stroke-linejoin: round; }
.player-eye { fill: #1e293b; }

.cube-3d { cursor: pointer; opacity: 0.45; transition: opacity .12s ease; outline: none; }
.cube-3d:hover, .cube-3d.hovered { opacity: 0.95; }
.cube-3d.enabled { opacity: 1; }
.cube-3d.selected { opacity: 1; }
.cube-face { stroke: rgba(0, 0, 0, 0.55); stroke-width: 1; stroke-linejoin: round; }
.cube-3d.enabled .cube-face { stroke: #4fd664; stroke-width: 1.25; }
.cube-3d.hovered .cube-face { stroke: #fff; stroke-width: 1.6; }
.cube-3d.unreachable .cube-face { stroke: var(--error); stroke-width: 1.5; }
.cube-3d.selected .cube-face { stroke: var(--accent); stroke-width: 2; }
.cube-3d.active { opacity: 1; }
.cube-3d.active .cube-face { stroke: #4ce0ff; stroke-width: 2.3; filter: drop-shadow(0 0 4px rgba(76, 224, 255, 0.65)); }

.cube-badge-group { pointer-events: none; }
.cube-badge-bg { stroke: rgba(0, 0, 0, 0.65); stroke-width: 1; }
.cube-badge-bg.match { fill: #1b4d21; stroke: #4fd664; }
.cube-badge-bg.other { fill: #262626; stroke: #555; }
.cube-badge-bg.empty { fill: rgba(20, 20, 20, 0.85); }
.cube-badge-bg.unk { fill: #2e2412; stroke: #a87b24; }
.cube-badge-bg.unk-prominent { fill: #4a340e; stroke: #f6c453; stroke-width: 1.3; }
.cube-badge-bg.err { fill: #5e1b1b; stroke: var(--error); }
.cube-badge-text { font-size: 9px; font-weight: bold; }
.cube-badge-text.match { fill: #d0f9d4; }
.cube-badge-text.other { fill: #e0e0e0; }
.cube-badge-text.empty { fill: #777; }
.cube-badge-text.unk { fill: #e6b85c; }
.cube-badge-text.unk-prominent { fill: #ffe08a; font-size: 10px; }
.cube-badge-text.err { fill: #ffd2d2; }
.cube-label-3d { fill: #fff; font-size: 8.5px; pointer-events: none; text-shadow: 0 1px 3px #000; }

.viewport-legend {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 6px 10px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	background: #101114;
	font-size: 10.5px;
	color: var(--muted);
}
.viewport-legend span { display: inline-flex; align-items: center; gap: 5px; }
.leg-right { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
.leg-box { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
.leg-box.enabled { background: #c5903c; border: 1.5px solid #4fd664; }
.leg-box.unknown { background: #4a340e; border: 1.5px solid #f6c453; }
.leg-box.stock { background: #1b4d21; border: 1px solid #4fd664; }
.leg-box.active { background: #113a47; border: 1.5px solid #4ce0ff; }

/* Container Details Popover (Desktop) / Modal (Mobile) */
.storage-popover {
	position: fixed;
	inset: auto;
	margin: 0;
	padding: 0;
	width: min(360px, calc(100vw - 20px));
	max-height: min(72dvh, 460px);
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 5px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	overflow: hidden;
	overscroll-behavior: contain;
}
.storage-popover:popover-open {
	display: flex;
	flex-direction: column;
}
.storage-popover:not(:popover-open) { display: none; }
.storage-popover::backdrop { background: transparent; }
.storage-popover.ignored {
	border-color: color-mix(in srgb, var(--line) 70%, transparent);
}
.storage-popover.active {
	border-color: var(--accent);
	box-shadow: var(--pip-shadow), 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent);
}
.storage-card-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 10px 8px 12px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	flex: none;
}
.storage-title-row {
	display: flex;
	align-items: center;
	gap: 7px;
	min-width: 0;
	flex: 1;
}
.storage-head-right {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.storage-type-tag {
	font-size: 10.5px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.storage-swatch {
	width: 11px;
	height: 11px;
	border-radius: 2px;
	border: 1px solid rgb(0 0 0 / 55%);
	box-shadow: inset 0 1px 0 rgb(255 255 255 / 22%);
	flex: none;
}
.storage-title-btn {
	width: fit-content !important;
	max-width: 100%;
	min-height: 0 !important;
	padding: 0 !important;
	border: 0 !important;
	background: transparent !important;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	color: var(--white);
	font-size: 13px;
	cursor: pointer;
	text-align: left;
	min-width: 0;
}
.storage-title-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.storage-title-btn .rename-pen { width: 11px; height: 11px; color: var(--muted); opacity: 0.55; flex: none; }
.storage-title-btn:hover .rename-pen { opacity: 1; color: var(--white); }
.storage-rename-form { display: flex; flex: 1; min-width: 0; }
.storage-rename-form input {
	width: 100%;
	max-width: 240px;
	min-height: 24px !important;
	padding: 1px 7px !important;
	border: 1px solid var(--accent-dim) !important;
	border-radius: 3px;
	background: #101010;
	color: var(--white);
	font-size: 12.5px;
}
.storage-badge {
	padding: 1px 6px;
	border-radius: 2px;
	font-size: 9.5px;
	text-transform: uppercase;
	letter-spacing: 0.03em;
	white-space: nowrap;
}
.badge-unk { background: #2d2512; color: var(--accent); border: 1px solid #594a1f; }
.badge-empty { background: #242424; color: var(--muted); border: 1px solid var(--line); }
.badge-err { background: #381818; color: var(--error); border: 1px solid #6b2b2b; }
.badge-active { background: #153038; color: #7ce2f5; border: 1px solid #2c6778; }
.storage-close {
	width: 26px !important; height: 26px !important; min-width: 26px !important; min-height: 26px !important;
	padding: 0 !important; border: 0; border-radius: 3px; background: transparent; color: var(--muted);
	display: inline-grid; place-items: center; cursor: pointer; flex: none;
}
.storage-close:hover { background: var(--market-hover); color: var(--white); }
.storage-close :deep(svg) { width: 13px; height: 13px; }

.storage-error {
	margin: 0;
	padding: 7px 12px;
	font-size: 11.5px;
	background: #241313;
	border-bottom: 1px solid #4e2222;
	flex: none;
}
.storage-body {
	flex: 1 1 auto;
	min-height: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
	-webkit-overflow-scrolling: touch;
	padding: 10px 12px;
}
.storage-state {
	display: flex;
	align-items: center;
	gap: 11px;
	padding: 6px 2px;
}
.storage-state-icon {
	width: 36px;
	height: 36px;
	border-radius: 5px;
	display: flex;
	align-items: center;
	justify-content: center;
	flex: none;
	font-size: 16px;
	line-height: 1;
}
.storage-state-icon.unknown {
	background: #272216;
	border: 1px solid #4d4224;
	color: var(--accent);
	padding-top: 2px;
}
.storage-state-copy {
	display: grid;
	gap: 2px;
	min-width: 0;
}
.storage-state-copy strong {
	font-weight: normal;
	font-size: 12.5px;
	color: var(--white);
}
.storage-state-copy span {
	font-size: 11px;
	line-height: 1.35;
}
.storage-empty-box {
	display: grid;
	gap: 3px;
	padding: 10px 14px;
	border: 1px dashed color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 5px;
	text-align: center;
}
.storage-empty-box strong {
	font-weight: normal;
	font-size: 12.5px;
	color: var(--text);
}
.storage-empty-box span {
	font-size: 11px;
	line-height: 1.35;
}
.storage-slots {
	list-style: none;
	margin: 0;
	padding: 6px;
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	border-radius: 4px;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.storage-slot {
	position: relative;
	width: 44px;
	height: 44px;
	display: grid;
	place-items: center;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #181818;
	cursor: default;
	outline: none;
}
.storage-slot:hover,
.storage-slot:focus-visible {
	border-color: var(--muted);
	background: #222222;
}
.storage-slot.matching {
	border-color: #3d6d42;
	background: #142116;
}
.storage-slot.matching:hover,
.storage-slot.matching:focus-visible {
	border-color: var(--online);
	background: #1a2d1d;
}
.storage-slot img, .storage-slot :deep(svg) {
	width: 28px;
	height: 28px;
	object-fit: contain;
	image-rendering: pixelated;
	pointer-events: none;
}
.slot-count {
	position: absolute;
	right: 2px;
	bottom: 1px;
	font-size: 10.5px;
	line-height: 1;
	color: var(--white);
	font-variant-numeric: tabular-nums;
	text-shadow: 0 1px 2px #000, 1px 0 2px #000, -1px 0 2px #000, 0 -1px 2px #000;
	pointer-events: none;
}

.storage-stats {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 6px 12px;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	background: #141414;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	flex: none;
}
.storage-stat-items strong { font-weight: normal; color: var(--white); }
.stat-match { color: var(--online); }
.storage-stat-value {
	color: var(--online);
	font-size: 11.5px;
	white-space: nowrap;
}

.storage-actions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	background: #1b1b1b;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	flex: none;
}
.storage-meta-foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 3px 10px;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	min-width: 0;
}
.storage-interacting-btn {
	background: #113a47 !important;
	border-color: #2c6778 !important;
	color: #5ee6ff !important;
	opacity: 1 !important;
}
.storage-interacting-btn .spin :deep(svg),
.storage-interacting-btn :deep(svg) {
	animation: container-spin 1s linear infinite;
}

.storage-slot-tooltip {
	position: fixed;
	z-index: 10;
	display: grid;
	gap: 2px;
	padding: 6px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 4px;
	background: #111111;
	color: var(--text);
	box-shadow: 0 8px 20px rgb(0 0 0 / 75%);
	font-size: 11px;
	white-space: nowrap;
	pointer-events: none;
}
.storage-slot-tooltip strong { font-weight: normal; color: var(--white); font-size: 11.5px; }
.storage-slot-tooltip .tooltip-price { color: var(--online); font-variant-numeric: tabular-nums; }
.tooltip-shulker-contents {
	margin-top: 4px;
	padding-top: 4px;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	display: grid;
	gap: 3px;
	max-width: 220px;
}
.tooltip-shulker-row {
	display: flex;
	align-items: center;
	gap: 5px;
	font-size: 10.5px;
	color: var(--text);
}
.tooltip-shulker-row.matching { color: var(--online); }
.tooltip-shulker-row img { width: 14px; height: 14px; flex: none; object-fit: contain; image-rendering: pixelated; }
.tooltip-shulker-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tooltip-shulker-qty { font-variant-numeric: tabular-nums; color: var(--muted); }
.tooltip-shulker-row.matching .tooltip-shulker-qty { color: var(--online); }
.storage-mode-toggle {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 2px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: #101010;
}
.storage-mode-btn {
	width: auto !important;
	min-height: 20px !important;
	padding: 1px 7px !important;
	border: 1px solid transparent !important;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	font-size: 10.5px;
	line-height: 1.2;
	cursor: pointer;
	transition: background .12s ease, border-color .12s ease, color .12s ease;
}
.storage-mode-btn:hover:not(.active) {
	color: var(--text);
	background: rgba(255, 255, 255, 0.04);
}
.storage-mode-btn.collect.active {
	background: #17301a;
	border-color: #3d6d42 !important;
	color: var(--online);
}
.storage-mode-btn.ignore.active {
	background: #331717;
	border-color: #6b2b2b !important;
	color: var(--error);
}

@media (max-width: 640px), (pointer: coarse) {
	.storage-popover {
		inset: 0;
		margin: auto;
		width: min(420px, calc(100vw - 20px));
		height: fit-content;
		max-height: min(82dvh, calc(100dvh - 24px));
	}
	.storage-popover::backdrop {
		background: var(--modal-backdrop);
		touch-action: none;
	}
	.storage-close {
		width: 32px !important; height: 32px !important; min-width: 32px !important; min-height: 32px !important;
	}
	.storage-actions { padding: 10px 12px; }
	.storage-actions .sell-btn { min-height: 34px; padding: 4px 12px; font-size: 12px; }
	.storage-mode-btn { min-height: 26px !important; padding: 2px 9px !important; font-size: 11.5px; }
}

.sell-btn {
	width: auto; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
	min-height: 26px; padding: 2px 9px; border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px; background: #242424; color: var(--text); font-size: 11px; white-space: nowrap;
}
.sell-btn:hover:not(:disabled) { background: #303030; border-color: var(--muted); color: var(--white); }
.sell-btn-accent { background: #2d2b18; border-color: var(--accent-dim); color: var(--accent); }
.sell-btn-accent:hover:not(:disabled) { background: #3d3a1e; border-color: var(--accent); color: var(--white); }
.sell-btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
.sell-btn-ghost:hover:not(:disabled) { background: var(--market-hover); color: var(--white); }
.sell-btn :deep(svg) { width: 13px; height: 13px; }
.sell-toggle {
	appearance: none; -webkit-appearance: none; position: relative; flex: none;
	width: 32px !important; height: 18px !important; min-width: 32px !important; min-height: 18px !important;
	margin: 0; padding: 0 !important;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent); border-radius: 2px;
	background: #242424; cursor: pointer; vertical-align: middle;
}
.sell-toggle::after {
	content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px;
	border-radius: 1px; background: var(--muted);
}
.sell-toggle:checked { background: color-mix(in srgb, var(--online) 22%, #132214); border-color: #3d6d42; }
.sell-toggle:checked::after { left: 16px; background: var(--online); }
</style>
