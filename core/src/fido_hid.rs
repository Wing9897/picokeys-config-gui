use anyhow::{Context, Result, anyhow};
use ciborium::Value as CborValue;
use hidapi::{HidApi, HidDevice};
use std::io::Cursor;

use crate::protocol::FidoHidInfo;

const FIDO_USAGE_PAGE: u16 = 0xF1D0;
const CTAPHID_BROADCAST_CID: u32 = 0xFFFF_FFFF;
const CTAPHID_INIT: u8 = 0x86;
const CTAPHID_CBOR: u8 = 0x90;
const CTAPHID_KEEPALIVE: u8 = 0xBB;
const CTAPHID_ERROR: u8 = 0xBF;

const CTAP2_CMD_GET_INFO: u8 = 0x04;
const CTAP2_CMD_CLIENT_PIN: u8 = 0x06;
const CTAP2_CMD_RESET: u8 = 0x07;

fn find_fido_hid_device(api: &HidApi) -> Option<hidapi::DeviceInfo> {
    api.device_list()
        .find(|d| d.usage_page() == FIDO_USAGE_PAGE)
        .cloned()
}

pub fn has_fido_hid_device() -> bool {
    HidApi::new()
        .ok()
        .is_some_and(|api| find_fido_hid_device(&api).is_some())
}

fn send_ctaphid_packet(dev: &HidDevice, cid: u32, cmd: u8, payload: &[u8]) -> Result<()> {
    let mut pkt = [0u8; 65];
    pkt[0] = 0x00; // Report ID
    pkt[1..5].copy_from_slice(&cid.to_be_bytes());
    pkt[5] = cmd;
    pkt[6..8].copy_from_slice(&(payload.len() as u16).to_be_bytes());

    let first_chunk = payload.len().min(57);
    pkt[8..8 + first_chunk].copy_from_slice(&payload[..first_chunk]);
    dev.write(&pkt).context("CTAPHID 寫入失敗")?;

    let mut offset = first_chunk;
    let mut seq = 0u8;
    while offset < payload.len() {
        let mut cont = [0u8; 65];
        cont[0] = 0x00;
        cont[1..5].copy_from_slice(&cid.to_be_bytes());
        cont[5] = seq;
        seq = seq.wrapping_add(1);
        let chunk = (payload.len() - offset).min(59);
        cont[6..6 + chunk].copy_from_slice(&payload[offset..offset + chunk]);
        dev.write(&cont).context("CTAPHID 續傳封包寫入失敗")?;
        offset += chunk;
    }
    Ok(())
}

fn recv_ctaphid_packet(dev: &HidDevice, expected_cid: u32, timeout_ms: i32) -> Result<(u8, Vec<u8>)> {
    loop {
        let mut buf = [0u8; 64];
        let n = dev
            .read_timeout(&mut buf, timeout_ms)
            .context("CTAPHID 讀取失敗")?;
        if n < 7 {
            return Err(anyhow!("CTAPHID 回應逾時或封包過短"));
        }

        let cid = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]);
        if cid != expected_cid {
            continue;
        }
        let cmd = buf[4];
        let total_len = u16::from_be_bytes([buf[5], buf[6]]) as usize;

        if cmd == CTAPHID_KEEPALIVE {
            continue;
        }
        if cmd == CTAPHID_ERROR {
            let code = buf.get(7).copied().unwrap_or(0);
            return Err(anyhow!("CTAPHID 裝置回報錯誤 (0x{:02X})", code));
        }

        let mut data = Vec::with_capacity(total_len);
        let first = total_len.min(n - 7);
        data.extend_from_slice(&buf[7..7 + first]);

        let mut expected_seq = 0u8;
        while data.len() < total_len {
            let mut cont = [0u8; 64];
            let m = dev
                .read_timeout(&mut cont, timeout_ms)
                .context("CTAPHID 續讀失敗")?;
            if m < 5 {
                return Err(anyhow!("CTAPHID 續讀逾時"));
            }
            let cont_cid = u32::from_be_bytes([cont[0], cont[1], cont[2], cont[3]]);
            if cont_cid != expected_cid {
                continue;
            }
            if cont[4] == CTAPHID_KEEPALIVE {
                continue;
            }
            if cont[4] != expected_seq {
                return Err(anyhow!("CTAPHID 封包序號異常"));
            }
            expected_seq = expected_seq.wrapping_add(1);
            let rem = (total_len - data.len()).min(m - 5);
            data.extend_from_slice(&cont[5..5 + rem]);
        }

        return Ok((cmd, data));
    }
}

fn ctaphid_init(dev: &HidDevice) -> Result<u32> {
    let nonce: [u8; 8] = [0x42, 0x4E, 0x4B, 0x59, 0x01, 0x02, 0x03, 0x04];
    send_ctaphid_packet(dev, CTAPHID_BROADCAST_CID, CTAPHID_INIT, &nonce)?;
    let (cmd, data) = recv_ctaphid_packet(dev, CTAPHID_BROADCAST_CID, 3000)?;
    if cmd != CTAPHID_INIT || data.len() < 12 {
        return Err(anyhow!("CTAPHID_INIT 交握失敗"));
    }
    let cid = u32::from_be_bytes([data[8], data[9], data[10], data[11]]);
    Ok(cid)
}

fn ctaphid_cbor(dev: &HidDevice, cid: u32, payload: &[u8], timeout_ms: i32) -> Result<(u8, Vec<u8>)> {
    send_ctaphid_packet(dev, cid, CTAPHID_CBOR, payload)?;
    let (cmd, resp) = recv_ctaphid_packet(dev, cid, timeout_ms)?;
    if cmd != CTAPHID_CBOR || resp.is_empty() {
        return Err(anyhow!("CTAP2 CBOR 回應無效"));
    }
    Ok((resp[0], resp[1..].to_vec()))
}

fn cbor_map_get(map: &[(CborValue, CborValue)], key_num: i128) -> Option<&CborValue> {
    map.iter().find_map(|(k, v)| match k {
        CborValue::Integer(i) if i128::from(*i) == key_num => Some(v),
        _ => None,
    })
}

fn cbor_to_bool(val: &CborValue) -> Option<bool> {
    match val {
        CborValue::Bool(b) => Some(*b),
        _ => None,
    }
}

fn cbor_to_u32(val: &CborValue) -> Option<u32> {
    match val {
        CborValue::Integer(i) => i128::from(*i).try_into().ok(),
        _ => None,
    }
}

fn cbor_map_get_str<'a>(map: &'a [(CborValue, CborValue)], key: &str) -> Option<&'a CborValue> {
    map.iter().find_map(|(k, v)| match k {
        CborValue::Text(s) if s == key => Some(v),
        _ => None,
    })
}

pub fn get_fido_hid_info() -> Result<FidoHidInfo> {
    let api = HidApi::new().context("無法初始化 HID 子系統")?;
    let Some(dev_info) = find_fido_hid_device(&api) else {
        return Ok(FidoHidInfo {
            connected: false,
            ..Default::default()
        });
    };

    let product = dev_info
        .product_string()
        .map(|s| s.to_string())
        .unwrap_or_else(|| "FIDO2 HID Device".to_string());
    let vid_pid = format!("{:04X}:{:04X}", dev_info.vendor_id(), dev_info.product_id());

    let dev = match dev_info.open_device(&api) {
        Ok(d) => d,
        Err(err) => {
            let msg = err.to_string().to_lowercase();
            let is_perm = msg.contains("access")
                || msg.contains("permission")
                || msg.contains("denied")
                || cfg!(windows);
            if is_perm {
                return Ok(FidoHidInfo {
                    connected: false,
                    permission_denied: true,
                    product_name: Some(product),
                    vid_pid: Some(vid_pid),
                    ..Default::default()
                });
            }
            return Err(err).context("無法開啟 FIDO2 HID 裝置");
        }
    };
    let cid = ctaphid_init(&dev)?;

    let mut info = FidoHidInfo {
        connected: true,
        product_name: Some(product),
        vid_pid: Some(vid_pid),
        ..Default::default()
    };

    // 1. authenticatorGetInfo (0x04)
    let (status, cbor_bytes) = ctaphid_cbor(&dev, cid, &[CTAP2_CMD_GET_INFO], 4000)?;
    if status == 0x00
        && !cbor_bytes.is_empty()
        && let Ok(CborValue::Map(map)) = ciborium::from_reader::<CborValue, _>(Cursor::new(&cbor_bytes))
    {
        if let Some(CborValue::Array(vers)) = cbor_map_get(&map, 0x01) {
            info.versions = vers
                .iter()
                .filter_map(|v| match v {
                    CborValue::Text(s) => Some(s.clone()),
                    _ => None,
                })
                .collect();
        }
        if let Some(CborValue::Array(exts)) = cbor_map_get(&map, 0x02) {
            info.extensions = exts
                .iter()
                .filter_map(|v| match v {
                    CborValue::Text(s) => Some(s.clone()),
                    _ => None,
                })
                .collect();
        }
        if let Some(CborValue::Bytes(aaguid)) = cbor_map_get(&map, 0x03) {
            info.aaguid = Some(hex::encode_upper(aaguid));
        }
        if let Some(CborValue::Map(opts)) = cbor_map_get(&map, 0x04) {
            info.option_rk = cbor_map_get_str(opts, "rk").and_then(cbor_to_bool);
            info.option_up = cbor_map_get_str(opts, "up").and_then(cbor_to_bool);
            info.option_uv = cbor_map_get_str(opts, "uv").and_then(cbor_to_bool);
            info.option_client_pin = cbor_map_get_str(opts, "clientPin").and_then(cbor_to_bool);
            info.option_cred_mgmt = cbor_map_get_str(opts, "credMgmt").and_then(cbor_to_bool);
            info.option_always_uv = cbor_map_get_str(opts, "alwaysUv").and_then(cbor_to_bool);
        }
        if let Some(v) = cbor_map_get(&map, 0x05).and_then(cbor_to_u32) {
            info.max_msg_size = Some(v);
        }
        if let Some(v) = cbor_map_get(&map, 0x0E).and_then(cbor_to_u32) {
            info.firmware_version = Some(format!("0x{:X}", v));
        }
        if let Some(v) = cbor_map_get(&map, 0x0F).and_then(cbor_to_u32) {
            info.remaining_discoverable_creds = Some(v);
        }
    }

    // 2. If clientPin is configured, query getPINRetries (0x06 -> {1: 2, 2: 1})
    if info.option_client_pin == Some(true) {
        let mut req_buf = vec![CTAP2_CMD_CLIENT_PIN];
        let req_map = CborValue::Map(vec![
            (CborValue::Integer(1.into()), CborValue::Integer(2.into())), // pinUvAuthProtocol = 2
            (CborValue::Integer(2.into()), CborValue::Integer(1.into())), // subCommand = getPINRetries
        ]);
        if ciborium::into_writer(&req_map, &mut req_buf).is_ok()
            && let Ok((0x00, pin_bytes)) = ctaphid_cbor(&dev, cid, &req_buf, 3000)
            && let Ok(CborValue::Map(pmap)) =
                ciborium::from_reader::<CborValue, _>(Cursor::new(&pin_bytes))
        {
            info.pin_retries = cbor_map_get(&pmap, 0x03).and_then(cbor_to_u32);
        }
    }

    Ok(info)
}

pub fn fido_hid_reset() -> Result<()> {
    let api = HidApi::new().context("無法初始化 HID 子系統")?;
    let Some(dev_info) = find_fido_hid_device(&api) else {
        return Err(anyhow!("未偵測到 FIDO2 HID 裝置"));
    };
    let dev = dev_info.open_device(&api).context("無法開啟 FIDO2 HID 裝置（Windows 請以系統管理員身分執行）")?;
    let cid = ctaphid_init(&dev)?;
    let (status, _) = ctaphid_cbor(&dev, cid, &[CTAP2_CMD_RESET], 15000)?;
    match status {
        0x00 => Ok(()),
        0x30 => Err(anyhow!("重置被拒絕（0x30）：請重插裝置並在通電 10 秒內執行")),
        0x27 => Err(anyhow!("未偵測到實體按鍵確認（0x27）")),
        other => Err(anyhow!("CTAP2 重置失敗（status=0x{:02X}）", other)),
    }
}
