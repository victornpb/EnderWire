import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (!existsSync('.env')) {
	const gameDir = process.platform === 'win32' ? join(process.env.APPDATA, 'Polyfrost/OneClient/.minecraft') : '';
	const modsDir = gameDir ? join(gameDir, 'mods', '26.3 Fabric') : '';
	writeFileSync('.env', `HOST=0.0.0.0\nPORT=3000\nPASSWORD=foobar\nMC_GAME_DIR="${gameDir.replaceAll('\\', '/')}"\nMC_MODS_DIR="${modsDir.replaceAll('\\', '/')}"\nJAVA_HOME=""\n`, { mode: 0o600 });
}
mkdirSync('.githooks', { recursive: true });
writeFileSync('.githooks/pre-commit', '#!/bin/sh\nset -e\nAGENT=1 npm version patch --no-git-tag-version\ngit add package.json package-lock.json\n', { mode: 0o755 });
if (existsSync('.git/hooks') && !existsSync('.git/hooks/pre-commit')) copyFileSync('.githooks/pre-commit', '.git/hooks/pre-commit');
console.log('Local settings ready in .env. Version hook prepared.');
