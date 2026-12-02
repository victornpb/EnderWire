<template>
	<span class="chat-text" :class="message.kind"><RichText v-if="message.textRich" :runs="message.textRich" /><span v-else>{{ message.text }}</span></span>
</template>
<script setup>
import RichText from './RichText.vue';
defineProps({ message: { type: Object, required: true } });
</script>
<style scoped>
.chat { color: var(--chat-message); }
.system { color: var(--chat-system); }
.overlay { color: var(--accent); }
</style>
