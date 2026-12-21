use anyhow::{Context, Result, anyhow};
use byteorder::{ByteOrder, LittleEndian};
use futures_lite::future::block_on;
use nusb::transfer::{Direction, EndpointType, RequestBuffer};
use nusb::{DeviceInfo as UsbDeviceInfo, Interface};

pub const WEBCCID_PREFIX: &str = "webccid::";

const KNOWN_VIDS: &[u16] = &[0x2E8A, 0xFEFF, 0x1050, 0x20A0, 0x234B, 0x303A];

const CCID_PC_TO_RDR_ICC_POWER_ON: u8 = 0x62;
const CCID_PC_TO_RDR_XFR_BLOCK: u8 = 0x6F;
const CCID_RDR_TO_PC_DATA_BLOCK: u8 = 0x80;

#[derive(Debug, Clone)]
pub struct WebCcidDeviceSummary {
    pub reader_id: String,
    pub display_name: String,
    pub interface_number: u8,
}

fn is_candidate_webccid(dev: &UsbDeviceInfo) -> Option<(u8, String)> {
    let vid = dev.vendor_id();
    let prod = dev.product_string().unwrap_or("");
    let mfg = dev.manufacturer_string().unwrap_or("");
    let lower_meta = format!("{} {}", mfg, prod).to_lowercase();

    let vendor_match = KNOWN_VIDS.contains(&vid)
        || lower_meta.contains("pico")
        || lower_meta.contains("henarejos")
        || lower_meta.contains("yubikey")
        || lower_meta.contains("nitrokey");

    for iface in dev.interfaces() {
        let iface_str = iface.interface_string().unwrap_or("");
        let lower_iface = iface_str.to_lowercase();
        let is_webccid_str = lower_iface.contains("webccid") || lower_iface.contains("ccid");

        // Pico Key WebCCID uses Vendor-Specific class (0xFF)
        if iface.class() == 0xFF && (is_webccid_str || vendor_match) {
            let clean_name = if !prod.is_empty() {
                prod.to_string()
            } else if !iface_str.is_empty() {
                iface_str.to_string()
            } else {
                format!("Pico Key ({:04X}:{:04X})", vid, dev.product_id())
            };
            return Some((iface.interface_number(), clean_name));
        }
    }
    None
}

fn make_reader_id(dev: &UsbDeviceInfo, iface_num: u8) -> String {
    let serial = dev
        .serial_number()
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("bus{}-addr{}", dev.bus_number(), dev.device_address()));
    format!(
        "{}{:04X}:{:04X}:{}:{}",
        WEBCCID_PREFIX,
        dev.vendor_id(),
        dev.product_id(),
        iface_num,
        serial
    )
}

pub fn parse_reader_id(reader_id: &str) -> Option<(String, String)> {
    let rest = reader_id.strip_prefix(WEBCCID_PREFIX)?;
    let mut parts = rest.splitn(4, ':');
    let _vid = parts.next()?;
    let _pid = parts.next()?;
    let iface = parts.next()?;
    Some(("Pico Key (WebCCID)".to_string(), format!("USB#{}", iface)))
}

pub fn list_webccid_devices() -> Vec<WebCcidDeviceSummary> {
    let Ok(iter) = nusb::list_devices() else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for dev in iter {
        if let Some((iface_num, display_name)) = is_candidate_webccid(&dev) {
            out.push(WebCcidDeviceSummary {
                reader_id: make_reader_id(&dev, iface_num),
                display_name,
                interface_number: iface_num,
            });
        }
    }
    out
}

pub struct WebCcidCard {
    interface: Interface,
    ep_out: u8,
    ep_in: u8,
    seq: u8,
}

impl WebCcidCard {
    pub fn connect_by_id(reader_id: &str) -> Result<Self> {
        let iter = nusb::list_devices().context("無法列舉 USB 裝置")?;

        for dev_info in iter {
            let Some((iface_num, _)) = is_candidate_webccid(&dev_info) else {
                continue;
            };
            if make_reader_id(&dev_info, iface_num) != reader_id {
                continue;
            }

            let device = dev_info
                .open()
                .with_context(|| format!("無法開啟 WebCCID USB 裝置 ({})", reader_id))?;

            let config = device
                .active_configuration()
                .context("無法讀取 USB 裝置組態")?;

            let mut ep_out: Option<u8> = None;
            let mut ep_in: Option<u8> = None;

            for group in config.interfaces() {
                if group.interface_number() != iface_num {
                    continue;
                }
                for alt in group.alt_settings() {
                    for ep in alt.endpoints() {
                        if ep.transfer_type() == EndpointType::Bulk {
                            match ep.direction() {
                                Direction::Out => ep_out = Some(ep.address()),
                                Direction::In => ep_in = Some(ep.address()),
                            }
                        }
                    }
                    if ep_out.is_some() && ep_in.is_some() {
                        break;
                    }
                }
            }

            let (Some(out_addr), Some(in_addr)) = (ep_out, ep_in) else {
                return Err(anyhow!(
                    "WebCCID 介面 #{} 缺少 Bulk IN/OUT 端點",
                    iface_num
                ));
            };

            let interface = device
                .claim_interface(iface_num)
                .with_context(|| format!("無法佔用 WebCCID 介面 #{}", iface_num))?;

            let mut card = Self {
                interface,
                ep_out: out_addr,
                ep_in: in_addr,
                seq: 0,
            };

            // Power on ICC slot (ignore non-fatal errors if already powered)
            let _ = card.icc_power_on();
            return Ok(card);
        }

        Err(anyhow!("找不到對應的 WebCCID 裝置: {}", reader_id))
    }

    fn next_seq(&mut self) -> u8 {
        let s = self.seq;
        self.seq = self.seq.wrapping_add(1);
        s
    }

    fn send_ccid_frame(&mut self, msg_type: u8, payload: &[u8], param1: u8) -> Result<Vec<u8>> {
        let seq = self.next_seq();
        let mut frame = Vec::with_capacity(10 + payload.len());
        frame.push(msg_type);
        let mut len_le = [0u8; 4];
        LittleEndian::write_u32(&mut len_le, payload.len() as u32);
        frame.extend_from_slice(&len_le);
        frame.push(0x00); // bSlot
        frame.push(seq); // bSeq
        frame.push(param1); // bPowerSelect / bBWI
        frame.push(0x00); // wLevelParameter lo
        frame.push(0x00); // wLevelParameter hi
        frame.extend_from_slice(payload);

        let out_res = block_on(self.interface.bulk_out(self.ep_out, frame));
        out_res
            .status
            .map_err(|e| anyhow!("WebCCID Bulk OUT 失敗: {}", e))?;

        // Read CCID response; handle time-extension packets (bStatus & 0xC0 == 0x80)
        for _ in 0..32 {
            let in_res = block_on(self.interface.bulk_in(self.ep_in, RequestBuffer::new(4096)));
            in_res
                .status
                .map_err(|e| anyhow!("WebCCID Bulk IN 失敗: {}", e))?;

            let mut buf = in_res.data;
            if buf.len() < 10 {
                return Err(anyhow!("WebCCID 回應標頭過短 ({} bytes)", buf.len()));
            }

            let resp_type = buf[0];
            let data_len = LittleEndian::read_u32(&buf[1..5]) as usize;
            let b_status = buf[7];
            let b_error = buf[8];

            // Time extension request: wait for next block
            if (b_status & 0xC0) == 0x80 {
                continue;
            }

            if (b_status & 0xC0) != 0x00 {
                return Err(anyhow!(
                    "WebCCID 指令執行失敗 (type=0x{:02X}, status=0x{:02X}, error=0x{:02X})",
                    resp_type,
                    b_status,
                    b_error
                ));
            }

            if resp_type != CCID_RDR_TO_PC_DATA_BLOCK {
                return Err(anyhow!(
                    "未預期的 WebCCID 回應類型: 0x{:02X}",
                    resp_type
                ));
            }

            // Read remaining chunks if response spans multiple USB transfers
            const MAX_CCID_PAYLOAD: usize = 65536;
            if data_len > MAX_CCID_PAYLOAD {
                return Err(anyhow!("WebCCID 回應長度異常 ({} bytes)", data_len));
            }
            let expected_total = 10usize
                .checked_add(data_len)
                .ok_or_else(|| anyhow!("WebCCID 回應長度溢位"))?;
            while buf.len() < expected_total {
                let more = block_on(self.interface.bulk_in(self.ep_in, RequestBuffer::new(4096)));
                more.status
                    .map_err(|e| anyhow!("WebCCID 續讀 Bulk IN 失敗: {}", e))?;
                if more.data.is_empty() {
                    break;
                }
                buf.extend_from_slice(&more.data);
            }

            if buf.len() < expected_total {
                return Err(anyhow!(
                    "WebCCID 回應資料不完整 (預期 {} bytes，實收 {} bytes)",
                    expected_total,
                    buf.len()
                ));
            }

            return Ok(buf[10..expected_total].to_vec());
        }

        Err(anyhow!("WebCCID 等待裝置回應逾時（過多時間延長封包）"))
    }

    fn icc_power_on(&mut self) -> Result<Vec<u8>> {
        self.send_ccid_frame(CCID_PC_TO_RDR_ICC_POWER_ON, &[], 0x00)
    }

    pub fn transmit_raw(&mut self, apdu: &[u8]) -> Result<Vec<u8>> {
        self.send_ccid_frame(CCID_PC_TO_RDR_XFR_BLOCK, apdu, 0x00)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_reader_id_valid() {
        let parsed = parse_reader_id("webccid::2E8A:10FE:3:0831EB9965800000");
        assert_eq!(
            parsed,
            Some(("Pico Key (WebCCID)".to_string(), "USB#3".to_string()))
        );
    }

    #[test]
    fn test_parse_reader_id_invalid() {
        assert_eq!(parse_reader_id("Pol Henarejos Pico Key 0"), None);
        assert_eq!(parse_reader_id("webccid::2E8A"), None);
    }
}
