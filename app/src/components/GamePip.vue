<template>
	<section ref="panel" class="game-pip" aria-label="Game picture-in-picture" data-local-keys
		:style="{ left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', aspectRatio: box.ratio }"
		@pointerdown="start($event)" @pointermove="move" @lostpointercapture="end">
		<img v-if="image" :src="image" alt="Live Minecraft game view" draggable="false" @load="fitImage">
		<span v-else>Waiting for game view...</span>
		<div class="pip-actions">
			<button class="text-button" type="button" popovertarget="pip-quality"
				aria-label="PiP streaming quality" title="PiP streaming quality" @pointerdown.stop><UiIcon name="settings" /></button>
			<button class="text-button" type="button" aria-label="Open Control streaming settings" title="Open Control streaming settings"
				@pointerdown.stop @click="emit('open-streaming')"><UiIcon name="expand-screen" /></button>
			<button class="text-button" type="button" aria-label="Close picture-in-picture" title="Close picture-in-picture"
				@pointerdown.stop @click="emit('close')"><UiIcon name="close" /></button>
		</div>
		<button v-for="corner in corners" :key="corner.name" class="text-button resize-handle" :class="corner.name"
			type="button" :aria-label="'Resize picture-in-picture from ' + corner.name"
			@pointerdown.stop="start($event, corner)" @keydown="resizeWithKeyboard($event, corner)"><span aria-hidden="true">&#9698;</span></button>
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
import { onMounted, onUnmounted, reactive, useTemplateRef } from 'vue';
import UiIcon from './UiIcon.vue';

import PreviewQualityFields from './PreviewQualityFields.vue';

const props = defineProps({ image: String, quality: { type: Object, required: true }, defaultQuality: { type: Object, required: true } });
const draft = reactive({ ...props.quality });
const pipRates = [1, 2, 5, 7, 10, 12, 15, 20];
const corners = [
	{ name: 'top-left', x: -1, y: -1 },
	{ name: 'top-right', x: 1, y: -1 },
	{ name: 'bottom-left', x: -1, y: 1 },
	{ name: 'bottom-right', x: 1, y: 1 }
];
const emit = defineEmits(['open-streaming', 'close', 'quality']);
const qualityMenu = useTemplateRef('quality-menu');
const panel = useTemplateRef('panel');
const box = reactive({ left: 0, top: 0, width: 0, ratio: 16 / 9 });
let drag;
let minWidth;

function fit(left, top, width) {
	const { clientWidth, clientHeight } = document.documentElement;
	const viewportWidth = Math.min(clientWidth, clientHeight * box.ratio);
	box.width = Math.min(viewportWidth, Math.max(minWidth, width));
	box.left = Math.min(clientWidth - box.width, Math.max(0, left));
	box.top = Math.min(clientHeight - box.width / box.ratio, Math.max(0, top));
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
	if (event.button !== 0 || drag) return;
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
	if (event.pointerId === drag?.pointer) drag = null;
}
function resizeWithKeyboard(event, corner) {
	const step = { ArrowLeft: -16 * corner.x, ArrowRight: 16 * corner.x, ArrowUp: -16 * corner.y, ArrowDown: 16 * corner.y }[event.key];
	if (!step) return;
	event.preventDefault();
	resize(box, corner, box.width + step);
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
	fit(document.documentElement.clientWidth - width - gap, document.documentElement.clientHeight - width / box.ratio - gap, width);
	window.addEventListener('resize', fitViewport);
});
onUnmounted(() => window.removeEventListener('resize', fitViewport));
</script>

<style scoped>
.game-pip { position: fixed; z-index: var(--tooltip-layer); display: grid; place-items: center; overflow: hidden; background: var(--world-screen-off); box-shadow: var(--pip-shadow); cursor: move; user-select: none; touch-action: none; }
.game-pip img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain; }
.pip-actions button, .resize-handle { padding: var(--gap-sm); background: var(--dark-panel); }
.pip-actions { position: absolute; z-index: 1; display: flex; gap: var(--gap-xs); top: var(--gap-xs); right: var(--touch); opacity: 0; pointer-events: none; }
.game-pip:hover .pip-actions, .game-pip:focus-within .pip-actions { opacity: 1; pointer-events: auto; }
.resize-handle { position: absolute; cursor: nwse-resize; opacity: 0; }
.game-pip:hover .resize-handle, .resize-handle:focus-visible { opacity: 1; }
.resize-handle.top-left { top: 0; left: 0; }
.resize-handle.top-left span { transform: rotate(180deg); }
.resize-handle.top-right { top: 0; right: 0; cursor: nesw-resize; }
.resize-handle.top-right span { transform: rotate(-90deg); }
.resize-handle.bottom-left { bottom: 0; left: 0; cursor: nesw-resize; }
.resize-handle.bottom-left span { transform: rotate(90deg); }
.resize-handle.bottom-right { bottom: 0; right: 0; }
.resize-handle span { display: block; }
.pip-quality { position: fixed; inset: auto; margin: 0; width: min(var(--pip-width), calc(100vw - 2 * var(--gap))); }
.pip-quality-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--gap-xs); }
.pip-quality:popover-open { display: grid; gap: var(--gap-sm); }
@media (hover: none) {
	.pip-actions { opacity: 1; pointer-events: auto; }
}
</style>
