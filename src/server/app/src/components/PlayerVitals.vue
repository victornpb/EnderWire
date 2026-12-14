<template>
	<div class="player-vitals" role="group" aria-label="Player vitals"><span class="vital" :class="{ low: player.health <= player.maxHealth / 4 }" role="img" :aria-label="`Health: ${Math.ceil(player.health)} of ${player.maxHealth}`" :title="`Health: ${Math.ceil(player.health)} / ${player.maxHealth}`"><img :src="`${baseUrl}game/sprites/hud/heart/full.png`" alt=""><span>{{ Math.ceil(player.health) }}</span></span><span class="vital" :class="{ low: player.food <= 5 }" role="img" :aria-label="`Hunger: ${player.food} of 20`" :title="`Hunger: ${player.food} / 20`"><img :src="`${baseUrl}game/sprites/hud/food_full.png`" alt=""><span>{{ player.food }}</span></span></div>
</template>
<script setup>
const baseUrl = import.meta.env.BASE_URL || '/';
defineProps({ player: { type: Object, required: true } });
</script>
<style scoped>
.player-vitals { display: inline-flex; align-items: center; gap: var(--gap-sm); font-size: var(--control-label-size); font-variant-numeric: tabular-nums; white-space: nowrap; }
.vital { display: inline-flex; align-items: center; gap: var(--gap-xs); }
.vital img { width: var(--vital-icon-size); height: var(--vital-icon-size); object-fit: contain; }
.low { color: var(--error); }
</style>
