package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.entity.Pose;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.Vec3;

final class BuildWalk {
	private static final float AIM_TOLERANCE = .25f;
	private BlockPos goal;
	private BlockPos destination;
	private BlockPos climbWaypoint;
	private BlockPos climbExit;
	private BlockPos descent;
	private int descentTicks;
	private record Edge(BlockPos from, BlockPos to) {}
	private final java.util.Set<Edge> obstructed = new java.util.HashSet<>();
	private Edge movementEdge;
	private Vec3 movementOrigin;
	private int movementTicks;

	static boolean survivable(int drop, double safeDistance, double multiplier, float health) {
		return Math.ceil(Math.max(0, drop - safeDistance) * multiplier) < health;
	}

	private static int dropLimit(Minecraft client) {
		var player = client.player;
		if (player.getAbilities().invulnerable) return 24;
		double safe = player.getAttributeValue(Attributes.SAFE_FALL_DISTANCE);
		double multiplier = player.getAttributeValue(Attributes.FALL_DAMAGE_MULTIPLIER);
		int limit = 0;
		while (limit < 24 && survivable(limit + 1, safe, multiplier, player.getHealth())) limit++;
		return limit;
	}

	void brakeDescent(Minecraft client) {
		if (descent == null) return;
		var player = client.player;
		var delta = Vec3.atBottomCenterOf(descent).subtract(player.position());
		if (delta.horizontalDistanceSqr() > .10 && delta.x * player.getDeltaMovement().x + delta.z * player.getDeltaMovement().z > 0) return;
		client.options.keyUp.setDown(false);
		client.options.keyDown.setDown(false);
		client.options.keyLeft.setDown(false);
		client.options.keyRight.setDown(false);
	}
	private int route;
	private int lowestStand;
	boolean moving;
	private int travelTicks;
	private Vec3 departure;
	private float yawSpeed;
	private float pitchSpeed;

	boolean approach(Minecraft client, BlockPos target, int attempt) {
		return approach(client, target, attempt, null);
	}

	boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired) {
		return approach(client, target, attempt, desired, null);
	}

	boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired, Direction run) {
		return approach(client, target, attempt, desired, run, Integer.MIN_VALUE);
	}

	boolean approachSurface(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired) {
		return approach(client, target, attempt, desired, null, Math.max(target.getY(), client.player.blockPosition().getY()));
	}

	boolean canLookForSurface() {
		return !moving || lowestStand != Integer.MIN_VALUE;
	}

	private boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired,
	                         Direction run, int minStandY) {
		var player = client.player;
		var start = player.blockPosition();
		int maxDrop = dropLimit(client);
		if (!target.equals(goal) || route != attempt || lowestStand != minStandY) {
			if (!target.equals(goal)) obstructed.clear();
			goal = target;
			route = attempt;
			lowestStand = minStandY;
			destination = null;
			descent = null;
			climbWaypoint = null;
			climbExit = null;
			travelTicks = 0;
		}
		if (climbExit != null) {
			var offset = Vec3.atBottomCenterOf(climbExit).subtract(player.position());
			if (!clear(client, climbExit) || !clear(client, climbExit.above())
				|| !client.level.getBlockState(climbExit.below()).isCollisionShapeFullBlock(client.level, climbExit.below())
				|| player.onGround() && start.equals(climbExit) && offset.horizontalDistanceSqr() < .09) {
				climbExit = null;
			} else {
				return steerTo(client, target, run, climbExit);
			}
		}
		if (climbWaypoint != null) {
			if (player.getY() >= climbWaypoint.getY() || !climbable(client, start) && !climbable(client, start.below())) {
				climbWaypoint = null;
			} else {
				return steerTo(client, target, run, climbWaypoint);
			}
		}
		if (travelTicks++ == 0) departure = player.position();
		// The center crosses the edge before the trailing side of the player's
		// collision box leaves the floor. Replanning there can reverse the step.
		if (descent != null) {
			if (player.getY() > descent.getY() + .05 && start.getY() - descent.getY() <= maxDrop && descentTicks++ < 14
				&& player.position().subtract(Vec3.atBottomCenterOf(descent)).horizontalDistanceSqr() > .025
				&& clear(client, descent) && clear(client, descent.above())
				&& (scaffold(client, descent) || scaffold(client, descent.below())
					|| client.level.getBlockState(descent.below()).isCollisionShapeFullBlock(client.level, descent.below()))) {
				return steerTo(client, target, run, descent);
			}
			descent = null;
		}
		record RouteNode(BlockPos pos, int cost) {}
		var queue = new java.util.PriorityQueue<RouteNode>(java.util.Comparator.comparingInt(RouteNode::cost));
		var previous = new java.util.HashMap<BlockPos, BlockPos>();
		var distances = new java.util.HashMap<BlockPos, Integer>();
		queue.add(new RouteNode(start, 0));
		previous.put(start, start);
		distances.put(start, 0);
		BlockPos best = null;
		double score = Double.MAX_VALUE;
		BlockPos reachableStand = null;
		double standScore = Double.MAX_VALUE;
		double angle = attempt * Math.PI / 4;
		var preferred = Vec3.atCenterOf(target).add(2.3 * Math.cos(angle), -1, 2.3 * Math.sin(angle));
		while (!queue.isEmpty() && previous.size() < 1800) {
			var node = queue.remove();
			var pos = node.pos();
			int distance = node.cost();
			if (distance != distances.get(pos)) continue;
			if (reachableStand != null && distance >= standScore) break;
			if (destination != null && pos.equals(destination)) {
				best = pos;
				break;
			}
			double cost = Vec3.atCenterOf(pos).distanceToSqr(preferred);
			double placementCost = distance + (pos.getY() < target.getY() ? 7.0 : 0)
				+ Math.abs(pos.getY() - target.getY()) * .5 + Math.sqrt(cost) * (.2 + attempt % 3 * .15);
			if (destination == null && pos.getY() >= minStandY && placementCost < standScore && !pos.equals(start) && !pos.equals(target)
				&& pos.distSqr(target) < 32 && !pos.equals(target.below())) {
				var feet = Vec3.atBottomCenterOf(pos);
				boolean reachable;
				if (desired == null) {
					var eye = feet.add(0, player.getEyeHeight(Pose.STANDING), 0);
					boolean onTargetColumn = scaffold(client, target) && pos.getX() == target.getX() && pos.getZ() == target.getZ();
					reachable = !onTargetColumn && !pos.below().equals(target) && (client.level.getBlockState(target).isAir()
						? eye.distanceTo(Vec3.atCenterOf(target)) < player.blockInteractionRange()
						: BuildPlacement.miningHit(client, target, eye) != null);
				} else {
					var footprint = player.getBoundingBox().move(feet.subtract(player.position()));
					reachable = (desired.getCollisionShape(client.level, target).isEmpty()
						|| !footprint.intersects(new net.minecraft.world.phys.AABB(target)))
						&& BuildPlacement.find(client, target, desired, feet,
							climbable(client, pos) || climbable(client, pos.below())) != null;
				}
				if (reachable) {
					reachableStand = pos;
					standScore = placementCost;
				}
			}
			if (cost < score && !pos.equals(target) && !pos.equals(start)) {
				score = cost;
				best = pos;
			}
			if (climbable(client, pos) || climbable(client, pos.below())) {
				for (var next : new BlockPos[]{pos.above(), pos.below()}) {
					if (obstructed.contains(new Edge(pos, next))) continue;
					if (distances.getOrDefault(next, Integer.MAX_VALUE) <= distance + 1 || !clear(client, next) || !clear(client, next.above())
					|| !(climbable(client, next) || climbable(client, next.below()))) continue;
					previous.put(next, pos);
					distances.put(next, distance + 1);
					queue.add(new RouteNode(next, distances.get(next)));
				}
			}
			for (var direction : net.minecraft.core.Direction.Plane.HORIZONTAL) {
				var adjacent = pos.relative(direction);
				for (int step = -1; step <= maxDrop; step++) {
					int dy = step == -1 ? 0 : step == 0 ? 1 : -step;
					var next = adjacent.offset(0, dy, 0);
					if (obstructed.contains(new Edge(pos, next))) continue;
					// Finish climbing inside the shaft before crossing onto the landing.
					if (dy > 0 && climbable(client, pos) && climbable(client, pos.above())) continue;
					if (dy < 0 && !clear(client, next)) break;
					if (dy < -3 && (!client.level.getBlockState(next).isAir()
						|| !client.level.getBlockState(next.above()).isAir()
						|| client.level.getBlockState(next.below()).is(Blocks.MAGMA_BLOCK))) break;
					if (!(climbable(client, next) || scaffold(client, next.below())
						|| client.level.getBlockState(next.below()).isCollisionShapeFullBlock(client.level, next.below()))) continue;
					if (!clear(client, next) || !clear(client, next.above())) continue;
					if (dy > 0 && !clear(client, pos.above(2))) continue;
					boolean headroom = true;
					for (int height = 2; height <= 1 - dy; height++) {
						if (!clear(client, next.above(height))) headroom = false;
					}
					if (!headroom) continue;
					int nextCost = distance + (dy < 0 ? (desired == null ? 1 : 8) + -dy * 3 : 1);
					if (nextCost < distances.getOrDefault(next, Integer.MAX_VALUE)) {
						previous.put(next, pos);
						distances.put(next, nextCost);
						queue.add(new RouteNode(next, nextCost));
					}
					break;
				}
				// A one-block gap can be crossed with a running jump when the takeoff
				// and landing cells both have clear headroom and solid support.
				var gap = adjacent;
				var landing = gap.relative(direction);
				var landingBelow = landing.below();
				if (!obstructed.contains(new Edge(pos, landing))
					&& distances.getOrDefault(landing, Integer.MAX_VALUE) > distance + 2 && client.level.getBlockState(gap.below()).isAir()
					&& clear(client, pos.above(2)) && clear(client, gap.above(2)) && clear(client, landing.above(2))
					&& clear(client, gap) && clear(client, gap.above())
					&& client.level.getBlockState(landingBelow).isCollisionShapeFullBlock(client.level, landingBelow)
					&& clear(client, landing) && clear(client, landing.above())
					&& client.level.getBlockState(pos.below()).isCollisionShapeFullBlock(client.level, pos.below())) {
					previous.put(landing, pos);
					distances.put(landing, distance + 2);
					queue.add(new RouteNode(landing, distance + 2));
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
		if (climbable(client, start) && best.getX() == start.getX() && best.getZ() == start.getZ()
			&& best.getY() > start.getY()) climbWaypoint = best;
		if ((climbable(client, start) || climbable(client, start.below())) && !climbable(client, best)
			&& best.getY() >= start.getY() && best.getY() <= start.getY() + 1
			&& best.atY(start.getY()).distSqr(start) == 1
			&& client.level.getBlockState(best.below()).isCollisionShapeFullBlock(client.level, best.below())) climbExit = best;
		if (best.getY() < start.getY() && (best.getX() != start.getX() || best.getZ() != start.getZ())) {
			descent = best;
			descentTicks = 0;
		}
		return steerTo(client, target, run, best);
	}

	private boolean steerTo(Minecraft client, BlockPos target, Direction run, BlockPos best) {
		var player = client.player;
		var start = player.blockPosition();
		var edge = new Edge(start, best);
		if (obstructed.contains(edge)) return false;
		if (!edge.equals(movementEdge) || player.position().distanceToSqr(movementOrigin) >= .04) {
			movementEdge = edge;
			movementOrigin = player.position();
			movementTicks = 0;
		} else if (++movementTicks >= 16) {
			obstructed.add(edge);
			stop(client);
			return true;
		}
		var delta = Vec3.atCenterOf(best).subtract(player.position());
		boolean vertical = best.getX() == start.getX() && best.getZ() == start.getZ() && best.getY() != start.getY();
		if (descent == null && vertical && (climbable(client, start) || climbable(client, start.below()))) {
			client.options.keyUp.setDown(false);
			client.options.keyDown.setDown(false);
			client.options.keyLeft.setDown(false);
			client.options.keyRight.setDown(false);
			boolean up = best.getY() > start.getY();
			client.options.keyJump.setDown(up);
			client.options.keyShift.setDown(!up && (scaffold(client, start) || scaffold(client, start.below())));
			moving = true;
			return true;
		}
		// Look along the build while side-stepping. Steering uses all eight
		// movement directions independently of the camera.
		var focus = Vec3.atCenterOf(target);
		boolean alongRun = run != null && best.getY() == start.getY() && best.distSqr(start) == 1;
		if (climbExit == null && !alongRun && focus.subtract(player.position()).horizontalDistanceSqr() > 1.4) aim(client, focus);
		double angleToStep = Math.atan2(delta.z, delta.x) - Math.PI / 2 - Math.toRadians(player.getYRot());
		double forward = Math.cos(angleToStep);
		double right = Math.sin(angleToStep);
		client.options.keyShift.setDown(false);
		client.options.keyUp.setDown(steer(forward, client.options.keyUp.isDown()));
		client.options.keyDown.setDown(steer(-forward, client.options.keyDown.isDown()));
		client.options.keyRight.setDown(steer(right, client.options.keyRight.isDown()));
		client.options.keyLeft.setDown(steer(-right, client.options.keyLeft.isDown()));
		boolean gapJump = best.getY() == start.getY() && best.distSqr(start) == 4
			&& delta.horizontalDistanceSqr() <= 4;
		boolean climbing = climbable(client, start);
		boolean exiting = climbable(client, start) && !climbable(client, best) && best.getY() == start.getY()
			&& !player.onGround() && player.getY() < best.getY() + .2;
		client.options.keyJump.setDown(exiting || (best.getY() > start.getY() || gapJump) && (player.onGround() || climbing));
		moving = true;
		return true;
	}

	boolean stepOntoFoothold(Minecraft client, BlockPos stand) {
		var feet = client.player.blockPosition();
		if (feet.getY() != stand.getY() || feet.distSqr(stand) > 1
			|| !clear(client, stand) || !clear(client, stand.above())) return false;
		return steerTo(client, stand, null, stand);
	}

	boolean followRow(Minecraft client, BlockPos target, Direction direction, Vec3 aim, boolean sneak) {
		var player = client.player;
		var feet = player.blockPosition();
		if (!player.onGround() || climbable(client, feet) || climbable(client, feet.below())) return false;
		var offset = Vec3.atCenterOf(target).subtract(player.position());
		double ahead = offset.x * direction.getStepX() + offset.z * direction.getStepZ();
		double lateral = Math.abs(offset.x * direction.getStepZ() - offset.z * direction.getStepX());
		// From an end lane keep the exposed face ahead of the crosshair. In a
		// side lane let the next placement draw level before moving on.
		boolean endLane = lateral < .85;
		if (endLane && ahead < -2.6 || !endLane && ahead < -.45) return false;
		if (ahead < 0 && player.getEyePosition().distanceTo(aim) > player.blockInteractionRange() - .4) return false;
		var next = feet.relative(direction);
		if (target.equals(feet) || target.equals(feet.above()) || target.equals(next) || target.equals(next.above())
			|| !clear(client, next) || !clear(client, next.above())
			|| !client.level.getBlockState(feet.below()).isCollisionShapeFullBlock(client.level, feet.below())
			|| !client.level.getBlockState(next.below()).isCollisionShapeFullBlock(client.level, next.below())) return false;
		double yaw = Math.toRadians(player.getYRot());
		double forward = -Math.sin(yaw) * direction.getStepX() + Math.cos(yaw) * direction.getStepZ();
		double right = -Math.cos(yaw) * direction.getStepX() - Math.sin(yaw) * direction.getStepZ();
		client.options.keyUp.setDown(steer(forward, client.options.keyUp.isDown()));
		client.options.keyDown.setDown(steer(-forward, client.options.keyDown.isDown()));
		client.options.keyRight.setDown(steer(right, client.options.keyRight.isDown()));
		client.options.keyLeft.setDown(steer(-right, client.options.keyLeft.isDown()));
		client.options.keyJump.setDown(false);
		client.options.keyShift.setDown(sneak);
		return true;
	}

	boolean climbing(Minecraft client) {
		if (climbExit != null) return true;
		var feet = client.player.blockPosition();
		return moving && destination != null && destination.getY() > feet.getY()
			&& (climbable(client, feet) || climbable(client, feet.below()));
	}

	boolean settling(Minecraft client) {
		return moving && (travelTicks < 5 || departure.distanceToSqr(client.player.position()) < .24 && travelTicks < 15);
	}

	private boolean clear(Minecraft client, BlockPos pos) {
		var state = client.level.getBlockState(pos);
		if (state.is(Blocks.SCAFFOLDING) || state.is(Blocks.LADDER)) return true;
		return state.getCollisionShape(client.level, pos).isEmpty() && state.getFluidState().isEmpty()
			&& !state.is(net.minecraft.world.level.block.Blocks.FIRE);
	}

	static boolean scaffold(Minecraft client, BlockPos pos) {
		return client.level.getBlockState(pos).is(Blocks.SCAFFOLDING);
	}

	static boolean climbable(Minecraft client, BlockPos pos) {
		var state = client.level.getBlockState(pos);
		if (state.is(Blocks.SCAFFOLDING)) return true;
		if (!state.is(Blocks.LADDER)) return false;
		var facing = state.getValue(net.minecraft.world.level.block.LadderBlock.FACING);
		var backing = pos.relative(facing.getOpposite());
		return client.level.getBlockState(backing).isCollisionShapeFullBlock(client.level, backing);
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
		climbExit = null;
		movementEdge = null;
		climbWaypoint = null;
		descent = null;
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
