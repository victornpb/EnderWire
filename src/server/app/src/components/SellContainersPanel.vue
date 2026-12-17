<template>
	<details class="sell-containers" :open="open" @toggle="$emit('update:open', $event.target.open)">
		<summary class="auction-column-header">
			<h3><UiIcon name="inventory" />Nearby storage</h3>
			<span>{{ checkedCount }} / {{ containers.length }}</span>
			<UiIcon name="expand" />
		</summary>
		<div class="auction-content">
			<div class="containers-toolbar">
				<span class="muted containers-hint">Drag to orbit &middot; Shift+Scroll to zoom &middot; Click to inspect &middot; Shift+Click to toggle</span>
				<div class="containers-toolbar-actions">
					<button type="button" class="sell-btn sell-btn-sm sell-btn-ghost" :disabled="!containers.length || checkedCount === containers.length" @click="setAll(true)">Enable all</button>
					<button type="button" class="sell-btn sell-btn-sm sell-btn-ghost" :disabled="!checkedCount" @click="setAll(false)">Disable all</button>
					<button type="button" class="sell-btn sell-btn-sm sell-btn-ghost containers-check-btn" :class="{ spinning: refreshing }" aria-label="Check all containers" title="Walk to all checked containers and rescan their contents" :aria-busy="refreshing" :disabled="!canRefresh || !checkedCount" @click="$emit('refresh')"><UiIcon name="refresh" /><span>Check all</span></button>
				</div>
			</div>

			<p v-if="!supported" class="muted container-empty-note">Update the EnderWire mod to discover and refill from nearby containers.</p>
			<p v-else-if="!containers.length" class="muted container-empty-note">No chests, shulker boxes, or barrels found within {{ radius }} blocks.</p>

			<!-- Simplified Interactive 3D Viewport -->
			<div v-else class="viewport-3d-shell">
				<div class="viewport-bar">
					<div class="viewport-toggles">
						<button type="button" class="vp-btn" :class="{ active: followView }" :aria-pressed="followView" title="Keep 3D camera synced to your Minecraft facing direction" @click="toggleFollowView">Match view</button>
						<button type="button" class="vp-btn" :class="{ active: lockPlayer }" :aria-pressed="lockPlayer" title="Lock 3D camera center on your player" @click="lockPlayer = !lockPlayer">Center player</button>
					</div>
					<div class="viewport-zoom-group" role="group" aria-label="Viewport zoom and reset">
						<button type="button" class="vp-btn" title="Reset view and zoom to fit" @click="resetView">Fit</button>
						<button type="button" class="vp-btn" title="Zoom out" @click="adjustZoom(1 / 1.2)">&minus;</button>
						<button type="button" class="vp-btn" title="Zoom in" @click="adjustZoom(1.2)">+</button>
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
							@keydown.enter.prevent="selectEntry(item.entry)"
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

					<!-- Live walking path & aim beam rendered cleanly on top -->
					<g v-if="livePathPoints" class="live-path-3d">
						<polyline :points="livePathPoints" class="path-line-glow" />
						<polyline :points="livePathPoints" class="path-line" />
						<circle
							v-for="(pt, pIdx) in livePathDots.slice(1)"
							:key="'wp-' + pIdx"
							:cx="pt.sx"
							:cy="pt.sy"
							:r="pIdx === livePathDots.length - 2 ? 4 : 2.5"
							:class="pIdx === livePathDots.length - 2 ? 'path-dest' : 'path-dot'"
						/>
					</g>
					<line v-if="activeAimLine" :x1="activeAimLine.x1" :y1="activeAimLine.y1" :x2="activeAimLine.x2" :y2="activeAimLine.y2" class="aim-line-3d" />
				</svg>

				<div class="viewport-legend">
					<span><i class="leg-box enabled"></i>Checked</span>
					<span><i class="leg-box unknown"></i>Unknown (?)</span>
					<span><i class="leg-box stock"></i>Has stock</span>
					<span v-if="activeKey"><i class="leg-box active"></i>Target</span>
					<span v-if="playerCoordsText" class="muted leg-right">{{ playerCoordsText }}</span>
				</div>
			</div>

			<!-- Native EnderWire Storage Inspector Card -->
			<section v-if="selectedEntry" class="storage-card" :class="{ ignored: !selectedEntry.enabled, active: selectedEntry.key === activeKey }" role="dialog" aria-label="Container details">
				<header class="storage-card-head">
					<div class="storage-ident">
						<form v-if="editingLabel" class="storage-rename-form" @submit.prevent="commitLabel">
							<input
								ref="labelInputRef"
								v-model="labelDraft"
								type="text"
								maxlength="40"
								:placeholder="selectedEntry.name"
								aria-label="Container label"
								@keydown.escape.prevent="editingLabel = false"
								@blur="commitLabel"
							>
						</form>
						<button v-else type="button" class="storage-title-btn" title="Click to rename" @click="startRename">
							<span>{{ selectedEntry.label || selectedEntry.name }}</span>
							<svg class="rename-pen" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.8 1.9a1.5 1.5 0 0 1 2.1 2.1l-7.9 7.9-3.1.8.8-3.1 8.1-7.7Zm1.1 1.1a.4.4 0 0 0-.6 0L4.8 10.5l-.4 1.4 1.4-.4 7.5-7.5a.4.4 0 0 0 0-.6Z"/></svg>
						</button>
						<p class="storage-meta muted">
							{{ (selectedEntry.distance ?? 0).toFixed(1) }}m<template v-if="coordsText(selectedEntry)"> &middot; {{ coordsText(selectedEntry) }}</template> &middot; <template v-if="selectedEntry.checkedAt">Checked {{ formatCheckedAt(selectedEntry.checkedAt) }}</template><template v-else>Not checked</template>
						</p>
					</div>
					<div class="storage-head-right">
						<span v-if="selectedEntry.key === activeKey" class="storage-badge badge-active">Interacting</span>
						<span v-else-if="selectedEntry.unreachable" class="storage-badge badge-err">Unreachable</span>
						<span v-else-if="!selectedEntry.scanned" class="storage-badge badge-unk">Unknown</span>
						<span v-else-if="!selectedEntry.items?.length" class="storage-badge badge-empty">Empty</span>
						<span v-else class="storage-badge badge-ok">{{ compactNum(selectedEntry.totalItems) }} items</span>
						<button type="button" class="storage-close" aria-label="Close container details" @click="selectedKey = null"><UiIcon name="close" /></button>
					</div>
				</header>

				<p v-if="selectedEntry.unreachable" class="storage-error error">{{ selectedEntry.unreachableReason || 'Could not reach or open on last attempt' }}</p>

				<div class="storage-contents">
					<p v-if="!selectedEntry.scanned" class="muted storage-empty">Contents unknown &mdash; click Check now to inspect.</p>
					<p v-else-if="!selectedEntry.items?.length" class="muted storage-empty">Empty when last checked.</p>
					<ul v-else class="storage-grid" aria-label="Container contents">
						<li v-for="(item, idx) in selectedEntry.items" :key="idx" class="storage-slot" :class="{ matching: matchesAnyDirective(item) }">
							<img v-if="itemIcon(item)" :src="itemIcon(item)" alt="">
							<UiIcon v-else name="inventory" aria-hidden="true" />
							<div class="storage-slot-info">
								<strong :title="item.name">{{ item.name }}</strong>
								<span class="muted">{{ item.count }}<template v-if="item.maxStackSize > 1 && item.count >= item.maxStackSize"> ({{ Math.floor(item.count / item.maxStackSize) }}st)</template></span>
							</div>
						</li>
					</ul>
				</div>

				<footer class="storage-actions">
					<button type="button" class="sell-btn sell-btn-sm" :disabled="!canRefresh" @click="$emit('refresh', [selectedEntry.key])">
						<UiIcon name="refresh" />Check now
					</button>
					<label class="storage-switch">
						<span :class="{ muted: !selectedEntry.enabled }">{{ selectedEntry.enabled ? 'Collect' : 'Ignore' }}</span>
						<input class="sell-toggle" type="checkbox" role="switch" :checked="selectedEntry.enabled" @change="toggleEnabled(selectedEntry, $event.target.checked)">
					</label>
				</footer>
			</section>

			<p v-if="error" class="error container-error-note">{{ error }}</p>
		</div>
	</details>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';
import { sameAuctionItem } from '../../../shared/auction.js';

const props = defineProps({
	open: Boolean,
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
});
onUnmounted(() => {
	window.removeEventListener('storage', syncPrivacy);
	window.removeEventListener('focus', syncPrivacy);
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

function matchesAnyDirective(item) {
	return props.directives.some(d => d.selection && sameAuctionItem(item, d.selection));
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
const hoveredEntry = computed(() => enriched.value.find(c => c.key === hoveredKey.value) ?? null);

watch(selectedEntry, next => {
	labelDraft.value = next?.label || '';
	editingLabel.value = false;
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

function onPointerDown(event) {
	if (event.button !== 0) return;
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
		toggleEnabled(entry, !entry.enabled);
		return;
	}
	selectEntry(entry);
}

function selectEntry(entry) {
	selectedKey.value = selectedKey.value === entry.key ? null : entry.key;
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
.containers-hint { font-size: 11px; line-height: 1.3; flex: 1; min-width: 180px; }
.containers-toolbar-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-left: auto; }
.containers-check-btn { display: inline-flex; align-items: center; gap: 4px; }
.containers-check-btn :deep(svg) { width: 12px; height: 12px; }
.containers-check-btn.spinning :deep(svg) { animation: container-spin 1s linear infinite; }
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
.viewport-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	padding: 6px 8px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	background: rgba(18, 19, 22, 0.92);
}
.viewport-toggles,
.viewport-zoom-group {
	display: inline-flex;
	align-items: center;
	gap: 4px;
}
.vp-btn {
	width: auto !important;
	min-width: 24px;
	min-height: 22px !important;
	padding: 1px 7px !important;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: rgba(20, 20, 20, 0.85);
	color: var(--text);
	font-size: 11px;
	cursor: pointer;
}
.vp-btn:hover { border-color: var(--accent-dim); color: var(--white); }
.vp-btn.active { background: #2d2b18; border-color: var(--accent-dim); color: var(--accent); }
.viewport-hover-bar {
	position: absolute;
	top: 42px;
	left: 8px;
	z-index: 2;
	max-width: calc(100% - 16px);
	display: grid;
	gap: 2px;
	padding: 5px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: rgba(14, 15, 18, 0.94);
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

.live-path-3d { pointer-events: none; }
.path-line-glow { fill: none; stroke: rgba(56, 189, 248, 0.32); stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; }
.path-line { fill: none; stroke: #38bdf8; stroke-width: 2.2; stroke-dasharray: 6 4; stroke-linecap: round; stroke-linejoin: round; animation: path-march 0.9s linear infinite; }
.path-dot { fill: #7dd3fc; stroke: #0c1520; stroke-width: 1; }
.path-dest { fill: #0c1520; stroke: #38bdf8; stroke-width: 2; }
.aim-line-3d { stroke: #38bdf8; stroke-width: 1.5; stroke-dasharray: 2 3; opacity: 0.75; pointer-events: none; }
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
.leg-right { margin-left: auto; font-variant-numeric: tabular-nums; }
.leg-box { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
.leg-box.enabled { background: #c5903c; border: 1.5px solid #4fd664; }
.leg-box.unknown { background: #4a340e; border: 1.5px solid #f6c453; }
.leg-box.stock { background: #1b4d21; border: 1px solid #4fd664; }
.leg-box.active { background: #113a47; border: 1.5px solid #4ce0ff; }

/* Native EnderWire Storage Card (matches directive-card) */
.storage-card {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	background: #1b1b1b;
}
.storage-card.ignored {
	background: #131313;
	border-color: color-mix(in srgb, var(--line) 55%, transparent);
}
.storage-card.active {
	border-color: var(--accent);
	box-shadow: inset 0 0 0 1px var(--accent);
}
.storage-card-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
}
.storage-ident { min-width: 0; flex: 1; display: grid; gap: 2px; }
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
}
.storage-title-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.storage-title-btn .rename-pen { width: 11px; height: 11px; color: var(--muted); opacity: 0.55; flex: none; }
.storage-title-btn:hover .rename-pen { opacity: 1; color: var(--white); }
.storage-rename-form { display: flex; }
.storage-rename-form input {
	width: 100%;
	max-width: 220px;
	min-height: 22px !important;
	padding: 1px 6px !important;
	border: 1px solid var(--line) !important;
	border-radius: 2px;
	background: #121212;
	color: var(--white);
	font-size: 12.5px;
}
.storage-meta { margin: 0; font-size: 11px; font-variant-numeric: tabular-nums; }
.storage-head-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.storage-badge {
	padding: 1px 6px;
	border-radius: 2px;
	font-size: 10px;
	text-transform: uppercase;
	letter-spacing: 0.03em;
	white-space: nowrap;
}
.badge-ok { background: #19311c; color: var(--online); border: 1px solid #2e5932; }
.badge-unk { background: #2d2512; color: var(--accent); border: 1px solid #594a1f; }
.badge-empty { background: #242424; color: var(--muted); border: 1px solid var(--line); }
.badge-err { background: #381818; color: var(--error); border: 1px solid #6b2b2b; }
.badge-active { background: #153038; color: #7ce2f5; border: 1px solid #2c6778; }
.storage-close {
	width: 24px !important; height: 24px !important; min-width: 24px !important; min-height: 24px !important;
	padding: 0 !important; border: 0; border-radius: 2px; background: transparent; color: var(--muted);
	display: inline-grid; place-items: center; cursor: pointer;
}
.storage-close:hover { background: var(--market-hover); color: var(--white); }
.storage-close :deep(svg) { width: 13px; height: 13px; }

.storage-error { margin: 0; font-size: 11.5px; }
.storage-contents { min-width: 0; }
.storage-empty { margin: 0; font-size: 11.5px; }
.storage-grid {
	list-style: none;
	margin: 0;
	padding: 0;
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
	gap: 6px;
}
.storage-slot {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 5px 7px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 2px;
	background: #141414;
	min-width: 0;
}
.storage-slot.matching {
	border-color: #3d6d42;
	background: #142116;
}
.storage-slot img, .storage-slot :deep(svg) {
	width: 22px;
	height: 22px;
	flex: none;
	object-fit: contain;
	image-rendering: pixelated;
}
.storage-slot-info { display: grid; gap: 1px; min-width: 0; font-size: 11px; }
.storage-slot-info strong { font-weight: normal; color: var(--white); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.storage-slot-info span { font-size: 10.5px; font-variant-numeric: tabular-nums; }

.storage-actions {
	display: flex;
	align-items: center;
	gap: 8px;
	padding-top: 8px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.storage-switch {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	margin-inline-start: auto;
	font-size: 11.5px;
	color: var(--text);
	cursor: pointer;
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
