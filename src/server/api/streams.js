import { previewScalingModes } from '../shared/preview.js';

export function createStreams({ bridge, stream }) {
	const channels = new Map();
	function channel(path) {
		if (channels.has(path)) return channels.get(path);
		const listeners = new Map();
		let controller;
		let latest;
		let retry;
		let desired;
		let applied;
		let configuring;
		async function configure() {
			if (path !== '/frames' || !listeners.size) return;
			const settings = [...listeners.values()];
			// All viewers share a single encoder. Frame pacing is applied per socket.
			const scalingRank = Math.max(...settings.map(value => Math.max(0, previewScalingModes.indexOf(value.scaling))));
			desired = {
				fps: Math.max(...settings.map(value => value.fps)),
				width: Math.max(...settings.map(value => value.width)),
				quality: Math.max(...settings.map(value => value.quality)),
				scaling: previewScalingModes[scalingRank]
			};
			if (!configuring) configuring = (async () => {
				while (listeners.size && (applied?.fps !== desired.fps || applied.width !== desired.width || applied.quality !== desired.quality || applied.scaling !== desired.scaling)) {
					const options = desired;
					const result = await bridge('/preview', 'POST', options);
					if (result.status >= 400) throw new Error('Preview configuration failed');
					applied = options;
				}
			})().finally(() => { configuring = undefined; });
			await configuring;
		}
		async function start() {
			controller = new AbortController();
			const current = controller;
			try {
				if (!stream) throw new Error('Push bridge unavailable');
				await configure();
				await stream(path, value => {
					if (current.signal.aborted) return;
					latest = value;
					for (const listener of [...listeners.keys()]) listener(value);
				}, current.signal);
				if (!current.signal.aborted) throw new Error('Bridge stream ended');
			} catch {
				if (current.signal.aborted) return;
				latest = undefined; applied = undefined;
				for (const listener of [...listeners.keys()]) listener(null);
				if (listeners.size) retry = setTimeout(start, 1000);
			}
		}
		const value = {
			rate() { return applied?.fps ?? 0; },
			subscribe(listener, settings) {
				listeners.set(listener, settings);
				if (latest) listener(latest);
				if (listeners.size === 1) void start();
				else void configure().catch(() => listener(null));
				return {
					close() { listeners.delete(listener); if (!listeners.size) { clearTimeout(retry); controller?.abort(); latest = undefined; applied = undefined; } else void configure().catch(() => { for (const subscriber of listeners.keys()) subscriber(null); }); },
					async configure(settings) { if (!listeners.has(listener)) return; listeners.set(listener, settings); await configure(); }
				};
			},
			close() { clearTimeout(retry); controller?.abort(); listeners.clear(); latest = undefined; }
		};
		channels.set(path, value);
		return value;
	}
	return { channel, close() { for (const value of channels.values()) value.close(); } };
}
