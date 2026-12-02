import { spawnSync } from 'node:child_process';
for (const script of ['build:app', 'build:mod']) {
	const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], { stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
	if (result.status !== 0) process.exit(result.status ?? 1);
}
