package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.Vec3;

final class BuildWalk {
	private static final float AIM_TOLERANCE = .25f;
	private BlockPos goal;
	private BlockPos destination;
	private int route;
	boolean moving;
	private int travelTicks;
	private Vec3 departure;
	private float yawSpeed;
	private float pitchSpeed;

	boolean approach(Minecraft client, BlockPos target, int attempt) {
		return approach(client, target, attempt, null);
	}

	boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired) {
		var player = client.player;
		var start = player.blockPosition();
		if (!target.equals(goal) || route != attempt) {
			goal = target;
			route = attempt;
			destination = null;
			travelTicks = 0;
		}
		if (travelTicks++ == 0) departure = player.position();
		var queue = new java.util.ArrayDeque<BlockPos>();
		var previous = new java.util.HashMap<BlockPos, BlockPos>();
		var distances = new java.util.HashMap<BlockPos, Integer>();
		queue.add(start);
		previous.put(start, start);
		distances.put(start, 0);
		BlockPos best = null;
		double score = Double.MAX_VALUE;
		BlockPos reachableStand = null;
		double standScore = Double.MAX_VALUE;
		double angle = attempt * Math.PI / 4;
		var preferred = Vec3.atCenterOf(target).add(2.3 * Math.cos(angle), -1, 2.3 * Math.sin(angle));
		while (!queue.isEmpty() && previous.size() < 1800) {
			var pos = queue.removeFirst();
			int distance = distances.get(pos);
			if (reachableStand != null && distance >= standScore) break;
			if (destination != null && pos.equals(destination)) {
				best = pos;
				break;
			}
			double cost = Vec3.atCenterOf(pos).distanceToSqr(preferred);
			double placementCost = distance + (pos.getY() < target.getY() ? 7.0 : 0)
				+ Math.abs(pos.getY() - target.getY()) * .5 + Math.sqrt(cost) * (.2 + attempt % 3 * .15);
			if (destination == null && placementCost < standScore && !pos.equals(start) && !pos.equals(target)
				&& pos.distSqr(target) < 32 && !pos.equals(target.below())) {
				var eye = Vec3.atBottomCenterOf(pos).add(0, desired == null || desired.is(Blocks.CHEST)
					|| desired.is(Blocks.SCAFFOLDING) || scaffold(client, pos) || scaffold(client, pos.below()) ? 1.62 : 1.27, 0);
				boolean reachable;
				if (desired == null) {
					var center = Vec3.atCenterOf(target);
					var sight = client.level.clip(new net.minecraft.world.level.ClipContext(eye, center,
						net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, player));
					reachable = eye.distanceTo(center) < player.blockInteractionRange() && sight.getBlockPos().equals(target)
						&& !pos.below().equals(target);
				} else reachable = BuildPlacement.find(client, target, desired, eye) != null;
				if (reachable) {
					reachableStand = pos;
					standScore = placementCost;
				}
			}
			if (cost < score && !pos.equals(target) && !pos.equals(start)) {
				score = cost;
				best = pos;
			}
			if (scaffold(client, pos) || scaffold(client, pos.below())) {
				for (var next : new BlockPos[]{pos.above(), pos.below()}) {
					if (previous.containsKey(next) || !clear(client, next) || !clear(client, next.above())
						|| !(scaffold(client, next) || scaffold(client, next.below()))) continue;
					previous.put(next, pos);
					distances.put(next, distance + 1);
					queue.addLast(next);
				}
			}
			for (var direction : net.minecraft.core.Direction.Plane.HORIZONTAL) {
				var adjacent = pos.relative(direction);
				for (int dy : new int[]{0, 1, -1, -2, -3}) {
					var next = adjacent.offset(0, dy, 0);
					if (previous.containsKey(next) || !(scaffold(client, next) || scaffold(client, next.below())
						|| client.level.getBlockState(next.below()).isCollisionShapeFullBlock(client.level, next.below()))) continue;
					if (!clear(client, next) || !clear(client, next.above())) continue;
					if (dy > 0 && !clear(client, pos.above(2))) continue;
					boolean headroom = true;
					for (int height = 2; height <= 1 - dy; height++) {
						if (!clear(client, next.above(height))) headroom = false;
					}
					if (!headroom) continue;
					previous.put(next, pos);
					distances.put(next, distance + 1);
					queue.addLast(next);
					break;
				}
			}
		}
		if (reachableStand != null) best = reachableStand;
		else if (desired != null && (destination == null || !destination.equals(best))) best = null;
		if (best == null || best.equals(start) && player.position().distanceToSqr(Vec3.atBottomCenterOf(best)) < .045) {
			stop(client);
			return false;
		}
		destination = best;
		while (!previous.get(best).equals(start)) best = previous.get(best);
		var delta = Vec3.atCenterOf(best).subtract(player.position());
		boolean vertical = best.getX() == start.getX() && best.getZ() == start.getZ() && best.getY() != start.getY();
		if (vertical && delta.horizontalDistanceSqr() < .10) {
			client.options.keyUp.setDown(false);
			client.options.keyDown.setDown(false);
			client.options.keyLeft.setDown(false);
			client.options.keyRight.setDown(false);
			client.options.keyJump.setDown(best.getY() > start.getY());
			client.options.keyShift.setDown(best.getY() < start.getY());
			moving = true;
			return true;
		}
		// Look along the build while side-stepping. Steering uses all eight
		// movement directions independently of the camera.
		var focus = Vec3.atCenterOf(target);
		if (focus.subtract(player.position()).horizontalDistanceSqr() > 1.4) aim(client, focus);
		double angleToStep = Math.atan2(delta.z, delta.x) - Math.PI / 2 - Math.toRadians(player.getYRot());
		double forward = Math.cos(angleToStep);
		double right = Math.sin(angleToStep);
		client.options.keyShift.setDown(false);
		client.options.keyUp.setDown(steer(forward, client.options.keyUp.isDown()));
		client.options.keyDown.setDown(steer(-forward, client.options.keyDown.isDown()));
		client.options.keyRight.setDown(steer(right, client.options.keyRight.isDown()));
		client.options.keyLeft.setDown(steer(-right, client.options.keyLeft.isDown()));
		client.options.keyJump.setDown(best.getY() > start.getY() && player.onGround());
		moving = true;
		return true;
	}

	boolean settling(Minecraft client) {
		return moving && (travelTicks < 5 || departure.distanceToSqr(client.player.position()) < .24 && travelTicks < 15);
	}

	private boolean clear(Minecraft client, BlockPos pos) {
		var state = client.level.getBlockState(pos);
		if (state.is(Blocks.SCAFFOLDING)) return true;
		return state.getCollisionShape(client.level, pos).isEmpty() && state.getFluidState().isEmpty()
			&& !state.is(net.minecraft.world.level.block.Blocks.FIRE);
	}

	static boolean scaffold(Minecraft client, BlockPos pos) {
		return client.level.getBlockState(pos).is(Blocks.SCAFFOLDING);
	}

	boolean aim(Minecraft client, Vec3 point) {
		if (client.player == null || client.level == null || client.gui.screen() != null) return false;
		var player = client.player;
		Vec3 eye = player.getEyePosition();
		Vec3 direction = point.subtract(eye);
		double horizontal = Math.sqrt(direction.x * direction.x + direction.z * direction.z);
		float targetYaw = (float) Math.toDegrees(Math.atan2(direction.z, direction.x)) - 90.0f;
		float targetPitch = (float) -Math.toDegrees(Math.atan2(direction.y, horizontal));
		float yawError = wrapDegrees(targetYaw - player.getYRot());
		float pitchError = targetPitch - player.getXRot();
		yawSpeed = turn(yawError, yawSpeed, 10);
		pitchSpeed = turn(pitchError, pitchSpeed, 7);
		player.setYRot(player.getYRot() + yawSpeed);
		player.setXRot(player.getXRot() + pitchSpeed);
		return Math.abs(yawError) <= AIM_TOLERANCE && Math.abs(pitchError) <= AIM_TOLERANCE;
	}

	void stop(Minecraft client) {
		hold(client, false);
	}

	void hold(Minecraft client, boolean sneak) {
		if (client.options == null) return;
		moving = false;
		travelTicks = 0;
		client.options.keyUp.setDown(false);
		client.options.keyDown.setDown(false);
		client.options.keyLeft.setDown(false);
		client.options.keyRight.setDown(false);
		destination = null;
		client.options.keyJump.setDown(false);
		client.options.keyShift.setDown(sneak);
	}

	static boolean steer(double projection, boolean held) {
		// Separate press/release thresholds prevent key chatter at diagonal boundaries.
		return projection > (held ? .27 : .47);
	}

	static float turn(float error, float speed, float maximum) {
		if (Math.abs(error) < .65f) return error;
		float desired = clamp(error * .38f, -maximum, maximum);
		float next = speed + clamp(desired - speed, -2.4f, 2.4f);
		return error > 0 ? clamp(next, 0, error) : clamp(next, error, 0);
	}

	private static float wrapDegrees(float value) {
		return net.minecraft.util.Mth.wrapDegrees(value);
	}

	private static float clamp(float value, float minimum, float maximum) {
		return Math.max(minimum, Math.min(maximum, value));
	}
}
