package com.victornpb.mcremote;

import com.sun.net.httpserver.HttpExchange;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.TimeUnit;

final class PushStream implements AutoCloseable {
	private final CopyOnWriteArraySet<ArrayBlockingQueue<String>> subscribers = new CopyOnWriteArraySet<>();
	private volatile String latest;
	private boolean closed;

	boolean active() { return !subscribers.isEmpty(); }

	synchronized void publish(String data) {
		if (closed || data.equals(latest)) return;
		latest = data;
		for (var queue : subscribers) { queue.poll(); queue.offer(data); }
	}

	void serve(HttpExchange exchange) throws IOException {
		var queue = new ArrayBlockingQueue<String>(1);
		synchronized (this) {
			if (closed) throw new IOException("Stream closed");
			subscribers.add(queue);
			if (latest != null) queue.offer(latest);
		}
		try {
			exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
			exchange.getResponseHeaders().set("Cache-Control", "no-store");
			exchange.sendResponseHeaders(200, 0);
			try (var output = exchange.getResponseBody()) {
				while (!Thread.currentThread().isInterrupted()) {
					String data = queue.poll(10, TimeUnit.SECONDS);
					if ("".equals(data)) break;
					output.write((data == null ? ": heartbeat\n\n" : "data: " + data + "\n\n").getBytes(StandardCharsets.UTF_8));
					output.flush();
				}
			}
		} catch (InterruptedException error) { Thread.currentThread().interrupt(); }
		finally { subscribers.remove(queue); }
	}

	@Override
	public synchronized void close() {
		closed = true;
		for (var queue : subscribers) { queue.poll(); queue.offer(""); }
		subscribers.clear();
	}
}
