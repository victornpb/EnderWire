package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.item.context.BlockPlaceContext;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

final class BuildPlacement {
	static Item material(BlockState state) {
		if (state.is(Blocks.WATER) || state.is(Blocks.BUBBLE_COLUMN)) return Items.WATER_BUCKET;
		if (state.is(Blocks.LAVA)) return Items.LAVA_BUCKET;
		if (state.is(Blocks.KELP_PLANT)) return Items.KELP;
		if (state.is(Blocks.ATTACHED_MELON_STEM)) return Items.MELON_SEEDS;
		if (state.is(Blocks.ATTACHED_PUMPKIN_STEM)) return Items.PUMPKIN_SEEDS;
		return state.getBlock().asItem();
	}

	static boolean generated(BlockState state) {
		return state.is(Blocks.PISTON_HEAD) || state.is(Blocks.MOVING_PISTON)
			|| state.is(Blocks.FIRE) || state.is(Blocks.SOUL_FIRE) || state.is(Blocks.NETHER_PORTAL)
			|| (state.is(Blocks.WATER) || state.is(Blocks.LAVA)) && state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.LEVEL) != 0;
	}

	private static final java.lang.reflect.Method PLACEMENT = placementMethod();

	private static java.lang.reflect.Method placementMethod() {
		try {
			var method = BlockItem.class.getDeclaredMethod("getPlacementState", BlockPlaceContext.class);
			method.setAccessible(true);
			return method;
		} catch (ReflectiveOperationException error) {
			throw new IllegalStateException(error);
		}
	}

	static boolean predicts(BlockPlaceContext context, BlockState desired) {
		if (!(context.getItemInHand().getItem() instanceof BlockItem item)) return false;
		try {
			var state = (BlockState) PLACEMENT.invoke(item, context);
			return state != null && placeable(state, desired);
		} catch (ReflectiveOperationException error) {
			throw new IllegalStateException(error.getCause());
		}
	}

	static BlockHitResult find(Minecraft client, BlockPos pos, BlockState desired, Vec3 eye) {
		var player = client.player;
		for (Direction face : Direction.values()) {
			BlockPos neighbor = pos.relative(face);
			if (client.level.getBlockState(neighbor).canBeReplaced()) continue;
			for (double offset : new double[]{0, -.39, .39, .5}) {
				Vec3 point = Vec3.atCenterOf(neighbor);
				if (offset != .5) {
					point = point.lerp(Vec3.atCenterOf(pos), .499);
					point = face.getAxis().isVertical() ? point.add(offset, 0, 0) : point.add(0, offset, 0);
				}
				Vec3 ray = point.subtract(eye);
				if (ray.length() > player.blockInteractionRange() + 1) continue;
				var hit = client.level.clip(new ClipContext(eye, point, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
				if (hit.getType() != HitResult.Type.BLOCK || !hit.getBlockPos().equals(neighbor)
					|| hit.getDirection() != face.getOpposite() || eye.distanceTo(hit.getLocation()) > player.blockInteractionRange() - .05) continue;
				if (desired.is(Blocks.WATER) || desired.is(Blocks.LAVA) || desired.is(Blocks.BUBBLE_COLUMN)) return hit;
				float yaw = (float)(Math.toDegrees(Math.atan2(ray.z, ray.x)) - 90);
				var context = new BlockPlaceContext(player, InteractionHand.MAIN_HAND, player.getMainHandItem(), hit) {
					@Override public Direction getHorizontalDirection() { return Direction.fromYRot(yaw); }
					@Override public float getRotation() { return yaw; }
					@Override public Direction getNearestLookingDirection() { return Direction.getApproximateNearest(ray); }
					@Override public Direction[] getNearestLookingDirections() {
						Direction[] directions = Direction.values();
						java.util.Arrays.sort(directions, java.util.Comparator.comparingDouble(d ->
							d == face ? -Double.MAX_VALUE : -(ray.x * d.getStepX() + ray.y * d.getStepY() + ray.z * d.getStepZ())));
						return directions;
					}
					@Override public boolean isSecondaryUseActive() { return !desired.is(Blocks.CHEST); }
				};
				if (!context.getClickedPos().equals(pos) || !context.canPlace()) continue;
				if (predicts(context, desired)) return hit;
			}
		}
		return null;
	}

	// Some settings require additional clicks or an adjacent block after placement.
	static boolean placeable(BlockState actual, BlockState desired) {
		if (desired.is(Blocks.KELP_PLANT) && actual.is(Blocks.KELP)
			|| desired.is(Blocks.ATTACHED_MELON_STEM) && actual.is(Blocks.MELON_STEM)
			|| desired.is(Blocks.ATTACHED_PUMPKIN_STEM) && actual.is(Blocks.PUMPKIN_STEM)) return true;
		if (actual.getBlock() != desired.getBlock()) return false;
		for (var property : desired.getProperties()) {
			if (actual.getValue(property).equals(desired.getValue(property))) continue;
			switch (property.getName()) {
				case "delay", "mode", "note", "waterlogged", "open" -> { continue; }
				case "type" -> {
					if (desired.is(Blocks.CHEST) && actual.getValue(net.minecraft.world.level.block.ChestBlock.TYPE)
						== net.minecraft.world.level.block.state.properties.ChestType.SINGLE) continue;
				}
			}
			if (!dynamic(desired, property.getName())) return false;
		}
		return true;
	}

	private static boolean dynamic(BlockState desired, String name) {
		return switch (name) {
			case "powered", "lit", "triggered", "age", "power", "enabled", "extended", "locked", "occupied", "stage" -> true;
			case "north", "south", "east", "west", "up" -> desired.is(Blocks.REDSTONE_WIRE) || desired.is(Blocks.IRON_BARS) || desired.is(Blocks.GLASS_PANE);
			default -> false;
		};
	}

	static boolean matches(BlockState actual, BlockState desired) {
		if (actual.getBlock() != desired.getBlock()) return false;
		for (var property : desired.getProperties()) {
			if (dynamic(desired, property.getName())) continue;
			if (!actual.getValue(property).equals(desired.getValue(property))) return false;
		}
		return true;
	}
}
