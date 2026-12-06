<template>
	<div id="cp-guest-access" class="cp-card">
		<div class="cp-card-header">
			<h2>Guest Access</h2>
			<span v-if="!settings.guestEnabled" class="cp-card-meta">Disabled</span>
			<span v-else-if="activeGuests.length" class="guest-live-pill"><span class="guest-live-dot" aria-hidden="true"></span>{{ activeGuests.length }} connected</span>
			<span v-else class="cp-card-meta">Enabled &middot; None connected</span>
		</div>
		<div class="cp-card-body cp-settings-list">
			<label class="cp-setting-row cp-toggle-row" for="cp-guest-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Enable guest access</span>
					<span class="cp-setting-desc">Allow read-only guest logins. Disabling immediately disconnects active guests.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-guest-enabled" class="cp-toggle-input" type="checkbox" :checked="settings.guestEnabled" :disabled="saving" @change="$emit('update', { guestEnabled: $event.target.checked })">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>
			<label class="cp-setting-row cp-toggle-row" for="cp-guest-stream-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Allow guests to watch stream</span>
					<span class="cp-setting-desc">Let guests view the live game preview and picture-in-picture stream.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-guest-stream-enabled" class="cp-toggle-input" type="checkbox" :checked="settings.guestStreamEnabled" :disabled="saving" @change="$emit('update', { guestStreamEnabled: $event.target.checked })">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>
			<form class="guest-password-block" @submit.prevent="savePassword">
				<div class="guest-password-head">
					<label class="cp-setting-title" for="cp-guest-password">Guest password</label>
					<span v-if="passwordDirty" class="guest-dirty-pill">Unsaved</span>
				</div>
				<div class="guest-password-row">
					<div class="guest-password-input-wrap">
						<input id="cp-guest-password" v-model="passwordDraft" class="guest-password-input" :type="showPassword ? 'text' : 'password'" maxlength="200" placeholder="Blank (no password)" autocomplete="new-password" spellcheck="false" :disabled="saving">
						<button type="button" class="guest-reveal-btn" :aria-label="showPassword ? 'Hide guest password' : 'Show guest password'" :title="showPassword ? 'Hide guest password' : 'Show guest password'" :aria-pressed="showPassword" @click="showPassword = !showPassword">
							<UiIcon :name="showPassword ? 'eye-off' : 'eye'" />
						</button>
					</div>
					<button type="submit" class="inv-btn inv-btn-accent" :disabled="!passwordDirty || saving">Save</button>
				</div>
				<span class="cp-setting-desc">Leave blank to allow guests without a password. Saving a new password disconnects active guests.</span>
			</form>
			<div class="guest-active-section">
				<div class="guest-section-head">
					<span class="guest-section-title">Connected guests</span>
					<button v-if="activeGuests.length > 1" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-all-guests')">Disconnect all</button>
				</div>
				<p v-if="!activeGuests.length" class="guest-empty">No guests currently connected.</p>
				<ul v-else class="guest-active-list" aria-label="Connected guests">
					<li v-for="guest in activeGuests" :key="guest.id" class="guest-active-row">
						<div class="guest-active-info">
							<span class="guest-live-dot" aria-hidden="true"></span>
							<strong class="guest-ip">{{ guest.ip }}</strong>
							<span v-if="formatAgent(guest.userAgent)" class="guest-agent">{{ formatAgent(guest.userAgent) }}</span>
							<span v-if="guest.watchingStream" class="guest-stream-badge">Watching stream</span>
							<span class="guest-since">since {{ formatTime(guest.connectedAt) }}</span>
						</div>
						<button type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-guest', guest.sessionId)">Disconnect</button>
					</li>
				</ul>
			</div>
		</div>
	</div>

	<div id="cp-connection-history" class="cp-card">
		<div class="cp-card-header">
			<h2>Connection History</h2>
			<div class="history-header-right">
				<div class="cp-segmented" role="group" aria-label="Filter connection history">
					<button type="button" class="cp-seg-btn" :class="{ active: historyFilter === 'all' }" :aria-pressed="historyFilter === 'all'" @click="historyFilter = 'all'">All</button>
					<button type="button" class="cp-seg-btn" :class="{ active: historyFilter === 'guest' }" :aria-pressed="historyFilter === 'guest'" @click="historyFilter = 'guest'">Guests</button>
					<button type="button" class="cp-seg-btn" :class="{ active: historyFilter === 'failed' }" :aria-pressed="historyFilter === 'failed'" @click="historyFilter = 'failed'">Failed</button>
				</div>
				<span class="cp-card-meta">{{ filteredEntries.length }} events</span>
			</div>
		</div>
		<div class="cp-card-body">
			<div v-if="!filteredEntries.length" class="guest-empty">No connection events recorded yet.</div>
			<div v-else class="history-list" role="log" aria-label="Connection history">
				<div v-for="entry in filteredEntries" :key="entry.id" class="history-row">
					<time class="history-time">{{ formatTime(entry.time) }}</time>
					<span class="history-role" :class="entry.role">{{ entry.role === 'guest' ? 'Guest' : 'Owner' }}</span>
					<span class="history-badge" :class="badgeClass(entry.event)">{{ eventLabel(entry.event) }}</span>
					<span class="history-ip">{{ entry.ip }}</span>
					<span v-if="formatAgent(entry.userAgent)" class="history-agent" :title="entry.userAgent">{{ formatAgent(entry.userAgent) }}</span>
					<span v-if="entry.detail" class="history-detail">{{ entry.detail }}</span>
				</div>
			</div>
			<div v-if="access.hasMore" class="history-footer">
				<button type="button" class="inv-btn inv-btn-sm" :disabled="access.loadingOlder" @click="$emit('load-more')">{{ access.loadingOlder ? 'Loading...' : 'Load older history' }}</button>
			</div>
		</div>
	</div>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	settings: { type: Object, required: true },
	access: { type: Object, required: true },
	saving: Boolean
});
const emit = defineEmits(['update', 'disconnect-guest', 'disconnect-all-guests', 'load-more']);

const passwordDraft = ref(props.settings.guestPassword ?? '');
const showPassword = ref(false);
const historyFilter = ref('all');

watch(() => props.settings.guestPassword, value => {
	passwordDraft.value = value ?? '';
});

const passwordDirty = computed(() => passwordDraft.value !== (props.settings.guestPassword ?? ''));
const activeGuests = computed(() => (props.access.active || []).filter(item => item.role === 'guest'));
const filteredEntries = computed(() => {
	const items = [...(props.access.entries || [])].reverse();
	if (historyFilter.value === 'guest') return items.filter(item => item.role === 'guest');
	if (historyFilter.value === 'failed') return items.filter(item => ['login-failed', 'login-blocked', 'ws-failed', 'revoked'].includes(item.event));
	return items;
});

function savePassword() {
	if (!passwordDirty.value || props.saving) return;
	emit('update', { guestPassword: passwordDraft.value });
}

function eventLabel(event) {
	switch (event) {
		case 'login-ok': return 'Login';
		case 'login-failed': return 'Failed';
		case 'login-blocked': return 'Blocked';
		case 'ws-failed': return 'Rejected';
		case 'connected': return 'Connected';
		case 'disconnected': return 'Disconnected';
		case 'revoked': return 'Revoked';
		default: return event;
	}
}

function badgeClass(event) {
	if (event === 'login-ok' || event === 'connected') return 'is-ok';
	if (event === 'login-failed' || event === 'login-blocked' || event === 'ws-failed') return 'is-error';
	if (event === 'revoked') return 'is-warn';
	return 'is-muted';
}

function formatAgent(ua) {
	if (!ua) return '';
	let browser = '';
	if (/Edg\//i.test(ua)) browser = 'Edge';
	else if (/OPR\//i.test(ua)) browser = 'Opera';
	else if (/Firefox\//i.test(ua)) browser = 'Firefox';
	else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
	else if (/Safari\//i.test(ua)) browser = 'Safari';
	else if (/node|undici/i.test(ua)) browser = 'API';
	let os = '';
	if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
	else if (/Android/i.test(ua)) os = 'Android';
	else if (/Windows/i.test(ua)) os = 'Windows';
	else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
	else if (/Linux/i.test(ua)) os = 'Linux';
	if (browser && os) return `${browser} · ${os}`;
	return browser || os || ua.slice(0, 28);
}

function formatTime(value) {
	if (!value) return '';
	const d = new Date(value);
	const now = new Date();
	const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
	const clock = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	return sameDay ? clock : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${clock}`;
}
</script>
<style scoped>
.cp-card {
	background: #151515;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	overflow: hidden;
}
.cp-card-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-wrap: wrap;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.cp-card-header h2 {
	font-size: 13.5px;
	font-weight: normal;
	color: var(--white);
}
.cp-card-meta { color: var(--muted); font-size: 11px; }
.cp-card-body { padding: 10px 12px; }
.cp-settings-list {
	display: flex;
	flex-direction: column;
	padding: 0;
}
.cp-setting-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 14px;
	padding: 10px 12px;
}
.cp-setting-row + .cp-setting-row {
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.cp-toggle-row { cursor: pointer; }
.cp-toggle-row:hover { background: color-mix(in srgb, var(--market-hover) 70%, transparent); }
.cp-setting-info {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}
.cp-setting-title {
	font-size: 12.5px;
	color: var(--white);
}
.cp-setting-desc {
	font-size: 11px;
	color: var(--muted);
	line-height: 1.35;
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
	border-radius: 999px;
	background: #101010;
	transition: background .15s ease, border-color .15s ease;
}
.cp-switch::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 14px;
	height: 14px;
	border-radius: 50%;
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
.cp-segmented {
	display: inline-flex;
	flex: none;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #101010;
	overflow: hidden;
}
.cp-seg-btn {
	min-height: 24px;
	padding: 2px 9px;
	border: 0;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	white-space: nowrap;
	cursor: pointer;
}
.cp-seg-btn + .cp-seg-btn {
	border-left: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.cp-seg-btn:hover { color: var(--white); background: var(--market-hover); }
.cp-seg-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	color: var(--accent);
}
.inv-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 30px;
	padding: 4px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	font-size: 12px;
	white-space: nowrap;
	cursor: pointer;
}
.inv-btn:hover:not(:disabled) { background: #303030; border-color: var(--muted); color: var(--white); }
.inv-btn:disabled { opacity: .45; cursor: not-allowed; }
.inv-btn-sm { min-height: 24px; padding: 2px 8px; font-size: 11px; }
.inv-btn-accent { background: #2d2b18; border-color: var(--accent-dim); color: var(--accent); }
.inv-btn-accent:hover:not(:disabled) { background: #3d3a1e; border-color: var(--accent); color: var(--white); }
.inv-btn-danger { background: #3a1a1a; border-color: #7c3535; color: #ffc8c8; }
.inv-btn-danger:hover:not(:disabled) { background: #5a2020; border-color: var(--error); color: var(--white); }

.guest-live-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 2px 8px;
	border: 1px solid color-mix(in srgb, var(--online) 45%, var(--line));
	border-radius: 999px;
	background: color-mix(in srgb, var(--online) 12%, #141414);
	color: var(--online);
	font-size: 11px;
}
.guest-live-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--online);
	flex: none;
}
.guest-password-block {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.guest-password-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.guest-dirty-pill {
	padding: 1px 6px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 60%, transparent);
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 12%, #181812);
	color: var(--accent);
	font-size: 10px;
}
.guest-password-row {
	display: flex;
	align-items: center;
	gap: 8px;
}
.guest-password-input-wrap {
	position: relative;
	flex: 1;
	min-width: 0;
	display: flex;
	align-items: center;
}
.guest-password-input {
	width: 100%;
	min-width: 0;
	min-height: 30px;
	padding: 4px 30px 4px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #101010;
	color: var(--text);
	font-size: 12px;
}
.guest-password-input:focus {
	outline: none;
	border-color: var(--accent-dim);
}
.guest-reveal-btn {
	position: absolute;
	right: 3px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	min-height: 24px;
	padding: 0;
	border: 0;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	cursor: pointer;
}
.guest-reveal-btn :deep(svg) { width: 14px; height: 14px; }
.guest-reveal-btn:hover { color: var(--white); background: var(--market-hover); }

.guest-active-section {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.guest-section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.guest-section-title {
	font-size: 11px;
	text-transform: uppercase;
	letter-spacing: .05em;
	color: var(--muted);
}
.guest-empty {
	margin: 0;
	font-size: 12px;
	color: var(--muted);
}
.guest-active-list {
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.guest-active-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-wrap: wrap;
	padding: 7px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #111111;
}
.guest-active-info {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px 8px;
	min-width: 0;
	font-size: 12px;
}
.guest-ip {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 11.5px;
	color: var(--white);
}
.guest-agent,
.guest-since {
	font-size: 11px;
	color: var(--muted);
}
.guest-stream-badge {
	padding: 1px 6px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 60%, transparent);
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 12%, #181812);
	color: var(--accent);
	font-size: 10px;
}

.history-header-right {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.history-list {
	max-height: 280px;
	overflow-y: auto;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 3px;
	background: #101010;
	scrollbar-width: thin;
	scrollbar-color: #3a3a3a transparent;
}
.history-row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 5px 8px;
	padding: 6px 9px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 45%, transparent);
	font-size: 11.5px;
	line-height: 1.35;
}
.history-row:last-child { border-bottom: 0; }
.history-time {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 10.5px;
	color: var(--muted);
	white-space: nowrap;
}
.history-role {
	padding: 0 5px;
	border-radius: 2px;
	font-size: 10px;
	text-transform: uppercase;
	letter-spacing: .04em;
	background: #222222;
	color: var(--text);
}
.history-role.guest {
	background: color-mix(in srgb, var(--accent) 14%, #1d1d14);
	color: var(--accent);
}
.history-badge {
	padding: 0 6px;
	border-radius: 999px;
	font-size: 10px;
	border: 1px solid transparent;
}
.history-badge.is-ok {
	color: var(--online);
	background: color-mix(in srgb, var(--online) 12%, #141414);
	border-color: color-mix(in srgb, var(--online) 35%, transparent);
}
.history-badge.is-error {
	color: var(--error);
	background: color-mix(in srgb, var(--error) 12%, #181010);
	border-color: color-mix(in srgb, var(--error) 40%, transparent);
}
.history-badge.is-warn {
	color: var(--accent);
	background: color-mix(in srgb, var(--accent) 12%, #181812);
	border-color: color-mix(in srgb, var(--accent-dim) 45%, transparent);
}
.history-badge.is-muted {
	color: var(--muted);
	background: #1a1a1a;
	border-color: color-mix(in srgb, var(--line) 75%, transparent);
}
.history-ip {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 11px;
	color: var(--white);
}
.history-agent {
	font-size: 11px;
	color: var(--muted);
}
.history-detail {
	font-size: 11px;
	color: var(--text);
}
.history-footer {
	display: flex;
	justify-content: center;
	margin-top: 8px;
}
</style>
