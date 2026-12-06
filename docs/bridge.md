# Native bridge API v1

The Fabric jar owns Minecraft access: reading client state, rendering item icons and frames, dispatching native inputs on the client thread, and enforcing session, request and input-lease validity. Node owns feature workflows, auction messages, prices, delays, desktop gesture planning and job lifecycle. Add features in `/api`, `/shared` and `/app` using this contract.

## Architecture boundary: primitives only

Keep the jar limited to native observations and operations, serialization/transport, lifecycle cleanup, and request validation. Atomic snapshot assertions, duplicate-request rejection and expiring held-input leases belong here because they must be enforced at the point of native execution.

All decisions about which operation to perform, in what order, when to wait, and how to interpret outcomes belong in Node. This includes server-specific commands and chat parsing, inventory packing, item selection, pricing, retries, macros, scheduling and gesture planning. Browser presentation belongs in `/app`.

Before adding a jar operation, check whether Node can compose it from existing primitives. Add a new primitive only when it needs Minecraft API access that the current interface cannot provide. Expose native state or an operation with generic parameters; keep feature names, server rules and workflow state out of its contract. Update discovery and this reference when the native contract changes.

Updates that reuse these operations require no jar rebuild. A new native operation, rendering change or Minecraft API/version change may require one. `capabilities.version` versions this contract independently of the application version and state `protocolVersion`.

## Discovery and transport

Use authenticated `GET /api/capabilities`, SDK `remote.capabilities()`, or `state.capabilities`. Control WebSocket RPC also accepts method `capabilities`. The public gateway uses its existing port for HTTP, `/api/control` and binary `/api/screenshots`; the internal mod bridge remains loopback only. See [transport and authentication](protocol.md).

The authenticated bridge `GET /password` returns the current owner password to the local gateway. The authenticated bridge `POST /message` accepts `{ "text": "..." }` and displays a local system message in the Minecraft client; gateway connection lifecycle notifications use this primitive. `/enderwire stop` stops the bridge listener as well as the bundled gateway, so development gateways lose their bridge connections too. `/enderwire start` starts the listener again.

The authenticated bridge `POST /connect` accepts `{ "address": "host:port" }` and invokes Minecraft's native server connection screen on the client thread. It is asynchronous: the response confirms that the request was accepted, while state updates report whether the client is connecting or connected.

The client commands `/enderwire version`, `/enderwire connections`, `/enderwire reload`, and `/enderwire disconnect` provide version information, active gateway counts, configuration reload with restart, and bridge-listener shutdown respectively. `/enderwire start [both|bridge|gateway]` and `/enderwire stop [both|bridge|gateway]` control the bridge and gateway separately; omitting the target means both. Stopping the gateway or both disables gateway autostart until a start command is used. Guest settings can be changed with `/enderwire guest enable`, `/enderwire guest disable`, `/enderwire guest password <password>`, and `/enderwire guest clear`.

Capabilities contain:

- `version: 1`.
- `actions`: accepted native action names.
- `guards: ['equals']`.
- `containerInputs`: native enum names.
- `bindings`: registered `{id, key, bound}` key bindings, including bindings registered by other mods.
- `limits`: maximum expectations, native clicks, input lease and internal request bytes.

Check required capabilities before starting a workflow. The mod never interprets feature names such as auto sell.

## Requests and state checks

SDK `remote.action(state, action, fields)` supplies UUID `id`, `session`, `controlEpoch` and reviewed `revision`. A disconnected player, stale session/epoch, duplicate UUID, expired request or disabled controls prevents dispatch. Global Stop disables controls, releases held keys and invalidates queued requests. Requests are never retried automatically.

Supply `expect` to check selected state values instead of the full revision. These assertions are evaluated together against a fresh snapshot on the Minecraft thread before any action is dispatched:

```js
import { expectValue } from '../shared/bridge.js';

await remote.action(state, 'command', {
	text: 'example command',
	expect: [
		expectValue(['screen', 'gameplay'], true),
		expectValue(['screen', 'carried', 'count'], 0),
		expectValue(['player', 'selectedSlot'], 2),
		expectValue(['inventory', 2, 'fingerprint'], reviewedItem.fingerprint)
	]
});
```

Each assertion is exactly `{path, value}`. Paths traverse JSON objects by string key and arrays by integer index; values use exact JSON equality. Missing paths never match, including when the expected value is null. No expressions, reflection or executable strings are accepted. Limits are 1-256 assertions, 1-16 path segments, 128 characters per key, and array indices 0-4096.

Fingerprints include item identity, count and components. Protocol 10 also exports `stackKey` and `maxStackSize`. A stack key groups items using Minecraft's native `ItemStack.isSameItemSameComponents` comparison, independent of count, rendered icon hashes or component display strings. Keys are opaque and session scoped; use them only with the current player session. `capabilities.itemIdentity` is `native-stack-v1`. Inventory array indices match player inventory indices; menu `screen.slots` indices refer to the currently open menu. Never substitute one for the other.

Without `expect`, ordinary actions require the full reviewed revision. Hotbar selection, key presses, menu close and leased world input can omit that revision check; supply explicit assertions when the workflow depends on their state. Enable uses session/epoch/UUID guards, not snapshot assertions.

## Native operations

| Action | Fields and behavior |
| --- | --- |
| `chat` | `text` up to 256 characters without a leading slash. Opens and submits native chat from gameplay. |
| `command` | `text` up to 255 characters without a leading slash. Opens and submits native command entry from gameplay. |
| `open-inventory` | Open player inventory from gameplay. |
| `close-screen` | Close the current container through the player client |
| `pause-game` / `resume-game` | Open/close the native pause menu |
| `select-hotbar` | `slot`: integer 0-8. Requires gameplay outside spectator mode. |
| `press-button` | `button`: child index; `label`: exact visible text |
| `container-input` | `clicks`: 0-128 native `{slot, button, input}` records |
| `key-press` | `binding`: a registered, bound key ID, in game view |
| `input` | Leased held bindings and relative camera movement |

Container inputs are `PICKUP`, `QUICK_MOVE`, `SWAP`, `CLONE`, `THROW`, `QUICK_CRAFT`, `PICKUP_ALL`. They invoke Minecraft's `handleContainerInput`; native client/server rules govern the result. The whole batch is validated before the first click. It runs in order on the same client thread and stops if the menu changes. This is a native input sequence, not a server transaction or success confirmation.

Button values: pickup/quick-move/throw/pickup-all 0 or 1; swap 0-8 or 40 for offhand; clone 2; quick-craft uses Minecraft's stage/type mask. Slot `-999` is outside the container; other slots must exist and be active. Example hotbar swap:

```js
const source = state.screen.slots.find(slot => slot.playerInventory && slot.inventoryIndex === 9);
await remote.action(state, 'container-input', {
	expect: [
		expectValue(['screen', 'generation'], state.screen.generation),
		expectValue(['screen', 'carried', 'count'], 0),
		expectValue(['screen', 'slots', source.slot, 'fingerprint'], source.fingerprint),
		expectValue(['inventory', 0, 'fingerprint'], state.inventory[0].fingerprint)
	],
	clicks: [{ slot: source.slot, button: 0, input: 'SWAP' }]
});
```

Container responses include refreshed `state`, `changes` (`{slot, before, after}` fingerprints), and `carriedChange`. Other actions return refreshed state, except input/enable which acknowledge dispatch. A successful response confirms the client call, not acceptance by the multiplayer server. Observe subsequent state/chat. Timeout after execution begins has an unknown outcome.

## Registered bindings

Use binding IDs returned by discovery, for example `key.forward`, `key.attack`, `key.use` or a future mod binding. `key-press` queues a normal bound key click. `input` holds up to 32 bindings with a controller UUID, increasing `sequence`, `leaseMs` from 100-500, and finite `yawDelta`/`pitchDelta`. Empty controls releases keys. Controls are released when the lease expires, a menu opens, the session changes or Stop is invoked. World input requires game view; an empty release is accepted with a menu open.

The SDK input controller renews 350 ms leases and accepts both registered IDs and browser aliases such as `forward`. New registered bindings require no Java enum or SDK alias. Feature pacing belongs in Node; the jar adds no auction-specific or general feature delay.

## Existing features

`api/actions.js` translates browser desktop gestures and SDK `click-slot` actions into guarded native inputs. `api/auto-sell.js` and `api/sell-service.js` implement auto sell using generic swaps, hotbar selection and guarded commands. Auction parsing and price calculations are JavaScript in `shared/auction.js`. None of those feature rules are in the jar.
