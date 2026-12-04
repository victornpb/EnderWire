import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function findJavaHome() {
	if (process.env.JAVA_HOME) return process.env.JAVA_HOME;
	if (process.platform !== 'win32' || !process.env.APPDATA) return '';
	const root = join(process.env.APPDATA, 'Polyfrost/OneClient/metadata/java');
	if (!existsSync(root)) return '';
	for (const runtime of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name.includes('jdk-25')).map(entry => join(root, entry.name))) {
		if (existsSync(join(runtime, 'bin', 'javac.exe'))) return runtime;
		for (const installation of readdirSync(runtime, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => join(runtime, entry.name))) {
			if (existsSync(join(installation, 'bin', 'javac.exe'))) return installation;
		}
	}
	return '';
}
