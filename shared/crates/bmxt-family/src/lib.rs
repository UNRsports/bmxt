//! EN: Family auth (sealed envelope) / invite / RTC connection codes shared with the extension contract.
//! JA: 拡張契約と共有する Family 認証（sealed envelope）・招待・RTC 接続コード。

mod b64;
mod envelope;
mod handshake;
mod invite;
mod replay;
mod seal;
mod setup_claim;

pub use b64::{base64url_looks_corrupted, base64url_to_bytes, bytes_to_base64url};
pub use envelope::{SealedEnvelope, SealKind};
pub use handshake::{
    compact_rtc_handshake_code, extract_rtc_handshake_code, format_rtc_handshake_code,
    parse_rtc_handshake_code, ParsedRtcHandshake, RtcHandshakePlain, RtcHandshakeRole,
    RTC_HANDSHAKE_PREFIX,
    RTC_HANDSHAKE_TTL_MS_CONNECT, RTC_HANDSHAKE_TTL_MS_DEFAULT,
};
pub use invite::{
    compact_invite, inspect_invite, open_invite, seal_invite, InvitePlain, INVITE_V2_PREFIX,
    LEGACY_INVITE_PREFIX,
};
pub use replay::ReplayGuard;
pub use setup_claim::{
    claim_token_digest, claim_token_matches, derive_setup_keys_from_shared,
    generate_setup_claim_token, generate_setup_opaque_id, is_well_formed_claim_token,
    is_well_formed_opaque_id, setup_transcript_hash, SetupClaimResultPlain, SetupEphemeral,
    SetupKeys, SetupSealedResult, SETUP_CLAIM_TTL_MS, SETUP_SESSION_TTL_MS,
};
pub use seal::{
    check_envelope_generation, envelope_aad, envelope_expires_at_ms, generate_family_seed,
    is_envelope_expired, parse_seed_b64, seal_json_payload, unseal_json_payload, FamilyError,
    ENVELOPE_VERSION, SEED_BYTES,
};
