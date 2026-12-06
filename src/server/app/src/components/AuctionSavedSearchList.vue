<template>
	<ul class="saved-search-list" :class="{ full, compact }">
		<li v-for="(entry, index) in entries" :key="entry.id || entry.query" :data-bookmark-id="reorderable ? entry.id : undefined" :class="{ 'drag-target': drag.target === entry.id && drag.source !== entry.id, editing: editor.id === entry.id }">
			<button v-if="reorderable" class="text-button saved-action reorder-handle" type="button" :aria-label="'Reorder bookmark for ' + displayName(entry)" title="Drag or use the Up and Down arrow keys to reorder" @pointerdown="startDrag(entry.id, $event)" @pointermove="moveDrag" @pointerup="finishDrag" @pointercancel="cancelDrag" @lostpointercapture="cancelDrag" @keydown.up.prevent="moveWithKeys(index, -1)" @keydown.down.prevent="moveWithKeys(index, 1)"><UiIcon name="grip" /></button>
			<button class="recent-search" type="button" :aria-label="group.openLabel + displayName(entry)" :aria-describedby="descriptionId + '-' + index" :title="entryTooltip(entry)" :disabled="!enabled" @click="$emit('open', entry)">
				<span class="recent-slot" aria-hidden="true">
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
			<button v-if="bookmarkable" class="text-button saved-action" type="button" :aria-label="'Bookmark recent search for ' + entry.query" :title="'Bookmark recent search for ' + entry.query" @click="$emit('bookmark', entry)"><UiIcon name="bookmark-plus" /></button>
			<button v-if="reorderable" class="text-button saved-action edit-bookmark" type="button" :aria-label="'Edit label for ' + displayName(entry)" title="Edit bookmark label" @click="startEdit(entry, $event)"><UiIcon name="edit" /></button>
			<button class="text-button saved-action recent-remove" type="button" :aria-label="group.removeLabel + displayName(entry)" :title="group.removeLabel + displayName(entry)" @click="$emit('remove', entry)"><UiIcon name="close" /></button>
			<form v-if="editor.id === entry.id" class="bookmark-label-editor" @submit.prevent="finishEdit($event, true)" @keydown.esc.stop.prevent="finishEdit($event, false)">
				<label>Bookmark label <input v-model="editor.label" :maxlength="auctionBookmarkLabelLimit" :placeholder="entry.query" autocomplete="off"></label>
				<button class="editor-btn editor-cancel" type="button" @click="finishEdit($event, false)">Cancel</button>
				<button class="editor-btn editor-save" type="submit">Save label</button>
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

function formatRangeText(range, format) {
	const prefix = format.prefix || '';
	const suffix = format.suffix || '';
	if (range.min !== '' && range.max !== '') return `${prefix}${range.min}\u2013${prefix}${range.max}${suffix}`;
	if (range.min !== '') return `${format.plus ? '+' : '\u2265'}${prefix}${range.min}${suffix}`;
	return `\u2264${prefix}${range.max}${suffix}`;
}

function entryTooltip(entry) {
	const parts = [displayName(entry)];
	if (entry.filters.itemType && entry.filters.itemType.name.toLowerCase() !== entry.query.toLowerCase()) parts.push(entry.filters.itemType.name);
	if (entry.filters.quantity !== '') parts.push(`Qty ${entry.filters.quantity}`);
	if (entry.filters.shulkers) parts.push('Exclude shulkers');
	for (const enchantment of entry.filters.enchantments) parts.push(enchantment);
	for (const column of props.rangeColumns) {
		const range = entry.filters.ranges[column.id];
		if (range.min !== '' || range.max !== '') parts.push(`${column.label} ${formatRangeText(range, column.range)}`);
	}
	return parts.join(' \u00b7 ');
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
.saved-search-list {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 4px 12px;
	list-style: none;
	padding: 0;
	margin: 0;
}
.saved-search-list.full {
	grid-template-columns: minmax(0, 1fr);
	gap: 2px;
}
.saved-search-list li {
	display: flex;
	align-items: center;
	min-width: 0;
	border: 1px solid transparent;
	border-radius: 5px;
	background: transparent;
}
.saved-search-list:not(.full):not(.compact) li:only-child {
	grid-column: 1 / -1;
	justify-self: center;
	width: min(320px, 100%);
}
.saved-search-list li:hover,
.saved-search-list li:focus-within {
	background: rgb(255 255 255 / 4.5%);
	border-color: color-mix(in srgb, var(--line) 55%, transparent);
}
.recent-search {
	display: flex;
	flex: 1;
	align-items: center;
	gap: 10px;
	min-width: 0;
	padding: 6px 4px 6px 6px;
	border: 0;
	background: transparent;
	text-align: left;
}
.recent-search:hover strong { color: var(--accent); }
.recent-details {
	display: grid;
	min-width: 0;
	gap: 1px;
}
.recent-details strong {
	font-size: 12.5px;
	font-weight: normal;
	color: var(--text);
	line-height: 1.25;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.full .recent-details strong {
	color: var(--white);
}
.recent-slot {
	position: relative;
	display: grid;
	place-items: center;
	flex: none;
	width: 32px;
	height: 32px;
	color: var(--muted);
}
.recent-slot img {
	width: 32px;
	height: 32px;
	object-fit: contain;
	image-rendering: pixelated;
}
.recent-slot :deep(svg) { width: 18px; height: 18px; color: var(--muted); opacity: .55; }
.recent-count {
	position: absolute;
	right: 0;
	bottom: 0;
	color: var(--white);
	font: bold 10px/1 'Game UI', monospace;
	text-shadow: 1px 1px #000, -1px 0 #000, 0 -1px #000, 1px 0 #000, 0 1px #000;
}
.saved-action {
	flex: 0 0 24px;
	width: 24px;
	min-height: 24px;
	padding: 0;
	border-radius: 3px;
	color: var(--muted);
	opacity: 0;
}
.full .saved-action {
	flex: 0 0 26px;
	width: 26px;
	min-height: 26px;
	opacity: .55;
}
.saved-action :deep(svg) { width: 13px; height: 13px; }
.saved-search-list li:hover .saved-action,
.saved-search-list li:focus-within .saved-action,
.saved-action:hover,
.saved-action:focus-visible { opacity: 1; }
.saved-action:hover, .saved-action:focus-visible { background: var(--market-hover); color: var(--white); }
.recent-remove { margin-inline-end: 4px; }
.recent-remove:hover, .recent-remove:focus-visible { color: var(--error); }
.reorder-handle { cursor: grab; touch-action: none; margin-inline-start: 2px; }
.reorder-handle:active { cursor: grabbing; }
.saved-search-list li.drag-target { border-color: var(--accent); background: var(--buy-row-hover); }
.saved-search-list li.editing { flex-wrap: wrap; border-color: color-mix(in srgb, var(--line) 75%, transparent); background: #191919; }
.bookmark-label-editor {
	display: flex;
	flex: 0 0 100%;
	align-items: flex-end;
	flex-wrap: wrap;
	gap: 6px;
	padding: 8px 10px;
	border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	background: #141414;
}
.bookmark-label-editor label {
	display: grid;
	flex: 1 1 160px;
	min-width: 0;
	gap: 4px;
	font-size: 11px;
	color: var(--muted);
}
.bookmark-label-editor input {
	min-height: 30px;
	padding: 4px 8px;
	border: 1px solid var(--line);
	border-radius: 3px;
	background: #0c0c0c;
	color: var(--white);
	font-size: 12px;
}
.editor-btn {
	min-height: 30px;
	padding: 4px 10px;
	border: 1px solid var(--line);
	border-radius: 3px;
	font-size: 11px;
}
.editor-cancel { background: transparent; color: var(--muted); }
.editor-cancel:hover { color: var(--white); border-color: var(--muted); }
.editor-save { background: #234926; border-color: #467d4a; color: #e2ffe4; }
.editor-save:hover { background: #2f6133; border-color: var(--online); color: var(--white); }
.recent-filters {
	display: block;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: color-mix(in srgb, var(--muted) 85%, transparent);
	font-size: 10.5px;
	line-height: 1.3;
}
.recent-filters > span:not(.sr-only) ~ span:not(.sr-only)::before {
	content: '\00b7';
	margin-inline: 5px;
	opacity: .55;
}
.recent-filters:empty { display: none; }
.compact {
	display: flex;
	flex-wrap: wrap;
	gap: var(--gap-xs);
}
.compact .recent-search { position: relative; gap: var(--gap-xs); padding: var(--gap-xs); }
.compact .recent-slot { width: 16px; height: 16px; }
.compact .recent-slot img { width: 16px; height: 16px; }
.compact .recent-count { right: 0; font-size: var(--status-size); }
.compact .recent-details strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.compact .recent-remove { flex-basis: var(--market-dense-icon); min-height: var(--market-dense-icon); margin-inline-end: 0; }
.compact .recent-remove svg { width: 1em; height: 1em; }
@container (max-width: 520px) {
	.saved-search-list:not(.full):not(.compact) {
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
	}
}
@media (hover: none) {
	.saved-action { opacity: .65; }
}
</style>
