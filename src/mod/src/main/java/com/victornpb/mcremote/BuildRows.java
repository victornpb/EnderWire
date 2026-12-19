package com.victornpb.mcremote;

import java.util.*;
import java.util.function.Predicate;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;

final class BuildRows {
	static void order(Deque<BlockPos> queue, Map<BlockPos, BlockState> plan, BlockPos start, Predicate<BlockPos> anchored) {
		record Run(BlockPos first, Direction step, int length) {}
		var remaining = new LinkedHashSet<>(queue);
		var runs = new ArrayList<Run>();
		for (var pos : remaining) {
			var block = plan.get(pos).getBlock();
			for (var step : List.of(Direction.EAST, Direction.SOUTH)) {
				var before = pos.relative(step.getOpposite());
				if (remaining.contains(before) && plan.get(before).is(block)) continue;
				int length = 1;
				var next = pos.relative(step);
				while (remaining.contains(next) && plan.get(next).is(block)) {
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
		queue.clear();
		var cursor = start;
		while (!rows.isEmpty()) {
			double best = Double.POSITIVE_INFINITY;
			int selected = 0;
			boolean reverse = false;
			// Bound the planning cost for large, fragmented layers.
			for (int i = 0; i < Math.min(512, rows.size()); i++) {
				var row = rows.get(i);
				for (int end = 0; end < Math.min(2, row.size()); end++) {
					var pos = end == 0 ? row.getFirst() : row.getLast();
					var state = plan.get(pos);
					double cost = Math.sqrt(pos.distSqr(cursor)) - Math.min(8, row.size()) * .55;
					if (!queue.isEmpty() && plan.get(cursor).getBlock() == state.getBlock()) cost -= 3;
					if (!anchored.test(pos)) cost += 5;
					if (state.is(Blocks.WATER) || state.is(Blocks.LAVA)) cost += 100;
					if (cost >= best) continue;
					best = cost;
					selected = i;
					reverse = end == 1;
				}
			}
			var row = rows.remove(selected);
			queue.addAll(reverse ? row.reversed() : row);
			cursor = queue.getLast();
		}
	}
}
