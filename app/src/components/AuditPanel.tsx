import { Download, ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';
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
  const isWebCcid = info.reader.startsWith('webccid::');
  const isRp2350 = info.platform.toUpperCase().includes('RP2350');

  const checks = useMemo<AuditCheck[]>(() => {
    const list: AuditCheck[] = [];

    list.push({
      title: '通訊通道健康度',
      tone: 'success',
      detail: isWebCcid
        ? '透過 WebCCID (WinUSB) 直連成功，已繞過 Windows WUDF 驅動相容性風險。'
        : '透過系統 PC/SC 智慧卡服務連線正常。',
    });

    list.push({
      title: '韌體版本狀態',
      tone: info.version !== 'N/A' ? 'success' : 'warning',
      detail: `目前偵測版本：${info.version}（${info.platform}）`,
    });

    if (isRp2350) {
      list.push({
        title: 'RP2350 Secure Boot',
        tone: secureBoot?.enabled ? 'success' : 'warning',
        detail: !secureBoot || secureBoot.unknown
          ? '無法確認狀態（韌體可能為舊版盲操作模式）。'
          : secureBoot.enabled
            ? secureBoot.locked
              ? '已開啟簽名校驗並永久鎖定硬體。'
              : '已開啟簽名校驗，尚未執行永久鎖定。'
            : '尚未開啟韌體簽名校驗。',
      });
    } else {
      list.push({
        title: '硬體 Secure Boot',
        tone: 'neutral',
        detail: `${info.platform} 不支援 RP2350 熔絲型 Secure Boot 一鍵鎖定。`,
      });
    }

    if (info.hasHsm && hsmDetails) {
      list.push({
        title: 'Pico HSM 初始化與 PIN',
        tone:
          !hsmDetails.initialized || hsmDetails.userPin.state === 'blocked'
            ? 'warning'
            : 'success',
        detail: !hsmDetails.initialized
          ? 'HSM 尚未初始化，請先設定 SO-PIN 與 User PIN。'
          : hsmDetails.userPin.state === 'blocked'
            ? 'User PIN 已被鎖定，請使用 SO-PIN 解鎖。'
            : `已初始化，共儲存 ${hsmDetails.objects.length} 個金鑰/憑證物件。`,
      });
    }

    list.push({
      title: '私鑰備份安全原則',
      tone: 'neutral',
      detail:
        '硬體安全金鑰（Passkeys / PIV / OpenPGP）不允許匯出私鑰；本頁提供裝置規格與稽核報告的 JSON 備份。',
    });

    return list;
  }, [hsmDetails, info, isRp2350, isWebCcid, secureBoot]);

  const handleExportJson = () => {
    const report = {
      exportedAt: new Date().toISOString(),
      tool: 'boku_no_key v0.2.0',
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
    a.download = `boku_no_key_audit_${info.serial ?? info.platform}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            安全稽核、Attestation 與報告備份
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            針對目前連線裝置執行唯讀健康檢查，並可匯出 JSON 稽核與規格備份。
          </p>
        </div>

        <Button size="sm" onClick={handleExportJson}>
          <Download className="h-3.5 w-3.5" />
          匯出 JSON 報告
        </Button>
      </div>

      <section className="space-y-2.5">
        <SectionTitle>稽核檢查項目</SectionTitle>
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
        <SectionTitle>Attestation 與裝置識別</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">裝置類型</span>
            <span className="font-medium text-[var(--text-primary)]">{info.productType}</span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">序號</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.serial ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">HSM Attestation 憑證 (EF.C.DevAut)</span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {hsmDetails?.objects.some((o) => o.fileId === '2F02')
                ? '已偵測 (0x2F02)'
                : info.hasHsm
                  ? '未偵測到 0x2F02'
                  : '非 HSM 韌體'}
            </span>
          </div>
        </Surface>
      </section>
    </div>
  );
}
