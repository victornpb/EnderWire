import { spawnSync } from 'node:child_process';
import { findJavaHome } from './java-home.js';

const javaHome = findJavaHome();
const result = spawnSync(process.platform === 'win32' ? '.\\gradlew.bat' : 'sh', process.platform === 'win32' ? ['build', '--project-cache-dir=../../.temp/gradle-cache', '--console=plain'] : ['gradlew', 'build', '--project-cache-dir=../../.temp/gradle-cache', '--console=plain'], {
	cwd: 'src/mod', stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...(javaHome ? { JAVA_HOME: javaHome } : {}) }
});
process.exit(result.status ?? 1);
