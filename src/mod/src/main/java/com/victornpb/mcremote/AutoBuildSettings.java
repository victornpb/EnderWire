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
	private static boolean autoSkipMissing = false;
	private static boolean loaded;

	static synchronized boolean skipWater() { load(); return skipWater; }
	static synchronized boolean skipLava() { load(); return skipLava; }
	static synchronized boolean autoSkipMissing() { load(); return autoSkipMissing; }
	static synchronized void setSkipWater(boolean value) throws IOException { load(); save(value, skipLava, autoSkipMissing); skipWater = value; }
	static synchronized void setSkipLava(boolean value) throws IOException { load(); save(skipWater, value, autoSkipMissing); skipLava = value; }
	static synchronized void setAutoSkipMissing(boolean value) throws IOException { load(); save(skipWater, skipLava, value); autoSkipMissing = value; }

	private static void load() {
		if (loaded) return;
		try {
			if (Files.isRegularFile(PATH)) {
				JsonObject json = JsonParser.parseString(Files.readString(PATH)).getAsJsonObject();
				if (json.has("skipWater")) skipWater = json.get("skipWater").getAsBoolean();
				if (json.has("skipLava")) skipLava = json.get("skipLava").getAsBoolean();
				if (json.has("autoSkipMissing")) autoSkipMissing = json.get("autoSkipMissing").getAsBoolean();
			}
			loaded = true;
		} catch (Exception error) {
			throw new IllegalStateException("Could not read Auto Build settings: " + error.getMessage(), error);
		}
	}

	private static void save(boolean water, boolean lava, boolean autoSkip) throws IOException {
		Files.createDirectories(PATH.getParent());
		var json = Files.isRegularFile(PATH)
			? JsonParser.parseString(Files.readString(PATH)).getAsJsonObject() : new JsonObject();
		json.addProperty("skipWater", water);
		json.addProperty("skipLava", lava);
		json.addProperty("autoSkipMissing", autoSkip);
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
