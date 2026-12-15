# Remote P2P Architecture

EnderWire supports optional peer-to-peer remote access over the internet with **no port forwarding, no accounts, and no self-hosted proxy server**. It is **off by default** and can be toggled from **Settings → Remote P2P**, **Settings → Security → Network Access**, or in Minecraft chat with `/enderwire p2p enable|disable`.

## Components

- **Shared protocol & framing:** `src/server/shared/p2p.js`
- **Gateway P2P host (Node.js / `werift`):** `src/server/api/p2p-host.js`
- **Browser P2P client (`RTCPeerConnection`):** `src/server/app/src/p2p-transport.js`
- **Shared session/socket handler:** `src/server/api/socket.js` (`attachClient`)

## 1. Room Code & Key Derivation

When P2P is enabled for the first time, the gateway generates a random room code of the form `ew-xxxx-xxxx-xxxx` (12 characters from a 30-character unambiguous alphabet, ~59 bits of entropy) and persists it in `userdata/settings.json`.

Both the gateway and browser derive two independent values from the normalized room code using Web Crypto SHA-256 (`deriveRoomSecrets`):

| Derived value | Formula | Purpose |
| --- | --- | --- |
| `info_hash` | `SHA-256("enderwire:p2p:v1:hash:" + roomCode).slice(0, 20)` | 20-byte WebTorrent swarm identifier sent to trackers (never exposes the raw room code). |
| `aesKey` | `SHA-256("enderwire:p2p:v1:key:" + roomCode)` | AES-256-GCM key used to encrypt SDP offers and answers on the public trackers. |

Encrypted signaling payloads use the format `ew1:<base64(12-byte IV || ciphertext)>`. Any tracker message that fails AES-GCM authentication is silently ignored.

## Gateway identity verification

Gateway identity verification is optional and off by default. When enabled, the gateway keeps an Ed25519 PKCS#8 private key in `userdata/private/p2p-identity.json`, separate from public settings and snapshots, with owner-only file permissions where supported. If the configured data directory is inside the static app directory, storage moves to a sibling `.enderwire-private` directory. The trusted invite includes the raw 32-byte public key as unpadded Base64URL in `#p2p=<room>&pk=<key>`; QR codes and copied direct links use the same URL. Keep this trusted link private. The browser pins that key and checks a domain-separated signature over the room code, offer ID, exact ICE-complete offer SDP, and answer SDP before applying the answer or sending any password. A missing or invalid signature fails closed, including if gateway signing is later disabled.

With identity verification enabled, the gateway ignores legacy offers without the signed-mode marker. The marker identifies clients using the signed protocol; it is not a client credential. The official browser only sends a password after verifying the pin in the trusted invite. With verification disabled, the browser has no gateway identity proof: room-code encryption and WebRTC encryption do not authenticate the responding gateway. Do not enter a password after using an unsigned invite if gateway identity matters.

## 2. Signaling via Public BitTorrent WebSocket Trackers

EnderWire uses free, public WebTorrent WebSocket trackers strictly for the initial ~1–2 second WebRTC handshake:

- `wss://tracker.openwebtorrent.com`
- `wss://tracker.webtorrent.dev`
- `wss://tracker.novage.com.ua:443/announce`

Public STUN servers (`stun.l.google.com:19302`, `stun1.l.google.com:19302`, `stun.cloudflare.com:3478`) are used for ICE candidate discovery.

### Handshake flow

1. **Gateway listens:** Connects to all configured trackers and sends a WebTorrent `announce` with `info_hash` and `numwant: 0`, re-announcing periodically (20–120s). Failed tracker connections retry with progressive exponential backoff (`2s` up to `30m` with jitter).
2. **Browser offers:** Creates an `RTCPeerConnection` and an ordered `control` DataChannel, gathers ICE candidates, encrypts its SDP offer with `aesKey`, and announces to the same trackers with `offers: [{ offer_id, offer: { type: "offer", sdp: "ew1:..." } }]`.
3. **Tracker relays offer:** The first tracker seeing both peers forwards the encrypted offer to the gateway.
4. **Gateway answers:** Decrypts the offer, creates a `werift` `RTCPeerConnection`, gathers its ICE candidates, encrypts its SDP answer with `aesKey`, and sends it back via the tracker (`to_peer_id` + `offer_id`).
5. **Direct P2P established:** The browser decrypts the answer and, when the invite contains a pin, verifies the gateway signature before calling `setRemoteDescription`. ICE then punches through both routers. As soon as the `control` DataChannel opens, the browser closes all tracker WebSockets — trackers never see any game traffic, passwords, or video frames.

## 3. DataChannels & Chunked Framing

Once connected, P2P mirrors EnderWire's existing two-WebSocket architecture over WebRTC DataChannels:

- **`control` (ordered):** Carries `{ type: "auth", password, role, userAgent }`, live state deltas, actions, chat, settings, and all gateway RPCs.
- **`screenshots` (ordered, opened on demand):** Created when the Live view or PiP preview is active; streams binary JPEG frames with the same FPS/width/quality negotiation as `/api/screenshots`.

Because WebRTC SCTP has per-message size limits (~16–64 KB), `createChannelEncoder` and `createChannelDecoder` split every text or binary message into **15 KB chunks** with a 5-byte header:

```text
Byte 0:     flags  (bit 0 = isBinary, bit 1 = isFinal)
Bytes 1..4: uint32be msgId
Bytes 5..N: payload slice
```

Messages are reassembled in order up to an 8 MB safety limit.

On the gateway, `createDataChannelAdapter` wraps each `werift` DataChannel in a `ws`-compatible adapter and passes it into `attachClient` in `src/server/api/socket.js`. As a result, owner/guest authentication, guest read-only enforcement, IP guard, active connection tracking, and connection history work identically to local WebSocket connections.

## 4. Security Model

- **Off by default:** No tracker connections or WebRTC listeners are opened until explicitly enabled.
- **Encrypted signaling:** Trackers only see a SHA-256 `info_hash` and AES-256-GCM encrypted SDP blobs. This does not authenticate the gateway; use a trusted signed invite when identity verification is enabled.
- **Transport encryption:** All WebRTC DataChannel traffic is end-to-end encrypted with DTLS.
- **Gateway auth still required:** Connecting to a room only opens the transport; the client must still authenticate with the owner or guest password inside the `control` channel.
- **Redaction & rotation:** Guests never receive `p2pRoomCode` in settings. Rotating the room code (**Settings → Remote P2P → Regenerate** or `/enderwire p2p rotate`) immediately disconnects active P2P peers and invalidates old links.
- **Independent of Direct HTTP Access:** `networkScope` (`localhost` / `lan` / `all`) controls direct HTTP/WebSocket access separately from `p2pEnabled`, so you can restrict HTTP to `localhost` while still using P2P.

## 5. Static Web UI & Hash Routing

To connect from outside your LAN, the Vue 3 frontend can be hosted on any static host (such as GitHub Pages via `.github/workflows/pages.yml`).

- When `/api/session` is unavailable (or `VITE_BASE` is non-root), the UI automatically enters static-host P2P mode and uses **hash routing** (`#/settings/remote?p2p=ew-...`) so refreshing on any tab never triggers a 404.
- Shareable links use `<webUrl>#p2p=<roomCode>` and are displayed with a QR code in **Settings → Remote P2P**.

## 6. Limitations

- **Strict NAT / CGNAT:** Because EnderWire does not run a TURN relay server, direct P2P may fail if *both* peers are behind strict Symmetric NAT (for example, restrictive corporate/university Wi-Fi combined with strict carrier CGNAT). Normal home Wi-Fi ↔ mobile/remote networks typically succeed.
