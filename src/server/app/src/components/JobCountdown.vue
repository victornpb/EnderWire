<template>
	<div v-if="run.running && run.countdown" class="countdown" :class="{ 'compact-countdown': compact }" role="timer" :aria-label="label">
		<svg class="delay-icon" viewBox="0 0 36 36" role="progressbar" aria-label="Delay remaining" :aria-valuenow="Math.ceil(remaining)" :aria-valuemin="0" :aria-valuemax="Math.max(1, run.countdown.durationMs)">
			<circle class="delay-track" cx="18" cy="18" r="14" />
			<circle class="delay-fill" cx="18" cy="18" r="14" pathLength="100" :stroke-dasharray="`${remaining / Math.max(1, run.countdown.durationMs) * 100} 100`" />
		</svg>
		<span :class="{ 'sr-only': compact }"><template v-if="run.countdown.kind === 'purchase'">Purchase received. Waiting to relist.</template><template v-else-if="run.countdown.kind === 'container'">Container inspection delay</template><template v-else-if="run.countdown.kind === 'navigation'">Navigation delay</template><template v-else-if="run.countdown.kind === 'close'">Close delay</template><template v-else-if="run.countdown.kind === 'command'">Command delay</template><template v-else-if="run.countdown.kind === 'listing'">Next listing delay</template><template v-else-if="run.countdown.kind === 'hotbar'">Hotbar selection delay</template><template v-else>Next action delay</template></span>
		<span class="delay-time">{{ timeLeft }}</span>
	</div>
</template>
<script setup>
import { computed, reactive, onMounted, onUnmounted } from 'vue';
const props = defineProps({ run: { type: Object, required: true }, label: { type: String, default: 'Job countdown' }, compact: Boolean });
const clock = reactive({ now: performance.now() }); let timer;
onMounted(() => { timer = setInterval(() => { if (props.run.countdown) clock.now = performance.now(); }, 100); });
onUnmounted(() => clearInterval(timer));
const remaining = computed(() => Math.max(0, Math.min(props.run.countdown?.durationMs || 0, props.run.countdownUntil - clock.now)));
const timeLeft = computed(() => {
	const tenths = Math.ceil(remaining.value / 100);
	if (tenths < 600) return (tenths / 10).toFixed(1) + ' s';
	const seconds = Math.ceil(tenths / 10);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor(seconds / 60) % 60;
	const remainder = seconds % 60;
	return (hours ? hours + 'h ' : '') + minutes + 'm ' + remainder + 's';
});
</script>
<style scoped>
.countdown { display: inline-flex; align-items: center; gap: 6px; font-size: var(--control-label-size); color: var(--accent); }
.delay-icon { width: var(--delay-icon-size); height: var(--delay-icon-size); flex: none; transform: rotate(-90deg); fill: none; stroke-width: 5; }
.delay-track { stroke: color-mix(in srgb, var(--line) 80%, transparent); }
.delay-fill { stroke: currentColor; stroke-linecap: round; }
.delay-time { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.compact-countdown {
	flex: none;
	justify-content: center;
	gap: 5px;
	min-width: 8ch;
	padding: 3px 8px;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 55%, var(--line));
	border-radius: 3px;
	font-size: var(--status-size);
}
.compact-countdown .delay-icon { width: 16px; height: 16px; }
.compact-countdown .delay-time { color: var(--white); }
</style>
