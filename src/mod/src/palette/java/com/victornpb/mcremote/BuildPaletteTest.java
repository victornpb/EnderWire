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
		var layout = new java.util.LinkedHashMap<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState>();
		for (int z = 0; z < 8; z++) {
			for (int x : new int[]{0, 1, 10, 11}) {
				layout.put(new net.minecraft.core.BlockPos(x, 0, z), (x == 0 || x == 11 ? Blocks.STONE : Blocks.GLASS).defaultBlockState());
			}
		}
		var queue = new java.util.ArrayDeque<>(layout.keySet());
		BuildRows.order(queue, layout, net.minecraft.core.BlockPos.ZERO, pos -> true);
		for (int x : new int[]{0, 1, 10, 11}) {
			for (int z = 0; z < 8; z++) {
				var next = queue.remove();
				if (next.getX() != x || next.getZ() != (x == 0 || x == 10 ? z : 7 - z))
					throw new AssertionError("Unexpected row traversal at " + next);
			}
		}
		if (!queue.isEmpty()) throw new AssertionError("Duplicate positions");
		// Check translated and irregular footprints, including disconnected islands.
		var random = new java.util.Random(51);
		for (int trial = 0; trial < 40; trial++) {
			layout.clear();
			for (int x = -11; x <= 12; x++) {
				for (int z = -9; z < 9; z++) {
					if (random.nextInt(3) == 0) continue;
					layout.put(new net.minecraft.core.BlockPos(x, trial, z), (random.nextBoolean() ? Blocks.OAK_PLANKS : Blocks.STONE).defaultBlockState());
				}
			}
			queue.addAll(layout.keySet());
			BuildRows.order(queue, layout, new net.minecraft.core.BlockPos(-15, trial, 7), pos -> pos.getX() % 2 == 0);
			if (queue.size() != layout.size() || !new java.util.HashSet<>(queue).equals(layout.keySet()))
				throw new AssertionError("Lost or duplicated a position");
			queue.clear();
		}
		var repeater = Blocks.REPEATER.defaultBlockState();
		var delayed = repeater.setValue(RepeaterBlock.DELAY, 3);
		if (!BuildPlacement.placeable(repeater, delayed) || BuildPlacement.matches(repeater, delayed))
			throw new AssertionError("Repeater delay must require adjustment");
		if (BuildPlacement.placeable(repeater, repeater.setValue(RepeaterBlock.FACING, repeater.getValue(RepeaterBlock.FACING).getOpposite())))
			throw new AssertionError("Reversed repeater accepted");
		if (!BuildPlacement.matches(repeater, repeater.cycle(RepeaterBlock.POWERED)))
			throw new AssertionError("Transient power rejected");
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
