# BMXT-WIRE/1 TLA+ models (todo §39.C)

EN: Small TLA+ models of the BMXT-WIRE/1 receiver rules in [`../bmxt-wire.md`](../bmxt-wire.md), checked with TLC by `pnpm run tla` (local only, needs Java 11+; the TLA+ tools jar is downloaded once into `.cache/tla/` and verified against a pinned SHA-256).
JA: [`../bmxt-wire.md`](../bmxt-wire.md) の受信側の規則を表す小さな TLA+ モデル。`pnpm run tla` で TLC により検査する（ローカル専用、Java 11 以上。TLA+ ツールの jar は `.cache/tla/` に一度だけ取得し、固定した SHA-256 で照合する）。

| Model / config | Checks | Expected |
|----------------|--------|----------|
| `BmxtWireL3` / `BmxtWireL3_ttl` | former §4.2, key forgotten after the TTL, unbounded retry | `NoDoubleApply` **violated** |
| `BmxtWireL3` / `BmxtWireL3_cap` | former §4.2, key evicted by the cap | `NoDoubleApply` **violated** |
| `BmxtWireL3` / `BmxtWireL3_fixed` | current §4.2 (amendment below) | holds |
| `BmxtWireDisconnect` / `BmxtWireDisconnect` | §4.3: fail fast on failed / closed, bounded grace, no replay, late replies dropped | `PendingFailsOnDisconnect`, `GraceIsBounded`, `OneOutcome` hold |
| `BmxtNavLease` / `BmxtNavLease` | §6.2, heartbeat ≈ L/3, no loss | `NoOrphanTyping`, `AliveKeepsLease` hold |
| `BmxtNavLease` / `BmxtNavLease_lossy` | §6.2 with message loss, former receiver / senders without `nav_lease_ctl` (a nav op runs without a lease) | `NoOrphanTyping` **violated** |
| `BmxtNavLease` / `BmxtNavLease_lossy_fixed` | same, current rule for `nav_lease_ctl` senders (`no_lease`, nothing runs) | `NoOrphanTyping` holds |
| `BmxtNavLease` / `BmxtNavLease_slow` | heartbeat + delay = lease | `AliveKeepsLease` **violated** |

The script fails when any model's result differs from this table, so a model of the current text that suddenly passes (or a fixed model that fails) is noticed.

## Finding: §4.2 limits vs. the §6.5 promise

EN: §6.5 says a commit re-sent after reconnect with the same `idempotencyKey` "is never applied twice". §4.2 only remembers a key for 120 s and at most 256 keys (oldest evicted), while §4.3 lets the user retry at any later time. TLC finds two shortest counterexamples:

1. **TTL** (`BmxtWireL3_ttl`): deliver `k1` → time passes beyond the TTL → the user commits again with `k1` → the receiver no longer knows `k1` and executes it a second time.
2. **Cap** (`BmxtWireL3_cap`, cap 2): deliver `k1`, `k2`, `k3` → `k1` is evicted although it is still inside its TTL → retry `k1` → executed twice.

JA: §6.5 は「再接続後に同じ `idempotencyKey` で送り直したコミットは二重に適用されない」とするが、§4.2 はキーを 120 秒・最大 256 件しか覚えず（古いものから追い出す）、§4.3 は利用者がいつでも再送できる。TLC は最短の反例を 2 つ示す: (1) TTL を過ぎてから同じキーで再送すると再実行される、(2) TTL 内でも上限で追い出されたキーを再送すると再実行される。

## Amendment (applied to `bmxt-wire.md` §4.2 · §4.3 · §6.5)

The `_ttl` / `_cap` configs keep modelling the former text so the counterexamples stay reproducible.

EN — the `BmxtWireL3_fixed` model checks exactly these two rules:

- **§4.2 receiver:** a key is never evicted while it is younger than the TTL. When the table is full of keys inside their TTL, a request with a **new** key is refused with `detail: "busy"` (not executed; the sender may retry with the same key). Expired keys are pruned first, as today.
- **§4.3 / §6.5 sender:** a non-idempotent request is re-sent with the same key only while the key is younger than `IDEMPOTENCY_RETRY_WINDOW_MS`, which MUST be less than the receiver TTL (suggest 90 000 against the 120 000 TTL, leaving room for delivery delay). After the window the controller does **not** re-send: it reports the outcome as unknown ("the page may already contain the text") and a new commit is an explicit new request with a new key.
- §6.5's sentence then reads: "Committing again within `IDEMPOTENCY_RETRY_WINDOW_MS` re-sends the same text with the same `idempotencyKey`, so it is never applied twice; later, the controller reports the outcome as unknown instead of re-sending."

JA — `BmxtWireL3_fixed` はこの 2 規則をそのまま検査する:

- **§4.2 受信側:** TTL 内のキーは追い出さない。TTL 内のキーで表が満杯なら、**新しい**キーの要求は `detail: "busy"` で拒否する（実行しない。送信側は同じキーで再送してよい）。期限切れのキーは従来どおり先に掃除する。
- **§4.3 / §6.5 送信側:** 非冪等な要求を同じキーで送り直せるのは、キーが `IDEMPOTENCY_RETRY_WINDOW_MS` より若い間だけ。この値は受信側の TTL より小さくなければならない（TTL 120 000 に対し 90 000 を提案。配送遅延の余裕）。期限を過ぎたら送り直さず、結果不明（「ページに既に入っているかもしれない」）と伝え、新しいコミットは新しいキーの新しい要求とする。

Implementation: constants `IDEMPOTENCY_TTL_MS` · `IDEMPOTENCY_MAX_KEYS` · `IDEMPOTENCY_RETRY_WINDOW_MS` in `shared/manifest/bmxt-sync-wire.json` (generated into TS and Rust). Receiver: `shared/lib/features/sync/bus/idempotency-cache.ts` returns `busy`, and the bus sends the matching `*_result` built by Rust (`bmxt_gate::json_api::idempotency_busy_reply_json`). Sender: the remote nav driver (`shared/lib/features/nav/nav-tab-driver.ts`) stops re-sending a commit after the retry window and reports `commit-outcome-unknown`. The CLI does not send `idempotencyKey` yet.

## Lease (§6.2)

EN: With no loss and heartbeat interval H, delivery delay D and lease L, a live controller keeps its lease exactly when H + D < L (`BmxtNavLease_slow` shows the expiry at H + D = L). §6.2's "heartbeat at roughly a third of the lease" satisfies this as long as the delay stays below two thirds of the lease. Without loss, once the controller is gone the page is clean within D + L (`NoOrphanTyping`). The implementation uses a 15 s lease and a 5 s heartbeat, so this holds while the delay stays below 10 s.
JA: 損失がなく、heartbeat 間隔 H・配送遅延 D・リース L のとき、生きている制御側がリースを保てるのは H + D < L のときに限る（`BmxtNavLease_slow` は H + D = L で切れる例を示す）。§6.2 の「リースの約 3 分の 1 で heartbeat」は、遅延がリースの 3 分の 2 未満なら満たす。損失がなければ、制御側が消えてから D + L 以内にページは元に戻る（`NoOrphanTyping`）。実装は 15 秒のリース · 5 秒の heartbeat なので、遅延 10 秒未満で成り立つ。

## Finding: a late `apply_typing` after the lease expired (§6.2)

EN: Typing is modelled as an `apply_typing` message, so it can arrive after the lease expired. The receiver (`shared/lib/features/sync/bus/apply-remote-nav-control.ts`) renews the lease for every nav op but runs the op even when there is no lease to renew. With loss, TLC's shortest counterexample (`BmxtNavLease_lossy`): `start` is lost → `apply_typing` arrives → typing is applied with no lease → the controller vanishes → nothing ever clears the page. The realistic path on a reliable DataChannel: a disconnect longer than the lease (15 s) expires it, and after reconnect the controller re-sends the commit (§6.5) — which runs without a lease. With the proposed rule (a nav op other than `start` for a (sender, tab) without an active lease gets `detail: "no_lease"` and does not run, as `heartbeat` already does) `NoOrphanTyping` holds (`BmxtNavLease_lossy_fixed`).

Applied (§6.2, 2026-12-22): the receiver refuses overlay ops (`move`, `click`, `key`, `jump_query`, `apply_typing`) with `no_lease` when the sender advertised the new feature `nav_lease_ctl` and holds no lease. Senders without that feature (older CLI / extension builds, which never arm a lease) keep the former behaviour, so `BmxtNavLease_lossy` stays as the model of the former receiver, like `_ttl` / `_cap`. A `no_lease` refusal is not remembered by the idempotency table, so the controller can re-arm and re-send the same key.

JA: 入力を `apply_typing` メッセージとして表すと、リース切れの後に届きうる。受信側（`apply-remote-nav-control.ts`）は nav 操作ごとにリースを延長するが、延長するリースがなくても操作を実行する。損失ありの最短反例（`BmxtNavLease_lossy`）: `start` が失われる → `apply_typing` が届く → リースなしで入力が入る → 制御側が消える → ページを戻すものがない。確実な DataChannel での現実の経路: リース（15 秒）より長い切断でリースが切れ、再接続後に制御側が確定を再送（§6.5）すると、リースなしで実行される。修正案（リースが有効でない (送信元, タブ) への `start` 以外の nav 操作は、`heartbeat` と同じく `detail: "no_lease"` で実行しない）では `NoOrphanTyping` が成り立つ（`BmxtNavLease_lossy_fixed`）。

反映済み（§6.2、2026-12-22）: 送信元が新しい申告項目 `nav_lease_ctl` を申告していてリースを持たないとき、受信側は overlay 操作（`move`・`click`・`key`・`jump_query`・`apply_typing`）を `no_lease` で断る。この項目を申告しない送信元（リースを張らない古い CLI・拡張機能）は従来どおりなので、`BmxtNavLease_lossy` は `_ttl` / `_cap` と同じく従来の受信側のモデルとして残す。`no_lease` の断りは冪等性の表に記録しないので、操作側はリースを張り直して同じキーで再送できる。

## Disconnect norms (§4.3)

EN: `BmxtWireDisconnect` follows the controller in `shared/lib/features/sync/adapters/webrtc-command-bus.ts`: `failed` / `closed` fail every pending request at once, `disconnected` starts one grace timer that `connected` cancels, the timer fails what is still pending if the peer is not connected, and a reply to a request that already ended is dropped. All three properties hold: no request stays pending on a dead session, nothing waits longer than the grace while disconnected, and a request ends exactly once (a failed request never turns into ok when a late reply arrives after reconnect).
JA: `BmxtWireDisconnect` は `webrtc-command-bus.ts` の制御側をそのまま表す: `failed` / `closed` で保留中の要求をすべて即座に失敗させ、`disconnected` は猶予タイマーを 1 つ張って `connected` で取り消し、タイマーが切れたときに未接続なら残りを失敗させ、終わった要求への応答は捨てる。3 つの性質（死んだセッションに保留が残らない · 切断中に猶予より長く待たない · 要求の結果は 1 度だけで、再接続後に遅れた応答が来ても失敗が ok に変わらない）はすべて成り立つ。
