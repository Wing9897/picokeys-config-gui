import type { DeviceInfo } from './types';

export type NavId =
  | 'overview'
  | 'chips'
  | 'passkeys'
  | 'oath'
  | 'hsm'
  | 'piv'
  | 'openpgp'
  | 'audit'
  | 'secureboot'
  | 'phy'
  | 'reset'
  | 'about';

export interface ChipProfile {
  id: 'RP2040' | 'RP2350' | 'ESP32-S2' | 'ESP32-S3' | 'ESP32' | 'UNKNOWN';
  label: string;
  architecture: string;
  hwCrypto: string;
  keyStorage: string;
  secureBootSupport: 'rescue' | 'efuse' | 'none' | 'unknown';
  secureBootSummary: string;
}

export const CHIP_PROFILES: Record<ChipProfile['id'], ChipProfile> = {
  RP2350: {
    id: 'RP2350',
    label: 'RP2350 (Pico 2)',
    architecture: 'Dual Cortex-M33',
    hwCrypto: 'SHA-256 硬體加速',
    keyStorage: 'OTP（ECC / 頁鎖定）',
    secureBootSupport: 'rescue',
    secureBootSummary: '完整支援硬體安全啟動與 OTP 永久鎖定',
  },
  'ESP32-S3': {
    id: 'ESP32-S3',
    label: 'ESP32-S3',
    architecture: 'Dual Xtensa LX7',
    hwCrypto: 'SHA-256 / AES-GCM / ECDSA / ECDH',
    keyStorage: 'eFuse BLK_KEY3 / BLK_KEY4',
    secureBootSupport: 'efuse',
    secureBootSummary: '晶片支援 eFuse 安全啟動（需透過 esptool 燒錄設定，不支援 Rescue 一鍵啟用）',
  },
  'ESP32-S2': {
    id: 'ESP32-S2',
    label: 'ESP32-S2',
    architecture: 'Single Xtensa LX7',
    hwCrypto: 'SHA-256 / AES-GCM / ECDSA / ECDH',
    keyStorage: 'eFuse BLK_KEY3 / BLK_KEY4',
    secureBootSupport: 'efuse',
    secureBootSummary: '晶片支援 eFuse 安全啟動（需透過 esptool 燒錄設定，不支援 Rescue 一鍵啟用）',
  },
  ESP32: {
    id: 'ESP32',
    label: 'ESP32',
    architecture: 'Dual Xtensa LX6',
    hwCrypto: 'AES / SHA / RSA',
    keyStorage: 'Flash / eFuse',
    secureBootSupport: 'efuse',
    secureBootSummary: '需透過 esptool / eFuse 管理安全啟動',
  },
  RP2040: {
    id: 'RP2040',
    label: 'RP2040 (Pico 1)',
    architecture: 'Dual Cortex-M0+',
    hwCrypto: '無硬體加密加速',
    keyStorage: '明文 Flash（無硬體保護）',
    secureBootSupport: 'none',
    secureBootSummary: 'RP2040 無硬體安全啟動與 Flash 加密支援',
  },
  UNKNOWN: {
    id: 'UNKNOWN',
    label: '未知晶片',
    architecture: '—',
    hwCrypto: '—',
    keyStorage: '—',
    secureBootSupport: 'unknown',
    secureBootSummary: '無法確認此晶片的安全啟動支援狀況',
  },
};

export function getChipProfile(platform?: string | null): ChipProfile {
  const upper = (platform ?? '').toUpperCase();
  if (upper.includes('RP2350')) return CHIP_PROFILES.RP2350;
  if (upper.includes('RP2040')) return CHIP_PROFILES.RP2040;
  if (upper.includes('ESP32-S3')) return CHIP_PROFILES['ESP32-S3'];
  if (upper.includes('ESP32-S2')) return CHIP_PROFILES['ESP32-S2'];
  if (upper.includes('ESP32')) return CHIP_PROFILES.ESP32;
  return CHIP_PROFILES.UNKNOWN;
}

export interface FeatureAvailability {
  enabled: boolean;
  shortTag?: string;
  reason?: string;
}

export function getFeatureAvailability(
  id: NavId,
  info: DeviceInfo | null,
): FeatureAvailability {
  if (id === 'chips' || id === 'about') {
    return { enabled: true };
  }

  if (!info) {
    return {
      enabled: false,
      reason: '請先連接 Pico Key 裝置',
    };
  }

  const chip = getChipProfile(info.platform);

  switch (id) {
    case 'overview':
    case 'audit':
      return { enabled: true };
    case 'passkeys':
      if (info.hasFidoHid) {
        return { enabled: true };
      }
      if (info.hasFido) {
        return {
          enabled: true,
          shortTag: '需權限',
          reason:
            '已偵測到 FIDO 裝置，但尚未取得 USB HID (0xF1D0) 直接存取權；點擊進入查看解決方式或開啟系統安全金鑰設定',
        };
      }
      return {
        enabled: false,
        shortTag: '無 FIDO',
        reason: '目前韌體未包含 FIDO2 / Passkeys 模組',
      };
    case 'oath':
      return info.hasOath
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '無模組',
            reason: '目前韌體未包含 OATH (YKOATH) 模組',
          };
    case 'hsm':
      return info.hasHsm
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '非 HSM',
            reason: '目前韌體不是 Pico HSM / SmartCard-HSM',
          };
    case 'piv':
      return info.hasPiv
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '無模組',
            reason: '目前韌體未包含 PIV Smart Card 模組',
          };
    case 'openpgp':
      return info.hasOpenpgp
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '無模組',
            reason: '目前韌體未包含 OpenPGP Card 模組',
          };
    case 'secureboot':
      if (!info.hasRescue) {
        return {
          enabled: false,
          shortTag: '無介面',
          reason: '此裝置未提供 Pico Rescue 介面',
        };
      }
      if (chip.secureBootSupport === 'rescue') {
        return { enabled: true };
      }
      if (chip.secureBootSupport === 'efuse') {
        return {
          enabled: true,
          shortTag: '僅 RP2350',
          reason: chip.secureBootSummary,
        };
      }
      return {
        enabled: true,
        shortTag: '不支援',
        reason: chip.secureBootSummary,
      };
    case 'phy':
      return info.hasRescue
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '無介面',
            reason: '此裝置未提供 Pico Rescue 配置介面',
          };
    case 'reset':
      return info.hasFido
        ? { enabled: true }
        : {
            enabled: false,
            shortTag: '非 FIDO',
            reason: info.hasHsm
              ? 'Pico HSM 請於「HSM 金鑰 → 進階與初始化」重置'
              : '目前韌體不支援 FIDO 出廠重置',
          };
  }
}
