export function createStreams({ bridge, stream }) {
	const channels = new Map();
	function channel(path) {
		if (channels.has(path)) return channels.get(path);
		const listeners = new Map();
		let controller;
		let latest;
		let retry;
		let desiredFps = 0;
		let appliedFps = 0;
		let configuring;
		async function configure() {
			if (path !== '/frames' || !listeners.size) return;
			desiredFps = Math.max(...listeners.values());
			if (!configuring) configuring = (async () => {
				while (listeners.size && appliedFps !== desiredFps) {
					const fps = desiredFps;
					const result = await bridge('/preview', 'POST', { fps });
					if (result.status >= 400) throw new Error('Preview configuration failed');
					appliedFps = fps;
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
				latest = undefined; appliedFps = 0;
				for (const listener of [...listeners.keys()]) listener(null);
				if (listeners.size) retry = setTimeout(start, 1000);
			}
		}
		const value = {
			rate() { return appliedFps; },
			subscribe(listener, fps = 0) {
				listeners.set(listener, fps);
				if (latest) listener(latest);
				if (listeners.size === 1) void start();
				else void configure().catch(() => listener(null));
				return {
					close() { listeners.delete(listener); if (!listeners.size) { clearTimeout(retry); controller?.abort(); latest = undefined; appliedFps = 0; } else void configure().catch(() => { for (const subscriber of listeners.keys()) subscriber(null); }); },
					async setFps(rate) { listeners.set(listener, rate); await configure(); }
				};
			},
			close() { clearTimeout(retry); controller?.abort(); listeners.clear(); latest = undefined; }
		};
		channels.set(path, value);
		return value;
	}
	return { channel, close() { for (const value of channels.values()) value.close(); } };
}
