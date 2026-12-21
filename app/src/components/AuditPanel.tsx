import { Download, ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useI18n } from '../i18n';
import type { DeviceInfo, HsmDetails, SecureBootStatus } from '../types';
import { Button, SectionTitle, StatusDot, Surface } from './ui';

interface AuditPanelProps {
  info: DeviceInfo;
  hsmDetails: HsmDetails | null;
  secureBoot: SecureBootStatus | null;
}

interface AuditCheck {
  title: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  detail: string;
}

export function AuditPanel({ info, hsmDetails, secureBoot }: AuditPanelProps) {
  const { tr } = useI18n();
  const isWebCcid = info.reader.startsWith('webccid::');
  const isRp2350 = info.platform.toUpperCase().includes('RP2350');

  const checks = useMemo<AuditCheck[]>(() => {
    const list: AuditCheck[] = [];

    list.push({
      title: tr('通訊通道', 'Transport'),
      tone: 'success',
      detail: isWebCcid
        ? tr('WebCCID (WinUSB) 直連正常。', 'Connected via WebCCID (WinUSB).')
        : tr('PC/SC 智慧卡連線正常。', 'Connected via PC/SC smart card service.'),
    });

    list.push({
      title: tr('韌體版本', 'Firmware Version'),
      tone: info.version !== 'N/A' ? 'success' : 'warning',
      detail: `${info.version} (${info.platform})`,
    });

    if (isRp2350) {
      list.push({
        title: tr('RP2350 安全啟動', 'RP2350 Secure Boot'),
        tone: secureBoot?.enabled ? 'success' : 'warning',
        detail: !secureBoot || secureBoot.unknown
          ? tr('狀態未知（舊版韌體或盲操作模式）。', 'Unknown (older firmware or blind mode).')
          : secureBoot.enabled
            ? secureBoot.locked
              ? tr('已開啟簽名校驗並永久鎖定。', 'Signature check enabled and permanently locked.')
              : tr('已開啟簽名校驗，尚未鎖定。', 'Signature check enabled, not yet locked.')
            : tr('尚未開啟韌體簽名校驗。', 'Signature verification is not enabled.'),
      });
    } else {
      list.push({
        title: tr('硬體安全啟動', 'Hardware Secure Boot'),
        tone: 'neutral',
        detail: tr(`${info.platform} 不支援 RP2350 熔絲型一鍵鎖定。`, `${info.platform} does not support RP2350 one-click Rescue Secure Boot.`),
      });
    }

    if (info.hasHsm && hsmDetails) {
      list.push({
        title: tr('HSM 狀態', 'HSM Status'),
        tone:
          !hsmDetails.initialized || hsmDetails.userPin.state === 'blocked'
            ? 'warning'
            : 'success',
        detail: !hsmDetails.initialized
          ? tr('尚未初始化，請設定 SO-PIN 與 User PIN。', 'Not initialized yet. Configure SO-PIN and User PIN.')
          : hsmDetails.userPin.state === 'blocked'
            ? tr('User PIN 已鎖定，請以 SO-PIN 解鎖。', 'User PIN is blocked. Unblock with SO-PIN.')
            : tr(`已初始化 · ${hsmDetails.objects.length} 個物件。`, `Initialized · ${hsmDetails.objects.length} objects.`),
      });
    }

    list.push({
      title: tr('私鑰保護', 'Private Key Policy'),
      tone: 'neutral',
      detail: tr(
        'Passkeys / PIV / OpenPGP 私鑰不可匯出；本頁僅匯出規格與稽核 JSON。',
        'Passkeys / PIV / OpenPGP private keys cannot be exported; this page only exports JSON audit metadata.',
      ),
    });

    return list;
  }, [hsmDetails, info, isRp2350, isWebCcid, secureBoot, tr]);

  const handleExportJson = () => {
    const report = {
      exportedAt: new Date().toISOString(),
      tool: 'picokeys-config-gui v0.2.0',
      device: info,
      secureBoot,
      hsmSummary: hsmDetails
        ? {
            version: hsmDetails.version,
            initialized: hsmDetails.initialized,
            objectCount: hsmDetails.objects.length,
            dkekAvailable: hsmDetails.dkek.available,
          }
        : null,
      auditChecks: checks,
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `picokeys_audit_${info.serial ?? info.platform}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            {tr('安全稽核與備份報告', 'Security Audit & Report')}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {tr('唯讀健康檢查，可匯出 JSON 報告。', 'Read-only health checks with JSON report export.')}
          </p>
        </div>

        <Button size="sm" onClick={handleExportJson}>
          <Download className="h-3.5 w-3.5" />
          {tr('匯出 JSON', 'Export JSON')}
        </Button>
      </div>

      <section className="space-y-2.5">
        <SectionTitle>{tr('稽核檢查項目', 'Audit Checks')}</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          {checks.map((item) => (
            <div key={item.title} className="px-5 py-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                <StatusDot tone={item.tone} />
                {item.title}
              </div>
              <p className="mt-1 pl-3.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                {item.detail}
              </p>
            </div>
          ))}
        </Surface>
      </section>

      <section className="space-y-2.5">
        <SectionTitle>{tr('Attestation 與裝置識別', 'Attestation & Identity')}</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">{tr('裝置類型', 'Device Type')}</span>
            <span className="font-medium text-[var(--text-primary)]">{info.productType}</span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">{tr('序號', 'Serial Number')}</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.serial ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">{tr('HSM Attestation 憑證 (EF.C.DevAut)', 'HSM Attestation Cert (EF.C.DevAut)')}</span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {hsmDetails?.objects.some((o) => o.fileId === '2F02')
                ? tr('已偵測 (0x2F02)', 'Detected (0x2F02)')
                : info.hasHsm
                  ? tr('未偵測到 0x2F02', '0x2F02 not found')
                  : tr('非 HSM 韌體', 'Not HSM firmware')}
            </span>
          </div>
        </Surface>
      </section>
    </div>
  );
}
