export {
  BMXT_COMPAT_FEATURES,
  BMXT_COMPAT_FEATURE_ALLOWLIST,
  BMXT_WIRE_PROTOCOL
} from "./constants.ts"
export {
  advertFromOptionalFields,
  evaluateCompat,
  localCompatAdvert,
  normalizePeerFeatures
} from "./evaluate-compat.ts"
export {
  compatVerdictToLogTokens,
  formatCompatLines
} from "./format-compat-lines.ts"
export { installPeerCompat } from "./install-peer-compat.ts"
export { localExtensionProductVersion } from "./local-product-version.ts"
export {
  clearAllPeerCompat,
  clearPeerCompat,
  getPeerCompat,
  rememberPeerCompat,
  setPeerCompatStoreForTests
} from "./peer-compat-store.ts"
export type { CompatAdvert, CompatVerdict } from "./types.ts"
