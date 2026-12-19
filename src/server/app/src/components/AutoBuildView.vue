<template>
	<section class="build-view" aria-labelledby="auto-build-heading">
		<header class="build-header">
			<div>
				<h1 id="auto-build-heading">Auto Build</h1>
				<p v-if="startHint" class="muted">{{ startHint }}</p>
			</div>
			<button v-if="active" class="inv-btn inv-btn-danger" type="button" :disabled="busy || !canStop" @click="$emit('stop')">Stop build</button>
			<button v-else class="inv-btn inv-btn-positive" type="button" :disabled="busy || saving || !canStart" @click="$emit('start')">Start build</button>
		</header>

		<div class="build-layout">
			<div class="build-main">
				<section class="build-panel">
					<div class="build-progress">
						<strong role="status">{{ run.status === 'Idle' || !run.status ? 'Ready' : run.status }}</strong>
						<span>{{ run.completed || 0 }} / {{ run.total || 0 }} blocks</span>
						<progress aria-label="Verified blocks" :value="run.completed || 0" :max="Math.max(1, run.total || 0)"></progress>
					</div>
					<p v-if="run.missingItem" class="build-status">Needs {{ run.missingCount }} × {{ itemName(run.missingItem) }} · {{ supplyPhase }}</p>
					<p v-if="target" class="build-status">Target {{ coords(target) }}</p>
					<p v-if="run.containers?.total" class="build-status">Container slots {{ run.containers.total - run.containers.remaining }} / {{ run.containers.total }}</p>
					<p v-if="supply.error" class="build-error" role="alert">{{ supply.error }}</p>
				</section>

				<section v-if="state.player" class="build-panel">
					<h2>Build area</h2>
					<canvas ref="map" width="720" height="360" role="img" aria-label="Top-down view of your position, build target, storage and current walking route"></canvas>
					<div class="map-legend">
						<span><i class="player-key"></i> Player</span>
						<span><i class="target-key"></i> Target</span>
						<span><i class="storage-key"></i> Storage</span>
						<span><i class="route-key"></i> Route</span>
					</div>
					<p v-if="supply.container" class="build-status">{{ supply.container.name }} at {{ coords(supply.container) }}</p>
				</section>

				<section class="build-panel">
					<h2>Live steps</h2>
					<ol v-if="steps.length" class="build-steps" aria-label="Build steps">
						<li v-for="(step, index) in steps" :key="step.at + ':' + index">
							<time>{{ new Date(step.at).toLocaleTimeString() }}</time>
							<span>{{ step.text }}</span>
						</li>
					</ol>
					<p v-else class="muted">Steps appear when a build starts.</p>
				</section>
			</div>

			<fieldset class="build-panel build-settings" :disabled="active || busy || saving">
				<legend>Build settings</legend>
				<label v-for="option in options" :key="option.key">
					<input type="checkbox" :checked="settings[option.key]" @change="$emit('setting', option.key, $event.target.checked)">
					<span>{{ option.label }}</span>
				</label>
				<label v-if="settings.autoBuildBuyAuction" class="price-setting">
					<span>Maximum price per auction purchase</span>
					<input type="number" min="0" step="1" :value="settings.autoBuildMaxAuctionPrice"
						@change="$emit('setting', 'autoBuildMaxAuctionPrice', $event.target.valueAsNumber)">
					<small class="muted">DonutSMP only. Set to 0 to disable purchases.</small>
				</label>
			</fieldset>
		</div>
	</section>
</template>

<script setup>
import { computed, useTemplateRef, watchPostEffect } from 'vue';

const props = defineProps({
	run: { type: Object, default: () => ({}) },
	supply: { type: Object, default: () => ({}) },
	state: { type: Object, required: true },
	settings: { type: Object, required: true },
	active: Boolean,
	canStart: Boolean,
	canStop: Boolean,
	busy: Boolean,
	saving: Boolean,
	startHint: String
});
defineEmits(['start', 'stop', 'setting']);

const options = [
	{ key: 'autoBuildSkipWater', label: 'Skip water' },
	{ key: 'autoBuildSkipLava', label: 'Skip lava' },
	{ key: 'autoBuildAllowGive', label: 'Allow /give in multiplayer' },
	{ key: 'autoBuildCollectChests', label: 'Collect materials from nearby storage' },
	{ key: 'autoBuildCollectOrders', label: 'Collect delivered DonutSMP orders' },
	{ key: 'autoBuildBuyAuction', label: 'Buy materials from DonutSMP auctions' },
	{ key: 'autoBuildStashInventory', label: 'Store spare items when inventory is full' },
	{ key: 'autoBuildFillContainers', label: 'Fill containers from the schematic' }
];
const phaseLabels = {
	materials: 'Waiting for materials', 'container-walking': 'Walking to storage', 'container-opening': 'Opening storage',
	'container-stashed': 'Stored spare items', 'container-collected': 'Collected materials', 'container-unavailable': 'Storage unavailable',
	'orders-opening': 'Opening orders', 'orders-taking': 'Collecting delivered items', auction: 'Searching auctions'
};
const supplyPhase = computed(() => phaseLabels[props.supply.phase] || 'Waiting for materials');
const target = computed(() => props.run.containers?.target || props.run.target);
const steps = computed(() => [...(props.run.steps || []), ...(props.supply.steps || [])].sort((a, b) => b.at - a.at).slice(0, 60));
const map = useTemplateRef('map');
const coords = point => [point.x, point.y, point.z].map(value => Math.floor(value)).join(', ');
const itemName = id => id.replace(/^minecraft:/, '').replaceAll('_', ' ');
const colors = { background: '#12191e', grid: '#26333c', player: '#73bdff', target: '#9de191', storage: '#debd80', route: '#b2a1ff' };

watchPostEffect(() => {
	const canvas = map.value;
	const player = props.state.player;
	if (!canvas || !Number.isFinite(player?.x) || !Number.isFinite(player?.z)) return;
	const context = canvas.getContext('2d');
	if (!context) return;
	const route = props.supply.activeContainerPath || [];
	const focusedStorage = props.supply.container;
	const objective = target.value;
	const bounds = props.run.buildBounds;
	const storage = (props.state.nearbyContainers || []).filter(point => Math.hypot(point.x - player.x, point.z - player.z) < 26);
	const extent = [player, ...route, ...storage, focusedStorage, objective, ...(bounds ? [
		{ x: bounds.minX, z: bounds.minZ }, { x: bounds.maxX + 1, z: bounds.maxZ + 1 }
	] : [])].filter(point => Number.isFinite(point?.x) && Number.isFinite(point?.z));
	const minX = Math.min(player.x - 6, ...extent.map(point => point.x)) - 2;
	const maxX = Math.max(player.x + 6, ...extent.map(point => point.x)) + 2;
	const minZ = Math.min(player.z - 6, ...extent.map(point => point.z)) - 2;
	const maxZ = Math.max(player.z + 6, ...extent.map(point => point.z)) + 2;
	const scale = Math.min(canvas.width / (maxX - minX), canvas.height / (maxZ - minZ));
	const x = value => canvas.width / 2 + (value - (minX + maxX) / 2) * scale;
	const z = value => canvas.height / 2 + (value - (minZ + maxZ) / 2) * scale;
	context.fillStyle = colors.background;
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.strokeStyle = colors.grid;
	context.lineWidth = 1;
	const grid = Math.max(1, Math.ceil(18 / scale));
	context.beginPath();
	for (let i = x(Math.ceil(minX / grid) * grid) % (grid * scale); i < canvas.width; i += grid * scale) {
		context.moveTo(i, 0); context.lineTo(i, canvas.height);
	}
	for (let i = z(Math.ceil(minZ / grid) * grid) % (grid * scale); i < canvas.height; i += grid * scale) {
		context.moveTo(0, i); context.lineTo(canvas.width, i);
	}
	context.stroke();
	if (bounds) {
		const width = (bounds.maxX - bounds.minX + 1) * scale;
		const height = (bounds.maxZ - bounds.minZ + 1) * scale;
		context.fillStyle = '#9de19118';
		context.strokeStyle = '#9de19180';
		context.fillRect(x(bounds.minX), z(bounds.minZ), width, height);
		context.strokeRect(x(bounds.minX), z(bounds.minZ), width, height);
	}
	if (route.length) {
		context.beginPath();
		context.strokeStyle = colors.route;
		context.lineWidth = 3;
		context.moveTo(x(player.x), z(player.z));
		for (const point of route) context.lineTo(x(point.x), z(point.z));
		context.stroke();
	}
	function marker(point, color, size, center = 0.5) {
		context.fillStyle = color;
		context.fillRect(x(point.x + center) - size / 2, z(point.z + center) - size / 2, size, size);
	}
	for (const point of storage) marker(point, colors.storage, point.key === focusedStorage?.key ? 15 : 8);
	if (objective) marker(objective, colors.target, 13);
	marker(player, colors.player, 11, 0);
});
</script>

<style scoped>
.build-view { width: min(100%, 1100px); margin-inline: auto; padding: clamp(12px, 3vw, 28px); }
.build-header, .build-progress, .map-legend { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.build-header { margin-block-end: 18px; }
h1, h2, p { margin: 0; }
h2 { font-size: 1rem; margin-block-end: 10px; }
.build-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(225px, .45fr); gap: 14px; align-items: start; }
.build-main { display: grid; min-width: 0; gap: 14px; }
.build-panel { min-inline-size: 0; border: 1px solid #34414a; background: #182128; padding: 14px; border-radius: 9px; }
progress { width: 100%; accent-color: #9de191; }
.build-status, .build-error { margin-block-start: 8px; }
.build-error { color: #ffa99d; }
canvas { width: 100%; height: auto; display: block; border-radius: 5px; }
.map-legend { justify-content: flex-start; margin-block-start: 10px; font-size: .84rem; }
.map-legend span { display: inline-flex; align-items: center; gap: 5px; }
.map-legend i { width: 8px; height: 8px; border-radius: 2px; }
.player-key { background: #73bdff; }
.target-key { background: #9de191; }
.storage-key { background: #debd80; }
.route-key { background: #b2a1ff; }
.build-steps { max-height: 260px; overflow: auto; list-style: none; margin: 0; padding: 0; }
.build-steps li { display: grid; grid-template-columns: auto 1fr; gap: 10px; padding-block: 6px; }
.build-steps li + li { border-top: 1px solid #34414a; }
.build-steps time { color: #aabac5; font-variant-numeric: tabular-nums; font-size: .83rem; }
.build-settings { display: grid; gap: 13px; }
.build-settings legend { font-weight: 650; }
.build-settings label { display: flex; align-items: start; gap: 7px; }
.build-settings label.price-setting { display: grid; }
.price-setting input { width: 100%; }
@media (max-width: 800px) { .build-layout { grid-template-columns: 1fr; } }
</style>
