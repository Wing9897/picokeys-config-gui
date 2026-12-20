use anyhow::{Result, anyhow};

use crate::apdu::{PicoCard, build_apdu, format_sw};
use crate::protocol::{OpenPgpInfo, OpenPgpSlotInfo};
use crate::tlv::find_ber_tlv as find_ber_tlv_generic;

const PGP_RECURSE_TAGS: &[u16] = &[0x6E, 0x65, 0x73];

fn find_ber_tlv(data: &[u8], target_tag: u16) -> Option<&[u8]> {
    find_ber_tlv_generic(data, target_tag, PGP_RECURSE_TAGS)
}

pub const AID_OPENPGP: &[u8] = &[0xD2, 0x76, 0x00, 0x01, 0x24, 0x01];

const INS_VERIFY: u8 = 0x20;
const INS_CHANGE_REF_DATA: u8 = 0x24;
const INS_GENERATE_ASYM_KEY: u8 = 0x47;
const INS_GET_DATA: u8 = 0xCA;
const INS_PUT_DATA: u8 = 0xDA;

pub fn probe_openpgp(card: &mut PicoCard) -> Option<String> {
    let (_, sw) = card.select(AID_OPENPGP).ok()?;
    if sw == 0x9000 {
        Some("Detected".to_string())
    } else {
        None
    }
}

fn ensure_openpgp(card: &mut PicoCard) -> Result<()> {
    if probe_openpgp(card).is_none() {
        return Err(anyhow!("此裝置未偵測到 OpenPGP Applet"));
    }
    Ok(())
}

fn read_do(card: &mut PicoCard, p1: u8, p2: u8) -> Option<Vec<u8>> {
    let (data, sw) = card.transmit(&[0x00, INS_GET_DATA, p1, p2, 0x00]).ok()?;
    if sw == 0x9000 && !data.is_empty() {
        Some(data)
    } else {
        None
    }
}

fn is_empty_fp(fp: &[u8]) -> bool {
    fp.is_empty() || fp.iter().all(|b| *b == 0)
}

pub fn get_openpgp_info(card: &mut PicoCard) -> Result<OpenPgpInfo> {
    ensure_openpgp(card)?;

    let mut info = OpenPgpInfo {
        supported: true,
        ..Default::default()
    };

    if let Some(app_data) = read_do(card, 0x00, 0x6E) {
        if let Some(aid) = find_ber_tlv(&app_data, 0x4F) {
            info.aid_hex = Some(hex::encode_upper(aid));
            if aid.len() >= 14 {
                info.version = Some(format!("{}.{}", aid[6], aid[7]));
                info.manufacturer_hex = Some(hex::encode_upper(&aid[8..10]));
                info.serial_hex = Some(hex::encode_upper(&aid[10..14]));
            }
        }

        if let Some(pw) = find_ber_tlv(&app_data, 0xC4)
            && pw.len() >= 7
        {
            info.pw1_retries = Some(pw[4]);
            info.reset_retries = Some(pw[5]);
            info.pw3_retries = Some(pw[6]);
        }

        if let Some(fps) = find_ber_tlv(&app_data, 0xC5)
            && fps.len() >= 60
        {
            let slots = [
                ("Sign", "簽章金鑰 (Signature)", &fps[0..20]),
                ("Decrypt", "加密金鑰 (Decryption)", &fps[20..40]),
                ("Auth", "驗證金鑰 (Authentication)", &fps[40..60]),
            ];
            info.slots = slots
                .into_iter()
                .map(|(id, label, fp)| OpenPgpSlotInfo {
                    slot_id: id.to_string(),
                    label: label.to_string(),
                    fingerprint: if is_empty_fp(fp) {
                        None
                    } else {
                        Some(hex::encode_upper(fp))
                    },
                })
                .collect();
        }
    }

    if let Some(holder_data) = read_do(card, 0x00, 0x65) {
        if let Some(name) = find_ber_tlv(&holder_data, 0x5B) {
            let s = String::from_utf8_lossy(name).trim().to_string();
            if !s.is_empty() {
                info.cardholder_name = Some(s.replace("<<", " "));
            }
        }
        if let Some(lang) = find_ber_tlv(&holder_data, 0x5F2D) {
            let s = String::from_utf8_lossy(lang).trim().to_string();
            if !s.is_empty() {
                info.language = Some(s);
            }
        }
    }

    if let Some(url_data) = read_do(card, 0x5F, 0x50) {
        let s = String::from_utf8_lossy(&url_data).trim().to_string();
        if !s.is_empty() {
            info.url = Some(s);
        }
    }

    Ok(info)
}

pub fn verify_pin(card: &mut PicoCard, is_admin: bool, pin: &str) -> Result<()> {
    ensure_openpgp(card)?;
    let p2 = if is_admin { 0x83 } else { 0x82 };
    let bytes = pin.as_bytes();
    if bytes.len() < 6 || bytes.len() > 127 {
        return Err(anyhow!("OpenPGP PIN 長度無效（需至少 6 字元）"));
    }

    let mut apdu = Vec::with_capacity(5 + bytes.len());
    apdu.extend_from_slice(&[0x00, INS_VERIFY, 0x00, p2, bytes.len() as u8]);
    apdu.extend_from_slice(bytes);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(())
    } else if (sw & 0xFFF0) == 0x63C0 {
        Err(anyhow!("OpenPGP PIN 錯誤，剩餘 {} 次重試機會", sw & 0x000F))
    } else if sw == 0x6983 {
        Err(anyhow!("OpenPGP PIN 已被鎖定"))
    } else {
        Err(anyhow!("OpenPGP PIN 驗證失敗（SW={}）", format_sw(sw)))
    }
}

pub fn change_pin(card: &mut PicoCard, is_admin: bool, old_pin: &str, new_pin: &str) -> Result<()> {
    ensure_openpgp(card)?;
    let p2 = if is_admin { 0x83 } else { 0x81 };
    let min_len = if is_admin { 8 } else { 6 };
    if new_pin.len() < min_len {
        return Err(anyhow!("新 PIN 長度不足（至少 {} 字元）", min_len));
    }

    let mut payload = Vec::with_capacity(old_pin.len() + new_pin.len());
    payload.extend_from_slice(old_pin.as_bytes());
    payload.extend_from_slice(new_pin.as_bytes());

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x00, INS_CHANGE_REF_DATA, 0x00, p2, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(())
    } else if (sw & 0xFFF0) == 0x63C0 {
        Err(anyhow!("舊 PIN 錯誤，剩餘 {} 次重試機會", sw & 0x000F))
    } else {
        Err(anyhow!("修改 OpenPGP PIN 失敗（SW={}）", format_sw(sw)))
    }
}

fn crt_for_slot(slot: &str) -> Result<u8> {
    match slot.to_ascii_lowercase().as_str() {
        "sign" | "sig" => Ok(0xB6),
        "decrypt" | "dec" => Ok(0xB8),
        "auth" => Ok(0xA4),
        other => Err(anyhow!("不支援的 OpenPGP 槽位: {}（僅支援 Sign / Decrypt / Auth）", other)),
    }
}

fn put_do(card: &mut PicoCard, p1: u8, p2: u8, data: &[u8]) -> Result<()> {
    if data.len() > 255 {
        return Err(anyhow!("OpenPGP 欄位資料過長（上限 255 bytes）"));
    }
    let apdu = build_apdu(0x00, INS_PUT_DATA, p1, p2, data);
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "寫入 OpenPGP 資料物件 {:02X}{:02X} 失敗（SW={}）",
            p1,
            p2,
            format_sw(sw)
        ));
    }
    Ok(())
}

pub fn generate_keypair(
    card: &mut PicoCard,
    admin_pin: &str,
    slot: &str,
) -> Result<serde_json::Value> {
    ensure_openpgp(card)?;
    verify_pin(card, true, admin_pin)?;
    let crt = crt_for_slot(slot)?;

    let apdu = [0x00, INS_GENERATE_ASYM_KEY, 0x80, 0x00, 0x02, crt, 0x00];
    let (data, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "OpenPGP 產生金鑰失敗（SW={}）：請確認 Admin PIN (PW3) 正確",
            format_sw(sw)
        ));
    }

    Ok(serde_json::json!({
        "slot": slot,
        "publicKeyHex": hex::encode_upper(&data),
        "sw": format_sw(sw),
    }))
}

pub fn update_metadata(
    card: &mut PicoCard,
    admin_pin: &str,
    name: Option<&str>,
    language: Option<&str>,
    url: Option<&str>,
) -> Result<()> {
    ensure_openpgp(card)?;
    verify_pin(card, true, admin_pin)?;

    if let Some(n) = name.map(str::trim).filter(|s| !s.is_empty()) {
        // OpenPGP Card 3.4 stores cardholder name with `<<` separating surname and given name
        let formatted = n.replace(' ', "<<");
        put_do(card, 0x00, 0x5B, formatted.as_bytes())?;
    }
    if let Some(lang) = language.map(str::trim).filter(|s| !s.is_empty()) {
        put_do(card, 0x5F, 0x2D, lang.as_bytes())?;
    }
    if let Some(u) = url.map(str::trim).filter(|s| !s.is_empty()) {
        put_do(card, 0x5F, 0x50, u.as_bytes())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_find_ber_tlv_nested_template() {
        // 6E 09 [4F 03 D2 76 00] [C4 02 03 03]
        let data = vec![0x6E, 0x09, 0x4F, 0x03, 0xD2, 0x76, 0x00, 0xC4, 0x02, 0x03, 0x03];
        assert_eq!(find_ber_tlv(&data, 0x4F), Some(&[0xD2, 0x76, 0x00][..]));
        assert_eq!(find_ber_tlv(&data, 0xC4), Some(&[0x03, 0x03][..]));
        assert_eq!(find_ber_tlv(&data, 0x5B), None);
    }

    #[test]
    fn test_crt_for_slot() {
        assert_eq!(crt_for_slot("Sign").unwrap(), 0xB6);
        assert_eq!(crt_for_slot("decrypt").unwrap(), 0xB8);
        assert_eq!(crt_for_slot("auth").unwrap(), 0xA4);
        assert!(crt_for_slot("other").is_err());
    }
}
