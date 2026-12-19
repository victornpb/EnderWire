package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Pose;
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

	static boolean predictsAt(BlockPlaceContext context, BlockPos pos, BlockState desired) {
		if (!(context.getItemInHand().getItem() instanceof BlockItem item) || !context.canPlace()) return false;
		var placement = item.updatePlacementContext(context);
		return placement != null && placement.getClickedPos().equals(pos) && predicts(placement, desired);
	}

	record Placement(BlockHitResult hit, boolean sneak) {}

	static Placement find(Minecraft client, BlockPos pos, BlockState desired, Vec3 feet, boolean onScaffold) {
		boolean sneak = false;
		var player = client.player;
		var eye = feet.add(0, player.getEyeHeight(sneak ? Pose.CROUCHING : Pose.STANDING), 0);
		var hit = findHit(client, pos, desired, eye, sneak, onScaffold);
		if (hit == null && !sneak && !onScaffold) {
			sneak = true;
			hit = findHit(client, pos, desired, feet.add(0, player.getEyeHeight(Pose.CROUCHING), 0), true, false);
		}
		return hit == null ? null : new Placement(hit, sneak);
	}

	static boolean standingAnchor(BlockState state) {
		Class<?> type = state.getBlock().getClass();
		return type == net.minecraft.world.level.block.Block.class
			|| type == net.minecraft.world.level.block.StairBlock.class
			|| type == net.minecraft.world.level.block.SlabBlock.class
			|| type == net.minecraft.world.level.block.RotatedPillarBlock.class
			|| type == net.minecraft.world.level.block.WallBlock.class
			|| state.is(Blocks.SCAFFOLDING);
	}

	private static BlockHitResult findHit(Minecraft client, BlockPos pos, BlockState desired, Vec3 eye, boolean sneak, boolean onScaffold) {
		var player = client.player;
		var stack = material(desired).getDefaultInstance();
		if (!sneak && desired.is(Blocks.SCAFFOLDING) && client.level.getBlockState(pos.below()).is(Blocks.SCAFFOLDING)) {
			// Right-clicking the side extends the same column upward from below.
			for (int depth = 1; depth <= 7 && client.level.getBlockState(pos.below(depth)).is(Blocks.SCAFFOLDING); depth++) {
				var base = pos.below(depth);
				var center = Vec3.atCenterOf(base);
				if (eye.distanceTo(center) > player.blockInteractionRange()) continue;
				var hit = client.level.clip(new ClipContext(eye, center, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
				if (hit.getType() != HitResult.Type.BLOCK || !hit.getBlockPos().equals(base) || hit.getDirection().getAxis().isVertical()) continue;
				var context = new BlockPlaceContext(player, InteractionHand.MAIN_HAND, stack, hit) {
					@Override public boolean isSecondaryUseActive() { return false; }
				};
				if (predictsAt(context, pos, desired)) return hit;
			}
		}
		for (Direction face : Direction.values()) {
			BlockPos neighbor = pos.relative(face);
			var support = client.level.getBlockState(neighbor);
			// A standing interaction would open the anchor's menu and pause placement.
			if (support.canBeReplaced() || !sneak && (!standingAnchor(support) && !onScaffold
				|| support.getMenuProvider(client.level, neighbor) != null)) continue;
			var side = face.getOpposite();
			var origin = Vec3.atLowerCornerOf(neighbor);
			for (var box : support.getShape(client.level, neighbor).toAabbs()) {
				for (double across : FACE_SAMPLES) {
					for (double along : FACE_SAMPLES) {
						var point = facePoint(box, side, across, along).add(origin);
						Vec3 ray = point.subtract(eye);
						if (ray.length() > player.blockInteractionRange() + 1) continue;
						var hit = client.level.clip(new ClipContext(eye, point, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
						if (hit.getType() != HitResult.Type.BLOCK || !hit.getBlockPos().equals(neighbor)
							|| hit.getDirection() != face.getOpposite() || eye.distanceTo(hit.getLocation()) > player.blockInteractionRange() - .05) continue;
						if (desired.is(Blocks.WATER) || desired.is(Blocks.LAVA) || desired.is(Blocks.BUBBLE_COLUMN)) return hit;
						float yaw = (float)(Math.toDegrees(Math.atan2(ray.z, ray.x)) - 90);
						var context = new BlockPlaceContext(player, InteractionHand.MAIN_HAND, stack, hit) {
							@Override public Direction getHorizontalDirection() { return Direction.fromYRot(yaw); }
							@Override public float getRotation() { return yaw; }
							@Override public Direction getNearestLookingDirection() { return Direction.getApproximateNearest(ray); }
							@Override public Direction[] getNearestLookingDirections() {
								Direction[] directions = Direction.values();
								java.util.Arrays.sort(directions, java.util.Comparator.comparingDouble(d ->
									d == face ? -Double.MAX_VALUE : -(ray.x * d.getStepX() + ray.y * d.getStepY() + ray.z * d.getStepZ())));
								return directions;
							}
							@Override public boolean isSecondaryUseActive() { return sneak; }
						};
						if (predictsAt(context, pos, desired)) return hit;
					}
				}
			}
		}
		return null;
	}



	/** Finds a reachable outline hit on the block, including exposed parts of hollow shapes. */
	static BlockHitResult miningHit(Minecraft client, BlockPos pos, Vec3 eye) {
		var player = client.player;
		var state = client.level.getBlockState(pos);
		var shape = state.getShape(client.level, pos);
		if (shape.isEmpty()) return null;
		var center = Vec3.atCenterOf(pos);
		if (eye.distanceTo(center) <= player.blockInteractionRange()) {
			var hit = client.level.clip(new ClipContext(eye, center, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
			if (hit.getType() == HitResult.Type.BLOCK && hit.getBlockPos().equals(pos)
				&& eye.distanceTo(hit.getLocation()) <= player.blockInteractionRange()) return hit;
		}
		var origin = Vec3.atLowerCornerOf(pos);
		for (var box : shape.toAabbs()) {
			for (Direction face : Direction.values()) {
				for (double across : FACE_SAMPLES) for (double along : FACE_SAMPLES) {
					var point = facePoint(box, face, across, along).add(origin);
					if (eye.distanceTo(point) > player.blockInteractionRange() + 1) continue;
					var hit = client.level.clip(new ClipContext(eye, point, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
					if (hit.getType() == HitResult.Type.BLOCK && hit.getBlockPos().equals(pos)
						&& hit.getDirection() == face && eye.distanceTo(hit.getLocation()) <= player.blockInteractionRange()) return hit;
				}
			}
		}
		return null;
	}

	private static final double[] FACE_SAMPLES = {.5, .2, .8};

	static Vec3 facePoint(net.minecraft.world.phys.AABB box, Direction side, double across, double along) {
		double x = box.minX + (box.maxX - box.minX) * across;
		double y = box.minY + (box.maxY - box.minY) * along;
		double z = box.minZ + (box.maxZ - box.minZ) * across;
		// End just inside the shape so the clip records the entry face.
		return switch (side) {
			case DOWN -> new Vec3(x, box.minY + .001, box.minZ + (box.maxZ - box.minZ) * along);
			case UP -> new Vec3(x, box.maxY - .001, box.minZ + (box.maxZ - box.minZ) * along);
			case NORTH -> new Vec3(x, y, box.minZ + .001);
			case SOUTH -> new Vec3(x, y, box.maxZ - .001);
			case WEST -> new Vec3(box.minX + .001, y, z);
			case EAST -> new Vec3(box.maxX - .001, y, z);
		};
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
			case "bottom", "distance" -> desired.is(Blocks.SCAFFOLDING);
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
