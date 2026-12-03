package com.victornpb.mcremote.mixin;

import com.victornpb.mcremote.RemoteClient;

import net.minecraft.client.renderer.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameRenderer.class)
abstract class GameRendererMixin {
	@Inject(method = "render", at = @At("RETURN"))
	private void mcremote$captureFrame(CallbackInfo callback) {
		RemoteClient.capturePreviewFrame();
	}
}
