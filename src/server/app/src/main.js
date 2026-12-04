import { createApp } from 'vue';
import App from './App.vue';

document.title = __APP_NAME__;

try {
	const oldStoragePrefix = 'mcremote:';
	const storagePrefix = __APP_SLUG_NAME__ + ':';
	for (const oldKey of Object.keys(localStorage)) {
		if (!oldKey.startsWith(oldStoragePrefix)) continue;
		const newKey = storagePrefix + oldKey.slice(oldStoragePrefix.length);
		if (localStorage.getItem(newKey) === null) localStorage.setItem(newKey, localStorage.getItem(oldKey));
		localStorage.removeItem(oldKey);
	}
} catch { }

createApp(App).mount('#app');
