<template>
	<section ref="panel" class="game-pip" :class="{ docked, dragging, 'controls-open': controlsOpen, tucked: Boolean(tuckedSide), 'tucked-left': tuckedSide === 'left', 'tucked-right': tuckedSide === 'right', untucking }" aria-label="Game picture-in-picture" data-local-keys
		:style="[{ '--pip-ratio': box.ratio }, !docked && { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', aspectRatio: box.ratio }]"
		@pointerdown="start($event)" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end">
		<div class="pip-viewport">
			<img v-if="image" :src="image" :class="{ smooth: quality.scaling !== 'nearest' }" alt="Live Minecraft game view" draggable="false" @load="fitImage">
			<div v-else class="waiting">
				<span class="waiting-icon" aria-hidden="true"><UiIcon name="pip" /></span>
				<span class="waiting-text">Waiting for game view...</span>
			</div>
			<button v-if="docked" class="pip-dock-open" type="button" aria-label="Open Live view" title="Click to open Live view"
				@pointerdown="dockPointerDown" @click="onDockedTap"></button>
			<button v-if="tuckedSide" class="pip-untuck-tab" type="button" aria-label="Restore picture-in-picture" title="Bring picture-in-picture back onscreen"
				@pointerdown.stop @click="untuck">
				<UiIcon :name="tuckedSide === 'left' ? 'chevron-right' : 'chevron-left'" />
			</button>
			<div class="pip-bar pip-bar-top">
				<div class="pip-status" aria-hidden="true">
					<span class="pip-live-dot" :class="{ live: Boolean(image) }"></span>
					<span class="pip-badge-label">PiP</span>
					<UiIcon v-if="!docked" name="grip" class="pip-drag-hint" />
				</div>
				<div class="pip-btn-group">
					<button v-if="canDock" class="pip-ctrl-btn pip-icon-btn" type="button" aria-label="Dock picture-in-picture" :title="docked ? 'Undock (float window)' : 'Dock to chat panel'"
						:aria-pressed="docked" @pointerdown.stop @click="toggleDock"><UiIcon :name="docked ? 'pip-float' : 'pip-dock'" /></button>
					<button class="pip-ctrl-btn pip-icon-btn pip-close-btn" type="button" aria-label="Close picture-in-picture" title="Close picture-in-picture"
						@pointerdown.stop @click="emit('close')"><UiIcon name="close" /></button>
				</div>
			</div>
			<div class="pip-bar pip-bar-bottom">
				<button class="pip-ctrl-btn pip-pill-btn pip-quality-button" type="button" popovertarget="pip-quality"
					aria-label="PiP streaming quality" title="PiP streaming quality" @pointerdown.stop @click="schedulePositionQuality">
					<UiIcon name="sliders" />
					<span class="pip-pill-label">{{ quality.fps }} FPS &middot; {{ quality.width }}p</span>
				</button>
				<button v-if="!docked" class="pip-ctrl-btn pip-expand" type="button" aria-label="Open Live view" title="Open full Live view"
					@pointerdown.stop @click="emit('open-streaming')">
					<UiIcon name="expand-screen" />
				</button>
			</div>
			<span v-if="!docked" class="pip-corner-cue" aria-hidden="true"></span>
		</div>
		<template v-if="!docked">
			<button v-for="corner in corners" :key="corner.name" class="text-button resize-handle" :class="corner.name"
				type="button" :aria-label="'Resize picture-in-picture from ' + corner.name"
				@pointerdown.stop="start($event, corner)" @keydown="resizeWithKeyboard($event, corner)"></button>
		</template>
	</section>
	<form id="pip-quality" ref="quality-menu" class="pip-quality" popover aria-label="Picture-in-picture quality"
		data-local-keys @toggle="positionQuality" @submit.prevent="applyQuality">
		<header class="pip-quality-header">
			<span class="pip-quality-heading" aria-hidden="true">PiP quality &middot; {{ size === 'large' ? 'Large' : 'Small' }}</span>
			<span class="pip-quality-summary" aria-hidden="true">{{ draft.width }} px &middot; {{ draft.fps }} FPS &middot; {{ draft.quality }}%</span>
		</header>
		<div class="pip-quality-body">
			<PreviewQualityFields :draft="draft" label="PiP" :rates="pipRates" />
		</div>
		<footer class="pip-quality-actions">
			<button class="pip-btn" type="button" @click="resetQuality">Reset to default</button>
			<button class="pip-btn pip-btn-accent" type="submit" aria-label="Apply PiP settings">Apply</button>
		</footer>
	</form>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, useTemplateRef, watch } from 'vue';
import UiIcon from './UiIcon.vue';
import PreviewQualityFields from './PreviewQualityFields.vue';

const props = defineProps({ image: String, quality: { type: Object, required: true }, defaultQuality: { type: Object, required: true }, size: { type: String, default: 'small' }, docked: Boolean, canDock: Boolean });
const draft = reactive({ ...props.quality });
const pipRates = [1, 2, 5, 7, 10, 12, 15, 20];
const pipLargeThreshold = 480;
const corners = [
	{ name: 'top-left', x: -1, y: -1 },
	{ name: 'top-right', x: 1, y: -1 },
	{ name: 'bottom-left', x: -1, y: 1 },
	{ name: 'bottom-right', x: 1, y: 1 }
];
const emit = defineEmits(['open-streaming', 'close', 'quality', 'toggle-dock', 'size']);
const qualityMenu = useTemplateRef('quality-menu');
const panel = useTemplateRef('panel');
const placementKey = `${__APP_SLUG_NAME__}:pip-placement`;
const box = reactive({ left: 0, top: 0, width: 0, ratio: 16 / 9 });
const viewport = reactive({ width: 0, height: 0 });
const dragging = ref(false);
const untucking = ref(false);
const controlsOpen = ref(false);
const pointers = new Map();
let drag = null;
let pinch = null;
let gestureMoved = false;
let lastDockPointerType = 'mouse';
let minWidth;
let edgeGap = 16;
let untuckTimer;
let controlsTimer;
let sizeObserver;
let reportedSize = null;

function reportSize(width) {
	if (!Number.isFinite(width) || width <= 0) return;
	const next = width < pipLargeThreshold ? 'small' : 'large';
	if (next !== reportedSize) {
		reportedSize = next;
		emit('size', next);
	}
}
watch(() => props.quality, quality => Object.assign(draft, quality), { deep: true });

function showControls() {
	controlsOpen.value = true;
	scheduleHideControls();
}
function hideControls() {
	controlsOpen.value = false;
	clearTimeout(controlsTimer);
}
function scheduleHideControls() {
	clearTimeout(controlsTimer);
	if (qualityMenu.value?.matches(':popover-open')) return;
	controlsTimer = setTimeout(() => { controlsOpen.value = false; }, 3000);
}
function outsidePointerDown(event) {
	if (!controlsOpen.value) return;
	if (panel.value?.contains(event.target) || qualityMenu.value?.contains(event.target)) return;
	hideControls();
}
function dockPointerDown(event) {
	lastDockPointerType = event.pointerType || 'mouse';
}
function onDockedTap() {
	if (lastDockPointerType === 'touch') {
		lastDockPointerType = 'mouse';
		if (!controlsOpen.value) {
			showControls();
			return;
		}
		hideControls();
	}
	emit('open-streaming');
}

const tuckedSide = computed(() => {
	if (props.docked || !box.width || !viewport.width) return null;
	const threshold = box.width * 0.35;
	if (box.left < -threshold) return 'left';
	if (box.left + box.width > viewport.width + threshold) return 'right';
	return null;
});

function minPeek(width) {
	return Math.min(width, Math.max(48, Math.round(width * 0.2)));
}
function fit(left, top, width, { allowOffscreen = false } = {}) {
	const { clientWidth, clientHeight } = document.documentElement;
	viewport.width = clientWidth;
	viewport.height = clientHeight;
	const maxWidth = Math.max(1, Math.min(clientWidth, clientHeight * box.ratio));
	box.width = Math.min(maxWidth, Math.max(Math.min(minWidth, maxWidth), width));
	const height = box.width / box.ratio;
	if (allowOffscreen) {
		const peek = minPeek(box.width);
		box.left = Math.min(clientWidth - peek, Math.max(peek - box.width, left));
	} else {
		box.left = Math.min(Math.max(0, clientWidth - box.width), Math.max(0, left));
	}
	box.top = Math.min(Math.max(0, clientHeight - height), Math.max(0, top));
}
function untuck() {
	if (!tuckedSide.value) return;
	const { clientWidth } = document.documentElement;
	const targetLeft = tuckedSide.value === 'left' ? edgeGap : clientWidth - box.width - edgeGap;
	untucking.value = true;
	clearTimeout(untuckTimer);
	fit(targetLeft, box.top, box.width);
	savePlacement();
	untuckTimer = setTimeout(() => { untucking.value = false; }, 200);
}
function savePlacement() {
	try { localStorage.setItem(placementKey, JSON.stringify(box)); } catch { }
}
function resize(origin, corner, width) {
	const { clientWidth, clientHeight } = document.documentElement;
	const anchorX = origin.left + (corner.x < 0 ? origin.width : 0);
	const anchorY = origin.top + (corner.y < 0 ? origin.width / box.ratio : 0);
	const availableX = corner.x < 0 ? Math.min(clientWidth, anchorX) : Math.min(clientWidth, clientWidth - anchorX);
	const availableY = corner.y < 0 ? anchorY : clientHeight - anchorY;
	const nextWidth = Math.min(Math.max(minWidth, availableX), Math.max(minWidth, availableY * box.ratio), Math.max(minWidth, width));
	fit(anchorX - (corner.x < 0 ? nextWidth : 0), anchorY - (corner.y < 0 ? nextWidth / box.ratio : 0), nextWidth);
}
function capturePointer(element, pointerId) {
	try { element?.setPointerCapture?.(pointerId); } catch { }
}
function start(event, corner) {
	if (props.docked) return;
	if (event.pointerType === 'mouse' && event.button !== 0) return;
	untucking.value = false;
	clearTimeout(untuckTimer);
	if (corner) {
		if (drag || pinch) return;
		capturePointer(event.currentTarget, event.pointerId);
		drag = { ...box, x: event.clientX, y: event.clientY, pointer: event.pointerId, corner, touch: event.pointerType === 'touch', moved: true };
		gestureMoved = true;
		dragging.value = true;
		return;
	}
	if (drag?.corner) return;
	capturePointer(event.currentTarget, event.pointerId);
	pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pointerType: event.pointerType });
	if (pointers.size === 1) {
		gestureMoved = false;
		drag = { ...box, x: event.clientX, y: event.clientY, pointer: event.pointerId, corner: null, touch: event.pointerType === 'touch', moved: false };
		if (event.pointerType !== 'touch') dragging.value = true;
	} else if (pointers.size === 2) {
		drag = null;
		gestureMoved = true;
		dragging.value = true;
		hideControls();
		const [p1, p2] = [...pointers.values()];
		const startDist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
		const midX = (p1.x + p2.x) / 2;
		const midY = (p1.y + p2.y) / 2;
		const height = box.width / box.ratio;
		pinch = {
			startDist,
			startWidth: box.width,
			relX: (midX - box.left) / box.width,
			relY: (midY - box.top) / height
		};
	}
}
function move(event) {
	if (pointers.has(event.pointerId)) {
		const entry = pointers.get(event.pointerId);
		entry.x = event.clientX;
		entry.y = event.clientY;
	}
	if (pinch && pointers.size >= 2) {
		const [p1, p2] = [...pointers.values()];
		const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
		const midX = (p1.x + p2.x) / 2;
		const midY = (p1.y + p2.y) / 2;
		const { clientWidth, clientHeight } = document.documentElement;
		const maxWidth = Math.max(1, Math.min(clientWidth, clientHeight * box.ratio));
		const clampedWidth = Math.min(maxWidth, Math.max(Math.min(minWidth, maxWidth), pinch.startWidth * (dist / pinch.startDist)));
		const nextLeft = midX - pinch.relX * clampedWidth;
		const nextTop = midY - pinch.relY * (clampedWidth / box.ratio);
		fit(nextLeft, nextTop, clampedWidth, { allowOffscreen: true });
		return;
	}
	if (!drag || event.pointerId !== drag.pointer) return;
	const dx = event.clientX - drag.x;
	const dy = event.clientY - drag.y;
	if (drag.touch && !drag.corner && !drag.moved) {
		if (Math.hypot(dx, dy) < 6) return;
		drag.moved = true;
		gestureMoved = true;
		dragging.value = true;
		hideControls();
	}
	if (drag.corner) {
		// Project the pointer delta onto the resize diagonal.
		const widthDelta = (dx * drag.corner.x + dy * drag.corner.y / box.ratio) / (1 + 1 / box.ratio ** 2);
		resize(drag, drag.corner, drag.width + widthDelta);
	} else fit(drag.left + dx, drag.top + dy, drag.width, { allowOffscreen: true });
}
function end(event) {
	if (drag?.corner && event.pointerId === drag.pointer) {
		drag = null;
		dragging.value = false;
		savePlacement();
		return;
	}
	if (!pointers.has(event.pointerId)) return;
	const entry = pointers.get(event.pointerId);
	pointers.delete(event.pointerId);
	if (pinch && pointers.size < 2) {
		pinch = null;
		savePlacement();
		if (pointers.size === 1) {
			const [remId, rem] = [...pointers.entries()][0];
			drag = { ...box, x: rem.x, y: rem.y, pointer: remId, corner: null, touch: rem.pointerType === 'touch', moved: true };
			return;
		}
	}
	if (pointers.size === 0) {
		const wasTap = !gestureMoved && entry.pointerType === 'touch';
		drag = null;
		pinch = null;
		dragging.value = false;
		if (wasTap) {
			if (controlsOpen.value) hideControls();
			else showControls();
		} else {
			savePlacement();
		}
	}
}
async function toggleDock(event) {
	const button = event.currentTarget;
	if (controlsOpen.value) scheduleHideControls();
	emit('toggle-dock');
	await nextTick();
	button.focus();
}
function resizeWithKeyboard(event, corner) {
	const step = { ArrowLeft: -16 * corner.x, ArrowRight: 16 * corner.x, ArrowUp: -16 * corner.y, ArrowDown: 16 * corner.y }[event.key];
	if (!step) return;
	event.preventDefault();
	resize(box, corner, box.width + step);
	savePlacement();
}
function schedulePositionQuality() {
	queueMicrotask(positionQuality);
}
function positionQuality() {
	const menu = qualityMenu.value;
	if (!menu.matches(':popover-open')) {
		if (controlsOpen.value) scheduleHideControls();
		return;
	}
	clearTimeout(controlsTimer);
	menu.style.maxHeight = '';
	const pip = panel.value.getBoundingClientRect();
	const { offsetWidth: width, offsetHeight: height } = menu;
	const { clientWidth, clientHeight } = document.documentElement;
	const gap = parseFloat(getComputedStyle(menu).getPropertyValue('--gap'));
	const above = pip.top - 2 * gap;
	const below = clientHeight - pip.bottom - 2 * gap;
	const alignedLeft = Math.max(gap, Math.min(pip.left, clientWidth - width - gap));
	let left = alignedLeft;
	let top = Math.max(gap, Math.min(pip.top, clientHeight - height - gap));
	if (clientWidth - pip.right >= width + 2 * gap) left = pip.right + gap;
	else if (pip.left >= width + 2 * gap) left = pip.left - width - gap;
	else if (above >= height || above >= below && above > 0) {
		if (above < height) menu.style.maxHeight = above + 'px';
		top = pip.top - gap - menu.offsetHeight;
	} else if (below > 0) {
		if (below < height) menu.style.maxHeight = below + 'px';
		top = pip.bottom + gap;
	}
	menu.style.left = left + 'px';
	menu.style.top = top + 'px';
}
function resetQuality() {
	Object.assign(draft, props.defaultQuality);
	emit('quality', draft);
}
function applyQuality() {
	emit('quality', draft);
	qualityMenu.value.hidePopover();
}
function fitViewport() {
	const wasTucked = tuckedSide.value;
	if (wasTucked === 'right') {
		const peek = minPeek(box.width);
		fit(document.documentElement.clientWidth - peek, box.top, box.width, { allowOffscreen: true });
	} else {
		fit(box.left, box.top, box.width, { allowOffscreen: wasTucked === 'left' });
	}
	savePlacement();
	positionQuality();
}
watch(() => props.docked, docked => {
	if (!docked) {
		fit(box.left, box.top, box.width, { allowOffscreen: false });
		savePlacement();
	}
});
function fitImage(event) {
	const { naturalWidth, naturalHeight } = event.currentTarget;
	// Capture dimensions can round by a pixel when stream width changes.
	const ratio = naturalWidth / naturalHeight;
	if (Math.abs(ratio - box.ratio) < 0.01) return;
	box.ratio = ratio;
	fitViewport();
}
onMounted(() => {
	const theme = getComputedStyle(panel.value);
	const width = parseFloat(theme.getPropertyValue('--pip-width'));
	edgeGap = parseFloat(theme.getPropertyValue('--gap')) || 16;
	minWidth = parseFloat(theme.getPropertyValue('--pip-min-width'));
	let saved;
	try { saved = JSON.parse(localStorage.getItem(placementKey)); } catch { }
	if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top) && Number.isFinite(saved.width) && saved.width > 0 && Number.isFinite(saved.ratio) && saved.ratio >= .25 && saved.ratio <= 4) {
		box.ratio = saved.ratio;
		fit(saved.left, saved.top, saved.width, { allowOffscreen: true });
	} else fit(document.documentElement.clientWidth - width - edgeGap, document.documentElement.clientHeight - width / box.ratio - edgeGap, width);
	savePlacement();
	reportSize(props.docked ? panel.value.getBoundingClientRect().width : box.width);
	sizeObserver = new ResizeObserver(([entry]) => reportSize(entry.borderBoxSize?.[0]?.inlineSize ?? panel.value?.getBoundingClientRect().width ?? entry.contentRect.width));
	sizeObserver.observe(panel.value);
	window.addEventListener('resize', fitViewport);
	window.addEventListener('pointerdown', outsidePointerDown, true);
});
onUnmounted(() => {
	clearTimeout(untuckTimer);
	clearTimeout(controlsTimer);
	sizeObserver?.disconnect();
	window.removeEventListener('resize', fitViewport);
	window.removeEventListener('pointerdown', outsidePointerDown, true);
});
</script>

<style scoped>
.game-pip {
	position: fixed;
	z-index: var(--tooltip-layer);
	container-type: inline-size;
	background: #0b0b0b;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 6px;
	box-shadow: 0 14px 36px rgb(0 0 0 / 68%), 0 0 0 1px rgb(0 0 0 / 60%);
	cursor: move;
	user-select: none;
	touch-action: none;
}
.game-pip:hover,
.game-pip:focus-within {
	border-color: color-mix(in srgb, var(--muted) 70%, var(--line));
}
.game-pip.dragging {
	border-color: var(--accent-dim);
	box-shadow: 0 18px 44px rgb(0 0 0 / 75%), 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent);
}
.game-pip.untucking {
	transition: left .18s cubic-bezier(.22, 1, .36, 1);
}
@media (prefers-reduced-motion: reduce) {
	.game-pip.untucking { transition: none; }
}
.game-pip.tucked .pip-bar,
.game-pip.tucked .pip-corner-cue {
	opacity: 0 !important;
	pointer-events: none;
}
.game-pip.tucked .pip-bar button {
	pointer-events: none !important;
}
.pip-untuck-tab {
	position: absolute;
	z-index: 2;
	top: 50%;
	transform: translateY(-50%);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 44px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--accent) 42%, var(--line));
	border-radius: 4px;
	background: rgb(18 18 18 / 88%);
	color: var(--accent);
	backdrop-filter: blur(6px);
	box-shadow: 0 4px 12px rgb(0 0 0 / 50%);
}
.pip-untuck-tab :deep(svg) { width: 15px; height: 15px; }
.pip-untuck-tab:hover {
	background: color-mix(in srgb, var(--accent) 22%, #1d1c14);
	border-color: var(--accent);
	color: var(--white);
}
.tucked-left .pip-untuck-tab { right: 8px; }
.tucked-right .pip-untuck-tab { left: 8px; }
.game-pip.docked {
	position: absolute;
	inset: 0;
	z-index: auto;
	border: 0;
	border-radius: 0;
	box-shadow: none;
	cursor: pointer;
	touch-action: auto;
}
.pip-dock-open {
	position: absolute;
	inset: 0;
	z-index: 0;
	padding: 0;
	border: 0;
	background: transparent;
	cursor: pointer;
}
.pip-dock-open:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: -2px;
}
.pip-viewport {
	position: absolute;
	inset: 0;
	display: grid;
	place-items: center;
	border-radius: inherit;
	overflow: hidden;
	background:
		radial-gradient(circle at 50% 45%, rgb(255 255 255 / 3%), transparent 70%),
		#0b0b0b;
}
.pip-viewport img {
	position: absolute;
	inset: 0;
	display: block;
	width: 100%;
	height: 100%;
	object-fit: contain;
}
.pip-viewport img.smooth { image-rendering: auto; }
.waiting {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 6px;
	padding: 10px;
	color: var(--muted);
	text-align: center;
}
.waiting-icon {
	display: grid;
	place-items: center;
	width: 28px;
	height: 28px;
	border-radius: 4px;
	background: #161616;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	color: color-mix(in srgb, var(--accent) 70%, var(--muted));
}
.waiting-icon :deep(svg) { width: 15px; height: 15px; }
.waiting-text {
	font-size: 11px;
	line-height: 1.3;
	color: var(--muted);
}

.pip-bar {
	position: absolute;
	z-index: 1;
	inset-inline: 0;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	padding: 6px 7px;
	opacity: 0;
	pointer-events: none;
}
.pip-bar-top {
	top: 0;
	padding-bottom: 14px;
	background: linear-gradient(to bottom, rgb(10 10 10 / 86%), rgb(10 10 10 / 42%) 62%, transparent);
}
.pip-bar-bottom {
	bottom: 0;
	align-items: flex-end;
	padding-top: 14px;
	background: linear-gradient(to top, rgb(10 10 10 / 88%), rgb(10 10 10 / 44%) 62%, transparent);
}
.game-pip:not(.docked) .pip-bar-bottom {
	padding: 14px 12px 10px 8px;
}
.game-pip.controls-open .pip-bar,
.game-pip:has(:focus-visible) .pip-bar {
	opacity: 1;
}
.game-pip.controls-open .pip-bar button,
.game-pip:has(:focus-visible) .pip-bar button {
	pointer-events: auto;
}
@media (hover: hover) {
	.game-pip:hover .pip-bar,
	.game-pip:focus-within .pip-bar {
		opacity: 1;
	}
	.game-pip:hover .pip-bar button,
	.game-pip:focus-within .pip-bar button {
		pointer-events: auto;
	}
}

.pip-status {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	height: 22px;
	padding: 0 7px;
	border-radius: 3px;
	background: rgb(16 16 16 / 78%);
	border: 1px solid rgb(255 255 255 / 10%);
	color: var(--text);
	font-size: 10px;
	letter-spacing: .04em;
	text-transform: uppercase;
	backdrop-filter: blur(6px);
}
.pip-live-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--muted);
	flex: none;
}
.pip-live-dot.live {
	background: var(--online);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--online) 24%, transparent);
}
.pip-drag-hint {
	width: 11px;
	height: 11px;
	color: var(--muted);
	opacity: .8;
}

.pip-btn-group {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	margin-left: auto;
}
.pip-ctrl-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	height: 26px;
	min-height: 26px;
	border: 1px solid rgb(255 255 255 / 14%);
	border-radius: 3px;
	background: rgb(18 18 18 / 82%);
	color: var(--text);
	font-size: 11px;
	line-height: 1;
	white-space: nowrap;
	backdrop-filter: blur(6px);
}
.pip-ctrl-btn :deep(svg) { width: 13px; height: 13px; flex: none; }
.pip-ctrl-btn:hover {
	background: rgb(32 32 32 / 94%);
	border-color: color-mix(in srgb, var(--muted) 75%, transparent);
	color: var(--white);
}
.pip-icon-btn {
	width: 26px;
	padding: 0;
}
.pip-icon-btn.active {
	background: color-mix(in srgb, var(--accent) 18%, rgb(20 20 20 / 88%));
	border-color: color-mix(in srgb, var(--accent) 50%, transparent);
	color: var(--accent);
}
.pip-close-btn:hover {
	background: color-mix(in srgb, var(--danger) 38%, rgb(24 14 14 / 94%));
	border-color: color-mix(in srgb, var(--error) 60%, transparent);
	color: #ffd8d8;
}
.pip-pill-btn {
	padding: 0 8px;
}
.pip-expand {
	width: 36px;
	height: 36px;
	min-height: 36px;
	padding: 0;
	border-radius: 4px;
	background: color-mix(in srgb, var(--accent) 14%, rgb(18 18 16 / 86%));
	border-color: color-mix(in srgb, var(--accent) 44%, transparent);
	color: var(--accent);
}
.pip-expand :deep(svg) { width: 19px; height: 19px; }
.pip-expand:hover {
	background: color-mix(in srgb, var(--accent) 26%, rgb(28 27 18 / 95%));
	border-color: var(--accent);
	color: var(--white);
}

.pip-corner-cue {
	position: absolute;
	right: 3px;
	bottom: 3px;
	width: 7px;
	height: 7px;
	border-right: 1.5px solid color-mix(in srgb, var(--accent) 60%, var(--muted));
	border-bottom: 1.5px solid color-mix(in srgb, var(--accent) 60%, var(--muted));
	border-radius: 0 0 2px 0;
	opacity: 0;
	pointer-events: none;
}
.game-pip.controls-open .pip-corner-cue,
.game-pip.dragging .pip-corner-cue {
	opacity: .85;
}
@media (hover: hover) {
	.game-pip:hover .pip-corner-cue {
		opacity: .85;
	}
}

.resize-handle {
	position: absolute;
	width: var(--touch);
	height: var(--touch);
	padding: 0;
	background: transparent;
	cursor: nwse-resize;
	touch-action: none;
	clip-path: polygon(0 0, 100% 0, 100% 50%, 50% 50%, 50% 100%, 0 100%);
}
.resize-handle:focus-visible { background: var(--accent-dim); }
.resize-handle.top-left { top: 0; left: 0; translate: -50% -50%; }
.resize-handle.top-right { top: 0; right: 0; translate: 50% -50%; scale: -1 1; cursor: nesw-resize; }
.resize-handle.bottom-left { bottom: 0; left: 0; translate: -50% 50%; scale: 1 -1; cursor: nesw-resize; }
.resize-handle.bottom-right { bottom: 0; right: 0; translate: 50% 50%; scale: -1; }

.pip-quality {
	display: block;
	position: fixed;
	inset: auto;
	margin: 0;
	padding: 0;
	width: min(var(--pip-width), calc(100vw - 2 * var(--gap)));
	height: auto;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 5px;
	background: #151515;
	color: var(--text);
	box-shadow: 0 14px 36px rgb(0 0 0 / 65%);
	overflow: hidden;
}
.pip-quality:not(:popover-open) { display: none; }
.pip-quality-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.pip-quality-heading {
	color: var(--white);
	font-size: 12px;
	letter-spacing: .01em;
}
.pip-quality-summary {
	color: var(--muted);
	font-size: 10.5px;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.pip-quality-body {
	display: grid;
	gap: 10px;
	padding: 12px;
}
.pip-quality-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.pip-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 28px;
	padding: 4px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #222222;
	color: var(--text);
	font-size: 11.5px;
}
.pip-btn:hover:not(:disabled) { background: #2f2f2f; border-color: var(--muted); color: var(--white); }
.pip-btn-accent { background: #2d2b18; border-color: var(--accent-dim); color: var(--accent); }
.pip-btn-accent:hover:not(:disabled) { background: #3d3a1e; border-color: var(--accent); color: var(--white); }

@container (max-width: 230px) {
	.pip-bar { padding: 5px; gap: 4px; }
	.pip-bar-top { padding-bottom: 10px; }
	.pip-bar-bottom { padding-top: 10px; }
	.pip-pill-label { display: none; }
	.pip-pill-btn { width: 26px; padding: 0; }
	.pip-status { padding: 0 5px; gap: 4px; }
	.pip-drag-hint { display: none; }
	.waiting-text { font-size: 10px; }
}
@container (max-width: 155px) {
	.pip-status { display: none; }
	.pip-ctrl-btn { height: 22px; min-height: 22px; }
	.pip-icon-btn,
	.pip-pill-btn { width: 22px; }
	.pip-ctrl-btn :deep(svg) { width: 12px; height: 12px; }
	.pip-expand { width: 28px; height: 28px; min-height: 28px; }
	.pip-expand :deep(svg) { width: 15px; height: 15px; }
}
</style>
