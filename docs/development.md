# EnderWire development guide

## Development setup

Run commands with `AGENT=1` in the environment:

```powershell
$env:AGENT = '1'
npm install
npm run setup
```

Setup creates a private root `config.json` with a generated password for source development. Set `minecraftDir` to the active Minecraft game directory. Source development uses the root configuration and `.temp/userdata/`.

## Development commands

```powershell
$env:AGENT = '1'
npm run dev
npm test
npm run build
```

`npm run dev` starts the API with Vite middleware and frontend hot reload. Restart it manually after API changes. `npm test` runs API checks, compiles the frontend and mod, and runs Playwright mobile tests. Install Playwright's Chromium if needed with `npx playwright install chromium`.

`npm run build` creates `release/` with the mod JAR, server ZIP, and an end-user install README. The project is not an npm library.

## Update and restart OneClient on macOS

Build the gateway bundle and Mac mod. Add `npm run build:app` first when the
frontend changed:

```sh
npm run build:server
ENDERWIRE_PLATFORM=macos npm run build:mod
```

Download the OneClient 2.16.0 arm64 CLI once to `/tmp` (might be already there):

```sh
curl -fL 'https://github.com/Polyfrost/OneLauncher/releases/download/oneclient-2.16.0/oneclient-cli-darwin-aarch64' -o /tmp/oneclient-cli-darwin-aarch64
shasum -a 256 /tmp/oneclient-cli-darwin-aarch64
chmod 700 /tmp/oneclient-cli-darwin-aarch64
```

Stop Minecraft, back up the active OneClient JAR target, replace it, then
launch directly into Bot testing:

```sh
CLI=/tmp/oneclient-cli-darwin-aarch64
"$CLI" cluster "26.3 Fabric" stop
VERSION=$(node -p 'require("./package.json").version')
MODS="$HOME/Library/Application Support/Polyfrost/OneClient/clusters/26.3 Fabric/mods"
LINK="$MODS/enderwire-v$VERSION-macos.jar"
TARGET="$(readlink "$LINK")"
BACKUP="$MODS/.enderwire-installer-backups/$(date +%Y%m%d-%H%M%S)"
JAR="release/enderwire-v$VERSION-macos.jar"
mkdir -p "$BACKUP"
cp -p "$TARGET" "$BACKUP/"
cp "$JAR" "$TARGET.new"
mv -f "$TARGET.new" "$TARGET"
"$CLI" cluster "26.3 Fabric" config set game-args '--quickPlaySingleplayer "Bot testing"'
"$CLI" cluster "26.3 Fabric" launch --detach
"$CLI" cluster "26.3 Fabric" config unset game-args
```

`cluster launch --detach` starts Minecraft in Bot testing. Restore the prior
`game-args` value instead of unsetting it if the cluster had one.

Do not delete userdata inside mods/enderwire/

## Project layout

- `src/mod/`: Fabric client mod and local HTTP bridge.
- `src/server/api/`: authenticated gateway and production static server.
- `src/server/app/`: Vue 3 interface and browser client.
- `src/server/shared/`: shared price, stack, market, and async helpers.
- `tests/`: API and browser checks using simulated game state.
- `.scripts/`: setup, build, bundling, and installation tools.
- `.temp/`: ignored build staging, runtime cache, and source-run user data.
- `release/`: versioned bundled mod JAR, optional server ZIP, and install README.

The pre-commit hook increments the root package patch version and stages `package.json` and `package-lock.json`. No commit is created by setup.

## Architecture

The Fabric jar is a native Minecraft adapter for state, icons and frames, container inputs, commands, registered key bindings, transport, lifecycle cleanup, and request validation. Node owns feature workflows, desktop gesture planning, auction rules, pacing, scheduling, and job lifecycle. The browser owns presentation.

The versioned [native bridge contract](bridge.md) exposes capabilities and reusable snapshot guards. The [gateway protocol](protocol.md) documents HTTP and WebSocket endpoints, state, actions, and binary frames. Add features in `src/server/api`, `src/server/shared`, and `src/server/app` using this boundary. Add a new native operation only when Minecraft API access cannot be composed from existing primitives.

## Release preparation

See the [release checklist](release-checklist.md) before distributing the project. Keep `private: true` and `license: UNLICENSED` until the owner chooses a distribution license and repository visibility policy.
