<template>
	<svg :viewBox="pixelViewBox || '0 0 24 24'" :fill="pixelViewBox ? 'currentColor' : 'none'" :stroke="pixelViewBox ? 'none' : 'currentColor'" :shape-rendering="pixelViewBox ? 'crispEdges' : undefined" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<template v-if="name === 'hand'"><path d="M8 13V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-4a2 2 0 0 1 4 0v8c0 4-3 7-7 7H9l-6-7a2 2 0 0 1 3-3l2 2" /></template>
		<template v-else-if="name === 'mine'">
			<path opacity=".62" d="M1 13h2v2H1v-2Zm1-1h2v1H2v-1Zm1-1h2v1H3v-1Zm1-1h2v1H4v-1Zm1-1h2v1H5V9Zm1-1h2v1H6V8Zm1-1h2v1H7V7Zm1-1h2v1H8V6Zm1-1h2v1H9V5Z" />
			<path opacity=".85" d="M2 13h1v1H2v-1Zm1-1h1v1H3v-1Zm1-1h1v1H4v-1Zm1-1h1v1H5v-1Zm1-1h1v1H6V9Zm1-1h1v1H7V8Zm1-1h1v1H8V7Zm1-1h1v1H9V6Z" />
			<path d="M5 1h6v1h2v1h1v2h1v6h-1v1h-2v-2h1V5h-1V4h-2V3H6v1H4V2h1V1Z" />
			<path opacity=".55" d="M4 3h2v1H4V3Zm6 1h2v1h-2V4Zm2 6h1v2h-1v-2Z" />
		</template>
		<template v-else-if="name === 'place'">
			<path d="M9 1h3v10h1V7h3v5h1V9h3v4h1v-2h2v5h-1v2h-1v2h-1v2H8v-4H7v-2H6v-2H5v-1H4v-1H3v-2h3v1h1v1h1v1h1V1Z" />
			<path opacity=".32" d="M8 20h11v2H8v-2Z" />
		</template>
		<template v-else-if="name === 'jump'">
			<path d="M10 1h5v5h-5V1ZM9 7h6v7H9V7Zm6 5h4v2h-1v4h-2v-4h-1v-2Z" />
			<path opacity=".74" d="M17 2h3v3h-1v2h-2v2h-2V7h1V5h1V2ZM7 7h2v2H8v3H5V8h2V7Zm1 7h4v2h-1v1h-1v1H8v1H5v-2h2v-1h1v-2Z" />
			<path opacity=".35" d="M5 21h14v1H5v-1Zm2 1h10v1H7v-1Z" />
		</template>
		<template v-else-if="name === 'sprint'">
			<path d="M13 2h5v5h-5V2Zm-3 6h6v6h-6V8Zm3 6h4v2h2v5h-3v-4h-3v-3Z" />
			<path opacity=".74" d="M16 9h3v1h2v2h-3v-1h-2V9ZM7 9h3v2H8v2H6v-2h1V9Zm1 5h3v2h-1v1H9v1H8v1H6v1H3v-2h2v-1h1v-1h1v-1h1v-1Z" />
			<path opacity=".45" d="M2 6h5v2H2V6ZM1 10h4v2H1v-2Z" />
		</template>
		<template v-else-if="name === 'sneak'">
			<path d="M13 5h5v5h-5V5ZM7 11h8v2h-1v3H6v-4h1v-1Zm4 5h5v2h1v4h-4v-4h-2v-2Z" />
			<path opacity=".74" d="M15 12h2v1h2v2h-3v-1h-1v-2ZM6 16h4v2H9v2h1v2H5v-4h1v-2Z" />
		</template>
		<template v-else-if="name === 'interact'"><path d="M5 3v17l5-5 4 7 3-2-4-7h7Z" fill="currentColor" stroke="none" /></template>
		<template v-else-if="name === 'inspect'"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7Z" fill="currentColor" stroke="none" /></template>
		<template v-else-if="name === 'left' || name === 'right' || name === 'quick-move'">
			<rect x="5" y="2" width="14" height="20" rx="7" /><path d="M5 10h14m-7-8v8" />
			<path v-if="name === 'left'" d="M9 6h1" stroke-width="3" />
			<path v-else-if="name === 'right'" d="M14 6h1" stroke-width="3" />
			<path v-else d="m9 16 3-3 3 3m-3-3v6" />
		</template>
		<template v-else-if="name === 'filter'"><path d="M3 5h18l-7 8v6l-4 2v-8Z" /></template>
		<template v-else-if="name === 'collapse'"><path d="m6 14 6-6 6 6" /></template>
		<template v-else-if="name === 'sliders'"><path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6" /></template>
		<template v-else-if="name === 'settings'">
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
		</template>
		<template v-else-if="name === 'expand-screen'"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" /></template>
		<template v-else-if="name === 'pip-dock'"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16M7 12h5m-2.5-2.5L12 12l-2.5 2.5" /></template>
		<template v-else-if="name === 'pip-float'"><path d="M14 4h6v6M11 13l9-9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></template>
		<template v-else-if="name === 'refresh'"><path d="M20 4v5h-5M4 20v-5h5M4.8 9a7.5 7.5 0 0 1 12.4-4l2.8 4M4 15l2.8 4a7.5 7.5 0 0 0 12.4-4" /></template>
		<template v-else-if="name === 'skip'"><path d="M5 5l10 7-10 7V5Z" fill="currentColor" stroke="none" /><path d="M18 5v14" /></template>
		<template v-else-if="name === 'logout'"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></template>
		<template v-else-if="name === 'disconnect'">
			<path d="m19 5 3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" />
			<path d="M7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" />
		</template>
		<template v-else-if="name === 'expand'"><path d="m6 10 6 6 6-6" /></template>
		<template v-else-if="name === 'effects'"><path d="M9 2h6M10 2v6L5 17a3 3 0 0 0 3 4h8a3 3 0 0 0 3-4l-5-9V2M8 14h8" /></template>
		<template v-else-if="name === 'world'"><circle cx="12" cy="12" r="8" /><path d="M12 1v6M12 17v6M1 12h6M17 12h6" /></template>
		<template v-else-if="name === 'live'"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13" /></template>
		<template v-else-if="name === 'inventory'"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 10h18M9 10v11M15 10v11M3 15h18M9 4V2h6v2" /></template>
		<template v-else-if="name === 'chat'"><path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a8 8 0 1 1 17-5Z" /><path d="M7 9h10M7 13h6" /></template>
		<template v-else-if="name === 'donutsmp'">
			<path d="M2.9 13.5A9.2 9.2 0 1 1 21.1 13.5C19.5 16.2 17.5 16.2 16 14.8C14.8 13.7 13.8 16.8 12 16.8C10.2 16.8 9.2 13.7 8 14.8C6.5 16.2 4.5 16.2 2.9 13.5ZM12 8.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4Z" fill="currentColor" fill-opacity=".22" fill-rule="evenodd" stroke="none" />
			<circle cx="12" cy="12" r="9.2" />
			<circle cx="12" cy="12" r="3.2" />
			<path d="M2.9 13.5C4.5 16.2 6.5 16.2 8 14.8C9.2 13.7 10.2 16.8 12 16.8C13.8 16.8 14.8 13.7 16 14.8C17.5 16.2 19.5 16.2 21.1 13.5" />
			<path d="M8.1 7.2l1.2-.7m2.2-.7h1.3m1.6.7 1.2.8M6.2 11.1l1.2.5m9.8-.9-1.1.9" stroke-width="1.6" />
		</template>
		<template v-else-if="name === 'market'"><path d="M3 20h18M5 16v-5M10 16V8M15 16v-3M20 16V4M4 7l5-3 6 4 5-6" /></template>
		<template v-else-if="name === 'orders'"><path d="M5 4h14v18H5ZM9 2h6v4H9ZM8 10h8M8 14h8M8 18h5" /></template>
		<template v-else-if="name === 'buy'">
			<path d="M3 4h2.5l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.5-1.1L21 8H6.3" />
			<circle cx="9.5" cy="19.5" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="17.5" cy="19.5" r="1.5" fill="currentColor" stroke="none" />
		</template>
		<template v-else-if="name === 'bookmark'"><path d="M6 3h12v18l-6-4-6 4V3Z" /></template>
		<template v-else-if="name === 'bookmark-filled'"><path d="M6 3h12v18l-6-4-6 4V3Z" fill="currentColor" /></template>
		<template v-else-if="name === 'bookmark-plus'"><path d="M18 11v10l-6-4-6 4V5a2 2 0 0 1 2-2h5" /><path d="M17 3v6M14 6h6" /></template>
		<template v-else-if="name === 'edit'"><path d="m14 6 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15l-1 5Z" /></template>
		<template v-else-if="name === 'layout'"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></template>
		<template v-else-if="name === 'keyboard'"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8" /></template>
		<template v-else-if="name === 'grip'"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3" /></template>
		<template v-else-if="name === 'sell'"><path d="M3 4h8l10 10-7 7L3 10Z" /><circle cx="7" cy="8" r="1" /></template>
		<template v-else-if="name === 'pause'"><path d="M8 5v14M16 5v14" stroke-width="4" /></template>
		<template v-else-if="name === 'hourglass'"><path d="M5 3h14M5 21h14M7 3v4c0 2 3 4 5 5-2 1-5 3-5 5v4m10-18v4c0 2-3 4-5 5 2 1 5 3 5 5v4" /><path d="M9 6h6l-3 3zm3 9 3 3H9z" fill="currentColor" stroke="none" /></template>
		<template v-else-if="name === 'play'"><path d="m7 4 14 8-14 8Z" /></template>
		<template v-else-if="name === 'stop'"><rect x="5" y="5" width="14" height="14" rx="2" /></template>
		<template v-else-if="name === 'close'"><path d="m6 6 12 12M18 6 6 18" /></template>
		<template v-else-if="name === 'arrow'"><path d="M4 12h16m-6-6 6 6-6 6" /></template>
		<template v-else-if="name === 'pip'"><rect x="3" y="4" width="18" height="16" rx="2" /><rect x="11" y="11" width="7" height="6" rx="1" fill="currentColor" stroke="none" /></template>
		<template v-else-if="name === 'lock'"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></template>
		<template v-else-if="name === 'users'"><circle cx="9" cy="8" r="3" /><path d="M3 19a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14a4.5 4.5 0 0 1 5 5" /></template>
		<template v-else-if="name === 'more'"><circle cx="6" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="18" cy="12" r="1.5" fill="currentColor" /></template>
		<template v-else-if="name === 'menu'"><path d="M4 7h16M4 12h16M4 17h16" /></template>
		<template v-else-if="name === 'controls'"><rect x="2" y="6" width="20" height="12" rx="4" /><path d="M6 12h4M8 10v4" /><circle cx="15.5" cy="13" r="1.1" fill="currentColor" stroke="none" /><circle cx="18" cy="11" r="1.1" fill="currentColor" stroke="none" /></template>
		<template v-else-if="name === 'search'"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></template>
		<template v-else-if="name === 'history'"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></template>
		<template v-else-if="name === 'chevron-left'"><path d="m15 18-6-6 6-6" /></template>
		<template v-else-if="name === 'chevron-right'"><path d="m9 6 6 6-6 6" /></template>
		<template v-else-if="name === 'eye'"><path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.75" /></template>
		<template v-else-if="name === 'eye-off'"><path d="M3 3l18 18M10.6 10.7a2.7 2.7 0 0 0 3.7 3.7M9.4 5.3A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a17.6 17.6 0 0 1-3.4 4.2M6.2 6.4A17.7 17.7 0 0 0 2 12s3.8 7 10 7a10.4 10.4 0 0 0 4.6-1" /></template>
		<template v-else-if="name === 'globe'"><circle cx="12" cy="12" r="9" /><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" /></template>
		<template v-else-if="name === 'copy'"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></template>
		<template v-else-if="name === 'keyboard'"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12.5h.01M10 12.5h.01M14 12.5h.01M18 12.5h.01M8 16h8" /></template>
	</svg>
</template>
<script setup>
import { computed } from 'vue';
const props = defineProps({ name: { type: String, required: true } });
const pixelViewBoxes = { mine: '0 0 16 16', place: '0 0 24 24', jump: '0 0 24 24', sprint: '0 0 24 24', sneak: '0 0 24 24' };
const pixelViewBox = computed(() => pixelViewBoxes[props.name] || '');
</script>
<style scoped>
svg { width: var(--icon-size); height: var(--icon-size); flex: none; }
</style>
