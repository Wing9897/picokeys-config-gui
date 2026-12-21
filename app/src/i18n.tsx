import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'zh' | 'en';

const STORAGE_KEY = 'picokeys_config_gui_lang';

const MESSAGES = {
  zh: {
    // Top bar
    'top.noDevice': '未連接裝置',
    'top.refresh': '重新掃描裝置',
    'top.settings': '系統設定',
    'top.language': '介面語言',
    'top.theme': '介面風格',
    'top.cycleTheme': '循環切換 →',
    'top.console': 'APDU 除錯控制台',
    'top.quickLinks': '實用連結',
    'top.linkWebAuthn': 'WebAuthn / Passkey 測試',
    'top.linkPicoKeys': 'PicoKeys 官網（刷韌體）',
    // Sidebar groups
    'nav.group.device': '裝置',
    'nav.group.credentials': '憑證',
    'nav.group.protection': '防護',
    'nav.group.system': '系統',
    // Sidebar items
    'nav.overview': '總覽',
    'nav.chips': '晶片支援',
    'nav.passkeys': 'Passkeys',
    'nav.oath': '動態口令 (OATH)',
    'nav.hsm': 'HSM 金鑰',
    'nav.piv': 'PIV',
    'nav.openpgp': 'OpenPGP',
    'nav.audit': '安全稽核',
    'nav.secureboot': '安全啟動',
    'nav.phy': '硬體配置',
    'nav.reset': '出廠重置',
    'nav.about': '關於',
    'nav.chipArch': '晶片架構',
    // Home empty state
    'home.title': '連接您的 Pico Key',
    'home.subtitle': '插入 RP2040 / RP2350 / ESP32-S2 / ESP32-S3 裝置即可自動偵測。',
    'home.pcscIdle': '智慧卡服務待機中（不影響 WebCCID 直連）。',
    'home.scan': '掃描裝置',
    'home.scanning': '掃描中…',
    // About page
    'about.subtitle': 'v0.2.0 · 跨平台 Pico Key 桌面配置與管理工具',
    'about.links': '實用連結',
    'about.linkWebAuthnDesc': '在線測試硬體金鑰註冊、登入與 Passkey 驗證流程。',
    'about.linkPicoKeysDesc': '下載與透過網頁刷入 Pico FIDO / Pico HSM / Pico OpenPGP 韌體。',
    'about.sysInfo': '系統資訊',
    'about.coreStatus': 'Rust 核心狀態',
    'about.license': '授權條款',
    'about.disclaimer': '免責聲明：本程式為非官方第三方開源工具，與 PicoKey 商業專案或原作者無關聯。',
  },
  en: {
    // Top bar
    'top.noDevice': 'No device connected',
    'top.refresh': 'Rescan devices',
    'top.settings': 'Settings',
    'top.language': 'Language',
    'top.theme': 'Theme',
    'top.cycleTheme': 'Cycle →',
    'top.console': 'APDU Console',
    'top.quickLinks': 'Quick Links',
    'top.linkWebAuthn': 'WebAuthn / Passkey Test',
    'top.linkPicoKeys': 'PicoKeys Official (Flash)',
    // Sidebar groups
    'nav.group.device': 'Device',
    'nav.group.credentials': 'Credentials',
    'nav.group.protection': 'Protection',
    'nav.group.system': 'System',
    // Sidebar items
    'nav.overview': 'Overview',
    'nav.chips': 'Chip Support',
    'nav.passkeys': 'Passkeys',
    'nav.oath': 'OATH (TOTP/HOTP)',
    'nav.hsm': 'HSM Keys',
    'nav.piv': 'PIV',
    'nav.openpgp': 'OpenPGP',
    'nav.audit': 'Security Audit',
    'nav.secureboot': 'Secure Boot',
    'nav.phy': 'PHY Config',
    'nav.reset': 'Factory Reset',
    'nav.about': 'About',
    'nav.chipArch': 'Architecture',
    // Home empty state
    'home.title': 'Connect your Pico Key',
    'home.subtitle': 'Plug in an RP2040 / RP2350 / ESP32-S2 / ESP32-S3 device to detect automatically.',
    'home.pcscIdle': 'Smart card service is idle (WebCCID direct connection still works).',
    'home.scan': 'Scan Devices',
    'home.scanning': 'Scanning…',
    // About page
    'about.subtitle': 'v0.2.0 · Cross-platform Pico Key Desktop Manager',
    'about.links': 'Quick Links',
    'about.linkWebAuthnDesc': 'Test hardware security key registration, login, and Passkey flows.',
    'about.linkPicoKeysDesc': 'Download and flash Pico FIDO / Pico HSM / Pico OpenPGP firmware online.',
    'about.sysInfo': 'System Info',
    'about.coreStatus': 'Rust Core Status',
    'about.license': 'License',
    'about.disclaimer':
      'Disclaimer: This is an unofficial third-party open-source tool not affiliated with the PicoKey project or its author.',
  },
} as const;

export type MessageKey = keyof (typeof MESSAGES)['zh'];

function loadSavedLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {
    // ignore
  }
  return 'zh';
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: MessageKey) => string;
  tr: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(loadSavedLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    document.documentElement.lang = next === 'zh' ? 'zh-Hant' : 'en';
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'zh' ? 'en' : 'zh');
  }, [lang, setLang]);

  const t = useCallback(
    (key: MessageKey) => MESSAGES[lang][key] ?? MESSAGES.zh[key] ?? key,
    [lang],
  );

  const tr = useCallback(
    (zh: string, en: string) => (lang === 'en' ? en : zh),
    [lang],
  );

  const value = useMemo(
    () => ({ lang, setLang, toggleLang, t, tr }),
    [lang, setLang, toggleLang, t, tr],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
