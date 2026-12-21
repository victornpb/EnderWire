import { isDonutSmp } from '../shared/donutsmp.js';
import { BRIDGE_UNAVAILABLE_MESSAGE } from '../shared/bridge.js';
import { createServer } from 'node:http';
import { createHash, timingSafeEqual, randomBytes, generateKeyPairSync } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, extname, sep, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachSockets, readEvents, readFrames } from './socket.js';
import { createStreams } from './streams.js';
import { createAuctionHistory } from './auction-history.js';
import { createSellPreferences } from './sell-preferences.js';
import { createSellAnalytics } from './sell-analytics.js';
import { createSellService } from './sell-service.js';
import { createAutoBuildSupply } from './auto-build-supply.js';
import { prepareAction } from './actions.js';
import { createMarketRecorder } from './market-recorder.js';
import { createMarketService } from './market-service.js';
import { createMarketStore } from './market-store.js';
import { createJournal, recordJournal } from './journal.js';
import { createAccessLog } from './access-log.js';
import { createIpGuard, normalizeIpProtection, parseValidIp, validateIpProtectionPatch } from './ip-guard.js';
import { createSessions } from './sessions.js';
import { normalizeIp, resolveClientIp } from './client-ip.js';
import { createP2pHost } from './p2p-host.js';
import { createP2pIdentityStore } from './p2p-identity-store.js';
import { createUpdateChecker } from './update-checker.js';
import { DEFAULT_P2P_WEB_URL, generateP2pRoomCode, normalizeP2pRoomCode, normalizeP2pWebUrl } from '../shared/p2p.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const packagePath = existsSync(resolve(root, 'package.json')) ? resolve(root, 'package.json') : resolve(root, '../../package.json');
const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
const __APP_NAME__ = pkg.prodName || pkg.name;
const __APP_SLUG_NAME__ = pkg.name;
const __APP_TAGLINE__ = pkg.prodTagline || pkg.description;
const __APP_VERSION__ = pkg.version;

const ipLookupCache = new Map();
const IP_LOOKUP_TTL_MS = 30 * 60 * 1000;
function classifyIpScope(rawIp) {
	const ip = normalizeIp(rawIp).toLowerCase();
	if (!ip || ip === 'unknown') return 'external';
	if (ip === '::1' || ip === 'localhost' || /^127\./.test(ip)) return 'localhost';
	if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) return 'lan';
	if (/^(fe80:|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:)/i.test(ip)) return 'lan';
	return 'external';
}
async function lookupIpInfo(ip) {
	const cleanIp = parseValidIp(ip) || normalizeIp(ip);
	if (cleanIp === 'p2p') return { ip: cleanIp, scope: 'p2p', label: 'P2P WebRTC peer (IP hidden by browser)' };
	const scope = classifyIpScope(cleanIp);
	if (scope === 'localhost') return { ip: cleanIp, scope, label: 'Localhost (loopback)' };
	if (scope === 'lan') return { ip: cleanIp, scope, label: 'Private local network (LAN)' };
	const cached = ipLookupCache.get(cleanIp);
	if (cached && cached.expires > Date.now()) return cached.data;
	try {
		const res = await fetch(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, { signal: AbortSignal.timeout(4000) });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const jsonBody = await res.json();
		if (jsonBody?.success === false) {
			return { ip: cleanIp, scope, error: jsonBody.message || 'Lookup unavailable' };
		}
		const data = {
			ip: cleanIp,
			scope,
			country: jsonBody.country || '',
			countryCode: jsonBody.country_code || '',
			region: jsonBody.region || '',
			city: jsonBody.city || '',
			isp: jsonBody.connection?.isp || jsonBody.connection?.org || '',
			asn: jsonBody.connection?.asn ? `AS${jsonBody.connection.asn}` : '',
			timezone: jsonBody.timezone?.id || ''
		};
		if (ipLookupCache.size >= 200) ipLookupCache.delete(ipLookupCache.keys().next().value);
		ipLookupCache.set(cleanIp, { data, expires: Date.now() + IP_LOOKUP_TTL_MS });
		return data;
	} catch (error) {
		return { ip: cleanIp, scope, error: error?.message || 'Lookup failed' };
	}
}

function redactState(state) {
	if (!state) return state;
	const copy = { ...state };
	delete copy.autoBuild;
	if (state.player) {
		copy.player = { ...state.player };
		delete copy.player.x;
		delete copy.player.y;
		delete copy.player.z;
	}
	if (state.target) {
		copy.target = { ...state.target };
		delete copy.target.x;
		delete copy.target.y;
		delete copy.target.z;
	}
	return copy;
}

function redactSettings(value) {
	if (!value || typeof value !== 'object') return value;
	return {
		autoSellEnabled: value.autoSellEnabled === true,
		guestEnabled: value.guestEnabled === true,
		guestStreamEnabled: value.guestStreamEnabled !== false
	};
}

function normalizeAutoBuildContainers(raw) {
	if (!Array.isArray(raw)) return [];
	const seen = new Set();
	return raw.slice(0, 256).flatMap(entry => {
		if (!entry || !Number.isInteger(entry.x) || !Number.isInteger(entry.y) || !Number.isInteger(entry.z)) return [];
	const dimension = typeof entry.dimension === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(entry.dimension)
		? entry.dimension : 'minecraft:overworld';
	const key = `${dimension}:${entry.x},${entry.y},${entry.z}`;
	if (seen.has(key)) return [];
	seen.add(key);
	const kind = ['chest', 'barrel', 'shulker', 'ender_chest'].includes(entry.kind) ? entry.kind : 'chest';
	const items = Array.isArray(entry.items) ? entry.items.slice(0, 54).flatMap(item => {
		if (!item || typeof item.itemId !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item.itemId)
			|| !Number.isInteger(item.count) || item.count < 1 || typeof item.name !== 'string') return [];
		return [{ itemId: item.itemId, name: item.name.slice(0, 120), count: Math.min(item.count, 9999),
			...(typeof item.iconKey === 'string' ? { iconKey: item.iconKey.slice(0, 180) } : {}),
			...(Array.isArray(item.tooltip) ? { tooltip: item.tooltip.slice(0, 12).map(line => String(line).slice(0, 160)) } : {}),
			...(Number.isInteger(item.maxStackSize) && item.maxStackSize > 0 ? { maxStackSize: Math.min(item.maxStackSize, 999) } : {}) }];
	}) : [];
	return [{ key, kind, dimension, x: entry.x, y: entry.y, z: entry.z,
		...(Number.isInteger(entry.otherX) && Number.isInteger(entry.otherY) && Number.isInteger(entry.otherZ)
			? { doubleChest: true, otherX: entry.otherX, otherY: entry.otherY, otherZ: entry.otherZ } : {}),
		enabled: entry.enabled !== false, label: typeof entry.label === 'string' ? entry.label.trim().slice(0, 40) : '',
		...(entry.scanned === true ? { scanned: true, checkedAt: Number.isFinite(entry.checkedAt) ? entry.checkedAt : null, items } : {}),
		...(entry.unreachable === true ? { unreachable: true, unreachableReason: typeof entry.unreachableReason === 'string' ? entry.unreachableReason.slice(0, 160) : '' } : {}) }];
	});
}

function normalizeAutoBuildAuctionRules(raw) {
	if (!Array.isArray(raw)) return [];
	const seen = new Set();
	return raw.slice(0, 256).flatMap(rule => {
		if (!rule || typeof rule.itemId !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(rule.itemId)
			|| !Number.isInteger(rule.preferredQuantity) || rule.preferredQuantity < 1 || rule.preferredQuantity > 99
			|| !Number.isSafeInteger(rule.maxPrice) || rule.maxPrice < 0 || seen.has(rule.itemId)) return [];
		seen.add(rule.itemId);
		return [{ itemId: rule.itemId, preferredQuantity: rule.preferredQuantity, maxPrice: rule.maxPrice }];
	});
}

function normalizeAutoBuildItemIds(raw) {
	if (!Array.isArray(raw)) return [];
	const seen = new Set();
	for (const item of raw.slice(0, 256)) {
		if (typeof item === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item)) seen.add(item);
	}
	return [...seen];
}

function sessionTag(id) {
	if (!id) return '';
	return createHash('sha256').update(String(id)).digest('hex').slice(0, 8);
}

export function createGateway({ password, getPassword, host = '0.0.0.0', port = 3000, setHost, setOwnerPassword, guestEnabled = false, guestPassword = '', bridge, stream, dev = false, sellPreferences, sellAnalytics, orderPreferences, auctionHistoryPreferences, touchLayoutPreferences, settingsPreferences, p2pIdentityPreferences, blockedIpsPreferences, sessionPath, marketStore, recordMarket = false, journal = createJournal(), accessLog = createAccessLog(), p2pTrackers, p2pIceServers, p2pWebSocketImpl, p2pPeerConnectionImpl, checkUpdatesOnStart = false, updateFetch, updateVersion }) {
	if (typeof password !== 'string' || password.length === 0) throw new Error('The gateway password must be a nonempty string. Set it in config.json.');
	const guests = new Map();
	const sessions = createSessions(sessionPath, password);
	const cookieName = `${__APP_SLUG_NAME__}_session`;
	const sessionSeconds = 30 * 24 * 60 * 60;
	const streams = createStreams({ bridge, stream });
	const analytics = sellAnalytics ?? createSellAnalytics(null, { sellPreferences });
	const sell = createSellService({ bridge, preferences: sellPreferences, analytics, channel: streams.channel });
	const orders = createSellService({ bridge, preferences: orderPreferences, channel: streams.channel, mode: 'collect' });
	const auctionHistory = createAuctionHistory(auctionHistoryPreferences);
	function normalizeTouchOptionEntry(entry) {
		if (!entry || typeof entry !== 'object') return null;
		const out = {};
		if (Number.isFinite(entry.transparency) && entry.transparency >= 0 && entry.transparency <= 85) out.transparency = Math.round(entry.transparency / 5) * 5;
		if (Number.isFinite(entry.margin) && entry.margin >= 0 && entry.margin <= 30) out.margin = Math.round(entry.margin);
		return Object.keys(out).length ? out : null;
	}
	function normalizeTouchOptions(raw) {
		if (!raw || typeof raw !== 'object') return null;
		const normalized = {
			desktop: {
				portrait: normalizeTouchOptionEntry(raw?.desktop?.portrait),
				landscape: normalizeTouchOptionEntry(raw?.desktop?.landscape)
			},
			mobile: {
				portrait: normalizeTouchOptionEntry(raw?.mobile?.portrait),
				landscape: normalizeTouchOptionEntry(raw?.mobile?.landscape)
			}
		};
		return Object.values(normalized).some(group => group.portrait || group.landscape) ? normalized : null;
	}
	function normalizeTouchLayouts(raw) {
		const options = normalizeTouchOptions(raw?.options);
		return {
			desktop: {
				portrait: raw?.desktop?.portrait ?? null,
				landscape: raw?.desktop?.landscape ?? null
			},
			mobile: {
				portrait: raw?.mobile?.portrait ?? raw?.portrait ?? null,
				landscape: raw?.mobile?.landscape ?? raw?.landscape ?? null
			},
			...(options ? { options } : {})
		};
	}
	let touchLayouts = normalizeTouchLayouts(touchLayoutPreferences?.read());
	const settingsListeners = new Set();
	function normalizeKnownIps(raw) {
		if (!Array.isArray(raw)) return [];
		const seen = new Set();
		for (const item of raw) {
			const ip = parseValidIp(item);
			if (ip) seen.add(ip);
			if (seen.size >= 500) break;
		}
		return [...seen];
	}
	function normalizeSettings(raw) {
		const scope = raw?.networkScope;
		return {
			autoSellEnabled: raw?.autoSellEnabled === true,
			autoBuildEnabled: raw?.autoBuildEnabled === true,
			autoBuildStrictLayers: raw?.autoBuildStrictLayers === true,
			autoBuildRemoveWrong: raw?.autoBuildRemoveWrong === true,
			autoBuildRemoveExtra: raw?.autoBuildRemoveExtra === true,
			autoBuildAutoTool: raw?.autoBuildAutoTool !== false,
			autoBuildGroupingRadius: Number.isFinite(raw?.autoBuildGroupingRadius) ? Math.max(1, Math.min(32, raw.autoBuildGroupingRadius)) : 5,
			autoBuildMaxWalkBetweenPlacements: Number.isFinite(raw?.autoBuildMaxWalkBetweenPlacements) ? Math.max(0, Math.min(64, raw.autoBuildMaxWalkBetweenPlacements)) : 3,
			autoBuildSkipWater: raw?.autoBuildSkipWater !== false,
			autoBuildSkipLava: raw?.autoBuildSkipLava !== false,
			autoBuildAllowGive: raw?.autoBuildAllowGive === true,
			autoBuildMissingMaterials: raw?.autoBuildMissingMaterials === 'skip' ? 'skip' : 'pause',
			autoBuildCollectChests: raw?.autoBuildCollectChests === true,
			autoBuildCollectOrders: raw?.autoBuildCollectOrders === true,
			autoBuildBuyAuction: raw?.autoBuildBuyAuction === true,
			autoBuildStashInventory: raw?.autoBuildStashInventory === true,
			autoBuildFillContainers: raw?.autoBuildFillContainers === true,
			autoBuildMaxAuctionPrice: Number.isSafeInteger(raw?.autoBuildMaxAuctionPrice) && raw.autoBuildMaxAuctionPrice >= 0 ? raw.autoBuildMaxAuctionPrice : 0,
			autoBuildContainers: normalizeAutoBuildContainers(raw?.autoBuildContainers),
			autoBuildAuctionRules: normalizeAutoBuildAuctionRules(raw?.autoBuildAuctionRules),
			autoBuildIgnoreItems: normalizeAutoBuildItemIds(raw?.autoBuildIgnoreItems),
			autoBuildExcludeBuyItems: normalizeAutoBuildItemIds(raw?.autoBuildExcludeBuyItems),
			autoBuildExcludeOrderItems: normalizeAutoBuildItemIds(raw?.autoBuildExcludeOrderItems),
			guestEnabled: typeof raw?.guestEnabled === 'boolean' ? raw.guestEnabled : Boolean(guestEnabled),
			guestPassword: typeof raw?.guestPassword === 'string' ? raw.guestPassword : String(guestPassword || ''),
			guestStreamEnabled: typeof raw?.guestStreamEnabled === 'boolean' ? raw.guestStreamEnabled : true,
			networkScope: scope === 'localhost' || scope === 'lan' || scope === 'all' ? scope : (host === '127.0.0.1' ? 'localhost' : 'all'),
			checkForUpdates: typeof raw?.checkForUpdates === 'boolean' ? raw.checkForUpdates : true,
			includePrerelease: raw?.includePrerelease === true,
			p2pEnabled: raw?.p2pEnabled === true,
			p2pRoomCode: normalizeP2pRoomCode(raw?.p2pRoomCode || ''),
			p2pWebUrl: normalizeP2pWebUrl(raw?.p2pWebUrl || DEFAULT_P2P_WEB_URL),
			p2pIdentityEnabled: raw?.p2pIdentityEnabled === true,
			ipProtection: normalizeIpProtection(raw?.ipProtection),
			knownIps: normalizeKnownIps(raw?.knownIps)
		};
	}
	function isNetworkAllowed(ip) {
		const scope = globalSettings.networkScope;
		if (scope === 'all') return true;
		const clientScope = classifyIpScope(ip);
		if (scope === 'localhost') return clientScope === 'localhost';
		if (scope === 'lan') return clientScope === 'localhost' || clientScope === 'lan';
		return true;
	}
	function networkBlockMessage() {
		return globalSettings.networkScope === 'localhost'
			? 'Access is restricted to Localhost only. Run /enderwire host lan in Minecraft to re-enable.'
			: 'Access is restricted to Localhost and LAN only. Change Network Access in Settings or Minecraft to allow external IPs.';
	}
	let globalSettings = normalizeSettings(settingsPreferences?.read());
	let p2pIdentity = p2pIdentityPreferences?.read()?.privateKey || '';
	const ipGuard = createIpGuard({ preferences: blockedIpsPreferences, getPolicy: () => globalSettings.ipProtection });
	let p2p;
	function syncP2pFromSettings() {
		if (!p2p) return;
		if (globalSettings.p2pEnabled) {
			if (!globalSettings.p2pRoomCode) {
				globalSettings = { ...globalSettings, p2pRoomCode: generateP2pRoomCode() };
				settingsPreferences?.save(globalSettings);
			}
			if (globalSettings.p2pIdentityEnabled && !p2pIdentity) {
				const pair = generateKeyPairSync('ed25519');
				p2pIdentity = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
				p2pIdentityPreferences?.save({ privateKey: p2pIdentity });
			}
			void p2p.start({ roomCode: globalSettings.p2pRoomCode, webUrl: globalSettings.p2pWebUrl, identityEnabled: globalSettings.p2pIdentityEnabled, identity: p2pIdentity }).catch(() => {});
		} else {
			p2p.stop();
		}
	}
	const settings = {
		snapshot(isGuest = false) { return isGuest ? redactSettings(globalSettings) : structuredClone(globalSettings); },
		subscribe(listener) { settingsListeners.add(listener); listener(structuredClone(globalSettings)); return () => settingsListeners.delete(listener); },
		update(patch, { beforeP2pRestart } = {}) {
			if (!patch || Array.isArray(patch) || typeof patch !== 'object') { const error = new Error('Invalid settings payload.'); error.status = 400; error.publicMessage = error.message; throw error; }
			const previous = globalSettings;
			const next = structuredClone(globalSettings);
			if (Object.hasOwn(patch, 'autoSellEnabled')) {
				if (typeof patch.autoSellEnabled !== 'boolean') { const error = new Error('autoSellEnabled must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.autoSellEnabled = patch.autoSellEnabled;
			}
			for (const key of ['autoBuildEnabled', 'autoBuildStrictLayers', 'autoBuildRemoveWrong', 'autoBuildRemoveExtra', 'autoBuildAutoTool', 'autoBuildSkipWater', 'autoBuildSkipLava', 'autoBuildAllowGive', 'autoBuildCollectChests', 'autoBuildCollectOrders', 'autoBuildBuyAuction', 'autoBuildStashInventory', 'autoBuildFillContainers']) {
				if (Object.hasOwn(patch, key)) {
					if (typeof patch[key] !== 'boolean') { const error = new Error(`${key} must be a boolean.`); error.status = 400; error.publicMessage = error.message; throw error; }
					next[key] = patch[key];
				}
			}
			if (Object.hasOwn(patch, 'autoBuildGroupingRadius') && Number.isFinite(patch.autoBuildGroupingRadius))
				next.autoBuildGroupingRadius = Math.max(1, Math.min(32, patch.autoBuildGroupingRadius));
			if (Object.hasOwn(patch, 'autoBuildMaxWalkBetweenPlacements') && Number.isFinite(patch.autoBuildMaxWalkBetweenPlacements))
				next.autoBuildMaxWalkBetweenPlacements = Math.max(0, Math.min(64, patch.autoBuildMaxWalkBetweenPlacements));
			if (Object.hasOwn(patch, 'autoBuildMissingMaterials')) {
				if (!['pause', 'skip'].includes(patch.autoBuildMissingMaterials)) { const error = new Error('autoBuildMissingMaterials must be pause or skip.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.autoBuildMissingMaterials = patch.autoBuildMissingMaterials;
			}
			if (Object.hasOwn(patch, 'autoBuildMaxAuctionPrice')) {
				if (!Number.isSafeInteger(patch.autoBuildMaxAuctionPrice) || patch.autoBuildMaxAuctionPrice < 0) { const error = new Error('autoBuildMaxAuctionPrice must be a nonnegative integer.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.autoBuildMaxAuctionPrice = patch.autoBuildMaxAuctionPrice;
			}
			if (Object.hasOwn(patch, 'autoBuildContainers')) {
				if (!Array.isArray(patch.autoBuildContainers)) { const error = new Error('autoBuildContainers must be an array.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.autoBuildContainers = normalizeAutoBuildContainers(patch.autoBuildContainers);
			}
			if (Object.hasOwn(patch, 'autoBuildAuctionRules')) {
				if (!Array.isArray(patch.autoBuildAuctionRules)) { const error = new Error('autoBuildAuctionRules must be an array.'); error.status = 400; error.publicMessage = error.message; throw error; }
				const normalized = normalizeAutoBuildAuctionRules(patch.autoBuildAuctionRules);
				if (normalized.length !== patch.autoBuildAuctionRules.length) { const error = new Error('Each auction rule needs a unique item ID, quantity from 1 to 99, and nonnegative whole price.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.autoBuildAuctionRules = normalized;
			}
			for (const key of ['autoBuildIgnoreItems', 'autoBuildExcludeBuyItems', 'autoBuildExcludeOrderItems']) {
				if (Object.hasOwn(patch, key)) {
					if (!Array.isArray(patch[key])) { const error = new Error(`${key} must be an array.`); error.status = 400; error.publicMessage = error.message; throw error; }
					next[key] = normalizeAutoBuildItemIds(patch[key]);
				}
			}
			if (Object.hasOwn(patch, 'guestEnabled')) {
				if (typeof patch.guestEnabled !== 'boolean') { const error = new Error('guestEnabled must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.guestEnabled = patch.guestEnabled;
			}
			if (Object.hasOwn(patch, 'guestStreamEnabled')) {
				if (typeof patch.guestStreamEnabled !== 'boolean') { const error = new Error('guestStreamEnabled must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.guestStreamEnabled = patch.guestStreamEnabled;
			}
			if (Object.hasOwn(patch, 'guestPassword')) {
				if (typeof patch.guestPassword !== 'string' || patch.guestPassword.length > 200) { const error = new Error('guestPassword must be a string up to 200 characters.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.guestPassword = patch.guestPassword;
			}
			if (Object.hasOwn(patch, 'networkScope')) {
				if (patch.networkScope !== 'localhost' && patch.networkScope !== 'lan' && patch.networkScope !== 'all') { const error = new Error('networkScope must be localhost, lan, or all.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.networkScope = patch.networkScope;
			}
			if (Object.hasOwn(patch, 'checkForUpdates')) {
				if (typeof patch.checkForUpdates !== 'boolean') { const error = new Error('checkForUpdates must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.checkForUpdates = patch.checkForUpdates;
			}
			if (Object.hasOwn(patch, 'includePrerelease')) {
				if (typeof patch.includePrerelease !== 'boolean') { const error = new Error('includePrerelease must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.includePrerelease = patch.includePrerelease;
			}
			if (Object.hasOwn(patch, 'p2pEnabled')) {
				if (typeof patch.p2pEnabled !== 'boolean') { const error = new Error('p2pEnabled must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.p2pEnabled = patch.p2pEnabled;
				if (next.p2pEnabled && !next.p2pRoomCode) next.p2pRoomCode = generateP2pRoomCode();
			}
			if (Object.hasOwn(patch, 'p2pIdentityEnabled')) {
				if (typeof patch.p2pIdentityEnabled !== 'boolean') { const error = new Error('p2pIdentityEnabled must be a boolean.'); error.status = 400; error.publicMessage = error.message; throw error; }
				next.p2pIdentityEnabled = patch.p2pIdentityEnabled;
			}
			if (Object.hasOwn(patch, 'p2pRoomCode')) {
				if (typeof patch.p2pRoomCode !== 'string') { const error = new Error('p2pRoomCode must be a string.'); error.status = 400; error.publicMessage = error.message; throw error; }
				const trimmed = patch.p2pRoomCode.trim();
				if (trimmed === '') next.p2pRoomCode = '';
				else {
					const normalized = normalizeP2pRoomCode(trimmed);
					if (!normalized) { const error = new Error('p2pRoomCode must be 6-64 lowercase letters, digits, or hyphens.'); error.status = 400; error.publicMessage = error.message; throw error; }
					next.p2pRoomCode = normalized;
				}
			}
			if (Object.hasOwn(patch, 'p2pWebUrl')) {
				if (typeof patch.p2pWebUrl !== 'string' || patch.p2pWebUrl.length > 300) { const error = new Error('p2pWebUrl must be a valid http(s) URL.'); error.status = 400; error.publicMessage = error.message; throw error; }
				const trimmed = patch.p2pWebUrl.trim();
				if (trimmed === '') next.p2pWebUrl = DEFAULT_P2P_WEB_URL;
				else {
					try {
						const parsed = new URL(trimmed);
						if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error();
						next.p2pWebUrl = normalizeP2pWebUrl(trimmed);
					} catch {
						const error = new Error('p2pWebUrl must be a valid http(s) URL.'); error.status = 400; error.publicMessage = error.message; throw error;
					}
				}
			}
			if (Object.hasOwn(patch, 'ipProtection')) {
				next.ipProtection = validateIpProtectionPatch(patch.ipProtection, next.ipProtection);
			}
			if (Object.hasOwn(patch, 'knownIps')) {
				if (!Array.isArray(patch.knownIps)) { const error = new Error('knownIps must be an array.'); error.status = 400; error.publicMessage = error.message; throw error; }
				const seen = new Set();
				for (const item of patch.knownIps) {
					const ip = parseValidIp(item);
					if (!ip) { const error = new Error(`Invalid IP in knownIps: ${item}`); error.status = 400; error.publicMessage = error.message; throw error; }
					seen.add(ip);
					if (seen.size > 500) { const error = new Error('knownIps cannot exceed 500 entries.'); error.status = 400; error.publicMessage = error.message; throw error; }
				}
				next.knownIps = [...seen];
			}
			settingsPreferences?.save(next);
			globalSettings = next;
			const value = structuredClone(globalSettings);
			for (const listener of [...settingsListeners]) listener(value);
			if (previous.p2pEnabled !== next.p2pEnabled || previous.p2pRoomCode !== next.p2pRoomCode || previous.p2pWebUrl !== next.p2pWebUrl || previous.p2pIdentityEnabled !== next.p2pIdentityEnabled) {
				try { beforeP2pRestart?.(value); } catch { }
				syncP2pFromSettings();
			}
			if (previous.networkScope !== next.networkScope) {
				server?.closeSockets?.revokeDisallowedNetwork(isNetworkAllowed, networkBlockMessage());
				if (next.networkScope !== 'localhost' && liveHost === '127.0.0.1' && setHost) {
					void Promise.resolve(setHost('0.0.0.0')).then(() => { liveHost = '0.0.0.0'; }).catch(() => {});
				}
			}
			if (previous.checkForUpdates !== next.checkForUpdates || previous.includePrerelease !== next.includePrerelease) {
				updateChecker?.syncSettings(previous, next);
			}
			if (previous.guestEnabled && !next.guestEnabled) {
				if (guests.size) {
					guests.clear();
					accessLog.record({ role: 'guest', event: 'revoked', channel: 'session', detail: 'Guest access disabled' });
				}
				server?.closeSockets?.revokeAllGuests('Guest access disabled');
			} else if (previous.guestPassword !== next.guestPassword) {
				if (guests.size) {
					guests.clear();
					accessLog.record({ role: 'guest', event: 'revoked', channel: 'session', detail: 'Guest password changed' });
				}
				server?.closeSockets?.revokeAllGuests('Guest password changed');
			} else if (previous.guestStreamEnabled && !next.guestStreamEnabled) {
				server?.closeSockets?.revokeGuestStreams();
			}
			return value;
		}
	};
	const autoBuild = createAutoBuildSupply({ bridge, channel: streams.channel, settings });
	const marketDatabase = marketStore || createMarketStore();
	const market = createMarketService({ bridge, channel: streams.channel, store: marketDatabase });
	let recorder; let journalRecorder;
	let passwordWatch;
	let livePassword = password;
	let liveHost = host;
	const livePort = port;
	async function watchPassword() {
		if (!getPassword) return;
		try {
			const next = await getPassword();
			if (next !== livePassword) {
				livePassword = next;
				for (const id of sessions.keys()) sessions.delete(id);
				guests.clear();
				server.closeSockets();
			}
		} catch {
			for (const id of sessions.keys()) sessions.delete(id);
			guests.clear();
			server.closeSockets();
		}
		passwordWatch = setTimeout(() => { void watchPassword(); }, 5000);
	}
	function revokeIpConnections(targetIp, reason = 'IP blocked') {
		const ip = parseValidIp(targetIp);
		if (!ip) return;
		for (const [id, info] of guests) {
			if (parseValidIp(info.ip) === ip) guests.delete(id);
		}
		server?.closeSockets?.revokeIp(ip, reason);
	}
	async function dispatch(method, body, context = {}) {
		if (method === 'blocked-ips') return { status: 200, body: ipGuard.snapshot() };
		if (method === 'block-ip') {
			const targetIp = parseValidIp(body?.ip);
			if (!targetIp) return { status: 400, body: { error: 'Enter a valid IPv4 or IPv6 address.' } };
			if (context.clientIp && targetIp === parseValidIp(context.clientIp)) return { status: 400, body: { error: 'Cannot block your own current IP address.' } };
			try {
				const entry = ipGuard.block(targetIp, { reason: body?.reason, source: 'manual', minutes: body?.minutes });
				revokeIpConnections(entry.ip, entry.reason);
				accessLog.record({ role: 'owner', event: 'ip-blocked', ip: entry.ip, channel: 'session', detail: entry.reason });
				return { status: 200, body: { ok: true, entry, ...ipGuard.snapshot() } };
			} catch (error) {
				return { status: error.status || 400, body: { error: error.publicMessage || error.message } };
			}
		}
		if (method === 'unblock-ip') {
			try {
				const result = ipGuard.unblock(body?.ip);
				if (result.removedBlock || result.removedAttempt) {
					accessLog.record({ role: 'owner', event: 'ip-unblocked', ip: result.ip, channel: 'session', detail: result.removedBlock ? 'Unblocked by owner' : 'Cooldown cleared by owner' });
				}
				return { status: 200, body: { ok: true, ...ipGuard.snapshot() } };
			} catch (error) {
				return { status: error.status || 400, body: { error: error.publicMessage || error.message } };
			}
		}
		if (method === 'journal') return { status: 200, body: journal.snapshot() };
		if (method === 'journal-history') {
			const beforeId = body?.beforeId === undefined || body?.beforeId === null ? null : Number(body.beforeId);
			if (beforeId !== null && (!Number.isInteger(beforeId) || beforeId < 1)) return { status: 400, body: { error: 'Invalid beforeId cursor.' } };
			const limit = body?.limit === undefined ? 100 : Number(body.limit);
			if (!Number.isInteger(limit) || limit < 1 || limit > 200) return { status: 400, body: { error: 'Invalid history limit.' } };
			const streams = body?.streams === undefined ? ['chat', 'event'] : body.streams;
			if (!Array.isArray(streams) || streams.some(s => s !== 'chat' && s !== 'event')) return { status: 400, body: { error: 'Invalid log streams.' } };
			return { status: 200, body: journal.history({ beforeId, limit, streams }) };
		}
		if (method === 'access') return { status: 200, body: accessLog.snapshot() };
		if (method === 'access-history') {
			const beforeId = body?.beforeId === undefined || body?.beforeId === null ? null : Number(body.beforeId);
			if (beforeId !== null && (!Number.isInteger(beforeId) || beforeId < 1)) return { status: 400, body: { error: 'Invalid beforeId cursor.' } };
			const limit = body?.limit === undefined ? 100 : Number(body.limit);
			if (!Number.isInteger(limit) || limit < 1 || limit > 200) return { status: 400, body: { error: 'Invalid history limit.' } };
			return { status: 200, body: accessLog.history({ beforeId, limit }) };
		}
		if (method === 'settings') return { status: 200, body: settings.snapshot() };
		if (method === 'save-settings') {
			try { return { status: 200, body: settings.update(body) }; }
			catch (error) { return { status: error.status || 500, body: { error: error.publicMessage || 'Could not save global settings on the server.' } }; }
		}
		if (method === 'p2p-status') return { status: 200, body: p2p.snapshot() };
		if (method === 'p2p-rotate') {
			const nextCode = generateP2pRoomCode();
			let rotationFinished = false;
			settings.update({ p2pRoomCode: nextCode }, {
				beforeP2pRestart: () => {
					if (typeof context.p2pAdapter?.finishRotation !== 'function' || typeof context.requestId !== 'string') return;
					context.p2pAdapter.finishRotation(JSON.stringify({ type: 'response', id: context.requestId, status: 200, body: { roomCode: nextCode } }));
					rotationFinished = true;
				}
			});
			if (rotationFinished) return { status: 200, body: { roomCode: nextCode }, rotationFinished: true };
			return { status: 200, body: { ...p2p.snapshot(), roomCode: nextCode } };
		}
		if (method === 'update-status') return { status: 200, body: updateChecker.snapshot() };
		if (method === 'auto-build-status') return { status: 200, body: autoBuild.snapshot() };
		if (method === 'check-updates') return { status: 200, body: await updateChecker.check() };
		if (method === 'network-config') {
			return { status: 200, body: { host: liveHost, port: livePort, canChangeHost: Boolean(setHost), canChangePassword: Boolean(setOwnerPassword) } };
		}
		if (method === 'save-network-config') {
			const nextHost = body?.host;
			if (nextHost !== '127.0.0.1' && nextHost !== '0.0.0.0') return { status: 400, body: { error: 'Host must be 127.0.0.1 (localhost) or 0.0.0.0 (LAN).' } };
			if (!setHost) return { status: 501, body: { error: 'Changing gateway host is not supported in this runtime. Use /enderwire host local|lan in Minecraft.' } };
			try {
				await setHost(nextHost);
				liveHost = nextHost;
				return { status: 200, body: { ok: true, host: liveHost, port: livePort } };
			} catch (error) {
				return { status: error.status || 500, body: { error: error.publicMessage || error.message || 'Could not update gateway host.' } };
			}
		}
		if (method === 'set-owner-password') {
			const nextPassword = typeof body?.password === 'string' ? body.password.trim() : '';
			if (nextPassword.length < 4 || nextPassword.length > 128) return { status: 400, body: { error: 'Password must be 4-128 characters.' } };
			if (!setOwnerPassword) return { status: 501, body: { error: 'Changing owner password is not supported in this runtime. Use /enderwire password <pw> in Minecraft.' } };
			try {
				await setOwnerPassword(nextPassword);
				livePassword = nextPassword;
				for (const id of sessions.keys()) sessions.delete(id);
				accessLog.record({ role: 'owner', event: 'revoked', ip: context.clientIp || '', userAgent: context.userAgent || '', channel: 'session', detail: 'Owner password changed' });
				setTimeout(() => server?.closeSockets?.(), 150);
				return { status: 200, body: { ok: true } };
			} catch (error) {
				return { status: error.status || 500, body: { error: error.publicMessage || error.message || 'Could not update owner password.' } };
			}
		}
		if (method === 'disconnect-guest') {
			const id = typeof body?.id === 'string' ? body.id : '';
			const info = guests.get(id);
			guests.delete(id);
			const revoked = server.closeSockets.revokeSession(id, 'Disconnected by owner');
			accessLog.record({
				role: 'guest',
				event: 'revoked',
				ip: info?.ip || revoked?.ip || '',
				userAgent: info?.userAgent || revoked?.userAgent || '',
				channel: 'session',
				detail: 'Disconnected by owner',
				sessionTag: sessionTag(id),
				isP2p: Boolean(revoked?.isP2p)
			});
			return { status: 200, body: { ok: true } };
		}
		if (method === 'disconnect-all-guests') {
			const hadHttpGuests = guests.size > 0;
			if (hadHttpGuests) guests.clear();
			const revokedCount = server.closeSockets.revokeAllGuests('Disconnected by owner');
			if (hadHttpGuests || revokedCount > 0) {
				accessLog.record({ role: 'guest', event: 'revoked', ip: context.clientIp || '', userAgent: context.userAgent || '', channel: 'session', detail: 'Disconnected all guests', isP2p: Boolean(context.p2pAdapter) });
			}
			return { status: 200, body: { ok: true } };
		}
		if (method === 'ip-lookup') {
			const targetIp = normalizeIp(body?.ip || '');
			if (!targetIp || targetIp === 'unknown') return { status: 400, body: { error: 'Valid IP address is required' } };
			return { status: 200, body: await lookupIpInfo(targetIp) };
		}
		if (method === 'touch-layouts') return { status: 200, body: touchLayouts };
		if (method === 'save-touch-layout') {
			const { device = 'mobile', orientation, layout, options } = body;
			if (device !== 'desktop' && device !== 'mobile') return { status: 400, body: { error: 'Invalid touch layout device.' } };
			if (orientation !== 'portrait' && orientation !== 'landscape') return { status: 400, body: { error: 'Invalid touch layout orientation.' } };
			const hasLayout = Object.hasOwn(body, 'layout');
			const hasOptions = Object.hasOwn(body, 'options');
			let nextLayout = touchLayouts[device][orientation];
			if (hasLayout) {
				nextLayout = null;
				if (layout !== null) {
					nextLayout = {};
					const requiredIds = ['stick', 'jump', 'sneak', 'sprint', 'attack', 'use'];
					const optionalIds = ['keyboard'];
					for (const id of [...requiredIds, ...optionalIds]) {
						const item = layout?.[id];
						if (item == null && optionalIds.includes(id)) continue;
						if (item?.unit === 'ratio') {
							if (![item.x, item.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)
								|| ![item.width, item.height].every(value => Number.isFinite(value) && value > 0 && value <= 1)
								|| item.x + item.width > 1.0001 || item.y + item.height > 1.0001) {
								return { status: 400, body: { error: 'Invalid touch control position or size.' } };
							}
							nextLayout[id] = { x: item.x, y: item.y, width: item.width, height: item.height, unit: 'ratio' };
							continue;
						}
						if (!item || ![item.x, item.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)
							|| ![item.width, item.height].every(value => Number.isFinite(value) && value >= 1 && value <= 8192)
							|| (id === 'stick' && item.width !== item.height)) {
							return { status: 400, body: { error: 'Invalid touch control position or size.' } };
						}
						const normalized = { x: item.x, y: item.y, width: item.width, height: item.height };
						if (item.unit === 'grid') {
							if (!['left', 'right'].includes(item.anchorX) || !['top', 'bottom'].includes(item.anchorY)
								|| ![item.offsetX, item.offsetY].every(value => Number.isFinite(value) && value >= 0 && value <= 1000)) {
								return { status: 400, body: { error: 'Invalid touch control grid anchor.' } };
							}
							normalized.unit = 'grid';
							normalized.anchorX = item.anchorX;
							normalized.offsetX = item.offsetX;
							normalized.anchorY = item.anchorY;
							normalized.offsetY = item.offsetY;
						}
						nextLayout[id] = normalized;
					}
				}
			}
			let nextOptions = touchLayouts.options ? structuredClone(touchLayouts.options) : null;
			if (hasOptions) {
				if (options !== null) {
					if (typeof options !== 'object' || Array.isArray(options)) return { status: 400, body: { error: 'Invalid touch layout options.' } };
					if (options.transparency !== undefined && (!Number.isFinite(options.transparency) || options.transparency < 0 || options.transparency > 85)) return { status: 400, body: { error: 'Invalid touch transparency.' } };
					if (options.margin !== undefined && (!Number.isFinite(options.margin) || options.margin < 0 || options.margin > 30)) return { status: 400, body: { error: 'Invalid touch side margin.' } };
				}
				const base = nextOptions || { desktop: { portrait: null, landscape: null }, mobile: { portrait: null, landscape: null } };
				base[device][orientation] = options === null ? null : normalizeTouchOptionEntry({ ...base[device][orientation], ...options });
				nextOptions = normalizeTouchOptions(base);
			}
			const next = {
				desktop: { ...touchLayouts.desktop },
				mobile: { ...touchLayouts.mobile },
				...(nextOptions ? { options: nextOptions } : {})
			};
			if (hasLayout) next[device] = { ...next[device], [orientation]: nextLayout };
			try { touchLayoutPreferences?.save(next); }
			catch { return { status: 500, body: { error: 'Could not save the touch layout on the server.' } }; }
			touchLayouts = next;
			return { status: 200, body: touchLayouts };
		}
		try {
			const result = await execute(method, body);
			if (!['state', 'capabilities', 'sell-status', 'sell-analytics', 'orders-status', 'auto-build-status', 'market-status', 'market-catalog', 'market-history', 'auction-history', 'journal-history', 'settings', 'access', 'access-history', 'blocked-ips'].includes(method) && !(method === 'action' && ['input', 'menu-pointer'].includes(body?.action))) {
				try { journal.event((method === 'action' && typeof body?.action === 'string' ? body.action : method) + (result.status >= 400 ? ' failed: ' + result.body.error : ' requested.'), { kind: result.status >= 400 ? 'error' : 'info' }); } catch (error) { journal.failure('Log recording failed: ' + error.message); }
			}
			return result;
		} catch (error) {
			try { journal.event(method + ' failed: ' + (error.publicMessage || error.message), { kind: 'error' }); } catch (failure) { journal.failure('Log recording failed: ' + failure.message); }
			throw error;
		}
	}
	async function execute(method, body) {
		if (method === 'auction-history') { try { return { status: 200, body: auctionHistory(body) }; } catch (error) { return { status: 400, body: { error: error.message } }; } }
		if (method === 'market-catalog' || method === 'market-history') {
			const state = await bridge('/state', 'GET');
			if (state.status >= 400 || !isDonutSmp(state.body)) return { status: 409, body: { error: 'Connect to DonutSMP to use the Market.' } };
		}
		if (method === 'market-status') return { status: 200, body: market.snapshot() };
		if (method === 'market-catalog') { try { return { status: 200, body: await market.catalog(body) }; } catch (error) { return { status: 400, body: { error: error.message } }; } }
		if (method === 'market-history') { try { return { status: 200, body: await market.history(body) }; } catch (error) { return { status: 400, body: { error: error.message } }; } }
		if (method === 'market-start') {
			if (sell.active() || orders.active() || autoBuild.active()) return { status: 409, body: { error: 'Stop the current inventory job before searching the market.' } };
			return { status: 200, body: await market.start(body) };
		}
		if (['sell-start', 'sell-resume', 'orders-collect', 'orders-resume', 'market-start'].includes(method) && autoBuild.active()) return { status: 409, body: { error: 'Stop Auto Build before starting another inventory job.' } };
		if ((market.active() || autoBuild.active()) && ['sell-start', 'sell-resume', 'sell-refresh', 'sell-refresh-containers', 'orders-collect', 'orders-resume'].includes(method)) return { status: 409, body: { error: 'Stop the market search or Auto Build before starting an inventory job.' } };
		if (method === 'orders-status') return { status: 200, body: orders.snapshot() };
		if (['orders-collect', 'orders-resume'].includes(method)) {
			if (sell.active() || autoBuild.active()) return { status: 409, body: { error: 'Stop Auto Build or auto sell before starting a separate order collection.' } };
			return { status: 200, body: await (method === 'orders-collect' ? orders.start(body) : orders.resume(body)) };
		}
		if ((orders.active() || autoBuild.active()) && ['sell-start', 'sell-resume', 'sell-refresh', 'sell-refresh-containers'].includes(method)) return { status: 409, body: { error: 'Stop Auto Build or order collection before starting auto sell.' } };
		if (method === 'sell-status') return { status: 200, body: sell.snapshot() };
		if (method === 'sell-analytics') return { status: 200, body: sell.analytics(body ?? {}) };
		if (method === 'sell-configure') return { status: 200, body: sell.configure(body) };
		if (method === 'sell-resume') return { status: 200, body: await sell.resume(body) };
		if (method === 'sell-start') return { status: 200, body: await sell.start(body) };
		if (method === 'sell-refresh') return { status: 200, body: sell.refreshAuction(body) };
		if (method === 'sell-containers') return { status: 200, body: sell.setContainers(body) };
		if (method === 'sell-refresh-containers') return { status: 200, body: sell.refreshContainers(body) };
		if (method === 'sell-skip-cooldown') return { status: 200, body: sell.skipCooldown(body) };
		if (method === 'sell-toggle') return { status: 200, body: sell.toggle(body) };
		if (method === 'suggest') {
			const text = typeof body?.text === 'string' ? body.text : '';
			if (text.length > 256) return { status: 400, body: { error: 'text must be at most 256 characters.' } };
			const cursor = Number.isInteger(body?.cursor) ? Math.max(0, Math.min(text.length, body.cursor)) : text.length;
			const response = await bridge('/suggest', 'POST', { text, cursor, explicit: Boolean(body?.explicit) });
			if (response.status >= 400) return { status: 200, body: { start: cursor, end: cursor, items: [] } };
			return response;
		}
		if (method === 'connect') {
			if (!body || typeof body.address !== 'string' || body.address.length < 1 || body.address.length > 255 || /[\u0000-\u0020\u007f]/.test(body.address)) return { status: 400, body: { error: 'address must be a nonempty server address without whitespace or control characters.' } };
			sell.cancel(); orders.cancel(); market.cancel(); autoBuild.cancel();
			return bridge('/connect', 'POST', { address: body.address });
		}
		if (method === 'disconnect') {
			sell.cancel(); orders.cancel(); market.cancel(); autoBuild.cancel();
			return bridge('/disconnect', 'POST', {});
		}
		if (method === 'stop') { sell.cancel(); orders.cancel(); market.cancel(); autoBuild.cancel(); }
		const releasingInput = body?.action === 'input' && Array.isArray(body.controls) && body.controls.length === 0
			&& (body.keyboard === undefined || Array.isArray(body.keyboard) && body.keyboard.every(event => event?.action === 0));
		if ((sell.active() || orders.active() || market.active() || autoBuild.controlsGame()) && (method === 'enable' || method === 'action' && !releasingInput && body?.action !== 'auto-build')) return { status: 409, body: { error: 'An inventory job is running. Stop it before issuing manual actions.' } };
		if (method === 'action') {
			if (body?.action === 'auto-build') {
				if (['start', 'inspect-containers'].includes(body.operation) && (sell.active() || orders.active() || market.active()))
					return { status: 409, body: { error: 'Stop the current inventory job before starting Auto Build.' } };
				return autoBuild.action(body);
			}
			try { body = prepareAction(body); }
			catch (error) { return { status: 400, body: { error: error.message } }; }
		}
		return bridge(`/${method}`, ['state', 'capabilities'].includes(method) ? 'GET' : 'POST', body);
	}
	function sessionId(request) {
		for (const part of (request.headers.cookie || '').split(';')) {
			const value = part.trim();
			if (value.startsWith(cookieName + '=')) return value.slice(cookieName.length + 1);
		}
		return '';
	}
	function guestSession(request) {
		const guest = guests.get(sessionId(request));
		if (guest && guest.expires > Date.now()) return guest;
		if (guest) guests.delete(sessionId(request));
		return null;
	}
	function hasSession(request) {
		const id = sessionId(request);
		const expires = sessions.get(id);
		if (expires > Date.now()) return true;
		if (expires) sessions.delete(id);
		return false;
	}
	function sessionCookie(request, id, seconds) {
		return `${cookieName}=${id}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${request.socket.encrypted ? '; Secure' : ''}`;
	}
	function authenticateGuest(address, value) {
		return checkPassword(address, value, globalSettings.guestPassword);
	}
	async function authenticate(address, value) { return checkPassword(address, value, getPassword ? await getPassword() : password); }
	function postBridgeMessage(text) {
		try { Promise.resolve(bridge('/message', 'POST', { text })).catch(() => {}); }
		catch { }
	}
	function checkPassword(address, value, expectedPassword) {
		const guard = ipGuard.check(address);
		if (!guard.allowed) return guard;
		const actual = Buffer.from(typeof value === 'string' ? value : '');
		const expected = Buffer.from(expectedPassword);
		if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
			ipGuard.recordSuccess(address);
			return { status: 200 };
		}
		const failure = ipGuard.recordFailure(address);
		if (failure.code === 'auto-blocked') revokeIpConnections(address, failure.blockedEntry.reason);
		return failure;
	}
	const server = createServer(async (request, response) => {
		response.setHeader('X-Content-Type-Options', 'nosniff');
		response.setHeader('Referrer-Policy', 'no-referrer');
		response.setHeader('Cache-Control', 'no-store');
		response.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
		function json(status, data) {
			response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
			response.end(JSON.stringify(data));
		}
		try {
			const url = new URL(request.url, 'http://localhost');
			if (url.pathname === '/api/health' && request.method === 'GET') {
				json(200, { ok: true, name: __APP_NAME__, slug: __APP_SLUG_NAME__, tagline: __APP_TAGLINE__, version: __APP_VERSION__ });
				return;
			}
			if (url.pathname.startsWith('/api/')) {
				const origin = request.headers.origin;
				if (origin && (!['http:', 'https:'].includes(new URL(origin).protocol) || new URL(origin).host !== request.headers.host)) {
					json(403, { error: 'Cross-origin requests are not allowed' });
					return;
				}
				const clientIp = resolveClientIp(request);
				const clientUa = request.headers['user-agent'] || '';
				if (!isNetworkAllowed(clientIp)) {
					json(403, { error: networkBlockMessage() });
					return;
				}
				if (ipGuard.isBlocked(clientIp)) {
					const blockCheck = ipGuard.check(clientIp);
					if (ipGuard.shouldLogBlocked(clientIp)) {
						accessLog.record({ role: guestSession(request) ? 'guest' : 'owner', event: 'login-blocked', ip: clientIp, userAgent: clientUa, channel: 'session', detail: 'Blocked IP' });
					}
					if (blockCheck.retryAfterSec) response.setHeader('Retry-After', String(blockCheck.retryAfterSec));
					json(403, { error: blockCheck.error });
					return;
				}
				if (url.pathname === '/api/session' && request.method === 'GET') {
					const guest = guestSession(request);
					const session = {
						authenticated: Boolean(guest || hasSession(request)),
						guestEnabled: globalSettings.guestEnabled === true,
						guestPasswordRequired: globalSettings.guestPassword.length > 0
					};
					if (guest) session.role = 'guest';
					json(200, session);
					return;
				}
				if (url.pathname === '/api/session' && request.method === 'POST' && request.headers['x-role'] === 'guest') {
					if (!globalSettings.guestEnabled) {
						accessLog.record({ role: 'guest', event: 'login-blocked', ip: clientIp, userAgent: clientUa, channel: 'session', detail: 'Guest access disabled' });
						json(403, { error: 'Guest access is disabled' }); return;
					}
					const auth = authenticateGuest(clientIp, request.headers['x-password']);
					if (auth.status !== 200) {
						const eventName = auth.code === 'auto-blocked' ? 'ip-blocked' : auth.status === 429 || auth.status === 403 ? 'login-blocked' : 'login-failed';
						const detail = auth.code === 'auto-blocked' ? auth.blockedEntry.reason : auth.status === 429 ? 'Login cooldown' : auth.status === 403 ? 'Blocked IP' : 'Invalid password';
						accessLog.record({ role: 'guest', event: eventName, ip: clientIp, userAgent: clientUa, channel: 'session', detail, ...(detail === 'Invalid password' ? { attempt: String(request.headers['x-password'] ?? '') } : {}) });
						if (auth.retryAfterSec) response.setHeader('Retry-After', String(auth.retryAfterSec));
						json(auth.status, { error: auth.error || 'Guest authentication failed' }); return;
					}
					const id = randomBytes(32).toString('hex');
					guests.set(id, { expires: Date.now() + sessionSeconds * 1000, connectedAt: Date.now(), ip: clientIp, userAgent: clientUa });
					accessLog.record({ role: 'guest', event: 'login-ok', ip: clientIp, userAgent: clientUa, channel: 'session', sessionTag: sessionTag(id) });
					response.setHeader('Set-Cookie', sessionCookie(request, id, sessionSeconds));
					json(200, { ok: true, role: 'guest' }); return;
				}
				if (url.pathname === '/api/session' && request.method === 'DELETE') {
					const wasGuest = Boolean(guestSession(request));
					if (!wasGuest && (sell.active() || orders.active() || market.active() || autoBuild.active())) { sell.cancel(); orders.cancel(); market.cancel(); void autoBuild.cancel(); try { await bridge('/stop', 'POST', {}); } catch { } }
					const id = sessionId(request);
					if (wasGuest) guests.delete(id);
					else sessions.delete(id);
					server.closeSockets.revokeSession(id, 'Signed out');
					response.setHeader('Set-Cookie', sessionCookie(request, '', 0));
					json(200, { ok: true }); return;
				}
				const guest = guestSession(request);
				const auth = guest || hasSession(request) ? { status: 200 } : await authenticate(clientIp, request.headers['x-password']);
				if (auth.status !== 200) {
					const eventName = auth.code === 'auto-blocked' ? 'ip-blocked' : auth.status === 429 || auth.status === 403 ? 'login-blocked' : 'login-failed';
					const detail = auth.code === 'auto-blocked' ? auth.blockedEntry.reason : auth.status === 429 ? 'Login cooldown' : auth.status === 403 ? 'Blocked IP' : 'Invalid password';
					accessLog.record({ role: 'owner', event: eventName, ip: clientIp, userAgent: clientUa, channel: 'session', detail, ...(detail === 'Invalid password' ? { attempt: String(request.headers['x-password'] ?? '') } : {}) });
					if (auth.retryAfterSec) response.setHeader('Retry-After', String(auth.retryAfterSec));
					json(auth.status, { error: auth.error || 'Password is invalid' }); return;
				}
				if (url.pathname === '/api/session' && request.method === 'POST') {
					if (guest) { json(403, { error: 'Sign out before switching accounts' }); return; }
					for (const [id, expires] of sessions) if (expires <= Date.now()) sessions.delete(id);
					if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value);
					const id = randomBytes(32).toString('hex');
					sessions.set(id, Date.now() + sessionSeconds * 1000);
					accessLog.record({ role: 'owner', event: 'login-ok', ip: clientIp, userAgent: clientUa, channel: 'session', sessionTag: sessionTag(id) });
					response.setHeader('Set-Cookie', sessionCookie(request, id, sessionSeconds));
					json(200, { ok: true }); return;
				}
				if (url.pathname === '/api/auto-build/debug') {
					response.setHeader('Cache-Control', 'no-store');
					if (guest) { json(403, { error: 'Owner access required' }); return; }
					if (request.method !== 'GET') { json(405, { error: 'Method not allowed' }); return; }
					const allowed = new Set(['center', 'radius', 'history', 'steps', 'planOffset', 'planLimit', 'probe', 'inventory']);
					const body = {};
					for (const [key, value] of url.searchParams) {
						if (!allowed.has(key) || Object.hasOwn(body, key)) { json(400, { error: `Invalid query parameter: ${key}` }); return; }
						if (key === 'center') {
							if (!['player', 'target'].includes(value) && !/^-?\d+,-?\d+,-?\d+$/.test(value)) { json(400, { error: 'center must be player, target, or x,y,z.' }); return; }
							body[key] = value;
						} else if (key === 'probe') {
							if (!/^-?\d+,-?\d+,-?\d+$/.test(value)) { json(400, { error: 'probe must be x,y,z.' }); return; }
							body[key] = value;
						} else if (key === 'inventory') {
							if (!['0', '1'].includes(value)) { json(400, { error: 'inventory must be 0 or 1.' }); return; }
							body[key] = value === '1';
						} else {
							const bounds = { radius: [0, 6], history: [0, 200], steps: [0, 100], planOffset: [0, 500000], planLimit: [0, 500] }[key];
							if (!bounds) { json(400, { error: `Invalid query parameter: ${key}` }); return; }
							const num = Number(value);
							if (!/^\d+$/.test(value) || !Number.isSafeInteger(num) || num < bounds[0] || num > bounds[1]) { json(400, { error: `${key} must be an integer from ${bounds[0]} to ${bounds[1]}.` }); return; }
							body[key] = num;
						}
					}
					const result = await bridge('/auto-build/debug', 'POST', body);
					json(result.status, result.body); return;
				}
				if (url.pathname === '/api/blocked-ips') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					if (request.method === 'GET') { json(200, { ...ipGuard.snapshot(), yourIp: clientIp }); return; }
					if (request.method === 'DELETE') {
						const result = await dispatch('unblock-ip', { ip: url.searchParams.get('ip') || '' }, { clientIp });
						json(result.status, result.body); return;
					}
				}
				if (url.pathname === '/api/ip-lookup' && request.method === 'GET') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					const targetIp = normalizeIp(url.searchParams.get('ip') || '');
					if (!targetIp || targetIp === 'unknown') { json(400, { error: 'Valid IP address is required' }); return; }
					json(200, await lookupIpInfo(targetIp)); return;
				}
				if (url.pathname === '/api/p2p' && request.method === 'GET') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					json(200, p2p.snapshot()); return;
				}
				if (url.pathname === '/api/p2p' && request.method === 'POST') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					const chunks = [];
					let size = 0;
					for await (const chunk of request) {
						size += chunk.length;
						if (size > 4096) { json(413, { error: 'Request too large' }); return; }
						chunks.push(chunk);
					}
					let body;
					try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
					catch { json(400, { error: 'Expected a JSON object' }); return; }
					if (typeof body?.enabled !== 'boolean') { json(400, { error: 'enabled must be a boolean.' }); return; }
					settings.update({ p2pEnabled: body.enabled });
					json(200, p2p.snapshot()); return;
				}
				if (url.pathname === '/api/p2p/rotate' && request.method === 'POST') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					const result = await dispatch('p2p-rotate', {}, { clientIp, userAgent: clientUa });
					json(result.status, result.body); return;
				}
				if (url.pathname === '/api/updates' && request.method === 'GET') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					json(200, updateChecker.snapshot()); return;
				}
				if (url.pathname === '/api/updates/check' && request.method === 'POST') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					json(200, await updateChecker.check()); return;
				}
				if (url.pathname === '/api/guests') {
					if (guest) { json(403, { error: 'Guest access is read-only' }); return; }
					if (request.method === 'GET') {
						json(200, { guests: server.closeSockets.guests().map(item => ({ id: item.id, connectedAt: guests.get(item.id)?.connectedAt ?? item.connectedAt, ip: item.ip, userAgent: item.userAgent, watchingStream: item.watchingStream })) });
						return;
					}
					if (request.method === 'DELETE') {
						if (url.searchParams.get('all') === '1') {
							if (guests.size) {
								guests.clear();
								accessLog.record({ role: 'guest', event: 'revoked', ip: clientIp, userAgent: clientUa, channel: 'session', detail: 'Disconnected all guests' });
							}
							server.closeSockets.revokeAllGuests('Disconnected by owner');
							json(200, { ok: true }); return;
						}
						const id = url.searchParams.get('id');
						const info = guests.get(id);
						guests.delete(id);
						server.closeSockets.revokeSession(id, 'Disconnected by owner');
						accessLog.record({ role: 'guest', event: 'revoked', ip: info?.ip || '', userAgent: info?.userAgent || '', channel: 'session', detail: 'Disconnected by owner', sessionTag: sessionTag(id) });
						json(200, { ok: true }); return;
					}
				}
				if (url.pathname.startsWith('/api/market/icons/') && request.method === 'GET') {
					const match = /^\/api\/market\/icons\/([a-f0-9]{64})\.png$/.exec(url.pathname);
					const bytes = match && market.icon(match[1]);
					if (!bytes) { json(404, { error: 'Market icon not found' }); return; }
					response.writeHead(200, { 'Content-Type': 'image/png' }); response.end(bytes); return;
				}
				const endpoints = { '/api/blocked-ips': ['POST', 'block-ip'], '/api/access': ['GET', 'access'], '/api/access/history': ['POST', 'access-history'], '/api/journal': ['GET', 'journal'], '/api/journal/history': ['POST', 'journal-history'], '/api/state': ['GET', 'state'], '/api/capabilities': ['GET', 'capabilities'], '/api/action': ['POST', 'action'], '/api/connect': ['POST', 'connect'], '/api/disconnect': ['POST', 'disconnect'], '/api/enable': ['POST', 'enable'], '/api/stop': ['POST', 'stop'], '/api/sell': ['GET', 'sell-status'], '/api/sell/configure': ['POST', 'sell-configure'], '/api/sell/resume': ['POST', 'sell-resume'], '/api/orders': ['GET', 'orders-status'], '/api/orders/resume': ['POST', 'orders-resume'], '/api/auto-build': ['GET', 'auto-build-status'], '/api/market': ['GET', 'market-status'], '/api/market/history': ['POST', 'market-history'], '/api/market/catalog': ['POST', 'market-catalog'], '/api/auction-history': ['POST', 'auction-history'] };
				if (url.pathname === '/api/settings') endpoints['/api/settings'] = request.method === 'POST' ? ['POST', 'save-settings'] : ['GET', 'settings'];
				if (url.pathname === '/api/touch-layouts') endpoints['/api/touch-layouts'] = request.method === 'POST' ? ['POST', 'save-touch-layout'] : ['GET', 'touch-layouts'];
				if (url.pathname === '/api/sell' && request.method === 'POST') endpoints['/api/sell'] = ['POST', 'sell-start'];
				if (url.pathname === '/api/sell/refresh') endpoints['/api/sell/refresh'] = ['POST', 'sell-refresh'];
				if (url.pathname === '/api/sell/containers') endpoints['/api/sell/containers'] = ['POST', 'sell-containers'];
				if (url.pathname === '/api/sell/containers/refresh') endpoints['/api/sell/containers/refresh'] = ['POST', 'sell-refresh-containers'];
				if (url.pathname === '/api/sell/analytics') endpoints['/api/sell/analytics'] = [request.method, 'sell-analytics'];
				if (url.pathname === '/api/sell/skip-cooldown') endpoints['/api/sell/skip-cooldown'] = ['POST', 'sell-skip-cooldown'];
				if (url.pathname === '/api/suggest') endpoints['/api/suggest'] = ['POST', 'suggest'];
				if (url.pathname === '/api/sell/toggle') endpoints['/api/sell/toggle'] = ['POST', 'sell-toggle'];
				if (url.pathname === '/api/orders' && request.method === 'POST') endpoints['/api/orders'] = ['POST', 'orders-collect'];
				if (url.pathname === '/api/market' && request.method === 'POST') endpoints['/api/market'] = ['POST', 'market-start'];
				const endpoint = endpoints[url.pathname];
				if (!endpoint) { json(404, { error: 'Unknown endpoint' }); return; }
				if (guest && !['journal', 'journal-history', 'state', 'capabilities', 'sell-status', 'sell-analytics', 'orders-status', 'market-status', 'market-history', 'market-catalog', 'auction-history', 'touch-layouts', 'settings'].includes(endpoint[1])) { json(403, { error: 'Guest access is read-only' }); return; }
				if (request.method !== endpoint[0]) { json(405, { error: 'Method not allowed' }); return; }
				let body;
				if (request.method === 'POST') {
					if (request.headers['content-type']?.split(';')[0] !== 'application/json') { json(415, { error: 'Use application/json' }); return; }
					const chunks = [];
					let size = 0;
					for await (const chunk of request) {
						size += chunk.length;
						if (size > 16_384) { json(413, { error: 'Request too large' }); return; }
						chunks.push(chunk);
					}
					try {
						body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
						if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error();
					} catch { json(400, { error: 'Expected a JSON object' }); return; }
				}
				if (guest && endpoint[1] === 'auction-history' && body.operation !== 'list') { json(403, { error: 'Guest access is read-only' }); return; }
				const result = await dispatch(endpoint[1], body, { clientIp });
				const responseBody = guest && endpoint[1] === 'state' ? redactState(result.body) : guest && endpoint[1] === 'settings' ? redactSettings(result.body) : result.body;
				json(result.status, responseBody);
				return;
			}
			if (dev && serverVite) { serverVite.middlewares(request, response); return; }
			if (request.method !== 'GET' && request.method !== 'HEAD') { json(405, { error: 'Method not allowed' }); return; }
			const dist = resolve(process.env.ENDERWIRE_APP_DIR || resolve(root, 'app'));
			const path = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
			if (path !== dist && !path.startsWith(dist + sep)) { json(403, { error: 'Invalid path' }); return; }
			let file = path;
			try { if (!(await stat(file)).isFile()) file = resolve(dist, 'index.html'); }
			catch { file = extname(path) ? null : resolve(dist, 'index.html'); }
			if (!file) { json(404, { error: 'File not found' }); return; }
			const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
			const content = await readFile(file);
			response.writeHead(200, { 'Content-Type': `${mime[extname(file)] || 'application/octet-stream'}; charset=utf-8` });
			response.end(request.method === 'HEAD' ? undefined : content);
		} catch (error) {
			if (!response.headersSent) json(error.status || 503, { error: error.publicMessage || BRIDGE_UNAVAILABLE_MESSAGE });
			else response.end();
		}
	});
	server.sell = sell;
	server.orders = orders;
	server.autoBuild = autoBuild;
	server.market = market;
	server.settings = settings;
	server.ipGuard = ipGuard;
	server.accessLog = accessLog;
	server.dispatch = dispatch;
	p2p = createP2pHost({
		attachClient(ws, info) { server.closeSockets.attachClient(ws, info); },
		...(p2pTrackers ? { trackers: p2pTrackers } : {}),
		...(p2pIceServers ? { iceServers: p2pIceServers } : {}),
		...(p2pWebSocketImpl ? { WebSocketImpl: p2pWebSocketImpl } : {}),
		...(p2pPeerConnectionImpl ? { RTCPeerConnectionImpl: p2pPeerConnectionImpl } : {}),
		onReady(status) {
			if (process.env.ENDERWIRE_MINECRAFT_NOTICES === '1' && status.shareUrl) {
				console.log(`ENDERWIRE_P2P_READY:${status.shareUrl}`);
			}
		}
	});
	const updateChecker = createUpdateChecker({
		currentVersion: updateVersion || __APP_VERSION__,
		slug: __APP_SLUG_NAME__,
		...(updateFetch ? { fetchImpl: updateFetch } : {}),
		getSettings: () => globalSettings,
		onAvailable(status) {
			if (process.env.ENDERWIRE_MINECRAFT_NOTICES === '1') {
				console.log(`ENDERWIRE_UPDATE_AVAILABLE:${status.latestVersion}|${status.latestPrerelease ? 'beta' : 'stable'}|${status.releaseUrl}`);
			}
		}
	});
	server.p2p = p2p;
	server.updateChecker = updateChecker;
	server.closeSockets = attachSockets(server, { authenticate, authenticateGuest, isGuestEnabled: () => globalSettings.guestEnabled === true, isNetworkAllowed, hasSession, guestSession, redactState, redactSettings, sessionId, resolveClientIp, request: dispatch, channel: streams.channel, sell, orders, market, journal, settings, ipGuard, accessLog, p2p, updateChecker, onConnection: postBridgeMessage });
	server.on('listening', () => { if (getPassword) void watchPassword(); syncP2pFromSettings(); if (checkUpdatesOnStart) updateChecker.schedule(); journalRecorder = recordJournal({ journal, channel: streams.channel, sell, orders, market }); if (recordMarket) recorder = createMarketRecorder({ channel: streams.channel, store: marketDatabase, isScanning: market.active, onStatus: market.captureStatus }); });
	server.on('close', () => { clearTimeout(passwordWatch); updateChecker.stop(); p2p.stop(); recorder?.close(); journalRecorder?.close(); sell.close?.(); sell.cancel(); orders.close?.(); orders.cancel(); market.cancel(); void autoBuild.cancel(); streams.close(); });
	return server;
}

let serverVite;
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const dev = process.argv.includes('--dev');
	const configPath = process.env.ENDERWIRE_CONFIG_PATH ? resolve(process.env.ENDERWIRE_CONFIG_PATH) : resolve(process.cwd(), 'config.json');
	const config = JSON.parse(await readFile(configPath, 'utf8'));
	const userDataDir = resolve(process.env.ENDERWIRE_USERDATA_DIR || config.userDataDir || (dev ? resolve(process.cwd(), '.temp/userdata') : resolve(dirname(configPath), 'userdata')));
	const cacheDir = resolve(userDataDir, 'cache');
	const staticAppDir = resolve(process.env.ENDERWIRE_APP_DIR || resolve(root, 'app'));
	let p2pIdentityPath = resolve(userDataDir, 'private', 'p2p-identity.json');
	function isWithinStaticApp(path) {
		const relativePath = relative(staticAppDir, path);
		return relativePath === '' || (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
	}
	if (isWithinStaticApp(p2pIdentityPath)) {
		p2pIdentityPath = resolve(dirname(staticAppDir), '.enderwire-private', 'p2p-identity.json');
		if (isWithinStaticApp(p2pIdentityPath)) throw new Error('P2P identity storage must be outside the static app directory.');
	}
	if (typeof config.host !== 'string' || config.host.length === 0 || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535
		|| typeof config.guestEnabled !== 'boolean'
		|| typeof config.guestPassword !== 'string') throw new Error('Invalid config.json. Check host, port, password, and guest settings.');
	async function configuration() {
		if (Number.isInteger(config.bridgePort) && config.bridgePort >= 1024 && config.bridgePort <= 65535 && typeof config.bridgeToken === 'string' && config.bridgeToken.length >= 32) return { port: config.bridgePort, token: config.bridgeToken };
		if (typeof config.minecraftDir === 'string' && config.minecraftDir.length > 0) {
			const bridge = JSON.parse(await readFile(resolve(config.minecraftDir, 'config', `${__APP_SLUG_NAME__}.json`), 'utf8'));
			if (Number.isInteger(bridge.port) && bridge.port >= 1024 && bridge.port <= 65535 && typeof bridge.token === 'string' && bridge.token.length >= 32) return bridge;
		}
		throw new Error('Bridge config is missing. Load the EnderWire Fabric mod first.');
	}
	const bridgeConfig = await configuration();
	async function bridgePassword() {
		let lastError;
		for (let attempt = 0; attempt < 40; attempt++) {
			try {
				const response = await fetch(`http://127.0.0.1:${bridgeConfig.port}/password`, { headers: { Authorization: `Bearer ${bridgeConfig.token}` }, signal: AbortSignal.timeout(4000) });
				const body = await response.json();
				if (response.ok && typeof body.password === 'string' && body.password.length > 0) return body.password;
				lastError = new Error(body.error || 'Bridge password is unavailable.');
			} catch (error) { lastError = error; }
			await new Promise(resolve => setTimeout(resolve, 100));
		}
		throw lastError || new Error('Bridge password is unavailable.');
	}
	const password = await bridgePassword();
	async function persistConfigPatch(patch) {
		const latest = JSON.parse(await readFile(configPath, 'utf8'));
		Object.assign(latest, patch);
		const { writeFile, rename } = await import('node:fs/promises');
		const tempPath = `${configPath}.tmp`;
		await writeFile(tempPath, JSON.stringify(latest, null, '\t') + '\n', 'utf8');
		try { await rename(tempPath, configPath); }
		catch { await writeFile(configPath, JSON.stringify(latest, null, '\t') + '\n', 'utf8'); }
	}
	const sellPrefs = createSellPreferences(resolve(userDataDir, 'sell-preferences.json'));
	const server = createGateway({
		password,
		getPassword: bridgePassword,
		host: config.host,
		port: config.port,
		async setHost(nextHost) {
			try {
				const res = await fetch(`http://127.0.0.1:${bridgeConfig.port}/gateway-config`, {
					method: 'POST',
					headers: { Authorization: `Bearer ${bridgeConfig.token}`, 'Content-Type': 'application/json' },
					body: JSON.stringify({ host: nextHost }),
					signal: AbortSignal.timeout(4000)
				});
				if (res.ok) return;
			} catch { }
			await persistConfigPatch({ host: nextHost });
			setTimeout(() => {
				try {
					server.closeSockets();
					server.close(() => {
						try { server.listen(config.port, nextHost); } catch { }
					});
					server.closeAllConnections();
				} catch { }
			}, 150);
		},
		async setOwnerPassword(nextPassword) {
			try {
				const res = await fetch(`http://127.0.0.1:${bridgeConfig.port}/gateway-config`, {
					method: 'POST',
					headers: { Authorization: `Bearer ${bridgeConfig.token}`, 'Content-Type': 'application/json' },
					body: JSON.stringify({ password: nextPassword }),
					signal: AbortSignal.timeout(4000)
				});
				if (res.ok) return;
			} catch { }
			await persistConfigPatch({ password: nextPassword });
		},
		guestEnabled: config.guestEnabled,
		guestPassword: config.guestPassword,
		sessionPath: resolve(userDataDir, 'sessions.json'),
		sellPreferences: sellPrefs,
		sellAnalytics: createSellAnalytics(resolve(userDataDir, 'sell-analytics.json'), { sellPreferences: sellPrefs }),
		orderPreferences: createSellPreferences(resolve(userDataDir, 'order-preferences.json')),
		touchLayoutPreferences: createSellPreferences(resolve(userDataDir, 'touch-layouts.json')),
		settingsPreferences: createSellPreferences(resolve(userDataDir, 'settings.json')),
		p2pIdentityPreferences: createP2pIdentityStore(p2pIdentityPath),
		blockedIpsPreferences: createSellPreferences(resolve(userDataDir, 'blocked-ips.json')),
		auctionHistoryPreferences: createSellPreferences(resolve(userDataDir, 'auction-history.json')),
		marketStore: createMarketStore(resolve(userDataDir, 'market'), resolve(cacheDir, 'market-icons')),
		recordMarket: true,
		checkUpdatesOnStart: true,
		journal: createJournal(resolve(userDataDir, 'logs')),
		accessLog: createAccessLog(resolve(userDataDir, 'logs', 'connections.jsonl')),
		dev,
		async bridge(path, method, body) {
			const config = await configuration();
			const upstream = await fetch(`http://127.0.0.1:${config.port}${path}`, {
				method,
				headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: AbortSignal.timeout(4000)
			});
			return { status: upstream.status, body: await upstream.json() };
		},
		async stream(path, onData, signal) {
			const config = await configuration();
			const response = await fetch(`http://127.0.0.1:${config.port}${path}`, { headers: { Authorization: `Bearer ${config.token}` }, signal });
			if (path === '/frames') await readFrames(response, onData);
			else await readEvents(response, onData);
		}
	});
	if (dev) {
		const { createServer: createVite } = await import('vite');
		serverVite = await createVite({ configFile: resolve(root, 'app/vite.config.js'), server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
	}
	const port = config.port;
	const host = config.host;
	server.listen(port, host, () => console.log(`${__APP_NAME__} ${__APP_VERSION__}: http://${host}:${port}`));
	let stopping = false;
	async function shutdown() {
		if (stopping) return;
		stopping = true;
		try {
			if (server.sell.active() || server.orders.active() || server.market.active() || server.autoBuild.active()) {
				await server.dispatch('stop', {});
				await Promise.all([server.sell.settled(), server.orders.settled(), server.market.settled(), server.autoBuild.cancel()]);
			}
		} catch { }
		await serverVite?.close();
		server.closeSockets();
		await new Promise(resolve => {
			server.close(resolve);
			server.closeAllConnections();
		});
	}
	for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown);
	if (process.env.ENDERWIRE_PARENT_PIPE === '1') {
		// The pipe closes even when Minecraft is killed before its shutdown hook runs.
		process.stdin.once('end', () => {
			const deadline = setTimeout(() => process.exit(1), 4500);
			deadline.unref();
			shutdown().then(() => process.exit(0), () => process.exit(1));
		});
		process.stdin.resume();
	}
}
