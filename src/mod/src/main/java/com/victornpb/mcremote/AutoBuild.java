package com.victornpb.mcremote;

import java.util.*;
import static com.victornpb.mcremote.BuildDebug.object;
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
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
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
	private final RemoteInput input;
	private final BuildWalk walk;
	private boolean singleStep;
	private final Deque<Sample> trace = new ArrayDeque<>();
	private record Sample(long time, Vec3 pos, Vec3 velocity, boolean ground, BlockPos target, BlockPos stand,
		Set<String> controls, String phase, int done) {}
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
	private BlockPos scaffoldColumn;
	private BlockPos dirtFoothold;
	private BlockPos dirtAnchor;
	private Item requested;
	private int delay, ticks, originalSlot;
	private boolean mining, editingSign, repairSigns;
	private boolean repairFacing;
	private Path journal;
	private enum UsePhase { APPROACH, SETTLE, AIM, VERIFY_HIT, WAIT_FOR_CHANGE }
	private UsePhase usePhase = UsePhase.APPROACH;
	private final BuildLayerPlanner layerPlanner = new BuildLayerPlanner();
	private BlockPos lastCompleted;
	private BlockPos surfaceAttempt;
	private BlockPos clicked;
	private BlockState beforeClick;
	private int confirmationTicks;
	private BuildPlacement.Placement lockedPlacement;
	private int settleTicks, missedTicks;
	private java.util.concurrent.CompletableFuture<Boolean> emptyDispenser;
	private String status = "Idle";
	private final List<BuildContents.Stack> stock = new ArrayList<>();
	private boolean stocking;
	private int openWait;
	private Object stockMenu;
	private int equipTargetSlot = -1;
	private boolean waitingForInventory = false;
	private int equipSelectedSlot = -1;
	private ItemStack equipSourceBefore = ItemStack.EMPTY;
	private ItemStack equipDestinationBefore = ItemStack.EMPTY;
	private boolean equipSwapSent;
	private int equipSwapWait;
	private Object worldIdentity;
	private boolean remote, fillContainers, paused;
	private JsonObject settings;
	private Item missingItem;
	private boolean missingPaused;
	private final Set<Item> unavailableItems = new HashSet<>();
	private final Set<Item> runtimeSkipped = new HashSet<>();
	private final Map<Item, String> materialSkipReasons = new HashMap<>();
	private JsonObject materials;
	private final Set<BlockPos> skippedForMissing = new HashSet<>();
	private int skippedStock;
	private int missingCount, desiredCount, materialsRequest;
	private boolean hotbarRequest;
	private JsonArray materialNeeds = new JsonArray();
	private int total, totalStock, remainingStock, checkedStock;
	private JsonObject buildBounds;
	private Set<String> requiredItems = Set.of();
	private BlockPos currentTarget;
	private final Set<BlockPos> verified = new HashSet<>();
	private final Deque<JsonObject> steps = new ArrayDeque<>();
	private final Deque<JsonObject> queueSteps = new ArrayDeque<>();
	private final Map<BlockPos, String> recordedSkips = new HashMap<>();
	private BuildLayerPlanner.Selection loggedSelection;
	private enum EscapePhase { AIM, JUMP, CONFIRM, EXIT, CLEANUP }
	private record PocketEscape(BlockPos support, BlockPos landing, BlockState state) {}
	private final Set<BlockPos> failedPocketEscapes = new HashSet<>();
	private PocketEscape pocketEscape;
	private EscapePhase escapePhase;
	private int escapeTicks, escapePhaseTicks, escapeJumps;
	private BuildPlacement.Placement escapePlacement;
	private boolean escapeExitMoving;

	AutoBuild(RemoteInput input) {
		this.input = input;
		this.walk = new BuildWalk(input);
	}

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
			case "retry-target", "replan" -> {
				if (!paused || plan == null || layer.isEmpty() || temporary != null || pocketEscape != null
					|| waitingForInventory || missingItem != null || !layer.peek().equals(currentTarget))
					throw new IllegalArgumentException("Pause on a normal schematic target first.");
				release(client);
				ticks = delay = 0;
				surfaceAttempt = dirtAnchor = dirtFoothold = null;
				if (action.get("operation").getAsString().equals("replan")) {
					layerPlanner.failed(currentTarget);
					layer.addLast(layer.removeFirst());
					currentTarget = null;
					progress(client, "Discarded route. Selecting another target on resume.");
				} else {
					walk.changedWorld();
					failures.remove(currentTarget);
					failedPocketEscapes.clear();
					progress(client, "Cleared movement failures. Retrying target on resume.");
				}
			}
			case "pause", "resume", "step" -> {
				if (plan == null) throw new IllegalArgumentException("No Auto Build run is active.");
				boolean step = action.get("operation").getAsString().equals("step");
				if (step && (!paused || stocking || missingItem != null))
					throw new IllegalArgumentException("Pause during building before stepping.");
				singleStep = step;
				paused = action.get("operation").getAsString().equals("pause");
				if (paused) release(client);
				else if (remote && action.has("settings")) {
					settings = parseOptions(action.getAsJsonObject("settings"));
					fillContainers = option("fillContainers");
					totalStock = fillContainers ? stock.size() + checkedStock : 0;
					total = (int) plan.values().stream().filter(state -> !skipFluid(state)).count();
					verified.removeIf(pos -> skipFluid(plan.get(pos)));
					unavailableItems.removeIf(item -> !runtimeSkipped.contains(item));
					applyIgnoredItems();
					materials = materialBreakdown();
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
				if (hotbarRequest && !Set.of("materials-ready", "materials-failed").contains(action.get("operation").getAsString()))
					throw new IllegalArgumentException("Hotbar preparation must be confirmed or stopped.");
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
						markUnavailable(item);
						materialSkipReasons.put(item, "Missing material policy. " + reason);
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
					markUnavailable(item);
					materialSkipReasons.put(item, "Skipped by request");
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
				for (int slot = 0; slot < (hotbarRequest ? 9 : 36); slot++) {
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
			"buyAuction", "stashInventory", "fillContainers", "strictLayers", "removeWrong", "removeExtra", "autoTool")) {
			var value = options == null ? null : options.get(key);
			if (value != null && (!value.isJsonPrimitive() || !value.getAsJsonPrimitive().isBoolean()))
				throw new IllegalArgumentException("Invalid Auto Build setting: " + key);
			parsed.addProperty(key, value == null ? key.equals("skipWater") || key.equals("skipLava") || key.equals("autoTool") : value.getAsBoolean());
		}
		var ignored = new JsonArray();
		var items = options == null ? null : options.get("ignoreItems");
		if (items != null) {
			if (!items.isJsonArray()) throw new IllegalArgumentException("Invalid Auto Build setting: ignoreItems");
			for (var element : items.getAsJsonArray()) {
				if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isString())
					throw new IllegalArgumentException("Invalid Auto Build setting: ignoreItems");
				ignored.add(element.getAsString());
			}
		}
		parsed.add("ignoreItems", ignored);
		for (var key : List.of("groupingRadius", "maxWalkBetweenPlacements")) {
			var value = options == null ? null : options.get(key);
			if (value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isNumber())
				parsed.add(key, value);
		}
		return parsed;
	}

	private String debugPhase() {
		if (plan == null) return "idle";
		if (paused) return "paused";
		if (missingItem != null) return "materials";
		if (stocking) return "containers";
		if (pocketEscape != null) return "escape-" + escapePhase;
		if (waitingForInventory) return "equip";
		if (mining) return "mining";
		if (walk.moving) return "moving";
		return usePhase.name();
	}

	JsonObject debug(Minecraft client, JsonObject query) {
		var world = client.level;
		var p = client.player;
		var out = object("version", 1, "at", System.currentTimeMillis(), "active", plan != null,
			"phase", debugPhase(), "paused", paused, "status", status, "completed", verified.size(), "total", total,
			"target", currentTarget, "last", lastCompleted, "bounds", buildBounds, "settings", settings);
		if (world == null || p == null) return out;
		out.addProperty("dimension", world.dimension().identifier().toString());
		out.addProperty("gameTime", world.getGameTime());
		out.add("player", BuildDebug.player(client, query.has("inventory") && query.get("inventory").getAsBoolean()));
		out.add("walk", walk.debug());
		out.add("planner", layerPlanner.debug());
		out.add("execution", object("ticks", ticks, "delay", delay, "step", singleStep, "phase", usePhase,
			"clicked", clicked, "before", beforeClick, "wait", confirmationTicks, "settle", settleTicks,
			"missed", missedTicks, "mining", mining, "face", lockedPlacement == null ? null : lockedPlacement.hit(),
			"sneak", lockedPlacement == null ? null : lockedPlacement.sneak(), "surfaceAttempt", surfaceAttempt,
			"temporary", temporary, "scaffold", accessScaffold, "column", scaffoldColumn, "top", columnTop,
			"anchor", dirtAnchor, "foothold", dirtFoothold, "supports", supports, "blockedSupports", blockedSupports,
			"escape", pocketEscape == null ? null : object("phase", escapePhase, "support", pocketEscape.support(),
				"landing", pocketEscape.landing(), "ticks", escapeTicks, "jumps", escapeJumps),
			"failedEscapes", failedPocketEscapes, "missing", missingItem, "needed", missingCount, "requested", requested,
			"unavailable", unavailableItems, "stockRemaining", stock.size(), "equipSlot", equipTargetSlot,
			"waitingForInventory", waitingForInventory, "swapWait", equipSwapWait));
		var failed = new JsonArray();
		failures.entrySet().stream().limit(64).forEach(e -> failed.add(BuildDebug.array(e.getKey(), e.getValue())));
		out.add("queue", object("remaining", layer.size(), "positions", layer, "blocked", blocked,
			"skipped", skippedForMissing, "failures", failed, "retryPass", retriedBlocked));
		var events = new JsonArray();
		steps.stream().skip(Math.max(0, steps.size() - query.get("steps").getAsInt())).forEach(e -> events.add(e.deepCopy()));
		out.add("steps", events);
		var history = new JsonArray();
		trace.stream().skip(Math.max(0, trace.size() - query.get("history").getAsInt())).forEach(t ->
			history.add(BuildDebug.array(t.time(), t.pos(), t.velocity(), t.ground(), t.target(), t.stand(),
				t.controls(), t.phase(), t.done())));
		out.add("history", history);
		if (currentTarget != null) out.add("cell", debugCell(client, currentTarget));
		if (query.has("radius") || query.has("center")) {
			var center = switch (query.has("center") ? query.get("center").getAsString() : "player") {
				case "player" -> p.blockPosition();
				case "target" -> {
					if (currentTarget == null) throw new IllegalArgumentException("No current target");
					yield currentTarget;
				}
				default -> BuildDebug.coordinates(query.get("center").getAsString());
			};
			out.add("region", BuildDebug.region(client, center, query.has("radius") ? query.get("radius").getAsInt() : 2,
				plan == null ? Map.of() : plan));
		}
		if (query.has("planLimit") || query.has("planOffset")) {
			int offset = query.has("planOffset") ? query.get("planOffset").getAsInt() : 0;
			int limit = query.has("planLimit") ? query.get("planLimit").getAsInt() : 100;
			var page = new JsonArray();
			if (plan != null) plan.keySet().stream().skip(offset).limit(limit).forEach(pos -> page.add(debugCell(client, pos)));
			out.add("plan", object("offset", offset, "size", plan == null ? 0 : plan.size(), "cells", page));
		}
		if (query.has("probe")) {
			var pos = BuildDebug.coordinates(query.get("probe").getAsString());
			if (!world.hasChunkAt(pos) || pos.distSqr(p.blockPosition()) > 32 * 32)
				throw new IllegalArgumentException("Probe must be loaded and within 32 blocks");
			var cell = debugCell(client, pos);
			var actual = world.getBlockState(pos);
			var desired = plan == null ? null : plan.get(pos);
			var place = desired != null && !desired.isAir() && actual.canBeReplaced()
				? chestPlacementState(client, pos, placementState(desired, actual)) : null;
			cell.add("route", walk.probe(client, pos, place));
			cell.add("miningHit", BuildDebug.value(BuildPlacement.miningHit(client, pos, p.getEyePosition())));
			if (place != null) {
				var hit = BuildPlacement.find(client, pos, place, p.position(), BuildWalk.climbableFrom(client, p.blockPosition()));
				cell.addProperty("canSurvive", place.canSurvive(world, pos));
				cell.addProperty("overlap", BuildPlacement.overlapsPlayer(client, pos, place, p.position()));
				if (hit != null) cell.add("placement", object("hit", hit.hit(), "sneak", hit.sneak()));
			}
			out.add("probe", cell);
		}
		return out;
	}

	private JsonObject debugCell(Minecraft client, BlockPos pos) {
		var actual = client.level.hasChunkAt(pos) ? client.level.getBlockState(pos) : null;
		var desired = plan == null ? null : plan.get(pos);
		return object("pos", pos, "loaded", actual != null, "actual", actual, "expected", desired,
			"matches", actual == null || desired == null ? null : BuildPlacement.matches(actual, placementState(desired, actual)),
			"verified", verified.contains(pos), "blocked", blocked.contains(pos), "attempts", failures.getOrDefault(pos, 0),
			"skip", recordedSkips.get(pos));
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
			data.addProperty("prepareHotbar", hotbarRequest);
			data.addProperty("desiredCount", desiredCount);
			var items = new JsonArray();
			requiredItems.forEach(items::add);
			data.add("requiredItems", items);
			data.addProperty("materialsRequest", materialsRequest);
			data.add("materialNeeds", materialNeeds.deepCopy());
		}
		if (settings != null) data.add("settings", settings.deepCopy());
		if (materials != null) data.add("materials", materials);
		var recent = new JsonArray();
		java.util.stream.Stream.concat(queueSteps.stream(), steps.stream())
			.sorted(java.util.Comparator.comparingLong(step -> step.get("at").getAsLong())).forEach(recent::add);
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

	private List<String> optionStrings(String key) {
		var result = new ArrayList<String>();
		if (settings == null || !settings.has(key)) return result;
		for (var element : settings.getAsJsonArray(key)) result.add(element.getAsString());
		return result;
	}

	private void applyIgnoredItems() {
		for (var id : optionStrings("ignoreItems")) {
			var location = Identifier.tryParse(id);
			if (location == null) continue;
			var item = BuiltInRegistries.ITEM.getValue(location);
			if (item == null || item == Items.AIR) continue;
			unavailableItems.add(item);
		}
	}

	private void markUnavailable(Item item) {
		unavailableItems.add(item);
		runtimeSkipped.add(item);
	}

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
			.then(ClientCommands.literal("reset").executes(context -> {
				if (plan != null) {
					context.getSource().sendFeedback(Component.literal("Stop the current run before resetting supports."));
					return 0;
				}
				try {
					var removed = Files.deleteIfExists(journalPath(Minecraft.getInstance()));
					supports.clear();
					context.getSource().sendFeedback(Component.literal(removed
						? "Cleared saved supports. Start again to rebuild from the current placement."
						: "No saved supports to clear."));
				} catch (Exception error) {
					context.getSource().sendFeedback(Component.literal("Could not reset supports: " + error));
				}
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
				if (plan != null && !paused && client.player != null) {
					var p = client.player;
					if (trace.size() >= 200) trace.removeFirst();
					trace.addLast(new Sample(System.currentTimeMillis(), p.position(), p.getDeltaMovement(), p.onGround(),
						currentTarget, walk.destination(), walk.controls(), debugPhase(), verified.size()));
				}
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
		input.release(client);
		stock.clear();
		fillContainers = gateway && option("fillContainers");
		var snapshot = BuildPlan.read(client, loadItems || gateway ? stock : null, only, gateway && !loadItems && option("removeExtra"));
		if (loadItems) {
			stock.removeIf(stack -> !client.level.getBlockState(stack.pos()).is(snapshot.get(stack.pos()).getBlock()));
			if (stock.isEmpty()) throw new IllegalStateException("No placed containers with supported contents.");
		}
		journal = journalPath(client);
		supports.clear();
		if (!loadItems && Files.exists(journal)) {
			for (String line : Files.readAllLines(journal)) {
				var parts = line.split(" ");
				var pos = new BlockPos(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]), Integer.parseInt(parts[2]));
				if (!client.level.hasChunkAt(pos))
					throw new IllegalStateException("Move closer to saved support " + pos.toShortString() + " and retry.");
				var state = client.level.getBlockState(pos);
				if (state.isAir()) continue;
				if (snapshot.containsKey(pos) && !snapshot.get(pos).isAir() || !(state.is(Blocks.DIRT) || state.is(Blocks.SCAFFOLDING))
					|| snapshot.keySet().stream().noneMatch(block -> block.distSqr(pos) <= 36))
					throw new IllegalStateException("Check saved support " + pos.toShortString() + " before resuming this placement, or run /autobuild reset to discard the saved supports.");
				supports.add(pos);
			}
			saveSupports();
		}
		player = client.player;
		worldIdentity = client.level;
		originalSlot = client.player.getInventory().getSelectedSlot();
		remote = gateway;
		plan = snapshot;
		trace.clear();
		singleStep = false;
		buildBounds = bounds(snapshot.keySet());
		stocking = loadItems;
		steps.clear();
		queueSteps.clear();
		failedPocketEscapes.clear();
		pocketEscape = null;
		recordedSkips.clear();
		loggedSelection = null;
		materialSkipReasons.clear();
		verified.clear();
		unavailableItems.clear();
		runtimeSkipped.clear();
		applyIgnoredItems();
		skippedForMissing.clear();
		skippedStock = 0;
		currentTarget = null;
		total = loadItems ? 0 : (int) plan.values().stream().filter(state -> !skipFluid(state)).count();
		materials = materialBreakdown();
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

	private JsonObject materialBreakdown() {
		var totals = new LinkedHashMap<String, Integer>();
		var layerTotals = new LinkedHashMap<Integer, LinkedHashMap<String, Integer>>();
		for (var entry : plan.entrySet()) {
			var state = entry.getValue();
			if (state.isAir() || skipFluid(state)) continue;
			var id = BuiltInRegistries.ITEM.getKey(BuildPlacement.material(state)).toString();
			totals.merge(id, 1, Integer::sum);
			layerTotals.computeIfAbsent(entry.getKey().getY(), key -> new LinkedHashMap<>()).merge(id, 1, Integer::sum);
		}
		var result = new JsonObject();
		result.add("total", materialCounts(totals));
		var layers = new JsonArray();
		for (var entry : layerTotals.entrySet()) {
			var layer = new JsonObject();
			layer.addProperty("y", entry.getKey());
			layer.add("materials", materialCounts(entry.getValue()));
			layers.add(layer);
		}
		result.add("layers", layers);
		return result;
	}

	private static JsonArray materialCounts(Map<String, Integer> counts) {
		var sorted = new ArrayList<>(counts.entrySet());
		sorted.sort((a, b) -> {
			var diff = b.getValue() - a.getValue();
			return diff != 0 ? diff : a.getKey().compareTo(b.getKey());
		});
		var items = new JsonArray();
		for (var entry : sorted) {
			var material = new JsonObject();
			material.addProperty("itemId", entry.getKey());
			material.addProperty("count", entry.getValue());
			items.add(material);
		}
		return items;
	}

	private void message(Minecraft client, String text) {
		progress(client, text);
		client.gui.hud.getChat().addClientSystemMessage(Component.literal("Auto build: " + text));
	}

	private void progress(Minecraft client, String text) {
		status = text;
		logStep("progress", text);
	}

	private JsonObject logStep(String kind, String text) {
		var step = new JsonObject();
		step.addProperty("at", System.currentTimeMillis());
		step.addProperty("kind", kind);
		step.addProperty("text", text);
		var history = kind.equals("queue") ? queueSteps : steps;
		history.add(step);
		if (history.size() > (history == queueSteps ? 8 : 180)) history.removeFirst();
		return step;
	}

	private JsonObject logBlock(String kind, BlockPos pos, BlockState state, String reason) {
		var item = BuiltInRegistries.ITEM.getKey(BuildPlacement.material(state)).toString();
		var step = logStep(kind, item + " at " + pos.toShortString() + ". " + reason);
		step.addProperty("itemId", item);
		step.add("position", position(pos));
		step.addProperty("reason", reason);
		return step;
	}

	private void logSkip(BlockPos pos, BlockState state, String reason) {
		logBlockOnce("skip", pos, state, reason);
	}

	private void logBlockOnce(String kind, BlockPos pos, BlockState state, String reason) {
		var key = kind + ":" + reason;
		if (!key.equals(recordedSkips.put(pos, key))) logBlock(kind, pos, state, reason);
	}

	private String skipReason(BlockState state) {
		if (skipFluid(state)) return state.is(Blocks.LAVA) ? "Skip lava is enabled" : "Skip water is enabled";
		return materialSkipReasons.getOrDefault(BuildPlacement.material(state), "Material is ignored in build settings");
	}

	private void logLayerQueue() {
		var step = logStep("queue", "Queued " + layer.size() + " blocks on Y=" + layer.getFirst().getY() + ".");
		var counts = new LinkedHashMap<String, Integer>();
		var preview = new JsonArray();
		for (var pos : layer) {
			var item = BuiltInRegistries.ITEM.getKey(BuildPlacement.material(plan.get(pos))).toString();
			counts.merge(item, 1, Integer::sum);
			if (preview.size() < 24) {
				var entry = position(pos);
				entry.addProperty("itemId", item);
				preview.add(entry);
			}
		}
		step.add("materials", materialCounts(counts));
		step.add("preview", preview);
		step.addProperty("remaining", layer.size());
	}

	private static Path journalPath(Minecraft client) {
		if (client.level == null) throw new IllegalStateException("Join a world first.");
		var dimension = client.level.dimension().identifier().toString().replaceAll("[^a-z0-9._-]", "_");
		var integrated = client.getSingleplayerServer();
		if (integrated != null) {
			return integrated.getWorldPath(net.minecraft.world.level.storage.LevelResource.ROOT)
				.resolve("auto-build-supports-" + dimension + ".txt");
		}
		var server = client.getCurrentServer();
		if (server == null) throw new IllegalStateException("The multiplayer server address is unavailable.");
		var key = UUID.nameUUIDFromBytes(server.ip.getBytes(java.nio.charset.StandardCharsets.UTF_8));
		return FabricLoader.getInstance().getConfigDir().resolve("auto-build-supports-" + key + "-" + dimension + ".txt");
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
		if (client.player == player) input.selectHotbar(client, originalSlot);
		if (stocking && openWait > 0 && client.player == player
			&& client.player.containerMenu != client.player.inventoryMenu && client.player.containerMenu.getCarried().isEmpty())
			input.closeScreen(client);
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
		materials = null;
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
		pocketEscape = null;
		blocked.clear();
		blockedSupports.clear();
		retriedBlocked = false;
		columnTop = null;
		scaffoldColumn = null;
		dirtFoothold = null;
		dirtAnchor = null;
		layerPlanner.reset();
		walk.planRun(List.of());
		walk.changedWorld();
		lastCompleted = null;
		supports.clear();
		failures.clear();
		equipTargetSlot = -1;
		equipSelectedSlot = -1;
		equipSourceBefore = equipDestinationBefore = ItemStack.EMPTY;
		equipSwapSent = false;
		equipSwapWait = 0;
		waitingForInventory = false;
		ticks = 0;
		message(client, reason);
	}

	private void resetPlacement() {
		clicked = null;
		beforeClick = null;
		confirmationTicks = 0;
		usePhase = UsePhase.APPROACH;
		lockedPlacement = null;
		settleTicks = missedTicks = 0;
		emptyDispenser = null;
	}

	private void release(Minecraft client) {
		resetPlacement();
		walk.stop(client);
		input.automation(client, "autobuild-action", Set.of());
		mining = false;
	}

	private void stopMining(Minecraft client) {
		input.automation(client, "autobuild-action", Set.of());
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

	private BlockState chestPlacementState(Minecraft client, BlockPos pos, BlockState desired) {
		var partner = BuildLayerPlanner.chestPartner(pos, desired);
		if (partner != null && pos.equals(BuildLayerPlanner.chestPartner(partner, plan.get(partner)))
			&& client.level.getBlockState(partner).canBeReplaced()) {
			return desired.setValue(ChestBlock.TYPE, ChestType.SINGLE);
		}
		return desired;
	}

	private boolean awaitingChestPartner(Minecraft client, BlockPos pos, BlockState actual, BlockState desired) {
		var firstHalf = chestPlacementState(client, pos, desired);
		return firstHalf != desired && BuildPlacement.matches(actual, firstHalf);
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

		// Handle inventory equip swap before checking if inventory is open
		if (waitingForInventory) {
			processEquipSwap(client);
			if (waitingForInventory) return;
		}

		if (client.gui.screen() != null || p.containerMenu != p.inventoryMenu || client.isPaused()) {
			release(client);
			return;
		}
		var failedClimb = walk.observe(client);
		if (failedClimb != null && pocketEscape == null) {
			String reason = "No progress on scaffold at " + failedClimb.toShortString() + ". Trying another route";
			if (scaffoldColumn != null && walk.failedColumn(scaffoldColumn)) scaffoldColumn = null;
			if (!layer.isEmpty()) defer(client, layer.peek(), reason);
			else {
				release(client);
				logStep("defer", reason);
			}
			return;
		}
		if (!layer.isEmpty()) layerPlanner.samplePosition(p.position());
		if (pocketEscape != null) {
			tickPocketEscape(client);
			return;
		}
		if (walk.continueClimb(client)) return;
		if (!layer.isEmpty() && temporary == null && beginPocketEscape(client, layer.peek())) return;
		if (delay > 0) {
			delay--;
			return;
		}
		// Keep the approach direction through takeoff. Stopping to aim mid-jump
		// drops the player back into the gap they were climbing out of.
		if (!p.onGround() && walk.moving && !p.isInWater() && !p.getAbilities().flying
			&& !BuildWalk.climbableFrom(client, p.blockPosition())) {
			walk.clearJump(client);
			walk.brakeDescent(client);
			return;
		}
		editingSign = false;
		if (prepareWork(client)) executeTarget(client, layer.isEmpty());
	}

	private boolean prepareWork(Minecraft client) {
		var world = client.level;
		var p = client.player;
		boolean cleanupAvailable = supports.stream().anyMatch(pos -> world.getBlockState(pos).isAir()
			|| !blockedSupports.contains(pos) && (!BuildWalk.scaffold(client, pos) || removableBase(client, pos)));
		if (layer.isEmpty() && !cleanupAvailable) {
			lastCompleted = null;
			layerPlanner.reset();
			// Recheck earlier layers after neighbor updates and server corrections.
			BlockPos pending = null;
			BlockPos firstBlocked = null;
			BlockPos unresolved = null;
			int blockedCount = 0;
			int skipped = 0;
			for (var entry : plan.entrySet()) {
				var pos = entry.getKey();
				if (unresolved != null && pos.getY() > unresolved.getY() && layer.isEmpty() && option("strictLayers")) {
					release(client);
					paused = true;
					progress(client, "Lower layer unfinished at " + unresolved.toShortString() + ". Resolve it or disable strict layers and resume.");
					return false;
				}
				if (!layer.isEmpty() && pos.getY() != layer.peek().getY()) break;
				var state = entry.getValue();
				if (skipFluid(state)) {
					skipped++;
					logSkip(pos, state, skipReason(state));
					continue;
				}
				var actualState = world.getBlockState(pos);
				if (state.isAir() && !option("removeExtra")) continue;
				if (unresolved == null && !BuildPlacement.matches(actualState, placementState(state, actualState))) unresolved = pos;
				if (awaitingChestPartner(client, pos, actualState, state)) {
					verified.remove(pos);
					continue;
				}
				if (BuildPlacement.matches(actualState, placementState(state, actualState))) {
					verified.add(pos);
					skippedForMissing.remove(pos);
					continue;
				}
				verified.remove(pos);
				if (BuildPlacement.awaitingStairShape(actualState, placementState(state, actualState))) {
					logBlockOnce("defer", pos, state, "Waiting for adjacent stairs to determine the final shape");
					if (pending == null) pending = pos;
					continue;
				}
				if (skippedForMissing.contains(pos) || unavailableItems.contains(BuildPlacement.material(state))) {
					skippedForMissing.add(pos);
					logSkip(pos, state, skipReason(state));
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
					logBlockOnce("defer", pos, state, "Waiting for the mechanism or another schematic block to produce this state");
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
						return false;
					}
					finish(client, blockedCount + " blocked positions remain. First: " + firstBlocked.toShortString()
						+ " expecting " + plan.get(firstBlocked) + ".");
					return false;
				}
				if (pending != null) {
					var expected = plan.get(pending);
					var found = world.getBlockState(pending);
					if (BuildPlacement.awaitingStairShape(found, placementState(expected, found)))
						finish(client, "Stair shape did not match at " + pending.toShortString() + ". Check the adjoining stairs.");
					else finish(client, "Waiting for " + expected + " at " + pending.toShortString() + ". Check the mechanism and restart.");
					return false;
				}
				if (fillContainers && !stock.isEmpty()) {
					stocking = true;
					ticks = 0;
					message(client, "Checking " + stock.size() + " schematic container slots.");
					return false;
				}
				finish(client, "Verified " + verified.size() + " block positions. Skipped " + skipped + " fluid positions.");
				return false;
			}
			message(client, "Building Y=" + layer.peek().getY());
			logLayerQueue();
		}
		boolean cleanup = layer.isEmpty();
		if (cleanup) walk.planRun(List.of());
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
				return false;
			}
			supports.remove(best);
			supports.push(best);
		}
		if (!cleanup && ticks == 0 && temporary == null && dirtFoothold == null && dirtAnchor == null) {
			selectLayerTarget(client);
		}
		return true;
	}

	private void executeTarget(Minecraft client, boolean cleanup) {
		var world = client.level;
		var p = client.player;
		var target = cleanup ? supports.peek() : layer.peek();
		currentTarget = target;
		if (!cleanup && plan.get(target).isAir() && !option("removeExtra")) {
			release(client);
			layer.remove();
			ticks = 0;
			return;
		}
		if (!cleanup && (skipFluid(plan.get(target)) || unavailableItems.contains(BuildPlacement.material(plan.get(target))))) {
			logSkip(target, plan.get(target), skipReason(plan.get(target)));
			if (!skipFluid(plan.get(target)) && !BuildPlacement.matches(world.getBlockState(target), plan.get(target)))
				skippedForMissing.add(target);
			release(client);
			layer.remove();
			temporary = columnTop = null;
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
		if (cleanup ? actual.isAir() : BuildPlacement.matches(actual, desired) || awaitingChestPartner(client, pos, actual, desired)
			|| BuildPlacement.awaitingStairShape(actual, desired)
			|| actual.getBlock() != desired.getBlock() && BuildPlacement.placeable(actual, desired)
			|| desired.is(Blocks.BUBBLE_COLUMN) && actual.is(Blocks.WATER)) {
			walk.changedWorld();
			if (cleanup) {
				supports.remove();
				logStep("support", "Temporary support cleared at " + pos.toShortString() + ".");
				// Give the server time to collapse the rest of a mined column.
				if (BuildWalk.scaffold(client, pos.above())) delay = 12;
				failures.remove(pos);
				saveSupports();
			}
			else if (temporary != null) {
				if (!supports.contains(pos)) {
					supports.push(pos);
					logBlock("support", pos, desired, accessScaffold ? "Scaffold for access. Added to the cleanup queue"
						: dirtFoothold != null ? "Foothold to reach " + target.toShortString() + ". Added to the cleanup queue"
						: "Anchor for " + target.toShortString() + ". Added to the cleanup queue");
					saveSupports();
				}
				if (accessScaffold) scaffoldColumn = pos;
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
					status = "Verified " + BuiltInRegistries.BLOCK.getKey(desired.getBlock()) + " at " + pos.toShortString() + ".";
					logBlock("placement", pos, desired, "Placement verified").addProperty("text", status);
				} else if (awaitingChestPartner(client, pos, actual, desired)) {
					logBlock("placement", pos, desired, "First half placed. Waiting for the matching chest");
				}
				dirtFoothold = null;
				dirtAnchor = null;
				failures.remove(pos);
				lastCompleted = pos;
				layerPlanner.completed(pos, BuildPlacement.material(desired));
				if (singleStep) {
					singleStep = false;
					paused = true;
					progress(client, "Stepped through " + pos.toShortString() + ". Paused.");
				}
			}
			release(client);
			ticks = 0;
			return;
		}
		// One outstanding use at a time. A state transition (including an
		// intermediate repeater setting) permits the next action. An unchanged
		// world gets a bounded wait before we seek another face.
		if (usePhase == UsePhase.WAIT_FOR_CHANGE && pos.equals(clicked) && actual.equals(beforeClick)) {
			if (++confirmationTicks < 10) return;
			defer(client, target, "placement was not acknowledged");
			return;
		}
		if (usePhase == UsePhase.WAIT_FOR_CHANGE) resetPlacement();
		if (!cleanup && temporary == null) desired = chestPlacementState(client, pos, desired);
		int attempt = failures.getOrDefault(target, 0);
		if (++ticks > (mining ? 600 : 180) || attempt >= 10) {
			if (!cleanup && temporary == null && beginPocketEscape(client, target)) return;
			if (attempt >= 10) {
				if (!cleanup) {
					blocked.add(target);
					logBlock("skip", target, plan.get(target), "Retry limit reached. Will recheck after support cleanup");
					layer.removeFirst();
					release(client);
					temporary = columnTop = dirtFoothold = dirtAnchor = null;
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
			if (!world.getBlockState(dirtFoothold).isCollisionShapeFullBlock(world, dirtFoothold)) {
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
		boolean remove = !cleanup && temporary == null && shouldMine(client, pos, actual, desired);
		if (mining && !(cleanup || wrongSign || reversed || remove)) {
			stopMining(client);
			ticks = 0;
			return;
		}
		if (cleanup || wrongSign || reversed || remove) {
			if (p.blockPosition().below().equals(pos) || p.blockPosition().equals(pos)
				|| BuildWalk.scaffold(client, pos) && p.blockPosition().atY(pos.getY()).equals(pos)) {
				stopMining(client);
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
			if (cleanup && !actual.is(Blocks.DIRT) && !actual.is(Blocks.SCAFFOLDING)) {
				defer(client, target);
				return;
			}
			if ((!remote || option("autoTool")) && !equipTool(client, actual)) return;
			if (walk.settling(client)) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
			var sight = BuildPlacement.miningHit(client, pos, p.getEyePosition());
			if (sight != null) {
				walk.stop(client);
				if (!mining && !walk.aim(client, sight.getLocation())) return;
				var selected = currentHit(client);
				if (selected == null || !selected.getBlockPos().equals(pos)) {
					stopMining(client);
					if (++missedTicks >= 4 && !walk.approach(client, pos, attempt)) defer(client, target);
					return;
				}
				missedTicks = 0;
				input.automation(client, "autobuild-action", Set.of("key.attack"));
				mining = true;
				return;
			}
			stopMining(client);
			if (!walk.approach(client, pos, attempt)) defer(client, target);
			return;
		}
		placeTarget(client, target, pos, actual, desired, attempt);
	}

	private void placeTarget(Minecraft client, BlockPos target, BlockPos pos, BlockState actual, BlockState desired, int attempt) {
		var world = client.level;
		var p = client.player;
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
		double maxWalk = buildDistance("maxWalkBetweenPlacements", 3, 0, 64);
		if (!adjust && temporary == null && lockedPlacement == null && walk.approaching(pos)
			&& !layerPlanner.reachedWalkLimit(maxWalk)
			&& walk.advance(client, pos, desired, layerPlanner.direction())) return;
		if (!adjust && item instanceof net.minecraft.world.item.BlockItem
			&& (BuildPlacement.overlapsPlayer(client, pos, desired, p.position())
				|| walk.sealsExit(client, p.blockPosition(), pos, desired))) {
			resetPlacement();
			if (approachPlacement(client, pos, attempt, desired)) return;
			if (temporary == null && beginPocketEscape(client, target)) return;
			var foothold = temporary == null && !onScaffold && p.onGround() ? bridgeStep(client, pos, true) : null;
			if (foothold == null) defer(client, target, "standing in the placement with no usable route to step clear");
			else {
				temporary = foothold;
				dirtFoothold = foothold;
				accessScaffold = false;
				release(client);
			}
			return;
		}
		if (!adjust && temporary == null && approachScaffoldLanding(client, pos, desired, attempt)) return;
		if (!adjust && temporary == null && p.onGround() && !walk.climbing(client)
			&& layerPlanner.reachedWalkLimit(maxWalk)
			&& BuildPlacement.find(client, pos, desired, p.position(), onScaffold) == null) {
			defer(client, target, "walking budget exhausted before reaching a placement face");
			return;
		}
		// Commit to a reachable upper stance before starting a slab from below,
		// even when the underside already offers a valid click.
		if (!adjust && temporary == null && lockedPlacement == null && !onScaffold && attempt == 0
			&& !pos.equals(surfaceAttempt) && pos.getY() > p.blockPosition().getY()
			&& pos.distSqr(p.blockPosition()) < 36 && desired.isCollisionShapeFullBlock(world, pos)
			&& BuildLayerPlanner.isSurface(plan, pos, item)) {
			surfaceAttempt = pos;
			if (walk.approachSurface(client, pos, attempt, desired)) return;
		}
		var placement = lockedPlacement;
		if (!adjust && placement == null) {
			var anchor = temporary == null && desired.isCollisionShapeFullBlock(world, pos)
				? layerPlanner.anchorSide() : null;
			placement = BuildPlacement.find(client, pos, desired, p.position(), onScaffold, anchor);
		}
		if (!adjust && placement == null && (walk.climbing(client) || walk.settling(client))) {
			if (!approachPlacement(client, pos, attempt, desired)) defer(client, target);
			return;
		}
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
				defer(client, target, "required attachment is missing");
				return;
			}
			if (temporary == null && onScaffold && p.onGround() && p.blockPosition().getY() >= pos.getY()
				&& pos.distSqr(p.blockPosition()) <= 36) {
				if (anchored && walk.approachSurface(client, pos, attempt, desired)) return;
				if (dirtAnchor == null) {
					var base = pos.below();
					if (world.getBlockState(base).isAir() && !plan.containsKey(base)
						&& p.getEyePosition().distanceTo(Vec3.atCenterOf(pos)) <= p.blockInteractionRange()
						&& BuildPlacement.find(client, base, Blocks.DIRT.defaultBlockState(), p.position(), onScaffold) != null) {
						temporary = base;
						dirtAnchor = base;
						accessScaffold = false;
						release(client);
						return;
					}
				}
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
			if (temporary == null && beginPocketEscape(client, target)) return;
			// Walk to the work area before selecting a column.
			if (p.position().distanceToSqr(Vec3.atBottomCenterOf(pos)) > 36 && walk.approach(client, pos, attempt)) return;
			boolean fellFromMaterialGroup = lastCompleted != null && lastCompleted.getY() == pos.getY()
				&& p.blockPosition().getY() + 2 < pos.getY()
				&& BuildPlacement.material(plan.get(lastCompleted)) == item;
			if (temporary == null && pos.getY() > p.blockPosition().getY()
				&& (attempt > 0 || fellFromMaterialGroup && layerPlanner.startAccessRecovery())) {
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
			defer(client, target, anchored ? "no route to a visible placement face" : "no usable placement face", anchored);
			return;
		}
		useTarget(client, target, pos, actual, desired, attempt, item, placement, fill && !onScaffold);
	}

	private void useTarget(Minecraft client, BlockPos target, BlockPos pos, BlockState actual, BlockState desired,
			int attempt, Item item, BuildPlacement.Placement placement, boolean sneakForAdjustment) {
		var world = client.level;
		var p = client.player;
		boolean adjust = placement == null;
		var candidate = adjust ? null : placement.hit();
		boolean sneak = adjust ? sneakForAdjustment : placement.sneak();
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
		if (usePhase == UsePhase.APPROACH) {
			lockedPlacement = placement;
			usePhase = UsePhase.SETTLE;
		}
		if (p.isShiftKeyDown() != sneak || p.getDeltaMovement().horizontalDistanceSqr() > .001) {
			settleTicks = 0;
			usePhase = UsePhase.SETTLE;
			return;
		}
		if (usePhase == UsePhase.SETTLE) {
			if (++settleTicks < 2) return;
			usePhase = UsePhase.AIM;
		}
		if (!walk.aim(client, aim)) {
			usePhase = UsePhase.AIM;
			return;
		}
		// Wait one client tick for the look packet and rendered hit to agree.
		if (usePhase == UsePhase.AIM) {
			usePhase = UsePhase.VERIFY_HIT;
			return;
		}
		var hit = currentHit(client);
		if (hit == null
			|| !hit.getBlockPos().equals(adjust ? pos : candidate.getBlockPos())
			|| !adjust && (hit.getDirection() != candidate.getDirection()
				|| !(item instanceof net.minecraft.world.item.BlockItem) && hit.getLocation().distanceTo(candidate.getLocation()) > .08)) {
			if (++missedTicks >= 4) {
				release(client);
				if (!approachPlacement(client, pos, attempt + 1, adjust ? null : desired))
					defer(client, target, "crosshair could not line up with the planned face");
			}
			return;
		}
		if (!adjust && item instanceof net.minecraft.world.item.BlockItem) {
			var context = new net.minecraft.world.item.context.BlockPlaceContext(p, InteractionHand.MAIN_HAND, p.getMainHandItem(), hit);
			if (!BuildPlacement.predictsAt(context, pos, desired)) {
				defer(client, target, "the current click would place the wrong block state");
				return;
			}
		}
		lockedPlacement = null;
		usePhase = UsePhase.WAIT_FOR_CHANGE;
		settleTicks = missedTicks = 0;
		input.pulse(client, "autobuild-action", "key.use");
		clicked = pos;
		beforeClick = actual;
		confirmationTicks = 0;
		editingSign = desired.getBlock() instanceof net.minecraft.world.level.block.SignBlock;
		boolean growingColumn = accessScaffold && candidate != null && candidate.getBlockPos().getY() < pos.getY()
			&& candidate.getBlockPos().atY(pos.getY()).equals(pos) && BuildWalk.scaffold(client, candidate.getBlockPos());
		delay = growingColumn || !adjust && temporary == null && desired.isCollisionShapeFullBlock(world, pos) ? 1 : 5;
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
					input.closeScreen(client);
					openWait = 0;
					requestMaterials(client, entry.item(), entry.count());
					return;
				}
				int from = source.get().index;
				int available = source.get().getItem().getCount();
				input.containerInput(client, menu.containerId, from, 0, ContainerInput.PICKUP);
				if (available == entry.count()) input.containerInput(client, menu.containerId, menuSlot, 0, ContainerInput.PICKUP);
				else {
					for (int i = 0; i < entry.count(); i++)
						input.containerInput(client, menu.containerId, menuSlot, 1, ContainerInput.PICKUP);
					input.containerInput(client, menu.containerId, from, 0, ContainerInput.PICKUP);
				}
				stockMenu = menu;
				delay = 6;
				return;
			}
			input.closeScreen(client);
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
		input.pulse(client, "autobuild-action", "key.use");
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

	private boolean beginPocketEscape(Minecraft client, BlockPos target) {
		var player = client.player;
		var feet = player.blockPosition();
		var planned = plan.get(feet);
		if (!player.onGround() || failedPocketEscapes.contains(feet)
			|| !client.level.getBlockState(feet).isAir()) return false;
		var exit = walk.pocketExit(client, feet, target);
		if (exit == null) return false;
		if (pocketFloorPlacement(client, feet) == null) {
			logBlockOnce("defer", feet, Blocks.DIRT.defaultBlockState(), "Pit escape has no visible supporting face");
			return false;
		}
		var inventory = player.getInventory();
		for (var block : List.of(Blocks.DIRT, Blocks.SCAFFOLDING)) {
			boolean available = false;
			for (int slot = 0; slot < 36; slot++) {
				if (inventory.getItem(slot).is(block.asItem())) {
					available = true;
					break;
				}
			}
			var state = block.defaultBlockState();
			if (!available || planned != null && planned.is(block)) continue;
			release(client);
			pocketEscape = new PocketEscape(feet, exit, state);
			escapeTicks = escapeJumps = 0;
			escapeExitMoving = false;
			setEscapePhase(EscapePhase.AIM);
			logBlock("support", feet, state, "No ordinary exit from the pit. Jumping onto temporary support to reach " + exit.toShortString());
			return true;
		}
		logBlockOnce("defer", feet, Blocks.DIRT.defaultBlockState(), "No usable dirt or scaffolding in inventory to escape the pit");
		return false;
	}

	private BuildPlacement.Placement pocketFloorPlacement(Minecraft client, BlockPos support) {
		var floor = support.below();
		var hit = BuildPlacement.miningHit(client, floor, client.player.getEyePosition());
		if (hit == null || hit.getDirection() != Direction.UP) return null;
		var state = client.level.getBlockState(floor);
		return new BuildPlacement.Placement(hit,
			!state.is(Blocks.PISTON_HEAD) && !BuildPlacement.standingAnchor(state)
				|| state.getMenuProvider(client.level, floor) != null);
	}

	private void setEscapePhase(EscapePhase phase) {
		escapePhase = phase;
		escapePhaseTicks = 0;
	}

	private void endPocketEscape(Minecraft client, boolean escaped, String reason) {
		var escape = pocketEscape;
		logBlock(escaped ? "support" : "defer", escape.support(), escape.state(), reason);
		if (!escaped) failedPocketEscapes.add(escape.support());
		pocketEscape = null;
		escapePlacement = null;
		ticks = 0;
		release(client);
	}

	private boolean onPocketLedge(Minecraft client, PocketEscape escape) {
		var player = client.player;
		var feet = player.blockPosition();
		// Collision and momentum can land the player on the neighboring ledge
		// instead of the planned center. Any supported position outside the
		// original shaft at landing height is a successful escape.
		return player.onGround() && feet.getY() >= escape.landing().getY()
			&& !feet.atY(escape.support().getY()).equals(escape.support());
	}

	private void tickPocketEscape(Minecraft client) {
		var escape = pocketEscape;
		var support = escape.support();
		var player = client.player;
		var actual = client.level.getBlockState(support);
		boolean placed = actual.is(escape.state().getBlock());
		if (placed && escapePhase == EscapePhase.CONFIRM) {
			if (!supports.contains(support)) {
				supports.push(support);
				saveSupports();
			}
			walk.hold(client, false);
			setEscapePhase(EscapePhase.EXIT);
			logBlock("support", support, escape.state(), "Temporary block placed. Moving to the landing");
		}
		if (++escapeTicks > 160) {
			endPocketEscape(client, escapePhase == EscapePhase.CLEANUP,
				escapePhase == EscapePhase.CLEANUP ? "Removal timed out. Support stays queued for cleanup" : "Could not reach the pit exit in time");
			return;
		}
		escapePhaseTicks++;
		switch (escapePhase) {
			case AIM -> {
				if (!player.onGround()) return;
				if (!actual.isAir() || !player.blockPosition().equals(support)) {
					endPocketEscape(client, false, "The pit changed before the escape jump");
					return;
				}
				if (!equip(client, escape.state().getBlock().asItem())) return;
				// Validate the real placement after jumping clear. Before takeoff,
				// only check the supporting face because the player occupies the cell.
				escapePlacement = pocketFloorPlacement(client, support);
				if (escapePlacement == null) {
					endPocketEscape(client, false, "No visible face for placing support beneath the player");
					return;
				}
				walk.hold(client, escapePlacement.sneak());
				if (player.isShiftKeyDown() != escapePlacement.sneak() || !walk.aim(client, escapePlacement.hit().getLocation())) return;
				if (++escapeJumps > 2) {
					endPocketEscape(client, false, "Two escape jumps failed. Replanning access");
					return;
				}
				walk.jumpInPlace(client, escapePlacement.sneak());
				setEscapePhase(EscapePhase.JUMP);
			}
			case JUMP -> {
				if (player.onGround() && escapePhaseTicks > 3) {
					walk.hold(client, false);
					setEscapePhase(EscapePhase.AIM);
					return;
				}
				walk.clearJump(client);
				walk.aim(client, escapePlacement.hit().getLocation());
				if (player.getY() < support.getY() + 1 || BuildPlacement.overlapsPlayer(client, support, escape.state(), player.position())) return;
				var hit = currentHit(client);
				if (hit == null || !hit.getBlockPos().equals(escapePlacement.hit().getBlockPos())) return;
				var context = new net.minecraft.world.item.context.BlockPlaceContext(player, InteractionHand.MAIN_HAND, player.getMainHandItem(), hit);
				if (!BuildPlacement.predictsAt(context, support, escape.state())) return;
				input.pulse(client, "autobuild-action", "key.use");
				walk.hold(client, escapePlacement.sneak());
				setEscapePhase(EscapePhase.CONFIRM);
			}
			case CONFIRM -> {
				if (escapePhaseTicks >= 20 && player.onGround()) setEscapePhase(EscapePhase.AIM);
			}
			case EXIT -> {
				if (!placed) {
					endPocketEscape(client, false, "The temporary support disappeared before the exit");
					return;
				}
				if (onPocketLedge(client, escape)) {
					walk.stop(client);
					setEscapePhase(EscapePhase.CLEANUP);
					return;
				}
				if (walk.continueClimb(client)) return;
				if (!player.onGround()) {
					if (escapeExitMoving) walk.clearJump(client);
					return;
				}
				escapeExitMoving = walk.approachExactStand(client, escape.landing(), 0);
				if (!escapeExitMoving) endPocketEscape(client, false, "No clear jump from the temporary support to the landing");
			}
			case CLEANUP -> {
				if (actual.isAir()) {
					supports.remove(support);
					saveSupports();
					endPocketEscape(client, true, "Escaped the pit and removed the temporary support");
					return;
				}
				var sight = placed ? BuildPlacement.miningHit(client, support, player.getEyePosition()) : null;
				if (sight == null || !onPocketLedge(client, escape) || escapePhaseTicks > 35) {
					endPocketEscape(client, true, "Escaped the pit. Support stays queued for safe cleanup");
					return;
				}
				var hit = walk.aim(client, sight.getLocation()) ? currentHit(client) : null;
				input.automation(client, "autobuild-action", hit != null && hit.getBlockPos().equals(support)
					? Set.of("key.attack") : Set.of());
			}
		}
	}

	private boolean approachScaffoldLanding(Minecraft client, BlockPos target, BlockState desired, int attempt) {
		if (scaffoldColumn == null || !BuildWalk.scaffold(client, scaffoldColumn)
			|| scaffoldColumn.getY() < target.getY() - 1
			|| client.player.getY() >= target.getY() - .03
			|| scaffoldColumn.atY(target.getY()).distSqr(target) > 36
			|| target.equals(surfaceAttempt)) return false;
		// Choose the exit and the climb as a single route. A nearby ledge
		// might be on the other side of a wall or unusable for this click.
		surfaceAttempt = target;
		if (!walk.approachSurface(client, target, attempt, desired)) return false;
		progress(client, "Moving to a reachable stand at the build layer.");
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
		// The standing surface is one block above the last scaffold.
		return column.atY(height);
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
		BlockPos column = scaffoldColumn;
		if (column != null && (!BuildWalk.scaffold(client, column) || walk.failedColumn(column))) {
			scaffoldColumn = column = null;
		}
		if (column == null) {
			double nearest = Double.POSITIVE_INFINITY;
			for (var support : supports) {
				if (!BuildWalk.scaffold(client, support) || BuildWalk.scaffold(client, support.above()) || walk.failedColumn(support)) continue;
				double distance = support.atY(target.getY()).distSqr(target);
				if (distance <= 36 && distance < nearest) {
					column = support;
					nearest = distance;
				}
			}
			if (column != null) scaffoldColumn = column;
		}
		if (column != null) {
			var extension = column.above();
			columnTop = columnTop(client, extension, target);
			if (extension.getY() <= columnTop.getY() && !plan.containsKey(extension) && world.getBlockState(extension).isAir()
				&& BuildPlacement.find(client, extension, scaffold, client.player.position(), onScaffold) != null) return extension;
			// Keep trying this column while the requested extension is reachable.
			if (extension.getY() <= columnTop.getY() && !plan.containsKey(extension) && world.getBlockState(extension).isAir()) return extension;
			scaffoldColumn = null;
		}
		BlockPos best = null;
		double bestScore = Double.MAX_VALUE;
		for (int dx = -3; dx <= 3; dx++) {
			for (int dz = -3; dz <= 3; dz++) {
				if (dx * dx + dz * dz == 0 || dx * dx + dz * dz > 10) continue;
				var landing = target.offset(dx, 0, dz);
				if (walk.failedColumn(landing) || !world.hasChunkAt(landing) || !world.getBlockState(landing.above()).isAir() || !world.getBlockState(landing.above(2)).isAir()) continue;
				var next = landing;
				while (next.getY() >= Math.max(world.getMinY() + 1, floor.getY() - 5)
					&& world.getBlockState(next).isAir() && !plan.containsKey(next)) {
					var below = next.below();
					boolean existing = supports.contains(below) && BuildWalk.scaffold(client, below);
					if (existing || world.getBlockState(below).isCollisionShapeFullBlock(world, below)) {
						double score = floor.distSqr(next) * .5 + dx * dx + dz * dz - (existing ? 12 : 0);
						var top = columnTop(client, next, target);
						boolean usefulTop = BuildPlacement.find(client, target, plan.get(target), Vec3.atBottomCenterOf(top.above()), true) != null;
						if (score < bestScore && !next.equals(floor) && usefulTop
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
		if (best != null) {
			columnTop = columnTop(client, best, target);
			scaffoldColumn = best.below();
		}
		return best;
	}

	private void defer(Minecraft client, BlockPos target) {
		defer(client, target, "no placement confirmed");
	}

	private void defer(Minecraft client, BlockPos target, String reason) {
		defer(client, target, reason, false);
	}

	private void defer(Minecraft client, BlockPos target, String reason, boolean accessFailure) {
		dirtFoothold = null;
		dirtAnchor = null;
		columnTop = null;
		release(client);
		int attempts = failures.merge(target, 1, Integer::sum);
		if (!layer.isEmpty()) {
			var item = BuildPlacement.material(plan.get(target));
			boolean retry = layerPlanner.retryAdjacent(target, item, attempts);
			if (!retry) {
				layerPlanner.failed(target, accessFailure);
				layer.addLast(layer.removeFirst());
			}
			var step = logBlock("defer", target, plan.get(target),
				reason + (retry ? ". Retrying from another angle" : ". Moved to the back of the queue"));
			step.addProperty("attempt", attempts);
		}
		temporary = null;
		accessScaffold = false;
		ticks = 0;
	}

	private double buildDistance(String name, double fallback, double min, double max) {
		if (settings == null || !settings.has(name)) return fallback;
		double value = settings.get(name).getAsDouble();
		return Double.isFinite(value) ? Math.clamp(value, min, max) : fallback;
	}

	private void selectLayerTarget(Minecraft client) {
		Set<Item> available = new HashSet<>();
		var inventory = client.player.getInventory();
		for (int slot = 0; slot < 36; slot++) {
			var stack = inventory.getItem(slot);
			if (!stack.isEmpty()) available.add(stack.getItem());
		}
		var selected = layerPlanner.select(layer, plan, pos -> inspectCandidate(client, pos, available),
			buildDistance("groupingRadius", 5, 1, 32), buildDistance("maxWalkBetweenPlacements", 3, 0, 64));
		walk.planRun(layerPlanner.preview());
		var selection = layerPlanner.selection();
		if (selection != loggedSelection) {
			surfaceAttempt = null;
			loggedSelection = selection;
			var step = logBlock("select", selected, selection.candidate().state(), selection.reason());
			step.addProperty("plannedPlacements", layerPlanner.remainingInRun());
			step.addProperty("access", selection.candidate().access().name().toLowerCase(java.util.Locale.ROOT));
			step.addProperty("inInventory", selection.candidate().inInventory());
			step.addProperty("remaining", layer.size());
		}
		layer.remove(selected);
		layer.addFirst(selected);
	}

	private BuildLayerPlanner.Candidate inspectCandidate(Minecraft client, BlockPos pos, Set<Item> available) {
		var p = client.player;
		var feet = p.blockPosition();
		var actual = client.level.getBlockState(pos);
		var desired = placementState(plan.get(pos), actual);
		var placement = chestPlacementState(client, pos, desired);
		double distance = Vec3.atBottomCenterOf(pos).distanceTo(p.position());
		var access = BuildLayerPlanner.Access.SUPPORT;
		boolean inInventory = available.contains(BuildPlacement.material(desired));
		if (BuildPlacement.matches(actual, desired) || awaitingChestPartner(client, pos, actual, desired)
			|| BuildPlacement.awaitingStairShape(actual, desired)
			|| actual.is(desired.getBlock()) && BuildPlacement.placeable(actual, desired)) {
			access = BuildLayerPlanner.Access.DIRECT;
			inInventory = true;
		} else if (shouldMine(client, pos, actual, desired)) {
			inInventory = true;
			access = BuildPlacement.miningHit(client, pos, p.getEyePosition()) == null
				? BuildLayerPlanner.Access.WALK : BuildLayerPlanner.Access.DIRECT;
		} else if (actual.canBeReplaced() && desired.canSurvive(client.level, pos)) {
			boolean occupied = BuildPlacement.overlapsPlayer(client, pos, desired, p.position());
			if (distance <= p.blockInteractionRange() + p.getEyeHeight()
				&& !occupied
				&& BuildPlacement.find(client, pos, placement, p.position(), BuildWalk.climbableFrom(client, feet)) != null) {
				access = BuildLayerPlanner.Access.DIRECT;
			} else {
				for (var side : Direction.values()) {
					if (!client.level.getBlockState(pos.relative(side)).canBeReplaced()) {
						access = occupied ? BuildLayerPlanner.Access.STEP_CLEAR : BuildLayerPlanner.Access.WALK;
						break;
					}
				}
			}
		}
		return new BuildLayerPlanner.Candidate(pos, desired, access, distance, inInventory);
	}

	private boolean approachPlacement(Minecraft client, BlockPos pos, int attempt,
	                                  net.minecraft.world.level.block.state.BlockState desired) {
		Direction run = null;
		if (desired != null && temporary == null && pos.equals(layer.peek())) run = layerPlanner.direction();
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
			if (slot < 9) input.selectHotbar(client, slot);
			else equipSlot(client, slot);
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

	private boolean shouldMine(Minecraft client, BlockPos pos, BlockState actual, BlockState desired) {
		if (!remote || actual.isAir() || actual.hasBlockEntity() || actual.getDestroySpeed(client.level, pos) < 0
			|| !actual.getFluidState().isEmpty() || supports.contains(pos)) return false;
		if (desired.isAir()) return option("removeExtra");
		return option("removeWrong") && !actual.canBeReplaced() && !BuildPlacement.placeable(actual, desired)
			&& !BuildPlacement.matches(actual, desired) && !BuildPlacement.awaitingStairShape(actual, desired);
	}

	private boolean equipTool(Minecraft client, BlockState state) {
		var inventory = client.player.getInventory();
		int bestSlot = inventory.getSelectedSlot();
		var best = inventory.getItem(bestSlot);
		for (int slot = 0; slot < 36; slot++) {
			var stack = inventory.getItem(slot);
			if (stack.isEmpty()) continue;
			boolean correct = stack.isCorrectToolForDrops(state);
			if (state.requiresCorrectToolForDrops() && correct != best.isCorrectToolForDrops(state)) {
				if (!correct) continue;
			} else if (stack.getDestroySpeed(state) <= best.getDestroySpeed(state)) continue;
			best = stack;
			bestSlot = slot;
		}
		if (bestSlot == inventory.getSelectedSlot()) return true;
		release(client);
		if (bestSlot < 9) input.selectHotbar(client, bestSlot);
		else equipSlot(client, bestSlot);
		delay = 3;
		return false;
	}

	private void equipSlot(Minecraft client, int slot) {
		var p = client.player;
		var inventory = p.getInventory();
		if (slot < 9 || slot >= 36) return;
		if (remote) {
			release(client);
			missingItem = inventory.getItem(slot).getItem();
			missingCount = desiredCount = 1;
			hotbarRequest = true;
			materialNeeds = new JsonArray();
			materialsRequest++;
			progress(client, "Preparing hotbar for " + BuiltInRegistries.ITEM.getKey(missingItem) + ".");
			return;
		}
		equipTargetSlot = slot;
		equipSelectedSlot = inventory.getSelectedSlot();
		equipSourceBefore = inventory.getItem(slot).copy();
		equipDestinationBefore = inventory.getItem(equipSelectedSlot).copy();
		equipSwapSent = false;
		equipSwapWait = 0;
		waitingForInventory = true;

		// Open the inventory the same way the inventory keybind does.
		input.openInventory(client);
		delay = 5;
	}

	private void processEquipSwap(Minecraft client) {
		if (!waitingForInventory || equipTargetSlot < 0) return;

		var p = client.player;
		if (!(client.gui.screen() instanceof InventoryScreen screen) || p.containerMenu != p.inventoryMenu
			|| client.gameMode == null || !p.containerMenu.getCarried().isEmpty()) {
			if (++equipSwapWait > 40) finish(client, "Inventory closed before the hotbar move could be confirmed.");
			return;
		}
		var source = p.getInventory().getItem(equipTargetSlot);
		var destination = p.getInventory().getItem(equipSelectedSlot);
		if (!equipSwapSent) {
			if (!sameStack(source, equipSourceBefore) || !sameStack(destination, equipDestinationBefore)) {
				finish(client, "Inventory changed before the hotbar move; no item was moved.");
				return;
			}
			input.containerInput(client, p.inventoryMenu.containerId, equipTargetSlot, equipSelectedSlot, ContainerInput.SWAP);
			equipSwapSent = true;
			equipSwapWait = 0;
			return;
		}
		if (sameStack(destination, equipSourceBefore) && sameStack(source, equipDestinationBefore)) {
			input.closeScreen(client);
			equipTargetSlot = equipSelectedSlot = -1;
			equipSourceBefore = equipDestinationBefore = ItemStack.EMPTY;
			equipSwapSent = waitingForInventory = false;
			equipSwapWait = 0;
			delay = 6;
			return;
		}
		if (++equipSwapWait > 40) finish(client, "Hotbar move was not confirmed; check the inventory before resuming.");
	}

	private static boolean sameStack(ItemStack left, ItemStack right) {
		return left.getCount() == right.getCount() && ItemStack.isSameItemSameComponents(left, right);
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
				logSkip(pos, desired, skipReason(desired));
				iterator.remove();
			}
		}
		temporary = columnTop = dirtFoothold = dirtAnchor = null;
		accessScaffold = false;
	}

	private void requestMaterials(Minecraft client, Item item, int count) {
		requestMaterials(client, item, count, count);
	}

	private void requestMaterials(Minecraft client, Item item, int minimum, int desired) {
		hotbarRequest = false;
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
				markUnavailable(item);
				materialSkipReasons.put(item, "Missing material and auto-skip is enabled");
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
			if (desired == null || desired.isAir() || verified.contains(pos) || skipFluid(desired) || BuildPlacement.matches(client.level.getBlockState(pos), desired)) continue;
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
