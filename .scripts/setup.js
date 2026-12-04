import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

if (!existsSync('config.json')) {
	const config = JSON.parse(readFileSync('config.example.json', 'utf8'));
	config.password = randomBytes(24).toString('hex');
	if (existsSync('.env')) {
		const legacy = Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => {
			const separator = line.indexOf('=');
			if (separator < 1) throw new Error('Invalid legacy .env line. Preserve it and fix the format before setup.');
			return [line.slice(0, separator), line.slice(separator + 1).replace(/^"(.*)"$/, '$1')];
		}));
		if (legacy.HOST) config.host = legacy.HOST;
		if (legacy.PORT) config.port = Number(legacy.PORT);
		if (legacy.PASSWORD) config.password = legacy.PASSWORD;
		if (legacy.GUEST_ENABLED) config.guestEnabled = legacy.GUEST_ENABLED === '1';
		if (legacy.GUEST_PASSWORD) config.guestPassword = legacy.GUEST_PASSWORD;
		if (legacy.MC_GAME_DIR) config.minecraftDir = legacy.MC_GAME_DIR;
		if (config.minecraftDir) {
			try {
				const bridge = JSON.parse(readFileSync(`${config.minecraftDir}/config/enderwire.json`, 'utf8'));
				config.bridgePort = bridge.port;
				config.bridgeToken = bridge.token;
			} catch { }
		}
		const backupDir = '.local/publishing-review';
		mkdirSync(backupDir, { recursive: true });
		renameSync('.env', `${backupDir}/legacy.env`);
	}
	writeFileSync('config.json', JSON.stringify(config, null, '\t') + '\n', { mode: 0o600 });
}
mkdirSync('.githooks', { recursive: true });
writeFileSync('.githooks/pre-commit', '#!/bin/sh\nset -e\nAGENT=1 npm version patch --no-git-tag-version\ngit add package.json package-lock.json\n', { mode: 0o755 });
if (existsSync('.git/hooks') && !existsSync('.git/hooks/pre-commit')) copyFileSync('.githooks/pre-commit', '.git/hooks/pre-commit');
console.log('Local settings ready in config.json. Version hook prepared.');
