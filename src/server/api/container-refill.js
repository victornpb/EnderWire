import { randomUUID } from 'node:crypto';
import { delay } from '../shared/async.js';
import { isAuctionValueLine, sameAuctionItem } from '../shared/auction.js';
import { expectValue } from '../shared/bridge.js';
import {
	DEFAULT_CONTAINER_RADIUS,
	countContainerMatchingItems,
	isShulkerBoxItem,
	matchesContainerBlock,
	mergeNearbyContainers,
	shulkerContainsTarget,
	summarizeContainerSlots
} from '../shared/containers.js';

const PLAYER_EYE_HEIGHT = 1.62;
const REACH_DISTANCE = 4.45;
const MIN_WALK_MS = 12000;
const FARM_RECHECK_COOLDOWN_MS = 10000;

const TURN_PROFILES = {
	slow: { maxDeg: 14, stepMs: 70, factor: 0.32 },
	natural: { maxDeg: 24, stepMs: 55, factor: 0.44 },
	fast: { maxDeg: 38, stepMs: 42, factor: 0.58 }
};

const NATURALNESS_PROFILES = {
	low: { jitterDeg: 0.15, aimSpread: 0.08, waypointSpread: 0.1, pauseMs: 0, timingVariance: 0.1 },
	medium: { jitterDeg: 0.55, aimSpread: 0.18, waypointSpread: 0.16, pauseMs: 60, timingVariance: 0.25 },
	high: { jitterDeg: 1.0, aimSpread: 0.24, waypointSpread: 0.22, pauseMs: 130, timingVariance: 0.38 }
};

function resolveMovement(movement = {}) {
	const turn = TURN_PROFILES[movement.turnSpeed] || TURN_PROFILES.natural;
	const nat = NATURALNESS_PROFILES[movement.naturalness] || NATURALNESS_PROFILES.medium;
	const moveStyle = ['walk', 'sprint', 'sneak'].includes(movement.moveStyle) ? movement.moveStyle : 'walk';
	return { turn, nat, moveStyle, returnToOrigin: Boolean(movement.returnToOrigin) };
}

export function wrapDegrees(angle) {
	let value = ((angle + 180) % 360 + 360) % 360 - 180;
	if (value === -180) value = 180;
	return value;
}

export function aimAngles(from, to) {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const dz = to.z - from.z;
	const horiz = Math.hypot(dx, dz);
	const yaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
	const pitch = Math.max(-89, Math.min(89, (-Math.atan2(dy, horiz) * 180) / Math.PI));
	return { yaw, pitch };
}

function eyePosition(player) {
	return { x: player.x, y: player.y + PLAYER_EYE_HEIGHT, z: player.z };
}

function distance3D(a, b) {
	return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function distance2D(a, b) {
	return Math.hypot(a.x - b.x, a.z - b.z);
}

function jitterInPlane(point, block, spread, random) {
	// Keep the point strictly on the visible face (only jitter perpendicular to the face normal, never pushing deep into the block).
	const s = Math.max(0.04, Math.min(0.18, spread));
	const ox = point.x - block.x;
	const oy = point.y - block.y;
	const oz = point.z - block.z;
	const onXFace = ox <= 0.18 || ox >= 0.82;
	const onYFace = oy <= 0.15 || oy >= 0.78;
	const onZFace = oz <= 0.18 || oz >= 0.82;
	return {
		x: onXFace ? point.x : Math.max(block.x + 0.25, Math.min(block.x + 0.75, point.x + (random() - 0.5) * s)),
		y: onYFace ? point.y : Math.max(block.y + 0.22, Math.min(block.y + 0.66, point.y + (random() - 0.5) * s)),
		z: onZFace ? point.z : Math.max(block.z + 0.25, Math.min(block.z + 0.75, point.z + (random() - 0.5) * s))
	};
}

function visibleFaceCenters(block, eye) {
	const cx = block.x + 0.5;
	const cy = block.y + 0.44;
	const cz = block.z + 0.5;
	if (!eye) return [{ x: cx, y: cy, z: cz }];
	const dx = eye.x - cx;
	const dy = eye.y - cy;
	const dz = eye.z - cz;
	const faces = [];
	if (Math.abs(dz) > 0.35) {
		faces.push({ x: cx, y: cy, z: block.z + (dz > 0 ? 0.90 : 0.10), score: Math.abs(dz) });
	}
	if (Math.abs(dx) > 0.35) {
		faces.push({ x: block.x + (dx > 0 ? 0.90 : 0.10), y: cy, z: cz, score: Math.abs(dx) });
	}
	if (dy > 0.45) {
		faces.push({ x: cx, y: block.y + 0.84, z: cz, score: Math.abs(dy) * 0.7 });
	} else if (dy < -0.45) {
		faces.push({ x: cx, y: block.y + 0.06, z: cz, score: Math.abs(dy) * 0.7 });
	}
	faces.sort((a, b) => b.score - a.score);
	if (!faces.length) faces.push({ x: cx, y: cy, z: cz });
	return faces.map(({ x, y, z }) => ({ x, y, z }));
}

function containerAimCandidates(container, eye, preferredAim = null, spread = 0.16, random = Math.random) {
	const list = [];
	const blocks = container.doubleChest
		? [{ x: container.x, y: container.y, z: container.z }, { x: container.otherX, y: container.otherY, z: container.otherZ }]
		: [{ x: container.x, y: container.y, z: container.z }];
	// For double chests, always prefer the CLOSER half (the front half facing the player).
	if (blocks.length === 2 && eye) {
		const d0 = distance3D(eye, { x: blocks[0].x + 0.5, y: blocks[0].y + 0.44, z: blocks[0].z + 0.5 });
		const d1 = distance3D(eye, { x: blocks[1].x + 0.5, y: blocks[1].y + 0.44, z: blocks[1].z + 0.5 });
		if (d1 < d0) blocks.reverse();
	}
	// 1. Raycast-verified front-face aim from /path (with slight in-plane organic offset, then exact).
	if (preferredAim && Number.isFinite(preferredAim.x) && Number.isFinite(preferredAim.y) && Number.isFinite(preferredAim.z)) {
		const aimBlock = { x: Math.floor(preferredAim.x), y: Math.floor(preferredAim.y), z: Math.floor(preferredAim.z) };
		list.push(jitterInPlane(preferredAim, aimBlock, spread * 0.75, random));
		list.push(preferredAim);
	}
	// 2. Visible front-face centers of the closer half (never 3D center, which clips adjacent/stacked chests!).
	const primaryFaces = visibleFaceCenters(blocks[0], eye);
	list.push(jitterInPlane(primaryFaces[0], blocks[0], spread, random));
	for (const face of primaryFaces) list.push(face);
	// 3. Fallback: visible front face of the other half (if double chest).
	if (blocks.length === 2) {
		const otherFaces = visibleFaceCenters(blocks[1], eye);
		list.push(otherFaces[0]);
	}
	return list;
}

function createInputDriver({ remote, read, signal, sleep, random, movement }) {
	const profile = resolveMovement(movement);
	const controller = randomUUID();
	let sequence = 0;
	let active = false;

	async function send(state, { controls = [], yawDelta = 0, pitchDelta = 0, leaseMs = 250 } = {}) {
		signal?.throwIfAborted();
		const clampedYaw = Math.max(-180, Math.min(180, yawDelta));
		const clampedPitch = Math.max(-90, Math.min(90, pitchDelta));
		active = controls.length > 0;
		await remote.action(state, 'input', {
			controller,
			sequence: sequence++,
			controls,
			leaseMs,
			yawDelta: clampedYaw,
			pitchDelta: clampedPitch
		}, signal);
	}

	async function release() {
		if (!active) return;
		active = false;
		try {
			const state = await remote.state();
			if (state?.connected && state.enabled) {
				await remote.action(state, 'input', {
					controller,
					sequence: sequence++,
					controls: [],
					leaseMs: 100,
					yawDelta: 0,
					pitchDelta: 0
				});
			}
		} catch { }
	}

	function stepDelayMs() {
		const variance = profile.nat.timingVariance;
		return Math.max(25, Math.round(profile.turn.stepMs * (1 - variance / 2 + random() * variance)));
	}

	function stepTurn(delta, maxDeg = profile.turn.maxDeg) {
		if (Math.abs(delta) <= 0.35) return delta;
		const factor = profile.turn.factor * (0.88 + random() * 0.24);
		const jitter = Math.abs(delta) > 8 ? (random() - 0.5) * profile.nat.jitterDeg : 0;
		const raw = delta * factor + jitter;
		const limit = maxDeg * (0.88 + random() * 0.24);
		const clamped = Math.max(-limit, Math.min(limit, raw));
		if (Math.abs(clamped) > Math.abs(delta)) return delta;
		return clamped;
	}

	function applyAimSpread(point) {
		const spread = profile.nat.aimSpread;
		if (!spread) return point;
		return {
			x: point.x + (random() - 0.5) * spread,
			y: point.y + (random() - 0.5) * spread,
			z: point.z + (random() - 0.5) * spread
		};
	}

	async function lookAt(point, { maxSteps = 28, toleranceDeg = 0.8 } = {}) {
		const arcSign = random() < 0.5 ? -1 : 1;
		let state = await read();
		if (!state.screen.gameplay) return state;
		let estYaw = state.player.yaw;
		let estPitch = state.player.pitch;
		let lastSeq = state.sequence;

		for (let step = 0; step < maxSteps; step++) {
			state = await read();
			if (!state.screen.gameplay) return state;
			// Only resync from snapshot when a newer sequence arrives so stale SSE frames never cause overshoot/jiggle!
			if (state.sequence !== lastSeq) {
				estYaw = state.player.yaw;
				estPitch = state.player.pitch;
				lastSeq = state.sequence;
			}
			const target = aimAngles(eyePosition(state.player), point);
			const dyaw = wrapDegrees(target.yaw - estYaw);
			const dpitch = target.pitch - estPitch;
			const remaining = Math.hypot(dyaw, dpitch);
			if (remaining <= toleranceDeg) return state;
			// Subtle organic arc only when far (>20 deg), smoothly fading to 0 so final approach lands squarely inside the hitbox.
			const arcBias = Math.abs(dyaw) > 20 ? arcSign * Math.min(1.6, (Math.abs(dyaw) - 20) * 0.03) * (profile.nat.jitterDeg / 0.75) : 0;
			const yawDelta = stepTurn(dyaw);
			const pitchDelta = stepTurn(dpitch + arcBias, profile.turn.maxDeg * 0.8);
			estYaw += yawDelta;
			estPitch = Math.max(-90, Math.min(90, estPitch + pitchDelta));
			await send(state, { controls: [], yawDelta, pitchDelta, leaseMs: 180 });
			await sleep(stepDelayMs(), signal);
		}
		return read();
	}

	async function walkWaypoints(waypoints, { startPos, maxLeash, maxWalkMs = MIN_WALK_MS, lookAheadTarget = null, stopWhen = null } = {}) {
		const deadline = Date.now() + maxWalkMs;
		let lastPos = null;
		let stuckSince = 0;
		const wpSpread = profile.nat.waypointSpread;
		// Java's pathfinder already applies collision-verified string-pulling and organic curves; only gently vary the final stand point.
		const organicWaypoints = waypoints.map((wp, idx) => {
			if (wp.jump || !wpSpread) return wp;
			const isFinal = idx === waypoints.length - 1;
			if (!isFinal) return wp;
			const scale = Math.min(0.14, wpSpread);
			return {
				...wp,
				x: wp.x + (random() - 0.5) * 2 * scale,
				z: wp.z + (random() - 0.5) * 2 * scale
			};
		});

		const initialState = await read();
		if (!initialState.screen.gameplay) return { ok: false, reason: 'Gameplay interrupted while walking' };
		const finalWp = organicWaypoints[organicWaypoints.length - 1];
		const totalDist = finalWp ? distance2D(initialState.player, finalWp) : 0;
		// Only strafe-while-aiming for direct short sidesteps (1-2 waypoints); face forward when navigating around obstacles!
		const strafeMode = Boolean(lookAheadTarget && organicWaypoints.length <= 2 && totalDist <= 4.5 && !organicWaypoints.some(wp => wp.jump));
		let estYaw = initialState.player.yaw;
		let estPitch = initialState.player.pitch;
		let lastSeq = initialState.sequence;

		try {
			for (let index = 0; index < organicWaypoints.length; index++) {
				const wp = organicWaypoints[index];
				const isLast = index === organicWaypoints.length - 1;
				// Keep intermediate corner waypoints tight so we don't cut corners and scrape chests or walls.
				const arrivalRadius = isLast ? (0.30 + random() * 0.12) : (0.26 + random() * 0.10);
				while (true) {
					signal?.throwIfAborted();
					if (Date.now() >= deadline) return { ok: false, reason: 'Walk to container timed out' };
					const state = await read();
					if (!state.screen.gameplay) return { ok: false, reason: 'Gameplay interrupted while walking' };
					if (stopWhen && stopWhen(state)) return { ok: true, state };
					if (state.sequence !== lastSeq) {
						estYaw = state.player.yaw;
						estPitch = state.player.pitch;
						lastSeq = state.sequence;
					}
					const player = state.player;
					if (startPos && distance2D(player, startPos) > maxLeash) {
						return { ok: false, reason: 'Walk exceeded safety radius' };
					}
					const dist = distance2D(player, wp);
					const dy = wp.y - player.y;
					if (dist <= arrivalRadius && Math.abs(dy) <= 1.25) break;

					const moveTarget = aimAngles(eyePosition(player), { x: wp.x, y: wp.y + 1.1, z: wp.z });
					const distToFinal = finalWp ? distance2D(player, finalWp) : dist;
					// Look 2-3.5 blocks AHEAD along the path at eye level so the camera glides smoothly instead of zig-zagging on every A* grid step!
					let camWp = wp;
					for (let lookIdx = index + 1; lookIdx < organicWaypoints.length; lookIdx++) {
						const nextWp = organicWaypoints[lookIdx];
						camWp = nextWp;
						if (distance2D(player, nextWp) >= 2.8) break;
					}
					const camTarget = aimAngles(eyePosition(player), { x: camWp.x, y: camWp.y + 1.48, z: camWp.z });
					let desiredYaw = camTarget.yaw;
					let desiredPitch = Math.max(-12, Math.min(12, camTarget.pitch));

					if (lookAheadTarget && (strafeMode || distToFinal < 3.0)) {
						// Smoothly aim toward the target container while strafing/approaching (no robotic stop-turn-walk!).
						const lookTarget = aimAngles(eyePosition(player), lookAheadTarget);
						const blend = strafeMode ? 1.0 : Math.max(0, Math.min(1, (3.0 - distToFinal) / 2.2));
						const yawDiff = wrapDegrees(lookTarget.yaw - desiredYaw);
						desiredYaw = desiredYaw + yawDiff * blend;
						desiredPitch = desiredPitch * (1 - blend) + lookTarget.pitch * blend;
					}

					const dyaw = wrapDegrees(desiredYaw - estYaw);
					const dpitch = desiredPitch - estPitch;
					// Ignore tiny sub-2 deg micro-corrections while walking so the camera stays calm and steady.
					const yawDelta = Math.abs(dyaw) < 2.0 ? 0 : stepTurn(dyaw, profile.turn.maxDeg * 0.85);
					const pitchDelta = Math.abs(dpitch) < 1.5 ? 0 : stepTurn(dpitch, Math.max(10, profile.turn.maxDeg * 0.5));
					estYaw += yawDelta;
					estPitch = Math.max(-90, Math.min(90, estPitch + pitchDelta));

					// Decompose desired movement direction into fluid 8-way WASD relative to current facing yaw.
					const relMoveRad = (wrapDegrees(moveTarget.yaw - estYaw) * Math.PI) / 180;
					const fwd = Math.cos(relMoveRad);
					const right = Math.sin(relMoveRad);
					const controls = [];
					if (fwd > 0.35) controls.push('key.forward');
					else if (fwd < -0.35) controls.push('key.back');
					if (right > 0.35) controls.push('key.right');
					else if (right < -0.35) controls.push('key.left');
					if (!controls.length) controls.push('key.forward');

					if (profile.moveStyle === 'sneak') {
						controls.push('key.sneak');
					} else if (profile.moveStyle === 'sprint' && !strafeMode && controls.includes('key.forward') && fwd > 0.85 && distToFinal > 2.6) {
						controls.push('key.sprint');
					}
					const moved = lastPos ? distance2D(player, lastPos) : 1;
					if (moved < 0.04 && controls.length) {
						if (!stuckSince) stuckSince = Date.now();
					} else {
						stuckSince = 0;
						lastPos = { x: player.x, z: player.z };
					}
					const needsJump = Boolean(wp.jump && dy > 0.25 && dist < 1.8) || (stuckSince > 0 && Date.now() - stuckSince > 350);
					if (needsJump) controls.push('key.jump');

					await send(state, { controls, yawDelta, pitchDelta, leaseMs: 220 });
					await sleep(stepDelayMs(), signal);
				}
			}
			return { ok: true, state: await read() };
		} finally {
			await release();
		}
	}

	return { lookAt, walkWaypoints, release, send, profile };
}

async function ensureGameplay({ read, dispatch, waitFor, signal, timeoutMs }) {
	let state = await read();
	if (state.screen.carried.count) throw new Error('Place the carried stack before opening a container');
	if (state.screen.interactive) {
		await dispatch('close-screen', {
			expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'carried', 'count'], 0)]
		}, 'close');
		state = (await waitFor(next => next.screen.gameplay && !next.screen.carried.count, timeoutMs, 'Could not close the current menu before opening a container')).state;
	} else if (state.paused) {
		await dispatch('resume-game', {}, 'container');
		state = (await waitFor(next => next.screen.gameplay, timeoutMs, 'Could not resume the game before opening a container')).state;
	}
	return state;
}

export async function walkToAndOpenContainer({
	container, remote, read, dispatch, waitFor, signal,
	radius = DEFAULT_CONTAINER_RADIUS, timing, movement,
	paceInspect = async () => {},
	onPhase = () => {}, sleep = delay, random = Math.random
}) {
	let state = await ensureGameplay({ read, dispatch, waitFor, signal, timeoutMs: timing.responseTimeoutMs });
	const startPos = { x: state.player.x, y: state.player.y, z: state.player.z };
	const driver = createInputDriver({ remote, read, signal, sleep, random, movement });

	try {
		let preferredAim = null;
		const alreadyLooking = matchesContainerBlock(state.target, container) && distance3D(eyePosition(state.player), { x: container.aimX, y: container.aimY, z: container.aimZ }) <= REACH_DISTANCE;
		async function settleMotion() {
			// Wait briefly for Minecraft ground friction to stop residual sliding after releasing WASD.
			let prev = await read();
			for (let i = 0; i < 4; i++) {
				await sleep(55, signal);
				const next = await read();
				const moved = distance2D(prev.player, next.player);
				prev = next;
				if (moved < 0.015) break;
			}
			state = prev;
		}

		async function tryAimAtContainer(currentAim) {
			const aimPoints = containerAimCandidates(container, eyePosition(state.player), currentAim, driver.profile.nat.aimSpread, random);
			for (const point of aimPoints) {
				if (distance3D(eyePosition(state.player), point) > REACH_DISTANCE + 0.45) continue;
				// Always glide ALL the way to the interior aim point (never stop 1px on the edge!).
				state = await driver.lookAt(point, { toleranceDeg: 0.8 });
				if (matchesContainerBlock(state.target, container)) return true;
				// Wait up to 220ms for Minecraft's next tick to update client.hitResult after turning.
				try {
					state = (await waitFor(next => matchesContainerBlock(next.target, container), 220, 'hitResult sync')).state;
					return true;
				} catch {
					state = await read();
				}
			}
			return matchesContainerBlock(state.target, container);
		}

		let aimed = matchesContainerBlock(state.target, container);
		if (!alreadyLooking) {
			for (let navAttempt = 0; navAttempt < 2; navAttempt++) {
				let path = null;
				if (typeof remote.findPath === 'function') {
					path = await remote.findPath({
						x: container.x, y: container.y, z: container.z,
						...(container.doubleChest ? { otherX: container.otherX, otherY: container.otherY, otherZ: container.otherZ } : {}),
						maxRange: Math.max(6, Math.min(56, radius + 6))
					}, signal);
					if (path && path.reachable === false) {
						return { opened: false, unreachable: true, reason: path.reason || 'Container is unreachable' };
					}
					if (path?.aim) preferredAim = path.aim;
				}
				const hasPath = Boolean(path && path.reachable === true);
				const waypoints = Array.isArray(path?.waypoints) && path.waypoints.length
					? path.waypoints
					: !hasPath && distance3D(eyePosition(state.player), { x: container.aimX, y: container.aimY, z: container.aimZ }) > REACH_DISTANCE - 0.3
						? [{ x: container.aimX, y: Math.floor(state.player.y), z: container.aimZ, jump: false }]
						: [];

				if (waypoints.length) {
					onPhase('container-walking', { waypoints, standPos: path?.standPos ?? waypoints[waypoints.length - 1] });
					const finalWp = waypoints[waypoints.length - 1];
					const stopReach = 2.6 + random() * 0.65;
					const walk = await driver.walkWaypoints(waypoints, {
						startPos,
						maxLeash: radius + 6,
						maxWalkMs: Math.max(MIN_WALK_MS, radius * 700),
						lookAheadTarget: preferredAim ?? { x: container.aimX, y: container.aimY, z: container.aimZ },
						stopWhen: next => {
							const nearGoal = distance2D(next.player, finalWp) <= 0.85;
							if (!nearGoal) return false;
							const d = distance3D(eyePosition(next.player), preferredAim ?? { x: container.aimX, y: container.aimY, z: container.aimZ });
							return d <= stopReach && matchesContainerBlock(next.target, container);
						}
					});
					if (!walk.ok) {
						return { opened: false, unreachable: true, reason: walk.reason };
					}
					await settleMotion();
				}

				onPhase('container-opening', { waypoints: [], standPos: null });
				aimed = await tryAimAtContainer(preferredAim);
				if (aimed) break;
				// If /path said we were already on the right block (0 waypoints) but our exact sub-block position missed, step to standPos center.
				if (navAttempt === 0 && !waypoints.length) {
					if (path?.standPos && distance2D(state.player, path.standPos) > 0.22) {
						const nudge = await driver.walkWaypoints([{ ...path.standPos, jump: false }], {
							startPos,
							maxLeash: radius + 6,
							maxWalkMs: 3000,
							lookAheadTarget: preferredAim ?? { x: container.aimX, y: container.aimY, z: container.aimZ }
						});
						if (nudge.ok) {
							await settleMotion();
							aimed = await tryAimAtContainer(preferredAim);
						}
					}
					break;
				}
			}
		} else {
			onPhase('container-opening', { waypoints: [], standPos: null });
			aimed = true;
		}

		await driver.release();
		if (driver.profile.nat.pauseMs > 0) {
			await sleep(Math.round(driver.profile.nat.pauseMs * (0.6 + random() * 0.8)), signal);
		}
		state = await read();
		if (!state.screen.gameplay) return { opened: false, unreachable: false, reason: 'Gameplay interrupted before opening container' };

		// SAFETY GUARD: NEVER press key.use unless the crosshair is confirmed on the target container!
		if (!matchesContainerBlock(state.target, container)) {
			const looking = state.target?.type === 'block' ? state.target.name : (state.target?.type || 'air');
			return { opened: false, unreachable: true, reason: `Could not aim at container (looking at ${looking})` };
		}

		// Press use key with an atomic target-block guard so it is impossible to misclick and place a block.
		for (let attempt = 0; attempt < 2; attempt++) {
			const beforeGen = state.screen.generation;
			try {
				await dispatch('key-press', fresh => {
					if (!fresh.screen.gameplay || !matchesContainerBlock(fresh.target, container)) {
						const err = new Error('Crosshair moved off container before right-click');
						err.code = 'AIM_LOST';
						throw err;
					}
					return {
						binding: 'key.use',
						expect: [
							expectValue(['screen', 'gameplay'], true),
							expectValue(['target', 'type'], 'block'),
							expectValue(['target', 'x'], fresh.target.x),
							expectValue(['target', 'y'], fresh.target.y),
							expectValue(['target', 'z'], fresh.target.z)
						]
					};
				}, 'chestInspect');
			} catch (error) {
				if (error.code === 'AIM_LOST' || /^Precondition failed: \["target",/.test(error.message)) {
					state = await read();
					const looking = state.target?.type === 'block' ? state.target.name : (state.target?.type || 'air');
					return { opened: false, unreachable: true, reason: `Crosshair moved off container (looking at ${looking})` };
				}
				throw error;
			}
			try {
				const opened = await waitFor(
					next => next.screen.interactive && !next.screen.inventory && next.screen.generation !== beforeGen,
					Math.min(timing.responseTimeoutMs, 2500),
					'Container did not open'
				);
				await paceInspect();
				return { opened: true, state: opened.state };
			} catch (error) {
				state = await read();
				if (attempt === 1) {
					const looking = state.target?.type === 'block' ? state.target.name : (state.target?.type || 'nothing');
					return { opened: false, unreachable: true, reason: `Container did not open (aiming at ${looking})` };
				}
				if (!state.screen.gameplay) return { opened: false, unreachable: false, reason: 'Unexpected screen opened' };
			}
		}
		return { opened: false, unreachable: true, reason: 'Container did not open' };
	} finally {
		await driver.release();
	}
}

async function closeContainer({ read, dispatch, waitFor, timing }) {
	const state = await read();
	if (!state.screen.interactive) return state;
	await dispatch('close-screen', {
		expect: [expectValue(['screen', 'generation'], state.screen.generation), expectValue(['screen', 'carried', 'count'], 0)]
	}, 'chestInspect');
	return (await waitFor(next => next.screen.gameplay && !next.screen.carried.count, timing.responseTimeoutMs, 'Container did not close')).state;
}

function recordContainerSnapshot(tracker, container, screen) {
	const items = summarizeContainerSlots(screen.slots);
	const updated = {
		...container,
		scanned: true,
		checkedAt: Date.now(),
		unreachable: false,
		unreachableReason: '',
		items
	};
	tracker.set(updated.key, updated);
	return updated;
}

function sortByVerticalZigZag(containers, origin) {
	// Group by horizontal column (x, z), sweep columns by nearest-neighbor, and zig-zag vertically (bottom->top, top->bottom).
	const columns = new Map();
	for (const c of containers) {
		const colKey = `${c.x},${c.z}`;
		if (!columns.has(colKey)) columns.set(colKey, { x: c.aimX, z: c.aimZ, items: [] });
		columns.get(colKey).items.push(c);
	}
	const remaining = [...columns.values()];
	const ordered = [];
	let current = { x: origin.x, z: origin.z };
	let lastY = origin.y;
	let goingUp = true;

	while (remaining.length) {
		let bestIdx = 0;
		let bestDist = Infinity;
		for (let i = 0; i < remaining.length; i++) {
			const d = Math.hypot(remaining[i].x - current.x, remaining[i].z - current.z);
			if (d < bestDist) { bestDist = d; bestIdx = i; }
		}
		const [col] = remaining.splice(bestIdx, 1);
		col.items.sort((a, b) => a.y - b.y);
		if (ordered.length === 0) {
			// Start from whichever end (bottom or top) is closer to the player's current Y.
			const distBottom = Math.abs(col.items[0].y - lastY);
			const distTop = Math.abs(col.items[col.items.length - 1].y - lastY);
			goingUp = distBottom <= distTop;
		}
		const sequence = goingUp ? col.items : [...col.items].reverse();
		ordered.push(...sequence);
		lastY = sequence[sequence.length - 1].y;
		goingUp = !goingUp;
		current = { x: col.x, z: col.z };
	}
	return ordered;
}

async function walkBackToOrigin({ origin, trail = [], remote, read, signal, radius, movement, onPath = () => {}, sleep, random }) {
	if (!origin) return;
	const state = await read();
	if (!state.screen.gameplay || distance2D(state.player, origin) <= 0.9) return;
	const driver = createInputDriver({ remote, read, signal, sleep, random, movement });
	try {
		let waypoints = null;
		if (typeof remote.findPath === 'function') {
			const path = await remote.findPath({
				x: Math.floor(origin.x), y: Math.floor(origin.y), z: Math.floor(origin.z),
				maxRange: Math.max(6, Math.min(56, radius + 6)),
				exact: true
			}, signal);
			if (path?.reachable && Array.isArray(path.waypoints)) {
				waypoints = path.waypoints;
			}
		}
		// Safe fallback if exact pathing isn't available yet: retrace our own visited floor trail in reverse instead of charging straight through obstacles.
		if (!waypoints) {
			if (trail.length) {
				const reversed = [];
				for (let i = trail.length - 1; i >= 0; i--) {
					const pt = trail[i];
					if (!reversed.length || distance2D(reversed[reversed.length - 1], pt) >= 0.8) {
						reversed.push({ x: pt.x, y: Math.floor(pt.y), z: pt.z, jump: false });
					}
				}
				reversed.push({ x: origin.x, y: Math.floor(origin.y), z: origin.z, jump: false });
				waypoints = reversed;
			} else if (distance2D(state.player, origin) <= 2.2) {
				waypoints = [{ x: origin.x, y: Math.floor(origin.y), z: origin.z, jump: origin.y > state.player.y + 0.5 }];
			} else {
				return;
			}
		}
		if (!waypoints.length) return;
		onPath(waypoints);
		await driver.walkWaypoints(waypoints, { startPos: { x: state.player.x, y: state.player.y, z: state.player.z }, maxLeash: radius + 8, maxWalkMs: Math.max(MIN_WALK_MS, radius * 700) });
	} catch { }
	finally {
		onPath(null);
		await driver.release();
	}
}

export async function inspectContainers({
	remote, tracker, timing, radius = DEFAULT_CONTAINER_RADIUS, includeEnderChests = false, movement, keys = null, signal,
	read, dispatch, waitFor,
	paceInspect = async () => {},
	onProgress = () => {}, onContainerUpdate = () => {},
	sleep = delay, random = Math.random
}) {
	const initial = await read();
	const origin = { x: initial.player.x, y: initial.player.y, z: initial.player.z };
	const trail = [origin];
	const nearby = mergeNearbyContainers(tracker, initial.nearbyContainers, { radius, includeEnderChests });
	const keySet = Array.isArray(keys) && keys.length ? new Set(keys) : null;
	const targets = sortByVerticalZigZag(nearby.filter(item => keySet ? keySet.has(item.key) : item.enabled), initial.player);
	if (!targets.length) return { checked: 0, unreachable: 0 };

	let checked = 0;
	let unreachable = 0;
	for (let index = 0; index < targets.length; index++) {
		signal?.throwIfAborted();
		const container = targets[index];
		const displayName = container.label || container.name;
		onProgress({
			phase: 'container-checking',
			container,
			activeContainerKey: container.key,
			activeContainerPath: null,
			stepProgress: { phase: 'container-walking', current: index, total: targets.length, name: displayName }
		});
		const result = await walkToAndOpenContainer({
			container, remote, read, dispatch, waitFor, signal, radius, timing, movement,
			paceInspect, sleep, random,
			onPhase: (phase, nav) => onProgress({
				phase,
				container,
				activeContainerKey: container.key,
				activeContainerPath: nav?.waypoints?.length ? nav.waypoints : null,
				stepProgress: { phase, current: index, total: targets.length, name: displayName }
			})
		});
		if (!result.opened) {
			unreachable++;
			const marked = { ...container, unreachable: true, unreachableReason: result.reason || 'Could not reach or open' };
			tracker.set(marked.key, marked);
			onContainerUpdate(marked);
			continue;
		}
		const updated = recordContainerSnapshot(tracker, container, result.state.screen);
		checked++;
		if (result.state?.player) trail.push({ x: result.state.player.x, y: result.state.player.y, z: result.state.player.z });
		onContainerUpdate(updated);
		onProgress({
			phase: 'container-checking',
			container: updated,
			stepProgress: { phase: 'container-checked', current: index + 1, total: targets.length, name: displayName }
		});
		await closeContainer({ read, dispatch, waitFor, timing });
	}
	if (movement?.returnToOrigin && checked > 0) {
		await walkBackToOrigin({
			origin, trail, remote, read, signal, radius, movement, sleep, random,
			onPath: waypoints => onProgress({ phase: 'container-walking', container: null, activeContainerKey: null, activeContainerPath: waypoints })
		});
	}
	onProgress({ phase: 'container-checking', container: null, activeContainerKey: null, activeContainerPath: null });
	return { checked, unreachable };
}

async function placeShulkerOnGround({ shulkerHotbarSlot, shulkerItemId, remote, read, dispatch, waitFor, movement, signal, timing, sleep, random }) {
	let state = await ensureGameplay({ read, dispatch, waitFor, signal, timeoutMs: timing.responseTimeoutMs });
	if (state.player.selectedSlot !== shulkerHotbarSlot) {
		await dispatch('select-hotbar', { slot: shulkerHotbarSlot }, 'hotbar');
		state = (await waitFor(next => next.player.selectedSlot === shulkerHotbarSlot, timing.responseTimeoutMs, 'Could not select shulker hotbar slot')).state;
	}
	const driver = createInputDriver({ remote, read, signal, sleep, random, movement });
	try {
		const px = Math.floor(state.player.x);
		const py = Math.floor(state.player.y);
		const pz = Math.floor(state.player.z);
		const floorY = py - 1;
		const occupied = new Set();
		for (const c of state.nearbyContainers ?? []) {
			occupied.add(`${c.x},${c.y},${c.z}`);
			if (c.doubleChest) occupied.add(`${c.otherX},${c.otherY},${c.otherZ}`);
		}
		// Candidate floor offsets around the player at comfortable placement distance (avoiding player's own feet block).
		const offsets = [
			[2, 0], [-2, 0], [0, 2], [0, -2],
			[2, 1], [2, -1], [-2, 1], [-2, -1],
			[1, 2], [-1, 2], [1, -2], [-1, -2],
			[1, 1], [1, -1], [-1, 1], [-1, -1],
			[1, 0], [-1, 0], [0, 1], [0, -1]
		];
		for (const [ox, oz] of offsets) {
			signal?.throwIfAborted();
			const bx = px + ox;
			const bz = pz + oz;
			if (occupied.has(`${bx},${py},${bz}`) || occupied.has(`${bx},${floorY},${bz}`)) continue;
			const aimPoint = { x: bx + 0.5, y: floorY + 0.98, z: bz + 0.5 };
			if (distance3D(eyePosition(state.player), aimPoint) > REACH_DISTANCE - 0.1) continue;
			state = await driver.lookAt(aimPoint, { toleranceDeg: 1.4 });
			if (state.target?.type !== 'block' || state.target.x !== bx || state.target.y !== floorY || state.target.z !== bz) {
				try {
					state = (await waitFor(next => next.target?.type === 'block' && next.target.x === bx && next.target.y === floorY && next.target.z === bz, 180, 'floor target sync')).state;
				} catch {
					state = await read();
					continue;
				}
			}
			// Right-click top of the clear floor block to place the shulker box.
			try {
				await dispatch('key-press', fresh => {
					if (!fresh.screen.gameplay || fresh.player.selectedSlot !== shulkerHotbarSlot || !isShulkerBoxItem(fresh.inventory[shulkerHotbarSlot])) {
						throw new Error('Shulker hotbar state changed before placing');
					}
					if (fresh.target?.type !== 'block' || fresh.target.x !== bx || fresh.target.y !== floorY || fresh.target.z !== bz) {
						const err = new Error('Floor target moved before placing shulker');
						err.code = 'SHULKER_PLACE_RETRY';
						throw err;
					}
					return {
						binding: 'key.use',
						expect: [
							expectValue(['screen', 'gameplay'], true),
							expectValue(['player', 'selectedSlot'], shulkerHotbarSlot),
							expectValue(['target', 'type'], 'block'),
							expectValue(['target', 'x'], bx),
							expectValue(['target', 'y'], floorY),
							expectValue(['target', 'z'], bz)
						]
					};
				}, 'chestInspect');
			} catch (error) {
				if (error.code === 'SHULKER_PLACE_RETRY' || /^Precondition failed: \["target",/.test(error.message)) continue;
				throw error;
			}
			try {
				const placed = await waitFor(
					next => !next.inventory[shulkerHotbarSlot]?.count,
					Math.min(timing.responseTimeoutMs, 1800),
					'Shulker placement did not complete'
				);
				state = placed.state;
				const dim = state.player.dimension || 'minecraft:overworld';
				const found = (state.nearbyContainers ?? []).find(c => c.x === bx && c.y === py && c.z === bz);
				const shulkerContainer = found || {
					key: `${dim}:${bx},${py},${bz}`,
					blockId: shulkerItemId || 'minecraft:shulker_box',
					kind: 'shulker',
					name: 'Shulker Box',
					dimension: dim,
					x: bx, y: py, z: bz,
					aimX: bx + 0.5, aimY: py + 0.5, aimZ: bz + 0.5,
					doubleChest: false,
					enabled: true,
					scanned: false,
					items: []
				};
				return { placed: true, shulkerContainer, state };
			} catch {
				state = await read();
			}
		}
		return { placed: false, shulkerContainer: null, state };
	} finally {
		await driver.release();
	}
}

async function breakAndPickupShulker({ placedShulker, shulkerItemId, remote, read, dispatch, waitFor, movement, radius, signal, timing, sleep, random }) {
	let state = await ensureGameplay({ read, dispatch, waitFor, signal, timeoutMs: timing.responseTimeoutMs });
	// Select a pickaxe from the hotbar if available for fast breaking.
	const pickaxe = state.inventory.find(item => item.index >= 0 && item.index < 9 && item.count > 0 && /_pickaxe$/i.test(item.itemId));
	if (pickaxe && state.player.selectedSlot !== pickaxe.index) {
		await dispatch('select-hotbar', { slot: pickaxe.index }, 'hotbar');
		state = (await waitFor(next => next.player.selectedSlot === pickaxe.index, timing.responseTimeoutMs, 'Could not select pickaxe')).state;
	}
	const shulkerSlotsBefore = new Set(
		state.inventory.filter(item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item)).map(item => item.index)
	);
	const findNewShulker = next => next.inventory.find(
		item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item)
			&& (!shulkerItemId || item.itemId === shulkerItemId)
			&& !shulkerSlotsBefore.has(item.index)
	) || next.inventory.find(
		item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item)
			&& !shulkerSlotsBefore.has(item.index)
	);

	const driver = createInputDriver({ remote, read, signal, sleep, random, movement });
	try {
		// Wait briefly for the shulker lid close animation so its raycast box is back to 1x1x1.
		await sleep(220, signal);
		state = await read();
		const lowerCenter = { x: placedShulker.x + 0.5, y: placedShulker.y + 0.45, z: placedShulker.z + 0.5 };
		const aimCandidates = [
			lowerCenter,
			...visibleFaceCenters({ x: placedShulker.x, y: placedShulker.y, z: placedShulker.z }, eyePosition(state.player)).map(pt => ({
				x: pt.x,
				y: Math.min(pt.y, placedShulker.y + 0.65),
				z: pt.z
			})),
			{ x: placedShulker.x + 0.5, y: placedShulker.y + 0.85, z: placedShulker.z + 0.5 }
		];
		let aimed = false;
		for (const pt of aimCandidates) {
			state = await driver.lookAt(pt, { toleranceDeg: 0.9 });
			if (matchesContainerBlock(state.target, placedShulker)) { aimed = true; break; }
		}
		if (!aimed) return { pickedUp: false, invIndex: -1 };

		// Hold key.attack continuously until the shulker block actually breaks.
		const breakDeadline = Date.now() + 8500;
		const startedAt = Date.now();
		let wasInNearby = (state.nearbyContainers ?? []).some(c => c.x === placedShulker.x && c.y === placedShulker.y && c.z === placedShulker.z);
		let targetLostCount = 0;
		let broke = false;
		while (Date.now() < breakDeadline) {
			signal?.throwIfAborted();
			state = await read();
			if (!state.screen.gameplay) break;
			if (findNewShulker(state)) { broke = true; break; }
			const inNearby = (state.nearbyContainers ?? []).some(c => c.x === placedShulker.x && c.y === placedShulker.y && c.z === placedShulker.z);
			if (inNearby) wasInNearby = true;
			const aimingAtShulker = matchesContainerBlock(state.target, placedShulker);
			if (wasInNearby && !inNearby && Date.now() - startedAt > 250) { broke = true; break; }
			if (!aimingAtShulker && Date.now() - startedAt > 350) {
				if (inNearby) {
					// Shulker is still there — re-aim at its lower center instead of aborting early.
					state = await driver.lookAt(lowerCenter, { toleranceDeg: 0.9 });
					targetLostCount = 0;
				} else {
					targetLostCount++;
					if (targetLostCount >= 3) { broke = true; break; }
				}
			} else {
				targetLostCount = 0;
			}
			await driver.send(state, { controls: ['key.attack'], leaseMs: 380 });
			await sleep(100, signal);
		}
		await driver.release();

		// If the shulker is still sitting intact in the world, do not waste time walking into it.
		state = await read();
		if (!broke && (state.nearbyContainers ?? []).some(c => c.x === placedShulker.x && c.y === placedShulker.y && c.z === placedShulker.z)) {
			return { pickedUp: false, invIndex: -1 };
		}

		// Wait briefly for the broken shulker drop to spawn, then walk over it (and sweep around if it bounced).
		await sleep(140, signal);
		state = await read();
		let gained = findNewShulker(state);
		if (!gained) {
			const cx = placedShulker.x + 0.5;
			const cy = placedShulker.y;
			const cz = placedShulker.z + 0.5;
			const startPos = { x: state.player.x, y: state.player.y, z: state.player.z };
			const pickupPoints = [
				{ x: cx, y: cy, z: cz, jump: false },
				{ x: cx + 0.85, y: cy, z: cz, jump: false },
				{ x: cx, y: cy, z: cz + 0.85, jump: false },
				{ x: cx - 0.85, y: cy, z: cz, jump: false },
				{ x: cx, y: cy, z: cz - 0.85, jump: false },
				{ x: cx, y: cy, z: cz, jump: false }
			];
			for (const pt of pickupPoints) {
				signal?.throwIfAborted();
				state = await read();
				gained = findNewShulker(state);
				if (gained) break;
				if (distance2D(state.player, pt) > 0.35) {
					await driver.walkWaypoints([pt], {
						startPos,
						maxLeash: radius + 6,
						maxWalkMs: 2200,
						stopWhen: next => Boolean(findNewShulker(next))
					});
				}
				state = await read();
				gained = findNewShulker(state);
				if (gained) break;
			}
		}
		if (!gained) {
			try {
				const found = await waitFor(next => Boolean(findNewShulker(next)), 1800, 'Dropped shulker pickup timed out');
				gained = findNewShulker(found.state);
			} catch { }
		}
		return { pickedUp: Boolean(gained), invIndex: gained ? gained.index : -1 };
	} finally {
		await driver.release();
	}
}

export async function refillFromContainers({
	target, remote, tracker, timing, radius = DEFAULT_CONTAINER_RADIUS, includeEnderChests = false,
	useShulkersInChests = false, shulkerUnpackMode = 'deferred', returnShulkersToChest = true,
	movement, signal,
	read, dispatch, waitFor,
	paceAction = async () => {}, paceInspect = async () => {},
	slotLimit = 0,
	onProgress = () => {}, onContainerUpdate = () => {},
	sleep = delay, random = Math.random
}) {
	function isEmptySlot(item) { return item.index >= 0 && item.index < 36 && !item.count; }
	function countMatchingInv(inv) {
		let total = 0;
		for (const item of inv) {
			if (item.index >= 0 && item.index < 36 && item.count > 0 && sameAuctionItem(item, target)) total += item.count;
		}
		return total;
	}
	let refilled = 0;
	let filledSlots = 0;
	const initial = await read();
	const origin = { x: initial.player.x, y: initial.player.y, z: initial.player.z };
	const trail = [origin];
	const emptySlots = initial.inventory.filter(isEmptySlot).length;
	const slotsToFill = Math.min(slotLimit || emptySlots, emptySlots);
	if (!slotsToFill) return { refilled: 0, slotsRefilled: 0, reason: 'full' };

	const attempted = new Set();
	const attemptedShulker = new Set();
	const eagerShulkers = shulkerUnpackMode === 'eager';
	let lastOpened = null;

	function pickNextInTier(list, player) {
		if (!list.length) return null;
		// Prefer continuing vertically in the same column as the last opened container before moving horizontally.
		if (lastOpened) {
			const sameCol = list.filter(c => c.x === lastOpened.x && c.z === lastOpened.z);
			if (sameCol.length) {
				return sameCol.sort((a, b) => Math.abs(a.y - lastOpened.y) - Math.abs(b.y - lastOpened.y))[0];
			}
		}
		return sortByVerticalZigZag(list, lastOpened ?? player)[0];
	}

	function emitProgress(phase, container = null, nav = null) {
		onProgress({
			phase,
			refilled,
			slotsRefilled: filledSlots,
			container,
			activeContainerKey: container?.key ?? null,
			activeContainerPath: nav?.waypoints?.length ? nav.waypoints : null,
			stepProgress: { phase, current: filledSlots, total: slotsToFill, count: refilled, containerName: container?.label || container?.name }
		});
	}

	async function takeMatchingFromOpenContainer(container, { reserveEmptySlots = 0 } = {}) {
		let lastSlot = -1;
		let consecutiveMisses = 0;
		while (filledSlots < slotsToFill) {
			signal?.throwIfAborted();
			let openState = await read();
			if (!openState.screen.interactive || openState.screen.inventory) break;
			if (openState.inventory.filter(isEmptySlot).length <= reserveEmptySlots) break;
			const matchingSlots = openState.screen.slots.filter(item => !item.playerInventory && item.count > 0 && sameAuctionItem(item, target));
			if (!matchingSlots.length) break;
			const minFull = target.count || 1;
			// Sweep forward past the last-taken slot (preferring full stacks) so we never hammer slot 0 while hoppers refill it.
			const source = matchingSlots.find(item => item.slot > lastSlot && item.count >= minFull)
				|| matchingSlots.find(item => item.count >= minFull)
				|| matchingSlots.find(item => item.slot > lastSlot)
				|| matchingSlots[0];

			emitProgress('container-taking', container);
			const generation = openState.screen.generation;
			const beforeInvCount = countMatchingInv(openState.inventory);
			let slotChanged = false;
			try {
				await dispatch('container-input', fresh => {
					if (!fresh.screen.interactive || fresh.screen.generation !== generation) {
						throw new Error('The container menu changed before taking a stack');
					}
					if (fresh.screen.carried.count) {
						throw new Error('Carried stack appeared before taking from container');
					}
					if (fresh.inventory.filter(isEmptySlot).length <= reserveEmptySlots) {
						const err = new Error('Inventory filled before taking from container');
						err.code = 'CONTAINER_SLOT_RETRY';
						throw err;
					}
					const freshSlot = fresh.screen.slots[source.slot];
					if (!freshSlot || freshSlot.playerInventory || !freshSlot.count || !sameAuctionItem(freshSlot, target)) {
						const err = new Error('Container slot changed before taking');
						err.code = 'CONTAINER_SLOT_RETRY';
						throw err;
					}
					const expect = [
						expectValue(['screen', 'generation'], generation),
						expectValue(['screen', 'carried', 'count'], 0),
						expectValue(['screen', 'slots', freshSlot.slot, 'itemId'], freshSlot.itemId),
						expectValue(['screen', 'slots', freshSlot.slot, 'name'], freshSlot.name)
					];
					for (let index = 0; index < freshSlot.tooltip.length; index++) {
						if (!isAuctionValueLine(freshSlot.tooltip[index])) {
							expect.push(expectValue(['screen', 'slots', freshSlot.slot, 'tooltip', index], freshSlot.tooltip[index]));
						}
					}
					return { expect, clicks: [{ slot: freshSlot.slot, input: 'QUICK_MOVE', button: 0 }] };
				});
			} catch (error) {
				if (error.code === 'CONTAINER_SLOT_RETRY' || /^Precondition failed: \["screen","slots",\d+,/.test(error.message)) {
					slotChanged = true;
				} else {
					throw error;
				}
			}
			lastSlot = source.slot;
			if (slotChanged) {
				consecutiveMisses++;
				if (consecutiveMisses >= 4) break;
				await paceAction();
				continue;
			}
			try {
				openState = (await waitFor(
					next => !next.screen.interactive || countMatchingInv(next.inventory) > beforeInvCount,
					Math.min(timing.responseTimeoutMs, 1800),
					'Container quick-move did not update inventory'
				)).state;
			} catch {
				// Hopper stateId resync can occasionally swallow a click on multiplayer; advance to the next slot and retry cleanly.
				consecutiveMisses++;
				if (consecutiveMisses >= 4) break;
				continue;
			}
			if (!openState.screen.interactive || openState.screen.inventory) break;
			const gained = countMatchingInv(openState.inventory) - beforeInvCount;
			if (gained <= 0) {
				consecutiveMisses++;
				if (consecutiveMisses >= 4) break;
				continue;
			}
			consecutiveMisses = 0;
			refilled += gained;
			filledSlots++;
			emitProgress('container-taken', container);
		}
	}

	while (filledSlots < slotsToFill) {
		signal?.throwIfAborted();
		const state = await read();
		if (!state.inventory.some(isEmptySlot)) return { refilled, slotsRefilled: filledSlots, reason: 'full' };

		const allEnabled = mergeNearbyContainers(tracker, state.nearbyContainers, { radius, includeEnderChests })
			.filter(c => c.enabled && !c.unreachable);
		const nearby = allEnabled.filter(c => !attempted.has(c.key));
		const now = Date.now();
		let candidate = null;
		let allowUnpackHere = false;

		if (eagerShulkers) {
			// Eager mode: treat chests with loose items OR matching shulkers equally in Priority 1 and unpack immediately.
			const knownWithStock = nearby.filter(c => c.scanned && countContainerMatchingItems(c, target, { includeNestedShulkers: useShulkersInChests }) > 0);
			const unexplored = nearby.filter(c => !c.scanned);
			const staleEmpty = nearby.filter(c => c.scanned && countContainerMatchingItems(c, target, { includeNestedShulkers: useShulkersInChests }) === 0 && (!c.checkedAt || now - c.checkedAt >= FARM_RECHECK_COOLDOWN_MS));
			candidate = pickNextInTier(knownWithStock, state.player) || pickNextInTier(unexplored, state.player) || pickNextInTier(staleEmpty, state.player);
			allowUnpackHere = useShulkersInChests;
		} else {
			// Deferred mode: exhaust loose items and unexplored chests first; only unpack shulker boxes once no loose items remain.
			const knownLoose = nearby.filter(c => c.scanned && countContainerMatchingItems(c, target, { includeNestedShulkers: false }) > 0);
			const unexplored = nearby.filter(c => !c.scanned);
			const knownShulkers = useShulkersInChests
				? allEnabled.filter(c => !attemptedShulker.has(c.key) && c.scanned && countContainerMatchingItems(c, target, { includeNestedShulkers: true }) > 0 && countContainerMatchingItems(c, target, { includeNestedShulkers: false }) === 0)
				: [];
			const staleEmpty = nearby.filter(c => c.scanned && countContainerMatchingItems(c, target, { includeNestedShulkers: false }) === 0 && (!c.checkedAt || now - c.checkedAt >= FARM_RECHECK_COOLDOWN_MS));
			candidate = pickNextInTier(knownLoose, state.player) || pickNextInTier(unexplored, state.player);
			if (!candidate && knownShulkers.length) {
				candidate = pickNextInTier(knownShulkers, state.player);
				allowUnpackHere = true;
			}
			if (!candidate) {
				candidate = pickNextInTier(staleEmpty, state.player);
				allowUnpackHere = useShulkersInChests;
			}
		}

		if (!candidate) {
			return { refilled, slotsRefilled: filledSlots, reason: refilled > 0 ? 'partial' : 'empty' };
		}
		attempted.add(candidate.key);
		if (allowUnpackHere) attemptedShulker.add(candidate.key);
		lastOpened = candidate;

		const opened = await walkToAndOpenContainer({
			container: candidate, remote, read, dispatch, waitFor, signal, radius, timing, movement,
			paceInspect, sleep, random,
			onPhase: (phase, nav) => emitProgress(phase, candidate, nav)
		});
		if (!opened.opened) {
			const marked = { ...candidate, unreachable: true, unreachableReason: opened.reason || 'Could not reach or open' };
			tracker.set(marked.key, marked);
			onContainerUpdate(marked);
			continue;
		}

		let openState = opened.state;
		if (openState?.player) trail.push({ x: openState.player.x, y: openState.player.y, z: openState.player.z });
		let tracked = recordContainerSnapshot(tracker, candidate, openState.screen);
		onContainerUpdate(tracked);

		// First take any loose matching stacks directly in this container.
		await takeMatchingFromOpenContainer(candidate);

		// If enabled (and allowed in this pass) and we still need items, check for a shulker box inside this chest containing the target item.
		let extractedShulker = null;
		if (useShulkersInChests && allowUnpackHere && filledSlots < slotsToFill && candidate.kind !== 'shulker') {
			openState = await read();
			if (openState.screen.interactive && !openState.screen.inventory) {
				const shulkerSlot = openState.screen.slots.find(item => !item.playerInventory && item.count > 0 && shulkerContainsTarget(item, target));
				const freeHotbar = openState.inventory.find(item => item.index >= 0 && item.index < 9 && !item.count);
				const freeAny = freeHotbar || openState.inventory.find(isEmptySlot);
				if (shulkerSlot && freeAny) {
					const generation = openState.screen.generation;
					const beforeShulkers = new Set(openState.inventory.filter(item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item)).map(item => item.index));
					try {
						await dispatch('container-input', fresh => {
							const freshSlot = fresh.screen.slots[shulkerSlot.slot];
							if (!fresh.screen.interactive || fresh.screen.generation !== generation || !freshSlot || !shulkerContainsTarget(freshSlot, target)) {
								throw new Error('Shulker slot changed');
							}
							return {
								expect: [
									expectValue(['screen', 'generation'], generation),
									expectValue(['screen', 'carried', 'count'], 0),
									expectValue(['screen', 'slots', freshSlot.slot, 'itemId'], freshSlot.itemId)
								],
								clicks: [{ slot: freshSlot.slot, input: 'QUICK_MOVE', button: 0 }]
							};
						});
						const moved = await waitFor(
							next => next.inventory.some(item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item) && !beforeShulkers.has(item.index)),
							Math.min(timing.responseTimeoutMs, 2000),
							'Shulker quick-move did not complete'
						);
						openState = moved.state;
						const received = openState.inventory.find(item => item.index >= 0 && item.index < 36 && item.count > 0 && isShulkerBoxItem(item) && !beforeShulkers.has(item.index));
						if (received) {
							let hotbarIndex = received.index;
							// If the shulker landed in the backpack (9..35), swap it into a free hotbar slot (or slot 8) while the chest is open.
							if (hotbarIndex >= 9) {
								const targetHotbar = openState.inventory.find(item => item.index >= 0 && item.index < 9 && !item.count)?.index ?? 8;
								const invScreenSlot = openState.screen.slots.find(s => s.playerInventory && s.inventoryIndex === received.index);
								if (invScreenSlot) {
									await dispatch('container-input', {
										expect: [expectValue(['screen', 'generation'], generation)],
										clicks: [{ slot: invScreenSlot.slot, input: 'SWAP', button: targetHotbar }]
									});
									openState = (await waitFor(next => isShulkerBoxItem(next.inventory[targetHotbar]), 1500, 'Shulker hotbar swap timed out')).state;
									hotbarIndex = targetHotbar;
								}
							}
							if (hotbarIndex >= 0 && hotbarIndex < 9 && isShulkerBoxItem(openState.inventory[hotbarIndex])) {
								extractedShulker = { hotbarIndex, itemId: shulkerSlot.itemId };
							}
						}
					} catch { }
				}
			}
		}

		// Update cached contents after taking items / shulker, then close.
		const finalOpen = await read();
		if (finalOpen.screen.interactive && !finalOpen.screen.inventory) {
			tracked = recordContainerSnapshot(tracker, candidate, finalOpen.screen);
			onContainerUpdate(tracked);
			await closeContainer({ read, dispatch, waitFor, timing });
		}

		// Unpack extracted shulker box: place on ground -> open -> take matching items -> optionally break & return to chest.
		if (extractedShulker) {
			emitProgress('container-opening', candidate);
			const placed = await placeShulkerOnGround({
				shulkerHotbarSlot: extractedShulker.hotbarIndex,
				shulkerItemId: extractedShulker.itemId,
				remote, read, dispatch, waitFor, movement, signal, timing, sleep, random
			});
			if (placed.placed && placed.shulkerContainer) {
				// Mark the unpacked shulker as Collect (enabled: true) immediately so any remaining items are never ignored/wasted.
				const placedTracked = { ...placed.shulkerContainer, enabled: true };
				tracker.set(placedTracked.key, placedTracked);
				onContainerUpdate(placedTracked);

				const shulkerOpened = await walkToAndOpenContainer({
					container: placedTracked, remote, read, dispatch, waitFor, signal, radius, timing, movement,
					paceInspect, sleep, random,
					onPhase: (phase, nav) => emitProgress(phase, placedTracked, nav)
				});
				if (shulkerOpened.opened) {
					await takeMatchingFromOpenContainer(placedTracked, { reserveEmptySlots: returnShulkersToChest ? 1 : 0 });
					const shulkerCloseState = await read();
					if (shulkerCloseState.screen.interactive && !shulkerCloseState.screen.inventory) {
						const updatedPlaced = recordContainerSnapshot(tracker, placedTracked, shulkerCloseState.screen);
						onContainerUpdate(updatedPlaced);
						await closeContainer({ read, dispatch, waitFor, timing });
					}
				}
				if (returnShulkersToChest) {
					const broken = await breakAndPickupShulker({
						placedShulker: placedTracked,
						shulkerItemId: extractedShulker.itemId,
						remote, read, dispatch, waitFor, movement, radius, signal, timing, sleep, random
					});
					if (broken.pickedUp && broken.invIndex >= 0) {
						tracker.delete(placedTracked.key);
						const reopened = await walkToAndOpenContainer({
							container: candidate, remote, read, dispatch, waitFor, signal, radius, timing, movement,
							paceInspect, sleep, random,
							onPhase: (phase, nav) => emitProgress(phase, candidate, nav)
						});
						if (reopened.opened) {
							for (let attempt = 0; attempt < 2; attempt++) {
								const cur = await read();
								if (!cur.screen.interactive || cur.screen.inventory) break;
								const backSlot = cur.screen.slots.find(s => s.playerInventory && s.inventoryIndex === broken.invIndex && isShulkerBoxItem(s));
								if (!backSlot) break;
								try {
									await dispatch('container-input', {
										expect: [
											expectValue(['screen', 'generation'], cur.screen.generation),
											expectValue(['screen', 'carried', 'count'], 0)
										],
										clicks: [{ slot: backSlot.slot, input: 'QUICK_MOVE', button: 0 }]
									});
									await waitFor(next => !next.inventory[broken.invIndex]?.count, 1800, 'Return shulker timed out');
									break;
								} catch {
									await paceAction();
								}
							}
							const afterReturn = await read();
							if (afterReturn.screen.interactive && !afterReturn.screen.inventory) {
								tracked = recordContainerSnapshot(tracker, candidate, afterReturn.screen);
								onContainerUpdate(tracked);
								await closeContainer({ read, dispatch, waitFor, timing });
							}
						}
					}
				}
			}
		}
	}

	if (movement?.returnToOrigin && attempted.size > 0) {
		await walkBackToOrigin({
			origin, trail, remote, read, signal, radius, movement, sleep, random,
			onPath: waypoints => emitProgress('container-walking', null, waypoints ? { waypoints } : null)
		});
	}
	emitProgress('container-done', null, null);
	const after = await read();
	return { refilled, slotsRefilled: filledSlots, reason: after.inventory.some(isEmptySlot) ? 'limit' : 'full' };
}
