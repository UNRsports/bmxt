#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    bmxt_fuzz::targets::family_handshake_code(data);
});
