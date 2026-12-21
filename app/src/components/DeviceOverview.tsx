import { ArrowRight, KeyRound, Shield } from 'lucide-react';
import { getChipProfile, getFeatureAvailability, type NavId } from '../capabilities';
import { useI18n } from '../i18n';
import type { DeviceInfo, HsmDetails } from '../types';
import { Button, HelpTip, SectionTitle, StatusDot, Surface } from './ui';

interface DeviceOverviewProps {
  info: DeviceInfo;
  hsmDetails: HsmDetails | null;
  onJumpToTab: (tab: NavId) => void;
}

export function DeviceOverview({ info, hsmDetails, onJumpToTab }: DeviceOverviewProps) {
  const { lang, tr } = useI18n();
  const isWebCcid = info.reader.startsWith('webccid::');
  const ccidChannel = isWebCcid ? 'WebCCID (WinUSB)' : 'PC/SC';
  const chip = getChipProfile(info.platform);

  const specs = [
    { label: tr('產品類型', 'Product Type'), value: info.productType },
    { label: tr('硬體平台', 'Platform'), value: `${chip.label} · ${chip.architecture}` },
    { label: tr('硬體加密加速', 'Hardware Crypto'), value: chip.hwCrypto },
    { label: tr('主金鑰儲存', 'Key Storage'), value: chip.keyStorage },
    { label: tr('韌體版本', 'Firmware Version'), value: info.version },
    { label: tr('序列編號', 'Serial Number'), value: info.serial ? String(info.serial) : '—' },
    { label: tr('介面外形', 'Form Factor'), value: info.formFactor === 'N/A' ? '—' : info.formFactor },
    { label: tr('目前通訊通道', 'Transport'), value: ccidChannel },
    { label: tr('讀卡機識別碼', 'Reader ID'), value: info.reader, mono: true },
  ];

  const matrixItems: { id: NavId; label: string; channel: string; help: string }[] = [
    { id: 'passkeys', label: 'FIDO2 / Passkeys', channel: 'USB HID (CTAP2)', help: tr('無密碼通行金鑰，用於 Google / GitHub 等網站安全登入。', 'Passwordless passkeys for secure sign-in on Google, GitHub, and other sites.') },
    { id: 'oath', label: 'OATH (TOTP / HOTP)', channel: ccidChannel, help: tr('硬體版 6/8 碼動態驗證碼（類似 Google Authenticator）。', 'Hardware-backed 6/8-digit 2FA codes (like Google Authenticator).') },
    { id: 'hsm', label: 'Pico HSM', channel: ccidChannel, help: tr('硬體安全模組，用於保管私鑰與執行簽章／解密。', 'Hardware Security Module for storing private keys and signing/decrypting.') },
    { id: 'piv', label: 'PIV Smart Card', channel: ccidChannel, help: tr('企業與系統常用智慧卡標準，可存憑證供 SSH / VPN / 登入使用。', 'Smart card standard for certificates used in SSH, VPN, and system login.') },
    { id: 'openpgp', label: 'OpenPGP Card', channel: ccidChannel, help: tr('用於 GPG 簽章、加密郵件與 Git commit 簽名。', 'Used for GPG signing, email encryption, and Git commit signing.') },
    { id: 'phy', label: 'Pico Rescue / PHY', channel: ccidChannel, help: tr('修改裝置硬體參數（USB VID/PID、LED 腳位、按鍵逾時等）。', 'Configure hardware parameters (USB VID/PID, LED pin, touch timeout).') },
    { id: 'secureboot', label: 'Secure Boot', channel: ccidChannel, help: tr('硬體安全啟動，防止裝置被刷入未經簽名的惡意韌體。', 'Hardware secure boot to prevent unsigned firmware from running.') },
    { id: 'audit', label: tr('安全稽核', 'Security Audit'), channel: tr('本機唯讀', 'Read-only'), help: tr('檢查裝置目前的安全設定狀態並匯出 JSON 報告。', 'Inspect device security status and export a JSON report.') },
  ];

  return (
    <div className="space-y-8">
      {/* Clean Hero */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
            {info.hasHsm ? (
              <Shield className="h-5 w-5" strokeWidth={1.7} />
            ) : (
              <KeyRound className="h-5 w-5" strokeWidth={1.7} />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              {info.productType}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)]">
              <span className="font-mono">{chip.id}</span>
              <span className="opacity-40">·</span>
              <span className="font-mono">v{info.version}</span>
              <span className="opacity-40">·</span>
              <span>{ccidChannel}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {info.hasOath && (
            <Button size="sm" onClick={() => onJumpToTab('oath')}>
              {tr('開啟 OATH', 'Open OATH')}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
          {info.hasHsm && (
            <Button size="sm" onClick={() => onJumpToTab('hsm')}>
              {tr('管理 HSM', 'Manage HSM')}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
          {info.hasRescue && (
            <Button variant="secondary" size="sm" onClick={() => onJumpToTab('phy')}>
              {tr('硬體配置', 'PHY Config')}
            </Button>
          )}
        </div>
      </div>

      {/* HSM Summary Bar */}
      {info.hasHsm && hsmDetails && (
        <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)] sm:grid-cols-4">
          <div className="p-4">
            <div className="text-[11px] text-[var(--text-muted)]">{tr('HSM 狀態', 'HSM Status')}</div>
            <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <StatusDot tone={hsmDetails.initialized ? 'success' : 'warning'} />
              {hsmDetails.initialized ? tr('已初始化', 'Initialized') : tr('未初始化', 'Uninitialized')}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--text-muted)]">User PIN</div>
            <div className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
              {hsmDetails.userPin.state === 'blocked'
                ? tr('已鎖定', 'Blocked')
                : hsmDetails.userPin.retriesRemaining != null
                  ? tr(`剩餘 ${hsmDetails.userPin.retriesRemaining} 次`, `${hsmDetails.userPin.retriesRemaining} retries left`)
                  : hsmDetails.userPin.state}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--text-muted)]">{tr('儲存物件', 'Objects')}</div>
            <div className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {tr(`${hsmDetails.objects.length} 項`, `${hsmDetails.objects.length} items`)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--text-muted)]">{tr('DKEK 備份域', 'DKEK Domain')}</div>
            <div className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {hsmDetails.dkek.available
                ? tr(
                    `${hsmDetails.dkek.totalShares - hsmDetails.dkek.missingShares}/${hsmDetails.dkek.totalShares} 份`,
                    `${hsmDetails.dkek.totalShares - hsmDetails.dkek.missingShares}/${hsmDetails.dkek.totalShares} shares`,
                  )
                : tr('未啟用', 'Disabled')}
            </div>
          </div>
        </Surface>
      )}

      {/* Feature Support Matrix */}
      <section className="space-y-2.5">
        <SectionTitle>{tr('功能支援總表', 'Feature Support')}</SectionTitle>
        <Surface className="overflow-hidden">
          {/* Wide view: 4-column table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--divider)] bg-[var(--bg-input)] text-[11px] text-[var(--text-muted)]">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">{tr('功能模組', 'Module')}</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">{tr('通訊通道', 'Transport')}</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">{tr('狀態', 'Status')}</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">{tr('說明', 'Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {matrixItems.map((item) => {
                  const avail = getFeatureAvailability(item.id, info, lang);
                  const limited = avail.enabled && Boolean(avail.shortTag);
                  return (
                    <tr
                      key={item.id}
                      onClick={() => avail.enabled && onJumpToTab(item.id)}
                      className={`transition ${
                        avail.enabled
                          ? 'cursor-pointer hover:bg-[var(--bg-surface-hover)]'
                          : 'opacity-55'
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-[var(--text-primary)]">
                        <span className="inline-flex items-center">
                          {item.label}
                          <HelpTip text={item.help} />
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                        {item.channel}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                            limited
                              ? 'text-amber-500'
                              : avail.enabled
                                ? 'text-emerald-600'
                                : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <StatusDot
                            tone={limited ? 'warning' : avail.enabled ? 'success' : 'neutral'}
                          />
                          {limited ? avail.shortTag : avail.enabled ? tr('可用', 'Ready') : avail.shortTag ?? tr('不支援', 'N/A')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-[var(--text-secondary)]">
                        {limited ? avail.reason : avail.enabled ? tr('點擊管理', 'Click to manage') : avail.reason}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Narrow view: compact stacked rows (no horizontal clipping) */}
          <div className="divide-y divide-[var(--divider)] md:hidden">
            {matrixItems.map((item) => {
              const avail = getFeatureAvailability(item.id, info, lang);
              const limited = avail.enabled && Boolean(avail.shortTag);
              return (
                <div
                  key={item.id}
                  onClick={() => avail.enabled && onJumpToTab(item.id)}
                  className={`space-y-1.5 px-4 py-3 text-xs transition ${
                    avail.enabled
                      ? 'cursor-pointer hover:bg-[var(--bg-surface-hover)]'
                      : 'opacity-55'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center font-medium text-[var(--text-primary)]">
                      {item.label}
                      <HelpTip text={item.help} />
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium ${
                        limited
                          ? 'text-amber-500'
                          : avail.enabled
                            ? 'text-emerald-600'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <StatusDot
                        tone={limited ? 'warning' : avail.enabled ? 'success' : 'neutral'}
                      />
                      {limited ? avail.shortTag : avail.enabled ? tr('可用', 'Ready') : avail.shortTag ?? tr('不支援', 'N/A')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                    <span className="font-mono">{item.channel}</span>
                    <span className="opacity-40">·</span>
                    <span className="text-[var(--text-secondary)]">
                      {limited ? avail.reason : avail.enabled ? tr('點擊管理', 'Click to manage') : avail.reason}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </Surface>
      </section>

      {/* Hardware & Chip Security Specifications */}
      <section className="space-y-2.5">
        <SectionTitle>{tr('硬體規格', 'Hardware Specs')}</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          {specs.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-6 px-5 py-3 text-xs"
            >
              <span className="shrink-0 text-[var(--text-muted)]">{row.label}</span>
              <span
                className={`truncate text-right ${
                  row.mono
                    ? 'font-mono text-[11px] text-[var(--text-muted)]'
                    : 'font-medium tabular-nums text-[var(--text-primary)]'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </Surface>
      </section>
    </div>
  );
}
