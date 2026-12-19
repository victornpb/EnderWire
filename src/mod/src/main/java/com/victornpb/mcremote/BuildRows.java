package com.victornpb.mcremote;

import java.util.*;
import java.util.function.Predicate;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;

final class BuildRows {
	static boolean isSurface(Map<BlockPos, BlockState> plan, BlockPos center, Item item) {
		int sameMaterial = 0;
		for (int x = -1; x <= 1; x++) {
			for (int z = -1; z <= 1; z++) {
				var state = plan.get(center.offset(x, 0, z));
				if (state != null && BuildPlacement.material(state) == item && ++sameMaterial >= 6) return true;
			}
		}
		return false;
	}

	static void order(Deque<BlockPos> queue, Map<BlockPos, BlockState> plan, BlockPos start, Predicate<BlockPos> anchored) {
		record Run(BlockPos first, Direction step, int length) {}
		var remaining = new LinkedHashSet<>(queue);
		var runs = new ArrayList<Run>();
		for (var pos : remaining) {
			var item = BuildPlacement.material(plan.get(pos));
			for (var step : List.of(Direction.EAST, Direction.SOUTH)) {
				var before = pos.relative(step.getOpposite());
				if (remaining.contains(before) && BuildPlacement.material(plan.get(before)) == item) continue;
				int length = 1;
				var next = pos.relative(step);
				while (remaining.contains(next) && BuildPlacement.material(plan.get(next)) == item) {
					length++;
					next = next.relative(step);
				}
				if (length > 1) runs.add(new Run(pos, step, length));
			}
		}
		// Prefer the long arms of a U over short cross sections through both arms.
		runs.sort(Comparator.comparingInt(Run::length).reversed());
		var rows = new ArrayList<List<BlockPos>>();
		for (var run : runs) {
			var row = new ArrayList<BlockPos>();
			for (int i = 0; i < run.length(); i++) {
				var pos = run.first().relative(run.step(), i);
				if (remaining.remove(pos)) row.add(pos);
				else if (!row.isEmpty()) {
					rows.add(row);
					row = new ArrayList<>();
				}
			}
			if (!row.isEmpty()) rows.add(row);
		}
		for (var pos : remaining) rows.add(List.of(pos));
		var frontier = new HashSet<BlockPos>();
		for (var pos : queue) if (anchored.test(pos)) frontier.add(pos);
		queue.clear();
		var cursor = start;
		while (!rows.isEmpty()) {
			double best = Double.POSITIVE_INFINITY;
			int selected = 0;
			int entry = 0;
			// Bound the planning cost for large, fragmented layers.
			for (int i = 0; i < Math.min(512, rows.size()); i++) {
				var row = rows.get(i);
				boolean anchoredEnd = frontier.contains(row.getFirst()) || frontier.contains(row.getLast());
				for (int index = 0; index < row.size(); index++) {
					var pos = row.get(index);
					boolean supported = frontier.contains(pos);
					if (index != 0 && index != row.size() - 1 && (anchoredEnd || !supported)) continue;
					var state = plan.get(pos);
					double travel = Math.sqrt(pos.distSqr(cursor));
					// Prefer reachable frontier cells and continue the held material nearby.
					double cost = travel - Math.min(8, row.size()) * .45;
					if (queue.isEmpty() && supported && row.size() > 1 && travel <= 4) {
						var other = index == 0 ? row.getLast() : row.getFirst();
						if (other.distSqr(start) < pos.distSqr(start)) cost -= 3;
					}
					if (!queue.isEmpty() && BuildPlacement.material(plan.get(cursor)) == BuildPlacement.material(state)) {
						cost -= Math.max(0, 3 - travel * .35);
						if (travel == 1) cost -= 3;
					}
					if (!supported) cost += 6;
					if (state.is(Blocks.WATER) || state.is(Blocks.LAVA)) cost += 100;
					if (cost >= best) continue;
					best = cost;
					selected = i;
					entry = index;
				}
			}
			var row = rows.remove(selected);
			boolean reverse = entry > 0 && entry <= row.size() - 1 - entry || entry == row.size() - 1;
			if (row.size() > 1 && reverse) {
				append(queue, frontier, row.subList(0, entry + 1).reversed(), plan);
				if (entry + 1 < row.size()) rows.add(selected, row.subList(entry + 1, row.size()));
			} else {
				append(queue, frontier, row.subList(entry, row.size()), plan);
				if (entry > 0) rows.add(selected, row.subList(0, entry));
			}
			cursor = queue.getLast();
		}
	}

	private static void append(Deque<BlockPos> queue, Set<BlockPos> frontier, List<BlockPos> part, Map<BlockPos, BlockState> plan) {
		for (var pos : part) {
			queue.addLast(pos);
			for (var direction : Direction.Plane.HORIZONTAL) {
				var neighbor = pos.relative(direction);
				if (plan.containsKey(neighbor)) frontier.add(neighbor);
			}
		}
	}
}
