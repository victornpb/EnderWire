export function delay(ms, signal) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) { reject(signal.reason); return; }
		const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
		function abort() { clearTimeout(timer); reject(signal.reason); }
		signal?.addEventListener('abort', abort, { once: true });
	});
}
