use anyhow::{Context, Result, anyhow};
use byteorder::{BigEndian, ByteOrder};
use hmac::{Hmac, Mac};
use sha1::Sha1;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha1 = Hmac<Sha1>;

use crate::apdu::{PicoCard, format_sw};
use crate::protocol::{OathAccount, OathCode, OathStatus};

pub const AID_OATH: &[u8] = &[0xA0, 0x00, 0x00, 0x05, 0x27, 0x21, 0x01];

const INS_PUT: u8 = 0x01;
const INS_DELETE: u8 = 0x02;
const INS_SET_CODE: u8 = 0x03;
const INS_RESET: u8 = 0x04;
const INS_LIST: u8 = 0xA1;
const INS_CALCULATE: u8 = 0xA2;
const INS_VALIDATE: u8 = 0xA3;
const INS_CALCULATE_ALL: u8 = 0xA4;

const TAG_NAME: u8 = 0x71;
const TAG_NAME_LIST: u8 = 0x72;
const TAG_KEY: u8 = 0x73;
const TAG_CHALLENGE: u8 = 0x74;
const TAG_RESPONSE: u8 = 0x75;
const TAG_TRUNCATED_RESPONSE: u8 = 0x76;
const TAG_HOTP: u8 = 0x77;
const TAG_PROPERTY: u8 = 0x78;
const TAG_VERSION: u8 = 0x79;
const TAG_SALT: u8 = 0x7A;
const TAG_TOUCH: u8 = 0x7C;

const TYPE_HOTP: u8 = 0x10;
const TYPE_TOTP: u8 = 0x20;
const ALG_SHA1: u8 = 0x01;
const ALG_SHA256: u8 = 0x02;
const ALG_SHA512: u8 = 0x03;

const PROP_REQUIRE_TOUCH: u8 = 0x02;

#[derive(Debug, Clone)]
pub struct OathSelectInfo {
    pub version: String,
    pub requires_password: bool,
    pub salt_hex: Option<String>,
}

fn parse_tlvs(data: &[u8]) -> Vec<(u8, &[u8])> {
    let mut out = Vec::new();
    let mut p = 0;
    while p + 2 <= data.len() {
        let tag = data[p];
        let len = data[p + 1] as usize;
        p += 2;
        if p + len > data.len() {
            break;
        }
        out.push((tag, &data[p..p + len]));
        p += len;
    }
    out
}

pub fn probe_oath(card: &mut PicoCard) -> Option<OathSelectInfo> {
    let (data, sw) = card.select(AID_OATH).ok()?;
    if sw != 0x9000 {
        return None;
    }

    let mut version = "Detected".to_string();
    let mut requires_password = false;
    let mut salt_hex = None;

    for (tag, val) in parse_tlvs(&data) {
        match tag {
            TAG_VERSION if val.len() >= 3 => {
                version = format!("{}.{}.{}", val[0], val[1], val[2]);
            }
            TAG_SALT if !val.is_empty() => {
                salt_hex = Some(hex::encode_upper(val));
            }
            TAG_CHALLENGE if !val.is_empty() => {
                requires_password = true;
            }
            _ => {}
        }
    }

    Some(OathSelectInfo {
        version,
        requires_password,
        salt_hex,
    })
}

fn ensure_oath(card: &mut PicoCard) -> Result<OathSelectInfo> {
    probe_oath(card).ok_or_else(|| anyhow!("此裝置未偵測到 OATH (YKOATH) Applet"))
}

fn parse_account_type(type_byte: u8) -> (String, String) {
    let oath_type = if (type_byte & 0xF0) == TYPE_HOTP {
        "HOTP"
    } else {
        "TOTP"
    };
    let algorithm = match type_byte & 0x0F {
        ALG_SHA256 => "SHA256",
        ALG_SHA512 => "SHA512",
        _ => "SHA1",
    };
    (oath_type.to_string(), algorithm.to_string())
}

fn split_issuer_name(raw_name: &str) -> (Option<String>, String) {
    if let Some((issuer, account)) = raw_name.split_once(':') {
        let issuer = issuer.trim();
        let account = account.trim();
        if !issuer.is_empty() && !account.is_empty() {
            return (Some(issuer.to_string()), account.to_string());
        }
    }
    (None, raw_name.to_string())
}

fn format_truncated_code(val: &[u8]) -> Option<String> {
    if val.len() < 5 {
        return None;
    }
    let digits = val[0] as usize;
    let raw = BigEndian::read_u32(&val[1..5]) & 0x7FFF_FFFF;
    let modulus = match digits {
        6 => 1_000_000u32,
        7 => 10_000_000u32,
        8 => 100_000_000u32,
        _ => 1_000_000u32,
    };
    let code = raw % modulus;
    Some(format!("{:0width$}", code, width = digits.clamp(6, 8)))
}

fn current_totp_challenge(period: u64) -> ([u8; 8], u64) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let step = now / period;
    let remaining = period - (now % period);
    (step.to_be_bytes(), remaining)
}

pub fn get_oath_status(card: &mut PicoCard) -> Result<OathStatus> {
    let info = ensure_oath(card)?;
    let (data, sw) = card.transmit(&[0x00, INS_LIST, 0x00, 0x00])?;

    let mut accounts = Vec::new();
    if sw == 0x9000 {
        for (tag, val) in parse_tlvs(&data) {
            if tag == TAG_NAME_LIST && val.len() >= 2 {
                let (oath_type, algorithm) = parse_account_type(val[0]);
                let raw_name = String::from_utf8_lossy(&val[1..]).to_string();
                let (issuer, account_name) = split_issuer_name(&raw_name);
                accounts.push(OathAccount {
                    id: raw_name,
                    issuer,
                    name: account_name,
                    oath_type,
                    algorithm,
                    digits: 6,
                    period: 30,
                    touch_required: false,
                    code: None,
                });
            }
        }
    } else if sw == 0x6982 {
        return Ok(OathStatus {
            supported: true,
            version: info.version,
            requires_password: true,
            salt_hex: info.salt_hex,
            period_remaining: 30,
            accounts: Vec::new(),
        });
    }

    let (challenge, remaining) = current_totp_challenge(30);
    if !accounts.is_empty() {
        let mut apdu = Vec::with_capacity(5 + 2 + challenge.len());
        apdu.extend_from_slice(&[0x00, INS_CALCULATE_ALL, 0x00, 0x01, 10, TAG_CHALLENGE, 8]);
        apdu.extend_from_slice(&challenge);

        if let Ok((calc_data, 0x9000)) = card.transmit(&apdu) {
            let tlvs = parse_tlvs(&calc_data);
            let mut idx = 0usize;
            while idx < tlvs.len() {
                if tlvs[idx].0 == TAG_NAME {
                    let raw_name = String::from_utf8_lossy(tlvs[idx].1).to_string();
                    if let Some(next) = tlvs.get(idx + 1)
                        && let Some(acc) = accounts.iter_mut().find(|a| a.id == raw_name)
                    {
                        match next.0 {
                            TAG_TRUNCATED_RESPONSE | TAG_RESPONSE => {
                                if !next.1.is_empty() {
                                    acc.digits = next.1[0];
                                    acc.code = format_truncated_code(next.1);
                                }
                            }
                            TAG_HOTP => {
                                acc.oath_type = "HOTP".to_string();
                            }
                            TAG_TOUCH => {
                                acc.touch_required = true;
                            }
                            _ => {}
                        }
                        idx += 2;
                        continue;
                    }
                }
                idx += 1;
            }
        }
    }

    Ok(OathStatus {
        supported: true,
        version: info.version,
        requires_password: info.requires_password,
        salt_hex: info.salt_hex,
        period_remaining: remaining as u8,
        accounts,
    })
}

pub fn calculate_one(card: &mut PicoCard, name: &str, period: u64) -> Result<OathCode> {
    ensure_oath(card)?;
    let (challenge, remaining) = current_totp_challenge(if period == 0 { 30 } else { period });
    let name_bytes = name.as_bytes();
    let payload_len = 2 + name_bytes.len() + 2 + challenge.len();
    if payload_len > 255 {
        return Err(anyhow!("帳號名稱過長"));
    }

    let mut apdu = Vec::with_capacity(5 + payload_len);
    apdu.extend_from_slice(&[0x00, INS_CALCULATE, 0x00, 0x01, payload_len as u8]);
    apdu.push(TAG_NAME);
    apdu.push(name_bytes.len() as u8);
    apdu.extend_from_slice(name_bytes);
    apdu.push(TAG_CHALLENGE);
    apdu.push(8);
    apdu.extend_from_slice(&challenge);

    let (data, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("計算 OATH 驗證碼失敗（SW={}）", format_sw(sw)));
    }

    for (tag, val) in parse_tlvs(&data) {
        if (tag == TAG_TRUNCATED_RESPONSE || tag == TAG_RESPONSE)
            && let Some(code) = format_truncated_code(val)
        {
            return Ok(OathCode {
                id: name.to_string(),
                code,
                digits: val[0],
                period_remaining: remaining as u8,
            });
        }
    }

    Err(anyhow!("裝置未回傳有效的驗證碼資料"))
}

#[derive(Debug, Clone)]
pub struct OathPutParams<'a> {
    pub name: &'a str,
    pub issuer: Option<&'a str>,
    pub secret_base32: &'a str,
    pub oath_type: &'a str,
    pub algorithm: &'a str,
    pub digits: u8,
    pub touch_required: bool,
}

pub fn put_account(card: &mut PicoCard, params: &OathPutParams<'_>) -> Result<()> {
    ensure_oath(card)?;

    let full_name = match params.issuer.map(str::trim).filter(|s| !s.is_empty()) {
        Some(iss) => format!("{}:{}", iss, params.name.trim()),
        None => params.name.trim().to_string(),
    };
    if full_name.is_empty() || full_name.len() > 64 {
        return Err(anyhow!("帳號名稱長度必須介於 1 至 64 字元"));
    }

    let cleaned_secret: String = params
        .secret_base32
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-' && *c != '=')
        .collect::<String>()
        .to_ascii_uppercase();

    let mut key_bytes = base32::decode(base32::Alphabet::Rfc4648 { padding: false }, &cleaned_secret)
        .context("密鑰格式無效，請輸入有效的 Base32 字串")?;

    // YKOATH requires keys to be at least 14 bytes (pad with trailing zeros if shorter)
    if key_bytes.len() < 14 {
        key_bytes.resize(14, 0);
    }

    let type_bits = if params.oath_type.eq_ignore_ascii_case("HOTP") {
        TYPE_HOTP
    } else {
        TYPE_TOTP
    };
    let alg_bits = match params.algorithm.to_ascii_uppercase().as_str() {
        "SHA256" => ALG_SHA256,
        "SHA512" => ALG_SHA512,
        _ => ALG_SHA1,
    };
    let digit_val = if params.digits == 8 { 8u8 } else { 6u8 };

    let name_bytes = full_name.as_bytes();
    let mut payload = Vec::with_capacity(4 + name_bytes.len() + 4 + key_bytes.len() + 2);
    payload.push(TAG_NAME);
    payload.push(name_bytes.len() as u8);
    payload.extend_from_slice(name_bytes);

    payload.push(TAG_KEY);
    payload.push((2 + key_bytes.len()) as u8);
    payload.push(type_bits | alg_bits);
    payload.push(digit_val);
    payload.extend_from_slice(&key_bytes);

    if params.touch_required {
        payload.push(TAG_PROPERTY);
        payload.push(PROP_REQUIRE_TOUCH);
    }

    if payload.len() > 255 {
        return Err(anyhow!("OATH 帳號資料過長"));
    }

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x00, INS_PUT, 0x00, 0x00, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("新增 OATH 帳號失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

pub fn delete_account(card: &mut PicoCard, name: &str) -> Result<()> {
    ensure_oath(card)?;
    let name_bytes = name.as_bytes();
    let mut apdu = Vec::with_capacity(7 + name_bytes.len());
    apdu.extend_from_slice(&[
        0x00,
        INS_DELETE,
        0x00,
        0x00,
        (2 + name_bytes.len()) as u8,
        TAG_NAME,
        name_bytes.len() as u8,
    ]);
    apdu.extend_from_slice(name_bytes);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("刪除 OATH 帳號失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

pub fn reset_oath(card: &mut PicoCard) -> Result<()> {
    ensure_oath(card)?;
    let (_, sw) = card.transmit(&[0x00, INS_RESET, 0xDE, 0xAD])?;
    if sw != 0x9000 {
        return Err(anyhow!("重置 OATH 失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

/// PBKDF2-HMAC-SHA1 producing a 16-byte YKOATH derived key (1000 iterations per YKOATH spec).
pub(crate) fn pbkdf2_hmac_sha1_16(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 16] {
    let mut salt_block = Vec::with_capacity(salt.len() + 4);
    salt_block.extend_from_slice(salt);
    salt_block.extend_from_slice(&1u32.to_be_bytes());

    let mut mac = HmacSha1::new_from_slice(password).expect("HMAC accepts any key length");
    mac.update(&salt_block);
    let mut u = mac.finalize().into_bytes();
    let mut t = u;

    for _ in 1..iterations {
        let mut mac = HmacSha1::new_from_slice(password).expect("HMAC accepts any key length");
        mac.update(&u);
        u = mac.finalize().into_bytes();
        for (ti, ui) in t.iter_mut().zip(u.iter()) {
            *ti ^= *ui;
        }
    }

    let mut out = [0u8; 16];
    out.copy_from_slice(&t[..16]);
    out
}

fn hmac_sha1_bytes(key: &[u8], msg: &[u8]) -> [u8; 20] {
    let mut mac = HmacSha1::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(msg);
    let res = mac.finalize().into_bytes();
    let mut out = [0u8; 20];
    out.copy_from_slice(&res);
    out
}

struct OathRawSelect {
    salt: Option<Vec<u8>>,
    challenge: Option<Vec<u8>>,
}

fn select_oath_raw(card: &mut PicoCard) -> Result<OathRawSelect> {
    let (data, sw) = card.select(AID_OATH)?;
    if sw != 0x9000 {
        return Err(anyhow!("此裝置未偵測到 OATH (YKOATH) Applet"));
    }
    let mut salt = None;
    let mut challenge = None;
    for (tag, val) in parse_tlvs(&data) {
        if tag == TAG_SALT && !val.is_empty() {
            salt = Some(val.to_vec());
        } else if tag == TAG_CHALLENGE && !val.is_empty() {
            challenge = Some(val.to_vec());
        }
    }
    Ok(OathRawSelect { salt, challenge })
}

pub fn validate_password(card: &mut PicoCard, password: &str) -> Result<OathStatus> {
    let raw = select_oath_raw(card)?;
    let (Some(salt), Some(challenge)) = (raw.salt, raw.challenge) else {
        return get_oath_status(card);
    };

    let key = pbkdf2_hmac_sha1_16(password.as_bytes(), &salt, 1000);
    let response = hmac_sha1_bytes(&key, &challenge);
    let host_chal: [u8; 8] = [0x42, 0x4E, 0x4B, 0x59, 0x0A, 0x0B, 0x0C, 0x0D];

    let mut payload = Vec::with_capacity(2 + 20 + 2 + 8);
    payload.push(TAG_RESPONSE);
    payload.push(20);
    payload.extend_from_slice(&response);
    payload.push(TAG_CHALLENGE);
    payload.push(8);
    payload.extend_from_slice(&host_chal);

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x00, INS_VALIDATE, 0x00, 0x00, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("OATH 密碼錯誤（SW={}）", format_sw(sw)));
    }
    get_oath_status(card)
}

pub fn set_password(card: &mut PicoCard, new_password: Option<&str>) -> Result<()> {
    let raw = select_oath_raw(card)?;

    let payload = match new_password.map(str::trim).filter(|s| !s.is_empty()) {
        None => vec![TAG_KEY, 0x00],
        Some(pw) => {
            let salt = raw.salt.ok_or_else(|| anyhow!("裝置未回傳 OATH Salt，無法設定密碼"))?;
            let key = pbkdf2_hmac_sha1_16(pw.as_bytes(), &salt, 1000);
            let host_chal: [u8; 8] = [0x42, 0x4E, 0x4B, 0x59, 0x11, 0x22, 0x33, 0x44];
            let resp = hmac_sha1_bytes(&key, &host_chal);

            let mut p = Vec::with_capacity(2 + 17 + 2 + 8 + 2 + 20);
            p.push(TAG_KEY);
            p.push(17);
            p.push(TYPE_TOTP | ALG_SHA1);
            p.extend_from_slice(&key);
            p.push(TAG_CHALLENGE);
            p.push(8);
            p.extend_from_slice(&host_chal);
            p.push(TAG_RESPONSE);
            p.push(20);
            p.extend_from_slice(&resp);
            p
        }
    };

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x00, INS_SET_CODE, 0x00, 0x00, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("設定 OATH 密碼失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_truncated_code() {
        let val = [6u8, 0x00, 0xBC, 0x61, 0x4E]; // 12345678 % 1_000_000 = 345678
        assert_eq!(format_truncated_code(&val), Some("345678".to_string()));
        let val8 = [8u8, 0x00, 0xBC, 0x61, 0x4E];
        assert_eq!(format_truncated_code(&val8), Some("12345678".to_string()));
    }

    #[test]
    fn test_split_issuer_name() {
        assert_eq!(
            split_issuer_name("GitHub:alice@example.com"),
            (Some("GitHub".to_string()), "alice@example.com".to_string())
        );
        assert_eq!(split_issuer_name("Standalone"), (None, "Standalone".to_string()));
    }

    #[test]
    fn test_pbkdf2_hmac_sha1_rfc6070() {
        // RFC 6070 Test Vector 1: P="password", S="salt", c=1
        let dk = pbkdf2_hmac_sha1_16(b"password", b"salt", 1);
        assert_eq!(hex::encode(dk), "0c60c80f961f0e71f3a9b524af601206");
    }
}
