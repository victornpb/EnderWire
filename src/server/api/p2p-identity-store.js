import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

export function createP2pIdentityStore(path) {
	let value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
	return {
		read() { return structuredClone(value); },
		save(next) {
			mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
			chmodSync(dirname(path), 0o700);
			const temporaryPath = `${path}.tmp`;
			writeFileSync(temporaryPath, JSON.stringify(next) + '\n', { mode: 0o600 });
			chmodSync(temporaryPath, 0o600);
			renameSync(temporaryPath, path);
			chmodSync(path, 0o600);
			value = structuredClone(next);
		}
	};
}
