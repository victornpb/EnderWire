<template>
	<span class="chat-text" :class="{ 'game-text': message.stream === 'chat' }"><RichText v-if="message.textRich" :runs="message.textRich" /><span v-else-if="message.stream === 'chat'" title="Original colours were not captured for this message.">{{ message.text }}</span><span v-else>{{ message.text }}</span></span>
</template>
<script setup>
import RichText from './RichText.vue';
defineProps({ message: { type: Object, required: true } });
</script>
<style scoped>
.game-text { color: var(--minecraft-text); }
</style>
