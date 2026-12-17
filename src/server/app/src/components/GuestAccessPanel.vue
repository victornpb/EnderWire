<template>
	<div v-if="section === 'all' || section === 'guests' || section === 'security'" id="cp-guest-access" class="cp-card">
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
			<div class="guest-connections-link-row">
				<span class="cp-setting-desc">
					<template v-if="activeGuests.length">{{ activeGuests.length }} {{ activeGuests.length === 1 ? 'guest' : 'guests' }} currently connected.</template>
					<template v-else>No guests currently connected.</template>
				</span>
				<button type="button" class="inv-btn inv-btn-sm" @click="$emit('open-connections')">View in Connections &rarr;</button>
			</div>
		</div>
	</div>

	<div v-if="section === 'connections'" id="cp-active-connections" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="users" class="cp-card-icon" />
				<h2>Active Connections</h2>
			</div>
			<div class="history-header-right">
				<div class="cp-segmented" role="group" aria-label="Filter active connections">
					<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'all' }" :aria-pressed="activeFilter === 'all'" @click="activeFilter = 'all'">All ({{ activeAll.length }})</button>
					<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'guests' }" :aria-pressed="activeFilter === 'guests'" @click="activeFilter = 'guests'">Guests ({{ activeGuests.length }})</button>
					<button type="button" class="cp-seg-btn" :class="{ active: activeFilter === 'p2p' }" :aria-pressed="activeFilter === 'p2p'" @click="activeFilter = 'p2p'">P2P ({{ activeP2p.length }})</button>
				</div>
				<button v-if="activeGuests.length > 1" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-all-guests')">Disconnect all guests</button>
			</div>
		</div>
		<div class="cp-card-body">
			<p v-if="!filteredActive.length" class="guest-empty">{{ activeFilter === 'guests' ? 'No guests currently connected.' : activeFilter === 'p2p' ? 'No P2P peers currently connected.' : 'No active connections.' }}</p>
			<ul v-else class="guest-active-list" :aria-label="activeFilter === 'guests' ? 'Connected guests' : activeFilter === 'p2p' ? 'Active P2P connections' : 'Active connections'">
				<li v-for="conn in filteredActive" :key="conn.id" class="guest-active-row">
					<div class="guest-active-top">
						<div class="guest-active-primary">
							<span class="guest-live-dot" aria-hidden="true"></span>
							<button v-if="isInspectableIp(conn.ip)" type="button" class="history-ip-btn" :class="{ active: ipPopover.open && ipPopover.ip === conn.ip }" :title="'Inspect ' + conn.ip" @click.stop="openIpPopover($event, conn.ip)">{{ conn.ip }}</button>
							<span v-else class="history-ip-static">{{ formatDisplayIp(conn.ip) }}</span>
							<span v-if="conn.isP2p" class="conn-p2p-pill">P2P</span>
							<span v-if="isKnownIp(conn.ip)" class="ip-known-pill">Known</span>
						</div>
						<div class="guest-row-actions">
							<span v-if="yourConnId && conn.id === yourConnId" class="history-self-tag">You</span>
							<button v-if="(!yourConnId || conn.id !== yourConnId) && canBlockIp(conn.ip) && !isBlocked(conn.ip)" type="button" class="inv-btn inv-btn-sm" :aria-label="'Block IP ' + conn.ip" @click="$emit('block-ip', conn.ip, { reason: 'Blocked from active connections' })">Block IP</button>
							<button v-if="conn.role === 'guest'" type="button" class="inv-btn inv-btn-sm inv-btn-danger" @click="$emit('disconnect-guest', conn.sessionId)">Disconnect</button>
						</div>
					</div>
					<div class="guest-active-meta">
						<span class="history-role-text" :class="conn.role">{{ conn.role === 'guest' ? 'Guest' : 'Owner' }}</span>
						<span v-if="formatAgent(conn.userAgent)" class="guest-agent">{{ formatAgent(conn.userAgent) }}</span>
						<span class="guest-since">since {{ formatTime(conn.connectedAt) }}</span>
						<span v-if="conn.watchingStream" class="guest-stream-badge">Watching stream</span>
					</div>
				</li>
			</ul>
		</div>
	</div>

	<div v-if="section === 'all' || section === 'connections'" id="cp-connection-history" class="cp-card">
		<div class="cp-card-header">
			<div class="cp-card-title">
				<UiIcon name="history" class="cp-card-icon" />
				<h2>Connection History</h2>
			</div>
			<div class="history-header-right">
				<span class="cp-card-meta">{{ filteredEntries.length }} events</span>
			</div>
		</div>
		<div class="cp-card-body">
			<div class="history-toolbar">
				<div class="history-search-wrap">
					<UiIcon name="search" class="history-search-icon" />
					<input v-model="historySearch" class="history-search-input" type="search" aria-label="Search connection history" placeholder="Search IP, P2P, device, event..." autocomplete="off" spellcheck="false">
					<button v-if="historySearch" type="button" class="history-search-clear" aria-label="Clear search" title="Clear search" @click="historySearch = ''"><UiIcon name="close" /></button>
				</div>
				<button type="button" class="history-filter-trigger" :class="{ active: activeFilterToggleCount > 0 }" popovertarget="history-filter-menu" aria-label="Filter connection history" title="Filter connection history">
					<UiIcon name="filter" />
					<span>Filter</span>
					<span v-if="activeFilterToggleCount > 0" class="history-filter-count">{{ activeFilterToggleCount }}</span>
				</button>
				<div id="history-filter-menu" class="history-filter-menu" popover role="group" aria-label="Connection history filters" data-local-keys>
					<div class="history-filter-section">
						<div class="history-filter-heading">Role</div>
						<label class="history-filter-row" for="hf-role-owner">
							<span>Owner</span>
							<span class="cp-switch-wrap">
								<input id="hf-role-owner" v-model="historyFilters.owner" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
						<label class="history-filter-row" for="hf-role-guest">
							<span>Guest</span>
							<span class="cp-switch-wrap">
								<input id="hf-role-guest" v-model="historyFilters.guest" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
					</div>
					<div class="history-filter-section">
						<div class="history-filter-heading">Events</div>
						<label class="history-filter-row" for="hf-ev-success">
							<span>Logins &amp; connections</span>
							<span class="cp-switch-wrap">
								<input id="hf-ev-success" v-model="historyFilters.success" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
						<label class="history-filter-row" for="hf-ev-failed">
							<span>Failed &amp; blocked</span>
							<span class="cp-switch-wrap">
								<input id="hf-ev-failed" v-model="historyFilters.failed" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
					</div>
					<div class="history-filter-section">
						<div class="history-filter-heading">Connection</div>
						<label class="history-filter-row" for="hf-conn-direct">
							<span>Direct HTTP</span>
							<span class="cp-switch-wrap">
								<input id="hf-conn-direct" v-model="historyFilters.direct" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
						<label class="history-filter-row" for="hf-conn-p2p">
							<span>P2P</span>
							<span class="cp-switch-wrap">
								<input id="hf-conn-p2p" v-model="historyFilters.p2p" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
					</div>
					<div class="history-filter-section">
						<div class="history-filter-heading">Network</div>
						<label class="history-filter-row" for="hf-net-localhost">
							<span>Localhost</span>
							<span class="cp-switch-wrap">
								<input id="hf-net-localhost" v-model="historyFilters.localhost" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
						<label class="history-filter-row" for="hf-net-lan">
							<span>LAN</span>
							<span class="cp-switch-wrap">
								<input id="hf-net-lan" v-model="historyFilters.lan" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
						<label class="history-filter-row" for="hf-net-external">
							<span>External</span>
							<span class="cp-switch-wrap">
								<input id="hf-net-external" v-model="historyFilters.external" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
					</div>
					<div class="history-filter-section">
						<div class="history-filter-heading">Trust</div>
						<label class="history-filter-row" for="hf-hide-known">
							<span>Hide known IPs</span>
							<span class="cp-switch-wrap">
								<input id="hf-hide-known" v-model="historyFilters.hideKnown" class="cp-toggle-input" type="checkbox">
								<span class="cp-switch" aria-hidden="true"></span>
							</span>
						</label>
					</div>
					<div v-if="activeFilterToggleCount > 0" class="history-filter-footer">
						<button type="button" class="history-reset-link" @click="resetHistoryToggles">Reset all toggles</button>
					</div>
				</div>
			</div>
			<div v-if="historyFilters.event" class="history-active-chips">
				<button type="button" class="history-filter-chip" :aria-label="'Clear event filter ' + eventLabel(historyFilters.event)" @click="historyFilters.event = ''">
					<span>Event: <strong class="history-chip-val" :class="badgeClass(historyFilters.event)">{{ eventLabel(historyFilters.event) }}</strong></span>
					<UiIcon name="close" />
				</button>
			</div>
			<div v-if="!filteredEntries.length" class="guest-empty">
				<template v-if="hasHistoryFilters">
					No matching connection events.
					<button type="button" class="history-reset-link" @click="resetHistoryFilters">Clear filters</button>
				</template>
				<template v-else>No connection events recorded yet.</template>
			</div>
			<div v-else class="history-list" role="log" aria-label="Connection history">
				<div v-for="entry in filteredEntries" :key="entry.id" class="history-row">
					<div class="history-row-head">
						<div class="history-row-left">
							<time class="history-time">{{ formatTime(entry.time) }}</time>
							<button v-if="isInspectableIp(entry.ip)" type="button" class="history-ip-btn" :class="{ active: (ipPopover.open && ipPopover.ip === entry.ip) || isFilteringIp(entry.ip) }" :title="'Inspect ' + entry.ip" @click.stop="openIpPopover($event, entry.ip)">{{ entry.ip }}</button>
							<span v-else class="history-ip-static">{{ formatDisplayIp(entry.ip) }}</span>
							<span v-if="entry.isP2p" class="conn-p2p-pill">P2P</span>
							<span v-if="isKnownIp(entry.ip)" class="ip-known-pill">Known</span>
						</div>
						<div class="history-row-right">
							<span v-if="isInspectableIp(entry.ip) && yourIp && entry.ip === yourIp" class="history-self-tag">You</span>
							<button v-else-if="canBlockIp(entry.ip) && isBlocked(entry.ip)" type="button" class="history-action-btn is-unblock" :aria-label="'Unblock IP ' + entry.ip" @click="$emit('unblock-ip', entry.ip)">Unblock</button>
							<button v-else-if="canBlockIp(entry.ip)" type="button" class="history-action-btn is-block" :aria-label="'Block IP ' + entry.ip" @click="$emit('block-ip', entry.ip, { reason: 'Blocked from connection history' })">Block</button>
						</div>
					</div>
					<div class="history-row-body">
						<button type="button" class="history-event" :class="[badgeClass(entry.event), { active: historyFilters.event === entry.event }]" :aria-pressed="historyFilters.event === entry.event" :title="historyFilters.event === entry.event ? 'Clear event filter' : 'Filter by ' + eventLabel(entry.event)" @click="toggleHistoryEventFilter(entry.event)">{{ eventLabel(entry.event) }}</button>
						<span class="history-role-text" :class="entry.role">{{ entry.role === 'guest' ? 'Guest' : 'Owner' }}</span>
						<span v-if="formatAgent(entry.userAgent)" class="history-agent" :title="entry.userAgent">{{ formatAgent(entry.userAgent) }}</span>
						<span v-if="entry.detail && typeof entry.attempt === 'string'" class="history-attempt-wrap" tabindex="0">
							<span class="history-detail history-detail-attempt">{{ entry.detail }}</span>
							<span class="history-attempt-tip" role="tooltip">Attempted: <code>{{ entry.attempt || '(blank)' }}</code></span>
						</span>
						<span v-else-if="entry.detail" class="history-detail">{{ entry.detail }}</span>
					</div>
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

	<div v-if="ipPopover.open" class="ip-lookup-popover" role="dialog" aria-label="IP lookup" :style="{ left: ipPopover.x + 'px', top: ipPopover.y + 'px' }" @click.stop>
		<div class="ip-lookup-head">
			<strong>{{ ipPopover.ip }}</strong>
			<div class="ip-lookup-head-right">
				<span v-if="isKnownIp(ipPopover.ip)" class="ip-known-pill">Known</span>
				<span class="ip-scope-pill" :class="classifyIp(ipPopover.ip)">{{ scopeLabel(classifyIp(ipPopover.ip)) }}</span>
				<button type="button" class="ip-lookup-close" aria-label="Close IP lookup" @click="closeIpPopover"><UiIcon name="close" /></button>
			</div>
		</div>
		<p v-if="ipPopover.loading" class="ip-lookup-muted">Looking up IP...</p>
		<p v-else-if="ipPopover.data?.label" class="ip-lookup-muted">{{ ipPopover.data.label }}</p>
		<p v-else-if="ipPopover.data?.error" class="ip-lookup-error">{{ ipPopover.data.error }}</p>
		<dl v-else-if="ipPopover.data" class="ip-lookup-grid">
			<template v-if="formatLookupLocation(ipPopover.data)"><dt>Location</dt><dd>{{ formatLookupLocation(ipPopover.data) }}</dd></template>
			<template v-if="ipPopover.data.isp"><dt>ISP</dt><dd>{{ ipPopover.data.isp }}</dd></template>
			<template v-if="ipPopover.data.asn"><dt>ASN</dt><dd>{{ ipPopover.data.asn }}</dd></template>
			<template v-if="ipPopover.data.timezone"><dt>Timezone</dt><dd>{{ ipPopover.data.timezone }}</dd></template>
		</dl>
		<div class="ip-lookup-actions">
			<button type="button" class="inv-btn inv-btn-sm" :class="{ 'inv-btn-accent': isKnownIp(ipPopover.ip) }" :disabled="saving" @click="toggleKnownIp(ipPopover.ip)">{{ isKnownIp(ipPopover.ip) ? 'Unmark known' : 'Mark known' }}</button>
			<button type="button" class="inv-btn inv-btn-sm" @click="filterFromIpPopover">{{ isFilteringIp(ipPopover.ip) ? 'Clear IP filter' : 'Filter IP' }}</button>
		</div>
	</div>
</template>
<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { formatAgent } from '../user-agent.js';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	section: { type: String, default: 'all' },
	settings: { type: Object, required: true },
	access: { type: Object, required: true },
	ipGuard: { type: Object, default: () => ({ blocked: [], cooldowns: [] }) },
	yourIp: { type: String, default: '' },
	yourConnId: { type: String, default: '' },
	historySearch: { type: String, default: '' },
	saving: Boolean,
	lookupIp: { type: Function, default: null }
});
const emit = defineEmits(['update', 'disconnect-guest', 'disconnect-all-guests', 'block-ip', 'unblock-ip', 'load-more', 'update:history-search', 'filter-history-ip', 'open-connections']);

const passwordDraft = ref(props.settings.guestPassword ?? '');
const showPassword = ref(false);
const activeFilter = ref(props.section === 'guests' ? 'guests' : 'all');
const HISTORY_FILTERS_KEY = `${__APP_SLUG_NAME__}:history-filters`;
const defaultHistoryFilters = {
	owner: true,
	guest: true,
	success: true,
	failed: true,
	direct: true,
	p2p: true,
	localhost: true,
	lan: true,
	external: true,
	hideKnown: false,
	event: ''
};
function loadHistoryFilters() {
	const next = { ...defaultHistoryFilters };
	try {
		const saved = JSON.parse(localStorage.getItem(HISTORY_FILTERS_KEY) || 'null');
		if (saved && typeof saved === 'object') {
			for (const key of Object.keys(defaultHistoryFilters)) {
				if (key === 'event') {
					if (typeof saved.event === 'string') next.event = saved.event;
				} else if (typeof saved[key] === 'boolean') {
					next[key] = saved[key];
				}
			}
		}
	} catch {}
	return next;
}
const historyFilters = reactive(loadHistoryFilters());
watch(historyFilters, value => {
	try { localStorage.setItem(HISTORY_FILTERS_KEY, JSON.stringify({ ...value })); } catch {}
}, { deep: true });
const historySearch = computed({
	get: () => props.historySearch,
	set: value => emit('update:history-search', value)
});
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
const activeP2p = computed(() => activeAll.value.filter(item => item.isP2p));
const filteredActive = computed(() => {
	if (activeFilter.value === 'guests') return activeGuests.value;
	if (activeFilter.value === 'p2p') return activeP2p.value;
	return activeAll.value;
});
function isInspectableIp(rawIp) {
	const ip = String(rawIp || '').trim().toLowerCase();
	return Boolean(ip && ip !== 'unknown' && ip !== 'p2p');
}
function formatDisplayIp(rawIp) {
	const ip = String(rawIp || '').trim();
	if (!ip || ip === 'unknown') return 'unknown';
	if (ip.toLowerCase() === 'p2p') return 'P2P peer';
	return ip;
}
function classifyIp(rawIp) {
	let ip = String(rawIp || '').trim().toLowerCase();
	if (ip === 'p2p') return 'p2p';
	if (!ip || ip === 'unknown') return 'external';
	if (ip.startsWith('::ffff:')) ip = ip.slice(7);
	if (ip === '::1' || ip === 'localhost' || /^127\./.test(ip)) return 'localhost';
	if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) return 'lan';
	if (/^(fe80:|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:)/i.test(ip)) return 'lan';
	return 'external';
}
const knownIps = computed(() => props.settings.knownIps || []);
const knownSet = computed(() => new Set(knownIps.value));
function isKnownIp(ip) {
	return Boolean(isInspectableIp(ip) && knownSet.value.has(ip));
}
function toggleKnownIp(ip) {
	if (!isInspectableIp(ip) || props.saving) return;
	const next = isKnownIp(ip)
		? knownIps.value.filter(item => item !== ip)
		: [...knownIps.value, ip];
	emit('update', { knownIps: next });
}
const activeFilterToggleCount = computed(() => Object.keys(defaultHistoryFilters).filter(key => key !== 'event' && historyFilters[key] !== defaultHistoryFilters[key]).length);
const hasHistoryFilters = computed(() => activeFilterToggleCount.value > 0 || Boolean(historySearch.value.trim()) || Boolean(historyFilters.event));
function resetHistoryToggles() {
	for (const key of Object.keys(defaultHistoryFilters)) {
		if (key !== 'event') historyFilters[key] = defaultHistoryFilters[key];
	}
}
function resetHistoryFilters() {
	resetHistoryToggles();
	historyFilters.event = '';
	historySearch.value = '';
}
function toggleHistoryEventFilter(event) {
	if (!event) return;
	historyFilters.event = historyFilters.event === event ? '' : event;
}
function isFilteringIp(ip) {
	const needle = historySearch.value.trim().toLowerCase();
	return Boolean(needle && ip && needle === String(ip).toLowerCase());
}
function toggleHistoryIpFilter(ip) {
	if (!ip || ip === 'unknown') return;
	historySearch.value = isFilteringIp(ip) ? '' : ip;
}
const failedEvents = new Set(['login-failed', 'login-blocked', 'ws-failed', 'revoked', 'ip-blocked']);
const filteredEntries = computed(() => {
	let items = [...(props.access.entries || [])].reverse();
	items = items.filter(item => {
		const roleOk = item.role === 'guest' ? historyFilters.guest : historyFilters.owner;
		const isFailed = failedEvents.has(item.event);
		const eventOk = isFailed ? historyFilters.failed : historyFilters.success;
		const connOk = item.isP2p ? historyFilters.p2p : historyFilters.direct;
		const net = classifyIp(item.ip);
		const netOk = net === 'p2p' ? true : Boolean(historyFilters[net]);
		const knownOk = !historyFilters.hideKnown || !isKnownIp(item.ip);
		const exactEventOk = !historyFilters.event || item.event === historyFilters.event;
		return roleOk && eventOk && connOk && netOk && knownOk && exactEventOk;
	});
	const query = historySearch.value.trim().toLowerCase();
	if (query) {
		items = items.filter(item => {
			const hay = [item.ip, item.isP2p ? 'p2p' : 'direct http', isKnownIp(item.ip) ? 'known' : '', item.role, eventLabel(item.event), formatAgent(item.userAgent), item.userAgent, item.detail]
				.filter(Boolean)
				.join(' ')
				.toLowerCase();
			return hay.includes(query);
		});
	}
	return items;
});

const ipPopover = reactive({ open: false, ip: '', x: 0, y: 0, loading: false, data: null });
function closeIpPopover() {
	ipPopover.open = false;
}
function onDocClick() {
	if (ipPopover.open) ipPopover.open = false;
}
function onDocKey(event) {
	if (event.key === 'Escape' && ipPopover.open) ipPopover.open = false;
}
onMounted(() => {
	window.addEventListener('click', onDocClick);
	window.addEventListener('keydown', onDocKey);
});
onUnmounted(() => {
	window.removeEventListener('click', onDocClick);
	window.removeEventListener('keydown', onDocKey);
});
function scopeLabel(scope) {
	if (scope === 'localhost') return 'Localhost';
	if (scope === 'lan') return 'LAN';
	if (scope === 'p2p') return 'P2P';
	return 'External';
}
function formatLookupLocation(data) {
	if (!data) return '';
	return [data.city, data.region, data.country].filter(Boolean).join(', ');
}
async function fetchIpLookup(ip) {
	try {
		if (props.lookupIp) return await props.lookupIp(ip);
		const res = await fetch('/api/ip-lookup?ip=' + encodeURIComponent(ip));
		const body = await res.json();
		if (!res.ok) throw new Error(body.error || `Lookup failed (${res.status})`);
		return body;
	} catch (error) {
		return { ip, scope: classifyIp(ip), error: error.message || 'Lookup failed' };
	}
}
function positionIpPopover(el) {
	if (!el?.getBoundingClientRect) return;
	const rect = el.getBoundingClientRect();
	ipPopover.x = Math.max(8, Math.min(rect.left, window.innerWidth - 268));
	const below = rect.bottom + 6;
	ipPopover.y = below + 160 > window.innerHeight ? Math.max(8, rect.top - 155) : below;
}
async function openIpPopover(event, ip) {
	if (!isInspectableIp(ip)) return;
	if (ipPopover.open && ipPopover.ip === ip) {
		ipPopover.open = false;
		return;
	}
	positionIpPopover(event.currentTarget);
	ipPopover.ip = ip;
	ipPopover.open = true;
	ipPopover.loading = true;
	ipPopover.data = null;
	const data = await fetchIpLookup(ip);
	if (ipPopover.open && ipPopover.ip === ip) {
		ipPopover.loading = false;
		ipPopover.data = data;
	}
}
function filterFromIpPopover() {
	const ip = ipPopover.ip;
	if (!ip) return;
	const next = isFilteringIp(ip) ? '' : ip;
	ipPopover.open = false;
	if (props.section === 'guests') {
		emit('filter-history-ip', next);
	} else {
		historySearch.value = next;
	}
}

function isBlocked(ip) {
	return Boolean(ip && blockedSet.value.has(ip));
}
function canBlockIp(ip) {
	return Boolean(isInspectableIp(ip) && ip !== props.yourIp);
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

.guest-connections-link-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;
	padding: 10px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
	background: #101010;
}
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
	flex-direction: column;
	gap: 5px;
	padding: 9px 11px;
	border: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	border-radius: 4px;
	background: #101010;
}
.guest-active-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.guest-active-primary {
	display: inline-flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.guest-active-meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 3px 8px;
	padding-left: 12px;
	min-width: 0;
}
.history-role-text {
	font-size: 11px;
	color: var(--text);
}
.history-role-text.guest {
	color: var(--accent);
}
.meta-sep {
	color: color-mix(in srgb, var(--muted) 65%, transparent);
	font-size: 11px;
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
.history-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
	margin-bottom: 10px;
}
.history-search-wrap {
	position: relative;
	flex: 1 1 200px;
	min-width: 160px;
	display: flex;
	align-items: center;
}
.history-search-icon {
	position: absolute;
	left: 9px;
	width: 13px;
	height: 13px;
	color: var(--muted);
	pointer-events: none;
}
.history-search-input {
	width: 100%;
	min-height: 28px;
	height: 28px;
	padding: 2px 26px 2px 28px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 11.5px;
}
.history-search-input:focus { border-color: var(--accent-dim); outline: none; }
.history-search-input::-webkit-search-cancel-button { display: none; }
.history-search-clear {
	position: absolute;
	right: 4px;
	display: inline-grid;
	place-items: center;
	width: 20px;
	height: 20px;
	padding: 0;
	border: 0;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
}
.history-search-clear :deep(svg) { width: 12px; height: 12px; }
.history-search-clear:hover { color: var(--white); background: var(--market-hover); }
.history-filter-trigger {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 28px;
	min-height: 28px;
	padding: 0 10px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #121212;
	color: var(--text);
	font-size: 11.5px;
	anchor-name: --history-filter-trigger;
}
.history-filter-trigger :deep(svg) { width: 13px; height: 13px; color: var(--muted); }
.history-filter-trigger:hover { background: #1c1c1c; border-color: var(--muted); color: var(--white); }
.history-filter-trigger.active {
	border-color: color-mix(in srgb, var(--accent-dim) 60%, transparent);
	color: var(--accent);
}
.history-filter-trigger.active :deep(svg) { color: var(--accent); }
.history-filter-count {
	display: inline-grid;
	place-items: center;
	min-width: 16px;
	height: 16px;
	padding: 0 4px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 20%, #1a1a10);
	color: var(--accent);
	font-size: 10px;
	font-variant-numeric: tabular-nums;
}
.history-filter-menu {
	display: block;
	margin: 0;
	padding: 0;
	width: min(244px, calc(100vw - 16px));
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	font-size: 12px;
	overflow: hidden;
}
.history-filter-menu:not(:popover-open) { display: none; }
@supports (top: anchor(bottom)) {
	.history-filter-menu:popover-open {
		position-anchor: --history-filter-trigger;
		inset: auto;
		top: anchor(bottom);
		right: anchor(right);
		margin-top: 6px;
		position-try-fallbacks: flip-block, flip-inline;
	}
}
.history-filter-section {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 9px 12px;
}
.history-filter-section + .history-filter-section {
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.history-filter-heading {
	color: var(--muted);
	font-size: 10px;
	letter-spacing: .06em;
	text-transform: uppercase;
}
.history-filter-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	font-size: 12px;
	color: var(--text);
	cursor: pointer;
}
.history-filter-footer {
	padding: 7px 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	background: #111111;
}
.history-reset-link {
	margin-left: 6px;
	padding: 0;
	border: 0;
	background: transparent;
	color: var(--accent);
	font-size: 11.5px;
	text-decoration: underline;
}
.history-filter-footer .history-reset-link { margin-left: 0; }
.history-attempt-wrap {
	position: relative;
	display: inline-flex;
	align-items: center;
}
.history-detail-attempt {
	text-decoration: underline dotted color-mix(in srgb, var(--error) 65%, transparent);
	text-underline-offset: 3px;
	cursor: help;
}
.history-attempt-tip {
	position: absolute;
	left: 0;
	bottom: calc(100% + 6px);
	max-width: min(280px, 70vw);
	padding: 5px 8px;
	border: 1px solid color-mix(in srgb, var(--error) 45%, var(--line));
	border-radius: 3px;
	background: #141414;
	box-shadow: 0 6px 16px rgb(0 0 0 / 75%);
	color: var(--text);
	font-size: 11px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
	pointer-events: none;
	opacity: 0;
	visibility: hidden;
	z-index: 20;
}
.history-attempt-tip code { color: var(--error); font-family: var(--mono, ui-monospace, monospace); }
.history-attempt-wrap:hover .history-attempt-tip,
.history-attempt-wrap:focus-visible .history-attempt-tip {
	opacity: 1;
	visibility: visible;
}
.ip-lookup-popover {
	position: fixed;
	z-index: 50;
	width: 260px;
	max-width: calc(100vw - 16px);
	padding: 9px 11px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 45%, var(--line));
	border-radius: 4px;
	background: #141414;
	box-shadow: 0 10px 26px rgb(0 0 0 / 75%);
	color: var(--text);
	font-size: 11.5px;
}
.ip-lookup-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding-bottom: 6px;
	margin-bottom: 6px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.ip-lookup-head-right {
	display: flex;
	align-items: center;
	gap: 6px;
}
.ip-lookup-close {
	display: inline-grid;
	place-items: center;
	width: 18px;
	height: 18px;
	padding: 0;
	border: 0;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
}
.ip-lookup-close :deep(svg) { width: 12px; height: 12px; }
.ip-lookup-close:hover { color: var(--white); background: var(--market-hover); }
.ip-lookup-actions {
	display: flex;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 8px;
	padding-top: 7px;
	border-top: 1px solid color-mix(in srgb, var(--line) 45%, transparent);
}
.ip-known-pill {
	padding: 0 5px;
	border-radius: 2px;
	font-size: 9.5px;
	text-transform: uppercase;
	letter-spacing: .04em;
	background: color-mix(in srgb, var(--online) 12%, #141414);
	border: 1px solid color-mix(in srgb, var(--online) 35%, transparent);
	color: var(--online);
}
.conn-p2p-pill {
	padding: 0 5px;
	border-radius: 2px;
	font-size: 9.5px;
	text-transform: uppercase;
	letter-spacing: .04em;
	background: color-mix(in srgb, #6fb6ff 14%, #141414);
	border: 1px solid color-mix(in srgb, #6fb6ff 40%, transparent);
	color: #8cc8ff;
}
.history-ip-static {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 11.5px;
	color: var(--muted);
}
.ip-lookup-head strong {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 11.5px;
	font-weight: normal;
	color: var(--white);
}
.ip-scope-pill {
	padding: 0 5px;
	border-radius: 2px;
	font-size: 10px;
	text-transform: uppercase;
	letter-spacing: .04em;
	background: #222222;
	color: var(--muted);
}
.ip-scope-pill.external {
	background: color-mix(in srgb, var(--accent) 14%, #181812);
	color: var(--accent);
}
.ip-scope-pill.localhost {
	background: color-mix(in srgb, var(--online) 12%, #141414);
	color: var(--online);
}
.ip-lookup-muted { margin: 0; color: var(--muted); font-size: 11px; }
.ip-lookup-error { margin: 0; color: var(--error); font-size: 11px; }
.ip-lookup-grid {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: 3px 10px;
	margin: 0;
	font-size: 11px;
}
.ip-lookup-grid dt { color: var(--muted); }
.ip-lookup-grid dd { margin: 0; color: var(--white); overflow-wrap: anywhere; }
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
	flex-direction: column;
	gap: 4px;
	padding: 8px 11px;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 38%, transparent);
	font-size: 11.5px;
	line-height: 1.35;
}
.history-row-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	width: 100%;
}
.history-row-left {
	display: inline-flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.history-row-right {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.history-row-body {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 3px 8px;
	width: 100%;
	min-width: 0;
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
.history-event {
	padding: 0 3px;
	margin-left: -3px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	font-size: 11px;
	font-weight: 500;
	cursor: pointer;
}
.history-event:hover {
	background: #1b1b1b;
	border-color: color-mix(in srgb, var(--line) 80%, transparent);
}
.history-event.active {
	background: color-mix(in srgb, var(--accent) 14%, #181818);
	border-color: color-mix(in srgb, var(--accent-dim) 55%, transparent);
}
.history-event.is-ok { color: var(--online); }
.history-event.is-error { color: var(--error); }
.history-event.is-warn { color: var(--accent); }
.history-event.is-muted { color: var(--muted); }
.history-active-chips {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	margin: -2px 0 8px;
}
.history-filter-chip {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 2px 7px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 55%, transparent);
	border-radius: 3px;
	background: #161616;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
}
.history-filter-chip:hover { border-color: var(--accent); color: var(--white); }
.history-filter-chip :deep(svg) { width: 11px; height: 11px; }
.history-chip-val { font-weight: 500; }
.history-chip-val.is-ok { color: var(--online); }
.history-chip-val.is-error { color: var(--error); }
.history-chip-val.is-warn { color: var(--accent); }
.history-chip-val.is-muted { color: var(--text); }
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
.history-ip-btn {
	font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
	font-size: 11px;
	padding: 0 4px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--white);
	cursor: pointer;
}
.history-ip-btn:hover {
	background: #1b1b1b;
	border-color: color-mix(in srgb, var(--line) 80%, transparent);
	color: var(--accent);
}
.history-ip-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	border-color: color-mix(in srgb, var(--accent-dim) 60%, transparent);
	color: var(--accent);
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
@media (max-width: 640px) {
	.history-search-wrap {
		min-width: 0;
	}
}
</style>
