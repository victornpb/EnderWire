package com.victornpb.mcremote;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.Nameable;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.entity.BarrelBlockEntity;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
import net.minecraft.world.level.block.entity.EnderChestBlockEntity;
import net.minecraft.world.level.block.entity.ShulkerBoxBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

final class NearbyContainers {
	static final int DEFAULT_RADIUS = 48;
	private static final int VERTICAL_RADIUS = 12;
	private static final double REACH_DISTANCE = 4.45;
	private static final double MIN_SIDE_FACING_DOT = 0.5;
	private static final int MAX_PATH_NODES = 2400;

	private record ContainerEntry(
		String key,
		String blockId,
		String kind,
		String name,
		BlockPos pos,
		BlockPos otherPos,
		double aimX,
		double aimY,
		double aimZ,
		double distance
	) {}

	static JsonArray scan(Minecraft client, int radius) {
		var result = new JsonArray();
		ClientLevel level = client.level;
		LocalPlayer player = client.player;
		if (level == null || player == null) return result;
		int clampedRadius = Math.max(2, Math.min(48, radius));
		double maxDistSq = (double) clampedRadius * clampedRadius;
		String dimension = level.dimension().identifier().toString();
		Vec3 eye = player.getEyePosition();

		int minChunkX = (player.blockPosition().getX() - clampedRadius) >> 4;
		int maxChunkX = (player.blockPosition().getX() + clampedRadius) >> 4;
		int minChunkZ = (player.blockPosition().getZ() - clampedRadius) >> 4;
		int maxChunkZ = (player.blockPosition().getZ() + clampedRadius) >> 4;

		Set<BlockPos> seen = new HashSet<>();
		List<ContainerEntry> entries = new ArrayList<>();

		for (int cx = minChunkX; cx <= maxChunkX; cx++) {
			for (int cz = minChunkZ; cz <= maxChunkZ; cz++) {
				var chunk = level.getChunkSource().getChunkNow(cx, cz);
				if (chunk == null) continue;
				for (BlockEntity entity : chunk.getBlockEntities().values()) {
					String kind = containerKind(entity);
					if (kind == null) continue;
					BlockPos pos = entity.getBlockPos();
					if (Math.abs(pos.getY() - player.blockPosition().getY()) > VERTICAL_RADIUS) continue;
					BlockState state = level.getBlockState(pos);
					BlockPos canonical = pos;
					BlockPos other = null;

					if (entity instanceof ChestBlockEntity && state.hasProperty(ChestBlock.TYPE)) {
						ChestType type = state.getValue(ChestBlock.TYPE);
						if (type != ChestType.SINGLE) {
							Direction connected = ChestBlock.getConnectedDirection(state);
							BlockPos pair = pos.relative(connected);
							if (comparePos(pair, pos) < 0) {
								canonical = pair;
								other = pos;
							} else {
								canonical = pos;
								other = pair;
							}
						}
					}

					if (!seen.add(canonical)) continue;
					double aimX = other == null ? canonical.getX() + 0.5 : (canonical.getX() + other.getX()) * 0.5 + 0.5;
					double aimY = canonical.getY() + 0.5;
					double aimZ = other == null ? canonical.getZ() + 0.5 : (canonical.getZ() + other.getZ()) * 0.5 + 0.5;
					double distSq = eye.distanceToSqr(aimX, aimY, aimZ);
					if (distSq > maxDistSq) continue;

					BlockState canonicalState = canonical.equals(pos) ? state : level.getBlockState(canonical);
					String blockId = BuiltInRegistries.BLOCK.getKey(canonicalState.getBlock()).toString();
					String name = displayName(entity, canonicalState, other != null);
					String key = dimension + ":" + canonical.getX() + "," + canonical.getY() + "," + canonical.getZ();
					entries.add(new ContainerEntry(key, blockId, kind, name, canonical, other, aimX, aimY, aimZ, Math.sqrt(distSq)));
				}
			}
		}

		entries.sort(Comparator.comparingDouble(ContainerEntry::distance).thenComparing(ContainerEntry::key));
		for (ContainerEntry entry : entries) {
			var obj = new JsonObject();
			obj.addProperty("key", entry.key());
			obj.addProperty("blockId", entry.blockId());
			obj.addProperty("kind", entry.kind());
			obj.addProperty("name", entry.name());
			obj.addProperty("dimension", dimension);
			obj.addProperty("x", entry.pos().getX());
			obj.addProperty("y", entry.pos().getY());
			obj.addProperty("z", entry.pos().getZ());
			obj.addProperty("aimX", round3(entry.aimX()));
			obj.addProperty("aimY", round3(entry.aimY()));
			obj.addProperty("aimZ", round3(entry.aimZ()));
			obj.addProperty("doubleChest", entry.otherPos() != null);
			if (entry.otherPos() != null) {
				obj.addProperty("otherX", entry.otherPos().getX());
				obj.addProperty("otherY", entry.otherPos().getY());
				obj.addProperty("otherZ", entry.otherPos().getZ());
			}
			obj.addProperty("distance", round2(entry.distance()));
			result.add(obj);
		}
		return result;
	}

	static JsonObject findPath(Minecraft client, int targetX, int targetY, int targetZ, Integer otherX, Integer otherY, Integer otherZ, int maxRange) {
		return findPath(client, targetX, targetY, targetZ, otherX, otherY, otherZ, maxRange, false);
	}

	static JsonObject findPath(Minecraft client, int targetX, int targetY, int targetZ, Integer otherX, Integer otherY, Integer otherZ, int maxRange, boolean exact) {
		var response = new JsonObject();
		ClientLevel level = client.level;
		LocalPlayer player = client.player;
		if (level == null || player == null) {
			response.addProperty("reachable", false);
			response.addProperty("reason", "Not connected to a world");
			return response;
		}
		BlockPos target = new BlockPos(targetX, targetY, targetZ);
		BlockPos other = otherX != null && otherY != null && otherZ != null ? new BlockPos(otherX, otherY, otherZ) : null;
		int range = Math.max(4, Math.min(56, maxRange));

		if (!exact) {
			// Check if already in reach with a comfortable, non-oblique line of sight.
			AimCandidate directAim = visibleAimPoint(level, player, player.getEyePosition(), target, other, true);
			if (directAim != null && directAim.horizDist() >= 1.4) {
				response.addProperty("reachable", true);
				response.add("waypoints", new JsonArray());
				var stand = new JsonObject();
				stand.addProperty("x", round3(player.getX()));
				stand.addProperty("y", round3(player.getY()));
				stand.addProperty("z", round3(player.getZ()));
				response.add("standPos", stand);
				response.add("aim", vecJson(directAim.point()));
				return response;
			}
		}

		BlockPos start = findStartStandPos(level, player);
		if (start == null) {
			response.addProperty("reachable", false);
			response.addProperty("reason", "Player is not standing on a walkable block");
			return response;
		}
		int maxDrop = dropLimit(player);
		if (exact && start.equals(target)) {
			response.addProperty("reachable", true);
			response.add("waypoints", new JsonArray());
			var stand = new JsonObject();
			stand.addProperty("x", start.getX() + 0.5);
			stand.addProperty("y", start.getY());
			stand.addProperty("z", start.getZ() + 0.5);
			response.add("standPos", stand);
			return response;
		}

		record Node(BlockPos pos, double g, double f) {}
		Map<BlockPos, Double> gScore = new HashMap<>();
		Map<BlockPos, BlockPos> cameFrom = new HashMap<>();
		Set<BlockPos> closed = new HashSet<>();
		PriorityQueue<Node> open = new PriorityQueue<>(Comparator.comparingDouble(Node::f));

		gScore.put(start, 0.0);
		open.add(new Node(start, 0.0, heuristic(start, target)));

		BlockPos goal = null;
		Vec3 goalAim = null;
		double bestGoalScore = Double.POSITIVE_INFINITY;
		int expanded = 0;
		int lowestY = start.getY();
		int fallEdges = 0;

		while (!open.isEmpty() && expanded < MAX_PATH_NODES) {
			Node current = open.poll();
			if (!closed.add(current.pos())) continue;
			expanded++;
			lowestY = Math.min(lowestY, current.pos().getY());

			if (exact) {
				if (current.pos().equals(target)) {
					goal = current.pos();
					break;
				}
			} else {
				Vec3 eyeAtNode = new Vec3(current.pos().getX() + 0.5, current.pos().getY() + player.getEyeHeight(), current.pos().getZ() + 0.5);
				AimCandidate aim = visibleAimPoint(level, player, eyeAtNode, target, other, true);
				if (aim == null && expanded > 120) aim = visibleAimPoint(level, player, eyeAtNode, target, other, false);
				if (aim != null) {
					double horiz = aim.horizDist();
					// Prefer standing ~1.8..3.4 blocks back and reasonably in front of the chest face.
					double distPenalty = horiz < 1.75 ? (1.75 - horiz) * 4.5 : (horiz > 3.5 ? (horiz - 3.5) * 2.0 : 0.0);
					double anglePenalty = aim.facingDot() < 0.7 ? (0.7 - aim.facingDot()) * 3.5 : 0.0;
					double score = current.g() + distPenalty + anglePenalty;
					if (score < bestGoalScore) {
						bestGoalScore = score;
						goal = current.pos();
						goalAim = aim.point();
					}
					if (distPenalty == 0.0 && anglePenalty <= 0.25) break;
				}
			}

			for (Step step : neighbors(level, current.pos(), start, range, maxDrop)) {
				BlockPos next = step.pos();
				if (step.fall() > 0) fallEdges++;
				if (closed.contains(next)) continue;
				double stepCost;
				if (step.fall() > 0) {
					// Falling is quicker than walking but less controlled; prefer shallow drops.
					double horiz = Math.hypot(next.getX() - current.pos().getX(), next.getZ() - current.pos().getZ());
					stepCost = horiz + 2.0 * step.fall();
				} else {
					stepCost = Math.sqrt(current.pos().distSqr(next));
					// Strongly prefer standing on the floor and looking up rather than jumping onto blocks/chests.
					if (next.getY() > current.pos().getY()) stepCost += 2.5;
				}
				// Gently prefer open tiles over hugging walls/chests so movement doesn't scrape obstacles.
				if (!exact || !next.equals(target)) stepCost += wallProximityPenalty(level, next);
				double tentative = current.g() + stepCost;
				if (tentative < gScore.getOrDefault(next, Double.POSITIVE_INFINITY)) {
					cameFrom.put(next, current.pos());
					gScore.put(next, tentative);
					open.add(new Node(next, tentative, tentative + heuristic(next, target)));
				}
			}
		}

		if (goal == null) {
			response.addProperty("reachable", false);
			response.addProperty("reason", "No safe walkable path to container");
			response.addProperty("searchExpanded", expanded);
			response.addProperty("searchLowestY", lowestY);
			response.addProperty("searchMaxDrop", maxDrop);
			response.addProperty("searchFallEdges", fallEdges);
			return response;
		}

		List<BlockPos> raw = new ArrayList<>();
		for (BlockPos cursor = goal; cursor != null && !cursor.equals(start); cursor = cameFrom.get(cursor)) {
			raw.add(cursor);
		}
		List<BlockPos> ordered = new ArrayList<>(raw.size());
		for (int i = raw.size() - 1; i >= 0; i--) ordered.add(raw.get(i));

		var waypoints = buildSmoothWaypoints(level, start, ordered);

		response.addProperty("reachable", true);
		response.add("waypoints", waypoints);
		var stand = new JsonObject();
		stand.addProperty("x", goal.getX() + 0.5);
		stand.addProperty("y", goal.getY());
		stand.addProperty("z", goal.getZ() + 0.5);
		response.add("standPos", stand);
		if (goalAim != null) response.add("aim", vecJson(goalAim));
		return response;
	}

	private static String containerKind(BlockEntity entity) {
		if (entity instanceof ShulkerBoxBlockEntity) return "shulker";
		if (entity instanceof ChestBlockEntity) return "chest";
		if (entity instanceof BarrelBlockEntity) return "barrel";
		if (entity instanceof EnderChestBlockEntity) return "ender_chest";
		return null;
	}

	private static String displayName(BlockEntity entity, BlockState state, boolean doubleChest) {
		if (entity instanceof Nameable nameable && nameable.hasCustomName()) {
			return nameable.getCustomName().getString();
		}
		if (doubleChest && entity instanceof ChestBlockEntity) return "Double " + state.getBlock().getName().getString();
		return state.getBlock().getName().getString();
	}

	private static int comparePos(BlockPos a, BlockPos b) {
		int c = Integer.compare(a.getX(), b.getX());
		if (c != 0) return c;
		c = Integer.compare(a.getY(), b.getY());
		if (c != 0) return c;
		return Integer.compare(a.getZ(), b.getZ());
	}

	private static BlockPos findStartStandPos(ClientLevel level, LocalPlayer player) {
		BlockPos base = BlockPos.containing(player.getX(), Math.floor(player.getY() + 0.05), player.getZ());
		if (isStandable(level, base)) return base;
		if (isStandable(level, base.above())) return base.above();
		if (isStandable(level, base.below())) return base.below();
		return base;
	}

	private record Step(BlockPos pos, int fall) {}

	// Mirrors BuildWalk.dropLimit: the deepest fall this player can survive right now.
	private static int dropLimit(LocalPlayer player) {
		if (player.getAbilities().invulnerable) return 24;
		double safe = player.getAttributeValue(Attributes.SAFE_FALL_DISTANCE);
		double multiplier = player.getAttributeValue(Attributes.FALL_DAMAGE_MULTIPLIER);
		int limit = 0;
		while (limit < 24 && BuildWalk.survivable(limit + 1, safe, multiplier, player.getHealth())) limit++;
		return limit;
	}

	private static List<Step> neighbors(ClientLevel level, BlockPos pos, BlockPos origin, int range, int maxDrop) {
		List<Step> result = new ArrayList<>(12);
		int[][] dirs = {
			{ 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 },
			{ 1, 1 }, { 1, -1 }, { -1, 1 }, { -1, -1 }
		};
		for (int[] dir : dirs) {
			int nx = pos.getX() + dir[0];
			int nz = pos.getZ() + dir[1];
			if (Math.abs(nx - origin.getX()) > range || Math.abs(nz - origin.getZ()) > range) continue;
			boolean diagonal = dir[0] != 0 && dir[1] != 0;
			if (diagonal) {
				// Prevent cutting corners through solid blocks.
				if (!isPassableBody(level, new BlockPos(pos.getX() + dir[0], pos.getY(), pos.getZ()))
					|| !isPassableBody(level, new BlockPos(pos.getX(), pos.getY(), pos.getZ() + dir[1]))) {
					continue;
				}
			}
			BlockPos flat = new BlockPos(nx, pos.getY(), nz);
			if (isStandable(level, flat)) {
				result.add(new Step(flat, 0));
				continue;
			}
			// Step up 1 block (cardinal only for clean natural movement)
			if (!diagonal && isPassable(level, pos.above(2))) {
				BlockPos up = flat.above();
				if (isStandable(level, up)) {
					result.add(new Step(up, 0));
					continue;
				}
			}
			// Step down 1 or 2 blocks
			if (!diagonal && isPassableBody(level, flat)) {
				BlockPos down1 = flat.below();
				if (isStandable(level, down1)) {
					result.add(new Step(down1, 0));
					continue;
				}
				BlockPos down2 = flat.below(2);
				if (isPassable(level, down1) && isStandable(level, down2)) {
					result.add(new Step(down2, 0));
				}
			}
			// Fall off the edge: drop through the adjacent column onto the first
			// standable floor within a survivable fall (mirrors BuildWalk's descent).
			if (!diagonal && isPassable(level, flat) && isPassable(level, flat.above())) {
				for (int depth = 1; depth <= maxDrop; depth++) {
					BlockPos land = flat.below(depth);
					// The first candidate floor wins; anything deeper is unreachable through it.
					if (!isPassableBody(level, land)) break;
					if (!isStandable(level, land)) continue;
					// The whole fall corridor plus headroom above the landing must stay open.
					boolean corridor = true;
					for (int height = 1; height <= depth + 1; height++) {
						if (!isPassable(level, land.above(height))) { corridor = false; break; }
					}
					if (!corridor) break;
					// A fall overshoots a little; keep the landing surroundings hazard-free.
					if (isHazard(level.getBlockState(land.north())) || isHazard(level.getBlockState(land.south()))
						|| isHazard(level.getBlockState(land.east())) || isHazard(level.getBlockState(land.west()))) break;
					result.add(new Step(land, depth));
					break;
				}
			}
		}
		return result;
	}

	private record SmoothPoint(double x, int y, double z, boolean jump) {}

	private static final double PLAYER_CLEARANCE = 0.38;

	private static JsonArray buildSmoothWaypoints(ClientLevel level, BlockPos start, List<BlockPos> ordered) {
		var result = new JsonArray();
		if (ordered.isEmpty()) return result;

		// Full path starting from start so string-pulling can smooth from the very first step.
		List<BlockPos> full = new ArrayList<>(ordered.size() + 1);
		full.add(start);
		full.addAll(ordered);

		// Step 1: Collision-verified any-angle string pulling (Theta*-style) on flat runs.
		List<SmoothPoint> pulled = new ArrayList<>();
		int anchorIdx = 0;
		while (anchorIdx < full.size() - 1) {
			BlockPos anchor = full.get(anchorIdx);
			BlockPos immediate = full.get(anchorIdx + 1);
			// Preserve height changes (jumps / step-downs) cleanly without cutting across elevations.
			if (immediate.getY() != anchor.getY()) {
				pulled.add(new SmoothPoint(immediate.getX() + 0.5, immediate.getY(), immediate.getZ() + 0.5, immediate.getY() > anchor.getY()));
				anchorIdx++;
				continue;
			}
			// Find farthest point on the same flat Y level with a guaranteed obstacle-free walk corridor.
			int bestIdx = anchorIdx + 1;
			for (int j = anchorIdx + 2; j < full.size(); j++) {
				BlockPos cand = full.get(j);
				if (cand.getY() != anchor.getY()) break;
				if (hasClearWalkLine(level, anchor.getX() + 0.5, anchor.getZ() + 0.5, cand.getX() + 0.5, cand.getZ() + 0.5, anchor.getY())) {
					bestIdx = j;
				}
			}
			BlockPos chosen = full.get(bestIdx);
			pulled.add(new SmoothPoint(chosen.getX() + 0.5, chosen.getY(), chosen.getZ() + 0.5, false));
			anchorIdx = bestIdx;
		}

		// Step 2: Add subtle, collision-verified human arcs on open flat segments (>= 3.0 blocks).
		List<SmoothPoint> curved = new ArrayList<>();
		double prevX = start.getX() + 0.5;
		int prevY = start.getY();
		double prevZ = start.getZ() + 0.5;
		var rng = ThreadLocalRandom.current();

		for (SmoothPoint pt : pulled) {
			double dx = pt.x() - prevX;
			double dz = pt.z() - prevZ;
			double len = Math.hypot(dx, dz);
			if (!pt.jump() && pt.y() == prevY && len >= 3.0) {
				double perpX = -dz / len;
				double perpZ = dx / len;
				double maxBow = Math.min(0.65, len * 0.12);
				double bow = (0.22 + rng.nextDouble() * 0.78) * maxBow * (rng.nextBoolean() ? 1.0 : -1.0);
				List<SmoothPoint> arc = tryCurveSegment(level, prevX, prevZ, pt.x(), pt.z(), prevY, perpX, perpZ, bow);
				if (arc == null) arc = tryCurveSegment(level, prevX, prevZ, pt.x(), pt.z(), prevY, perpX, perpZ, -bow * 0.65);
				if (arc != null) {
					curved.addAll(arc);
				} else {
					curved.add(pt);
				}
			} else {
				curved.add(pt);
			}
			prevX = pt.x();
			prevY = pt.y();
			prevZ = pt.z();
		}

		for (SmoothPoint pt : curved) {
			var wp = new JsonObject();
			wp.addProperty("x", round3(pt.x()));
			wp.addProperty("y", pt.y());
			wp.addProperty("z", round3(pt.z()));
			wp.addProperty("jump", pt.jump());
			result.add(wp);
		}
		return result;
	}

	private static List<SmoothPoint> tryCurveSegment(ClientLevel level, double ax, double az, double bx, double bz, int y, double perpX, double perpZ, double bow) {
		double ctrlX = (ax + bx) * 0.5 + perpX * bow;
		double ctrlZ = (az + bz) * 0.5 + perpZ * bow;
		double[] ts = { 0.30, 0.58, 0.82 };
		List<SmoothPoint> pts = new ArrayList<>(ts.length + 1);
		double lastX = ax, lastZ = az;
		for (double t : ts) {
			double mt = 1.0 - t;
			double qx = mt * mt * ax + 2.0 * mt * t * ctrlX + t * t * bx;
			double qz = mt * mt * az + 2.0 * mt * t * ctrlZ + t * t * bz;
			if (!hasClearWalkLine(level, lastX, lastZ, qx, qz, y)) return null;
			pts.add(new SmoothPoint(qx, y, qz, false));
			lastX = qx;
			lastZ = qz;
		}
		if (!hasClearWalkLine(level, lastX, lastZ, bx, bz, y)) return null;
		pts.add(new SmoothPoint(bx, y, bz, false));
		return pts;
	}

	private static boolean hasClearWalkLine(ClientLevel level, double ax, double az, double bx, double bz, int y) {
		double dx = bx - ax;
		double dz = bz - az;
		double dist = Math.hypot(dx, dz);
		int steps = Math.max(1, (int) Math.ceil(dist / 0.20));
		for (int i = 1; i <= steps; i++) {
			double t = (double) i / steps;
			double x = ax + dx * t;
			double z = az + dz * t;
			if (!isClearWalkPoint(level, x, y, z)) return false;
		}
		return true;
	}

	private static boolean isClearWalkPoint(ClientLevel level, double x, int y, double z) {
		BlockPos center = BlockPos.containing(x, y, z);
		BlockPos floor = center.below();
		if (!isSolidFloor(level, floor) || isHazard(level.getBlockState(floor))) return false;
		double[] offsets = { -PLAYER_CLEARANCE, PLAYER_CLEARANCE };
		for (double ox : offsets) {
			for (double oz : offsets) {
				BlockPos corner = BlockPos.containing(x + ox, y, z + oz);
				if (!isPassableBody(level, corner)) return false;
			}
		}
		return true;
	}

	private static boolean isStandable(ClientLevel level, BlockPos feet) {
		BlockPos floor = feet.below();
		if (!isSolidFloor(level, floor) || isHazard(level.getBlockState(floor))) return false;
		return isPassableBody(level, feet);
	}

	private static boolean isPassableBody(ClientLevel level, BlockPos feet) {
		return isPassable(level, feet) && isPassable(level, feet.above());
	}

	private static double wallProximityPenalty(ClientLevel level, BlockPos feet) {
		int blocked = 0;
		if (!isPassableBody(level, feet.north())) blocked++;
		if (!isPassableBody(level, feet.south())) blocked++;
		if (!isPassableBody(level, feet.east())) blocked++;
		if (!isPassableBody(level, feet.west())) blocked++;
		return blocked * 0.25;
	}

	private static boolean isPassable(ClientLevel level, BlockPos pos) {
		BlockState state = level.getBlockState(pos);
		if (isHazard(state)) return false;
		if (!state.getFluidState().isEmpty()) return false;
		return state.getCollisionShape(level, pos).isEmpty();
	}

	private static boolean isSolidFloor(ClientLevel level, BlockPos pos) {
		BlockState state = level.getBlockState(pos);
		return !state.getCollisionShape(level, pos).isEmpty();
	}

	private static boolean isHazard(BlockState state) {
		Block block = state.getBlock();
		return block == Blocks.LAVA || block == Blocks.FIRE || block == Blocks.SOUL_FIRE
			|| block == Blocks.CAMPFIRE || block == Blocks.SOUL_CAMPFIRE || block == Blocks.MAGMA_BLOCK
			|| block == Blocks.CACTUS || block == Blocks.SWEET_BERRY_BUSH || block == Blocks.POWDER_SNOW
			|| block == Blocks.WITHER_ROSE;
	}

	private record AimCandidate(Vec3 point, double horizDist, double facingDot) {}

	private static AimCandidate visibleAimPoint(ClientLevel level, LocalPlayer player, Vec3 eye, BlockPos target, BlockPos other, boolean requireGoodAngle) {
		List<BlockPos> candidates = other == null ? List.of(target) : List.of(target, other);
		// { ox, oy, oz, nx, ny, nz } — all points strictly INSIDE chest hitbox ([0.0625..0.9375] x [0.0..0.875] x [0.0625..0.9375])!
		double[][] faces = {
			{ 0.5, 0.45, 0.12, 0, 0, -1 },
			{ 0.5, 0.45, 0.88, 0, 0, 1 },
			{ 0.12, 0.45, 0.5, -1, 0, 0 },
			{ 0.88, 0.45, 0.5, 1, 0, 0 },
			{ 0.5, 0.80, 0.5, 0, 1, 0 },
			{ 0.5, 0.10, 0.5, 0, -1, 0 },
			{ 0.5, 0.25, 0.12, 0, 0, -1 },
			{ 0.5, 0.25, 0.88, 0, 0, 1 },
			{ 0.12, 0.25, 0.5, -1, 0, 0 },
			{ 0.88, 0.25, 0.5, 1, 0, 0 }
		};
		AimCandidate best = null;
		for (BlockPos blockPos : candidates) {
			for (double[] f : faces) {
				Vec3 point = new Vec3(blockPos.getX() + f[0], blockPos.getY() + f[1], blockPos.getZ() + f[2]);
				if (eye.distanceTo(point) > REACH_DISTANCE) continue;
				double vx = eye.x - point.x;
				double vy = eye.y - point.y;
				double vz = eye.z - point.z;
				double horiz = Math.hypot(vx, vz);
				double facingDot = 1.0;
				if (f[3] != 0 || f[5] != 0) {
					if (horiz < 0.01) continue;
					facingDot = (vx * f[3] + vz * f[5]) / horiz;
					if (facingDot <= 0.15) continue;
					if (requireGoodAngle && facingDot < MIN_SIDE_FACING_DOT) continue;
				} else if (f[4] != 0) {
					double len = Math.hypot(horiz, vy);
					facingDot = len < 0.01 ? 0 : (vy * f[4]) / len;
					if (facingDot <= 0.25) continue;
				}
				BlockHitResult hit = level.clip(new ClipContext(eye, point, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
				if (hit.getType() == HitResult.Type.BLOCK && (hit.getBlockPos().equals(target) || (other != null && hit.getBlockPos().equals(other)))) {
					if (best == null || facingDot > best.facingDot()) {
						best = new AimCandidate(point, horiz, facingDot);
					}
				}
			}
		}
		return best;
	}

	private static double heuristic(BlockPos a, BlockPos b) {
		double dx = a.getX() - b.getX();
		double dy = a.getY() - b.getY();
		double dz = a.getZ() - b.getZ();
		return Math.sqrt(dx * dx + dy * dy + dz * dz);
	}

	private static JsonObject vecJson(Vec3 vec) {
		var obj = new JsonObject();
		obj.addProperty("x", round3(vec.x));
		obj.addProperty("y", round3(vec.y));
		obj.addProperty("z", round3(vec.z));
		return obj;
	}

	private static double round2(double value) {
		return Math.round(value * 100.0) / 100.0;
	}

	private static double round3(double value) {
		return Math.round(value * 1000.0) / 1000.0;
	}
}
