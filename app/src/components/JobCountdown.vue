<template>
	<div v-if="run.running && run.countdown" class="countdown" role="timer" :aria-label="label">
		<svg class="delay-icon" viewBox="0 0 36 36" role="progressbar" aria-label="Delay remaining" :aria-valuenow="Math.ceil(remaining)" :aria-valuemin="0" :aria-valuemax="Math.max(1, run.countdown.durationMs)">
			<circle class="delay-track" cx="18" cy="18" r="14" />
			<circle class="delay-fill" cx="18" cy="18" r="14" pathLength="100" :stroke-dasharray="`${remaining / Math.max(1, run.countdown.durationMs) * 100} 100`" />
		</svg>
		<span v-if="run.countdown.kind === 'purchase'">Purchase received. Waiting to relist.</span><span v-else-if="run.countdown.kind === 'menu'">Menu delay</span><span v-else-if="run.countdown.kind === 'listing'">Next listing delay</span><span v-else>Next action delay</span>
		<span class="delay-time">{{ seconds }} s</span>
	</div>
</template>
<script setup>
import { computed, reactive, onMounted, onUnmounted } from 'vue';
const props = defineProps({ run: { type: Object, required: true }, label: { type: String, default: 'Job countdown' } });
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
</style>
