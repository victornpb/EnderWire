package com.victornpb.mcremote;

import java.util.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.StandardCopyOption;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.command.v2.ClientCommands;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.client.gui.screens.inventory.AbstractSignEditScreen;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

final class AutoBuild {
	private final BuildWalk walk = new BuildWalk();
	private final Deque<BlockPos> layer = new ArrayDeque<>();
	private final Deque<BlockPos> supports = new ArrayDeque<>();
	private final Map<BlockPos, Integer> failures = new HashMap<>();
	private Map<BlockPos, BlockState> plan;
	private Object player;
	private BlockPos temporary;
	private boolean accessScaffold;
	private Item requested;
	private int delay, ticks, originalSlot;
	private boolean mining, editingSign, repairSigns;
	private boolean repairFacing;
	private Path journal;
	private BlockPos aligned;
	private BlockHitResult lockedHit;
	private int settleTicks, missedTicks;
	private java.util.concurrent.CompletableFuture<Boolean> emptyDispenser;
	private String status = "Idle";
	private final List<BuildContents.Stack> stock = new ArrayList<>();
	private boolean stocking;
	private int openWait;

	void register() {
		ClientCommandRegistrationCallback.EVENT.register((dispatcher, registry) -> dispatcher.register(ClientCommands.literal("autobuild")
			.then(ClientCommands.literal("start").executes(context -> begin(context.getSource(), false, false))
				.then(ClientCommands.literal("only").executes(context -> begin(context.getSource(), false, true))))
			.then(ClientCommands.literal("stock").executes(context -> begin(context.getSource(), true, false))
				.then(ClientCommands.literal("only").executes(context -> begin(context.getSource(), true, true))))
			.then(ClientCommands.literal("status").executes(context -> {
				context.getSource().sendFeedback(Component.literal(status + (layer.isEmpty() ? "" : " Remaining here: " + layer.size() + ", next " + layer.peek().toShortString())));
				return 1;
			}))
			.then(ClientCommands.literal("repair-signs").executes(context -> {
				if (plan == null) return 0;
				repairSigns = true;
				context.getSource().sendFeedback(Component.literal("Replacing incorrectly oriented signs of the same material in this build."));
				return 1;
			}))
			.then(ClientCommands.literal("repair-facing").executes(context -> {
				if (plan == null) return 0;
				repairFacing = true;
				context.getSource().sendFeedback(Component.literal("Repairing reversed observers, pistons and empty dispensers."));
				return 1;
			}))
			.then(ClientCommands.literal("stop").executes(context -> {
				if (plan != null) finish(Minecraft.getInstance(), "Stopped.");
				return 1;
			}))));
		ClientTickEvents.END_CLIENT_TICK.register(client -> {
			if (plan == null) return;
			try {
				tick(client);
			} catch (RuntimeException error) {
				finish(client, "Build interrupted: " + error);
			}
		});
	}

	private int begin(net.fabricmc.fabric.api.client.command.v2.FabricClientCommandSource source, boolean loadItems, boolean only) {
		var client = Minecraft.getInstance();
		if (plan != null || !client.hasSingleplayerServer()) {
			source.sendFeedback(Component.literal("Start requires an idle builder in single-player."));
			return 0;
		}
		try {
			stock.clear();
			var snapshot = BuildPlan.read(client, loadItems ? stock : null, only);
			if (loadItems) {
				stock.removeIf(stack -> !client.level.getBlockState(stack.pos()).is(snapshot.get(stack.pos()).getBlock()));
				if (stock.isEmpty()) {
					message(client, "No placed containers with supported contents.");
					return 0;
				}
			}
			journal = client.getSingleplayerServer().getWorldPath(net.minecraft.world.level.storage.LevelResource.ROOT)
				.resolve("auto-build-supports-" + client.level.dimension().identifier().toString().replaceAll("[^a-z0-9._-]", "_") + ".txt");
			supports.clear();
			if (!loadItems && Files.exists(journal)) {
				for (String line : Files.readAllLines(journal)) {
					var parts = line.split(" ");
					var pos = new BlockPos(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]), Integer.parseInt(parts[2]));
					if (!client.level.hasChunkAt(pos))
						throw new IllegalStateException("Move closer to saved support " + pos.toShortString() + " and retry.");
					// A support can be removed before the journal is saved, or be lost
					// when the world rolls back to an earlier autosave.
					var state = client.level.getBlockState(pos);
					if (state.isAir()) continue;
					if (snapshot.containsKey(pos) || !(state.is(Blocks.DIRT) || state.is(Blocks.SCAFFOLDING))
						|| snapshot.keySet().stream().noneMatch(block -> block.distSqr(pos) <= 36))
						throw new IllegalStateException("Check saved support " + pos.toShortString() + " before resuming this placement.");
					supports.add(pos);
				}
				saveSupports();
			}
			player = client.player;
			originalSlot = client.player.getInventory().getSelectedSlot();
			plan = snapshot;
			stocking = loadItems;
			delay = 5;
			if (loadItems) message(client, "Checking " + stock.size() + " schematic container slots.");
			else message(client, "Loaded " + plan.size() + " blocks. Using /give for missing materials.");
			return 1;
		} catch (Exception | LinkageError error) {
			source.sendFeedback(Component.literal("Cannot load BuildPrint placement: " + error));
			return 0;
		}
	}

	private void message(Minecraft client, String text) {
		status = text;
		client.gui.hud.getChat().addClientSystemMessage(Component.literal("Auto build: " + text));
	}

	private void saveSupports() {
		try {
			if (supports.isEmpty()) Files.deleteIfExists(journal);
			else {
				var staged = Files.createTempFile(journal.getParent(), journal.getFileName().toString(), ".tmp");
				try {
					Files.write(staged, supports.stream().map(pos -> pos.getX() + " " + pos.getY() + " " + pos.getZ()).toList());
					try {
						Files.move(staged, journal, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
					} catch (AtomicMoveNotSupportedException error) {
						Files.move(staged, journal, StandardCopyOption.REPLACE_EXISTING);
					}
				} finally {
					Files.deleteIfExists(staged);
				}
			}
		} catch (java.io.IOException error) {
			throw new java.io.UncheckedIOException(error);
		}
	}

	private void finish(Minecraft client, String reason) {
		release(client);
		if (client.player == player) client.player.getInventory().setSelectedSlot(originalSlot);
		if (!supports.isEmpty()) reason += " Temporary dirt remaining: " + supports;
		plan = null;
		player = null;
		temporary = null;
		accessScaffold = false;
		editingSign = false;
		repairSigns = false;
		repairFacing = false;
		stocking = false;
		openWait = 0;
		stock.clear();
		requested = null;
		layer.clear();
		supports.clear();
		failures.clear();
		ticks = 0;
		message(client, reason);
	}

	private void release(Minecraft client) {
		aligned = null;
		lockedHit = null;
		settleTicks = missedTicks = 0;
		emptyDispenser = null;
		walk.stop(client);
		if (mining && client.gameMode != null && client.player != null) client.gameMode.stopDestroyBlock();
		mining = false;
	}

	private void tick(Minecraft client) {
		var p = client.player;
		var world = client.level;
		if (p == null || p != player || world == null || !p.isAlive() || !client.hasSingleplayerServer()) {
			finish(client, "Player or world changed.");
			return;
		}
		if (stocking && (openWait > 0 || client.gui.screen() == null)) {
			if (delay > 0) delay--;
			else stockContainer(client);
			return;
		}
		if (editingSign && client.gui.screen() instanceof AbstractSignEditScreen screen) {
			screen.onClose();
			editingSign = false;
		}
		if (client.gui.screen() != null || p.containerMenu != p.inventoryMenu || client.isPaused()) {
			release(client);
			return;
		}
		if (delay > 0) {
			delay--;
			return;
		}
		// Keep the approach direction through takeoff. Stopping to aim mid-jump
		// drops the player back into the gap they were climbing out of.
		if (!p.onGround() && walk.moving && !p.isInWater() && !p.getAbilities().flying
			&& !BuildWalk.scaffold(client, p.blockPosition()) && !BuildWalk.scaffold(client, p.blockPosition().below())) {
			client.options.keyJump.setDown(false);
			return;
		}
		editingSign = false;
		if (layer.isEmpty() && supports.isEmpty()) {
			// Recheck earlier layers after neighbor updates and server corrections.
			BlockPos pending = null;
			for (var entry : plan.entrySet()) {
				var pos = entry.getKey();
				if (!layer.isEmpty() && pos.getY() != layer.peek().getY()) break;
				var state = entry.getValue();
				if (BuildPlacement.matches(world.getBlockState(pos), state)) continue;
				// These are produced by the mechanism, sometimes by a later layer.
				if (BuildPlacement.generated(state) || state.is(Blocks.BUBBLE_COLUMN) && world.getBlockState(pos).is(Blocks.WATER)
					|| state.getBlock() != world.getBlockState(pos).getBlock() && BuildPlacement.placeable(world.getBlockState(pos), state)) {
					if (pending == null) pending = pos;
					continue;
				}
				layer.add(pos);
			}
			if (layer.isEmpty()) {
				if (pending != null) {
					finish(client, "Waiting for " + plan.get(pending) + " at " + pending.toShortString() + ". Check the mechanism and restart.");
					return;
				}
				finish(client, "Verified " + plan.size() + " block positions. Check container contents and sign text separately.");
				return;
			}
			BuildRows.order(layer, plan, p.blockPosition(), pos -> {
				for (var side : Direction.values()) {
					if (!world.getBlockState(pos.relative(side)).canBeReplaced()) return true;
				}
				return false;
			});
			message(client, "Building Y=" + layer.peek().getY());
		}
		boolean cleanup = layer.isEmpty();
		if (cleanup && !mining && ticks == 0 && supports.size() > 1) {
			// An outer support may hide the next one in placement order.
			var eye = p.getEyePosition();
			var best = supports.stream().filter(pos -> !BuildWalk.scaffold(client, pos) || !supports.contains(pos.above()))
				.findFirst().orElse(supports.peek());
			double cost = Double.POSITIVE_INFINITY;
			for (var support : supports) {
				var center = Vec3.atCenterOf(support);
				double distance = eye.distanceToSqr(center);
				if (distance >= cost || p.blockPosition().below().equals(support)
					|| BuildWalk.scaffold(client, support) && supports.contains(support.above())) continue;
				var hit = world.clip(new net.minecraft.world.level.ClipContext(eye, center,
					net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
				if (!hit.getBlockPos().equals(support)) continue;
				cost = distance;
				best = support;
			}
			supports.remove(best);
			supports.push(best);
		}
		var target = cleanup ? supports.peek() : layer.peek();
		var pos = temporary == null ? target : temporary;
		var desired = temporary == null ? plan.get(target) : (accessScaffold ? Blocks.SCAFFOLDING : Blocks.DIRT).defaultBlockState();
		var actual = world.getBlockState(pos);
		if (cleanup ? actual.isAir() : BuildPlacement.matches(actual, desired)
			|| actual.getBlock() != desired.getBlock() && BuildPlacement.placeable(actual, desired)
			|| desired.is(Blocks.BUBBLE_COLUMN) && actual.is(Blocks.WATER)) {
			boolean keepSneaking = !cleanup && temporary == null && !mining && client.options.keyShift.isDown();
			release(client);
			if (cleanup) {
				supports.remove();
				failures.remove(pos);
				saveSupports();
			}
			else if (temporary != null) {
				if (!supports.contains(pos)) {
					supports.push(pos);
					saveSupports();
				}
				temporary = null;
				accessScaffold = false;
			}
			else {
				layer.remove();
				failures.remove(pos);
			}
			if (keepSneaking && !layer.isEmpty() && pos.distSqr(layer.peek()) <= 2
				&& desired.getBlock() == plan.get(layer.peek()).getBlock()) client.options.keyShift.setDown(true);
			ticks = 0;
			return;
		}
		int attempt = failures.getOrDefault(target, 0);
		if (++ticks > 180 || attempt >= 10) {
			if (attempt >= 10) {
				finish(client, "Blocked at " + pos.toShortString() + " expecting " + (cleanup ? "air" : desired) + ", found " + actual);
				return;
			}
			defer(client, target);
			return;
		}
		boolean wrongSign = repairSigns && !cleanup && actual.getBlock() instanceof net.minecraft.world.level.block.SignBlock
			&& actual.getBlock().asItem() == desired.getBlock().asItem();
		boolean reversed = repairFacing && !cleanup && actual.getBlock() == desired.getBlock()
			&& (actual.is(Blocks.OBSERVER) || actual.is(Blocks.PISTON) || actual.is(Blocks.STICKY_PISTON) || actual.is(Blocks.DISPENSER))
			&& actual.getValue(BlockStateProperties.FACING) != desired.getValue(BlockStateProperties.FACING);
		if (reversed && actual.is(Blocks.DISPENSER)) {
			var server = client.getSingleplayerServer();
			var dimension = world.dimension();
			if (emptyDispenser == null) {
				emptyDispenser = server.submit(() -> server.getLevel(dimension).getBlockEntity(pos) instanceof net.minecraft.world.level.block.entity.DispenserBlockEntity dispenser && dispenser.isEmpty());
				return;
			}
			if (!emptyDispenser.isDone()) return;
			if (!emptyDispenser.join()) {
				finish(client, "Cannot repair occupied dispenser at " + pos.toShortString());
				return;
			}
		}
		if (cleanup || wrongSign || reversed) {
			if (p.blockPosition().below().equals(pos) || BuildWalk.scaffold(client, pos)
				&& p.blockPosition().getX() == pos.getX() && p.blockPosition().getZ() == pos.getZ()) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
			if (!wrongSign && !reversed && !actual.is(Blocks.DIRT) && !actual.is(Blocks.SCAFFOLDING)) {
				defer(client, target);
				return;
			}
			if (!equip(client, wrongSign ? Items.IRON_AXE : reversed ? Items.IRON_PICKAXE : Items.IRON_SHOVEL)) return;
			var center = actual.getShape(world, pos).bounds().getCenter().add(Vec3.atLowerCornerOf(pos));
			var sight = world.clip(new net.minecraft.world.level.ClipContext(p.getEyePosition(), center,
				net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
			if (sight.getType() == HitResult.Type.BLOCK && sight.getBlockPos().equals(pos)
				&& p.getEyePosition().distanceTo(sight.getLocation()) < p.blockInteractionRange()) {
				walk.stop(client);
				if (!walk.aim(client, center)) return;
				mining = mining ? client.gameMode.continueDestroyBlock(pos, sight.getDirection())
					: client.gameMode.startDestroyBlock(pos, sight.getDirection());
				if (mining) {
					p.swing(InteractionHand.MAIN_HAND, p.getMainHandItem().getAttackAnimation(), false);
					return;
				}
			}
			if (!walk.approach(client, pos, attempt)) defer(client, target);
			return;
		}
		boolean same = actual.getBlock() == desired.getBlock();
		boolean fill = same && desired.hasProperty(BlockStateProperties.WATERLOGGED)
			&& desired.getValue(BlockStateProperties.WATERLOGGED) && !actual.getValue(BlockStateProperties.WATERLOGGED);
		boolean adjust = same && BuildPlacement.placeable(actual, desired) && (fill || desired.is(Blocks.REPEATER)
			|| desired.is(Blocks.COMPARATOR) || desired.is(Blocks.NOTE_BLOCK) || desired.hasProperty(BlockStateProperties.OPEN));
		if (!actual.canBeReplaced() && !adjust) {
			defer(client, target);
			return;
		}
		var item = fill ? Items.WATER_BUCKET : BuildPlacement.material(desired);
		if (item == Items.AIR) {
			defer(client, target);
			return;
		}
		boolean onScaffold = BuildWalk.scaffold(client, p.blockPosition()) || BuildWalk.scaffold(client, p.blockPosition().below());
		boolean sneak = !onScaffold && (fill || !adjust && !desired.is(Blocks.CHEST) && !desired.is(Blocks.SCAFFOLDING));
		var eye = p.position().add(0, p.getEyeHeight(sneak ? net.minecraft.world.entity.Pose.CROUCHING : net.minecraft.world.entity.Pose.STANDING), 0);
		var candidate = lockedHit;
		if (!adjust && candidate == null && walk.settling(client)) {
			if (!walk.approach(client, pos, attempt, desired)) defer(client, target);
			return;
		}
		if (!adjust && candidate == null) candidate = BuildPlacement.find(client, pos, desired, eye);
		if (candidate == null && !adjust) {
			boolean anchored = false;
			for (var side : Direction.values()) {
				if (!world.getBlockState(pos.relative(side)).canBeReplaced()) {
					anchored = true;
					break;
				}
			}
			boolean wall = desired.getBlock() instanceof net.minecraft.world.level.block.WallTorchBlock
				|| desired.is(Blocks.REDSTONE_WALL_TORCH) || desired.getBlock() instanceof net.minecraft.world.level.block.WallSignBlock
				|| desired.is(Blocks.LADDER);
			if (wall && !desired.canSurvive(world, pos)) {
				defer(client, target);
				return;
			}
			if (anchored && walk.approach(client, pos, attempt, desired)) return;
			// Walk to the work area before selecting a column.
			if (p.position().distanceToSqr(Vec3.atBottomCenterOf(pos)) > 36 && walk.approach(client, pos, attempt)) return;
			if (temporary == null && pos.getY() > p.blockPosition().getY() + 1) {
				var next = scaffoldStep(client, pos);
				if (next != null) {
					temporary = next;
					accessScaffold = true;
					release(client);
					return;
				}
			}
			if (!wall && temporary == null && !anchored && world.getBlockState(pos.below()).isAir() && !plan.containsKey(pos.below())) {
				var base = pos.below();
				while (base.getY() > pos.getY() - 5 && world.getBlockState(base.below()).isAir() && !plan.containsKey(base.below())) base = base.below();
				if (!world.getBlockState(base.below()).canBeReplaced()) {
					temporary = base;
					accessScaffold = false;
					release(client);
					return;
				}
			}
			defer(client, target);
			return;
		}
		Vec3 aim = adjust ? world.getBlockState(pos).getShape(world, pos).bounds().getCenter().add(Vec3.atLowerCornerOf(pos)) : candidate.getLocation();
		if (adjust) {
			var ray = world.clip(new net.minecraft.world.level.ClipContext(p.getEyePosition(), aim,
				net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
			if (!ray.getBlockPos().equals(pos) || p.getEyePosition().distanceTo(aim) > p.blockInteractionRange()) {
				if (!walk.approach(client, pos, attempt)) defer(client, target);
				return;
			}
		}
		if (!equip(client, item)) return;
		walk.hold(client, sneak);
		lockedHit = candidate;
		// The player's eye interpolates between poses. Keep the same face while
		// braking and never chase a different exposed sliver on each frame.
		if (p.isShiftKeyDown() != sneak || p.getDeltaMovement().horizontalDistanceSqr() > .001 || ++settleTicks < 3) return;
		if (!walk.aim(client, aim)) {
			aligned = null;
			return;
		}
		// The server processes the look packet on the following client tick.
		if (!pos.equals(aligned)) {
			aligned = pos;
			return;
		}
		if (!(client.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK
			|| !hit.getBlockPos().equals(adjust ? pos : candidate.getBlockPos())
			|| !adjust && (hit.getDirection() != candidate.getDirection() || hit.getLocation().distanceTo(candidate.getLocation()) > .08)) {
			if (++missedTicks >= 4) {
				release(client);
				if (!walk.approach(client, pos, attempt + 1, adjust ? null : desired)) defer(client, target);
			}
			return;
		}
		if (!adjust && item instanceof net.minecraft.world.item.BlockItem) {
			var context = new net.minecraft.world.item.context.BlockPlaceContext(p, InteractionHand.MAIN_HAND, p.getMainHandItem(), hit);
			if (!BuildPlacement.predictsAt(context, pos, desired)) {
				defer(client, target);
				return;
			}
		}
		var result = item == Items.WATER_BUCKET || item == Items.LAVA_BUCKET
			? client.gameMode.useItem(p, InteractionHand.MAIN_HAND)
			: client.gameMode.useItemOn(p, InteractionHand.MAIN_HAND, hit);
		lockedHit = null;
		aligned = null;
		settleTicks = missedTicks = 0;
		if (result.consumesAction()) {
			editingSign = desired.getBlock() instanceof net.minecraft.world.level.block.SignBlock;
			p.swing(InteractionHand.MAIN_HAND, p.getMainHandItem().getInteractAnimation(), false);
			if (temporary != null && world.getBlockState(pos).is(desired.getBlock()) && !supports.contains(pos)) {
				supports.push(pos);
				saveSupports();
			}
		}
		if (temporary == null && !adjust || !result.consumesAction()) failures.merge(target, 1, Integer::sum);
		delay = 5;
	}

	private void stockContainer(Minecraft client) {
		if (stock.isEmpty()) {
			finish(client, "Finished checking schematic container slots.");
			return;
		}
		var p = client.player;
		var entry = stock.getFirst();
		var pos = entry.pos();
		var menu = p.containerMenu;
		if (++ticks > 320 || !client.level.getBlockState(pos).is(plan.get(pos).getBlock())) {
			finish(client, "Check container access at " + pos.toShortString());
			return;
		}
		if (openWait > 0) {
			if (menu == p.inventoryMenu) {
				if (--openWait == 0) finish(client, "Container did not open at " + pos.toShortString());
				return;
			}
			boolean hopper = plan.get(pos).is(Blocks.HOPPER);
			if (!(hopper ? menu instanceof net.minecraft.world.inventory.HopperMenu : menu instanceof net.minecraft.world.inventory.DispenserMenu)
				|| !menu.getCarried().isEmpty()) {
				finish(client, "Unexpected container or cursor item.");
				return;
			}
			var existing = menu.getSlot(entry.slot()).getItem();
			if (!existing.isEmpty() && (!existing.is(entry.item()) || existing.getCount() != entry.count())) {
				finish(client, "Occupied slot at " + pos.toShortString() + " left unchanged.");
				return;
			}
			if (existing.isEmpty()) {
				var source = menu.slots.stream().filter(slot -> slot.container == p.getInventory() && slot.getItem().is(entry.item())
					&& slot.getItem().getCount() >= entry.count() && net.minecraft.world.item.ItemStack.isSameItemSameComponents(
						slot.getItem(), entry.item().getDefaultInstance())).findFirst();
				if (source.isEmpty()) {
					p.closeContainer();
					openWait = 0;
					if (requested != null || p.getInventory().getFreeSlot() < 0) {
						finish(client, "Need a free slot and " + entry.count() + " " + entry.item());
						return;
					}
					requested = entry.item();
					p.connection.sendCommand("give @s " + BuiltInRegistries.ITEM.getKey(requested) + " " + entry.count());
					delay = 20;
					return;
				}
				int from = source.get().index;
				int available = source.get().getItem().getCount();
				client.gameMode.handleContainerInput(menu.containerId, from, 0, ContainerInput.PICKUP, p);
				if (available == entry.count()) client.gameMode.handleContainerInput(menu.containerId, entry.slot(), 0, ContainerInput.PICKUP, p);
				else {
					for (int i = 0; i < entry.count(); i++)
						client.gameMode.handleContainerInput(menu.containerId, entry.slot(), 1, ContainerInput.PICKUP, p);
					client.gameMode.handleContainerInput(menu.containerId, from, 0, ContainerInput.PICKUP, p);
				}
			}
			p.closeContainer();
			stock.removeFirst();
			requested = null;
			ticks = openWait = 0;
			delay = 6;
			return;
		}
		var center = Vec3.atCenterOf(pos);
		var sight = client.level.clip(new net.minecraft.world.level.ClipContext(p.getEyePosition(), center,
			net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.NONE, p));
		if (!sight.getBlockPos().equals(pos) || p.getEyePosition().distanceTo(center) > p.blockInteractionRange()) {
			walk.approach(client, pos, ticks / 60);
			return;
		}
		walk.stop(client);
		if (!walk.aim(client, center) || p.isShiftKeyDown()) return;
		if (!(client.hitResult instanceof BlockHitResult hit) || !hit.getBlockPos().equals(pos) || hit.getType() != HitResult.Type.BLOCK) return;
		client.gameMode.useItemOn(p, InteractionHand.MAIN_HAND, hit);
		openWait = 30;
		delay = 6;
	}

	private BlockPos scaffoldStep(Minecraft client, BlockPos target) {
		var world = client.level;
		var floor = client.player.blockPosition();
		var scaffold = Blocks.SCAFFOLDING.defaultBlockState();
		var eye = client.player.position().add(0, client.player.getEyeHeight(net.minecraft.world.entity.Pose.STANDING), 0);
		BlockPos best = null;
		double bestScore = Double.MAX_VALUE;
		for (int dx = -3; dx <= 3; dx++) {
			for (int dz = -3; dz <= 3; dz++) {
				if (dx * dx + dz * dz == 0 || dx * dx + dz * dz > 10) continue;
				var landing = target.offset(dx, 0, dz);
				if (!world.hasChunkAt(landing) || !world.getBlockState(landing.above()).isAir() || !world.getBlockState(landing.above(2)).isAir()) continue;
				var next = landing;
				while (next.getY() >= Math.max(world.getMinY() + 1, floor.getY() - 5)
					&& world.getBlockState(next).isAir() && !plan.containsKey(next)) {
					var below = next.below();
					boolean existing = supports.contains(below) && BuildWalk.scaffold(client, below);
					if (existing || world.getBlockState(below).isCollisionShapeFullBlock(world, below)) {
						double score = floor.distSqr(next) * .5 + dx * dx + dz * dz - (existing ? 12 : 0);
						if (score < bestScore && !next.equals(floor) && BuildPlacement.find(client, next, scaffold, eye) != null) {
							best = next;
							bestScore = score;
						}
						break;
					}
					next = below;
				}
			}
		}
		return best;
	}

	private void defer(Minecraft client, BlockPos target) {
		release(client);
		failures.merge(target, 1, Integer::sum);
		if (!layer.isEmpty()) layer.addLast(layer.removeFirst());
		temporary = null;
		accessScaffold = false;
		ticks = 0;
	}

	private boolean equip(Minecraft client, Item item) {
		var p = client.player;
		var inventory = p.getInventory();
		if (p.getMainHandItem().is(item)) {
			requested = null;
			return true;
		}
		release(client);
		for (int slot = 0; slot < 36; slot++) {
			if (!inventory.getItem(slot).is(item)) continue;
			if (slot < 9) inventory.setSelectedSlot(slot);
			else client.gameMode.handleContainerInput(p.inventoryMenu.containerId, slot, inventory.getSelectedSlot(), ContainerInput.SWAP, p);
			requested = null;
			delay = 3;
			return false;
		}
		if (requested == item || inventory.getFreeSlot() < 0) {
			finish(client, "Need " + item + ". Check inventory space and /give permission.");
			return false;
		}
		requested = item;
		long count = item == Items.DIRT || item == Items.SCAFFOLDING ? 16 : plan.entrySet().stream()
			.filter(entry -> entry.getValue().getBlock().asItem() == item && !BuildPlacement.matches(client.level.getBlockState(entry.getKey()), entry.getValue()))
			.limit(item.getDefaultMaxStackSize()).count();
		p.connection.sendCommand("give @s " + BuiltInRegistries.ITEM.getKey(item) + " " + Math.max(1, count));
		delay = 20;
		return false;
	}
}
