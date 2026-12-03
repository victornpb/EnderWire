package com.victornpb.mcremote;

import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

final class GamePreview implements AutoCloseable {
	private static final int MAX_HEIGHT = 1920;
	private static final int MAX_PACKET_BYTES = 8_000_000;
	private final Semaphore readbacks = new Semaphore(2);
	private volatile Settings settings = new Settings(0, 960, 65);
	private volatile long nextCapture;
	private ThreadPoolExecutor encoder;
	private volatile long generation;

	private record Settings(int fps, int width, int quality) {}

	void configure(int fps, int width, int quality) {
		if (settings.fps() != fps) nextCapture = 0;
		settings = new Settings(fps, width, quality);
	}

	void capture(Minecraft client, String session, long screenGeneration, boolean subscribed, Consumer<byte[]> publish) {
		long now = System.nanoTime();
		var options = settings;
		int rate = options.fps();
		long target = nextCapture;
		if (!subscribed || rate <= 0 || now < target || client.player == null || !readbacks.tryAcquire()) return;
		long interval = 1_000_000_000L / rate;
		nextCapture = target == 0 ? now + interval : Math.max(target + interval, now + 1);
		if (encoder == null || encoder.isShutdown()) {
			// Overlap GPU readback with encoding while bounding the amount of stale work.
			encoder = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(1), runnable -> {
				var thread = new Thread(runnable, "game-preview");
				thread.setDaemon(true);
				return thread;
			});
		}
		var targetEncoder = encoder;
		long currentGeneration = generation;
		long capturedAt = System.currentTimeMillis();
		var framebuffer = client.gameRenderer.mainRenderTarget();
		int reduction = Math.max(1, Math.max(framebuffer.width / options.width(), framebuffer.height / MAX_HEIGHT));
		// Minecraft requires the capture reduction to divide both framebuffer dimensions.
		while (framebuffer.width % reduction != 0 || framebuffer.height % reduction != 0) reduction--;
		try {
			Screenshot.takeScreenshot(framebuffer, reduction, image -> {
				readbacks.release();
				try {
					targetEncoder.execute(() -> {
						try (image) {
							if (generation != currentGeneration) return;
							byte[] packet = encode(image, options, session, capturedAt, screenGeneration);
							if (packet != null && generation == currentGeneration) publish.accept(packet);
						} catch (java.io.IOException error) {
							throw new IllegalStateException("Could not encode game preview", error);
						}
					});
				} catch (RejectedExecutionException ignored) {
					image.close();
				}
			});
		} catch (RuntimeException error) {
			readbacks.release();
			throw error;
		}
	}

	private static byte[] encode(NativeImage image, Settings settings, String session, long capturedAt, long screenGeneration) throws java.io.IOException {
		int width = image.getWidth();
		int height = image.getHeight();
		var source = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		source.setRGB(0, 0, width, height, image.getPixels(), 0, width);
		var frame = source;
		double scale = Math.min((double) settings.width() / width, (double) MAX_HEIGHT / height);
		if (scale < 1) {
			int scaledWidth = Math.max(1, (int) Math.round(width * scale));
			int scaledHeight = Math.max(1, (int) Math.round(height * scale));
			frame = new BufferedImage(scaledWidth, scaledHeight, BufferedImage.TYPE_INT_RGB);
			var graphics = frame.createGraphics();
			try { graphics.drawImage(source, 0, 0, scaledWidth, scaledHeight, null); }
			finally { graphics.dispose(); }
		}

		try (var output = new ByteArrayOutputStream()) {
			var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
			try (var jpegOutput = new MemoryCacheImageOutputStream(output)) {
				writer.setOutput(jpegOutput);
				var params = writer.getDefaultWriteParam();
				params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
				params.setCompressionQuality(settings.quality() / 100f);
				writer.write(null, new IIOImage(frame, null, null), params);
			} finally { writer.dispose(); }
			var data = new JsonObject();
			data.addProperty("session", session);
			data.addProperty("capturedAt", capturedAt);
			data.addProperty("screenGeneration", screenGeneration);
			byte[] metadata = data.toString().getBytes(StandardCharsets.UTF_8);
			byte[] jpeg = output.toByteArray();
			int packetSize = 4 + metadata.length + jpeg.length;
			if (packetSize > MAX_PACKET_BYTES) return null;
			var packet = ByteBuffer.allocate(packetSize);
			packet.putInt(metadata.length).put(metadata).put(jpeg);
			return packet.array();
		}
	}

	void reset() { generation++; nextCapture = 0; }

	@Override
	public void close() {
		reset();
		if (encoder != null) encoder.shutdown();
	}
}
