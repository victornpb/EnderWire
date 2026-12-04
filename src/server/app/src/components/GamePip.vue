<template>
	<section ref="panel" class="game-pip" :class="{ docked }" aria-label="Game picture-in-picture" data-local-keys
		:style="[{ '--pip-ratio': box.ratio }, !docked && { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', aspectRatio: box.ratio }]"
		@pointerdown="start($event)" @pointermove="move" @lostpointercapture="end">
		<img v-if="image" :src="image" alt="Live Minecraft game view" draggable="false" @load="fitImage">
		<span v-else class="waiting">Waiting for game view...</span>
		<div class="pip-actions">
			<button v-if="canDock" class="text-button" type="button" aria-label="Dock picture-in-picture" title="Dock or float picture-in-picture"
				:aria-pressed="docked" @pointerdown.stop @click="toggleDock"><UiIcon name="pip-dock" /></button>
			<button class="text-button" type="button" aria-label="Close picture-in-picture" title="Close picture-in-picture"
				@pointerdown.stop @click="emit('close')"><UiIcon name="close" /></button>
		</div>
		<div class="pip-actions pip-bottom">
			<button class="text-button pip-quality-button" type="button" popovertarget="pip-quality"
				aria-label="PiP streaming quality" title="PiP streaming quality" @pointerdown.stop><UiIcon name="settings" /></button>
			<button class="text-button pip-expand" type="button" aria-label="Open Control streaming settings" title="Open Control streaming settings"
				@pointerdown.stop @click="emit('open-streaming')"><UiIcon name="expand-screen" /></button>
		</div>
		<template v-if="!docked">
			<button v-for="corner in corners" :key="corner.name" class="text-button resize-handle" :class="corner.name"
				type="button" :aria-label="'Resize picture-in-picture from ' + corner.name"
				@pointerdown.stop="start($event, corner)" @keydown="resizeWithKeyboard($event, corner)"></button>
		</template>
	</section>
	<form id="pip-quality" ref="quality-menu" class="info-popover pip-quality" popover aria-label="Picture-in-picture quality"
		data-local-keys @toggle="positionQuality" @submit.prevent="applyQuality">
		<PreviewQualityFields :draft="draft" label="PiP" :rates="pipRates" />
		<div class="pip-quality-actions">
			<button class="game-button" type="button" @click="resetQuality">Reset to default</button>
			<button class="game-button" type="submit" aria-label="Apply PiP settings">Apply</button>
		</div>
	</form>
</template>

<script setup>
import { nextTick, onMounted, onUnmounted, reactive, useTemplateRef } from 'vue';
import UiIcon from './UiIcon.vue';

import PreviewQualityFields from './PreviewQualityFields.vue';

const props = defineProps({ image: String, quality: { type: Object, required: true }, defaultQuality: { type: Object, required: true }, docked: Boolean, canDock: Boolean });
const draft = reactive({ ...props.quality });
const pipRates = [1, 2, 5, 7, 10, 12, 15, 20];
const corners = [
	{ name: 'top-left', x: -1, y: -1 },
	{ name: 'top-right', x: 1, y: -1 },
	{ name: 'bottom-left', x: -1, y: 1 },
	{ name: 'bottom-right', x: 1, y: 1 }
];
const emit = defineEmits(['open-streaming', 'close', 'quality', 'toggle-dock']);
const qualityMenu = useTemplateRef('quality-menu');
const panel = useTemplateRef('panel');
const placementKey = `${__APP_SLUG_NAME__}:pip-placement`;
const box = reactive({ left: 0, top: 0, width: 0, ratio: 16 / 9 });
let drag;
let minWidth;

function fit(left, top, width) {
	const { clientWidth, clientHeight } = document.documentElement;
	const maxWidth = Math.max(1, Math.min(clientWidth, clientHeight * box.ratio));
	box.width = Math.min(maxWidth, Math.max(Math.min(minWidth, maxWidth), width));
	box.left = Math.min(clientWidth - box.width, Math.max(0, left));
	box.top = Math.min(clientHeight - box.width / box.ratio, Math.max(0, top));
}
function savePlacement() {
	try { localStorage.setItem(placementKey, JSON.stringify(box)); } catch { }
}
function resize(origin, corner, width) {
	const { clientWidth, clientHeight } = document.documentElement;
	const anchorX = origin.left + (corner.x < 0 ? origin.width : 0);
	const anchorY = origin.top + (corner.y < 0 ? origin.width / box.ratio : 0);
	const availableX = corner.x < 0 ? anchorX : clientWidth - anchorX;
	const availableY = corner.y < 0 ? anchorY : clientHeight - anchorY;
	const nextWidth = Math.min(availableX, availableY * box.ratio, Math.max(minWidth, width));
	fit(anchorX - (corner.x < 0 ? nextWidth : 0), anchorY - (corner.y < 0 ? nextWidth / box.ratio : 0), nextWidth);
}
function start(event, corner) {
	if (props.docked || event.button !== 0 || drag) return;
	event.currentTarget.setPointerCapture(event.pointerId);
	drag = { ...box, x: event.clientX, y: event.clientY, pointer: event.pointerId, corner };
}
function move(event) {
	if (event.pointerId !== drag?.pointer) return;
	const dx = event.clientX - drag.x;
	const dy = event.clientY - drag.y;
	if (drag.corner) {
		// Project the pointer delta onto the resize diagonal.
		const widthDelta = (dx * drag.corner.x + dy * drag.corner.y / box.ratio) / (1 + 1 / box.ratio ** 2);
		resize(drag, drag.corner, drag.width + widthDelta);
	} else fit(drag.left + dx, drag.top + dy, drag.width);
}
function end(event) {
	if (event.pointerId === drag?.pointer) { drag = null; savePlacement(); }
}
async function toggleDock(event) {
	const button = event.currentTarget;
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
function positionQuality() {
	const menu = qualityMenu.value;
	if (!menu.matches(':popover-open')) return;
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
	fit(box.left, box.top, box.width);
	savePlacement();
	positionQuality();
}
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
	const gap = parseFloat(theme.getPropertyValue('--gap'));
	minWidth = parseFloat(theme.getPropertyValue('--pip-min-width'));
	let saved;
	try { saved = JSON.parse(localStorage.getItem(placementKey)); } catch { }
	if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top) && Number.isFinite(saved.width) && saved.width > 0 && Number.isFinite(saved.ratio) && saved.ratio >= .25 && saved.ratio <= 4) {
		box.ratio = saved.ratio;
		fit(saved.left, saved.top, saved.width);
	} else fit(document.documentElement.clientWidth - width - gap, document.documentElement.clientHeight - width / box.ratio - gap, width);
	savePlacement();
	window.addEventListener('resize', fitViewport);
});
onUnmounted(() => window.removeEventListener('resize', fitViewport));
</script>

<style scoped>
.game-pip { position: fixed; z-index: var(--tooltip-layer); display: grid; place-items: center; container-type: inline-size; background: var(--world-screen-off); box-shadow: var(--pip-shadow); cursor: move; user-select: none; touch-action: none; }
.game-pip.docked { position: absolute; inset: 0; z-index: auto; box-shadow: none; cursor: auto; touch-action: auto; }
.game-pip img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain; }
.waiting { padding: var(--gap-xs); font-size: var(--control-label-size); text-align: center; }
.pip-actions button { padding: var(--gap-sm); background: var(--dark-panel); }
.pip-actions { position: absolute; z-index: 1; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--gap-xs); top: var(--gap-xs); inset-inline: var(--gap-xs); opacity: 0; pointer-events: none; }
.pip-bottom { top: auto; bottom: var(--gap-sm); flex-wrap: nowrap; justify-content: space-between; align-items: end; gap: var(--gap-xs); }
.pip-bottom .pip-quality-button { padding-inline: var(--gap-xs); }
.pip-bottom .pip-expand { width: max(var(--touch), 25cqw); min-height: 0; aspect-ratio: var(--pip-ratio); padding: var(--gap-xs); background: color-mix(in srgb, var(--dark-panel) 68%, transparent); }
.pip-bottom .pip-expand:hover, .pip-bottom .pip-expand:focus-visible { background: var(--dark-panel); }
.pip-expand :deep(svg) { width: max(var(--icon-size), 10cqw); height: auto; }
.game-pip:hover .pip-actions, .game-pip:focus-within .pip-actions { opacity: 1; }
.game-pip:hover .pip-actions button, .game-pip:focus-within .pip-actions button { pointer-events: auto; }
.resize-handle { position: absolute; width: var(--touch); height: var(--touch); padding: 0; cursor: nwse-resize; touch-action: none; clip-path: polygon(0 0, 100% 0, 100% 50%, 50% 50%, 50% 100%, 0 100%); }
.resize-handle:focus-visible { background: var(--accent-dim); }
.resize-handle.top-left { top: 0; left: 0; translate: -50% -50%; }
.resize-handle.top-right { top: 0; right: 0; translate: 50% -50%; scale: -1 1; cursor: nesw-resize; }
.resize-handle.bottom-left { bottom: 0; left: 0; translate: -50% 50%; scale: 1 -1; cursor: nesw-resize; }
.resize-handle.bottom-right { bottom: 0; right: 0; translate: 50% 50%; scale: -1; }
.pip-quality { position: fixed; inset: auto; margin: 0; width: min(var(--pip-width), calc(100vw - 2 * var(--gap))); }
.pip-quality-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--gap-xs); }
.pip-quality:popover-open { display: grid; gap: var(--gap-sm); }
@media (hover: none) {
	.pip-actions { opacity: 1; }
	.pip-actions button { pointer-events: auto; }
}
</style>
