/**
 * EN: Handshake role names. Which side offers is decided in Rust
 *     (`bmxt_sync::mesh::connect_role_for_peer`, via `sync-decide.ts`).
 * JA: 握手の役割の名前。どちらが offer するかは Rust
 *     （`bmxt_sync::mesh::connect_role_for_peer`、`sync-decide.ts` 経由）が決める。
 */
export type SyncConnectRole = "offer" | "answer"
