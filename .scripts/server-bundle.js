import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { prepareNodeRuntimes } from './node-runtimes.js';
import { findJavaHome } from './java-home.js';

const root = resolve('.');
const stage = resolve(root, '.temp/server-package');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
if (!stage.startsWith(resolve(root, '.temp') + sep)) throw new Error('Server package staging path escaped .temp.');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(resolve(root, 'src/server/api'), join(stage, 'api'), { recursive: true });
cpSync(resolve(root, 'src/server/shared'), join(stage, 'shared'), { recursive: true });
cpSync(resolve(root, '.temp/server-stage/app'), join(stage, 'app'), { recursive: true });
cpSync(resolve(root, 'node_modules/ws'), join(stage, 'node_modules/ws'), { recursive: true });
writeFileSync(join(stage, 'package.json'), JSON.stringify({
	name: pkg.name,
	version: pkg.version,
	description: pkg.description,
	prodName: pkg.prodName,
	prodTagline: pkg.prodTagline,
	type: 'module'
}, null, '\t') + '\n');
cpSync(resolve(root, 'config.example.json'), join(stage, 'config.example.json'));
writeFileSync(join(stage, 'README.txt'), `${pkg.prodName || pkg.name} gateway bundle. The Fabric mod extracts this folder to mods/${pkg.name}, creates config.json and userdata, and starts the bundled Node runtime.\n`);
writeFileSync(join(stage, 'bundle.json'), JSON.stringify({ name: pkg.name, version: pkg.version, buildId: randomUUID() }) + '\n');
await prepareNodeRuntimes(stage);
const outputDirectory = resolve(root, '.temp/artifacts');
mkdirSync(outputDirectory, { recursive: true });
const output = join(outputDirectory, `${pkg.name}-server-${pkg.version}.zip`);
rmSync(output, { force: true });
const javaHome = findJavaHome();
const jar = join(javaHome, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar');
const result = spawnSync(javaHome ? jar : process.platform === 'win32' ? 'jar.exe' : 'jar', ['--create', '--file', output, '-C', stage, '.'], { stdio: 'inherit' });
if (result.status !== 0) throw new Error('Could not create the server ZIP. A JDK 25 jar tool is required.');
console.log(`Created ${output}`);
