package com.victornpb.mcremote;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.ParseResults;
import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.suggestion.Suggestion;
import com.mojang.brigadier.suggestion.Suggestions;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.command.v2.ClientCommands;
import net.fabricmc.fabric.api.client.command.v2.FabricClientCommandSource;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientReceiveMessageEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.components.ChatComponent.ChatMethod;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonInfo;
import net.minecraft.client.multiplayer.ClientSuggestionProvider;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.inventory.InventoryMenu;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.core.component.DataComponents;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;
import net.minecraft.world.scores.DisplaySlot;
import net.minecraft.world.scores.PlayerScoreEntry;
import net.minecraft.world.scores.PlayerTeam;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.numbers.StyledFormat;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.nio.file.Files;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicInteger;

import static org.lwjgl.sdl.SDLKeycode.SDLK_RETURN;
import static org.lwjgl.sdl.SDLScancode.SDL_SCANCODE_RETURN;

public final class RemoteClient implements ClientModInitializer {
	private static final Gson JSON = new Gson();
	private static volatile RemoteClient renderingClient;
	private final Properties branding = new Properties();
	private Logger logger;
	private HttpServer server;
	private GatewayRuntime gateway;
	private java.util.concurrent.ExecutorService workers;
	private String token;
	private int port;
	private volatile String snapshot = "{\"connected\":false}";
	private final AtomicBoolean enabled = new AtomicBoolean(false);
	private final AtomicBoolean debugPending = new AtomicBoolean();
	private final AtomicBoolean busy = new AtomicBoolean(false);
	private final AtomicLong controlEpoch = new AtomicLong();
	private final ArrayDeque<JsonObject> messages = new ArrayDeque<>();
	private final LinkedHashSet<String> requestIds = new LinkedHashSet<>();
	private String session = UUID.randomUUID().toString();
	private Object connection;
	private Object level;
	private Object player;
	private Object menuIdentity;
	private Object screenIdentity;
	private long screenGeneration;
	private int screenWidth;
	private int screenHeight;
	private final RemoteInput remoteInput = new RemoteInput();
	private final AutoBuild autoBuild = new AutoBuild(remoteInput);
	private final MenuPointer menuPointer = new MenuPointer();
	private long lastSnapshot;
	private long messageId;
	private volatile String connectingAddress = "";
	private long stateSequence;
	private String publishedState;
	private String actionError = "";
	private StackIdentity stackIdentity;
	private final ItemIcons icons = new ItemIcons();
	private String iconError = "";
	private final GamePreview preview = new GamePreview();
	private PushStream stateStream;
	private BinaryFrames frameStream;

	private StackIdentity stackIdentity() {
		if (stackIdentity == null) stackIdentity = new StackIdentity();
		return stackIdentity;
	}

	private synchronized PushStream events() {
		if (stateStream == null) stateStream = new PushStream();
		return stateStream;
	}

	private synchronized BinaryFrames frames() {
		if (frameStream == null) frameStream = new BinaryFrames();
		return frameStream;
	}

	private synchronized void publishState() {
		var data = JsonParser.parseString(snapshot).getAsJsonObject();
		data.addProperty("enabled", enabled.get());
		data.addProperty("controlEpoch", controlEpoch.get());
		data.remove("capturedAt");
		var sequence = data.remove("sequence");
		String semantic = data.toString();
		if (semantic.equals(publishedState)) return;
		publishedState = semantic;
		data.add("sequence", sequence);
		events().publish(data.toString());
	}

	@Override
	public void onInitializeClient() {
		try {
			try (var input = getClass().getResourceAsStream("/app.properties")) {
				if (input == null) throw new IOException("Missing application metadata");
				branding.load(input);
			}
			logger = LoggerFactory.getLogger(branding.getProperty("__APP_SLUG_NAME__"));
			var configDir = FabricLoader.getInstance().getConfigDir();
			var slug = branding.getProperty("__APP_SLUG_NAME__");
			var path = configDir.resolve(slug + ".json");
			var previousPath = configDir.resolve("mcremote.json");
			if (!Files.exists(path) && "enderwire".equals(slug) && Files.exists(previousPath)) Files.move(previousPath, path);
			JsonObject config;
			if (Files.exists(path)) {
				config = JsonParser.parseString(Files.readString(path)).getAsJsonObject();
			} else {
				byte[] secret = new byte[32];
				new SecureRandom().nextBytes(secret);
				config = new JsonObject();
				config.addProperty("port", 25576);
				config.addProperty("token", HexFormat.of().formatHex(secret));
				Files.createDirectories(path.getParent());
				Files.writeString(path, JSON.toJson(config));
				try { Files.setPosixFilePermissions(path, PosixFilePermissions.fromString("rw-------")); }
				catch (UnsupportedOperationException ignored) { }
			}
			token = string(config, "token");
			if (token.length() < 32) throw new IllegalArgumentException("Bridge token must contain at least 32 characters");
			port = integer(config, "port", 1024, 65535);
			ClientTickEvents.END_CLIENT_TICK.register(this::tick);
			autoBuild.register();
			ClientReceiveMessageEvents.CHAT.register((message, signed, sender, type, time) -> addMessage("chat", message));
			ClientReceiveMessageEvents.GAME.register((message, overlay) -> addMessage(overlay ? "overlay" : "system", message));
			ClientLifecycleEvents.CLIENT_STOPPING.register(client -> close());
			startHttp();
			if (FabricLoader.getInstance().isModLoaded("hotwire")) {
				// Optional lifecycle integration releases the listening port before a live disable or update.
				try {
					Class<?> apiType = Class.forName("dev.moon.hotwire.api.HotwireApi");
					Class<?> listenerType = Class.forName("dev.moon.hotwire.api.ModLifecycleListener");
					Object api = apiType.getMethod("getInstance").invoke(null);
					Object listener = java.lang.reflect.Proxy.newProxyInstance(listenerType.getClassLoader(), new Class<?>[] { listenerType }, (proxy, method, args) -> {
						if (method.getName().equals("toString")) return slug + " lifecycle";
						if (method.getName().equals("hashCode")) return System.identityHashCode(proxy);
						if (method.getName().equals("equals")) return proxy == args[0];
						if (args != null && args.length > 0 && args[0] instanceof java.util.List<?> ids && ids.contains(slug)) {
							if (method.getName().equals("prepareOff")) close();
							if (method.getName().equals("finishOn") && server == null) startHttp();
						}
						return null;
					});
					apiType.getMethod("addLifecycleListener", String.class, listenerType).invoke(api, slug, listener);
				} catch (ReflectiveOperationException error) {
					logger.warn("Hotwire lifecycle integration is unavailable; use a full restart to unload the bridge", error);
				}
			}
			logger.info("{} bridge listening on 127.0.0.1:{}; remote actions start disabled", branding.getProperty("__APP_NAME__"), port);
		} catch (Exception error) {
			close();
			throw new IllegalStateException("Remote bridge could not start", error);
		}
	}

	private synchronized void startHttp() throws IOException {
		if (server != null) return;
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 8);
		workers = Executors.newVirtualThreadPerTaskExecutor();
		server.setExecutor(workers);
		server.createContext("/", this::handle);
		server.start();
		renderingClient = this;
		if (gateway == null) {
			gateway = new GatewayRuntime(branding.getProperty("__APP_VERSION__"), branding.getProperty("__APP_SLUG_NAME__"), port, token, () -> {
				try { startHttp(); }
				catch (IOException error) { throw new IllegalStateException("Bridge could not restart", error); }
			}, this::stopBridge, logger);
			gateway.initialize();
		}
	}

	private synchronized void stopBridge() {
		if (server != null) { server.stop(0); server = null; }
		if (workers != null) { workers.shutdownNow(); workers = null; }
		if (stateStream != null) { stateStream.close(); stateStream = null; }
		if (frameStream != null) { frameStream.close(); frameStream = null; }
		enabled.set(false);
		controlEpoch.incrementAndGet();
		remoteInput.release(Minecraft.getInstance());
		menuPointer.release(Minecraft.getInstance().gui.screen());
		preview.close();
		publishedState = null;
	}

	public void close() {
		if (gateway != null) { gateway.close(); gateway = null; }
		if (renderingClient == this) renderingClient = null;
		stopBridge();
		publishedState = null;
		connection = null;
		level = null;
		player = null;
		menuIdentity = null;
		screenIdentity = null;
		messages.clear();
		icons.close();
		stackIdentity().clear();
		remoteInput.release(Minecraft.getInstance());
		menuPointer.release(Minecraft.getInstance().gui.screen());
		preview.close();
	}

	private static JsonArray textRuns(Component message) {
		var runs = new JsonArray();
		var previous = new net.minecraft.network.chat.Style[] { null };
		var current = new JsonObject[] { null };
		message.getVisualOrderText().accept((index, style, codePoint) -> {
			if (!style.equals(previous[0])) {
				var run = new JsonObject();
				run.addProperty("text", "");
				if (style.getColor() != null) run.addProperty("color", String.format("#%06x", style.getColor().getValue()));
				run.addProperty("bold", style.isBold());
				run.addProperty("italic", style.isItalic());
				run.addProperty("underlined", style.isUnderlined());
				run.addProperty("strikethrough", style.isStrikethrough());
				runs.add(run); current[0] = run; previous[0] = style;
			}
			current[0].addProperty("text", current[0].get("text").getAsString() + Character.toString(codePoint));
			return true;
		});
		return runs;
	}

	private void addMessage(String kind, Component message) {
		var entry = new JsonObject();
		entry.addProperty("id", ++messageId);
		entry.addProperty("time", System.currentTimeMillis());
		entry.addProperty("kind", kind);
		entry.addProperty("text", message.getString());
		entry.add("textRich", textRuns(message));
		messages.addLast(entry);
		while (messages.size() > 200) messages.removeFirst();
	}

	public static void capturePreviewFrame() {
		var remote = renderingClient;
		if (remote == null) return;
		var client = Minecraft.getInstance();
		if (client.player == null || remote.player != client.player || remote.level != client.level || remote.connection != client.getConnection()) return;
		var frames = remote.frames();
		try {
			remote.syncScreen(client);
			remote.preview.capture(client, remote.session, remote.screenGeneration, frames.active(), frames::publish);
		}
		catch (RuntimeException error) { remote.logger.error("Game preview capture failed", error); }
	}

	public static boolean isRemoteAttackHeld(Minecraft client) {
		var remote = renderingClient;
		return remote != null && remote.enabled.get() && client.player != null && client.level != null
			&& remote.player == client.player && remote.level == client.level && remote.connection == client.getConnection()
			&& remote.remoteInput.isAttackHeld();
	}

	public static MenuPointer.Position remoteMenuCursor(Minecraft client) {
		var remote = renderingClient;
		if (remote == null || !remote.enabled.get() || remote.player != client.player
				|| remote.connection != client.getConnection() || remote.level != client.level || client.gui.overlay() != null) return null;
		return remote.menuPointer.position(client.gui.screen());
	}

	private void syncScreen(Minecraft client) {
		var menu = client.player.containerMenu;
		var screen = client.gui.screen();
		int width = screen == null ? 0 : screen.width;
		int height = screen == null ? 0 : screen.height;
		if (menuIdentity == menu && screenIdentity == screen && screenWidth == width && screenHeight == height) return;
		menuPointer.release(screen);
		menuIdentity = menu;
		screenIdentity = screen;
		screenWidth = width;
		screenHeight = height;
		screenGeneration++;
	}

	private void tick(Minecraft client) {
		var screen = client.gui.screen();
		if (!connectingAddress.isEmpty() && (screen == null || !screen.getClass().getName().endsWith("ConnectScreen"))) connectingAddress = "";
		if (!enabled.get() || connection != client.getConnection() || level != client.level || player != client.player
				|| client.gui.overlay() != null || menuPointer.expired()) menuPointer.release(screen);

		remoteInput.tick(client, enabled.get() && connection == client.getConnection() && level == client.level && player == client.player);
		if (connection != client.getConnection() || level != client.level || player != client.player) {
			connection = client.getConnection();
			level = client.level;
			player = client.player;
			session = UUID.randomUUID().toString();
			stackIdentity().clear();
			enabled.set(false);
			controlEpoch.incrementAndGet();
			remoteInput.release(client);
			preview.reset();
			messages.clear();
			menuIdentity = null;
			screenIdentity = null;
		}
		if (System.nanoTime() - lastSnapshot < 200_000_000L) return;
		lastSnapshot = System.nanoTime();
		try {
			snapshot = JSON.toJson(capture(client));
			actionError = "";
		} catch (Exception error) {
			enabled.set(false);
			controlEpoch.incrementAndGet();
			snapshot = "{\"connected\":false,\"error\":\"State capture failed; controls disabled\"}";
			if (!error.toString().equals(actionError)) logger.error("State capture failed", error);
			actionError = error.toString();
		}
		try { icons.renderPending(client, branding.getProperty("__APP_SLUG_NAME__")); iconError = ""; }
		catch (RuntimeException error) {
			if (!error.toString().equals(iconError)) logger.error("Item icon rendering failed", error);
			iconError = error.toString();
		}
		publishState();
	}

	private JsonObject item(Minecraft client, ItemStack stack) {
		var data = new JsonObject();
		data.addProperty("itemId", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
		data.addProperty("count", stack.getCount());
		data.addProperty("stackKey", stackIdentity().key(stack));
		data.addProperty("maxStackSize", stack.getMaxStackSize());
		if (stack.isDamageableItem()) {
			var durability = new JsonObject();
			durability.addProperty("max", stack.getMaxDamage());
			durability.addProperty("remaining", stack.getMaxDamage() - stack.getDamageValue());
			data.add("durability", durability);
		}
		data.addProperty("name", stack.isEmpty() ? "" : stack.getHoverName().getString());
		data.addProperty("fingerprint", digest(stack.getItem() + ":" + stack.getCount() + ":" + stack.getComponents()));
		String iconKey = digest(stack.getItem() + ":" + stack.getComponents());
		data.addProperty("iconKey", iconKey);
		icons.request(iconKey, stack);
		var tooltip = new JsonArray();
		var richTooltip = new JsonArray();
		if (!stack.isEmpty()) {
			for (var line : stack.getTooltipLines(Item.TooltipContext.of(client.level), client.player, TooltipFlag.NORMAL)) {
				tooltip.add(line.getString());
				richTooltip.add(textRuns(line));
			}
		}
		data.add("tooltip", tooltip);
		data.add("tooltipRich", richTooltip);
		if (!stack.isEmpty()) {
			var containerContents = stack.get(DataComponents.CONTAINER);
			if (containerContents != null) {
				var grouped = new java.util.LinkedHashMap<String, JsonObject>();
				for (var template : containerContents.nonEmptyItems()) {
					ItemStack inner = template.create();
					if (inner.isEmpty()) continue;
					String innerId = BuiltInRegistries.ITEM.getKey(inner.getItem()).toString();
					String innerName = inner.getHoverName().getString();
					String innerIconKey = digest(inner.getItem() + ":" + inner.getComponents());
					icons.request(innerIconKey, inner);
					String groupKey = innerId + "|" + innerName;
					var existing = grouped.get(groupKey);
					if (existing != null) {
						existing.addProperty("count", existing.get("count").getAsInt() + inner.getCount());
					} else {
						var entry = new JsonObject();
						entry.addProperty("itemId", innerId);
						entry.addProperty("name", innerName);
						entry.addProperty("count", inner.getCount());
						entry.addProperty("maxStackSize", inner.getMaxStackSize());
						entry.addProperty("iconKey", innerIconKey);
						grouped.put(groupKey, entry);
					}
				}
				if (!grouped.isEmpty()) {
					var nested = new JsonArray();
					for (var entry : grouped.values()) nested.add(entry);
					data.add("contents", nested);
				}
			}
		}
		return data;
	}

	private JsonObject capture(Minecraft client) {
		var data = new JsonObject();
		boolean connected = client.player != null && client.level != null && client.getConnection() != null;
		data.addProperty("connected", connected);
		data.addProperty("session", session);
		data.addProperty("capturedAt", System.currentTimeMillis());
		data.addProperty("name", branding.getProperty("__APP_NAME__"));
		data.addProperty("version", branding.getProperty("__APP_VERSION__"));
		data.addProperty("protocolVersion", 10);
		data.add("capabilities", BridgeCapabilities.snapshot(client));
		data.add("autoBuild", autoBuild.snapshot());
		data.addProperty("sequence", ++stateSequence);
		data.addProperty("paused", client.gui.screen() != null && client.gui.screen().isPauseScreen());
		data.addProperty("worldPaused", client.isPaused());
		data.addProperty("multiplayer", !client.hasSingleplayerServer());
		boolean connecting = !connectingAddress.isEmpty() && client.gui.screen() != null && client.gui.screen().getClass().getName().endsWith("ConnectScreen");
		data.addProperty("connecting", connecting);
		if (connecting) data.addProperty("connectingAddress", connectingAddress);
		var chat = new JsonArray();
		messages.forEach(chat::add);
		data.add("chat", chat);
		if (!connected) return data;
		var server = client.getCurrentServer();
		if (server != null) data.addProperty("serverAddress", server.ip);
		var currentPlayer = client.player;
		var stats = new JsonObject();
		stats.addProperty("name", currentPlayer.getName().getString());
		stats.addProperty("health", currentPlayer.getHealth());
		stats.addProperty("maxHealth", currentPlayer.getMaxHealth());
		stats.addProperty("food", currentPlayer.getFoodData().getFoodLevel());
		stats.addProperty("level", currentPlayer.experienceLevel);
		stats.addProperty("xpProgress", currentPlayer.experienceProgress);
		stats.addProperty("armor", currentPlayer.getArmorValue());
		stats.addProperty("absorption", currentPlayer.getAbsorptionAmount());
		stats.addProperty("air", currentPlayer.getAirSupply());
		stats.addProperty("maxAir", currentPlayer.getMaxAirSupply());
		stats.addProperty("underwater", currentPlayer.isUnderWater());
		stats.addProperty("onFire", currentPlayer.isOnFire());
		stats.addProperty("freezing", currentPlayer.isFullyFrozen());
		stats.addProperty("sprinting", currentPlayer.isSprinting());
		stats.addProperty("sneaking", currentPlayer.isCrouching());
		stats.addProperty("swimming", currentPlayer.isSwimming());
		stats.addProperty("gliding", currentPlayer.isFallFlying());
		stats.addProperty("blocking", currentPlayer.isBlocking());
		var effects = new JsonArray();
		for (var effect : currentPlayer.getActiveEffects()) {
			var entry = new JsonObject();
			entry.addProperty("id", BuiltInRegistries.MOB_EFFECT.getKey(effect.getEffect().value()).toString());
			entry.addProperty("name", effect.getEffect().value().getDisplayName().getString());
			entry.addProperty("amplifier", effect.getAmplifier());
			entry.addProperty("durationTicks", effect.getDuration());
			entry.addProperty("infinite", effect.isInfiniteDuration());
			effects.add(entry);
		}
		stats.add("effects", effects);
		stats.addProperty("x", currentPlayer.getX());
		stats.addProperty("y", currentPlayer.getY());
		stats.addProperty("z", currentPlayer.getZ());
		stats.addProperty("dimension", client.level.dimension().identifier().toString());
		stats.addProperty("selectedSlot", currentPlayer.getInventory().getSelectedSlot());
		data.add("player", stats);
		stats.addProperty("yaw", currentPlayer.getYRot());
		stats.addProperty("pitch", currentPlayer.getXRot());
		data.add("input", remoteInput.snapshot());
		var target = new JsonObject();
		target.addProperty("type", "miss");
		if (client.hitResult instanceof BlockHitResult hit && hit.getType() == net.minecraft.world.phys.HitResult.Type.BLOCK) {
			var block = client.level.getBlockState(hit.getBlockPos()).getBlock();
			target.addProperty("type", "block");
			target.addProperty("name", block.getName().getString());
			target.addProperty("id", BuiltInRegistries.BLOCK.getKey(block).toString());
			target.addProperty("x", hit.getBlockPos().getX());
			target.addProperty("y", hit.getBlockPos().getY());
			target.addProperty("z", hit.getBlockPos().getZ());
		} else if (client.hitResult instanceof EntityHitResult hit) {
			target.addProperty("type", "entity");
			target.addProperty("name", hit.getEntity().getName().getString());
			target.addProperty("id", hit.getEntity().getUUID().toString());
		}
		data.add("target", target);
		data.add("nearbyContainers", NearbyContainers.scan(client, NearbyContainers.DEFAULT_RADIUS));
		var scoreboard = client.level.getScoreboard();
		var team = scoreboard.getPlayersTeam(currentPlayer.getScoreboardName());
		var objective = team != null && team.getColor().isPresent() ? scoreboard.getDisplayObjective(team.getColor().get().displaySlot()) : null;
		if (objective == null) objective = scoreboard.getDisplayObjective(DisplaySlot.SIDEBAR);
		var sidebar = new JsonObject();
		var lines = new JsonArray();
		if (objective != null) {
			sidebar.addProperty("title", objective.getDisplayName().getString());
			var format = objective.numberFormatOrDefault(StyledFormat.SIDEBAR_DEFAULT);
			scoreboard.listPlayerScores(objective).stream().filter(entry -> !entry.isHidden())
				.sorted(java.util.Comparator.comparingInt(PlayerScoreEntry::value).reversed().thenComparing(PlayerScoreEntry::owner, String.CASE_INSENSITIVE_ORDER)).limit(15)
				.forEach(entry -> {
					var line = new JsonObject();
					line.addProperty("text", PlayerTeam.formatNameForTeam(scoreboard.getPlayersTeam(entry.owner()), entry.ownerName()).getString());
					line.addProperty("value", entry.formatValue(format).getString());
					lines.add(line);
				});
		} else sidebar.addProperty("title", "Scoreboard");
		sidebar.add("lines", lines);
		data.add("scoreboard", sidebar);
		var inventory = new JsonArray();
		for (int index = 0; index < currentPlayer.getInventory().getContainerSize(); index++) {
			var entry = item(client, currentPlayer.getInventory().getItem(index));
			entry.addProperty("index", index);
			if (index < 9) entry.addProperty("hotbarIndex", index);
			for (int slotIndex = 0; slotIndex < currentPlayer.containerMenu.slots.size(); slotIndex++) {
				var slot = currentPlayer.containerMenu.slots.get(slotIndex);
				if (slot.container == currentPlayer.getInventory() && slot.getContainerSlot() == index) { entry.addProperty("slot", slotIndex); break; }
			}
			inventory.add(entry);
		}
		data.add("inventory", inventory);
		var inventoryTop = new JsonArray();
		for (int index = 0; index < currentPlayer.inventoryMenu.slots.size(); index++) {
			if (index >= InventoryMenu.INV_SLOT_START && index != InventoryMenu.SHIELD_SLOT) continue;
			var slot = currentPlayer.inventoryMenu.getSlot(index);
			var entry = item(client, slot.getItem());
			entry.addProperty("index", index);
			if (currentPlayer.containerMenu == currentPlayer.inventoryMenu) entry.addProperty("slot", index);
			entry.addProperty("x", slot.x);
			entry.addProperty("y", slot.y);
			if (index == InventoryMenu.RESULT_SLOT) entry.addProperty("role", "craft-result");
			else if (index >= InventoryMenu.CRAFT_SLOT_START && index < InventoryMenu.CRAFT_SLOT_END) entry.addProperty("role", "craft-input");
			else entry.addProperty("role", Inventory.EQUIPMENT_SLOT_MAPPING.get(slot.getContainerSlot()).getName());
			inventoryTop.add(entry);
		}
		data.add("inventoryTop", inventoryTop);
		AbstractContainerMenu menu = currentPlayer.containerMenu;
		Screen screen = client.gui.screen();
		syncScreen(client);
		boolean interactive = screen instanceof AbstractContainerScreen<?> handled && handled.getMenu() == menu;
		var view = new JsonObject();
		view.addProperty("generation", screenGeneration);
		view.addProperty("title", screen == null ? "Game" : screen.getTitle().getString());
		view.addProperty("interactive", interactive);
		view.addProperty("gameplay", screen == null);
		view.addProperty("inventory", menu == currentPlayer.inventoryMenu);
		view.addProperty("containerId", menu.containerId);
		view.addProperty("stateId", menu.getStateId());
		view.add("carried", item(client, menu.getCarried()));
		var slots = new JsonArray();
		if (interactive) {
			for (int index = 0; index < menu.slots.size(); index++) {
				var slot = menu.slots.get(index);
				var entry = item(client, slot.getItem());
				entry.addProperty("slot", index);
				entry.addProperty("x", slot.x);
				entry.addProperty("y", slot.y);
				entry.addProperty("active", slot.isActive());
				entry.addProperty("playerInventory", slot.container == currentPlayer.getInventory());
				if (slot.container == currentPlayer.getInventory()) entry.addProperty("inventoryIndex", slot.getContainerSlot());
				if (slot.container == currentPlayer.getInventory() && slot.getContainerSlot() < 9) entry.addProperty("hotbarIndex", slot.getContainerSlot());
				slots.add(entry);
			}
		}
		view.add("slots", slots);
		var buttons = new JsonArray();
		if (interactive) {
			var children = screen.children();
			for (int index = 0; index < children.size(); index++) {
				if (children.get(index) instanceof AbstractButton button && button.visible) {
					var entry = new JsonObject();
					entry.addProperty("id", index);
					entry.addProperty("label", button.getMessage().getString());
					entry.addProperty("active", button.active);
					buttons.add(entry);
				}
			}
		}
		view.add("buttons", buttons);
		data.add("screen", view);
		data.add("icons", icons.snapshot());
		// Include carried items, item components and screen identity so a stale click cannot target a new listing.
		data.addProperty("revision", digest(session + view + inventory.toString() + stats.get("selectedSlot")));
		return data;
	}

	private JsonObject suggestChat(String text, int cursor, boolean explicit) {
		var result = new JsonObject();
		result.addProperty("start", cursor);
		result.addProperty("end", cursor);
		result.add("items", new JsonArray());
		var future = new CompletableFuture<JsonObject>();
		Minecraft.getInstance().execute(() -> {
			try {
				var client = Minecraft.getInstance();
				var connection = client.getConnection();
				if (connection == null) { future.complete(result); return; }
				ClientSuggestionProvider provider = connection.getSuggestionsProvider();
				if (text.startsWith("/")) {
					StringReader reader = new StringReader(text);
					reader.skip();
					CommandDispatcher<ClientSuggestionProvider> serverDispatcher = connection.getCommands();
					ParseResults<ClientSuggestionProvider> serverParse = serverDispatcher.parse(reader, provider);
					CompletableFuture<Suggestions> serverFuture = serverDispatcher.getCompletionSuggestions(serverParse, cursor);

					CompletableFuture<Suggestions> clientFuture = null;
					CommandDispatcher<FabricClientCommandSource> clientDispatcher = ClientCommands.getActiveDispatcher();
					if (clientDispatcher != null && provider instanceof FabricClientCommandSource clientSource) {
						StringReader clientReader = new StringReader(text);
						clientReader.skip();
						ParseResults<FabricClientCommandSource> clientParse = clientDispatcher.parse(clientReader, clientSource);
						clientFuture = clientDispatcher.getCompletionSuggestions(clientParse, cursor);
					}

					String usage = "";
					var context = serverParse.getContext();
					if (!context.getNodes().isEmpty()) {
						var lastNode = context.getNodes().getLast().getNode();
						var smartUsage = serverDispatcher.getSmartUsage(lastNode, provider);
						if (!smartUsage.isEmpty()) usage = String.join(" | ", smartUsage.values().stream().limit(3).toList());
					}
					String finalUsage = usage;
					CompletableFuture<Suggestions> finalClientFuture = clientFuture;
					CompletableFuture<Suggestions> combined = finalClientFuture == null ? serverFuture : serverFuture.thenCombine(finalClientFuture, (a, b) ->
						Suggestions.merge(text, List.of(a == null ? Suggestions.empty().join() : a, b == null ? Suggestions.empty().join() : b)));
					combined.whenComplete((suggestions, error) -> {
						var out = new JsonObject();
						var items = new JsonArray();
						int start = cursor;
						int end = cursor;
						if (suggestions != null && !suggestions.isEmpty()) {
							start = suggestions.getRange().getStart();
							end = suggestions.getRange().getEnd();
							var seen = new java.util.LinkedHashSet<String>();
							for (Suggestion suggestion : suggestions.getList()) {
								if (!seen.add(suggestion.getText())) continue;
								var entry = new JsonObject();
								entry.addProperty("text", suggestion.getText());
								if (suggestion.getTooltip() != null) entry.addProperty("tooltip", suggestion.getTooltip().getString());
								items.add(entry);
								if (items.size() >= 40) break;
							}
						}
						out.addProperty("start", start);
						out.addProperty("end", end);
						out.add("items", items);
						if (!finalUsage.isEmpty()) out.addProperty("usage", finalUsage);
						future.complete(out);
					});
					return;
				}
				if (!explicit) { future.complete(result); return; }
				int wordStart = cursor;
				while (wordStart > 0 && !Character.isWhitespace(text.charAt(wordStart - 1))) wordStart--;
				String prefix = text.substring(wordStart, cursor).toLowerCase(Locale.ROOT);
				var items = new JsonArray();
				var names = new ArrayList<>(provider.getOnlinePlayerNames());
				names.sort(String.CASE_INSENSITIVE_ORDER);
				for (String name : names) {
					if (!prefix.isEmpty() && !name.toLowerCase(Locale.ROOT).startsWith(prefix)) continue;
					var entry = new JsonObject();
					entry.addProperty("text", name);
					items.add(entry);
					if (items.size() >= 40) break;
				}
				result.addProperty("start", wordStart);
				result.addProperty("end", cursor);
				result.add("items", items);
				future.complete(result);
			} catch (Exception error) {
				logger.debug("Chat suggestion failed", error);
				future.complete(result);
			}
		});
		try { return future.get(450, TimeUnit.MILLISECONDS); }
		catch (Exception error) { return result; }
	}

	private void handle(HttpExchange exchange) throws IOException {
		try {
			var authorization = exchange.getRequestHeaders().getFirst("Authorization");
			if (authorization == null || !MessageDigest.isEqual(authorization.getBytes(StandardCharsets.UTF_8), ("Bearer " + token).getBytes(StandardCharsets.UTF_8))) {
				reply(exchange, 401, failure("Unauthorized"));
				return;
			}
			String path = exchange.getRequestURI().getPath();
			String method = exchange.getRequestMethod();
			if (method.equals("GET") && (path.equals("/events") || path.equals("/frames"))) {
				if (path.equals("/events")) publishState();
				if (path.equals("/frames")) frames().serve(exchange);
				else events().serve(exchange);
				return;
			}
			if (path.equals("/capabilities") && method.equals("GET")) {
				var data = JsonParser.parseString(snapshot).getAsJsonObject().getAsJsonObject("capabilities");
				if (data == null) { reply(exchange, 503, failure("Client is initializing")); return; }
				reply(exchange, 200, data); return;
			}
			if (path.equals("/password") && method.equals("GET")) {
				String password = gateway == null ? "" : gateway.password();
				if (password.isBlank()) { reply(exchange, 503, failure("Gateway password is unavailable")); return; }
				var response = new JsonObject(); response.addProperty("password", password); reply(exchange, 200, response); return;
			}
			if (path.equals("/gateway-config") && method.equals("POST")) {
				if (gateway == null) { reply(exchange, 503, failure("Gateway runtime is unavailable")); return; }
				byte[] bytes = exchange.getRequestBody().readNBytes(1025);
				if (bytes.length > 1024) throw new IllegalArgumentException("Payload is too large");
				JsonObject body = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				String nextHost = body.has("host") && body.get("host").isJsonPrimitive() ? body.get("host").getAsString() : null;
				String nextPassword = body.has("password") && body.get("password").isJsonPrimitive() ? body.get("password").getAsString().trim() : null;
				gateway.updateGatewayConfig(nextHost, nextPassword);
				var response = new JsonObject(); response.addProperty("ok", true); reply(exchange, 200, response); return;
			}
			if (path.equals("/message") && method.equals("POST")) {
				byte[] bytes = exchange.getRequestBody().readNBytes(257);
				if (bytes.length > 256) throw new IllegalArgumentException("Message is too long");
				var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				String message = string(request, "text");
				if (message.isBlank() || message.startsWith("/") || message.codePoints().anyMatch(Character::isISOControl)) throw new IllegalArgumentException("Message must be nonempty, contain no commands, and contain no control characters");
				Minecraft.getInstance().execute(() -> Minecraft.getInstance().gui.hud.getChat().addClientSystemMessage(Component.literal(message)));
				reply(exchange, 202, success()); return;
			}
			if (path.equals("/suggest") && method.equals("POST")) {
				byte[] bytes = exchange.getRequestBody().readNBytes(1025);
				if (bytes.length > 1024) throw new IllegalArgumentException("Request is too large");
				var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				String text = request.has("text") && !request.get("text").isJsonNull() ? request.get("text").getAsString() : "";
				if (text.length() > 256) throw new IllegalArgumentException("Text is too long");
				int cursor = request.has("cursor") && request.get("cursor").isJsonPrimitive() ? request.get("cursor").getAsInt() : text.length();
				cursor = Math.max(0, Math.min(text.length(), cursor));
				boolean explicit = request.has("explicit") && request.get("explicit").isJsonPrimitive() && request.get("explicit").getAsBoolean();
				reply(exchange, 200, suggestChat(text, cursor, explicit));
				return;
			}
			if (path.equals("/connect") && method.equals("POST")) {
				byte[] bytes = exchange.getRequestBody().readNBytes(257);
				if (bytes.length > 256) throw new IllegalArgumentException("Server address is too long");
				var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				String address = string(request, "address");
				if (address.isBlank() || address.length() > 255 || address.codePoints().anyMatch(codePoint -> Character.isISOControl(codePoint) || Character.isWhitespace(codePoint)) || address.contains("/")) throw new IllegalArgumentException("Invalid server address");
				Minecraft.getInstance().execute(() -> {
					try { connect(Minecraft.getInstance(), address); }
					catch (Exception error) { connectingAddress = ""; logger.warn("Could not connect to server {}", address, error); }
				});
				connectingAddress = address;
				reply(exchange, 202, success()); return;
			}
			if (path.equals("/disconnect") && method.equals("POST")) {
				enabled.set(false);
				controlEpoch.incrementAndGet();
				Minecraft.getInstance().execute(() -> {
					var client = Minecraft.getInstance();
					remoteInput.release(client);
					menuPointer.release(client.gui.screen());
					client.disconnect(null, false);
				});
				reply(exchange, 202, success()); return;
			}
			if (path.equals("/auto-build/debug") && method.equals("POST")) {
				var bytes = exchange.getRequestBody().readNBytes(1025);
				if (bytes.length > 1024) throw new IllegalArgumentException("Debug query too large");
				var query = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				if (!query.has("steps")) query.addProperty("steps", 6);
				if (!query.has("history")) query.addProperty("history", 0);
				integer(query, "steps", 0, 100);
				integer(query, "history", 0, 200);
				if (query.has("radius")) integer(query, "radius", 0, 6);
				if (query.has("planOffset")) integer(query, "planOffset", 0, 500000);
				if (query.has("planLimit")) integer(query, "planLimit", 0, 500);
				if (!debugPending.compareAndSet(false, true)) {
					reply(exchange, 429, failure("Debug snapshot already pending"));
					return;
				}
				var future = new CompletableFuture<JsonObject>();
				var client = Minecraft.getInstance();
				client.execute(() -> {
					try {
						if (!future.isCancelled()) future.complete(autoBuild.debug(client, query));
					} catch (IllegalArgumentException invalid) {
						future.complete(failure(invalid.getMessage()));
					} catch (RuntimeException error) {
						logger.warn("Auto Build debug snapshot failed", error);
						future.completeExceptionally(error);
					} finally {
						debugPending.set(false);
					}
				});
				try {
					var data = future.get(2500, TimeUnit.MILLISECONDS);
					reply(exchange, data.has("error") ? 400 : 200, data);
				} catch (java.util.concurrent.TimeoutException error) {
					future.cancel(false);
					reply(exchange, 504, failure("Debug snapshot timed out"));
				} catch (InterruptedException | java.util.concurrent.ExecutionException error) {
					reply(exchange, 500, failure("Debug snapshot failed"));
				}
				return;
			}
			if (path.equals("/path") && method.equals("POST")) {
				byte[] bytes = exchange.getRequestBody().readNBytes(1025);
				if (bytes.length > 1024) throw new IllegalArgumentException("Request is too large");
				var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				int tx = integer(request, "x", -30_000_000, 30_000_000);
				int ty = integer(request, "y", -2048, 2048);
				int tz = integer(request, "z", -30_000_000, 30_000_000);
				Integer ox = request.has("otherX") && !request.get("otherX").isJsonNull() ? integer(request, "otherX", -30_000_000, 30_000_000) : null;
				Integer oy = request.has("otherY") && !request.get("otherY").isJsonNull() ? integer(request, "otherY", -2048, 2048) : null;
				Integer oz = request.has("otherZ") && !request.get("otherZ").isJsonNull() ? integer(request, "otherZ", -30_000_000, 30_000_000) : null;
				int maxRange = request.has("maxRange") && !request.get("maxRange").isJsonNull() ? integer(request, "maxRange", 4, 56) : NearbyContainers.DEFAULT_RADIUS;
				boolean exact = request.has("exact") && !request.get("exact").isJsonNull() && request.get("exact").getAsBoolean();
				var future = new CompletableFuture<JsonObject>();
				Minecraft.getInstance().execute(() -> {
					try { future.complete(NearbyContainers.findPath(Minecraft.getInstance(), tx, ty, tz, ox, oy, oz, maxRange, exact)); }
					catch (Exception error) { future.complete(failure(error.getMessage() == null ? "Pathfinding failed" : error.getMessage())); }
				});
				try { reply(exchange, 200, future.get(1500, TimeUnit.MILLISECONDS)); }
				catch (Exception error) { reply(exchange, 504, failure("Pathfinding timed out")); }
				return;
			}
			if (path.equals("/state") && method.equals("GET")) {
				var data = JsonParser.parseString(snapshot).getAsJsonObject();
				data.addProperty("enabled", enabled.get());
				data.addProperty("controlEpoch", controlEpoch.get());
				reply(exchange, 200, data);
				return;
			}
			if (path.equals("/preview") && method.equals("POST")) {
				byte[] bytes = exchange.getRequestBody().readNBytes(1025);
				if (bytes.length > 1024) throw new IllegalArgumentException("Preview configuration too large");
				var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
				var scaling = request.has("scaling") && !request.get("scaling").isJsonNull() ? GamePreview.Scaling.parse(string(request, "scaling")) : GamePreview.Scaling.BILINEAR;
				preview.configure(integer(request, "fps", 1, 60), integer(request, "width", 320, 1920), integer(request, "quality", 1, 100), scaling);
				reply(exchange, 200, success());
				return;
			}
			if (path.equals("/stop") && method.equals("POST")) {
				enabled.set(false);
				controlEpoch.incrementAndGet();
				Minecraft.getInstance().execute(() -> {
					var client = Minecraft.getInstance();
					remoteInput.release(client);
					autoBuild.stopRemote(client);
					menuPointer.release(client.gui.screen());
				});
				publishState();
				reply(exchange, 200, success());
				return;
			}
			if (!method.equals("POST") || !(path.equals("/action") || path.equals("/enable"))) {
				reply(exchange, 404, failure("Unknown endpoint"));
				return;
			}
			byte[] bytes = exchange.getRequestBody().readNBytes(65_537);
			if (bytes.length > 65_536) throw new IllegalArgumentException("Request too large");
			var request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
			boolean inputRequest = path.equals("/action") && java.util.Set.of("input", "menu-pointer").contains(string(request, "action"));
			boolean quickRequest = path.equals("/action") && java.util.Set.of("close-screen", "select-hotbar").contains(string(request, "action"));
			if (!inputRequest && !quickRequest && !busy.compareAndSet(false, true)) {
				reply(exchange, 409, failure("An action is already pending"));
				return;
			}
			var result = new CompletableFuture<JsonObject>();
			var phase = new AtomicInteger(0);
			long deadline = System.nanoTime() + (inputRequest ? 500_000_000L : 2_000_000_000L);
			long epoch = controlEpoch.get();
			Minecraft.getInstance().execute(() -> {
				try {
					if (!phase.compareAndSet(0, 1) || System.nanoTime() > deadline) {
						result.complete(failure("Action expired before execution"));
						return;
					}
					if (controlEpoch.get() != epoch) throw new IllegalArgumentException("Controls changed; refresh state");
					result.complete(perform(Minecraft.getInstance(), path, request));
					publishState();
				} catch (Exception error) {
					result.complete(failure(error instanceof IllegalArgumentException ? error.getMessage() : "Client action failed"));
					if (!(error instanceof IllegalArgumentException)) logger.error("Client action failed", error);
				} finally {
					if (!inputRequest && !quickRequest) busy.set(false);
				}
			});
			try {
				var response = result.get(2500, TimeUnit.MILLISECONDS);
				reply(exchange, response.has("error") ? 409 : 200, response);
			} catch (Exception error) {
				boolean canceled = phase.compareAndSet(0, 2);
				reply(exchange, 504, failure(canceled ? "Action canceled before execution" : "Action outcome unknown; inspect state before continuing"));
			}
		} catch (IllegalArgumentException | IllegalStateException | com.google.gson.JsonParseException error) {
			reply(exchange, 400, failure("Invalid request: " + error.getMessage()));
		} finally {
			exchange.close();
		}
	}

	private JsonObject perform(Minecraft client, String path, JsonObject request) {
		if (client.player == null || client.level == null || client.getConnection() == null || connection != client.getConnection() || level != client.level || player != client.player) {
			throw new IllegalArgumentException("Player session changed or disconnected");
		}
		if (!session.equals(string(request, "session"))) throw new IllegalArgumentException("Player session changed");
		if (number(request, "controlEpoch") != controlEpoch.get()) throw new IllegalArgumentException("Controls changed; refresh state");
		String id = string(request, "id");
		try { UUID.fromString(id); } catch (Exception error) { throw new IllegalArgumentException("id must be a UUID"); }
		if (!requestIds.add(id)) throw new IllegalArgumentException("Duplicate action rejected");
		while (requestIds.size() > 2048) requestIds.removeFirst();
		if (path.equals("/enable")) {
			enabled.set(true);
			return success();
		}
		if (!enabled.get()) throw new IllegalArgumentException("Remote actions are disabled");
		String action = string(request, "action");
		if (autoBuild.controlsGame() && !action.equals("auto-build"))
			throw new IllegalArgumentException("Stop Auto Build before issuing manual actions.");
		if (action.equals("menu-pointer")) {
			syncScreen(client);
			var screen = client.gui.screen();
			if (screen == null || client.gui.overlay() != null || number(request, "generation") != screenGeneration) {
				throw new IllegalArgumentException("Menu changed; wait for the new preview");
			}
			String controller = string(request, "controller");
			try { UUID.fromString(controller); }
			catch (IllegalArgumentException error) { throw new IllegalArgumentException("controller must be a UUID"); }
			var events = request.get("events");
			if (events == null || !events.isJsonArray() || events.getAsJsonArray().isEmpty() || events.getAsJsonArray().size() > 32) {
				throw new IllegalArgumentException("Expected 1 to 32 menu pointer events");
			}
			var pointerEvents = new java.util.ArrayList<MenuPointer.Event>();
			for (var entry : events.getAsJsonArray()) {
				if (!entry.isJsonObject()) throw new IllegalArgumentException("Invalid menu pointer event");
				var event = entry.getAsJsonObject();
				String type = string(event, "type");
				if (!java.util.Set.of("move", "down", "up", "click", "scroll", "leave").contains(type)) throw new IllegalArgumentException("Invalid menu pointer event type");
				int button = java.util.Set.of("down", "up", "click").contains(type) ? integer(event, "button", 1, 3) : 0;
				int modifiers = event.has("modifiers") ? integer(event, "modifiers", 0, 3) : 0;
				pointerEvents.add(new MenuPointer.Event(type, decimal(event, "x", 0, 1), decimal(event, "y", 0, 1), button,
					type.equals("scroll") ? decimal(event, "scroll", -12, 12) : 0, modifiers));
			}
			menuPointer.apply(client, screen, controller, pointerEvents);
			return success();
		}
		if (action.equals("input")) {
			String controller = string(request, "controller");
			try { UUID.fromString(controller); } catch (IllegalArgumentException error) { throw new IllegalArgumentException("controller must be a UUID"); }
			long sequence = number(request, "sequence");
			if (sequence < 0 || sequence > 9_007_199_254_740_991L) throw new IllegalArgumentException("sequence is out of range");
			int lease = integer(request, "leaseMs", 100, 500);
			var controls = request.get("controls");
			if (controls == null || !controls.isJsonArray() || controls.getAsJsonArray().size() > 32) throw new IllegalArgumentException("controls must be an array of at most 32 binding IDs");
			var requested = new java.util.LinkedHashSet<String>();
			for (var control : controls.getAsJsonArray()) {
				if (!control.isJsonPrimitive() || !control.getAsJsonPrimitive().isString() || control.getAsString().isEmpty() || control.getAsString().length() > 128 || !requested.add(control.getAsString())) throw new IllegalArgumentException("Unknown or duplicate input control");
			}
			if (request.has("expect")) ActionGuards.check(capture(client), request.get("expect"));
			var keyboard = request.get("keyboard");
			var keys = new java.util.ArrayList<RemoteInput.KeyboardEvent>();
			if (keyboard != null) {
				if (!keyboard.isJsonArray() || keyboard.getAsJsonArray().size() > 32) throw new IllegalArgumentException("keyboard must be an array of at most 32 events");
				for (var element : keyboard.getAsJsonArray()) {
					if (!element.isJsonObject()) throw new IllegalArgumentException("Invalid keyboard event");
					var event = element.getAsJsonObject();
					int scan = integer(event, "scan", 0, 511);
					int keyAction = integer(event, "action", -1, 1);
					int modifiers = integer(event, "modifiers", 0, 0x0fc3);
					String text = string(event, "text");
					int character = text.isEmpty() ? 0 : text.codePointAt(0);
					if ((modifiers & ~0x0fc3) != 0 || (scan == 0 && character == 0)
							|| (!text.isEmpty() && (text.length() != Character.charCount(character) || Character.isISOControl(character)
							|| character >= Character.MIN_SURROGATE && character <= Character.MAX_SURROGATE || keyAction == 0))) {
						throw new IllegalArgumentException("Invalid keyboard event");
					}
					keys.add(new RemoteInput.KeyboardEvent(scan, keyAction, modifiers, character));
				}
			}
			remoteInput.update(client, controller, sequence, requested, lease, decimal(request, "yawDelta", -180, 180), decimal(request, "pitchDelta", -90, 90), keyboard != null ? keys : null);
			var afterInput = capture(client);
			snapshot = JSON.toJson(afterInput);
			var inputResponse = success();
			afterInput.addProperty("enabled", enabled.get());
			afterInput.addProperty("controlEpoch", controlEpoch.get());
			inputResponse.add("state", afterInput);
			return inputResponse;
		}
		boolean desktop = action.equals("container-input");
		boolean quick = action.equals("auto-build") || action.equals("close-screen") || action.equals("select-hotbar") || action.equals("key-press");
		var fresh = capture(client);
		if (request.has("expect")) ActionGuards.check(fresh, request.get("expect"));
		else if (!quick && !string(fresh, "revision").equals(string(request, "revision"))) throw new IllegalArgumentException("Screen or inventory changed; review the latest state");
		var currentPlayer = client.player;
		var menu = currentPlayer.containerMenu;
		switch (action) {
			case "auto-build" -> {
				remoteInput.release(client);
				autoBuild.action(client, request);
			}
			case "container-input" -> {
				if (!(client.gui.screen() instanceof AbstractContainerScreen<?> handled) || handled.getMenu() != menu || client.gameMode == null) throw new IllegalArgumentException("No interactive container is open");
				var raw = request.get("clicks");
				if (raw == null || !raw.isJsonArray() || raw.getAsJsonArray().size() > 128) throw new IllegalArgumentException("clicks must contain at most 128 native inputs");
				var slots = new java.util.ArrayList<Integer>();
				var buttons = new java.util.ArrayList<Integer>();
				var inputs = new java.util.ArrayList<ContainerInput>();
				var dragSlots = new java.util.HashSet<Integer>();
				int dragType = -1;
				// Validate the complete batch before invoking any native method.
				for (var element : raw.getAsJsonArray()) {
					if (!element.isJsonObject()) throw new IllegalArgumentException("Invalid container input");
					var click = element.getAsJsonObject();
					int slot = integer(click, "slot", -999, menu.slots.size() - 1);
					if (slot < 0 && slot != -999 || slot >= 0 && !menu.getSlot(slot).isActive()) throw new IllegalArgumentException("Invalid or inactive slot");
					ContainerInput input;
					try { input = ContainerInput.valueOf(string(click, "input")); }
					catch (IllegalArgumentException error) { throw new IllegalArgumentException("Unknown native container input"); }
					int button = integer(click, "button", 0, 40);
					boolean valid = switch (input) {
						case PICKUP, QUICK_MOVE, THROW, PICKUP_ALL -> button <= 1;
						case SWAP -> button <= 8 || button == 40;
						case CLONE -> button == 2;
						case QUICK_CRAFT -> button <= 10 && AbstractContainerMenu.getQuickcraftHeader(button) <= 2 && AbstractContainerMenu.getQuickcraftType(button) <= 2;
					};
					if (!valid) throw new IllegalArgumentException("Invalid button for native container input");
					if (input == ContainerInput.QUICK_CRAFT) {
						int stage = AbstractContainerMenu.getQuickcraftHeader(button);
						int type = AbstractContainerMenu.getQuickcraftType(button);
						if (inputs.isEmpty() && stage == 0 && slot == -999 && !menu.getCarried().isEmpty()
								&& (type != 2 || currentPlayer.isCreative())) {
							dragType = type;
						} else if (dragType != type || stage == 0 || stage == 1 && (slot < 0 || !dragSlots.add(slot))
								|| stage == 2 && (slot != -999 || dragSlots.isEmpty() || inputs.size() != raw.getAsJsonArray().size() - 1)) {
							throw new IllegalArgumentException("Invalid quick-craft sequence");
						}
					} else if (dragType >= 0 || slot == -999 && (input != ContainerInput.PICKUP || menu.getCarried().isEmpty())) {
						throw new IllegalArgumentException("Invalid container click sequence");
					}
					slots.add(slot); buttons.add(button); inputs.add(input);
				}
				if (dragType >= 0 && AbstractContainerMenu.getQuickcraftHeader(buttons.getLast()) != 2) throw new IllegalArgumentException("Incomplete quick-craft sequence");
				if (dragType >= 0) {
					var carried = menu.getCarried();
					int accepted = 0;
					for (int index = 1; index < slots.size() - 1;) {
						var target = menu.getSlot(slots.get(index));
						if (AbstractContainerMenu.canItemQuickReplace(target, carried, true) && target.mayPlace(carried)
								&& menu.canDragTo(target) && (dragType == 2 || carried.getCount() > accepted)) {
							accepted++;
							index++;
						} else {
							slots.remove(index);
							buttons.remove(index);
							inputs.remove(index);
						}
					}
					if (accepted == 0) break;
				}
				for (int index = 0; index < slots.size(); index++) {
					if (currentPlayer.containerMenu != menu || client.gui.screen() != handled) break;
					client.gameMode.handleContainerInput(menu.containerId, slots.get(index), buttons.get(index), inputs.get(index), currentPlayer);
				}
			}
			case "key-press" -> {
				if (client.gui.screen() != null) throw new IllegalArgumentException("Key presses require the game view");
				String binding = string(request, "binding");
				net.minecraft.client.KeyMapping found = null;
				for (var mapping : client.options.keyMappings) if (mapping.getName().equals(binding)) { found = mapping; break; }
				if (found == null || found.isUnbound()) throw new IllegalArgumentException("Binding is unavailable or unbound");
				net.minecraft.client.KeyMapping.click(InputConstants.getKey(found.saveString()));
			}
			case "chat", "command" -> {
				if (client.gui.screen() != null) throw new IllegalArgumentException("Close the current screen before sending chat or commands");
				String text = string(request, "text");
				boolean command = action.equals("command");
				int maxLength = command ? 255 : 256;
				if (text.isBlank() || text.length() > maxLength || text.chars().anyMatch(character -> character < 32 || character == 127 || character == 167)) throw new IllegalArgumentException("Invalid chat or command text");
				if (text.stripLeading().startsWith("/")) throw new IllegalArgumentException(command ? "Command text must omit the leading slash" : "Use the command action for slash commands");
				client.gui.openChatScreen(command ? ChatMethod.COMMAND : ChatMethod.MESSAGE);
				if (!(client.gui.screen() instanceof ChatScreen chat)) throw new IllegalArgumentException("Chat is unavailable");
				chat.insertText(command ? "/" + text : text, true);
				chat.keyPressed(new KeyEvent(SDL_SCANCODE_RETURN, SDLK_RETURN, 0));
				if (client.gui.screen() == chat) throw new IllegalArgumentException("The chat screen did not submit the text");
			}
			case "open-inventory" -> {
				if (client.gui.screen() != null || menu != currentPlayer.inventoryMenu) throw new IllegalArgumentException("Close the current screen first");
				if (client.gameMode == null) throw new IllegalArgumentException("Inventory is unavailable");
				if (client.gameMode.isServerControlledInventory()) {
					currentPlayer.sendOpenInventory();
				} else {
					client.getTutorial().onOpenInventory();
					client.gui.setScreen(new InventoryScreen(currentPlayer));
				}
			}
			case "pause-game" -> {
				if (client.gui.screen() != null) throw new IllegalArgumentException("Close the current screen before pausing");
				client.pauseGame(false);
			}
			case "resume-game" -> {
				if (client.gui.screen() == null || !client.gui.screen().isPauseScreen()) throw new IllegalArgumentException("The pause menu is not open");
				client.gui.setScreen(null);
			}
			case "close-screen" -> {
				if (!(client.gui.screen() instanceof AbstractContainerScreen<?> handled)) throw new IllegalArgumentException("No container screen is open");
				handled.onClose();
			}
			case "select-hotbar" -> {
				if (client.gui.screen() != null) throw new IllegalArgumentException("Close the current screen before selecting a hotbar slot");
				if (currentPlayer.isSpectator()) throw new IllegalArgumentException("Hotbar selection is unavailable in spectator mode");
				if (currentPlayer.hasInfiniteMaterials() && (client.options.keyLoadHotbarActivator.isDown() || client.options.keySaveHotbarActivator.isDown())) {
					throw new IllegalArgumentException("Release the creative hotbar modifier before selecting a slot");
				}
				currentPlayer.getInventory().setSelectedSlot(integer(request, "slot", 0, 8));
			}
			case "press-button" -> {
				if (!(client.gui.screen() instanceof AbstractContainerScreen<?>)) throw new IllegalArgumentException("No container screen is open");
				int index = integer(request, "button", 0, client.gui.screen().children().size() - 1);
				if (!(client.gui.screen().children().get(index) instanceof AbstractButton button) || !button.active || !button.visible) throw new IllegalArgumentException("Button is unavailable");
				if (!button.getMessage().getString().equals(string(request, "label"))) throw new IllegalArgumentException("Button changed");
				button.onPress(new MouseButtonInfo(InputConstants.MOUSE_BUTTON_LEFT, 0));
			}
			default -> throw new IllegalArgumentException("Unknown action");
		}
		var after = capture(client);
		snapshot = JSON.toJson(after);
		var response = success();
		response.addProperty("id", id);
		response.addProperty("status", "dispatched");
		after.addProperty("enabled", enabled.get());
		after.addProperty("controlEpoch", controlEpoch.get());
		response.add("state", after);
		if (desktop) {
			var carriedChange = new JsonObject();
			carriedChange.add("before", fresh.getAsJsonObject("screen").getAsJsonObject("carried").get("fingerprint"));
			carriedChange.add("after", after.getAsJsonObject("screen").getAsJsonObject("carried").get("fingerprint"));
			response.add("carriedChange", carriedChange);
			var changes = new JsonArray();
			var oldSlots = fresh.getAsJsonObject("screen").getAsJsonArray("slots");
			var newSlots = after.getAsJsonObject("screen").getAsJsonArray("slots");
			if (fresh.getAsJsonObject("screen").get("generation").equals(after.getAsJsonObject("screen").get("generation"))) {
				for (int index = 0; index < Math.min(oldSlots.size(), newSlots.size()); index++) {
					var beforeItem = oldSlots.get(index).getAsJsonObject();
					var afterItem = newSlots.get(index).getAsJsonObject();
					if (!beforeItem.get("fingerprint").equals(afterItem.get("fingerprint"))) {
						var change = new JsonObject();
						change.addProperty("slot", index);
						change.add("before", beforeItem.get("fingerprint"));
						change.add("after", afterItem.get("fingerprint"));
						changes.add(change);
					}
				}
			}
			response.add("changes", changes);
		}
		return response;
	}

	private static void connect(Minecraft client, String address) throws Exception {
		Class<?> addressType = Class.forName("net.minecraft.client.multiplayer.resolver.ServerAddress");
		Object serverAddress = addressType.getMethod("parseString", String.class).invoke(null, address);
		Class<?> dataType = Class.forName("net.minecraft.client.multiplayer.ServerData");
		Object serverData = null;
		for (var constructor : dataType.getConstructors()) {
			var parameters = constructor.getParameterTypes();
			if (parameters.length != 3 || parameters[0] != String.class || parameters[1] != String.class) continue;
			Object type = parameters[2].isEnum() ? Enum.valueOf((Class) parameters[2], "OTHER") : false;
			serverData = constructor.newInstance("EnderWire", address, type);
			break;
		}
		if (serverData == null) throw new IllegalStateException("Minecraft server connection API is unavailable");
		Class<?> connectType = Class.forName("net.minecraft.client.gui.screens.ConnectScreen");
		for (var method : connectType.getMethods()) {
			var parameters = method.getParameterTypes();
			if (!method.getName().equals("startConnecting") || !java.lang.reflect.Modifier.isStatic(method.getModifiers()) || (parameters.length != 5 && parameters.length != 6)) continue;
			Object[] arguments = new Object[parameters.length];
			arguments[0] = client.gui.screen(); arguments[1] = client; arguments[2] = serverAddress; arguments[3] = serverData; arguments[4] = false;
			if (parameters.length == 6) arguments[5] = null;
			method.invoke(null, arguments);
			return;
		}
		throw new IllegalStateException("Minecraft connection screen API is unavailable");
	}

	private static String string(JsonObject object, String key) {
		JsonElement value = object.get(key);
		if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) throw new IllegalArgumentException(key + " must be a string");
		return value.getAsString();
	}

	private static long number(JsonObject object, String key) {
		JsonElement value = object.get(key);
		if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()) throw new IllegalArgumentException(key + " must be an integer");
		try { return value.getAsBigDecimal().longValueExact(); }
		catch (ArithmeticException error) { throw new IllegalArgumentException(key + " must be an integer"); }
	}

	private static int integer(JsonObject object, String key, int min, int max) {
		long value = number(object, key);
		if (value < min || value > max) throw new IllegalArgumentException(key + " is out of range");
		return (int) value;
	}

	private static double decimal(JsonObject object, String key, double min, double max) {
		JsonElement value = object.get(key);
		if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()) throw new IllegalArgumentException(key + " must be a number");
		double number = value.getAsDouble();
		if (!Double.isFinite(number) || number < min || number > max) throw new IllegalArgumentException(key + " is out of range");
		return number;
	}

	private static boolean bool(JsonObject object, String key) {
		var value = object.get(key);
		if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isBoolean()) throw new IllegalArgumentException(key + " must be a boolean");
		return value.getAsBoolean();
	}

	private static String digest(String value) {
		try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
		catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
	}

	private static JsonObject success() {
		var response = new JsonObject();
		response.addProperty("ok", true);
		return response;
	}

	private static JsonObject failure(String message) {
		var response = new JsonObject();
		response.addProperty("error", message);
		return response;
	}

	private static void reply(HttpExchange exchange, int status, JsonObject response) throws IOException {
		byte[] body = JSON.toJson(response).getBytes(StandardCharsets.UTF_8);
		exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
		exchange.getResponseHeaders().set("Cache-Control", "no-store");
		exchange.sendResponseHeaders(status, body.length);
		exchange.getResponseBody().write(body);
	}
}
