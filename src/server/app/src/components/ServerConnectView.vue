<template>
	<section class="server-connect" aria-labelledby="server-connect-title">
		<div class="server-connect-card">
			<div class="server-connect-icon" aria-hidden="true"><UiIcon name="world" /></div>
			<template v-if="state.connecting">
				<p class="server-connect-kicker">Connecting</p>
				<h1 id="server-connect-title">Joining Minecraft server</h1>
				<p v-if="state.connectingAddress" class="server-connect-copy">Attempting to connect to <strong>{{ state.connectingAddress }}</strong>.</p>
				<p v-else class="server-connect-copy">The Minecraft client is opening the server connection.</p>
			</template>
			<template v-else>
				<p class="server-connect-kicker">Minecraft client ready</p>
				<h1 id="server-connect-title">Connect to a server</h1>
				<p class="server-connect-copy">The client is not connected to a Minecraft server. Enter a server address to join it remotely.</p>
				<form v-if="!guest" class="server-connect-form" @submit.prevent="submit">
					<label for="server-address">Server address</label>
					<div class="server-connect-input-row">
						<input id="server-address" v-model="form.address" type="text" inputmode="url" autocomplete="url" spellcheck="false" placeholder="play.example.net:25565" :disabled="busy">
						<button class="server-connect-button" type="submit" :disabled="busy || !form.address.trim()">Join server</button>
					</div>
					<p class="server-connect-hint">Use a hostname or IP address, with an optional port.</p>
				</form>
				<p v-else class="server-connect-guest">Guest sessions can view the client but cannot change its server connection.</p>
			</template>
		</div>
	</section>
</template>

<script setup>
import { reactive } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({
	state: { type: Object, required: true },
	guest: { type: Boolean, default: false },
	busy: { type: Boolean, default: false }
});
const emit = defineEmits(['join']);
const addressKey = `${__APP_SLUG_NAME__}:server-address`;
let savedAddress = '';
try { savedAddress = localStorage.getItem(addressKey) || ''; } catch { }
const form = reactive({ address: savedAddress });

function submit() {
	const address = form.address.trim();
	if (!address) return;
	try { localStorage.setItem(addressKey, address); } catch { }
	emit('join', address);
}
</script>

<style scoped>
.server-connect {
	align-items: center;
	display: flex;
	flex: 1;
	justify-content: center;
	min-height: min(70vh, 620px);
	padding: var(--gap-lg);
}

.server-connect-card {
	background: var(--dark-panel);
	border: 1px solid var(--line);
	border-radius: var(--radius-sm);
	box-shadow: 0 8px 32px #0008;
	max-width: 560px;
	padding: clamp(28px, 6vw, 56px);
	text-align: center;
	width: 100%;
}

.server-connect-icon {
	align-items: center;
	background: color-mix(in srgb, var(--accent) 12%, transparent);
	border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line));
	border-radius: 50%;
	color: var(--accent);
	display: inline-flex;
	height: 52px;
	justify-content: center;
	margin-bottom: 18px;
	width: 52px;
}

.server-connect-kicker {
	color: var(--accent);
	font-size: 0.72rem;
	font-weight: 700;
	letter-spacing: 0.12em;
	margin: 0 0 8px;
	text-transform: uppercase;
}

.server-connect h1 {
	color: var(--white);
	font-size: clamp(1.5rem, 4vw, 2.1rem);
	margin: 0;
}

.server-connect-copy {
	color: var(--muted);
	line-height: 1.55;
	margin: 14px auto 0;
	max-width: 440px;
}

.server-connect-form {
	margin-top: 26px;
	text-align: left;
}

.server-connect-form label {
	color: var(--white);
	display: block;
	font-size: 0.82rem;
	font-weight: 700;
	margin-bottom: 8px;
}

.server-connect-input-row {
	display: flex;
	gap: 8px;
}

.server-connect-input-row input {
	background: var(--input);
	border: 1px solid var(--line);
	border-radius: var(--radius-sm);
	color: var(--text);
	font: inherit;
	min-width: 0;
	padding: 11px 12px;
	width: 100%;
}

.server-connect-input-row input:focus {
	border-color: var(--accent);
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
	outline: none;
}

.server-connect-button {
	background: var(--accent);
	border: 0;
	border-radius: var(--radius-sm);
	color: var(--bg);
	cursor: pointer;
	font: inherit;
	font-weight: 700;
	padding: 0 16px;
	white-space: nowrap;
}

.server-connect-button:disabled {
	cursor: not-allowed;
	opacity: 0.5;
}

.server-connect-hint,
.server-connect-guest {
	color: var(--muted);
	font-size: 0.78rem;
	line-height: 1.45;
	margin: 9px 0 0;
	text-align: left;
}

.server-connect-guest {
	margin-top: 24px;
	text-align: center;
}

.server-connect-error {
	color: var(--error);
	font-size: 0.82rem;
	margin: 16px 0 0;
}

@media (max-width: 560px) {
	.server-connect {
		padding: 12px;
	}

	.server-connect-card {
		padding: 28px 20px;
	}

	.server-connect-input-row {
		flex-direction: column;
	}

	.server-connect-button {
		min-height: 44px;
	}
}
</style>
