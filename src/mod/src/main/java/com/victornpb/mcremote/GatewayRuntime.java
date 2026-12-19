package com.victornpb.mcremote;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.command.v2.ClientCommands;
import net.fabricmc.fabric.api.client.command.v2.FabricClientCommandSource;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.Style;
import org.slf4j.Logger;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

public final class GatewayRuntime implements AutoCloseable {
	private static final Gson JSON = new GsonBuilder().setPrettyPrinting().create();
	private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
	private static final int MAX_AUTO_RETRIES = 3;
	private static final long RETRY_DELAY_MS = 3_000L;
	private static final long STABLE_UPTIME_MS = 30_000L;
	private final String version;
	private final String modId;
	private final int bridgePort;
	private final String bridgeToken;
	private final Runnable ensureBridge;
	private final Runnable disconnectBridge;
	private final Logger logger;
	private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> { Thread thread = new Thread(r, "enderwire-gateway"); thread.setDaemon(true); return thread; });
	private final ConcurrentLinkedQueue<Component> notices = new ConcurrentLinkedQueue<>();
	private Path modsDirectory;
	private Path runtimeDirectory;
	private Path configPath;
	private JsonObject config;
	private volatile Process process;
	private volatile boolean prepared;
	private volatile boolean closing;
	private int automaticStartAttempts;
	private volatile long startedAtMs;

	public GatewayRuntime(String version, String modId, int bridgePort, String bridgeToken, Runnable ensureBridge, Runnable disconnectBridge, Logger logger) {
		this.version = version;
		this.modId = modId;
		this.bridgePort = bridgePort;
		this.bridgeToken = bridgeToken;
		this.ensureBridge = ensureBridge;
		this.disconnectBridge = disconnectBridge;
		this.logger = logger;
		ClientTickEvents.END_CLIENT_TICK.register(this::flushNotices);
		registerCommands();
	}

	public void initialize() {
		worker.execute(() -> {
			try {
				prepare(false);
				prepared = true;
				logger.info("Gateway files ready in {}/enderwire/", modsDirectory.getFileName());
				if (shouldAutoStart("gatewayAutoStart")) {
					automaticStartAttempts = 0;
					startAutomatically();
				}
				else if (!shouldAutoStart("bridgeAutoStart")) {
					disconnectBridge.run();
					noticeWarn("Stopped. Run /enderwire start to start.");
				} else noticeWarn("Gateway stopped (bridge running). Run /enderwire start gateway.");
			} catch (Exception error) {
				logger.error("Could not prepare the EnderWire gateway", error);
				noticeError("Setup failed: " + (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()));
			}
		});
	}

	private void startAutomatically() {
		if (closing || !shouldAutoStart("gatewayAutoStart")) return;
		if (process != null && process.isAlive()) return;
		try {
			if (startInternal(true)) return;
		} catch (Exception error) {
			logger.warn("Automatic gateway start attempt {} failed", automaticStartAttempts + 1, error);
		}
		if (closing || !shouldAutoStart("gatewayAutoStart") || automaticStartAttempts >= MAX_AUTO_RETRIES) {
			noticeError("Gateway auto-start failed after " + MAX_AUTO_RETRIES + " attempts. Run /enderwire start to retry.");
			return;
		}
		automaticStartAttempts++;
		int attempt = automaticStartAttempts;
		noticeWarn("Gateway failed to start. Retrying in " + (RETRY_DELAY_MS / 1000) + "s (" + attempt + "/" + MAX_AUTO_RETRIES + ")...");
		worker.execute(() -> {
			try { Thread.sleep(RETRY_DELAY_MS); }
			catch (InterruptedException error) { Thread.currentThread().interrupt(); return; }
			startAutomatically();
		});
	}

	private synchronized void prepare(boolean update) throws IOException {
		Path gameModsDirectory = FabricLoader.getInstance().getGameDir().resolve("mods").toAbsolutePath().normalize();
		Path origin = FabricLoader.getInstance().getModContainer(modId)
			.orElseThrow(() -> new IOException("Could not locate the loaded mod file."))
			.getOrigin().getPaths().stream().findFirst()
			.orElseThrow(() -> new IOException("Could not locate the loaded mod file."))
			.toAbsolutePath().normalize();
		Path modDirectory = Files.isDirectory(origin) ? origin : origin.getParent();
		String platform = bundlePlatform();
		String platformArchiveName = "enderwire-server-" + version + "-" + platform + ".zip";
		String genericArchiveName = "enderwire-server-" + version + ".zip";
		Path archive = newestArchive(modDirectory, modDirectory.resolve(platformArchiveName), "-" + platform);
		if (!Files.isRegularFile(archive)) archive = newestArchive(modDirectory, modDirectory.resolve(genericArchiveName), "");
		modsDirectory = modDirectory;
		if (!Files.isRegularFile(archive)) {
			for (String name : List.of(platformArchiveName, genericArchiveName)) {
				Path rootArchive = gameModsDirectory.resolve(name);
				if (Files.isRegularFile(rootArchive)) { archive = rootArchive; modsDirectory = gameModsDirectory; break; }
				try (var folders = Files.list(gameModsDirectory)) {
					List<Path> matches = folders.filter(Files::isDirectory).map(folder -> folder.resolve(name)).filter(Files::isRegularFile).toList();
					if (matches.size() == 1) { archive = matches.getFirst(); modsDirectory = archive.getParent(); break; }
					if (matches.size() > 1) throw new IOException("Found multiple server ZIPs named " + name + " under the Minecraft mods folder.");
				}
			}
		}
		runtimeDirectory = modsDirectory.resolve("enderwire").normalize();
		if (!runtimeDirectory.startsWith(modsDirectory)) throw new IOException("Invalid gateway directory.");
		Files.createDirectories(runtimeDirectory);
		if (!Files.isRegularFile(archive)) {
			try (var bundled = GatewayRuntime.class.getResourceAsStream("/server-bundle-" + platform + ".zip")) {
				if (bundled == null) throw new IOException("The loaded EnderWire JAR has no embedded gateway bundle.");
				archive = runtimeDirectory.resolve(".server-bundle.zip");
				Files.copy(bundled, archive, StandardCopyOption.REPLACE_EXISTING);
			}
		}
		Path marker = runtimeDirectory.resolve(".enderwire-version");
		String archiveVersion = archive.getFileName().toString().equals(".server-bundle.zip") ? version : archive.getFileName().toString().substring("enderwire-server-".length()).replaceFirst("(?:-(?:windows|macos|linux))?\\.zip$", "");
		String bundleId = readBundleId(archive, archiveVersion);
		boolean complete = Files.exists(marker) && Files.readString(marker).trim().equals(archiveVersion + ":" + bundleId)
			&& Files.isRegularFile(runtimeDirectory.resolve("api/server.js"))
			&& Files.isRegularFile(runtimeDirectory.resolve("runtime").resolve(runtimePlatform()).resolve(runtimePlatform().startsWith("win-") ? "node.exe" : "node"));
		if (!complete || update) {
			Path stage = Files.createTempDirectory(runtimeDirectory, ".bundle-");
			try {
				extractBundle(archive, stage);
				if (update) stopInternal();
				Files.deleteIfExists(marker);
				removeBundledFiles();
				try (var entries = Files.list(stage)) {
					for (Path entry : entries.toList()) Files.move(entry, runtimeDirectory.resolve(entry.getFileName()));
				}
			} finally { deleteTree(stage); }
			Files.writeString(marker, archiveVersion + ":" + bundleId, StandardCharsets.UTF_8);
			if (update) notice("Extracted " + archive.getFileName() + ".");
		}
		Path userDataDirectory = runtimeDirectory.resolve("userdata");
		migrateDirectory(runtimeDirectory.resolve("data"), userDataDirectory, userDataDirectory.resolve("migration-backup/data"));
		migrateDirectory(userDataDirectory.resolve("market/icons"), userDataDirectory.resolve("cache/market-icons"), userDataDirectory.resolve("cache/migration-backup/market-icons"));
		Files.createDirectories(userDataDirectory.resolve("cache"));
		configPath = runtimeDirectory.resolve("config.json");
		if (Files.isRegularFile(configPath)) config = JsonParser.parseString(Files.readString(configPath)).getAsJsonObject();
		else config = readDefaultConfig();
		config.addProperty("bridgePort", bridgePort);
		config.addProperty("bridgeToken", bridgeToken);
		if (!config.has("host")) config.addProperty("host", "0.0.0.0");
		if (!config.has("port")) config.addProperty("port", 3000);
		if (!config.has("password")) config.addProperty("password", "");
		if (!config.has("guestEnabled")) config.addProperty("guestEnabled", false);
		if (!config.has("guestPassword")) config.addProperty("guestPassword", "");
		if (!config.has("gatewayAutoStart")) config.addProperty("gatewayAutoStart", true);
		if (!config.has("bridgeAutoStart")) config.addProperty("bridgeAutoStart", true);
		writeConfig();
		Files.createDirectories(userDataDirectory);
	}

	private Path newestArchive(Path directory, Path fallback, String platformSuffix) throws IOException {
		try (var files = Files.list(directory)) {
			return files.filter(Files::isRegularFile)
				.filter(file -> file.getFileName().toString().matches("enderwire-server-[0-9]+\\.[0-9]+\\.[0-9]+" + platformSuffix + "\\.zip"))
				.max(this::compareArchiveVersions).orElse(fallback);
		}
	}

	private String bundlePlatform() throws IOException {
		String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
		if (os.contains("win")) return "windows";
		if (os.contains("mac") || os.contains("darwin")) return "macos";
		if (os.contains("linux")) return "linux";
		throw new IOException("Embedded gateway bundle does not support this operating system.");
	}

	private int compareArchiveVersions(Path left, Path right) {
		String[] a = left.getFileName().toString().split("[-.]");
		String[] b = right.getFileName().toString().split("[-.]");
		for (int index = 2; index <= 4; index++) {
			int result = new java.math.BigInteger(a[index]).compareTo(new java.math.BigInteger(b[index]));
			if (result != 0) return result;
		}
		return 0;
	}

	private String readBundleId(Path archive, String archiveVersion) throws IOException {
		try (ZipFile zip = new ZipFile(archive.toFile())) {
			ZipEntry manifest = zip.getEntry("bundle.json");
			if (manifest == null) throw new IOException("Server ZIP is missing its bundle manifest.");
			String contents;
			try (var input = zip.getInputStream(manifest)) { contents = new String(input.readAllBytes(), StandardCharsets.UTF_8); }
			JsonObject metadata = JsonParser.parseString(contents).getAsJsonObject();
			if (!metadata.has("version") || !metadata.get("version").getAsString().equals(archiveVersion) || !metadata.has("buildId")) throw new IOException("Server ZIP does not match mod version " + version + ". Rebuild both EnderWire files.");
			return metadata.get("buildId").getAsString();
		}
	}

	private void migrateDirectory(Path source, Path destination, Path conflicts) throws IOException {
		if (!Files.isDirectory(source)) return;
		Files.createDirectories(destination);
		try (var entries = Files.walk(source)) {
			for (Path entry : entries.toList()) {
				if (entry.equals(source)) continue;
				Path relative = source.relativize(entry);
				Path target = destination.resolve(relative);
				if (Files.isDirectory(entry, LinkOption.NOFOLLOW_LINKS)) {
					Files.createDirectories(target);
					continue;
				}
				Path output = target;
				if (Files.exists(target)) {
					output = conflicts.resolve(relative);
					if (Files.exists(output)) throw new IOException("Data migration found an existing backup at " + output + ". Existing files were preserved.");
				}
				Files.createDirectories(output.getParent());
				Files.move(entry, output);
			}
		}
		try (var entries = Files.walk(source)) {
			for (Path entry : entries.sorted(Collections.reverseOrder()).toList()) Files.deleteIfExists(entry);
		}
	}

	private JsonObject readDefaultConfig() throws IOException {
		Path example = runtimeDirectory.resolve("config.example.json");
		JsonObject next = Files.isRegularFile(example) ? JsonParser.parseString(Files.readString(example)).getAsJsonObject() : new JsonObject();
		if (!next.has("host")) next.addProperty("host", "0.0.0.0");
		if (!next.has("port")) next.addProperty("port", 3000);
		next.addProperty("password", "");
		if (!next.has("guestEnabled")) next.addProperty("guestEnabled", false);
		if (!next.has("guestPassword")) next.addProperty("guestPassword", "");
		if (!next.has("gatewayAutoStart")) next.addProperty("gatewayAutoStart", true);
		if (!next.has("bridgeAutoStart")) next.addProperty("bridgeAutoStart", true);
		return next;
	}

	private void removeBundledFiles() throws IOException {
		for (String name : List.of("api", "shared", "app", "node_modules", "runtime", "META-INF")) deleteTree(runtimeDirectory.resolve(name));
		for (String name : List.of("package.json", "config.example.json", "README.txt", "bundle.json", ".server-bundle.zip")) Files.deleteIfExists(runtimeDirectory.resolve(name));
	}

	private void deleteTree(Path path) throws IOException {
		if (!Files.exists(path)) return;
		Path target = path.toAbsolutePath().normalize();
		if (!target.startsWith(runtimeDirectory) || target.equals(runtimeDirectory)) throw new IOException("Refusing to clear a path outside the gateway folder.");
		try (var entries = Files.walk(target)) {
			for (Path entry : entries.sorted(Collections.reverseOrder()).toList()) Files.deleteIfExists(entry);
		}
	}

	private void extractBundle(Path archive, Path stage) throws IOException {
		try (ZipInputStream zip = new ZipInputStream(Files.newInputStream(archive))) {
			ZipEntry entry;
			while ((entry = zip.getNextEntry()) != null) {
				Path output = stage.resolve(entry.getName()).normalize();
				if (!output.startsWith(stage)) throw new IOException("Server bundle contains an unsafe path.");
				Path relative = stage.relativize(output);
				if (!List.of("api", "shared", "app", "node_modules", "runtime", "package.json", "config.example.json", "README.txt", "bundle.json").contains(relative.getName(0).toString())) continue;
				if (entry.isDirectory()) Files.createDirectories(output);
				else {
					Files.createDirectories(output.getParent());
					Files.copy(zip, output, StandardCopyOption.REPLACE_EXISTING);
				}
				zip.closeEntry();
			}
		}
	}

	private String runtimePlatform() throws IOException {
		String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
		String arch = System.getProperty("os.arch", "").toLowerCase(Locale.ROOT);
		boolean arm = arch.contains("aarch64") || arch.contains("arm64");
		if (os.contains("win")) return arm ? "win-arm64" : "win-x64";
		if (os.contains("mac") || os.contains("darwin")) return arm ? "darwin-arm64" : "darwin-x64";
		if (os.contains("linux")) return arm ? "linux-arm64" : isMusl() ? "linux-x64-musl" : "linux-x64";
		throw new IOException("Bundled Node runtime does not support this operating system.");
	}

	private boolean isMusl() {
		return Files.exists(Path.of("/etc/alpine-release")) || Files.exists(Path.of("/lib/ld-musl-x86_64.so.1"));
	}

	private boolean shouldAutoStart(String component) {
		return !config.has(component) || config.get(component).getAsBoolean();
	}

	private boolean startInternal(boolean showSetup) throws IOException {
		if (!prepared) throw new IOException("Gateway bundle is not ready. Check that the EnderWire JAR is in mods/.");
		if (config.get("password").getAsString().isBlank()) {
			noticeWarn("Set a password first: /enderwire password <password>");
			return false;
		}
		ensureBridge.run();
		if (process != null && process.isAlive()) { if (showSetup) printSetup(); return true; }
		String platform = runtimePlatform();
		Path node = runtimeDirectory.resolve("runtime").resolve(platform).resolve(platform.startsWith("win-") ? "node.exe" : "node");
		if (!Files.isRegularFile(node)) throw new IOException("Bundled Node runtime is missing for " + platform + ". Rebuild both EnderWire files.");
		if (!platform.startsWith("win-")) node.toFile().setExecutable(true, true);
		ProcessBuilder builder = new ProcessBuilder(node.toString(), "api/server.js");
		builder.directory(runtimeDirectory.toFile());
		builder.redirectErrorStream(true);
		builder.environment().put("ENDERWIRE_CONFIG_PATH", configPath.toString());
		builder.environment().put("ENDERWIRE_USERDATA_DIR", runtimeDirectory.resolve("userdata").toString());
		builder.environment().put("ENDERWIRE_MINECRAFT_NOTICES", "1");
		builder.environment().put("ENDERWIRE_PARENT_PIPE", "1");
		process = builder.start();
		Process started = process;
		startedAtMs = System.currentTimeMillis();
		Thread.ofVirtual().start(() -> pumpOutput(started));
		Thread.ofVirtual().start(() -> {
			try {
				for (int attempt = 0; attempt < 100 && started.isAlive(); attempt++) {
					if (gatewayResponds()) { if (showSetup) printSetup(); return; }
					Thread.sleep(100);
				}
				if (started.isAlive()) noticeWarn("Gateway is starting slowly on port " + config.get("port").getAsInt() + ". Check /enderwire status.");
			} catch (InterruptedException error) { Thread.currentThread().interrupt(); }
		});
		Thread.ofVirtual().start(() -> watchExit(started));
		logger.info("Started EnderWire gateway process for {}", version);
		return true;
	}

	private void watchExit(Process started) {
		int exitCode;
		try { exitCode = started.waitFor(); }
		catch (InterruptedException error) { Thread.currentThread().interrupt(); return; }
		worker.execute(() -> handleUnexpectedExit(started, exitCode));
	}

	private void handleUnexpectedExit(Process finished, int exitCode) {
		if (closing || process != finished) return;
		process = null;
		long uptimeMs = System.currentTimeMillis() - startedAtMs;
		if (uptimeMs >= STABLE_UPTIME_MS) automaticStartAttempts = 0;
		logger.warn("EnderWire gateway disconnected unexpectedly (exit code {}, uptime {}ms)", exitCode, uptimeMs);
		if (shouldAutoStart("gatewayAutoStart") && automaticStartAttempts < MAX_AUTO_RETRIES) {
			automaticStartAttempts++;
			int attempt = automaticStartAttempts;
			noticeError("Gateway disconnected (exit code " + exitCode + "). Retrying in " + (RETRY_DELAY_MS / 1000) + "s (" + attempt + "/" + MAX_AUTO_RETRIES + ")...");
			worker.execute(() -> {
				try { Thread.sleep(RETRY_DELAY_MS); }
				catch (InterruptedException error) { Thread.currentThread().interrupt(); return; }
				startAutomatically();
			});
		} else {
			String suffix = shouldAutoStart("gatewayAutoStart") ? " after " + MAX_AUTO_RETRIES + " retries" : "";
			noticeError("Gateway disconnected (exit code " + exitCode + ")" + suffix + ". Run /enderwire start to restart, or check " + modsDirectory.getFileName() + "/enderwire/userdata/logs/.");
		}
	}

	private void pumpOutput(Process started) {
		try (BufferedReader reader = new BufferedReader(new InputStreamReader(started.getInputStream(), StandardCharsets.UTF_8))) {
			String line;
			while ((line = reader.readLine()) != null) {
				switch (line) {
					case "ENDERWIRE_BROWSER_CONNECTED:owner" -> noticeOk("Owner connected.");
					case "ENDERWIRE_BROWSER_CONNECTED:guest" -> noticeOk("Guest connected.");
					case "ENDERWIRE_BROWSER_CONNECTED" -> noticeOk("Client connected.");
					case "ENDERWIRE_BROWSER_DISCONNECTED:owner" -> notice("Owner disconnected.");
					case "ENDERWIRE_BROWSER_DISCONNECTED:guest" -> notice("Guest disconnected.");
					case "ENDERWIRE_BROWSER_DISCONNECTED" -> notice("Client disconnected.");
					default -> {
						if (line.startsWith("ENDERWIRE_P2P_READY:")) {
							String shareUrl = line.substring("ENDERWIRE_P2P_READY:".length()).trim();
							if (!shareUrl.isEmpty()) {
								notice(prefix().append(Component.literal("P2P ready: ").withStyle(ChatFormatting.GREEN)).append(link(shareUrl)));
							}
						} else if (line.startsWith("ENDERWIRE_UPDATE_AVAILABLE:")) {
							String payload = line.substring("ENDERWIRE_UPDATE_AVAILABLE:".length()).trim();
							String[] parts = payload.split("\\|", 3);
							String latest = parts.length > 0 ? parts[0].trim() : "";
							boolean beta = parts.length > 1 && parts[1].trim().equals("beta");
							String url = parts.length > 2 ? parts[2].trim() : "";
							if (!latest.isEmpty()) {
								MutableComponent updateMsg = prefix()
									.append(Component.literal("Update available: ").withStyle(ChatFormatting.YELLOW))
									.append(Component.literal("v" + latest + (beta ? " (Beta)" : "")).withStyle(ChatFormatting.GREEN));
								if (!url.isEmpty()) {
									updateMsg.append(Component.literal(" — ").withStyle(ChatFormatting.GRAY)).append(link(url));
								}
								notice(updateMsg);
							}
						} else {
							logger.info("Gateway: {}", line);
						}
					}
				}
			}
		} catch (IOException error) { if (!closing) logger.warn("Gateway output stream closed", error); }
	}

	private boolean gatewayResponds() {
		try (Socket socket = new Socket()) {
			socket.connect(new InetSocketAddress("127.0.0.1", config.get("port").getAsInt()), 200);
			return true;
		} catch (IOException error) { return false; }
	}

	private void printSetup() {
		String host = config.get("host").getAsString();
		int port = config.get("port").getAsInt();
		String localUrl = "http://localhost:" + port;
		MutableComponent message = prefix()
			.append(Component.literal("Running: ").withStyle(ChatFormatting.GREEN))
			.append(link(localUrl));
		if (host.equals("0.0.0.0")) {
			String address = lanAddress();
			if (!address.isEmpty()) {
				message.append(Component.literal(" (LAN: ").withStyle(ChatFormatting.GRAY))
					.append(link("http://" + address + ":" + port))
					.append(Component.literal(")").withStyle(ChatFormatting.GRAY));
			} else {
				message.append(Component.literal(" (LAN enabled)").withStyle(ChatFormatting.GRAY));
			}
		}
		notice(message);
		printP2pNotice();
	}

	private void printP2pNotice() {
		try {
			var body = JsonParser.parseString(gatewayRequest("GET", "/api/p2p", null)).getAsJsonObject();
			boolean enabled = body.has("enabled") && body.get("enabled").getAsBoolean();
			if (!enabled) {
				notice(prefix()
					.append(Component.literal("Remote P2P: Off ").withStyle(ChatFormatting.GRAY))
					.append(Component.literal("(run ").withStyle(ChatFormatting.DARK_GRAY))
					.append(commandLink("/enderwire p2p enable"))
					.append(Component.literal(" for internet access)").withStyle(ChatFormatting.DARK_GRAY)));
				return;
			}
			String shareUrl = body.has("shareUrl") ? body.get("shareUrl").getAsString() : "";
			String roomCode = body.has("roomCode") ? body.get("roomCode").getAsString() : "";
			MutableComponent p2pMsg = prefix().append(Component.literal("Remote P2P: ").withStyle(ChatFormatting.GREEN));
			if (!shareUrl.isEmpty()) p2pMsg.append(link(shareUrl));
			if (!roomCode.isEmpty()) {
				p2pMsg.append(Component.literal(" (").withStyle(ChatFormatting.GRAY))
					.append(Component.literal(roomCode).withStyle(ChatFormatting.YELLOW))
					.append(Component.literal(")").withStyle(ChatFormatting.GRAY));
			}
			notice(p2pMsg);
		} catch (Exception ignored) { }
	}

	private String lanAddress() {
		try {
			var interfaces = NetworkInterface.getNetworkInterfaces();
			while (interfaces.hasMoreElements()) {
				NetworkInterface network = interfaces.nextElement();
				if (!network.isUp() || network.isLoopback()) continue;
				var addresses = network.getInetAddresses();
				while (addresses.hasMoreElements()) {
					InetAddress address = addresses.nextElement();
					if (address instanceof Inet4Address && address.isSiteLocalAddress()) return address.getHostAddress();
				}
			}
		} catch (Exception error) { logger.debug("Could not determine a LAN address", error); }
		return "";
	}

	private Component statusComponent() {
		if (!prepared) return msg("Not installed. Put the EnderWire JAR in mods/ and restart.", ChatFormatting.RED);
		boolean processAlive = process != null && process.isAlive();
		boolean listening = processAlive && gatewayResponds();
		int port = config.get("port").getAsInt();
		if (listening) {
			String host = config.get("host").getAsString();
			MutableComponent message = prefix()
				.append(Component.literal("Running: ").withStyle(ChatFormatting.GREEN))
				.append(link("http://localhost:" + port));
			if (host.equals("0.0.0.0")) {
				String address = lanAddress();
				if (!address.isEmpty()) {
					message.append(Component.literal(" (LAN: ").withStyle(ChatFormatting.GRAY))
						.append(link("http://" + address + ":" + port))
						.append(Component.literal(")").withStyle(ChatFormatting.GRAY));
				}
			}
			return message;
		}
		if (processAlive) return msg("Starting on port " + port + "...", ChatFormatting.YELLOW);
		return msg("Stopped. Run /enderwire start.", ChatFormatting.GRAY);
	}

	public synchronized String password() {
		if (config == null || !config.has("password")) return "";
		return config.get("password").getAsString();
	}

	public void updateGatewayConfig(String nextHost, String nextPassword) throws IOException {
		if (nextHost != null) {
			if (!nextHost.equals("127.0.0.1") && !nextHost.equals("0.0.0.0")) throw new IllegalArgumentException("Host must be 127.0.0.1 or 0.0.0.0");
			setConfig("host", nextHost, true);
		}
		if (nextPassword != null) {
			if (nextPassword.length() < 4 || nextPassword.length() > 128) throw new IllegalArgumentException("Password must be 4-128 characters.");
			setConfig("password", nextPassword, true);
		}
	}

	private void stopInternal() {
		Process current = process;
		process = null;
		if (current == null || !current.isAlive()) return;
		try { current.getOutputStream().close(); }
		catch (IOException error) { current.destroy(); }
		try { if (!current.waitFor(5, TimeUnit.SECONDS)) current.destroyForcibly().waitFor(3, TimeUnit.SECONDS); }
		catch (InterruptedException error) { Thread.currentThread().interrupt(); current.destroyForcibly(); }
	}

	private void setAutoStart(String component, boolean enabled) throws IOException {
		synchronized (this) {
			config.addProperty(component, enabled);
			writeConfig();
		}
	}

	private int startCommand(FabricClientCommandSource source, String target) {
		worker.execute(() -> {
			try {
				if (target.equals("bridge")) {
					ensureBridge.run();
					if (prepared) setAutoStart("bridgeAutoStart", true);
					noticeOk("Bridge started.");
					return;
				}
				automaticStartAttempts = 0;
				if (startInternal(true) && prepared) {
					setAutoStart("gatewayAutoStart", true);
					setAutoStart("bridgeAutoStart", true);
				}
			} catch (Exception error) { noticeError("Could not start " + target + ": " + error.getMessage()); }
		});
		return 1;
	}

	private int stopCommand(FabricClientCommandSource source, String target) {
		worker.execute(() -> {
			try {
				if (target.equals("both")) {
					stopInternal();
					if (prepared) {
						setAutoStart("gatewayAutoStart", false);
						setAutoStart("bridgeAutoStart", false);
					}
				} else if (target.equals("gateway")) {
					stopInternal();
					if (prepared) setAutoStart("gatewayAutoStart", false);
				} else if (prepared) setAutoStart("bridgeAutoStart", false);
				if (!target.equals("gateway")) disconnectBridge.run();
				notice(target.equals("both") ? "Stopped." : target.equals("bridge") ? "Bridge stopped." : "Gateway stopped.");
			} catch (Exception error) { noticeError("Could not stop " + target + ": " + error.getMessage()); }
		});
		return 1;
	}

	private void setConfig(String field, String value, boolean restart) throws IOException {
		if (!prepared) throw new IOException("Gateway bundle is not installed yet.");
		synchronized (this) {
			JsonObject latest = JsonParser.parseString(Files.readString(configPath)).getAsJsonObject();
			if (field.equals("port")) latest.addProperty(field, Integer.parseInt(value));
			else latest.addProperty(field, value);
			config = latest;
			writeConfig();
		}
		if (restart) worker.execute(() -> {
			try { stopInternal(); if (startInternal(false)) { setAutoStart("gatewayAutoStart", true); setAutoStart("bridgeAutoStart", true); } noticeOk("Updated " + field + " and restarted."); }
			catch (Exception error) { noticeError("Saved " + field + ", but restart failed: " + error.getMessage()); }
		});
	}

	private String gatewayRequest(String method, String path, String body) throws IOException, InterruptedException {
		if (!gatewayResponds()) throw new IOException("Gateway is not running.");
		var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + config.get("port").getAsInt() + path))
			.timeout(Duration.ofSeconds(4))
			.header("X-Password", password())
			.header("X-EnderWire-Mod", "1");
		if (method.equals("POST")) builder.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body == null ? "{}" : body));
		else builder.GET();
		var response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
		if (response.statusCode() < 200 || response.statusCode() >= 300) throw new IOException("Gateway returned HTTP " + response.statusCode());
		return response.body();
	}

	private void showConnections() {
		try {
			var body = JsonParser.parseString(gatewayRequest("GET", "/api/access", null)).getAsJsonObject();
			var active = body.getAsJsonArray("active");
			int owners = 0; int guests = 0;
			for (var entry : active) if (entry.getAsJsonObject().get("role").getAsString().equals("guest")) guests++; else owners++;
			notice("Connections: " + active.size() + " active (" + owners + " owner, " + guests + " guest).");
		} catch (Exception error) { noticeError("Could not read connections: " + error.getMessage()); }
	}

	private void updateGuestSettings(JsonObject patch) {
		try { gatewayRequest("POST", "/api/settings", JSON.toJson(patch)); noticeOk("Guest settings updated."); }
		catch (Exception error) { noticeError("Could not update guest settings: " + error.getMessage()); }
	}

	private void showP2pStatus() {
		try {
			var body = JsonParser.parseString(gatewayRequest("GET", "/api/p2p", null)).getAsJsonObject();
			boolean enabled = body.has("enabled") && body.get("enabled").getAsBoolean();
			if (!enabled) {
				notice(prefix()
					.append(Component.literal("Remote P2P: Off ").withStyle(ChatFormatting.GRAY))
					.append(Component.literal("(run ").withStyle(ChatFormatting.DARK_GRAY))
					.append(commandLink("/enderwire p2p enable"))
					.append(Component.literal(" for internet access)").withStyle(ChatFormatting.DARK_GRAY)));
				return;
			}
			String state = body.has("state") ? body.get("state").getAsString() : "connecting";
			int connected = body.has("trackersConnected") ? body.get("trackersConnected").getAsInt() : 0;
			int total = body.has("trackersTotal") ? body.get("trackersTotal").getAsInt() : 0;
			int peers = body.has("peers") ? body.get("peers").getAsInt() : 0;
			String shareUrl = body.has("shareUrl") ? body.get("shareUrl").getAsString() : "";
			String roomCode = body.has("roomCode") ? body.get("roomCode").getAsString() : "";
			MutableComponent message = prefix()
				.append(Component.literal("Remote P2P (" + state + ", " + connected + "/" + total + " trackers, " + peers + " peers): ").withStyle(state.equals("ready") ? ChatFormatting.GREEN : ChatFormatting.YELLOW));
			if (!shareUrl.isEmpty()) message.append(link(shareUrl));
			if (!roomCode.isEmpty()) {
				message.append(Component.literal(" (").withStyle(ChatFormatting.GRAY))
					.append(Component.literal(roomCode).withStyle(ChatFormatting.YELLOW))
					.append(Component.literal(")").withStyle(ChatFormatting.GRAY));
			}
			notice(message);
		} catch (Exception error) { noticeError("Could not read P2P status: " + error.getMessage()); }
	}

	private void setP2pEnabled(boolean enabled) {
		try {
			var payload = new JsonObject();
			payload.addProperty("enabled", enabled);
			var body = JsonParser.parseString(gatewayRequest("POST", "/api/p2p", JSON.toJson(payload))).getAsJsonObject();
			if (!enabled) {
				noticeOk("Remote P2P disabled.");
				return;
			}
			String shareUrl = body.has("shareUrl") ? body.get("shareUrl").getAsString() : "";
			String roomCode = body.has("roomCode") ? body.get("roomCode").getAsString() : "";
			MutableComponent message = prefix().append(Component.literal("Remote P2P enabled: ").withStyle(ChatFormatting.GREEN));
			if (!shareUrl.isEmpty()) message.append(link(shareUrl));
			if (!roomCode.isEmpty()) {
				message.append(Component.literal(" (").withStyle(ChatFormatting.GRAY))
					.append(Component.literal(roomCode).withStyle(ChatFormatting.YELLOW))
					.append(Component.literal(")").withStyle(ChatFormatting.GRAY));
			}
			notice(message);
		} catch (Exception error) { noticeError("Could not update P2P setting: " + error.getMessage()); }
	}

	private void rotateP2pRoom() {
		try {
			var body = JsonParser.parseString(gatewayRequest("POST", "/api/p2p/rotate", "{}")).getAsJsonObject();
			String shareUrl = body.has("shareUrl") ? body.get("shareUrl").getAsString() : "";
			if (!shareUrl.isEmpty()) {
				notice(prefix().append(Component.literal("Rotated P2P room: ").withStyle(ChatFormatting.GREEN)).append(link(shareUrl)));
			} else {
				noticeOk("Rotated P2P room code.");
			}
		} catch (Exception error) { noticeError("Could not rotate P2P room: " + error.getMessage()); }
	}

	private void checkUpdatesCommand() {
		try {
			var body = JsonParser.parseString(gatewayRequest("POST", "/api/updates/check", "{}")).getAsJsonObject();
			if (body.has("error") && !body.get("error").isJsonNull()) {
				noticeWarn("Update check: " + body.get("error").getAsString());
				return;
			}
			boolean available = body.has("available") && body.get("available").getAsBoolean();
			String latest = body.has("latestVersion") && !body.get("latestVersion").isJsonNull() ? body.get("latestVersion").getAsString() : "";
			boolean beta = body.has("latestPrerelease") && body.get("latestPrerelease").getAsBoolean();
			String url = body.has("releaseUrl") && !body.get("releaseUrl").isJsonNull() ? body.get("releaseUrl").getAsString() : "";
			if (available && !latest.isEmpty()) {
				MutableComponent updateMsg = prefix()
					.append(Component.literal("Update available: ").withStyle(ChatFormatting.YELLOW))
					.append(Component.literal("v" + latest + (beta ? " (Beta)" : "")).withStyle(ChatFormatting.GREEN));
				if (!url.isEmpty()) updateMsg.append(Component.literal(" — ").withStyle(ChatFormatting.GRAY)).append(link(url));
				notice(updateMsg);
			} else {
				noticeOk("EnderWire v" + version + " is up to date.");
			}
		} catch (Exception error) { noticeError("Could not check for updates: " + error.getMessage()); }
	}

	private void reloadConfig() {
		try {
			synchronized (this) {
				if (!prepared) {
					prepare(false);
					prepared = true;
				}
				config = JsonParser.parseString(Files.readString(configPath)).getAsJsonObject();
				config.addProperty("bridgePort", bridgePort);
				config.addProperty("bridgeToken", bridgeToken);
				writeConfig();
			}
			stopInternal();
			if (startInternal(false)) {
				setAutoStart("gatewayAutoStart", true);
				setAutoStart("bridgeAutoStart", true);
			}
			noticeOk("Reloaded configuration.");
		} catch (Exception error) {
			logger.error("Could not reload the EnderWire gateway", error);
			noticeError("Reload failed: " + (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()));
		}
	}

	private void writeConfig() throws IOException {
		Path temporary = configPath.resolveSibling("config.json.tmp");
		Files.writeString(temporary, JSON.toJson(config) + "\n", StandardCharsets.UTF_8);
		try { Files.move(temporary, configPath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE); }
		catch (IOException error) { Files.move(temporary, configPath, StandardCopyOption.REPLACE_EXISTING); }
	}

	private static MutableComponent prefix() {
		return Component.literal("[").withStyle(ChatFormatting.DARK_GRAY)
			.append(Component.literal("EnderWire").withStyle(ChatFormatting.LIGHT_PURPLE))
			.append(Component.literal("] ").withStyle(ChatFormatting.DARK_GRAY));
	}

	private static MutableComponent msg(String text, ChatFormatting color) {
		return prefix().append(Component.literal(text).withStyle(color));
	}

	private static MutableComponent link(String url) {
		return Component.literal(url).withStyle(Style.EMPTY
			.withColor(ChatFormatting.AQUA)
			.withUnderlined(true)
			.withClickEvent(new ClickEvent.OpenUrl(URI.create(url)))
			.withHoverEvent(new HoverEvent.ShowText(Component.literal("Open " + url))));
	}

	private static MutableComponent commandLink(String command) {
		return Component.literal(command).withStyle(Style.EMPTY
			.withColor(ChatFormatting.AQUA)
			.withUnderlined(true)
			.withClickEvent(new ClickEvent.SuggestCommand(command))
			.withHoverEvent(new HoverEvent.ShowText(Component.literal("Click to run " + command))));
	}

	private void notice(Component message) { notices.add(message); }
	private void notice(String message) { notices.add(msg(message, ChatFormatting.GRAY)); }
	private void noticeOk(String message) { notices.add(msg(message, ChatFormatting.GREEN)); }
	private void noticeWarn(String message) { notices.add(msg(message, ChatFormatting.YELLOW)); }
	private void noticeError(String message) { notices.add(msg(message, ChatFormatting.RED)); }

	private void flushNotices(Minecraft client) {
		if (client.player == null || client.gui == null) return;
		Component message;
		while ((message = notices.poll()) != null) client.gui.hud.getChat().addClientSystemMessage(message);
	}

	private void registerCommands() {
		ClientCommandRegistrationCallback.EVENT.register((dispatcher, registryAccess) -> dispatcher.register(ClientCommands.literal("enderwire")
			.executes(context -> { context.getSource().sendFeedback(statusComponent()); return 1; })
			.then(ClientCommands.literal("help").executes(context -> { context.getSource().sendFeedback(msg("Commands: start|stop [both|bridge|gateway], status, setup, connections, port <port>, host local|lan, password <pw>, guest enable|disable|password|clear, p2p enable|disable|status|rotate, check-update, reload, disconnect, update, clear-cache, clear-logs, reset-userdata, version", ChatFormatting.GRAY)); return 1; }))
			.then(ClientCommands.literal("check-update").executes(context -> { worker.execute(this::checkUpdatesCommand); return 1; }))
			.then(ClientCommands.literal("version").executes(context -> { context.getSource().sendFeedback(msg("v" + version + " (bridge API v1)", ChatFormatting.GRAY)); return 1; }))
			.then(ClientCommands.literal("connections").executes(context -> { worker.execute(this::showConnections); return 1; }))
			.then(ClientCommands.literal("reload").executes(context -> { worker.execute(this::reloadConfig); return 1; }))
			.then(ClientCommands.literal("disconnect").executes(context -> { worker.execute(() -> { disconnectBridge.run(); notice("Disconnected all bridge connections."); }); return 1; }))
			.then(ClientCommands.literal("guest")
				.then(ClientCommands.literal("enable").executes(context -> { worker.execute(() -> { var patch = new JsonObject(); patch.addProperty("guestEnabled", true); updateGuestSettings(patch); }); return 1; }))
				.then(ClientCommands.literal("disable").executes(context -> { worker.execute(() -> { var patch = new JsonObject(); patch.addProperty("guestEnabled", false); updateGuestSettings(patch); }); return 1; }))
				.then(ClientCommands.literal("clear").executes(context -> { worker.execute(() -> { var patch = new JsonObject(); patch.addProperty("guestPassword", ""); updateGuestSettings(patch); }); return 1; }))
				.then(ClientCommands.literal("password").then(ClientCommands.argument("new-password", StringArgumentType.greedyString()).executes(context -> {
					String value = StringArgumentType.getString(context, "new-password").trim();
					if (value.length() > 200) { context.getSource().sendFeedback(msg("Guest password must be at most 200 characters.", ChatFormatting.RED)); return 0; }
					worker.execute(() -> { var patch = new JsonObject(); patch.addProperty("guestPassword", value); updateGuestSettings(patch); }); return 1;
				}))))
			.then(ClientCommands.literal("p2p")
				.executes(context -> { worker.execute(this::showP2pStatus); return 1; })
				.then(ClientCommands.literal("status").executes(context -> { worker.execute(this::showP2pStatus); return 1; }))
				.then(ClientCommands.literal("enable").executes(context -> { worker.execute(() -> setP2pEnabled(true)); return 1; }))
				.then(ClientCommands.literal("disable").executes(context -> { worker.execute(() -> setP2pEnabled(false)); return 1; }))
				.then(ClientCommands.literal("rotate").executes(context -> { worker.execute(this::rotateP2pRoom); return 1; })))
			.then(ClientCommands.literal("update").executes(context -> maintenance("update")))
			.then(ClientCommands.literal("clear-cache").executes(context -> maintenance("cache")))
			.then(ClientCommands.literal("clear-logs").executes(context -> maintenance("logs")))
			.then(ClientCommands.literal("reset-userdata").executes(context -> { noticeWarn("Run /enderwire reset-userdata confirm to erase saved data."); return 1; })
				.then(ClientCommands.literal("confirm").executes(context -> maintenance("userdata"))))
			.then(ClientCommands.literal("status").executes(context -> { context.getSource().sendFeedback(statusComponent()); return 1; }))
			.then(ClientCommands.literal("setup").executes(context -> { if (!prepared) notice(statusComponent()); else if (config.get("password").getAsString().isBlank()) noticeWarn("Set a password first: /enderwire password <password>"); else if (gatewayResponds()) printSetup(); else notice(statusComponent()); return 1; }))
			.then(ClientCommands.literal("start")
				.executes(context -> startCommand(context.getSource(), "both"))
				.then(ClientCommands.literal("both").executes(context -> startCommand(context.getSource(), "both")))
				.then(ClientCommands.literal("bridge").executes(context -> startCommand(context.getSource(), "bridge")))
				.then(ClientCommands.literal("gateway").executes(context -> startCommand(context.getSource(), "gateway"))))
			.then(ClientCommands.literal("stop")
				.executes(context -> stopCommand(context.getSource(), "both"))
				.then(ClientCommands.literal("both").executes(context -> stopCommand(context.getSource(), "both")))
				.then(ClientCommands.literal("bridge").executes(context -> stopCommand(context.getSource(), "bridge")))
				.then(ClientCommands.literal("gateway").executes(context -> stopCommand(context.getSource(), "gateway"))))
			.then(ClientCommands.literal("port").then(ClientCommands.argument("port", IntegerArgumentType.integer(1024, 65535)).executes(context -> { int port = IntegerArgumentType.getInteger(context, "port"); try { setConfig("port", Integer.toString(port), true); } catch (Exception error) { context.getSource().sendFeedback(msg(error.getMessage(), ChatFormatting.RED)); } return 1; })))
			.then(ClientCommands.literal("host").then(ClientCommands.literal("local").executes(context -> changeHost(context.getSource(), "127.0.0.1"))).then(ClientCommands.literal("lan").executes(context -> changeHost(context.getSource(), "0.0.0.0"))))
			.then(ClientCommands.literal("password").then(ClientCommands.argument("new-password", StringArgumentType.greedyString()).executes(context -> {
				String password = StringArgumentType.getString(context, "new-password").trim();
				if (password.length() < 4 || password.length() > 128) { context.getSource().sendFeedback(msg("Password must be 4-128 characters.", ChatFormatting.RED)); return 0; }
				try { setConfig("password", password, true); }
				catch (Exception error) { context.getSource().sendFeedback(msg(error.getMessage(), ChatFormatting.RED)); }
				return 1;
			})))));
	}

	private int maintenance(String operation) {
		worker.execute(() -> {
			boolean running = process != null && process.isAlive();
			try {
				if (operation.equals("update")) {
					prepare(true);
					prepared = true;
					noticeOk("Updated gateway bundle (user data preserved).");
				} else {
					if (!prepared) throw new IOException("Gateway bundle is not ready.");
					stopInternal();
					Path data = runtimeDirectory.resolve("userdata");
					deleteTree(operation.equals("userdata") ? data : data.resolve(operation));
					Files.createDirectories(data.resolve("cache"));
					noticeOk("Cleared " + operation + ".");
				}
			} catch (Exception error) {
				noticeError("Maintenance (" + operation + ") failed: " + error.getMessage());
			} finally {
				if (running) {
					try {
						if (startInternal(false)) {
							setAutoStart("gatewayAutoStart", true);
							setAutoStart("bridgeAutoStart", true);
						}
					}
					catch (Exception error) { noticeError("Could not restart gateway: " + error.getMessage()); }
				}
			}
		});
		return 1;
	}

	private int changeHost(FabricClientCommandSource source, String host) {
		try { setConfig("host", host, true); }
		catch (Exception error) { source.sendFeedback(msg(error.getMessage(), ChatFormatting.RED)); }
		return 1;
	}

	@Override
	public void close() {
		closing = true;
		worker.execute(this::stopInternal);
		worker.shutdown();
		try { if (!worker.awaitTermination(6, TimeUnit.SECONDS)) worker.shutdownNow(); }
		catch (InterruptedException error) { Thread.currentThread().interrupt(); worker.shutdownNow(); }
	}
}
