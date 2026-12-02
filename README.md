# Remote Minecraft controls

A Fabric 26.3 client mod, a Node.js/Bun HTTP gateway, and a Vue 3 mobile interface. Product name, tagline, slug, and version are defined in `package.json`.

The jar is a native Minecraft adapter: state, icons/frames, container inputs, commands and registered key bindings. Node owns feature behavior, desktop gesture planning, auction rules and action pacing. The versioned [bridge API](docs/bridge.md) exposes capabilities and reusable snapshot guards. Features built from these operations require only Node/frontend updates. New Minecraft primitives or game API changes can still require a jar update.

Features:

- Live player and server chat, with the last 200 messages kept in memory.
- Send chat and commands through the logged-in client's normal methods.
- Read health, hunger, experience, position, hotbar, equipment, and inventory.
- A collapsible HUD between the main pane and chat shows the equipped hotbar slot, offhand, health, hunger, armor, absorption, XP progress, air and active player states/effects using vanilla sprites.
- The inventory upper section uses native armor, offhand, crafting-grid and result-slot positions.
- Read the server's sidebar scoreboard, including its displayed money and shards.
- Open and close the pause menu. Multiplayer servers continue running while that menu is open.
- Select any hotbar slot, move with WASD/touch controls, jump, sneak, sprint, look, mine/attack, and use/place items.
- View a binary JPEG game stream at an adjustable target of 1-20 FPS while the World tab is open.
- Capture the browser cursor for relative mouse looking, attack/use, and hotbar wheel selection; Escape releases it.
- Automatically display newly opened containers, with item icons and hover tooltips including auction listings.
- Interact mode performs slot clicks, drag distribution, split stacks, shift click, double click, hotbar swap and drop keys through the client's inventory methods without moving the game cursor.
- State, chat and actions use a persistent WebSocket. Game previews use a separate WebSocket path on the same port.
- Finite scripting sequences, expected-item checks, cancellation, and an emergency stop.
- A Sell tab lists matching hotbar stacks first, refills empty slots, and waits for purchase notifications when the auction house is full.

The mod must run inside a connected Minecraft client. It cannot read auction listings that the server has not sent to that client. It does not provide a separate auction database or automatic market scanning.

## Requirements

- Minecraft Java 26.3, Fabric Loader 0.20.1+, Fabric API 0.166.2+26.3.
- JDK 25. The build locates the installed OneClient Microsoft JDK on Windows; otherwise set `JAVA_HOME`.
- Node.js 22.12+ or Bun 1.3+. Gradle downloads its pinned distribution on the first build.

## Setup

Run commands with `AGENT=1` in the environment. PowerShell:

```powershell
$env:AGENT = '1'
npm install
npm run setup
npm run build
```

macOS/Linux:

```sh
AGENT=1 npm install
AGENT=1 npm run setup
AGENT=1 npm run build
```

Setup creates a private `.env` with a plaintext password. Set `MC_GAME_DIR` to the **active game directory**, not the launcher profile's backing directory. For this OneClient installation that is `C:/Users/victo/AppData/Roaming/Polyfrost/OneClient/.minecraft`. Set `MC_MODS_DIR` to the active profile's mods directory: `C:/Users/victo/AppData/Roaming/Polyfrost/OneClient/.minecraft/mods/26.3 Fabric`. OneClient makes this a junction to the profile's backing mods directory. Set `JAVA_HOME` if the build does not locate JDK 25.

Close Minecraft before replacing an installed jar on Windows, then install the current build:

```powershell
$env:AGENT = '1'
npm run install:mod
```

This copies the current jar directly into `MC_MODS_DIR` and renames older versions with a disabled extension to prevent duplicate mod IDs. If Minecraft locks the old jar, the installer preserves the current installation and leaves the new file with a `.jar.pending` extension in that same mods directory. Close the game and rerun the command to activate it. `npm run install:mod -- --prepare` prepares only the pending update. Hotwire can also load a built jar through its local-jar update flow; live-load compatibility must be checked in the actual client.

The mod creates `config/mcremote.json` under the active game directory. This contains a separate bridge token and a loopback port, default `25576`. Keep this file private. The gateway reads it locally; the browser receives only the separate `.env` password.

## Run

```powershell
$env:AGENT = '1'
npm start
```

`npm start` builds both projects and starts the production gateway. After a build, `node --env-file=.env api/server.js` starts it directly. Bun can run the same server with `bun --env-file=.env api/server.js`.

`npm run dev` starts the API with watch mode and Vite middleware on the same port. `npm test` runs API and script checks, compiles the frontend and mod, and runs Playwright mobile tests. Install Playwright's Chromium if it is missing with `npx playwright install chromium`.

Open `http://localhost:3000` on the computer, or `http://<computer-LAN-address>:3000` on a phone on the same network. Enter the password `foobar` (configured as `PASSWORD` in `.env`). Setup defaults to `HOST=0.0.0.0` for LAN access; set it to `127.0.0.1` for computer-only access. Network/firewall access depends on your machine's settings. For access outside your network, use a private VPN or an HTTPS reverse proxy; the app itself serves HTTP. Do not forward its HTTP port directly to the internet.

The interface starts in view mode. Choose **Enable controls** explicitly. **Stop all actions** disables controls and invalidates pending actions; an action already dispatched to the Minecraft server cannot be recalled. Reconnecting to the game or changing worlds disables controls again.

Signing in creates a browser session in an HttpOnly, SameSite=Strict cookie. Refreshing restores the connection automatically without storing the password in browser storage. Sessions last up to 30 days and survive gateway restarts through the private `.local/sessions.json` store. Changing the gateway password invalidates saved sessions. **Lock** stops controls, revokes the browser session, closes its sockets, and clears the cookie. A refresh does not resume scripts or held inputs.

The hotbar stays between the main view and the selected chat dock and equips slots 1-9. Its selected-slot frame follows the client's equipped slot; inventory and container hotbar slots also mark that slot independently of inspector selection. The HUD shows the offhand item, hearts, hunger, armor, absorption, XP level/progress and active states/effects. Air appears while underwater or recovering air. The main view and chat scroll independently in reserved panes.

In **World**, hold the movement or action buttons, or use WASD, Space, Shift, and Ctrl. Keys 1-9 select the hotbar. Drag the game preview to look, or use the look buttons. Choose **Capture cursor** for relative mouse looking, left-button attack/mine, right-button use/place, and wheel hotbar selection. Escape releases capture and held inputs. Opening a game menu, hiding the preview, leaving World, window blur, and hiding the browser tab also release capture. Attack/mine and use/place press the client's configured input bindings, with normal client cooldowns and targeting. Menus must be closed before world input is accepted.

**Preview FPS** selects a target of 1, 2, 5, 10, 15, or 20 frames per second; the selection is saved in browser storage. Capture runs on the client tick schedule independently of state updates. Actual delivery depends on client performance, encoding time, and network capacity. Screenshots remain at most 960 pixels wide. Frames use binary JPEG payloads from the mod to the browser, where Blob URLs display them without base64 conversion. Slow consumers drop frames and retain the latest image. Multiple viewers share capture at the highest requested rate, and each viewer is limited to its chosen rate.

Held inputs are renewed every 150 ms with a 350 ms lease. The mod accepts at most 500 ms per lease and releases remote keys when a lease expires, a menu opens, controls are disabled, or the player session changes. Browser pointer release, window blur, hidden tabs, and leaving the World view send release updates. Input updates have controller IDs and monotonically increasing sequence numbers to reject delayed requests.

## Interactions and scripts

Open **Inventory** to read items and choose **Open inventory** to interact. Newly opened inventories and containers bring their view to the front. **Close inventory**, **Close container**, or Escape closes the native menu; Minecraft handles any item carried on the cursor. Hover or focus an item to see its full tooltip without selecting it.

The inventory upper section mirrors the native menu: helmet, chestplate, leggings and boots in a vertical column, offhand at the bottom of the player area, a 2x2 crafting grid and its result slot. Slot coordinates and contents come from the player's actual InventoryMenu. Crafting and equipment interactions use those menu slot IDs. Body armor and saddle inventory storage are excluded from the player equipment display. The vanilla panel texture and empty armor/offhand slot sprites are included with the HUD assets.

Select **Interact** to left/right click, split or place stacks, drag across slots to distribute, Shift-click to transfer, double-click to collect, use keys 1-9 to swap with the hovered slot, and Q/Ctrl+Q to drop. The carried-item graphic follows the browser pointer. Hovering sends no action and does not move the local game cursor. Node translates each complete press/drag/release gesture into guarded native container inputs; the mod invokes the normal client inventory methods. Picking up a stack updates the actual menu's carried stack, including its server state; a later placement is a separate interaction. Gestures run in order without the scripted-action delay. Select **Inspect** for explicit action buttons, or use the individual click modes. Explicit whole-stack drop buttons require confirmation. Auction-house items use the same slot interactions. **Open /ah** sends that command; selling uses chat/command input and the server's own confirmation menus.

`/api/control` carries authenticated state updates, chat, actions, and replies. `/api/screenshots` carries binary preview frames independently. Both upgrade the existing gateway HTTP connection on port 3000. The password is sent in the first WebSocket message and does not appear in the URL. The gateway maintains one internal stream per channel shared by all connected viewers; it does not poll the mod. State is checked on client ticks at up to five updates per second and pushed when it changes. Icons are sent once per connection until their rendered content changes. The screenshot stream is subscribed only while its preview is visible. Connections recover automatically, and pending actions are never replayed. Carried-stack status appears as a fixed overlay so inventory slot positions remain stable.

The mod renders real item models at 32 pixels using the running client's model resolver and resource packs, then reads a private offscreen atlas into transparent PNGs. The copy pass writes all RGBA channels without blending; the vanilla outline blit deliberately omits alpha and cannot be used for icon export. Item components are included in the icon cache key. Transparent failed captures are discarded and retried, and icon cache format changes invalidate previous captures. Icons are static snapshots, including the glint phase at capture time. The web UI displays these images with pixel scaling and overlays current stack counts. A bitmap web font derived from this installation's vanilla ASCII font is included for the game UI; game assets remain subject to Mojang's rights. Specialized text-entry screens and custom mod widgets remain outside the current implementation.

Use **Copy script step** on a selected slot to capture its expected name, count, identifier and full tooltip. Paste steps into **Scripts**, review, then run. See [the protocol and scripting reference](docs/protocol.md) for examples and the JavaScript SDK. Scripts have at most 100 steps and wait 800 ms between dispatched actions. This is a pacing setting, not a detection-avoidance guarantee. Request IDs use `crypto.getRandomValues()` so actions work from a plain HTTP LAN address; control availability does not depend on the phone and computer clocks matching.

## Auto sell

In **Sell**, select an item from the inventory, choose **Items per listing** (for example 64 even when selecting a partial stack), enter the listing price and tax percentage, and choose **Before tax** or **After tax**. Prices accept whole dollars and k/m/b suffixes. Commands use shorthand with at most one decimal, such as `45k`, `2m` or `99.9k`. Listing prices are rounded to that precision before tax is calculated, and the form displays the actual result. For example, `45k` before 2% tax shows a $45,000 listed price, $900 tax and a $45,900 final price. The after-tax option calculates a whole-dollar listing price from the requested final total; the form displays the actual rounded result. Tax is a price calculation in the form, not a server tax setting.

After **Start auto sell**, matching stacks already in the hotbar are held and listed first. When a refill is needed, Node opens the inventory and uses empty hotbar slots. If no slots are empty, swaps preserve displaced items in the source slots. The menu closes and slots are listed in order with `/ah sell <price>`. Partial stacks with the same type, name and tooltip details are combined using bulk merges, overflow returns and half-stack splits. The Node planner searches all matching stacks and empty slots for a minimum-click pickup/split/place sequence, with existing fast plans used only as a starting bound. An insufficient remainder and other item variants are left untouched. Sell timing is adjustable in the collapsed **Sell settings** section below the inventory: opening/closing inventory defaults to 800 ms plus 0-300 ms extra, item moves and hotbar selection use 100 ms plus 0-75 ms extra, and post-command listing gaps use 250 ms plus 0-150 ms extra; replacement listings wait 3000 ms plus 0-2000 ms after each purchase notification. A countdown shows the current wait. Set random extra to zero for fixed timing. Stop, edit timing and Resume to apply new values. The confirmation timeout is adjustable too.

Before a swap, the mod checks the guarded source and destination item details and counts. Immediately before a sell command, it checks the selected hotbar slot and the held item's type, count, name and non-value tooltip lines on the client thread. A changed tool or stack is never accepted by that guard. Node also checks each stack again after holding it. A successful listing requires both removal of the held stack and a matching new server message: `You listed 64 Deepslate for $ 45K (+$ 900 tax)`. Missing confirmation stops the run without retrying the command. A full-auction message enters a capacity wait even if the held stack has changed. A confirmed listing in the same snapshot still counts. When no matching stacks remain across the whole inventory, the run completes, including while waiting.

`You have too many listed items` pauses selling. A later server message such as `SlimeyBob bought your Deepslate for $ 45K` triggers the configured reaction wait and a listing attempt. A confirmed success clears the full state and normal listing continues until a new full message arrives; purchases of any of the player's auction items free capacity. Old messages and player chat do not trigger the automation.

The controller runs in Node, independently of browser connections. It maintains its own subscription to the shared Minecraft state/chat stream and continues when every browser is closed. Refreshing or reconnecting restores the existing job's target, price, status and counts without starting a new job. The browser handles the form and displays server progress; the mod performs individual guarded actions. Only one auto-sell job can run, and the gateway rejects conflicting manual actions from every browser while it is active.

Start, Stop and Resume controls and job status remain visible in Sell. Resume keeps the previous item, price and confirmed listing count, enables controls and rechecks current inventory. The top bar shows actual game pause or an open pause menu while the multiplayer world runs.

**Stop auto sell**, global **Stop**, and **Lock** cancel the Node job and disable remote controls, invalidating pending actions. A command already dispatched cannot be recalled. Losing the Minecraft bridge, changing the player session, unexpected menus or an ambiguous listing result ends the job. Node shutdown also ends it; jobs are not resumed automatically after a process restart. Browser disconnection alone leaves it running. Keep Node and Minecraft running.

## Project layout

- `mod/`: Fabric client mod and local HTTP bridge.
- `api/`: authenticated gateway and production static server.
- `app/`: Vue 3 interface and reusable JavaScript client.
- `shared/`: price calculations, stack matching and asynchronous helpers shared between browser and server.
- `tests/`: API, script, and mobile-browser checks using simulated game state.
- `.build/`: setup, build, and local staging scripts.

The pre-commit hook increments the root package patch version and stages `package.json` and `package-lock.json`. Setup installs it into an existing standard `.git/hooks` directory if no pre-commit hook exists. For a worktree, custom `core.hooksPath`, or an existing hook, integrate `.githooks/pre-commit` into that hook manually. No commit is created by setup.

## Server compatibility

Remote actions use the existing client interaction methods and respect the server-authoritative inventory. Ordinary client methods do not establish whether a mod is permitted or undetectable. DonutSMP's published rules prohibit economy, farming, and PvP macros/scripts: https://rules.donutsmp.net/. This project cannot guarantee avoidance of automated flags, bans, or false positives.

Private, UNLICENSED. Author: Victor, https://github.com/victornpb.

Sell fields are saved as you edit them. Refreshing or reconnecting preserves price, tax, before/after basis, items per listing, timing, selected item and the expanded Settings state. Node also retains the last-started job preferences on disk across restarts; it starts idle. Auto sell ignores DonutSMP's count-dependent `~$ ...` value tooltip when comparing items. Auto-sell guards type, count, name and non-value tooltip details; cosmetic price-component changes do not invalidate a move. Every combining click has its own delay and waits for server-confirmed slot/cursor updates. Native stack keys are available to other features but are not the auction selection key.

## Orders

The **Orders** tab opens `/order`, provides **Your Orders** and **New order** menu entries, and displays the native order slots and tooltips. Select a delivered order and press **Collect delivered items**. **New order** opens the server's creation menu for manual interaction.

Enable **Collect delivered orders when sellable inventory runs out** in Sell to replenish stock automatically. Node opens Your Orders, skips zero-delivery entries, matches the selected item type, opens Collect, and transfers stored items into empty inventory slots. It closes the menu before continuing sales. Occupied inventory slots are preserved; the collection menu's Sell and Drop buttons are excluded. Collection ends when no deliveries or empty slots remain. Stop/Resume and the saved menu/action delays apply. Collection progress arrives over the control WebSocket. All workflow logic remains in Node; no jar update is required.

## Market

In **Market**, enter an exact item name or registry type, choose a page limit (1-100), and optionally require a stack quantity. Leave quantity empty to compare any stack by price per item. **Auction sorting** selects the server's Lowest Price, Highest Price, or Recently Listed option before paging. **Sort results by** independently orders captured matches by unit price, total price, quantity, or timestamp. **Enchantments and item requirements** accepts one complete tooltip line per requirement, ignoring case, such as `Efficiency 5` and `Mending`. Expand each result for its complete tooltip. Related item names and shulker-box contents are excluded from exact results. Fields and result sorting survive refresh.

**Search auction** sends `/ah <name>` and browses the requested number of pages using the saved menu delay. **Stop search** cancels further navigation. Market, Sell, and independent Orders collection cannot run simultaneously. Captured pages remain available if browsing stops. No listing is clicked or purchased.

The append-only local price database is `.local/market/observations.jsonl`; `.local/market/scans.jsonl` records scan settings and outcomes, `latest.json` restores the last result, and `icons/` preserves actual item images. Every observation includes epoch-millisecond time, scan/page/slot, type, name, quantity, displayed total and unit prices, original price text, full tooltip, component key and an item-variant hash. All valid listings encountered are stored, including related search results hidden by the current exact filters. **Load price history** retrieves up to 1,000 latest matching observations across scans. Older data remains stored for future plots. Back up this directory to retain history.

The server abbreviates some prices. Values marked `~` are calculated from that displayed amount; records preserve the abbreviation and its displayed resolution. These are asking-price observations, not confirmed sale prices or unique listing counts. Repeated observations are retained. All Market logic and storage run in Node; the existing jar primitives are unchanged.

Market uses compact, sortable tables with sticky item columns, pagination, expandable full tooltips, and optional grouping of identical observations within a scan. **Stored items** searches captured names, types and enchantments, with recent/name/price-drop sorting; choosing a variant opens its stored observations without a game action. Market uses the full page width on desktop and scrolls tables horizontally on mobile.

The **Period** control applies to the library, table and comparisons: 1/5/10/15/30 minutes; 1/3/6/12/24 hours; Today; Yesterday; 3/7/30/90 days; All time; and custom local date/time bounds. Calendar periods use the displayed browser timezone. Fields and period choices persist on refresh. Refresh the library to advance a rolling window.

Analytics show per-item median/quartiles for a single variant, per-scan median trends, prior-scan price differences, and an estimated resale margin after adjustable costs. Reference comparisons keep variants separate, exclude the row's own scan and future scans, and weight scan medians equally. **Below prior median only** filters potential deals. The resale estimate is reference unit price times quantity, less the configured percentage of costs, minus the observed purchase amount. It does not measure completed sales, turnover or guaranteed profit. Grouped Seen counts are observations, not unique available listings.

Auction listing pages opened manually in game are recorded automatically while Node is running, including when remote controls are disabled and no browser is connected. The background recorder shares the existing push stream; it never clicks or polls. It captures listing slots 0-44 with valid price tooltips, skips the bottom UI controls and player inventory, and ignores confirmation menus. Unchanged push updates are deduplicated; reopening a page creates a new timestamped observation. Bot searches retain their own records without parallel passive copies. Records carry `source: manual` or `source: search`.

Tables show **Price / item** and **Price / stack** (the listed quantity). **Compare quantity** adds a normalized price for a common quantity such as 16 or 64, also shown in the stored library. Normalized values do not imply that quantity is available.

Market scrolls in the main pane. Tables grow with their current page and scroll horizontally when needed; the stored-item library is paginated. The hotbar and chat occupy their own panes.

Price distributions are the primary Market results view. Each item/enchantment variant has a quantity histogram with linear, logarithmic or automatic price scaling. Select latest captured scan or all observations within the period, and choose item quantity or observation count as bar height. Hover, focus or tap a price range to inspect its quantity and cumulative observed quantity. Statistics include min/max, quantity-weighted average/median, normalized common-quantity price, total observed quantity, and stack-size counts. Latest-scan sampling retains the newest record for each page/slot in that scan. Captured quantities describe samples; historical observations can repeat listings and do not measure completed trade volume or current availability. Individual records are collapsed under **Recorded observations**.

Stored-history distribution aggregates cover every matching record in the chosen period, independently of the 1,000-row limit on individual observations.

The chart defaults to the middle 90% of observed item quantity to keep extreme prices from compressing the main distribution. The omitted quantity is displayed explicitly, with a Show full range control; min/max and weighted statistics always include the full sample. Chart controls and comparison quantity are saved with Market preferences.

Stack quantities have separate distribution statistics and history curves. **Price by stack quantity** compares single items and every observed stack size, showing median per-item/per-stack prices, min/average/max per-item prices, sample counts, and last-seen times. Select a quantity card or use **Distribution stack quantity** to inspect its histogram; prices from other quantities are excluded. **Compare all stack quantities** clears an exact-size filter when needed. Historical mode can reveal quantity groups absent from the latest scan.

**Buy bulk, sell smaller stacks** compares the lowest observed bulk ask with the smaller-stack median ask, with adjustable resale costs. It shows purchase cost, net hypothetical proceeds, spread, number of resulting listings and leftover items excluded from proceeds. These are asking-price comparisons and assume all resulting listings sell; sale speed and demand are unmeasured.


Chat and operational events are recorded while the Node server and Minecraft bridge are running, including with no browser connected. `.local/logs/chat.jsonl` stores every observed game chat, system and action-bar message; `.local/logs/event.jsonl` stores connection/control changes, job phases, confirmed listing/collection counts, requests and errors. Both files are append-only JSON Lines with timestamps and session/source IDs. Recording resumes on restart without duplicating retained game messages. Back up `.local/logs` to retain the archive.

The chat window combines the latest 200 recorded entries. **Chat messages** and **Event logs** independently control visibility, with preferences shared between quick chat and full chat and saved in the browser. Filters never stop file recording. Log-write failures appear in the app. Passwords, authentication tokens and command text are excluded from operational event records.


Chat uses **Auto** positioning by default: right in landscape windows and bottom in portrait windows. **Chat position** can choose Bottom or Right for landscape; portrait windows always use the bottom. It starts near 20% of the viewport; drag its divider or focus the divider and use the arrow keys to resize it. The top bar toggles the entire chat and hotbar sections; the hotbar button shows the equipped slot and item. Health/hunger icons cycle status size independently. Preferences persist in the browser. The chat header stays on one line; its square filter button opens the Chat messages and Event logs options. The top bar shows compact health and hunger icons with live numbers. The hotbar always stays horizontal below the main pane. Its compact status row sits beside the slots, with its top-bar health/hunger button cycling Compact, Normal and Hidden status modes. **Player status and effects** opens effect names/durations and held-item information without a permanent text row.


The dedicated Chat tab fills the main pane, with an independently scrolling history and the composer fixed at its bottom. Chat preserves native text colours and emphasis for messages captured by the updated mod; game text without an explicit colour uses Minecraft white. Archived plain-text messages have no recoverable original colour data and use white; event logs retain their own severity colours. Styled runs are retained in `chat.jsonl`. The live view follows incoming messages while at the bottom, including after its 200-entry window starts rotating, and keeps older history stationary while it is being read.
