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
