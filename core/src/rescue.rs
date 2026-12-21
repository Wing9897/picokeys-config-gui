use anyhow::{Result, anyhow};

use crate::apdu::{PicoCard, format_sw};
use crate::protocol::{PhyConfigPatch, SecureBootStatus};
use crate::tlv::{parse_phy_tlv, serialize_phy_patch};

pub const AID_PICO_RESCUE: &[u8] = &[0xA0, 0x58, 0x3F, 0xC1, 0x9B, 0x7E, 0x4F, 0x21, 0x00];

pub const INS_RESCUE_WRITE_PHY: u8 = 0x1C;
pub const INS_RESCUE_SECURE: u8 = 0x1D;
pub const INS_RESCUE_READ_INFO: u8 = 0x1E;

#[derive(Debug, Clone)]
pub struct RescueInfo {
    pub platform: String,
    pub product_type: String,
}

pub fn probe_rescue(card: &mut PicoCard) -> Option<RescueInfo> {
    let (data, sw) = card.select(AID_PICO_RESCUE).ok()?;
    if sw != 0x9000 {
        return None;
    }

    if data.len() >= 2 {
        let platform = match data[0] {
            0x00 => "RP2040".to_string(),
            0x01 => "RP2350".to_string(),
            0x02 => "ESP32-S3".to_string(),
            0x03 => "ESP32".to_string(),
            0x04 => "ESP32-S2".to_string(),
            other => format!("未知 (0x{:02X})", other),
        };
        let product_type = match data[1] {
            0x01 => "Pico HSM".to_string(),
            0x02 => "Pico FIDO".to_string(),
            0x03 => "Pico OpenPGP".to_string(),
            other => format!("未知 (0x{:02X})", other),
        };
        Some(RescueInfo {
            platform,
            product_type,
        })
    } else {
        Some(RescueInfo {
            platform: "未知平台".to_string(),
            product_type: "Pico Key".to_string(),
        })
    }
}

pub fn write_phy_config(card: &mut PicoCard, patch: &PhyConfigPatch) -> Result<()> {
    let (_, sw_sel) = card.select(AID_PICO_RESCUE)?;
    if sw_sel != 0x9000 {
        return Err(anyhow!(
            "無法連線至 Pico Rescue 介面（SW={}）",
            format_sw(sw_sel)
        ));
    }

    let payload = serialize_phy_patch(patch)?;
    if payload.len() > 255 {
        return Err(anyhow!("PHY 配置資料過長（超過 255 bytes）"));
    }

    let mut apdu = Vec::with_capacity(5 + payload.len());
    apdu.extend_from_slice(&[0x80, INS_RESCUE_WRITE_PHY, 0x01, 0x00, payload.len() as u8]);
    apdu.extend_from_slice(&payload);

    let (_, sw) = card.transmit(&apdu)?;
    if sw != 0x9000 {
        return Err(anyhow!("寫入 PHY 配置失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}

pub fn read_phy_config(card: &mut PicoCard) -> Result<serde_json::Value> {
    let (_, sw_sel) = card.select(AID_PICO_RESCUE)?;
    if sw_sel != 0x9000 {
        return Err(anyhow!(
            "無法連線至 Pico Rescue 介面（SW={}）",
            format_sw(sw_sel)
        ));
    }

    let (data, sw) = card.transmit(&[0x80, INS_RESCUE_READ_INFO, 0x01, 0x00, 0x00])?;
    if sw != 0x9000 {
        return Err(anyhow!("此韌體不支援讀取 PHY 配置（SW={}）", format_sw(sw)));
    }

    Ok(serde_json::json!({
        "config": parse_phy_tlv(&data),
        "rawHex": hex::encode_upper(&data),
    }))
}

pub fn get_secure_boot_status(card: &mut PicoCard) -> Result<SecureBootStatus> {
    let (_, sw_sel) = card.select(AID_PICO_RESCUE)?;
    if sw_sel != 0x9000 {
        return Err(anyhow!(
            "無法連線至 Pico Rescue 介面（SW={}）",
            format_sw(sw_sel)
        ));
    }

    let (data, sw) = card
        .transmit(&[0x80, INS_RESCUE_READ_INFO, 0x03, 0x00, 0x00])
        .unwrap_or((Vec::new(), 0x0000));

    if sw == 0x9000 && data.len() >= 2 {
        Ok(SecureBootStatus {
            supported: true,
            unknown: false,
            enabled: data[0] != 0,
            locked: data[1] != 0,
            sw: format_sw(sw),
        })
    } else {
        Ok(SecureBootStatus {
            supported: false,
            unknown: true,
            enabled: false,
            locked: false,
            sw: format_sw(sw),
        })
    }
}

pub fn enable_secure_boot(card: &mut PicoCard, lock: bool) -> Result<()> {
    let (_, sw_sel) = card.select(AID_PICO_RESCUE)?;
    if sw_sel != 0x9000 {
        return Err(anyhow!(
            "無法連線至 Pico Rescue 介面（SW={}）",
            format_sw(sw_sel)
        ));
    }

    let p2 = if lock { 0x01 } else { 0x00 };
    let (_, sw) = card.transmit(&[0x80, INS_RESCUE_SECURE, 0x00, p2, 0x00])?;
    if sw != 0x9000 {
        return Err(anyhow!("安全啟動設定失敗（SW={}）", format_sw(sw)));
    }
    Ok(())
}
