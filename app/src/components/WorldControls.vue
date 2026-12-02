<template>
	<section class="world-controls" aria-label="World controls">
		<header class="world-heading">
			<h1 class="sr-only">World</h1>
			<div class="world-info">
				<button v-if="state.player" type="button" class="world-readout coordinates" aria-label="Redact coordinates" :aria-pressed="ui.redactCoords" @click="toggleCoords" data-local-keys>
					<UiIcon name="world" /><span class="readout-label">XYZ</span>
					<strong v-if="ui.redactCoords">&bull;&bull;&bull; / &bull;&bull;&bull; / &bull;&bull;&bull;</strong>
					<strong v-else>{{ Math.floor(state.player.x) }} / {{ Math.floor(state.player.y) }} / {{ Math.floor(state.player.z) }}</strong>
				</button>
				<div v-if="state.protocolVersion >= 6" class="world-readout target-line">
					<span class="readout-label">Looking at</span>
					<strong v-if="state.target?.type === 'block' || state.target?.type === 'entity'" :title="state.target.name">{{ state.target.name }}</strong>
					<strong v-else>Air</strong>
					<span v-if="state.target?.type === 'block' && !ui.redactCoords" class="target-position">{{ state.target.x }} / {{ state.target.y }} / {{ state.target.z }}</span>
				</div>
			</div>
			<div v-if="state.protocolVersion >= 6" class="world-tools">
				<button class="game-button" :aria-expanded="ui.preview" @click="togglePreview">
					<span v-if="ui.preview">Hide view</span>
					<span v-else>Show view</span>
				</button>
				<button class="game-button" :aria-expanded="ui.controls !== 'off'" @click="cycleControls">
					Controls
					<span v-if="ui.controls === 'off'">Off</span>
					<span v-else-if="ui.controls === 'overlay' && ui.preview">Touch</span>
					<span v-else>Panel</span>
				</button>
				<label v-if="ui.preview">FPS <select v-model.number="ui.fps" aria-label="Preview FPS" @change="setFps"><option v-for="fps in rates" :key="fps" :value="fps">{{ fps }}</option></select></label>
				<button class="game-button stop-button" @click="release">Release inputs</button>
			</div>
		</header>
		<p v-if="ui.preview && ui.captureError" class="error" role="alert">{{ ui.captureError }}</p>
		<p v-else-if="ui.captured" class="world-hint">Left click to mine, right click to use, Esc to release.</p>
		<div v-if="state.protocolVersion < 6" class="message-bar">Install the updated mod to use binary previews and cursor controls.</div>
		<div class="world-layout" :class="{ 'with-preview': ui.preview && state.protocolVersion >= 6, 'with-overlay': touchOverlay, 'with-panel': ui.controls === 'panel' }">
			<section v-if="ui.preview && state.protocolVersion >= 6" class="preview-pane" aria-label="Game view">
				<div ref="game-view" class="game-view" :class="{ controllable: canControl, captured: ui.captured }" @pointerdown="startLook" @pointermove="dragLook" @pointerup="endLook" @pointercancel="endLook" @lostpointercapture="endLook" @contextmenu.prevent>
					<img v-if="ui.frame?.session === state.session && ui.frame?.image" :src="ui.frame.image" alt="Live Minecraft game view" draggable="false">
					<div v-else class="preview-placeholder">Waiting for game view...</div>
				</div>
				<button v-if="ui.captured" class="game-button cursor-toggle" @click="release">Release cursor (Esc)</button>
				<button v-else class="game-button cursor-toggle" :disabled="!canControl" @click="captureCursor">Capture cursor</button>
			</section>
			<section v-if="state.protocolVersion >= 6 && ui.controls !== 'off'" class="input-pane dark-panel" aria-label="Game input">
				<p v-if="!canControl" class="world-hint">
					<span v-if="!state.enabled">Enable controls to move and interact.</span>
					<span v-else>Resume the game and close its menus to move and interact.</span>
				</p>
				<div class="control-groups">
					<div role="group" aria-labelledby="world-movement">
						<h2 id="world-movement">Move</h2>
						<div class="direction-pad">
							<button v-for="control in movement" :key="control.id" class="game-button hold-button" :class="[control.position, { held: ui.held.includes(control.id) }]" :disabled="!canControl" :aria-label="control.label" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">{{ control.key }}</button>
						</div>
					</div>
					<div v-if="!touchOverlay" role="group" aria-labelledby="world-look">
						<h2 id="world-look">Look</h2>
						<div class="direction-pad">
							<button class="game-button forward" aria-label="Look up" :disabled="!canControl" @click="input.look(0, -15)">&#8593;</button>
							<button class="game-button left" aria-label="Look left" :disabled="!canControl" @click="input.look(-15, 0)">&#8592;</button>
							<button class="game-button back" aria-label="Look down" :disabled="!canControl" @click="input.look(0, 15)">&#8595;</button>
							<button class="game-button right" aria-label="Look right" :disabled="!canControl" @click="input.look(15, 0)">&#8594;</button>
						</div>
					</div>
				</div>
				<div class="action-pad" role="group" aria-label="Player actions">
					<button v-for="control in actions" :key="control.id" class="game-button hold-button" :class="[control.id, { held: ui.held.includes(control.id) }]" :aria-label="control.label" :disabled="!canControl" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">
						<span v-if="touchOverlay && control.id === 'attack'">Mine</span>
						<span v-else-if="touchOverlay && control.id === 'use'">Use</span>
						<span v-else>{{ control.label }}</span>
					</button>
				</div>
			</section>
		</div>
	</section>
</template>
<script setup>
import { computed, onMounted, onUnmounted, reactive, watch, useTemplateRef } from 'vue';
import { createInputController } from '../remote.js';
import UiIcon from './UiIcon.vue';
const props = defineProps({ remote: { type: Object, required: true }, state: { type: Object, required: true }, enabled: Boolean });
const emit = defineEmits(['error', 'hotbar']);
const gameView = useTemplateRef('game-view');
const rates = [1, 2, 5, 10, 15, 20];
const fpsKey = `${__APP_SLUG_NAME__}:preview-fps`;
const coordsKey = `${__APP_SLUG_NAME__}:redact-coordinates`;
let savedFps = 10;
let redactCoords = false;
try { const value = JSON.parse(localStorage.getItem(fpsKey)); if (rates.includes(value)) savedFps = value; } catch { }
try { redactCoords = localStorage.getItem(coordsKey) === 'true'; } catch { }
const ui = reactive({ held: [], preview: true, controls: 'overlay', fps: savedFps, redactCoords, frame: null, pointer: null, x: 0, y: 0, captured: false, captureError: '' });
const touchOverlay = computed(() => ui.preview && ui.controls === 'overlay' && props.state.protocolVersion >= 6);
const canControl = computed(() => props.enabled && props.state.screen?.gameplay === true);
const movement = [{ id: 'forward', label: 'Move forward', key: 'W', position: 'forward' }, { id: 'left', label: 'Move left', key: 'A', position: 'left' }, { id: 'back', label: 'Move backward', key: 'S', position: 'back' }, { id: 'right', label: 'Move right', key: 'D', position: 'right' }];
const actions = [{ id: 'jump', label: 'Jump' }, { id: 'sneak', label: 'Sneak' }, { id: 'sprint', label: 'Sprint' }, { id: 'attack', label: 'Attack / mine' }, { id: 'use', label: 'Use / place' }];
const input = createInputController({ remote: props.remote, getState: () => props.state, onError: error => { ui.held = []; emit('error', error.message); } });
const keys = { KeyW: 'forward', KeyA: 'left', KeyS: 'back', KeyD: 'right', Space: 'jump', ShiftLeft: 'sneak', ShiftRight: 'sneak', ControlLeft: 'sprint', ControlRight: 'sprint' };
const cameraKeys = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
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
	if (!canControl.value || ui.captured || ui.pointer !== null || event.button !== 0) return;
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
	const direction = cameraKeys[event.code];
	if (direction) {
		event.preventDefault();
		const step = event.repeat ? 5 : 15;
		input.look(direction[0] * step, direction[1] * step);
		return;
	}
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
function toggleCoords() {
	ui.redactCoords = !ui.redactCoords;
	try { localStorage.setItem(coordsKey, String(ui.redactCoords)); } catch { }
}
function cycleControls() {
	release();
	if (ui.controls === 'off') ui.controls = 'panel';
	else if (ui.preview && ui.controls === 'panel') ui.controls = 'overlay';
	else ui.controls = 'off';
}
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
.world-controls { display: flex; flex: 1; flex-direction: column; gap: var(--gap-xs); min-height: 0; container-type: inline-size; }
.world-heading, .world-info, .world-tools { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); min-width: 0; }
.world-heading { justify-content: space-between; }
.world-tools > button { padding-inline: var(--gap-sm); font-size: var(--control-label-size); }
.world-tools > label { display: flex; align-items: center; gap: var(--gap-xs); color: var(--muted); font-size: var(--control-label-size); }
.world-info { flex-wrap: nowrap; max-width: 100%; }
.world-readout { display: inline-flex; align-items: center; gap: var(--gap-xs); padding-inline: var(--gap-xs); border: 1px solid var(--line); background: var(--dark-panel); color: var(--text); font-size: var(--status-size); white-space: nowrap; }
.world-readout :deep(svg) { width: var(--status-size); height: var(--status-size); }
.readout-label, .target-position, .world-hint { color: var(--muted); }
.coordinates { flex: none; font-variant-numeric: tabular-nums; }
.coordinates:hover, .coordinates[aria-pressed='true'] { color: var(--accent); border-color: var(--accent-dim); }
.target-line, .target-line strong { min-width: 0; overflow: hidden; }
.target-line strong { text-overflow: ellipsis; }
.target-position { overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.world-hint { font-size: var(--control-label-size); overflow-wrap: anywhere; }
.world-layout { position: relative; display: grid; gap: var(--gap-xs); min-height: 0; }
.with-preview { flex: 1; grid-template-rows: minmax(var(--empty-height), 1fr); }
.preview-pane { position: relative; display: grid; min-height: 0; min-width: 0; }
.cursor-toggle { position: absolute; inset-block-start: var(--gap-sm); justify-self: center; align-self: start; }
.input-pane { display: grid; align-content: start; gap: var(--gap-xs); padding: var(--gap-sm); min-width: 0; }
.with-overlay .input-pane {
	position: absolute;
	inset-inline: var(--gap-xs);
	inset-block-end: var(--gap-xs);
	grid-template-columns: repeat(2, minmax(0, 1fr));
	align-items: end;
	gap: var(--gap-xs) var(--gap-sm);
	padding: 0;
	border: 0;
	background: transparent;
	pointer-events: none;
}
.with-overlay .input-pane > p { grid-column: 1 / -1; justify-self: center; padding: var(--gap-xs); background: var(--dark-panel); }
.with-overlay .control-groups { grid-template-columns: minmax(0, 1fr); justify-self: start; width: min(100%, var(--world-thumb-width)); }
.with-overlay .control-groups h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.with-overlay .action-pad { grid-template-columns: repeat(2, minmax(0, 1fr)); justify-self: end; width: min(100%, var(--world-thumb-width)); }
.with-overlay .action-pad > button { grid-column: auto; }
.with-overlay .action-pad > .jump { grid-column: 1 / -1; }
.with-overlay .game-button { min-height: var(--world-touch); pointer-events: auto; }
.with-preview.with-panel .input-pane { align-self: start; }
@container (min-width: 720px) {
	.with-preview.with-panel { grid-template-columns: minmax(0, 1fr) var(--world-panel-width); }
}
.game-view { position: relative; min-height: 0; overflow: hidden; background: var(--input); border: var(--control-border); touch-action: none; user-select: none; }
.game-view.controllable { cursor: crosshair; }
.game-view.captured { cursor: none; }
.game-view img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.preview-placeholder { display: grid; place-items: center; height: 100%; color: var(--muted); }
.control-groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); }
.control-groups h2 { margin-bottom: var(--gap-xs); color: var(--muted); font-size: var(--control-label-size); }
.direction-pad, .action-pad { display: grid; gap: var(--gap-xs); }
.action-pad { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.direction-pad { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.forward { grid-column: 2; }
.left { grid-column: 1; grid-row: 2; }
.back { grid-column: 2; grid-row: 2; }
.right { grid-column: 3; grid-row: 2; }
.action-pad > button { grid-column: span 2; }
.action-pad > .attack, .action-pad > .use { grid-column: span 3; }
.direction-pad > button, .action-pad > button { padding-inline: var(--gap-xs); }
.hold-button { touch-action: none; user-select: none; }
.hold-button.held { background: var(--button-active); color: var(--accent); border-color: var(--accent); }
</style>
