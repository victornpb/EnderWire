<template>
	<section class="world-controls" aria-label="World controls">
		<div v-if="state.protocolVersion < 6" class="message-bar">Install the updated mod to use binary previews and cursor controls.</div>
		<template v-else>
			<div class="panel-heading"><h1>World</h1><button class="game-button" @click="togglePreview"><span v-if="ui.preview">Hide game view</span><span v-else>Show game view</span></button></div>
			<div v-if="ui.preview" class="preview-controls"><label>Preview FPS<select v-model.number="ui.fps" aria-label="Preview FPS" @change="setFps"><option v-for="fps in rates" :key="fps" :value="fps">{{ fps }}</option></select></label><button v-if="ui.captured" class="game-button" @click="release">Release cursor (Esc)</button><button v-else class="game-button" :disabled="!canControl" @click="captureCursor">Capture cursor</button></div>
			<div class="world-layout" :class="{ 'with-preview': ui.preview }">
				<div v-if="ui.preview" class="preview-pane">
					<p v-if="ui.captureError" class="error" role="alert">{{ ui.captureError }}</p>
					<div ref="game-view" class="game-view" :class="{ controllable: canControl, captured: ui.captured }" @pointerdown="startLook" @pointermove="dragLook" @pointerup="endLook" @pointercancel="endLook" @lostpointercapture="endLook" @contextmenu.prevent>
						<img v-if="ui.frame?.session === state.session && ui.frame?.image" :src="ui.frame.image" alt="Live Minecraft game view" draggable="false">
						<div v-else class="preview-placeholder">Waiting for game view...</div>
						<span v-if="ui.captured" class="preview-label">Cursor captured. Left: mine. Right: use. Esc: release.</span><span v-else class="preview-label">{{ ui.fps }} FPS target. Drag to look, or capture cursor.</span>
					</div>
				</div>
				<div class="input-pane">
					<p v-if="!canControl" class="world-hint"><span v-if="!state.enabled">Enable controls to move and interact.</span><span v-else>Resume the game and close its menus to move and interact.</span></p>
					<div v-if="state.target?.type === 'block'" class="target-line">Looking at: {{ state.target.name }} ({{ state.target.x }}, {{ state.target.y }}, {{ state.target.z }})</div>
					<div v-else-if="state.target?.type === 'entity'" class="target-line">Looking at: {{ state.target.name }}</div>
					<div v-else class="target-line">Looking at: air</div>
					<div class="control-groups">
						<div class="movement-pad" role="group" aria-label="Movement">
							<button v-for="control in movement" :key="control.id" class="game-button hold-button" :class="[control.position, { held: ui.held.includes(control.id) }]" :disabled="!canControl" :aria-label="control.label" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">{{ control.key }}</button>
						</div>
						<div class="action-pad" role="group" aria-label="Player actions">
							<button v-for="control in actions" :key="control.id" class="game-button hold-button" :class="{ held: ui.held.includes(control.id) }" :disabled="!canControl" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">{{ control.label }}</button>
						</div>
					</div>
					<div class="look-buttons" role="group" aria-label="Look direction"><button class="game-button" :disabled="!canControl" @click="input.look(-15, 0)">Look left</button><button class="game-button" :disabled="!canControl" @click="input.look(15, 0)">Look right</button><button class="game-button" :disabled="!canControl" @click="input.look(0, -15)">Look up</button><button class="game-button" :disabled="!canControl" @click="input.look(0, 15)">Look down</button></div>
					<button class="game-button stop-button" @click="release">Release all inputs</button>
					<p class="world-hint">Hold buttons to move, mine, or use an item. Keyboard: WASD, Space, Shift, Ctrl, and hotbar keys 1-9. Input expires if the connection stops.</p>
				</div>
			</div>
		</template>
	</section>
</template>
<script setup>
import { computed, onMounted, onUnmounted, reactive, watch, useTemplateRef } from 'vue';
import { createInputController } from '../remote.js';
const props = defineProps({ remote: { type: Object, required: true }, state: { type: Object, required: true }, enabled: Boolean });
const emit = defineEmits(['error', 'hotbar']);
const gameView = useTemplateRef('game-view');
const rates = [1, 2, 5, 10, 15, 20];
const fpsKey = `${__APP_SLUG_NAME__}:preview-fps`;
let savedFps = 10;
try { const value = JSON.parse(localStorage.getItem(fpsKey)); if (rates.includes(value)) savedFps = value; } catch { }
const ui = reactive({ held: [], preview: true, fps: savedFps, frame: null, pointer: null, x: 0, y: 0, captured: false, captureError: '' });
const canControl = computed(() => props.enabled && props.state.screen?.gameplay === true);
const movement = [{ id: 'forward', label: 'Move forward', key: 'W', position: 'forward' }, { id: 'left', label: 'Move left', key: 'A', position: 'left' }, { id: 'back', label: 'Move backward', key: 'S', position: 'back' }, { id: 'right', label: 'Move right', key: 'D', position: 'right' }];
const actions = [{ id: 'jump', label: 'Jump' }, { id: 'sneak', label: 'Sneak' }, { id: 'sprint', label: 'Sprint' }, { id: 'attack', label: 'Attack / mine' }, { id: 'use', label: 'Use / place' }];
const input = createInputController({ remote: props.remote, getState: () => props.state, onError: error => { ui.held = []; emit('error', error.message); } });
const keys = { KeyW: 'forward', KeyA: 'left', KeyS: 'back', KeyD: 'right', ArrowUp: 'forward', ArrowLeft: 'left', ArrowDown: 'back', ArrowRight: 'right', Space: 'jump', ShiftLeft: 'sneak', ShiftRight: 'sneak', ControlLeft: 'sprint', ControlRight: 'sprint' };
let previewStream;
let disposed = false;
let decoding = false;
let pendingFrame;
let capturedElement;

function press(name, down) {
	if (down && !canControl.value) return;
	if (down === ui.held.includes(name)) return;
	if (down) ui.held.push(name); else ui.held = ui.held.filter(control => control !== name);
	input.set(name, down);
}
function hold(event, name) {
	if (event.button !== 0 || !canControl.value) return;
	event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); press(name, true);
}
function unhold(event, name) { press(name, false); }
function release() { ui.held = []; ui.pointer = null; input.release(); if (capturedElement && document.pointerLockElement === capturedElement) document.exitPointerLock(); }
async function captureCursor() {
	if (!canControl.value || !gameView.value) return;
	ui.captureError = '';
	if (!gameView.value.requestPointerLock) { ui.captureError = 'Cursor capture is unavailable in this browser. Drag the game view to look.'; return; }
	try { capturedElement = gameView.value; await capturedElement.requestPointerLock(); if (disposed || !canControl.value) release(); }
	catch { ui.captureError = 'Cursor capture failed. Click Capture cursor to try again, or drag the game view to look.'; }
}
function captureChange() {
	ui.captured = Boolean(gameView.value && document.pointerLockElement === gameView.value);
	if (!ui.captured || !canControl.value) release();
}
function captureError() { ui.captureError = 'Cursor capture failed. Click Capture cursor to try again, or drag the game view to look.'; }
function relativeLook(event) { if (ui.captured && canControl.value) input.look(event.movementX * 0.25, event.movementY * 0.25); }
function capturedDown(event) { if (ui.captured && canControl.value && [0, 2].includes(event.button)) { event.preventDefault(); press(event.button === 0 ? 'attack' : 'use', true); } }
function capturedUp(event) { if (ui.captured && [0, 2].includes(event.button)) press(event.button === 0 ? 'attack' : 'use', false); }
function capturedWheel(event) { if (ui.captured && canControl.value && event.deltaY) { event.preventDefault(); emit('hotbar', (props.state.player.selectedSlot + (event.deltaY > 0 ? 1 : 8)) % 9); } }
function startLook(event) {
	if (!canControl.value || ui.captured || event.button !== 0) return;
	event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); ui.pointer = event.pointerId; ui.x = event.clientX; ui.y = event.clientY;
}
function dragLook(event) {
	if (ui.captured || ui.pointer !== event.pointerId || !canControl.value) return;
	input.look((event.clientX - ui.x) * 0.25, (event.clientY - ui.y) * 0.25); ui.x = event.clientX; ui.y = event.clientY;
}
function endLook(event) { if (ui.pointer === event.pointerId) ui.pointer = null; }
function keyDown(event) {
	if (event.code === 'Escape' && ui.captured) { release(); return; }
	if (!canControl.value || event.defaultPrevented || event.target.closest('input, textarea, select, [contenteditable="true"], [data-local-keys]')) return;
	if (/^Digit[1-9]$/.test(event.code)) { event.preventDefault(); if (!event.repeat) emit('hotbar', Number(event.code.slice(5)) - 1); return; }
	const name = keys[event.code];
	if (name) { event.preventDefault(); if (!event.repeat) press(name, true); }
}
function keyUp(event) { const name = keys[event.code]; if (name && ui.held.includes(name)) { event.preventDefault(); press(name, false); } }
function visibility() { if (document.hidden) release(); }
async function showFrame(frame) {
	if (disposed || !ui.preview || frame.session !== props.state.session) return;
	pendingFrame = frame;
	if (decoding) return;
	decoding = true;
	try {
		while (pendingFrame && !disposed && ui.preview) {
			const next = pendingFrame; pendingFrame = undefined;
			const url = URL.createObjectURL(new Blob([next.jpeg], { type: 'image/jpeg' }));
			let used = false;
			try {
				const image = new Image(); image.src = url; await image.decode();
				if (!disposed && ui.preview && next.session === props.state.session && !document.hidden) {
					if (ui.frame) URL.revokeObjectURL(ui.frame.image);
					ui.frame = { session: next.session, image: url }; used = true;
				}
			} catch { if (!disposed) emit('error', 'Could not decode preview frame'); }
			finally { if (!used) URL.revokeObjectURL(url); }
		}
	} finally { decoding = false; }
}
function subscribeFrames() {
	previewStream?.close(); previewStream = undefined; pendingFrame = undefined;
	if (ui.preview && !document.hidden) previewStream = props.remote.frames({ fps: ui.fps, onFrame: showFrame, onError: error => emit('error', error) });
}
function setFps() { try { localStorage.setItem(fpsKey, JSON.stringify(ui.fps)); } catch { } previewStream?.setFps(ui.fps); }
function togglePreview() { if (ui.preview) release(); ui.preview = !ui.preview; subscribeFrames(); }
function frameVisibility() { subscribeFrames(); }
// Menus and connection changes can happen without any browser pointer event.
watch(canControl, active => { if (!active) release(); });
onMounted(() => {
	window.addEventListener('keydown', keyDown);
	window.addEventListener('keyup', keyUp);
	window.addEventListener('blur', release);
	document.addEventListener('visibilitychange', visibility);
	document.addEventListener('visibilitychange', frameVisibility);
	document.addEventListener('pointerlockchange', captureChange);
	document.addEventListener('pointerlockerror', captureError);
	document.addEventListener('mousemove', relativeLook);
	document.addEventListener('mousedown', capturedDown);
	document.addEventListener('mouseup', capturedUp);
	document.addEventListener('wheel', capturedWheel, { passive: false });
	subscribeFrames();
});
onUnmounted(() => {
	disposed = true; release(); previewStream?.close(); input.close();
	if (ui.frame) URL.revokeObjectURL(ui.frame.image);
	window.removeEventListener('keydown', keyDown);
	window.removeEventListener('keyup', keyUp);
	window.removeEventListener('blur', release);
	document.removeEventListener('visibilitychange', visibility);
	document.removeEventListener('visibilitychange', frameVisibility);
	document.removeEventListener('pointerlockchange', captureChange);
	document.removeEventListener('pointerlockerror', captureError);
	document.removeEventListener('mousemove', relativeLook);
	document.removeEventListener('mousedown', capturedDown);
	document.removeEventListener('mouseup', capturedUp);
	document.removeEventListener('wheel', capturedWheel);
});
</script>
<style scoped>
.world-controls { display: flex; flex-direction: column; gap: var(--panel-gap); container-type: inline-size; }
.world-layout, .preview-pane, .input-pane { display: flex; flex-direction: column; gap: var(--panel-gap); min-width: 0; }
@container (min-width: 950px) { .world-layout.with-preview { display: grid; grid-template-columns: minmax(0, 1fr) var(--world-panel-width); align-items: start; } .with-preview .control-groups { grid-template-columns: minmax(0, 1fr); } }
.preview-controls { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--gap-sm); }
.preview-controls label { display: flex; align-items: center; gap: var(--gap-sm); color: var(--muted); font-size: var(--control-label-size); }
.game-view { position: relative; aspect-ratio: 16 / 9; overflow: hidden; background: var(--input); border: var(--control-border); touch-action: none; user-select: none; }
.game-view.controllable { cursor: crosshair; }
.game-view.captured { cursor: none; }
.game-view img { display: block; width: 100%; height: 100%; object-fit: contain; image-rendering: auto; pointer-events: none; }
.preview-placeholder { display: grid; place-items: center; height: 100%; color: var(--muted); }
.preview-label { position: absolute; bottom: var(--gap-xs); left: var(--gap-xs); padding: var(--gap-xs); background: var(--dark-panel); font-size: var(--control-label-size); pointer-events: none; }
.target-line, .world-hint { color: var(--muted); font-size: var(--control-label-size); }
.control-groups { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); gap: var(--gap); }
.movement-pad { display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, var(--world-button-height)); gap: var(--gap-xs); }
.forward { grid-column: 2; grid-row: 1; } .left { grid-column: 1; grid-row: 2; } .back { grid-column: 2; grid-row: 2; } .right { grid-column: 3; grid-row: 2; }
.action-pad { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--gap-xs); }
.hold-button { touch-action: none; user-select: none; padding-inline: var(--gap-xs); }
.hold-button.held { background: var(--button-active); color: var(--accent); border-color: var(--accent); }
.look-buttons { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--gap-xs); }
.look-buttons .game-button { padding-inline: var(--gap-xs); }
@container (max-width: 560px) { .control-groups { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: var(--gap-sm); } .movement-pad { align-self: center; width: 100%; } .action-pad { grid-template-columns: repeat(2, 1fr); } .look-buttons { grid-template-columns: repeat(2, 1fr); } .game-view.controllable { position: sticky; top: var(--gap-xs); z-index: 2; } }
</style>
