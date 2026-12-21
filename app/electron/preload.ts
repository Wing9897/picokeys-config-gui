import { contextBridge, ipcRenderer } from 'electron';
import type { BokuNoKeyApi, HsmInitializeParams, PhyConfigPatch } from '../src/types';

const invoke = <T>(method: string, params?: Record<string, unknown>) =>
  ipcRenderer.invoke('core:call', method, params) as Promise<T>;

const api: BokuNoKeyApi = {
  ping: () => invoke('ping'),
  listDevices: () => invoke('listDevices'),
  getDeviceInfo: (reader) => invoke('getDeviceInfo', { reader }),
  writePhyConfig: (reader, patch: PhyConfigPatch) => invoke('writePhyConfig', { reader, patch }),
  getSecureBootStatus: (reader) => invoke('getSecureBootStatus', { reader }),
  readPhyConfig: (reader) => invoke('readPhyConfig', { reader }),
  enableSecureBoot: (reader, lock) => invoke('enableSecureBoot', { reader, lock }),
  fidoReset: (reader) => invoke('fidoReset', { reader }),
  hsmGetDetails: (reader) => invoke('hsmGetDetails', { reader }),
  hsmInitialize: (params: HsmInitializeParams) => invoke('hsmInitialize', { ...params }),
  hsmVerifyPin: (reader, pin) => invoke('hsmVerifyPin', { reader, pin }),
  hsmChangePin: (reader, oldPin, newPin) => invoke('hsmChangePin', { reader, oldPin, newPin }),
  hsmUnblockPin: (reader, soPinHex, newPin) => invoke('hsmUnblockPin', { reader, soPinHex, newPin }),
  hsmSetOptions: (reader, pressToConfirm, keyUsageCounter) =>
    invoke('hsmSetOptions', { reader, pressToConfirm, keyUsageCounter }),
  hsmSyncRtc: (reader, rtc) => invoke('hsmSyncRtc', { reader, ...rtc }),
  hsmGetRandom: (reader, length) => invoke('hsmGetRandom', { reader, length }),
  hsmDeleteObject: (reader, fileIdHex) => invoke('hsmDeleteObject', { reader, fileIdHex }),
  hsmImportDkekShare: (reader, keyDomain, shareHex) =>
    invoke('hsmImportDkekShare', { reader, keyDomain, shareHex }),
  hsmGenerateKeypair: (reader, userPin, keyId, algorithm) =>
    invoke('hsmGenerateKeypair', { reader, userPin, keyId, algorithm }),
  hsmWrapKey: (reader, userPin, keyId) => invoke('hsmWrapKey', { reader, userPin, keyId }),
  hsmUnwrapKey: (reader, userPin, keyId, wrappedBlobHex) =>
    invoke('hsmUnwrapKey', { reader, userPin, keyId, wrappedBlobHex }),
  oathGetStatus: (reader) => invoke('oathGetStatus', { reader }),
  oathValidatePassword: (reader, password) => invoke('oathValidatePassword', { reader, password }),
  oathSetPassword: (reader, newPassword) => invoke('oathSetPassword', { reader, newPassword }),
  oathCalculateOne: (reader, name, period) => invoke('oathCalculateOne', { reader, name, period }),
  oathPutAccount: (params) => invoke('oathPutAccount', { ...params }),
  oathDeleteAccount: (reader, name) => invoke('oathDeleteAccount', { reader, name }),
  oathReset: (reader) => invoke('oathReset', { reader }),
  pivGetInfo: (reader) => invoke('pivGetInfo', { reader }),
  pivVerifyPin: (reader, pin) => invoke('pivVerifyPin', { reader, pin }),
  pivChangePin: (reader, oldPin, newPin) => invoke('pivChangePin', { reader, oldPin, newPin }),
  pivGenerateKeypair: (reader, pin, mgmtKeyHex, slotId, algorithm) =>
    invoke('pivGenerateKeypair', { reader, pin, mgmtKeyHex, slotId, algorithm }),
  pivPutCertificate: (reader, pin, mgmtKeyHex, slotId, certHex) =>
    invoke('pivPutCertificate', { reader, pin, mgmtKeyHex, slotId, certHex }),
  pivAuthMgmtKey: (reader, mgmtKeyHex) => invoke('pivAuthMgmtKey', { reader, mgmtKeyHex }),
  openPgpGetInfo: (reader) => invoke('openPgpGetInfo', { reader }),
  openPgpVerifyPin: (reader, isAdmin, pin) => invoke('openPgpVerifyPin', { reader, isAdmin, pin }),
  openPgpChangePin: (reader, isAdmin, oldPin, newPin) =>
    invoke('openPgpChangePin', { reader, isAdmin, oldPin, newPin }),
  openPgpGenerateKeypair: (reader, adminPin, slot) =>
    invoke('openPgpGenerateKeypair', { reader, adminPin, slot }),
  openPgpUpdateMetadata: (reader, adminPin, name, language, url) =>
    invoke('openPgpUpdateMetadata', { reader, adminPin, name, language, url }),
  fidoHidGetInfo: () => invoke('fidoHidGetInfo'),
  fidoHidReset: () => invoke('fidoHidReset'),
  fidoHidListCredentials: (pin) => invoke('fidoHidListCredentials', { pin }),
  fidoHidDeleteCredential: (pin, credentialIdHex) =>
    invoke('fidoHidDeleteCredential', { pin, credentialIdHex }),
  fidoHidSetPin: (currentPin, newPin) => invoke('fidoHidSetPin', { currentPin, newPin }),
  setTitleBarTheme: (color, symbolColor) =>
    ipcRenderer.invoke('ui:setTitleBar', { color, symbolColor }) as Promise<boolean>,
  openSecurityKeySettings: () =>
    ipcRenderer.invoke('ui:openSecurityKeySettings') as Promise<boolean>,
  openExternalLink: (url) =>
    ipcRenderer.invoke('ui:openExternalLink', url) as Promise<boolean>,
  relaunchAsAdmin: () => ipcRenderer.invoke('ui:relaunchAsAdmin') as Promise<boolean>,
};

contextBridge.exposeInMainWorld('bokuNoKey', api);
