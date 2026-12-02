package com.victornpb.mcremote;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

final class ActionGuards {
	static void check(JsonObject state, JsonElement assertions) {
		if (!assertions.isJsonArray() || assertions.getAsJsonArray().isEmpty() || assertions.getAsJsonArray().size() > 256) throw new IllegalArgumentException("expect must contain 1-256 assertions");
		for (var assertion : assertions.getAsJsonArray()) {
			if (!assertion.isJsonObject()) throw new IllegalArgumentException("Invalid assertion");
			var entry = assertion.getAsJsonObject();
			var path = entry.get("path");
			if (entry.size() != 2 || !entry.has("value") || path == null || !path.isJsonArray() || path.getAsJsonArray().isEmpty() || path.getAsJsonArray().size() > 16) throw new IllegalArgumentException("Assertion requires path and value");
			JsonElement current = state;
			for (var segment : path.getAsJsonArray()) {
				if (!segment.isJsonPrimitive()) throw new IllegalArgumentException("Invalid assertion path segment");
				var primitive = segment.getAsJsonPrimitive();
				if (primitive.isString()) {
					String key = primitive.getAsString();
					if (key.isEmpty() || key.length() > 128) throw new IllegalArgumentException("Invalid assertion key");
					current = current != null && current.isJsonObject() ? current.getAsJsonObject().get(key) : null;
				} else if (primitive.isNumber()) {
					int index;
					try { index = primitive.getAsBigDecimal().intValueExact(); }
					catch (ArithmeticException error) { throw new IllegalArgumentException("Assertion array index must be an integer"); }
					if (index < 0 || index > 4096) throw new IllegalArgumentException("Assertion array index is out of range");
					current = current != null && current.isJsonArray() && index < current.getAsJsonArray().size() ? current.getAsJsonArray().get(index) : null;
				} else throw new IllegalArgumentException("Invalid assertion path segment");
			}
			if (current == null || !current.equals(entry.get("value"))) throw new IllegalArgumentException("Precondition failed: " + path);
		}
	}
}
