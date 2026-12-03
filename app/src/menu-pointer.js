import { reactive } from 'vue';
import { createRequestId } from './request-id.js';

export function createMenuPointer({ remote, getContext, getPreviewRect, getModifiers, canPress }) {
	const cursor = reactive({ x: .5, y: .5, visible: false, buttons: [], error: '' });
	const controller = createRequestId();
	const pointers = new Map();
	const heldBy = new Map();
	const queue = [];
	let context;
	let timer;
	let inFlight = false;
	let heartbeat;
	let twoFinger = false;
	const clamp = value => Math.max(0, Math.min(1, value));

	function enqueue(type, fields = {}, target = getContext()) {
		if (!target) return;
		const event = { type, x: cursor.x, y: cursor.y, modifiers: getModifiers(), ...fields };
		const last = queue.at(-1);
		if (last?.event.type === type && last.target.key === target.key) {
			if (type === 'move') queue.pop();
			if (type === 'scroll' && last.event.x === event.x && last.event.y === event.y) {
				event.scroll = Math.max(-12, Math.min(12, last.event.scroll + event.scroll));
				queue.pop();
			}
		}
		queue.push({ target, event });
		if (!timer && !inFlight) timer = setTimeout(flush, 24);
	}

	async function flush() {
		timer = undefined;
		if (!queue.length) return;
		const { target } = queue[0];
		const events = [];
		while (queue[0]?.target.key === target.key && events.length < 24) events.push(queue.shift().event);
		inFlight = true;
		try {
			await remote.action(target.state, 'menu-pointer', { controller, generation: target.generation, events });
		} catch (error) {
			if (context?.key === target.key && getContext()?.key === target.key) {
				reset();
				cursor.error = error.message;
			}
		} finally {
			inFlight = false;
			if (queue.length) timer = setTimeout(flush, 24);
		}
	}

	function activate() {
		const target = getContext();
		if (!target) return false;
		if (context && context.key !== target.key) reset();
		context = target;
		cursor.visible = true;
		cursor.error = '';
		return true;
	}

	function position(event, direct, clampToPreview = false) {
		if (!direct) return true;
		const rect = getPreviewRect();
		if (!rect) return false;
		const x = (event.clientX - rect.left) / rect.width;
		const y = (event.clientY - rect.top) / rect.height;
		if (!clampToPreview && (x < 0 || y < 0 || x > 1 || y > 1)) return false;
		cursor.x = clamp(x);
		cursor.y = clamp(y);
		return true;
	}

	function syncHeld() {
		cursor.buttons = [...heldBy.keys()];
		if (!heldBy.size) {
			clearInterval(heartbeat);
			heartbeat = undefined;
		} else if (!heartbeat) {
			heartbeat = setInterval(() => {
				if (getContext()?.key !== context?.key) reset();
				else enqueue('move');
			}, 240);
		}
	}

	function press(button, owner, fields = {}) {
		if (!canPress(button) || heldBy.has(button) || !activate()) return false;
		heldBy.set(button, owner);
		enqueue('down', { button, ...fields });
		syncHeld();
		return true;
	}

	function release(button, owner) {
		if (heldBy.get(button) !== owner) return;
		heldBy.delete(button);
		enqueue('up', { button }, context);
		syncHeld();
	}

	function down(event, direct) {
		if (![0, 1, 2].includes(event.button) || pointers.size >= 2 || !getContext()) return;
		const button = [1, 3, 2][event.button];
		if (!canPress(button)) {
			event.preventDefault();
			cursor.error = 'Middle click needs the updated Minecraft mod.';
			return;
		}
		if (pointers.size && (direct || event.pointerType !== 'touch' || [...pointers.values()].some(point => point.direct))) return;
		if (!position(event, direct) || !activate()) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		const point = { direct, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
			originX: cursor.x, originY: cursor.y, moved: false, button, pressed: false };
		pointers.set(event.pointerId, point);
		if (pointers.size === 2) twoFinger = true;
		if (direct && event.pointerType !== 'touch') point.pressed = press(point.button, point);
	}

	function move(event, direct) {
		const point = pointers.get(event.pointerId);
		if (!point) {
			if (direct && event.pointerType === 'mouse' && getContext() && position(event, true) && activate()) enqueue('move');
			return;
		}
		if (!getContext() || !activate()) return;
		const dx = event.clientX - point.x;
		const dy = event.clientY - point.y;
		point.x = event.clientX;
		point.y = event.clientY;
		if (!point.moved && Math.hypot(point.x - point.startX, point.y - point.startY) < 5 && !twoFinger) return;
		if (twoFinger) {
			if (pointers.size === 2 && dy) enqueue('scroll', { scroll: Math.max(-12, Math.min(12, dy / 38)) });
			return;
		}
		if (direct) {
			if (!point.pressed && event.pointerType === 'touch' && !heldBy.size) {
				point.pressed = press(point.button, point, { x: point.originX, y: point.originY });
			}
			position(event, true, true);
		} else {
			const rect = event.currentTarget.getBoundingClientRect();
			cursor.x = clamp(cursor.x + (point.moved ? dx : point.x - point.startX) / rect.width);
			cursor.y = clamp(cursor.y + (point.moved ? dy : point.y - point.startY) / rect.height);
		}
		point.moved = true;
		enqueue('move');
	}

	function end(event) {
		const point = pointers.get(event.pointerId);
		if (!point) return;
		pointers.delete(event.pointerId);
		if (point.pressed) {
			if (event.type === 'pointerup') position(event, point.direct, true);
			release(point.button, point);
		} else if (event.type === 'pointerup' && !point.moved && !twoFinger && !heldBy.size && activate()) {
			enqueue('click', { button: point.button });
		}
		if (!pointers.size) twoFinger = false;
	}

	function buttonDown(event, button) {
		if (event.button !== 0 || !press(button, event.pointerId)) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function buttonKeyDown(event, button) {
		if (!event.repeat) press(button, 'keyboard');
	}

	function scroll(event, direct) {
		if (!getContext() || !position(event, direct) || !activate()) return;
		const delta = event.deltaMode === 0 ? event.deltaY / 44 : event.deltaY;
		if (delta) enqueue('scroll', { scroll: Math.max(-12, Math.min(12, -delta)) });
	}

	function key(event) {
		const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
		const direction = directions[event.key];
		if (!direction || !activate()) return;
		event.preventDefault();
		cursor.x = clamp(cursor.x + direction[0] * .02);
		cursor.y = clamp(cursor.y + direction[1] * .02);
		enqueue('move');
	}

	function reset() {
		queue.length = 0;
		if (context) enqueue('leave', {}, context);
		context = undefined;
		pointers.clear();
		twoFinger = false;
		heldBy.clear();
		syncHeld();
		Object.assign(cursor, { x: .5, y: .5, visible: false, error: '' });
	}

	return { cursor, down, move, end, buttonDown, buttonKeyDown, release, scroll, key, reset };
}
