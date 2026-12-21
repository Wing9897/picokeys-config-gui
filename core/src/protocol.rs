use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApduLogEntry {
    pub direction: String,
    pub hex: String,
    pub sw: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RpcRequest {
    pub id: String,
    #[serde(flatten)]
    pub action: RpcAction,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "method",
    content = "params",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RpcAction {
    Ping,
    ListDevices,
    GetDeviceInfo {
        reader: String,
    },
    WritePhyConfig {
        reader: String,
        patch: PhyConfigPatch,
    },
    GetSecureBootStatus {
        reader: String,
    },
    ReadPhyConfig {
        reader: String,
    },
    EnableSecureBoot {
        reader: String,
        lock: bool,
    },
    FidoReset {
        reader: String,
    },
    HsmGetDetails {
        reader: String,
    },
    HsmInitialize {
        reader: String,
        so_pin_hex: String,
        user_pin: String,
        retry_counter: u8,
        dkek_shares: u8,
        key_domains: u8,
        allow_reset_retry: bool,
        transport_pin: bool,
    },
    HsmVerifyPin {
        reader: String,
        pin: String,
    },
    HsmChangePin {
        reader: String,
        old_pin: String,
        new_pin: String,
    },
    HsmUnblockPin {
        reader: String,
        so_pin_hex: String,
        new_pin: String,
    },
    HsmSetOptions {
        reader: String,
        press_to_confirm: bool,
        key_usage_counter: bool,
    },
    HsmSyncRtc {
        reader: String,
        year: u16,
        month: u8,
        day: u8,
        day_of_week: u8,
        hour: u8,
        minute: u8,
        second: u8,
    },
    HsmGetRandom {
        reader: String,
        length: u8,
    },
    HsmDeleteObject {
        reader: String,
        file_id_hex: String,
    },
    HsmImportDkekShare {
        reader: String,
        key_domain: u8,
        share_hex: String,
    },
    HsmGenerateKeypair {
        reader: String,
        user_pin: String,
        key_id: u8,
        algorithm: String,
    },
    HsmWrapKey {
        reader: String,
        user_pin: String,
        key_id: u8,
    },
    HsmUnwrapKey {
        reader: String,
        user_pin: String,
        key_id: u8,
        wrapped_blob_hex: String,
    },
    // OATH
    OathGetStatus {
        reader: String,
    },
    OathValidatePassword {
        reader: String,
        password: String,
    },
    OathSetPassword {
        reader: String,
        new_password: Option<String>,
    },
    OathCalculateOne {
        reader: String,
        name: String,
        period: u64,
    },
    OathPutAccount {
        reader: String,
        name: String,
        issuer: Option<String>,
        secret_base32: String,
        oath_type: String,
        algorithm: String,
        digits: u8,
        touch_required: bool,
    },
    OathDeleteAccount {
        reader: String,
        name: String,
    },
    OathReset {
        reader: String,
    },
    // PIV
    PivGetInfo {
        reader: String,
    },
    PivVerifyPin {
        reader: String,
        pin: String,
    },
    PivChangePin {
        reader: String,
        old_pin: String,
        new_pin: String,
    },
    PivGenerateKeypair {
        reader: String,
        pin: Option<String>,
        mgmt_key_hex: Option<String>,
        slot_id: String,
        algorithm: String,
    },
    PivPutCertificate {
        reader: String,
        pin: Option<String>,
        mgmt_key_hex: Option<String>,
        slot_id: String,
        cert_hex: String,
    },
    PivAuthMgmtKey {
        reader: String,
        mgmt_key_hex: String,
    },
    // OpenPGP
    OpenPgpGetInfo {
        reader: String,
    },
    OpenPgpVerifyPin {
        reader: String,
        is_admin: bool,
        pin: String,
    },
    OpenPgpChangePin {
        reader: String,
        is_admin: bool,
        old_pin: String,
        new_pin: String,
    },
    OpenPgpGenerateKeypair {
        reader: String,
        admin_pin: String,
        slot: String,
    },
    OpenPgpUpdateMetadata {
        reader: String,
        admin_pin: String,
        name: Option<String>,
        language: Option<String>,
        url: Option<String>,
    },
    // FIDO2 HID / CTAP2
    FidoHidGetInfo,
    FidoHidReset,
    FidoHidListCredentials {
        pin: String,
    },
    FidoHidDeleteCredential {
        pin: String,
        credential_id_hex: String,
    },
    FidoHidSetPin {
        current_pin: Option<String>,
        new_pin: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RpcResponse {
    pub id: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub apdu_log: Vec<ApduLogEntry>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityItem {
    pub id: String,
    pub name: String,
    pub supported: bool,
    pub enabled: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSummary {
    pub reader: String,
    pub display_name: String,
    pub interface_id: String,
    pub serial: Option<u32>,
    pub version: Option<String>,
    pub platform: Option<String>,
    pub product_type: String,
    pub has_fido: bool,
    pub has_hsm: bool,
    pub has_rescue: bool,
    pub has_oath: bool,
    pub has_piv: bool,
    pub has_openpgp: bool,
    pub has_fido_hid: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListDevicesResult {
    pub devices: Vec<DeviceSummary>,
    pub service_running: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub reader: String,
    pub display_name: String,
    pub interface_id: String,
    pub serial: Option<u32>,
    pub version: String,
    pub form_factor: String,
    pub platform: String,
    pub product_type: String,
    pub has_fido: bool,
    pub has_hsm: bool,
    pub has_rescue: bool,
    pub has_oath: bool,
    pub has_piv: bool,
    pub has_openpgp: bool,
    pub has_fido_hid: bool,
    pub supported_caps: u16,
    pub enabled_caps: u16,
    pub capabilities: Vec<CapabilityItem>,
    pub hsm_version: Option<String>,
    pub oath_version: Option<String>,
}

impl DeviceInfo {
    pub fn has_any_applet(&self) -> bool {
        self.has_fido
            || self.has_hsm
            || self.has_rescue
            || self.has_oath
            || self.has_piv
            || self.has_openpgp
    }

    pub fn to_summary(&self) -> DeviceSummary {
        DeviceSummary {
            reader: self.reader.clone(),
            display_name: self.display_name.clone(),
            interface_id: self.interface_id.clone(),
            serial: self.serial,
            version: if self.version.is_empty() || self.version == "N/A" {
                None
            } else {
                Some(self.version.clone())
            },
            platform: if self.has_rescue {
                Some(self.platform.clone())
            } else {
                None
            },
            product_type: self.product_type.clone(),
            has_fido: self.has_fido,
            has_hsm: self.has_hsm,
            has_rescue: self.has_rescue,
            has_oath: self.has_oath,
            has_piv: self.has_piv,
            has_openpgp: self.has_openpgp,
            has_fido_hid: self.has_fido_hid,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhyConfigPatch {
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub led_gpio: Option<u8>,
    pub led_brightness: Option<u8>,
    pub opts: Option<u16>,
    pub presence_timeout: Option<u8>,
    pub product_name: Option<String>,
    pub curves: Option<u32>,
    pub led_driver: Option<u8>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecureBootStatus {
    pub supported: bool,
    pub unknown: bool,
    pub enabled: bool,
    pub locked: bool,
    pub sw: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinStatus {
    pub state: String,
    pub retries_remaining: Option<u8>,
    pub sw: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HsmObjectInfo {
    pub file_id: String,
    pub category: String,
    pub slot_id: u8,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DkekStatus {
    pub key_domain: u8,
    pub available: bool,
    pub total_shares: u8,
    pub missing_shares: u8,
    pub kcv_hex: Option<String>,
    pub sw: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HsmOptions {
    pub supported: bool,
    pub raw: u16,
    pub press_to_confirm: bool,
    pub key_usage_counter: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HsmRtcInfo {
    pub supported: bool,
    pub iso_string: Option<String>,
    pub raw_hex: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HsmDetails {
    pub version: String,
    pub initialized: bool,
    pub user_pin: PinStatus,
    pub so_pin: PinStatus,
    pub objects: Vec<HsmObjectInfo>,
    pub dkek: DkekStatus,
    pub options: HsmOptions,
    pub rtc: HsmRtcInfo,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OathAccount {
    pub id: String,
    pub issuer: Option<String>,
    pub name: String,
    pub oath_type: String,
    pub algorithm: String,
    pub digits: u8,
    pub period: u8,
    pub touch_required: bool,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OathStatus {
    pub supported: bool,
    pub version: String,
    pub requires_password: bool,
    pub salt_hex: Option<String>,
    pub period_remaining: u8,
    pub accounts: Vec<OathAccount>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OathCode {
    pub id: String,
    pub code: String,
    pub digits: u8,
    pub period_remaining: u8,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PivSlotInfo {
    pub slot_id: String,
    pub label: String,
    pub has_certificate: bool,
    pub cert_bytes: usize,
    pub subject: Option<String>,
    pub not_after: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PivInfo {
    pub supported: bool,
    pub pin_retries: Option<u8>,
    pub puk_retries: Option<u8>,
    pub chuid_present: bool,
    pub ccc_present: bool,
    pub slots: Vec<PivSlotInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPgpSlotInfo {
    pub slot_id: String,
    pub label: String,
    pub fingerprint: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPgpInfo {
    pub supported: bool,
    pub aid_hex: Option<String>,
    pub version: Option<String>,
    pub manufacturer_hex: Option<String>,
    pub serial_hex: Option<String>,
    pub cardholder_name: Option<String>,
    pub language: Option<String>,
    pub url: Option<String>,
    pub pw1_retries: Option<u8>,
    pub reset_retries: Option<u8>,
    pub pw3_retries: Option<u8>,
    pub slots: Vec<OpenPgpSlotInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FidoHidInfo {
    pub connected: bool,
    pub permission_denied: bool,
    pub product_name: Option<String>,
    pub vid_pid: Option<String>,
    pub versions: Vec<String>,
    pub extensions: Vec<String>,
    pub aaguid: Option<String>,
    pub option_rk: Option<bool>,
    pub option_up: Option<bool>,
    pub option_uv: Option<bool>,
    pub option_client_pin: Option<bool>,
    pub option_cred_mgmt: Option<bool>,
    pub option_always_uv: Option<bool>,
    pub max_msg_size: Option<u32>,
    pub firmware_version: Option<String>,
    pub remaining_discoverable_creds: Option<u32>,
    pub pin_retries: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasskeyItem {
    pub rp_id: String,
    pub rp_name: Option<String>,
    pub user_name: Option<String>,
    pub user_display_name: Option<String>,
    pub user_id_hex: Option<String>,
    pub credential_id_hex: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasskeyListResult {
    pub existing_count: u32,
    pub remaining_count: u32,
    pub credentials: Vec<PasskeyItem>,
}
