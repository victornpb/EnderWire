import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

let javaHome = process.env.JAVA_HOME;
if (!javaHome && process.platform === 'win32') {
	const candidate = join(process.env.APPDATA, 'Polyfrost/OneClient/metadata/java/microsoft-jdk-25.0.5.1-windows-x64/jdk-25.0.5.1+2');
	if (existsSync(candidate)) javaHome = candidate;
}
const result = spawnSync(process.platform === 'win32' ? '.\\gradlew.bat' : 'sh', process.platform === 'win32' ? ['build', '--console=plain'] : ['gradlew', 'build', '--console=plain'], {
	cwd: 'mod', stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...(javaHome ? { JAVA_HOME: javaHome } : {}) }
});
process.exit(result.status ?? 1);
