package com.victornpb.mcremote;

import java.util.ArrayDeque;
import java.util.List;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.phys.Vec3;

final class BuildLayerPlanner {
	enum Access { DIRECT, STEP_CLEAR, WALK, SUPPORT }

	record Candidate(BlockPos pos, BlockState state, Access access, double distance, boolean inInventory) {
		Item item() { return BuildPlacement.material(state); }
	}

	record Selection(Candidate candidate, String reason) {}

	// The front of the route stays committed through movement, inventory
	// swaps and click prediction. Only a world observation consumes it.
	private final ArrayDeque<BlockPos> route = new ArrayDeque<>();
	private final Set<BlockPos> deferred = new HashSet<>();
	private final Set<BlockPos> retryAccess = new HashSet<>();
	private final Set<BlockPos> retried = new HashSet<>();
	private Selection selection;
	private BlockPos previous;
	private Item material;
	private Vec3 lastPosition;
	private double walked;
	private boolean limitWalk, recovered;
	private double plannedRadius, plannedWalk;

	com.google.gson.JsonObject debug() {
		var c = selection == null ? null : selection.candidate();
		return BuildDebug.object("route", route, "length", route.size(), "previous", previous, "material", material,
			"direction", direction(), "anchor", anchorSide(), "walked", walked, "limitWalk", limitWalk,
			"radius", plannedRadius, "budget", plannedWalk, "recovered", recovered, "deferred", deferred,
			"retryAccess", retryAccess, "retried", retried, "selection", c == null ? null : BuildDebug.object(
				"pos", c.pos(), "access", c.access(), "distance", c.distance(), "available", c.inInventory(),
				"item", c.item(), "reason", selection.reason()));
	}

	void reset() {
		route.clear();
		deferred.clear();
		retryAccess.clear();
		retried.clear();
		selection = null;
		previous = null;
		material = null;
		lastPosition = null;
		walked = 0;
		limitWalk = recovered = false;
	}

	void completed(BlockPos pos, Item item) {
		if (pos.equals(route.peek())) route.remove();
		else route.clear();
		deferred.remove(pos);
		retryAccess.remove(pos);
		retried.clear();
		previous = pos;
		material = item;
		selection = null;
		walked = 0;
		limitWalk = recovered = false;
	}

	void failed(BlockPos pos) { failed(pos, false); }

	void failed(BlockPos pos, boolean accessFailure) {
		if (accessFailure && deferred.add(pos)) retryAccess.add(pos);
		else {
			deferred.add(pos);
			retryAccess.remove(pos);
			retried.add(pos);
		}
		route.clear();
		selection = null;
		limitWalk = false;
	}

	void samplePosition(Vec3 position) {
		if (previous != null && lastPosition != null)
			walked += position.subtract(lastPosition).horizontalDistance();
		lastPosition = position;
	}

	boolean reachedWalkLimit(double maxWalk) { return limitWalk && walked >= maxWalk; }

	boolean startAccessRecovery() {
		if (recovered) return false;
		recovered = true;
		limitWalk = false;
		return true;
	}

	boolean retryAdjacent(BlockPos pos, Item item, int attempts) {
		return attempts == 1 && pos.equals(route.peek()) && material == item
			&& previous != null && previous.distSqr(pos) == 1;
	}

	Selection selection() { return selection; }
	List<BlockPos> preview() { return route.stream().limit(6).toList(); }
	int remainingInRun() { return route.size(); }

	Direction anchorSide() {
		return previous == null || route.isEmpty() ? null : heading(route.peek(), previous);
	}

	Direction direction() {
		var it = route.iterator();
		if (!it.hasNext()) return null;
		var first = it.next();
		if (it.hasNext()) return heading(first, it.next());
		return previous == null ? null : heading(previous, first);
	}

	private static Direction heading(BlockPos from, BlockPos to) {
		for (var side : Direction.Plane.HORIZONTAL)
			if (from.relative(side).equals(to)) return side;
		return null;
	}

	private BlockPos commit(Candidate next, String reason) {
		selection = new Selection(next, reason);
		return next.pos();
	}

	BlockPos select(Collection<BlockPos> remaining, Map<BlockPos, BlockState> plan,
	                Function<BlockPos, Candidate> inspect, double radius) {
		return select(remaining, plan, inspect, radius, radius);
	}

	BlockPos select(Collection<BlockPos> remaining, Map<BlockPos, BlockState> plan,
	                Function<BlockPos, Candidate> inspect, double radius, double maxWalk) {
		if (radius != plannedRadius || maxWalk != plannedWalk) {
			plannedRadius = radius;
			plannedWalk = maxWalk;
			route.clear();
			selection = null;
		}
		if (!route.isEmpty() && remaining.contains(route.peek())) {
			if (selection != null) return route.peek();
			// Repair a hole as soon as a newly placed neighbor makes it usable.
			// Resume the saved route if the detour still leaves us adjacent.
			for (var side : Direction.Plane.HORIZONTAL) {
				var pos = previous.relative(side);
				if (!deferred.contains(pos) || retried.contains(pos) || !remaining.contains(pos)) continue;
				var gap = inspect.apply(pos);
				if (gap.item() == material && gap.inInventory() && gap.access() == Access.DIRECT) {
					retried.add(pos);
					if (route.peek().distSqr(pos) > 2) route.clear();
					route.addFirst(pos);
					return commit(gap, "Fill the newly supported gap");
				}
			}
			var next = inspect.apply(route.peek());
			// A span can acquire a new anchor as each preceding block lands.
			// Recheck only the head instead of raycasting the entire layer.
			if (next.inInventory() && next.access() != Access.SUPPORT && next.item() == material
				&& (next.access() == Access.DIRECT || maxWalk > 0 && next.distance() <= 5 + maxWalk)) {
				limitWalk = next.access() == Access.WALK && remaining.size() > route.size();
				return commit(next, "Continue the planned patch");
			}
		}
		route.clear();
		selection = null;
		var work = new HashMap<BlockPos, Candidate>();
		for (var pos : remaining) {
			if (!deferred.contains(pos)) work.put(pos, inspect.apply(pos));
			else if (previous != null && !retried.contains(pos) && pos.distSqr(previous) <= 4) {
				var gap = inspect.apply(pos);
				if (gap.inInventory() && (gap.access() == Access.DIRECT || retryAccess.contains(pos))) {
					retried.add(pos);
					work.put(pos, gap);
				}
			}
		}
		if (work.isEmpty()) {
			deferred.clear();
			retryAccess.clear();
			retried.clear();
			for (var pos : remaining) work.put(pos, inspect.apply(pos));
		}

		var partner = previous == null ? null : chestPartner(previous, plan.get(previous));
		if (partner != null && work.containsKey(partner) && work.get(partner).inInventory()) {
			route.add(partner);
			return commit(work.get(partner), "Finish the matching half of the double chest");
		}

		// Budget means additional empty travel compared to the nearest job.
		// A distant site remains eligible when there is no closer work.
		double nearest = work.values().stream().filter(c -> c.access() != Access.SUPPORT)
			.mapToDouble(BuildLayerPlanner::travel).min().orElse(Double.POSITIVE_INFINITY);
		double budget = nearest + maxWalk;
		boolean stocked = work.values().stream().anyMatch(c -> c.inInventory() && travel(c) <= budget
			&& c.access() != Access.SUPPORT);
		var starts = work.values().stream().filter(c -> travel(c) <= budget)
			.filter(c -> !stocked || c.inInventory() && c.access() != Access.SUPPORT).toList();
		var connected = connectedToPrevious(plan, radius);
		var winner = starts.stream().min(Comparator
			.comparingInt((Candidate c) -> priority(c, connected, radius))
			.thenComparingDouble(c -> entryCost(c, work))
			.thenComparing(Candidate::pos)).orElseThrow();

		limitWalk = winner.item() == material && starts.stream().anyMatch(c -> c.item() != material);
		compileRoute(winner, work);
		String reason = deferred.contains(winner.pos()) ? "Close a gap after nearby progress"
			: winner.access() == Access.SUPPORT ? "Establish access to the next patch"
			: winner.item() == material ? "Continue the local material group"
			: "Start a nearby patch";
		return commit(winner, reason);
	}

	private static double travel(Candidate c) {
		return switch (c.access()) {
			case DIRECT -> 0;
			case STEP_CLEAR -> 1;
			case WALK -> Math.max(1, c.distance() - 3);
			case SUPPORT -> Double.POSITIVE_INFINITY;
		};
	}

	private int priority(Candidate c, Set<BlockPos> connected, double radius) {
		if (c.access() == Access.SUPPORT) return 5;
		if (previous == null || c.item() != material || c.pos().distSqr(previous) > radius * radius) return 4;
		if (c.pos().distSqr(previous) == 1) return 0;
		if (deferred.contains(c.pos())) return 1;
		return connected.contains(c.pos()) ? 2 : 3;
	}

	private Set<BlockPos> connectedToPrevious(Map<BlockPos, BlockState> plan, double radius) {
		if (previous == null) return Set.of();
		var seen = new HashSet<BlockPos>();
		var queue = new ArrayDeque<BlockPos>();
		queue.add(previous);
		seen.add(previous);
		while (!queue.isEmpty()) {
			var pos = queue.remove();
			for (var side : Direction.Plane.HORIZONTAL) {
				var next = pos.relative(side);
				if (next.distSqr(previous) > radius * radius || seen.contains(next)) continue;
				var state = plan.get(next);
				if (state != null && BuildPlacement.material(state) == material) {
					seen.add(next);
					queue.add(next);
				}
			}
		}
		return seen;
	}

	private static boolean matches(Map<BlockPos, Candidate> work, BlockPos pos, Item item) {
		var c = work.get(pos);
		return c != null && c.item() == item;
	}

	// Prefer a productive edge over an isolated click or an interior start.
	// Limit the lookahead so a distant giant floor cannot dominate local work.
	private static double entryCost(Candidate c, Map<BlockPos, Candidate> work) {
		if (c.access() == Access.SUPPORT) return c.distance();
		double cost = travel(c) + c.distance() * .15;
		int edges = 0, longest = 0;
		boolean towardPlayer = false;
		for (var side : Direction.Plane.HORIZONTAL) {
			if (matches(work, c.pos().relative(side.getOpposite()), c.item())) continue;
			int length = 0;
			for (var p = c.pos().relative(side); length < 6 && matches(work, p, c.item()); p = p.relative(side)) length++;
			if (length > 0) {
				edges++;
				if (c.distance() <= 4 && work.get(c.pos().relative(side)).distance() < c.distance())
					towardPlayer = true;
			}
			longest = Math.max(longest, length);
		}
		return cost - longest * .24 - edges * .45 - (towardPlayer ? .65 : 0);
	}

	// Compile an ordered path through the unfinished footprint. At a row end
	// cross one lane and reverse, preserving the original axis on broad floors.
	// A disconnected jump always goes back through the travel comparison.
	private void compileRoute(Candidate start, Map<BlockPos, Candidate> work) {
		var pos = start.pos();
		var item = start.item();
		Direction run = null;
		while (true) {
			route.add(pos);
			var current = work.remove(pos);
			if (chestPartner(pos, current.state()) != null || !start.inInventory()) break;
			if (run != null && matches(work, pos.relative(run), item)) {
				pos = pos.relative(run);
				continue;
			}
			BlockPos turn = null;
			if (run != null) {
				for (var side : Direction.Plane.HORIZONTAL) {
					if (side.getAxis() == run.getAxis()) continue;
					var edge = pos.relative(side);
					if (matches(work, edge, item) && matches(work, edge.relative(run.getOpposite()), item)) {
						turn = edge;
						break;
					}
				}
			}
			if (turn != null) {
				pos = turn;
				run = run.getOpposite();
				continue;
			}
			run = null;
			int longest = 0;
			double approach = Double.POSITIVE_INFINITY;
			for (var side : Direction.Plane.HORIZONTAL) {
				int length = 0;
				for (var p = pos.relative(side); matches(work, p, item); p = p.relative(side)) length++;
				if (length == 0) continue;
				double distance = work.get(pos.relative(side)).distance();
				if (length > longest || length == longest && distance < approach) {
					run = side;
					longest = length;
					approach = distance;
				}
			}
			if (run == null) break;
			pos = pos.relative(run);
		}
	}

	static boolean isSurface(Map<BlockPos, BlockState> plan, BlockPos center, Item item) {
		int sameMaterial = 0;
		for (int x = -1; x <= 1; x++) {
			for (int z = -1; z <= 1; z++) {
				var state = plan.get(center.offset(x, 0, z));
				if (state != null && BuildPlacement.material(state) == item && ++sameMaterial >= 4) return true;
			}
		}
		return false;
	}

	static BlockPos chestPartner(BlockPos pos, BlockState state) {
		return state != null && state.getBlock() instanceof ChestBlock && state.getValue(ChestBlock.TYPE) != ChestType.SINGLE
			? pos.relative(ChestBlock.getConnectedDirection(state)) : null;
	}
}
