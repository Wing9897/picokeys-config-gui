use anyhow::{Context, Result, anyhow};
use ciborium::Value as CborValue;
use hidapi::{HidApi, HidDevice};
use hmac::{Hmac, Mac};
use p256::ecdh::diffie_hellman;
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::{EncodedPoint, PublicKey, SecretKey};
use sha2::{Digest, Sha256};
use std::io::Cursor;

use crate::piv_crypto::{aes_decrypt_block, aes_encrypt_block};
use crate::protocol::{FidoHidInfo, PasskeyItem, PasskeyListResult};

type HmacSha256 = Hmac<Sha256>;

const FIDO_USAGE_PAGE: u16 = 0xF1D0;
const CTAPHID_BROADCAST_CID: u32 = 0xFFFF_FFFF;
const CTAPHID_INIT: u8 = 0x86;
const CTAPHID_CBOR: u8 = 0x90;
const CTAPHID_KEEPALIVE: u8 = 0xBB;
const CTAPHID_ERROR: u8 = 0xBF;

const CTAP2_CMD_GET_INFO: u8 = 0x04;
const CTAP2_CMD_CLIENT_PIN: u8 = 0x06;
const CTAP2_CMD_RESET: u8 = 0x07;
const CTAP2_CMD_CRED_MGMT: u8 = 0x0A;

const CM_SUBCMD_GET_METADATA: u8 = 0x01;
const CM_SUBCMD_ENUM_RPS_BEGIN: u8 = 0x02;
const CM_SUBCMD_ENUM_RPS_NEXT: u8 = 0x03;
const CM_SUBCMD_ENUM_CREDS_BEGIN: u8 = 0x04;
const CM_SUBCMD_ENUM_CREDS_NEXT: u8 = 0x05;
const CM_SUBCMD_DELETE_CRED: u8 = 0x06;

const CM_PERMISSION: u64 = 0x04; // cm (credentialManagement)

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

// ---------------------------------------------------------------------------
// CTAP2.1 PIN/UV Auth Protocol 2 & Credential Management (Passkey list/delete)
// ---------------------------------------------------------------------------

fn ctap2_error_msg(status: u8, op: &str) -> anyhow::Error {
    let detail = match status {
        0x2E => "找不到指定的 Passkey",
        0x31 => "FIDO2 PIN 錯誤",
        0x32 => "FIDO2 PIN 已被鎖定，請重插裝置確認或執行重置",
        0x33 => "FIDO2 PIN 驗證失敗（暫時鎖定），請重新插拔裝置後再試",
        0x35 => "尚未設定 FIDO2 PIN（請先在瀏覽器或 Windows 安全金鑰設定中建立 PIN）",
        0x36 => "PIN/UV Token 無效或權限不足",
        0x3F => "此裝置不支援 Credential Management (0x0A)",
        other => return anyhow!("{} 失敗（CTAP2 status=0x{:02X}）", op, other),
    };
    anyhow!("{} 失敗：{}", op, detail)
}

fn hmac_sha256(key: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(msg);
    let bytes = mac.finalize().into_bytes();
    let mut out = [0u8; 32];
    out.copy_from_slice(&bytes);
    out
}

fn hkdf_sha256_32(salt: &[u8], ikm: &[u8], info: &[u8]) -> [u8; 32] {
    let prk = hmac_sha256(salt, ikm);
    let mut input = Vec::with_capacity(info.len() + 1);
    input.extend_from_slice(info);
    input.push(0x01);
    hmac_sha256(&prk, &input)
}

fn aes256_cbc_encrypt(key: &[u8; 32], iv: &[u8; 16], plaintext: &[u8]) -> Result<Vec<u8>> {
    if !plaintext.len().is_multiple_of(16) {
        return Err(anyhow!("AES-CBC 明文長度必須為 16 的倍數"));
    }
    let mut prev = *iv;
    let mut out = Vec::with_capacity(plaintext.len());
    for chunk in plaintext.as_chunks::<16>().0 {
        let mut block = [0u8; 16];
        for i in 0..16 {
            block[i] = chunk[i] ^ prev[i];
        }
        let ct = aes_encrypt_block(key, &block);
        prev = ct;
        out.extend_from_slice(&ct);
    }
    Ok(out)
}

fn aes256_cbc_decrypt(key: &[u8; 32], iv: &[u8; 16], ciphertext: &[u8]) -> Result<Vec<u8>> {
    if !ciphertext.len().is_multiple_of(16) {
        return Err(anyhow!("AES-CBC 密文長度必須為 16 的倍數"));
    }
    let mut prev = *iv;
    let mut out = Vec::with_capacity(ciphertext.len());
    for chunk in ciphertext.as_chunks::<16>().0 {
        let dec = aes_decrypt_block(key, chunk);
        for i in 0..16 {
            out.push(dec[i] ^ prev[i]);
        }
        prev = *chunk;
    }
    Ok(out)
}

fn cbor_encode(val: &CborValue) -> Result<Vec<u8>> {
    let mut buf = Vec::new();
    ciborium::into_writer(val, &mut buf).context("CBOR 編碼失敗")?;
    Ok(buf)
}

fn cbor_decode_map(bytes: &[u8]) -> Result<Vec<(CborValue, CborValue)>> {
    match ciborium::from_reader::<CborValue, _>(Cursor::new(bytes)).context("CBOR 解碼失敗")? {
        CborValue::Map(m) => Ok(m),
        _ => Err(anyhow!("預期 CBOR Map 回應")),
    }
}

fn cbor_to_text(val: &CborValue) -> Option<String> {
    match val {
        CborValue::Text(s) => Some(s.clone()),
        _ => None,
    }
}

fn cbor_to_bytes(val: &CborValue) -> Option<Vec<u8>> {
    match val {
        CborValue::Bytes(b) => Some(b.clone()),
        _ => None,
    }
}

fn cose_ec2_public_key_from_bytes(x: &[u8], y: &[u8]) -> Result<PublicKey> {
    let mut sec1 = Vec::with_capacity(65);
    sec1.push(0x04);
    sec1.extend_from_slice(x);
    sec1.extend_from_slice(y);
    let point = EncodedPoint::from_bytes(&sec1).map_err(|_| anyhow!("裝置 ECDH 公鑰格式無效"))?;
    PublicKey::from_sec1_bytes(point.as_bytes()).map_err(|_| anyhow!("無法解析裝置 P-256 公鑰"))
}

fn cose_ec2_map_from_pubkey(pk: &PublicKey) -> CborValue {
    let pt = pk.to_encoded_point(false);
    let x = pt.x().expect("uncompressed point has x").to_vec();
    let y = pt.y().expect("uncompressed point has y").to_vec();
    CborValue::Map(vec![
        (CborValue::Integer(1.into()), CborValue::Integer(2.into())), // kty: EC2
        (CborValue::Integer(3.into()), CborValue::Integer((-25).into())), // alg: ECDH-ES+HKDF-256
        (CborValue::Integer((-1).into()), CborValue::Integer(1.into())), // crv: P-256
        (CborValue::Integer((-2).into()), CborValue::Bytes(x)),
        (CborValue::Integer((-3).into()), CborValue::Bytes(y)),
    ])
}

fn generate_ephemeral_secret() -> Result<SecretKey> {
    loop {
        let mut raw = [0u8; 32];
        getrandom::getrandom(&mut raw).map_err(|e| anyhow!("無法取得系統亂數: {}", e))?;
        if let Ok(sk) = SecretKey::from_slice(&raw) {
            return Ok(sk);
        }
    }
}

struct PinProtocol {
    host_pk: PublicKey,
    aes_key: [u8; 32],
    hmac_key: [u8; 32],
}

/// CTAP2.1 PIN/UV Auth Protocol 2: getKeyAgreement + ECDH P-256 + HKDF-SHA256.
fn negotiate_pin_protocol(dev: &HidDevice, cid: u32) -> Result<PinProtocol> {
    let mut ka_req = vec![CTAP2_CMD_CLIENT_PIN];
    ka_req.extend_from_slice(&cbor_encode(&CborValue::Map(vec![
        (CborValue::Integer(1.into()), CborValue::Integer(2.into())),
        (CborValue::Integer(2.into()), CborValue::Integer(2.into())),
    ]))?);
    let (ka_status, ka_bytes) = ctaphid_cbor(dev, cid, &ka_req, 5000)?;
    if ka_status != 0x00 {
        return Err(ctap2_error_msg(ka_status, "取得金鑰協商 (getKeyAgreement)"));
    }
    let ka_map = cbor_decode_map(&ka_bytes)?;
    let CborValue::Map(peer_cose) = cbor_map_get(&ka_map, 1)
        .ok_or_else(|| anyhow!("裝置未回傳 COSE Key Agreement 公鑰"))?
    else {
        return Err(anyhow!("裝置 Key Agreement 格式無效"));
    };
    let peer_x = cbor_map_get(peer_cose, -2)
        .and_then(cbor_to_bytes)
        .ok_or_else(|| anyhow!("裝置公鑰缺少 X 座標"))?;
    let peer_y = cbor_map_get(peer_cose, -3)
        .and_then(cbor_to_bytes)
        .ok_or_else(|| anyhow!("裝置公鑰缺少 Y 座標"))?;
    let peer_pk = cose_ec2_public_key_from_bytes(&peer_x, &peer_y)?;

    let host_sk = generate_ephemeral_secret()?;
    let host_pk = host_sk.public_key();
    let shared = diffie_hellman(host_sk.to_nonzero_scalar(), peer_pk.as_affine());
    let shared_x = shared.raw_secret_bytes();
    let salt = [0u8; 32];
    Ok(PinProtocol {
        host_pk,
        hmac_key: hkdf_sha256_32(&salt, shared_x.as_slice(), b"CTAP2 HMAC key"),
        aes_key: hkdf_sha256_32(&salt, shared_x.as_slice(), b"CTAP2 AES key"),
    })
}

/// AES-256-CBC with a random IV prepended (Protocol 2 `encrypt`).
fn pin_protocol_encrypt(aes_key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>> {
    let mut iv = [0u8; 16];
    getrandom::getrandom(&mut iv).map_err(|e| anyhow!("無法產生隨機 IV: {}", e))?;
    let ct = aes256_cbc_encrypt(aes_key, &iv, plaintext)?;
    let mut out = Vec::with_capacity(16 + ct.len());
    out.extend_from_slice(&iv);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Establish a CTAP2.1 Protocol 2 `pinUvAuthToken` with `cm` (0x04) permission.
fn acquire_cm_token(dev: &HidDevice, cid: u32, pin: &str) -> Result<Vec<u8>> {
    let proto = negotiate_pin_protocol(dev, cid)?;
    let pin_hash = Sha256::digest(pin.as_bytes());
    let pin_hash_enc = pin_protocol_encrypt(&proto.aes_key, &pin_hash[..16])?;

    // getPinUvAuthTokenUsingPinWithPermissions (subCmd = 0x09, permissions = 0x04 cm)
    let mut tok_req = vec![CTAP2_CMD_CLIENT_PIN];
    tok_req.extend_from_slice(&cbor_encode(&CborValue::Map(vec![
        (CborValue::Integer(1.into()), CborValue::Integer(2.into())), // protocol 2
        (CborValue::Integer(2.into()), CborValue::Integer(9.into())), // subCmd 9
        (CborValue::Integer(3.into()), cose_ec2_map_from_pubkey(&proto.host_pk)),
        (CborValue::Integer(6.into()), CborValue::Bytes(pin_hash_enc)),
        (CborValue::Integer(9.into()), CborValue::Integer(CM_PERMISSION.into())),
    ]))?);

    let (tok_status, tok_bytes) = ctaphid_cbor(dev, cid, &tok_req, 8000)?;
    if tok_status != 0x00 {
        return Err(ctap2_error_msg(tok_status, "驗證 FIDO2 PIN"));
    }
    let tok_map = cbor_decode_map(&tok_bytes)?;
    let enc_token = cbor_map_get(&tok_map, 2)
        .and_then(cbor_to_bytes)
        .ok_or_else(|| anyhow!("裝置未回傳 pinUvAuthToken"))?;
    if enc_token.len() < 32 {
        return Err(anyhow!("pinUvAuthToken 長度異常"));
    }
    let tok_iv: [u8; 16] = enc_token[..16]
        .try_into()
        .map_err(|_| anyhow!("pinUvAuthToken IV 長度異常"))?;
    aes256_cbc_decrypt(&proto.aes_key, &tok_iv, &enc_token[16..])
}

fn padded_new_pin(new_pin: &str) -> Result<[u8; 64]> {
    let bytes = new_pin.as_bytes();
    if new_pin.chars().count() < 4 {
        return Err(anyhow!("新 PIN 長度至少需 4 個字元"));
    }
    if bytes.len() > 63 {
        return Err(anyhow!("新 PIN 長度不可超過 63 位元組"));
    }
    let mut out = [0u8; 64];
    out[..bytes.len()].copy_from_slice(bytes);
    Ok(out)
}

/// Set (first time) or change the FIDO2 PIN. Pass `current_pin = None` when no PIN is set yet.
pub fn set_or_change_pin(current_pin: Option<&str>, new_pin: &str) -> Result<()> {
    let padded = padded_new_pin(new_pin)?;
    let (dev, cid) = open_fido_session()?;
    let proto = negotiate_pin_protocol(&dev, cid)?;
    let new_pin_enc = pin_protocol_encrypt(&proto.aes_key, &padded)?;

    let mut entries = vec![
        (CborValue::Integer(1.into()), CborValue::Integer(2.into())),
        (CborValue::Integer(3.into()), cose_ec2_map_from_pubkey(&proto.host_pk)),
    ];

    let auth_param;
    match current_pin {
        Some(cur) => {
            let cur_hash = Sha256::digest(cur.as_bytes());
            let pin_hash_enc = pin_protocol_encrypt(&proto.aes_key, &cur_hash[..16])?;
            let mut msg = Vec::with_capacity(new_pin_enc.len() + pin_hash_enc.len());
            msg.extend_from_slice(&new_pin_enc);
            msg.extend_from_slice(&pin_hash_enc);
            auth_param = hmac_sha256(&proto.hmac_key, &msg);
            entries.push((CborValue::Integer(2.into()), CborValue::Integer(4.into())));
            entries.push((CborValue::Integer(6.into()), CborValue::Bytes(pin_hash_enc)));
        }
        None => {
            auth_param = hmac_sha256(&proto.hmac_key, &new_pin_enc);
            entries.push((CborValue::Integer(2.into()), CborValue::Integer(3.into())));
        }
    }
    entries.push((CborValue::Integer(4.into()), CborValue::Bytes(auth_param.to_vec())));
    entries.push((CborValue::Integer(5.into()), CborValue::Bytes(new_pin_enc)));

    let mut payload = vec![CTAP2_CMD_CLIENT_PIN];
    payload.extend_from_slice(&cbor_encode(&CborValue::Map(entries))?);
    let (status, _) = ctaphid_cbor(&dev, cid, &payload, 10000)?;
    match status {
        0x00 => Ok(()),
        0x37 => Err(anyhow!("PIN 不符合裝置的長度或複雜度政策")),
        0x34 => Err(anyhow!("FIDO2 PIN 已設定，請改用「變更 PIN」")),
        other => Err(ctap2_error_msg(other, "設定 FIDO2 PIN")),
    }
}

fn cm_request(
    dev: &HidDevice,
    cid: u32,
    sub_cmd: u8,
    sub_params: Option<CborValue>,
    token: Option<&[u8]>,
) -> Result<(u8, Vec<u8>)> {
    let mut entries = vec![(
        CborValue::Integer(1.into()),
        CborValue::Integer(sub_cmd.into()),
    )];

    if let Some(tok) = token {
        let mut msg = vec![sub_cmd];
        if let Some(ref sp) = sub_params {
            entries.push((CborValue::Integer(2.into()), sp.clone()));
            msg.extend_from_slice(&cbor_encode(sp)?);
        }
        let mac = hmac_sha256(tok, &msg);
        entries.push((CborValue::Integer(3.into()), CborValue::Integer(2.into()))); // pinUvAuthProtocol = 2
        entries.push((CborValue::Integer(4.into()), CborValue::Bytes(mac.to_vec()))); // pinUvAuthParam
    } else if let Some(sp) = sub_params {
        entries.push((CborValue::Integer(2.into()), sp));
    }

    let mut payload = vec![CTAP2_CMD_CRED_MGMT];
    payload.extend_from_slice(&cbor_encode(&CborValue::Map(entries))?);
    ctaphid_cbor(dev, cid, &payload, 6000)
}

fn open_fido_session() -> Result<(HidDevice, u32)> {
    let api = HidApi::new().context("無法初始化 HID 子系統")?;
    let Some(dev_info) = find_fido_hid_device(&api) else {
        return Err(anyhow!("未偵測到 FIDO2 HID 裝置"));
    };
    let dev = dev_info
        .open_device(&api)
        .context("無法開啟 FIDO2 HID 裝置（Windows 請點「以系統管理員重啟」）")?;
    let cid = ctaphid_init(&dev)?;
    Ok((dev, cid))
}

fn parse_rp_info(map: &[(CborValue, CborValue)]) -> (String, Option<String>, Option<Vec<u8>>) {
    let (rp_id, rp_name) = match cbor_map_get(map, 3) {
        Some(CborValue::Map(rp)) => (
            cbor_map_get_str(rp, "id")
                .and_then(cbor_to_text)
                .unwrap_or_default(),
            cbor_map_get_str(rp, "name").and_then(cbor_to_text),
        ),
        _ => (String::new(), None),
    };
    let rp_id_hash = cbor_map_get(map, 4).and_then(cbor_to_bytes);
    (rp_id, rp_name, rp_id_hash)
}

fn parse_credential_item(
    rp_id: &str,
    rp_name: &Option<String>,
    map: &[(CborValue, CborValue)],
) -> Option<PasskeyItem> {
    let cred_id_bytes = match cbor_map_get(map, 7) {
        Some(CborValue::Map(desc)) => cbor_map_get_str(desc, "id").and_then(cbor_to_bytes)?,
        _ => return None,
    };
    let (user_name, user_display_name, user_id_hex) = match cbor_map_get(map, 6) {
        Some(CborValue::Map(u)) => (
            cbor_map_get_str(u, "name").and_then(cbor_to_text),
            cbor_map_get_str(u, "displayName").and_then(cbor_to_text),
            cbor_map_get_str(u, "id")
                .and_then(cbor_to_bytes)
                .map(hex::encode_upper),
        ),
        _ => (None, None, None),
    };
    Some(PasskeyItem {
        rp_id: rp_id.to_string(),
        rp_name: rp_name.clone(),
        user_name,
        user_display_name,
        user_id_hex,
        credential_id_hex: hex::encode_upper(cred_id_bytes),
    })
}

pub fn list_credentials(pin: &str) -> Result<PasskeyListResult> {
    let (dev, cid) = open_fido_session()?;
    let token = acquire_cm_token(&dev, cid, pin)?;

    // 1. Metadata
    let (meta_st, meta_bytes) = cm_request(&dev, cid, CM_SUBCMD_GET_METADATA, None, Some(&token))?;
    if meta_st != 0x00 {
        return Err(ctap2_error_msg(meta_st, "讀取 Passkey 數量"));
    }
    let meta_map = cbor_decode_map(&meta_bytes)?;
    let existing_count = cbor_map_get(&meta_map, 1).and_then(cbor_to_u32).unwrap_or(0);
    let remaining_count = cbor_map_get(&meta_map, 2).and_then(cbor_to_u32).unwrap_or(0);

    if existing_count == 0 {
        return Ok(PasskeyListResult {
            existing_count,
            remaining_count,
            credentials: Vec::new(),
        });
    }

    // 2. Enumerate RPs
    let mut rps: Vec<(String, Option<String>, Vec<u8>)> = Vec::new();
    let (rp_st, rp_bytes) = cm_request(&dev, cid, CM_SUBCMD_ENUM_RPS_BEGIN, None, Some(&token))?;
    if rp_st == 0x2E {
        return Ok(PasskeyListResult {
            existing_count,
            remaining_count,
            credentials: Vec::new(),
        });
    }
    if rp_st != 0x00 {
        return Err(ctap2_error_msg(rp_st, "列舉網站 (RP)"));
    }
    let first_rp = cbor_decode_map(&rp_bytes)?;
    let total_rps = cbor_map_get(&first_rp, 5).and_then(cbor_to_u32).unwrap_or(1);
    let (rp_id, rp_name, rp_hash) = parse_rp_info(&first_rp);
    if let Some(h) = rp_hash {
        rps.push((rp_id, rp_name, h));
    }
    for _ in 1..total_rps {
        let (st, bytes) = cm_request(&dev, cid, CM_SUBCMD_ENUM_RPS_NEXT, None, None)?;
        if st != 0x00 {
            break;
        }
        let m = cbor_decode_map(&bytes)?;
        let (id, name, hash) = parse_rp_info(&m);
        if let Some(h) = hash {
            rps.push((id, name, h));
        }
    }

    // 3. Enumerate credentials for each RP
    let mut credentials = Vec::new();
    for (rp_id, rp_name, rp_hash) in rps {
        let sp = CborValue::Map(vec![(
            CborValue::Integer(1.into()),
            CborValue::Bytes(rp_hash),
        )]);
        let (st, bytes) =
            cm_request(&dev, cid, CM_SUBCMD_ENUM_CREDS_BEGIN, Some(sp), Some(&token))?;
        if st != 0x00 {
            continue;
        }
        let first_cred = cbor_decode_map(&bytes)?;
        let total_creds = cbor_map_get(&first_cred, 9).and_then(cbor_to_u32).unwrap_or(1);
        if let Some(item) = parse_credential_item(&rp_id, &rp_name, &first_cred) {
            credentials.push(item);
        }
        for _ in 1..total_creds {
            let (nst, nbytes) = cm_request(&dev, cid, CM_SUBCMD_ENUM_CREDS_NEXT, None, None)?;
            if nst != 0x00 {
                break;
            }
            if let Ok(m) = cbor_decode_map(&nbytes)
                && let Some(item) = parse_credential_item(&rp_id, &rp_name, &m)
            {
                credentials.push(item);
            }
        }
    }

    Ok(PasskeyListResult {
        existing_count,
        remaining_count,
        credentials,
    })
}

pub fn delete_credential(pin: &str, credential_id_hex: &str) -> Result<()> {
    let cred_id = hex::decode(credential_id_hex.trim()).context("Credential ID 格式無效")?;
    let (dev, cid) = open_fido_session()?;
    let token = acquire_cm_token(&dev, cid, pin)?;

    let sp = CborValue::Map(vec![(
        CborValue::Integer(2.into()),
        CborValue::Map(vec![
            (CborValue::Text("id".to_string()), CborValue::Bytes(cred_id)),
            (
                CborValue::Text("type".to_string()),
                CborValue::Text("public-key".to_string()),
            ),
        ]),
    )]);

    let (st, _) = cm_request(&dev, cid, CM_SUBCMD_DELETE_CRED, Some(sp), Some(&token))?;
    if st != 0x00 {
        return Err(ctap2_error_msg(st, "刪除 Passkey"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hkdf_sha256_32_rfc5869_like() {
        let out = hkdf_sha256_32(&[0u8; 32], &[0x42u8; 32], b"CTAP2 AES key");
        assert_eq!(out.len(), 32);
        let out2 = hkdf_sha256_32(&[0u8; 32], &[0x42u8; 32], b"CTAP2 HMAC key");
        assert_ne!(out, out2);
    }

    #[test]
    fn test_aes256_cbc_roundtrip() {
        let key = [0x11u8; 32];
        let iv = [0x22u8; 16];
        let pt = b"0123456789abcdeffedcba9876543210";
        let ct = aes256_cbc_encrypt(&key, &iv, pt).unwrap();
        let dec = aes256_cbc_decrypt(&key, &iv, &ct).unwrap();
        assert_eq!(dec, pt);
    }
}
