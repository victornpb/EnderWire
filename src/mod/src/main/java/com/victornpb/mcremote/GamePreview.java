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
import java.awt.image.DataBufferInt;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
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
	private volatile Settings settings = new Settings(0, 960, 65, Scaling.BILINEAR);
	private volatile long nextCapture;
	private ThreadPoolExecutor encoder;
	private volatile long generation;
	private BufferedImage reusableFrame;

	enum Scaling {
		NEAREST,
		BILINEAR,
		AREA;

		static Scaling parse(String value) {
			if (value == null) return BILINEAR;
			return switch (value) {
				case "nearest" -> NEAREST;
				case "bilinear" -> BILINEAR;
				case "area", "bicubic" -> AREA;
				default -> throw new IllegalArgumentException("scaling must be nearest, bilinear, or area");
			};
		}
	}

	private record Settings(int fps, int width, int quality, Scaling scaling) {}

	void configure(int fps, int width, int quality, Scaling scaling) {
		if (settings.fps() != fps) nextCapture = 0;
		settings = new Settings(fps, width, quality, scaling);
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

	private BufferedImage acquireFrame(int width, int height) {
		if (reusableFrame == null || reusableFrame.getWidth() != width || reusableFrame.getHeight() != height) {
			reusableFrame = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		}
		return reusableFrame;
	}

	private byte[] encode(NativeImage image, Settings settings, String session, long capturedAt, long screenGeneration) throws java.io.IOException {
		int width = image.getWidth();
		int height = image.getHeight();
		int[] pixels = image.getPixels();
		double scale = Math.min((double) settings.width() / width, (double) MAX_HEIGHT / height);
		BufferedImage frame;
		if (scale < 1) {
			int scaledWidth = Math.max(1, (int) Math.round(width * scale));
			int scaledHeight = Math.max(1, (int) Math.round(height * scale));
			frame = acquireFrame(scaledWidth, scaledHeight);
			int[] dst = ((DataBufferInt) frame.getRaster().getDataBuffer()).getData();
			switch (settings.scaling()) {
				case NEAREST -> scaleNearest(pixels, width, height, dst, scaledWidth, scaledHeight);
				case BILINEAR -> scaleBilinear(pixels, width, height, dst, scaledWidth, scaledHeight);
				case AREA -> scaleArea(pixels, width, height, dst, scaledWidth, scaledHeight);
			}
		} else {
			frame = acquireFrame(width, height);
			int[] dst = ((DataBufferInt) frame.getRaster().getDataBuffer()).getData();
			for (int i = 0; i < pixels.length; i++) dst[i] = pixels[i] & 0xFFFFFF;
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

	private static void scaleNearest(int[] src, int sw, int sh, int[] dst, int dw, int dh) {
		int[] xMap = new int[dw];
		for (int x = 0; x < dw; x++) xMap[x] = (int) ((long) x * sw / dw);
		for (int y = 0; y < dh; y++) {
			int sy = (int) ((long) y * sh / dh) * sw;
			int dy = y * dw;
			for (int x = 0; x < dw; x++) dst[dy + x] = src[sy + xMap[x]] & 0xFFFFFF;
		}
	}

	private static void scaleBilinear(int[] src, int sw, int sh, int[] dst, int dw, int dh) {
		int[] x0 = new int[dw];
		int[] x1 = new int[dw];
		int[] wx = new int[dw];
		int maxX = sw - 1;
		int maxY = sh - 1;
		for (int x = 0; x < dw; x++) {
			int fx = (int) (((((long) x * 2 + 1) * sw << 7) / dw) - 128);
			if (fx < 0) fx = 0;
			int ix = fx >> 8;
			if (ix >= maxX) { x0[x] = maxX; x1[x] = maxX; wx[x] = 0; }
			else { x0[x] = ix; x1[x] = ix + 1; wx[x] = fx & 0xFF; }
		}
		for (int y = 0; y < dh; y++) {
			int fy = (int) (((((long) y * 2 + 1) * sh << 7) / dh) - 128);
			if (fy < 0) fy = 0;
			int iy = fy >> 8;
			int wy;
			int row0;
			int row1;
			if (iy >= maxY) { row0 = maxY * sw; row1 = row0; wy = 0; }
			else { row0 = iy * sw; row1 = row0 + sw; wy = fy & 0xFF; }
			int iwy = 256 - wy;
			int dy = y * dw;
			for (int x = 0; x < dw; x++) {
				int sx0 = x0[x], sx1 = x1[x], w = wx[x], iw = 256 - w;
				int p00 = src[row0 + sx0], p10 = src[row0 + sx1];
				int p01 = src[row1 + sx0], p11 = src[row1 + sx1];
				int rb0 = ((p00 & 0xFF00FF) * iw + (p10 & 0xFF00FF) * w) >>> 8;
				int g0 = ((p00 & 0x00FF00) * iw + (p10 & 0x00FF00) * w) >>> 8;
				int rb1 = ((p01 & 0xFF00FF) * iw + (p11 & 0xFF00FF) * w) >>> 8;
				int g1 = ((p01 & 0x00FF00) * iw + (p11 & 0x00FF00) * w) >>> 8;
				int rb = (((rb0 & 0xFF00FF) * iwy + (rb1 & 0xFF00FF) * wy) >>> 8) & 0xFF00FF;
				int g = (((g0 & 0x00FF00) * iwy + (g1 & 0x00FF00) * wy) >>> 8) & 0x00FF00;
				dst[dy + x] = rb | g;
			}
		}
	}

	private static void scaleArea(int[] src, int sw, int sh, int[] dst, int dw, int dh) {
		int[] xs0 = new int[dw];
		int[] xs1 = new int[dw];
		int[] xInv = new int[dw];
		for (int x = 0; x < dw; x++) {
			int s = (int) ((long) x * sw / dw);
			int e = Math.min(sw, Math.max(s + 1, (int) (((long) (x + 1) * sw + dw - 1) / dw)));
			int count = e - s;
			xs0[x] = s;
			xs1[x] = e;
			xInv[x] = ((1 << 16) + count - 1) / count;
		}
		int[] rowR = new int[dw];
		int[] rowG = new int[dw];
		int[] rowB = new int[dw];
		for (int y = 0; y < dh; y++) {
			int ys0 = (int) ((long) y * sh / dh);
			int ys1 = Math.min(sh, Math.max(ys0 + 1, (int) (((long) (y + 1) * sh + dh - 1) / dh)));
			int yCount = ys1 - ys0;
			int yInv = ((1 << 16) + yCount - 1) / yCount;
			Arrays.fill(rowR, 0);
			Arrays.fill(rowG, 0);
			Arrays.fill(rowB, 0);
			for (int sy = ys0; sy < ys1; sy++) {
				int base = sy * sw;
				for (int x = 0; x < dw; x++) {
					int r = 0, g = 0, b = 0;
					for (int i = xs0[x], e = xs1[x]; i < e; i++) {
						int p = src[base + i];
						r += (p >>> 16) & 0xFF;
						g += (p >>> 8) & 0xFF;
						b += p & 0xFF;
					}
					int inv = xInv[x];
					rowR[x] += Math.min(255, (r * inv) >>> 16);
					rowG[x] += Math.min(255, (g * inv) >>> 16);
					rowB[x] += Math.min(255, (b * inv) >>> 16);
				}
			}
			int dy = y * dw;
			for (int x = 0; x < dw; x++) {
				int r = Math.min(255, (rowR[x] * yInv) >>> 16);
				int g = Math.min(255, (rowG[x] * yInv) >>> 16);
				int b = Math.min(255, (rowB[x] * yInv) >>> 16);
				dst[dy + x] = (r << 16) | (g << 8) | b;
			}
		}
	}

	void reset() { generation++; nextCapture = 0; }

	@Override
	public void close() {
		reset();
		if (encoder != null) encoder.shutdown();
	}
}
