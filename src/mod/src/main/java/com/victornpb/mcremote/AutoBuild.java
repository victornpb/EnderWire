package com.victornpb.mcremote;

import java.util.*;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.fabricmc.loader.api.FabricLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.StandardCopyOption;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.command.v2.ClientCommands;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.client.gui.screens.inventory.AbstractSignEditScreen;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import com.mojang.brigadier.arguments.BoolArgumentType;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.DoubleBlockCombiner;
import net.minecraft.world.level.block.ShulkerBoxBlock;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.inventory.ChestMenu;
import net.minecraft.world.inventory.DispenserMenu;
import net.minecraft.world.inventory.HopperMenu;
import net.minecraft.world.inventory.ShulkerBoxMenu;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

final class AutoBuild {
	private final BuildWalk walk = new BuildWalk();
	private final Deque<BlockPos> layer = new ArrayDeque<>();
	private final Deque<BlockPos> supports = new ArrayDeque<>();
	private final Map<BlockPos, Integer> failures = new HashMap<>();
	private final Set<BlockPos> blocked = new LinkedHashSet<>();
	private final Set<BlockPos> blockedSupports = new HashSet<>();
	private boolean retriedBlocked;
	private Map<BlockPos, BlockState> plan;
	private Object player;
	private BlockPos temporary;
	private boolean accessScaffold;
	private BlockPos columnTop;
	private BlockPos dirtFoothold;
	private BlockPos dirtAnchor;
	private Direction rowDirection;
	private Item requested;
	private int delay, ticks, originalSlot;
	private boolean mining, editingSign, repairSigns;
	private boolean repairFacing;
	private Path journal;
	private BlockPos aligned;
	private BlockPos lastCompleted;
	private Direction rowMotion;
	private BlockPos sweepEnd;
	private BuildPlacement.Placement lockedPlacement;
	private int settleTicks, missedTicks;
	private java.util.concurrent.CompletableFuture<Boolean> emptyDispenser;
	private String status = "Idle";
	private final List<BuildContents.Stack> stock = new ArrayList<>();
	private boolean stocking;
	private int openWait;
	private Object stockMenu;
	private Object worldIdentity;
	private boolean remote, fillContainers, paused;
	private JsonObject settings;
	private Item missingItem;
	private boolean missingPaused;
	private final Set<Item> unavailableItems = new HashSet<>();
	private final Set<BlockPos> skippedForMissing = new HashSet<>();
	private int skippedStock;
	private int missingCount, desiredCount, materialsRequest;
	private JsonArray materialNeeds = new JsonArray();
	private int total, totalStock, remainingStock, checkedStock;
	private JsonObject buildBounds;
	private Set<String> requiredItems = Set.of();
	private BlockPos currentTarget;
	private final Set<BlockPos> verified = new HashSet<>();
	private final Deque<JsonObject> steps = new ArrayDeque<>();

	boolean controlsGame() { return plan != null && !paused && missingItem == null; }

	void stopRemote(Minecraft client) {
		if (remote && plan != null) finish(client, "Stopped.");
	}

	void action(Minecraft client, JsonObject action) {
		switch (action.get("operation").getAsString()) {
			case "start" -> {
				if (plan != null || client.gui.screen() != null || client.isPaused())
					throw new IllegalArgumentException("Start Auto Build from the game view with an idle builder.");
				settings = parseOptions(action.getAsJsonObject("settings"));
				try {
					start(client, false, false, true);
				} catch (Exception | LinkageError error) {
					settings = null;
					throw new IllegalArgumentException("Cannot load BuildPrint placement: " + error.getMessage());
				}
			}
			case "stop" -> {
				if (plan != null) finish(client, "Stopped.");
			}
			case "pause", "resume" -> {
				if (plan == null) throw new IllegalArgumentException("No Auto Build run is active.");
				paused = action.get("operation").getAsString().equals("pause");
				if (paused) release(client);
				else if (remote && action.has("settings")) {
					settings = parseOptions(action.getAsJsonObject("settings"));
					fillContainers = option("fillContainers");
					totalStock = fillContainers ? stock.size() + checkedStock : 0;
					total = (int) plan.values().stream().filter(state -> !skipFluid(state)).count();
					verified.removeIf(pos -> skipFluid(plan.get(pos)));
				}
				if (!paused && missingPaused) {
					missingPaused = false;
					missingItem = null;
					missingCount = 0;
					materialNeeds = new JsonArray();
					requested = null;
				}
				progress(client, paused ? "Paused." : "Resumed.");
			}
			case "materials-ready", "materials-retry", "materials-failed", "materials-unavailable", "skip-material" -> {
				if (!remote || missingItem == null) throw new IllegalArgumentException("No material request is pending.");
				if (!action.has("materialsRequest") || action.get("materialsRequest").getAsInt() != materialsRequest)
					throw new IllegalArgumentException("Material request changed.");
				if (action.get("operation").getAsString().equals("materials-failed")) {
					finish(client, action.has("reason") ? action.get("reason").getAsString() : "Could not obtain the requested materials.");
					return;
				}
				if (action.get("operation").getAsString().equals("materials-unavailable")) {
					var reason = action.get("reason").getAsString();
					if (action.get("policy").getAsString().equals("skip")) {
						var item = missingItem;
						missingItem = null;
						missingCount = 0;
						materialNeeds = new JsonArray();
						unavailableItems.add(item);
						skipMissing(client, item);
						progress(client, "Skipped " + BuiltInRegistries.ITEM.getKey(item) + ". " + reason);
					} else {
						release(client);
						paused = missingPaused = true;
						message(client, "Paused for missing materials. " + reason);
					}
					return;
				}
				if (action.get("operation").getAsString().equals("skip-material")) {
					var item = missingItem;
					missingItem = null;
					missingCount = 0;
					materialNeeds = new JsonArray();
					missingPaused = false;
					paused = false;
					unavailableItems.add(item);
					skipMissing(client, item);
					progress(client, "Skipped remaining " + BuiltInRegistries.ITEM.getKey(item) + " for this build.");
					return;
				}
				var inventory = client.player.getInventory();
				if (action.get("operation").getAsString().equals("materials-retry")) {
					if (!option("allowGive") || inventory.getFreeSlot() < 0)
						throw new IllegalArgumentException("A free slot and /give are required to retry.");
					missingItem = null;
					missingCount = 0;
					materialNeeds = new JsonArray();
					requested = null;
					delay = 3;
					return;
				}
				boolean available = false;
				for (int slot = 0; slot < 36; slot++) {
					var stack = inventory.getItem(slot);
					if (stack.is(missingItem) && stack.getCount() >= missingCount && (!stocking
						|| ItemStack.isSameItemSameComponents(stack, missingItem.getDefaultInstance()))) {
						available = true;
						break;
					}
				}
				if (!available) throw new IllegalArgumentException("The requested material is still missing.");
				progress(client, "Received " + BuiltInRegistries.ITEM.getKey(missingItem) + ".");
				missingItem = null;
				missingCount = 0;
				materialNeeds = new JsonArray();
				requested = null;
				delay = 3;
			}
			default -> throw new IllegalArgumentException("Unknown Auto Build operation.");
		}
	}

	private static JsonObject parseOptions(JsonObject options) {
		var parsed = new JsonObject();
		for (String key : List.of("skipWater", "skipLava", "allowGive", "collectChests", "collectOrders",
			"buyAuction", "stashInventory", "fillContainers")) {
			var value = options == null ? null : options.get(key);
			if (value != null && (!value.isJsonPrimitive() || !value.getAsJsonPrimitive().isBoolean()))
				throw new IllegalArgumentException("Invalid Auto Build setting: " + key);
			parsed.addProperty(key, value == null ? key.equals("skipWater") || key.equals("skipLava") : value.getAsBoolean());
		}
		return parsed;
	}

	JsonObject snapshot() {
		var data = new JsonObject();
		data.addProperty("active", plan != null);
		data.addProperty("paused", paused);
		data.addProperty("skippedBlocks", skippedForMissing.size());
		data.addProperty("skippedContainerSlots", skippedStock);
		data.addProperty("status", status);
		data.addProperty("phase", plan == null ? "idle" : paused ? "paused" : missingItem != null ? "materials"
			: stocking ? "containers" : layer.isEmpty() && !supports.isEmpty() ? "cleanup" : "building");
		data.addProperty("total", total);
		data.addProperty("completed", verified.size());
		if (currentTarget != null) data.add("target", position(currentTarget));
		if (buildBounds != null) data.add("buildBounds", buildBounds);
		if (missingItem != null) {
			data.addProperty("missingItem", BuiltInRegistries.ITEM.getKey(missingItem).toString());
			data.addProperty("missingCount", missingCount);
			data.addProperty("desiredCount", desiredCount);
			var items = new JsonArray();
			requiredItems.forEach(items::add);
			data.add("requiredItems", items);
			data.addProperty("materialsRequest", materialsRequest);
			data.add("materialNeeds", materialNeeds.deepCopy());
		}
		if (settings != null) data.add("settings", settings.deepCopy());
		var recent = new JsonArray();
		steps.forEach(recent::add);
		data.add("steps", recent);
		var contents = new JsonObject();
		contents.addProperty("total", totalStock);
		contents.addProperty("remaining", plan == null ? remainingStock : stock.size());
		if (stocking && !stock.isEmpty()) contents.add("target", position(stock.getFirst().pos()));
		data.add("containers", contents);
		return data;
	}


	private static JsonObject position(BlockPos pos) {
		var result = new JsonObject();
		result.addProperty("x", pos.getX());
		result.addProperty("y", pos.getY());
		result.addProperty("z", pos.getZ());
		return result;
	}

	private boolean option(String key) { return settings != null && settings.get(key).getAsBoolean(); }

	void register() {
		ClientCommandRegistrationCallback.EVENT.register((dispatcher, registry) -> dispatcher.register(ClientCommands.literal("autobuild")
			.then(ClientCommands.literal("start").executes(context -> begin(context.getSource(), false, false))
				.then(ClientCommands.literal("only").executes(context -> begin(context.getSource(), false, true))))
			.then(ClientCommands.literal("stock").executes(context -> begin(context.getSource(), true, false))
				.then(ClientCommands.literal("only").executes(context -> begin(context.getSource(), true, true))))
			.then(ClientCommands.literal("status").executes(context -> {
				context.getSource().sendFeedback(Component.literal(status + (layer.isEmpty() ? "" : " Remaining here: " + layer.size() + ", next " + layer.peek().toShortString())));
				return 1;
			}))
			.then(ClientCommands.literal("skip-water").executes(context -> {
				context.getSource().sendFeedback(Component.literal("Skip water: " + AutoBuildSettings.skipWater()));
				return 1;
			}).then(ClientCommands.argument("enabled", BoolArgumentType.bool()).executes(context -> {
				boolean enabled = BoolArgumentType.getBool(context, "enabled");
				try {
					AutoBuildSettings.setSkipWater(enabled);
					context.getSource().sendFeedback(Component.literal("Skip water: " + enabled));
				} catch (Exception error) {
					context.getSource().sendFeedback(Component.literal("Could not save Auto Build settings: " + error.getMessage()));
				}
				return 1;
			})))
			.then(ClientCommands.literal("skip-lava").executes(context -> {
				context.getSource().sendFeedback(Component.literal("Skip lava: " + AutoBuildSettings.skipLava()));
				return 1;
			}).then(ClientCommands.argument("enabled", BoolArgumentType.bool()).executes(context -> {
				boolean enabled = BoolArgumentType.getBool(context, "enabled");
				try {
					AutoBuildSettings.setSkipLava(enabled);
					context.getSource().sendFeedback(Component.literal("Skip lava: " + enabled));
				} catch (Exception error) {
					context.getSource().sendFeedback(Component.literal("Could not save Auto Build settings: " + error.getMessage()));
				}
				return 1;
			})))
			.then(ClientCommands.literal("auto-skip").executes(context -> {
				context.getSource().sendFeedback(Component.literal("Auto-skip missing items: " + AutoBuildSettings.autoSkipMissing()));
				return 1;
			}).then(ClientCommands.argument("enabled", BoolArgumentType.bool()).executes(context -> {
				boolean enabled = BoolArgumentType.getBool(context, "enabled");
				try {
					AutoBuildSettings.setAutoSkipMissing(enabled);
					context.getSource().sendFeedback(Component.literal("Auto-skip missing items: " + enabled));
				} catch (Exception error) {
					context.getSource().sendFeedback(Component.literal("Could not save Auto Build settings: " + error.getMessage()));
				}
				return 1;
			})))
			.then(ClientCommands.literal("repair-signs").executes(context -> {
				if (plan == null) return 0;
				repairSigns = true;
				context.getSource().sendFeedback(Component.literal("Replacing incorrectly oriented signs of the same material in this build."));
				return 1;
			}))
			.then(ClientCommands.literal("repair-facing").executes(context -> {
				if (plan == null) return 0;
				repairFacing = true;
				context.getSource().sendFeedback(Component.literal("Repairing reversed observers, pistons and empty dispensers."));
				return 1;
			}))
			.then(ClientCommands.literal("stop").executes(context -> {
				if (plan != null) finish(Minecraft.getInstance(), "Stopped.");
				return 1;
			}))));
		ClientTickEvents.END_CLIENT_TICK.register(client -> {
			if (plan == null) return;
			try {
				tick(client);
			} catch (RuntimeException error) {
				finish(client, "Build interrupted: " + error);
			}
		});
	}

	private int begin(net.fabricmc.fabric.api.client.command.v2.FabricClientCommandSource source, boolean loadItems, boolean only) {
		var client = Minecraft.getInstance();
		if (plan != null || !client.hasSingleplayerServer()) {
			source.sendFeedback(Component.literal("Start requires an idle builder in single-player."));
			return 0;
		}
		try {
			start(client, loadItems, only, false);
			return 1;
		} catch (Exception | LinkageError error) {
			source.sendFeedback(Component.literal("Cannot load BuildPrint placement: " + error));
			return 0;
		}
	}

	private void start(Minecraft client, boolean loadItems, boolean only, boolean gateway) throws Exception {
		if (client.player == null || client.level == null) throw new IllegalStateException("Join a world first.");
		stock.clear();
		fillContainers = gateway && option("fillContainers");
		var snapshot = BuildPlan.read(client, loadItems || gateway ? stock : null, only);
		if (loadItems) {
			stock.removeIf(stack -> !client.level.getBlockState(stack.pos()).is(snapshot.get(stack.pos()).getBlock()));
			if (stock.isEmpty()) throw new IllegalStateException("No placed containers with supported contents.");
		}
		var dimension = client.level.dimension().identifier().toString().replaceAll("[^a-z0-9._-]", "_");
		var integrated = client.getSingleplayerServer();
		if (integrated != null) {
			journal = integrated.getWorldPath(net.minecraft.world.level.storage.LevelResource.ROOT)
				.resolve("auto-build-supports-" + dimension + ".txt");
		} else {
			var server = client.getCurrentServer();
			if (server == null) throw new IllegalStateException("The multiplayer server address is unavailable.");
			var key = UUID.nameUUIDFromBytes(server.ip.getBytes(java.nio.charset.StandardCharsets.UTF_8));
			journal = FabricLoader.getInstance().getConfigDir().resolve("auto-build-supports-" + key + "-" + dimension + ".txt");
		}
		supports.clear();
		if (!loadItems && Files.exists(journal)) {
			for (String line : Files.readAllLines(journal)) {
				var parts = line.split(" ");
				var pos = new BlockPos(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]), Integer.parseInt(parts[2]));
				if (!client.level.hasChunkAt(pos))
					throw new IllegalStateException("Move closer to saved support " + pos.toShortString() + " and retry.");
				var state = client.level.getBlockState(pos);
				if (state.isAir()) continue;
				if (snapshot.containsKey(pos) || !(state.is(Blocks.DIRT) || state.is(Blocks.SCAFFOLDING))
					|| snapshot.keySet().stream().noneMatch(block -> block.distSqr(pos) <= 36))
					throw new IllegalStateException("Check saved support " + pos.toShortString() + " before resuming this placement.");
				supports.add(pos);
			}
			saveSupports();
		}
		player = client.player;
		worldIdentity = client.level;
		originalSlot = client.player.getInventory().getSelectedSlot();
		remote = gateway;
		plan = snapshot;
		buildBounds = bounds(snapshot.keySet());
		stocking = loadItems;
		steps.clear();
		verified.clear();
		unavailableItems.clear();
		skippedForMissing.clear();
		skippedStock = 0;
		currentTarget = null;
		total = loadItems ? 0 : (int) plan.values().stream().filter(state -> !skipFluid(state)).count();
		checkedStock = 0;
		totalStock = loadItems || fillContainers ? stock.size() : 0;
		delay = 5;
		if (loadItems) message(client, "Checking " + stock.size() + " schematic container slots.");
		else message(client, "Loaded " + total + " block positions.");
	}

	private static JsonObject bounds(Set<BlockPos> positions) {
		int minX = Integer.MAX_VALUE, minY = Integer.MAX_VALUE, minZ = Integer.MAX_VALUE;
		int maxX = Integer.MIN_VALUE, maxY = Integer.MIN_VALUE, maxZ = Integer.MIN_VALUE;
		for (var pos : positions) {
			minX = Math.min(minX, pos.getX()); maxX = Math.max(maxX, pos.getX());
			minY = Math.min(minY, pos.getY()); maxY = Math.max(maxY, pos.getY());
			minZ = Math.min(minZ, pos.getZ()); maxZ = Math.max(maxZ, pos.getZ());
		}
		var result = new JsonObject();
		result.addProperty("minX", minX); result.addProperty("maxX", maxX);
		result.addProperty("minY", minY); result.addProperty("maxY", maxY);
		result.addProperty("minZ", minZ); result.addProperty("maxZ", maxZ);
		return result;
	}

	private void message(Minecraft client, String text) {
		progress(client, text);
		client.gui.hud.getChat().addClientSystemMessage(Component.literal("Auto build: " + text));
	}

	private void progress(Minecraft client, String text) {
		status = text;
		var step = new JsonObject();
		step.addProperty("at", System.currentTimeMillis());
		step.addProperty("text", text);
		steps.add(step);
		if (steps.size() > 80) steps.removeFirst();
	}

	private void saveSupports() {
		try {
			if (supports.isEmpty()) Files.deleteIfExists(journal);
			else {
				var staged = Files.createTempFile(journal.getParent(), journal.getFileName().toString(), ".tmp");
				try {
					Files.write(staged, supports.stream().map(pos -> pos.getX() + " " + pos.getY() + " " + pos.getZ()).toList());
					try {
						Files.move(staged, journal, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
					} catch (AtomicMoveNotSupportedException error) {
						Files.move(staged, journal, StandardCopyOption.REPLACE_EXISTING);
					}
				} finally {
					Files.deleteIfExists(staged);
				}
			}
		} catch (java.io.IOException error) {
			throw new java.io.UncheckedIOException(error);
		}
	}

	private void finish(Minecraft client, String reason) {
		release(client);
		if (client.player == player) client.player.getInventory().setSelectedSlot(originalSlot);
		if (stocking && openWait > 0 && client.player == player
			&& client.player.containerMenu != client.player.inventoryMenu && client.player.containerMenu.getCarried().isEmpty())
			client.player.closeContainer();
		if (!skippedForMissing.isEmpty() || skippedStock > 0)
			reason += " Missing materials left " + skippedForMissing.size() + " block positions and " + skippedStock + " container slots unfilled.";
		if (!supports.isEmpty()) reason += " Temporary supports remaining: " + supports;
		plan = null;
		player = worldIdentity = null;
		remote = fillContainers = paused = missingPaused = false;
		currentTarget = null;
		missingItem = null;
		missingCount = desiredCount = 0;
		materialNeeds = new JsonArray();
		buildBounds = null;
		requiredItems = Set.of();
		remainingStock = stock.size();
		settings = null;
		temporary = null;
		accessScaffold = false;
		editingSign = false;
		repairSigns = false;
		repairFacing = false;
		stocking = false;
		openWait = 0;
		stockMenu = null;
		stock.clear();
		requested = null;
		layer.clear();
		blocked.clear();
		blockedSupports.clear();
		retriedBlocked = false;
		columnTop = null;
		dirtFoothold = null;
		dirtAnchor = null;
		rowDirection = null;
		lastCompleted = null;
		sweepEnd = null;
		supports.clear();
		failures.clear();
		ticks = 0;
		message(client, reason);
	}

	private void release(Minecraft client) {
		rowMotion = null;
		aligned = null;
		lockedPlacement = null;
		settleTicks = missedTicks = 0;
		emptyDispenser = null;
		walk.stop(client);
		if (mining && client.gameMode != null && client.player != null) client.gameMode.stopDestroyBlock();
		mining = false;
	}

	private boolean skipFluid(BlockState state) {
		return (remote ? option("skipWater") : AutoBuildSettings.skipWater()) && (state.is(Blocks.WATER) || state.is(Blocks.BUBBLE_COLUMN))
			|| (remote ? option("skipLava") : AutoBuildSettings.skipLava()) && state.is(Blocks.LAVA);
	}

	private BlockState placementState(BlockState desired, BlockState actual) {
		if ((remote ? option("skipWater") : AutoBuildSettings.skipWater()) && desired.hasProperty(BlockStateProperties.WATERLOGGED)
			&& desired.getValue(BlockStateProperties.WATERLOGGED)) {
			boolean wet = actual.hasProperty(BlockStateProperties.WATERLOGGED) && actual.getValue(BlockStateProperties.WATERLOGGED);
			return desired.setValue(BlockStateProperties.WATERLOGGED, wet);
		}
		return desired;
	}

	private void tick(Minecraft client) {
		var p = client.player;
		var world = client.level;
		if (p == null || p != player || world == null || world != worldIdentity || !p.isAlive()) {
			finish(client, "Player or world changed.");
			return;
		}
		if (paused || missingItem != null || client.isPaused()) return;
		if (stocking && remote && !fillContainers) {
			finish(client, "Finished building. Container filling is disabled.");
			return;
		}
		if (stocking && (openWait > 0 || client.gui.screen() == null)) {
			if (delay > 0) delay--;
			else stockContainer(client);
			return;
		}
		if (editingSign && client.gui.screen() instanceof AbstractSignEditScreen screen) {
			screen.onClose();
			editingSign = false;
		}
		if (client.gui.screen() != null || p.containerMenu != p.inventoryMenu || client.isPaused()) {
			release(client);
			return;
		}
		if (delay > 0) {
			delay--;
			return;
		}
		// Keep the approach direction through takeoff. Stopping to aim mid-jump
		// drops the player back into the gap they were climbing out of.
		if (!p.onGround() && walk.moving && !p.isInWater() && !p.getAbilities().flying
			&& !BuildWalk.climbable(client, p.blockPosition()) && !BuildWalk.climbable(client, p.blockPosition().below())) {
			client.options.keyJump.setDown(false);
			walk.brakeDescent(client);
			return;
		}
		editingSign = false;
		boolean cleanupAvailable = supports.stream().anyMatch(pos -> world.getBlockState(pos).isAir()
			|| !blockedSupports.contains(pos) && (!BuildWalk.scaffold(client, pos) || removableBase(client, pos)));
		if (layer.isEmpty() && !cleanupAvailable) {
			lastCompleted = null;
			rowDirection = null;
			// Recheck earlier layers after neighbor updates and server corrections.
			BlockPos pending = null;
			BlockPos firstBlocked = null;
			int blockedCount = 0;
			int skipped = 0;
			for (var entry : plan.entrySet()) {
				var pos = entry.getKey();
				if (!layer.isEmpty() && pos.getY() != layer.peek().getY()) break;
				var state = entry.getValue();
				if (skipFluid(state)) {
					skipped++;
					continue;
				}
				var actualState = world.getBlockState(pos);
				if (BuildPlacement.matches(actualState, placementState(state, actualState))) {
					verified.add(pos);
					skippedForMissing.remove(pos);
					continue;
				}
				verified.remove(pos);
				if (skippedForMissing.contains(pos) || unavailableItems.contains(BuildPlacement.material(state))) {
					skippedForMissing.add(pos);
					continue;
				}
				if (blocked.contains(pos)) {
					if (firstBlocked == null) firstBlocked = pos;
					blockedCount++;
					continue;
				}
				// These are produced by the mechanism, sometimes by a later layer.
				if (BuildPlacement.generated(state) || state.is(Blocks.BUBBLE_COLUMN) && world.getBlockState(pos).is(Blocks.WATER)
					|| state.getBlock() != world.getBlockState(pos).getBlock() && BuildPlacement.placeable(world.getBlockState(pos), state)) {
					if (pending == null) pending = pos;
					continue;
				}
				layer.add(pos);
			}
			if (layer.isEmpty()) {
				if (firstBlocked != null) {
					if (!retriedBlocked) {
						retriedBlocked = true;
						blocked.forEach(failures::remove);
						blocked.clear();
						message(client, "Retrying missed blocks after support cleanup.");
						return;
					}
					finish(client, blockedCount + " blocked positions remain. First: " + firstBlocked.toShortString()
						+ " expecting " + plan.get(firstBlocked) + ".");
					return;
				}
				if (pending != null) {
					finish(client, "Waiting for " + plan.get(pending) + " at " + pending.toShortString() + ". Check the mechanism and restart.");
					return;
				}
				if (fillContainers && !stock.isEmpty()) {
					stocking = true;
					ticks = 0;
					message(client, "Checking " + stock.size() + " schematic container slots.");
					return;
				}
				finish(client, "Verified " + verified.size() + " block positions. Skipped " + skipped + " fluid positions.");
				return;
			}
			BuildRows.order(layer, plan, p.blockPosition(), pos -> {
				for (var side : Direction.values()) {
					if (!world.getBlockState(pos.relative(side)).canBeReplaced()) return true;
				}
				return false;
			});
			message(client, "Building Y=" + layer.peek().getY());
		}
		boolean cleanup = layer.isEmpty();
		if (cleanup && !mining && ticks == 0) {
			var eye = p.getEyePosition();
			BlockPos best = null;
			double cost = Double.POSITIVE_INFINITY;
			for (var support : supports) {
				if (world.getBlockState(support).isAir()) {
					best = support;
					break;
				}
				if (blockedSupports.contains(support)) continue;
				if (BuildWalk.scaffold(client, support) && !removableBase(client, support)) continue;
				double distance = eye.distanceToSqr(Vec3.atCenterOf(support));
				if (p.blockPosition().below().equals(support) || BuildPlacement.miningHit(client, support, eye) == null) distance += 1000;
				distance += failures.getOrDefault(support, 0) * 100;
				if (distance < cost) {
					cost = distance;
					best = support;
				}
			}
			if (best == null) {
				finish(client, "Check attached scaffolding before removing temporary supports.");
				return;
			}
			supports.remove(best);
			supports.push(best);
		}
		if (!cleanup && ticks == 0 && temporary == null && dirtFoothold == null && dirtAnchor == null && layer.size() > 1) {
			if (lastCompleted != null) {
				var item = BuildPlacement.material(plan.get(lastCompleted));
				if (p.getMainHandItem().is(item)) preferReadyNeighbor(client, lastCompleted, item, null);
			}
			orientRun(client);
		}
		var target = cleanup ? supports.peek() : layer.peek();
		currentTarget = target;
		if (!cleanup && (skipFluid(plan.get(target)) || unavailableItems.contains(BuildPlacement.material(plan.get(target))))) {
			if (!skipFluid(plan.get(target)) && !BuildPlacement.matches(world.getBlockState(target), plan.get(target)))
				skippedForMissing.add(target);
			release(client);
			layer.remove();
			temporary = columnTop = sweepEnd = null;
			dirtFoothold = null;
			dirtAnchor = null;
			accessScaffold = false;
			requested = null;
			ticks = 0;
			return;
		}
		var pos = temporary == null ? target : temporary;
		var desired = temporary == null ? plan.get(target) : (accessScaffold ? Blocks.SCAFFOLDING : Blocks.DIRT).defaultBlockState();
		var actual = world.getBlockState(pos);
		if (!cleanup) desired = placementState(desired, actual);
		if (cleanup ? actual.isAir() : BuildPlacement.matches(actual, desired)
			|| actual.getBlock() != desired.getBlock() && BuildPlacement.placeable(actual, desired)
			|| desired.is(Blocks.BUBBLE_COLUMN) && actual.is(Blocks.WATER)) {
			boolean keepSneaking = !cleanup && temporary == null && !mining && client.options.keyShift.isDown();
			var previousMotion = rowMotion;
			release(client);
			if (cleanup) {
				supports.remove();
				// Give the server time to collapse the rest of a mined column.
				if (BuildWalk.scaffold(client, pos.above())) delay = 12;
				failures.remove(pos);
				saveSupports();
			}
			else if (temporary != null) {
				if (!supports.contains(pos)) {
					supports.push(pos);
					saveSupports();
				}
				if (accessScaffold && columnTop != null && pos.getY() < columnTop.getY()
					&& !plan.containsKey(pos.above()) && world.getBlockState(pos.above()).isAir()) {
					temporary = pos.above();
				} else {
					temporary = null;
					columnTop = null;
					accessScaffold = false;
				}
			}
			else {
				layer.remove();
				if (BuildPlacement.matches(actual, desired)) {
					verified.add(pos);
					progress(client, "Verified " + BuiltInRegistries.BLOCK.getKey(desired.getBlock()) + " at " + pos.toShortString() + ".");
				}
				dirtFoothold = null;
				dirtAnchor = null;
				failures.remove(pos);
				rowDirection = lastCompleted != null && pos.distSqr(lastCompleted) == 1
					&& plan.get(lastCompleted).is(desired.getBlock()) ? Direction.getNearest(pos.subtract(lastCompleted), null) : null;
				lastCompleted = pos;
				if (pos.equals(sweepEnd)) sweepEnd = null;
				preferReadyNeighbor(client, pos, BuildPlacement.material(desired), null);
			}
			if ((keepSneaking || previousMotion != null) && !layer.isEmpty() && pos.distSqr(layer.peek()) <= 2
				&& desired.getBlock() == plan.get(layer.peek()).getBlock()) {
				var nextPlacement = BuildPlacement.find(client, layer.peek(), plan.get(layer.peek()), p.position(), false);
				keepSneaking = keepSneaking && nextPlacement != null && nextPlacement.sneak();
				client.options.keyShift.setDown(keepSneaking);
				if (previousMotion != null && pos.relative(previousMotion).equals(layer.peek())) {
					walk.followRow(client, layer.peek(), previousMotion, Vec3.atCenterOf(pos).relative(previousMotion, .499), keepSneaking);
				}
			}
			ticks = 0;
			return;
		}
		int attempt = failures.getOrDefault(target, 0);
		if (++ticks > 180 || attempt >= 10) {
			if (attempt >= 10) {
				if (!cleanup) {
					blocked.add(target);
					layer.removeFirst();
					release(client);
					temporary = columnTop = dirtFoothold = dirtAnchor = sweepEnd = null;
					accessScaffold = false;
					ticks = 0;
					message(client, "Deferred " + target.toShortString() + " after repeated attempts. Continuing the build.");
					return;
				}
				blockedSupports.add(pos);
				release(client);
				ticks = 0;
				message(client, "Could not remove temporary support at " + pos.toShortString() + ". Continuing the build.");
				return;
			}
			defer(client, target);
			return;
		}
		if (!cleanup && temporary == null && dirtFoothold != null) {
			var stand = dirtFoothold.above();
			if (!world.getBlockState(dirtFoothold).is(Blocks.DIRT)) {
				defer(client, target);
				return;
			}
			if (p.blockPosition().equals(stand) && p.onGround()) {
				dirtFoothold = null;
				release(client);
			} else if (!walk.stepOntoFoothold(client, stand)) {
				defer(client, target);
			}
			return;
		}
		boolean wrongSign = repairSigns && !cleanup && actual.getBlock() instanceof net.minecraft.world.level.block.SignBlock
			&& actual.getBlock().asItem() == desired.getBlock().asItem();
		boolean reversed = repairFacing && !cleanup && actual.getBlock() == desired.getBlock()
			&& (actual.is(Blocks.OBSERVER) || actual.is(Blocks.PISTON) || actual.is(Blocks.STICKY_PISTON) || actual.is(Blocks.DISPENSER))
			&& actual.getValue(BlockStateProperties.FACING) != desired.getValue(BlockStateProperties.FACING);
		if (reversed && actual.is(Blocks.DISPENSER)) {
			var server = client.getSingleplayerServer();
			var dimension = world.dimension();
			if (emptyDispenser == null) {
				emptyDispenser = server.submit(() -> server.getLevel(dimension).getBlockEntity(pos) instanceof net.minecraft.world.level.block.entity.DispenserBlockEntity dispenser && dispenser.isEmpty());
				return;
			}
			if (!emptyDispenser.isDone()) return;
			if (!emptyDispenser.join()) {
				finish(client, "Cannot repair occupied dispenser at " + pos.toShortString());
				return;
			}
		}
		if (cleanup || wrongSign || reversed) {
			if (p.blockPosition().below().equals(pos) || BuildWalk.scaffold(client, pos)
				&& p.blockPosition().getX() == pos.getX() && p.blockPosition().getZ() == pos.getZ()) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
			if (!wrongSign && !reversed && !actual.is(Blocks.DIRT) && !actual.is(Blocks.SCAFFOLDING)) {
				defer(client, target);
				return;
			}
			if (!equipTool(client, wrongSign ? Items.IRON_AXE : reversed ? Items.IRON_PICKAXE : Items.IRON_SHOVEL)) return;
			if (walk.settling(client)) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
			var sight = BuildPlacement.miningHit(client, pos, p.getEyePosition());
			if (sight != null) {
				walk.stop(client);
				if (!walk.aim(client, sight.getLocation())) return;
				var selected = currentHit(client);
				if (selected == null || !selected.getBlockPos().equals(pos)) {
					if (++missedTicks >= 4 && !walk.approach(client, pos, attempt)) defer(client, target);
					return;
				}
				missedTicks = 0;
				mining = mining ? client.gameMode.continueDestroyBlock(pos, selected.getDirection())
					: client.gameMode.startDestroyBlock(pos, selected.getDirection());
				if (mining) {
					p.swing(InteractionHand.MAIN_HAND, p.getMainHandItem().getAttackAnimation(), false);
					return;
				}
			}
			if (!walk.approach(client, pos, attempt)) defer(client, target);
			return;
		}
		boolean same = actual.getBlock() == desired.getBlock();
		boolean fill = same && desired.hasProperty(BlockStateProperties.WATERLOGGED)
			&& desired.getValue(BlockStateProperties.WATERLOGGED) && !actual.getValue(BlockStateProperties.WATERLOGGED);
		boolean adjust = same && BuildPlacement.placeable(actual, desired) && (fill || desired.is(Blocks.REPEATER)
			|| desired.is(Blocks.COMPARATOR) || desired.is(Blocks.NOTE_BLOCK) || desired.hasProperty(BlockStateProperties.OPEN));
		if (!actual.canBeReplaced() && !adjust) {
			defer(client, target);
			return;
		}
		var item = fill ? Items.WATER_BUCKET : BuildPlacement.material(desired);
		if (item == Items.AIR) {
			defer(client, target);
			return;
		}
		boolean onScaffold = BuildWalk.scaffold(client, p.blockPosition()) || BuildWalk.scaffold(client, p.blockPosition().below());
		if (!adjust && item instanceof net.minecraft.world.item.BlockItem && !desired.getCollisionShape(world, pos).isEmpty()
			&& p.getBoundingBox().intersects(new net.minecraft.world.phys.AABB(pos))) {
			lockedPlacement = null;
			aligned = null;
			settleTicks = missedTicks = 0;
			// Keep this target queued while moving to the nearest usable face.
			if (!approachPlacement(client, pos, attempt, desired)) {
				var foothold = temporary == null && !onScaffold && p.onGround() ? bridgeStep(client, pos, true) : null;
				if (foothold == null) defer(client, target);
				else {
					temporary = foothold;
					dirtFoothold = foothold;
					accessScaffold = false;
					release(client);
				}
			}
			return;
		}
		if (!adjust && temporary == null && !onScaffold && lastCompleted != null && attempt == 0
			&& lastCompleted.distSqr(pos) == 1 && desired.isCollisionShapeFullBlock(world, pos)
			&& p.getMainHandItem().is(item) && BuildPlacement.material(plan.get(lastCompleted)) == item
			&& continueRow(client, pos, desired)) return;
		var placement = lockedPlacement;
		if (!adjust && placement == null && temporary == null && walk.canLookForSurface() && pos.getY() >= p.blockPosition().getY() + 2
			&& pos.distSqr(p.blockPosition()) < 36 && desired.isCollisionShapeFullBlock(world, pos)
			&& BuildRows.isSurface(plan, pos, item) && walk.approachSurface(client, pos, attempt, desired)) return;
		if (!adjust && placement == null && (walk.climbing(client) || walk.settling(client))) {
			if (!approachPlacement(client, pos, attempt, desired)) defer(client, target);
			return;
		}
		if (!adjust && placement == null) placement = BuildPlacement.find(client, pos, desired, p.position(), onScaffold);
		if (dirtAnchor != null && temporary == null && placement != null
			&& !placement.hit().getBlockPos().equals(dirtAnchor)) {
			defer(client, target);
			return;
		}
		if (placement == null && !adjust) {
			boolean anchored = false;
			for (var side : Direction.values()) {
				if (!world.getBlockState(pos.relative(side)).canBeReplaced()) {
					anchored = true;
					break;
				}
			}
			boolean wall = desired.getBlock() instanceof net.minecraft.world.level.block.WallTorchBlock
				|| desired.is(Blocks.REDSTONE_WALL_TORCH) || desired.getBlock() instanceof net.minecraft.world.level.block.WallSignBlock
				|| desired.is(Blocks.LADDER);
			if (wall && !desired.canSurvive(world, pos)) {
				defer(client, target);
				return;
			}
			if (temporary == null && !onScaffold && p.onGround() && p.blockPosition().getY() >= pos.getY()
				&& pos.distSqr(p.blockPosition()) <= 36) {
				if (anchored && walk.approachSurface(client, pos, attempt, desired)) return;
				var foothold = bridgeStep(client, pos, false);
				if (foothold != null) {
					temporary = foothold;
					dirtFoothold = foothold;
					accessScaffold = false;
					release(client);
					return;
				}
			}
			if (anchored && approachPlacement(client, pos, attempt, desired)) return;
			// Walk to the work area before selecting a column.
			if (p.position().distanceToSqr(Vec3.atBottomCenterOf(pos)) > 36 && walk.approach(client, pos, attempt)) return;
			if (temporary == null && pos.getY() > p.blockPosition().getY() + 1) {
				var next = scaffoldStep(client, pos);
				if (next != null) {
					temporary = next;
					accessScaffold = true;
					release(client);
					return;
				}
			}
			if (!wall && temporary == null && dirtAnchor == null && !anchored
				&& world.getBlockState(pos.below()).isAir() && !plan.containsKey(pos.below())) {
				var base = pos.below();
				if (p.getEyePosition().distanceTo(Vec3.atCenterOf(pos)) <= p.blockInteractionRange()
					&& BuildPlacement.find(client, base, Blocks.DIRT.defaultBlockState(), p.position(), onScaffold) != null) {
					temporary = base;
					dirtAnchor = base;
					accessScaffold = false;
					release(client);
					return;
				}
			}
			defer(client, target);
			return;
		}
		var candidate = adjust ? null : placement.hit();
		boolean sneak = adjust ? fill && !onScaffold : placement.sneak();
		Vec3 aim = adjust ? world.getBlockState(pos).getShape(world, pos).bounds().getCenter().add(Vec3.atLowerCornerOf(pos)) : candidate.getLocation();
		if (adjust) {
			var ray = world.clip(new net.minecraft.world.level.ClipContext(p.getEyePosition(), aim,
				net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
			if (!ray.getBlockPos().equals(pos) || p.getEyePosition().distanceTo(aim) > p.blockInteractionRange()) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
		}
		if (!equip(client, item)) return;
		walk.hold(client, sneak);
		lockedPlacement = placement;
		// The player's eye interpolates between poses. Keep the same face while
		// braking and never chase a different exposed sliver on each frame.
		if (p.isShiftKeyDown() != sneak || p.getDeltaMovement().horizontalDistanceSqr() > .001 || ++settleTicks < 3) return;
		if (!walk.aim(client, aim)) {
			aligned = null;
			return;
		}
		// The server processes the look packet on the following client tick.
		if (!pos.equals(aligned)) {
			aligned = pos;
			return;
		}
		var hit = currentHit(client);
		if (hit == null
			|| !hit.getBlockPos().equals(adjust ? pos : candidate.getBlockPos())
			|| !adjust && (hit.getDirection() != candidate.getDirection()
				|| !(item instanceof net.minecraft.world.item.BlockItem) && hit.getLocation().distanceTo(candidate.getLocation()) > .08)) {
			if (++missedTicks >= 4) {
				release(client);
				if (!approachPlacement(client, pos, attempt + 1, adjust ? null : desired)) defer(client, target);
			}
			return;
		}
		if (!adjust && item instanceof net.minecraft.world.item.BlockItem) {
			var context = new net.minecraft.world.item.context.BlockPlaceContext(p, InteractionHand.MAIN_HAND, p.getMainHandItem(), hit);
			if (!BuildPlacement.predictsAt(context, pos, desired)) {
				defer(client, target);
				return;
			}
		}
		var result = item == Items.WATER_BUCKET || item == Items.LAVA_BUCKET
			? client.gameMode.useItem(p, InteractionHand.MAIN_HAND)
			: client.gameMode.useItemOn(p, InteractionHand.MAIN_HAND, hit);
		lockedPlacement = null;
		aligned = null;
		settleTicks = missedTicks = 0;
		if (result.consumesAction()) {
			editingSign = desired.getBlock() instanceof net.minecraft.world.level.block.SignBlock;
			p.swing(InteractionHand.MAIN_HAND, p.getMainHandItem().getInteractAnimation(), false);
			if (temporary != null && world.getBlockState(pos).is(desired.getBlock()) && !supports.contains(pos)) {
				supports.push(pos);
				saveSupports();
			}
		}
		if (temporary == null && !adjust || !result.consumesAction()) failures.merge(target, 1, Integer::sum);
		delay = !adjust && temporary == null && desired.isCollisionShapeFullBlock(world, pos) ? 1 : 5;
	}

	// A turn can invalidate the rendered selection before the next frame.
	private static BlockHitResult currentHit(Minecraft client) {
		var player = client.player;
		if (client.getCameraEntity() != player || !(client.hitResult instanceof BlockHitResult shown)
			|| shown.getType() != HitResult.Type.BLOCK) return null;
		HitResult fresh = player.raycastHitResult(1.0F, player);
		if (!(fresh instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK
			|| !hit.getBlockPos().equals(shown.getBlockPos()) || hit.getDirection() != shown.getDirection()
			|| player.getEyePosition().distanceTo(hit.getLocation()) > player.blockInteractionRange()) return null;
		return hit;
	}

	private void orientRun(Minecraft client) {
		if (sweepEnd != null || rowDirection != null && lastCompleted != null
			&& lastCompleted.relative(rowDirection).equals(layer.peek())) return;
		var first = layer.peek();
		var state = plan.get(first);
		if (!state.isCollisionShapeFullBlock(client.level, first) || failures.containsKey(first)
			|| lastCompleted != null && lastCompleted.distSqr(first) == 1 && plan.get(lastCompleted).is(state.getBlock())
				&& !BuildRows.isSurface(plan, first, BuildPlacement.material(state))) return;
		var player = client.player;
		var feet = player.blockPosition();
		if (!player.onGround() || BuildWalk.climbable(client, feet) || BuildWalk.climbable(client, feet.below())) return;
		var eye = player.getEyePosition();
		// Choose the longest straight, reachable sweep. Every cell after the
		// seed will have the preceding block's exposed face toward the player.
		var best = new ArrayList<BlockPos>();
		double bestCost = Double.POSITIVE_INFINITY;
		var pending = new HashSet<>(layer);
		for (var seed : layer) {
			if (!plan.get(seed).is(state.getBlock()) || seed.distSqr(first) > 25
				|| failures.containsKey(seed) || !client.level.getBlockState(seed).canBeReplaced()
				|| eye.distanceTo(Vec3.atCenterOf(seed)) > player.blockInteractionRange() + .5) continue;
			for (var direction : Direction.Plane.HORIZONTAL) {
				var sweep = new ArrayList<BlockPos>();
				for (var pos = seed; pending.contains(pos) && plan.get(pos).is(state.getBlock()); pos = pos.relative(direction)) {
					var offset = eye.subtract(Vec3.atCenterOf(pos));
					if (offset.x * direction.getStepX() + offset.z * direction.getStepZ() < .05
						|| !client.level.getBlockState(pos).canBeReplaced()
						|| player.getBoundingBox().intersects(new net.minecraft.world.phys.AABB(pos))) break;
					if (!sweep.isEmpty()) {
						var face = Vec3.atCenterOf(sweep.getLast()).relative(direction, .501);
						if (eye.distanceTo(face) > player.blockInteractionRange() - .05) break;
						var ray = client.level.clip(new net.minecraft.world.level.ClipContext(eye, face,
							net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, player));
						if (ray.getType() != HitResult.Type.MISS) break;
					}
					sweep.add(pos);
				}
				if (sweep.size() < 2 || sweep.size() < best.size() || !sweep.contains(first) && first.distSqr(seed) > 4) continue;
				double cost = first.distSqr(seed) + (lastCompleted == null ? 0 : lastCompleted.distSqr(sweep.getLast()));
				if (sweep.size() == best.size() && cost >= bestCost) continue;
				if (BuildPlacement.find(client, seed, plan.get(seed), player.position(), false) == null) continue;
				best = sweep;
				bestCost = cost;
			}
		}
		if (!best.isEmpty()) sweepEnd = best.getLast();
		for (var pos : best.reversed()) {
			layer.remove(pos);
			layer.addFirst(pos);
		}
	}

	private boolean continueRow(Minecraft client, BlockPos pos, BlockState desired) {
		var player = client.player;
		if (ticks > 32 || !player.onGround() || lockedPlacement != null) return false;
		var direction = Direction.getApproximateNearest(pos.getX() - lastCompleted.getX(), 0, pos.getZ() - lastCompleted.getZ());
		var eye = player.getEyePosition();
		// Prefer extending the exposed end towards the player, then try the floor from a parallel lane.
		for (var face : new Direction[]{direction, Direction.UP}) {
			var anchor = pos.relative(face.getOpposite());
			var support = client.level.getBlockState(anchor);
			if (!support.isCollisionShapeFullBlock(client.level, anchor)) continue;
			boolean sneak = !BuildPlacement.standingAnchor(support) || support.getMenuProvider(client.level, anchor) != null;
			var point = Vec3.atCenterOf(anchor).relative(face, .499);
			if (eye.distanceTo(point) > player.blockInteractionRange() - .1) {
				if (face == Direction.UP && ticks < 24 && walk.followRow(client, pos, direction, point, sneak)) {
					rowMotion = direction;
					walk.aim(client, point);
					return true;
				}
				continue;
			}
			var ray = client.level.clip(new net.minecraft.world.level.ClipContext(eye, point,
				net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, player));
			if (ray.getType() != HitResult.Type.BLOCK || !ray.getBlockPos().equals(anchor) || ray.getDirection() != face) continue;
			walk.aim(client, point);
			var offset = eye.subtract(point);
			boolean fillingTowardPlayer = face == direction && offset.x * direction.getStepX() + offset.z * direction.getStepZ() > 1;
			if (!fillingTowardPlayer && walk.followRow(client, pos, direction, point, sneak)) rowMotion = direction;
			else {
				walk.hold(client, sneak);
				rowMotion = null;
			}
			var hit = currentHit(client);
			if (player.isShiftKeyDown() != sneak || hit == null || !hit.getBlockPos().equals(anchor) || hit.getDirection() != face) return true;
			var context = new net.minecraft.world.item.context.BlockPlaceContext(player, InteractionHand.MAIN_HAND, player.getMainHandItem(), hit);
			if (!BuildPlacement.predictsAt(context, pos, desired)) return false;
			var result = client.gameMode.useItemOn(player, InteractionHand.MAIN_HAND, hit);
			if (result.consumesAction()) player.swing(InteractionHand.MAIN_HAND, player.getMainHandItem().getInteractAnimation(), false);
			failures.merge(pos, 1, Integer::sum);
			delay = 0;
			return true;
		}
		return false;
	}

	private void stockContainer(Minecraft client) {
		if (stock.isEmpty()) {
			finish(client, "Finished checking schematic container slots.");
			return;
		}
		var p = client.player;
		var entry = stock.getFirst();
		var pos = entry.pos();
		currentTarget = pos;
		var menu = p.containerMenu;
		var state = plan.get(pos);
		var actual = client.level.getBlockState(pos);
		if (++ticks > 320 || !actual.is(state.getBlock())) {
			finish(client, "Check container access at " + pos.toShortString());
			return;
		}
		if (openWait > 0) {
			if (stockMenu != null && stockMenu != menu) {
				finish(client, "Container changed before confirming slot " + entry.slot() + " at " + pos.toShortString());
				return;
			}
			if (menu == p.inventoryMenu) {
				if (--openWait == 0) finish(client, "Container did not open at " + pos.toShortString());
				return;
			}
			int menuSlot = entry.slot();
			int capacity = BuildContents.capacity(state);
			boolean chest = state.getBlock() instanceof ChestBlock;
			if (chest) {
				var type = state.getValue(ChestBlock.TYPE);
				var facing = state.getValue(ChestBlock.FACING);
				if (actual.getValue(ChestBlock.TYPE) != type || actual.getValue(ChestBlock.FACING) != facing) {
					finish(client, "Chest state does not match the schematic at " + pos.toShortString());
					return;
				}
				if (type != ChestType.SINGLE) {
					var otherPos = pos.relative(ChestBlock.getConnectedDirection(state));
					var otherPlan = plan.get(otherPos);
					var otherActual = client.level.getBlockState(otherPos);
					var opposite = type == ChestType.LEFT ? ChestType.RIGHT : ChestType.LEFT;
					if (otherPlan == null || !otherPlan.is(state.getBlock()) || otherPlan.getValue(ChestBlock.TYPE) != opposite
						|| otherPlan.getValue(ChestBlock.FACING) != facing || !otherActual.is(state.getBlock())
						|| otherActual.getValue(ChestBlock.TYPE) != opposite || otherActual.getValue(ChestBlock.FACING) != facing) {
						finish(client, "Double chest partner does not match the schematic at " + pos.toShortString());
						return;
					}
					if (ChestBlock.getBlockType(state) == DoubleBlockCombiner.BlockType.SECOND) menuSlot += capacity;
					capacity *= 2;
				}
			}
			boolean validMenu = state.is(Blocks.HOPPER) ? menu instanceof HopperMenu
				: chest || state.is(Blocks.BARREL) ? menu instanceof ChestMenu
				: state.getBlock() instanceof ShulkerBoxBlock ? menu instanceof ShulkerBoxMenu : menu instanceof DispenserMenu;
			long containerSlots = menu.slots.stream().filter(slot -> slot.container != p.getInventory()).count();
			if (!validMenu || containerSlots != capacity || menuSlot >= capacity
				|| menu.getSlot(menuSlot).container == p.getInventory() || !menu.getCarried().isEmpty()) {
				finish(client, "Unexpected container layout or cursor item at " + pos.toShortString());
				return;
			}
			var destination = menu.getSlot(menuSlot);
			var existing = destination.getItem();
			var expected = entry.item().getDefaultInstance();
			if (!existing.isEmpty() && (!ItemStack.isSameItemSameComponents(existing, expected) || existing.getCount() != entry.count())) {
				finish(client, "Occupied slot at " + pos.toShortString() + " left unchanged.");
				return;
			}
			if (existing.isEmpty()) {
				if (stockMenu != null || !destination.mayPlace(expected)) {
					finish(client, "Could not confirm container slot " + entry.slot() + " at " + pos.toShortString());
					return;
				}
				var source = menu.slots.stream().filter(slot -> slot.container == p.getInventory()
					&& slot.getItem().getCount() >= entry.count()
					&& ItemStack.isSameItemSameComponents(slot.getItem(), expected)).findFirst();
				if (source.isEmpty()) {
					p.closeContainer();
					openWait = 0;
					requestMaterials(client, entry.item(), entry.count());
					return;
				}
				int from = source.get().index;
				int available = source.get().getItem().getCount();
				client.gameMode.handleContainerInput(menu.containerId, from, 0, ContainerInput.PICKUP, p);
				if (available == entry.count()) client.gameMode.handleContainerInput(menu.containerId, menuSlot, 0, ContainerInput.PICKUP, p);
				else {
					for (int i = 0; i < entry.count(); i++)
						client.gameMode.handleContainerInput(menu.containerId, menuSlot, 1, ContainerInput.PICKUP, p);
					client.gameMode.handleContainerInput(menu.containerId, from, 0, ContainerInput.PICKUP, p);
				}
				stockMenu = menu;
				delay = 6;
				return;
			}
			p.closeContainer();
			progress(client, (stockMenu == null ? "Checked" : "Filled") + " container slot " + entry.slot() + " at " + pos.toShortString() + ".");
			stockMenu = null;
			stock.removeFirst();
			checkedStock++;
			requested = null;
			ticks = openWait = 0;
			delay = 6;
			return;
		}

		var center = Vec3.atCenterOf(pos);
		var sight = client.level.clip(new net.minecraft.world.level.ClipContext(p.getEyePosition(), center,
			net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
		if (!sight.getBlockPos().equals(pos) || p.getEyePosition().distanceTo(center) > p.blockInteractionRange()) {
			walk.approach(client, pos, ticks / 60);
			return;
		}
		walk.stop(client);
		if (!walk.aim(client, center) || p.isShiftKeyDown()) return;
		var hit = currentHit(client);
		if (hit == null || !hit.getBlockPos().equals(pos)) return;
		client.gameMode.useItemOn(p, InteractionHand.MAIN_HAND, hit);
		openWait = 30;
		delay = 6;
	}

	private boolean removableBase(Minecraft client, BlockPos base) {
		if (supports.contains(base.below()) && BuildWalk.scaffold(client, base.below())) return false;
		for (var pos = base; BuildWalk.scaffold(client, pos); pos = pos.above()) {
			if (!supports.contains(pos)) return false;
			for (var direction : Direction.Plane.HORIZONTAL) {
				var neighbor = pos.relative(direction);
				if (BuildWalk.scaffold(client, neighbor) && !supports.contains(neighbor)) return false;
			}
		}
		return true;
	}

	private BlockPos columnTop(Minecraft client, BlockPos column, BlockPos target) {
		var world = client.level;
		int height = target.getY();
		for (var direction : Direction.Plane.HORIZONTAL) {
			var side = column.relative(direction).atY(target.getY());
			for (int y = target.getY() + 1; y >= target.getY() - 1; y--) {
				var landing = side.atY(y);
				if (world.getBlockState(landing).isCollisionShapeFullBlock(world, landing)
					&& world.getBlockState(landing.above()).getCollisionShape(world, landing.above()).isEmpty()
					&& world.getBlockState(landing.above(2)).getCollisionShape(world, landing.above(2)).isEmpty()) {
					height = Math.max(height, y);
					break;
				}
			}
		}
		// Include the landing level; feet then clear the lip by a full block.
		return column.atY(height + 1);
	}

	private BlockPos bridgeStep(Minecraft client, BlockPos target, boolean clearTarget) {
		var world = client.level;
		var player = client.player;
		var feet = player.blockPosition();
		if (!world.getBlockState(feet.below()).isCollisionShapeFullBlock(world, feet.below())) return null;
		var dirt = Blocks.DIRT.defaultBlockState();
		BlockPos best = null;
		double bestDistance = clearTarget ? Double.POSITIVE_INFINITY : feet.distSqr(target);
		for (var direction : Direction.Plane.HORIZONTAL) {
			var stand = feet.relative(direction);
			var support = stand.below();
			if (clearTarget && (stand.equals(target) || stand.above().equals(target))) continue;
			double distance = stand.distSqr(target);
			if (distance >= bestDistance || support.distSqr(target) > 25 || plan.containsKey(support)
				|| !world.hasChunkAt(support) || !world.getBlockState(support).isAir()
				|| !world.getBlockState(stand).isAir() || !world.getBlockState(stand.above()).isAir()) continue;
			if (BuildPlacement.find(client, support, dirt, player.position(), false) == null) continue;
			if (BuildPlacement.find(client, target, plan.get(target), Vec3.atBottomCenterOf(stand), false) == null) continue;
			best = support;
			bestDistance = distance;
		}
		return best;
	}

	private BlockPos scaffoldStep(Minecraft client, BlockPos target) {
		var world = client.level;
		var floor = client.player.blockPosition();
		var scaffold = Blocks.SCAFFOLDING.defaultBlockState();
		boolean onScaffold = BuildWalk.scaffold(client, floor) || BuildWalk.scaffold(client, floor.below());
		// Reuse the nearest column even if the next extension requires a different stand.
		BlockPos column = null;
		double nearest = Double.POSITIVE_INFINITY;
		for (var support : supports) {
			if (!BuildWalk.scaffold(client, support) || BuildWalk.scaffold(client, support.above())) continue;
			double distance = support.atY(target.getY()).distSqr(target);
			if (distance <= 36 && distance < nearest) {
				column = support;
				nearest = distance;
			}
		}
		if (column != null) {
			var extension = column.above();
			columnTop = columnTop(client, extension, target);
			if (extension.getY() > columnTop.getY() || plan.containsKey(extension) || !world.getBlockState(extension).isAir()) return null;
			return extension;
		}
		BlockPos best = null;
		double bestScore = Double.MAX_VALUE;
		for (int dx = -3; dx <= 3; dx++) {
			for (int dz = -3; dz <= 3; dz++) {
				if (dx * dx + dz * dz == 0 || dx * dx + dz * dz > 10) continue;
				var landing = target.offset(dx, 0, dz);
				if (!world.hasChunkAt(landing) || !world.getBlockState(landing.above()).isAir() || !world.getBlockState(landing.above(2)).isAir()) continue;
				var next = landing;
				while (next.getY() >= Math.max(world.getMinY() + 1, floor.getY() - 5)
					&& world.getBlockState(next).isAir() && !plan.containsKey(next)) {
					var below = next.below();
					boolean existing = supports.contains(below) && BuildWalk.scaffold(client, below);
					if (existing || world.getBlockState(below).isCollisionShapeFullBlock(world, below)) {
						double score = floor.distSqr(next) * .5 + dx * dx + dz * dz - (existing ? 12 : 0);
						if (score < bestScore && !next.equals(floor)
							&& BuildPlacement.find(client, next, scaffold, client.player.position(), onScaffold) != null) {
							best = next;
							bestScore = score;
						}
						break;
					}
					next = below;
				}
			}
		}
		if (best != null) columnTop = columnTop(client, best, target);
		return best;
	}

	private void defer(Minecraft client, BlockPos target) {
		dirtFoothold = null;
		dirtAnchor = null;
		sweepEnd = null;
		columnTop = null;
		release(client);
		failures.merge(target, 1, Integer::sum);
		if (!layer.isEmpty()) {
			// Retry an interrupted run from a new angle before leaving the row.
			boolean retry = lastCompleted != null && failures.get(target) <= 4
				&& sameRow(lastCompleted, target, BuildPlacement.material(plan.get(lastCompleted)))
				&& rowNeedsWork(client, target);
			if (!retry) layer.addLast(layer.removeFirst());
			if (!retry && lastCompleted != null) {
				preferReadyNeighbor(client, lastCompleted, BuildPlacement.material(plan.get(lastCompleted)), target);
			}
		}
		temporary = null;
		accessScaffold = false;
		ticks = 0;
	}

	private void preferReadyNeighbor(Minecraft client, BlockPos from, Item item, BlockPos skip) {
		var next = layer.peek();
		if (next == null) return;
		// Finish a hole bounded by completed row blocks before changing items.
		BlockPos gap = null;
		double gapDistance = 49;
		for (var candidate : layer) {
			double distance = client.player.blockPosition().distSqr(candidate);
			if (candidate.equals(skip) || distance > gapDistance || failures.getOrDefault(candidate, 0) > 4
				|| BuildPlacement.material(plan.get(candidate)) != item || !rowNeedsWork(client, candidate)) continue;
			for (var direction : new Direction[]{Direction.EAST, Direction.SOUTH}) {
				if (!completedRowBlock(client, candidate.relative(direction), item)
					|| !completedRowBlock(client, candidate.relative(direction.getOpposite()), item)) continue;
				gap = candidate;
				gapDistance = distance;
				break;
			}
		}
		if (gap != null) {
			layer.remove(gap);
			layer.addFirst(gap);
			return;
		}
		if (next != null && rowDirection != null && skip == null && sweepEnd == null) {
			var straight = from.relative(rowDirection);
			if (layer.contains(straight) && BuildPlacement.material(plan.get(straight)) == item
				&& failures.getOrDefault(straight, 0) <= 4 && rowNeedsWork(client, straight)) {
				layer.remove(straight);
				layer.addFirst(straight);
				return;
			}
		}
		if (next == null || !next.equals(skip) && from.distSqr(next) == 1 && BuildPlacement.material(plan.get(next)) == item) return;
		int longest = 0;
		Direction continuation = null;
		for (var direction : Direction.Plane.HORIZONTAL) {
			int length = 0;
			for (var pos = from.relative(direction); layer.contains(pos) && !pos.equals(skip)
				&& BuildPlacement.material(plan.get(pos)) == item
				&& failures.getOrDefault(pos, 0) <= 4 && rowNeedsWork(client, pos); pos = pos.relative(direction)) {
				length++;
			}
			if (length > longest) {
				longest = length;
				continuation = direction;
			}
		}
		if (continuation != null) {
			var neighbor = from.relative(continuation);
			layer.remove(neighbor);
			layer.addFirst(neighbor);
			return;
		}
		var player = client.player;
		var feet = player.blockPosition();
		boolean onScaffold = BuildWalk.scaffold(client, feet) || BuildWalk.scaffold(client, feet.below());
		if (BuildPlacement.material(plan.get(next)) == item && next.distSqr(feet) <= 100 && !next.equals(skip)) return;
		BlockPos best = null;
		double bestCost = Math.min(10, Math.sqrt(feet.distSqr(next)) + 6);
		for (var candidate : layer) {
			if (candidate.equals(skip) || candidate.distSqr(feet) > 100 || failures.getOrDefault(candidate, 0) != 0
				|| !rowNeedsWork(client, candidate)) continue;
			var desired = plan.get(candidate);
			if (BuildPlacement.material(desired) != item) continue;
			double cost = Math.sqrt(feet.distSqr(candidate));
			if (cost > bestCost) continue;
			if (BuildPlacement.find(client, candidate, desired, player.position(), onScaffold) == null) {
				boolean anchored = false;
				for (var side : Direction.values()) {
					if (!client.level.getBlockState(candidate.relative(side)).canBeReplaced()) {
						anchored = true;
						break;
					}
				}
				if (!anchored) continue;
				cost += 1.5;
			}
			if (cost > bestCost) continue;
			best = candidate;
			bestCost = cost;
		}
		if (best != null) {
			layer.remove(best);
			layer.addFirst(best);
		}
	}

	private boolean rowNeedsWork(Minecraft client, BlockPos pos) {
		var desired = plan.get(pos);
		var actual = client.level.getBlockState(pos);
		return !BuildPlacement.matches(actual, desired) && (actual.canBeReplaced()
			|| actual.is(desired.getBlock()) && desired.hasProperty(BlockStateProperties.OPEN)
				&& BuildPlacement.placeable(actual, desired));
	}

	private boolean completedRowBlock(Minecraft client, BlockPos pos, Item item) {
		var desired = plan.get(pos);
		return desired != null && BuildPlacement.material(desired) == item
			&& BuildPlacement.matches(client.level.getBlockState(pos), desired);
	}

	private boolean sameRow(BlockPos from, BlockPos target, Item item) {
		if (from.getY() != target.getY() || from.distSqr(target) > 49 || from.equals(target)
			|| from.getX() != target.getX() && from.getZ() != target.getZ()) return false;
		var direction = Direction.getNearest(target.subtract(from), null);
		for (var pos = from.relative(direction); ; pos = pos.relative(direction)) {
			var state = plan.get(pos);
			if (state == null || BuildPlacement.material(state) != item) return false;
			if (pos.equals(target)) return true;
		}
	}

	private boolean approachPlacement(Minecraft client, BlockPos pos, int attempt,
	                                  net.minecraft.world.level.block.state.BlockState desired) {
		Direction run = null;
		if (desired != null && temporary == null && lastCompleted != null && lastCompleted.distSqr(pos) == 1
			&& BuildPlacement.material(plan.get(lastCompleted)) == BuildPlacement.material(desired)) {
			run = Direction.getApproximateNearest(pos.getX() - lastCompleted.getX(), 0, pos.getZ() - lastCompleted.getZ());
		}
		return walk.approach(client, pos, attempt, desired, run);
	}

	private boolean equip(Minecraft client, Item item) {
		var p = client.player;
		var inventory = p.getInventory();
		if (p.getMainHandItem().is(item)) {
			requested = null;
			return true;
		}
		release(client);
		for (int slot = 0; slot < 36; slot++) {
			if (!inventory.getItem(slot).is(item)) continue;
			if (slot < 9) inventory.setSelectedSlot(slot);
			else client.gameMode.handleContainerInput(p.inventoryMenu.containerId, slot, inventory.getSelectedSlot(), ContainerInput.SWAP, p);
			requested = null;
			delay = 3;
			return false;
		}
		int count = item == Items.DIRT || item == Items.SCAFFOLDING ? 16 : (int) plan.entrySet().stream()
			.filter(entry -> BuildPlacement.material(entry.getValue()) == item && !BuildPlacement.matches(client.level.getBlockState(entry.getKey()), entry.getValue()))
			.limit(item.getDefaultMaxStackSize()).count();
		requestMaterials(client, item, 1, Math.max(1, count));
		return false;
	}

	// Tools only speed up mining; anything can be broken bare handed.
	// Equip the best tool of the family that is already available and never
	// pause the build to obtain one.
	private boolean equipTool(Minecraft client, Item tool) {
		var p = client.player;
		var inventory = p.getInventory();
		var suffix = toolFamilySuffix(tool);
		if (toolFamily(p.getMainHandItem(), suffix)) return true;
		release(client);
		int bestSlot = -1, bestTier = -1;
		for (int slot = 0; slot < 36; slot++) {
			var stack = inventory.getItem(slot);
			if (!toolFamily(stack, suffix)) continue;
			int tier = toolTier(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
			if (tier > bestTier) { bestTier = tier; bestSlot = slot; }
		}
		if (bestSlot < 0) return true;
		if (bestSlot < 9) inventory.setSelectedSlot(bestSlot);
		else client.gameMode.handleContainerInput(p.inventoryMenu.containerId, bestSlot, inventory.getSelectedSlot(), ContainerInput.SWAP, p);
		delay = 3;
		return false;
	}

	private static String toolFamilySuffix(Item tool) {
		var id = BuiltInRegistries.ITEM.getKey(tool).toString();
		int separator = id.lastIndexOf('_');
		return separator < 0 ? id : id.substring(separator);
	}

	private static boolean toolFamily(ItemStack stack, String suffix) {
		return !stack.isEmpty() && BuiltInRegistries.ITEM.getKey(stack.getItem()).toString().endsWith(suffix);
	}

	private static int toolTier(String id) {
		var path = id.substring(id.indexOf(':') + 1);
		if (path.startsWith("netherite_")) return 6;
		if (path.startsWith("diamond_")) return 5;
		if (path.startsWith("iron_") || path.startsWith("golden_")) return 4;
		if (path.startsWith("stone_")) return 3;
		if (path.startsWith("wooden_")) return 2;
		return 1;
	}

	private void skipMissing(Minecraft client, Item item) {
		release(client);
		requested = null;
		ticks = 0;
		if (stocking) {
			int before = stock.size();
			stock.removeIf(entry -> entry.item() == item);
			skippedStock += before - stock.size();
			return;
		}
		for (var iterator = layer.iterator(); iterator.hasNext();) {
			var pos = iterator.next();
			var desired = plan.get(pos);
			if (desired != null && BuildPlacement.material(desired) == item) {
				skippedForMissing.add(pos);
				iterator.remove();
			}
		}
		temporary = columnTop = dirtFoothold = dirtAnchor = sweepEnd = null;
		accessScaffold = false;
	}

	private void requestMaterials(Minecraft client, Item item, int count) {
		requestMaterials(client, item, count, count);
	}

	private void requestMaterials(Minecraft client, Item item, int minimum, int desired) {
		var inventory = client.player.getInventory();
		var id = BuiltInRegistries.ITEM.getKey(item);
		if (unavailableItems.contains(item)) {
			skipMissing(client, item);
			return;
		}
		if (option("allowGive") && inventory.getFreeSlot() >= 0 && requested != item) {
			requested = item;
			client.player.connection.sendCommand("give @s " + id + " " + desired);
			progress(client, "Requested " + desired + " " + id + " with /give.");
			delay = 20;
			return;
		}
		if (!remote) {
			if (AutoBuildSettings.autoSkipMissing()) {
				unavailableItems.add(item);
				skipMissing(client, item);
				progress(client, "Skipped " + id + " and continued building without it.");
				return;
			}
			finish(client, "Need " + minimum + " " + id + ". Place the materials in your inventory and restart.");
			return;
		}
		release(client);
		missingItem = item;
		materialNeeds = layerMaterialNeeds(client, item);
		int requestedLayerCount = 1;
		for (var need : materialNeeds) {
			var entry = need.getAsJsonObject();
			if (entry.get("itemId").getAsString().equals(id.toString())) {
				requestedLayerCount = entry.get("count").getAsInt();
				break;
			}
		}
		missingCount = Math.max(minimum, requestedLayerCount);
		desiredCount = desired;
		var items = new LinkedHashSet<String>();
		for (var entry : plan.entrySet()) {
			var state = entry.getValue();
			if (!verified.contains(entry.getKey()) && !skipFluid(state))
				items.add(BuiltInRegistries.ITEM.getKey(BuildPlacement.material(state)).toString());
		}
		for (var entry : stock) items.add(BuiltInRegistries.ITEM.getKey(entry.item()).toString());
		items.add(BuiltInRegistries.ITEM.getKey(Items.SCAFFOLDING).toString());
		items.add(BuiltInRegistries.ITEM.getKey(Items.DIRT).toString());
		items.add(id.toString());
		requiredItems = items;
		if (materialNeeds.isEmpty()) {
			var need = new JsonObject();
			need.addProperty("itemId", id.toString());
			need.addProperty("count", missingCount);
			materialNeeds.add(need);
		}
		materialsRequest++;
		progress(client, "Waiting for " + minimum + " " + id + ".");
	}

	private JsonArray layerMaterialNeeds(Minecraft client, Item requestedItem) {
		var needed = new LinkedHashMap<Item, Integer>();
		for (var pos : layer) {
			var desired = plan.get(pos);
			if (desired == null || verified.contains(pos) || skipFluid(desired) || BuildPlacement.matches(client.level.getBlockState(pos), desired)) continue;
			var material = BuildPlacement.material(desired);
			needed.merge(material, 1, Integer::sum);
		}
		needed.putIfAbsent(requestedItem, 1);
		var result = new JsonArray();
		var inventory = client.player.getInventory();
		int freeSlots = 0;
		for (int slot = 0; slot < 36; slot++) if (inventory.getItem(slot).isEmpty()) freeSlots++;
		for (var entry : needed.entrySet()) {
			int owned = 0;
			int matchingRoom = 0;
			for (int slot = 0; slot < 36; slot++) {
				var stack = inventory.getItem(slot);
				if (stack.is(entry.getKey())) {
					owned += stack.getCount();
					matchingRoom += Math.max(0, stack.getMaxStackSize() - stack.getCount());
				}
			}
			int maxStack = entry.getKey().getDefaultMaxStackSize();
			int capacity = owned + matchingRoom + freeSlots * maxStack;
			int target = Math.min(Math.min(maxStack, entry.getValue()), capacity);
			int emptySlotsNeeded = Math.max(0, (target - owned - matchingRoom + maxStack - 1) / maxStack);
			freeSlots = Math.max(0, freeSlots - emptySlotsNeeded);
			if (owned >= target && entry.getKey() != requestedItem) continue;
			var need = new JsonObject();
			need.addProperty("itemId", BuiltInRegistries.ITEM.getKey(entry.getKey()).toString());
			need.addProperty("count", Math.max(1, target));
			result.add(need);
		}
		return result;
	}
}
