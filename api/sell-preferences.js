import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export function createSellPreferences(path) {
	let value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
	return {
		read() { return structuredClone(value); },
		save(next) {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path + '.tmp', JSON.stringify(next, null, '\t') + '\n');
			renameSync(path + '.tmp', path);
			value = structuredClone(next);
		}
	};
}
