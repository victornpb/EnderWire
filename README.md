[![Release version from HEAD (Post & Build)](https://github.com/victornpb/EnderWire/actions/workflows/release.yml/badge.svg)](https://github.com/victornpb/EnderWire/actions/workflows/release.yml)
[![(Re)Build release artifacts](https://github.com/victornpb/EnderWire/actions/workflows/_build.yml/badge.svg)](https://github.com/victornpb/EnderWire/actions/workflows/_build.yml)
[![Deploy Static Web UI (GitHub Pages)](https://github.com/victornpb/EnderWire/actions/workflows/pages.yml/badge.svg)](https://github.com/victornpb/EnderWire/actions/workflows/pages.yml)

# EnderWire

Remotely view and control your Minecraft client from a browser.

EnderWire lets you see your live game, read chat and player state, and control movement and inventory from a browser.

It combines a Fabric client mod, a Node.js/Bun gateway, and a Vue 3 web interface.

## DonutSMP support

For DonutSMP, EnderWire provides an auction-house browser, Auto Sell, Orders, and Market tools from your browser.

- Run Auto Sell with item selection, stack sizes, prices, taxes, auction capacity, timing, and optional order collection.
- Search and record Market listings for tracking prices.

## What you can do

- Watch your live Minecraft game from a browser with adjustable streaming quality.
- Play remotely with touch controls or a keyboard: move, look, jump, sneak, sprint, mine, attack, use items, and select hotbar slots.
- Read and send game chat and commands.
- Monitor player status, including health, hunger, armor, experience, position, hotbar, equipment, inventory, and scoreboard data.
- Manage inventory, open containers, craft items, equip gear, and interact with auction menus.
- Review recent chat and operational events.
- Give other people optional read-only access as guests.

The interface starts in view mode. Select **Enable controls** before sending input. **Stop all actions** disables controls and invalidates pending actions. **Lock** stops controls, revokes the browser session, closes sockets, and clears the session cookie.

The Minecraft client must remain connected and running. EnderWire can only read listings and game state that the client receives from the server. It does not provide a separate auction database. DonutSMP's published rules prohibit economy, farming, and PvP macros/scripts: https://rules.donutsmp.net/.

## Using the interface

### World

Use the movement and action buttons, or WASD, Space, Shift, and Ctrl. Keys 1-9 select the hotbar. Drag the preview to look. **Capture cursor** enables relative mouse looking, attack/mine, use/place, and mouse-wheel hotbar selection; Escape releases it. Menus must be closed before world input is accepted.

**Preview FPS** selects 1, 2, 5, 10, 15, or 20 frames per second. Actual delivery depends on the client, encoding, and network. Frames are limited to 960 pixels wide.

### Inventory and containers

Open **Inventory** and choose **Open inventory** to interact. **Interact** supports left/right click, split and place, drag distribution, Shift-click, double-click collection, hotbar swaps, and item dropping. **Inspect** provides explicit action buttons. Hovering shows item tooltips without moving the Minecraft cursor.

### Auto Sell

In **Auto Sell**, select **Add item to sell**, choose an item, then set stack size, price, tax basis, and auction-slot allocation. Sell settings control total capacity, spare-slot borrowing, item checks, timing, and the run limit. Auto Sell runs until inventory is exhausted by default; it can instead stop after a time limit (default 60 minutes) or a configured number of listings.

Auto Sell continues while the browser is closed, but Minecraft must remain running. **Stop auto sell**, global **Stop**, and **Lock** cancel the job. Gateway shutdown ends it; jobs do not resume automatically after a process restart.

### Orders

The **Orders** tab shows **Your Orders** and **New order**. Select a delivered order and choose **Collect delivered items**. In Sell settings, enable **Collect delivered orders when sellable inventory runs out** to replenish stock automatically.

### Market

In **Market**, enter an exact item name or registry type, choose a page limit, and optionally require a stack quantity. Search results can be sorted by unit price, total price, quantity, or timestamp. No listing is clicked or purchased. Stored observations and price history are kept in the gateway's `userdata/market` folder.

### Chat and guests

The Chat tab shows recent recorded chat and event messages. Chat and event filters affect display only; recording continues while the gateway and bridge are running.

Guest access is disabled by default. An owner can enable it in `config.json` or `enderwire/config.json`. Guest sessions are read-only, expire when the gateway restarts, and omit player XYZ coordinates from state. Game text and the live stream can still contain coordinates.

## Try it

### Requirements

- Minecraft Java 26.3.
- Fabric Loader 0.20.1 or newer.
- Fabric API 0.166.2+26.3 or newer.
- JDK 25 for building from source.
- Node.js 22.12+ for building from source. It is included in the precompiled package.

### Install

#### Method 1 - Precompiled

1. Download the JAR for your operating system (`windows`, `macos`, or `linux`) from the project's Releases page and put it inside the Minecraft instance's `mods` folder. The matching gateway bundle is included in the JAR.

   The matching server ZIP remains available for development and testing gateway updates. If it is placed beside the JAR, the mod uses that ZIP instead of the embedded bundle.

#### Method 2 - Build from source

Clone this repository, then run:

```shell
npm install
npm run build
npm run install-mod
```

The installer finds common Minecraft and launcher folders, asks before replacing existing EnderWire files, keeps backups, and can guide gateway configuration. The packaged mod extracts its gateway and bundled runtime beside the JAR into `enderwire/`.

On macOS, the installer checks OneClient clusters, Lunar Client Fabric profiles, and default instance locations for launchers such as Prism Launcher, Modrinth App, GDLauncher, and CurseForge. For a custom or unlisted instance, choose `C` and enter its exact mods folder. Select an instance running the Minecraft and Fabric versions listed above.

### Start

Launch Minecraft with the mod installed.

On first launch, set a password:

```
/enderwire password <new-password>
```

Open the address shown in game chat, usually `http://localhost:3000`. From another device on the same network, use `http://<computer-LAN-address>:3000`, then sign in with the password.

Useful commands:

- `/enderwire status` checks the gateway.
- `/enderwire version` shows the mod and bridge version.
- `/enderwire connections` shows active owner and guest connections.
- `/enderwire reload` rereads configuration and restarts the gateway.
- `/enderwire disconnect` stops the bridge listener and disconnects gateway instances.
- `/enderwire guest enable|disable|password <password>|clear` manages guest access.
- `/enderwire p2p enable|disable|status|rotate` manages optional WebRTC P2P remote access (off by default).
- `/enderwire host local` restricts access to the computer.
- `/enderwire host lan` allows LAN access.
- `/enderwire port <port>` changes the gateway port.
- `/enderwire update` updates the gateway while preserving settings and saved data.
- `/enderwire clear-cache` and `/enderwire clear-logs` clear one data folder.
- `/enderwire reset-userdata confirm` erases all gateway user data.

The app serves HTTP. Do not forward its port directly to the internet; use a private VPN or an HTTPS reverse proxy for access outside the local network.

## Learn more

- [Development guide](docs/development.md): development setup, project layout, architecture, testing, and releases.
- [Native bridge contract](docs/bridge.md): internal mod and gateway contract.
- [Gateway protocol](docs/protocol.md): HTTP and WebSocket protocol reference.
- [Remote P2P architecture](docs/p2p.md): room codes, WebTorrent tracker signaling, and WebRTC DataChannels.
- [Release checklist](docs/release-checklist.md): distribution preparation.

License: UNLICENSED. Author: Victor, https://github.com/victornpb.
