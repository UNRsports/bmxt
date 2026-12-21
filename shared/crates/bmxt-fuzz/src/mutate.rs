//! EN: Deterministic byte mutator for the stable smoke test (no coverage feedback; the
//!     coverage-guided search is cargo-fuzz's job). Same seed → same inputs, so CI failures
//!     reproduce locally.
//! JA: stable スモークテスト用の決定的なバイト変異器（カバレッジ帰還なし。カバレッジ誘導探索は
//!     cargo-fuzz の役割）。同じシードなら同じ入力になり、CI の失敗をローカルで再現できる。

use crate::seeds::DICTIONARY;

/// EN: Upper bound on mutated input length (keeps quadratic parsers within test time).
pub const MAX_INPUT_LEN: usize = 4096;

/// EN: xorshift64* PRNG — not cryptographic; only for reproducible test inputs.
pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        let state = if seed == 0 {
            0x9E37_79B9_7F4A_7C15
        } else {
            seed
        };
        Self { state }
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    /// EN: Uniform-ish value in `0..bound` (`bound` must be > 0).
    pub fn below(&mut self, bound: usize) -> usize {
        let bound_u64 = bound as u64;
        (self.next_u64() % bound_u64) as usize
    }
}

const INTERESTING_BYTES: &[u8] = &[0x00, 0x01, 0x7f, 0x80, 0xc3, 0xe3, 0xf0, 0xff, b' ', b'"'];

fn flip_bit(input: &mut [u8], rng: &mut Rng) {
    if input.is_empty() {
        return;
    }
    let index = rng.below(input.len());
    let bit = rng.below(8);
    input[index] ^= 1u8 << bit;
}

fn set_interesting_byte(input: &mut [u8], rng: &mut Rng) {
    if input.is_empty() {
        return;
    }
    let index = rng.below(input.len());
    input[index] = INTERESTING_BYTES[rng.below(INTERESTING_BYTES.len())];
}

fn insert_dictionary_token(input: &mut Vec<u8>, rng: &mut Rng) {
    let token = DICTIONARY[rng.below(DICTIONARY.len())].as_bytes();
    let index = rng.below(input.len() + 1);
    let tail = input.split_off(index);
    input.extend_from_slice(token);
    input.extend_from_slice(&tail);
}

fn insert_random_bytes(input: &mut Vec<u8>, rng: &mut Rng) {
    let count = 1 + rng.below(8);
    let index = rng.below(input.len() + 1);
    let mut inserted = Vec::with_capacity(count);
    for _ in 0..count {
        inserted.push((rng.next_u64() & 0xff) as u8);
    }
    let tail = input.split_off(index);
    input.extend_from_slice(&inserted);
    input.extend_from_slice(&tail);
}

fn delete_range(input: &mut Vec<u8>, rng: &mut Rng) {
    if input.is_empty() {
        return;
    }
    let start = rng.below(input.len());
    let max_len = input.len() - start;
    let len = 1 + rng.below(max_len.min(16));
    input.drain(start..start + len);
}

fn duplicate_range(input: &mut Vec<u8>, rng: &mut Rng) {
    if input.is_empty() {
        return;
    }
    let start = rng.below(input.len());
    let max_len = input.len() - start;
    let len = 1 + rng.below(max_len.min(64));
    let copy: Vec<u8> = input[start..start + len].to_vec();
    let index = rng.below(input.len() + 1);
    let tail = input.split_off(index);
    input.extend_from_slice(&copy);
    input.extend_from_slice(&tail);
}

fn truncate(input: &mut Vec<u8>, rng: &mut Rng) {
    if input.is_empty() {
        return;
    }
    let keep = rng.below(input.len());
    input.truncate(keep);
}

fn splice_other(input: &mut Vec<u8>, other: &[u8], rng: &mut Rng) {
    if other.is_empty() {
        return;
    }
    let start = rng.below(other.len());
    let len = 1 + rng.below((other.len() - start).min(64));
    let index = rng.below(input.len() + 1);
    let tail = input.split_off(index);
    input.extend_from_slice(&other[start..start + len]);
    input.extend_from_slice(&tail);
}

/**
 * EN: Apply 1–4 random mutations to `base`; `other` is another seed used for splicing.
 * JA: `base` に 1〜4 回のランダム変異を施す。`other` はスプライス用の別シード。
 */
pub fn mutate(base: &[u8], other: &[u8], rng: &mut Rng) -> Vec<u8> {
    let mut input = base.to_vec();
    let rounds = 1 + rng.below(4);
    for _ in 0..rounds {
        match rng.below(8) {
            0 => flip_bit(&mut input, rng),
            1 => set_interesting_byte(&mut input, rng),
            2 | 3 => insert_dictionary_token(&mut input, rng),
            4 => insert_random_bytes(&mut input, rng),
            5 => delete_range(&mut input, rng),
            6 => duplicate_range(&mut input, rng),
            _ => {
                if rng.below(2) == 0 {
                    splice_other(&mut input, other, rng);
                } else {
                    truncate(&mut input, rng);
                }
            }
        }
    }
    input.truncate(MAX_INPUT_LEN);
    input
}
