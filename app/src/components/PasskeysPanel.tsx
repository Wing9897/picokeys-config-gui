import { ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FidoHidInfo } from '../types';
import { Button, CopyButton, SectionTitle, StatusDot, Surface } from './ui';

interface PasskeysPanelProps {
  busy: boolean;
  onGetInfo: () => Promise<FidoHidInfo | null>;
  onHidReset: () => Promise<boolean>;
}

export function PasskeysPanel({ busy, onGetInfo, onHidReset }: PasskeysPanelProps) {
  const [info, setInfo] = useState<FidoHidInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const handleOpenWinSettings = () => {
    window.bokuNoKey?.openSecurityKeySettings?.().catch(() => {});
  };

  const handleRelaunchAsAdmin = () => {
    window.bokuNoKey?.relaunchAsAdmin?.().catch(() => {});
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await onGetInfo();
      setInfo(res);
    } finally {
      setLoading(false);
    }
  }, [onGetInfo]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !info) {
    return (
      <div className="flex h-60 items-center justify-center text-xs text-[var(--text-muted)]">
        正在透過 USB HID (CTAP2) 讀取 FIDO2 資訊…
      </div>
    );
  }

  if (!info || !info.connected) {
    const isPermDenied = Boolean(info?.permissionDenied);
    return (
      <Surface className="mx-auto max-w-lg space-y-4 p-8 text-center">
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {isPermDenied ? 'Windows 系統已阻擋 FIDO2 HID 存取' : '尚未取得 USB HID FIDO2 存取權'}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
            {isPermDenied
              ? `已偵測到裝置 ${info?.productName ?? 'FIDO2 Key'} (${info?.vidPid ?? ''})，但 Windows 基於安全政策禁止非系統管理員程式直接存取 FIDO HID (0xF1D0)。`
              : '你的裝置已支援 FIDO2 / Passkeys（網頁 WebAuthn 登入正常），但本程式在非系統管理員權限下無法直接讀取 HID (MI_00) 通道。'}
          </p>
        </div>

        <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4 text-left text-[11px] leading-relaxed text-[var(--text-secondary)]">
          <div className="font-semibold text-[var(--text-primary)]">如何查看或管理 Passkey</div>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              <strong>瀏覽器 Passkey 已可正常使用</strong>：直接點下方「<strong>Windows 安全金鑰設定</strong>」或前往 Chrome「設定 → 密碼與自動填入 → 安全金鑰管理」即可查看、刪除 Passkey 與設定 PIN。
            </li>
            <li>
              <strong>在本程式讀取 CTAP2 資訊</strong>：點擊下方「<strong>以系統管理員重啟</strong>」並允許 Windows UAC 提示即可。
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" onClick={handleRelaunchAsAdmin}>
            <ShieldAlert className="h-3.5 w-3.5" />
            以系統管理員重啟
          </Button>
          <Button variant="secondary" size="sm" onClick={handleOpenWinSettings}>
            <ExternalLink className="h-3.5 w-3.5" />
            Windows 安全金鑰設定
          </Button>
          <CopyButton
            text="chrome://settings/securityKeys"
            label="複製 Chrome 網址"
            copiedLabel="已複製網址"
            variant="secondary"
          />
          <Button variant="ghost" size="sm" onClick={load} disabled={loading || busy}>
            重新偵測
          </Button>
        </div>
      </Surface>
    );
  }

  const optionsList = [
    { label: 'Resident Key / Passkeys (rk)', value: info.optionRk },
    { label: 'User Presence (up)', value: info.optionUp },
    { label: 'User Verification (uv)', value: info.optionUv },
    { label: 'FIDO2 PIN 已設定 (clientPin)', value: info.optionClientPin },
    { label: 'Credential Management (credMgmt)', value: info.optionCredMgmt },
    { label: '強制使用者驗證 (alwaysUv)', value: info.optionAlwaysUv },
  ];

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            FIDO2 / Passkeys (USB HID)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {info.productName} · <span className="font-mono">{info.vidPid}</span>
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={load} disabled={loading || busy}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新讀取
        </Button>
      </div>

      {/* Key metrics */}
      <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)] sm:grid-cols-3">
        <div className="p-4">
          <div className="text-[11px] text-[var(--text-muted)]">剩餘 Passkey 容量</div>
          <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {info.remainingDiscoverableCreds != null ? `${info.remainingDiscoverableCreds} 組` : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-[var(--text-muted)]">FIDO2 PIN 狀態</div>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <StatusDot tone={info.optionClientPin ? 'success' : 'warning'} />
            {info.optionClientPin
              ? info.pinRetries != null
                ? `已設定 · 剩餘 ${info.pinRetries} 次`
                : '已設定'
              : '尚未設定'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-[var(--text-muted)]">支援協議版本</div>
          <div className="mt-1.5 truncate font-mono text-xs font-medium text-[var(--text-primary)]">
            {info.versions.length > 0 ? info.versions.join(', ') : '—'}
          </div>
        </div>
      </Surface>

      {/* Details */}
      <section className="space-y-2.5">
        <SectionTitle>CTAP2 裝置資訊</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">AAGUID</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.aaguid ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">最大訊息大小 (maxMsgSize)</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.maxMsgSize ? `${info.maxMsgSize} bytes` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">CTAP 韌體版號</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.firmwareVersion ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">支援擴充功能</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.extensions.length > 0 ? info.extensions.join(', ') : '無'}
            </span>
          </div>
        </Surface>
      </section>

      {/* Options */}
      <section className="space-y-2.5">
        <SectionTitle>CTAP2 能力選項</SectionTitle>
        <Surface className="grid grid-cols-1 divide-y divide-[var(--divider)] sm:grid-cols-2 sm:divide-y-0">
          {optionsList.map((opt, idx) => (
            <div
              key={opt.label}
              className={`flex items-center justify-between px-5 py-3 text-xs ${
                idx >= 2 ? 'sm:border-t sm:border-[var(--divider)]' : ''
              } ${idx % 2 === 1 ? 'sm:border-l sm:border-[var(--divider)]' : ''}`}
            >
              <span className="text-[var(--text-secondary)]">{opt.label}</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-primary)]">
                <StatusDot tone={opt.value ? 'success' : 'neutral'} />
                {opt.value === true ? '支援' : opt.value === false ? '關閉' : '—'}
              </span>
            </div>
          ))}
        </Surface>
      </section>

      <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-[11px] text-[var(--text-muted)]">
        <span>
          提示：若需在 Chrome / Edge 直接管理或刪除個別站台的 Passkey，可直接前往瀏覽器「設定 → 密碼與自動填入 → 安全金鑰管理」。
        </span>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onHidReset}>
          CTAP2 重置
        </Button>
      </div>
    </div>
  );
}
