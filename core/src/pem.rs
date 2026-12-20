//! Pure-Rust Base64, DER TLV, and SmartCard-HSM CVC -> SPKI PEM conversion.

use crate::apdu::push_ber_len;
use crate::tlv::find_ber_tlv;

const CVC_RECURSE_TAGS: &[u16] = &[0x67, 0x7F21, 0x7F4E, 0x7F49];

pub fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn wrap_pem(label: &str, der: &[u8]) -> String {
    let b64 = base64_encode(der);
    let mut pem = format!("-----BEGIN {}-----\n", label);
    for line in b64.as_bytes().chunks(64) {
        pem.push_str(&String::from_utf8_lossy(line));
        pem.push('\n');
    }
    pem.push_str(&format!("-----END {}-----\n", label));
    pem
}

pub fn der_tlv(tag: u8, value: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(4 + value.len());
    out.push(tag);
    push_ber_len(&mut out, value.len());
    out.extend_from_slice(value);
    out
}

fn encode_positive_int(bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + bytes.len());
    if bytes.first().is_some_and(|b| (b & 0x80) != 0) {
        out.push(0x00);
    }
    out.extend_from_slice(bytes);
    der_tlv(0x02, &out)
}

/// Best-effort conversion of a SmartCard-HSM CVC response into a standard SPKI PUBLIC KEY PEM.
pub fn cvc_to_public_key_pem(cvc: &[u8], algorithm: &str) -> Option<String> {
    let pk_do = find_ber_tlv(cvc, 0x7F49, CVC_RECURSE_TAGS)?;

    // EC public point (tag 0x86)
    if let Some(ec_point) = find_ber_tlv(pk_do, 0x86, CVC_RECURSE_TAGS) {
        let curve_oid: &[u8] = match algorithm.to_ascii_uppercase().as_str() {
            "ECC-P384" | "SECP384R1" | "P384" => &[0x2B, 0x81, 0x04, 0x00, 0x22],
            "ECC-K256" | "SECP256K1" => &[0x2B, 0x81, 0x04, 0x00, 0x0A],
            _ => &[0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07], // secp256r1
        };
        let mut alg_id = Vec::new();
        alg_id.extend_from_slice(&der_tlv(0x06, &[0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01]));
        alg_id.extend_from_slice(&der_tlv(0x06, curve_oid));

        let mut bit_str = Vec::with_capacity(1 + ec_point.len());
        bit_str.push(0x00);
        bit_str.extend_from_slice(ec_point);

        let mut spki_body = Vec::new();
        spki_body.extend_from_slice(&der_tlv(0x30, &alg_id));
        spki_body.extend_from_slice(&der_tlv(0x03, &bit_str));
        return Some(wrap_pem("PUBLIC KEY", &der_tlv(0x30, &spki_body)));
    }

    // RSA modulus (0x81) + exponent (0x82)
    if let (Some(n), Some(e)) = (
        find_ber_tlv(pk_do, 0x81, CVC_RECURSE_TAGS),
        find_ber_tlv(pk_do, 0x82, CVC_RECURSE_TAGS),
    ) {
        let mut rsa_seq = Vec::new();
        rsa_seq.extend_from_slice(&encode_positive_int(n));
        rsa_seq.extend_from_slice(&encode_positive_int(e));
        let rsa_der = der_tlv(0x30, &rsa_seq);

        let mut bit_str = Vec::with_capacity(1 + rsa_der.len());
        bit_str.push(0x00);
        bit_str.extend_from_slice(&rsa_der);

        let mut alg_id = Vec::new();
        alg_id.extend_from_slice(&der_tlv(
            0x06,
            &[0x2A, 0x86, 0x48, 0x86, 0xF7, 0x0D, 0x01, 0x01, 0x01],
        ));
        alg_id.extend_from_slice(&[0x05, 0x00]);

        let mut spki_body = Vec::new();
        spki_body.extend_from_slice(&der_tlv(0x30, &alg_id));
        spki_body.extend_from_slice(&der_tlv(0x03, &bit_str));
        return Some(wrap_pem("PUBLIC KEY", &der_tlv(0x30, &spki_body)));
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_base64_encode_rfc4648() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn test_cvc_to_public_key_pem_ecc() {
        let mut fake_point = vec![0x04u8];
        fake_point.extend_from_slice(&[0x11u8; 64]);
        let pk_body = der_tlv(0x86, &fake_point);
        let mut cvc = vec![0x7F, 0x49];
        push_ber_len(&mut cvc, pk_body.len());
        cvc.extend_from_slice(&pk_body);

        let pem = cvc_to_public_key_pem(&cvc, "ECC-P256").unwrap();
        assert!(pem.starts_with("-----BEGIN PUBLIC KEY-----\n"));
        assert!(pem.ends_with("-----END PUBLIC KEY-----\n"));
    }

    #[test]
    fn test_cvc_to_public_key_pem_rsa() {
        let mut pk_body = der_tlv(0x81, &[0x80, 0x01, 0x02, 0x03]);
        pk_body.extend_from_slice(&der_tlv(0x82, &[0x01, 0x00, 0x01]));
        let mut cvc = vec![0x7F, 0x49];
        push_ber_len(&mut cvc, pk_body.len());
        cvc.extend_from_slice(&pk_body);

        let pem = cvc_to_public_key_pem(&cvc, "RSA-2048").unwrap();
        assert!(pem.starts_with("-----BEGIN PUBLIC KEY-----\n"));
    }
}
