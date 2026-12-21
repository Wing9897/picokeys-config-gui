use anyhow::{Context, Result, anyhow};
use byteorder::{BigEndian, ByteOrder};
use pcsc::{Card, Context as PcscContext, MAX_BUFFER_SIZE, Protocols, Scope, ShareMode};
use std::ffi::{CStr, CString};

use crate::protocol::ApduLogEntry;
use crate::webccid::{WEBCCID_PREFIX, WebCcidCard};

pub fn establish_context() -> Result<PcscContext> {
    PcscContext::establish(Scope::User)
        .context("無法建立 PC/SC 智慧卡服務連線（請確認系統智慧卡服務已啟動）")
}

pub fn try_establish_context() -> Result<Option<PcscContext>> {
    match PcscContext::establish(Scope::User) {
        Ok(ctx) => Ok(Some(ctx)),
        Err(pcsc::Error::NoService | pcsc::Error::ServiceStopped) => Ok(None),
        Err(err) => Err(err).context("無法建立 PC/SC 智慧卡服務連線"),
    }
}

pub fn list_readers(ctx: &PcscContext) -> Result<Vec<CString>> {
    let mut buf = vec![0u8; 4096];
    match ctx.list_readers(&mut buf) {
        Ok(iter) => Ok(iter.map(|r| r.to_owned()).collect()),
        Err(pcsc::Error::NoReadersAvailable) => Ok(Vec::new()),
        Err(pcsc::Error::InsufficientBuffer) => {
            let len = ctx
                .list_readers_len()
                .context("讀取智慧卡讀卡機清單長度失敗")?;
            let mut large_buf = vec![0u8; len];
            let iter = ctx
                .list_readers(&mut large_buf)
                .context("列舉智慧卡讀卡機失敗")?;
            Ok(iter.map(|r| r.to_owned()).collect())
        }
        Err(err) => Err(err).context("列舉智慧卡讀卡機失敗"),
    }
}

enum CardTransport {
    Pcsc(Card),
    WebCcid(WebCcidCard),
}

pub struct PicoCard {
    transport: CardTransport,
    logs: Vec<ApduLogEntry>,
}

fn build_retry_le_apdu(apdu: &[u8], expected_len: u8) -> Vec<u8> {
    let mut retry_apdu = apdu.to_vec();
    if retry_apdu.len() == 4 {
        // Case 1 -> Case 2 short
        retry_apdu.push(expected_len);
    } else if retry_apdu.len() == 5 {
        // Case 2 short: replace Le
        retry_apdu[4] = expected_len;
    } else if retry_apdu[4] == 0x00 && retry_apdu.len() >= 7 {
        // Extended-length APDU (ISO 7816-4)
        if retry_apdu.len() == 7 {
            // Case 2 extended: replace 2-byte Le
            retry_apdu[5] = 0x00;
            retry_apdu[6] = expected_len;
        } else {
            let lc_ext = u16::from_be_bytes([retry_apdu[5], retry_apdu[6]]) as usize;
            if retry_apdu.len() == 7 + lc_ext {
                // Case 3 extended -> Case 4 extended: append 2-byte Le
                retry_apdu.extend_from_slice(&[0x00, expected_len]);
            } else if retry_apdu.len() == 9 + lc_ext {
                // Case 4 extended: replace trailing 2-byte Le
                let n = retry_apdu.len();
                retry_apdu[n - 2] = 0x00;
                retry_apdu[n - 1] = expected_len;
            }
        }
    } else {
        let lc = retry_apdu[4] as usize;
        if retry_apdu.len() == 5 + lc {
            // Case 3 short (no Le) -> Case 4 short (append Le)
            retry_apdu.push(expected_len);
        } else {
            // Case 4 short: replace trailing Le
            let last_idx = retry_apdu.len() - 1;
            retry_apdu[last_idx] = expected_len;
        }
    }
    retry_apdu
}

impl PicoCard {
    pub fn connect(ctx: &PcscContext, reader: &CStr) -> Result<Self> {
        let attempts = [
            (ShareMode::Shared, Protocols::ANY),
            (ShareMode::Shared, Protocols::T1),
            (ShareMode::Shared, Protocols::T0),
        ];

        let mut last_err = None;
        for (share_mode, protocol) in attempts {
            match ctx.connect(reader, share_mode, protocol) {
                Ok(card) => {
                    return Ok(Self {
                        transport: CardTransport::Pcsc(card),
                        logs: Vec::new(),
                    });
                }
                Err(err) => {
                    last_err = Some(err);
                }
            }
        }

        Err(anyhow!(
            "無法連線至讀卡機 {}: {}",
            reader.to_string_lossy(),
            last_err
                .map(|e| e.to_string())
                .unwrap_or_else(|| "未知連線錯誤".to_string())
        ))
    }

    pub fn connect_webccid(reader_id: &str) -> Result<Self> {
        let card = WebCcidCard::connect_by_id(reader_id)?;
        Ok(Self {
            transport: CardTransport::WebCcid(card),
            logs: Vec::new(),
        })
    }

    pub fn connect_by_name(reader_name: &str) -> Result<Self> {
        if reader_name.starts_with(WEBCCID_PREFIX) {
            return Self::connect_webccid(reader_name);
        }
        let ctx = establish_context()?;
        let cstr = CString::new(reader_name).context("無效的讀卡機名稱")?;
        Self::connect(&ctx, &cstr)
    }

    fn raw_transmit(&mut self, apdu: &[u8]) -> Result<Vec<u8>> {
        match &mut self.transport {
            CardTransport::Pcsc(card) => {
                let mut buf = [0u8; MAX_BUFFER_SIZE];
                let resp = card.transmit(apdu, &mut buf).context("APDU 傳輸失敗")?;
                Ok(resp.to_vec())
            }
            CardTransport::WebCcid(card) => card.transmit_raw(apdu),
        }
    }

    pub fn take_logs(&mut self) -> Vec<ApduLogEntry> {
        std::mem::take(&mut self.logs)
    }

    pub fn transmit(&mut self, apdu: &[u8]) -> Result<(Vec<u8>, u16)> {
        self.logs.push(ApduLogEntry {
            direction: "TX".to_string(),
            hex: hex::encode_upper(apdu),
            sw: None,
            note: None,
        });

        let resp = self.raw_transmit(apdu)?;

        if resp.len() < 2 {
            return Err(anyhow!(
                "讀卡機回傳異常短資料（僅 {} 位元組）",
                resp.len()
            ));
        }

        let mut sw = BigEndian::read_u16(&resp[resp.len() - 2..]);
        let mut data = resp[..resp.len() - 2].to_vec();

        // 處理 SW = 0x6CXX (Wrong Le)，自動以建議長度重送一次
        if (sw >> 8) == 0x6C && apdu.len() >= 4 {
            let expected_len = (sw & 0xFF) as u8;
            self.logs.push(ApduLogEntry {
                direction: "RX".to_string(),
                hex: String::new(),
                sw: Some(format!("{:04X}", sw)),
                note: Some(format!("重試 Le=0x{:02X}", expected_len)),
            });

            let retry_apdu = build_retry_le_apdu(apdu, expected_len);
            let retry_resp = self.raw_transmit(&retry_apdu)?;

            if retry_resp.len() < 2 {
                return Err(anyhow!(
                    "重試傳輸回傳異常短資料（僅 {} 位元組）",
                    retry_resp.len()
                ));
            }
            sw = BigEndian::read_u16(&retry_resp[retry_resp.len() - 2..]);
            data = retry_resp[..retry_resp.len() - 2].to_vec();
        }

        // 處理 SW = 0x61XX (More data available)，自動發送 GET RESPONSE
        let mut guard = 0usize;
        while (sw >> 8) == 0x61 && guard < 32 {
            guard += 1;
            let len = (sw & 0xFF) as u8;
            self.logs.push(ApduLogEntry {
                direction: "RX".to_string(),
                hex: hex::encode_upper(&data),
                sw: Some(format!("{:04X}", sw)),
                note: Some(format!("GET RESPONSE ({} bytes)", len)),
            });

            let get_resp = [0x00, 0xC0, 0x00, 0x00, len];
            let rx = self.raw_transmit(&get_resp)?;

            if rx.len() < 2 {
                return Err(anyhow!(
                    "GET RESPONSE 回傳異常短資料（僅 {} 位元組）",
                    rx.len()
                ));
            }
            data.extend_from_slice(&rx[..rx.len() - 2]);
            sw = BigEndian::read_u16(&rx[rx.len() - 2..]);
        }

        self.logs.push(ApduLogEntry {
            direction: "RX".to_string(),
            hex: hex::encode_upper(&data),
            sw: Some(format!("{:04X}", sw)),
            note: None,
        });

        Ok((data, sw))
    }

    pub fn select(&mut self, aid: &[u8]) -> Result<(Vec<u8>, u16)> {
        let mut apdu = Vec::with_capacity(6 + aid.len());
        apdu.extend_from_slice(&[0x00, 0xA4, 0x04, 0x04, aid.len() as u8]);
        apdu.extend_from_slice(aid);
        self.transmit(&apdu)
    }
}

pub fn format_sw(sw: u16) -> String {
    format!("{:04X}", sw)
}

/// Build an ISO 7816-4 Case 3 APDU, automatically using extended length when `data.len() > 255`.
pub fn build_apdu(cla: u8, ins: u8, p1: u8, p2: u8, data: &[u8]) -> Vec<u8> {
    if data.len() <= 255 {
        let mut apdu = Vec::with_capacity(5 + data.len());
        apdu.extend_from_slice(&[cla, ins, p1, p2, data.len() as u8]);
        apdu.extend_from_slice(data);
        apdu
    } else {
        let mut apdu = Vec::with_capacity(7 + data.len());
        apdu.extend_from_slice(&[
            cla,
            ins,
            p1,
            p2,
            0x00,
            (data.len() >> 8) as u8,
            (data.len() & 0xFF) as u8,
        ]);
        apdu.extend_from_slice(data);
        apdu
    }
}

/// Append a definite BER/DER TLV length field.
pub fn push_ber_len(out: &mut Vec<u8>, len: usize) {
    if len < 0x80 {
        out.push(len as u8);
    } else if len <= 0xFF {
        out.push(0x81);
        out.push(len as u8);
    } else {
        out.push(0x82);
        out.push((len >> 8) as u8);
        out.push((len & 0xFF) as u8);
    }
}

/// Decode a hex string after stripping whitespace and `:` separators.
pub fn decode_hex_clean(input: &str, err_msg: &str) -> Result<Vec<u8>> {
    let cleaned: String = input
        .chars()
        .filter(|c| !c.is_whitespace() && *c != ':')
        .collect();
    hex::decode(&cleaned).map_err(|_| anyhow!("{}", err_msg))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_retry_le_apdu_all_cases() {
        // Case 1 -> Case 2
        assert_eq!(build_retry_le_apdu(&[0x00, 0x20, 0x00, 0x81], 0x10), vec![0x00, 0x20, 0x00, 0x81, 0x10]);
        // Case 2 replace Le
        assert_eq!(build_retry_le_apdu(&[0x00, 0xCA, 0x00, 0x6E, 0x00], 0x22), vec![0x00, 0xCA, 0x00, 0x6E, 0x22]);
        // Case 3 -> Case 4 append Le
        assert_eq!(
            build_retry_le_apdu(&[0x00, 0xA4, 0x04, 0x04, 0x02, 0xAA, 0xBB], 0x08),
            vec![0x00, 0xA4, 0x04, 0x04, 0x02, 0xAA, 0xBB, 0x08]
        );
        // Case 4 replace trailing Le
        assert_eq!(
            build_retry_le_apdu(&[0x00, 0xA4, 0x04, 0x04, 0x02, 0xAA, 0xBB, 0x00], 0x0C),
            vec![0x00, 0xA4, 0x04, 0x04, 0x02, 0xAA, 0xBB, 0x0C]
        );
        // Case 2 extended replace Le
        assert_eq!(
            build_retry_le_apdu(&[0x00, 0xB0, 0x00, 0x00, 0x00, 0x00, 0x00], 0x40),
            vec![0x00, 0xB0, 0x00, 0x00, 0x00, 0x00, 0x40]
        );
        // Case 3 extended -> Case 4 extended append Le (does NOT corrupt data)
        assert_eq!(
            build_retry_le_apdu(&[0x00, 0x46, 0x01, 0x00, 0x00, 0x00, 0x02, 0xDE, 0xAD], 0x20),
            vec![0x00, 0x46, 0x01, 0x00, 0x00, 0x00, 0x02, 0xDE, 0xAD, 0x00, 0x20]
        );
        // Case 4 extended replace trailing 2-byte Le
        assert_eq!(
            build_retry_le_apdu(
                &[0x00, 0x46, 0x01, 0x00, 0x00, 0x00, 0x02, 0xDE, 0xAD, 0x00, 0x00],
                0x20
            ),
            vec![0x00, 0x46, 0x01, 0x00, 0x00, 0x00, 0x02, 0xDE, 0xAD, 0x00, 0x20]
        );
    }

    #[test]
    fn test_build_apdu_short_and_extended() {
        let short = build_apdu(0x80, 0x74, 1, 0, &[0xAA, 0xBB]);
        assert_eq!(short, vec![0x80, 0x74, 1, 0, 2, 0xAA, 0xBB]);

        let long_data = vec![0x11u8; 300];
        let long = build_apdu(0x80, 0x74, 2, 0, &long_data);
        assert_eq!(&long[0..7], &[0x80, 0x74, 2, 0, 0x00, 0x01, 0x2C]);
        assert_eq!(long.len(), 307);
    }

    #[test]
    fn test_push_ber_len_boundaries() {
        let mut out = Vec::new();
        push_ber_len(&mut out, 0x7F);
        push_ber_len(&mut out, 0x80);
        push_ber_len(&mut out, 0x0123);
        assert_eq!(out, vec![0x7F, 0x81, 0x80, 0x82, 0x01, 0x23]);
    }

    #[test]
    fn test_decode_hex_clean() {
        assert_eq!(
            decode_hex_clean("AA:bb CC dd", "bad hex").unwrap(),
            vec![0xAA, 0xBB, 0xCC, 0xDD]
        );
        assert!(decode_hex_clean("ZZ", "bad hex").is_err());
    }
}
