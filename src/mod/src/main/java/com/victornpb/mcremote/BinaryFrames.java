package com.victornpb.mcremote;

import com.sun.net.httpserver.HttpExchange;
import java.io.DataOutputStream;
import java.io.IOException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.TimeUnit;

final class BinaryFrames implements AutoCloseable {
	private final CopyOnWriteArraySet<ArrayBlockingQueue<byte[]>> subscribers = new CopyOnWriteArraySet<>();
	private volatile byte[] latest;
	private boolean closed;

	boolean active() { return !subscribers.isEmpty(); }

	synchronized void publish(byte[] packet) {
		if (closed) return;
		latest = packet;
		for (var queue : subscribers) { queue.poll(); queue.offer(packet); }
	}

	void serve(HttpExchange exchange) throws IOException {
		var queue = new ArrayBlockingQueue<byte[]>(1);
		synchronized (this) {
			if (closed) throw new IOException("Stream closed");
			subscribers.add(queue);
			if (latest != null) queue.offer(latest);
		}
		try {
			exchange.getResponseHeaders().set("Content-Type", "application/x-frame-stream");
			exchange.getResponseHeaders().set("Cache-Control", "no-store");
			exchange.sendResponseHeaders(200, 0);
			try (var output = new DataOutputStream(exchange.getResponseBody())) {
				while (!Thread.currentThread().isInterrupted()) {
					byte[] packet = queue.poll(10, TimeUnit.SECONDS);
					if (packet != null && packet.length == 0) break;
					output.writeInt(packet == null ? 0 : packet.length);
					if (packet != null) output.write(packet);
					output.flush();
				}
			}
		} catch (InterruptedException error) { Thread.currentThread().interrupt(); }
		finally { subscribers.remove(queue); }
	}

	@Override
	public synchronized void close() {
		closed = true;
		for (var queue : subscribers) { queue.poll(); queue.offer(new byte[0]); }
		subscribers.clear();
	}
}
