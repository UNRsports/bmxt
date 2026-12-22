---------------------------- MODULE BmxtWireL3 ----------------------------
(***************************************************************************)
(* EN: BMXT-WIRE/2 §4.2 idempotency (receiver de-duplication by           *)
(*     `idempotencyKey`) checked against the §6.5 promise that a commit    *)
(*     re-sent with the same key "is never applied twice".                 *)
(*                                                                         *)
(*     Time is discrete (one `Tick` = one unit). The receiver remembers    *)
(*     keys for TTL units and at most CAP keys (oldest first evicted). A   *)
(*     sender retries with the same key on explicit user action, with no   *)
(*     time limit in the current text (Fixed = FALSE).                     *)
(*                                                                         *)
(*     Fixed = TRUE models the proposed amendment (docs/spec/tla/README):  *)
(*       - a sender re-sends a key only while it is younger than TTL;      *)
(*       - a full receiver refuses a new key (`busy`) instead of evicting  *)
(*         a key that is still inside its TTL.                             *)
(*                                                                         *)
(* JA: BMXT-WIRE/2 §4.2 の冪等性（`idempotencyKey` による受信側の重複排除） *)
(*     が、§6.5 の「同じキーで再送したコミットは二重に適用されない」を守るか *)
(*     を確かめる。時間は離散（Tick 1 回 = 1 単位）。受信側はキーを TTL 単位 *)
(*     の間、最大 CAP 件まで覚える（古いものから追い出す）。現行の文面では  *)
(*     送信側の再送に時間制限がない（Fixed = FALSE）。Fixed = TRUE は修正案。 *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Keys,        \* EN: idempotency keys in play / JA: 使われるキー
    TTL,         \* EN: remember time (120 s in the spec) / JA: 記憶時間
    CAP,         \* EN: remembered-key cap (256 in the spec) / JA: 記憶件数の上限
    MaxTime,     \* EN: bound for model checking / JA: 検査用の時間の上限
    MaxRetries,  \* EN: re-sends per key / JA: キーごとの再送回数
    Fixed        \* EN: TRUE = proposed amendment / JA: TRUE = 修正案

ASSUME TTL \in Nat /\ CAP \in Nat \ {0} /\ MaxTime \in Nat /\ MaxRetries \in Nat
ASSUME Fixed \in BOOLEAN

VARIABLES
    now,       \* EN: current time / JA: 現在時刻
    cache,     \* EN: remembered keys, oldest first / JA: 記憶中のキー（古い順）
    applied,   \* EN: executions per key / JA: キーごとの実行回数
    attempts,  \* EN: deliveries per key / JA: キーごとの配送回数
    sentAt     \* EN: time of the first attempt / JA: 初回送信の時刻

vars == <<now, cache, applied, attempts, sentAt>>

Entry == [key : Keys, seen : 0..MaxTime]

TypeOK ==
    /\ now \in 0..MaxTime
    /\ cache \in Seq(Entry)
    /\ applied \in [Keys -> Nat]
    /\ attempts \in [Keys -> 0..(MaxRetries + 1)]
    /\ sentAt \in [Keys -> 0..MaxTime]

Init ==
    /\ now = 0
    /\ cache = <<>>
    /\ applied = [k \in Keys |-> 0]
    /\ attempts = [k \in Keys |-> 0]
    /\ sentAt = [k \in Keys |-> 0]

\* EN: An entry still inside its TTL. JA: TTL 内の記録。
Fresh(e) == now - e.seen <= TTL

\* EN: Keep the newest n entries. JA: 新しい n 件を残す。
Newest(c, n) ==
    IF Len(c) > n THEN SubSeq(c, Len(c) - n + 1, Len(c)) ELSE c

Known(c, k) == \E i \in 1..Len(c) : c[i].key = k

\* EN: The receiver prunes before looking the key up (TTL, then cap).
\* JA: 受信側はキーを引く前に掃除する（TTL、次に件数上限）。
Pruned == Newest(SelectSeq(cache, Fresh), CAP)

MayRetry(k) ==
    IF Fixed THEN now - sentAt[k] < TTL ELSE TRUE

\* EN: One delivery of key k (first attempt or a retry with the same key).
\* JA: キー k の配送 1 回（初回、または同じキーでの再送）。
Deliver(k) ==
    /\ attempts[k] <= MaxRetries
    /\ attempts[k] > 0 => MayRetry(k)
    /\ LET c0 == Pruned IN
        IF Known(c0, k)
        THEN /\ cache' = c0
             /\ UNCHANGED applied
        ELSE IF Fixed /\ Len(c0) >= CAP
        THEN /\ cache' = c0              \* EN: refused as busy / JA: busy で拒否
             /\ UNCHANGED applied
        ELSE /\ cache' = Append(Newest(c0, CAP - 1), [key |-> k, seen |-> now])
             /\ applied' = [applied EXCEPT ![k] = @ + 1]
    /\ attempts' = [attempts EXCEPT ![k] = @ + 1]
    /\ sentAt' = IF attempts[k] = 0 THEN [sentAt EXCEPT ![k] = now] ELSE sentAt
    /\ UNCHANGED now

Tick ==
    /\ now < MaxTime
    /\ now' = now + 1
    /\ UNCHANGED <<cache, applied, attempts, sentAt>>

Next == Tick \/ \E k \in Keys : Deliver(k)

Spec == Init /\ [][Next]_vars

\* EN: §6.5 — a commit re-sent with the same key is never applied twice.
\* JA: §6.5 — 同じキーで再送したコミットは二重に適用されない。
NoDoubleApply == \A k \in Keys : applied[k] <= 1

=============================================================================
