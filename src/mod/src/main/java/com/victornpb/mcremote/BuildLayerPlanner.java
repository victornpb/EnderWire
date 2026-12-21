package com.victornpb.mcremote;

import java.util.ArrayDeque;
import java.util.ArrayList;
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

	private final Set<BlockPos> deferred = new HashSet<>();
	private final Set<BlockPos> accessDeferred = new HashSet<>();
	private final Set<BlockPos> checkedBeforeCollection = new HashSet<>();
	private BlockPos target;
	private Selection selection;
	private BlockPos previous;
	private Direction direction;
	private Item material;
	private Vec3 lastPosition;
	private double walked;
	private boolean limitWalk;
	private boolean recoveredSincePlacement;

	void reset() {
		deferred.clear();
		accessDeferred.clear();
		checkedBeforeCollection.clear();
		target = previous = null;
		selection = null;
		direction = null;
		material = null;
		lastPosition = null;
		walked = 0;
		limitWalk = false;
		recoveredSincePlacement = false;
	}

	void completed(BlockPos pos, Item item) {
		previous = pos;
		material = item;
		target = null;
		walked = 0;
		limitWalk = false;
		recoveredSincePlacement = false;
		deferred.remove(pos);
		accessDeferred.remove(pos);
		checkedBeforeCollection.clear();
	}

	void failed(BlockPos pos) {
		failed(pos, false);
	}

	void failed(BlockPos pos, boolean accessFailure) {
		if (!deferred.add(pos) || !accessFailure) checkedBeforeCollection.add(pos);
		if (accessFailure) accessDeferred.add(pos);
		else accessDeferred.remove(pos);
		target = null;
		direction = null;
		limitWalk = false;
	}

	void samplePosition(Vec3 position) {
		if (previous != null && lastPosition != null)
			walked += position.subtract(lastPosition).horizontalDistance();
		lastPosition = position;
	}

	boolean reachedWalkLimit(double maxWalk) {
		return limitWalk && walked >= maxWalk;
	}

	boolean startAccessRecovery() {
		if (recoveredSincePlacement) return false;
		recoveredSincePlacement = true;
		limitWalk = false;
		return true;
	}

	boolean retryAdjacent(BlockPos pos, Item item, int attempts) {
		return attempts == 1 && pos.equals(target) && material == item
			&& previous != null && previous.distSqr(pos) == 1;
	}

	Direction direction() { return direction; }
	Selection selection() { return selection; }

	private BlockPos choose(Candidate candidate, String reason) {
		selection = new Selection(candidate, reason);
		return target = candidate.pos();
	}

	BlockPos select(Collection<BlockPos> remaining, Map<BlockPos, BlockState> plan,
	                Function<BlockPos, Candidate> inspect, double radius) {
		return select(remaining, plan, inspect, radius, radius);
	}

	BlockPos select(Collection<BlockPos> remaining, Map<BlockPos, BlockState> plan,
	                Function<BlockPos, Candidate> inspect, double radius, double maxWalk) {
		if (target != null && remaining.contains(target)) return target;
		var candidates = new HashMap<BlockPos, Candidate>();
		for (var pos : remaining) {
			if (!deferred.contains(pos)) candidates.put(pos, inspect.apply(pos));
			else if (previous != null && previous.distSqr(pos) <= 4 && !checkedBeforeCollection.contains(pos)) {
				// New neighboring blocks can provide a face that was missing on the last attempt.
				var retry = inspect.apply(pos);
				if (retry.access() == Access.DIRECT && retry.inInventory()) candidates.put(pos, retry);
			}
		}
		if (candidates.isEmpty()) {
			// Give every pending target an attempt before repeating a failed one.
			deferred.clear();
			for (var pos : remaining) candidates.put(pos, inspect.apply(pos));
		}
		// Compare materials only within the current work area. Access describes
		// whether a placement has an anchor, not how far the player must walk.
		double nearestWork = candidates.values().stream().filter(candidate -> candidate.access() != Access.SUPPORT)
			.mapToDouble(Candidate::distance).min().orElse(Double.POSITIVE_INFINITY);
		double localDistance = nearestWork + maxWalk;
		// A visible face costs no walking, regardless of its distance from the player.
		java.util.function.Predicate<Candidate> local = c -> c.access() == Access.DIRECT || c.distance() <= localDistance;
		boolean inventoryWork = candidates.values().stream().anyMatch(candidate ->
			canUseInventory(candidate) && local.test(candidate));
		boolean collectionCandidate = candidates.values().stream().anyMatch(candidate -> !candidate.inInventory()
			&& candidate.access() != Access.SUPPORT);
		if (!inventoryWork && collectionCandidate) {
			// Earlier route failures may no longer apply from the current stance.
			for (var pos : remaining) {
				if (!deferred.contains(pos) || checkedBeforeCollection.contains(pos)) continue;
				var candidate = inspect.apply(pos);
				if (candidate.inInventory() && candidate.access() == Access.DIRECT
					&& local.test(candidate)) {
					candidates.put(pos, candidate);
					inventoryWork = true;
				}
			}
		}
		final boolean useInventoryFirst = inventoryWork;

		if (previous != null) {
			limitWalk = candidates.values().stream().anyMatch(candidate ->
				candidate.item() != material && (!useInventoryFirst || candidate.inInventory()) && candidate.access() != Access.SUPPORT
					&& local.test(candidate));
			var partner = chestPartner(previous, plan.get(previous));
			if (partner != null && candidates.containsKey(partner)
				&& (!useInventoryFirst || candidates.get(partner).inInventory())) {
				limitWalk = false;
				direction = null;
				return choose(candidates.get(partner), "Finish the matching half of the double chest");
			}
			if (direction != null) {
				var next = candidates.get(previous.relative(direction));
				if (next != null && next.item() == material && next.access() != Access.SUPPORT
					&& local.test(next)
					&& (!useInventoryFirst || next.inInventory()))
					return choose(next, "Continue the straight run");
			}
		}

		var priorRun = direction;
		direction = null;
		var choices = new ArrayList<>(candidates.values().stream()
			.filter(candidate -> local.test(candidate))
			.filter(candidate -> !useInventoryFirst || canUseInventory(candidate)).toList());
		choices.sort(Comparator.comparing(Candidate::access).thenComparingDouble(Candidate::distance)
			.thenComparing(Candidate::pos));
		var nearest = choices.getFirst();
		var accessible = choices.stream().filter(candidate -> candidate.access() != Access.SUPPORT).toList();
		// Keep the unfinished patch together, including branches left behind at
		// a junction. Only cross a gap when the grouping and walk budgets allow it.
		var nearby = accessible.stream().filter(candidate -> material == candidate.item() && previous != null
			&& candidate.pos().distSqr(previous) <= radius * radius).toList();
		var group = activePatch(nearby, plan, radius);
		if (group.isEmpty() && previous != null && !recoveredSincePlacement && nearest.item() != material) {
			// A fall can leave an entire layer temporarily inaccessible. Let the
			// active group try its access fallback once before equipping a different item.
			var retry = remaining.stream().filter(accessDeferred::contains).filter(pos -> !checkedBeforeCollection.contains(pos)).map(inspect)
				.filter(candidate -> candidate.item() == material && candidate.pos().distSqr(previous) <= radius * radius
					&& local.test(candidate))
				.filter(Candidate::inInventory)
				.min(Comparator.comparing(Candidate::access).thenComparingDouble(Candidate::distance)
					.thenComparing(Candidate::pos));
			if (retry.isPresent() && startAccessRecovery()) {
				return choose(retry.get(), "Retry access before switching materials");
			}
		}
		// Turn once into the next lane, then reverse along the original axis.
		if (priorRun != null) {
			for (var edge : group) {
				if (edge.pos().distSqr(previous) != 1 || edge.pos().equals(previous.relative(priorRun.getOpposite()))) continue;
				var reverse = priorRun.getOpposite();
				if (sameMaterial(candidates.get(edge.pos().relative(reverse)), material)) {
					direction = reverse;
					return choose(edge, "Turn into the next row and sweep back");
				}
			}
		}
		var adjacent = group.stream().filter(candidate -> candidate.pos().distSqr(previous) == 1).findFirst();
		var start = adjacent.orElseGet(() -> group.isEmpty() ? nearest : group.getFirst());
		var endpoints = adjacent.isPresent() ? java.util.List.of(start)
			: group.isEmpty() ? accessible : group;
		int longest = 1;
		boolean chosenFacesPlayer = false;
		var chosen = start;
		for (var endpoint : endpoints) {
			if (endpoint.item() != start.item() || endpoint.pos().distSqr(start.pos()) > radius * radius
				|| endpoint.access() != start.access() || endpoint.access() != Access.DIRECT && endpoint.distance() > start.distance() + 2) continue;
			for (var step : Direction.Plane.HORIZONTAL) {
				// Try either end of a straight span, never start in its middle if
				// an end is available within the walking allowance.
				if (sameMaterial(candidates.get(endpoint.pos().relative(step.getOpposite())), endpoint.item())) continue;
				int length = 1;
				for (var pos = endpoint.pos().relative(step); sameMaterial(candidates.get(pos), endpoint.item()); pos = pos.relative(step))
					length++;
				var second = candidates.get(endpoint.pos().relative(step));
				boolean facesPlayer = second != null && second.distance() < endpoint.distance();
				if (length > longest || length == longest && length > 1
					&& endpoint.access() == chosen.access() && facesPlayer && !chosenFacesPlayer
					&& endpoint.distance() <= start.distance() + 4) {
					longest = length;
					chosenFacesPlayer = facesPlayer;
					chosen = endpoint;
					direction = step;
				}
			}
		}
		if (direction == null) {
			// A surface can start from its only anchor in the middle of a span.
			for (var step : Direction.Plane.HORIZONTAL) {
				int length = 1;
				for (var pos = chosen.pos().relative(step); sameMaterial(candidates.get(pos), chosen.item()); pos = pos.relative(step))
					length++;
				if (length > longest) {
					longest = length;
					direction = step;
				}
			}
		}
		limitWalk &= chosen.item() == material;
		String reason;
		if (!chosen.inInventory() && !useInventoryFirst) reason = "No reachable queued work uses materials already in inventory";
		else if (checkedBeforeCollection.contains(chosen.pos()) || deferred.contains(chosen.pos()))
			reason = "A previously deferred block can be placed from here now";
		else if (chosen.access() == Access.STEP_CLEAR) reason = "Step clear and place the block in the current material group";
		else if (adjacent.isPresent()) reason = "Continue with an adjacent block of the same material";
		else if (!group.isEmpty()) reason = "Keep working with the current material";
		else if (chosen.access() == Access.SUPPORT) reason = "Try to find or create access";
		else if (direction != null) reason = "Start a continuous run from this end";
		else if (useInventoryFirst && collectionCandidate) reason = "Use available materials before starting a supply trip";
		else reason = "Choose nearby work with the best available access";
		return choose(chosen, reason);
	}

	private java.util.List<Candidate> activePatch(java.util.List<Candidate> nearby,
			Map<BlockPos, BlockState> plan, double radius) {
		if (nearby.size() < 2 || nearby.stream().anyMatch(c -> c.pos().distSqr(previous) == 1)) return nearby;
		// Completed cells still connect branches. Limit the search to the local
		// area so a large floor never requires a full flood fill per placement.
		var connected = new HashSet<BlockPos>();
		var frontier = new ArrayDeque<BlockPos>();
		frontier.add(previous);
		connected.add(previous);
		while (!frontier.isEmpty()) {
			var cell = frontier.removeFirst();
			for (var side : Direction.Plane.HORIZONTAL) {
				var next = cell.relative(side);
				if (next.distSqr(previous) > radius * radius || connected.contains(next)) continue;
				var state = plan.get(next);
				if (state == null || BuildPlacement.material(state) != material) continue;
				connected.add(next);
				frontier.addLast(next);
			}
		}
		var patch = nearby.stream().filter(c -> connected.contains(c.pos())).toList();
		return patch.isEmpty() ? nearby : patch;
	}

	private static boolean sameMaterial(Candidate candidate, Item item) {
		return candidate != null && candidate.item() == item;
	}

	private static boolean canUseInventory(Candidate candidate) {
		return candidate.inInventory() && candidate.access() != Access.SUPPORT;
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
