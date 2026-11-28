//! 账户 · 通行证 — what a signed-in person's page shows a service that keeps no session of its own: the website's model
//! relay (chat-api.impf.ai), which the page calls from another origin and which no cookie of the site's reaches
//! (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md).
//!
//! `tp1.<user>.<until>.<signature>`: "this is usr_…, until <Unix seconds>", signed with Ed25519 by the console, which
//! alone holds the private key — derived from its account secret, so that it is no new secret to keep and rotates with
//! it.  The relay checks a pass with the public key, which it asks of the console (`GET /auth/pass-key`) and keeps: no
//! secret is shared between the two Workers.  A pass lives minutes; the page asks for the next before it ends, with its
//! session, so that a session ended stops its passes soon after.

use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};

use crate::codec::{b64url, from_b64url};
use crate::crypto::{Keyring, sha256};

pub const VERSION: &str = "tp1";

fn signing_key(keys: &Keyring) -> SigningKey {
    SigningKey::from_bytes(&keys.mac("account-pass/ed25519", b"seed"))
}

/// The public key, as the relay is given it (base64url of its 32 bytes), and its id (the first 8 bytes of its SHA-256,
/// base64url): which key signed a pass, should the secret change.
pub fn public_key(keys: &Keyring) -> (String, String) {
    let pk = signing_key(keys).verifying_key().to_bytes();
    (b64url(&pk), b64url(&sha256(&pk)[..8]))
}

fn message(user: &str, until: i64) -> String {
    format!("taochronos-account-pass/v1|{user}|{until}")
}

/// A pass for `user` until `until` (Unix seconds).
pub fn issue(keys: &Keyring, user: &str, until: i64) -> String {
    let sig = signing_key(keys).sign(message(user, until).as_bytes());
    format!("{VERSION}.{user}.{until}.{}", b64url(&sig.to_bytes()))
}

/// The person a pass names, if it is one this public key signed and its time has not passed.
pub fn check(pass: &str, public: &[u8], now_s: i64) -> Option<String> {
    let mut parts = pass.split('.');
    let (v, user, until, sig) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    if v != VERSION || parts.next().is_some() || !crate::accounts::is_user_id(user) {
        return None;
    }
    let until: i64 = until.parse().ok()?;
    if until <= now_s {
        return None;
    }
    let key = VerifyingKey::from_bytes(public.try_into().ok()?).ok()?;
    let sig = Signature::from_bytes(from_b64url(sig)?.as_slice().try_into().ok()?);
    key.verify(&message(user, until).into_bytes(), &sig).ok()?;
    Some(user.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const USER: &str = "usr_abcdefghjkmnpqrstvwxyz0123";

    #[test]
    fn a_pass_names_its_person_until_its_time_and_nothing_else_verifies() {
        let keys = Keyring::new("a secret of at least thirty-two characters!").unwrap();
        let (public, id) = public_key(&keys);
        let pk = from_b64url(&public).unwrap();
        assert_eq!((pk.len(), from_b64url(&id).unwrap().len()), (32, 8));
        let pass = issue(&keys, USER, 1_000);
        assert!(pass.starts_with("tp1.usr_abcdefghjkmnpqrstvwxyz0123.1000."));
        assert_eq!(check(&pass, &pk, 999).as_deref(), Some(USER));
        assert_eq!(check(&pass, &pk, 1_000), None, "its time passed");
        // another person, another time, another key: nothing
        assert_eq!(check(&pass.replace("1000", "9999"), &pk, 999), None);
        let other = issue(&keys, "usr_bbbbbbbbbbbbbbbbbbbbbbbbbb", 1_000);
        let forged = format!("{}{}", &other[..other.rfind('.').unwrap()], &pass[pass.rfind('.').unwrap()..]);
        assert_eq!(check(&forged, &pk, 999), None);
        let elsewhere = Keyring::new("another secret of at least thirty-two characters").unwrap();
        let (other_pk, _) = public_key(&elsewhere);
        assert_eq!(check(&pass, &from_b64url(&other_pk).unwrap(), 999), None);
        for bad in ["", "tp1", "tp2.x.1000.sig", &format!("{pass}.more"), &pass.replace(USER, "someone")] {
            assert_eq!(check(bad, &pk, 999), None, "{bad}");
        }
        // the same secret makes the same key: a Worker's instances agree
        assert_eq!(
            public_key(&keys),
            public_key(&Keyring::new("a secret of at least thirty-two characters!").unwrap())
        );
    }
}

#[cfg(test)]
mod vector {
    /// The pass the relay's tests check with WebCrypto (relay/test/relay.test.js: the same three strings): what this
    /// signs, the relay reads.
    pub const PUBLIC: &str = "HWwyTcV5NnUmcUpxREha_CXtryeIcw2nNhTH4Y4tRzw";
    pub const PASS: &str = "tp1.usr_abcdefghjkmnpqrstvwxyz0123.1795900000.D3RNRt5JPJZIO4oH1h-GAPMuVUNz9cH-HxVUAAwAGcpA_1csL4PQlXIpEht5Jd9vuGk-Z1hbmSigmZ61PGYWDg";

    #[test]
    fn the_relays_vector_is_what_this_signs() {
        let keys = crate::crypto::Keyring::new("a secret of at least thirty-two characters!").unwrap();
        assert_eq!(super::public_key(&keys).0, PUBLIC);
        assert_eq!(super::issue(&keys, "usr_abcdefghjkmnpqrstvwxyz0123", 1_795_900_000), PASS);
    }
}
