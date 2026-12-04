package com.victornpb.mcremote.mixin;

import com.victornpb.mcremote.RemoteClient;
import net.minecraft.client.Minecraft;
import net.minecraft.client.MouseHandler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

@Mixin(Minecraft.class)
abstract class MiningInputMixin {
	@Redirect(method = "handleKeybinds", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/MouseHandler;isMouseGrabbed()Z"))
	private boolean mcremote$allowHeldMining(MouseHandler mouse) {
		// Remote input does not grab the local cursor, but it uses the same block breaking loop.
		return mouse.isMouseGrabbed() || RemoteClient.isRemoteAttackHeld((Minecraft) (Object) this);
	}
}
