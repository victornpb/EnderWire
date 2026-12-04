<template>
	<footer class="player-hud" role="contentinfo" aria-label="Player HUD" data-local-keys>
		<div class="hud-body">
			<div v-if="statusMode === 'normal'" class="expanded-status"><PlayerStatus :player="player" /></div>
			<div class="hud-row"><button v-if="statusMode === 'compact'" class="text-button compact-vitals" popovertarget="player-details" aria-label="Player status and effects" title="Player status and effects"><PlayerVitals :player="player" /><span v-if="player.effects.length" class="effect-count">{{ player.effects.length }}</span></button>
				<div class="hands"><div class="offhand" role="img" :aria-label="offhandLabel" tabindex="0" @pointermove="hoverOffhand" @pointerleave="ui.offhand = false" @focus="focusOffhand" @blur="ui.offhand = false"><img v-if="offhand?.count && icons[offhand.iconKey]" :src="icons[offhand.iconKey]" alt=""><img v-else class="empty" src="/game/sprites/container/slot/shield.png" alt=""><span v-if="offhand?.count > 1" class="count">{{ offhand.count }}</span></div><HotbarControl :items="items" :icons="icons" :selected="player.selectedSlot" :enabled="enabled" @select="$emit('select', $event)" /></div>
			</div>
		</div>
		<button v-if="statusMode !== 'compact'" class="text-button hud-details" popovertarget="player-details" aria-label="Player status and effects" title="Player status and effects"><UiIcon name="effects" /><span v-if="player.effects.length" class="effect-count">{{ player.effects.length }}</span></button>
		<div id="player-details" class="info-popover player-details" popover data-local-keys>
			<h2>Player status</h2><PlayerStatus v-if="statusMode !== 'normal'" :player="player" />
			<p v-if="selectedItem?.count">{{ selectedItem.name }}</p><p v-else>Empty hand</p>
			<div class="conditions"><span v-if="player.onFire" class="error">On fire</span><span v-if="player.freezing">Freezing</span><span v-if="player.sprinting">Sprinting</span><span v-if="player.sneaking">Sneaking</span><span v-if="player.swimming">Swimming</span><span v-if="player.gliding">Gliding</span><span v-if="player.blocking">Blocking</span><span v-for="effect in player.effects" :key="effect.id" class="effect">{{ effect.name }}<span v-if="effect.amplifier > 0"> {{ effect.amplifier + 1 }}</span> <span v-if="effect.infinite">Infinite</span><span v-else>{{ Math.ceil(effect.durationTicks / 20) }}s</span></span></div>
			<p v-if="!player.effects.length" class="muted">No active effects</p>
		</div>
	</footer>
	<ItemTooltip v-if="ui.offhand" :item="offhand" :x="ui.x" :y="ui.y" />
</template>
<script setup>
import { computed, reactive } from 'vue';
import HotbarControl from './HotbarControl.vue';
import PlayerVitals from './PlayerVitals.vue';
import PlayerStatus from './PlayerStatus.vue';
import UiIcon from './UiIcon.vue';
import ItemTooltip from './ItemTooltip.vue';
const props = defineProps({ player: { type: Object, required: true }, items: { type: Array, required: true }, icons: { type: Object, required: true }, offhand: { type: Object, default: null }, enabled: Boolean, statusMode: { type: String, required: true } });
defineEmits(['select']);
const ui = reactive({ offhand: false, x: 0, y: 0 });
const selectedItem = computed(() => props.items.find(item => item.index === props.player.selectedSlot));
const offhandLabel = computed(() => props.offhand?.count ? `Offhand: ${props.offhand.name}, ${props.offhand.count}` : 'Offhand: empty');
function hoverOffhand(event) { if (event.pointerType !== 'touch') { ui.offhand = true; ui.x = event.clientX; ui.y = event.clientY; } }
function focusOffhand(event) { const rect = event.target.getBoundingClientRect(); ui.offhand = true; ui.x = rect.right; ui.y = rect.top; }
</script>
<style scoped>
.player-hud { grid-area: hud; container-type: inline-size; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center; gap: var(--gap-xs); padding: var(--gap-xs); background: var(--hud-bg); border-block: 1px solid var(--line); }
.hud-body { display: flex; flex-direction: column; min-width: 0; }
.hud-row { display: flex; align-items: center; min-width: 0; gap: var(--gap-xs); }
.expanded-status { display: flex; align-items: center; justify-content: center; gap: var(--gap-sm); padding-bottom: var(--gap-xs); }
.compact-vitals { position: relative; min-height: var(--dock-control); padding: var(--gap-xs); flex: none; }
.hands {
	--hands-spacing: calc(var(--gap-sm) + 2 * var(--hud-frame));
	display: grid;
	grid-template-columns: calc((100% - var(--hands-spacing)) / 10) minmax(0, 1fr);
	width: calc(10 * var(--hud-slot) + var(--hands-spacing));
	max-width: 100%;
	min-width: 0;
	flex: 0 1 auto;
	gap: var(--gap-sm);
	align-items: center;
}
@container (max-width: 480px) {
	.compact-vitals :deep(.player-vitals) { flex-direction: column; align-items: start; gap: 0; line-height: 1.2; }
}
.hud-details { width: var(--dock-control); min-height: var(--dock-control); padding: 0; flex: none; }
.hud-details { position: relative; }
.effect-count { position: absolute; top: 0; right: 0; color: var(--accent); font: var(--font-small); }
.offhand { position: relative; aspect-ratio: 1; display: grid; place-items: center; background: var(--slot-bg); border: var(--slot-border); box-shadow: var(--slot-shadow); }
.offhand img { width: 80%; height: 80%; object-fit: contain; }
.offhand .empty { opacity: .6; }
.count { position: absolute; bottom: 0; right: var(--hud-frame); font: var(--font-count); text-shadow: var(--count-shadow); }
.player-details h2, .player-details > p { margin-bottom: var(--gap-sm); }
.conditions { display: flex; flex-direction: column; gap: var(--gap-xs); }
.effect { display: flex; gap: var(--gap-xs); }
</style>
