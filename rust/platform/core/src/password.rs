//! 账户 · 密码 — a person's password, as the identity object keeps it and the console Worker checks it
//! (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md).
//!
//! * **Kept as Argon2id** (RFC 9106) with OWASP's first configuration — 19 MiB of memory, two passes, one lane — over a
//!   salt of 16 random bytes, written in the PHC string format (`$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`, standard
//!   base64 without padding), so that any Argon2 implementation reads it.  The hash is computed in the console Worker,
//!   never in the one identity object: it is a sign-in's CPU time, and the object is every sign-in's.
//! * **What a password may be** (NIST SP 800-63B-4, a password that is the only factor): 15 to 128 characters, counted as
//!   characters (a passphrase in Chinese counts its characters, not their bytes), no control characters, not the
//!   account's address or its name part, not one character repeated — and not a password already breached
//!   (`range`/`breached`: the k-anonymity range query of Pwned Passwords, where only the first five hexadecimal digits
//!   of the password's SHA-1 leave).  The page normalises what is typed (NFKC) before it is sent, here and anywhere
//!   else the same account is signed into.
//! * **An address with no password, or no account,** is checked against a decoy hash of the same cost (`DECOY`): the
//!   answer and its time say nothing of which.

use argon2::{Algorithm, Argon2, Params, Version};
use sha1::{Digest, Sha1};

use crate::codec::{b64url, from_b64url, hex};
use crate::crypto::{Entropy, random, same};

/// A password's length, in characters.
pub const LEAST: usize = 15;
pub const MOST: usize = 128;
/// Argon2id's cost: memory (KiB), passes, lanes; the hash's length.
pub const MEMORY_KIB: u32 = 19_456;
pub const PASSES: u32 = 2;
pub const LANES: u32 = 1;
const OUT: usize = 32;
/// The most a stored string may ask of a verification: a row that asked for gigabytes would stop the Worker.
const MOST_MEMORY_KIB: u32 = 262_144;
const MOST_PASSES: u32 = 10;
const MOST_LANES: u32 = 4;

/// A hash of no password: verifying against it costs what a real one costs, and never matches.
pub const DECOY: &str =
    "$argon2id$v=19$m=19456,t=2,p=1$3Kj1Ym8Z0Qe6r2p9b0x8Tw$7rY0mF2pQx9XcVb1nLs4Hd8Kq3Wz6Ae5Rt0Uy2Io9Pg";

/// Why a password is not taken, or Ok.  `address`: the account's, which a password may not be.
pub fn rule(password: &str, address: &str) -> Result<(), &'static str> {
    let n = password.chars().count();
    if n < LEAST {
        return Err("password_short");
    }
    if n > MOST {
        return Err("password_long");
    }
    if password.chars().any(char::is_control) {
        return Err("password_characters");
    }
    let mut chars = password.chars().filter(|c| !c.is_whitespace());
    let first = chars.next();
    if first.is_none() || chars.all(|c| Some(c) == first) {
        return Err("password_repeated");
    }
    let typed = password.trim().to_lowercase();
    let address = address.trim().to_lowercase();
    let name = address.split('@').next().unwrap_or("");
    if !address.is_empty() && (typed == address || (!name.is_empty() && typed == name)) {
        return Err("password_address");
    }
    Ok(())
}

fn std_b64(bytes: &[u8]) -> String {
    b64url(bytes).replace('-', "+").replace('_', "/")
}

fn from_std_b64(text: &str) -> Option<Vec<u8>> {
    if text.contains(['-', '_']) {
        return None;
    }
    from_b64url(&text.replace('+', "-").replace('/', "_"))
}

fn argon2(memory: u32, passes: u32, lanes: u32, out: usize) -> Option<Argon2<'static>> {
    let params = Params::new(memory, passes, lanes, Some(out)).ok()?;
    Some(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

/// A new password's PHC string, with a fresh salt.
pub fn hash(password: &str, e: &dyn Entropy) -> String {
    hash_with(password, &random::<16>(e), MEMORY_KIB, PASSES, LANES)
}

fn hash_with(password: &str, salt: &[u8], memory: u32, passes: u32, lanes: u32) -> String {
    let mut out = [0u8; OUT];
    argon2(memory, passes, lanes, OUT)
        .and_then(|a| a.hash_password_into(password.as_bytes(), salt, &mut out).ok())
        .expect("Argon2id's own parameters are valid");
    format!("$argon2id$v=19$m={memory},t={passes},p={lanes}${}${}", std_b64(salt), std_b64(&out))
}

/// A PHC string, read.
struct Phc {
    memory: u32,
    passes: u32,
    lanes: u32,
    salt: Vec<u8>,
    hash: Vec<u8>,
}

/// A PHC string read, or None — not Argon2id version 19, a parameter past what this side computes, a salt shorter
/// than 8 bytes or a hash shorter than 16.
fn parse(phc: &str) -> Option<Phc> {
    let mut parts = phc.split('$');
    if parts.next() != Some("") || parts.next() != Some("argon2id") || parts.next() != Some("v=19") {
        return None;
    }
    let (mut memory, mut passes, mut lanes) = (None, None, None);
    for kv in parts.next()?.split(',') {
        let (k, v) = kv.split_once('=')?;
        let v: u32 = v.parse().ok()?;
        match k {
            "m" => memory = Some(v),
            "t" => passes = Some(v),
            "p" => lanes = Some(v),
            _ => return None,
        }
    }
    let salt = from_std_b64(parts.next()?)?;
    let hash = from_std_b64(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }
    let (memory, passes, lanes) = (memory?, passes?, lanes?);
    let within = (8..=MOST_MEMORY_KIB).contains(&memory)
        && (1..=MOST_PASSES).contains(&passes)
        && (1..=MOST_LANES).contains(&lanes)
        && salt.len() >= 8
        && (16..=64).contains(&hash.len());
    within.then_some(Phc { memory, passes, lanes, salt, hash })
}

/// Does this password make this PHC string?  A string not of this form, or past this side's bounds, verifies nothing.
pub fn verify(password: &str, phc: &str) -> bool {
    let Some(p) = parse(phc) else { return false };
    let Some(a) = argon2(p.memory, p.passes, p.lanes, p.hash.len()) else { return false };
    let mut out = vec![0u8; p.hash.len()];
    a.hash_password_into(password.as_bytes(), &p.salt, &mut out).is_ok() && same(&out, &p.hash)
}

/// Was this string made with less than today's cost (then a right password is hashed again, at today's)?
pub fn stale(phc: &str) -> bool {
    parse(phc).is_none_or(|p| p.memory < MEMORY_KIB || p.passes < PASSES || p.lanes != LANES)
}

/// The range query of a breached-password check: (the five hexadecimal digits that are asked about, the rest of the
/// password's SHA-1 that is looked for in the answer), upper case.
pub fn range(password: &str) -> (String, String) {
    let h = hex(&Sha1::digest(password.as_bytes())).to_ascii_uppercase();
    (h[..5].to_string(), h[5..].to_string())
}

/// Is `suffix` among a range answer's lines (`SUFFIX:COUNT`), seen at least once?  The answer's padding lines (asked
/// for, so that the answer's size says nothing) have a count of 0.
pub fn breached(answer: &str, suffix: &str) -> bool {
    answer.lines().any(|line| {
        line.split_once(':')
            .is_some_and(|(s, n)| s.trim().eq_ignore_ascii_case(suffix) && n.trim().parse::<u64>().is_ok_and(|n| n > 0))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::Entropy;

    struct Counting(std::cell::Cell<u8>);
    impl Entropy for Counting {
        fn fill(&self, buf: &mut [u8]) {
            for b in buf {
                let v = self.0.get().wrapping_add(1);
                self.0.set(v);
                *b = v;
            }
        }
    }

    #[test]
    fn a_password_is_kept_as_argon2id_and_only_itself_verifies() {
        let e = Counting(std::cell::Cell::new(0));
        let phc = hash("correct horse battery staple", &e);
        assert!(phc.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"), "{phc}");
        assert!(verify("correct horse battery staple", &phc));
        assert!(!verify("correct horse battery stapl", &phc));
        assert!(!verify("Correct horse battery staple", &phc));
        // another salt, another string; the same password verifies against each
        let again = hash("correct horse battery staple", &e);
        assert_ne!(phc, again);
        assert!(verify("correct horse battery staple", &again));
        assert!(!stale(&phc));
        // the reference implementation's strings (argon2-cffi over the C reference, as written there): one of another
        // cost verifies here, and this module writes, for a salt given, exactly what the reference writes
        let other = "$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc";
        assert!(verify("password", other));
        assert!(!verify("passwore", other));
        assert!(!stale(other), "a greater memory cost is not stale");
        assert!(stale("$argon2id$v=19$m=4096,t=1,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc"));
        assert_eq!(
            hash_with("桂枝汤主治太阳中风汗出恶风者也", b"0123456789abcdef", MEMORY_KIB, PASSES, LANES),
            "$argon2id$v=19$m=19456,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$Qa4eDR1NZ8FRHNLUWEPGH6I7AD83czSeCcD2zSWxQEU"
        );
    }

    #[test]
    fn nothing_but_a_well_formed_bounded_string_is_verified_against() {
        // the decoy is a string of today's cost: verifying against it is the work a real one is
        assert!(parse(DECOY).is_some() && !stale(DECOY));
        assert!(!verify("anything at all here", DECOY));
        for bad in [
            "",
            "$argon2i$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc",
            "$argon2id$v=16$m=19456,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc",
            "$argon2id$v=19$m=4194304,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc", // 4 GiB
            "$argon2id$v=19$m=19456,t=99,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc",
            "$argon2id$v=19$m=19456,t=2,p=1$c29t$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc", // a 3-byte salt
            "$argon2id$v=19$m=19456,t=2,p=1,x=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc",
            "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc$extra",
            "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPP-",
        ] {
            assert!(!verify("password", bad), "{bad}");
            assert!(stale(bad), "{bad}");
        }
    }

    #[test]
    fn what_a_password_may_be() {
        assert_eq!(rule("short one", "a@b.c"), Err("password_short"));
        assert_eq!(rule(&"x".repeat(129), "a@b.c"), Err("password_long"));
        assert_eq!(rule("aaaaaaaaaaaaaaaaaaa", "a@b.c"), Err("password_repeated"));
        assert_eq!(rule("               ", "a@b.c"), Err("password_repeated"));
        assert_eq!(rule("line one\nline two here", "a@b.c"), Err("password_characters"));
        assert_eq!(rule("clinician.lin@example.org", "Clinician.Lin@example.org"), Err("password_address"));
        assert_eq!(rule("clinician.lin.long", "clinician.lin.long@example.org"), Err("password_address"));
        // a passphrase in Chinese counts its characters: fifteen of them
        assert_eq!(rule("桂枝汤主治太阳中风汗出恶风者也", "a@b.c"), Ok(()));
        assert_eq!(rule("桂枝汤主治太阳中风汗出恶风", "a@b.c"), Err("password_short"));
        assert_eq!(rule("correct horse battery staple", "a@b.c"), Ok(()));
        assert_eq!(rule(&"ab".repeat(64), "a@b.c"), Ok(()));
    }

    #[test]
    fn a_breached_password_is_found_by_its_range_alone() {
        // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
        assert_eq!(range("password"), ("5BAA6".into(), "1E4C9B93F3F0682250B6CF8331B7EE68FD8".into()));
        let answer = "0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\n\
                      1E4C9B93F3F0682250B6CF8331B7EE68FD9:0\r\n";
        assert!(breached(answer, "1E4C9B93F3F0682250B6CF8331B7EE68FD8"));
        assert!(breached(answer, "1e4c9b93f3f0682250b6cf8331b7ee68fd8"));
        assert!(!breached(answer, "1E4C9B93F3F0682250B6CF8331B7EE68FD9"), "a padding line counts 0");
        assert!(!breached(answer, "FFFF"));
        assert!(!breached("", "1E4C9B93F3F0682250B6CF8331B7EE68FD8"));
    }
}
