#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    bmxt_fuzz::targets::cli_bookmark_send_payload(data);
});
