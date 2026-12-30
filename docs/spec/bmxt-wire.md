# BMXT-WIRE/2 — BMXt cross-browser peer wire

Status: **normative** for every BMXt host that speaks on the Family DataChannel (Chrome extension, Firefox extension, terminal `bmxt` CLI / daemon).

日本語版: [docs/ja/spec/bmxt-wire.md](../ja/spec/bmxt-wire.md)

## 0. Purpose and design stance

BMXt runs in several hosts that have different strengths. Chrome has a built-in Translator, Firefox does not, and the CLI has no page at all. BMXT-WIRE/2 is the component-level contract that lets one host **drive** another without erasing those differences:

- The **controller** keeps its own capabilities (typing buffer, Translator, pickers) and sends only results over the wire.
- The **receiver** keeps its page, its overlay, and its policy (it may refuse remote nav).
- Each host **advertises** what it can do (`features`, `capabilities`) instead of being sniffed.

## 1. Single source of truth

| Artifact | Role |
|----------|------|
| `shared/manifest/bmxt-sync-wire.json` | **Schema SoT**: constants, feature and capability vocabulary, every message / struct / union / enum, field limits |
| `scripts/codegen/sync-wire.mjs` | Generator (`pnpm run codegen`) |
| `shared/lib/features/sync/wire/wire.gen.ts` | Generated TS types, constants, strict readers |
| `shared/crates/bmxt-sync-wire/src/generated/wire.rs` | Generated Rust serde types, constants, `validate_structure()` |
| `shared/manifest/wire-fixtures/{valid,invalid}.json` | **Conformance fixtures** — both languages MUST classify them identically |

Do not hand-edit generated files; `pnpm run check:generated` fails on drift.

## 2. Layers

| Layer | Contents |
|-------|----------|
| **L0 Transport** | WebRTC `RTCDataChannel`, label `bmxt-sync` (`DATA_CHANNEL_LABEL`), ordered, host-only ICE (`iceServers: []`), non-trickle SDP |
| **L1 Handshake** | `bmxt-rtc1.` + base64url(sealed envelope v2, AES-256-GCM, Family seed, key generation `keyGen` in the header — see §10). See `_context/cli-peer/CONTRACT.md` § Family crypto |
| **L2 Frame** | One UTF-8 JSON object per DataChannel text message; size cap; strict schema; sender binding |
| **L3 RPC** | Request / response correlation, timeouts, streams, idempotency, disconnect handling |
| **L4 Negotiation** | `wireProtocol`, `features`, `capabilities` via `peer_announce` (and door hello) |
| **L5 Operations** | `open_tabs`, `tabs_ops`, `nav_control`, `search_query`, `dom_list`, `tab_capture`, `settings_apply`, `file_transfer_*`, `storage_bridge_*`, `snapshot_file_*`, `snapshot_query`, `snapshot_ops`, … |

## 3. L2 Frame

1. A frame is one JSON object with a string `type`. Anything else is dropped.
2. Size: a receiver MUST drop text longer than `INBOUND_MESSAGE_MAX_BYTES` (200 000) **before** `JSON.parse`. Senders SHOULD stay under `WIRE_SOFT_CAP_BYTES` (180 000) and use the chunked stream messages above that. The CLI's WebRTC stack carries at most 65 536 bytes in one DataChannel message, so `file_transfer_*` and `settings_apply` senders keep each frame within `DATA_CHANNEL_FRAME_MAX_BYTES` (60 000).
3. Every length — frame, field, chunk — is counted in **UTF-8 bytes** in both languages (TS `utf8ByteLength` / `exceedsUtf8Bytes` in `shared/lib/features/format/utf8-text.ts`, Rust `str::len`). Clipping cuts only between code points (TS `clipUtf8`, Rust crate `bmxt-text`), so a character is never split.
4. Strings MUST be well-formed Unicode. A sender replaces lone surrogates with U+FFFD before serializing (`stringifyBusCommand`); otherwise `JSON.stringify` writes `\udXXX`, which the Rust reader rejects together with the whole frame.
5. **Unknown `type`**: log at debug level and ignore. It is not an error, and it MUST NOT be answered.
6. **Known `type`, invalid body**: drop and log a warning (`code` + JSON path). Do not reply.
7. Field rules (mirror serde):

   | Schema | Absent | Explicit `null` |
   |--------|--------|-----------------|
   | required | reject | reject (unless also nullable) |
   | nullable | → `null` | `null` |
   | optional | → absent | → absent |
   | defaulted | → default | **reject** |

   Unknown keys are ignored. `id` and `from` MUST be non-empty. String `maxBytes` (UTF-8 bytes), array `maxItems`, and integer `min`/`max` are enforced as declared in the manifest.
8. Cross-field rules that the per-field schema cannot express are listed in §8 and MUST be applied by both readers (e.g. `settings_apply`: `0 ≤ seq < total ≤ SETTINGS_APPLY_MAX_CHUNKS`).
9. **Sender binding**: the receiver knows which peer a DataChannel belongs to (`via`). A frame with `from !== via` MUST be dropped. Frames on a DataChannel whose peer is not yet bound are dropped as well (the first message does **not** bind a session).

## 4. L3 RPC

### 4.1 Correlation

- Requests carry a fresh `id` (opaque, ≤ 64 bytes recommended). Responses and stream frames carry `replyTo` = the request `id`.
- A response is accepted only from the peer the request was sent to. Otherwise it is dropped.
- Timeouts: `SYNC_REMOTE_QUERY_TIMEOUT_MS` (20 000) for queries; stream messages use their own longer timeouts. Stream frames carry `seq` (0-based, contiguous) and a final `eof`. A frame whose `seq` is not the next expected one is ignored (the channel is ordered, so this only happens with a faulty sender); the request completes on `eof` or ends by timeout. `file_transfer_get_chunk` is the exception: the browser places each chunk by `seq` and completes when every chunk has arrived (§8).

### 4.2 Idempotency

Requests marked `idempotent: false` in the manifest (`open_tabs`, `tabs_ops`, `bookmarks_import`, `bookmarks_ops`, `settings_apply`, `nav_control`, `snapshot_ops`) MAY carry `idempotencyKey` (≤ `IDEMPOTENCY_KEY_MAX_BYTES` = 192).

Receiver (feature `idempotency_key`):

| Situation (same `from` + key) | Action |
|-------------------------------|--------|
| First sight | Execute; remember the key |
| First sight, table full | Do **not** execute; reply with the request's `*_result`, `ok: false`, `detail: "busy"` |
| Seen, reply already sent | Do **not** execute; re-send the stored reply re-addressed to the new `id` |
| Seen, still executing | Do not execute; send the reply to this `id` too once it exists |

Keys are remembered for `IDEMPOTENCY_TTL_MS` (120 000) after first sight, at most `IDEMPOTENCY_MAX_KEYS` (256) per receiver. A key is **never forgotten inside its TTL**: when the table holds `IDEMPOTENCY_MAX_KEYS` keys that are all inside their TTL, a request with a new key gets `busy` (nothing runs, nothing is remembered). Evicting a live key would let a retry run twice (counterexample: `docs/spec/tla/BmxtWireL3_cap.cfg`).

Sender: a retry MUST reuse the key of the original attempt, and only within `IDEMPOTENCY_RETRY_WINDOW_MS` (90 000) of the first attempt. That window is below the TTL, so the receiver still remembers the key. After the window the outcome is reported as **unknown** and nothing is re-sent; the next attempt is a new request with a new key (counterexample for retries past the TTL: `BmxtWireL3_ttl.cfg`).

### 4.3 Disconnect norms

| Event | Controller behaviour |
|-------|---------------------|
| Connection state `failed` / `closed` | Fail every pending request to that peer **immediately** with `detail: "disconnected"` |
| Transient `disconnected` | Wait `DISCONNECTED_GRACE_MS` (5 000). If not `connected` again by then, fail as above |
| Reconnected | Nothing is replayed automatically. Streams are **not** resumed; the caller re-issues the query |
| Non-idempotent retry | Only on explicit user action, with the **same** `idempotencyKey`, within `IDEMPOTENCY_RETRY_WINDOW_MS` (§4.2) |
| `busy` reply | Nothing ran; the same key may be re-sent within the retry window |

Receiver behaviour on loss of the controller: see the nav lease (§6.2).

## 5. L4 Negotiation

`peer_announce` is sent by both sides after the DataChannel opens (and again when capabilities or the display name change):

| Field | Meaning |
|-------|---------|
| `wireProtocol` | Integer, currently `BMXT_WIRE_PROTOCOL = 2`. Mismatch → **warn**, keep the connection |
| `productVersion` | Diagnostics only |
| `features` | Closed vocabulary of **protocol** abilities of this build (static) |
| `capabilities` | Closed vocabulary of **runtime** abilities (may change during a session) |
| `browser` | Optional, ≤ 48 bytes. The sender's own browser kind (`chrome`, `brave`, `firefox`). The CLI omits it |
| `displayName` | Optional, ≤ 192 bytes. The sender's own display name (`sync -setname`) |

Unknown tokens are dropped on receipt. A peer that omits `capabilities` is "unknown", not "none".

The receiving browser passes `from`, `browser` and `displayName` to BMXt-gate, which records them in the sealed Family roster (only while the vault is unlocked with a Family). These are self-declarations from a Family member, checked against the DataChannel peer (`from`). An absent, unknown or unrecognised `browser` never erases a recorded kind, and an absent or blank `displayName` keeps the recorded name. A kind recorded this way only decides which standing grant the receiver **offers** (§9); a person still approves the hold.

### 5.1 Version rules

- Adding an **optional** field, a new message `type`, or a new feature / capability token does **not** bump `wireProtocol`.
- A new message type or union variant is sent only to peers that advertise the corresponding feature (`SYNC_WIRE_VARIANT_FEATURE`), because older receivers drop unknown variants.
- Renaming, removing, re-typing a field, or changing semantics **bumps** `wireProtocol`.

The spec name follows the protocol number: BMXT-WIRE/*N* describes `wireProtocol` *N*. Records written before 2026-12 (changelog, change reports, release notes) say BMXT-WIRE/1.

History:

| `wireProtocol` | Change |
|----------------|--------|
| 1 | Initial. Lengths in UTF-16 code units |
| 2 (2026-12) | Every length is counted in UTF-8 bytes (§3). Each field limit was multiplied by 3, because one UTF-16 code unit is at most 3 UTF-8 bytes: every value valid under protocol 1 is still valid. Frame and chunk caps (`INBOUND_MESSAGE_MAX_BYTES`, `WIRE_SOFT_CAP_BYTES`, `SETTINGS_APPLY_CHUNK_BYTES`) are physical sizes and keep their numbers. Strings must be well-formed (§3). There is no compatibility handling: a protocol-1 peer may reject a value that is longer than its old limit (for example 9 000 kana in `apply_typing.text`), and the mismatch is only warned |

### 5.2 BMXT-WIRE/2 additions (§34)

| Feature | Adds |
|---------|------|
| `idempotency_key` | Receiver de-duplicates by `idempotencyKey` (§4.2) |
| `nav_lease` | `nav_control` `start.leaseMs` and the `heartbeat` op (§6.2) |
| `nav_lease_ctl` | As a controller, this host always arms a lease before overlay ops; receivers refuse its overlay ops without one (§6.2) |
| `nav_result_typing` | Optional detail fields on `nav_control_result` (§6.3) |
| `capabilities` | `peer_announce.capabilities` |
| `security_grants` | Receiver approval and read grants (§9) |
| `storage_bridge` | CLI bridge mirror. Current browsers still require it but transfer files with `file_transfer`; the `storage_bridge_*` messages are legacy (§8) |
| `snapshot_file_open` | `snapshot_file_open` and the legacy `snapshot_file_stage` (§8) |
| `snapshot_remote` | `snapshot_query` and `snapshot_ops` (§8) |
| `nav_scroll` | `nav_control` op `scroll` (`policyPassive`). Senders MUST NOT send it to a peer that does not advertise the feature |
| `snapshot_scan` | `snapshot_ops` op `scan`. Senders MUST NOT send it to a peer that does not advertise the feature |
| `dom_list_paths` | `dom_list.paths`. Senders MUST NOT set the field for a peer that does not advertise the feature |
| `file_transfer` | `file_transfer_*` messages for CLI bridge files and open-cache copies (§8). Senders MUST NOT send them to a peer that does not advertise the feature; the browser then asks the user to update the CLI |

| Capability | Meaning |
|------------|---------|
| `translator:ja-en`, `translator:en-ja` | This host has a usable built-in Translator for the pair (Chrome) |
| `nav_remote_accept` | This host currently accepts `nav_control` from peers (`sync -remote-nav --on`) |

## 6. Remote nav (first L5 consumer)

### 6.1 Roles

`nav -enter --device <id> --tab <tabId>` on the controller arms nav against a peer tab. The controller's overlay keys become `nav_control` ops. Typing stays in the controller's prompt, where `translate -on` (Chrome Translator) may rewrite it. Only the final text crosses the wire, as `apply_typing`, when the user commits. The receiver's page never sees intermediate keystrokes.

Receiver policy: `sync -remote-nav --on|--off` (default **on**, so existing CLI / MCP `nav -click --device` flows keep working). When off, every `nav_control` is answered `ok: false, detail: "remote_nav_disabled"` and `nav_remote_accept` is not advertised.

### 6.2 Lease

- `start.leaseMs` ∈ [`NAV_LEASE_MIN_MS` 2 000, `NAV_LEASE_MAX_MS` 60 000]; outside → `detail: "bad_lease"`.
- The lease is keyed by (sender, tab). Any later `nav_control` from the same sender for that tab renews it; `heartbeat` renews it without other effects (`detail: "no_lease"` when none is active); `stop` releases it.
- On expiry the receiver clears pending typing and stops the overlay, so a vanished controller never leaves a page half-edited.
- Controllers send `heartbeat` at roughly a third of the lease (`NAV_LEASE_DEFAULT_MS` 15 s lease, `NAV_HEARTBEAT_MS` 5 s heartbeat).
- **Late ops.** Overlay ops are `move`, `click`, `key`, `jump_query`, `apply_typing`. When the sender advertised `nav_lease_ctl` and no lease is active for (sender, tab), the receiver MUST answer them `ok: false, detail: "no_lease"` (`NAV_NO_LEASE_DETAIL`) and MUST NOT run them; otherwise a late op could re-create typing or an overlay that no controller will clean up (`docs/spec/tla/BmxtNavLease`). `start`, `stop`, `heartbeat`, `clear_typing`, `scroll` (feature `nav_scroll`), and the path ops (`click_path`, `move_path`, `type_path`, which use no overlay) are not affected. Senders that do not advertise `nav_lease_ctl` (older CLI and extension builds) keep the former behaviour.
- A `no_lease` refusal ran nothing, so the receiver does not remember it in the idempotency table (§4.2): the same `idempotencyKey` re-sent after a new lease executes.
- A controller that receives `no_lease` re-sends `start` with `leaseMs` (even if it has not seen the peer's `nav_lease` advert yet, since the refusal proves support), then re-sends the op once with the same options. The re-started overlay begins from its start position; a second `no_lease` is reported to the user.

### 6.3 Result detail

`nav_control_result` MAY include `editableFocused`, `typingMultiline`, `initialValue` (≤ 24 000 bytes), `targetLabel` (≤ 1 536 bytes), `pageOrigin` (≤ 1 536 bytes), `activatedKind` (≤ 192 bytes), `activateError` (≤ 1 536 bytes), `jumpMatchCount`, `jumpMatchIndex`, `selectedPath` (≤ 128 items). When `editableFocused` is true the controller enters typing mode with `initialValue`.

### 6.4 Limits

- `apply_typing.text` and `type_path.text` ≤ `NAV_TEXT_MAX_BYTES` (24 000); `jump_query.query` ≤ 1 536 bytes; `key` / `code` ≤ 192 bytes; paths ≤ 128 segments.
- Overlay menu, text selection, and spatial resync are not carried by BMXT-WIRE/2; controllers report them as unavailable (`remote-unsupported`).

### 6.5 Disconnect during remote nav

| Phase | Outcome |
|-------|---------|
| Moving / clicking | Pending op fails fast (§4.3); the overlay error says the peer was lost |
| Typing (buffer in controller) | Nothing was sent yet; the buffer stays in the prompt |
| Commit in flight | Fails with `disconnected`; the controller **stays in typing mode**. Committing again after reconnect re-sends the same text with the **same** `idempotencyKey`, so it is never applied twice. After `IDEMPOTENCY_RETRY_WINDOW_MS` the controller reports the outcome as unknown instead of re-sending; the next commit is a new request |
| Controller gone | Receiver lease expires → typing cleared, overlay stopped |

## 7. Conformance

- Fixtures: `shared/manifest/wire-fixtures/valid.json` (MUST accept), `invalid.json` (MUST reject; `unknownType: true` cases MUST be classified as unknown type).
- TS: `tests/unit/features/sync/wire-conformance.test.ts`. Rust: `shared/crates/bmxt-sync-wire/tests/conformance.rs` (also round-trips every valid fixture).
- L3 behaviour: `tests/unit/features/sync/wire-l3-disconnect.test.ts`.
- `pnpm run verify` runs `cargo test -p bmxt-core -p bmxt-sync-wire -p bmxt-family -p bmxt-security -p bmxt-vault -p bmxt-gate` and the unit suite. Fuzz seeds include every valid fixture (`sync_wire_parse_text`).

## 8. Cross-field rules

| Message | Rule |
|---------|------|
| `settings_apply` | `setupSessionId`, `transferId` non-empty; `0 < total ≤ 100`; `seq < total`; `data` ≤ `SETTINGS_APPLY_CHUNK_BYTES` (120 000 UTF-8 bytes, §3). Senders split between code points so that each JSON-escaped chunk is at most `SETTINGS_APPLY_SEND_CHUNK_BYTES` (56 000) and the frame stays within `DATA_CHANNEL_FRAME_MAX_BYTES`. Receivers keep the 120 000 cap, so older peers still interoperate |
| `storage_bridge_put` | Legacy; current browsers use `file_transfer_*`. Feature `storage_bridge`. `transferId` and `relPath` non-empty; `browser` is `chrome` \| `brave` \| `firefox` and MUST match the sender's `peer_announce.browser`; `0 < total ≤ 100`; `seq < total`; `data` ≤ `SETTINGS_APPLY_CHUNK_BYTES`. `relPath` is an allowlisted relative path inside `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/`. CLI-only inbound; browsers reply `cli_only`. Empty `data` on a completed put of a non-`settings.json` path deletes that file |
| `storage_bridge_get` / `storage_bridge_list` | Legacy; current browsers use `file_transfer_get`. Same `browser` closed set. `relPath` on get is non-empty. CLI-only inbound; browsers reply `cli_only`. Get replies `storage_bridge_get_result` then contiguous `storage_bridge_get_chunk` frames ending in `eof`. `total` is the chunk count, `0` when the file is missing, and at most `SETTINGS_APPLY_MAX_CHUNKS`. List `files` has at most 520 allowlisted relative paths |
| `search_query` on the CLI | The CLI has no browser inventory. It answers `search -list` by searching snapshot Markdown directly under every `bridge/<browser>/bmxt-ui-settings/snapshots/` directory and skipping `snapshots/cache/`. Scopes that need a browser (`--history`, `--bookmark`, `--page`) return `ok: true` with no hits. A browser's local `search` also reads that browser's bridge snapshots that are not in its internal store through `file_transfer_get` when the localhost CLI advertises `file_transfer`. Remote `search_query` to a browser still searches that browser's internal snapshot store only. Snapshot hits MAY carry optional `path` and `store` (`internal` or `bridge`). Hits MAY also carry optional `absolutePath`, `dateAdded`, `lastVisitTime`, and `visitCount`. Omitting them does not bump `wireProtocol` |
| `snapshot_file_stage` | Legacy; current browsers use `file_transfer_begin` with `target: open_cache`. Feature `snapshot_file_open`. `transferId` and `fileName` non-empty; `fileName` is a snapshot Markdown name with no slashes; `browser` is `chrome` \| `brave` \| `firefox` and MUST match the sender's `peer_announce.browser`; `0 < total ≤ 100`; `seq < total`; `data` ≤ `SETTINGS_APPLY_CHUNK_BYTES`. The CLI writes the assembled bytes to `~/.config/bmxt/open-cache/<browser>/snapshots/<fileName>` (size ≤ `SNAPSHOT_MD_MAX_BYTES`). CLI-only inbound; browsers reply `cli_only`. Adding this type does not bump `wireProtocol` |
| `snapshot_file_open` | Feature `snapshot_file_open`. Same `browser` closed set. `store` is `internal` \| `bridge`. `path` is non-empty, ≤ 192 bytes, and jailed: `internal` opens the sender's open-cache file; `bridge` opens an existing jailed snapshot Markdown under `bridge/<browser>/`, including another browser's subdirectory. The CLI opens the file with the OS default app and replies `openedPath` on success. CLI-only inbound; browsers reply `cli_only`. Senders MUST check the feature and MUST NOT send these types to a peer that does not advertise it |
| `file_transfer_begin` | Feature `file_transfer`, class `setup`. `browser` is `chrome` \| `brave` \| `firefox` and MUST match the sender's `peer_announce.browser`. `transferId` ≤ 64 bytes. `target: bridge` takes an allowlisted relative `path` inside `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/`; `target: open_cache` takes a snapshot Markdown name and writes `~/.config/bmxt/open-cache/<browser>/snapshots/<path>`. `size` ≤ the destination's limit, `sha256` is 64 lowercase hex digits, and `total` MUST equal `ceil(size / FILE_TRANSFER_CHUNK_RAW_BYTES)` (36 000; at most `FILE_TRANSFER_MAX_CHUNKS` 1 500). `indexTitle`, `indexUrl`, and `indexSavedAt` are all present or all absent, and only for a listed `snapshots/*.md` on the bridge. The CLI refuses to overwrite a snapshot, rule, or index of an unknown version. `size: 0` commits at once (`written: true`) and deletes a bridge file other than `settings.json`. One upload per peer; a new begin discards an unfinished one. CLI-only inbound; browsers reply `cli_only` |
| `file_transfer_chunk` | `seq` is the next expected index. `data` is unpadded base64url of exactly `FILE_TRANSFER_CHUNK_RAW_BYTES` bytes, or the remainder on the last chunk. The reply's `received` counts chunks so far, and the sender keeps at most `FILE_TRANSFER_WINDOW` (8) chunks unacknowledged. After the last chunk the CLI checks SHA-256, writes a temporary file and renames it, then records the index entry in `snapshots/index.json`, and replies `written: true`. Any failure discards the upload. An upload idle for `FILE_TRANSFER_IDLE_TIMEOUT_MS` (60 000) or whose peer disconnects is discarded |
| `file_transfer_abort` | Discards the unfinished upload or stops the `file_transfer_get` stream with that `transferId`. Always replies `ok: true`. A file already committed stays |
| `file_transfer_get` | Same `browser` rule. `source: file` reads an allowlisted bridge `path`; `source: list` takes an empty `path` and returns the bridge file list as a UTF-8 JSON array of strings. Before a list or a read of `snapshots/index.json`, the CLI adds snapshot files missing from the index. The reply `file_transfer_get_result` carries `present`, `size`, `sha256`, and `total`, followed by `file_transfer_get_chunk` frames of the same layout as uploads. The browser verifies size and SHA-256 and gives up after `FILE_TRANSFER_IDLE_TIMEOUT_MS` without progress. CLI-only inbound; browsers reply `cli_only` |
| `snapshot_query` | Feature `snapshot_remote`, class `read`. `tabId` 0 means the receiver's current target tab. The receiver revalidates `op` in the Rust core. The reply is one `snapshot_query_result` when it fits in `SNAPSHOT_QUERY_CHUNK_BYTES` (30 000), otherwise `snapshot_query_chunk` frames whose `text` is concatenated. Failures are always a single frame. The sender ends the request with a failure when a chunk is out of order or the total exceeds `SNAPSHOT_QUERY_MAX_BYTES` (2 200 000). A receiver whose text is longer cuts it and appends a notice that the rest was left out |
| `snapshot_ops` | Feature `snapshot_remote`, class `mutate`. `tabId` 0 means the receiver's current target tab; an empty `rule` or `id` means none. The receiver revalidates `op` in the Rust core and runs the same local effect as its own prompt. The reply `text` is ≤ `SNAPSHOT_OPS_RESULT_MAX_BYTES` (30 000). `scan` (feature `snapshot_scan`) scrolls a watched tab, waits, and captures until the edge, a stuck position, or `maxSteps` (`0` = no step cap) |

## 9. Security grants (§35, feature `security_grants`)

Policy lives in `shared/crates/bmxt-security`, and the receiver state machine that applies it (hold queue, audit, grant and roster MAC checks) in `shared/crates/bmxt-gate` (Rust, both shipped to the extension through bmxt-core WASM; the TypeScript host only executes their effects). The wire only carries **requests and outcomes**; no message can create a grant — grants are made by a click on the receiving browser or by `sync -allow` typed there.

| Item | Rule |
|------|------|
| `policyClass` (schema) | Every request message is classified `read` / `mutate` / `dom` / `capture` / `setup` in `bmxt-sync-wire.json`; codegen emits the table to both languages (`policy_table.rs`). An unclassified message fails codegen |
| `reason` | Optional on every `mutate` request, ≤ `SECURITY_REASON_MAX_BYTES` (900 UTF-8 bytes), control / bidi characters rejected. Display only — never part of the decision |
| Mutate | Receiver evaluates the sender: an active window grant (browser senders only) or prompt session grant (other senders only) → run; otherwise **hold** (≤ `SECURITY_HOLD_TTL_MS` 60 000, queue `SECURITY_HOLD_MAX` 20, `SECURITY_HOLD_MAX_PER_SENDER` 5; a full queue rejects new holds, never evicts) |
| Prompt session grant (local only, §49) | Not on the wire. For a sender that is not a browser (CLI or unknown), the person approving a hold may choose `prompt_session`: later non-destructive `mutate` requests from that `from` run without a hold. Destructive ops (§9.1), and requests without an op of a type that has destructive ops, are always held and neither offer nor use it. Kept only in the receiving prompt window's gate memory (at most 32), never persisted. An active approval session is needed to give it only. It ends when the window closes or reloads, the sender's session ends (`disconnected` after `DISCONNECTED_GRACE_MS`), the key locks, or the user revokes it. It stops covering a sender that the roster later records as a browser |
| `hold_notice` | Receiver → sender: `{ holdFor, requestType, state: held \| approved \| denied \| expired \| rejected \| paused, waitMs? }`. The final outcome still arrives as the normal `*_result`. Senders accept it only from the peer the request went to |
| `waitExtends` / `paused` | Optional `waitExtends: true` on a `mutate` request means the sender extends its reply wait on `paused`. While the user answers that request in the receiver's approval picker (opening approval, password, confirmation code, grant choice), the receiver stops its hold clock and sends `paused` with `waitMs` (≤ `SECURITY_HOLD_NOTICE_WAIT_MAX_MS` 360 000); the sender then waits `waitMs` + 30 000. Stopped time is capped at `SECURITY_HOLD_PAUSE_MAX_MS` (300 000) per request; the clock restarts with the time that was left when the dialogue ends. Requests without `waitExtends` keep the plain TTL |
| `dom` / `capture` | Persistent per-peer grant on the receiver (default deny). Missing → result `detail: "peer_grant_denied:dom"` / `"peer_grant_denied:capture"` |
| `setup` | Passes the gate. `settings_apply` still requires the active, human-approved setup session (`setupSessionId`). `file_transfer_*`, `storage_bridge_*`, and `snapshot_file_*` are sent only to the localhost CLI; the CLI accepts Family-authenticated requests with a jailed path. Browsers refuse inbound requests of these types with `cli_only` |
| Passive / remote nav | Overlay-only nav ops (`policyPassive` in the manifest) never hold. `nav_control` while `sync -remote-nav` is off is denied before any hold |
| Non-transitivity | A grant is keyed by the **direct** sender (`from` bound to the DataChannel). Forwarded or relayed requests never inherit the original requester's grants |
| Sender timeout | `SECURITY_MUTATE_REPLY_TIMEOUT_MS` (90 000) for peers announcing `security_grants`; senders refuse mutations to peers without the feature. `snapshot_ops` `scan` waits 400 000 ms so an unbounded scan can finish (still under the hub RPC wait of 420 000) |

Result `detail` tokens: `hold_denied`, `hold_expired`, `hold_rejected`, `security_invalid_reason`, `security_unknown_request`, `security_invalid_request`, `peer_grant_denied:dom`, `peer_grant_denied:capture`. Senders map them to localized guidance (never shown raw).

### 9.1 Destructive operations are explicit opt-in

An op is **destructive** when it closes or removes browser state: in BMXT-WIRE/2 the union variants marked `destructive: true` in `bmxt-sync-wire.json` — `tabs_ops` `close_tabs` / `close_windows` / `close_group`, `bookmarks_ops` `remove`, and `snapshot_ops` `rule_delete`. The same rules govern the host-local close that may follow a wire operation (for example closing the local tabs after `open_tabs`). These rules are normative for every host; "MUST" / "MUST NOT" are as in RFC 2119.

| # | Rule |
|---|------|
| D1 Explicit declaration | A sender MUST send a destructive op only as the direct result of an explicit user declaration for that request: a dedicated destructive command (`close …`, `tab -close`, `bookmark -remove`, `snapshot -rule-delete`, the picker `close` action) or an explicit option on a compound command (`--close`). No setting, default, remembered choice, inference, LLM `reason`, or pipe stage may stand in for that declaration |
| D2 Off by default | Every compound operation that may end with a destructive step (send, move or pull between devices) MUST keep the source by default. `--close`-style options are off unless typed, and MUST NOT be switched on by a setting |
| D3 Separate request | A destructive op is always its own `mutate` request (one `op` per request) and is never folded into a non-destructive request. Example: `tab -pull` (peer tabs → this browser; the tab picker only builds this line) opens the tabs here; only with `--close` does it then send `tabs_ops` `close_tabs` to the peer as a separate request |
| D4 Only what succeeded | When a destructive step follows a non-destructive one, it MUST name only the items the first step completed (`openedUrls` of `open_tabs_result`, tabs a pull actually opened). A partial failure never widens the close |
| D5 Always held | A destructive op is `mutate` and MUST NOT be `policyPassive` (codegen rejects the combination); the receiver applies §9 to it like any other mutation, except that a prompt session grant never covers it |
| D6 Marking | A new variant that closes, removes, deletes or clears user state MUST be marked `destructive: true`. Codegen emits the list to both languages (`SYNC_BUS_DESTRUCTIVE_OPS` in `wire.gen.ts`, `DESTRUCTIVE_OPS` in `policy_table.rs`) |

Enforcement: `pnpm run check:wire-destructive` (part of `verify`) fails CI when a destructive op is built outside the explicit-command senders (the `close` / `tab -pull --close` effect handlers and the CLI adapter), or when a close-after flag is switched on outside the parsers that read an explicit `--close`. `destructive` is schema metadata only; it changes no bytes on the wire and does not bump `wireProtocol` (§5.1).

## 10. Key generations and invite v2 (§36)

The Family key and every artifact derived from it carry a **key generation** `keyGen` (monotonic integer; `1` = pre-§36 plain-text keys, `2` = current). Logic: `shared/crates/bmxt-vault` (`generation.rs`, `invite.rs`), `shared/crates/bmxt-family` (`seal.rs`); the extension uses the same code through bmxt-core WASM.

| Item | Rule |
|------|------|
| Sealed envelope (handshake, door hello, CLI setup) | Plain header field `keyGen`. A missing field means `1`. The AES-GCM AAD includes `g<keyGen>` and the HKDF info is `bmxt-family/g<keyGen>/sync`, so keys of different generations never decrypt each other's envelopes |
| Judgement before decryption | Receivers read `keyGen` **before** any decryption. Older than own → refuse with "discard old data and re-join" guidance. Newer than own → refuse with "update BMXt" guidance. Equal → decrypt. Never fall back to another generation |
| Invite | `bmxt-inv2.` + base64url(JSON `{ v: 2, keyGen, kdf, nonce, ct }`), ≤ 4096 bytes (ASCII), whitespace ignored. `kdf` = `{ alg: "argon2id", mKib, t, p, salt }` (ranges: `mKib` 19 456–131 072, `t` 2–10, `p` 1–4, salt 16 bytes). `ct` = AES-256-GCM over `{ familyId, seedB64, fromDeviceId, fromDisplayName }` with the issuer's `invite` sub-key; AAD `bmxt-inv2\|g<keyGen>\|argon2id\|mKib\|t\|p\|salt`. The joiner derives the key from the password typed by a person |
| Legacy invite | `bmxt1.…` is refused with guidance (never decoded) |
| Grants MAC (local only) | Not on the wire. Persistent / time-limited grants are HMAC'd with the vault `grants` sub-key over a canonical text (`bmxt-grants\|g2\|{peer\|window}` + sorted lines); mismatch or a locked vault = no grants |
| Passwords | Never on the wire, the door, MCP, CLI arguments, or the environment. The daemon receives already derived keys once over its stdin pipe from `bmxt daemon -start` |
