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
	private int layerY = Integer.MIN_VALUE;
	private final JumpGuard jumps = new JumpGuard();

	// Jump height is temporary. Count a move only when the player lands on
	// a different block. Keep failed edges across replans and target changes.
	static final class JumpGuard {
		private final java.util.Map<Edge, Integer> failures = new java.util.HashMap<>();
		private Edge pending;
		private boolean airborne;
		private int groundedTicks;

		void takeoff(BlockPos from, BlockPos to) {
			if (pending != null) return;
			pending = new Edge(from, to);
			groundedTicks = 0;
			airborne = false;
		}

		void observe(BlockPos feet, boolean grounded) {
			if (pending == null) return;
			if (!grounded) {
				airborne = true;
				return;
			}
			if (!airborne && ++groundedTicks < 5) return;
			if (pending.from().equals(feet)) failures.merge(pending, 1, Integer::sum);
			else failures.remove(pending);
			pending = null;
		}

		boolean blocked(BlockPos from, BlockPos to) {
			return failures.getOrDefault(new Edge(from, to), 0) >= 2;
		}

		void reset() {
			pending = null;
			failures.clear();
		}
	}

	// Movement progress can be real even when build progress is zero. Track
	// whole trips across target changes, including a fall back down the shaft.
	static final class ClimbGuard {
		private final java.util.Map<BlockPos, Integer> falls = new java.util.HashMap<>();
		private BlockPos base;
		private int peak;
		private BlockPos climbing;
		private double highest;
		private int stagnant;

		// Independent of route lifetime. Repeatedly losing the waypoint at
		// the same lip must not restart the climb timeout.
		BlockPos climbingAt(BlockPos shaft, double y) {
			if (blocked(shaft)) return null;
			if (climbing == null || !climbing.equals(shaft.atY(0)) || y > highest + .12) {
				climbing = shaft.atY(0);
				highest = y;
				stagnant = 1;
			} else if (++stagnant >= 40) {
				falls.put(climbing, 2);
				base = null;
				return shaft;
			}
			return null;
		}

		BlockPos observe(BlockPos feet, boolean inColumn, boolean grounded) {
			if (base != null && (grounded || inColumn) && peak > base.getY() && feet.getY() <= base.getY()
				&& base.atY(feet.getY()).distSqr(feet) <= 36) {
				var failed = base;
				base = null;
				if (falls.merge(failed.atY(0), 1, Integer::sum) >= 2) return failed;
			}
			if (inColumn) {
				if (base == null || !base.atY(feet.getY()).equals(feet)) {
					base = feet;
					peak = feet.getY();
				}
				peak = Math.max(peak, feet.getY());
			}
			return null;
		}

		boolean blocked(BlockPos pos) { return falls.getOrDefault(pos.atY(0), 0) >= 2; }

		void reset() {
			falls.clear();
			climbing = null;
			base = null;
		}
	}

	private final ClimbGuard trips = new ClimbGuard();

	boolean failedColumn(BlockPos pos) { return trips.blocked(pos); }

	BlockPos observe(Minecraft client) {
		var player = client.player;
		clearance.clear();
		var feet = player.blockPosition();
		jumps.observe(feet, player.onGround());
		boolean inColumn = scaffold(client, feet) || scaffold(client, feet.below());
		if (inColumn && (climbWaypoint != null || climbExit != null || heldControls.contains("key.jump"))) {
			var stalled = trips.climbingAt(feet, player.getY());
			if (stalled != null) return stalled;
		}
		return trips.observe(feet, inColumn, player.onGround());
	}

	void changedWorld() {
		clearance.clear();
		jumps.reset();
		trips.reset();
		obstructed.clear();
	}

	static int stepCost(int fromY, int toY, int layerY) {
		if (layerY == Integer.MIN_VALUE) return 1 + Math.max(0, fromY - toY) * 3;
		int depth = Math.max(0, layerY - toY);
		if (toY > fromY) return 1;
		if (toY == fromY) return 1 + Math.min(5, depth);
		int drop = fromY - toY;
		return 1 + drop * 2 + (depth == 0 ? 0 : 10 + 4 * depth + 3 * drop);
	}

	void planRun(java.util.List<BlockPos> positions) {
		int nextLayer = positions.isEmpty() ? Integer.MIN_VALUE : positions.getFirst().getY();
		if (layerY != nextLayer) changedWorld();
		layerY = nextLayer;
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
	private int climbStall;
	private double climbHigh;
	private Edge climbEntry;
	// Collision shapes are sampled repeatedly while checking nearby exits.
	// Reuse them only within one client tick.
	private final java.util.Map<BlockPos, Boolean> clearance = new java.util.HashMap<>();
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

	// A dismount is a single step. If the player has fallen into the gap
	// beside a shaft, route back to its entrance before attempting a rise.
	static boolean validDismount(BlockPos feet, BlockPos landing, boolean insideColumn) {
		int rise = landing.getY() - feet.getY();
		return feet.atY(landing.getY()).distSqr(landing) <= 1 && rise >= -1
			&& (rise <= 1 || insideColumn);
	}

	// Service a committed climb before the builder rechecks placement or changes
	// targets. The route supplies both the height and the step onto the landing.
	boolean continueClimb(Minecraft client) {
		var player = client.player;
		var start = player.blockPosition();
		if (climbWaypoint != null || climbExit != null) {
			if (player.getY() > climbHigh + .08) {
				climbHigh = player.getY();
				climbStall = 0;
			} else if (++climbStall > 24) {
				// A bounce under a ceiling never raises the high-water mark.
				if (climbEntry != null) obstructed.add(climbEntry);
				if (climbExit != null) obstructed.add(new Edge(start, climbExit));
				stop(client);
				return false;
			}
		}
		if (climbWaypoint != null) {
			if (player.getY() >= climbWaypoint.getY() - .02) {
				pathOrigin = climbWaypoint;
				climbWaypoint = null;
				climbEntry = null;
				climbStall = 0;
				clearJump(client);
			} else if (start.getX() != climbWaypoint.getX() || start.getZ() != climbWaypoint.getZ()
				|| !climbableFrom(client, start)) {
				stop(client);
				return false;
			} else {
				return steerTo(client, climbWaypoint, null, climbWaypoint);
			}
		}
		if (climbExit == null) return false;
		if (!validDismount(start, climbExit, climbable(client, start))) {
			obstructed.add(new Edge(start, climbExit));
			stop(client);
			return false;
		}
		// If the player slips below the lip, regain height inside the column
		// before attempting to move horizontally against its wall.
		if (player.getY() < climbExit.getY() - .15 && scaffold(client, start)
			&& !start.atY(climbExit.getY()).equals(climbExit)) {
			if (failedColumn(start) || !clear(client, start.above(2))) {
				obstructed.add(new Edge(start, climbExit));
				stop(client);
				return false;
			}
			return steerTo(client, climbExit, null, start.above());
		}
		if (start.equals(climbExit) && !player.onGround()) {
			drive(client, Set.of());
			return true;
		}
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
		var result = search(client, target, attempt, desired, run, minStandY, exactStand, maxDrop);
		var best = result.stand();
		if (best == null || best.equals(start) && player.position().distanceToSqr(Vec3.atBottomCenterOf(best)) < .045) {
			stop(client);
			return false;
		}
		destination = best;
		path.clear();
		pathOrigin = start;
		path.addAll(result.steps());
		if (path.isEmpty()) return steerTo(client, target, run, best);
		return followPath(client, target, run, start);
	}

	private record Search(BlockPos stand, java.util.List<BlockPos> steps, int visited, int cost, boolean reachable) {}

	private Search search(Minecraft client, BlockPos target, int attempt, net.minecraft.world.level.block.state.BlockState desired,
	                      Direction run, int minStandY, BlockPos exactStand, int maxDrop) {
		var player = client.player;
		var start = player.blockPosition();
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
		var returnable = new java.util.HashMap<Edge, Boolean>();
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
			if (climbable(client, pos)) placementCost += 5;
			else if (scaffold(client, pos.below())) placementCost += 2;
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
			// Partial routes toward distant targets use the same elevation costs.
			double progressCost = Math.sqrt(cost) * 2 + distance;
			if (progressCost < score && !pos.equals(target) && !pos.equals(start)) {
				score = progressCost;
				best = pos;
			}
			if (climbableFrom(client, pos)) {
				for (var next : new BlockPos[]{pos.above(), pos.below()}) {
					if (obstructed.contains(new Edge(pos, next)) || jumps.blocked(pos, next)) continue;
					if (next.getY() > pos.getY() && failedColumn(pos)) continue;
					int verticalCost = distance + stepCost(pos.getY(), next.getY(), layerY);
					if (distances.getOrDefault(next, Integer.MAX_VALUE) <= verticalCost || !clear(client, next) || !clear(client, next.above())
					|| !(climbable(client, next) || climbable(client, next.below()))) continue;
					previous.put(next, pos);
					distances.put(next, verticalCost);
					queue.add(new RouteNode(next, distances.get(next)));
				}
			}
			for (var direction : net.minecraft.core.Direction.Plane.HORIZONTAL) {
				var adjacent = pos.relative(direction);
				for (int step = -1; step <= maxDrop; step++) {
					int dy = step == -1 ? 0 : step == 0 ? 1 : -step;
					var next = adjacent.offset(0, dy, 0);
					if (obstructed.contains(new Edge(pos, next)) || jumps.blocked(pos, next)) continue;
					if (dy > 0 && failedColumn(next) && scaffold(client, next)) continue;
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
					int nextCost = distance + stepCost(pos.getY(), next.getY(), layerY);
					// A survivable fall can still strand the player. Ordinary steps
					// have a reverse edge if the jump back has headroom.
					if (dy < 0 && layerY != Integer.MIN_VALUE && next.getY() < layerY
						&& (dy < -1 || !clear(client, next.above(2)))
						&& nextCost < distances.getOrDefault(next, Integer.MAX_VALUE)
						&& !canReturn(client, next, Math.min(layerY, pos.getY()), returnable)) break;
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
				int jumpCost = distance + 2 * stepCost(pos.getY(), landing.getY(), layerY) + 2;
				if (!climbableFrom(client, pos) && !obstructed.contains(new Edge(pos, landing)) && !jumps.blocked(pos, landing)
					&& distances.getOrDefault(landing, Integer.MAX_VALUE) > jumpCost && client.level.getBlockState(gap.below()).isAir()
					&& clear(client, pos.above(2)) && clear(client, gap.above(2)) && clear(client, landing.above(2))
					&& clear(client, gap) && clear(client, gap.above())
					&& client.level.getBlockState(landingBelow).isCollisionShapeFullBlock(client.level, landingBelow)
					&& clear(client, landing) && clear(client, landing.above())
					&& client.level.getBlockState(pos.below()).isCollisionShapeFullBlock(client.level, pos.below())) {
					previous.put(landing, pos);
					distances.put(landing, jumpCost);
					queue.add(new RouteNode(landing, jumpCost));
				}
			}
		}
		if (exactStand != null && !exactStand.equals(best)) best = null;
		else if (reachableStand != null) best = reachableStand;
		else if (desired != null) best = null;
		var steps = new java.util.ArrayList<BlockPos>();
		for (var step = best; step != null && !step.equals(start); step = previous.get(step)) steps.add(step);
		java.util.Collections.reverse(steps);
		return new Search(best, steps, previous.size(), best == null ? -1 : distances.get(best),
			best != null && (best.equals(reachableStand) || best.equals(exactStand)));
	}

	com.google.gson.JsonObject probe(Minecraft client, BlockPos target, net.minecraft.world.level.block.state.BlockState desired) {
		// Reuse the live search with isolated collision caches and no input driver.
		var copy = new BuildWalk(null);
		copy.layerY = layerY;
		copy.upcoming = upcoming;
		copy.obstructed.addAll(obstructed);
		copy.jumps.failures.putAll(jumps.failures);
		copy.trips.falls.putAll(trips.falls);
		var result = copy.search(client, target, 0, desired, null, Integer.MIN_VALUE,
			desired == null && client.level.getBlockState(target).isAir() ? target : null, dropLimit(client));
		return BuildDebug.object("stand", result.stand(), "path", result.steps(), "length", result.steps().size(),
			"cost", result.cost(), "visited", result.visited(), "reachable", result.reachable(),
			"solidStand", copy.solidStand(client, target), "climbable", climbableFrom(client, target),
			"sealed", desired != null && copy.sealsExit(client, client.player.blockPosition(), target, desired));
	}

	private static com.google.gson.JsonElement edge(Edge e) {
		return e == null ? null : BuildDebug.array(e.from(), e.to());
	}

	com.google.gson.JsonObject debug() {
		var rejected = new com.google.gson.JsonArray();
		obstructed.stream().limit(32).forEach(e -> rejected.add(edge(e)));
		var failed = new com.google.gson.JsonArray();
		jumps.failures.entrySet().stream().limit(32).forEach(e -> failed.add(BuildDebug.array(edge(e.getKey()), e.getValue())));
		var falls = new com.google.gson.JsonArray();
		trips.falls.entrySet().stream().limit(32).forEach(e -> falls.add(BuildDebug.array(e.getKey(), e.getValue())));
		return BuildDebug.object("moving", moving, "keys", heldControls, "goal", goal, "stand", destination,
			"origin", pathOrigin, "path", path, "length", path.size(), "exact", exactRoute, "attempt", route,
			"layerY", layerY == Integer.MIN_VALUE ? null : layerY, "minY", lowestStand == Integer.MIN_VALUE ? null : lowestStand,
			"edge", edge(movementEdge), "edgeTicks", movementTicks, "stationaryTicks", stationaryTicks,
			"travelTicks", travelTicks, "departure", departure, "descent", descent, "descentTicks", descentTicks,
			"entry", edge(climbEntry), "waypoint", climbWaypoint, "exit", climbExit, "climbHigh", climbHigh,
			"climbStall", climbStall, "obstructed", rejected, "jump", edge(jumps.pending), "jumpFailures", failed,
			"column", trips.base, "peak", trips.peak, "stagnant", trips.stagnant, "falls", falls,
			"yawSpeed", yawSpeed, "pitchSpeed", pitchSpeed);
	}

	Set<String> controls() { return heldControls; }
	BlockPos destination() { return destination; }

	private boolean followPath(Minecraft client, BlockPos target, Direction run, BlockPos start) {
		var best = path.getFirst();
		if (climbableFrom(client, start) && best.atY(start.getY()).equals(start) && best.getY() > start.getY()) {
			climbEntry = new Edge(start, best);
			climbHigh = client.player.getY();
			climbStall = 0;
			climbWaypoint = path.removeFirst();
			while (!path.isEmpty() && path.peek().atY(start.getY()).equals(start)
				&& path.peek().getY() > climbWaypoint.getY()) climbWaypoint = path.removeFirst();
			var exit = path.peek();
			if (exit != null && exit.getY() == climbWaypoint.getY() && exit.distSqr(climbWaypoint) == 1
				&& !climbable(client, exit)
				&& client.level.getBlockState(exit.below()).isCollisionShapeFullBlock(client.level, exit.below())) climbExit = exit;
			return continueClimb(client);
		}
		if (climbableFrom(client, start) && !climbable(client, best)
			&& best.getY() >= start.getY() && best.getY() <= start.getY() + 1
			&& best.atY(start.getY()).distSqr(start) == 1
			&& client.level.getBlockState(best.below()).isCollisionShapeFullBlock(client.level, best.below())) {
			climbHigh = client.player.getY();
			climbStall = 0;
			climbEntry = null;
			climbExit = best;
		}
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
		if (best.getY() > start.getY() + 1 && !climbable(client, start)
			|| obstructed.contains(edge) || jumps.blocked(start, best)
			|| best.equals(climbWaypoint) && jumps.blocked(start, start.above())) {
			stop(client);
			return false;
		}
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
			// Correct entry momentum before it carries us through the shaft.
			// Stop steering inside the center band so a climb stays vertical.
			if (scaffold(client, start) && delta.horizontalDistanceSqr() > .085)
				steerHorizontal(client, delta, controls);
			if (up) {
				controls.add("key.jump");
				if (player.onGround()) jumps.takeoff(start, start.above());
			}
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
		var controls = new java.util.LinkedHashSet<String>();
		steerHorizontal(client, delta, controls);
		boolean gapJump = best.getY() == start.getY() && best.distSqr(start) == 4
			&& delta.horizontalDistanceSqr() <= 4;
		boolean climbing = climbableFrom(client, start);
		boolean rise = player.getY() < best.getY() - .02;
		if ((rise || gapJump) && (player.onGround() || climbing)) {
			controls.add("key.jump");
			if (player.onGround()) jumps.takeoff(start, best);
		}
		drive(client, controls);
		moving = true;
		return true;
	}

	private static void steerHorizontal(Minecraft client, Vec3 delta, Set<String> controls) {
		double angle = Math.atan2(delta.z, delta.x) - Math.PI / 2 - Math.toRadians(client.player.getYRot());
		double forward = Math.cos(angle);
		double right = Math.sin(angle);
		if (steer(forward, client.options.keyUp.isDown())) controls.add("key.forward");
		if (steer(-forward, client.options.keyDown.isDown())) controls.add("key.back");
		if (steer(right, client.options.keyRight.isDown())) controls.add("key.right");
		if (steer(-right, client.options.keyLeft.isDown())) controls.add("key.left");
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

	// Search for a way back using moves the player can make without placing
	// or mining anything. A reachable neighbor alone may be another pit cell.
	static boolean escapeExists(BlockPos start, int requiredY,
			java.util.function.Predicate<BlockPos> clear, java.util.function.Predicate<BlockPos> floor,
			java.util.function.Predicate<BlockPos> climb) {
		var queue = new java.util.ArrayDeque<BlockPos>();
		var seen = new java.util.HashSet<BlockPos>();
		queue.add(start);
		seen.add(start);
		while (!queue.isEmpty() && seen.size() <= 128) {
			var feet = queue.removeFirst();
			if (!feet.equals(start) && feet.getY() >= requiredY
				&& (feet.getY() > start.getY() || feet.atY(start.getY()).distSqr(start) >= 9)) return true;
			boolean headroom = clear.test(feet.above(2));
			if (headroom && climb.test(feet) && seen.add(feet.above())) queue.addFirst(feet.above());
			for (var side : Direction.Plane.HORIZONTAL) {
				var next = feet.relative(side);
				if (!clear.test(next.above())) continue;
				if (clear.test(next)) {
					if (floor.test(next.below()) || climb.test(next) || climb.test(next.below())) {
						if (seen.add(next)) queue.addLast(next);
					} else if (clear.test(next.below()) && floor.test(next.below(2)) && seen.add(next.below())) {
						queue.addLast(next.below());
					}
				} else if (headroom && floor.test(next) && clear.test(next.above(2)) && seen.add(next.above())) {
					queue.addFirst(next.above());
				}
			}
		}
		return false;
	}

	private boolean canReturn(Minecraft client, BlockPos start, int height, java.util.Map<Edge, Boolean> cache) {
		return cache.computeIfAbsent(new Edge(start, start.atY(height)), key ->
			escapeExists(start, height, p -> clear(client, p),
				p -> client.level.getBlockState(p).isCollisionShapeFullBlock(client.level, p),
				p -> climbable(client, p)));
	}

	boolean sealsExit(Minecraft client, BlockPos feet, BlockPos target, net.minecraft.world.level.block.state.BlockState state) {
		int height = target.getY() - feet.getY();
		if (height < 0 || height > 3 || target.atY(feet.getY()).distSqr(feet) > 9
			|| state.getCollisionShape(client.level, target).isEmpty() || state.is(Blocks.SCAFFOLDING)) return false;
		// Evaluate the world after the click. Never assume there is room for a
		// pillar beneath the player, even if the current floor supports them.
		boolean full = state.isCollisionShapeFullBlock(client.level, target);
		if (scaffold(client, feet.below()) && scaffold(client, feet.below(2))) return false;
		java.util.function.Predicate<BlockPos> floor = p ->
			client.level.getBlockState(p).isCollisionShapeFullBlock(client.level, p);
		// Preserve an existing way up when already underneath the machine.
		// Starting on open ground below an unfinished floor is also legitimate.
		int escapeY = feet.getY();
		if (layerY > escapeY && escapeExists(feet, layerY, p -> clear(client, p), floor, p -> climbable(client, p)))
			escapeY = layerY;
		return !escapeExists(feet, escapeY, p -> !p.equals(target) && clear(client, p),
			p -> p.equals(target) ? full : floor.test(p),
			p -> !p.equals(target) && climbable(client, p));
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
		return clearance.computeIfAbsent(pos, cell -> cellClear(client, cell));
	}

	private boolean cellClear(Minecraft client, BlockPos pos) {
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
		climbEntry = null;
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
