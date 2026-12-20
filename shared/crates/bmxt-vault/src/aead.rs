use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use zeroize::Zeroizing;

use crate::error::VaultError;
use crate::kdf::KEY_BYTES;

pub const NONCE_BYTES: usize = 12;

pub(crate) fn seal(
    key: &[u8; KEY_BYTES],
    nonce: &[u8; NONCE_BYTES],
    aad: &str,
    plain: &[u8],
) -> Result<Vec<u8>, VaultError> {
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|_| VaultError::InvalidKey)?;
    cipher
        .encrypt(
            Nonce::from_slice(&nonce[..]),
            Payload {
                msg: plain,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| VaultError::Crypto)
}

pub(crate) fn open(
    key: &[u8; KEY_BYTES],
    nonce: &[u8; NONCE_BYTES],
    aad: &str,
    ciphertext: &[u8],
) -> Result<Zeroizing<Vec<u8>>, VaultError> {
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|_| VaultError::InvalidKey)?;
    let plain = cipher
        .decrypt(
            Nonce::from_slice(&nonce[..]),
            Payload {
                msg: ciphertext,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| VaultError::Crypto)?;
    Ok(Zeroizing::new(plain))
}
