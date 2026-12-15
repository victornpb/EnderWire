import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, copyFileSync, chmodSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

const version = 'v26.14.0';
const root = resolve('.');
const cache = resolve(root, '.temp/tools', `node-${version}`);
const downloads = [
	{ id: 'win-x64', file: `node-${version}-win-x64.zip`, hash: '3a86e25cddbf8d669289f91130c59ba6b0d4a0f4726a5a1d85f26ea50806920c', binary: 'node.exe' },
	{ id: 'win-arm64', file: `node-${version}-win-arm64.zip`, hash: '0ac064b041fe012ca8f95ee97f021f1d9538bb01b891d069a26a1874d1a17c20', binary: 'node.exe' },
	{ id: 'darwin-x64', file: `node-${version}-darwin-x64.tar.gz`, hash: 'beb83702da2b17cef03a9b714ece776ccdc4cc424c21d6403e4f5d12d9a74ce8', binary: 'node' },
	{ id: 'darwin-arm64', file: `node-${version}-darwin-arm64.tar.gz`, hash: '1c65aaa7d4f1a86e3448f09c536ea45f6e23e2ef472390eee080e9a8deb9a1fe', binary: 'node' },
	{ id: 'linux-x64', file: `node-${version}-linux-x64.tar.xz`, hash: '9d71dc178e15eb59247e7acfc863b1ad501d0c8feffbec81ff775d43cfb0e8f1', binary: 'node' },
	{ id: 'linux-x64-musl', file: `node-${version}-linux-x64-musl.tar.xz`, hash: 'bf0d3614640c66279d881f47345887d1d6c7be7b9d540e6d4406fa29e8e5ad2f', binary: 'node' },
	{ id: 'linux-arm64', file: `node-${version}-linux-arm64.tar.xz`, hash: '99064162db575e6a4cf77a6c34ea278b41d535808078766ec6ebd833915e872b', binary: 'node' }
];

async function digest(file) {
	const hash = createHash('sha256');
	for await (const chunk of createReadStream(file)) hash.update(chunk);
	return hash.digest('hex');
}

async function download(file, expectedHash) {
	const destination = join(cache, file);
	if (existsSync(destination) && await digest(destination) === expectedHash) return destination;
	mkdirSync(cache, { recursive: true });
	const temporary = destination + '.download';
	const response = await fetch(`https://nodejs.org/dist/${version}/${file}`);
	if (!response.ok || !response.body) throw new Error(`Node.js download failed: ${file} (${response.status})`);
	await pipeline(response.body, createWriteStream(temporary));
	const actualHash = await digest(temporary);
	if (actualHash !== expectedHash) { rmSync(temporary, { force: true }); throw new Error(`SHA-256 mismatch for ${file}`); }
	copyFileSync(temporary, destination);
	rmSync(temporary, { force: true });
	return destination;
}

export async function prepareNodeRuntimes(destination, platformIds = downloads.map(({ id }) => id)) {
	const licenses = join(destination, 'runtime/licenses/node');
	mkdirSync(licenses, { recursive: true });
	const selected = downloads.filter(item => platformIds.includes(item.id));
	for (const item of selected) {
		const archive = await download(item.file, item.hash);
		const temporary = resolve(cache, `extract-${item.id}`);
		if (!temporary.startsWith(cache + sep)) throw new Error('Runtime extraction escaped its cache directory.');
		rmSync(temporary, { recursive: true, force: true });
		mkdirSync(temporary, { recursive: true });
		const distribution = `node-${version}-${item.id}`;
		const binaryPath = item.binary === 'node.exe' ? `${distribution}/node.exe` : `${distribution}/bin/node`;
		const licensePath = `${distribution}/LICENSE`;
		const isZip = item.file.endsWith('.zip');
		const extract = isZip && process.platform !== 'win32'
			? spawnSync('jar', ['--extract', '--file', archive, binaryPath, licensePath], { cwd: temporary, stdio: 'inherit' })
			: spawnSync('tar', ['-xf', archive, '-C', temporary, binaryPath, licensePath], { stdio: 'inherit' });
		if (extract.status !== 0) throw new Error(`Could not extract Node.js runtime ${item.id}.`);
		const binary = join(temporary, binaryPath);
		if (!existsSync(binary)) throw new Error(`Node.js runtime binary not found for ${item.id}.`);
		const runtimeDir = join(destination, 'runtime', item.id);
		mkdirSync(runtimeDir, { recursive: true });
		const output = join(runtimeDir, item.binary);
		copyFileSync(binary, output);
		if (!item.binary.endsWith('.exe')) chmodSync(output, 0o755);
		copyFileSync(join(temporary, distribution, 'LICENSE'), join(licenses, `${item.id}-LICENSE`));
		rmSync(temporary, { recursive: true, force: true });
		console.log(`Bundled Node.js ${version} for ${item.id}.`);
	}
	writeFileSync(join(destination, 'runtime/node-version.json'), JSON.stringify({ version, platforms: selected.map(({ id }) => id) }, null, '\t') + '\n');
}
