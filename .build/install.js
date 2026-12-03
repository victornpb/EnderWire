import { copyFileSync, existsSync, readFileSync, readdirSync, renameSync, unlinkSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const modsDir = process.env.MC_MODS_DIR;
if (!modsDir || !existsSync(modsDir)) throw new Error('Set MC_MODS_DIR in .env to the active instance mods folder.');
const name = `${pkg.name}-${pkg.version}.jar`;
const target = realpathSync(modsDir);
const pending = join(target, `${name}.pending`);
const backups = [];
if (process.argv.includes('--activate')) {
	if (!existsSync(pending)) throw new Error(`No staged mod found at ${pending}.`);
} else copyFileSync(join('mod/build/libs', name), pending);
if (process.argv.includes('--prepare')) {
	console.log(`Prepared ${pending}. Close Minecraft, then run npm run install:mod -- --activate.`);
	process.exit(0);
}
try {
	for (const file of readdirSync(target)) {
		if (!file.startsWith(`${pkg.name}-`) || !file.endsWith('.jar')) continue;
		const original = join(target, file);
		const backup = original + `.disabled-${Date.now()}`;
		renameSync(original, backup);
		backups.push({ original, backup });
	}
	renameSync(pending, join(target, name));
} catch (error) {
	for (const { original, backup } of backups.reverse()) renameSync(backup, original);
	if (error.code === 'EBUSY' || error.code === 'EPERM') {
		console.error(`Minecraft has the installed jar locked. Close the game and run npm run install:mod -- --activate. Pending update: ${pending}`);
		process.exitCode = 1;
	} else {
		if (existsSync(pending)) unlinkSync(pending);
		throw error;
	}
}
if (!process.exitCode) console.log(`Installed ${join(modsDir, name)}. Previous versions have a disabled extension. Load this jar with Hotwire or restart Minecraft.`);
