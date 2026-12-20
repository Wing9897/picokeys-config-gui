use anyhow::{Result, anyhow};
use byteorder::{BigEndian, ByteOrder};

use crate::apdu::{PicoCard, build_apdu, decode_hex_clean, format_sw, push_ber_len};
use crate::pem::cvc_to_public_key_pem;
use crate::protocol::{DkekStatus, HsmDetails, HsmOptions, HsmRtcInfo, PinStatus};
use crate::tlv::{build_hsm_init_tlv, parse_hsm_objects};

// CardContact SmartCard-HSM / Pico HSM Applet AID
pub const AID_PICO_HSM: &[u8] = &[
    0xE8, 0x2B, 0x06, 0x01, 0x04, 0x01, 0x81, 0xC3, 0x1F, 0x02, 0x01,
];

const INS_VERIFY: u8 = 0x20;
const INS_CHANGE_REF_DATA: u8 = 0x24;
const INS_RESET_RETRY_COUNTER: u8 = 0x2C;
const INS_GENERATE_ASYM_KEY: u8 = 0x46;
const INS_INITIALIZE: u8 = 0x50;
const INS_KEY_DOMAIN: u8 = 0x52;
const INS_ENUMERATE_OBJECTS: u8 = 0x58;
const INS_PICO_HSM_EXTRAS: u8 = 0x64;
const INS_WRAP_KEY: u8 = 0x72;
const INS_UNWRAP_KEY: u8 = 0x74;
const INS_GET_CHALLENGE: u8 = 0x84;

const PIN_REF_USER: u8 = 0x81;
const PIN_REF_SO: u8 = 0x82;

const EXTRAS_OPTIONS: u8 = 0x06;
const EXTRAS_DATETIME: u8 = 0x0A;

pub fn select_hsm(card: &mut PicoCard) -> Result<Option<String>> {
    let (data, sw) = card.select(AID_PICO_HSM)?;
    if sw != 0x9000 {
        return Ok(None);
    }

    let version = if data.len() >= 2 {
        // SmartCard-HSM / Pico HSM FCI often ends with [major, minor]
        let major = data[data.len() - 2];
        let minor = data[data.len() - 1];
        format!("{}.{}", major, minor)
    } else {
        "Detected".to_string()
    };

    Ok(Some(version))
}

fn query_pin_status(card: &mut PicoCard, pin_ref: u8) -> PinStatus {
    match card.transmit(&[0x00, INS_VERIFY, 0x00, pin_ref]) {
        Ok((_, sw)) => {
            if sw == 0x9000 {
                PinStatus {
                    state: "verified".to_string(),
                    retries_remaining: None,
                    sw: format_sw(sw),
                }
            } else if (sw & 0xFFF0) == 0x63C0 {
                let retries = (sw & 0x000F) as u8;
                PinStatus {
                    state: if retries == 0 { "blocked" } else { "ready" }.to_string(),
                    retries_remaining: Some(retries),
                    sw: format_sw(sw),
                }
            } else if sw == 0x6983 {
                PinStatus {
                    state: "blocked".to_string(),
                    retries_remaining: Some(0),
                    sw: format_sw(sw),
                }
            } else if sw == 0x6984 || sw == 0x6A88 {
                PinStatus {
                    state: "uninitialized".to_string(),
                    retries_remaining: None,
                    sw: format_sw(sw),
                }
            } else {
                PinStatus {
                    state: "unknown".to_string(),
                    retries_remaining: None,
                    sw: format_sw(sw),
                }
            }
        }
        Err(_) => PinStatus {
            state: "unknown".to_string(),
            retries_remaining: None,
            sw: "0000".to_string(),
        },
    }
}

fn query_dkek_status(card: &mut PicoCard, key_domain: u8) -> DkekStatus {
    match card.transmit(&[0x80, INS_KEY_DOMAIN, 0x00, key_domain, 0x00]) {
        Ok((data, sw)) if sw == 0x9000 && data.len() >= 2 => {
            let total_shares = data[0];
            let missing_shares = data[1];
            let kcv_hex = if data.len() >= 10 {
                Some(hex::encode_upper(&data[2..10]))
            } else {
                None
            };
            DkekStatus {
                key_domain,
                available: true,
                total_shares,
                missing_shares,
                kcv_hex,
                sw: format_sw(sw),
            }
        }
        Ok((_, sw)) => DkekStatus {
            key_domain,
            available: false,
            total_shares: 0,
            missing_shares: 0,
            kcv_hex: None,
            sw: format_sw(sw),
        },
        Err(_) => DkekStatus {
            key_domain,
            available: false,
            total_shares: 0,
            missing_shares: 0,
            kcv_hex: None,
            sw: "0000".to_string(),
        },
    }
}

fn query_hsm_options(card: &mut PicoCard) -> HsmOptions {
    match card.transmit(&[0x80, INS_PICO_HSM_EXTRAS, EXTRAS_OPTIONS, 0x00, 0x00]) {
        Ok((data, sw)) if sw == 0x9000 && data.len() >= 2 => {
            let raw = BigEndian::read_u16(&data[0..2]);
            HsmOptions {
                supported: true,
                raw,
                press_to_confirm: (raw & 0x0001) != 0,
                key_usage_counter: (raw & 0x0002) != 0,
            }
        }
        Ok((data, sw)) if sw == 0x9000 && data.len() == 1 => {
            let raw = data[0] as u16;
            HsmOptions {
                supported: true,
                raw,
                press_to_confirm: (raw & 0x0001) != 0,
                key_usage_counter: (raw & 0x0002) != 0,
            }
        }
        _ => HsmOptions::default(),
    }
}

fn query_hsm_rtc(card: &mut PicoCard) -> HsmRtcInfo {
    match card.transmit(&[0x80, INS_PICO_HSM_EXTRAS, EXTRAS_DATETIME, 0x00, 0x00]) {
        Ok((data, sw)) if sw == 0x9000 && data.len() >= 8 => {
            let year = BigEndian::read_u16(&data[0..2]);
            let month = data[2];
            let day = data[3];
            let hour = data[5];
            let min = data[6];
            let sec = data[7];
            let iso = if year >= 2000 && (1..=12).contains(&month) && (1..=31).contains(&day) {
                Some(format!(
                    "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
                    year, month, day, hour, min, sec
                ))
            } else {
                None
            };
            HsmRtcInfo {
                supported: true,
                iso_string: iso,
                raw_hex: Some(hex::encode_upper(&data)),
            }
        }
        _ => HsmRtcInfo::default(),
    }
}

pub fn get_hsm_details(card: &mut PicoCard) -> Result<HsmDetails> {
    let Some(version) = select_hsm(card)? else {
        return Err(anyhow!("此裝置未偵測到 Pico HSM / SmartCard-HSM Applet"));
    };

    let user_pin = query_pin_status(card, PIN_REF_USER);
    let so_pin = query_pin_status(card, PIN_REF_SO);
    let initialized = user_pin.state != "uninitialized";

    let objects = match card.transmit(&[0x80, INS_ENUMERATE_OBJECTS, 0x00, 0x00, 0x00]) {
        Ok((data, 0x9000)) => parse_hsm_objects(&data),
        _ => Vec::new(),
    };

    let dkek = query_dkek_status(card, 0);
    let options = query_hsm_options(card);
    let rtc = query_hsm_rtc(card);

    Ok(HsmDetails {
        version,
        initialized,
        user_pin,
        so_pin,
        objects,
        dkek,
        options,
        rtc,
    })
}

fn ensure_hsm_selected(card: &mut PicoCard) -> Result<()> {
    if select_hsm(card)?.is_none() {
        return Err(anyhow!("無法選取 Pico HSM Applet"));
    }
    Ok(())
}

pub(crate) fn parse_so_pin_hex(so_pin_hex: &str) -> Result<Vec<u8>> {
    let bytes = decode_hex_clean(
        so_pin_hex,
        "SO-PIN 格式無效，必須為 16 個十六進位字元（例如 3537363231383830）",
    )?;
    if bytes.len() != 8 {
        return Err(anyhow!("SO-PIN 必須剛好為 8 位元組（16 hex 字元）"));
    }
    Ok(bytes)
}

#[derive(Debug, Clone)]
pub struct HsmInitParams<'a> {
    pub so_pin_hex: &'a str,
    pub user_pin: &'a str,
    pub retry_counter: u8,
    pub dkek_shares: u8,
    pub key_domains: u8,
    pub allow_reset_retry: bool,
    pub transport_pin: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct RtcDateTime {
    pub year: u16,
    pub month: u8,
    pub day: u8,
    pub day_of_week: u8,
    pub hour: u8,
    pub minute: u8,
    pub second: u8,
}

pub fn hsm_initialize(card: &mut PicoCard, params: &HsmInitParams<'_>) -> Result<()> {
    ensure_hsm_selected(card)?;

    let so_pin_bytes = parse_so_pin_hex(params.so_pin_hex)?;

    let payload = build_hsm_init_tlv(
        &so_pin_bytes,
        params.user_pin.as_bytes(),
        params.retry_counter,
        params.dkek_shares,
        params.key_domains,
        params.allow_reset_retry,
        params.transport_pin,
    )?;

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x80, INS_INITIALIZE, 0x00, 0x00, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "HSM 初始化失敗（SW={}）：請確認 SO-PIN 是否正確或裝置狀態",
            format_sw(sw)
        ));
    }
    Ok(())
}

pub fn hsm_verify_pin(card: &mut PicoCard, pin: &str) -> Result<PinStatus> {
    ensure_hsm_selected(card)?;
    let bytes = pin.as_bytes();
    if bytes.is_empty() || bytes.len() > 16 {
        return Err(anyhow!("PIN 長度無效"));
    }

    let mut apdu = Vec::with_capacity(5 + bytes.len());
    apdu.extend_from_slice(&[0x00, INS_VERIFY, 0x00, PIN_REF_USER, bytes.len() as u8]);
    apdu.extend_from_slice(bytes);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(PinStatus {
            state: "verified".to_string(),
            retries_remaining: None,
            sw: format_sw(sw),
        })
    } else if (sw & 0xFFF0) == 0x63C0 {
        let rem = (sw & 0x000F) as u8;
        Err(anyhow!("User PIN 錯誤，剩餘 {} 次重試機會（SW={}）", rem, format_sw(sw)))
    } else if sw == 0x6983 {
        Err(anyhow!("User PIN 已被鎖定（SW=6983），請使用 SO-PIN 解鎖"))
    } else {
        Err(anyhow!("PIN 驗證失敗（SW={}）", format_sw(sw)))
    }
}

pub fn hsm_change_pin(card: &mut PicoCard, old_pin: &str, new_pin: &str) -> Result<()> {
    ensure_hsm_selected(card)?;
    if new_pin.len() < 6 || new_pin.len() > 16 {
        return Err(anyhow!("新 User PIN 長度必須介於 6 至 16 字元"));
    }

    let mut payload = Vec::with_capacity(old_pin.len() + new_pin.len());
    payload.extend_from_slice(old_pin.as_bytes());
    payload.extend_from_slice(new_pin.as_bytes());

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[
        0x00,
        INS_CHANGE_REF_DATA,
        0x00,
        PIN_REF_USER,
        payload.len() as u8,
    ]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw == 0x9000 {
        Ok(())
    } else if (sw & 0xFFF0) == 0x63C0 {
        let rem = (sw & 0x000F) as u8;
        Err(anyhow!("舊 PIN 錯誤，剩餘 {} 次重試機會（SW={}）", rem, format_sw(sw)))
    } else {
        Err(anyhow!("修改 PIN 失敗（SW={}）", format_sw(sw)))
    }
}

pub fn hsm_unblock_pin(card: &mut PicoCard, so_pin_hex: &str, new_pin: &str) -> Result<()> {
    ensure_hsm_selected(card)?;
    let so_pin_bytes = parse_so_pin_hex(so_pin_hex)?;
    if new_pin.len() < 6 || new_pin.len() > 16 {
        return Err(anyhow!("新 User PIN 長度必須介於 6 至 16 字元"));
    }

    let mut payload = Vec::with_capacity(so_pin_bytes.len() + new_pin.len());
    payload.extend_from_slice(&so_pin_bytes);
    payload.extend_from_slice(new_pin.as_bytes());

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[
        0x00,
        INS_RESET_RETRY_COUNTER,
        0x00,
        PIN_REF_USER,
        payload.len() as u8,
    ]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "解鎖 User PIN 失敗（SW={}）：請確認 SO-PIN 正確且初始化時有啟用允許解鎖",
            format_sw(sw)
        ));
    }
    Ok(())
}

pub fn hsm_set_options(
    card: &mut PicoCard,
    press_to_confirm: bool,
    key_usage_counter: bool,
) -> Result<()> {
    ensure_hsm_selected(card)?;
    let mut opts: u16 = 0;
    if press_to_confirm {
        opts |= 0x0001;
    }
    if key_usage_counter {
        opts |= 0x0002;
    }
    let bytes = opts.to_be_bytes();
    let apdu = [
        0x80,
        INS_PICO_HSM_EXTRAS,
        EXTRAS_OPTIONS,
        0x00,
        0x02,
        bytes[0],
        bytes[1],
    ];
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("寫入 Pico HSM 動態選項失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

pub fn hsm_sync_rtc(card: &mut PicoCard, dt: RtcDateTime) -> Result<()> {
    ensure_hsm_selected(card)?;
    let y = dt.year.to_be_bytes();
    let apdu = [
        0x80,
        INS_PICO_HSM_EXTRAS,
        EXTRAS_DATETIME,
        0x00,
        0x08,
        y[0],
        y[1],
        dt.month,
        dt.day,
        dt.day_of_week,
        dt.hour,
        dt.minute,
        dt.second,
    ];
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("同步 RTC 時間失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

pub fn hsm_get_random(card: &mut PicoCard, length: u8) -> Result<String> {
    ensure_hsm_selected(card)?;
    let req_len = if length == 0 { 16 } else { length };
    let (data, sw) = card.transmit(&[0x00, INS_GET_CHALLENGE, 0x00, 0x00, req_len])?;
    if sw != 0x9000 {
        return Err(anyhow!("讀取硬體亂數失敗（SW={}）", format_sw(sw)));
    }
    Ok(hex::encode_upper(data))
}

pub fn hsm_delete_object(card: &mut PicoCard, file_id_hex: &str) -> Result<()> {
    ensure_hsm_selected(card)?;
    let fid = decode_hex_clean(
        file_id_hex,
        "File ID 格式無效，必須為 4 位十六進位字元（例如 CC01）",
    )?;
    if fid.len() != 2 {
        return Err(anyhow!("File ID 必須剛好為 2 位元組"));
    }

    let apdu = [0x00, 0xE4, 0x02, 0x00, 0x02, fid[0], fid[1]];
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "刪除 HSM 物件失敗（SW={}）：請確認已先驗證 User PIN",
            format_sw(sw)
        ));
    }
    Ok(())
}

fn build_hsm_keygen_payload(algorithm: &str) -> Result<Vec<u8>> {
    let mut pub_key_do = Vec::new();
    match algorithm.to_ascii_uppercase().as_str() {
        "ECC-P256" | "SECP256R1" | "P256" => {
            // id-TA-ECDSA-SHA-256
            pub_key_do.extend_from_slice(&[
                0x06, 0x0A, 0x04, 0x00, 0x7F, 0x00, 0x07, 0x02, 0x02, 0x02, 0x02, 0x03,
            ]);
            // secp256r1 (NIST P-256) explicit domain parameters (BSI TR-03110 / SmartCard-HSM)
            pub_key_do.extend_from_slice(&[0x81, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x82, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFC",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x83, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x84, 0x41]);
            pub_key_do.extend_from_slice(&hex::decode(
                "046B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C2964FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x85, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x87, 0x01, 0x01]);
        }
        "ECC-P384" | "SECP384R1" | "P384" => {
            // id-TA-ECDSA-SHA-384 + secp384r1 (NIST P-384) explicit domain parameters
            pub_key_do.extend_from_slice(&[
                0x06, 0x0A, 0x04, 0x00, 0x7F, 0x00, 0x07, 0x02, 0x02, 0x02, 0x02, 0x04,
            ]);
            pub_key_do.extend_from_slice(&[0x81, 0x30]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFF",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x82, 0x30]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFC",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x83, 0x30]);
            pub_key_do.extend_from_slice(&hex::decode(
                "B3312FA7E23EE7E4988E056BE3F82D19181D9C6EFE8141120314088F5013875AC656398D8A2ED19D2A85C8EDD3EC2AEF",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x84, 0x61]);
            pub_key_do.extend_from_slice(&hex::decode(
                "04AA87CA22BE8B05378EB1C71EF320AD746E1D3B628BA79B9859F741E082542A385502F25DBF55296C3A545E3872760AB73617DE4A96262C6F5D9E98BF9292DC29F8F41DBD289A147CE9DA3113B5F0B8C00A60B1CE1D7E819D7A431D7C90EA0E5F",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x85, 0x30]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFC7634D81F4372DDF581A0DB248B0A77AECEC196ACCC52973",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x87, 0x01, 0x01]);
        }
        "ECC-K256" | "SECP256K1" => {
            // id-TA-ECDSA-SHA-256 + secp256k1 (Bitcoin / Ethereum) explicit domain parameters
            pub_key_do.extend_from_slice(&[
                0x06, 0x0A, 0x04, 0x00, 0x7F, 0x00, 0x07, 0x02, 0x02, 0x02, 0x02, 0x03,
            ]);
            pub_key_do.extend_from_slice(&[0x81, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x82, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "0000000000000000000000000000000000000000000000000000000000000000",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x83, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "0000000000000000000000000000000000000000000000000000000000000007",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x84, 0x41]);
            pub_key_do.extend_from_slice(&hex::decode(
                "0479BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x85, 0x20]);
            pub_key_do.extend_from_slice(&hex::decode(
                "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141",
            ).unwrap());
            pub_key_do.extend_from_slice(&[0x87, 0x01, 0x01]);
        }
        "RSA-2048" | "RSA2048" => {
            // id-TA-RSA-v1_5-SHA-256 + modulus bit length 2048 (0x0800)
            pub_key_do.extend_from_slice(&[
                0x06, 0x0A, 0x04, 0x00, 0x7F, 0x00, 0x07, 0x02, 0x02, 0x02, 0x01, 0x02,
            ]);
            pub_key_do.extend_from_slice(&[0x02, 0x02, 0x08, 0x00]);
        }
        other => {
            return Err(anyhow!("不支援的金鑰演算法: {}", other));
        }
    }

    // SmartCard-HSM CVC request body: 5F29 (CPI=00) + 42 (CAR) + 7F49 (public key) + 5F20 (CHR)
    let mut payload = Vec::with_capacity(4 + 10 + 4 + pub_key_do.len() + 11);
    payload.extend_from_slice(&[0x5F, 0x29, 0x01, 0x00]);
    payload.extend_from_slice(&[0x42, 0x08]);
    payload.extend_from_slice(b"UTDUMMY1");
    payload.extend_from_slice(&[0x7F, 0x49]);
    push_ber_len(&mut payload, pub_key_do.len());
    payload.extend_from_slice(&pub_key_do);
    payload.extend_from_slice(&[0x5F, 0x20, 0x08]);
    payload.extend_from_slice(b"UTKEY001");
    Ok(payload)
}

pub fn hsm_import_dkek_share(
    card: &mut PicoCard,
    key_domain: u8,
    share_hex: &str,
) -> Result<DkekStatus> {
    ensure_hsm_selected(card)?;
    let share = decode_hex_clean(
        share_hex,
        "DKEK Share 格式無效，必須為 64 位十六進位字元（32 bytes）",
    )?;
    if share.len() != 32 {
        return Err(anyhow!("DKEK Share 長度必須剛好為 32 位元組（64 hex 字元）"));
    }

    let apdu = build_apdu(0x80, INS_KEY_DOMAIN, 0x00, key_domain, &share);
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "匯入 DKEK Share 失敗（SW={}）：請確認 Key Domain 已啟用且尚有缺額",
            format_sw(sw)
        ));
    }
    Ok(query_dkek_status(card, key_domain))
}

pub fn hsm_generate_keypair(
    card: &mut PicoCard,
    user_pin: &str,
    key_id: u8,
    algorithm: &str,
) -> Result<serde_json::Value> {
    ensure_hsm_selected(card)?;
    hsm_verify_pin(card, user_pin)?;

    let payload = build_hsm_keygen_payload(algorithm)?;
    let apdu = build_apdu(0x00, INS_GENERATE_ASYM_KEY, key_id, 0x00, &payload);
    let (data, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "HSM 產生金鑰失敗（SW={}）：請確認 Key ID ({}) 未被佔用且已授權",
            format_sw(sw),
            key_id
        ));
    }

    let public_key_pem = cvc_to_public_key_pem(&data, algorithm);

    Ok(serde_json::json!({
        "keyId": key_id,
        "algorithm": algorithm,
        "cvcHex": hex::encode_upper(&data),
        "publicKeyPem": public_key_pem,
        "sw": format_sw(sw),
    }))
}

pub fn hsm_wrap_key(
    card: &mut PicoCard,
    user_pin: &str,
    key_id: u8,
) -> Result<serde_json::Value> {
    ensure_hsm_selected(card)?;
    hsm_verify_pin(card, user_pin)?;

    let (data, sw) = card.transmit(&[0x80, INS_WRAP_KEY, key_id, 0x00, 0x00])?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "匯出加密金鑰（Wrap）失敗（SW={}）：請確認已匯入完整 DKEK 且金鑰存在",
            format_sw(sw)
        ));
    }

    Ok(serde_json::json!({
        "keyId": key_id,
        "wrappedBlobHex": hex::encode_upper(&data),
        "bytes": data.len(),
    }))
}

pub fn hsm_unwrap_key(
    card: &mut PicoCard,
    user_pin: &str,
    key_id: u8,
    wrapped_blob_hex: &str,
) -> Result<()> {
    ensure_hsm_selected(card)?;
    hsm_verify_pin(card, user_pin)?;

    let blob = decode_hex_clean(
        wrapped_blob_hex,
        "Wrapped Key Blob 格式無效，必須為十六進位字串",
    )?;
    if blob.is_empty() {
        return Err(anyhow!("Wrapped Key Blob 不可為空"));
    }

    let apdu = build_apdu(0x80, INS_UNWRAP_KEY, key_id, 0x00, &blob);
    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!(
            "還原加密金鑰（Unwrap）失敗（SW={}）：請確認 DKEK 與 Blob 正確",
            format_sw(sw)
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_so_pin_hex_accepts_colons_and_spaces() {
        let bytes = parse_so_pin_hex("35:37:36:32 31:38:38:30").unwrap();
        assert_eq!(bytes, b"57621880");
    }

    #[test]
    fn test_parse_so_pin_hex_rejects_wrong_length() {
        assert!(parse_so_pin_hex("1234").is_err());
        assert!(parse_so_pin_hex("ZZZZZZZZZZZZZZZZ").is_err());
    }

    #[test]
    fn test_build_hsm_keygen_payload_ecc_and_rsa() {
        let ecc = build_hsm_keygen_payload("ECC-P256").unwrap();
        assert_eq!(&ecc[0..6], &[0x5F, 0x29, 0x01, 0x00, 0x42, 0x08]);
        assert!(ecc.len() > 200);

        let rsa = build_hsm_keygen_payload("RSA-2048").unwrap();
        assert!(rsa.ends_with(b"UTKEY001"));

        assert!(build_hsm_keygen_payload("UNKNOWN").is_err());
    }
}
