package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.entity.Pose;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.Vec3;
import java.util.Set;

final class BuildWalk {
	private static final float AIM_TOLERANCE = .25f;
	private final RemoteInput input;
	private Set<String> heldControls = Set.of();
	private BlockPos goal;
	private BlockPos destination;
	private final java.util.ArrayDeque<BlockPos> path = new java.util.ArrayDeque<>();
	private java.util.List<BlockPos> upcoming = java.util.List.of();
	private BlockPos pathOrigin;
	private boolean exactRoute;

	void planRun(java.util.List<BlockPos> positions) {
		upcoming = positions;
	}

	// Keep the approach chosen for the run even if a sliver of the current
	// face becomes visible midway through a step.
	boolean approaching(BlockPos target) {
		return moving && destination != null && target.equals(goal) && !exactRoute;
	}

	boolean advance(Minecraft client, BlockPos target, net.minecraft.world.level.block.state.BlockState desired, Direction run) {
		return approach(client, target, route, desired, run, lowestStand);
	}

	// Estimate how many consecutive clicks a stance buys. The first face is
	// checked by raycast. Future faces may only exist after earlier clicks,
	// so use reach and body clearance for those, then verify at execution.
	private double stanceCost(Minecraft client, BlockPos stand, BlockPos target, Direction run) {
		if (upcoming.isEmpty() || !target.equals(upcoming.getFirst())) return 0;
		var eye = Vec3.atBottomCenterOf(stand).add(0, client.player.getEyeHeight(Pose.STANDING), 0);
		double reach = client.player.blockInteractionRange() - .25;
		int count = 0;
		for (var cell : upcoming) {
			if (cell.equals(stand) || cell.equals(stand.above()) || eye.distanceToSqr(Vec3.atCenterOf(cell)) > reach * reach) break;
			count++;
		}
		double penalty = (upcoming.size() - count) * 1.2;
		if (run != null) {
			// Stand on the exposed side of the run, looking back at its start.
			double ahead = (stand.getX() - target.getX()) * run.getStepX()
				+ (stand.getZ() - target.getZ()) * run.getStepZ();
			if (ahead < 0) penalty += 1.5;
		}
		return penalty;
	}
	private BlockPos climbWaypoint;
	private BlockPos climbExit;
	private BlockPos descent;
	private int descentTicks;
	private record Edge(BlockPos from, BlockPos to) {}
	private final java.util.Set<Edge> obstructed = new java.util.HashSet<>();
	private Edge movementEdge;
	private double movementDistance;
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
		drive(client, Set.of());
	}
	private int route;
	private int lowestStand;
	boolean moving;
	private int travelTicks;
	private Vec3 progressOrigin;
	private int stationaryTicks;
	private Vec3 departure;
	private float yawSpeed;
	private float pitchSpeed;

	BuildWalk(RemoteInput input) { this.input = input; }

	private void drive(Minecraft client, Set<String> controls) {
		heldControls = Set.copyOf(controls);
		input.automation(client, "autobuild-walk", heldControls);
	}

	void clearJump(Minecraft client) {
		var controls = new java.util.LinkedHashSet<>(heldControls);
		controls.remove("key.jump");
		drive(client, controls);
	}

	void setSneak(Minecraft client, boolean sneak) {
		var controls = new java.util.LinkedHashSet<>(heldControls);
		if (sneak) controls.add("key.sneak"); else controls.remove("key.sneak");
		drive(client, controls);
	}

	void jumpInPlace(Minecraft client, boolean sneak) {
		drive(client, sneak ? Set.of("key.jump", "key.sneak") : Set.of("key.jump"));
	}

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

	boolean approachExactStand(Minecraft client, BlockPos stand, int attempt) {
		return approach(client, stand, attempt, null, null, Integer.MIN_VALUE, stand);
	}

	boolean canLookForSurface() {
		return !moving || lowestStand != Integer.MIN_VALUE;
	}

	// Service a committed climb before the builder rechecks placement or changes
	// targets. The route supplies both the height and the step onto the landing.
	boolean continueClimb(Minecraft client) {
		var player = client.player;
		var start = player.blockPosition();
		if (climbWaypoint != null) {
			if (player.getY() >= climbWaypoint.getY() - .02) {
				climbWaypoint = null;
			} else if (start.getX() != climbWaypoint.getX() || start.getZ() != climbWaypoint.getZ()
				|| !climbableFrom(client, start)) {
				stop(client);
				return false;
			} else {
				return steerTo(client, climbWaypoint, null, climbWaypoint);
			}
		}
		if (climbExit == null) return false;
		if (!clear(client, climbExit) || !clear(client, climbExit.above())
			|| !client.level.getBlockState(climbExit.below()).isCollisionShapeFullBlock(client.level, climbExit.below())
			|| player.onGround() && start.equals(climbExit)) {
			stop(client);
			return false;
		}
		return steerTo(client, climbExit, null, climbExit);
	}

	private boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired,
	                         Direction run, int minStandY) {
		return approach(client, target, attempt, desired, run, minStandY, null);
	}

	private boolean approach(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired,
	                         Direction run, int minStandY, BlockPos exactStand) {
		var player = client.player;
		var start = player.blockPosition();
		int maxDrop = dropLimit(client);
		if (!target.equals(goal) || route != attempt || lowestStand != minStandY || exactRoute != (exactStand != null)) {
			exactRoute = exactStand != null;
			path.clear();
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
		if (continueClimb(client)) return true;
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
		if (destination != null) {
			while (start.equals(path.peek())) {
				pathOrigin = path.removeFirst();
			}
			if (start.equals(destination)) {
				if (player.position().distanceToSqr(Vec3.atBottomCenterOf(start)) < .08) {
					stop(client);
					return false;
				}
				return steerTo(client, target, run, start);
			}
			var step = path.peek();
			if (start.equals(pathOrigin) && step != null && !obstructed.contains(new Edge(start, step))
				&& (solidStand(client, step) || climbableFrom(client, step))) {
				return followPath(client, target, run, start);
			}
			// The world changed or the player left the planned corridor.
			path.clear();
			destination = null;
		}
		record RouteNode(BlockPos pos, int cost) {}
		var queue = new java.util.PriorityQueue<RouteNode>(java.util.Comparator.comparingInt(RouteNode::cost).thenComparing(RouteNode::pos));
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
			if (exactStand != null && pos.equals(exactStand)) {
				best = pos;
				break;
			}

			double cost = Vec3.atCenterOf(pos).distanceToSqr(preferred);
			double placementCost = distance + (pos.getY() < target.getY() ? 7.0 : 0)
				+ Math.abs(pos.getY() - target.getY()) * .5 + Math.sqrt(cost) * (.2 + attempt % 3 * .15);
			if (desired != null && placementCost < standScore) placementCost += stanceCost(client, pos, target, run);
			if (exactStand == null && pos.getY() >= minStandY && placementCost < standScore && !pos.equals(start) && !pos.equals(target)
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
					reachable = !sealsExit(client, pos, target, desired)
						&& (desired.getCollisionShape(client.level, target).isEmpty()
						|| !footprint.intersects(new net.minecraft.world.phys.AABB(target)))
						&& BuildPlacement.find(client, target, desired, feet,
							climbableFrom(client, pos)) != null;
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
			if (climbableFrom(client, pos)) {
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
					&& (scaffold(client, pos.below())
						|| client.level.getBlockState(pos.below()).isCollisionShapeFullBlock(client.level, pos.below()))) {
					previous.put(landing, pos);
					distances.put(landing, distance + 2);
					queue.add(new RouteNode(landing, distance + 2));
				}
			}
		}
		if (exactStand != null && !exactStand.equals(best)) best = null;
		else if (reachableStand != null) best = reachableStand;
		else if (desired != null) best = null;
		if (best == null || best.equals(start) && player.position().distanceToSqr(Vec3.atBottomCenterOf(best)) < .045) {
			stop(client);
			return false;
		}
		destination = best;
		path.clear();
		pathOrigin = start;
		for (var step = best; !step.equals(start); step = previous.get(step)) path.addFirst(step);
		if (path.isEmpty()) return steerTo(client, target, run, best);
		return followPath(client, target, run, start);
	}

	private boolean followPath(Minecraft client, BlockPos target, Direction run, BlockPos start) {
		var best = path.getFirst();
		if (climbableFrom(client, start) && best.atY(start.getY()).equals(start) && best.getY() > start.getY()) {
			climbWaypoint = path.removeFirst();
			while (!path.isEmpty() && path.peek().atY(start.getY()).equals(start)
				&& path.peek().getY() > climbWaypoint.getY()) climbWaypoint = path.removeFirst();
			var exit = path.peek();
			if (exit != null && exit.getY() == climbWaypoint.getY() && !climbable(client, exit)
				&& client.level.getBlockState(exit.below()).isCollisionShapeFullBlock(client.level, exit.below())) climbExit = exit;
			return continueClimb(client);
		}
		if (climbableFrom(client, start) && !climbable(client, best)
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
		// Track displacement across edge changes too. Alternating between two
		// waypoints otherwise resets the per-edge stall timer every tick.
		if (progressOrigin == null || player.position().distanceToSqr(progressOrigin) >= .36) {
			progressOrigin = player.position();
			stationaryTicks = 0;
		} else if (++stationaryTicks >= 28) {
			obstructed.add(new Edge(start, best));
			stop(client);
			return false;
		}
		var edge = new Edge(start, best);
		if (obstructed.contains(edge)) return false;
		double distance = player.position().distanceToSqr(Vec3.atBottomCenterOf(best));
		if (!edge.equals(movementEdge) || distance < movementDistance - .025) {
			movementEdge = edge;
			movementDistance = distance;
			movementTicks = 0;
		} else if (++movementTicks >= 16) {
			obstructed.add(edge);
			if (best.equals(climbWaypoint) && best.getY() > start.getY()) obstructed.add(new Edge(start, start.above()));
			stop(client);
			return true;
		}
		var delta = Vec3.atCenterOf(best).subtract(player.position());
		// Once centered over a climbable column, let friction settle the
		// player instead of reversing strafe each time they cross its center.
		if (best.equals(start) && climbableFrom(client, start)
			&& delta.horizontalDistanceSqr() <= .09) {
			stop(client);
			return false;
		}
		boolean vertical = best.getX() == start.getX() && best.getZ() == start.getZ() && best.getY() != start.getY();
		if (descent == null && vertical && climbableFrom(client, start)) {
			boolean up = best.getY() > start.getY();
			var controls = new java.util.LinkedHashSet<String>();
			if (up) controls.add("key.jump");
			if (!up && (scaffold(client, start) || scaffold(client, start.below()))) controls.add("key.sneak");
			drive(client, controls);
			moving = true;
			return true;
		}
		// Look along the build while side-stepping. Steering uses all eight
		// movement directions independently of the camera.
		var focus = Vec3.atCenterOf(target);
		boolean alongRun = run != null && best.getY() == start.getY() && best.distSqr(start) == 1;
		boolean climbingNow = climbableFrom(client, start);
		if (!climbingNow && climbExit == null && !alongRun
			&& focus.subtract(player.position()).horizontalDistanceSqr() > 1.4) aim(client, focus);
		double angleToStep = Math.atan2(delta.z, delta.x) - Math.PI / 2 - Math.toRadians(player.getYRot());
		double forward = Math.cos(angleToStep);
		double right = Math.sin(angleToStep);
		var controls = new java.util.LinkedHashSet<String>();
		if (steer(forward, client.options.keyUp.isDown())) controls.add("key.forward");
		if (steer(-forward, client.options.keyDown.isDown())) controls.add("key.back");
		if (steer(right, client.options.keyRight.isDown())) controls.add("key.right");
		if (steer(-right, client.options.keyLeft.isDown())) controls.add("key.left");
		boolean gapJump = best.getY() == start.getY() && best.distSqr(start) == 4
			&& delta.horizontalDistanceSqr() <= 4;
		boolean climbing = climbableFrom(client, start);
		boolean exiting = climbExit != null
			|| climbing && !climbable(client, best) && best.getY() == start.getY()
				&& !player.onGround() && player.getY() < best.getY() + .2;
		if (exiting || (best.getY() > start.getY() || gapJump) && (player.onGround() || climbing)) controls.add("key.jump");
		drive(client, controls);
		moving = true;
		return true;
	}

	boolean stepOntoFoothold(Minecraft client, BlockPos stand) {
		var feet = client.player.blockPosition();
		if (feet.getY() != stand.getY() || feet.distSqr(stand) > 1
			|| !clear(client, stand) || !clear(client, stand.above())) return false;
		return steerTo(client, stand, null, stand);
	}

	boolean solidStand(Minecraft client, BlockPos stand) {
		return clear(client, stand) && clear(client, stand.above())
			&& client.level.getBlockState(stand.below()).isCollisionShapeFullBlock(client.level, stand.below());
	}

	// Evaluate the stance after the proposed placement. A head-height wall
	// can close a shaft even when the floor has wire and cannot take a pillar.
	boolean sealsExit(Minecraft client, BlockPos feet, BlockPos target, net.minecraft.world.level.block.state.BlockState state) {
		int height = target.getY() - feet.getY();
		if (height < 0 || height > 2 || target.atY(feet.getY()).distSqr(feet) > 1
			|| state.getCollisionShape(client.level, target).isEmpty() || climbableFrom(client, feet)) return false;
		for (var side : Direction.Plane.HORIZONTAL) {
			var next = feet.relative(side);
			if (!next.equals(target) && !next.above().equals(target) && solidStand(client, next)) return false;
			if (target.equals(feet.above(2)) || !clear(client, feet.above(2))) continue;
			if (next.equals(target) && state.isCollisionShapeFullBlock(client.level, target)
				&& clear(client, next.above()) && clear(client, next.above(2))) return false;
			if (!next.above().equals(target) && !next.above(2).equals(target) && solidStand(client, next.above())) return false;
		}
		return true;
	}

	BlockPos pocketExit(Minecraft client, BlockPos feet, BlockPos toward) {
		// The player is already grounded here. A piston head can support them
		// even though its collision shape is not a full cube.
		if (!client.player.onGround() || !clear(client, feet) || !clear(client, feet.above())
			|| !clear(client, feet.above(2)) || !clear(client, feet.above(3))
			|| climbableFrom(client, feet)) return null;
		BlockPos best = null;
		for (var side : Direction.Plane.HORIZONTAL) {
			var adjacent = feet.relative(side);
			// If an ordinary walking or one-block jumping exit exists, use it.
			if (solidStand(client, adjacent) || solidStand(client, adjacent.above())) return null;
			var exit = adjacent.above(2);
			if (solidStand(client, exit) && (best == null || exit.distSqr(toward) < best.distSqr(toward))) best = exit;
		}
		return best;
	}

	boolean climbing(Minecraft client) {
		if (climbWaypoint != null || climbExit != null) return true;
		var feet = client.player.blockPosition();
		return moving && destination != null && destination.getY() > feet.getY() && climbableFrom(client, feet);
	}

	boolean settling(Minecraft client) {
		return moving && (travelTicks < 5 || departure.distanceToSqr(client.player.position()) < .24 && travelTicks < 15);
	}

	private boolean clear(Minecraft client, BlockPos pos) {
		var cell = new net.minecraft.world.phys.AABB(pos.getX(), pos.getY(), pos.getZ(), pos.getX() + 1, pos.getY() + 1, pos.getZ() + 1);
		for (var occupied : BlockPos.betweenClosed(pos.offset(-1, -1, -1), pos.offset(1, 1, 1))) {
			var state = client.level.getBlockState(occupied);
			if (occupied.equals(pos) && (state.is(Blocks.SCAFFOLDING) || state.is(Blocks.LADDER))) continue;
			if (occupied.equals(pos) && (!state.getFluidState().isEmpty() || state.is(Blocks.FIRE))) return false;
			var shape = state.getCollisionShape(client.level, occupied);
			if (shape.isEmpty()) continue;
			var worldShape = shape.move(occupied.getX(), occupied.getY(), occupied.getZ());
			for (var collision : worldShape.toAabbs()) if (cell.intersects(collision)) return false;
		}
		return true;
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

	static boolean climbableFrom(Minecraft client, BlockPos feet) {
		return climbable(client, feet) || climbable(client, feet.below()) || climbable(client, feet.above());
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
		input.automation(client, "autobuild-walk", heldControls, yawSpeed, pitchSpeed);
		return Math.abs(yawError) <= AIM_TOLERANCE && Math.abs(pitchError) <= AIM_TOLERANCE;
	}

	void stop(Minecraft client) {
		hold(client, false);
	}

	void hold(Minecraft client, boolean sneak) {
		if (client.options == null) return;
		moving = false;
		path.clear();
		climbExit = null;
		movementEdge = null;
		progressOrigin = null;
		climbWaypoint = null;
		descent = null;
		travelTicks = 0;
		destination = null;
		drive(client, sneak ? Set.of("key.sneak") : Set.of());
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
