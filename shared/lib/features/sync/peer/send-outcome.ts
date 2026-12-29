/** EN: Why a DataChannel send did not go out. */
export type PeerSendFailure = "not_connected" | "buffer_full" | "too_large" | "send_error"

export type PeerSendOutcome = { ok: true } | { ok: false; reason: PeerSendFailure }

/** EN: DataChannel message limit assumed when the transport does not report one. */
export const DEFAULT_DATA_CHANNEL_MAX_MESSAGE_BYTES = 65_536

/** EN: True when a frame of `bytes` cannot be sent on a channel limited to `limit`. */
export function exceedsDataChannelLimit(bytes: number, limit: number | undefined): boolean {
  const max = typeof limit === "number" && limit > 0 ? limit : DEFAULT_DATA_CHANNEL_MAX_MESSAGE_BYTES
  return bytes > max
}
