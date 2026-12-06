<template>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<template v-if="name === 'hand'"><path d="M8 13V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-4a2 2 0 0 1 4 0v8c0 4-3 7-7 7H9l-6-7a2 2 0 0 1 3-3l2 2" /></template>
		<template v-else-if="name === 'mine'"><path d="m4 20 11-11M7 5l3-2c5 1 9 5 11 10l-2 3C16 11 12 7 7 5Z" /></template>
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
		<template v-else-if="name === 'settings'"><path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6" /></template>
		<template v-else-if="name === 'expand-screen'"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" /></template>
		<template v-else-if="name === 'pip-dock'"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16M7 12h5m-2.5-2.5L12 12l-2.5 2.5" /></template>
		<template v-else-if="name === 'pip-float'"><path d="M14 4h6v6M11 13l9-9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></template>
		<template v-else-if="name === 'refresh'"><path d="M20 4v5h-5M4 20v-5h5M4.8 9a7.5 7.5 0 0 1 12.4-4l2.8 4M4 15l2.8 4a7.5 7.5 0 0 0 12.4-4" /></template>
		<template v-else-if="name === 'expand'"><path d="m6 10 6 6 6-6" /></template>
		<template v-else-if="name === 'effects'"><path d="M9 2h6M10 2v6L5 17a3 3 0 0 0 3 4h8a3 3 0 0 0 3-4l-5-9V2M8 14h8" /></template>
		<template v-else-if="name === 'world'"><circle cx="12" cy="12" r="8" /><path d="M12 1v6M12 17v6M1 12h6M17 12h6" /></template>
		<template v-else-if="name === 'inventory'"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 10h18M9 10v11M15 10v11M3 15h18M9 4V2h6v2" /></template>
		<template v-else-if="name === 'chat'"><path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a8 8 0 1 1 17-5Z" /><path d="M7 9h10M7 13h6" /></template>
		<template v-else-if="name === 'donutsmp'">
			<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" />
			<path d="m8 7 1 1m5-2 1 1m3 4-1 1m-1 5-1 1m-5-1-1 1m-3-6 1 1" />
		</template>
		<template v-else-if="name === 'market'"><path d="M3 20h18M5 16v-5M10 16V8M15 16v-3M20 16V4M4 7l5-3 6 4 5-6" /></template>
		<template v-else-if="name === 'orders'"><path d="M5 4h14v18H5ZM9 2h6v4H9ZM8 10h8M8 14h8M8 18h5" /></template>
		<template v-else-if="name === 'buy'"><path d="M5 8h14l2 13H3L5 8Zm4 0V6a3 3 0 0 1 6 0v2" /></template>
		<template v-else-if="name === 'bookmark'"><path d="M6 3h12v18l-6-4-6 4V3Z" /></template>
		<template v-else-if="name === 'bookmark-filled'"><path d="M6 3h12v18l-6-4-6 4V3Z" fill="currentColor" /></template>
		<template v-else-if="name === 'bookmark-plus'"><path d="M18 11v10l-6-4-6 4V5a2 2 0 0 1 2-2h5" /><path d="M17 3v6M14 6h6" /></template>
		<template v-else-if="name === 'edit'"><path d="m14 6 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15l-1 5Z" /></template>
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
	</svg>
</template>
<script setup>
defineProps({ name: { type: String, required: true } });
</script>
<style scoped>
svg { width: var(--icon-size); height: var(--icon-size); flex: none; }
</style>
