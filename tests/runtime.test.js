import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';

const hasBun = spawnSync('bun', ['--version'], { encoding: 'utf8' }).status === 0;

for (const mode of ['node-production', 'node-development', 'bun-production']) {
	test(`gateway starts and serves the frontend under ${mode}`, { skip: mode.startsWith('bun') && !hasBun, timeout: 15000 }, async t => {
		const reservation = createServer();
		await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
		const port = reservation.address().port;
		await new Promise(resolve => reservation.close(resolve));
		const child = spawn(mode.startsWith('bun') ? 'bun' : process.execPath, ['api/server.js', ...(mode.includes('development') ? ['--dev'] : [])], {
			env: { ...process.env, PASSWORD: 'foobar', HOST: '127.0.0.1', PORT: String(port), MC_GAME_DIR: '' },
			stdio: ['ignore', 'pipe', 'pipe']
		});
		t.after(() => child.kill());
		let errors = '';
		child.stderr.on('data', chunk => { errors += chunk; });
		await new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`Server did not start: ${errors}`)), 10000);
			child.once('error', error => { clearTimeout(timer); reject(error); });
			child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${errors}`)); });
			child.stdout.on('data', chunk => { if (String(chunk).includes(`:${port}`)) { clearTimeout(timer); resolve(); } });
		});
		const base = `http://127.0.0.1:${port}`;
		assert.equal((await fetch(`${base}/api/health`)).status, 200);
		const page = await fetch(base);
		assert.equal(page.status, 200);
		assert.match(await page.text(), /id="app"/);
		if (mode.includes('development')) {
			const module = await fetch(`${base}/src/App.vue`);
			assert.equal(module.status, 200);
			assert.match(await module.text(), /createElement/);
		}
		assert.equal((await fetch(`${base}/api/state`)).status, 401);
	});
}
