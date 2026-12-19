package com.victornpb.mcremote;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.loader.api.FabricLoader;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.io.IOException;

final class AutoBuildSettings {
	private static final Path PATH = FabricLoader.getInstance().getConfigDir().resolve("enderwire-autobuild.json");
	private static boolean skipWater = true;
	private static boolean skipLava = true;
	private static boolean loaded;

	static synchronized boolean skipWater() { load(); return skipWater; }
	static synchronized boolean skipLava() { load(); return skipLava; }
	static synchronized void setSkipWater(boolean value) throws IOException { load(); save(value, skipLava); skipWater = value; }
	static synchronized void setSkipLava(boolean value) throws IOException { load(); save(skipWater, value); skipLava = value; }

	private static void load() {
		if (loaded) return;
		try {
			if (Files.isRegularFile(PATH)) {
				JsonObject json = JsonParser.parseString(Files.readString(PATH)).getAsJsonObject();
				if (json.has("skipWater")) skipWater = json.get("skipWater").getAsBoolean();
				if (json.has("skipLava")) skipLava = json.get("skipLava").getAsBoolean();
			}
			loaded = true;
		} catch (Exception error) {
			throw new IllegalStateException("Could not read Auto Build settings: " + error.getMessage(), error);
		}
	}

	private static void save(boolean water, boolean lava) throws IOException {
		Files.createDirectories(PATH.getParent());
		var json = Files.isRegularFile(PATH)
			? JsonParser.parseString(Files.readString(PATH)).getAsJsonObject() : new JsonObject();
		json.addProperty("skipWater", water);
		json.addProperty("skipLava", lava);
		Path temporary = PATH.resolveSibling(PATH.getFileName() + ".tmp");
		Files.writeString(temporary, json.toString());
		try {
			Files.move(temporary, PATH, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
		} catch (java.nio.file.AtomicMoveNotSupportedException error) {
			Files.move(temporary, PATH, StandardCopyOption.REPLACE_EXISTING);
		}
	}
	private AutoBuildSettings() {}
}
