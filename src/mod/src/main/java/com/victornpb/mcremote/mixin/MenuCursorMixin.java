package com.victornpb.mcremote.mixin;

import com.mojang.blaze3d.platform.Window;
import com.victornpb.mcremote.RemoteClient;
import net.minecraft.client.Minecraft;
import net.minecraft.client.MouseHandler;
import net.minecraft.client.gui.Gui;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

@Mixin(Gui.class)
abstract class MenuCursorMixin {
	// Use the remote position for menu hover effects without moving the OS pointer.
	@Redirect(method = "extractRenderState", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/MouseHandler;getScaledXPos(Lcom/mojang/blaze3d/platform/Window;)D"))
	private double mcremote$menuCursorX(MouseHandler mouse, Window window) {
		var cursor = RemoteClient.remoteMenuCursor(Minecraft.getInstance());
		return cursor == null ? mouse.getScaledXPos(window) : cursor.x();
	}

	@Redirect(method = "extractRenderState", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/MouseHandler;getScaledYPos(Lcom/mojang/blaze3d/platform/Window;)D"))
	private double mcremote$menuCursorY(MouseHandler mouse, Window window) {
		var cursor = RemoteClient.remoteMenuCursor(Minecraft.getInstance());
		return cursor == null ? mouse.getScaledYPos(window) : cursor.y();
	}
}
