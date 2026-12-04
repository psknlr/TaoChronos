//! 账户 · 通行证 — what a signed-in person's page shows a service that keeps no session of its own: the website's model
//! relay (chat-api.impf.ai), which the page calls from another origin and which no cookie of the site's reaches
//! (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md).
//!
//! `tp1.<user>.<until>.<signature>`: "this is usr_…, until <Unix seconds>", signed with Ed25519 by the console, which
//! alone holds the private key — derived from its account secret, so that it is no new secret to keep and rotates with
//! it.  The relay checks a pass with the public key, which it asks of the console (`GET /auth/pass-key`) and keeps: no
//! secret is shared between the two Workers.  A pass lives minutes; the page asks for the next before it ends, with its
//! session, so that a session ended stops its passes soon after.
//!
//! A guest's pass (`tg1.<gst_…>.<until>.<signature>`) is what a visitor who has not registered shows for their one
//! question on the website (docs/adr/0045-a-guests-first-question.md): the same key signs it, over a message of its own,
//! so that a guest's pass is never read as a person's nor a person's as a guest's.  It names no one — a random id the
//! relay counts the question by — and lives half an hour, the length of one question's turn.

use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};

use crate::codec::{b64url, from_b64url};
use crate::crypto::{Keyring, sha256};

pub const VERSION: &str = "tp1";
pub const GUEST_VERSION: &str = "tg1";

fn signing_key(keys: &Keyring) -> SigningKey {
    SigningKey::from_bytes(&keys.mac("account-pass/ed25519", b"seed"))
}

/// The public key, as the relay is given it (base64url of its 32 bytes), and its id (the first 8 bytes of its SHA-256,
/// base64url): which key signed a pass, should the secret change.
pub fn public_key(keys: &Keyring) -> (String, String) {
    let pk = signing_key(keys).verifying_key().to_bytes();
    (b64url(&pk), b64url(&sha256(&pk)[..8]))
}

/// What each kind of pass signs: its own words, so that one kind can never stand for the other.
fn message(user: &str, until: i64) -> String {
    format!("taochronos-account-pass/v1|{user}|{until}")
}

fn guest_message(guest: &str, until: i64) -> String {
    format!("taochronos-guest-pass/v1|{guest}|{until}")
}

/// A guest's id, as a guest's pass names it: `gst_` and 26 base32 characters, as a person's is `usr_` and as many.
pub fn is_guest_id(s: &str) -> bool {
    s.len() == 30 && s.starts_with("gst_") && crate::codec::is_base32(&s[4..])
}

fn signed(keys: &Keyring, version: &str, who: &str, until: i64, message: String) -> String {
    let sig = signing_key(keys).sign(message.as_bytes());
    format!("{version}.{who}.{until}.{}", b64url(&sig.to_bytes()))
}

/// A pass for `user` until `until` (Unix seconds).
pub fn issue(keys: &Keyring, user: &str, until: i64) -> String {
    signed(keys, VERSION, user, until, message(user, until))
}

/// A guest's pass for `guest` (a `gst_` id) until `until` (Unix seconds).
pub fn issue_guest(keys: &Keyring, guest: &str, until: i64) -> String {
    signed(keys, GUEST_VERSION, guest, until, guest_message(guest, until))
}

/// Whom a pass of one kind names, if this public key signed it and its time has not passed.
fn checked(
    pass: &str,
    public: &[u8],
    now_s: i64,
    version: &str,
    id_ok: fn(&str) -> bool,
    message: fn(&str, i64) -> String,
) -> Option<String> {
    let mut parts = pass.split('.');
    let (v, who, until, sig) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    if v != version || parts.next().is_some() || !id_ok(who) {
        return None;
    }
    let until: i64 = until.parse().ok()?;
    if until <= now_s {
        return None;
    }
    let key = VerifyingKey::from_bytes(public.try_into().ok()?).ok()?;
    let sig = Signature::from_bytes(from_b64url(sig)?.as_slice().try_into().ok()?);
    key.verify(&message(who, until).into_bytes(), &sig).ok()?;
    Some(who.to_string())
}

/// The person a pass names, if it is one this public key signed and its time has not passed.
pub fn check(pass: &str, public: &[u8], now_s: i64) -> Option<String> {
    checked(pass, public, now_s, VERSION, crate::accounts::is_user_id, message)
}

/// The guest a guest's pass names, if this public key signed it and its time has not passed.
pub fn check_guest(pass: &str, public: &[u8], now_s: i64) -> Option<String> {
    checked(pass, public, now_s, GUEST_VERSION, is_guest_id, guest_message)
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

    const GUEST: &str = "gst_abcdefghjkmnpqrstvwxyz0123";

    #[test]
    fn a_guests_pass_names_its_guest_and_is_never_read_as_a_persons_nor_a_persons_as_a_guests() {
        let keys = Keyring::new("a secret of at least thirty-two characters!").unwrap();
        let pk = from_b64url(&public_key(&keys).0).unwrap();
        let pass = issue_guest(&keys, GUEST, 1_000);
        assert!(pass.starts_with("tg1.gst_abcdefghjkmnpqrstvwxyz0123.1000."));
        assert_eq!(check_guest(&pass, &pk, 999).as_deref(), Some(GUEST));
        assert_eq!(check_guest(&pass, &pk, 1_000), None, "its time passed");
        // the other kind, by its version or its words: nothing
        assert_eq!(check(&pass, &pk, 999), None, "a guest's pass is no person's");
        assert_eq!(check(&pass.replacen("tg1", "tp1", 1), &pk, 999), None);
        let person = issue(&keys, USER, 1_000);
        assert_eq!(check_guest(&person, &pk, 999), None, "a person's pass is no guest's");
        assert_eq!(check_guest(&person.replacen("tp1", "tg1", 1), &pk, 999), None);
        // a guest's words signed for a person's id, and a person's for a guest's id: nothing
        let words = |who: &str| signed(&keys, GUEST_VERSION, who, 1_000, message(who, 1_000));
        assert_eq!(check_guest(&words(GUEST), &pk, 999), None);
        for bad in
            ["", "tg1", &format!("{pass}.more"), &pass.replace(GUEST, "gst_short"), &pass.replace("gst_", "usr_")]
        {
            assert_eq!(check_guest(bad, &pk, 999), None, "{bad}");
        }
        assert!(is_guest_id(GUEST) && !is_guest_id(USER) && !is_guest_id("gst_ABCDEFGHJKMNPQRSTVWXYZ0123"));
    }
}

#[cfg(test)]
mod vector {
    /// The pass the relay's tests check with WebCrypto (relay/test/relay.test.js: the same strings): what this signs,
    /// the relay reads.
    pub const PUBLIC: &str = "HWwyTcV5NnUmcUpxREha_CXtryeIcw2nNhTH4Y4tRzw";
    pub const PASS: &str = "tp1.usr_abcdefghjkmnpqrstvwxyz0123.1795900000.D3RNRt5JPJZIO4oH1h-GAPMuVUNz9cH-HxVUAAwAGcpA_1csL4PQlXIpEht5Jd9vuGk-Z1hbmSigmZ61PGYWDg";

    #[test]
    fn the_relays_vector_is_what_this_signs() {
        let keys = crate::crypto::Keyring::new("a secret of at least thirty-two characters!").unwrap();
        assert_eq!(super::public_key(&keys).0, PUBLIC);
        assert_eq!(super::issue(&keys, "usr_abcdefghjkmnpqrstvwxyz0123", 1_795_900_000), PASS);
    }

    /// A guest's pass of the same keyring, which the relay's and the site's tests read with the same key.
    pub const GUEST_PASS: &str = "tg1.gst_abcdefghjkmnpqrstvwxyz0123.1795900000.Nint28QEWgxo-7YYmnrsF9TFfs-WU8LNRYbZHsaYPyu6ct0PbiATf2U0L5x-wzGrzRuTFM826DAqthjSzconDg";

    #[test]
    fn the_guests_vector_is_what_this_signs() {
        let keys = crate::crypto::Keyring::new("a secret of at least thirty-two characters!").unwrap();
        assert_eq!(super::issue_guest(&keys, "gst_abcdefghjkmnpqrstvwxyz0123", 1_795_900_000), GUEST_PASS);
    }
}
