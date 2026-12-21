mod apdu;
mod fido;
mod fido_hid;
mod hsm;
mod oath;
mod openpgp;
mod pem;
mod piv;
mod piv_crypto;
mod protocol;
mod rescue;
mod tlv;
mod webccid;
mod x509;

use anyhow::Result;
use serde::Serialize;
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};

use crate::apdu::{PicoCard, list_readers, try_establish_context};
use crate::protocol::{
    ApduLogEntry, DeviceInfo, ListDevicesResult, RpcAction, RpcRequest, RpcResponse,
};
use crate::tlv::clean_device_name;
use crate::webccid::{list_webccid_devices, parse_reader_id};

fn with_card<T, F>(reader: &str, f: F) -> (Result<Value>, Vec<ApduLogEntry>)
where
    T: Serialize,
    F: FnOnce(&mut PicoCard) -> Result<T>,
{
    let mut card = match PicoCard::connect_by_name(reader) {
        Ok(c) => c,
        Err(e) => return (Err(e), Vec::new()),
    };
    let res = f(&mut card).and_then(|val| serde_json::to_value(val).map_err(Into::into));
    (res, card.take_logs())
}

/// Unified applet probing used by both `listDevices` and `getDeviceInfo` so detection never diverges.
fn inspect_card(
    card: &mut PicoCard,
    reader: &str,
    display_override: Option<(&str, &str)>,
    has_fido_hid: bool,
) -> DeviceInfo {
    let (display_name, interface_id) = match display_override {
        Some((name, iface)) => (name.to_string(), iface.to_string()),
        None => parse_reader_id(reader).unwrap_or_else(|| clean_device_name(reader)),
    };

    let mut info = DeviceInfo {
        reader: reader.to_string(),
        display_name,
        interface_id,
        has_fido_hid,
        ..Default::default()
    };

    fido::probe_fido_management(card, &mut info);

    if let Ok(Some(hsm_ver)) = hsm::select_hsm(card) {
        info.has_hsm = true;
        info.hsm_version = Some(hsm_ver.clone());
        if info.version.is_empty() {
            info.version = hsm_ver;
        }
    }

    if let Some(oath_info) = oath::probe_oath(card) {
        info.has_oath = true;
        info.oath_version = Some(oath_info.version);
    }

    info.has_piv = piv::probe_piv(card).is_some();
    info.has_openpgp = openpgp::probe_openpgp(card).is_some();

    if let Some(rescue_info) = rescue::probe_rescue(card) {
        info.has_rescue = true;
        info.platform = rescue_info.platform;
        info.product_type = rescue_info.product_type;
    } else {
        info.platform = "未知 (Rescue 不可用)".to_string();
        info.product_type = if info.has_hsm {
            "SmartCard-HSM / Pico HSM".to_string()
        } else if info.has_openpgp {
            "Pico OpenPGP".to_string()
        } else if info.has_fido {
            "Pico FIDO".to_string()
        } else {
            "未知裝置".to_string()
        };
    }

    if info.version.is_empty() {
        info.version = "N/A".to_string();
    }
    if info.form_factor.is_empty() {
        info.form_factor = "N/A".to_string();
    }

    info
}

fn list_devices() -> Result<(ListDevicesResult, Vec<ApduLogEntry>)> {
    let mut devices = Vec::new();
    let mut all_logs = Vec::new();
    let mut service_running = false;
    let has_fido_hid = fido_hid::has_fido_hid_device();

    // 1. Scan PC/SC smartcard readers
    if let Some(ctx) = try_establish_context()? {
        service_running = true;
        let readers = list_readers(&ctx)?;

        for reader_cstr in readers {
            let reader_str = reader_cstr.to_string_lossy().to_string();
            let mut card = match PicoCard::connect(&ctx, &reader_cstr) {
                Ok(c) => c,
                Err(e) => {
                    all_logs.push(ApduLogEntry {
                        direction: "RX".to_string(),
                        hex: reader_str,
                        sw: Some("ERR".to_string()),
                        note: Some(format!("{:#}", e)),
                    });
                    continue;
                }
            };

            let info = inspect_card(&mut card, &reader_str, None, has_fido_hid);
            if info.has_any_applet() {
                devices.push(info.to_summary());
            }
            all_logs.extend(card.take_logs());
        }
    }

    // 2. Scan WebCCID (WinUSB / MI_03) devices directly (bypasses Windows WUDF CCID bugs)
    for wdev in list_webccid_devices() {
        let mut card = match PicoCard::connect_webccid(&wdev.reader_id) {
            Ok(c) => c,
            Err(e) => {
                all_logs.push(ApduLogEntry {
                    direction: "RX".to_string(),
                    hex: wdev.reader_id,
                    sw: Some("ERR".to_string()),
                    note: Some(format!("{:#}", e)),
                });
                continue;
            }
        };

        let (clean_name, _) = clean_device_name(&wdev.display_name);
        let display = format!("{} (WebCCID)", clean_name);
        let iface_label = format!("USB#{}", wdev.interface_number);
        let info = inspect_card(
            &mut card,
            &wdev.reader_id,
            Some((&display, &iface_label)),
            has_fido_hid,
        );
        if info.has_any_applet() {
            let dup = info
                .serial
                .is_some_and(|sn| devices.iter().any(|d| d.serial == Some(sn)));
            if !dup {
                devices.push(info.to_summary());
            }
        }
        all_logs.extend(card.take_logs());
    }

    Ok((
        ListDevicesResult {
            devices,
            service_running,
        },
        all_logs,
    ))
}

fn read_device_info(card: &mut PicoCard, reader: &str) -> Result<DeviceInfo> {
    let has_fido_hid = fido_hid::has_fido_hid_device();
    Ok(inspect_card(card, reader, None, has_fido_hid))
}

fn handle_action(action: RpcAction) -> (Result<Value>, Vec<ApduLogEntry>) {
    match action {
        RpcAction::Ping => (
            Ok(json!({
                "status": "ok",
                "coreVersion": env!("CARGO_PKG_VERSION"),
            })),
            Vec::new(),
        ),
        RpcAction::ListDevices => match list_devices() {
            Ok((result, logs)) => (serde_json::to_value(result).map_err(Into::into), logs),
            Err(e) => (Err(e), Vec::new()),
        },
        RpcAction::GetDeviceInfo { reader } => {
            with_card(&reader, |card| read_device_info(card, &reader))
        }
        RpcAction::WritePhyConfig { reader, patch } => with_card(&reader, |card| {
            rescue::write_phy_config(card, &patch)?;
            Ok(json!({ "applied": true }))
        }),
        RpcAction::ReadPhyConfig { reader } => with_card(&reader, rescue::read_phy_config),
        RpcAction::GetSecureBootStatus { reader } => {
            with_card(&reader, rescue::get_secure_boot_status)
        }
        RpcAction::EnableSecureBoot { reader, lock } => with_card(&reader, |card| {
            rescue::enable_secure_boot(card, lock)?;
            Ok(json!({ "locked": lock, "applied": true }))
        }),
        RpcAction::FidoReset { reader } => with_card(&reader, |card| {
            fido::fido_reset(card)?;
            Ok(json!({ "reset": true }))
        }),
        RpcAction::HsmGetDetails { reader } => with_card(&reader, hsm::get_hsm_details),
        RpcAction::HsmInitialize {
            reader,
            so_pin_hex,
            user_pin,
            retry_counter,
            dkek_shares,
            key_domains,
            allow_reset_retry,
            transport_pin,
        } => with_card(&reader, |card| {
            hsm::hsm_initialize(
                card,
                &hsm::HsmInitParams {
                    so_pin_hex: &so_pin_hex,
                    user_pin: &user_pin,
                    retry_counter,
                    dkek_shares,
                    key_domains,
                    allow_reset_retry,
                    transport_pin,
                },
            )?;
            Ok(json!({ "initialized": true }))
        }),
        RpcAction::HsmVerifyPin { reader, pin } => {
            with_card(&reader, |card| hsm::hsm_verify_pin(card, &pin))
        }
        RpcAction::HsmChangePin {
            reader,
            old_pin,
            new_pin,
        } => with_card(&reader, |card| {
            hsm::hsm_change_pin(card, &old_pin, &new_pin)?;
            Ok(json!({ "changed": true }))
        }),
        RpcAction::HsmUnblockPin {
            reader,
            so_pin_hex,
            new_pin,
        } => with_card(&reader, |card| {
            hsm::hsm_unblock_pin(card, &so_pin_hex, &new_pin)?;
            Ok(json!({ "unblocked": true }))
        }),
        RpcAction::HsmSetOptions {
            reader,
            press_to_confirm,
            key_usage_counter,
        } => with_card(&reader, |card| {
            hsm::hsm_set_options(card, press_to_confirm, key_usage_counter)?;
            Ok(json!({ "updated": true }))
        }),
        RpcAction::HsmSyncRtc {
            reader,
            year,
            month,
            day,
            day_of_week,
            hour,
            minute,
            second,
        } => with_card(&reader, |card| {
            hsm::hsm_sync_rtc(
                card,
                hsm::RtcDateTime {
                    year,
                    month,
                    day,
                    day_of_week,
                    hour,
                    minute,
                    second,
                },
            )?;
            Ok(json!({ "synced": true }))
        }),
        RpcAction::HsmGetRandom { reader, length } => with_card(&reader, |card| {
            let hex_val = hsm::hsm_get_random(card, length)?;
            Ok(json!({ "hex": hex_val }))
        }),
        RpcAction::HsmDeleteObject {
            reader,
            file_id_hex,
        } => with_card(&reader, |card| {
            hsm::hsm_delete_object(card, &file_id_hex)?;
            Ok(json!({ "deleted": true }))
        }),
        RpcAction::HsmImportDkekShare {
            reader,
            key_domain,
            share_hex,
        } => with_card(&reader, |card| {
            hsm::hsm_import_dkek_share(card, key_domain, &share_hex)
        }),
        RpcAction::HsmGenerateKeypair {
            reader,
            user_pin,
            key_id,
            algorithm,
        } => with_card(&reader, |card| {
            hsm::hsm_generate_keypair(card, &user_pin, key_id, &algorithm)
        }),
        RpcAction::HsmWrapKey {
            reader,
            user_pin,
            key_id,
        } => with_card(&reader, |card| hsm::hsm_wrap_key(card, &user_pin, key_id)),
        RpcAction::HsmUnwrapKey {
            reader,
            user_pin,
            key_id,
            wrapped_blob_hex,
        } => with_card(&reader, |card| {
            hsm::hsm_unwrap_key(card, &user_pin, key_id, &wrapped_blob_hex)?;
            Ok(json!({ "unwrapped": true, "keyId": key_id }))
        }),
        // OATH
        RpcAction::OathGetStatus { reader } => with_card(&reader, oath::get_oath_status),
        RpcAction::OathValidatePassword { reader, password } => {
            with_card(&reader, |card| oath::validate_password(card, &password))
        }
        RpcAction::OathSetPassword {
            reader,
            new_password,
        } => with_card(&reader, |card| {
            oath::set_password(card, new_password.as_deref())?;
            Ok(json!({ "updated": true }))
        }),
        RpcAction::OathCalculateOne {
            reader,
            name,
            period,
        } => with_card(&reader, |card| oath::calculate_one(card, &name, period)),
        RpcAction::OathPutAccount {
            reader,
            name,
            issuer,
            secret_base32,
            oath_type,
            algorithm,
            digits,
            touch_required,
        } => with_card(&reader, |card| {
            oath::put_account(
                card,
                &oath::OathPutParams {
                    name: &name,
                    issuer: issuer.as_deref(),
                    secret_base32: &secret_base32,
                    oath_type: &oath_type,
                    algorithm: &algorithm,
                    digits,
                    touch_required,
                },
            )?;
            Ok(json!({ "added": true }))
        }),
        RpcAction::OathDeleteAccount { reader, name } => with_card(&reader, |card| {
            oath::delete_account(card, &name)?;
            Ok(json!({ "deleted": true }))
        }),
        RpcAction::OathReset { reader } => with_card(&reader, |card| {
            oath::reset_oath(card)?;
            Ok(json!({ "reset": true }))
        }),
        // PIV
        RpcAction::PivGetInfo { reader } => with_card(&reader, piv::get_piv_info),
        RpcAction::PivVerifyPin { reader, pin } => with_card(&reader, |card| {
            piv::verify_pin(card, &pin)?;
            Ok(json!({ "verified": true }))
        }),
        RpcAction::PivChangePin {
            reader,
            old_pin,
            new_pin,
        } => with_card(&reader, |card| {
            piv::change_pin(card, &old_pin, &new_pin)?;
            Ok(json!({ "changed": true }))
        }),
        RpcAction::PivGenerateKeypair {
            reader,
            pin,
            mgmt_key_hex,
            slot_id,
            algorithm,
        } => with_card(&reader, |card| {
            piv::generate_keypair(
                card,
                pin.as_deref(),
                mgmt_key_hex.as_deref(),
                &slot_id,
                &algorithm,
            )
        }),
        RpcAction::PivPutCertificate {
            reader,
            pin,
            mgmt_key_hex,
            slot_id,
            cert_hex,
        } => with_card(&reader, |card| {
            piv::put_certificate(
                card,
                pin.as_deref(),
                mgmt_key_hex.as_deref(),
                &slot_id,
                &cert_hex,
            )
        }),
        RpcAction::PivAuthMgmtKey {
            reader,
            mgmt_key_hex,
        } => with_card(&reader, |card| {
            piv::authenticate_mgmt_key(card, &mgmt_key_hex)?;
            Ok(json!({ "authenticated": true }))
        }),
        // OpenPGP
        RpcAction::OpenPgpGetInfo { reader } => with_card(&reader, openpgp::get_openpgp_info),
        RpcAction::OpenPgpVerifyPin {
            reader,
            is_admin,
            pin,
        } => with_card(&reader, |card| {
            openpgp::verify_pin(card, is_admin, &pin)?;
            Ok(json!({ "verified": true }))
        }),
        RpcAction::OpenPgpChangePin {
            reader,
            is_admin,
            old_pin,
            new_pin,
        } => with_card(&reader, |card| {
            openpgp::change_pin(card, is_admin, &old_pin, &new_pin)?;
            Ok(json!({ "changed": true }))
        }),
        RpcAction::OpenPgpGenerateKeypair {
            reader,
            admin_pin,
            slot,
        } => with_card(&reader, |card| {
            openpgp::generate_keypair(card, &admin_pin, &slot)
        }),
        RpcAction::OpenPgpUpdateMetadata {
            reader,
            admin_pin,
            name,
            language,
            url,
        } => with_card(&reader, |card| {
            openpgp::update_metadata(
                card,
                &admin_pin,
                name.as_deref(),
                language.as_deref(),
                url.as_deref(),
            )?;
            Ok(json!({ "updated": true }))
        }),
        // FIDO2 HID / CTAP2
        RpcAction::FidoHidGetInfo => (
            fido_hid::get_fido_hid_info().and_then(|v| serde_json::to_value(v).map_err(Into::into)),
            Vec::new(),
        ),
        RpcAction::FidoHidReset => (
            fido_hid::fido_hid_reset().map(|_| json!({ "reset": true })),
            Vec::new(),
        ),
        RpcAction::FidoHidListCredentials { pin } => (
            fido_hid::list_credentials(&pin)
                .and_then(|v| serde_json::to_value(v).map_err(Into::into)),
            Vec::new(),
        ),
        RpcAction::FidoHidSetPin {
            current_pin,
            new_pin,
        } => (
            fido_hid::set_or_change_pin(current_pin.as_deref(), &new_pin)
                .map(|_| json!({ "updated": true })),
            Vec::new(),
        ),
        RpcAction::FidoHidDeleteCredential {
            pin,
            credential_id_hex,
        } => (
            fido_hid::delete_credential(&pin, &credential_id_hex)
                .map(|_| json!({ "deleted": true })),
            Vec::new(),
        ),
    }
}

fn process_line(line: &str) -> RpcResponse {
    let req: RpcRequest = match serde_json::from_str(line) {
        Ok(r) => r,
        Err(e) => {
            let fallback_id = serde_json::from_str::<Value>(line)
                .ok()
                .and_then(|v| v.get("id").and_then(|id| id.as_str()).map(String::from))
                .unwrap_or_else(|| "unknown".to_string());
            return RpcResponse {
                id: fallback_id,
                ok: false,
                data: None,
                error: Some(format!("無效的 JSON 請求: {}", e)),
                apdu_log: Vec::new(),
            };
        }
    };

    let id = req.id;
    let (res, apdu_log) = handle_action(req.action);
    match res {
        Ok(data) => RpcResponse {
            id,
            ok: true,
            data: Some(data),
            error: None,
            apdu_log,
        },
        Err(err) => RpcResponse {
            id,
            ok: false,
            data: None,
            error: Some(format!("{:#}", err)),
            apdu_log,
        },
    }
}

fn main() -> Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());

    for line_res in stdin.lock().lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let resp = process_line(trimmed);
        serde_json::to_writer(&mut out, &resp)?;
        out.write_all(b"\n")?;
        out.flush()?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_process_line_ping() {
        let resp = process_line(r#"{"id":"req-1","method":"ping"}"#);
        assert!(resp.ok);
        assert_eq!(resp.id, "req-1");
        assert_eq!(resp.data.unwrap()["status"], "ok");
    }

    #[test]
    fn test_process_line_invalid_json() {
        let resp = process_line("{not-json");
        assert!(!resp.ok);
        assert_eq!(resp.id, "unknown");
        assert!(resp.error.unwrap().contains("無效的 JSON 請求"));
    }

    #[test]
    fn test_process_line_preserves_id_on_param_error() {
        let resp = process_line(r#"{"id":"req-99","method":"hsmInitialize","params":{}}"#);
        assert!(!resp.ok);
        assert_eq!(resp.id, "req-99");
        assert!(resp.error.unwrap().contains("無效的 JSON 請求"));
    }
}
