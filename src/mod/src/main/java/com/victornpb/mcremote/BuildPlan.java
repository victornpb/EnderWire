package com.victornpb.mcremote;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.world.level.block.state.BlockState;

final class BuildPlan {
	static Map<BlockPos, BlockState> read(Minecraft client, java.util.List<BuildContents.Stack> contents, boolean only, boolean removeExtra) throws Exception {
		// Resolve the optional API only when a build is requested.
		var api = Class.forName("com.buildprint.api.BuildprintPlacements");
		var visible = api.getMethod("visible", int.class);
		var dimension = api.getMethod("dimension", int.class);
		var expected = api.getMethod("expectedIn", int.class, int.class, int.class, int.class);
		var inDimension = new java.util.ArrayList<Integer>();
		var shown = new java.util.ArrayList<Integer>();
		for (int candidate : (int[]) api.getMethod("ids").invoke(null)) {
			if (!client.level.dimension().identifier().toString().equals(dimension.invoke(null, candidate))) continue;
			inDimension.add(candidate);
			if ((boolean) visible.invoke(null, candidate)) shown.add(candidate);
		}
		// A single hidden placement is unambiguous. BuildPrint can leave its ghost hidden
		// while the placement remains loaded, so do not require a separate visibility toggle.
		var candidates = only ? inDimension : shown.isEmpty() && inDimension.size() == 1 ? inDimension : shown;
		Integer id = null;
		for (int candidate : candidates) {
			if (id != null) throw new IllegalStateException("Multiple BuildPrint placements. Show just one and omit 'only'.");
			id = candidate;
		}
		if (id == null) throw new IllegalStateException(only ? "No placement in this dimension." : "Show a placement or use 'only' for a single hidden placement.");
		int[] b = (int[]) api.getMethod("bounds", int.class).invoke(null, id);
		if ((b[3] - b[0] + 1L) * (b[4] - b[1] + 1L) * (b[5] - b[2] + 1L) > 500000)
			throw new IllegalStateException("Placement exceeds 500000 cells.");
		var blocks = client.level.registryAccess().lookupOrThrow(Registries.BLOCK);
		var palette = new HashMap<String, BlockState>();
		var plan = new LinkedHashMap<BlockPos, BlockState>();
		for (int y = b[1]; y <= b[4]; y++) {
			for (int z = b[2]; z <= b[5]; z++) {
				for (int x = b[0]; x <= b[3]; x++) {
					String spec = (String) expected.invoke(null, id, x, y, z);
					if (spec == null) continue;
					var state = palette.get(spec);
					if (state == null) {
						state = BlockStateParser.parseForBlock(blocks, spec, false).blockState();
						palette.put(spec, state);
					}
					var pos = new BlockPos(x, y, z);
					if (!state.isAir() || removeExtra && client.level.hasChunkAt(pos)
						&& !client.level.getBlockState(pos).isAir()) plan.put(pos, state);
				}
			}
		}
		if (plan.values().stream().allMatch(BlockState::isAir)) throw new IllegalStateException("Placement contains no blocks.");
		if (contents != null) contents.addAll(BuildContents.read(id, plan));
		return plan;
	}
}
