# Auto build

[Debug snapshots, path probes and stepping](auto-build-debug.md)

This experimental client module targets Minecraft 26.3 and BuildPrint 0.4.0.
Use a disposable single-player world with commands enabled. Keep one BuildPrint
placement visible in the current dimension. Start near its lowest layer with
empty inventory slots and an empty offhand. Disable other movement and inventory
automation before starting.

* `/autobuild start` snapshots the visible placement and begins at the lowest
  incomplete layer. Stop and restart after moving the placement.
  Use `/autobuild start only` to select the sole placement in the dimension
  even if BuildPrint has hidden the preview for performance. The same option
  is available with `/autobuild stock only`.
* `/autobuild status` reports the current layer, remaining queue and target.
* `/autobuild skip-water` and `/autobuild skip-lava` show the current settings.
  Both default to `true`. Append `false` to allow placement of that fluid, or
  `true` to skip it. The settings persist in `config/enderwire-autobuild.json`.
  Skipping water also skips bubble columns and filling waterlogged blocks.
  The builder still places the solid parts of those blocks. The final
  verification count excludes skipped fluid positions.
* `/autobuild stop` releases controls and restores the selected hotbar slot.
  Placed blocks and inventory changes persist. Check chat for leftover supports.
* `/autobuild reset` discards the saved support journal, for example after
  changing the schematic so a restart refuses to resume. The physical support
  blocks stay in the world; remove them yourself if needed.
* `/autobuild repair-signs` during a run allows replacement of incorrectly
  oriented signs made of the expected material. This discards their text.
* `/autobuild repair-facing` during a run allows mining and replacement of
  reversed observers, pistons and empty dispensers.
* `/autobuild stock` starts a separate pass while idle. It reads plain item
  stacks from placed hoppers, dispensers and droppers. It opens each reachable
  container and checks the requested slot before moving items. Occupied slots
  with conflicting contents stop the pass. Running it again may resupply items
  that the mechanism already consumed.

Opening a menu pauses placement. The builder closes sign editors opened by its
placements with blank text. It requests missing items with `/give @s`, swaps
inventory slots, walks and jumps, and uses visible block faces. It can add
temporary dirt beneath unsupported blocks and scaffolding columns to reach
higher work. It prefers reachable positions near the target's height, including
the surface already built, and cleans up its own supports at the end of each layer.
It saves those positions in the world's dimension-specific
`auto-build-supports-*.txt` file for recovery on the next run.
It leaves existing obstructions in place. A blocked target stops the run after
bounded retries. Inspect the coordinates and restart to rescan the world.

## Verification

From `src/mod` with JDK 25, run
`AGENT=1 ./gradlew checkBuildPalette -Pschematic="/path/to/farm.litematic"`.
On Windows PowerShell set `$env:AGENT='1'` and use `.\gradlew.bat`.
The path can also be a directory of Litematica files. This checks Minecraft
state parsing, material classification, row traversal and repeater comparisons.
It does not simulate walking or placement.

For an in-game test, start with a clear site, observe the first layer, stop
mid-layer, and restart. Check BuildPrint's differences after completion, verify
support removal, and test the circuit. The builder ignores schematic air and
some transient properties. It does not copy arbitrary block entity data,
ignite fires, force crops to grow or verify farm output. Inspect any unresolved
generated states, such as piston heads or flowing water, after the run.
