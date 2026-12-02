package com.victornpb.mcremote;

import java.util.LinkedHashMap;
import java.util.UUID;
import net.minecraft.world.item.ItemStack;

final class StackIdentity {
	private final LinkedHashMap<String, ItemStack> samples = new LinkedHashMap<>();

	synchronized String key(ItemStack stack) {
		if (stack.isEmpty()) return "";
		for (var entry : samples.entrySet()) {
			if (ItemStack.isSameItemSameComponents(stack, entry.getValue())) return entry.getKey();
		}
		String key = UUID.randomUUID().toString();
		samples.put(key, stack.copyWithCount(1));
		if (samples.size() > 2048) samples.remove(samples.keySet().iterator().next());
		return key;
	}

	synchronized void clear() { samples.clear(); }
}
