<template>
	<div id="cp-remote-p2p" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="globe" class="cp-card-icon" />
				<h2>Remote P2P Access</h2>
			</div>
			<span v-if="!settings.p2pEnabled" class="cp-card-meta">Disabled</span>
			<span v-else-if="p2p.state === 'ready'" class="p2p-live-pill">
				<span class="p2p-live-dot" aria-hidden="true"></span>
				Online &middot; {{ p2p.trackersConnected }}/{{ p2p.trackersTotal }} trackers
				<template v-if="p2p.peers"> &middot; {{ p2p.peers }} {{ p2p.peers === 1 ? 'peer' : 'peers' }}</template>
			</span>
			<span v-else-if="p2p.state === 'connecting'" class="cp-card-meta">Connecting to trackers...</span>
			<span v-else class="cp-card-meta">Offline</span>
		</div>

		<div class="cp-card-body cp-settings-list">
			<label class="cp-setting-row cp-toggle-row" for="cp-p2p-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Enable P2P remote access</span>
					<span class="cp-setting-desc">Connect over the internet without port forwarding or a proxy server using direct encrypted WebRTC P2P. Also controllable in Minecraft via <code>/enderwire p2p enable|disable</code>.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-p2p-enabled" class="cp-toggle-input" type="checkbox" :checked="settings.p2pEnabled" :disabled="saving" @change="$emit('update', { p2pEnabled: $event.target.checked })">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>

			<div v-if="settings.p2pEnabled" class="p2p-section">
				<label class="cp-setting-row cp-toggle-row" for="cp-p2p-identity">
					<span class="cp-setting-info">
						<span class="cp-setting-title">Verify gateway identity in trusted links</span>
						<span v-if="settings.p2pIdentityEnabled" class="cp-setting-desc">Enabled: this trusted link pins the gateway identity. The browser verifies the gateway signature before sending your password. Legacy unsigned signaling is rejected.</span>
						<span v-else class="cp-setting-desc">Disabled: room encryption protects signaling, but does not prove which gateway answered. Manual room codes remain unsigned.</span>
					</span>
					<span class="cp-switch-wrap">
						<input id="cp-p2p-identity" class="cp-toggle-input" type="checkbox" :checked="settings.p2pIdentityEnabled" :disabled="saving" @change="$emit('update', { p2pIdentityEnabled: $event.target.checked })">
						<span class="cp-switch" aria-hidden="true"></span>
					</span>
				</label>
				<div class="p2p-active-grid">
					<div class="p2p-qr-col">
						<div class="p2p-qr-frame" role="img" :aria-label="'QR code for ' + shareUrl" v-html="qrSvg"></div>
						<span class="p2p-qr-caption">Scan on your phone</span>
					</div>

					<div class="p2p-info-col">
						<div class="p2p-field">
							<span class="p2p-label">Direct link</span>
							<div class="p2p-value-row">
								<div class="p2p-input-wrap">
									<a class="p2p-link-text" :href="shareUrl" target="_blank" rel="noopener noreferrer" :title="shareUrl">{{ shareUrl }}</a>
									<button type="button" class="p2p-inline-copy" :disabled="!shareUrl" :aria-label="copied === 'url' ? 'Copied direct link' : 'Copy direct link'" :title="copied === 'url' ? 'Copied!' : 'Copy link'" @click="copyText(shareUrl, 'url')">
										<span v-if="copied === 'url'" class="p2p-copy-ok">Copied</span>
										<UiIcon v-else name="copy" />
									</button>
								</div>
								<a class="p2p-btn p2p-btn-primary" :href="shareUrl" target="_blank" rel="noopener noreferrer">
									<UiIcon name="pip-float" />
									<span>Open</span>
								</a>
							</div>
							<span class="cp-setting-desc">Open on any device and sign in with your gateway password.</span>
						</div>

						<div class="p2p-field">
							<span class="p2p-label">Room code</span>
							<div class="p2p-value-row">
								<div class="p2p-input-wrap">
									<code class="p2p-code">{{ roomCode || 'Generating...' }}</code>
									<button type="button" class="p2p-inline-copy" :disabled="!roomCode" :aria-label="copied === 'code' ? 'Copied room code' : 'Copy room code'" :title="copied === 'code' ? 'Copied!' : 'Copy room code'" @click="copyText(roomCode, 'code')">
										<span v-if="copied === 'code'" class="p2p-copy-ok">Copied</span>
										<UiIcon v-else name="copy" />
									</button>
								</div>
								<button type="button" class="p2p-btn" :disabled="saving || rotating || confirmRotate" title="Generate a new room code" @click="confirmRotate = true">
									<UiIcon name="refresh" />
									<span>Regenerate</span>
								</button>
							</div>
							<div v-if="confirmRotate" class="p2p-confirm-bar" role="alert">
								<span class="p2p-confirm-hint">Disconnects active P2P peers and invalidates the old link.</span>
								<div class="p2p-confirm-group">
									<button type="button" class="p2p-btn p2p-btn-sm" :disabled="rotating" @click="confirmRotate = false">Cancel</button>
									<button type="button" class="p2p-btn p2p-btn-sm p2p-btn-danger" :disabled="saving || rotating" @click="confirmRotateCode">
										<span>{{ rotating ? 'Rotating...' : 'Confirm' }}</span>
									</button>
								</div>
							</div>
						</div>
					</div>
				</div>

				<p v-if="p2p.lastError" class="p2p-error" role="status">{{ p2p.lastError }}</p>

				<details class="p2p-advanced">
					<summary>Custom web app URL</summary>
					<form class="p2p-advanced-body" @submit.prevent="saveWebUrl">
						<div class="p2p-url-row">
							<input id="cp-p2p-web-url" v-model="webUrlDraft" class="p2p-input" type="url" maxlength="300" placeholder="https://victornpb.github.io/EnderWire/" autocomplete="off" spellcheck="false" :disabled="saving">
							<button type="submit" class="p2p-btn p2p-btn-primary" :disabled="!webUrlDirty || saving">Save</button>
						</div>
						<span class="cp-setting-desc">Static page hosting the EnderWire UI. Game traffic still connects directly P2P to your PC.</span>
					</form>
				</details>
			</div>
		</div>
	</div>

	<div v-if="settings.p2pEnabled" id="cp-p2p-trackers" class="cp-card">
		<button type="button" class="cp-card-header p2p-collapse-trigger" :aria-expanded="trackersOpen" @click="trackersOpen = !trackersOpen">
			<div class="cp-card-title">
				<UiIcon name="live" class="cp-card-icon" />
				<h2>Tracker Status</h2>
			</div>
			<div class="p2p-collapse-right">
				<span class="cp-card-meta">{{ p2p.trackersConnected }}/{{ p2p.trackersTotal || trackerList.length }} connected</span>
				<UiIcon :name="trackersOpen ? 'collapse' : 'expand'" class="p2p-chevron" />
			</div>
		</button>
		<div v-if="trackersOpen" class="cp-card-body p2p-trackers-body">
			<ul class="p2p-tracker-list">
				<li v-for="tracker in trackerList" :key="tracker.url" class="p2p-tracker-row">
					<div class="p2p-tracker-main">
						<span class="p2p-tracker-dot" :class="'is-' + tracker.status" aria-hidden="true"></span>
						<code class="p2p-tracker-url">{{ tracker.url }}</code>
					</div>
					<span class="p2p-tracker-state" :class="'is-' + tracker.status">{{ formatTrackerStatus(tracker.status) }}</span>
					<span v-if="tracker.error" class="p2p-tracker-err">{{ tracker.error }}</span>
				</li>
			</ul>
			<div class="p2p-tracker-footer">
				<span>Active P2P peers: <strong>{{ p2p.peers || 0 }}</strong></span>
				<span>Signaling: encrypted WebTorrent WS</span>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { renderSVG } from 'uqr';
import UiIcon from './UiIcon.vue';
import { DEFAULT_P2P_TRACKERS, DEFAULT_P2P_WEB_URL, buildP2pShareUrl } from '../../../shared/p2p.js';

const props = defineProps({
	settings: { type: Object, required: true },
	p2p: { type: Object, required: true },
	saving: { type: Boolean, default: false }
});

const emit = defineEmits(['update', 'rotate']);

const webUrlDraft = ref(props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL);
const copied = ref('');
const rotating = ref(false);
const confirmRotate = ref(false);
const trackersOpen = ref(false);
let copyTimer;

watch(() => props.settings.p2pWebUrl, value => {
	webUrlDraft.value = value || DEFAULT_P2P_WEB_URL;
});

watch(() => props.settings.p2pEnabled, enabled => {
	if (!enabled) confirmRotate.value = false;
});

const roomCode = computed(() => props.settings.p2pRoomCode || props.p2p.roomCode || '');
const shareUrl = computed(() => {
	const pin = props.settings.p2pIdentityEnabled ? props.p2p.identityPublicKey : '';
	if (props.settings.p2pIdentityEnabled && !pin) return '';
	return buildP2pShareUrl(props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL, roomCode.value, pin || '');
});
const webUrlDirty = computed(() => webUrlDraft.value.trim() !== (props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL));
const qrSvg = computed(() => {
	if (!shareUrl.value) return '';
	try { return renderSVG(shareUrl.value, { ecc: 'M', border: 2 }); }
	catch { return ''; }
});
const trackerList = computed(() => {
	if (Array.isArray(props.p2p.trackers) && props.p2p.trackers.length) return props.p2p.trackers;
	return DEFAULT_P2P_TRACKERS.map(url => ({
		url,
		status: 'unknown',
		error: ''
	}));
});

function formatTrackerStatus(status) {
	if (status === 'connected') return 'Connected';
	if (status === 'connecting') return 'Connecting';
	if (status === 'disabled') return 'Disabled';
	if (status === 'unknown') return 'Reload gateway';
	return 'Offline';
}

function saveWebUrl() {
	if (!webUrlDirty.value || props.saving) return;
	emit('update', { p2pWebUrl: webUrlDraft.value.trim() });
}

async function confirmRotateCode() {
	if (rotating.value) return;
	rotating.value = true;
	try {
		await emit('rotate');
		confirmRotate.value = false;
	} finally {
		setTimeout(() => { rotating.value = false; }, 300);
	}
}

async function copyText(value, kind) {
	if (!value) return;
	try {
		await navigator.clipboard.writeText(value);
		copied.value = kind;
		clearTimeout(copyTimer);
		copyTimer = setTimeout(() => { copied.value = ''; }, 1800);
	} catch { }
}
</script>

<style scoped>
.cp-card {
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 6px;
	overflow: hidden;
	scroll-margin-top: 14px;
}
.cp-card-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-wrap: wrap;
	padding: 10px 14px;
	background: #181818;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.cp-card-title {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}
.cp-card-icon {
	width: 14px;
	height: 14px;
	color: var(--muted);
	flex: none;
}
.cp-card-header h2 {
	margin: 0;
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
	letter-spacing: .01em;
}
.cp-card-meta { color: var(--muted); font-size: 11px; }
.cp-card-body { padding: 12px 14px; }
.cp-settings-list {
	display: flex;
	flex-direction: column;
	padding: 0;
}
.cp-setting-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	padding: 12px 14px;
}
.cp-toggle-row { cursor: pointer; }
.cp-toggle-row:hover { background: rgb(255 255 255 / 2.2%); }
.cp-setting-info {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}
.cp-setting-title {
	font-size: 12.5px;
	color: var(--white);
}
.cp-setting-desc {
	font-size: 11px;
	color: var(--muted);
	line-height: 1.45;
}
.cp-setting-desc code {
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 10.5px;
	color: var(--text);
	background: #1e1e1e;
	padding: 1px 4px;
	border-radius: 3px;
}
.cp-switch-wrap {
	position: relative;
	display: inline-flex;
	align-items: center;
	flex: none;
}
.cp-toggle-input {
	position: absolute;
	inset: 0;
	z-index: 1;
	width: 100%;
	height: 100%;
	margin: 0;
	opacity: 0;
	cursor: pointer;
}
.cp-switch {
	position: relative;
	width: 36px;
	height: 20px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 2px;
	background: #101010;
	pointer-events: none;
	transition: background .15s ease, border-color .15s ease;
}
.cp-switch::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 14px;
	height: 14px;
	border-radius: 1px;
	background: var(--muted);
	transition: transform .15s ease, background .15s ease;
}
.cp-toggle-input:checked + .cp-switch {
	background: color-mix(in srgb, var(--accent) 18%, #181818);
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.cp-toggle-input:checked + .cp-switch::after {
	transform: translateX(16px);
	background: var(--accent);
}
.cp-toggle-input:disabled { cursor: not-allowed; }
.cp-toggle-input:disabled + .cp-switch { opacity: .45; }
.cp-toggle-input:focus-visible + .cp-switch {
	outline: 2px solid var(--accent);
	outline-offset: 2px;
}

.p2p-live-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 2px 8px;
	border-radius: 999px;
	font-size: 11px;
	border: 1px solid color-mix(in srgb, var(--online) 40%, transparent);
	background: color-mix(in srgb, var(--online) 10%, transparent);
	color: var(--online);
}
.p2p-live-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--online);
}
.p2p-section {
	display: flex;
	flex-direction: column;
	gap: 14px;
	padding: 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
}
.p2p-active-grid {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: 18px;
	align-items: center;
}
@media (max-width: 620px) {
	.p2p-active-grid {
		grid-template-columns: minmax(0, 1fr);
	}
	.p2p-qr-col {
		justify-self: center;
	}
}
.p2p-qr-col {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 6px;
}
.p2p-qr-frame {
	width: 144px;
	height: 144px;
	padding: 6px;
	border-radius: 6px;
	background: #fff;
	box-shadow: 0 2px 10px #00000040;
	display: flex;
	align-items: center;
	justify-content: center;
}
.p2p-qr-frame :deep(svg) {
	width: 100%;
	height: 100%;
	display: block;
}
.p2p-qr-caption {
	font-size: 11px;
	color: var(--muted);
}
.p2p-info-col {
	display: flex;
	flex-direction: column;
	gap: 14px;
	min-width: 0;
}
.p2p-field {
	display: flex;
	flex-direction: column;
	gap: 5px;
}
.p2p-label {
	font-size: 11.5px;
	color: var(--white);
}
.p2p-value-row, .p2p-url-row {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.p2p-confirm-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-wrap: wrap;
	margin-top: 2px;
	padding: 8px 10px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--danger) 12%, #181212);
	border: 1px solid color-mix(in srgb, var(--danger) 38%, transparent);
}
.p2p-confirm-group {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.p2p-confirm-hint {
	font-size: 11px;
	color: var(--error);
	line-height: 1.35;
}
.p2p-btn-sm {
	min-height: 26px;
	padding: 3px 9px;
	font-size: 11.5px;
}
.p2p-input-wrap {
	position: relative;
	flex: 1;
	min-width: 190px;
	display: flex;
	align-items: center;
	border-radius: 4px;
	background: #0d0d0d;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.p2p-code, .p2p-link-text {
	flex: 1;
	min-width: 0;
	padding: 6px 40px 6px 10px;
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.p2p-code {
	color: var(--accent);
	font-size: 12.5px;
	letter-spacing: 0.03em;
	user-select: all;
}
.p2p-link-text {
	color: #8cc8ff;
	font-size: 11.5px;
	text-decoration: none;
}
.p2p-link-text:hover {
	text-decoration: underline;
}
.p2p-inline-copy {
	position: absolute;
	right: 3px;
	top: 50%;
	transform: translateY(-50%);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 26px;
	height: 24px;
	padding: 0 6px;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	cursor: pointer;
}
.p2p-inline-copy :deep(svg) {
	width: 14px;
	height: 14px;
}
.p2p-inline-copy:hover:not(:disabled) {
	background: #ffffff12;
	color: var(--white);
}
.p2p-copy-ok {
	font-size: 10.5px;
	font-weight: 600;
	color: var(--online);
}
.p2p-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 30px;
	padding: 4px 10px;
	border-radius: 4px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	background: #222;
	color: var(--text);
	font-size: 12px;
	text-decoration: none;
	cursor: pointer;
	white-space: nowrap;
}
.p2p-btn :deep(svg) {
	width: 14px;
	height: 14px;
}
.p2p-btn:hover:not(:disabled) {
	background: #2c2c2c;
	border-color: #666;
	color: var(--white);
}
.p2p-btn:disabled {
	opacity: 0.5;
	cursor: default;
}
.p2p-btn-primary {
	background: color-mix(in srgb, var(--accent) 16%, #202016);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.p2p-btn-primary:hover:not(:disabled) {
	background: color-mix(in srgb, var(--accent) 24%, #26261a);
	border-color: color-mix(in srgb, var(--accent) 70%, transparent);
	color: var(--accent);
}
.p2p-btn-danger {
	background: color-mix(in srgb, var(--danger) 28%, #221414);
	border-color: color-mix(in srgb, var(--danger) 65%, transparent);
	color: var(--error);
}
.p2p-btn-danger:hover:not(:disabled) {
	background: color-mix(in srgb, var(--danger) 40%, #2a1515);
	border-color: var(--danger);
	color: #fff;
}
.p2p-error {
	margin: 0;
	padding: 8px 10px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--danger) 18%, transparent);
	border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
	color: var(--error);
	font-size: 12px;
}
.p2p-advanced {
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
	padding-top: 10px;
}
.p2p-advanced summary {
	font-size: 11.5px;
	color: var(--muted);
	cursor: pointer;
	user-select: none;
}
.p2p-advanced summary:hover {
	color: var(--text);
}
.p2p-advanced-body {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin-top: 8px;
}
.p2p-input {
	flex: 1;
	min-width: 0;
	padding: 7px 10px;
	border-radius: 4px;
	background: #0d0d0d;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	color: var(--text);
	font-size: 12px;
}

.p2p-collapse-trigger {
	width: 100%;
	border: 0;
	border-bottom: 1px solid transparent;
	text-align: left;
	cursor: pointer;
}
.p2p-collapse-trigger[aria-expanded="true"] {
	border-bottom-color: color-mix(in srgb, var(--line) 55%, transparent);
}
.p2p-collapse-trigger:hover {
	background: #1d1d1d;
}
.p2p-collapse-right {
	display: inline-flex;
	align-items: center;
	gap: 8px;
}
.p2p-chevron {
	width: 14px;
	height: 14px;
	color: var(--muted);
}
.p2p-trackers-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
}
.p2p-tracker-list {
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.p2p-tracker-row {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 4px 12px;
	padding: 7px 10px;
	border-radius: 4px;
	background: #0d0d0d;
	border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.p2p-tracker-main {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}
.p2p-tracker-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	flex: none;
	background: var(--muted);
}
.p2p-tracker-dot.is-connected { background: var(--online); }
.p2p-tracker-dot.is-connecting { background: var(--accent); }
.p2p-tracker-dot.is-disconnected { background: var(--error); }
.p2p-tracker-url {
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 11.5px;
	color: var(--text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.p2p-tracker-state {
	font-size: 11px;
	color: var(--muted);
}
.p2p-tracker-state.is-connected { color: var(--online); }
.p2p-tracker-state.is-connecting { color: var(--accent); }
.p2p-tracker-state.is-disconnected { color: var(--error); }
.p2p-tracker-err {
	grid-column: 1 / -1;
	font-size: 11px;
	color: var(--error);
	padding-left: 15px;
}
.p2p-tracker-footer {
	display: flex;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;
	font-size: 11px;
	color: var(--muted);
	padding-top: 2px;
}
.p2p-tracker-footer strong {
	color: var(--white);
}
</style>
