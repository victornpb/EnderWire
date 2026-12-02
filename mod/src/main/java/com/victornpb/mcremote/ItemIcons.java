package com.victornpb.mcremote;

import com.google.gson.JsonObject;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.systems.ScissorState;
import com.mojang.blaze3d.pipeline.TextureTarget;
import com.mojang.renderpearl.api.GpuFormat;
import com.mojang.renderpearl.api.buffers.GpuBuffer;
import com.mojang.renderpearl.api.pipeline.ColorTargetState;
import com.mojang.renderpearl.api.pipeline.PrimitiveTopology;
import com.mojang.renderpearl.api.pipeline.RenderPipeline;
import com.mojang.renderpearl.api.textures.FilterMode;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.render.GuiItemAtlas;
import net.minecraft.client.renderer.item.TrackingItemStackRenderState;
import net.minecraft.client.renderer.BindGroupLayouts;
import net.minecraft.resources.Identifier;
import net.minecraft.world.item.ItemDisplayContext;
import net.minecraft.world.item.ItemStack;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class ItemIcons implements AutoCloseable {
	private static final int SIZE = 32;
	private static final int ATLAS_SIZE = 512;
	private final Map<String, String> cache = new LinkedHashMap<>();
	private final LinkedHashMap<String, ItemStack> pending = new LinkedHashMap<>();
	private GuiItemAtlas atlas;
	private TextureTarget readTarget;
	private RenderPipeline copyPipeline;
	private ExecutorService encoder;
	private boolean reading;
	private long generation;
	private volatile RuntimeException readbackFailure;
	private int cacheFormat;
	private final java.util.Set<String> encoding = new java.util.HashSet<>();

	synchronized void request(String key, ItemStack stack) {
		if (!stack.isEmpty() && !cache.containsKey(key) && !encoding.contains(key) && pending.size() < 256) pending.putIfAbsent(key, stack.copy());
	}

	synchronized JsonObject snapshot() {
		var result = new JsonObject();
		cache.forEach(result::addProperty);
		return result;
	}

	void renderPending(Minecraft client, String namespace) {
		if (cacheFormat != 2) {
			synchronized (this) { generation++; cache.clear(); encoding.clear(); cacheFormat = 2; }
		}
		if (readbackFailure != null) {
			var failure = readbackFailure;
			readbackFailure = null;
			throw failure;
		}
		if (reading || pending.isEmpty() || client.level == null) return;
		if (atlas == null) atlas = new GuiItemAtlas(client.gameRenderer.featureRenderDispatcher(), ATLAS_SIZE, SIZE);
		if (encoder == null || encoder.isShutdown()) encoder = Executors.newSingleThreadExecutor(runnable -> {
			var thread = new Thread(runnable, "item-icons");
			thread.setDaemon(true);
			return thread;
		});
		var projection = RenderSystem.getProjectionMatrixBuffer();
		var projectionType = RenderSystem.getProjectionType();
		var scissor = new ScissorState(RenderSystem.getScissorStateForRenderTypeDraws());
		var batch = new ArrayList<Map.Entry<String, GuiItemAtlas.SlotView>>();
		try {
			var requested = new ArrayList<Map.Entry<String, TrackingItemStackRenderState>>();
			var identities = new java.util.HashSet<Object>();
			var iterator = pending.entrySet().iterator();
			while (iterator.hasNext() && requested.size() < 16) {
				var entry = iterator.next();
				var renderState = new TrackingItemStackRenderState();
				client.getItemModelResolver().updateForTopItem(renderState, entry.getValue(), ItemDisplayContext.GUI, client.level, client.player, 0);
				iterator.remove();
				if (!renderState.isEmpty()) { requested.add(Map.entry(entry.getKey(), renderState)); identities.add(renderState.getModelIdentity()); }
			}
			// Reserve the entire batch before drawing so reclamation cannot overwrite an earlier icon in this readback.
			if (!requested.isEmpty() && !atlas.tryPrepareFor(identities)) throw new IllegalStateException("Item atlas could not reserve icon batch");
			for (var entry : requested) {
				var view = atlas.getOrUpdate(entry.getValue());
				if (view != null) batch.add(Map.entry(entry.getKey(), view));
			}
		} finally {
			RenderSystem.setProjectionMatrix(projection, projectionType);
			RenderSystem.getScissorStateForRenderTypeDraws().setFrom(scissor);
			atlas.endFrame();
		}
		if (batch.isEmpty()) return;
		var device = RenderSystem.getDevice();
		if (readTarget == null) readTarget = new TextureTarget("Remote icon readback", ATLAS_SIZE, ATLAS_SIZE, GpuFormat.RGBA8_UNORM, null);
		if (copyPipeline == null) {
			copyPipeline = RenderPipeline.builder()
				.withLocation(Identifier.fromNamespaceAndPath(namespace, "pipeline/icon_copy"))
				.withVertexShader("core/screenquad").withFragmentShader("core/blit_screen")
				.withBindGroupLayout(BindGroupLayouts.GLOBALS).withBindGroupLayout(BindGroupLayouts.IN_SAMPLER)
				.withColorTargetState(new ColorTargetState(java.util.Optional.empty(), GpuFormat.RGBA8_UNORM, 15))
				.withPrimitiveTopology(PrimitiveTopology.TRIANGLES).withCull(false).build();
		}
		// The native outline blit writes RGB only. Icons require an unblended RGBA copy to preserve transparency.
		device.createCommandEncoder().clearColorTexture(readTarget.getColorTexture(), new org.joml.Vector4f(0, 0, 0, 0));
		try (var pass = device.createCommandEncoder().createRenderPass(() -> "Remote icon RGBA copy", readTarget.getColorTextureView(), java.util.Optional.empty())) {
			pass.setPipeline(RenderSystem.getCompiledPipeline(copyPipeline));
			RenderSystem.bindDefaultUniforms(pass);
			pass.setUniform("InSampler", batch.getFirst().getValue().textureView(), RenderSystem.getSamplerCache().getClampToEdge(FilterMode.NEAREST));
			pass.draw(3, 1, 0, 0);
		}
		var texture = readTarget.getColorTexture();
		var buffer = device.createBuffer(() -> "Remote item icon readback", GpuBuffer.USAGE_MAP_READ | GpuBuffer.USAGE_COPY_DST, (long) ATLAS_SIZE * ATLAS_SIZE * 4);
		reading = true;
		synchronized (this) { batch.forEach(entry -> encoding.add(entry.getKey())); }
		long requestedGeneration = generation;
		var targetEncoder = encoder;
		try {
			device.createCommandEncoder().copyTextureToBuffer(texture, buffer, 0, () -> {
				var images = new ArrayList<Map.Entry<String, BufferedImage>>();
				try (var mapped = buffer.map(true, false)) {
					var pixels = mapped.data();
					for (var entry : batch) {
						int x = Math.round(entry.getValue().u0() * ATLAS_SIZE);
						int y = Math.round((1 - entry.getValue().v0()) * ATLAS_SIZE);
						var image = new BufferedImage(SIZE, SIZE, BufferedImage.TYPE_INT_ARGB);
						for (int row = 0; row < SIZE; row++) {
							for (int column = 0; column < SIZE; column++) {
								int offset = ((ATLAS_SIZE - 1 - y - row) * ATLAS_SIZE + x + column) * 4;
								int red = pixels.get(offset) & 255;
								int green = pixels.get(offset + 1) & 255;
								int blue = pixels.get(offset + 2) & 255;
								int alpha = pixels.get(offset + 3) & 255;
								image.setRGB(column, row, (alpha << 24) | (red << 16) | (green << 8) | blue);
							}
						}
						images.add(Map.entry(entry.getKey(), image));
					}
				} catch (RuntimeException error) { readbackFailure = error; synchronized (this) { batch.forEach(entry -> encoding.remove(entry.getKey())); } }
				finally { buffer.close(); reading = false; }
				if (!targetEncoder.isShutdown()) targetEncoder.execute(() -> encode(images, requestedGeneration));
			}, 0);
		} catch (RuntimeException error) { buffer.close(); reading = false; synchronized (this) { batch.forEach(entry -> encoding.remove(entry.getKey())); } throw error; }
	}

	private void encode(List<Map.Entry<String, BufferedImage>> images, long requestedGeneration) {
		for (var entry : images) {
			try (var output = new ByteArrayOutputStream()) {
				boolean visible = false;
				for (int y = 0; y < SIZE && !visible; y++) for (int x = 0; x < SIZE; x++) if ((entry.getValue().getRGB(x, y) >>> 24) != 0) { visible = true; break; }
				if (!visible) continue;
				ImageIO.write(entry.getValue(), "png", output);
				String data = "data:image/png;base64," + Base64.getEncoder().encodeToString(output.toByteArray());
				synchronized (this) {
					if (requestedGeneration != generation) return;
					cache.put(entry.getKey(), data);
					while (cache.size() > 256) cache.remove(cache.keySet().iterator().next());
				}
			} catch (java.io.IOException error) { throw new IllegalStateException("Could not encode item icon", error); }
			finally { synchronized (this) { encoding.remove(entry.getKey()); } }
		}
	}

	@Override
	public synchronized void close() {
		generation++;
		pending.clear();
		cache.clear();
		encoding.clear();
		if (atlas != null) { atlas.close(); atlas = null; }
		if (readTarget != null) { readTarget.destroyBuffers(); readTarget = null; }
		if (encoder != null) encoder.shutdownNow();
	}
}
