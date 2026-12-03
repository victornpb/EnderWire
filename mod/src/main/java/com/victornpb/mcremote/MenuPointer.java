package com.victornpb.mcremote;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.input.MouseButtonInfo;

import java.util.LinkedHashSet;
import java.util.List;

import static org.lwjgl.sdl.SDLMouse.SDL_BUTTON_LEFT;
import static org.lwjgl.sdl.SDLMouse.SDL_BUTTON_MIDDLE;
import static org.lwjgl.sdl.SDLMouse.SDL_BUTTON_RIGHT;

public final class MenuPointer {
	public record Position(double x, double y) {}
	record Event(String type, double x, double y, int button, double scroll, int modifiers) {}

	private Screen screen;
	private String owner;
	private Position position;
	private long expiresAt;
	private final LinkedHashSet<Integer> held = new LinkedHashSet<>();
	private int lastButton;
	private Position lastClick;
	private long lastClickAt;

	boolean expired() { return screen != null && System.nanoTime() >= expiresAt; }

	Position position(Screen current) { return screen == current && !expired() ? position : null; }

	void apply(Minecraft client, Screen current, String controller, List<Event> events) {
		if (screen != current || expired()) release(current);
		if (!held.isEmpty() && !controller.equals(owner)) throw new IllegalArgumentException("Another controller is dragging in this menu");
		if (!controller.equals(owner)) lastClick = null;
		for (var event : events) {
			if (client.gui.screen() != current || client.gui.overlay() != null) { release(client.gui.screen()); return; }
			if (event.type().equals("leave")) {
				if (controller.equals(owner)) release(current);
				continue;
			}
			var point = new Position(event.x() * (current.width - 1), event.y() * (current.height - 1));
			var previous = position;
			screen = current;
			owner = controller;
			position = point;
			int nativeButton = switch (event.button()) {
				case 1 -> SDL_BUTTON_LEFT;
				case 2 -> SDL_BUTTON_RIGHT;
				case 3 -> SDL_BUTTON_MIDDLE;
				default -> 0;
			};
			switch (event.type()) {
				case "move" -> {
					if (point.equals(previous)) break;
					current.mouseMoved(point.x(), point.y());
					current.afterMouseMove();
					if (!held.isEmpty() && previous != null && client.gui.screen() == current) {
						current.mouseDragged(mouseEvent(point, held.getLast(), event.modifiers()), point.x() - previous.x(), point.y() - previous.y());
					}
				}
				case "down", "click" -> {
					if (!held.add(nativeButton)) break;
					long now = System.nanoTime();
					boolean doubleClick = lastClick != null && lastButton == nativeButton && now - lastClickAt < 250_000_000L
						&& Math.hypot(point.x() - lastClick.x(), point.y() - lastClick.y()) <= 4;
					current.afterMouseAction();
					current.mouseClicked(mouseEvent(point, nativeButton, event.modifiers()), doubleClick);
					lastClick = point;
					lastClickAt = now;
					lastButton = nativeButton;
					if (event.type().equals("click")) releaseButton(client.gui.screen(), nativeButton, event.modifiers());
				}
				case "up" -> {
					releaseButton(current, nativeButton, event.modifiers());
				}
				case "scroll" -> {
					current.mouseScrolled(point.x(), point.y(), 0, event.scroll());
					current.afterMouseAction();
				}
			}
			expiresAt = System.nanoTime() + (held.isEmpty() ? 5_000_000_000L : 900_000_000L);
		}
		if (client.gui.screen() != current) release(client.gui.screen());
	}

	void release(Screen current) {
		while (!held.isEmpty()) releaseButton(current, held.getLast(), 0);
		screen = null;
		owner = null;
		position = null;
		lastClick = null;
	}

	private void releaseButton(Screen current, int button, int modifiers) {
		if (held.remove(button) && screen == current && current != null) current.mouseReleased(mouseEvent(position, button, modifiers));
	}

	private static MouseButtonEvent mouseEvent(Position point, int button, int modifiers) {
		return new MouseButtonEvent(point.x(), point.y(), new MouseButtonInfo(button, modifiers));
	}
}
