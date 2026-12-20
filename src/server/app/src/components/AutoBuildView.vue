<template>
	<section class="build-view" aria-labelledby="auto-build-heading">
		<header class="build-header">
			<div>
				<h1 id="auto-build-heading">Auto Build</h1>
				<p v-if="startHint" class="muted">{{ startHint }}</p>
			</div>
			<div class="build-actions">
				<template v-if="active">
					<button v-if="run.missingItem && (run.paused || supply.paused)" class="inv-btn" type="button"
						:disabled="busy || !canStop" @click="$emit('skip-material')">Skip current material</button>
					<button v-if="!supply.inspecting" :class="paused ? 'inv-btn-positive' : ''" class="inv-btn" type="button"
						:disabled="busy || saving || !canStop" @click="$emit(paused ? 'resume' : 'pause')">{{ paused ? 'Resume build' : 'Pause build' }}</button>
					<button class="inv-btn inv-btn-danger" type="button" :disabled="busy || !canStop" @click="$emit('stop')">{{ supply.inspecting ? 'Stop checking' : 'Stop build' }}</button>
				</template>
				<button v-else class="inv-btn inv-btn-positive" type="button" :disabled="busy || saving || !canStart" @click="$emit('start')">Start build</button>
			</div>
		</header>

		<div class="build-layout">
			<div class="build-main">
				<section class="build-panel">
					<div class="build-progress">
						<strong role="status">{{ supply.inspecting ? supplyPhase : run.status === 'Idle' || !run.status ? 'Ready' : run.status }}</strong>
						<span>{{ run.completed || 0 }} / {{ run.total || 0 }} blocks</span>
						<progress aria-label="Verified blocks" :value="run.completed || 0" :max="Math.max(1, run.total || 0)"></progress>
					</div>
					<p v-if="run.missingItem" class="build-status">Needs {{ run.missingCount }} × {{ itemName(run.missingItem) }} · {{ supplyPhase }}</p>
					<p v-if="target" class="build-status">Target {{ coords(target) }}</p>
					<p v-if="run.skippedBlocks || run.skippedContainerSlots" class="build-status">Skipped {{ run.skippedBlocks || 0 }} blocks and {{ run.skippedContainerSlots || 0 }} container slots due to missing materials.</p>
					<p v-if="run.containers?.total" class="build-status">Container slots {{ run.containers.total - run.containers.remaining - (run.skippedContainerSlots || 0) }} / {{ run.containers.total }}</p>
					<p v-if="supply.error" class="build-error" role="alert">{{ supply.error }}</p>
				</section>

				<SellContainersPanel v-if="state.player" :open="containersOpen" :supported="Boolean(state.capabilities?.nearbyContainers)"
					show-selection-list :selection-disabled="saving" :build-target="target" :containers="containers" :player="state.player" :icons="state.icons || {}" :radius="48"
					:refreshing="supply.inspecting" :can-refresh="canStart && !active && !busy && !saving"
					:active-key="supply.activeContainerKey" :active-path="supply.activeContainerPath"
					:error="supply.error"
					@update:open="containersOpen = $event" @update:containers="updateContainers" @refresh="$emit('inspect', $event)" />
				<p v-if="settings.autoBuildCollectChests && !containers.some(entry => entry.enabled)" class="muted build-hint">
				Select a nearby chest or barrel above to let Auto Build collect materials from it. New containers start ignored.
				</p>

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

			<aside class="build-side">


				<section class="build-panel">
					<h2>Build settings</h2>
					<p v-if="active && !supply.inspecting" class="muted build-hint">Block options update when you resume the build.</p>
					<fieldset class="build-settings" :disabled="saving">
						<label v-for="option in options" :key="option.key">
							<input type="checkbox" :checked="settings[option.key]" @change="$emit('setting', option.key, $event.target.checked)">
							<span>{{ option.label }}</span>
						</label>
						<label class="missing-policy">
							<span>When materials are missing</span>
							<select :value="settings.autoBuildMissingMaterials" @change="$emit('setting', 'autoBuildMissingMaterials', $event.target.value)">
								<option value="pause">Pause build</option>
								<option value="skip">Skip affected blocks and slots</option>
							</select>
						</label>
					</fieldset>
				</section>

				<section class="build-panel">
					<h2>Auction rules</h2>
					<p class="muted build-hint">Auto Build only buys listed materials. Each cap is the total price for one purchase.</p>
					<ul v-if="rules.length" class="auction-rules" aria-label="Material auction rules">
						<li v-for="rule in rules" :key="rule.itemId">
							<div><strong>{{ itemName(rule.itemId) }}</strong><small>Prefer {{ rule.preferredQuantity }} · {{ rule.maxPrice ? '$' + rule.maxPrice.toLocaleString() + ' max' : 'Disabled' }}</small></div>
							<button class="inv-btn inv-btn-sm" type="button" :disabled="saving" @click="editRule(rule)" :aria-label="'Edit ' + itemName(rule.itemId)">Edit</button>
							<button class="inv-btn inv-btn-sm" type="button" :disabled="saving" @click="$emit('setting', 'autoBuildAuctionRules', rules.filter(item => item !== rule))" :aria-label="'Remove ' + itemName(rule.itemId)">Remove</button>
						</li>
					</ul>
					<button v-if="!draft" class="inv-btn inv-btn-sm" type="button" :disabled="saving" @click="editRule()">Add material</button>
					<form v-else class="rule-editor" @submit.prevent="saveRule">
						<label>Material ID <input v-model.trim="draft.itemId" placeholder="minecraft:obsidian" required></label>
						<label>Preferred quantity <input v-model.number="draft.preferredQuantity" type="number" min="1" max="99" step="1" required></label>
						<label>Maximum total price <input v-model.number="draft.maxPrice" type="number" min="0" max="9007199254740991" step="1" required></label>
						<p v-if="ruleError" role="alert" class="build-error">{{ ruleError }}</p>
						<div class="build-actions">
							<button class="inv-btn inv-btn-positive" type="submit" :disabled="saving">Save rule</button>
							<button class="inv-btn" type="button" @click="draft = null">Cancel</button>
						</div>
					</form>
				</section>
			</aside>
		</div>
	</section>
</template>

<script setup>
import { computed, ref } from 'vue';
import SellContainersPanel from './SellContainersPanel.vue';
import { mergeNearbyContainers } from '../../../shared/containers.js';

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
const emit = defineEmits(['start', 'pause', 'resume', 'stop', 'skip-material', 'inspect', 'setting']);
const paused = computed(() => props.run.paused || props.supply.paused);
const containersOpen = ref(true);
const containers = computed(() => {
	const tracked = new Map((props.settings.autoBuildContainers || []).map(entry => [entry.key, entry]));
	for (const entry of props.supply.containers || []) {
		const saved = tracked.get(entry.key);
		if (saved) tracked.set(entry.key, { ...entry, enabled: saved.enabled, label: saved.label });
	}
	const nearby = (props.state.nearbyContainers || []).filter(entry => ['chest', 'barrel'].includes(entry.kind));
	return mergeNearbyContainers(tracked, nearby, { radius: 48 });
});

function updateContainers(patches) {
	const tracked = new Map((props.settings.autoBuildContainers || []).map(entry => [entry.key, entry]));
	for (const patch of patches) tracked.set(patch.key, { ...tracked.get(patch.key), ...patch });
	emit('setting', 'autoBuildContainers', [...tracked.values()]);
}

const rules = computed(() => props.settings.autoBuildAuctionRules || []);
const draft = ref(null);
const ruleError = ref('');
function editRule(rule) {
	ruleError.value = '';
	draft.value = rule ? { ...rule, originalId: rule.itemId } : {
		itemId: props.run.missingItem || '', preferredQuantity: 64, maxPrice: 0
	};
}
function saveRule() {
	const { originalId, preferredQuantity, maxPrice } = draft.value;
	const input = draft.value.itemId.toLowerCase();
	const itemId = input.includes(':') ? input : 'minecraft:' + input;
	if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(itemId) || rules.value.some(rule => rule.itemId === itemId && itemId !== originalId)) {
		ruleError.value = 'Enter a unique Minecraft item ID.';
		return;
	}
	if (!Number.isInteger(preferredQuantity) || preferredQuantity < 1 || preferredQuantity > 99 || !Number.isSafeInteger(maxPrice) || maxPrice < 0) {
		ruleError.value = 'Use a whole quantity from 1 to 99 and a nonnegative whole price.';
		return;
	}
	emit('setting', 'autoBuildAuctionRules', [...rules.value.filter(rule => rule.itemId !== originalId), { itemId, preferredQuantity, maxPrice }]);
	draft.value = null;
}

const options = [
	{ key: 'autoBuildSkipWater', label: 'Skip water' },
	{ key: 'autoBuildSkipLava', label: 'Skip lava' },
	{ key: 'autoBuildAllowGive', label: 'Use /give commands' },
	{ key: 'autoBuildCollectChests', label: 'Collect materials from nearby storage' },
	{ key: 'autoBuildCollectOrders', label: 'Collect delivered DonutSMP orders' },
	{ key: 'autoBuildBuyAuction', label: 'Buy materials from DonutSMP auctions' },
	{ key: 'autoBuildStashInventory', label: 'Store spare items when inventory is full' },
	{ key: 'autoBuildFillContainers', label: 'Fill containers from the schematic' },
];
const phaseLabels = {
	materials: 'Waiting for materials', 'materials-paused': 'Paused for missing materials', 'container-walking': 'Walking to storage', 'container-opening': 'Opening storage',
	'container-checking': 'Checking selected storage', 'container-stashed': 'Stored spare items', 'container-collected': 'Collected materials', 'container-unavailable': 'Storage unavailable',
	'orders-opening': 'Opening orders', 'orders-taking': 'Collecting delivered items', auction: 'Searching auctions'
};
const supplyPhase = computed(() => phaseLabels[props.supply.phase] || 'Waiting for materials');
const target = computed(() => props.run.containers?.target || props.run.target);
const steps = computed(() => [...(props.run.steps || []), ...(props.supply.steps || [])].sort((a, b) => b.at - a.at).slice(0, 60));
const coords = point => [point.x, point.y, point.z].map(value => Math.floor(value)).join(', ');
const itemName = id => id.replace(/^minecraft:/, '').replaceAll('_', ' ');
</script>

<style scoped>
.build-view { width: min(100%, 1100px); margin-inline: auto; padding: clamp(12px, 3vw, 28px); }
.build-header, .build-progress { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.build-header { margin-block-end: 18px; }
h1, h2, p { margin: 0; }
h2 { font-size: 1rem; margin-block-end: 10px; }
.build-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(305px, .85fr); gap: 14px; align-items: start; }
.build-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.build-main, .build-side { display: grid; min-width: 0; gap: 14px; }
.build-panel { min-inline-size: 0; border: 1px solid #34414a; background: #182128; padding: 14px; border-radius: 9px; }
progress { width: 100%; accent-color: #9de191; }
.build-status, .build-error { margin-block-start: 8px; }
.build-error { color: #ffa99d; }
.build-steps { max-height: 260px; overflow: auto; list-style: none; margin: 0; padding: 0; }
.build-steps li { display: grid; grid-template-columns: auto 1fr; gap: 10px; padding-block: 6px; }
.build-steps li + li { border-top: 1px solid #34414a; }
.build-steps time { color: #aabac5; font-variant-numeric: tabular-nums; font-size: .83rem; }
.build-settings { display: grid; gap: 10px; border: 0; padding: 0; margin: 0; }
.build-hint { margin-bottom: 12px; }
.auction-rules { list-style: none; display: grid; gap: 8px; padding: 0; margin: 0 0 10px; }
.auction-rules li { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding-block: 7px; border-bottom: 1px solid #34414a; }
.auction-rules li > div { flex: 1; min-width: 105px; display: grid; }
.auction-rules small { color: #aabac5; }
.rule-editor, .rule-editor label { display: grid; gap: 8px; }
.build-settings label.missing-policy { display: grid; }
.build-settings label { display: flex; align-items: start; gap: 7px; }
@media (max-width: 800px) { .build-layout { grid-template-columns: 1fr; } }
</style>
