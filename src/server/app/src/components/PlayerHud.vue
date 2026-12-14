<template>
	<footer class="player-hud" role="contentinfo" aria-label="Player HUD" data-local-keys>
		<div class="hud-body">
			<div v-if="statusMode === 'normal'" class="expanded-status"><PlayerStatus :player="player" /></div>
			<div class="hud-row">
				<button v-if="statusMode === 'compact'" type="button" class="hud-chip compact-vitals" popovertarget="player-details" aria-label="Player status and effects" title="Player status and effects">
					<PlayerVitals :player="player" />
					<span v-if="player.effects.length" class="effect-pill" aria-hidden="true">{{ player.effects.length }}</span>
				</button>
				<div class="hands">
					<div class="offhand-frame">
						<div class="offhand" role="img" :aria-label="offhandLabel" tabindex="0" @pointermove="hoverOffhand" @pointerleave="ui.offhand = false" @focus="focusOffhand" @blur="ui.offhand = false">
							<img v-if="offhand?.count && icons[offhand.iconKey]" :src="icons[offhand.iconKey]" alt="">
							<img v-else class="empty" :src="`${baseUrl}game/sprites/container/slot/shield.png`" alt="">
							<span v-if="offhand?.count > 1" class="count">{{ offhand.count }}</span>
						</div>
					</div>
					<HotbarControl :items="items" :icons="icons" :selected="player.selectedSlot" :enabled="enabled" @select="$emit('select', $event)" />
				</div>
				<button v-if="statusMode !== 'compact'" type="button" class="hud-chip hud-details" popovertarget="player-details" aria-label="Player status and effects" title="Player status and effects">
					<UiIcon name="effects" />
					<span v-if="player.effects.length" class="effect-badge" aria-hidden="true">{{ player.effects.length }}</span>
				</button>
				<button type="button" class="hud-collapse" aria-label="Hide hotbar" title="Hide hotbar" @click="$emit('collapse')">
					<UiIcon name="collapse" />
				</button>
			</div>
		</div>
		<div id="player-details" class="player-details" popover data-local-keys>
			<div class="player-details-header">
				<h2>Player status</h2>
				<span class="held-chip" :class="{ muted: !selectedItem?.count }">
					<template v-if="selectedItem?.count">{{ selectedItem.name }}</template>
					<template v-else>Empty hand</template>
				</span>
			</div>
			<div class="player-details-body">
				<div v-if="statusMode !== 'normal'" class="details-meters">
					<PlayerStatus :player="player" />
				</div>
				<div class="conditions">
					<div v-if="hasConditions" class="condition-pills">
						<span v-if="player.onFire" class="cond-pill is-error">On fire</span>
						<span v-if="player.freezing" class="cond-pill is-info">Freezing</span>
						<span v-if="player.sprinting" class="cond-pill">Sprinting</span>
						<span v-if="player.sneaking" class="cond-pill">Sneaking</span>
						<span v-if="player.swimming" class="cond-pill is-info">Swimming</span>
						<span v-if="player.gliding" class="cond-pill">Gliding</span>
						<span v-if="player.blocking" class="cond-pill">Blocking</span>
					</div>
					<div v-if="player.effects.length" class="effects-list">
						<div v-for="effect in player.effects" :key="effect.id" class="effect">
							<span class="effect-name">{{ effect.name }}<template v-if="effect.amplifier > 0">&nbsp;{{ effect.amplifier + 1 }}</template></span>
							<span class="effect-time"><template v-if="effect.infinite">Infinite</template><template v-else>{{ Math.ceil(effect.durationTicks / 20) }}s</template></span>
						</div>
					</div>
				</div>
				<p v-if="!player.effects.length" class="muted no-effects">No active effects</p>
			</div>
		</div>
	</footer>
	<ItemTooltip v-if="ui.offhand" :item="offhand" :x="ui.x" :y="ui.y" />
</template>
<script setup>
import { computed, reactive } from 'vue';
const baseUrl = import.meta.env.BASE_URL || '/';
import HotbarControl from './HotbarControl.vue';
import PlayerVitals from './PlayerVitals.vue';
import PlayerStatus from './PlayerStatus.vue';
import UiIcon from './UiIcon.vue';
import ItemTooltip from './ItemTooltip.vue';
const props = defineProps({ player: { type: Object, required: true }, items: { type: Array, required: true }, icons: { type: Object, required: true }, offhand: { type: Object, default: null }, enabled: Boolean, statusMode: { type: String, required: true } });
defineEmits(['select', 'collapse']);
const ui = reactive({ offhand: false, x: 0, y: 0 });
const selectedItem = computed(() => props.items.find(item => item.index === props.player.selectedSlot));
const offhandLabel = computed(() => props.offhand?.count ? `Offhand: ${props.offhand.name}, ${props.offhand.count}` : 'Offhand: empty');
const hasConditions = computed(() => Boolean(props.player.onFire || props.player.freezing || props.player.sprinting || props.player.sneaking || props.player.swimming || props.player.gliding || props.player.blocking));
function hoverOffhand(event) { if (event.pointerType !== 'touch') { ui.offhand = true; ui.x = event.clientX; ui.y = event.clientY; } }
function focusOffhand(event) { const rect = event.target.getBoundingClientRect(); ui.offhand = true; ui.x = rect.right; ui.y = rect.top; }
</script>
<style scoped>
.player-hud {
	grid-area: hud;
	container-type: inline-size;
	min-width: 0;
	min-height: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 5px 8px;
	background: #141414;
	border-top: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.hud-body {
	display: flex;
	flex-direction: column;
	align-items: center;
	min-width: 0;
	max-width: 100%;
}
.expanded-status {
	display: flex;
	align-items: center;
	justify-content: center;
	padding-bottom: 5px;
	max-width: 100%;
}
.hud-row {
	display: flex;
	align-items: center;
	justify-content: center;
	min-width: 0;
	max-width: 100%;
	gap: 8px;
}

.hud-chip {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 32px;
	padding: 4px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 4px;
	background: #1a1a1a;
	color: var(--text);
	flex: none;
	anchor-name: --hud-status-trigger;
}
.hud-chip:hover {
	background: #242424;
	border-color: var(--muted);
	color: var(--white);
}
.compact-vitals { padding: 4px 8px; }
.hud-details {
	width: 34px;
	height: 34px;
	min-height: 34px;
	padding: 0;
	color: var(--muted);
}
.hud-details :deep(svg) { width: 16px; height: 16px; }
.hud-collapse {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 32px;
	min-height: 28px;
	padding: 0;
	border: 1px solid transparent;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	flex: none;
}
.hud-collapse :deep(svg) { width: 15px; height: 15px; transform: rotate(180deg); }
.hud-collapse:hover {
	background: var(--market-hover);
	color: var(--white);
}

.effect-pill {
	display: inline-grid;
	place-items: center;
	min-width: 16px;
	height: 16px;
	padding: 0 4px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--accent) 18%, #222014);
	border: 1px solid color-mix(in srgb, var(--accent-dim) 70%, transparent);
	color: var(--accent);
	font: bold 10px/1 'Game UI', monospace;
	font-variant-numeric: tabular-nums;
}
.effect-badge {
	position: absolute;
	top: -4px;
	right: -4px;
	display: inline-grid;
	place-items: center;
	min-width: 15px;
	height: 15px;
	padding: 0 3px;
	border-radius: 999px;
	background: #262313;
	border: 1px solid var(--accent-dim);
	color: var(--accent);
	font: bold 9.5px/1 'Game UI', monospace;
	font-variant-numeric: tabular-nums;
	pointer-events: none;
}

.hands {
	--hands-slot: 40px;
	--hands-gap: 6px;
	display: grid;
	grid-template-columns: calc((100% - var(--hands-gap) - 18px) / 10 + 6px) minmax(0, 1fr);
	width: calc(10 * var(--hands-slot) + 28px);
	max-width: 100%;
	min-width: 0;
	flex: 0 1 auto;
	gap: var(--hands-gap);
	align-items: center;
}
.offhand-frame {
	padding: 2px;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	box-shadow: inset 0 1px 4px rgb(0 0 0 / 55%);
}
.offhand {
	container-type: inline-size;
	position: relative;
	aspect-ratio: 1;
	display: grid;
	place-items: center;
	border: 1px solid transparent;
	border-radius: 2px;
	background: #242424;
	box-shadow: inset 1px 1px #141414, inset -1px -1px #323232;
}
.offhand:hover { background: #2d2d2d; }
.offhand img { width: 82%; height: 82%; object-fit: contain; }
.offhand .empty { filter: invert(.72); opacity: .35; }
.count {
	position: absolute;
	bottom: 1px;
	right: 2px;
	color: var(--white);
	font: bold min(38cqw, 15px)/1 'Game UI', monospace;
	text-shadow: 1px 1px #000, -1px 0 #000, 0 -1px #000, 1px 0 #000, 0 1px #000;
	pointer-events: none;
}

/* Solid Obsidian Player Status Popover */
.player-details {
	display: block;
	margin: 0;
	padding: 0;
	width: min(280px, calc(100vw - 16px));
	height: auto;
	max-height: 60dvh;
	overflow-y: auto;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	font-size: 12px;
}
.player-details:not(:popover-open) { display: none; }
@supports (bottom: anchor(top)) {
	.player-details {
		position-anchor: --hud-status-trigger;
		inset: auto;
		bottom: anchor(top);
		left: anchor(left);
		margin-bottom: 8px;
		position-try-fallbacks: flip-inline, flip-block;
	}
}
.player-details-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.player-details-header h2 {
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
}
.held-chip {
	max-width: 140px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	padding: 1px 7px;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
	background: #121212;
	color: var(--text);
	font-size: 11px;
}
.player-details-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 10px 12px;
}
.details-meters {
	display: flex;
	justify-content: center;
	padding: 6px 8px 8px;
	border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	border-radius: 3px;
	background: #101010;
}
.conditions { display: flex; flex-direction: column; gap: 8px; }
.conditions:empty { display: none; }
.condition-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.cond-pill {
	padding: 1px 7px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 999px;
	background: #1e1e1e;
	color: var(--text);
	font-size: 10.5px;
}
.cond-pill.is-error {
	background: #2c1515;
	border-color: color-mix(in srgb, var(--error) 55%, transparent);
	color: var(--error);
}
.cond-pill.is-info {
	background: #13252d;
	border-color: color-mix(in srgb, #7ce2f5 45%, transparent);
	color: #a4f0ff;
}
.effects-list {
	display: flex;
	flex-direction: column;
	gap: 4px;
}
.effect {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 4px 8px;
	border-radius: 3px;
	background: #1b1b1b;
	border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	font-size: 11.5px;
}
.effect-name { color: var(--white); }
.effect-time { color: var(--accent); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.no-effects { font-size: 11.5px; }

@container (max-width: 520px) {
	.player-hud { padding: 2px 5px; }
	.hud-row { gap: 4px; }
	.compact-vitals { padding: 2px 5px; gap: 3px; min-height: 26px; }
	.compact-vitals :deep(.player-vitals) { flex-direction: column; align-items: start; gap: 1px; font-size: 10.5px; line-height: 1.05; }
	.compact-vitals :deep(.vital img) { width: 10px; height: 10px; }
	.hands { --hands-slot: 30px; --hands-gap: 3px; }
	.offhand-frame { padding: 1px; }
	.hud-details { width: 26px; height: 26px; min-height: 26px; }
	.hud-collapse { width: 20px; height: 26px; min-height: 24px; }
}
@media (pointer: coarse), (max-width: 760px) {
	.player-hud { padding: 2px 6px; }
	.expanded-status { padding-bottom: 2px; }
	.hud-row { gap: 5px; }
	.hands { --hands-slot: 30px; --hands-gap: 4px; }
	.offhand-frame { padding: 1px; }
	.hud-chip { min-height: 26px; padding: 2px 6px; }
	.hud-details { width: 26px; height: 26px; min-height: 26px; }
	.hud-collapse { height: 26px; min-height: 24px; }
}
@media (max-height: 500px) {
	.player-hud { padding: 2px 4px; }
	.hands { --hands-slot: 26px; --hands-gap: 3px; }
	.hud-chip, .hud-details { min-height: 24px; height: 24px; }
	.hud-collapse { height: 24px; min-height: 22px; }
}
</style>
