<template>
	<div v-if="section === 'all' || section === 'guests'" id="cp-guest-access" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="users" class="cp-card-icon" />
				<h2>Guest Access</h2>
			</div>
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
					<span class="guest-section-title">{{ activeFilter === 'guests' ? 'Connected guests' : 'Active connections' }}</span>
					<div class="active-head-controls">
						<div class="cp-segmented" role="group" aria-label="Filter active connections">
							<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'all' }" :aria-pressed="activeFilter === 'all'" @click="activeFilter = 'all'">All ({{ activeAll.length }})</button>
							<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'guests' }" :aria-pressed="activeFilter === 'guests'" @click="activeFilter = 'guests'">Guests ({{ activeGuests.length }})</button>
						</div>
						<button v-if="activeGuests.length > 1" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-all-guests')">Disconnect all guests</button>
					</div>
				</div>
				<p v-if="!filteredActive.length" class="guest-empty">{{ activeFilter === 'guests' ? 'No guests currently connected.' : 'No active connections.' }}</p>
				<ul v-else class="guest-active-list" :aria-label="activeFilter === 'guests' ? 'Connected guests' : 'Active connections'">
					<li v-for="conn in filteredActive" :key="conn.id" class="guest-active-row">
						<div class="guest-active-info">
							<span class="guest-live-dot" aria-hidden="true"></span>
							<span class="history-role" :class="conn.role">{{ conn.role === 'guest' ? 'Guest' : 'Owner' }}</span>
							<strong class="guest-ip">{{ conn.ip }}</strong>
							<span v-if="formatAgent(conn.userAgent)" class="guest-agent">{{ formatAgent(conn.userAgent) }}</span>
							<span v-if="conn.watchingStream" class="guest-stream-badge">Watching stream</span>
							<span class="guest-since">since {{ formatTime(conn.connectedAt) }}</span>
						</div>
						<div class="guest-row-actions">
							<span v-if="yourConnId && conn.id === yourConnId" class="history-self-tag">You</span>
							<button v-if="canBlockIp(conn.ip) && !isBlocked(conn.ip)" type="button" class="inv-btn inv-btn-sm" :aria-label="'Block IP ' + conn.ip" @click="$emit('block-ip', conn.ip, { reason: 'Blocked from active connections' })">Block IP</button>
							<button v-if="conn.role === 'guest'" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-guest', conn.sessionId)">Disconnect</button>
						</div>
					</li>
				</ul>
			</div>
		</div>
	</div>

	<div v-if="section === 'security'" id="cp-active-connections" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="users" class="cp-card-icon" />
				<h2>Active Connections</h2>
			</div>
			<div class="history-header-right">
				<div class="cp-segmented" role="group" aria-label="Filter active connections">
					<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'all' }" :aria-pressed="activeFilter === 'all'" @click="activeFilter = 'all'">All ({{ activeAll.length }})</button>
					<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'guests' }" :aria-pressed="activeFilter === 'guests'" @click="activeFilter = 'guests'">Guests ({{ activeGuests.length }})</button>
				</div>
				<button v-if="activeGuests.length > 1" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-all-guests')">Disconnect all guests</button>
			</div>
		</div>
		<div class="cp-card-body">
			<p v-if="!filteredActive.length" class="guest-empty">{{ activeFilter === 'guests' ? 'No guests currently connected.' : 'No active connections.' }}</p>
			<ul v-else class="guest-active-list" :aria-label="activeFilter === 'guests' ? 'Connected guests' : 'Active connections'">
				<li v-for="conn in filteredActive" :key="conn.id" class="guest-active-row">
					<div class="guest-active-info">
						<span class="guest-live-dot" aria-hidden="true"></span>
						<span class="history-role" :class="conn.role">{{ conn.role === 'guest' ? 'Guest' : 'Owner' }}</span>
						<strong class="guest-ip">{{ conn.ip }}</strong>
						<span v-if="formatAgent(conn.userAgent)" class="guest-agent">{{ formatAgent(conn.userAgent) }}</span>
						<span v-if="conn.watchingStream" class="guest-stream-badge">Watching stream</span>
						<span class="guest-since">since {{ formatTime(conn.connectedAt) }}</span>
					</div>
					<div class="guest-row-actions">
						<span v-if="yourConnId && conn.id === yourConnId" class="history-self-tag">You</span>
						<button v-if="canBlockIp(conn.ip) && !isBlocked(conn.ip)" type="button" class="inv-btn inv-btn-sm" :aria-label="'Block IP ' + conn.ip" @click="$emit('block-ip', conn.ip, { reason: 'Blocked from active connections' })">Block IP</button>
						<button v-if="conn.role === 'guest'" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-guest', conn.sessionId)">Disconnect</button>
					</div>
				</li>
			</ul>
		</div>
	</div>

	<div v-if="section === 'all' || section === 'security'" id="cp-connection-history" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="history" class="cp-card-icon" />
				<h2>Connection History</h2>
			</div>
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
					<span v-if="yourIp && entry.ip === yourIp" class="history-self-tag">You</span>
					<button v-else-if="canBlockIp(entry.ip) && isBlocked(entry.ip)" type="button" class="history-action-btn is-unblock" :aria-label="'Unblock IP ' + entry.ip" @click="$emit('unblock-ip', entry.ip)">Unblock</button>
					<button v-else-if="canBlockIp(entry.ip)" type="button" class="history-action-btn is-block" :aria-label="'Block IP ' + entry.ip" @click="$emit('block-ip', entry.ip, { reason: 'Blocked from connection history' })">Block</button>
				</div>
			</div>
			<div v-if="access.hasMore" class="history-footer">
				<button type="button" class="inv-btn inv-btn-sm" :disabled="access.loadingOlder" @click="$emit('load-more')">{{ access.loadingOlder ? 'Loading...' : 'Load older history' }}</button>
			</div>
		</div>
	</div>

	<div v-if="section === 'all' || section === 'security'" id="cp-ip-protection" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="lock" class="cp-card-icon" />
				<h2>IP Protection</h2>
			</div>
			<span v-if="blockedIps.length" class="ip-blocked-pill">{{ blockedIps.length }} blocked</span>
			<span v-else-if="ipPolicy.cooldownEnabled || ipPolicy.autoBlockEnabled" class="cp-card-meta">Active</span>
			<span v-else class="cp-card-meta">Disabled</span>
		</div>
		<div class="cp-card-body cp-settings-list">
			<label class="cp-setting-row cp-toggle-row" for="cp-ip-cooldown-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Enable login cooldown</span>
					<span class="cp-setting-desc">Temporarily throttle an IP after repeated failed login attempts.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-ip-cooldown-enabled" class="cp-toggle-input" type="checkbox" :checked="ipPolicy.cooldownEnabled" :disabled="saving" @change="toggleIpSetting('cooldownEnabled', $event.target.checked)">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>
			<div v-if="ipPolicy.cooldownEnabled" class="ip-config-grid">
				<label class="ip-field">
					<span>Max failed attempts</span>
					<input v-model.number="ipDraft.cooldownMaxAttempts" type="number" min="1" max="100" step="1" class="ip-number-input" :disabled="saving">
				</label>
				<label class="ip-field">
					<span>Cooldown (seconds)</span>
					<input v-model.number="ipDraft.cooldownSeconds" type="number" min="5" max="86400" step="1" class="ip-number-input" :disabled="saving">
				</label>
			</div>
			<label class="cp-setting-row cp-toggle-row" for="cp-ip-autoblock-enabled">
				<span class="cp-setting-info">
					<span class="cp-setting-title">Auto-block IPs on repeated failures</span>
					<span class="cp-setting-desc">Automatically block an IP after too many failed login attempts.</span>
				</span>
				<span class="cp-switch-wrap">
					<input id="cp-ip-autoblock-enabled" class="cp-toggle-input" type="checkbox" :checked="ipPolicy.autoBlockEnabled" :disabled="saving" @change="toggleIpSetting('autoBlockEnabled', $event.target.checked)">
					<span class="cp-switch" aria-hidden="true"></span>
				</span>
			</label>
			<div v-if="ipPolicy.autoBlockEnabled" class="ip-config-grid">
				<label class="ip-field">
					<span>Block after attempts</span>
					<input v-model.number="ipDraft.autoBlockAttempts" type="number" min="2" max="500" step="1" class="ip-number-input" :disabled="saving">
				</label>
				<label class="ip-field">
					<span>Duration (min, 0 = permanent)</span>
					<input v-model.number="ipDraft.autoBlockMinutes" type="number" min="0" max="43200" step="1" class="ip-number-input" :disabled="saving">
				</label>
			</div>
			<div v-if="ipDraftDirty" class="ip-save-bar">
				<span v-if="!ipDraftValid" class="ip-validation-error" role="alert">Enter valid numbers within allowed limits.</span>
				<div class="ip-save-actions">
					<button type="button" class="inv-btn inv-btn-sm" :disabled="saving" @click="resetIpDraft">Cancel</button>
					<button type="button" class="inv-btn inv-btn-sm inv-btn-accent" :disabled="!ipDraftValid || saving" @click="saveIpPolicy">Save protection</button>
				</div>
			</div>
			<div v-if="activeCooldowns.length" class="guest-active-section">
				<div class="guest-section-head">
					<span class="guest-section-title">Active cooldowns</span>
				</div>
				<ul class="guest-active-list" aria-label="Active cooldowns">
					<li v-for="item in activeCooldowns" :key="item.ip" class="guest-active-row">
						<div class="guest-active-info">
							<strong class="guest-ip">{{ item.ip }}</strong>
							<span class="history-badge is-warn">{{ item.failures }} failed</span>
							<span class="guest-since">until {{ formatTime(item.cooldownUntil) }}</span>
						</div>
						<div class="guest-row-actions">
							<button v-if="canBlockIp(item.ip)" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('block-ip', item.ip, { reason: 'Blocked during cooldown' })">Block IP</button>
							<button type="button" class="inv-btn inv-btn-sm" @click="$emit('unblock-ip', item.ip)">Clear</button>
						</div>
					</li>
				</ul>
			</div>
			<div class="guest-active-section">
				<div class="guest-section-head">
					<span class="guest-section-title">Blocked IPs</span>
					<span v-if="yourIp" class="cp-card-meta">Your IP: {{ yourIp }}</span>
				</div>
				<form class="ip-manual-form" @submit.prevent="submitManualBlock">
					<input v-model="manualIp" type="text" class="guest-password-input ip-manual-input" placeholder="IP address (e.g. 203.0.113.42)" aria-label="IP address to block" autocomplete="off" spellcheck="false">
					<input v-model="manualReason" type="text" class="guest-password-input ip-reason-input" placeholder="Reason (optional)" aria-label="Block reason" maxlength="200" autocomplete="off">
					<button type="submit" class="inv-btn inv-btn-danger" :disabled="!manualIp.trim()">Block IP</button>
				</form>
				<p v-if="!blockedIps.length" class="guest-empty">No IP addresses are currently blocked.</p>
				<ul v-else class="guest-active-list" aria-label="Blocked IPs">
					<li v-for="item in blockedIps" :key="item.ip" class="guest-active-row">
						<div class="guest-active-info">
							<strong class="guest-ip">{{ item.ip }}</strong>
							<span class="history-badge" :class="item.source === 'auto' ? 'is-warn' : 'is-error'">{{ item.source === 'auto' ? 'Auto' : 'Manual' }}</span>
							<span v-if="item.reason" class="guest-agent">{{ item.reason }}</span>
							<span class="guest-since">{{ item.expiresAt ? 'until ' + formatTime(item.expiresAt) : 'Permanent' }}</span>
						</div>
						<button type="button" class="inv-btn inv-btn-sm" :aria-label="'Unblock IP ' + item.ip" @click="$emit('unblock-ip', item.ip)">Remove</button>
					</li>
				</ul>
			</div>
		</div>
	</div>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	section: { type: String, default: 'all' },
	settings: { type: Object, required: true },
	access: { type: Object, required: true },
	ipGuard: { type: Object, default: () => ({ blocked: [], cooldowns: [] }) },
	yourIp: { type: String, default: '' },
	yourConnId: { type: String, default: '' },
	saving: Boolean
});
const emit = defineEmits(['update', 'disconnect-guest', 'disconnect-all-guests', 'block-ip', 'unblock-ip', 'load-more']);

const passwordDraft = ref(props.settings.guestPassword ?? '');
const showPassword = ref(false);
const activeFilter = ref(props.section === 'guests' ? 'guests' : 'all');
const historyFilter = ref('all');
const manualIp = ref('');
const manualReason = ref('');

watch(() => props.section, value => {
	activeFilter.value = value === 'guests' ? 'guests' : 'all';
});

const defaultIpPolicy = { cooldownEnabled: true, cooldownMaxAttempts: 3, cooldownSeconds: 60, autoBlockEnabled: true, autoBlockAttempts: 5, autoBlockMinutes: 60 };
const ipPolicy = computed(() => ({ ...defaultIpPolicy, ...(props.settings.ipProtection || {}) }));
const ipDraft = reactive({
	cooldownMaxAttempts: ipPolicy.value.cooldownMaxAttempts,
	cooldownSeconds: ipPolicy.value.cooldownSeconds,
	autoBlockAttempts: ipPolicy.value.autoBlockAttempts,
	autoBlockMinutes: ipPolicy.value.autoBlockMinutes
});

watch(() => props.settings.guestPassword, value => {
	passwordDraft.value = value ?? '';
});
watch(ipPolicy, value => {
	ipDraft.cooldownMaxAttempts = value.cooldownMaxAttempts;
	ipDraft.cooldownSeconds = value.cooldownSeconds;
	ipDraft.autoBlockAttempts = value.autoBlockAttempts;
	ipDraft.autoBlockMinutes = value.autoBlockMinutes;
}, { deep: true });

const passwordDirty = computed(() => passwordDraft.value !== (props.settings.guestPassword ?? ''));
const ipDraftDirty = computed(() =>
	ipDraft.cooldownMaxAttempts !== ipPolicy.value.cooldownMaxAttempts
	|| ipDraft.cooldownSeconds !== ipPolicy.value.cooldownSeconds
	|| ipDraft.autoBlockAttempts !== ipPolicy.value.autoBlockAttempts
	|| ipDraft.autoBlockMinutes !== ipPolicy.value.autoBlockMinutes
);
const ipDraftValid = computed(() =>
	Number.isInteger(ipDraft.cooldownMaxAttempts) && ipDraft.cooldownMaxAttempts >= 1 && ipDraft.cooldownMaxAttempts <= 100
	&& Number.isInteger(ipDraft.cooldownSeconds) && ipDraft.cooldownSeconds >= 5 && ipDraft.cooldownSeconds <= 86400
	&& Number.isInteger(ipDraft.autoBlockAttempts) && ipDraft.autoBlockAttempts >= 2 && ipDraft.autoBlockAttempts <= 500
	&& Number.isInteger(ipDraft.autoBlockMinutes) && ipDraft.autoBlockMinutes >= 0 && ipDraft.autoBlockMinutes <= 43200
);

const blockedIps = computed(() => props.ipGuard?.blocked || []);
const activeCooldowns = computed(() => props.ipGuard?.cooldowns || []);
const blockedSet = computed(() => new Set(blockedIps.value.map(item => item.ip)));
const activeAll = computed(() => props.access.active || []);
const activeGuests = computed(() => activeAll.value.filter(item => item.role === 'guest'));
const filteredActive = computed(() => activeFilter.value === 'guests' ? activeGuests.value : activeAll.value);
const filteredEntries = computed(() => {
	const items = [...(props.access.entries || [])].reverse();
	if (historyFilter.value === 'guest') return items.filter(item => item.role === 'guest');
	if (historyFilter.value === 'failed') return items.filter(item => ['login-failed', 'login-blocked', 'ws-failed', 'revoked', 'ip-blocked'].includes(item.event));
	return items;
});

function isBlocked(ip) {
	return Boolean(ip && blockedSet.value.has(ip));
}
function canBlockIp(ip) {
	return Boolean(ip && ip !== 'unknown' && ip !== props.yourIp);
}

function savePassword() {
	if (!passwordDirty.value || props.saving) return;
	emit('update', { guestPassword: passwordDraft.value });
}

function toggleIpSetting(key, value) {
	emit('update', { ipProtection: { [key]: Boolean(value) } });
}
function resetIpDraft() {
	ipDraft.cooldownMaxAttempts = ipPolicy.value.cooldownMaxAttempts;
	ipDraft.cooldownSeconds = ipPolicy.value.cooldownSeconds;
	ipDraft.autoBlockAttempts = ipPolicy.value.autoBlockAttempts;
	ipDraft.autoBlockMinutes = ipPolicy.value.autoBlockMinutes;
}
function saveIpPolicy() {
	if (!ipDraftValid.value || !ipDraftDirty.value || props.saving) return;
	emit('update', {
		ipProtection: {
			cooldownMaxAttempts: ipDraft.cooldownMaxAttempts,
			cooldownSeconds: ipDraft.cooldownSeconds,
			autoBlockAttempts: ipDraft.autoBlockAttempts,
			autoBlockMinutes: ipDraft.autoBlockMinutes
		}
	});
}
function submitManualBlock() {
	const ip = manualIp.value.trim();
	if (!ip) return;
	emit('block-ip', ip, { reason: manualReason.value.trim() || 'Blocked manually' });
	manualIp.value = '';
	manualReason.value = '';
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
		case 'ip-blocked': return 'IP Blocked';
		case 'ip-unblocked': return 'Unblocked';
		default: return event;
	}
}

function badgeClass(event) {
	if (event === 'login-ok' || event === 'connected') return 'is-ok';
	if (event === 'login-failed' || event === 'login-blocked' || event === 'ws-failed' || event === 'ip-blocked') return 'is-error';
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
	line-height: 1.4;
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
	gap: 7px;
	padding: 12px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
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
	min-height: 32px;
	padding: 5px 30px 5px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
	transition: border-color .12s ease, box-shadow .12s ease;
}
.guest-password-input:focus {
	outline: none;
	border-color: var(--accent-dim);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent);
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
	padding: 12px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
}
.guest-section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
}
.active-head-controls {
	display: inline-flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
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
	padding: 8px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	border-radius: 4px;
	background: #101010;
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
	max-height: 300px;
	overflow-y: auto;
	border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	border-radius: 4px;
	background: #0e0e0e;
	scrollbar-width: thin;
	scrollbar-color: #3a3a3a transparent;
}
.history-row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 5px 8px;
	padding: 7px 10px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 38%, transparent);
	font-size: 11.5px;
	line-height: 1.35;
}
.history-row:hover { background: rgb(255 255 255 / 2.2%); }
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
.guest-row-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.ip-blocked-pill {
	display: inline-flex;
	align-items: center;
	padding: 2px 8px;
	border: 1px solid color-mix(in srgb, var(--error) 45%, var(--line));
	border-radius: 999px;
	background: color-mix(in srgb, var(--error) 12%, #181010);
	color: var(--error);
	font-size: 11px;
}
.ip-config-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
	gap: 8px 12px;
	padding: 0 14px 12px;
}
.ip-field {
	display: flex;
	flex-direction: column;
	gap: 4px;
	font-size: 11px;
	color: var(--muted);
}
.ip-number-input {
	width: 100%;
	min-height: 30px;
	padding: 4px 9px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
	transition: border-color .12s ease, box-shadow .12s ease;
}
.ip-number-input:focus {
	outline: none;
	border-color: var(--accent-dim);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent);
}
.ip-save-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-wrap: wrap;
	padding: 9px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 48%, transparent);
	background: #101010;
}
.ip-validation-error {
	font-size: 11px;
	color: var(--error);
}
.ip-save-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	margin-left: auto;
}
.ip-manual-form {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
}
.ip-manual-input {
	flex: 1.2 1 160px;
	padding-right: 9px;
}
.ip-reason-input {
	flex: 1 1 140px;
	padding-right: 9px;
}
.history-self-tag {
	margin-left: auto;
	padding: 0 6px;
	border-radius: 999px;
	font-size: 10px;
	color: var(--muted);
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.history-action-btn {
	margin-left: auto;
	min-height: 20px;
	padding: 1px 7px;
	border-radius: 3px;
	font-size: 10.5px;
	cursor: pointer;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	background: #1d1d1d;
	color: var(--muted);
}
.history-action-btn.is-block:hover {
	background: #3a1a1a;
	border-color: #7c3535;
	color: #ffc8c8;
}
.history-action-btn.is-unblock {
	background: #222222;
	color: var(--text);
}
.history-action-btn.is-unblock:hover {
	border-color: var(--accent-dim);
	color: var(--accent);
}
</style>
