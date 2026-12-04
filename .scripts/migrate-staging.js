import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

export function migrateLegacyStaging(root) {
	const temp = resolve(root, '.temp');
	const moves = [
		['.build/tools', '.temp/tools'],
		['.build/server-stage', '.temp/legacy/server-stage'],
		['.build/server-package', '.temp/legacy/server-package'],
		['build', '.temp/legacy/build'],
		['dist', '.temp/legacy/dist'],
		['test-results', '.temp/legacy/test-results'],
		['src/server/app/dist', '.temp/legacy/app-dist'],
		['src/mod/build', '.temp/legacy/mod-build'],
		['src/mod/.gradle', '.temp/legacy/mod-gradle-cache']
	];
	mkdirSync(temp, { recursive: true });
	for (const [sourceName, destinationName] of moves) {
		const source = resolve(root, sourceName);
		let destination = resolve(root, destinationName);
		if (!source.startsWith(resolve(root) + sep) || !destination.startsWith(temp + sep)) throw new Error('Staging migration path escaped the workspace.');
		if (!existsSync(source)) continue;
		if (existsSync(destination)) destination = `${destination}-${Date.now()}`;
		mkdirSync(dirname(destination), { recursive: true });
		renameSync(source, destination);
	}
}
