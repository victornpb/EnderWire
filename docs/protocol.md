# Protocol and scripting

The browser and external scripts use the gateway. Every private request requires `X-Password: <PASSWORD>`. JSON POST bodies require `Content-Type: application/json`. The plaintext password is sent in a header, never in URLs. Responses are JSON; failures contain an `error` string. State and chat are not written to disk by this application.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/health` | GET | Public application health and branding; no game data |
| `/api/session` | GET | Check whether the browser session is authenticated |
| `/api/session` | POST | Sign in with `X-Password` and set an HttpOnly session cookie |
| `/api/session` | DELETE | Revoke the browser session, close its sockets and clear its cookie |
| `/api/capabilities` | GET | Discover native bridge operations, limits and registered key bindings |
| `/api/state` | GET | Current client snapshot, including `enabled` and `controlEpoch` |
| `/api/enable` | POST | Enable remote actions for a connected player session |
| `/api/stop` | POST | Disable controls and invalidate queued actions |
| `/api/sell` | GET | Read the Node auto-sell job status |
| `/api/sell` | POST | Start one Node auto-sell job with a fresh UUID, native stack identity, requested stack size and price form |
| `/api/sell/resume` | POST | Resume a stopped job with `{id: fresh UUID, jobId: stopped job ID}` |
| `/api/action` | POST | Dispatch one validated client action |

The mod listens only on `127.0.0.1:25576`, with its own token from `config/mcremote.json`. Its paths omit `/api`. Never expose this bridge port on the network.

Browser sessions use an opaque cookie with HttpOnly, SameSite=Strict and Path=/api. Cookie lifetime is 30 days; the in-memory session registry is cleared on gateway restart. HTTP private routes and WebSocket authentication accept a valid session cookie. Browser WebSockets send `{"type":"auth"}` (plus FPS for screenshots) after establishing that session; external clients can continue to send the password in their authentication message. Passwords are not saved in localStorage or sessionStorage. Restoring a browser session reconnects and reads current state; it does not enable controls or resume pending scripts/actions.

## WebSocket transport

The browser uses `/api/control` and `/api/screenshots` on the gateway's existing HTTP port. Use `ws:` for HTTP and `wss:` for HTTPS. Authenticate the control socket with its first message: `{"type":"auth","password":"foobar"}`. For screenshots include the requested integer rate: `{"type":"auth","password":"foobar","fps":10}`. The server responds with `{"type":"ready"}`. Authentication expires after five seconds; cross-origin browser upgrades are rejected. To change preview rate without reconnecting, send `{"type":"configure","fps":20}` on the screenshot socket; the acknowledgement is `{"type":"configured","fps":20}`. FPS must be an integer from 1 through 20.

The control socket pushes `{"type":"state","state":{...}}` and `{"type":"sell","sell":{...}}` job updates. Send an action as `{"type":"request","id":"unique-request-id","method":"action","body":{...}}`. Methods are `action`, `enable`, `stop`, explicit `state`, `capabilities`, `sell-start`, `sell-resume`, and `sell-status`; action bodies use the guards below. Replies are `{"type":"response","id":"unique-request-id","status":200,"body":{...}}`. This envelope ID correlates the reply; the action body's UUID remains the duplicate-execution guard. Screenshot control messages are JSON text. Each screenshot is a separate binary WebSocket message containing a four-byte unsigned big-endian metadata length, that many UTF-8 JSON metadata bytes (`session`, `capturedAt`), then the raw JPEG bytes. There is no base64 image field. The client decoder is `app/src/frame.js`.

Stream states include monotonic `sequence` values; stale updates are ignored. `capturedAt` is omitted from pushed state so timestamp changes do not generate traffic. `icons` contains only new or changed image values for that connection; `iconKeys` lists the current complete cache keys. Merge the values into the local cache and remove keys absent from `iconKeys`. The SDK does this automatically. No actions are retried or replayed across disconnects. A lost reply can have an unknown outcome. An `offline` message means the gateway lost its mod stream; further live state reads fail until a new state arrives.

The mod supplies authenticated `/events` text events and `/frames` binary frames over its existing loopback HTTP port. The gateway shares one subscription per active channel. The internal frame stream has Content-Type `application/x-frame-stream`. Each packet starts with a four-byte unsigned big-endian packet length followed by the complete WebSocket binary payload described above; length zero is a heartbeat. The gateway calls the authenticated internal `POST /preview` with `{"fps":N}` when the highest requested viewer rate changes. Queues retain the latest snapshot/frame. Frames are dropped for slow viewers; excessive control backlogs disconnect that viewer. Preview capture stops after its last subscriber disconnects. HTTP state and action endpoints remain available for explicit reads and external integrations.

## State and action guards

Protocol version 10 returns `capabilities`, `protocolVersion`, `sequence`, `connected`, `session`, `capturedAt`, `enabled`, `controlEpoch`, `chat`, `paused`, `worldPaused`, `multiplayer`, and, when connected, `player`, `inventory`, `inventoryTop`, `screen`, `scoreboard`, `icons`, `input`, `target`, and `revision`. `paused` means a pausing client screen is open; `worldPaused` is the actual singleplayer pause state. A multiplayer world keeps running. When the client has a multiplayer server entry, state includes its address as `serverAddress` (host and optional port). Auto Sell, Orders, and the Market require a connected DonutSMP address. `screen.gameplay` is true only when no game screen is open.

Player state includes `health`, `maxHealth`, `food`, `armor`, `absorption`, `level`, fractional `xpProgress`, `air`, `maxAir`, `underwater`, `onFire`, `freezing`, `sprinting`, `sneaking`, `swimming`, `gliding`, `blocking`, `selectedSlot`, position, yaw and pitch. `effects` contains `{id, name, amplifier, durationTicks, infinite}` entries from the client's active effects; amplifier is zero based. These are observed client values.

`inventoryTop` contains the ten native upper inventory slots: crafting result, four crafting inputs, four armor slots and offhand. Items include their native `x`, `y` and `index`, plus `role`: `craft-result`, `craft-input`, `head`, `chest`, `legs`, `feet` or `offhand`. `slot` is included only while the current menu is the player's inventory menu, preventing these records from targeting an unrelated container. Hotbar items in both `inventory` and `screen.slots` have a canonical `hotbarIndex` (0-8); the HUD and slot grids compare it with `player.selectedSlot` for the equipped highlight.

`scoreboard` has its title and visible sidebar lines in vanilla display order. Each line has `text` (including team prefix/suffix) and `value` (the server's formatted score). Money and shard text is presented as the server sends it, without heuristically converting it into unrelated numerical fields. `icons` maps item `iconKey` values to transparent PNG data URLs rendered from the client's actual item models. Stack counts are separate and remain current.

`screen` includes title, menu generation, container ID, server state ID, carried stack, slots and visible buttons. Each slot has its actual menu index, item identifier, count, name, tooltip lines and component fingerprint. Inventory indices refer to the player's inventory; menu slot indices belong to the current screen and are different.

For enable requests, provide a fresh UUID `id`, `session`, and integer `controlEpoch`. For actions also include the exact reviewed `revision`, or supply an `expect` array of exact snapshot assertions. The [native bridge contract](bridge.md) defines these reusable conditions and inputs. Both screen identity and full item-component changes affect revision. Data is captured on the Minecraft client thread, at most five times per second, and captured again immediately before each action.

The jar has no feature pacing policy. Node auto sell uses configurable menu, action, listing and purchase delays; the sequence runner waits 800 ms. Manual container inputs and hotbar selection have no artificial delay. Discrete actions are exclusive; expiring input updates and quick close/hotbar requests are queued on the same client thread without holding that gate. Action requests expire before execution after two seconds. A timeout after execution starts has an unknown outcome; inspect state instead of retrying. IDs are checked against the last 2048 accepted requests. There is no automatic retry. `status: dispatched` confirms that a client method was invoked, not that a sale or purchase succeeded. Observe subsequent server state or chat for the outcome.

| Action | Fields |
| --- | --- |
| `chat` | `text`: 1-256 characters, no leading slash or control codes |
| `command` | `text`: command without its leading slash |
| `open-inventory` | Opens only from the game view without another screen |
| `close-screen` | Closes an open container through the player client |
| `pause-game` | Opens the game's pause menu from the game view |
| `resume-game` | Closes an open pausing client screen |
| `select-hotbar` | `slot`: integer 0-8 |
| `container-input` | `clicks`: native `{slot, button, input}` batch; optional `expect` snapshot assertions |
| `key-press` | `binding`: registered key binding ID from capabilities |
| `click-slot` | `slot`, `fingerprint`, `mode`: `left`, `right`, `quick-move`, `swap`, `drop-one`, `drop-stack`; swap requires `hotbarSlot` 0-8 |
| `press-button` | `button`: visible button ID, `label`: exact text |
| `container-interact` | `generation`, `carriedFingerprint`, `carriedCount`, `path`: slot/fingerprint points, `button`: `left`/`right`, boolean `shift`, `doubleClick` |
| `container-key` | `generation`, `carriedFingerprint`, `carriedCount`, one-point `path`, `key`: `drop`/`hotbar`, boolean `control`, `hotbarSlot`: 0-8 for hotbar |
| `input` | Held control names, controller UUID, sequence, lease duration, and look deltas; see below |

The `click-slot`, `container-interact` and `container-key` rows are gateway helpers implemented in `api/actions.js`. The jar accepts only native `container-input`, not these helper names. Their path contains 1-128 points; each point is `{slot, fingerprint}`. Slot `-1` means inside menu padding and `-999` means outside the menu. All referenced active slots and the carried stack are validated before dispatch. These actions call `handleContainerInput` with the normal pickup, quick-move, quick-craft, pickup-all, swap and throw modes. No game-screen cursor coordinates, hovered fields, reflection or startup access transformations are used. A drag emits the standard quick-craft start, slot additions and finish sequence. The gateway translates gestures into native inputs guarded by screen generation, carried-stack fingerprint/count and slot fingerprints instead of a full-inventory revision check.

Action responses include the refreshed `state`. Interact responses also include `changes`, an array of `{slot, before, after}` fingerprints changed synchronously by that action, and `carriedChange: {before, after}`. `app/src/container.js` queues desktop gestures and rebases only those exact changes for subsequent queued gestures. Unrelated listing or cursor changes still cause validation failure. Cancellation discards unsent gestures and ignores a stale in-flight response; it cannot undo a gesture already executed.

Items include plain `tooltip` lines for script comparisons and `tooltipRich` lines containing styled text runs for display. Each run has `text`, optional hex `color`, and boolean `bold`, `italic`, `underlined`, and `strikethrough` fields.

Auto sell requires bridge API v1 capabilities. Node stages stacks using generic `container-input` SWAP with source/destination fingerprint guards. It sells using generic `command` guarded by gameplay state, empty cursor, selected hotbar slot and exact held-stack fingerprint. Sell commands use k/m/b shorthand with at most one decimal. Price calculations round the listed amount to that precision before computing tax and the final total. Auction messages, price calculations, pacing, hotbar packing and waiting rules exist only in Node and shared JavaScript modules. The jar contains no auction-specific actions. No request is automatically retried.

The Node controller is `runAutoSell` in `api/auto-sell.js`, managed by `api/sell-service.js`. Start with `{id: UUID, selection: {itemId: 'minecraft:deepslate', name: 'Deepslate', tooltip: ['Deepslate']}, form: {price: '45k', tax: 2, basis: 'before', stackSize: 64}}`. Node reads fresh Minecraft state, resolves the selected item by type, name and tooltip details, excluding only the count-dependent server value line and computes the listing price itself. A duplicate start UUID returns the existing job instead of starting another. Other starts and conflicting manual actions are rejected while it is active. Empty held-input releases and global Stop remain available.

Multi-item starts send `{ id, directives, settings, timing }`. Each directive contains `id`, `selection` (including `maxStackSize`), `form`, `slots`, and `enabled`. Settings contain `total` (1-100), `borrow`, `inspect`, and `hotbarMode` (`empty` or `swap`). The hotbar mode applies to all directives. Directive allocations must fit the configured total. Responses include `directives`, `activeDirectiveId`, `directiveStatus` keyed by directive ID, and `auction` occupancy. Use `sell-toggle` on WebSocket or POST `/api/sell/toggle` with `{ jobId, directiveId, enabled }` to pause or enable an active directive. Existing single-item start requests remain supported.

Job snapshots contain `id`, monotonic `version`, `running`, `phase`, `listed`, `remaining`, `slot`, `credits`, `error`, `target`, `form`, and the computed shorthand-rounded whole-dollar `price`. Initial authentication sends the current job before player state; progress is then pushed on changes. The browser reconnects to the same job, not a resumed local loop. The job keeps a subscription to the shared Minecraft stream when no browser is connected. Browser refresh, closing a tab and network loss between browser and gateway do not cancel it. Minecraft bridge loss, session/control changes, Stop, Lock and Node shutdown do. Jobs are kept in memory and are not resumed after Node restarts.

The controller sells existing matching hotbar stacks before staging more. Refills use empty hotbar slots when available, preserving unrelated items; if every hotbar slot is occupied, native swaps move displaced items into the source slots. It uses the configured action and listing delays after dispatch, and purchase credits become usable only after their configured reaction deadline. Fingerprints include count and item components. Server `system` chat is classified using the provided DonutSMP formats: `You have too many listed items`, `<buyer> bought your <item> for $ <price>`, and `You listed <count> <item> for $ <price> (+$ <tax> tax)`. Listing success also requires the held slot to become empty. A confirmed listing takes precedence when a full-house message shares its snapshot. A full-house message enters a capacity wait even when the held stack has changed; all later commands still require exact item guards. Completion checks matching stacks across the full inventory, including while waiting. After a full-house message, a later purchase notification starts the reaction countdown. A confirmed successful listing clears the capacity block and normal listing continues until another full message arrives. A new full message received alongside that confirmation retains the block. Ambiguous outcomes and missing confirmation stop the job without retries. Stop interrupts delays and full-house waits and calls the mod's `/stop` to invalidate pending client requests.

## World input

`input` requests use the session, control epoch and request UUID guards. They bypass the inventory revision check because the native client handles world targeting, reach, attack/use cadence and movement. World input is accepted only when no screen is open; an empty release update can still release keys while a menu is open.

Fields are `controller` (UUID), `sequence` (nonnegative safe integer), `controls` (up to 32 unique registered binding IDs from `capabilities.bindings`, such as `key.forward`, `key.attack` and `key.use`), `leaseMs` (integer 100-500), `yawDelta` (finite degrees -180 to 180), and `pitchDelta` (finite degrees -90 to 90). Empty `controls` releases this controller's keys. Sequence numbers prevent delayed input from undoing a newer release. Another controller cannot take over an active hold.

Use the SDK's `createInputController({ remote, getState, onError })`. It accepts registered binding IDs and provides aliases such as `forward` and `attack` for the browser controls. It exposes `set(name, down)`, `look(yawDelta, pitchDelta)`, `release()`, and `close()`. It renews held controls with a 350 ms lease, serializes updates, and sends the latest release after any in-flight request. Remote keys are released by the mod on expiry, menu opening, stop, disconnect, or player/world change. The JSON sequence editor remains focused on discrete actions; use the input controller for held input.

Preview capture runs independently of state snapshots on the client tick schedule. The requested 1-20 FPS is a target; rendering, encoding and network speed determine actual delivery. Frames are at most 960 pixels wide. Clients must ignore frames from another player session. Frames are kept in memory and are not recorded to disk. Browser rendering decodes one image at a time, retaining the latest pending frame and revoking obsolete Blob URLs. Cursor capture uses browser Pointer Lock; relative motion, buttons and wheel input are forwarded while captured. Escape, blur, menu opening, hiding the preview and leaving World release capture and held inputs.

## JavaScript SDK

The SDK is `app/src/remote.js`. It works in Node.js, Bun, and a modern browser. It exposes `connect({onState, onSell, onStatus})`, `subscribe(listener)`, `state()`, `capabilities()`, `frames({fps, onFrame, onError})`, `enable(state)`, `action(state, action, fields)`, `startSell({selection, form, timing})`, `resumeSell(jobId)`, `sellStatus()`, `stop()`, `run(steps, options)`, and `close()`. Call `connect` to use the persistent transport; `state()` then reads its latest pushed state without a network request. `onSell` receives Node job snapshots, including the current snapshot on authentication. Closing this SDK connection does not stop a Node job; invoke `stop()` explicitly. `subscribe()` receives pushed states or `null` on disconnection and returns an unsubscribe function. `frames()` returns `{close(), setFps(integer)}`. Its callback receives `{session, capturedAt, jpeg}`, where `jpeg` is a Uint8Array. Without `connect`, explicit requests use HTTP.

```js
import { createRemote } from '../app/src/remote.js';

const remote = createRemote({
	baseUrl: 'http://127.0.0.1:3000',
	password: process.env.PASSWORD
});

await remote.connect({ onState: state => console.log(state.player) });

const state = await remote.state();
console.log(state.player);
// Enabling and action calls are explicit. Keep the reviewed snapshot for each action.
```

`run()` does not enable controls itself. It binds the sequence to the initial player session and control epoch. Disconnecting, stopping, or changing worlds prevents further actions. Cancellation uses `AbortController`; call `remote.stop()` as well to invalidate actions waiting in the mod. HTTP cancellation alone cannot recall an already dispatched action.

## Sequence format

The entire sequence is validated before the first action. There are no executable JavaScript strings or infinite loops in the web editor. Use external JavaScript and the SDK when broader program logic is needed.

```json
[
	{ "action": "command", "text": "ah" },
	{ "action": "wait-screen", "title": "Auction House", "timeoutMs": 5000 },
	{ "action": "wait", "ms": 1000 }
]
```

The screen title above is an example. Copy the actual title from the running client's state. A `wait-screen` step matches the title exactly and waits for at most its integer timeout (250-60000 ms). A `wait` step accepts integer `ms` from 0 through 60000. Any action can have an exact `screen` precondition; click and button steps require it.

Example click step:

```json
{
	"action": "click-slot",
	"screen": "Auction House",
	"slot": 0,
	"mode": "left",
	"expect": {
		"itemId": "minecraft:diamond",
		"name": "Diamond",
		"count": 16,
		"tooltip": ["Diamond", "Seller: Example", "Price: $40,000", "Click to inspect"]
	}
}
```

Use **Copy script step** rather than transcribing listing data. All tooltip lines must match in order. The SDK then supplies the fresh component fingerprint and state revision. It stops on an error and never retries a click or command. This does not make a multi-step transaction atomic; review each server confirmation screen explicitly.

The Sell view always displays Start, Stop, Resume and job status. Stop invalidates pending client controls. Explicit Resume re-enables controls when necessary, retains the stored target, price form and confirmed listing count, and revalidates fresh inventory through a new guarded run. It checks auction capacity again instead of replaying old commands or purchase credits. Completed jobs cannot be resumed. Job state survives browser refresh. Stopped/error job metadata survives Node restart for explicit Resume; startup never resumes execution. The top status bar distinguishes actual world pause, a pause menu while the world runs, and normal gameplay.

Auto-sell start requests accept `timing`: `{menuMs: 1000, menuJitterMs: 1500, actionMs: 250, actionJitterMs: 500, listingMs: 250, listingJitterMs: 750, purchaseMs: 30000, purchaseJitterMs: 90000, responseTimeoutMs: 10000}`. Values are integer milliseconds; menu/action/listing/purchase bases and extras accept 0-300000, and confirmation timeout accepts 100-120000. Delay is base plus a uniformly chosen integer from zero through extra. Purchase deadlines are assigned when new purchase messages arrive while the auction house is full; a successful replacement clears the prior full state instead of assuming the auction has filled again. Resume can receive a new `timing` object; otherwise it retains the prior settings. The SDK signatures are `startSell({selection, form, timing})` and `resumeSell(jobId, timing)`.

Progress snapshots include `timing` and nullable `countdown: {kind, durationMs, endsAt, remainingMs}`. Node computes remaining time on every snapshot, including reconnect. The browser converts that duration to its monotonic clock, avoiding phone/computer wall-clock differences. Countdown rendering uses a local timer and no network polling. Stop cancels an active countdown and prevents its pending action. Timing and countdown policy remain entirely outside the jar.

Menu opening/closing and pause/resume use the separate menu delay. Container inputs and hotbar selection use the action delay. Timing options live in a collapsed Sell settings section below the inventory; confirmation timeout is explained alongside its input.

When whole matching stacks run out, Node combines partial stacks of the same item and components using guarded native PICKUP operations, returning any carried remainder to its source with separately paced clicks. Auction identity uses item type, name and tooltip details, excluding only DonutSMP's `~$ ...` value line. Render hashes and native stack keys can differ across these server-managed partial stacks and are not used for auction selection. exact listing guards still use the full count-dependent fingerprint. Remaining counts include whole stacks that can be assembled from partial inventory. An insufficient remainder is left untouched.

Sell draft fields (including stack size, selected item and expanded settings) are saved to browser storage on each edit. Idle/stopped job snapshots do not overwrite a saved draft. Last-started target, form and timing are also stored atomically in `.local/sell-preferences.json`, without resuming an automation on process restart. Passwords and active controls are not saved with preferences.

Stack assembly dispatches exactly one native click per action, applies the configured delay after every click, and waits for the expected source/destination/cursor contents after the configured delay. Packing validates both affected slots before advancing. A changed menu state ID is not required: accepted predicted clicks may leave it unchanged. This allows server-authoritative stacking to settle instead of treating transient client prediction as the result.

Inventory guards compare item type, count, name and non-value tooltip lines instead of the volatile price fingerprint. A source-count change still prevents dispatch. Stop during a pickup can leave an item on the cursor; explicit Resume first closes the player menu normally to return a matching carried item, using the configured menu delay, then replans from current inventory. An unrelated carried item still requires manual placement.

Timeout errors distinguish listing confirmation from inventory updates and identify the inventory click, slot and expected counts. A recognised listing remains counted if a later inventory operation fails. Stopped/error job metadata is stored with preferences for explicit Resume across Node restart; startup never resumes execution.

Stack assembly planning is implemented in `api/stack-plan.js`. An A* search considers every remaining matching stack and available empty slot. The move model includes whole/half pickup, bulk placement up to the native capacity, single-item placement and remainder storage. The goal is one requested-size stack with an empty cursor; click count is the cost. A fast feasible plan supplies an upper bound, and search continues until no shorter pickup/place plan is possible. Equal-count piles share canonical search states. Planning yields to the event loop and honours Stop. Each resulting click records before/after slot and cursor counts, is guarded and delayed separately, and finishes against observed contents. Leftovers remain available for later listings. The jar contains no planning logic.

## Orders collection

`GET /api/orders` returns the independent collection job. `POST /api/orders` accepts `{id, selection: {itemId, name, tooltip}, timing}` while Your Orders is open with a positive delivered order of that type. `POST /api/orders/resume` accepts `{id, jobId, timing}`. The SDK exposes `collectOrders(selection, timing)`, `resumeOrders(jobId, timing)` and `orderStatus()`. Control WebSocket RPC names are `orders-collect`, `orders-resume`, `orders-status`; pushed `orders` messages contain an `orders` snapshot. `connect({onOrders})` receives snapshots, including on reconnect.

Sell's form accepts boolean `autoCollect`. Its collection runs inside the sell job, then returns to listing. Independent Orders and Sell jobs exclude each other and block conflicting manual actions. Global Stop cancels both. Snapshots include cumulative `collected`, `collectionReason` (`empty` or `full` at completion), and normal timing/countdown fields. Phases `orders-opening`, `orders-editing`, `orders-taking`, `orders-storing`, `orders-collected` describe collection progress. Stopped collection metadata is persisted separately in `.local/order-preferences.json`; restarting Node requires explicit Resume.

Menu transitions use the menu delay; native item pickup and placement use action delays. Collection reads server item types and delivered quantities, transfers only into empty inventory slots, and excludes collection control slots 45-53. It uses existing guarded command/container primitives and requires no jar workflow changes.

## Market scanning and history

- `GET /api/market` / control RPC `market-status`: current or last scan.
- `POST /api/market` / `market-start`: `{id, form, timing}` with unique UUID. `form` is `{query, pages, stackSize, details, auctionSort}`. Quantity is explicitly `null` for any size, otherwise an integer 1-99. Pages is 1-100. Details is a newline-separated string of required exact tooltip lines (case-insensitive). Auction sort is `lowest-price`, `highest-price`, or `recently-listed`. Timing uses the existing validated Sell timing object; market navigation uses menu pacing.
- `POST /api/market/history` / `market-history`: `{query, stackSize, details, from, to, limit, scanId, variant}`. Time bounds are inclusive epoch milliseconds; `scanId: null` includes all scans, `limit` is 1-1000. Returns `{observations, matched, truncated}`; retains the latest matching records in append order.
- `GET /api/market/icons/<sha256>.png`: authenticated persistent item image.

SDK: `startMarket(form, timing)`, `marketStatus()`, `marketHistory(filters)`. `connect({onMarket})` receives pushed `market` snapshots over the existing control socket, including reconnect. Global Stop cancels Market. Restart restores captured results and marks an interrupted scan stopped, without resuming actions.

Snapshots have `id`, `version`, `running`, `phase` (`idle`, `opening`, `sorting`, `scanning`, `complete`, `stopped`, `error`), `form`, `actualSort`, `page`, `observed`, `results`, `startedAt`, `finishedAt`, `reason`, `error`, and nullable countdown. Results contain only matches for the original scan filters. Changing filters can load the database without navigating the game. `observed` counts all stored listings on captured pages. Numbered pages bound traversal; identical listings on different pages are separate observations.

Database schema 1 is append-only JSONL with durable writes per page. Each observation contains `id`, `scanId`, `observedAt`, `page`, `slot`, `itemId`, `name`, `quantity`, `price`, `priceCents`, `unitPrice`, `rawPrice`, `priceResolution`, `approximate`, `details`, `tooltip`, optional `tooltipRich`, `variant`, `stackKey`, `fingerprint`, and `iconUrl`. Variant hashes cover item type, name, and non-price details, retaining enchantments and attributes while excluding quantity and auction price. Native component keys remain available separately. The auction list does not expose seller or unique listing ID, so neither is inferred. The same listing may be observed more than once. Abbreviated displayed prices carry `approximate: true`; raw text and resolution remain stored for analysis.

Market reads `Auction (Page N)`, listing prices from `$ <amount>` tooltip lines, and the Filter hopper's rich-tooltip active selection. Only the sorting control and Next page arrow are clicked; listing slots are read. A page is recorded after the menu delay and confirmed page number. An end-of-results page that does not advance is not retried or recorded twice. Unexpected menus/sorting, controls/session changes, or carried items stop browsing.

`variant` is explicitly null for all variants, or a variant hash for one exact stored configuration. History time bounds remain inclusive. `POST /api/market/catalog` / control RPC `market-catalog` accepts `{search, query, from, to}`. The SDK exposes `marketCatalog(filters)`. Search is a substring discovery filter across name, type and full details; query selects exact item reference data independently of that library search. Response `{items, references, total, observations}` contains up to 500 recently observed matching variants and reference summaries for the exact query. Each summary has quantities, observation and scan counts, latest time, per-scan min/quartiles/median/max, latest-scan low, prior-scan median baseline and percentage price drop. The newest 100 scan summaries are returned for row comparisons and trend display.

The browser resolves rolling/calendar/custom periods to inclusive epoch bounds using its local timezone before requesting catalog/history. The same bounds filter table rows. Earlier-scan comparison excludes the observation's own scan and later scans; reference prices are medians of earlier scan medians, keeping each variant separate and giving each scan equal weight. Costs are a configurable resale deduction, not an inferred server tax. Identical observations group only within the same scan, variant, quantity and total price. Grouping preserves observation counts without claiming unique listings.

The production gateway enables a background Market recorder via `recordMarket: true`. It subscribes to the same `/events` channel for the gateway lifetime, independently of browser connections and control enablement. Manual listing snapshots settle for 350 ms; changing or closing pages flushes a pending snapshot. Deduplication keys use session, menu generation, page title and listing slot contents, excluding chat, icons and player statistics. Active Market jobs own their captures exclusively. Only listing-region slots with auction prices are parsed; bottom-row UI, player inventory and non-auction menus are excluded. Observations include `source` (`manual` or `search`). Manual browsing sessions have separate scan IDs and start/finish records. Current Market snapshots include automatic-capture counters and errors under `capture`; pushed updates refresh an open Market library/history.

History responses also include `distributions`, computed across all matched observations before the individual-record limit is applied. Each variant contains `latest` (latest scan, newest record per page/slot) and `all` (all matching observations), plus variant metadata and scan count. A distribution includes sorted price `levels` with unit price, item quantity and observation count; weighted average/median; min/max; total observed units/value; observation count; latest timestamp; and stack-size counts. Browser histogram binning preserves the sum of quantities and observation counts for linear/logarithmic scales. It displays asking-price sample quantity, not completed sales volume.

Each distribution's `sizes` entries now include a complete distribution for that exact quantity, including its own price levels and statistics. `quantityTrends` contains per-quantity scan medians, preventing changes in stack-size mix from appearing as price changes. UI chart selection is stored under `distributionQuantity`, and the split comparison uses `distributionBuyQuantity`, `distributionSellQuantity` and the existing `fee` preference. Split estimates use `floor(buyQuantity / sellQuantity)` full listings, exclude remainder value, and apply the configured percentage deduction to hypothetical resale proceeds.


The authenticated `GET /api/journal` endpoint returns `{ entries, error }` for the latest 200 combined chat/event records. Control sockets push the same snapshot as `{ type: 'journal', journal: { entries, error } }` on authentication and whenever recording changes. Entries use `{ id, time, recordedAt, stream, kind, text, session, sourceId }`; `id` is the monotonic journal sequence, `stream` is `chat` or `event`, and native chat IDs remain in `sourceId`. Events have a null source ID. The server's background `/events` subscription records chat independently of browser connections. Browser visibility filters do not change this subscription or file writes.


Native chat messages include plain `text` for action guards and optional `textRich` styled runs. Each run carries `text`, optional hexadecimal `color`, and bold/italic/underlined/strikethrough flags. Journal chat records preserve these runs. Clients render them as escaped text spans; stored messages without runs retain their plain text.
