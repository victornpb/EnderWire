# Auto build

This experimental client module targets Minecraft 26.3 and BuildPrint 0.4.0.
Use a disposable single-player world with commands enabled. Keep one BuildPrint
placement visible in the current dimension. Start near its lowest layer with
empty inventory slots and an empty offhand. Disable other movement and inventory
automation before starting.

* `/autobuild start` snapshots the visible placement and begins at the lowest
  incomplete layer. Stop and restart after moving the placement.
* `/autobuild status` reports the current layer, remaining queue and target.
* `/autobuild stop` releases controls and restores the selected hotbar slot.
  Placed blocks and inventory changes persist. Check chat for leftover supports.

Opening a menu pauses placement. The builder closes sign editors opened by its
placements with blank text. It requests missing items with `/give @s`, swaps
inventory slots, walks and jumps, and uses visible block faces. It can add
temporary dirt and attempts to mine its own supports at the end of each layer.
It leaves existing obstructions in place. A blocked target stops the run after
bounded retries. Inspect the coordinates and restart to rescan the world.

## Verification

From `src/mod` with JDK 25, run
`AGENT=1 ./gradlew checkBuildPalette -Pschematic="/path/to/farm.litematic"`.
On Windows PowerShell set `$env:AGENT='1'` and use `.\gradlew.bat`.
This checks Minecraft state parsing, item availability and repeater comparisons.
It does not simulate walking or placement.

For an in-game test, start with a clear site, observe the first layer, stop
mid-layer, and restart. Check BuildPrint's differences after completion, verify
support removal, and test the circuit. The builder ignores schematic air and
some transient properties. It does not copy block entity data, fill containers,
or verify farm output. The Victor Bonemeal Farm file includes a dispenser with
bone meal and a hopper with a redstone torch. Check both before testing output.
