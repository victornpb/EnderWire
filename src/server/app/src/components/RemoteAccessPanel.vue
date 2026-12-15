<template>
	<div id="cp-remote-p2p" class="cp-card p2p-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="globe" class="cp-card-icon" />
				<h2>Remote P2P Access</h2>
			</div>
			<span v-if="!settings.p2pEnabled" class="p2p-pill is-off">Off</span>
			<span v-else-if="p2p.state === 'ready'" class="p2p-pill is-ready">
				<span class="p2p-dot" aria-hidden="true"></span>
				Online &middot; {{ p2p.trackersConnected }}/{{ p2p.trackersTotal }} trackers
				<template v-if="p2p.peers"> &middot; {{ p2p.peers }} {{ p2p.peers === 1 ? 'peer' : 'peers' }}</template>
			</span>
			<span v-else-if="p2p.state === 'connecting'" class="p2p-pill is-connecting">
				<span class="p2p-dot" aria-hidden="true"></span>
				Connecting...
			</span>
			<span v-else class="p2p-pill is-off">Offline</span>
		</div>

		<div class="cp-card-body p2p-body">
			<template v-if="!settings.p2pEnabled">
				<div class="p2p-off-box">
					<p class="p2p-lead">Connect to EnderWire over the internet without port forwarding or a proxy server, using direct encrypted WebRTC P2P.</p>
					<div class="p2p-cmd-row">
						<span class="p2p-cmd-label">Enable in Minecraft chat</span>
						<div class="p2p-cmd-bar">
							<code class="p2p-cmd-text">/enderwire p2p enable</code>
							<button type="button" class="p2p-btn" @click="copyText('/enderwire p2p enable', 'cmd-on')">
								<UiIcon name="copy" />
								<span>{{ copied === 'cmd-on' ? 'Copied' : 'Copy' }}</span>
							</button>
						</div>
					</div>
					<p class="p2p-subtle">For security, P2P remote access can only be turned on or off from inside Minecraft.</p>
				</div>
			</template>

			<template v-else>
				<div class="p2p-active-grid">
					<div class="p2p-qr-col">
						<div class="p2p-qr-frame" role="img" :aria-label="'QR code for ' + shareUrl" v-html="qrSvg"></div>
						<span class="p2p-qr-caption">Scan on your phone</span>
					</div>

					<div class="p2p-info-col">
						<div class="p2p-actions">
							<a class="p2p-btn p2p-btn-primary" :href="shareUrl" target="_blank" rel="noopener noreferrer">
								<UiIcon name="pip-float" />
								<span>Open remote page</span>
							</a>
							<button type="button" class="p2p-btn" :disabled="!shareUrl" @click="copyText(shareUrl, 'url')">
								<UiIcon name="copy" />
								<span>{{ copied === 'url' ? 'Copied!' : 'Copy link' }}</span>
							</button>
						</div>

						<div class="p2p-field">
							<div class="p2p-field-head">
								<span class="p2p-label">Room code</span>
								<button type="button" class="p2p-btn p2p-btn-ghost" :disabled="saving || rotating" @click="rotateCode">
									<UiIcon name="refresh" />
									<span>{{ rotating ? 'Rotating...' : 'Regenerate' }}</span>
								</button>
							</div>
							<div class="p2p-value-row">
								<code class="p2p-code">{{ roomCode || 'Generating...' }}</code>
								<button type="button" class="p2p-btn" :disabled="!roomCode" @click="copyText(roomCode, 'code')">
									<UiIcon name="copy" />
									<span>{{ copied === 'code' ? 'Copied' : 'Copy' }}</span>
								</button>
							</div>
						</div>

						<div class="p2p-field">
							<span class="p2p-label">Direct link</span>
							<a class="p2p-link-box" :href="shareUrl" target="_blank" rel="noopener noreferrer" :title="shareUrl">{{ shareUrl }}</a>
						</div>

						<div class="p2p-disable-hint">
							<span>Turn off in Minecraft chat:</span>
							<button type="button" class="p2p-inline-cmd" title="Copy command" @click="copyText('/enderwire p2p disable', 'cmd-off')">
								<code>/enderwire p2p disable</code>
								<span v-if="copied === 'cmd-off'" class="p2p-copied-tag">Copied</span>
							</button>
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
						<span class="p2p-subtle">Static page hosting the EnderWire UI. Game traffic still connects directly P2P to your PC.</span>
					</form>
				</details>
			</template>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { renderSVG } from 'uqr';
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
const qrSvg = computed(() => {
	if (!shareUrl.value) return '';
	try { return renderSVG(shareUrl.value, { ecc: 'M', border: 2 }); }
	catch { return ''; }
});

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
.p2p-body {
	display: flex;
	flex-direction: column;
	gap: 14px;
}
.p2p-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 3px 9px;
	border-radius: 999px;
	font-size: 11px;
	font-weight: 600;
	border: 1px solid var(--line);
	background: #ffffff08;
	color: var(--muted);
}
.p2p-pill.is-ready {
	border-color: color-mix(in srgb, var(--online) 40%, transparent);
	background: color-mix(in srgb, var(--online) 12%, transparent);
	color: var(--online);
}
.p2p-pill.is-connecting {
	border-color: color-mix(in srgb, var(--accent) 40%, transparent);
	background: color-mix(in srgb, var(--accent) 10%, transparent);
	color: var(--accent);
}
.p2p-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}
.p2p-off-box {
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.p2p-lead {
	margin: 0;
	color: var(--text);
	font-size: 13px;
	line-height: 1.5;
}
.p2p-subtle {
	margin: 0;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.45;
}
.p2p-cmd-row {
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.p2p-cmd-label, .p2p-label {
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	color: var(--muted);
}
.p2p-cmd-bar {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 6px 6px 12px;
	border-radius: 6px;
	background: var(--input);
	border: 1px solid var(--line);
}
.p2p-cmd-text {
	flex: 1;
	min-width: 0;
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 13px;
	color: var(--accent);
	user-select: all;
}
.p2p-active-grid {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: 18px;
	align-items: start;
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
	width: 156px;
	height: 156px;
	padding: 6px;
	border-radius: 8px;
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
	gap: 12px;
	min-width: 0;
}
.p2p-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
.p2p-field {
	display: flex;
	flex-direction: column;
	gap: 5px;
}
.p2p-field-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.p2p-value-row, .p2p-url-row {
	display: flex;
	align-items: center;
	gap: 8px;
}
.p2p-code {
	flex: 1;
	min-width: 0;
	padding: 7px 10px;
	border-radius: 5px;
	background: var(--input);
	border: 1px solid var(--line);
	color: var(--accent);
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 13px;
	letter-spacing: 0.03em;
	user-select: all;
}
.p2p-link-box {
	display: block;
	padding: 7px 10px;
	border-radius: 5px;
	background: var(--input);
	border: 1px solid var(--line);
	color: #8cc8ff;
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 12px;
	text-decoration: none;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.p2p-link-box:hover {
	border-color: color-mix(in srgb, #8cc8ff 55%, var(--line));
	text-decoration: underline;
}
.p2p-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 32px;
	padding: 5px 11px;
	border-radius: 5px;
	border: 1px solid var(--line);
	background: #2b2b2b;
	color: var(--text);
	font-size: 12px;
	font-weight: 600;
	text-decoration: none;
	cursor: pointer;
	white-space: nowrap;
}
.p2p-btn :deep(svg) {
	width: 14px;
	height: 14px;
}
.p2p-btn:hover:not(:disabled) {
	background: #363636;
	border-color: #666;
	color: var(--white);
}
.p2p-btn:disabled {
	opacity: 0.5;
	cursor: default;
}
.p2p-btn-primary {
	background: color-mix(in srgb, var(--accent) 16%, #242419);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.p2p-btn-primary:hover:not(:disabled) {
	background: color-mix(in srgb, var(--accent) 24%, #2a2a1c);
	border-color: color-mix(in srgb, var(--accent) 70%, transparent);
	color: var(--accent);
}
.p2p-btn-ghost {
	min-height: 24px;
	padding: 2px 8px;
	font-size: 11px;
	background: transparent;
	border-color: transparent;
	color: var(--muted);
}
.p2p-btn-ghost:hover:not(:disabled) {
	background: #ffffff0c;
	border-color: var(--line);
	color: var(--white);
}
.p2p-disable-hint {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	color: var(--muted);
}
.p2p-inline-cmd {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 2px 7px;
	border-radius: 4px;
	border: 1px solid var(--line);
	background: var(--input);
	color: var(--text);
	font-size: 11.5px;
	cursor: pointer;
}
.p2p-inline-cmd:hover {
	border-color: #666;
	color: var(--white);
}
.p2p-copied-tag {
	color: var(--online);
	font-size: 10.5px;
	font-weight: 600;
}
.p2p-error {
	margin: 0;
	padding: 8px 10px;
	border-radius: 5px;
	background: color-mix(in srgb, var(--danger) 18%, transparent);
	border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
	color: var(--error);
	font-size: 12px;
}
.p2p-advanced {
	border-top: 1px solid var(--line);
	padding-top: 10px;
}
.p2p-advanced summary {
	font-size: 12px;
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
	border-radius: 5px;
	background: var(--input);
	border: 1px solid var(--line);
	color: var(--text);
	font-size: 12.5px;
}
</style>
