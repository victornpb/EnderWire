<template>
	<div id="cp-network-access" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="globe" class="cp-card-icon" />
				<h2>Network Access</h2>
			</div>
			<span class="cp-card-meta">{{ accessSummary }}</span>
		</div>
		<div class="cp-card-body cp-settings-list">
			<div class="cp-setting-row">
				<span class="cp-setting-info">
					<span class="cp-setting-title" id="cp-network-scope-label">Direct HTTP access</span>
					<span class="cp-setting-desc">Control which IP addresses can reach the gateway directly (including port-forwarded or proxied connections). Independent of Remote P2P.</span>
				</span>
				<div class="cp-segmented cp-segmented-cumulative" role="group" aria-labelledby="cp-network-scope-label">
					<button
						v-for="(level, idx) in SCOPE_LEVELS"
						:key="level.value"
						type="button"
						class="cp-seg-btn"
						:class="{
							active: currentScope === level.value,
							included: idx <= activeScopeIndex,
							'included-start': idx === 0 && activeScopeIndex >= 0,
							'included-end': idx === activeScopeIndex
						}"
						:aria-pressed="currentScope === level.value"
						:disabled="saving"
						@click="requestScopeChange(level.value)"
					>{{ level.label }}</button>
				</div>
			</div>

			<div v-if="pendingScope" class="sec-confirm-wrap">
				<div class="sec-confirm-bar" role="alert">
					<span class="sec-confirm-text">
						<template v-if="pendingScope === 'localhost'">Restricting to <strong>Local</strong> only immediately disconnects any LAN or external HTTP clients. If you lose access, run <code>/enderwire host lan</code> in Minecraft.</template>
						<template v-else-if="pendingScope === 'lan' && currentScope === 'all'">Restricting to <strong>Local + LAN</strong> immediately disconnects any external/port-forwarded HTTP clients while keeping this PC and local Wi-Fi devices allowed.</template>
						<template v-else-if="pendingScope === 'lan'">Expanding to <strong>Local + LAN</strong> allows local network devices in addition to this PC.</template>
						<template v-else>Expanding to <strong>External</strong> permits external IPs (e.g. port-forwarded or reverse-proxied connections) in addition to Local and LAN.</template>
					</span>
					<div class="sec-confirm-actions">
						<button type="button" class="sec-btn sec-btn-sm" :disabled="saving" @click="pendingScope = ''">Cancel</button>
						<button type="button" class="sec-btn sec-btn-sm" :class="isPendingRestrict ? 'sec-btn-danger' : 'sec-btn-primary'" :disabled="saving" @click="confirmScopeChange">{{ saving ? 'Saving...' : 'Confirm' }}</button>
					</div>
				</div>
			</div>

			<label class="cp-setting-row cp-toggle-row" for="cp-sec-p2p-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Remote P2P access</span>
					<span class="cp-setting-desc">Connect over the internet via encrypted WebRTC P2P without port forwarding. Works independently of direct HTTP access.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-sec-p2p-enabled" class="cp-toggle-input" type="checkbox" :checked="settings.p2pEnabled" :disabled="saving" @change="$emit('update-settings', { p2pEnabled: $event.target.checked })">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>

			<div v-if="settings.p2pEnabled" class="sec-link-row">
				<span class="cp-setting-desc">Manage room code, QR code, and trackers on the Remote P2P tab.</span>
				<button type="button" class="sec-btn sec-btn-sm" @click="$emit('open-remote')">
					<span>Open Remote P2P</span>
					<UiIcon name="chevron-right" />
				</button>
			</div>

			<div class="sec-warning-box" role="note">
				<strong>Heads up:</strong> Restricting direct HTTP access or turning off Remote P2P while connected remotely will disconnect your current session. You can always re-enable access from Minecraft chat with <code>/enderwire host lan</code> or <code>/enderwire p2p enable</code>.
			</div>
		</div>
	</div>

	<div id="cp-owner-password" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="lock" class="cp-card-icon" />
				<h2>Owner Password</h2>
			</div>
			<span class="cp-card-meta">4&ndash;128 characters</span>
		</div>
		<div class="cp-card-body">
			<form class="sec-password-form" @submit.prevent="submitPassword">
				<div class="sec-password-row">
					<div class="sec-password-input-wrap">
						<input id="cp-owner-password-input" v-model="passwordDraft" class="sec-password-input" :type="showPassword ? 'text' : 'password'" minlength="4" maxlength="128" placeholder="Enter new owner password" autocomplete="new-password" spellcheck="false" :disabled="savingPassword">
						<button type="button" class="sec-reveal-btn" :aria-label="showPassword ? 'Hide password' : 'Show password'" :title="showPassword ? 'Hide password' : 'Show password'" :aria-pressed="showPassword" @click="showPassword = !showPassword">
							<UiIcon :name="showPassword ? 'eye-off' : 'eye'" />
						</button>
					</div>
					<button type="submit" class="sec-btn sec-btn-primary" :disabled="!passwordValid || savingPassword">
						{{ savingPassword ? 'Saving...' : 'Update password' }}
					</button>
				</div>
				<p v-if="passwordError" class="sec-error" role="alert">{{ passwordError }}</p>
				<span class="cp-setting-desc">Changing the owner password immediately signs out all active owner sessions. You can also set it in Minecraft chat with <code>/enderwire password &lt;new-password&gt;</code>.</span>
			</form>
		</div>
	</div>
</template>

<script setup>
import { computed, ref } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	settings: { type: Object, required: true },
	network: { type: Object, required: true },
	saving: { type: Boolean, default: false },
	savingHost: { type: Boolean, default: false },
	savingPassword: { type: Boolean, default: false }
});

const emit = defineEmits(['update-settings', 'change-host', 'change-password', 'open-remote']);

const pendingScope = ref('');
const passwordDraft = ref('');
const showPassword = ref(false);
const passwordError = ref('');

const SCOPE_LEVELS = [
	{ value: 'localhost', label: 'Local' },
	{ value: 'lan', label: 'LAN' },
	{ value: 'all', label: 'External' }
];

const currentScope = computed(() => {
	const s = props.settings.networkScope;
	if (s === 'localhost' || s === 'lan' || s === 'all') return s;
	return props.network.host === '127.0.0.1' ? 'localhost' : 'all';
});

const activeScopeIndex = computed(() => SCOPE_LEVELS.findIndex((s) => s.value === currentScope.value));

const isPendingRestrict = computed(() => {
	const nextIdx = SCOPE_LEVELS.findIndex((s) => s.value === pendingScope.value);
	return nextIdx >= 0 && nextIdx < activeScopeIndex.value;
});

const accessSummary = computed(() => {
	const label = currentScope.value === 'localhost' ? 'Local' : currentScope.value === 'lan' ? 'Local + LAN' : 'Local + LAN + External';
	return props.settings.p2pEnabled ? `${label} + P2P` : label;
});

const passwordValid = computed(() => {
	const trimmed = passwordDraft.value.trim();
	return trimmed.length >= 4 && trimmed.length <= 128;
});

function requestScopeChange(targetScope) {
	if (targetScope === currentScope.value || props.saving) return;
	pendingScope.value = targetScope;
}

function confirmScopeChange() {
	if (!pendingScope.value || props.saving) return;
	const next = pendingScope.value;
	pendingScope.value = '';
	emit('update-settings', { networkScope: next });
}

function submitPassword() {
	passwordError.value = '';
	const trimmed = passwordDraft.value.trim();
	if (trimmed.length < 4 || trimmed.length > 128) {
		passwordError.value = 'Password must be 4-128 characters.';
		return;
	}
	emit('change-password', trimmed);
	passwordDraft.value = '';
	showPassword.value = false;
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
.cp-setting-row + .cp-setting-row {
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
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
.cp-setting-desc code, .sec-warning-box code, .sec-confirm-text code {
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 10.5px;
	color: var(--accent);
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
.cp-segmented {
	display: inline-flex;
	flex: none;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: #0e0e0e;
	padding: 2px;
	gap: 2px;
}
.cp-segmented-cumulative {
	--seg-bg: color-mix(in srgb, var(--accent) 15%, #1c1c1c);
	--seg-border: color-mix(in srgb, var(--accent) 42%, #1c1c1c);
	gap: 0;
}
.cp-seg-btn {
	min-height: 26px;
	padding: 4px 11px;
	border: 0;
	border-radius: 0;
	background: transparent;
	color: var(--muted);
	font-size: 11.5px;
	cursor: pointer;
	transition: color .12s ease, background .12s ease;
}
.cp-seg-btn:hover:not(:disabled):not(.active) { color: var(--white); }
.cp-seg-btn.included {
	background: var(--seg-bg);
	color: var(--accent);
	box-shadow: inset 0 1px 0 0 var(--seg-border), inset 0 -1px 0 0 var(--seg-border);
}
.cp-seg-btn.included-start {
	border-top-left-radius: 3px;
	border-bottom-left-radius: 3px;
	box-shadow: inset 1px 1px 0 0 var(--seg-border), inset 0 -1px 0 0 var(--seg-border);
}
.cp-seg-btn.included-end {
	border-top-right-radius: 3px;
	border-bottom-right-radius: 3px;
	box-shadow: inset -1px 1px 0 0 var(--seg-border), inset 0 -1px 0 0 var(--seg-border);
}
.cp-seg-btn.included-start.included-end {
	border-radius: 3px;
	box-shadow: inset 0 0 0 1px var(--seg-border);
}
.cp-seg-btn.active { cursor: default; }
.cp-seg-btn:disabled { opacity: .5; cursor: default; }

.sec-confirm-wrap {
	padding: 0 14px 12px;
}
.sec-confirm-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-wrap: wrap;
	padding: 9px 11px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--danger) 12%, #181212);
	border: 1px solid color-mix(in srgb, var(--danger) 38%, transparent);
}
.sec-confirm-text {
	flex: 1;
	min-width: 200px;
	font-size: 11.5px;
	color: var(--error);
	line-height: 1.45;
}
.sec-confirm-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.sec-link-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;
	padding: 9px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
	background: #101010;
}
.sec-warning-box {
	margin: 10px 14px 14px;
	padding: 9px 11px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--accent) 7%, #141414);
	border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
	color: var(--muted);
	font-size: 11.5px;
	line-height: 1.5;
}
.sec-warning-box strong {
	color: var(--accent);
}
.sec-password-form {
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.sec-password-row {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.sec-password-input-wrap {
	position: relative;
	flex: 1;
	min-width: 200px;
	display: flex;
	align-items: center;
}
.sec-password-input {
	width: 100%;
	min-height: 32px;
	padding: 5px 34px 5px 10px;
	border-radius: 4px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	background: #0d0d0d;
	color: var(--white);
	font-size: 12.5px;
}
.sec-reveal-btn {
	position: absolute;
	right: 3px;
	top: 50%;
	transform: translateY(-50%);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	padding: 0;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	cursor: pointer;
}
.sec-reveal-btn :deep(svg) { width: 14px; height: 14px; }
.sec-reveal-btn:hover { color: var(--white); background: #ffffff10; }
.sec-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 32px;
	padding: 4px 11px;
	border-radius: 4px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	background: #222;
	color: var(--text);
	font-size: 12px;
	cursor: pointer;
	white-space: nowrap;
}
.sec-btn :deep(svg) { width: 13px; height: 13px; }
.sec-btn:hover:not(:disabled) { background: #2c2c2c; border-color: #666; color: var(--white); }
.sec-btn:disabled { opacity: .5; cursor: default; }
.sec-btn-sm { min-height: 26px; padding: 3px 9px; font-size: 11.5px; }
.sec-btn-primary {
	background: color-mix(in srgb, var(--accent) 16%, #202016);
	border-color: color-mix(in srgb, var(--accent) 45%, transparent);
	color: var(--accent);
}
.sec-btn-primary:hover:not(:disabled) {
	background: color-mix(in srgb, var(--accent) 24%, #26261a);
	border-color: color-mix(in srgb, var(--accent) 70%, transparent);
	color: var(--accent);
}
.sec-btn-danger {
	background: color-mix(in srgb, var(--danger) 28%, #221414);
	border-color: color-mix(in srgb, var(--danger) 65%, transparent);
	color: var(--error);
}
.sec-btn-danger:hover:not(:disabled) {
	background: color-mix(in srgb, var(--danger) 40%, #2a1515);
	border-color: var(--danger);
	color: #fff;
}
.sec-error {
	margin: 0;
	color: var(--error);
	font-size: 11.5px;
}
</style>
