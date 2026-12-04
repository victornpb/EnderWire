export function createContainerController({ remote, getState, setState, onBusy = () => {}, onError = () => {} }) {
	const queue = [];
	let sending = false;
	let generation = 0;
	async function send() {
		if (sending) return;
		sending = true;
		onBusy(true);
		try {
			while (queue.length) {
				const job = queue.shift();
				const current = getState();
				if (!current.connected || !current.enabled || current.session !== job.session || current.controlEpoch !== job.epoch || current.screen?.generation !== job.fields.generation) throw new Error('Container or controls changed; queued gestures canceled');
				const run = generation;
				const result = await remote.action(current, job.fields.key ? 'container-key' : 'container-interact', job.fields);
				if (run !== generation) break;
				if (!result.state) throw new Error('Update the mod for desktop container controls');
				// Rebase only changes made synchronously by our own preceding gesture. Server listing changes remain guarded.
				for (const pending of queue) {
					if (pending.fields.generation !== result.state.screen?.generation) continue;
					if (result.carriedChange && pending.fields.carriedFingerprint === result.carriedChange.before) { pending.fields.carriedFingerprint = result.carriedChange.after; pending.fields.carriedCount = result.state.screen.carried.count; }
					for (const point of pending.fields.path) {
						for (const change of result.changes) if (point.slot === change.slot && point.fingerprint === change.before) point.fingerprint = change.after;
					}
				}
				setState(result.state);
			}
		} catch (error) { queue.length = 0; onError(error.message); }
		finally {
			sending = false;
			onBusy(false);
			if (queue.length) void send();
		}
	}
	return {
		enqueue(fields, reviewed = getState()) {
			if (queue.length >= 32) { queue.length = 0; onError('Too many queued gestures; wait for the client'); return; }
			queue.push({ fields: JSON.parse(JSON.stringify({ ...fields, carriedFingerprint: reviewed.screen.carried.fingerprint, carriedCount: reviewed.screen.carried.count })), session: reviewed.session, epoch: reviewed.controlEpoch });
			void send();
		},
		cancel() { generation++; queue.length = 0; }
	};
}
