import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve('.');
const child = spawn(process.execPath, ['src/server/api/server.js'], {
	cwd: root,
	stdio: 'inherit',
	env: {
		...process.env,
		ENDERWIRE_CONFIG_PATH: resolve(root, 'config.json'),
		ENDERWIRE_USERDATA_DIR: resolve(root, '.temp/userdata'),
		ENDERWIRE_APP_DIR: resolve(root, '.temp/server-stage/app')
	}
});
child.on('exit', (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exitCode = code ?? 1;
});
