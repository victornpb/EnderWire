import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
export default defineConfig({
	base: process.env.VITE_BASE || '/',
	root: fileURLToPath(new URL('.', import.meta.url)),
	plugins: [vue()],
	define: {
		__APP_NAME__: JSON.stringify(pkg.prodName || pkg.name),
		__APP_SLUG_NAME__: JSON.stringify(pkg.name),
		__APP_TAGLINE__: JSON.stringify(pkg.prodTagline || pkg.description),
		__APP_VERSION__: JSON.stringify(pkg.version)
	},
	build: { outDir: '../../../.temp/server-stage/app', emptyOutDir: true }
});
