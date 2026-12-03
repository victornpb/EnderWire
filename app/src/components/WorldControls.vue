<template>
	<section v-show="active" class="world-controls" aria-label="Control">
		<header class="world-heading">
			<h1 class="sr-only">Control</h1>
			<button v-if="state.player" type="button" class="world-readout coordinates" aria-label="Cycle coordinate visibility" :aria-description="coordinateLabels[ui.coords]" @click="toggleCoords" data-local-keys>
				<UiIcon name="world" /><span class="readout-label">XYZ</span>
				<strong v-if="ui.coords === 'all'">{{ Math.floor(state.player.x) }} / {{ Math.floor(state.player.y) }} / {{ Math.floor(state.player.z) }}</strong>
				<strong v-else-if="ui.coords === 'height'">&bull;&bull;&bull; / {{ Math.floor(state.player.y) }} / &bull;&bull;&bull;</strong>
				<strong v-else>&bull;&bull;&bull; / &bull;&bull;&bull; / &bull;&bull;&bull;</strong>
			</button>
			<div v-if="state.protocolVersion >= 6" class="world-tools">
				<button class="game-button" type="button" ref="streaming-trigger" popovertarget="streaming-settings" style="anchor-name: --streaming-settings">Streaming</button>
				<button class="game-button" type="button" :aria-pressed="ui.preview" @click="togglePreview">
					<span v-if="ui.preview">Hide screen</span>
					<span v-else>Show screen</span>
				</button>
				<button class="game-button" :aria-expanded="ui.controls !== 'off'" @click="cycleControls">
					Controls
					<span v-if="ui.controls === 'off'">Off</span>
					<span v-else-if="ui.controls === 'overlay'">Touch</span>
					<span v-else>Panel</span>
				</button>
				<div id="streaming-settings" ref="streaming-menu" class="info-popover streaming-menu" popover role="group" aria-label="Streaming settings" data-local-keys>
					<form class="preview-settings" @submit.prevent="configurePreview">
						<div class="preset-picker">
							<label id="streaming-quality-label" for="streaming-quality">Streaming quality</label>
							<button id="streaming-quality" ref="quality-trigger" class="preset-trigger" type="button" aria-labelledby="streaming-quality-label" popovertarget="streaming-quality-options" :disabled="!ui.preview">
								<strong v-if="selectedPreset">{{ selectedPreset.label }}</strong>
								<strong v-else>Custom</strong>
								<span v-if="selectedPreset" class="preset-details">{{ selectedPreset.width }} px &middot; {{ selectedPreset.fps }} FPS &middot; {{ selectedPreset.quality }}% JPEG &middot; ~{{ selectedPreset.mbps }} Mbps</span>
								<span v-else class="preset-details">{{ previewDraft.width }} px &middot; {{ previewDraft.fps }} FPS &middot; {{ previewDraft.quality }}% JPEG</span>
								<span class="preset-chevron" aria-hidden="true">&#9662;</span>
							</button>
							<div id="streaming-quality-options" ref="quality-options" class="info-popover preset-options" popover role="group" aria-label="Streaming quality options">
								<button v-for="preset in streamPresets" :key="preset.id" type="button" :disabled="!ui.preview" :aria-pressed="previewDraft.preset === preset.id" @click="selectPreviewPreset(preset)">
									<strong>{{ preset.label }}</strong>
									<span class="preset-details">{{ preset.width }} px &middot; {{ preset.fps }} FPS &middot; {{ preset.quality }}% JPEG &middot; ~{{ preset.mbps }} Mbps</span>
								</button>
								<button type="button" :disabled="!ui.preview" :aria-pressed="previewDraft.preset === 'custom'" @click="selectPreviewPreset(null)">
									<strong>Custom</strong>
									<span class="preset-details">Set frame rate, resolution, and quality</span>
								</button>
							</div>
						</div>
						<template v-if="!selectedPreset">
							<PreviewQualityFields :draft="previewDraft" label="Preview" :disabled="!ui.preview" />
							<button class="game-button" type="submit" :disabled="!ui.preview" aria-label="Apply preview settings">Apply</button>
						</template>
						<div class="streaming-readout-options">
							<label><input type="checkbox" v-model="ui.showFps" @change="saveReadoutVisibility('showFps', showFpsKey)"> Show FPS counter</label>
							<label><input type="checkbox" v-model="ui.showBitrate" @change="saveReadoutVisibility('showBitrate', showBitrateKey)"> Show average bitrate</label>
						</div>
					</form>
				</div>
				<button class="game-button stop-button" @click="release">Release inputs</button>
			</div>
			<div v-if="state.protocolVersion >= 6" class="world-readout target-line">
				<span class="readout-label">Looking at</span>
				<strong v-if="state.target?.type === 'block' || state.target?.type === 'entity'" :title="state.target.name">{{ state.target.name }}</strong>
				<strong v-else>Air</strong>
			</div>
		</header>
		<div v-if="state.protocolVersion < 6" class="message-bar">Install the updated mod to use binary previews and cursor controls.</div>
		<div class="world-layout" :class="{ 'with-preview': state.protocolVersion >= 6, 'with-overlay': touchOverlay, 'with-panel': ui.controls === 'panel' }">
			<section v-if="state.protocolVersion >= 6" class="preview-pane" aria-label="Game view">
				<div ref="game-view" class="game-view" :class="{ controllable: canControl, captured: ui.captured, 'screen-off': !ui.preview }" @pointerdown="startLook" @pointermove="dragLook" @pointerup="endLook" @pointercancel="endLook" @lostpointercapture="endLook" @contextmenu.prevent>
					<img v-if="ui.preview && !pip && ui.frame?.session === state.session && ui.frame?.image" :src="ui.frame.image" alt="Live Minecraft game view" draggable="false" @load="countFrame">
					<div v-else-if="pip" class="preview-placeholder">Picture-in-picture is open</div>
					<div v-else-if="ui.preview" class="preview-placeholder">Waiting for game view...</div>
					<div v-if="ui.preview && !pip && (ui.showFps || ui.showBitrate)" class="preview-readouts">
						<output v-if="ui.showFps" class="world-readout" aria-label="Displayed preview FPS" aria-live="off">{{ ui.displayedFps }} FPS</output>
						<output v-if="ui.showBitrate" class="world-readout" aria-label="Average preview bitrate" aria-live="off">
							<span v-if="ui.bitrateKbps >= 1000">{{ bitrateMbps }} Mbps</span>
							<span v-else>{{ ui.bitrateKbps }} kbps</span>
						</output>
					</div>
				</div>
				<p v-if="ui.preview && ui.captureError" class="preview-message error" role="alert">{{ ui.captureError }}</p>
				<p v-else-if="ui.captured" class="preview-message world-hint">Left click to mine, right click to use, Esc to release.</p>
				<button v-if="ui.captured" class="game-button cursor-toggle" @click="release">Release cursor (Esc)</button>
				<button v-else-if="ui.preview && !pip" class="game-button cursor-toggle" :disabled="!canControl" @click="captureCursor">Capture cursor</button>
			</section>
			<section v-if="state.protocolVersion >= 6 && ui.controls !== 'off'" class="input-pane dark-panel" aria-label="Game input">
				<p v-if="!canControl" class="world-hint">
					<span v-if="!state.enabled">Enable controls to move and interact.</span>
					<span v-else>Resume the game and close its menus to move and interact.</span>
				</p>
				<div v-if="touchOverlay" class="move-stick" role="group" aria-label="Movement thumbstick" :aria-disabled="!canControl" :class="{ active: stick.pointer !== null }" @pointerdown="startStick" @pointermove="moveStick" @pointerup="endStick" @pointercancel="endStick" @lostpointercapture="endStick" @contextmenu.prevent>
					<span class="stick-thumb" :style="{ transform: `translate(${stick.x}px, ${stick.y}px)` }" aria-hidden="true"></span>
				</div>
				<div v-else class="control-groups">
					<div role="group" aria-labelledby="world-movement">
						<h2 id="world-movement">Move</h2>
						<div class="direction-pad">
							<button v-for="control in movement" :key="control.id" class="game-button hold-button" :class="[control.position, { held: ui.held.includes(control.id) }]" :disabled="!canControl" :aria-label="control.label" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">{{ control.key }}</button>
						</div>
					</div>
					<div role="group" aria-labelledby="world-look">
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
	<Teleport v-if="pip" :to="pipDocked ? '#pip-dock' : 'body'">
		<GamePip :docked="pipDocked" :can-dock="canDockPip" :quality="pipSettings" :default-quality="defaultPipSettings" :image="ui.frame?.session === state.session ? ui.frame?.image : undefined" @toggle-dock="emit('toggle-pip-dock')" @open-streaming="emit('open-streaming')" @close="emit('close-pip')" @quality="configurePip" />
	</Teleport>
</template>
<script setup>
import { computed, onMounted, onUnmounted, reactive, watch, useTemplateRef } from 'vue';
import { createInputController } from '../remote.js';
import { defaultPreviewSettings, previewLimits, validatePreviewSettings } from '../../../shared/preview.js';
import UiIcon from './UiIcon.vue';
import GamePip from './GamePip.vue';
import PreviewQualityFields from './PreviewQualityFields.vue';
const props = defineProps({ remote: { type: Object, required: true }, state: { type: Object, required: true }, enabled: Boolean, active: Boolean, pip: Boolean, pipDocked: Boolean, canDockPip: Boolean });
const emit = defineEmits(['error', 'hotbar', 'open-streaming', 'close-pip', 'toggle-pip-dock']);
const streamingMenu = useTemplateRef('streaming-menu');
const streamingTrigger = useTemplateRef('streaming-trigger');
const gameView = useTemplateRef('game-view');
const qualityTrigger = useTemplateRef('quality-trigger');
const qualityOptions = useTemplateRef('quality-options');
const streamPresets = [
	{ id: 'low-bandwidth', label: 'Low bandwidth, clear image', width: 480, fps: 10, quality: 65, mbps: 1 },
	{ id: 'smooth-low', label: 'Smooth motion on low bandwidth', width: 480, fps: 30, quality: 65, mbps: 4 },
	{ id: 'balanced-low', label: 'Smooth motion with more detail', width: 640, fps: 30, quality: 50, mbps: 7 },
	{ id: 'balanced', label: 'Balanced motion and sharpness', ...defaultPreviewSettings, mbps: 12 },
	{ id: 'wide', label: 'Wide view at moderate speed', width: 1280, fps: 20, quality: 30, mbps: 12 },
	{ id: 'full-width', label: 'Full width for slower motion', width: 1920, fps: 10, quality: 15, mbps: 12 },
	{ id: 'detail', label: 'Full width for fine detail', width: 1920, fps: 5, quality: 75, mbps: 15 }
];
const previewKey = `${__APP_SLUG_NAME__}:preview-settings`;
const showBitrateKey = `${__APP_SLUG_NAME__}:show-preview-bitrate`;
const showFpsKey = `${__APP_SLUG_NAME__}:show-preview-fps`;
const fpsKey = `${__APP_SLUG_NAME__}:preview-fps`;
const coordsKey = `${__APP_SLUG_NAME__}:redact-coordinates`;
const savedPreview = { ...defaultPreviewSettings };
let savedMode;
const coordinateLabels = { all: 'All coordinates shown', height: 'Only Y shown', hidden: 'All coordinates hidden' };
const coordinateModes = Object.keys(coordinateLabels);
let showFps = true;
let showBitrate = false;
try { showBitrate = localStorage.getItem(showBitrateKey) === 'true'; } catch { }
try { showFps = localStorage.getItem(showFpsKey) !== 'false'; } catch { }
let coords = 'all';
try {
	const fps = JSON.parse(localStorage.getItem(fpsKey));
	if (fps !== null) Object.assign(savedPreview, validatePreviewSettings({ ...savedPreview, fps }));
} catch { }
try {
	const saved = JSON.parse(localStorage.getItem(previewKey));
	const options = { ...savedPreview, ...saved };
	if (saved?.quality === 0) options.quality = previewLimits.quality.min;
	Object.assign(savedPreview, validatePreviewSettings(options));
	savedMode = saved?.preset;
	if (saved?.quality === 0) localStorage.setItem(previewKey, JSON.stringify({ ...savedPreview, preset: savedMode }));
} catch { }
try {
	const saved = localStorage.getItem(coordsKey);
	if (coordinateModes.includes(saved)) coords = saved;
	else if (saved === 'true') coords = 'hidden';
} catch { }
const ui = reactive({ held: [], preview: true, controls: 'overlay', ...savedPreview, displayedFps: 0, bitrateKbps: 0, showFps, showBitrate, coords, frame: null, pointer: null, x: 0, y: 0, captured: false, captureError: '' });
const pipKey = `${__APP_SLUG_NAME__}:pip-settings`;
const defaultPipSettings = { width: 480, fps: 5, quality: 20 };
const pipSettings = reactive({ ...defaultPipSettings });
try {
	const saved = JSON.parse(localStorage.getItem(pipKey));
	if (saved !== null) {
		const settings = validatePreviewSettings(saved);
		Object.assign(pipSettings, { ...settings, fps: Math.min(settings.fps, 20) });
	}
} catch { }
const streaming = computed(() => props.state.protocolVersion >= 6 && (props.pip || (props.active && ui.preview)));
const streamSettings = computed(() => {
	if (!streaming.value) return null;
	if (props.pip) return { ...pipSettings };
	return { fps: ui.fps, width: ui.width, quality: ui.quality };
});
const bitrateMbps = computed(() => Math.round(ui.bitrateKbps / 1000));
const savedPreset = streamPresets.find(({ fps, width, quality }) => fps === savedPreview.fps && width === savedPreview.width && quality === savedPreview.quality);
const previewDraft = reactive({ ...savedPreview, preset: savedMode === 'custom' ? savedMode : savedPreset?.id ?? 'custom' });
const selectedPreset = computed(() => streamPresets.find(preset => preset.id === previewDraft.preset));
const touchOverlay = computed(() => ui.controls === 'overlay' && props.state.protocolVersion >= 6);
const stick = reactive({ pointer: null, x: 0, y: 0 });
const keyboardMovement = new Set();
const canControl = computed(() => props.active && props.enabled && props.state.screen?.gameplay === true);
const movement = [{ id: 'forward', label: 'Move forward', key: 'W', position: 'forward' }, { id: 'left', label: 'Move left', key: 'A', position: 'left' }, { id: 'back', label: 'Move backward', key: 'S', position: 'back' }, { id: 'right', label: 'Move right', key: 'D', position: 'right' }];
const actions = [{ id: 'jump', label: 'Jump' }, { id: 'sneak', label: 'Sneak' }, { id: 'sprint', label: 'Sprint' }, { id: 'attack', label: 'Attack / mine' }, { id: 'use', label: 'Use / place' }];
const nativeKeyboard = computed(() => props.state.capabilities?.keyboardInput === true);
const input = createInputController({ remote: props.remote, getState: () => props.state, hasKeyboardCapture: () => ui.captured && nativeKeyboard.value, onError: error => { clearLocalInput(); emit('error', error.message); } });
const keys = { KeyW: 'forward', KeyA: 'left', KeyS: 'back', KeyD: 'right', Space: 'jump', ShiftLeft: 'sneak', ShiftRight: 'sneak', ControlLeft: 'sprint', ControlRight: 'sprint' };
const cameraKeys = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
let previewStream;
let previewStatsTimer;
let displayedFrames = 0;
let receivedBytes = 0;
let disposed = false;
let decoding = false;
let pendingFrame;
let capturedElement;

function hasCapture() { return Boolean(gameView.value && document.pointerLockElement === gameView.value); }
function openStreaming() {
	streamingTrigger.value?.focus();
	streamingMenu.value?.showPopover();
}
defineExpose({ hasCapture, openStreaming });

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
function clearLocalInput() {
	ui.held = [];
	ui.pointer = null;
	stick.pointer = null;
	stick.x = 0;
	stick.y = 0;
	keyboardMovement.clear();
}
function release() { clearLocalInput(); input.release(); if (capturedElement && document.pointerLockElement === capturedElement) document.exitPointerLock(); }
function startStick(event) {
	if (event.button !== 0 || !canControl.value || stick.pointer !== null) return;
	event.preventDefault();
	event.currentTarget.setPointerCapture(event.pointerId);
	stick.pointer = event.pointerId;
	moveStick(event);
}
function moveStick(event) {
	if (event.pointerId !== stick.pointer || !canControl.value) return;
	const bounds = event.currentTarget.getBoundingClientRect();
	const x = event.clientX - bounds.left - bounds.width / 2;
	const y = event.clientY - bounds.top - bounds.height / 2;
	const scale = Math.min(1, bounds.width / 4 / Math.hypot(x, y));
	stick.x = x * scale;
	stick.y = y * scale;
	updateMovement();
}
function endStick(event) {
	if (event.pointerId !== stick.pointer) return;
	stick.pointer = null;
	stick.x = 0;
	stick.y = 0;
	updateMovement();
}
function updateMovement() {
	// Angular sectors support diagonals without forcing tiny sideways corrections.
	const { x, y } = stick;
	const magnitude = Math.hypot(x, y);
	const threshold = Math.max(8, magnitude * Math.sin(Math.PI / 8));
	press('left', keyboardMovement.has('left') || x < -threshold);
	press('right', keyboardMovement.has('right') || x > threshold);
	press('forward', keyboardMovement.has('forward') || y < -threshold);
	press('back', keyboardMovement.has('back') || y > threshold);
}
async function captureCursor() {
	if (!canControl.value || !gameView.value) return;
	ui.captureError = '';
	if (!gameView.value.requestPointerLock) { ui.captureError = 'Cursor capture is unavailable in this browser. Drag the game view to look.'; return; }
	try { capturedElement = gameView.value; await capturedElement.requestPointerLock(); if (disposed || !canControl.value) release(); }
	catch { ui.captureError = 'Cursor capture failed. Click Capture cursor to try again, or drag the game view to look.'; }
}
function captureChange() {
	ui.captured = hasCapture();
	if (!ui.captured || !props.enabled) release();
	else if (nativeKeyboard.value) releaseControls();
}
function captureError() { ui.captureError = 'Cursor capture failed. Click Capture cursor to try again, or drag the game view to look.'; }
function relativeLook(event) { if (ui.captured && canControl.value) input.look(event.movementX * 0.25, event.movementY * 0.25); }
function capturedDown(event) { if (ui.captured && canControl.value && [0, 2].includes(event.button)) { event.preventDefault(); press(event.button === 0 ? 'attack' : 'use', true); } }
function capturedUp(event) { if (ui.captured && [0, 2].includes(event.button)) press(event.button === 0 ? 'attack' : 'use', false); }
function capturedWheel(event) { if (ui.captured && canControl.value && event.deltaY) { event.preventDefault(); emit('hotbar', (props.state.player.selectedSlot + (event.deltaY > 0 ? 1 : 8)) % 9); } }
function startLook(event) {
	if (props.pip || !canControl.value || ui.captured || ui.pointer !== null || event.button !== 0) return;
	event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); ui.pointer = event.pointerId; ui.x = event.clientX; ui.y = event.clientY;
}
function dragLook(event) {
	if (ui.captured || ui.pointer !== event.pointerId || !canControl.value) return;
	input.look((event.clientX - ui.x) * 0.25, (event.clientY - ui.y) * 0.25); ui.x = event.clientX; ui.y = event.clientY;
}
function endLook(event) { if (ui.pointer === event.pointerId) ui.pointer = null; }
// SDL scancodes use USB HID keyboard usages, independent of the text layout.
const scanCodes = {
	Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44, Minus: 45, Equal: 46,
	BracketLeft: 47, BracketRight: 48, Backslash: 49, Semicolon: 51, Quote: 52,
	Backquote: 53, Comma: 54, Period: 55, Slash: 56, CapsLock: 57,
	PrintScreen: 70, ScrollLock: 71, Pause: 72, Insert: 73, Home: 74, PageUp: 75,
	Delete: 76, End: 77, PageDown: 78, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82,
	NumLock: 83, NumpadDivide: 84, NumpadMultiply: 85, NumpadSubtract: 86, NumpadAdd: 87,
	NumpadEnter: 88, NumpadDecimal: 99, IntlBackslash: 100, ContextMenu: 101, NumpadEqual: 103,
	IntlRo: 135, IntlYen: 137, Convert: 138, NonConvert: 139, Lang1: 144, Lang2: 145,
	ControlLeft: 224, ShiftLeft: 225, AltLeft: 226, MetaLeft: 227,
	ControlRight: 228, ShiftRight: 229, AltRight: 230, MetaRight: 231
};
for (let index = 0; index < 26; index++) scanCodes['Key' + String.fromCharCode(65 + index)] = 4 + index;
for (let index = 1; index <= 10; index++) {
	scanCodes['Digit' + index % 10] = 29 + index;
	scanCodes['Numpad' + index % 10] = 88 + index;
}
for (let index = 1; index <= 24; index++) scanCodes['F' + index] = index <= 12 ? 57 + index : 91 + index;

function forwardKey(event, action) {
	if (!hasCapture() || !props.enabled || !nativeKeyboard.value) return;
	event.preventDefault();
	event.stopImmediatePropagation();
	const scan = Object.hasOwn(scanCodes, event.code) ? scanCodes[event.code] : 0;
	const modifiers = (event.shiftKey ? 0x0003 : 0) | (event.ctrlKey ? 0x00c0 : 0)
		| (event.altKey ? 0x0300 : 0) | (event.metaKey ? 0x0c00 : 0);
	const altGraph = event.getModifierState('AltGraph');
	const text = action && !event.isComposing && ((!event.ctrlKey && !event.metaKey) || altGraph)
		&& Array.from(event.key).length === 1 ? event.key : '';
	if (scan || text) input.key({ scan, action, modifiers, text });
}
function capturedKeyDown(event) {
	if (event.code === 'Escape' && hasCapture()) { forwardKey(event, 1); release(); return; }
	forwardKey(event, event.repeat ? -1 : 1);
}
function capturedKeyUp(event) { forwardKey(event, 0); }
function keyDown(event) {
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
	if (!name) return;
	event.preventDefault();
	if (event.repeat) return;
	if (touchOverlay.value && movement.some(control => control.id === name)) {
		keyboardMovement.add(name);
		updateMovement();
	} else press(name, true);
}
function keyUp(event) {
	const name = keys[event.code];
	if (keyboardMovement.delete(name)) {
		event.preventDefault();
		updateMovement();
	} else if (name && ui.held.includes(name) && !(touchOverlay.value && movement.some(control => control.id === name))) {
		event.preventDefault();
		press(name, false);
	}
}
function visibility() { if (document.hidden) release(); }
async function showFrame(frame) {
	if (disposed || !streaming.value || document.hidden || frame.session !== props.state.session) return;
	receivedBytes += frame.packetBytes;
	pendingFrame = frame;
	if (decoding) return;
	decoding = true;
	try {
		while (pendingFrame && !disposed && streaming.value) {
			const next = pendingFrame; pendingFrame = undefined;
			const url = URL.createObjectURL(new Blob([next.jpeg], { type: 'image/jpeg' }));
			let used = false;
			try {
				const image = new Image(); image.src = url; await image.decode();
				if (!disposed && streaming.value && next.session === props.state.session && !document.hidden) {
					if (ui.frame) URL.revokeObjectURL(ui.frame.image);
					ui.frame = { session: next.session, image: url }; used = true;
				}
			} catch { if (!disposed) emit('error', 'Could not decode preview frame'); }
			finally { if (!used) URL.revokeObjectURL(url); }
		}
	} finally { decoding = false; }
}
function saveReadoutVisibility(field, key) {
	try { localStorage.setItem(key, String(ui[field])); } catch { }
}
function countFrame() {
	if (ui.preview && !document.hidden) displayedFrames++;
}
function subscribeFrames() {
	previewStream?.close(); previewStream = undefined; pendingFrame = undefined;
	clearInterval(previewStatsTimer);
	displayedFrames = 0;
	receivedBytes = 0;
	ui.displayedFps = 0;
	ui.bitrateKbps = 0;
	if (!streaming.value || document.hidden) return;
	previewStream = props.remote.frames({ ...streamSettings.value, onFrame: showFrame, onError: error => emit('error', error) });
	let sampledAt = performance.now();
	const bitrateSamples = [];
	previewStatsTimer = setInterval(() => {
		const now = performance.now();
		const elapsed = now - sampledAt;
		ui.displayedFps = Math.round(displayedFrames * 1000 / elapsed);
		bitrateSamples.push({ bytes: receivedBytes, elapsed });
		if (bitrateSamples.length > 4) bitrateSamples.shift();
		const bytes = bitrateSamples.reduce((total, sample) => total + sample.bytes, 0);
		const duration = bitrateSamples.reduce((total, sample) => total + sample.elapsed, 0);
		ui.bitrateKbps = Math.round(bytes * 8 / duration);
		displayedFrames = 0;
		receivedBytes = 0;
		sampledAt = now;
	}, 1000);
}
function selectPreviewPreset(preset) {
	previewDraft.preset = preset?.id ?? 'custom';
	if (preset) {
		Object.assign(previewDraft, validatePreviewSettings(preset));
		configurePreview();
	}
	qualityOptions.value.hidePopover();
	qualityTrigger.value.focus();
}
function configurePreview() {
	const settings = validatePreviewSettings(previewDraft);
	Object.assign(ui, settings);
	try { localStorage.setItem(previewKey, JSON.stringify({ ...settings, preset: previewDraft.preset })); } catch { }
}
function configurePip(draft) {
	const settings = validatePreviewSettings(draft);
	if (settings.fps > 20) return;
	Object.assign(pipSettings, settings);
	try { localStorage.setItem(pipKey, JSON.stringify(settings)); } catch { }
}
function togglePreview() { if (ui.preview) release(); ui.preview = !ui.preview; }
function toggleCoords() {
	ui.coords = coordinateModes[(coordinateModes.indexOf(ui.coords) + 1) % coordinateModes.length];
	try { localStorage.setItem(coordsKey, ui.coords); } catch { }
}
function cycleControls() {
	release();
	if (ui.controls === 'off') ui.controls = 'panel';
	else if (ui.controls === 'panel') ui.controls = 'overlay';
	else ui.controls = 'off';
}
watch(streamSettings, settings => {
	if (settings && previewStream) previewStream.configure(settings);
	else subscribeFrames();
});
watch(() => props.pip, active => { if (active) release(); });
function frameVisibility() { subscribeFrames(); }
// Menus and connection changes can happen without any browser pointer event.
watch(() => props.enabled, active => { if (!active) release(); });
function releaseControls() { clearLocalInput(); input.releaseControls(); }
watch(canControl, active => {
	if (active) return;
	if (hasCapture() && props.enabled) releaseControls();
	else release();
});
onMounted(() => {
	window.addEventListener('keydown', capturedKeyDown, true);
	window.addEventListener('keyup', capturedKeyUp, true);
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
	disposed = true; release(); previewStream?.close(); clearInterval(previewStatsTimer); input.close();
	if (ui.frame) URL.revokeObjectURL(ui.frame.image);
	window.removeEventListener('keydown', capturedKeyDown, true);
	window.removeEventListener('keyup', capturedKeyUp, true);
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
.world-heading, .world-tools, .preview-readouts { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); min-width: 0; }
.world-heading { justify-content: space-between; }
.world-tools > button, .streaming-menu button { padding-inline: var(--gap-sm); font-size: var(--control-label-size); }
@supports (top: anchor(bottom)) {
	.streaming-menu { position-anchor: --streaming-settings; inset: auto; top: anchor(bottom); left: anchor(left); margin-top: var(--gap-xs); position-try-fallbacks: flip-inline, flip-block; }
}
.streaming-menu { inline-size: min(var(--tooltip-max-width), calc(100vw - 2 * var(--gap))); box-sizing: border-box; background: var(--input); padding: var(--gap); }
.preview-settings { display: grid; gap: var(--gap-sm); }
.preset-picker { display: grid; gap: var(--gap-xs); }
.preset-picker label { color: var(--muted); }
.preset-trigger { position: relative; width: 100%; text-align: start; background: var(--input); border: 1px solid var(--line); anchor-name: --streaming-quality; }
.streaming-menu .preset-trigger { padding: var(--gap-sm); padding-inline-end: var(--touch); }
.preset-chevron { position: absolute; inset-block-start: var(--gap-sm); inset-inline-end: var(--gap-sm); }
.preset-details { display: block; color: var(--muted); font-size: var(--status-size); line-height: 1.5; }
.preset-options { inline-size: min(var(--tooltip-max-width), calc(100vw - 2 * var(--gap))); box-sizing: border-box; max-block-size: 42dvh; padding: 0; background: var(--input); }
.preset-options:popover-open { display: grid; }
@supports (top: anchor(bottom)) {
	.preset-options { position-anchor: --streaming-quality; inset: auto; top: anchor(bottom); left: anchor(left); inline-size: anchor-size(width); margin-block-start: var(--gap-xs); position-try-fallbacks: flip-block, flip-inline; }
}
.preset-options button { text-align: start; background: var(--input); border: 0; padding-block: var(--gap-sm); }
.preset-options button + button { border-top: 1px solid var(--line); }
.preset-options button[aria-pressed="true"], .preset-options button:hover, .preset-options button:focus-visible { background: var(--dark-panel); }
.streaming-readout-options { display: grid; gap: var(--gap-xs); padding-block-start: var(--gap-sm); border-top: 1px solid var(--line); }
.streaming-readout-options label { display: flex; align-items: center; justify-content: flex-start; gap: var(--gap-sm); min-height: var(--touch); }
.streaming-readout-options input { flex: none; width: 1em; height: 1em; min-height: 0; margin: 0; padding: 0; }
.world-readout { display: inline-flex; align-items: center; gap: var(--gap-xs); padding-inline: var(--gap-xs); border: 1px solid var(--line); background: var(--dark-panel); color: var(--text); font-size: var(--status-size); white-space: nowrap; }
.world-readout :deep(svg) { width: var(--status-size); height: var(--status-size); }
.readout-label, .world-hint { color: var(--muted); }
.coordinates { flex: none; font-variant-numeric: tabular-nums; }
.coordinates:hover { color: var(--accent); border-color: var(--accent-dim); }
.target-line, .target-line strong { min-width: 0; overflow: hidden; }
.target-line strong { text-overflow: ellipsis; }
.target-line { flex: 0 0 100%; justify-content: center; }
.world-hint { font-size: var(--control-label-size); overflow-wrap: anywhere; }
.world-layout { position: relative; display: grid; gap: var(--gap-xs); min-height: 0; }
.with-preview { flex: 1; grid-template-rows: minmax(var(--empty-height), 1fr); }
.with-preview.with-overlay { min-height: calc(3 * var(--world-touch-action) + 4 * var(--gap-sm) + 2 * var(--gap-xs)); }
.preview-pane { position: relative; display: grid; min-height: 0; min-width: 0; }
.preview-message { position: absolute; inset: calc(var(--world-touch) + var(--gap-sm)) var(--gap-sm) auto; text-align: center; pointer-events: none; }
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
.move-stick {
	display: grid;
	place-items: center;
	width: var(--world-stick-size);
	max-width: 100%;
	aspect-ratio: 1;
	margin: var(--gap-sm);
	border: 1px solid var(--world-touch-edge);
	border-radius: 50%;
	background: var(--world-touch-face);
	pointer-events: auto;
	touch-action: none;
	user-select: none;
}
.stick-thumb {
	width: 48%;
	aspect-ratio: 1;
	border: 1px solid var(--world-touch-edge);
	border-radius: 50%;
	background: var(--world-touch-thumb);
	pointer-events: none;
}
.move-stick.active .stick-thumb { background: var(--button-active); border-color: var(--accent); }
.move-stick[aria-disabled='true'] { opacity: .5; }
.with-overlay .action-pad {
	grid-template-columns: repeat(2, var(--world-touch-action));
	gap: var(--gap-sm);
	justify-self: end;
	margin: var(--gap-sm);
}
.with-overlay .action-pad > button {
	grid-column: auto;
	width: var(--world-touch-action);
	height: var(--world-touch-action);
	padding: 0;
	border: 1px solid var(--world-touch-edge);
	border-radius: 50%;
	background: var(--world-touch-face);
	pointer-events: auto;
}
.with-overlay .action-pad > .sneak { grid-area: 1 / 1; }
.with-overlay .action-pad > .sprint { grid-area: 1 / 2; }
.with-overlay .action-pad > .use { grid-area: 2 / 1; }
.with-overlay .action-pad > .attack { grid-area: 2 / 2; }
.with-overlay .action-pad > .jump { grid-area: 3 / 2; background: var(--world-touch-thumb); }
.with-preview.with-panel .input-pane { align-self: start; }
@container (min-width: 720px) {
	.with-preview.with-panel { grid-template-columns: minmax(0, 1fr) var(--world-panel-width); }
}
.game-view { position: relative; min-height: 0; overflow: hidden; background: var(--input); border: var(--control-border); touch-action: none; user-select: none; }
.game-view.screen-off { background: var(--world-screen-off); border-color: var(--world-screen-off); }
.game-view.controllable { cursor: crosshair; }
.game-view.captured { cursor: none; }
.preview-readouts { position: absolute; inset-block-start: var(--gap-xs); inset-inline-start: var(--gap-xs); pointer-events: none; }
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
.hold-button.held, .with-overlay .hold-button.held { background: var(--button-active); color: var(--accent); border-color: var(--accent); }
</style>
