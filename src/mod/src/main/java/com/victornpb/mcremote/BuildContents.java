package com.victornpb.mcremote;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.resources.Identifier;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.ShulkerBoxBlock;
import net.minecraft.world.level.block.state.BlockState;

final class BuildContents {
	record Stack(BlockPos pos, int slot, Item item, int count) {}

	static List<Stack> read(int id, Map<BlockPos, BlockState> plan) throws ReflectiveOperationException {
		var manager = Class.forName("com.buildprint.schematic.SchematicManager");
		var loaded = manager.getMethod("get", int.class).invoke(null, id);
		var placement = loaded.getClass().getMethod("placement").invoke(loaded);
		var schematic = loaded.getClass().getMethod("schematic").invoke(loaded);
		var type = schematic.getClass();
		var transform = Class.forName("com.buildprint.schematic.compare.PlacementTransform").getMethod("worldPos",
			placement.getClass(), int.class, int.class, int.class, int.class, int.class, BlockPos.MutableBlockPos.class);
		var width = type.getMethod("width").invoke(schematic);
		var length = type.getMethod("length").invoke(schematic);
		var result = new ArrayList<Stack>();
		for (var entry : (List<?>) type.getMethod("blockEntities").invoke(schematic)) {
			var data = entry.getClass();
			var tag = (CompoundTag) data.getMethod("nbt").invoke(entry);
			if (tag == null || tag.getListOrEmpty("Items").isEmpty()) continue;
			var pos = new BlockPos.MutableBlockPos();
			transform.invoke(null, placement, data.getMethod("x").invoke(entry), data.getMethod("y").invoke(entry),
				data.getMethod("z").invoke(entry), width, length, pos);
			var state = plan.get(pos);
			if (state == null) continue;
			int capacity = capacity(state);
			if (capacity == 0) continue;
			for (var raw : tag.getListOrEmpty("Items")) {
				if (!(raw instanceof CompoundTag stack) || stack.contains("components") || stack.contains("tag")) continue;
				int slot = stack.getByteOr("Slot", (byte) -1);
				int count = stack.contains("count") ? stack.getIntOr("count", 0) : stack.getByteOr("Count", (byte) 0);
				var key = Identifier.tryParse(stack.getStringOr("id", ""));
				if (key == null || slot < 0 || slot >= capacity) continue;
				var item = BuiltInRegistries.ITEM.getValue(key);
				if (item == null || item == Items.AIR || count < 1 || count > item.getDefaultMaxStackSize()) continue;
				result.add(new Stack(pos.immutable(), slot, item, count));
			}
		}
		return result;
	}

	static int capacity(BlockState state) {
		if (state.is(Blocks.HOPPER)) return 5;
		if (state.is(Blocks.DROPPER) || state.is(Blocks.DISPENSER)) return 9;
		if (state.is(Blocks.BARREL) || state.getBlock() instanceof ChestBlock || state.getBlock() instanceof ShulkerBoxBlock) return 27;
		return 0;
	}
}
