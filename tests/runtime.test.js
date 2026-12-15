import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const hasBun = spawnSync('bun', ['--version'], { encoding: 'utf8' }).status === 0;

for (const mode of ['node-production', 'node-development', 'bun-production']) {
	test(`gateway starts and serves the frontend under ${mode}`, { skip: mode.startsWith('bun') && !hasBun, timeout: 15000 }, async t => {
		const reservation = createServer();
		await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
		const port = reservation.address().port;
		await new Promise(resolve => reservation.close(resolve));
		const bridgeToken = '0123456789abcdef0123456789abcdef';
		const bridge = createHttpServer((request, response) => {
			if (request.url === '/password' && request.headers.authorization === `Bearer ${bridgeToken}`) {
				response.writeHead(200, { 'Content-Type': 'application/json' });
				response.end(JSON.stringify({ password: 'foobar' }));
				return;
			}
			response.writeHead(404).end();
		});
		await new Promise(resolve => bridge.listen(0, '127.0.0.1', resolve));
		const bridgePort = bridge.address().port;
		const temporary = await mkdtemp(join(tmpdir(), 'enderwire-runtime-'));
		const configPath = join(temporary, 'config.json');
		await writeFile(configPath, JSON.stringify({ host: '127.0.0.1', port, bridgePort, bridgeToken, password: 'foobar', guestEnabled: false, guestPassword: '', minecraftDir: '' }));
		const child = spawn(mode.startsWith('bun') ? 'bun' : process.execPath, ['src/server/api/server.js', ...(mode.includes('development') ? ['--dev'] : [])], {
			env: { ...process.env, ENDERWIRE_CONFIG_PATH: configPath },
			stdio: ['ignore', 'pipe', 'pipe']
		});
		t.after(async () => {
			const closed = new Promise(resolve => child.once('close', resolve));
			if (child.exitCode === null && child.signalCode === null) {
				child.kill('SIGTERM');
				let timer;
				const stopped = await Promise.race([
					closed.then(() => true),
					new Promise(resolve => { timer = setTimeout(() => resolve(false), 1000); })
				]);
				clearTimeout(timer);
				if (!stopped) {
					child.kill('SIGKILL');
					await closed;
				}
			}
			bridge.closeAllConnections();
			await new Promise(resolve => bridge.close(resolve));
			await rm(temporary, { recursive: true, force: true });
		});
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
