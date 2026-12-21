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

				<section class="build-panel materials-panel">
					<div class="materials-head">
						<h2>Materials</h2>
						<label v-if="layers.length" class="materials-scope">
							<span>Scope</span>
							<select v-model="layerView" aria-label="Material scope">
								<option value="total">Entire build</option>
								<option v-for="layer in layers" :key="layer.y" :value="String(layer.y)">Layer Y={{ layer.y }}</option>
							</select>
						</label>
					</div>
					<p v-if="!materials" class="muted">Required materials appear here when a build starts.</p>
					<template v-else>
						<p v-if="active && ignoreItems.length" class="muted build-hint">Ignored materials are skipped when the build resumes.</p>
						<ul class="materials-list" aria-label="Required materials">
							<li v-for="material in shownMaterials" :key="material.itemId">
								<div class="material-info">
									<strong>{{ itemName(material.itemId) }}</strong>
									<small>
										<span>{{ material.count }} needed</span>
										<span class="material-available" :class="availabilityClass(material)" :title="availabilityTitle(material)">{{ availabilityText(material) }}</span>
									</small>
								</div>
								<label class="material-toggle">
									<input type="checkbox" :checked="isIgnored(material.itemId)" :disabled="saving"
										@change="toggleIgnore(material.itemId, $event.target.checked)">
									<span>Ignore</span>
								</label>
								<label class="material-toggle" :title="settings.autoBuildBuyAuction ? '' : 'Requires the Buy materials from DonutSMP auctions option'">
									<input type="checkbox" :checked="!excluded('buy', material.itemId)" :disabled="saving || !settings.autoBuildBuyAuction"
										@change="toggleExclusion('buy', material.itemId, $event.target.checked)">
									<span>Buy</span>
								</label>
								<label class="material-toggle" :title="settings.autoBuildCollectOrders ? '' : 'Requires the Collect delivered DonutSMP orders option'">
									<input type="checkbox" :checked="!excluded('orders', material.itemId)" :disabled="saving || !settings.autoBuildCollectOrders"
										@change="toggleExclusion('orders', material.itemId, $event.target.checked)">
									<span>Collect orders</span>
								</label>
							</li>
						</ul>
						<p v-if="!shownMaterials.length" class="muted">No materials on this layer.</p>
					</template>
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
					<div class="build-log-header">
						<h2>Live steps</h2>
						<select v-model="stepFilter" aria-label="Filter build steps">
							<option value="">All steps</option>
							<option value="planning">Queue and decisions</option>
							<option value="issues">Deferred and skipped</option>
							<option value="supply">Material collection</option>
						</select>
					</div>
					<ol v-if="steps.length" class="build-steps" aria-label="Build steps">
						<li v-for="(step, index) in steps" :key="step.at + ':' + index">
							<time>{{ new Date(step.at).toLocaleTimeString() }}</time>
							<div>
								<span v-if="stepLabels[step.kind]" class="build-log-label">{{ stepLabels[step.kind] }}</span>
								<span>{{ step.text }}</span>
								<div v-if="step.attempt" class="muted">Attempt {{ step.attempt }}</div>
								<details v-if="step.kind === 'queue' && step.materials?.length">
									<summary>Queued materials and positions</summary>
									<p>{{ step.materials.map(entry => entry.count + ' × ' + itemName(entry.itemId)).join(', ') }}</p>
									<p v-for="entry in step.preview" :key="coords(entry)">{{ itemName(entry.itemId) }} · {{ coords(entry) }}</p>
									<p v-if="step.remaining > step.preview.length" class="muted">{{ step.remaining - step.preview.length }} more positions</p>
								</details>
							</div>
						</li>
					</ol>
					<p v-else class="muted">{{ stepFilter ? 'No recent steps match this filter.' : 'Steps appear when a build starts.' }}</p>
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
						<label>
							<input type="checkbox" :checked="settings.autoBuildMissingMaterials === 'skip'"
								@change="$emit('setting', 'autoBuildMissingMaterials', $event.target.checked ? 'skip' : 'pause')">
							<span>Auto-skip missing items and continue building</span>
						</label>
						<label>
							Group same blocks within (blocks)
							<input type="number" min="1" max="32" step="0.25" :value="settings.autoBuildGroupingRadius ?? 5"
								@change="$event.target.validity.valid && $emit('setting', 'autoBuildGroupingRadius', $event.target.valueAsNumber)">
						</label>
						<label>
							Maximum walk between placements to keep the material (blocks)
							<input type="number" min="0" max="64" step="0.25" :value="settings.autoBuildMaxWalkBetweenPlacements ?? 3"
								@change="$event.target.validity.valid && $emit('setting', 'autoBuildMaxWalkBetweenPlacements', $event.target.valueAsNumber)">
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
import { computed, ref, watch } from 'vue';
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

const materials = computed(() => props.run.materials || null);
const layers = computed(() => props.run.materials?.layers || []);
const layerView = ref('total');
watch(layers, list => {
	if (layerView.value !== 'total' && !list.some(entry => String(entry.y) === layerView.value)) layerView.value = 'total';
});
const shownMaterials = computed(() => {
	if (!materials.value) return [];
	if (layerView.value === 'total') return materials.value.total || [];
	return (materials.value.layers || []).find(entry => String(entry.y) === layerView.value)?.materials || [];
});
const ignoreItems = computed(() => props.settings.autoBuildIgnoreItems || []);
function inventoryCount(itemId) {
	return (props.state.inventory || []).filter(item => item.index >= 0 && item.index < 36 && item.itemId === itemId)
		.reduce((sum, item) => sum + item.count, 0);
}
function storageCount(itemId) {
	return (props.settings.autoBuildContainers || []).filter(entry => entry.scanned && Array.isArray(entry.items))
		.flatMap(entry => entry.items).filter(item => item.itemId === itemId)
		.reduce((sum, item) => sum + item.count, 0);
}
function availability(material) {
	const inventory = inventoryCount(material.itemId);
	const storage = storageCount(material.itemId);
	return { inventory, storage, total: inventory + storage };
}
function availabilityClass(material) {
	const { total } = availability(material);
	if (total >= material.count) return 'ok';
	return total > 0 ? 'partial' : 'missing';
}
function availabilityText(material) {
	return availability(material).total + ' available';
}
function availabilityTitle(material) {
	const { inventory, storage } = availability(material);
	return 'Inventory: ' + inventory + ' · Storage: ' + storage;
}
function isIgnored(itemId) { return ignoreItems.value.includes(itemId); }
function toggleIgnore(itemId, checked) {
	emit('setting', 'autoBuildIgnoreItems', checked ? [...ignoreItems.value, itemId] : ignoreItems.value.filter(id => id !== itemId));
}
const exclusionKeys = { buy: 'autoBuildExcludeBuyItems', orders: 'autoBuildExcludeOrderItems' };
function excluded(kind, itemId) { return (props.settings[exclusionKeys[kind]] || []).includes(itemId); }
function toggleExclusion(kind, itemId, checked) {
	const key = exclusionKeys[kind];
	const list = props.settings[key] || [];
	emit('setting', key, checked ? list.filter(id => id !== itemId) : [...list, itemId]);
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
	{ key: 'autoBuildStrictLayers', label: 'Wait for lower layers to resolve before advancing' },
	{ key: 'autoBuildRemoveWrong', label: 'Remove incorrect blocks in schematic positions' },
	{ key: 'autoBuildRemoveExtra', label: 'Remove extra blocks where the schematic specifies air' },
	{ key: 'autoBuildAutoTool', label: 'Select the best mining tool automatically' },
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
const stepFilter = ref('');
const stepLabels = { queue: 'Queue', select: 'Selected', placement: 'Placed', defer: 'Deferred', skip: 'Skipped', supply: 'Supply', support: 'Support' };
const stepKinds = { planning: ['queue', 'select', 'support'], issues: ['defer', 'skip'], supply: ['supply'] };
const steps = computed(() => [
	...(props.run.steps || []),
	...(props.supply.steps || []).map(step => ({ ...step, kind: 'supply' }))
].filter(step => !stepFilter.value || stepKinds[stepFilter.value].includes(step.kind))
	.sort((a, b) => b.at - a.at));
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
.build-log-header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.build-log-label { color: #aabac5; font-size: .8rem; margin-inline-end: .5rem; }
.build-steps details { margin-block-start: 4px; }
.build-steps details p { margin-block: 4px; }
.build-settings { display: grid; gap: 10px; border: 0; padding: 0; margin: 0; }
.build-hint { margin-bottom: 12px; }
.auction-rules { list-style: none; display: grid; gap: 8px; padding: 0; margin: 0 0 10px; }
.auction-rules li { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding-block: 7px; border-bottom: 1px solid #34414a; }
.auction-rules li > div { flex: 1; min-width: 105px; display: grid; }
.auction-rules small { color: #aabac5; }
.rule-editor, .rule-editor label { display: grid; gap: 8px; }
.build-settings label { display: flex; align-items: start; gap: 7px; }
.materials-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.materials-head h2 { margin-block-end: 0; }
.materials-scope { display: flex; align-items: center; gap: 6px; color: #aabac5; font-size: .85rem; }
.materials-scope select { background: #10161b; color: inherit; border: 1px solid #34414a; border-radius: 6px; padding: 3px 6px; }
.materials-list { list-style: none; margin: 10px 0 0; padding: 0; display: grid; max-height: 360px; overflow: auto; }
.materials-list li { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-block: 7px; }
.materials-list li + li { border-top: 1px solid #34414a; }
.material-info { flex: 1; min-width: 150px; display: grid; gap: 2px; }
.material-info small { color: #aabac5; display: flex; gap: 10px; flex-wrap: wrap; }
.material-available.ok { color: #9de191; }
.material-available.partial { color: #e8c17a; }
.material-available.missing { color: #ffa99d; }
.material-toggle { display: flex; align-items: center; gap: 5px; font-size: .85rem; color: #aabac5; white-space: nowrap; }
.material-toggle input:disabled + span { opacity: .5; }
@media (max-width: 800px) { .build-layout { grid-template-columns: 1fr; } }
</style>
