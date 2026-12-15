import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { prepareNodeRuntimes } from './node-runtimes.js';
import { findJavaHome } from './java-home.js';

const root = resolve('.');
const stage = resolve(root, '.temp/server-package');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
if (!stage.startsWith(resolve(root, '.temp') + sep)) throw new Error('Server package staging path escaped .temp.');
const platforms = {
	windows: ['win-x64', 'win-arm64'],
	macos: ['darwin-x64', 'darwin-arm64'],
	linux: ['linux-x64', 'linux-x64-musl', 'linux-arm64']
};
const baseStage = resolve(root, '.temp/server-package-base');
rmSync(stage, { recursive: true, force: true });
rmSync(baseStage, { recursive: true, force: true });
mkdirSync(baseStage, { recursive: true });
cpSync(resolve(root, 'src/server/api'), join(baseStage, 'api'), { recursive: true });
cpSync(resolve(root, 'src/server/shared'), join(baseStage, 'shared'), { recursive: true });
cpSync(resolve(root, '.temp/server-stage/app'), join(baseStage, 'app'), { recursive: true });
function collectRuntimeDeps(rootDir, entryPackages) {
	const collected = new Set();
	const queue = [...entryPackages];
	while (queue.length > 0) {
		const name = queue.shift();
		if (collected.has(name)) continue;
		const pkgDir = resolve(rootDir, 'node_modules', ...name.split('/'));
		const pkgJsonPath = join(pkgDir, 'package.json');
		if (!existsSync(pkgJsonPath)) continue;
		collected.add(name);
		const meta = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
		for (const dep of Object.keys(meta.dependencies || {})) {
			if (!collected.has(dep)) queue.push(dep);
		}
	}
	return [...collected];
}
for (const dep of collectRuntimeDeps(root, ['ws', 'werift'])) {
	cpSync(resolve(root, 'node_modules', ...dep.split('/')), join(baseStage, 'node_modules', ...dep.split('/')), { recursive: true });
}
writeFileSync(join(baseStage, 'package.json'), JSON.stringify({
	name: pkg.name,
	version: pkg.version,
	description: pkg.description,
	prodName: pkg.prodName,
	prodTagline: pkg.prodTagline,
	type: 'module'
}, null, '\t') + '\n');
cpSync(resolve(root, 'config.example.json'), join(baseStage, 'config.example.json'));
writeFileSync(join(baseStage, 'README.txt'), `${pkg.prodName || pkg.name} gateway bundle. The Fabric mod extracts this folder to mods/${pkg.name}, creates config.json and userdata, and starts the bundled Node runtime.\n`);
const outputDirectory = resolve(root, '.temp/artifacts');
mkdirSync(outputDirectory, { recursive: true });
const javaHome = findJavaHome();
const jar = join(javaHome, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar');
for (const [platform, platformIds] of Object.entries(platforms)) {
	rmSync(stage, { recursive: true, force: true });
	cpSync(baseStage, stage, { recursive: true });
	writeFileSync(join(stage, 'bundle.json'), JSON.stringify({ name: pkg.name, version: pkg.version, platform, buildId: randomUUID() }) + '\n');
	await prepareNodeRuntimes(stage, platformIds);
	const output = join(outputDirectory, `${pkg.name}-server-${pkg.version}-${platform}.zip`);
	rmSync(output, { force: true });
	const result = spawnSync(javaHome ? jar : process.platform === 'win32' ? 'jar.exe' : 'jar', ['--create', '--file', output, '-C', stage, '.'], { stdio: 'inherit' });
	if (result.status !== 0) throw new Error(`Could not create the ${platform} server ZIP. A JDK 25 jar tool is required.`);
	console.log(`Created ${output}`);
}
