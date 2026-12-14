<template>
	<div id="cp-remote-p2p" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="globe" class="cp-card-icon" />
				<h2>Remote P2P Access</h2>
			</div>
			<span v-if="!settings.p2pEnabled" class="cp-card-meta">Disabled</span>
			<span v-else-if="p2p.state === 'ready'" class="guest-live-pill">
				<span class="guest-live-dot" aria-hidden="true"></span>
				Ready &middot; {{ p2p.trackersConnected }}/{{ p2p.trackersTotal }} trackers
				<template v-if="p2p.peers"> &middot; {{ p2p.peers }} {{ p2p.peers === 1 ? 'peer' : 'peers' }}</template>
			</span>
			<span v-else-if="p2p.state === 'connecting'" class="cp-card-meta">Connecting to trackers...</span>
			<span v-else class="cp-card-meta">Offline</span>
		</div>
		<div class="cp-card-body cp-settings-list">
			<label class="cp-setting-row cp-toggle-row" for="cp-p2p-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Enable P2P remote access</span>
					<span class="cp-setting-desc">Connect from anywhere over the internet without port forwarding or a proxy server, using direct WebRTC P2P and public BitTorrent WebSocket trackers. Off by default.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-p2p-enabled" class="cp-toggle-input" type="checkbox" :checked="settings.p2pEnabled" :disabled="saving" @change="$emit('update', { p2pEnabled: $event.target.checked })">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>

			<template v-if="settings.p2pEnabled">
				<div class="p2p-block">
					<div class="p2p-block-head">
						<span class="cp-setting-title">Room code</span>
						<button type="button" class="inv-btn inv-btn-sm" :disabled="saving || rotating" @click="rotateCode">
							<UiIcon name="refresh" />
							<span>{{ rotating ? 'Rotating...' : 'Regenerate' }}</span>
						</button>
					</div>
					<div class="p2p-copy-row">
						<code class="p2p-code">{{ roomCode || 'Generating...' }}</code>
						<button type="button" class="inv-btn inv-btn-sm" :disabled="!roomCode" @click="copyText(roomCode, 'code')">
							<UiIcon name="copy" />
							<span>{{ copied === 'code' ? 'Copied' : 'Copy' }}</span>
						</button>
					</div>
					<span class="cp-setting-desc">Share this room code with your own devices. Regenerating immediately disconnects active P2P peers.</span>
				</div>

				<div class="p2p-block">
					<div class="p2p-block-head">
						<span class="cp-setting-title">Direct link</span>
					</div>
					<div class="p2p-copy-row">
						<code class="p2p-code p2p-url">{{ shareUrl }}</code>
						<button type="button" class="inv-btn inv-btn-sm inv-btn-accent" :disabled="!shareUrl" @click="copyText(shareUrl, 'url')">
							<UiIcon name="copy" />
							<span>{{ copied === 'url' ? 'Copied' : 'Copy link' }}</span>
						</button>
					</div>
					<span class="cp-setting-desc">Open this link on your phone or another computer and sign in with your gateway password.</span>
				</div>

				<form class="p2p-block" @submit.prevent="saveWebUrl">
					<div class="p2p-block-head">
						<label class="cp-setting-title" for="cp-p2p-web-url">Web app URL</label>
						<span v-if="webUrlDirty" class="guest-dirty-pill">Unsaved</span>
					</div>
					<div class="p2p-url-form-row">
						<input id="cp-p2p-web-url" v-model="webUrlDraft" class="p2p-text-input" type="url" maxlength="300" placeholder="https://victornpb.github.io/EnderWire/" autocomplete="off" spellcheck="false" :disabled="saving">
						<button type="submit" class="inv-btn inv-btn-accent" :disabled="!webUrlDirty || saving">Save</button>
					</div>
					<span class="cp-setting-desc">Static page hosting the EnderWire UI (for example GitHub Pages). Traffic still goes directly P2P to your PC.</span>
				</form>

				<p v-if="p2p.lastError" class="p2p-error" role="status">{{ p2p.lastError }}</p>
			</template>

			<p class="cp-note" role="note">Signaling handshakes are end-to-end encrypted with your room code, and all game traffic uses encrypted WebRTC DataChannels protected by your gateway password. Strict corporate or mobile CGNAT networks may block direct P2P connections.</p>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';
import { DEFAULT_P2P_WEB_URL, buildP2pShareUrl } from '../../../shared/p2p.js';

const props = defineProps({
	settings: { type: Object, required: true },
	p2p: { type: Object, required: true },
	saving: { type: Boolean, default: false }
});

const emit = defineEmits(['update', 'rotate']);

const webUrlDraft = ref(props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL);
const copied = ref('');
const rotating = ref(false);
let copyTimer;

watch(() => props.settings.p2pWebUrl, value => {
	webUrlDraft.value = value || DEFAULT_P2P_WEB_URL;
});

const roomCode = computed(() => props.p2p.roomCode || props.settings.p2pRoomCode || '');
const shareUrl = computed(() => props.p2p.shareUrl || buildP2pShareUrl(props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL, roomCode.value));
const webUrlDirty = computed(() => webUrlDraft.value.trim() !== (props.settings.p2pWebUrl || DEFAULT_P2P_WEB_URL));

function saveWebUrl() {
	if (!webUrlDirty.value || props.saving) return;
	emit('update', { p2pWebUrl: webUrlDraft.value.trim() });
}

async function rotateCode() {
	if (rotating.value) return;
	rotating.value = true;
	try { await emit('rotate'); }
	finally { setTimeout(() => { rotating.value = false; }, 300); }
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
.p2p-block {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 0;
	border-top: 1px solid var(--line);
}
.p2p-block-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.p2p-copy-row, .p2p-url-form-row {
	display: flex;
	align-items: center;
	gap: 8px;
}
.p2p-code {
	flex: 1;
	min-width: 0;
	padding: 8px 10px;
	border-radius: 6px;
	background: var(--input);
	border: 1px solid var(--line);
	color: var(--accent);
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 13px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	user-select: all;
}
.p2p-code.p2p-url {
	color: var(--text);
	font-size: 12px;
}
.p2p-text-input {
	flex: 1;
	min-width: 0;
	padding: 7px 10px;
	border-radius: 6px;
	background: var(--input);
	border: 1px solid var(--line);
	color: var(--text);
	font-size: 13px;
}
.p2p-error {
	margin: 4px 0 0;
	padding: 8px 10px;
	border-radius: 6px;
	background: color-mix(in srgb, var(--danger) 18%, transparent);
	border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
	color: var(--error);
	font-size: 12px;
}
.cp-note {
	margin: 8px 0 0;
	padding: 8px 10px;
	border-radius: 6px;
	background: #ffffff06;
	border: 1px solid var(--line);
	color: var(--muted);
	font-size: 12px;
	line-height: 1.45;
}
</style>
