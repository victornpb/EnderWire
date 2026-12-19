import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

const root = resolve('.');
const metadata = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const release = resolve(root, 'release');

if (!process.stdin.isTTY || !process.stdout.isTTY) {
	console.error('This installer needs an interactive terminal.');
	process.exit(1);
}

const prompt = createInterface({ input: process.stdin, output: process.stdout });

async function ask(question, fallback = '') {
	const answer = (await prompt.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
	return answer || fallback;
}

async function confirm(question, fallback = false) {
	const answer = (await ask(`${question} (${fallback ? 'Y/n' : 'y/N'})`)).toLowerCase();
	if (!answer) return fallback;
	return answer === 'y' || answer === 'yes';
}

async function chooseDestination(choices) {
	console.log('Minecraft mods folders found:');
	if (choices.length) choices.forEach((choice, index) => console.log(`  ${index + 1}) ${choice.path} (${choice.jars} mod JAR${choice.jars === 1 ? '' : 's'})`));
	else console.log('  None found.');
	console.log('  C) Enter a folder path manually');
	console.log('  Q) Cancel');
	while (true) {
		const answer = (await ask('Choose the Minecraft mods folder')).toLowerCase();
		if (answer === 'q') return '';
		if (answer === 'c') {
			const entered = (await ask('Enter the exact mods folder path')).replace(/^['"]|['"]$/g, '');
			if (!entered) continue;
			const path = resolve(entered);
			if (!isDirectory(path)) {
				if (!await confirm('Folder does not exist. Create it?')) continue;
				mkdirSync(path, { recursive: true });
			}
			return path;
		}
		const selected = Number(answer);
		if (Number.isInteger(selected) && selected >= 1 && selected <= choices.length) return choices[selected - 1].path;
		console.log('Enter one of the listed numbers, C, or Q.');
	}
}

async function setupConfig(destination) {
	console.log('\nGateway settings');
	console.log('These settings are stored in enderwire/config.json beside the mod JAR.');
	const hostChoice = (await ask('Gateway access: local only or LAN?', 'LAN')).toLowerCase();
	const host = ['local', 'localhost', '127.0.0.1'].includes(hostChoice) ? '127.0.0.1' : '0.0.0.0';
	let port = 3000;
	while (true) {
		const value = await ask('Browser gateway port (1024-65535)', '3000');
		port = Number(value);
		if (Number.isInteger(port) && port >= 1024 && port <= 65535) break;
		console.log('Enter a whole number from 1024 to 65535.');
	}
	let password = '';
	while (password.length < 4 || password.length > 128) {
		password = await ask('Choose a browser password (4-128 characters)');
		if (password.length < 4 || password.length > 128) console.log('Password must be 4-128 characters.');
	}
	const guestEnabled = await confirm('Enable read-only guest access?', false);
	let guestPassword = '';
	if (guestEnabled && await confirm('Require a separate guest password?', false)) {
		while (!guestPassword) guestPassword = await ask('Guest password');
	}
	const configPath = join(destination, metadata.name, 'config.json');
	if (existsSync(configPath)) {
		if (!await confirm('A gateway config already exists. Replace it?', false)) {
			console.log(`Kept existing settings at ${configPath}.`);
			return;
		}
	}
	mkdirSync(join(destination, metadata.name), { recursive: true });
	const config = { host, port, password, guestEnabled, guestPassword };
	writeFileSync(configPath, `${JSON.stringify(config, null, '\t')}\n`, { mode: 0o600 });
	console.log(`Saved gateway settings to ${configPath}.`);

}

function isDirectory(path) {
	try { return statSync(path).isDirectory(); }
	catch { return false; }
}

function directories(path) {
	try {
		return readdirSync(path, { withFileTypes: true })
			.map(entry => join(path, entry.name))
			.filter(directory => isDirectory(directory));
	}
	catch { return []; }
}

function nestedDirectories(path) {
	const result = [];
	const pending = [path];
	const visited = new Set();
	while (pending.length) {
		const current = pending.pop();
		let actual;
		try { actual = realpathSync(current); }
		catch { continue; }
		if (visited.has(actual)) continue;
		visited.add(actual);
		for (const directory of directories(current)) {
			result.push(directory);
			pending.push(directory);
		}
	}
	return result;
}

function modJars(path) {
	try { return readdirSync(path).filter(name => name.toLowerCase().endsWith('.jar')); }
	catch { return []; }
}

function scanModsFolders() {
	const home = homedir();
	const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
	const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
	const appSupport = join(home, 'Library', 'Application Support');
	const localShare = join(home, '.local', 'share');
	const oneClientRoots = [appData, appSupport].map(directory => join(directory, 'Polyfrost', 'OneClient'));
	const roots = [
		process.env.MINECRAFT_DIR, process.env.MC_GAME_DIR,
		join(appData, '.minecraft'),
		join(home, '.minecraft'), join(appSupport, 'minecraft'),
		join(localAppData, 'LunarClient', 'jre'), join(appData, '.lunarclient'),
		join(appData, '.minecraft', 'lunar'), join(appData, 'Dawn'), join(appData, 'Medal'),
		join(localAppData, 'Dawn'), join(localAppData, 'Medal'),
		join(home, '.lunarclient'), join(home, '.dawn'), join(home, '.medal'),
		join(appSupport, 'lunarclient'), join(appSupport, 'LunarClient'),
		join(appSupport, 'Dawn'), join(appSupport, 'Medal')
	];
	const instanceRoots = [
		process.env.PRISMLAUNCHER_DATA_DIR && join(process.env.PRISMLAUNCHER_DATA_DIR, 'instances'),
		join(appData, 'PrismLauncher', 'instances'), join(appData, 'MultiMC', 'instances'),
		join(appData, 'PolyMC', 'instances'), join(appData, 'ATLauncher', 'instances'),
		join(appData, 'gdlauncher_next', 'instances'), join(appData, 'com.modrinth.theseus', 'profiles'),
		join(appData, 'ModrinthApp', 'profiles'), join(appData, 'CurseForge', 'Minecraft', 'Instances'),
		join(appData, '.dawn', 'profiles'),
		join(home, 'curseforge', 'minecraft', 'Instances'),
		join(appSupport, 'PrismLauncher', 'instances'), join(appSupport, 'MultiMC', 'instances'),
		join(appSupport, 'PolyMC', 'instances'), join(appSupport, 'com.modrinth.theseus', 'profiles'),
		join(appSupport, 'ModrinthApp', 'profiles'), join(appSupport, 'gdlauncher_next', 'instances'),
		join(appSupport, 'CurseForge', 'Minecraft', 'Instances'),
		join(localShare, 'PrismLauncher', 'instances'), join(localShare, 'MultiMC', 'instances'),
		join(localShare, 'PolyMC', 'instances'), join(localShare, 'com.modrinth.theseus', 'profiles'),
		join(localShare, 'CurseForge', 'Minecraft', 'Instances'),
		join(home, 'Documents', 'curseforge', 'minecraft', 'Instances')
	];
	const candidates = new Map();
	function addFolder(folder) {
		try {
			const actual = realpathSync(folder);
			candidates.set(actual, { path: actual, jars: modJars(actual).length });
		} catch { }
	}
	function add(path) {
		if (!isDirectory(path)) return;
		addFolder(path);
		for (const folder of nestedDirectories(path)) if (modJars(folder).length > 0) addFolder(folder);
	}
	for (const gameRoot of roots.filter(Boolean)) add(join(gameRoot, 'mods'));
	for (const oneClientRoot of oneClientRoots) {
		const clusters = join(oneClientRoot, 'clusters');
		const mods = join(oneClientRoot, '.minecraft', 'mods');
		if (isDirectory(clusters)) {
			for (const cluster of directories(clusters)) {
				const folder = join(cluster, 'mods');
				if (isDirectory(folder)) addFolder(folder);
			}
		} else {
			add(mods);
		}
	}
	for (const lunarRoot of [join(home, '.lunarclient'), join(appSupport, 'lunarclient'), join(appSupport, 'LunarClient')]) {
		for (const profile of directories(join(lunarRoot, 'profiles'))) {
			// Lunar can group profiles by launch type before the version directory.
			for (const gameRoot of [profile, ...directories(profile)]) {
				for (const folder of directories(join(gameRoot, 'mods'))) {
					if (/^fabric(?:-|$)/i.test(basename(folder))) addFolder(folder);
				}
			}
		}
	}
	for (const instance of directories(join(appSupport, 'gdlauncher_carbon', 'data', 'instances'))) {
		add(join(instance, 'instance', 'mods'));
	}
	if (process.env.MC_MODS_DIR) add(process.env.MC_MODS_DIR);
	for (const instancesRoot of instanceRoots.filter(Boolean)) {
		for (const instance of directories(instancesRoot)) {
			for (const gameRoot of [instance, join(instance, '.minecraft'), join(instance, 'minecraft'), join(instance, 'overrides'), join(instance, 'private-game-content')]) add(join(gameRoot, 'mods'));
		}
	}
	try {
		const config = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8'));
		if (typeof config.minecraftDir === 'string' && config.minecraftDir) add(join(config.minecraftDir, 'mods'));
	} catch { }
	return [...candidates.values()].sort((left, right) => right.jars - left.jars || left.path.localeCompare(right.path));
}

async function main() {
	const releaseFiles = readdirSync(release).filter(name => name.endsWith('.jar'));
	const slug = metadata.name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');
	const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
	const modPattern = new RegExp(`^${slug}-(?:v|bridge-)(\\d+(?:\\.\\d+){1,3}(?:[-+][\\w.-]+)?)-${platform}\\.jar$`, 'i');
	function versionParts(name, pattern) { return pattern.exec(name)?.[1].split(/[.+-]/).map(part => /^\d+$/.test(part) ? Number(part) : part.toLowerCase()) || null; }
	function compareVersions(left, right) {
		for (let index = 0; index < Math.max(left.length, right.length); index++) {
			const a = left[index] ?? 0;
			const b = right[index] ?? 0;
			if (a === b) continue;
			if (typeof a === 'number' && typeof b === 'number') return a - b;
			if (typeof a === 'number') return 1;
			if (typeof b === 'number') return -1;
			return String(a).localeCompare(String(b));
		}
		return 0;
	}
	function newest(pattern) {
		const matches = releaseFiles.map(name => ({ name, version: versionParts(name, pattern) })).filter(match => match.version);
		matches.sort((left, right) => compareVersions(right.version, left.version));
		return matches[0] || null;
	}
	const mod = newest(modPattern);
	if (!mod) {
		throw new Error('Could not find a matching mod release. Run npm run build first.');
	}
	const artifacts = [{ name: mod.name, source: join(release, mod.name) }];
	console.log(`Latest matching release: ${mod.name}`);

	const choices = scanModsFolders();
	const destination = await chooseDestination(choices);
	if (!destination) return;
	const ownedFile = new RegExp(`^(?:${slug}-(?:v|bridge-|mod-|server-)[^/]+\\.(?:jar|zip)|mcremote-[^/]+\\.jar)$`, 'i');
	const existing = new Set(readdirSync(destination).filter(name => ownedFile.test(name)));
	for (const artifact of artifacts) if (existsSync(join(destination, artifact.name))) existing.add(artifact.name);
	if (existing.size) {
		console.log('These EnderWire files are already in the selected folder:');
		for (const name of existing) console.log(`  ${name}`);
		if (!await confirm('Replace these files?')) return;
	}

	const installId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
	const backupDirectory = join(destination, '.enderwire-installer-backups', installId);
	const moved = [];
	const installed = [];
	const staged = [];
	try {
		if (existing.size) mkdirSync(backupDirectory, { recursive: true });
		for (const name of existing) {
			const original = join(destination, name);
			const backup = join(backupDirectory, name);
			renameSync(original, backup);
			moved.push({ original, backup });
		}
		for (const artifact of artifacts) {
			const temporary = join(destination, `.${artifact.name}.${installId}.tmp`);
			copyFileSync(artifact.source, temporary);
			staged.push(temporary);
			renameSync(temporary, join(destination, artifact.name));
			staged.pop();
			installed.push(join(destination, artifact.name));
		}
	} catch (error) {
		for (const file of installed) rmSync(file, { force: true });
		for (const file of staged) rmSync(file, { force: true });
		for (const { original, backup } of moved.reverse()) {
			try { renameSync(backup, original); }
			catch { console.error(`Could not restore ${original}; preserved backup: ${backup}`); }
		}
		throw new Error(`Install failed. Close Minecraft if an existing mod JAR is in use. ${error.message}`);
	}

	console.log(`Installed ${mod.name} to ${destination}.`);
	if (existing.size) console.log(`Previous files are backed up in ${backupDirectory}.`);
	if (await confirm('Set up the gateway config now?', true)) await setupConfig(destination);
	console.log('Restart Minecraft to load the installed mod and settings.');
}

try {
	await main();
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
} finally {
	prompt.close();
}
