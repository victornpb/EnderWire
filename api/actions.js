import { expectValue } from '../shared/bridge.js';

export function prepareAction(request) {
	const helpers = ['click-slot', 'container-interact', 'container-key'];
	if (!helpers.includes(request.action)) return request;
	const base = { id: request.id, session: request.session, controlEpoch: request.controlEpoch, revision: request.revision, action: 'container-input' };
	if (request.action === 'click-slot') {
		if (!Number.isInteger(request.slot) || request.slot < 0 || request.slot > 4096) throw new Error('Invalid slot');
		const modes = { left: ['PICKUP', 0], right: ['PICKUP', 1], 'quick-move': ['QUICK_MOVE', 0], 'drop-one': ['THROW', 0], 'drop-stack': ['THROW', 1], swap: ['SWAP', request.hotbarSlot] };
		const mode = modes[request.mode];
		if (!mode || !Number.isInteger(mode[1]) || mode[1] < 0 || mode[1] > 8) throw new Error('Invalid click mode');
		return { ...base, expect: [expectValue(['revision'], request.revision), expectValue(['screen', 'slots', request.slot, 'fingerprint'], request.fingerprint)], clicks: [{ slot: request.slot, input: mode[0], button: mode[1] }] };
	}
	if (!Number.isSafeInteger(request.generation) || typeof request.carriedFingerprint !== 'string' || !Number.isInteger(request.carriedCount) || request.carriedCount < 0 || !Array.isArray(request.path) || !request.path.length || request.path.length > 128) throw new Error('Invalid container gesture');
	const expect = [expectValue(['screen', 'generation'], request.generation), expectValue(['screen', 'interactive'], true), expectValue(['screen', 'carried', 'fingerprint'], request.carriedFingerprint), expectValue(['screen', 'carried', 'count'], request.carriedCount)];
	const path = [];
	for (const point of request.path) {
		if (!Number.isInteger(point.slot) || (point.slot < 0 && ![-1, -999].includes(point.slot)) || point.slot > 4096) throw new Error('Invalid gesture slot');
		if (point.slot >= 0) {
			if (typeof point.fingerprint !== 'string') throw new Error('Missing slot fingerprint');
			expect.push(expectValue(['screen', 'slots', point.slot, 'fingerprint'], point.fingerprint));
		}
		path.push(point.slot);
	}
	if (expect.length > 256) throw new Error('Gesture references too many slots');
	if (request.action === 'container-key') {
		if (path.length !== 1 || path[0] < 0) throw new Error('Keyboard action requires one slot');
		if (request.key === 'drop') {
			if (request.carriedCount !== 0 || typeof request.control !== 'boolean') throw new Error('Place the carried stack before dropping a hovered item');
			return { ...base, expect, clicks: [{ slot: path[0], input: 'THROW', button: request.control ? 1 : 0 }] };
		}
		if (request.key !== 'hotbar' || !Number.isInteger(request.hotbarSlot) || request.hotbarSlot < 0 || request.hotbarSlot > 8) throw new Error('Invalid hotbar swap');
		return { ...base, expect, clicks: [{ slot: path[0], input: 'SWAP', button: request.hotbarSlot }] };
	}
	if (!['left', 'right'].includes(request.button) || typeof request.shift !== 'boolean' || typeof request.doubleClick !== 'boolean') throw new Error('Invalid mouse gesture');
	const button = request.button === 'left' ? 0 : 1;
	const first = path[0];
	let clicks;
	if (first === -1 || first === -999 && !request.carriedCount) clicks = [];
	else if (request.shift && first >= 0) clicks = [{ slot: first, button, input: 'QUICK_MOVE' }];
	else if (request.doubleClick && path.length === 1 && request.carriedCount > 0 && button === 0 && first >= 0) clicks = [{ slot: first, button, input: 'PICKUP_ALL' }];
	else {
		const slots = [...new Set(path.filter(slot => slot >= 0))];
		if (!request.carriedCount || path.length === 1 || !slots.length) clicks = [{ slot: first, button, input: 'PICKUP' }];
		else clicks = [{ slot: -999, button: button << 2, input: 'QUICK_CRAFT' }, ...slots.map(slot => ({ slot, button: 1 | button << 2, input: 'QUICK_CRAFT' })), { slot: -999, button: 2 | button << 2, input: 'QUICK_CRAFT' }];
	}
	if (clicks.length > 128) throw new Error('Gesture produces too many native inputs');
	return { ...base, expect, clicks };
}
