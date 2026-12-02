package com.victornpb.mcremote;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Set;

final class RemoteInput {
	private final Set<String> held = new LinkedHashSet<>();
	private final LinkedHashMap<String, Long> sequences = new LinkedHashMap<>();
	private String owner = "";
	private long expiresAt;

	void update(Minecraft client, String controller, long sequence, Set<String> requested, int leaseMs, double yaw, double pitch) {
		if (sequence <= sequences.getOrDefault(controller, -1L)) throw new IllegalArgumentException("Outdated input update");
		if (!held.isEmpty() && System.nanoTime() < expiresAt && !owner.equals(controller)) throw new IllegalArgumentException("Another controller is holding game input");
		if (client.gui.screen() != null && (!requested.isEmpty() || yaw != 0 || pitch != 0)) throw new IllegalArgumentException("Resume the game and close its menus before controlling the world");
		for (String name : requested) {
			if (mapping(client, name).isUnbound()) throw new IllegalArgumentException("Bind the requested control in Minecraft first");
		}
		sequences.put(controller, sequence);
		while (sequences.size() > 32) sequences.remove(sequences.keySet().iterator().next());
		owner = controller;
		for (String name : held.toArray(String[]::new)) {
			if (!requested.contains(name)) { set(client, name, false); held.remove(name); }
		}
		for (String name : requested) {
			boolean rising = held.add(name);
			if (rising) {
				set(client, name, true);
				KeyMapping.click(InputConstants.getKey(mapping(client, name).saveString()));
			}
		}
		expiresAt = System.nanoTime() + leaseMs * 1_000_000L;
		if (yaw != 0 || pitch != 0) client.player.turn(yaw / 0.15, pitch / 0.15);
	}

	void tick(Minecraft client, boolean enabled) {
		if (!held.isEmpty() && (!enabled || client.player == null || client.level == null || client.gui.screen() != null || System.nanoTime() >= expiresAt)) release(client);
	}

	void release(Minecraft client) {
		boolean mining = held.contains("key.attack");
		boolean using = held.contains("key.use");
		for (String name : held) set(client, name, false);
		held.clear();
		expiresAt = 0;
		if (mining && client.gameMode != null) client.gameMode.stopDestroyBlock();
		if (using && client.player != null && client.player.isUsingItem() && client.gameMode != null) client.gameMode.releaseUsingItem(client.player);
	}

	JsonObject snapshot() {
		var result = new JsonObject();
		var controls = new JsonArray();
		held.forEach(controls::add);
		result.add("held", controls);
		result.addProperty("remainingMs", Math.max(0, (expiresAt - System.nanoTime()) / 1_000_000L));
		return result;
	}

	private void set(Minecraft client, String name, boolean down) {
		var key = mapping(client, name);
		if (key.isDown() == down) return;
		boolean toggle = switch (name) {
			case "key.sneak" -> client.options.toggleCrouch().get();
			case "key.sprint" -> client.options.toggleSprint().get();
			case "key.attack" -> client.options.toggleAttack().get();
			case "key.use" -> client.options.toggleUse().get();
			default -> false;
		};
		key.setDown(toggle || down);
	}

	private KeyMapping mapping(Minecraft client, String name) {
		for (var key : client.options.keyMappings) if (key.getName().equals(name)) return key;
		throw new IllegalArgumentException("Unknown input binding");
	}
}
