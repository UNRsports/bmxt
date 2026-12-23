---------------------------- MODULE BmxtNavLease ----------------------------
(***************************************************************************)
(* EN: BMXT-WIRE/2 §6.2 nav lease for one (sender, tab). The controller    *)
(*     sends `start` then a `heartbeat` every H units; each message        *)
(*     reaches the receiver within D units (or is lost when Lossy). The    *)
(*     receiver arms the lease for L units on `start`, renews it on every  *)
(*     later message, and on expiry clears pending typing and stops the    *)
(*     overlay. Time may not pass a due expiry, a due heartbeat or a due   *)
(*     delivery (standard discrete-time encoding).                         *)
(*                                                                         *)
(*     NoOrphanTyping: once the controller is gone, the page is clean      *)
(*     within D + L units.                                                 *)
(*     AliveKeepsLease: without loss, a live controller never loses its    *)
(*     lease (holds when H + D < L; §6.2 recommends H about L / 3).        *)
(*                                                                         *)
(*     Typing is an `apply_typing` message, so it can arrive late, after   *)
(*     the lease expired. RejectWithoutLease = FALSE is the current        *)
(*     receiver (the op runs even when there is no lease to renew);        *)
(*     TRUE is the proposed rule (`no_lease`, nothing runs).               *)
(*                                                                         *)
(* JA: BMXT-WIRE/2 §6.2 の nav リース（送信元 · タブ 1 組）。制御側は start  *)
(*     の後 H 単位ごとに heartbeat を送り、各メッセージは D 単位以内に届く   *)
(*     （Lossy なら失われうる）。受信側は start で L 単位のリースを張り、以後 *)
(*     のメッセージで延長し、期限切れで入力を破棄して overlay を止める。      *)
(*     NoOrphanTyping: 制御側が消えたら D + L 単位以内にページは元に戻る。   *)
(*     AliveKeepsLease: 損失がなければ、生きている制御側のリースは切れない。 *)
(*     入力は `apply_typing` メッセージなので、リース切れの後に遅れて届き   *)
(*     うる。RejectWithoutLease = FALSE は現行の受信側（延長するリースが    *)
(*     なくても操作を実行）、TRUE は修正案（`no_lease` で何も実行しない）。  *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    L,        \* EN: lease length / JA: リース長
    H,        \* EN: heartbeat interval / JA: heartbeat の間隔
    D,        \* EN: maximum delivery delay / JA: 配送遅延の上限
    MaxTime,  \* EN: bound for model checking / JA: 検査用の時間の上限
    Lossy,    \* EN: messages may be lost / JA: メッセージが失われうる
    RejectWithoutLease \* EN: TRUE = proposed rule / JA: TRUE = 修正案

ASSUME L \in Nat \ {0} /\ H \in Nat \ {0} /\ D \in Nat /\ MaxTime \in Nat
ASSUME Lossy \in BOOLEAN /\ RejectWithoutLease \in BOOLEAN

NoDeadline == MaxTime + L + 1

VARIABLES
    now,
    ctrl,        \* EN: "idle" | "driving" | "gone"
    lastSent,    \* EN: time of the last message sent by the controller
    goneAt,      \* EN: time the controller vanished
    inflight,    \* EN: messages on the wire: [kind, by] (by = latest delivery time)
    deadline,    \* EN: lease deadline, NoDeadline when no lease is active
    typing,      \* EN: the page holds pending typing / JA: ページに未確定の入力がある
    lostWhileAlive \* EN: the lease expired while the controller was still driving

vars == <<now, ctrl, lastSent, goneAt, inflight, deadline, typing, lostWhileAlive>>

Msg == [kind : {"start", "heartbeat", "type"}, by : 0..(MaxTime + D)]

Active == deadline # NoDeadline

TypeOK ==
    /\ now \in 0..MaxTime
    /\ ctrl \in {"idle", "driving", "gone"}
    /\ lastSent \in 0..MaxTime
    /\ goneAt \in 0..MaxTime
    /\ inflight \subseteq Msg
    /\ deadline \in 0..NoDeadline
    /\ typing \in BOOLEAN
    /\ lostWhileAlive \in BOOLEAN

Init ==
    /\ now = 0
    /\ ctrl = "idle"
    /\ lastSent = 0
    /\ goneAt = 0
    /\ inflight = {}
    /\ deadline = NoDeadline
    /\ typing = FALSE
    /\ lostWhileAlive = FALSE

Start ==
    /\ ctrl = "idle"
    /\ ctrl' = "driving"
    /\ lastSent' = now
    /\ inflight' = inflight \cup {[kind |-> "start", by |-> now + D]}
    /\ UNCHANGED <<now, goneAt, deadline, typing, lostWhileAlive>>

Heartbeat ==
    /\ ctrl = "driving"
    /\ now - lastSent >= H
    /\ lastSent' = now
    /\ inflight' = inflight \cup {[kind |-> "heartbeat", by |-> now + D]}
    /\ UNCHANGED <<now, ctrl, goneAt, deadline, typing, lostWhileAlive>>

Vanish ==
    /\ ctrl = "driving"
    /\ ctrl' = "gone"
    /\ goneAt' = now
    /\ UNCHANGED <<now, lastSent, inflight, deadline, typing, lostWhileAlive>>

Deliver(m) ==
    /\ m \in inflight
    /\ inflight' = inflight \ {m}
    /\ deadline' =
        IF m.kind = "start" THEN now + L
        ELSE IF Active THEN now + L
        ELSE deadline                    \* EN: nothing to renew / JA: 延長するリースがない
    /\ typing' =
        IF m.kind # "type" THEN typing
        ELSE IF Active THEN TRUE
        ELSE IF RejectWithoutLease THEN typing   \* EN: no_lease, not run / JA: no_lease で実行しない
        ELSE TRUE                                \* EN: runs without a lease / JA: リースなしで実行
    /\ UNCHANGED <<now, ctrl, lastSent, goneAt, lostWhileAlive>>

Lose(m) ==
    /\ Lossy
    /\ m \in inflight
    /\ inflight' = inflight \ {m}
    /\ UNCHANGED <<now, ctrl, lastSent, goneAt, deadline, typing, lostWhileAlive>>

\* EN: The controller sends `apply_typing` (it also renews the lease when it arrives).
\* JA: 制御側が `apply_typing` を送る（届けばリースも延長する）。
Type ==
    /\ ctrl = "driving"
    /\ inflight' = inflight \cup {[kind |-> "type", by |-> now + D]}
    /\ UNCHANGED <<now, ctrl, lastSent, goneAt, deadline, typing, lostWhileAlive>>

Expire ==
    /\ Active
    /\ now >= deadline
    /\ deadline' = NoDeadline
    /\ typing' = FALSE
    /\ lostWhileAlive' = (lostWhileAlive \/ ctrl = "driving")
    /\ UNCHANGED <<now, ctrl, lastSent, goneAt, inflight>>

Tick ==
    /\ now < MaxTime
    /\ Active => now < deadline
    /\ ctrl = "driving" => now - lastSent < H
    /\ \A m \in inflight : m.by > now
    /\ now' = now + 1
    /\ UNCHANGED <<ctrl, lastSent, goneAt, inflight, deadline, typing, lostWhileAlive>>

Next ==
    \/ Start
    \/ Heartbeat
    \/ Vanish
    \/ Type
    \/ Expire
    \/ Tick
    \/ \E m \in inflight : Deliver(m) \/ Lose(m)

Spec == Init /\ [][Next]_vars

NoOrphanTyping ==
    (ctrl = "gone" /\ now > goneAt + D + L) => (~Active /\ ~typing)

AliveKeepsLease == ~lostWhileAlive

=============================================================================
