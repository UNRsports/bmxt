------------------------- MODULE BmxtWireDisconnect -------------------------
(***************************************************************************)
(* EN: BMXT-WIRE/2 §4.3 disconnect norms on the controller side, for one   *)
(*     peer. Requests wait for a reply. `failed` / `closed` fails every    *)
(*     pending request at once; a transient `disconnected` starts a grace  *)
(*     timer of GRACE units that `connected` cancels, and when it fires    *)
(*     while still not connected every pending request fails. Nothing is   *)
(*     replayed: a reply that arrives for a request no longer pending is   *)
(*     dropped. A dead session's replies are gone with it. Time may not    *)
(*     pass a due timer (discrete-time encoding).                          *)
(*                                                                         *)
(*     PendingFailsOnDisconnect: no request is pending on a dead session.  *)
(*     GraceIsBounded: while disconnected, a pending request has waited at *)
(*     most GRACE units since the drop.                                    *)
(*     OneOutcome: a request ends once — a failed request never later      *)
(*     resolves as ok (late reply after reconnect).                        *)
(*                                                                         *)
(* JA: BMXT-WIRE/2 §4.3 の切断時の規範（制御側、相手 1 台）。要求は応答を  *)
(*     待つ。`failed` / `closed` で保留中の要求をすべて即座に失敗させる。    *)
(*     一時的な `disconnected` は GRACE 単位の猶予タイマーを張り、          *)
(*     `connected` で取り消す。まだ接続していない状態でタイマーが切れたら    *)
(*     保留中の要求をすべて失敗させる。自動の再送はしない。保留でなくなった *)
(*     要求への応答は捨てる。死んだセッションの応答はセッションとともに消える。*)
(*     PendingFailsOnDisconnect: 死んだセッションに保留中の要求はない。      *)
(*     GraceIsBounded: 切断中、保留中の要求が待つのは切断から GRACE 単位まで。*)
(*     OneOutcome: 要求の結果は 1 度だけ（失敗した要求が後から ok にならない）。*)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Reqs,     \* EN: requests in play / JA: 使われる要求
    GRACE,    \* EN: DISCONNECTED_GRACE_MS in units / JA: 猶予
    MaxTime   \* EN: bound for model checking / JA: 検査用の時間の上限

ASSUME GRACE \in Nat \ {0} /\ MaxTime \in Nat

NoTimer == MaxTime + GRACE + 1

VARIABLES
    now,
    conn,      \* EN: "connected" | "disconnected" | "dead" (failed / closed)
    graceAt,   \* EN: time the grace timer started, NoTimer when none
    dropAt,    \* EN: time of the latest transient drop
    pending,   \* EN: requests waiting for a reply / JA: 応答待ちの要求
    replies,   \* EN: replies on the wire / JA: 経路上の応答
    outcome,   \* EN: "none" | "ok" | "disconnected"
    ends       \* EN: times each request was ended / JA: 要求ごとの終了回数

vars == <<now, conn, graceAt, dropAt, pending, replies, outcome, ends>>

TypeOK ==
    /\ now \in 0..MaxTime
    /\ conn \in {"connected", "disconnected", "dead"}
    /\ graceAt \in 0..NoTimer
    /\ dropAt \in 0..MaxTime
    /\ pending \subseteq Reqs
    /\ replies \subseteq Reqs
    /\ outcome \in [Reqs -> {"none", "ok", "disconnected"}]
    /\ ends \in [Reqs -> 0..2]

Init ==
    /\ now = 0
    /\ conn = "connected"
    /\ graceAt = NoTimer
    /\ dropAt = 0
    /\ pending = {}
    /\ replies = {}
    /\ outcome = [r \in Reqs |-> "none"]
    /\ ends = [r \in Reqs |-> 0]

FailAll(p) ==
    /\ outcome' = [r \in Reqs |-> IF r \in p THEN "disconnected" ELSE outcome[r]]
    /\ ends' = [r \in Reqs |-> IF r \in p THEN ends[r] + 1 ELSE ends[r]]

Send(r) ==
    /\ conn = "connected"
    /\ outcome[r] = "none"
    /\ r \notin pending
    /\ pending' = pending \cup {r}
    /\ UNCHANGED <<now, conn, graceAt, dropAt, replies, outcome, ends>>

\* EN: The peer answers a request it received (possibly after the controller gave up).
\* JA: 相手が受け取った要求に応答する（制御側が諦めた後のこともある）。
Answer(r) ==
    /\ conn # "dead"
    /\ outcome[r] # "none" \/ r \in pending
    /\ r \notin replies
    /\ replies' = replies \cup {r}
    /\ UNCHANGED <<now, conn, graceAt, dropAt, pending, outcome, ends>>

DeliverReply(r) ==
    /\ conn = "connected"
    /\ r \in replies
    /\ replies' = replies \ {r}
    /\ IF r \in pending
       THEN /\ pending' = pending \ {r}
            /\ outcome' = [outcome EXCEPT ![r] = "ok"]
            /\ ends' = [ends EXCEPT ![r] = @ + 1]
       ELSE UNCHANGED <<pending, outcome, ends>>   \* EN: late reply dropped / JA: 遅れた応答は捨てる
    /\ UNCHANGED <<now, conn, graceAt, dropAt>>

Drop ==
    /\ conn = "connected"
    /\ conn' = "disconnected"
    /\ dropAt' = now
    /\ graceAt' = IF graceAt = NoTimer THEN now ELSE graceAt
    /\ UNCHANGED <<now, pending, replies, outcome, ends>>

Reconnect ==
    /\ conn = "disconnected"
    /\ conn' = "connected"
    /\ graceAt' = NoTimer
    /\ UNCHANGED <<now, dropAt, pending, replies, outcome, ends>>

Die ==
    /\ conn # "dead"
    /\ conn' = "dead"
    /\ graceAt' = NoTimer
    /\ pending' = {}
    /\ replies' = {}
    /\ FailAll(pending)
    /\ UNCHANGED <<now, dropAt>>

\* EN: A new session after `failed` / `closed`. JA: failed / closed の後の新しいセッション。
NewSession ==
    /\ conn = "dead"
    /\ conn' = "connected"
    /\ UNCHANGED <<now, graceAt, dropAt, pending, replies, outcome, ends>>

GraceFires ==
    /\ graceAt # NoTimer
    /\ now - graceAt >= GRACE
    /\ graceAt' = NoTimer
    /\ IF conn # "connected"
       THEN /\ pending' = {}
            /\ FailAll(pending)
       ELSE UNCHANGED <<pending, outcome, ends>>
    /\ UNCHANGED <<now, conn, dropAt, replies>>

Tick ==
    /\ now < MaxTime
    /\ graceAt # NoTimer => now - graceAt < GRACE
    /\ now' = now + 1
    /\ UNCHANGED <<conn, graceAt, dropAt, pending, replies, outcome, ends>>

Next ==
    \/ Drop
    \/ Reconnect
    \/ Die
    \/ NewSession
    \/ GraceFires
    \/ Tick
    \/ \E r \in Reqs : Send(r) \/ Answer(r) \/ DeliverReply(r)

Spec == Init /\ [][Next]_vars

PendingFailsOnDisconnect == conn = "dead" => pending = {}

GraceIsBounded ==
    (conn = "disconnected" /\ pending # {}) =>
        (graceAt # NoTimer /\ now - dropAt <= GRACE)

OneOutcome == \A r \in Reqs : ends[r] <= 1

=============================================================================
