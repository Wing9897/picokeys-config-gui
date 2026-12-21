use anyhow::{Result, anyhow};
use byteorder::{BigEndian, ByteOrder};

use crate::protocol::{CapabilityItem, DeviceInfo, HsmObjectInfo, PhyConfigPatch};

// Management Tags
pub const MAN_TAG_USB_SUPPORTED: u8 = 0x01;
pub const MAN_TAG_SERIAL: u8 = 0x02;
pub const MAN_TAG_USB_ENABLED: u8 = 0x03;
pub const MAN_TAG_FORM_FACTOR: u8 = 0x04;
pub const MAN_TAG_VERSION: u8 = 0x05;

// PHY Data Tags
pub const TAG_VIDPID: u8 = 0x00;
pub const TAG_LED_GPIO: u8 = 0x04;
pub const TAG_LED_BRIGHTNESS: u8 = 0x05;
pub const TAG_OPTS: u8 = 0x06;
pub const TAG_PRESENCE_TIMEOUT: u8 = 0x08;
pub const TAG_PRODUCT_NAME: u8 = 0x09;
pub const TAG_ENABLED_CURVES: u8 = 0x0A;
pub const TAG_LED_DRIVER: u8 = 0x0C;

// FIDO Capability Bitmasks
pub const CAP_OTP: u16 = 0x0001;
pub const CAP_U2F: u16 = 0x0002;
pub const CAP_OPENPGP: u16 = 0x0008;
pub const CAP_PIV: u16 = 0x0010;
pub const CAP_OATH: u16 = 0x0020;
pub const CAP_FIDO2: u16 = 0x0200;

pub fn clean_device_name(raw: &str) -> (String, String) {
    let mut name = raw.to_string();
    let mut interface = "0".to_string();

    if let Some(last_space) = name.rfind(' ') {
        let suffix = &name[last_space + 1..];
        if !suffix.is_empty() && suffix.chars().all(|c| c.is_ascii_digit()) {
            interface = suffix.to_string();
            name = name[..last_space].to_string();
        }
    }

    let stop_words = [" Interface", " CCID", " OTP", " HID", " Keyboard"];
    let mut cut_idx = name.len();
    let lower_name = name.to_lowercase();
    for word in stop_words {
        if let Some(idx) = lower_name.find(&word.to_lowercase())
            && idx < cut_idx
        {
            cut_idx = idx;
        }
    }
    if let Some(idx) = lower_name.find(" fido") {
        let prefix_part = lower_name[..idx].trim();
        if !prefix_part.ends_with("pico") && idx < cut_idx {
            cut_idx = idx;
        }
    }
    name = name[..cut_idx].trim().to_string();

    let prefix = "Pol Henarejos ";
    if let Some(stripped) = name.strip_prefix(prefix) {
        name = stripped.to_string();
    }

    if name.is_empty() {
        if let Some(idx) = raw.rfind(' ') {
            name = raw[..idx].to_string();
        } else {
            name = raw.to_string();
        }
    }

    (name, interface)
}

pub fn build_capabilities(supported: u16, enabled: u16) -> Vec<CapabilityItem> {
    let defs = [
        ("otp", "Yubico OTP", CAP_OTP),
        ("u2f", "FIDO U2F", CAP_U2F),
        ("fido2", "FIDO2 / WebAuthn", CAP_FIDO2),
        ("oath", "OATH (TOTP / HOTP)", CAP_OATH),
        ("openpgp", "OpenPGP", CAP_OPENPGP),
        ("piv", "PIV Smart Card", CAP_PIV),
    ];

    defs.into_iter()
        .map(|(id, name, mask)| CapabilityItem {
            id: id.to_string(),
            name: name.to_string(),
            supported: (supported & mask) != 0,
            enabled: (enabled & mask) != 0,
        })
        .collect()
}

pub fn parse_management_tlv(data: &[u8], info: &mut DeviceInfo) {
    let mut p = 0;
    if !data.is_empty() && data[0] as usize == data.len() - 1 {
        p = 1;
    }

    let mut found_enabled = false;

    while p + 2 <= data.len() {
        let tag = data[p];
        let len = data[p + 1] as usize;
        p += 2;
        if p + len > data.len() {
            break;
        }
        let val = &data[p..p + len];

        match tag {
            MAN_TAG_SERIAL if len >= 4 => {
                info.serial = Some(BigEndian::read_u32(&val[0..4]));
            }
            MAN_TAG_VERSION if len >= 3 => {
                info.version = format!("{}.{}.{}", val[0], val[1], val[2]);
            }
            MAN_TAG_FORM_FACTOR if len >= 1 => {
                info.form_factor = match val[0] {
                    1 => "Keychain (USB-A)".to_string(),
                    2 => "Keychain (USB-C)".to_string(),
                    3 => "Pico (內建)".to_string(),
                    4 => "Pico (外置)".to_string(),
                    other => format!("Unknown (0x{:02X})", other),
                };
            }
            MAN_TAG_USB_SUPPORTED if len >= 2 => {
                info.supported_caps = BigEndian::read_u16(&val[0..2]);
            }
            MAN_TAG_USB_ENABLED if len >= 2 => {
                info.enabled_caps = BigEndian::read_u16(&val[0..2]);
                found_enabled = true;
            }
            _ => {}
        }
        p += len;
    }

    if !found_enabled {
        info.enabled_caps = info.supported_caps;
    }
    info.capabilities = build_capabilities(info.supported_caps, info.enabled_caps);
}

pub fn serialize_phy_patch(patch: &PhyConfigPatch) -> Result<Vec<u8>> {
    let mut b = Vec::new();

    match (patch.vid, patch.pid) {
        (Some(v), Some(p)) => {
            b.extend_from_slice(&[TAG_VIDPID, 4]);
            b.extend_from_slice(&v.to_be_bytes());
            b.extend_from_slice(&p.to_be_bytes());
        }
        (Some(_), None) | (None, Some(_)) => {
            return Err(anyhow!("VID 與 PID 必須成對提供"));
        }
        (None, None) => {}
    }

    if let Some(v) = patch.led_gpio {
        b.extend_from_slice(&[TAG_LED_GPIO, 1, v]);
    }
    if let Some(v) = patch.led_brightness {
        b.extend_from_slice(&[TAG_LED_BRIGHTNESS, 1, v]);
    }
    if let Some(v) = patch.opts {
        b.extend_from_slice(&[TAG_OPTS, 2]);
        b.extend_from_slice(&v.to_be_bytes());
    }
    if let Some(v) = patch.presence_timeout {
        b.extend_from_slice(&[TAG_PRESENCE_TIMEOUT, 1, v]);
    }
    if let Some(name) = &patch.product_name {
        if !name.is_ascii() {
            return Err(anyhow!("產品名稱僅支援 ASCII 字元"));
        }
        if name.len() > 14 {
            return Err(anyhow!("產品名稱長度不可超過 14 字元"));
        }
        let mut payload = name.as_bytes().to_vec();
        if !payload.contains(&0) {
            payload.push(0x00);
        }
        b.push(TAG_PRODUCT_NAME);
        b.push(payload.len() as u8);
        b.extend(payload);
    }
    if let Some(v) = patch.curves {
        b.extend_from_slice(&[TAG_ENABLED_CURVES, 4]);
        b.extend_from_slice(&v.to_be_bytes());
    }
    if let Some(v) = patch.led_driver {
        b.extend_from_slice(&[TAG_LED_DRIVER, 1, v]);
    }

    if b.is_empty() {
        return Err(anyhow!("未包含任何要寫入的配置欄位"));
    }

    Ok(b)
}

/// Parse the Pico PHY TLV block (same tag layout as `serialize_phy_patch`) into a config snapshot.
pub fn parse_phy_tlv(data: &[u8]) -> PhyConfigPatch {
    let mut out = PhyConfigPatch::default();
    let mut p = 0;
    while p + 2 <= data.len() {
        let tag = data[p];
        let len = data[p + 1] as usize;
        p += 2;
        if p + len > data.len() {
            break;
        }
        let val = &data[p..p + len];
        p += len;
        match tag {
            TAG_VIDPID if len == 4 => {
                out.vid = Some(u16::from_be_bytes([val[0], val[1]]));
                out.pid = Some(u16::from_be_bytes([val[2], val[3]]));
            }
            TAG_LED_GPIO if len == 1 => out.led_gpio = Some(val[0]),
            TAG_LED_BRIGHTNESS if len == 1 => out.led_brightness = Some(val[0]),
            TAG_OPTS if len == 2 => out.opts = Some(u16::from_be_bytes([val[0], val[1]])),
            TAG_PRESENCE_TIMEOUT if len == 1 => out.presence_timeout = Some(val[0]),
            TAG_PRODUCT_NAME => {
                let end = val.iter().position(|b| *b == 0).unwrap_or(val.len());
                out.product_name = Some(String::from_utf8_lossy(&val[..end]).to_string());
            }
            TAG_ENABLED_CURVES if len == 4 => {
                out.curves = Some(u32::from_be_bytes([val[0], val[1], val[2], val[3]]));
            }
            TAG_LED_DRIVER if len == 1 => out.led_driver = Some(val[0]),
            _ => {}
        }
    }
    out
}

pub fn build_hsm_init_tlv(
    so_pin: &[u8],
    user_pin: &[u8],
    retry_counter: u8,
    dkek_shares: u8,
    key_domains: u8,
    allow_reset_retry: bool,
    transport_pin: bool,
) -> Result<Vec<u8>> {
    if so_pin.len() != 8 {
        return Err(anyhow!("SO-PIN 必須為 8 位元組（16 個十六進位字元）"));
    }
    if user_pin.len() < 6 || user_pin.len() > 16 {
        return Err(anyhow!("User PIN 長度必須介於 6 至 16 個字元"));
    }
    if retry_counter == 0 || retry_counter > 15 {
        return Err(anyhow!("PIN 重試次數必須介於 1 至 15 之間"));
    }

    let mut opts: u16 = 0x0000;
    if allow_reset_retry {
        opts |= 0x0001;
    }
    if transport_pin {
        opts |= 0x0002;
    }

    let mut tlv = Vec::new();
    // 0x80: Initialization options (2 bytes)
    tlv.extend_from_slice(&[0x80, 0x02]);
    tlv.extend_from_slice(&opts.to_be_bytes());

    // 0x81: Initial User PIN
    tlv.push(0x81);
    tlv.push(user_pin.len() as u8);
    tlv.extend_from_slice(user_pin);

    // 0x82: Initialization code (SO-PIN, 8 bytes)
    tlv.push(0x82);
    tlv.push(so_pin.len() as u8);
    tlv.extend_from_slice(so_pin);

    // 0x91: User PIN retry counter
    tlv.extend_from_slice(&[0x91, 0x01, retry_counter]);

    // 0x92: Number of DKEK shares (only if > 0)
    if dkek_shares > 0 {
        tlv.extend_from_slice(&[0x92, 0x01, dkek_shares]);
    }

    // 0x97: Number of key domains (only if > 0)
    if key_domains > 0 {
        tlv.extend_from_slice(&[0x97, 0x01, key_domains]);
    }

    Ok(tlv)
}

pub fn parse_hsm_objects(data: &[u8]) -> Vec<HsmObjectInfo> {
    let mut items = Vec::new();
    for &[prefix, slot_id] in data.as_chunks::<2>().0 {
        let file_id = format!("{:02X}{:02X}", prefix, slot_id);
        let category = match prefix {
            0xCC => "Private Key (PRKD)".to_string(),
            0xC4 => "Public Key / Key Metadata".to_string(),
            0xCE => "Certificate (EE)".to_string(),
            0xCA => "CA Certificate".to_string(),
            0xCF => "Data Object".to_string(),
            0xCD => "Secret Key (Symmetric)".to_string(),
            0x2F if slot_id == 0x02 => "Device Auth Certificate (EF.C.DevAut)".to_string(),
            _ => format!("Object (0x{:02X})", prefix),
        };
        items.push(HsmObjectInfo {
            file_id,
            category,
            slot_id,
        });
    }
    items
}

/// Generic BER-TLV lookup supporting 1-byte and 2-byte tags and recursive descent
/// into specified constructed template tags.
pub fn find_ber_tlv<'a>(data: &'a [u8], target_tag: u16, recurse_tags: &[u16]) -> Option<&'a [u8]> {
    let mut p = 0;
    while p < data.len() {
        let mut tag = data[p] as u16;
        p += 1;
        if (tag & 0x1F) == 0x1F && p < data.len() {
            tag = (tag << 8) | data[p] as u16;
            p += 1;
        }
        if p >= data.len() {
            break;
        }

        let len = if data[p] < 0x80 {
            let l = data[p] as usize;
            p += 1;
            l
        } else if data[p] == 0x81 && p + 1 < data.len() {
            let l = data[p + 1] as usize;
            p += 2;
            l
        } else if data[p] == 0x82 && p + 2 < data.len() {
            let l = ((data[p + 1] as usize) << 8) | (data[p + 2] as usize);
            p += 3;
            l
        } else {
            break;
        };

        if p + len > data.len() {
            break;
        }
        let val = &data[p..p + len];
        if tag == target_tag {
            return Some(val);
        }
        if recurse_tags.contains(&tag)
            && let Some(nested) = find_ber_tlv(val, target_tag, recurse_tags)
        {
            return Some(nested);
        }
        p += len;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_clean_device_name() {
        assert_eq!(
            clean_device_name("Pol Henarejos Pico FIDO CCID Interface 0"),
            ("Pico FIDO".to_string(), "0".to_string())
        );
        assert_eq!(
            clean_device_name("Pol Henarejos Pico HSM 1"),
            ("Pico HSM".to_string(), "1".to_string())
        );
        assert_eq!(
            clean_device_name("Generic SmartCard Reader"),
            ("Generic SmartCard Reader".to_string(), "0".to_string())
        );
    }

    #[test]
    fn test_parse_management_tlv_safe_and_complete() {
        // payload len = 6 + 5 + 3 + 4 = 18
        // tag 0x02 (serial=123456), tag 0x05 (ver=6.6.0), tag 0x04 (form_factor=2), tag 0x01 (sup=0x0202)
        let data = vec![
            18, // total payload len
            0x02, 0x04, 0x00, 0x01, 0xE2, 0x40, // serial 123456
            0x05, 0x03, 0x06, 0x06, 0x00, // version 6.6.0
            0x04, 0x01, 0x02, // USB-C
            0x01, 0x02, 0x02, 0x02, // supported: FIDO2 + U2F
        ];
        let mut info = DeviceInfo::default();
        parse_management_tlv(&data, &mut info);

        assert_eq!(info.serial, Some(123456));
        assert_eq!(info.version, "6.6.0");
        assert_eq!(info.form_factor, "Keychain (USB-C)");
        assert_eq!(info.supported_caps, 0x0202);
        assert_eq!(info.enabled_caps, 0x0202); // fallback when enabled tag missing
    }

    #[test]
    fn test_parse_management_tlv_zero_len_form_factor_no_panic() {
        let data = vec![0x04, 0x00];
        let mut info = DeviceInfo::default();
        parse_management_tlv(&data, &mut info);
        assert!(info.form_factor.is_empty());
    }

    #[test]
    fn test_serialize_phy_patch_partial() {
        let patch = PhyConfigPatch {
            vid: Some(0x20A0),
            pid: Some(0x4230),
            led_brightness: Some(128),
            product_name: Some("PicoHSM".to_string()),
            ..Default::default()
        };
        let bytes = serialize_phy_patch(&patch).unwrap();
        assert_eq!(
            bytes,
            vec![
                0x00, 0x04, 0x20, 0xA0, 0x42, 0x30, // VID:PID
                0x05, 0x01, 0x80, // Brightness
                0x09, 0x08, b'P', b'i', b'c', b'o', b'H', b'S', b'M', 0x00, // Name + NUL
            ]
        );
    }

    #[test]
    fn test_serialize_phy_patch_rejects_mismatched_vid_pid() {
        let patch = PhyConfigPatch {
            vid: Some(0x1050),
            pid: None,
            ..Default::default()
        };
        assert!(serialize_phy_patch(&patch).is_err());
    }

    #[test]
    fn test_build_hsm_init_tlv() {
        let so_pin = hex::decode("3537363231383830").unwrap();
        let tlv = build_hsm_init_tlv(&so_pin, b"648219", 3, 2, 1, true, false).unwrap();
        assert_eq!(
            tlv,
            vec![
                0x80, 0x02, 0x00, 0x01, // options
                0x81, 0x06, b'6', b'4', b'8', b'2', b'1', b'9', // user pin
                0x82, 0x08, 0x35, 0x37, 0x36, 0x32, 0x31, 0x38, 0x38, 0x30, // so pin
                0x91, 0x01, 0x03, // retry counter
                0x92, 0x01, 0x02, // dkek shares
                0x97, 0x01, 0x01, // key domains
            ]
        );
    }

    #[test]
    fn test_parse_hsm_objects() {
        let raw = vec![0x2F, 0x02, 0xCC, 0x01, 0xCE, 0x01];
        let objs = parse_hsm_objects(&raw);
        assert_eq!(objs.len(), 3);
        assert_eq!(objs[0].file_id, "2F02");
        assert_eq!(objs[1].category, "Private Key (PRKD)");
        assert_eq!(objs[2].slot_id, 1);
    }
}
