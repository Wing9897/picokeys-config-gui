use anyhow::{Result, anyhow};

use crate::apdu::{PicoCard, format_sw};
use crate::protocol::DeviceInfo;
use crate::tlv::parse_management_tlv;

pub const AID_FIDO_MAN: &[u8] = &[0xA0, 0x00, 0x00, 0x05, 0x27, 0x47, 0x11, 0x17];
pub const INS_MGMT_READ: u8 = 0x1D;
pub const INS_FIDO_RESET: u8 = 0x1E;

pub fn probe_fido_management(card: &mut PicoCard, info: &mut DeviceInfo) -> bool {
    let Ok((ver_raw, sw_sel)) = card.select(AID_FIDO_MAN) else {
        return false;
    };
    if sw_sel != 0x9000 {
        return false;
    }

    info.has_fido = true;
    let raw_ver = String::from_utf8_lossy(&ver_raw).trim().to_string();
    if !raw_ver.is_empty() {
        info.version = raw_ver;
    }

    if let Ok((mgmt_data, sw_man)) = card.transmit(&[0x00, INS_MGMT_READ, 0x00, 0x00, 0x00])
        && sw_man == 0x9000
    {
        parse_management_tlv(&mgmt_data, info);
    }

    true
}

pub fn fido_reset(card: &mut PicoCard) -> Result<()> {
    let (_, sw_sel) = card.select(AID_FIDO_MAN)?;
    if sw_sel != 0x9000 {
        return Err(anyhow!(
            "裝置未支援 FIDO Management 模組（SW={}），HSM 或獨立 OpenPGP 韌體不支援此重置方式",
            format_sw(sw_sel)
        ));
    }

    let (_, sw) = card.transmit(&[0x00, INS_FIDO_RESET, 0x00, 0x00])?;
    match sw {
        0x9000 => Ok(()),
        0x6985 => Err(anyhow!(
            "重置被拒絕或逾時（SW=6985）：請重新插拔裝置並在通電 10 秒內立即執行重置"
        )),
        0x6986 => Err(anyhow!(
            "未偵測到實體按鍵確認（SW=6986）：請在裝置 LED 閃爍時按下確認鍵"
        )),
        other => Err(anyhow!("重置失敗（SW={}）", format_sw(other))),
    }
}
