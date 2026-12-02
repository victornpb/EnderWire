package com.victornpb.mcremote;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

final class GamePreview implements AutoCloseable {
	private final AtomicBoolean capturing = new AtomicBoolean();
	private volatile int fps;
	private volatile long nextCapture;
	private ExecutorService encoder;
	private volatile long generation;

	void configure(int fps) { this.fps = fps; nextCapture = 0; }

	void tick(Minecraft client, String session, boolean subscribed, java.util.function.Consumer<byte[]> publish) {
		long now = System.nanoTime();
		int rate = fps;
		long target = nextCapture;
		if (!subscribed || rate <= 0 || now < target || client.player == null || !capturing.compareAndSet(false, true)) return;
		long interval = 1_000_000_000L / rate;
		nextCapture = target == 0 ? now + interval : Math.max(target + interval, now + 1);
		if (encoder == null || encoder.isShutdown()) encoder = Executors.newSingleThreadExecutor(runnable -> {
			var thread = new Thread(runnable, "game-preview");
			thread.setDaemon(true);
			return thread;
		});
		var targetEncoder = encoder;
		long currentGeneration = generation;
		long capturedAt = System.currentTimeMillis();
		try {
			Screenshot.takeScreenshot(client.gameRenderer.mainRenderTarget(), image -> {
				try {
					int width = image.getWidth();
					int height = image.getHeight();
					int[] pixels = image.getPixels();
					if (!targetEncoder.isShutdown()) targetEncoder.execute(() -> {
						try {
							var source = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
							source.setRGB(0, 0, width, height, pixels, 0, width);
							int scaledWidth = Math.min(960, width);
							int scaledHeight = Math.max(1, height * scaledWidth / width);
							var scaled = new BufferedImage(scaledWidth, scaledHeight, BufferedImage.TYPE_INT_RGB);
							var graphics = scaled.createGraphics();
							try { graphics.drawImage(source, 0, 0, scaledWidth, scaledHeight, null); }
							finally { graphics.dispose(); }
							try (var output = new ByteArrayOutputStream()) {
								ImageIO.write(scaled, "jpg", output);
								var data = new JsonObject();
								data.addProperty("session", session);
								data.addProperty("capturedAt", capturedAt);
								byte[] metadata = data.toString().getBytes(StandardCharsets.UTF_8);
								byte[] jpeg = output.toByteArray();
								var packet = ByteBuffer.allocate(4 + metadata.length + jpeg.length);
								packet.putInt(metadata.length).put(metadata).put(jpeg);
								if (generation == currentGeneration) publish.accept(packet.array());
							}
						} catch (java.io.IOException error) {
							throw new IllegalStateException("Could not encode game preview", error);
						} finally { capturing.set(false); }
						});
					else capturing.set(false);
				} finally { image.close(); }
			});
		} catch (RuntimeException error) { capturing.set(false); throw error; }
	}

	void reset() { generation++; nextCapture = 0; }

	@Override
	public void close() {
		reset();
		if (encoder != null) encoder.shutdownNow();
	}
}
