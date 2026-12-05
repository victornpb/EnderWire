<template>
	<section v-show="active" class="world-controls" aria-label="Control">
		<Teleport to="#mobile-game-settings" defer :disabled="!compact">
			<header v-show="active" class="world-heading" :class="{ 'compact-heading': compact }" aria-label="Game settings">
				<h1 class="sr-only">Control</h1>
				<div class="world-readouts">
					<button v-if="state.player && !guest" type="button" class="world-readout coordinates" aria-label="Cycle coordinate visibility" :aria-description="coordinateLabels[ui.coords]" @click="toggleCoords" data-local-keys>
						<UiIcon name="world" /><span class="readout-label">XYZ</span>
						<strong v-if="ui.coords === 'all'">{{ Math.floor(state.player.x) }} / {{ Math.floor(state.player.y) }} / {{ Math.floor(state.player.z) }}</strong>
						<strong v-else-if="ui.coords === 'height'">&bull;&bull;&bull; / {{ Math.floor(state.player.y) }} / &bull;&bull;&bull;</strong>
						<strong v-else>&bull;&bull;&bull; / &bull;&bull;&bull; / &bull;&bull;&bull;</strong>
					</button>
					<div v-if="state.protocolVersion >= 6" class="world-readout target-line">
						<span class="readout-label">Looking at</span>
						<strong v-if="state.target?.type === 'block' || state.target?.type === 'entity'" :title="state.target.name">{{ state.target.name }}</strong>
						<strong v-else>Air</strong>
					</div>
				</div>
				<div v-if="state.protocolVersion >= 6" class="world-tools">
					<button class="ctrl-btn" type="button" ref="streaming-trigger" popovertarget="streaming-settings" style="anchor-name: --streaming-settings">Streaming</button>
					<button class="ctrl-btn" :class="{ 'is-off': !ui.preview }" type="button" :aria-pressed="ui.preview" @click="togglePreview">
						<span v-if="ui.preview">Hide screen</span>
						<span v-else>Show screen</span>
					</button>
					<button class="ctrl-btn" :aria-expanded="ui.controls !== 'off'" :disabled="isEditingLayout" @click="cycleControls">
						Controls
						<span v-if="ui.controls === 'off'" class="ctrl-mode-tag is-off">Off</span>
						<span v-else-if="ui.controls === 'touch'" class="ctrl-mode-tag">Touch</span>
						<span v-else class="ctrl-mode-tag">Keys</span>
					</button>
					<template v-if="touchMode && !isEditingLayout">
						<button ref="edit-layout-trigger" class="ctrl-btn" type="button" @click="editTouchLayout">Edit layout</button>
					</template>
					<div id="streaming-settings" ref="streaming-menu" class="streaming-menu" popover role="group" aria-label="Streaming settings" data-local-keys>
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
								<div id="streaming-quality-options" ref="quality-options" class="preset-options" popover role="group" aria-label="Streaming quality options">
									<div class="preset-options-list">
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
							</div>
							<template v-if="!selectedPreset">
								<div class="custom-quality-fields">
									<PreviewQualityFields :draft="previewDraft" label="Preview" :disabled="!ui.preview" />
								</div>
								<button class="ctrl-btn ctrl-btn-accent" type="submit" :disabled="!ui.preview" aria-label="Apply preview settings">Apply</button>
							</template>
							<div class="streaming-readout-options">
								<label class="ctrl-switch-row"><span>Show FPS counter</span><input class="ctrl-toggle" type="checkbox" v-model="ui.showFps" @change="saveReadoutVisibility('showFps', showFpsKey)"></label>
								<label class="ctrl-switch-row"><span>Show average bitrate</span><input class="ctrl-toggle" type="checkbox" v-model="ui.showBitrate" @change="saveReadoutVisibility('showBitrate', showBitrateKey)"></label>
							</div>
						</form>
					</div>
					<button v-if="mobileMenu && !menuOpen && menuKeyboardReady" type="button" class="ctrl-btn" :aria-pressed="ui.menuKeyboard" @pointerdown.prevent @click="openGameplayKeyboard">Keyboard</button>
					<button class="ctrl-btn ctrl-btn-danger stop-button" @click="release">Release inputs</button>
				</div>
			</header>
		</Teleport>
		<div v-if="state.protocolVersion < 6" class="message-bar">Install the updated mod to use binary previews and cursor controls.</div>
		<input v-if="mobileMenu && nativeKeyboard" ref="menu-keyboard" type="text" class="menu-keyboard-input" tabindex="-1" aria-label="Type in Minecraft"
			inputmode="text" enterkeyhint="enter" autocomplete="off" autocorrect="off" autocapitalize="off" :spellcheck="false" data-local-keys
			@focus="ui.menuKeyboard = true" @blur="ui.menuKeyboard = false" @input="handleMenuText"
			@compositionend="finishMenuComposition" @keydown="menuKeyboardKey">
		<div ref="touch-stage" class="world-layout" :class="{ 'with-preview': state.protocolVersion >= 6, 'with-touch': touchMode, 'with-panel': !menuOpen && ui.controls === 'panel', 'with-menu': menuOpen, 'custom-touch': touchMode && touchLayout, 'editing-touch': isEditingLayout, 'portrait-touch': portraitTouch, 'landscape-touch': mobileMenu && orientation === 'landscape' }" :style="stageStyle" @pointerdown="startStageLook" @pointermove="dragLook" @pointerup="endLook" @pointercancel="endLook" @lostpointercapture="endLook" @contextmenu.prevent>
			<div v-if="isEditingLayout" class="layout-edit-bar" role="group" aria-label="Edit touch layout">
				<p id="touch-edit-help" class="sr-only"><span v-if="orientation === 'portrait'">Portrait layout.</span><span v-else>Landscape layout.</span> Drag to move or resize from the corner. Controls snap to the grid.</p>
				<button class="ctrl-btn" type="button" :disabled="layout.saving" @click="finishTouchLayout(false)">Reset layout</button>
				<button class="ctrl-btn ctrl-btn-accent" type="button" :disabled="layout.saving" @click="finishTouchLayout(true)"><span v-if="layout.saving">Saving...</span><span v-else>Done</span></button>
			</div>
			<section v-if="state.protocolVersion >= 6" class="preview-pane" aria-label="Game view">
				<div ref="game-view" class="game-view" :class="{ controllable: canControl, captured: ui.captured, 'screen-off': !ui.preview }">
					<img v-if="ui.preview && !pip && ui.frame?.session === state.session && ui.frame?.image" :src="ui.frame.image" alt="Live Minecraft game view" draggable="false" @load="countFrame">
					<div v-else-if="pip" class="preview-placeholder">Picture-in-picture is open</div>
					<div v-else-if="ui.preview" class="preview-placeholder">Waiting for game view...</div>
					<div v-if="menuReady" class="menu-hit-area" tabindex="0" aria-label="Minecraft menu preview" data-local-keys @pointerdown="focusMenuPreview" @keydown="forwardKey($event, $event.repeat ? -1 : 1, true)" @keyup="forwardKey($event, 0, true)" @blur="input.release" @pointermove="menu.move($event, true)" @pointerup="menu.end" @pointercancel="menu.end" @lostpointercapture="menu.end" @wheel.prevent="menu.scroll($event, true)">
						<div v-if="menu.cursor.visible" class="menu-cursor-area" :style="{ left: menuCursorArea.left + 'px', top: menuCursorArea.top + 'px', width: menuCursorArea.width + 'px', height: menuCursorArea.height + 'px' }">
							<UiIcon name="interact" class="menu-cursor" :style="{ left: menu.cursor.x * 100 + '%', top: menu.cursor.y * 100 + '%' }" />
						</div>
					</div>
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
				<button v-if="ui.captured" class="cursor-toggle is-captured" type="button" @click="release">Release cursor (Esc)</button>
				<button v-else-if="!menuOpen && ui.preview && !pip" class="cursor-toggle capture-toggle" type="button" :disabled="!canControl" @click="captureCursor">Capture cursor</button>
			</section>
			<section v-if="menuOpen" class="menu-controls" aria-label="Menu controls">
				<p v-if="!menuSupported" class="world-hint menu-notice">Update the Minecraft mod to use the menu cursor.</p>
				<p v-else-if="!enabled" class="world-hint menu-notice">Enable controls to interact with this menu.</p>
				<p v-else-if="pip" class="world-hint menu-notice">Close picture-in-picture to control this menu.</p>
				<button v-else-if="!ui.preview" class="ctrl-btn ctrl-btn-accent" type="button" @click="togglePreview">Show screen</button>
				<p v-else-if="!menuReady" class="world-hint menu-notice" role="status">Waiting for the current menu...</p>
				<p v-if="menu.cursor.error" class="error menu-notice" role="alert">{{ menu.cursor.error }}</p>
				<div v-if="menuReady" class="menu-surfaces" :class="{ 'with-keys': mobileMenu && nativeKeyboard }">
					<div v-if="mobileMenu && nativeKeyboard" class="menu-shortcuts" role="group" aria-label="Menu shortcuts">
						<button type="button" class="keycap-btn" @click="tapMenuKey(scanCodes.Escape)">ESC</button>
						<button type="button" class="keycap-btn" @click="tapMenuKey(scanCodes.KeyQ)">Q</button>
						<button type="button" class="keycap-btn" @click="tapMenuKey(scanCodes.KeyE)">E</button>
						<button type="button" class="keycap-btn" @click="tapMenuKey(scanCodes.KeyF)">F</button>
						<button type="button" class="keycap-btn shift-key" :aria-pressed="ui.menuShift"
							@pointerdown="startMenuShift" @pointerup="endMenuShift($event.pointerId)"
							@pointercancel="endMenuShift($event.pointerId)" @lostpointercapture="endMenuShift($event.pointerId)"
							@keydown.enter.prevent="beginMenuShift('keyboard')" @keyup.enter.prevent="endMenuShift('keyboard')"
							@keydown.space.prevent="beginMenuShift('keyboard')" @keyup.space.prevent="endMenuShift('keyboard')"
							@blur="endMenuShift('keyboard')">SHIFT</button>
						<button type="button" class="keycap-btn" :aria-pressed="ui.menuKeyboard" aria-label="Keyboard" @pointerdown.prevent @click="toggleMenuKeyboard">KEYBOARD</button>
					</div>
					<div class="menu-pad" role="group" aria-label="Menu trackpad" tabindex="0" data-local-keys @pointerdown="menu.down($event, false)" @pointermove="menu.move($event, false)" @pointerup="menu.end" @pointercancel="menu.end" @lostpointercapture="menu.end" @wheel.prevent="menu.scroll($event, false)" @keydown="menu.key">
						<UiIcon name="interact" />
						<span>Trackpad</span>
						<small>Tap to click. Two fingers to scroll.</small>
					</div>
					<div class="menu-buttons">
						<button v-for="button in mouseButtons" :key="button.id" type="button" class="keycap-btn menu-mouse-button"
							:aria-label="button.label" :aria-pressed="menu.cursor.buttons.includes(button.id)" :aria-disabled="!supportsMouseButton(button.id)"
							@pointerdown="startMenuMouseButton($event, button.id)" @pointerup="menu.release(button.id, $event.pointerId)"
							@pointercancel="menu.release(button.id, $event.pointerId)" @lostpointercapture="menu.release(button.id, $event.pointerId)"
							@keydown.enter.prevent="startMenuMouseButton($event, button.id)" @keyup.enter.prevent="menu.release(button.id, 'keyboard')"
							@keydown.space.prevent="startMenuMouseButton($event, button.id)" @keyup.space.prevent="menu.release(button.id, 'keyboard')"
							@blur="menu.release(button.id, 'keyboard')">{{ button.label }}</button>
					</div>
				</div>
			</section>
			<section v-else-if="state.protocolVersion >= 6 && ui.controls !== 'off'" class="input-pane" :class="{ 'keys-panel': !touchMode }" aria-label="Game input">
				<p v-if="!canControl && !isEditingLayout" class="world-hint control-status-hint">
					<span v-if="!state.enabled">Enable controls to move and interact.</span>
					<span v-else>Resume the game and close its menus to move and interact.</span>
				</p>
				<div v-if="touchMode" class="move-stick" data-touch-slot="stick" :style="touchStyle('stick')" role="group" aria-label="Movement thumbstick" :aria-disabled="!canControl" :class="{ active: stick.pointer !== null }" @pointerdown="startStick" @pointermove="moveStick" @pointerup="endStick" @pointercancel="endStick" @lostpointercapture="endStick" @contextmenu.prevent>
					<span class="stick-mark north" aria-hidden="true"></span>
					<span class="stick-mark east" aria-hidden="true"></span>
					<span class="stick-mark south" aria-hidden="true"></span>
					<span class="stick-mark west" aria-hidden="true"></span>
					<span class="stick-thumb" :style="{ transform: `translate(${stick.x}px, ${stick.y}px)` }" aria-hidden="true"></span>
				</div>
				<div v-else class="control-groups">
					<div role="group" aria-labelledby="world-movement">
						<h2 id="world-movement">Move</h2>
						<div class="direction-pad">
							<button v-for="control in movement" :key="control.id" type="button" class="keycap-btn hold-button" :class="[control.position, { held: ui.held.includes(control.id) }]" :disabled="!canControl" :aria-label="control.label" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">{{ control.key }}</button>
						</div>
					</div>
					<div role="group" aria-labelledby="world-look">
						<h2 id="world-look">Look</h2>
						<div class="direction-pad">
							<button type="button" class="keycap-btn forward" aria-label="Look up" :disabled="!canControl" @click="input.look(0, -15)">&#8593;</button>
							<button type="button" class="keycap-btn left" aria-label="Look left" :disabled="!canControl" @click="input.look(-15, 0)">&#8592;</button>
							<button type="button" class="keycap-btn back" aria-label="Look down" :disabled="!canControl" @click="input.look(0, 15)">&#8595;</button>
							<button type="button" class="keycap-btn right" aria-label="Look right" :disabled="!canControl" @click="input.look(15, 0)">&#8594;</button>
						</div>
					</div>
				</div>
				<div class="action-pad" :class="{ 'touch-actions': touchMode }" role="group" aria-label="Player actions" @contextmenu.prevent>
					<button v-for="control in actions" :key="control.id" type="button" class="hold-button" :data-touch-slot="touchMode ? control.id : null" :style="touchMode ? touchStyle(control.id) : null" :class="[control.id, { 'keycap-btn': !touchMode, held: ui.held.includes(control.id) }]" :aria-label="control.label" :disabled="!canControl" :aria-pressed="ui.held.includes(control.id)" @pointerdown="hold($event, control.id)" @pointerup="unhold($event, control.id)" @pointercancel="unhold($event, control.id)" @lostpointercapture="unhold($event, control.id)" @blur="press(control.id, false)" @keydown.enter.prevent="press(control.id, true)" @keyup.enter.prevent="press(control.id, false)" @keydown.space.prevent="press(control.id, true)" @keyup.space.prevent="press(control.id, false)">
						<template v-if="touchMode">
							<template v-if="control.id === 'jump'"><UiIcon name="collapse" /><span>Jump</span></template>
							<template v-else-if="control.id === 'attack'"><UiIcon name="mine" /><span>Mine</span></template>
							<template v-else-if="control.id === 'use'"><UiIcon name="hand" /><span>Use</span></template>
							<span v-else>{{ control.label }}</span>
						</template>
						<template v-else>
							<UiIcon v-if="control.id === 'attack'" name="mine" />
							<UiIcon v-else-if="control.id === 'use'" name="hand" />
							<span>{{ control.label }}</span>
						</template>
					</button>
				</div>
				<template v-if="isEditingLayout">
					<button v-for="control in editableControls" :key="control.id" type="button" class="touch-edit-target" :style="touchStyle(control.id)" :aria-label="'Adjust ' + control.label" aria-describedby="touch-edit-help" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight" @pointerdown="startLayoutDrag($event, control.id)" @pointermove="dragLayoutControl" @pointerup="endLayoutDrag" @pointercancel="endLayoutDrag" @lostpointercapture="endLayoutDrag" @keydown="nudgeLayoutControl($event, control.id)" @contextmenu.prevent>
						<span class="touch-resize-handle" aria-hidden="true">&#8599;</span>
					</button>
				</template>
			</section>
		</div>
	</section>
	<Teleport v-if="pip" :to="pipDocked ? '#pip-dock' : 'body'" defer>
		<GamePip :docked="pipDocked" :can-dock="canDockPip" :quality="pipSettings" :default-quality="defaultPipSettings" :image="ui.frame?.session === state.session ? ui.frame?.image : undefined" @toggle-dock="emit('toggle-pip-dock')" @open-streaming="emit('open-streaming')" @close="emit('close-pip')" @quality="configurePip" />
	</Teleport>
</template>
<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, watch, useTemplateRef } from 'vue';
import { createInputController } from '../remote.js';
import { createMenuPointer } from '../menu-pointer.js';
import { defaultPreviewSettings, previewLimits, validatePreviewSettings } from '../../../shared/preview.js';
import UiIcon from './UiIcon.vue';
import GamePip from './GamePip.vue';
import PreviewQualityFields from './PreviewQualityFields.vue';
const props = defineProps({ remote: { type: Object, required: true }, state: { type: Object, required: true }, enabled: Boolean, guest: Boolean, active: Boolean, compact: Boolean, orientation: { type: String, required: true }, pip: Boolean, pipDocked: Boolean, canDockPip: Boolean });
const emit = defineEmits(['error', 'hotbar', 'open-streaming', 'close-pip', 'toggle-pip-dock']);
const streamingMenu = useTemplateRef('streaming-menu');
const streamingTrigger = useTemplateRef('streaming-trigger');
const gameView = useTemplateRef('game-view');
const touchStage = useTemplateRef('touch-stage');
const menuKeyboard = useTemplateRef('menu-keyboard');
const coarsePointer = matchMedia('(pointer: coarse)');
const mobileMenu = coarsePointer.matches;
let menuShiftOwner = null;
const menuKeyboardAnchor = '\u200b';
const editLayoutTrigger = useTemplateRef('edit-layout-trigger');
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
const controlsKey = `${__APP_SLUG_NAME__}:controls-mode`;
const controlModes = ['panel', 'touch', 'off'];
let controlMode = mobileMenu ? 'touch' : 'panel';
try {
	const saved = localStorage.getItem(controlsKey);
	if (controlModes.includes(saved)) controlMode = saved;
} catch { }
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
const ui = reactive({ held: [], menuKeyboard: false, menuShift: false, preview: true, controls: controlMode, ...savedPreview, displayedFps: 0, bitrateKbps: 0, showFps, showBitrate, coords, frame: null, pointer: null, x: 0, y: 0, captured: false, captureError: '' });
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
const menuOpen = computed(() => props.active && props.state.protocolVersion >= 6 && props.state.screen?.gameplay === false);
const mouseButtons = [{ id: 1, label: 'LMB' }, { id: 3, label: 'MMB' }, { id: 2, label: 'RMB' }];
const menuSupported = computed(() => props.state.capabilities?.menuPointer === true);
const menuReady = computed(() => menuOpen.value && menuSupported.value && props.enabled && ui.preview && !props.pip
	&& ui.frame?.session === props.state.session && Number.isSafeInteger(ui.frame?.screenGeneration)
	&& ui.frame.screenGeneration === props.state.screen.generation);
const touchMode = computed(() => !menuOpen.value && ui.controls === 'touch' && props.state.protocolVersion >= 6);
const portraitTouch = computed(() => props.compact && props.orientation === 'portrait' && touchMode.value);
const stageSize = reactive({ width: 0, height: 0 });
const stageObserver = new ResizeObserver(([entry]) => {
	stageSize.width = entry.contentRect.width;
	stageSize.height = entry.contentRect.height;
});
const stageStyle = computed(() => {
	const step = touchGridStep(stageSize);
	return {
		'--preview-ratio': ui.frame ? ui.frame.width + ' / ' + ui.frame.height : '16 / 9',
		'--touch-grid-step': step * 5 + 'px',
		'--touch-grid-substep': step + 'px'
	};
});
const previewSize = reactive({ width: 0, height: 0 });
const previewObserver = new ResizeObserver(([entry]) => {
	previewSize.width = entry.contentRect.width;
	previewSize.height = entry.contentRect.height;
});
const menuCursorArea = computed(() => fitPreview(previewSize.width, previewSize.height));
const menu = createMenuPointer({
	remote: props.remote,
	canPress: supportsMouseButton,
	getModifiers: () => ui.menuShift ? 0x0001 : 0,
	getContext() {
		if (!menuReady.value) return null;
		const { connected, session, controlEpoch, revision, screen } = props.state;
		return { state: { connected, session, controlEpoch, revision }, generation: screen.generation,
			key: `${session}:${controlEpoch}:${screen.generation}` };
	},
	getPreviewRect() {
		const view = gameView.value;
		if (!view || !ui.frame) return null;
		const bounds = view.getBoundingClientRect();
		const area = fitPreview(view.clientWidth, view.clientHeight);
		return { left: bounds.left + view.clientLeft + area.left, top: bounds.top + view.clientTop + area.top,
			width: area.width, height: area.height };
	}
});
function fitPreview(width, height) {
	const frame = ui.frame;
	const scale = frame ? Math.min(width / frame.width, height / frame.height) : 0;
	const imageWidth = scale ? frame.width * scale : 0;
	const imageHeight = scale ? frame.height * scale : 0;
	return { left: (width - imageWidth) / 2, top: (height - imageHeight) / 2, width: imageWidth, height: imageHeight };
}
const stick = reactive({ pointer: null, x: 0, y: 0 });
const keyboardMovement = new Set();
const buttonPointers = new Map();
const movement = [{ id: 'forward', label: 'Move forward', key: 'W', position: 'forward' }, { id: 'left', label: 'Move left', key: 'A', position: 'left' }, { id: 'back', label: 'Move backward', key: 'S', position: 'back' }, { id: 'right', label: 'Move right', key: 'D', position: 'right' }];
const actions = [{ id: 'jump', label: 'Jump' }, { id: 'sneak', label: 'Sneak' }, { id: 'sprint', label: 'Sprint' }, { id: 'attack', label: 'Attack / mine' }, { id: 'use', label: 'Use / place' }];
const editableControls = [{ id: 'stick', label: 'Movement thumbstick' }, ...actions];
const defaultPortraitLayout = {
	stick: { x: 0.04247104247104247, y: 0.8913383481045655, width: 165, height: 165 },
	jump: { x: 1, y: 0.7423922868333835, width: 55, height: 66 },
	sneak: { x: 1, y: 0.8908707442000603, width: 55, height: 66 },
	sprint: { x: 1, y: 1, width: 60, height: 44 },
	attack: { x: 0.6430769230769231, y: 0.6363362458571858, width: 99, height: 66 },
	use: { x: 0.9815384615384616, y: 0.5302802048809883, width: 99, height: 66 }
};
const layout = reactive({ saved: null, drafts: { portrait: null, landscape: null }, saving: false });
let layoutRequest;
let layoutDrag = null;
const touchDraft = computed(() => layout.drafts[props.orientation]);
const touchLayout = computed(() => touchDraft.value ?? layout.saved?.[props.orientation]
	?? (props.orientation === 'portrait' ? defaultPortraitLayout : null));
const isEditingLayout = computed(() => touchMode.value && touchDraft.value !== null);
const canControl = computed(() => props.active && props.enabled && !isEditingLayout.value && props.state.screen?.gameplay === true);
const nativeKeyboard = computed(() => props.state.capabilities?.keyboardInput === true);
const menuKeyboardReady = computed(() => nativeKeyboard.value && !props.pip && (menuOpen.value ? menuReady.value : canControl.value));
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
	const menu = streamingTrigger.value?.closest('#more-menu[popover]');
	if (menu && !menu.matches(':popover-open')) menu.showPopover();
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
	if (event.button !== 0 || !canControl.value || buttonPointers.has(name)) return;
	event.preventDefault();
	buttonPointers.set(name, event.pointerId);
	// A thumb holding Mine or Use can drag to aim while the other thumb moves.
	if (touchMode.value && event.pointerType === 'touch' && (name === 'attack' || name === 'use')) startLook(event);
	if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
	press(name, true);
}
function unhold(event, name) {
	if (buttonPointers.get(name) !== event.pointerId) return;
	buttonPointers.delete(name);
	endLook(event);
	press(name, false);
}
function clearLocalInput() {
	ui.held = [];
	ui.pointer = null;
	stick.pointer = null;
	stick.x = 0;
	stick.y = 0;
	keyboardMovement.clear();
	buttonPointers.clear();
}
function release() { clearLocalInput(); menuShiftOwner = null; ui.menuShift = false; menu.reset(); input.release(); if (capturedElement && document.pointerLockElement === capturedElement) document.exitPointerLock(); }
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
function startStageLook(event) {
	if (event.target.closest('button, [data-touch-slot]')) return;
	// Reserve the open space in both the preview and the touch deck for camera gestures.
	if (touchMode.value || gameView.value?.contains(event.target)) startLook(event);
}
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

function startMenuShift(event) {
	if (event.button !== 0 || !beginMenuShift(event.pointerId)) return;
	event.preventDefault();
	event.currentTarget.setPointerCapture(event.pointerId);
}
function beginMenuShift(owner) {
	if (menuShiftOwner !== null) return false;
	menuShiftOwner = owner;
	ui.menuShift = true;
	return true;
}
function endMenuShift(owner) {
	if (menuShiftOwner !== owner) return;
	menuShiftOwner = null;
	ui.menuShift = false;
}
function supportsMouseButton(button) {
	return button !== 3 || props.state.capabilities?.menuMouseButtons === 3;
}
function startMenuMouseButton(event, button) {
	if (!supportsMouseButton(button)) {
		menu.cursor.error = 'Middle click needs the updated Minecraft mod.';
		return;
	}
	if (event.type === 'keydown') menu.buttonKeyDown(event, button);
	else menu.buttonDown(event, button);
}
function tapMenuKey(scan) {
	if (!menuKeyboardReady.value) return;
	const modifiers = ui.menuShift ? 0x0001 : 0;
	input.key({ scan, action: 1, modifiers, text: '' });
	input.key({ scan, action: 0, modifiers, text: '' });
}
function refillMenuKeyboard(field) {
	// An editable character gives mobile Backspace something to delete even between keystrokes.
	field.value = menuKeyboardAnchor;
	field.setSelectionRange(field.value.length, field.value.length);
}
function openGameplayKeyboard(event) {
	event.currentTarget.closest('#more-menu[popover]')?.hidePopover();
	toggleMenuKeyboard();
}
function toggleMenuKeyboard() {
	const field = menuKeyboard.value;
	if (!field) return;
	if (document.activeElement === field) field.blur();
	else {
		refillMenuKeyboard(field);
		field.focus({ preventScroll: true });
	}
}
function handleMenuText(event) {
	if (event.isComposing) return;
	const field = event.currentTarget;
	if (!menuKeyboardReady.value) { refillMenuKeyboard(field); return; }
	const text = field.value.replace(menuKeyboardAnchor, '');
	if (text) {
		for (const character of text) {
			const code = character.codePointAt(0);
			if (code === 10 || code === 13) tapMenuKey(scanCodes.Enter);
			else if (code >= 32 && (code < 127 || code >= 160) && (code < 0xd800 || code > 0xdfff)) {
				// Mobile keyboards can insert text without generating a hardware key event.
				const key = /^[a-z]$/i.test(character) ? 'Key' + character.toUpperCase()
					: /^[0-9]$/.test(character) ? 'Digit' + character : character === ' ' ? 'Space' : '';
				const scan = scanCodes[key] ?? 0;
				const modifiers = ui.menuShift ? 0x0001 : 0;
				input.key({ scan, action: 1, modifiers, text: character });
				if (scan) input.key({ scan, action: 0, modifiers, text: '' });
			}
		}
	} else if (event.inputType === 'deleteContentBackward') tapMenuKey(scanCodes.Backspace);
	else if (event.inputType === 'deleteContentForward') tapMenuKey(scanCodes.Delete);
	refillMenuKeyboard(field);
}
function finishMenuComposition(event) {
	const field = event.currentTarget;
	queueMicrotask(() => {
		if (field.value !== menuKeyboardAnchor) handleMenuText({ currentTarget: field });
	});
}
function menuKeyboardKey(event) {
	if (event.isComposing || !['Backspace', 'Delete', 'Enter', 'Escape'].includes(event.key)) return;
	event.preventDefault();
	tapMenuKey(scanCodes[event.key]);
}
function focusMenuPreview(event) {
	event.currentTarget.focus({ preventScroll: true });
	menu.down(event, true);
}
function forwardKey(event, action, fromMenu = false) {
	if (!(fromMenu ? menuReady.value : hasCapture()) || !props.enabled || !nativeKeyboard.value) return;
	if (fromMenu && event.key === 'Tab') return;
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
	if (touchMode.value && movement.some(control => control.id === name)) {
		keyboardMovement.add(name);
		updateMovement();
	} else press(name, true);
}
function keyUp(event) {
	const name = keys[event.code];
	if (keyboardMovement.delete(name)) {
		event.preventDefault();
		updateMovement();
	} else if (name && ui.held.includes(name) && !(touchMode.value && movement.some(control => control.id === name))) {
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
					ui.frame = { session: next.session, screenGeneration: next.screenGeneration, width: image.naturalWidth, height: image.naturalHeight, image: url }; used = true;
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
function touchStyle(id) {
	const item = touchLayout.value?.[id];
	if (!item) return null;
	return {
		'--touch-x': item.x,
		'--touch-y': item.y,
		'--touch-width': item.width + 'px',
		'--touch-height': item.height + 'px'
	};
}
function loadTouchLayouts() {
	if (layout.saved) return Promise.resolve();
	if (!layoutRequest) {
		layoutRequest = props.remote.touchLayouts()
			.then(saved => { layout.saved = saved; })
			.finally(() => { layoutRequest = undefined; });
	}
	return layoutRequest;
}
async function editTouchLayout() {
	try { await loadTouchLayouts(); }
	catch (error) { emit('error', 'Could not load touch layouts. ' + error.message); return; }
	if (!props.active || !touchMode.value || isEditingLayout.value) return;
	await nextTick();
	const stage = touchStage.value;
	if (!stage) return;
	const area = stage.getBoundingClientRect();
	const draft = {};
	for (const { id } of editableControls) {
		const control = stage.querySelector(`[data-touch-slot="${id}"]`).getBoundingClientRect();
		draft[id] = fitTouchControl(id, area, control.left - area.left, control.top - area.top, control.width, control.height);
	}
	release();
	editLayoutTrigger.value?.closest('#more-menu[popover]')?.hidePopover();
	layout.drafts[props.orientation] = draft;
	await nextTick();
	stage.querySelector('.touch-edit-target')?.focus({ preventScroll: true });
}
async function finishTouchLayout(save) {
	if (layout.saving || !touchDraft.value) return;
	const orientation = props.orientation;
	layout.saving = true;
	layoutDrag = null;
	try {
		layout.saved = await props.remote.saveTouchLayout(orientation, save ? touchDraft.value : null);
		layout.drafts[orientation] = null;
	} catch (error) {
		emit('error', 'Could not save the touch layout. ' + error.message);
		return;
	} finally {
		layout.saving = false;
	}
	await nextTick();
	const trigger = props.compact ? document.getElementById('more-trigger') : editLayoutTrigger.value;
	trigger?.focus({ preventScroll: true });
}
function touchGridStep({ width, height }) {
	// Use square cells and the same pixel step in the guides and editor.
	return Math.max(1, Math.round(Math.min(width, height) / 40));
}
function fitTouchControl(id, area, left, top, width, height, adjustment) {
	const step = touchGridStep(area);
	const snap = value => Math.round(value / step) * step;
	if (adjustment === 'resize') {
		width = snap(left + width) - left;
		height = snap(top + height) - top;
	} else if (adjustment === 'move') {
		left = snap(left);
		top = snap(top);
	}
	const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
	const minSize = Number.parseFloat(getComputedStyle(touchStage.value).getPropertyValue(id === 'stick' ? '--touch-edit-stick-min' : '--touch-key-min'));
	if (id === 'stick') {
		const limit = Math.min(area.width, area.height);
		width = height = clamp(width, Math.min(minSize, limit), limit);
	} else {
		width = clamp(width, Math.min(minSize, area.width), area.width);
		height = clamp(height, Math.min(minSize, area.height), area.height);
	}
	// Store position relative to the room available after accounting for the control's size.
	const x = area.width > width ? clamp(left / (area.width - width), 0, 1) : 0;
	const y = area.height > height ? clamp(top / (area.height - height), 0, 1) : 0;
	return { x, y, width, height };
}
function startLayoutDrag(event, id) {
	if (event.button !== 0 || layoutDrag || layout.saving) return;
	const area = touchStage.value.getBoundingClientRect();
	const control = event.currentTarget.getBoundingClientRect();
	event.currentTarget.setPointerCapture(event.pointerId);
	layoutDrag = { id, pointer: event.pointerId, resize: Boolean(event.target.closest('.touch-resize-handle')), x: event.clientX, y: event.clientY, left: control.left - area.left, top: control.top - area.top, width: control.width, height: control.height };
}
function dragLayoutControl(event) {
	if (layoutDrag?.pointer !== event.pointerId) return;
	const { id, resize, left, top, width, height, x, y } = layoutDrag;
	const area = touchStage.value.getBoundingClientRect();
	const dx = event.clientX - x;
	const dy = event.clientY - y;
	if (resize) {
		const sizeDelta = id === 'stick' ? (dx + dy) / 2 : dx;
		touchDraft.value[id] = fitTouchControl(id, area, left, top, width + sizeDelta, height + dy, 'resize');
	} else {
		touchDraft.value[id] = fitTouchControl(id, area, left + dx, top + dy, width, height, 'move');
	}
}
function endLayoutDrag(event) {
	if (layoutDrag?.pointer === event.pointerId) layoutDrag = null;
}
function nudgeLayoutControl(event, id) {
	if (layout.saving) return;
	const direction = cameraKeys[event.code];
	if (!direction) return;
	event.preventDefault();
	const area = touchStage.value.getBoundingClientRect();
	const step = touchGridStep(area);
	const [dx, dy] = direction.map(value => value * step);
	const control = event.currentTarget.getBoundingClientRect();
	const left = control.left - area.left;
	const top = control.top - area.top;
	touchDraft.value[id] = event.shiftKey
		? fitTouchControl(id, area, left, top, control.width + (id === 'stick' ? dx + dy : dx), control.height + dy, 'resize')
		: fitTouchControl(id, area, left + dx, top + dy, control.width, control.height, 'move');
}
function cycleControls() {
	release();
	ui.controls = controlModes[(controlModes.indexOf(ui.controls) + 1) % controlModes.length];
	try { localStorage.setItem(controlsKey, ui.controls); } catch { }
}
watch(touchStage, (stage, previous) => {
	if (previous) stageObserver.unobserve(previous);
	if (stage) stageObserver.observe(stage);
});
watch(gameView, (view, previous) => {
	if (previous) previewObserver.unobserve(previous);
	if (view) previewObserver.observe(view);
});
watch(menuReady, ready => {
	if (!ready) release();
});
watch([() => props.state.session, () => props.state.controlEpoch, () => props.state.screen?.generation], () => { menu.reset(); endMenuShift(menuShiftOwner); });
watch(() => props.active && props.enabled && !props.pip && !isEditingLayout.value, available => {
	if (!available) menuKeyboard.value?.blur();
});
watch(menuOpen, open => {
	if (open && menuSupported.value) release();
});
watch(streamSettings, settings => {
	if (settings && previewStream) previewStream.configure(settings);
	else subscribeFrames();
});
watch(() => props.pip, active => { if (active) release(); });
function frameVisibility() { subscribeFrames(); }
// Menus and connection changes can happen without any browser pointer event.
watch(() => props.enabled, active => { if (!active) release(); });
watch(() => props.active && touchMode.value, active => {
	if (active) loadTouchLayouts().catch(() => {});
}, { immediate: true });
watch(() => props.orientation, () => {
	layoutDrag = null;
	if (props.active && touchMode.value) release();
});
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
	previewObserver.disconnect();
	stageObserver.disconnect();
	menu.reset();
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
.world-controls { display: flex; flex: 1; flex-direction: column; gap: 6px; min-height: 0; container-type: inline-size; }
.world-heading, .world-readouts, .world-tools, .preview-readouts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.world-heading {
	justify-content: space-between;
	padding: 2px 0 6px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.world-heading.compact-heading { flex-direction: column; align-items: stretch; gap: 8px; padding: 0; border-bottom: 0; }
.world-heading.compact-heading .world-readouts { justify-content: space-between; }
.world-heading.compact-heading .world-tools { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.world-heading.compact-heading .world-tools > button { width: 100%; min-width: 0; }
.world-heading.compact-heading .world-tools > .stop-button { grid-column: 1 / -1; }

/* Flat Obsidian Control Buttons */
.ctrl-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 28px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #222222;
	color: var(--text);
	font-size: 11.5px;
	white-space: nowrap;
}
.ctrl-btn:hover:not(:disabled) {
	background: #2f2f2f;
	border-color: var(--muted);
	color: var(--white);
}
.ctrl-btn.is-off {
	background: #1a1a1a;
	color: var(--muted);
}
.ctrl-btn-accent {
	background: #2d2b18;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.ctrl-btn-accent:hover:not(:disabled) {
	background: #3d3a1e;
	border-color: var(--accent);
	color: var(--white);
}
.ctrl-btn-danger {
	background: #431c1c;
	border-color: #853838;
	color: #ffd2d2;
}
.ctrl-btn-danger:hover:not(:disabled) {
	background: var(--danger);
	border-color: var(--error);
	color: var(--white);
}
.ctrl-mode-tag {
	padding: 0 5px;
	border-radius: 2px;
	background: color-mix(in srgb, var(--accent) 14%, #141414);
	color: var(--accent);
	font-size: 10.5px;
	line-height: 1.4;
}
.ctrl-mode-tag.is-off {
	background: #141414;
	color: var(--muted);
}

/* Telemetry Readouts */
.world-readout {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-height: 26px;
	padding: 2px 7px;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: var(--text);
	font-size: var(--status-size);
	white-space: nowrap;
}
.world-readout :deep(svg) { width: 13px; height: 13px; color: var(--muted); }
.readout-label, .world-hint { color: var(--muted); }
.coordinates {
	flex: none;
	font-variant-numeric: tabular-nums;
	background: #181818;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.coordinates strong { color: var(--white); font-weight: normal; }
.coordinates:hover { border-color: var(--accent-dim); color: var(--accent); background: #20201a; }
.coordinates:hover :deep(svg) { color: var(--accent); }
.target-line, .target-line strong { min-width: 0; overflow: hidden; }
.target-line {
	flex: 0 1 auto;
	background: #181818;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.target-line strong { text-overflow: ellipsis; max-width: 180px; color: var(--white); font-weight: normal; }
.preview-readouts .world-readout {
	min-height: 22px;
	padding: 2px 7px;
	background: #121212cc;
	backdrop-filter: blur(4px);
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	font-size: 10.5px;
	font-variant-numeric: tabular-nums;
	color: var(--white);
}
.world-hint { font-size: 12px; overflow-wrap: anywhere; }

/* Streaming Settings Popover */
.streaming-menu {
	display: block;
	margin: 0;
	padding: 0;
	inline-size: min(360px, calc(100vw - 16px));
	height: auto;
	max-height: 75dvh;
	overflow-y: auto;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	touch-action: pan-y pinch-zoom;
	overscroll-behavior: contain;
}
.streaming-menu:not(:popover-open) { display: none; }
@supports (top: anchor(bottom)) {
	.streaming-menu {
		position-anchor: --streaming-settings;
		inset: auto;
		top: anchor(bottom);
		left: anchor(left);
		margin-top: 6px;
		position-try-fallbacks: flip-inline, flip-block;
	}
}
.preview-settings { display: grid; gap: 10px; padding: 12px; }
.preset-picker { display: grid; gap: 6px; }
.preset-picker label {
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.preset-trigger {
	position: relative;
	width: 100%;
	text-align: start;
	padding: 8px 32px 8px 10px;
	background: #0e0e0e;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	color: var(--white);
	font-size: 12px;
	anchor-name: --streaming-quality;
}
.preset-trigger:hover:not(:disabled) { border-color: var(--muted); background: #141414; }
.preset-trigger strong { display: block; font-weight: normal; color: var(--white); }
.preset-chevron {
	position: absolute;
	inset-block-start: 50%;
	inset-inline-end: 10px;
	transform: translateY(-50%);
	color: var(--muted);
	font-size: 11px;
}
.preset-details { display: block; color: var(--muted); font-size: 10.5px; line-height: 1.45; margin-top: 1px; }
.preset-options {
	display: block;
	margin: 0;
	padding: 0;
	inline-size: min(360px, calc(100vw - 16px));
	height: auto;
	max-block-size: 44dvh;
	overflow-y: auto;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
}
.preset-options:not(:popover-open) { display: none; }
@supports (top: anchor(bottom)) {
	.preset-options {
		position-anchor: --streaming-quality;
		inset: auto;
		top: anchor(bottom);
		left: anchor(left);
		inline-size: anchor-size(width);
		margin-block-start: 4px;
		position-try-fallbacks: flip-block, flip-inline;
	}
}
.preset-options-list { display: flex; flex-direction: column; }
.preset-options-list button {
	text-align: start;
	background: transparent;
	border: 0;
	border-left: 2px solid transparent;
	padding: 8px 10px;
	font-size: 12px;
}
.preset-options-list button strong { display: block; font-weight: normal; color: var(--white); }
.preset-options-list button + button { border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.preset-options-list button:hover,
.preset-options-list button:focus-visible { background: var(--market-hover); }
.preset-options-list button[aria-pressed="true"] {
	background: color-mix(in srgb, var(--accent) 10%, #191919);
	border-left-color: var(--accent);
}
.preset-options-list button[aria-pressed="true"] strong { color: var(--accent); }
.custom-quality-fields {
	display: grid;
	gap: 8px;
	padding: 10px;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	border-radius: 3px;
	background: #101010;
}
.streaming-readout-options {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-block-start: 10px;
	border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.ctrl-switch-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	min-height: 24px;
	color: var(--text);
	font-size: 12px;
	cursor: pointer;
	user-select: none;
}
.ctrl-switch-row:hover { color: var(--white); }
.ctrl-toggle {
	appearance: none;
	-webkit-appearance: none;
	position: relative;
	flex: none;
	width: 30px;
	height: 17px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 999px;
	background: #242424;
	cursor: pointer;
	vertical-align: middle;
}
.ctrl-toggle::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 11px;
	height: 11px;
	border-radius: 50%;
	background: var(--muted);
}
.ctrl-toggle:checked {
	background: color-mix(in srgb, var(--accent) 22%, #1d1d12);
	border-color: var(--accent-dim);
}
.ctrl-toggle:checked::after {
	left: 15px;
	background: var(--accent);
}

/* Touch Layout Edit Toolbar */
.layout-edit-bar {
	position: absolute;
	inset-block-start: 8px;
	inset-inline-end: 8px;
	z-index: 4;
	display: flex;
	gap: 6px;
	padding: 4px;
	border: 1px solid var(--accent-dim);
	border-radius: 4px;
	background: #151515eb;
	box-shadow: var(--pip-shadow);
}

/* Main Stage & Game View */
.world-layout { position: relative; display: grid; gap: 8px; min-height: 0; }
.world-layout.with-touch, .menu-pad, .menu-hit-area { touch-action: none; }
.with-preview { flex: 1; grid-template-rows: minmax(var(--empty-height), 1fr); }
.with-preview.with-touch { grid-template-rows: minmax(var(--empty-height), 1fr) auto; min-height: min-content; }
.with-preview.with-menu { grid-template-rows: minmax(var(--empty-height), 1fr) auto; min-height: min-content; }
.preview-pane { position: relative; display: grid; min-height: 0; min-width: 0; }
.game-view {
	position: relative;
	min-height: 0;
	overflow: hidden;
	background: #0a0a0a;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	touch-action: none;
	user-select: none;
}
.game-view.screen-off { background: var(--world-screen-off); border-color: var(--world-screen-off); }
.game-view.controllable { cursor: crosshair; }
.game-view.captured { cursor: none; border-color: var(--accent-dim); }
.game-view img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.preview-placeholder { display: grid; place-items: center; height: 100%; color: var(--muted); font-size: 13px; }
.preview-readouts { position: absolute; inset-block-start: 8px; inset-inline-start: 8px; pointer-events: none; }
.preview-message {
	position: absolute;
	inset: 44px 10px auto;
	justify-self: center;
	padding: 3px 10px;
	border-radius: 3px;
	background: #141414d9;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	font-size: 11.5px;
	text-align: center;
	pointer-events: none;
}
.preview-message.error { border-color: color-mix(in srgb, var(--error) 55%, transparent); color: var(--error); }
.cursor-toggle {
	position: absolute;
	inset-block-start: 8px;
	justify-self: center;
	align-self: start;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 28px;
	padding: 3px 14px;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 999px;
	background: #161616dc;
	backdrop-filter: blur(6px);
	color: var(--white);
	font-size: 11.5px;
	box-shadow: 0 4px 14px rgb(0 0 0 / 50%);
}
.cursor-toggle:hover:not(:disabled) {
	background: #242424f0;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.cursor-toggle.is-captured {
	background: #282616e6;
	border-color: var(--accent-dim);
	color: var(--accent);
}
.cursor-toggle.is-captured:hover {
	background: #38351cf2;
	border-color: var(--accent);
	color: var(--white);
}
@media (any-pointer: coarse) and (not (any-pointer: fine)) {
	.cursor-toggle.capture-toggle { display: none; }
}

/* Tactile Obsidian Keycaps (Keys Panel & Menu Controls) */
.keycap-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 36px;
	min-width: 0;
	padding: 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-bottom: 2px solid #101010;
	border-radius: 4px;
	background: #212121;
	color: var(--text);
	font-size: 12px;
	box-shadow: inset 0 1px 0 rgb(255 255 255 / 5%);
}
.keycap-btn :deep(svg) { width: 13px; height: 13px; color: var(--muted); flex: none; }
.keycap-btn:hover:not(:disabled) {
	background: #2c2c2c;
	border-color: var(--muted);
	border-bottom-color: #101010;
	color: var(--white);
}
.keycap-btn:hover:not(:disabled) :deep(svg) { color: var(--white); }
.keycap-btn:active:not(:disabled),
.keycap-btn.held,
.keycap-btn[aria-pressed='true'] {
	background: color-mix(in srgb, var(--accent) 16%, #1e1d12);
	border-color: var(--accent);
	color: var(--accent);
	box-shadow: inset 0 1px 3px rgb(0 0 0 / 45%);
}
.keycap-btn.held :deep(svg),
.keycap-btn[aria-pressed='true'] :deep(svg) { color: var(--accent); }

/* Menu Controls Surface */
.menu-controls {
	display: grid;
	gap: 8px;
	padding: 10px;
	min-width: 0;
	background: #151515;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
}
.menu-notice { text-align: center; padding: 6px 4px; font-size: 12px; }
.menu-pad {
	display: grid;
	align-content: center;
	justify-items: center;
	gap: 4px;
	min-height: var(--touch-stick-size);
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 8px;
	background: #101010;
	box-shadow: inset 0 2px 10px rgb(0 0 0 / 50%);
	color: var(--text);
	font-size: 13px;
	cursor: grab;
	user-select: none;
}
.menu-pad :deep(svg) { width: 18px; height: 18px; color: var(--muted); }
.menu-pad:hover { border-color: var(--muted); }
.menu-pad:active { cursor: grabbing; border-color: var(--accent-dim); }
.menu-pad small { color: var(--muted); font-size: 11px; }
.menu-buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin: 0; }
.menu-buttons > button { min-width: 0; min-height: 34px; padding-inline: 4px; font-size: 11.5px; }
.menu-mouse-button { touch-action: none; }
.menu-surfaces { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.menu-surfaces.with-keys { grid-template-columns: var(--menu-shortcut-width) minmax(0, 1fr); }
.menu-shortcuts { position: relative; display: grid; grid-template-rows: repeat(6, minmax(var(--menu-shortcut-height), 1fr)); gap: 4px; }
.menu-shortcuts > button { min-width: 0; min-height: var(--menu-shortcut-height); padding: 0; font: var(--font-small); }
.menu-shortcuts > .shift-key { touch-action: none; }
.with-keys > .menu-buttons { grid-column: 2; }
.menu-keyboard-input { position: absolute; inset: 0 auto auto 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.menu-hit-area { position: absolute; inset: 0; cursor: none; }
.menu-hit-area:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.menu-cursor-area { position: absolute; pointer-events: none; }
.menu-cursor { position: absolute; color: var(--white); filter: drop-shadow(1px 1px var(--input)) drop-shadow(-1px -1px var(--input)); }
@container (min-width: 600px) {
	.with-preview.with-menu { grid-template-columns: minmax(0, 1fr) var(--touch-actions-width); grid-template-rows: minmax(var(--empty-height), 1fr); }
	.menu-controls { align-self: end; }
}

/* Desktop Keys Panel */
.input-pane { display: grid; align-content: start; gap: 10px; padding: 10px; min-width: 0; }
.input-pane.keys-panel {
	background: #151515;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	padding: 12px;
	gap: 12px;
}
.keys-panel .control-status-hint {
	padding: 6px 8px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 55%, var(--line));
	border-radius: 3px;
	background: #1c1b14;
	color: var(--accent);
	font-size: 11px;
}
.control-groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.control-groups h2 {
	margin-bottom: 6px;
	color: var(--muted);
	font-size: 10.5px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.direction-pad, .action-pad { display: grid; gap: 5px; }
.keys-panel .action-pad {
	padding-top: 10px;
	border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.action-pad { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.direction-pad { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.forward { grid-column: 2; }
.left { grid-column: 1; grid-row: 2; }
.back { grid-column: 2; grid-row: 2; }
.right { grid-column: 3; grid-row: 2; }
.action-pad > button { grid-column: span 2; }
.action-pad > .attack, .action-pad > .use { grid-column: span 3; }
.direction-pad > button, .action-pad > button { padding-inline: 4px; }
.keys-panel .action-pad > button { font-size: 11.5px; }
.hold-button { touch-action: none; user-select: none; }

/* Touch Controls (Obsidian Gamepad) */
.with-touch .input-pane {
	grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
	grid-template-rows: auto;
	align-items: center;
	gap: var(--gap-sm);
	padding: var(--gap-sm);
	min-block-size: calc(var(--touch-actions-height) + 2 * var(--gap-sm));
}
.with-touch .input-pane > .control-status-hint {
	position: absolute;
	inset-block-start: 8px;
	inset-inline: 8px;
	justify-self: center;
	padding: 4px 10px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 65%, var(--line));
	border-radius: 3px;
	background: #151515eb;
	color: var(--accent);
	font-size: 11.5px;
	text-align: center;
	pointer-events: none;
	z-index: 1;
}
.move-stick {
	position: relative;
	display: grid;
	place-items: center;
	justify-self: center;
	width: min(100%, var(--touch-stick-size));
	aspect-ratio: 1;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 50%;
	background: #111111;
	box-shadow: inset 0 0 0 4px #181818, 0 4px 16px rgb(0 0 0 / 45%);
	touch-action: none;
	user-select: none;
}
.stick-mark {
	position: absolute;
	width: 7px;
	aspect-ratio: 1;
	border-top: 2px solid color-mix(in srgb, var(--muted) 45%, transparent);
	border-left: 2px solid color-mix(in srgb, var(--muted) 45%, transparent);
	pointer-events: none;
}
.stick-mark.north { top: 10px; transform: rotate(45deg); }
.stick-mark.east { right: 10px; transform: rotate(135deg); }
.stick-mark.south { bottom: 10px; transform: rotate(225deg); }
.stick-mark.west { left: 10px; transform: rotate(315deg); }
.stick-thumb {
	z-index: 1;
	width: 46%;
	aspect-ratio: 1;
	border: 1px solid #555;
	border-radius: 50%;
	background: radial-gradient(circle at 35% 30%, #343434, #1e1e1e);
	box-shadow: 0 3px 10px rgb(0 0 0 / 60%), inset 0 1px 0 rgb(255 255 255 / 12%);
	pointer-events: none;
}
.move-stick.active { border-color: var(--accent-dim); }
.move-stick.active .stick-thumb {
	background: radial-gradient(circle at 35% 30%, #4b4728, #282616);
	border-color: var(--accent);
}
.move-stick[aria-disabled='true'] { opacity: .5; }

.action-pad.touch-actions {
	grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
	grid-template-rows: repeat(2, minmax(var(--touch-key-size), auto)) minmax(var(--touch-key-min), auto);
	grid-template-areas: 'attack jump' 'use jump' 'sprint sneak';
	gap: var(--gap-sm);
}
.touch-actions > button {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-width: 0;
	padding: var(--gap-xs);
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	border-radius: 10px;
	background: #1f1f1f;
	box-shadow: 0 2px 8px rgb(0 0 0 / 35%), inset 0 1px 0 rgb(255 255 255 / 6%);
	color: var(--text);
	font-size: 12.5px;
}
.touch-actions > button :deep(svg) { width: 16px; height: 16px; color: var(--muted); }
.touch-actions > button:disabled { opacity: .5; }
.touch-actions > .jump {
	grid-area: jump;
	flex-direction: column;
	background: #1d3620;
	border-color: #3a6a40;
	color: #dcf8de;
	font-weight: bold;
}
.touch-actions > .jump :deep(svg) { width: var(--touch-jump-icon); height: var(--touch-jump-icon); color: var(--online); }
.touch-actions > .attack { grid-area: attack; }
.touch-actions > .use { grid-area: use; }
.touch-actions > .sprint { grid-area: sprint; background: #161616; color: var(--muted); border-color: color-mix(in srgb, var(--line) 75%, transparent); }
.touch-actions > .sneak { grid-area: sneak; background: #161616; color: var(--muted); border-color: color-mix(in srgb, var(--line) 75%, transparent); }
.touch-actions > .attack, .touch-actions > .use { flex-wrap: wrap; align-content: center; }
.touch-actions > button.held {
	background: color-mix(in srgb, var(--accent) 20%, #201e12);
	border-color: var(--accent);
	color: var(--accent);
}
.touch-actions > button.held :deep(svg) { color: var(--accent); }

@container (min-width: 520px) {
	.with-preview.with-touch:not(.portrait-touch) {
		grid-template-columns: min(19cqw, var(--touch-stick-size)) minmax(0, 1fr) min(27cqw, var(--touch-actions-width));
		grid-template-rows: minmax(max(var(--empty-height), var(--touch-actions-height)), 1fr);
	}
	.with-touch:not(.portrait-touch) .preview-pane { grid-area: 1 / 2; }
	.with-touch:not(.portrait-touch) .input-pane {
		grid-area: 1 / 1 / 2 / -1;
		grid-template-columns: inherit;
		column-gap: inherit;
		align-content: stretch;
		align-items: end;
		min-block-size: 0;
		padding: 0;
		border: 0;
		background: transparent;
		pointer-events: none;
	}
	.with-touch:not(.portrait-touch) .input-pane > .control-status-hint { inset-block-start: 44px; }
	.with-touch:not(.portrait-touch) .move-stick { grid-area: 1 / 1; align-self: end; pointer-events: auto; }
	.with-touch:not(.portrait-touch) .action-pad { grid-area: 1 / 3; pointer-events: auto; }
}
.with-preview.portrait-touch { grid-template-rows: auto minmax(min-content, 1fr); }
.portrait-touch .preview-pane { aspect-ratio: var(--preview-ratio); max-block-size: 45dvh; }
.portrait-touch .input-pane { min-block-size: var(--touch-portrait-deck-min); align-content: end; padding-block-end: var(--gap); }
.portrait-touch:not(.custom-touch) .move-stick { width: min(100%, var(--touch-portrait-stick-size)); }
.landscape-touch .menu-shortcuts { --menu-shortcut-height: var(--landscape-menu-key-height); }
.editing-touch::before {
	content: '';
	position: absolute;
	z-index: 1;
	inset: 0;
	pointer-events: none;
	background-image:
		linear-gradient(to right, var(--touch-grid-line) 1px, transparent 1px),
		linear-gradient(to bottom, var(--touch-grid-line) 1px, transparent 1px),
		linear-gradient(to right, var(--touch-grid-subline) 1px, transparent 1px),
		linear-gradient(to bottom, var(--touch-grid-subline) 1px, transparent 1px);
	background-size: var(--touch-grid-step) var(--touch-grid-step), var(--touch-grid-step) var(--touch-grid-step), var(--touch-grid-substep) var(--touch-grid-substep), var(--touch-grid-substep) var(--touch-grid-substep);
}
.custom-touch .touch-actions { pointer-events: none; }
.custom-touch [data-touch-slot], .touch-edit-target {
	position: absolute;
	grid-area: auto;
	inset-inline-start: calc(var(--touch-x) * (100% - min(100%, var(--touch-width))));
	inset-block-start: calc(var(--touch-y) * (100% - min(100%, var(--touch-height))));
	width: min(100%, var(--touch-width));
	height: min(100%, var(--touch-height));
	pointer-events: auto;
}
.custom-touch [data-touch-slot] { z-index: 1; }
.editing-touch [data-touch-slot] { opacity: 1; pointer-events: none; }
.touch-edit-target {
	z-index: 2;
	padding: 0;
	border: 1px dashed var(--accent);
	border-radius: 10px;
	background: transparent;
	cursor: move;
	touch-action: none;
}
.touch-edit-target:focus-visible, .touch-edit-target:active { z-index: 3; }
.touch-resize-handle {
	position: absolute;
	inset-inline-end: 0;
	inset-block-end: 0;
	display: grid;
	place-items: center;
	width: var(--touch-edit-handle);
	height: var(--touch-edit-handle);
	border-radius: 8px 0 8px 0;
	background: var(--accent);
	color: var(--input);
	cursor: nwse-resize;
}
.with-preview.with-panel .input-pane { align-self: start; }
@container (min-width: 720px) {
	.with-preview.with-panel { grid-template-columns: minmax(0, 1fr) var(--world-panel-width); }
}
</style>
