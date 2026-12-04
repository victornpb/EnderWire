<template>
	<ul class="saved-search-list" :class="{ full, compact }">
		<li v-for="(entry, index) in entries" :key="entry.id || entry.query" :data-bookmark-id="reorderable ? entry.id : undefined" :class="{ 'drag-target': drag.target === entry.id && drag.source !== entry.id, editing: editor.id === entry.id }">
			<button v-if="reorderable" class="text-button saved-action reorder-handle" type="button" :aria-label="'Reorder bookmark for ' + displayName(entry)" title="Drag or use the Up and Down arrow keys to reorder" @pointerdown="startDrag(entry.id, $event)" @pointermove="moveDrag" @pointerup="finishDrag" @pointercancel="cancelDrag" @lostpointercapture="cancelDrag" @keydown.up.prevent="moveWithKeys(index, -1)" @keydown.down.prevent="moveWithKeys(index, 1)"><UiIcon name="grip" /></button>
			<button class="recent-search" type="button" :aria-label="group.openLabel + displayName(entry)" :aria-describedby="descriptionId + '-' + index" :title="compact ? displayName(entry) : undefined" :disabled="!enabled" @click="$emit('open', entry)">
				<span class="item-slot recent-slot" aria-hidden="true">
					<img v-if="entry.icon" :src="entry.icon" alt="">
					<UiIcon v-else name="inventory" />
					<span v-if="entry.filters.quantity !== ''" class="recent-count">{{ entry.filters.quantity }}</span>
				</span>
				<span class="recent-details">
					<strong>{{ displayName(entry) }}</strong>
					<span :id="descriptionId + '-' + index" class="recent-filters" :class="{ 'sr-only': compact }">
						<span v-if="entry.filters.itemType && entry.filters.itemType.name.toLowerCase() !== entry.query.toLowerCase()">{{ entry.filters.itemType.name }}</span>
						<span v-if="entry.filters.quantity !== ''" class="sr-only">Qty {{ entry.filters.quantity }}</span>
						<span v-if="entry.filters.shulkers">Exclude shulkers</span>
						<span v-for="enchantment in entry.filters.enchantments" :key="enchantment">{{ enchantment }}</span>
						<template v-for="column in rangeColumns" :key="column.id">
							<span v-if="entry.filters.ranges[column.id].min !== '' || entry.filters.ranges[column.id].max !== ''" :title="column.range.label"><span class="sr-only">{{ column.label }} </span><AuctionRangeValue :range="entry.filters.ranges[column.id]" :format="column.range" /></span>
						</template>
					</span>
				</span>
			</button>
			<button v-if="bookmarkable" class="text-button saved-action" type="button" :aria-label="'Bookmark recent search for ' + entry.query" :title="'Bookmark recent search for ' + entry.query" @click="$emit('bookmark', entry)"><UiIcon name="bookmark" /></button>
			<button v-if="reorderable" class="text-button saved-action edit-bookmark" type="button" :aria-label="'Edit label for ' + displayName(entry)" title="Edit bookmark label" @click="startEdit(entry, $event)"><UiIcon name="edit" /></button>
			<button class="text-button saved-action recent-remove" type="button" :aria-label="group.removeLabel + displayName(entry)" :title="group.removeLabel + displayName(entry)" @click="$emit('remove', entry)"><UiIcon name="close" /></button>
			<form v-if="editor.id === entry.id" class="bookmark-label-editor" @submit.prevent="finishEdit($event, true)" @keydown.esc.stop.prevent="finishEdit($event, false)">
				<label>Bookmark label <input v-model="editor.label" :maxlength="auctionBookmarkLabelLimit" :placeholder="entry.query" autocomplete="off"></label>
				<button class="text-button" type="button" @click="finishEdit($event, false)">Cancel</button>
				<button class="game-button" type="submit">Save label</button>
			</form>
		</li>
	</ul>
</template>

<script setup>
import { nextTick, reactive, useId } from 'vue';
import { auctionBookmarkLabelLimit } from '../../../shared/market.js';
import AuctionRangeValue from './AuctionRangeValue.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps({ entries: { type: Array, required: true }, group: { type: Object, required: true }, rangeColumns: { type: Array, required: true }, enabled: Boolean, full: Boolean, compact: Boolean, bookmarkable: Boolean, reorderable: Boolean });
const emit = defineEmits(['open', 'remove', 'bookmark', 'move', 'label']);
const descriptionId = useId();
const drag = reactive({ pointerId: null, source: '', target: '' });
const editor = reactive({ id: null, label: '' });

function displayName(entry) {
	return entry.label || entry.query;
}

async function startEdit(entry, event) {
	const row = event.currentTarget.closest('li');
	Object.assign(editor, { id: entry.id, label: entry.label || '' });
	await nextTick();
	row.querySelector('input')?.focus();
}

async function finishEdit(event, save) {
	const row = event.currentTarget.closest('li');
	if (save) emit('label', editor.id, editor.label.trim());
	editor.id = null;
	await nextTick();
	row.querySelector('.edit-bookmark')?.focus();
}

function startDrag(id, event) {
	if (event.button !== 0 || drag.pointerId !== null) return;
	event.currentTarget.setPointerCapture(event.pointerId);
	Object.assign(drag, { pointerId: event.pointerId, source: id, target: id });
}

function moveDrag(event) {
	if (drag.pointerId !== event.pointerId) return;
	const handle = event.currentTarget;
	const row = handle.ownerDocument.elementFromPoint(event.clientX, event.clientY)?.closest('[data-bookmark-id]');
	drag.target = row?.parentElement === handle.closest('ul') ? row.dataset.bookmarkId : '';
}

function finishDrag(event) {
	if (drag.pointerId !== event.pointerId) return;
	moveDrag(event);
	const { source, target } = drag;
	cancelDrag(event);
	if (target && source !== target) emit('move', source, target);
}

function cancelDrag(event) {
	if (drag.pointerId === event.pointerId) Object.assign(drag, { pointerId: null, source: '', target: '' });
}

function moveWithKeys(index, offset) {
	const target = props.entries[index + offset];
	if (target) emit('move', props.entries[index].id, target.id);
}
</script>

<style scoped>
.saved-search-list { display: flex; flex-wrap: wrap; justify-content: var(--saved-search-align, center); gap: var(--gap-sm); list-style: none; padding: 0; margin: 0; }
.saved-search-list.full { display: grid; grid-template-columns: minmax(0, 1fr); }
.saved-search-list li { display: flex; align-items: center; max-width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--market-stripe); }
.saved-search-list li:hover, .saved-search-list li:focus-within { background: var(--market-hover); }
.recent-search { display: flex; flex: 1; align-items: center; gap: var(--gap-sm); min-width: 0; padding: var(--gap-xs) var(--gap-sm) var(--gap-xs) var(--gap-xs); border: 0; background: transparent; text-align: left; overflow-wrap: anywhere; }
.recent-search:hover strong { color: var(--accent); }
.recent-details { display: grid; min-width: 0; gap: var(--gap-xs); }
.recent-slot { position: relative; display: grid; place-items: center; flex: none; width: var(--dock-control); height: var(--dock-control); color: var(--bg); }
.recent-slot img { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; }
.recent-count { position: absolute; right: var(--gap-xs); bottom: 0; color: var(--white); font: var(--font-count); font-size: var(--control-label-size); text-shadow: var(--count-shadow); }
.saved-action { flex: 0 0 var(--dock-control); min-height: var(--dock-control); padding: 0; border-radius: var(--radius-sm); color: var(--muted); }
.saved-action:hover, .saved-action:focus-visible { background: var(--market-hover); color: var(--text); }
.recent-remove { margin-inline-end: var(--gap-xs); }
.reorder-handle { cursor: grab; touch-action: none; }
.reorder-handle:active { cursor: grabbing; }
.saved-search-list li.drag-target { border-color: var(--accent); background: var(--buy-row-hover); }
.saved-search-list li.editing { flex-wrap: wrap; }
.bookmark-label-editor { display: flex; flex: 0 0 100%; align-items: flex-end; flex-wrap: wrap; gap: var(--gap-xs); padding: var(--gap-sm); border-top: 1px solid var(--line); }
.bookmark-label-editor label { display: grid; flex: 1 1 var(--market-field-width); min-width: 0; gap: var(--gap-xs); }
.bookmark-label-editor input, .bookmark-label-editor button { min-height: var(--dock-control); padding: var(--gap-xs) var(--gap-sm); }
.recent-filters { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-sm); color: var(--muted); }
.recent-filters:empty { display: none; }
.compact { gap: var(--gap-xs); }
.compact .recent-search { position: relative; gap: var(--gap-xs); padding: var(--gap-xs); }
.compact .recent-slot { width: var(--market-dense-icon); height: var(--market-dense-icon); }
.compact .recent-count { right: 0; font-size: var(--status-size); }
.compact .recent-details strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.compact .recent-remove { flex-basis: var(--market-dense-icon); min-height: var(--market-dense-icon); margin-inline-end: 0; }
.compact .recent-remove svg { width: 1em; height: 1em; }
</style>
