package com.victornpb.mcremote;

import java.nio.file.Path;
import net.minecraft.SharedConstants;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.RepeaterBlock;

public final class BuildPaletteTest {
	public static void main(String[] args) throws Exception {
		SharedConstants.tryDetectVersion();
		Bootstrap.bootStrap();
		if (!BuildWalk.survivable(4, 3, 1, 2) || BuildWalk.survivable(4, 3, 1, 1)
			|| BuildWalk.survivable(6, 3, 2, 6) || !BuildWalk.survivable(3, 3, 1, 1))
			throw new AssertionError("Fall damage must leave the player alive");
		var lowOutline = new net.minecraft.world.phys.AABB(0, 0, 0, 1, .125, 1);
		var topHit = BuildPlacement.facePoint(lowOutline, net.minecraft.core.Direction.UP, .5, .5);
		if (!lowOutline.contains(topHit) || topHit.y < .12)
			throw new AssertionError("Placement ray does not enter the top of a low outline");
		for (float angle : new float[]{-179, -82, -2, .1f, 4, 75, 179}) {
			float speed = 0;
			for (int i = 0; i < 40; i++) {
				speed = BuildWalk.turn(angle, speed, 10);
				if (Math.abs(speed) > 10 || Math.abs(speed) > Math.abs(angle) || speed * angle < 0)
					throw new AssertionError("Camera overshoot");
				angle -= speed;
			}
			if (angle != 0) throw new AssertionError("Camera never settled");
		}
		for (double projection : new double[]{.37, .4, .38, .41}) {
			if (BuildWalk.steer(projection, false) || !BuildWalk.steer(projection, true))
				throw new AssertionError("Steering toggled at a diagonal boundary");
		}
		checkLayerPlanner();
		checkRouteCommitment();
		checkMovingLayerRoutes();
		checkWalkCostsAndJumpGuard();
		checkClimbGuard();
		checkDismountAndStagnantClimb();
		checkDebugSnapshot();
		var repeater = Blocks.REPEATER.defaultBlockState();
		var delayed = repeater.setValue(RepeaterBlock.DELAY, 3);
		if (!BuildPlacement.placeable(repeater, delayed) || BuildPlacement.matches(repeater, delayed))
			throw new AssertionError("Repeater delay must require adjustment");
		if (BuildPlacement.placeable(repeater, repeater.setValue(RepeaterBlock.FACING, repeater.getValue(RepeaterBlock.FACING).getOpposite())))
			throw new AssertionError("Reversed repeater accepted");
		if (!BuildPlacement.matches(repeater, repeater.cycle(RepeaterBlock.POWERED)))
			throw new AssertionError("Transient power rejected");
		var straight = Blocks.END_STONE_BRICK_STAIRS.defaultBlockState();
		var corner = straight.cycle(net.minecraft.world.level.block.state.properties.BlockStateProperties.STAIRS_SHAPE);
		if (!BuildPlacement.awaitingStairShape(straight, corner) || BuildPlacement.matches(straight, corner))
			throw new AssertionError("A stair awaiting its neighbors must still require final shape verification");
		if (args.length == 0) return;
		var path = Path.of(args[0]);
		if (java.nio.file.Files.isDirectory(path)) {
			int failed = 0;
			try (var paths = java.nio.file.Files.list(path)) {
				for (var file : paths.filter(file -> file.toString().endsWith(".litematic")).toList()) {
					try {
						checkPalette(file);
					} catch (Exception | AssertionError error) {
						System.err.println("Unsupported " + file.getFileName() + " - " + error.getMessage());
						failed++;
					}
				}
			}
			if (failed > 0) throw new AssertionError(failed + " unsupported palettes");
		} else checkPalette(path);
	}

	private static void checkLayerPlanner() {
		var layout = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		var origin = net.minecraft.core.BlockPos.ZERO;
		var wire = Blocks.REDSTONE_WIRE.defaultBlockState();
		var stone = Blocks.STONE.defaultBlockState();
		for (int x = 0; x < 7; x++) layout.put(origin.offset(x, 0, 0), wire);
		var distraction = origin.offset(2, 0, 1);
		layout.put(distraction, stone);
		var planner = new BuildLayerPlanner();
		var pending = new java.util.LinkedHashSet<>(layout.keySet());
		java.util.function.Function<net.minecraft.core.BlockPos, BuildLayerPlanner.Candidate> inspect = pos ->
			new BuildLayerPlanner.Candidate(pos, layout.get(pos), BuildLayerPlanner.Access.DIRECT, Math.sqrt(pos.distSqr(origin)), true);
		var first = planner.select(pending, layout, inspect, 10);
		if (!first.equals(origin) || !planner.select(pending, layout, inspect, 10).equals(first))
			throw new AssertionError("A reachable row end must stay selected until placed");
		for (int x = 0; x < 7; x++) {
			var next = planner.select(pending, layout, inspect, 10);
			if (!next.equals(origin.offset(x, 0, 0))) throw new AssertionError("Continuous wire line was interrupted");
			pending.remove(next);
			planner.completed(next, Items.REDSTONE);
		}
		if (!planner.select(pending, layout, inspect, 10).equals(distraction))
			throw new AssertionError("Planner did not move on after completing the line");
		planner.reset();
		pending.add(origin);
		planner.failed(origin);
		if (!planner.select(pending, layout, inspect, 10).equals(distraction))
			throw new AssertionError("Broken placement must yield to another candidate");

		// Nearby material stays active even when another item can be placed
		// immediately and the next row requires walking across the group.
		var otherRow = origin.offset(9, 0, 0);
		layout.put(otherRow, wire);
		pending.clear();
		pending.add(distraction);
		pending.add(otherRow);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		var grouped = planner.select(pending, layout, pos -> new BuildLayerPlanner.Candidate(pos, layout.get(pos),
			pos.equals(otherRow) ? BuildLayerPlanner.Access.WALK : BuildLayerPlanner.Access.DIRECT,
			Math.sqrt(pos.distSqr(origin)), true), 10);
		if (!grouped.equals(otherRow)) throw new AssertionError("Nearby material was abandoned in favor of easier work");
		var feet = net.minecraft.world.phys.Vec3.ZERO;
		planner.samplePosition(feet);
		planner.samplePosition(feet.add(3, 0, 0));
		planner.samplePosition(feet);
		if (!planner.reachedWalkLimit(6)) throw new AssertionError("Walking limit must count path traveled, even on returning");
		planner.completed(otherRow, Items.REDSTONE);
		if (planner.reachedWalkLimit(6)) throw new AssertionError("Placing the next block must reset the walking limit");

		// Work occupied by the player is still part of the active material group.
		var occupied = origin.offset(1, 0, 0);
		var open = origin.offset(3, 0, 0);
		pending.clear();
		pending.add(open);
		pending.add(occupied);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		var stepClear = planner.select(pending, layout, pos -> new BuildLayerPlanner.Candidate(pos, layout.get(pos),
			pos.equals(occupied) ? BuildLayerPlanner.Access.STEP_CLEAR : BuildLayerPlanner.Access.DIRECT,
			Math.sqrt(pos.distSqr(origin)), true), 10);
		if (!occupied.equals(stepClear)) throw new AssertionError("Occupied work was put behind other blocks in the material group");

		var adjacentDirect = origin.offset(1, 0, 0);
		var distantStepClear = origin.offset(0, 0, 2);
		pending.clear();
		pending.add(distantStepClear);
		pending.add(adjacentDirect);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		var accessRace = planner.select(pending, layout, pos -> new BuildLayerPlanner.Candidate(pos, wire,
			pos.equals(distantStepClear) ? BuildLayerPlanner.Access.STEP_CLEAR : BuildLayerPlanner.Access.DIRECT,
			Math.sqrt(pos.distSqr(origin)), true), 10);
		if (!adjacentDirect.equals(accessRace))
			throw new AssertionError("Adjacent same-material work must precede a nonadjacent step-clear target");

		var deferredLocal = origin.offset(2, 0, 0);
		var adjacentSuccessor = origin.offset(1, 0, 0);
		var distantSameItem = origin.offset(9, 0, 0);
		pending.clear();
		pending.add(deferredLocal);
		pending.add(adjacentSuccessor);
		pending.add(distantSameItem);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		planner.failed(deferredLocal);
		planner.completed(adjacentSuccessor, Items.REDSTONE);
		var deferredChoice = planner.select(pending, layout, pos -> new BuildLayerPlanner.Candidate(pos, wire,
			BuildLayerPlanner.Access.DIRECT, Math.sqrt(pos.distSqr(adjacentSuccessor)), true), 10);
		if (!deferredLocal.equals(deferredChoice))
			throw new AssertionError("A deferred local direct gap must be retried before distant same-material work");

		pending.clear();
		pending.add(occupied);
		pending.add(distraction);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		planner.failed(occupied, true);
		if (!planner.select(pending, layout, inspect, 10).equals(occupied))
			throw new AssertionError("The material group must get one access retry before switching");
		planner.failed(occupied, true);
		if (!planner.select(pending, layout, inspect, 10).equals(distraction))
			throw new AssertionError("A second access failure must yield to available work");


		pending.clear();
		pending.add(occupied);
		pending.add(distraction);
		planner.reset();
		java.util.function.Function<net.minecraft.core.BlockPos, BuildLayerPlanner.Candidate> supply = pos ->
			new BuildLayerPlanner.Candidate(pos, layout.get(pos),
				pos.equals(occupied) ? BuildLayerPlanner.Access.WALK : BuildLayerPlanner.Access.DIRECT,
				Math.sqrt(pos.distSqr(origin)), pos.equals(occupied));
		if (!planner.select(pending, layout, supply, 10).equals(occupied))
			throw new AssertionError("A missing material must not start a supply trip before usable inventory work");
		planner.failed(occupied);
		if (!planner.select(pending, layout, supply, 10).equals(distraction))
			throw new AssertionError("The supply trip can begin when inventory work has no usable route");

		// A solid 7x7 layer should remain fully reachable through a serpentine route.
		var solid = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		var solidPending = new java.util.LinkedHashSet<net.minecraft.core.BlockPos>();
		for (int z = 0; z < 7; z++) for (int x = 0; x < 7; x++) {
			var pos = origin.offset(x, 0, z);
			solid.put(pos, stone);
			solidPending.add(pos);
		}
		planner.reset();
		var solidInspect = (java.util.function.Function<net.minecraft.core.BlockPos, BuildLayerPlanner.Candidate>) pos ->
			new BuildLayerPlanner.Candidate(pos, solid.get(pos), BuildLayerPlanner.Access.DIRECT,
				Math.sqrt(pos.distSqr(origin)), true);
		var solidRoute = new java.util.ArrayList<net.minecraft.core.BlockPos>();
		while (!solidPending.isEmpty()) {
			var selected = planner.select(solidPending, solid, solidInspect, 10);
			if (selected == null || solidInspect.apply(selected).access() != BuildLayerPlanner.Access.DIRECT)
				throw new AssertionError("Solid 7x7 serpentine layer must select direct work");
			solidPending.remove(selected);
			planner.completed(selected, Items.STONE);
			solidRoute.add(selected);
		}
		for (int z = 0; z < 7; z++) for (int step = 0; step < 7; step++) {
			int x = z % 2 == 0 ? step : 6 - step;
			if (!solidRoute.get(z * 7 + step).equals(origin.offset(x, 0, z)))
				throw new AssertionError("Solid 7x7 layer must reverse direction at each row end");
		}

		// Rejoin a branch across completed wire before starting a disconnected island.
		var island = origin.offset(0, 0, 2);
		layout.put(island, wire);
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		if (!planner.select(java.util.List.of(island, open), layout, inspect, 5, 3).equals(open))
			throw new AssertionError("The active patch should precede a disconnected island");
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		if (!planner.select(java.util.List.of(open, distraction), layout, inspect, 1, 3).equals(distraction))
			throw new AssertionError("The nearest direct placement should win outside grouping distance");
		planner.reset();
		planner.completed(origin, Items.REDSTONE);
		if (!planner.select(java.util.List.of(otherRow, distraction), layout, pos ->
			new BuildLayerPlanner.Candidate(pos, layout.get(pos), pos.equals(otherRow)
				? BuildLayerPlanner.Access.WALK : BuildLayerPlanner.Access.DIRECT, Math.sqrt(pos.distSqr(origin)), true),
			10, 3).equals(distraction)) throw new AssertionError("Walk budget must override a distant material match");

		var line = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		for (int x = 0; x < 50; x++) line.put(origin.offset(x, 0, 0), wire);
		line.put(distraction, stone);
		var remaining = new java.util.LinkedHashSet<>(line.keySet());
		planner.reset();
		for (int x = 0; x < 50; x++) {
			var feetAt = origin.offset(x, 0, 0);
			var next = planner.select(remaining, line, pos -> new BuildLayerPlanner.Candidate(pos, line.get(pos),
				pos.distSqr(feetAt) <= 9 ? BuildLayerPlanner.Access.DIRECT : BuildLayerPlanner.Access.WALK,
				Math.sqrt(pos.distSqr(feetAt)), true), 5, 3);
			if (!next.equals(feetAt)) throw new AssertionError("Productive long run interrupted at " + x);
			remaining.remove(next);
			planner.completed(next, Items.REDSTONE);
		}

		var chest = Blocks.CHEST.defaultBlockState();
		var left = chest.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,
			net.minecraft.world.level.block.state.properties.ChestType.LEFT);
		var right = chest.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,
			net.minecraft.world.level.block.state.properties.ChestType.RIGHT);
		var partner = BuildLayerPlanner.chestPartner(origin, left);
		layout.put(origin, left);
		layout.put(partner, right);
		pending.clear();
		pending.add(partner);
		pending.add(distraction);
		planner.reset();
		planner.completed(origin, Items.CHEST);
		if (BuildPlacement.placeable(chest, right) || !planner.select(pending, layout, inspect, 10).equals(partner))
			throw new AssertionError("A double chest must finish its pair and reject a second single");
	}

	private static void checkMovingLayerRoutes() {
		var planner = new BuildLayerPlanner();
		var origin = net.minecraft.core.BlockPos.ZERO;
		var lane = Blocks.STONE.defaultBlockState();
		var distraction = Blocks.DIRT.defaultBlockState();
		var plan = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		var pending = new java.util.LinkedHashSet<net.minecraft.core.BlockPos>();
		for (int z = 0; z < 7; z++) for (int x = 0; x < 7; x++) {
			var pos = origin.offset(x, 0, z);
			plan.put(pos, lane);
			pending.add(pos);
		}
		var distractions = java.util.List.of(origin.offset(1, 0, 1), origin.offset(5, 0, 3), origin.offset(1, 0, 5));
		for (var pos : distractions) plan.put(pos, distraction);
		pending.addAll(distractions);
		var player = new double[]{0.5, 0.5};
		var route = new java.util.ArrayList<net.minecraft.core.BlockPos>();
		java.util.function.Function<net.minecraft.core.BlockPos, BuildLayerPlanner.Candidate> inspect = pos -> {
			var state = plan.get(pos);
			double dx = pos.getX() + 0.5 - player[0];
			double dz = pos.getZ() + 0.5 - player[1];
			double distance = Math.hypot(dx, dz);
			var access = distance <= 4 ? BuildLayerPlanner.Access.DIRECT : BuildLayerPlanner.Access.WALK;
			return new BuildLayerPlanner.Candidate(pos, state, access, distance, true);
		};
		while (route.size() < 46) {
			var next = planner.select(pending, plan, inspect, 4, 4);
			if (next == null || plan.get(next) != lane)
				throw new AssertionError("Moving 7x7 route must prioritize the active stone lane over nearby distractions");
			var candidate = inspect.apply(next);
			if (candidate.access() == BuildLayerPlanner.Access.WALK && candidate.distance() <= 4)
				throw new AssertionError("Targets inside the direct radius must remain directly accessible");
			pending.remove(next);
			route.add(next);
			planner.completed(next, net.minecraft.world.item.Items.STONE);
			player[0] = next.getX() + 0.5;
			player[1] = next.getZ() + 0.5;
		}
		if (route.size() != 46) throw new AssertionError("Mixed 7x7 route must place all 46 lane blocks");
		while (!pending.isEmpty()) {
			var next = planner.select(pending, plan, inspect, 4, 4);
			if (plan.get(next) != distraction) throw new AssertionError("Distractions should remain after stone lanes finish");
			pending.remove(next);
			planner.completed(next, net.minecraft.world.item.Items.DIRT);
		}

		// Missing cells in a continuous run should not reset its direction or walking budget.
		planner.reset();
		var gapPlan = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		var gaps = new java.util.LinkedHashSet<net.minecraft.core.BlockPos>();
		for (int x : new int[]{0, 1, 3, 4, 6}) {
			var pos = origin.offset(x, 0, 0);
			gapPlan.put(pos, lane);
			gaps.add(pos);
		}
		planner.completed(origin, net.minecraft.world.item.Items.STONE);
		var gapInspect = (java.util.function.Function<net.minecraft.core.BlockPos, BuildLayerPlanner.Candidate>) pos ->
			new BuildLayerPlanner.Candidate(pos, lane, BuildLayerPlanner.Access.DIRECT,
				Math.abs(pos.getX()), true);
		while (!gaps.isEmpty()) {
			var next = planner.select(gaps, gapPlan, gapInspect, 4, 2);
			if (next == null || next.getZ() != 0 || next.getX() < 0 || next.getX() > 6)
				throw new AssertionError("Small gaps must not break a direct material run");
			gaps.remove(next);
			planner.completed(next, net.minecraft.world.item.Items.STONE);
		}
		planner.samplePosition(net.minecraft.world.phys.Vec3.ZERO);
		planner.samplePosition(new net.minecraft.world.phys.Vec3(1, 0, 0));
		if (planner.reachedWalkLimit(2)) throw new AssertionError("Walk budget must remain below its limit after one block of travel");
	}

	private static void checkRouteCommitment() {
		var origin = net.minecraft.core.BlockPos.ZERO;
		var wire = Blocks.REDSTONE_WIRE.defaultBlockState();
		var dirt = Blocks.DIRT.defaultBlockState();
		var line = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		var pending = new java.util.LinkedHashSet<net.minecraft.core.BlockPos>();
		for (int x = 0; x < 5; x++) {
			var pos = origin.offset(x, 0, 0);
			line.put(pos, wire);
			pending.add(pos);
		}
		var nearbyDirt = origin.offset(1, 0, 1);
		line.put(nearbyDirt, dirt);
		pending.add(nearbyDirt);
		var planner = new BuildLayerPlanner();
		var initial = planner.select(pending, line, pos -> new BuildLayerPlanner.Candidate(pos, line.get(pos),
			BuildLayerPlanner.Access.DIRECT, Math.sqrt(pos.distSqr(origin)), true), 5);
		var firstEnd = origin.offset(4, 0, 0);
		if (!initial.equals(firstEnd) || planner.preview().size() != 5)
			throw new AssertionError("A five-block line should compile a five-block committed route");
		pending.remove(initial);
		planner.completed(initial, Items.REDSTONE);
		var inspections = new int[1];
		var next = planner.select(pending, line, pos -> {
			inspections[0]++;
			return new BuildLayerPlanner.Candidate(pos, line.get(pos), BuildLayerPlanner.Access.DIRECT,
				Math.sqrt(pos.distSqr(origin)), true);
		}, 5);
		if (!next.equals(origin.offset(3, 0, 0)) || inspections[0] != 1)
			throw new AssertionError("A committed run should select its next block without rescanning candidates");
		planner.failed(next);
		if (!planner.preview().isEmpty()) throw new AssertionError("A failed run cell must invalidate the committed route");
	}

	private static void checkWalkCostsAndJumpGuard() {
		if (BuildWalk.stepCost(64, 64, 64) != 1 || BuildWalk.stepCost(65, 65, 64) != 1)
			throw new AssertionError("Level travel at or above the layer should cost one step");
		double shallowDrop = BuildWalk.stepCost(64, 63, 64);
		double deepDrop = BuildWalk.stepCost(64, 60, 64);
		if (shallowDrop <= 10 || deepDrop <= shallowDrop)
			throw new AssertionError("Drops below the layer should be expensive, with deeper drops costing more");
		if (BuildWalk.stepCost(60, 64, 64) >= shallowDrop)
			throw new AssertionError("Ascending to the target layer should cost less than dropping below it");

		var from = net.minecraft.core.BlockPos.ZERO;
		var to = from.east();
		var guard = new BuildWalk.JumpGuard();
		guard.takeoff(from, to);
		guard.observe(from.above(), false);
		guard.observe(from, true);
		guard.takeoff(from, to);
		guard.observe(from.above(), false);
		guard.observe(from, true);
		if (!guard.blocked(from, to))
			throw new AssertionError("Two failed airborne jumps returning to the launch block should block that edge");
		guard.reset();
		if (guard.blocked(from, to)) throw new AssertionError("Reset should clear blocked jump edges");
		guard.takeoff(from, to);
		guard.observe(from.above(), false);
		guard.observe(to, true);
		if (guard.blocked(from, to)) throw new AssertionError("A successful jump must not block its edge");

		var pit = new java.util.HashSet<net.minecraft.core.BlockPos>();
		for (int x = 0; x < 2; x++) for (int y = 0; y <= 2; y++) pit.add(from.offset(x, y, 0));
		java.util.function.Predicate<net.minecraft.core.BlockPos> pitClear = pit::contains;
		java.util.function.Predicate<net.minecraft.core.BlockPos> pitFloor = pos ->
			pos.equals(from.below()) || pos.equals(from.east().below());
		if (BuildWalk.escapeExists(from, 1, pitClear, pitFloor, pos -> false))
			throw new AssertionError("A closed two-cell pit should have no escape");
		if (!BuildWalk.escapeExists(from, 1, pitClear, pitFloor, pos -> pos.equals(from)))
			throw new AssertionError("A scaffold inside the pit should provide an escape");

		var stairStart = from;
		var stairLanding = from.east().above();
		var stairCells = new java.util.HashSet<net.minecraft.core.BlockPos>();
		stairCells.add(stairStart);
		stairCells.add(stairStart.above());
		stairCells.add(stairStart.east().above());
		stairCells.add(stairStart.east().above(2));
		java.util.function.Predicate<net.minecraft.core.BlockPos> stairFloor = pos ->
			pos.equals(stairStart.below()) || pos.equals(stairLanding.below());
		if (BuildWalk.escapeExists(stairStart, 1, stairCells::contains, stairFloor, pos -> false))
			throw new AssertionError("A staircase without jump headroom should not provide an escape");
		stairCells.add(stairStart.above(2));
		if (!BuildWalk.escapeExists(stairStart, 1, stairCells::contains, stairFloor, pos -> false))
			throw new AssertionError("A staircase with jump headroom should provide an escape");
	}

	private static void checkClimbGuard() {
		var guard = new BuildWalk.ClimbGuard();
		var shaft = net.minecraft.core.BlockPos.ZERO;
		var failedLanding = shaft.east();
		for (int attempt = 0; attempt < 2; attempt++) {
			for (int y = 0; y <= 4; y++) guard.observe(shaft.above(y), true, false);
			var failed = guard.observe(failedLanding, false, true);
			if (attempt == 0 && failed != null)
				throw new AssertionError("The first failed shaft climb should not be blocked");
			if (attempt == 1 && !shaft.equals(failed))
				throw new AssertionError("The second climb and drop should identify the failed shaft");
		}
		guard.reset();
		for (int y = 0; y <= 4; y++) guard.observe(shaft.above(y), true, false);
		if (guard.observe(shaft.east().above(4), false, true) != null)
			throw new AssertionError("Stepping out at the top of a shaft should count as success");
	}

	private static void checkDismountAndStagnantClimb() {
		var outside = new net.minecraft.core.BlockPos(0, -3, 1);
		var landing = new net.minecraft.core.BlockPos(0, 0, 2);
		if (BuildWalk.validDismount(outside, landing, false))
			throw new AssertionError("A multi-level outside dismount should be rejected");
		var inside = new net.minecraft.core.BlockPos(0, 0, 0);
		if (BuildWalk.validDismount(inside, landing, true))
			throw new AssertionError("A multi-level dismount across a gap should be rejected inside a column");
		if (!BuildWalk.validDismount(inside, inside.east(), false))
			throw new AssertionError("A one-block horizontal level dismount should be accepted");

		var guard = new BuildWalk.ClimbGuard();
		var shaft = net.minecraft.core.BlockPos.ZERO;
		net.minecraft.core.BlockPos stalled = null;
		for (int sample = 0; sample < 40; sample++) {
			double y = sample % 2 == 0 ? 0.1 : 0.2;
			stalled = guard.climbingAt(shaft, y);
		}
		if (stalled == null) throw new AssertionError("Oscillating stagnant climb samples should identify the shaft");
	}

	private static void checkDebugSnapshot() {
		var pos = BuildDebug.coordinates("-12,64,8");
		var planner = new BuildLayerPlanner();
		var state = Blocks.STONE.defaultBlockState();
		planner.select(java.util.List.of(pos), java.util.Map.of(pos, state),
			p -> new BuildLayerPlanner.Candidate(p, state, BuildLayerPlanner.Access.DIRECT, 1, true), 5);
		var walk = new BuildWalk(null);
		walk.planRun(planner.preview());
		var snapshot = BuildDebug.object("planner", planner.debug(), "walk", walk.debug(), "pos", pos, "expected", state);
		var parsed = com.google.gson.JsonParser.parseString(snapshot.toString()).getAsJsonObject();
		if (!parsed.getAsJsonObject("planner").getAsJsonArray("route").get(0).equals(parsed.get("pos"))
			|| parsed.getAsJsonObject("walk").get("layerY").getAsInt() != 64
			|| !planner.preview().equals(java.util.List.of(pos))) throw new AssertionError("Debug capture changed the route");
		for (String invalid : new String[]{"1,2", "1,2,3,4", "1,2049,2", "-2147483648,0,0"}) {
			try {
				BuildDebug.coordinates(invalid);
				throw new AssertionError("Accepted invalid probe coordinates");
			} catch (IllegalArgumentException expected) {}
		}
	}

	private static void checkPalette(Path path) throws Exception {
		var limit = NbtAccounter.create(128L * 1024 * 1024);
		CompoundTag root;
		try (var input = new java.io.DataInputStream(java.nio.file.Files.newInputStream(path))) {
			int magic = input.readUnsignedShort();
			if (magic == 0x1f8b) root = NbtIo.readCompressed(path, limit);
			else try (var raw = new java.io.DataInputStream(java.nio.file.Files.newInputStream(path))) {
				root = NbtIo.read(raw, limit);
			}
		}
		var regions = root.getCompoundOrEmpty("Regions");
		int checked = 0;
		for (String name : regions.keySet()) {
			for (var tag : regions.getCompoundOrEmpty(name).getListOrEmpty("BlockStatePalette")) {
				var entry = (CompoundTag) tag;
				var properties = entry.getCompoundOrEmpty("Properties");
				var spec = new java.util.StringJoiner(",", "[", "]").setEmptyValue("");
				for (String key : properties.keySet()) spec.add(key + "=" + properties.getStringOr(key, ""));
				var state = BlockStateParser.parseForBlock(BuiltInRegistries.BLOCK, entry.getStringOr("Name", "") + spec, false).blockState();
				if (!BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString().equals(entry.getStringOr("Name", "")))
					throw new AssertionError("Unknown block " + entry);
				if (!BuildPlacement.matches(state, state) || !BuildPlacement.placeable(state, state))
					throw new AssertionError("Rejected " + state);
				if (!state.isAir() && BuildPlacement.material(state) == Items.AIR && !BuildPlacement.generated(state))
					throw new AssertionError("Missing item for " + state);
				checked++;
			}
		}
		if (checked == 0) throw new AssertionError("Empty palette");
		System.out.println("Checked " + checked + " palette entries in " + path.getFileName());
	}
}
