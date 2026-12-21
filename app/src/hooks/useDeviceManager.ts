import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ApduLogEntry,
  BokuNoKeyApi,
  DeviceInfo,
  DeviceSummary,
  FidoHidInfo,
  HsmDetails,
  HsmInitializeParams,
  OathPutAccountParams,
  OathStatus,
  OpenPgpInfo,
  PasskeyListResult,
  PhyConfigPatch,
  PivInfo,
  RpcResult,
  SecureBootStatus,
} from '../types';

export interface ToastState {
  type: 'success' | 'error';
  message: string;
}

function nowTime() {
  return new Date().toLocaleTimeString('zh-TW', { hour12: false });
}

function getApi(): BokuNoKeyApi | null {
  if (typeof window !== 'undefined' && typeof window.bokuNoKey !== 'undefined') {
    return window.bokuNoKey;
  }
  return null;
}

export function useDeviceManager() {
  const [coreVersion, setCoreVersion] = useState<string | null>(null);
  const [pcscRunning, setPcscRunning] = useState(true);

  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [selectedReader, setSelectedReader] = useState<string | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [hsmDetails, setHsmDetails] = useState<HsmDetails | null>(null);
  const [secureBoot, setSecureBoot] = useState<SecureBootStatus | null>(null);

  const [scanning, setScanning] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [apduLogs, setApduLogs] = useState<ApduLogEntry[]>([]);

  const scanningRef = useRef(false);
  const detailReqSeqRef = useRef(0);
  const busyCountRef = useRef(0);

  const withBusy = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    busyCountRef.current += 1;
    setBusy(true);
    try {
      return await task();
    } finally {
      busyCountRef.current = Math.max(0, busyCountRef.current - 1);
      if (busyCountRef.current === 0) {
        setBusy(false);
      }
    }
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const appendLogs = useCallback((entries?: ApduLogEntry[]) => {
    if (!entries || entries.length === 0) return;
    const ts = nowTime();
    setApduLogs((prev) => [
      ...prev.slice(-250),
      ...entries.map((e) => ({ ...e, timestamp: ts })),
    ]);
  }, []);

  const clearLogs = useCallback(() => setApduLogs([]), []);

  const runRpc = useCallback(
    async <T,>(
      fn: (api: BokuNoKeyApi) => Promise<RpcResult<T>>,
      options?: { silentError?: boolean },
    ): Promise<RpcResult<T> | null> => {
      const api = getApi();
      if (!api) {
        if (!options?.silentError) {
          showToast('error', '未連線至 Electron 原生核心介面，請透過桌面應用啟動。');
        }
        return null;
      }
      const res = await fn(api);
      appendLogs(res.apduLog);
      if (!res.ok && !options?.silentError) {
        showToast('error', res.error ?? '未知操作錯誤');
      }
      return res;
    },
    [appendLogs, showToast],
  );

  const scanDevices = useCallback(
    async (silent = false) => {
      if (scanningRef.current) return;
      scanningRef.current = true;
      setScanning(true);
      try {
        const res = await runRpc((api) => api.listDevices(), { silentError: silent });
        if (res?.ok && res.data) {
          setPcscRunning(res.data.serviceRunning);
          const list = res.data.devices;
          setDevices(list);
          setSelectedReader((prev) => {
            if (prev && list.some((d) => d.reader === prev)) return prev;
            return list.length > 0 ? list[0].reader : null;
          });
        }
      } finally {
        scanningRef.current = false;
        setScanning(false);
      }
    },
    [runRpc],
  );

  const loadDeviceDetails = useCallback(
    async (reader: string) => {
      const reqSeq = ++detailReqSeqRef.current;
      setLoadingDetail(true);
      try {
        const infoRes = await runRpc((api) => api.getDeviceInfo(reader));
        if (reqSeq !== detailReqSeqRef.current) return;

        if (infoRes?.ok && infoRes.data) {
          const info = infoRes.data;
          setDeviceInfo(info);

          const [hsmRes, sbRes] = await Promise.all([
            info.hasHsm ? runRpc((api) => api.hsmGetDetails(reader)) : Promise.resolve(null),
            info.hasRescue ? runRpc((api) => api.getSecureBootStatus(reader)) : Promise.resolve(null),
          ]);
          if (reqSeq !== detailReqSeqRef.current) return;

          setHsmDetails(hsmRes?.ok && hsmRes.data ? hsmRes.data : null);
          setSecureBoot(sbRes?.ok && sbRes.data ? sbRes.data : null);
        }
      } finally {
        if (reqSeq === detailReqSeqRef.current) {
          setLoadingDetail(false);
        }
      }
    },
    [runRpc],
  );

  // Ping native core once on startup
  useEffect(() => {
    const api = getApi();
    if (!api) return;
    api
      .ping()
      .then((res) => {
        if (res.ok && res.data) setCoreVersion(res.data.coreVersion);
      })
      .catch(() => setCoreVersion(null));
  }, []);

  // Initial silent scan
  useEffect(() => {
    scanDevices(true);
  }, [scanDevices]);

  // Auto re-scan quietly when window regains focus and no device is connected
  useEffect(() => {
    const onFocus = () => {
      if (devices.length === 0) {
        scanDevices(true);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [devices.length, scanDevices]);

  useEffect(() => {
    if (selectedReader) {
      loadDeviceDetails(selectedReader);
    } else {
      setDeviceInfo(null);
      setHsmDetails(null);
      setSecureBoot(null);
    }
  }, [selectedReader, loadDeviceDetails]);

  const runAction = useCallback(
    async <T,>(
      fn: (api: BokuNoKeyApi) => Promise<RpcResult<T>>,
      successMessage: string,
      options?: { reloadDetails?: boolean },
    ): Promise<boolean> => {
      return withBusy(async () => {
        const res = await runRpc(fn);
        if (res?.ok) {
          showToast('success', successMessage);
          if (options?.reloadDetails && selectedReader) {
            await loadDeviceDetails(selectedReader);
          }
          return true;
        }
        return false;
      });
    },
    [loadDeviceDetails, runRpc, selectedReader, showToast, withBusy],
  );

  const actions = useMemo(
    () => ({
      applyPhyConfig: async (patch: PhyConfigPatch) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.writePhyConfig(selectedReader, patch),
          '配置寫入成功，請重新插拔裝置以生效',
        );
      },
      readPhyConfig: async (): Promise<PhyConfigPatch | null> => {
        if (!selectedReader) return null;
        const res = await runRpc((api) => api.readPhyConfig(selectedReader));
        return res?.ok && res.data ? res.data.config : null;
      },
      enableSecureBoot: async (lock: boolean) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.enableSecureBoot(selectedReader, lock),
          lock ? '永久硬體鎖定指令已送出' : '簽名校驗已開啟，請重插裝置生效',
          { reloadDetails: true },
        );
      },
      fidoReset: async () => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.fidoReset(selectedReader),
          'FIDO 出廠重置完成，請重新插拔裝置',
        );
      },
      hsmVerifyPin: async (pin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmVerifyPin(selectedReader, pin),
          'User PIN 驗證成功',
          { reloadDetails: true },
        );
      },
      hsmChangePin: async (oldPin: string, newPin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmChangePin(selectedReader, oldPin, newPin),
          'User PIN 更新成功',
          { reloadDetails: true },
        );
      },
      hsmUnblockPin: async (soPinHex: string, newPin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmUnblockPin(selectedReader, soPinHex, newPin),
          'User PIN 解鎖與重設成功',
          { reloadDetails: true },
        );
      },
      hsmInitialize: async (params: HsmInitializeParams) => {
        return runAction((api) => api.hsmInitialize(params), 'Pico HSM 初始化完成', {
          reloadDetails: true,
        });
      },
      hsmSetOptions: async (pressToConfirm: boolean, keyUsageCounter: boolean) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmSetOptions(selectedReader, pressToConfirm, keyUsageCounter),
          'Pico HSM 動態選項已套用',
          { reloadDetails: true },
        );
      },
      hsmSyncRtc: async () => {
        if (!selectedReader) return false;
        const now = new Date();
        const rtc = {
          year: now.getFullYear(),
          month: now.getMonth() + 1,
          day: now.getDate(),
          dayOfWeek: now.getDay(),
          hour: now.getHours(),
          minute: now.getMinutes(),
          second: now.getSeconds(),
        };
        return runAction(
          (api) => api.hsmSyncRtc(selectedReader, rtc),
          '系統時間已同步至 Pico HSM',
          { reloadDetails: true },
        );
      },
      hsmGetRandom: async (length: number): Promise<string | null> => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) => api.hsmGetRandom(selectedReader, length));
          return res?.ok && res.data ? res.data.hex : null;
        });
      },
      hsmDeleteObject: async (fileIdHex: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmDeleteObject(selectedReader, fileIdHex),
          `已刪除 HSM 物件 ${fileIdHex}`,
          { reloadDetails: true },
        );
      },
      hsmImportDkekShare: async (keyDomain: number, shareHex: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmImportDkekShare(selectedReader, keyDomain, shareHex),
          '已匯入 DKEK Share',
          { reloadDetails: true },
        );
      },
      hsmGenerateKeypair: async (userPin: string, keyId: number, algorithm: string) => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) =>
            api.hsmGenerateKeypair(selectedReader, userPin, keyId, algorithm),
          );
          if (res?.ok && res.data) {
            showToast('success', `已於 Key ID ${keyId} 產生 ${algorithm} 金鑰`);
            await loadDeviceDetails(selectedReader);
            return {
              cvcHex: res.data.cvcHex,
              publicKeyPem: res.data.publicKeyPem ?? null,
            };
          }
          return null;
        });
      },
      hsmWrapKey: async (userPin: string, keyId: number) => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) => api.hsmWrapKey(selectedReader, userPin, keyId));
          if (res?.ok && res.data) {
            showToast('success', `已匯出 Key ID ${keyId} 加密備份`);
            return res.data.wrappedBlobHex;
          }
          return null;
        });
      },
      hsmUnwrapKey: async (userPin: string, keyId: number, wrappedBlobHex: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.hsmUnwrapKey(selectedReader, userPin, keyId, wrappedBlobHex),
          `已還原金鑰至 Key ID ${keyId}`,
          { reloadDetails: true },
        );
      },
      // OATH
      oathGetStatus: async (): Promise<OathStatus | null> => {
        if (!selectedReader) return null;
        const res = await runRpc((api) => api.oathGetStatus(selectedReader));
        return res?.ok && res.data ? res.data : null;
      },
      oathValidatePassword: async (password: string): Promise<OathStatus | null> => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) => api.oathValidatePassword(selectedReader, password));
          if (res?.ok && res.data) {
            showToast('success', 'OATH 已解鎖');
            return res.data;
          }
          return null;
        });
      },
      oathSetPassword: async (newPassword: string | null) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.oathSetPassword(selectedReader, newPassword),
          newPassword ? '已設定 OATH 密碼保護' : '已移除 OATH 密碼保護',
        );
      },
      oathCalculateOne: async (name: string, period: number): Promise<string | null> => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) => api.oathCalculateOne(selectedReader, name, period));
          return res?.ok && res.data ? res.data.code : null;
        });
      },
      oathPutAccount: async (params: OathPutAccountParams) => {
        return runAction((api) => api.oathPutAccount(params), '已新增 OATH 帳號');
      },
      oathDeleteAccount: async (name: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.oathDeleteAccount(selectedReader, name),
          '已刪除 OATH 帳號',
        );
      },
      oathReset: async () => {
        if (!selectedReader) return false;
        return runAction((api) => api.oathReset(selectedReader), 'OATH 空間已重置');
      },
      // PIV
      pivGetInfo: async (): Promise<PivInfo | null> => {
        if (!selectedReader) return null;
        const res = await runRpc((api) => api.pivGetInfo(selectedReader));
        return res?.ok && res.data ? res.data : null;
      },
      pivVerifyPin: async (pin: string) => {
        if (!selectedReader) return false;
        return runAction((api) => api.pivVerifyPin(selectedReader, pin), 'PIV PIN 驗證成功');
      },
      pivChangePin: async (oldPin: string, newPin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.pivChangePin(selectedReader, oldPin, newPin),
          'PIV PIN 更新成功',
        );
      },
      pivGenerateKeypair: async (
        pin: string | null,
        mgmtKeyHex: string | null,
        slotId: string,
        algorithm: string,
      ) => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) =>
            api.pivGenerateKeypair(selectedReader, pin, mgmtKeyHex, slotId, algorithm),
          );
          if (res?.ok && res.data) {
            showToast('success', `已於 PIV 槽位 ${slotId} 產生 ${algorithm} 金鑰`);
            return res.data.publicKeyHex;
          }
          return null;
        });
      },
      pivPutCertificate: async (
        pin: string | null,
        mgmtKeyHex: string | null,
        slotId: string,
        certHex: string,
      ) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.pivPutCertificate(selectedReader, pin, mgmtKeyHex, slotId, certHex),
          `已寫入憑證至 PIV 槽位 ${slotId}`,
        );
      },
      pivAuthMgmtKey: async (mgmtKeyHex: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.pivAuthMgmtKey(selectedReader, mgmtKeyHex),
          'PIV Management Key 相互驗證成功',
        );
      },
      // OpenPGP
      openPgpGetInfo: async (): Promise<OpenPgpInfo | null> => {
        if (!selectedReader) return null;
        const res = await runRpc((api) => api.openPgpGetInfo(selectedReader));
        return res?.ok && res.data ? res.data : null;
      },
      openPgpVerifyPin: async (isAdmin: boolean, pin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.openPgpVerifyPin(selectedReader, isAdmin, pin),
          'OpenPGP PIN 驗證成功',
        );
      },
      openPgpChangePin: async (isAdmin: boolean, oldPin: string, newPin: string) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.openPgpChangePin(selectedReader, isAdmin, oldPin, newPin),
          'OpenPGP PIN 更新成功',
        );
      },
      openPgpGenerateKeypair: async (adminPin: string, slot: string) => {
        if (!selectedReader) return null;
        return withBusy(async () => {
          const res = await runRpc((api) =>
            api.openPgpGenerateKeypair(selectedReader, adminPin, slot),
          );
          if (res?.ok && res.data) {
            showToast('success', `已於 OpenPGP ${slot} 槽位產生金鑰`);
            return res.data.publicKeyHex;
          }
          return null;
        });
      },
      openPgpUpdateMetadata: async (
        adminPin: string,
        name: string | null,
        language: string | null,
        url: string | null,
      ) => {
        if (!selectedReader) return false;
        return runAction(
          (api) => api.openPgpUpdateMetadata(selectedReader, adminPin, name, language, url),
          '已更新 OpenPGP 持卡人資訊',
        );
      },
      // FIDO2 HID / CTAP2
      fidoHidGetInfo: async (): Promise<FidoHidInfo | null> => {
        const res = await runRpc((api) => api.fidoHidGetInfo());
        return res?.ok && res.data ? res.data : null;
      },
      fidoHidReset: async () => {
        return runAction((api) => api.fidoHidReset(), 'CTAP2 重置完成，請重插裝置');
      },
      fidoHidListCredentials: async (pin: string): Promise<PasskeyListResult | null> => {
        return withBusy(async () => {
          const res = await runRpc((api) => api.fidoHidListCredentials(pin));
          return res?.ok && res.data ? res.data : null;
        });
      },
      fidoHidDeleteCredential: async (pin: string, credentialIdHex: string) => {
        return runAction(
          (api) => api.fidoHidDeleteCredential(pin, credentialIdHex),
          '已刪除該筆 Passkey',
        );
      },
      fidoHidSetPin: async (currentPin: string | null, newPin: string) => {
        return runAction(
          (api) => api.fidoHidSetPin(currentPin, newPin),
          currentPin ? 'FIDO2 PIN 已變更' : 'FIDO2 PIN 已設定',
        );
      },
    }),
    [loadDeviceDetails, runAction, runRpc, selectedReader, showToast, withBusy],
  );

  return {
    coreVersion,
    pcscRunning,
    devices,
    selectedReader,
    setSelectedReader,
    deviceInfo,
    hsmDetails,
    secureBoot,
    scanning,
    loadingDetail,
    busy,
    toast,
    dismissToast,
    apduLogs,
    clearLogs,
    scanDevices,
    refreshDetails: () => (selectedReader ? loadDeviceDetails(selectedReader) : Promise.resolve()),
    actions,
  };
}
