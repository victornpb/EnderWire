import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { migrateLegacyStaging } from './migrate-staging.js';

const root = resolve('.');
migrateLegacyStaging(root);
const artifactStage = resolve(root, '.temp/artifacts');
mkdirSync(artifactStage, { recursive: true });
for (const script of ['build:mod', 'build:app', 'build:server']) {
	const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], { stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
	if (result.status !== 0) process.exit(result.status ?? 1);
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const expected = [`${pkg.name}-mod-${pkg.version}.jar`, `${pkg.name}-server-${pkg.version}.zip`];
for (const name of expected) {
	const source = join(artifactStage, name);
	if (!statSync(source).isFile()) throw new Error(`Build artifact is missing: ${source}`);
}
const releaseDirectory = join(root, 'release');
mkdirSync(releaseDirectory, { recursive: true });
for (const entry of readdirSync(releaseDirectory, { withFileTypes: true }).filter(entry => entry.name !== 'README.md')) {
	const isArtifact = entry.isFile() && ((entry.name.startsWith(`${pkg.name}-mod-`) && entry.name.endsWith('.jar')) || (entry.name.startsWith(`${pkg.name}-server-`) && entry.name.endsWith('.zip')));
	if (!isArtifact) throw new Error(`Unexpected file in release/: ${entry.name}`);
	rmSync(join(releaseDirectory, entry.name));
}
for (const name of expected) {
	const source = join(artifactStage, name);
	copyFileSync(source, join(releaseDirectory, name));
}
writeFileSync(join(releaseDirectory, 'README.md'), `# ${pkg.prodName || pkg.name} ${pkg.version}\n\n1. Put both ${pkg.prodName || pkg.name} files from this folder into the same Minecraft instance mods folder.\n2. Start Minecraft with Fabric. The mod extracts the gateway.\n3. Follow the chat prompt to choose a password, then open the browser address shown in chat.\n\nUse \`/${pkg.name} help\` for commands. \`/${pkg.name} status\` checks the gateway; \`/${pkg.name} start\` and \`/${pkg.name} stop\` control it. Change settings with \`/${pkg.name} port <port>\`, \`/${pkg.name} host local|lan\`, and \`/${pkg.name} password <new-password>\`.\n\nSettings: \`enderwire/config.json\` next to the JAR. Saved data: \`enderwire/userdata/\`. Clearable image cache: \`enderwire/userdata/cache/\`.\n`);
