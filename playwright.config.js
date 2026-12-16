import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './tests/ui',
	workers: 1,
	globalTimeout: 10 * 60 * 1000,
	use: { baseURL: 'http://127.0.0.1:3101', viewport: { width: 390, height: 844 } },
	webServer: { command: 'node tests/ui-server.js', url: 'http://127.0.0.1:3101/api/health', reuseExistingServer: false }
});
