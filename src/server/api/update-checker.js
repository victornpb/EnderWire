export const DEFAULT_RELEASES_API_URL = 'https://api.github.com/repos/victornpb/EnderWire/releases?per_page=20';
export const DEFAULT_RELEASES_URL = 'https://github.com/victornpb/EnderWire/releases/latest';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 3_000;

function parseVersion(raw) {
	const cleaned = String(raw || '').trim().replace(/^v/i, '');
	const [corePart = '', prePart = ''] = cleaned.split('-', 2);
	const core = corePart.split('.').map(part => {
		const n = Number.parseInt(part, 10);
		return Number.isFinite(n) && n >= 0 ? n : 0;
	});
	while (core.length < 3) core.push(0);
	const pre = prePart ? prePart.split('.').map(token => (/^\d+$/.test(token) ? Number.parseInt(token, 10) : token.toLowerCase())) : [];
	return { core: core.slice(0, 3), pre };
}

export function compareVersions(left, right) {
	const a = parseVersion(left);
	const b = parseVersion(right);
	for (let i = 0; i < 3; i++) {
		if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
	}
	if (a.pre.length === 0 && b.pre.length === 0) return 0;
	if (a.pre.length === 0) return 1;
	if (b.pre.length === 0) return -1;
	const len = Math.max(a.pre.length, b.pre.length);
	for (let i = 0; i < len; i++) {
		const av = a.pre[i];
		const bv = b.pre[i];
		if (av === undefined) return -1;
		if (bv === undefined) return 1;
		if (av === bv) continue;
		if (typeof av === 'number' && typeof bv === 'number') return av - bv;
		if (typeof av === 'number') return -1;
		if (typeof bv === 'number') return 1;
		return av < bv ? -1 : 1;
	}
	return 0;
}

export function createUpdateChecker({
	currentVersion,
	slug = 'enderwire',
	apiUrl = DEFAULT_RELEASES_API_URL,
	releasesUrl = DEFAULT_RELEASES_URL,
	fetchImpl = globalThis.fetch,
	getSettings = () => ({ checkForUpdates: true, includePrerelease: false }),
	onAvailable = () => {}
}) {
	const listeners = new Set();
	let startupTimer;
	let intervalTimer;
	let activeCheck = null;
	let announcedVersion = '';
	let state = {
		currentVersion: String(currentVersion || ''),
		latestVersion: null,
		latestPrerelease: false,
		releaseUrl: releasesUrl,
		available: false,
		checking: false,
		checkedAt: null,
		error: null
	};

	function snapshot() {
		return { ...state };
	}

	function notify() {
		const value = snapshot();
		for (const listener of [...listeners]) {
			try { listener(value); } catch { }
		}
	}

	async function check({ includePrerelease } = {}) {
		if (activeCheck) return activeCheck;
		const prefs = getSettings() || {};
		const allowBeta = typeof includePrerelease === 'boolean' ? includePrerelease : prefs.includePrerelease === true;
		state = { ...state, checking: true, error: null };
		notify();

		const run = (async () => {
			const next = {
				currentVersion: state.currentVersion,
				latestVersion: null,
				latestPrerelease: false,
				releaseUrl: releasesUrl,
				available: false,
				checking: false,
				checkedAt: new Date().toISOString(),
				error: null
			};
			try {
				const response = await fetchImpl(apiUrl, {
					headers: {
						Accept: 'application/vnd.github+json',
						'User-Agent': slug
					},
					signal: AbortSignal.timeout(8000)
				});
				if (!response.ok) {
					next.error = `GitHub returned HTTP ${response.status}.`;
				} else {
					const releases = await response.json();
					const release = Array.isArray(releases)
						? releases.find(item => item && item.draft !== true && (allowBeta || item.prerelease !== true))
						: null;
					if (!release) {
						next.error = allowBeta ? 'No published releases found.' : 'No stable releases found.';
					} else {
						const tag = String(release.tag_name || '').replace(/^v/i, '');
						next.latestVersion = tag || null;
						next.latestPrerelease = release.prerelease === true;
						next.releaseUrl = typeof release.html_url === 'string' && /^https:\/\/github\.com\/victornpb\/EnderWire\/releases\//i.test(release.html_url)
							? release.html_url
							: releasesUrl;
						next.available = Boolean(next.latestVersion) && compareVersions(next.latestVersion, state.currentVersion) > 0;
					}
				}
			} catch (error) {
				next.error = error?.message || 'Could not check for updates.';
			}
			state = next;
			notify();
			if (next.available && next.latestVersion && next.latestVersion !== announcedVersion) {
				announcedVersion = next.latestVersion;
				try { onAvailable(snapshot()); } catch { }
			}
			return snapshot();
		})();

		activeCheck = run;
		try { return await run; }
		finally { if (activeCheck === run) activeCheck = null; }
	}

	function schedule() {
		clearTimeout(startupTimer);
		clearInterval(intervalTimer);
		const prefs = getSettings() || {};
		if (prefs.checkForUpdates === false) return;
		startupTimer = setTimeout(() => { void check(); }, STARTUP_DELAY_MS);
		intervalTimer = setInterval(() => {
			if ((getSettings() || {}).checkForUpdates !== false) void check();
		}, CHECK_INTERVAL_MS);
	}

	function syncSettings(previous, next) {
		if (!next?.checkForUpdates) {
			clearTimeout(startupTimer);
			clearInterval(intervalTimer);
			announcedVersion = '';
			if (state.available || state.error) {
				state = { ...state, available: false, error: null };
				notify();
			}
			return;
		}
		if (!previous?.checkForUpdates || previous?.includePrerelease !== next?.includePrerelease) {
			announcedVersion = '';
			schedule();
			void check({ includePrerelease: next.includePrerelease === true });
		}
	}

	function stop() {
		clearTimeout(startupTimer);
		clearInterval(intervalTimer);
	}

	function subscribe(listener) {
		listeners.add(listener);
		listener(snapshot());
		return () => listeners.delete(listener);
	}

	return { check, schedule, syncSettings, stop, snapshot, subscribe };
}
