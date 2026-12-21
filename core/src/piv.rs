use anyhow::{Result, anyhow};

use crate::apdu::{PicoCard, build_apdu, decode_hex_clean, format_sw, push_ber_len};
use crate::piv_crypto::{
    aes_decrypt_block, aes_encrypt_block, tdes_decrypt_block, tdes_encrypt_block,
};
use crate::protocol::{PivInfo, PivSlotInfo};
use crate::tlv::find_ber_tlv;
use crate::x509::parse_cert_summary;

pub const AID_PIV: &[u8] = &[0xA0, 0x00, 0x00, 0x03, 0x08];

const INS_VERIFY: u8 = 0x20;
const INS_CHANGE_REF_DATA: u8 = 0x24;
const INS_GENERATE_ASYM_KEY: u8 = 0x47;
const INS_GENERAL_AUTHENTICATE: u8 = 0x87;
const INS_GET_DATA: u8 = 0xCB;
const INS_PUT_DATA: u8 = 0xDB;

const SLOT_CARD_MGMT: u8 = 0x9B;

const PIN_REF_PIV: u8 = 0x80;
const PUK_REF_PIV: u8 = 0x81;

const PIV_SLOTS: &[(&str, &str, &[u8])] = &[
    ("9A", "PIV Authentication (身份驗證)", &[0x5F, 0xC1, 0x05]),
    ("9C", "Digital Signature (數位簽章)", &[0x5F, 0xC1, 0x0A]),
    ("9D", "Key Management (金鑰管理)", &[0x5F, 0xC1, 0x0B]),
    ("9E", "Card Authentication (卡片驗證)", &[0x5F, 0xC1, 0x01]),
];

pub fn probe_piv(card: &mut PicoCard) -> Option<String> {
    let (_, sw) = card.select(AID_PIV).ok()?;
    if sw == 0x9000 {
        Some("Detected".to_string())
    } else {
        None
    }
}

fn ensure_piv(card: &mut PicoCard) -> Result<()> {
    if probe_piv(card).is_none() {
        return Err(anyhow!("此裝置未偵測到 PIV Smart Card Applet"));
    }
    Ok(())
}

fn query_retries(card: &mut PicoCard, pin_ref: u8) -> Option<u8> {
    let (_, sw) = card.transmit(&[0x00, INS_VERIFY, 0x00, pin_ref]).ok()?;
    if (sw & 0xFFF0) == 0x63C0 {
        Some((sw & 0x000F) as u8)
    } else if sw == 0x6983 {
        Some(0)
    } else {
        None
    }
}

fn read_data_object(card: &mut PicoCard, tag: &[u8]) -> Option<Vec<u8>> {
    let mut apdu = Vec::with_capacity(7 + tag.len());
    apdu.extend_from_slice(&[0x00, INS_GET_DATA, 0x3F, 0xFF, (2 + tag.len()) as u8, 0x5C, tag.len() as u8]);
    apdu.extend_from_slice(tag);

    match card.transmit(&apdu) {
        Ok((data, 0x9000)) if !data.is_empty() => Some(data),
        _ => None,
    }
}

fn check_data_object(card: &mut PicoCard, tag: &[u8]) -> (bool, usize) {
    match read_data_object(card, tag) {
        Some(data) => (true, data.len()),
        None => (false, 0),
    }
}

pub fn get_piv_info(card: &mut PicoCard) -> Result<PivInfo> {
    ensure_piv(card)?;

    let pin_retries = query_retries(card, PIN_REF_PIV);
    let puk_retries = query_retries(card, PUK_REF_PIV);
    let (chuid_present, _) = check_data_object(card, &[0x5F, 0xC1, 0x02]);
    let (ccc_present, _) = check_data_object(card, &[0x5F, 0xC1, 0x07]);

    let mut slots = Vec::with_capacity(PIV_SLOTS.len());
    for (id, label, tag) in PIV_SLOTS {
        let data = read_data_object(card, tag);
        let summary = data
            .as_deref()
            .and_then(|d| find_ber_tlv(d, 0x70, &[0x53]))
            .and_then(parse_cert_summary);
        slots.push(PivSlotInfo {
            slot_id: (*id).to_string(),
            label: (*label).to_string(),
            has_certificate: data.is_some(),
            cert_bytes: data.as_ref().map_or(0, Vec::len),
            subject: summary.as_ref().map(|s| s.subject.clone()).filter(|s| !s.is_empty()),
            not_after: summary.and_then(|s| s.not_after),
        });
    }

    Ok(PivInfo {
        supported: true,
        pin_retries,
        puk_retries,
        chuid_present,
        ccc_present,
        slots,
    })
}

fn pad_piv_pin(pin: &str) -> Result<[u8; 8]> {
    let bytes = pin.as_bytes();
    if bytes.len() < 6 || bytes.len() > 8 {
        return Err(anyhow!("PIV PIN 長度必須介於 6 至 8 個字元"));
    }
    let mut out = [0xFFu8; 8];
    out[..bytes.len()].copy_from_slice(bytes);
    Ok(out)
}

pub fn verify_pin(card: &mut PicoCard, pin: &str) -> Result<()> {
    ensure_piv(card)?;
    let padded = pad_piv_pin(pin)?;
    let mut apdu = Vec::with_capacity(13);
    apdu.extend_from_slice(&[0x00, INS_VERIFY, 0x00, PIN_REF_PIV, 0x08]);
    apdu.extend_from_slice(&padded);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(())
    } else if (sw & 0xFFF0) == 0x63C0 {
        Err(anyhow!("PIV PIN 錯誤，剩餘 {} 次重試機會", sw & 0x000F))
    } else if sw == 0x6983 {
        Err(anyhow!("PIV PIN 已被鎖定，請使用 PUK 解鎖"))
    } else {
        Err(anyhow!("PIV PIN 驗證失敗（SW={}）", format_sw(sw)))
    }
}

pub fn change_pin(card: &mut PicoCard, old_pin: &str, new_pin: &str) -> Result<()> {
    ensure_piv(card)?;
    let old_p = pad_piv_pin(old_pin)?;
    let new_p = pad_piv_pin(new_pin)?;

    let mut apdu = Vec::with_capacity(21);
    apdu.extend_from_slice(&[0x00, INS_CHANGE_REF_DATA, 0x00, PIN_REF_PIV, 0x10]);
    apdu.extend_from_slice(&old_p);
    apdu.extend_from_slice(&new_p);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(())
    } else if (sw & 0xFFF0) == 0x63C0 {
        Err(anyhow!("舊 PIV PIN 錯誤，剩餘 {} 次重試機會", sw & 0x000F))
    } else {
        Err(anyhow!("修改 PIV PIN 失敗（SW={}）", format_sw(sw)))
    }
}

fn slot_meta(slot_id: &str) -> Result<(u8, &'static [u8])> {
    match slot_id.to_ascii_uppercase().as_str() {
        "9A" => Ok((0x9A, &[0x5F, 0xC1, 0x05])),
        "9C" => Ok((0x9C, &[0x5F, 0xC1, 0x0A])),
        "9D" => Ok((0x9D, &[0x5F, 0xC1, 0x0B])),
        "9E" => Ok((0x9E, &[0x5F, 0xC1, 0x01])),
        other => Err(anyhow!("不支援的 PIV 槽位: {}（僅支援 9A / 9C / 9D / 9E）", other)),
    }
}

fn alg_id(algorithm: &str) -> Result<u8> {
    match algorithm.to_ascii_uppercase().as_str() {
        "ECCP256" | "ECC-P256" | "P256" => Ok(0x11),
        "ECCP384" | "ECC-P384" | "P384" => Ok(0x14),
        "RSA2048" | "RSA-2048" => Ok(0x07),
        other => Err(anyhow!("不支援的 PIV 演算法: {}", other)),
    }
}

fn build_put_cert_payload(do_tag: &[u8], cert_der: &[u8]) -> Vec<u8> {
    let mut inner = Vec::with_capacity(4 + cert_der.len() + 5);
    inner.push(0x70);
    push_ber_len(&mut inner, cert_der.len());
    inner.extend_from_slice(cert_der);
    // CertInfo: uncompressed (0x00) + Error Detection Code (FE 00)
    inner.extend_from_slice(&[0x71, 0x01, 0x00, 0xFE, 0x00]);

    let mut payload = Vec::with_capacity(2 + do_tag.len() + 4 + inner.len());
    payload.push(0x5C);
    payload.push(do_tag.len() as u8);
    payload.extend_from_slice(do_tag);
    payload.push(0x53);
    push_ber_len(&mut payload, inner.len());
    payload.extend_from_slice(&inner);
    payload
}

fn mgmt_alg_id(key: &[u8]) -> Result<(u8, usize)> {
    match key.len() {
        16 => Ok((0x08, 16)), // AES-128
        24 => Ok((0x03, 8)),  // 3DES (default PIV Management Key)
        32 => Ok((0x0C, 16)), // AES-256
        other => Err(anyhow!(
            "PIV Management Key 長度無效（{} bytes）：僅支援 24 bytes (3DES)、16 bytes (AES-128) 或 32 bytes (AES-256)",
            other
        )),
    }
}

fn encrypt_mgmt_block(key: &[u8], block: &[u8]) -> Result<Vec<u8>> {
    match key.len() {
        24 => {
            let k: &[u8; 24] = key.try_into().unwrap();
            let b: &[u8; 8] = block.try_into().map_err(|_| anyhow!("3DES 區塊長度錯誤"))?;
            Ok(tdes_encrypt_block(k, b).to_vec())
        }
        16 | 32 => {
            let b: &[u8; 16] = block.try_into().map_err(|_| anyhow!("AES 區塊長度錯誤"))?;
            Ok(aes_encrypt_block(key, b).to_vec())
        }
        _ => Err(anyhow!("不支援的 Management Key 長度")),
    }
}

fn decrypt_mgmt_block(key: &[u8], block: &[u8]) -> Result<Vec<u8>> {
    match key.len() {
        24 => {
            let k: &[u8; 24] = key.try_into().unwrap();
            let b: &[u8; 8] = block.try_into().map_err(|_| anyhow!("3DES 區塊長度錯誤"))?;
            Ok(tdes_decrypt_block(k, b).to_vec())
        }
        16 | 32 => {
            let b: &[u8; 16] = block.try_into().map_err(|_| anyhow!("AES 區塊長度錯誤"))?;
            Ok(aes_decrypt_block(key, b).to_vec())
        }
        _ => Err(anyhow!("不支援的 Management Key 長度")),
    }
}

/// NIST SP 800-73-4 mutual authentication against PIV slot 9B (3DES / AES-128 / AES-256).
pub fn authenticate_mgmt_key(card: &mut PicoCard, mgmt_key_hex: &str) -> Result<()> {
    ensure_piv(card)?;
    let key = decode_hex_clean(
        mgmt_key_hex,
        "Management Key 格式無效，請輸入十六進位金鑰（預設 3DES 為 48 位 hex）",
    )?;
    let (alg, block_len) = mgmt_alg_id(&key)?;

    // Step 1: Request challenge (7C 02 80 00)
    let (step1_data, sw1) =
        card.transmit(&[0x00, INS_GENERAL_AUTHENTICATE, alg, SLOT_CARD_MGMT, 0x04, 0x7C, 0x02, 0x80, 0x00])?;
    if sw1 != 0x9000 {
        return Err(anyhow!(
            "PIV Management Key 挑戰請求失敗（SW={}）",
            format_sw(sw1)
        ));
    }

    let dyn_auth = find_ber_tlv(&step1_data, 0x7C, &[])
        .ok_or_else(|| anyhow!("裝置未回傳 Dynamic Authentication Template (7C)"))?;
    let card_challenge_enc = find_ber_tlv(dyn_auth, 0x80, &[])
        .ok_or_else(|| anyhow!("裝置未回傳挑戰資料 (80)"))?;
    if card_challenge_enc.len() != block_len {
        return Err(anyhow!("Management Key 挑戰區塊長度不符（預期 {} bytes）", block_len));
    }

    let card_resp = decrypt_mgmt_block(&key, card_challenge_enc)?;
    let host_chal: Vec<u8> = (0..block_len)
        .map(|i| 0xA5u8.wrapping_add((i as u8).wrapping_mul(0x17)))
        .collect();
    let expected_card_resp = encrypt_mgmt_block(&key, &host_chal)?;

    // Step 2: Send 7C [80 <card_resp> 81 <host_chal>]
    let mut inner = Vec::with_capacity(4 + card_resp.len() + host_chal.len());
    inner.push(0x80);
    inner.push(card_resp.len() as u8);
    inner.extend_from_slice(&card_resp);
    inner.push(0x81);
    inner.push(host_chal.len() as u8);
    inner.extend_from_slice(&host_chal);

    let mut payload = Vec::with_capacity(2 + inner.len());
    payload.push(0x7C);
    payload.push(inner.len() as u8);
    payload.extend_from_slice(&inner);

    let apdu = build_apdu(0x00, INS_GENERAL_AUTHENTICATE, alg, SLOT_CARD_MGMT, &payload);
    let (step2_data, sw2) = card.transmit(&apdu)?;
    if sw2 != 0x9000 {
        return Err(anyhow!(
            "PIV Management Key 驗證失敗（SW={}）：請確認金鑰是否正確",
            format_sw(sw2)
        ));
    }

    if let Some(t7c) = find_ber_tlv(&step2_data, 0x7C, &[])
        && let Some(t82) = find_ber_tlv(t7c, 0x82, &[])
        && t82 != expected_card_resp.as_slice()
    {
        return Err(anyhow!("PIV 卡片相互驗證回應不符，請確認 Management Key"));
    }

    Ok(())
}

pub fn generate_keypair(
    card: &mut PicoCard,
    pin: Option<&str>,
    mgmt_key_hex: Option<&str>,
    slot_id: &str,
    algorithm: &str,
) -> Result<serde_json::Value> {
    ensure_piv(card)?;
    if let Some(mk) = mgmt_key_hex.map(str::trim).filter(|s| !s.is_empty()) {
        authenticate_mgmt_key(card, mk)?;
    }
    if let Some(p) = pin.map(str::trim).filter(|s| !s.is_empty()) {
        verify_pin(card, p)?;
    }

    let (slot_byte, _) = slot_meta(slot_id)?;
    let alg = alg_id(algorithm)?;
    let apdu = [
        0x00,
        INS_GENERATE_ASYM_KEY,
        0x00,
        slot_byte,
        0x05,
        0xAC,
        0x03,
        0x80,
        0x01,
        alg,
    ];
    let (data, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "PIV 產生金鑰失敗（SW={}）：請確認 PIN 或 Management Key 權限",
            format_sw(sw)
        ));
    }

    Ok(serde_json::json!({
        "slotId": slot_id.to_ascii_uppercase(),
        "algorithm": algorithm.to_ascii_uppercase(),
        "publicKeyHex": hex::encode_upper(&data),
        "sw": format_sw(sw),
    }))
}

pub fn put_certificate(
    card: &mut PicoCard,
    pin: Option<&str>,
    mgmt_key_hex: Option<&str>,
    slot_id: &str,
    cert_hex: &str,
) -> Result<serde_json::Value> {
    ensure_piv(card)?;
    if let Some(mk) = mgmt_key_hex.map(str::trim).filter(|s| !s.is_empty()) {
        authenticate_mgmt_key(card, mk)?;
    }
    if let Some(p) = pin.map(str::trim).filter(|s| !s.is_empty()) {
        verify_pin(card, p)?;
    }

    let (_, do_tag) = slot_meta(slot_id)?;
    let cert_der = decode_hex_clean(
        cert_hex,
        "憑證格式無效，請輸入 DER 編碼的十六進位字串",
    )?;
    if cert_der.is_empty() {
        return Err(anyhow!("憑證資料不可為空"));
    }

    let payload = build_put_cert_payload(do_tag, &cert_der);
    let apdu = build_apdu(0x00, INS_PUT_DATA, 0x3F, 0xFF, &payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "寫入 PIV 憑證失敗（SW={}）：請確認 Management Key / 憑證格式與長度",
            format_sw(sw)
        ));
    }

    Ok(serde_json::json!({
        "slotId": slot_id.to_ascii_uppercase(),
        "certBytes": cert_der.len(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pad_piv_pin() {
        assert_eq!(
            pad_piv_pin("123456").unwrap(),
            [b'1', b'2', b'3', b'4', b'5', b'6', 0xFF, 0xFF]
        );
        assert!(pad_piv_pin("123").is_err());
        assert!(pad_piv_pin("123456789").is_err());
    }

    #[test]
    fn test_build_put_cert_payload() {
        let p = build_put_cert_payload(&[0x5F, 0xC1, 0x05], &[0x30, 0x82, 0x01, 0x00]);
        assert_eq!(&p[0..5], &[0x5C, 0x03, 0x5F, 0xC1, 0x05]);
        assert_eq!(p[5], 0x53);
        assert!(p.ends_with(&[0x71, 0x01, 0x00, 0xFE, 0x00]));
    }

    #[test]
    fn test_slot_meta_and_alg_id() {
        assert_eq!(slot_meta("9a").unwrap().0, 0x9A);
        assert!(slot_meta("9F").is_err());
        assert_eq!(alg_id("ECCP256").unwrap(), 0x11);
        assert_eq!(alg_id("RSA2048").unwrap(), 0x07);
    }
}
