<template>
	<div class="status-meters">
			<div v-if="player.armor > 0 || player.underwater || player.air < player.maxAir" class="meters extra"><HudMeter v-if="player.armor > 0" label="Armor" :value="player.armor" :max="20" :empty="sprites + 'armor_empty.png'" :full="sprites + 'armor_full.png'" :half="sprites + 'armor_half.png'" /><div v-else></div><HudMeter v-if="player.underwater || player.air < player.maxAir" label="Air" :value="Math.max(0, player.air)" :max="player.maxAir" :unit="player.maxAir / 10" :empty="sprites + 'air_empty.png'" :full="sprites + 'air.png'" :half="sprites + 'air.png'" /><div v-else></div></div>
			<div class="meters"><HudMeter label="Health" :value="player.health" :max="player.maxHealth" :empty="sprites + 'heart/container.png'" :full="heartFull" :half="heartHalf" /><HudMeter label="Hunger" :value="player.food" :max="20" :empty="sprites + 'food_empty.png'" :full="sprites + 'food_full.png'" :half="sprites + 'food_half.png'" /></div>
			<div v-if="player.absorption > 0" class="meters absorption"><HudMeter label="Absorption" :value="player.absorption" :max="Math.ceil(player.absorption / 2) * 2" :empty="sprites + 'heart/container.png'" :full="sprites + 'heart/absorbing_full.png'" :half="sprites + 'heart/absorbing_half.png'" /></div>
			<div class="experience"><span class="level">{{ player.level }}</span><div class="xp-bar" role="progressbar" aria-label="Experience" :aria-valuenow="Math.round(player.xpProgress * 100)" :aria-valuemin="0" :aria-valuemax="100"><img :src="sprites + 'experience_bar_background.png'" alt=""><img :src="sprites + 'experience_bar_progress.png'" :style="{ clipPath: `inset(0 ${100 - player.xpProgress * 100}% 0 0)` }" alt=""></div></div>
	</div>
</template>
<script setup>
import { computed } from 'vue';
import HudMeter from './HudMeter.vue';
const props = defineProps({ player: { type: Object, required: true } });
const sprites = `${import.meta.env.BASE_URL || '/'}game/sprites/hud/`;
const heartType = computed(() => {
	if (props.player.freezing) return 'frozen_';
	if (props.player.effects?.some(effect => effect.id === 'minecraft:wither')) return 'withered_';
	if (props.player.effects?.some(effect => effect.id === 'minecraft:poison')) return 'poisoned_';
	return '';
});
const heartFull = computed(() => `${sprites}heart/${heartType.value}full.png`);
const heartHalf = computed(() => `${sprites}heart/${heartType.value}half.png`);
</script>
<style scoped>
.status-meters { width: var(--hud-status-width); max-width: 100%; padding-top: var(--gap-xs); }
.meters { display: grid; grid-template-columns: 1fr 1fr; gap: var(--gap); }
.extra { margin-bottom: var(--gap-xs); }
.absorption { margin-top: var(--gap-xs); }
.experience { margin-top: var(--gap-xs); position: relative; }
.level { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); color: var(--online); font-size: var(--hud-level-size); line-height: 1; text-shadow: var(--count-shadow); }
.xp-bar { position: relative; width: 100%; height: var(--hud-xp-height); }
.xp-bar img { position: absolute; width: 100%; height: 100%; inset: 0; }
</style>
