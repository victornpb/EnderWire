<template>
	<div v-if="run.running && run.countdown" class="countdown" :class="{ 'compact-countdown': compact }" role="timer" :aria-label="label">
		<svg class="delay-icon" viewBox="0 0 36 36" role="progressbar" aria-label="Delay remaining" :aria-valuenow="Math.ceil(remaining)" :aria-valuemin="0" :aria-valuemax="Math.max(1, run.countdown.durationMs)">
			<circle class="delay-track" cx="18" cy="18" r="14" />
			<circle class="delay-fill" cx="18" cy="18" r="14" pathLength="100" :stroke-dasharray="`${remaining / Math.max(1, run.countdown.durationMs) * 100} 100`" />
		</svg>
		<span :class="{ 'sr-only': compact }"><template v-if="run.countdown.kind === 'purchase'">Purchase received. Waiting to relist.</template><template v-else-if="run.countdown.kind === 'menu'">Menu delay</template><template v-else-if="run.countdown.kind === 'listing'">Next listing delay</template><template v-else>Next action delay</template></span>
		<span class="delay-time">{{ seconds }} s</span>
	</div>
</template>
<script setup>
import { computed, reactive, onMounted, onUnmounted } from 'vue';
const props = defineProps({ run: { type: Object, required: true }, label: { type: String, default: 'Job countdown' }, compact: Boolean });
const clock = reactive({ now: performance.now() }); let timer;
onMounted(() => { timer = setInterval(() => { if (props.run.countdown) clock.now = performance.now(); }, 100); });
onUnmounted(() => clearInterval(timer));
const remaining = computed(() => Math.max(0, Math.min(props.run.countdown?.durationMs || 0, props.run.countdownUntil - clock.now)));
const seconds = computed(() => (Math.ceil(remaining.value / 100) / 10).toFixed(1));
</script>
<style scoped>
.countdown { display: inline-flex; align-items: center; gap: var(--gap-sm); font-size: var(--control-label-size); color: var(--accent); }
.delay-icon { width: var(--delay-icon-size); height: var(--delay-icon-size); flex: none; transform: rotate(-90deg); fill: none; stroke-width: 5; }
.delay-track { stroke: var(--line); }
.delay-fill { stroke: currentColor; }
.delay-time { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.compact-countdown { flex: none; justify-content: center; gap: var(--gap-xs); min-width: 8ch; padding: var(--gap-xs); background: var(--bg); border: 1px solid var(--line); font-size: var(--status-size); }
.compact-countdown .delay-icon { width: var(--icon-size); height: var(--icon-size); }
.compact-countdown .delay-time { color: var(--text); }
</style>
