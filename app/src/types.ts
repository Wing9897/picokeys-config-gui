export interface ApduLogEntry {
  direction: 'TX' | 'RX' | string;
  hex: string;
  sw?: string | null;
  note?: string | null;
  timestamp?: string;
}

export interface RpcResult<T = unknown> {
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
  apduLog: ApduLogEntry[];
}

export interface CapabilityItem {
  id: string;
  name: string;
  supported: boolean;
  enabled: boolean;
}

export interface DeviceSummary {
  reader: string;
  displayName: string;
  interfaceId: string;
  serial?: number | null;
  version?: string | null;
  platform?: string | null;
  productType: string;
  hasFido: boolean;
  hasHsm: boolean;
  hasRescue: boolean;
  hasOath: boolean;
  hasPiv: boolean;
  hasOpenpgp: boolean;
  hasFidoHid: boolean;
}

export interface ListDevicesResult {
  devices: DeviceSummary[];
  serviceRunning: boolean;
}

export interface DeviceInfo {
  reader: string;
  displayName: string;
  interfaceId: string;
  serial?: number | null;
  version: string;
  formFactor: string;
  platform: string;
  productType: string;
  hasFido: boolean;
  hasHsm: boolean;
  hasRescue: boolean;
  hasOath: boolean;
  hasPiv: boolean;
  hasOpenpgp: boolean;
  hasFidoHid: boolean;
  supportedCaps: number;
  enabledCaps: number;
  capabilities: CapabilityItem[];
  hsmVersion?: string | null;
  oathVersion?: string | null;
}

export interface PhyConfigPatch {
  vid?: number;
  pid?: number;
  ledGpio?: number;
  ledBrightness?: number;
  opts?: number;
  presenceTimeout?: number;
  productName?: string;
  curves?: number;
  ledDriver?: number;
}

export interface SecureBootStatus {
  supported: boolean;
  unknown: boolean;
  enabled: boolean;
  locked: boolean;
  sw: string;
}

export interface PinStatus {
  state: 'verified' | 'ready' | 'blocked' | 'uninitialized' | 'unknown' | string;
  retriesRemaining?: number | null;
  sw: string;
}

export interface HsmObjectInfo {
  fileId: string;
  category: string;
  slotId: number;
}

export interface DkekStatus {
  keyDomain: number;
  available: boolean;
  totalShares: number;
  missingShares: number;
  kcvHex?: string | null;
  sw: string;
}

export interface HsmOptions {
  supported: boolean;
  raw: number;
  pressToConfirm: boolean;
  keyUsageCounter: boolean;
}

export interface HsmRtcInfo {
  supported: boolean;
  isoString?: string | null;
  rawHex?: string | null;
}

export interface HsmDetails {
  version: string;
  initialized: boolean;
  userPin: PinStatus;
  soPin: PinStatus;
  objects: HsmObjectInfo[];
  dkek: DkekStatus;
  options: HsmOptions;
  rtc: HsmRtcInfo;
}

export interface HsmInitializeParams {
  reader: string;
  soPinHex: string;
  userPin: string;
  retryCounter: number;
  dkekShares: number;
  keyDomains: number;
  allowResetRetry: boolean;
  transportPin: boolean;
}

export interface OathAccount {
  id: string;
  issuer?: string | null;
  name: string;
  oathType: 'TOTP' | 'HOTP' | string;
  algorithm: string;
  digits: number;
  period: number;
  touchRequired: boolean;
  code?: string | null;
}

export interface OathStatus {
  supported: boolean;
  version: string;
  requiresPassword: boolean;
  saltHex?: string | null;
  periodRemaining: number;
  accounts: OathAccount[];
}

export interface OathCode {
  id: string;
  code: string;
  digits: number;
  periodRemaining: number;
}

export interface OathPutAccountParams {
  reader: string;
  name: string;
  issuer?: string;
  secretBase32: string;
  oathType: 'TOTP' | 'HOTP';
  algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  digits: 6 | 8;
  touchRequired: boolean;
}

export interface PivSlotInfo {
  slotId: string;
  label: string;
  hasCertificate: boolean;
  certBytes: number;
  subject?: string | null;
  notAfter?: string | null;
}

export interface PivInfo {
  supported: boolean;
  pinRetries?: number | null;
  pukRetries?: number | null;
  chuidPresent: boolean;
  cccPresent: boolean;
  slots: PivSlotInfo[];
}

export interface OpenPgpSlotInfo {
  slotId: string;
  label: string;
  fingerprint?: string | null;
}

export interface OpenPgpInfo {
  supported: boolean;
  aidHex?: string | null;
  version?: string | null;
  manufacturerHex?: string | null;
  serialHex?: string | null;
  cardholderName?: string | null;
  language?: string | null;
  url?: string | null;
  pw1Retries?: number | null;
  resetRetries?: number | null;
  pw3Retries?: number | null;
  slots: OpenPgpSlotInfo[];
}

export interface FidoHidInfo {
  connected: boolean;
  permissionDenied?: boolean;
  productName?: string | null;
  vidPid?: string | null;
  versions: string[];
  extensions: string[];
  aaguid?: string | null;
  optionRk?: boolean | null;
  optionUp?: boolean | null;
  optionUv?: boolean | null;
  optionClientPin?: boolean | null;
  optionCredMgmt?: boolean | null;
  optionAlwaysUv?: boolean | null;
  maxMsgSize?: number | null;
  firmwareVersion?: string | null;
  remainingDiscoverableCreds?: number | null;
  pinRetries?: number | null;
}

export interface PasskeyItem {
  rpId: string;
  rpName?: string | null;
  userName?: string | null;
  userDisplayName?: string | null;
  userIdHex?: string | null;
  credentialIdHex: string;
}

export interface PasskeyListResult {
  existingCount: number;
  remainingCount: number;
  credentials: PasskeyItem[];
}

export interface BokuNoKeyApi {
  ping: () => Promise<RpcResult<{ status: string; coreVersion: string }>>;
  listDevices: () => Promise<RpcResult<ListDevicesResult>>;
  getDeviceInfo: (reader: string) => Promise<RpcResult<DeviceInfo>>;
  writePhyConfig: (reader: string, patch: PhyConfigPatch) => Promise<RpcResult<{ applied: boolean }>>;
  getSecureBootStatus: (reader: string) => Promise<RpcResult<SecureBootStatus>>;
  readPhyConfig: (reader: string) => Promise<RpcResult<{ config: PhyConfigPatch; rawHex: string }>>;
  enableSecureBoot: (reader: string, lock: boolean) => Promise<RpcResult<{ locked: boolean; applied: boolean }>>;
  fidoReset: (reader: string) => Promise<RpcResult<{ reset: boolean }>>;
  hsmGetDetails: (reader: string) => Promise<RpcResult<HsmDetails>>;
  hsmInitialize: (params: HsmInitializeParams) => Promise<RpcResult<{ initialized: boolean }>>;
  hsmVerifyPin: (reader: string, pin: string) => Promise<RpcResult<PinStatus>>;
  hsmChangePin: (reader: string, oldPin: string, newPin: string) => Promise<RpcResult<{ changed: boolean }>>;
  hsmUnblockPin: (reader: string, soPinHex: string, newPin: string) => Promise<RpcResult<{ unblocked: boolean }>>;
  hsmSetOptions: (
    reader: string,
    pressToConfirm: boolean,
    keyUsageCounter: boolean,
  ) => Promise<RpcResult<{ updated: boolean }>>;
  hsmSyncRtc: (
    reader: string,
    rtc: {
      year: number;
      month: number;
      day: number;
      dayOfWeek: number;
      hour: number;
      minute: number;
      second: number;
    },
  ) => Promise<RpcResult<{ synced: boolean }>>;
  hsmGetRandom: (reader: string, length: number) => Promise<RpcResult<{ hex: string }>>;
  hsmDeleteObject: (reader: string, fileIdHex: string) => Promise<RpcResult<{ deleted: boolean }>>;
  hsmImportDkekShare: (
    reader: string,
    keyDomain: number,
    shareHex: string,
  ) => Promise<RpcResult<DkekStatus>>;
  hsmGenerateKeypair: (
    reader: string,
    userPin: string,
    keyId: number,
    algorithm: string,
  ) => Promise<
    RpcResult<{
      keyId: number;
      algorithm: string;
      cvcHex: string;
      publicKeyPem?: string | null;
      sw: string;
    }>
  >;
  hsmWrapKey: (
    reader: string,
    userPin: string,
    keyId: number,
  ) => Promise<RpcResult<{ keyId: number; wrappedBlobHex: string; bytes: number }>>;
  hsmUnwrapKey: (
    reader: string,
    userPin: string,
    keyId: number,
    wrappedBlobHex: string,
  ) => Promise<RpcResult<{ unwrapped: boolean; keyId: number }>>;
  oathGetStatus: (reader: string) => Promise<RpcResult<OathStatus>>;
  oathValidatePassword: (reader: string, password: string) => Promise<RpcResult<OathStatus>>;
  oathSetPassword: (
    reader: string,
    newPassword: string | null,
  ) => Promise<RpcResult<{ updated: boolean }>>;
  oathCalculateOne: (reader: string, name: string, period: number) => Promise<RpcResult<OathCode>>;
  oathPutAccount: (params: OathPutAccountParams) => Promise<RpcResult<{ added: boolean }>>;
  oathDeleteAccount: (reader: string, name: string) => Promise<RpcResult<{ deleted: boolean }>>;
  oathReset: (reader: string) => Promise<RpcResult<{ reset: boolean }>>;
  pivGetInfo: (reader: string) => Promise<RpcResult<PivInfo>>;
  pivVerifyPin: (reader: string, pin: string) => Promise<RpcResult<{ verified: boolean }>>;
  pivChangePin: (reader: string, oldPin: string, newPin: string) => Promise<RpcResult<{ changed: boolean }>>;
  pivGenerateKeypair: (
    reader: string,
    pin: string | null,
    mgmtKeyHex: string | null,
    slotId: string,
    algorithm: string,
  ) => Promise<RpcResult<{ slotId: string; algorithm: string; publicKeyHex: string; sw: string }>>;
  pivPutCertificate: (
    reader: string,
    pin: string | null,
    mgmtKeyHex: string | null,
    slotId: string,
    certHex: string,
  ) => Promise<RpcResult<{ slotId: string; certBytes: number }>>;
  pivAuthMgmtKey: (
    reader: string,
    mgmtKeyHex: string,
  ) => Promise<RpcResult<{ authenticated: boolean }>>;
  openPgpGetInfo: (reader: string) => Promise<RpcResult<OpenPgpInfo>>;
  openPgpVerifyPin: (reader: string, isAdmin: boolean, pin: string) => Promise<RpcResult<{ verified: boolean }>>;
  openPgpChangePin: (
    reader: string,
    isAdmin: boolean,
    oldPin: string,
    newPin: string,
  ) => Promise<RpcResult<{ changed: boolean }>>;
  openPgpGenerateKeypair: (
    reader: string,
    adminPin: string,
    slot: string,
  ) => Promise<RpcResult<{ slot: string; publicKeyHex: string; sw: string }>>;
  openPgpUpdateMetadata: (
    reader: string,
    adminPin: string,
    name: string | null,
    language: string | null,
    url: string | null,
  ) => Promise<RpcResult<{ updated: boolean }>>;
  fidoHidGetInfo: () => Promise<RpcResult<FidoHidInfo>>;
  fidoHidReset: () => Promise<RpcResult<{ reset: boolean }>>;
  fidoHidListCredentials: (pin: string) => Promise<RpcResult<PasskeyListResult>>;
  fidoHidDeleteCredential: (
    pin: string,
    credentialIdHex: string,
  ) => Promise<RpcResult<{ deleted: boolean }>>;
  fidoHidSetPin: (
    currentPin: string | null,
    newPin: string,
  ) => Promise<RpcResult<{ updated: boolean }>>;
  setTitleBarTheme?: (color: string, symbolColor: string) => Promise<boolean>;
  openSecurityKeySettings?: () => Promise<boolean>;
  openExternalLink?: (url: string) => Promise<boolean>;
  relaunchAsAdmin?: () => Promise<boolean>;
}

declare global {
  interface Window {
    bokuNoKey: BokuNoKeyApi;
  }
}
