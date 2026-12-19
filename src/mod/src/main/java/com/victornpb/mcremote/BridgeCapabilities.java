package com.victornpb.mcremote;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.world.inventory.ContainerInput;

final class BridgeCapabilities {
	static JsonObject snapshot(Minecraft client) {
		var data = new JsonObject();
		data.addProperty("version", 1);
		data.addProperty("itemIdentity", "native-stack-v1");
		var actions = new JsonArray();
		for (String name : new String[] { "chat", "command", "open-inventory", "close-screen", "pause-game", "resume-game", "select-hotbar", "container-input", "press-button", "key-press", "input", "menu-pointer", "auto-build" }) actions.add(name);
		data.add("actions", actions);
		data.addProperty("keyboardInput", true);
		data.addProperty("menuPointer", true);
		data.addProperty("menuMouseButtons", 3);
		data.addProperty("nearbyContainers", true);
		data.addProperty("pathfinding", true);
		var guards = new JsonArray(); guards.add("equals"); data.add("guards", guards);
		var inputs = new JsonArray(); for (var input : ContainerInput.values()) inputs.add(input.name()); data.add("containerInputs", inputs);
		var limits = new JsonObject();
		limits.addProperty("maxExpectations", 256);
		limits.addProperty("maxContainerClicks", 128);
		limits.addProperty("maxInputLeaseMs", 500);
		limits.addProperty("maxRequestBytes", 65536);
		data.add("limits", limits);
		var bindings = new JsonArray();
		for (var key : client.options.keyMappings) {
			var binding = new JsonObject(); binding.addProperty("id", key.getName()); binding.addProperty("key", key.saveString()); binding.addProperty("bound", !key.isUnbound()); bindings.add(binding);
		}
		data.add("bindings", bindings);
		return data;
	}
}
