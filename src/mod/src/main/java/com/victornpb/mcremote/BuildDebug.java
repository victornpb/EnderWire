package com.victornpb.mcremote;

import com.google.gson.*;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;

// Explicit projection: never serialize a client, entity, inventory stack or block entity.
final class BuildDebug {
	static JsonObject object(Object... fields) {
		var out = new JsonObject();
		for (int i = 0; i < fields.length; i += 2) {
			if (fields[i+1] != null) out.add((String) fields[i], value(fields[i+1]));
		}
		return out;
	}

	static JsonArray array(Object... values) {
		var out = new JsonArray();
		for (var v : values) out.add(value(v));
		return out;
	}

	static JsonElement value(Object v) {
		if (v == null) return JsonNull.INSTANCE;
		if (v instanceof JsonElement j) return j.deepCopy();
		if (v instanceof Number n) return new JsonPrimitive(n);
		if (v instanceof Boolean b) return new JsonPrimitive(b);
		if (v instanceof BlockPos p) return array(p.getX(), p.getY(), p.getZ());
		if (v instanceof Vec3 p) return array(p.x, p.y, p.z);
		if (v instanceof Item i) return new JsonPrimitive(BuiltInRegistries.ITEM.getKey(i).toString());
		if (v instanceof BlockHitResult h) return object("type", h.getType(), "block", h.getBlockPos(),
			"face", h.getDirection(), "point", h.getLocation());
		if (v instanceof Collection<?> list) {
			var out = new JsonArray();
			list.stream().limit(64).forEach(entry -> out.add(value(entry)));
			return out;
		}
		if (v instanceof Enum<?> || v instanceof String || v instanceof BlockState) return new JsonPrimitive(v.toString());
		throw new IllegalArgumentException("Unexpected debug field type");
	}

	static BlockPos coordinates(String text) {
		var parts = text.split(",", -1);
		if (parts.length != 3) throw new IllegalArgumentException("Expected x,y,z");
		var p = new BlockPos(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]), Integer.parseInt(parts[2]));
		if (Math.abs((long)p.getX()) > 30000000 || Math.abs((long)p.getZ()) > 30000000 || Math.abs((long)p.getY()) > 2048)
			throw new IllegalArgumentException("Coordinates out of range");
		return p;
	}

	static JsonObject player(Minecraft client, boolean inventory) {
		var p = client.player;
		var hand = p.getMainHandItem();
		var data = object("position", p.position(), "feet", p.blockPosition(), "eye", p.getEyePosition(),
			"velocity", p.getDeltaMovement(), "yaw", p.getYRot(), "pitch", p.getXRot(), "ground", p.onGround(),
			"horizontalCollision", p.horizontalCollision, "verticalCollision", p.verticalCollision,
			"pose", p.getPose(), "climbing", p.onClimbable(), "water", p.isInWater(), "flying", p.getAbilities().flying,
			"health", p.getHealth(), "reach", p.blockInteractionRange(), "slot", p.getInventory().getSelectedSlot(),
			"hand", hand.getItem(), "count", hand.getCount(), "hit", client.hitResult instanceof BlockHitResult h ? h : null,
			"screen", client.gui.screen() == null ? null : client.gui.screen().getClass().getSimpleName());
		if (inventory) {
			var slots = new JsonArray();
			for (int i = 0; i < 36; i++) {
				var stack = p.getInventory().getItem(i);
				if (!stack.isEmpty()) slots.add(array(i, stack.getItem(), stack.getCount(), stack.getDamageValue()));
			}
			data.add("inventory", slots);
		}
		return data;
	}

	static JsonObject region(Minecraft client, BlockPos center, int radius, Map<BlockPos, BlockState> plan) {
		var palette = new LinkedHashMap<BlockState, Integer>();
		var cells = new JsonArray();
		var world = client.level;
		for (var pos : BlockPos.betweenClosed(center.offset(-radius,-radius,-radius), center.offset(radius,radius,radius))) {
			var actual = world.hasChunkAt(pos) ? world.getBlockState(pos) : null;
			var desired = plan.get(pos);
			if (actual != null && actual.isAir() && desired == null) continue;
			cells.add(array(pos.getX(), pos.getY(), pos.getZ(),
				actual == null ? null : palette.computeIfAbsent(actual, k -> palette.size()),
				desired == null ? null : palette.computeIfAbsent(desired, k -> palette.size())));
		}
		var states = new JsonArray();
		palette.keySet().forEach(state -> states.add(state.toString()));
		var result = object("center", center, "radius", radius);
		result.add("palette", states);
		result.add("cells", cells);
		return result;
	}
}
