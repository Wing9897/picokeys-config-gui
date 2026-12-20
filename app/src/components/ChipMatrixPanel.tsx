import { Check, Minus, TriangleAlert } from 'lucide-react';
import { CHIP_PROFILES, getChipProfile, type ChipProfile } from '../capabilities';
import type { DeviceInfo } from '../types';
import { SectionTitle, Surface } from './ui';

interface ChipMatrixPanelProps {
  deviceInfo: DeviceInfo | null;
}

const MATRIX_CHIPS: ChipProfile['id'][] = ['RP2350', 'ESP32-S3', 'ESP32-S2', 'RP2040'];

type CellStatus = 'yes' | 'partial' | 'no';

interface MatrixCell {
  status: CellStatus;
  label: string;
}

interface MatrixRow {
  group: 'hard' | 'sec' | 'fw';
  feature: string;
  note?: string;
  values: Record<'RP2350' | 'ESP32-S3' | 'ESP32-S2' | 'RP2040', MatrixCell>;
}

const ROWS: MatrixRow[] = [
  // 硬體防護
  {
    group: 'sec',
    feature: 'Secure Boot（本工具一鍵啟用）',
    note: '透過 Pico Rescue 介面',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'partial', label: '需 eFuse' },
      'ESP32-S2': { status: 'partial', label: '需 eFuse' },
      RP2040: { status: 'no', label: '不支援' },
    },
  },
  {
    group: 'sec',
    feature: '硬體 Secure Lock / OTP 唯讀',
    values: {
      RP2350: { status: 'yes', label: 'OTP 鎖定' },
      'ESP32-S3': { status: 'partial', label: 'eFuse' },
      'ESP32-S2': { status: 'partial', label: 'eFuse' },
      RP2040: { status: 'no', label: '無硬體鎖' },
    },
  },
  {
    group: 'sec',
    feature: '主金鑰防實體讀取',
    values: {
      RP2350: { status: 'yes', label: 'OTP + ECC' },
      'ESP32-S3': { status: 'yes', label: 'eFuse' },
      'ESP32-S2': { status: 'yes', label: 'eFuse' },
      RP2040: { status: 'no', label: '明文 Flash' },
    },
  },
  {
    group: 'sec',
    feature: '硬體加密加速',
    values: {
      RP2350: { status: 'yes', label: 'SHA-256' },
      'ESP32-S3': { status: 'yes', label: 'AES / SHA / ECC' },
      'ESP32-S2': { status: 'yes', label: 'AES / SHA / ECC' },
      RP2040: { status: 'no', label: '純軟體' },
    },
  },
  // 韌體模組
  {
    group: 'fw',
    feature: 'Pico FIDO（Passkeys / U2F）',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'yes', label: '支援' },
      'ESP32-S2': { status: 'yes', label: '支援' },
      RP2040: { status: 'yes', label: '支援' },
    },
  },
  {
    group: 'fw',
    feature: 'OATH（TOTP / HOTP 驗證器）',
    note: '內建於 Pico FIDO',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'yes', label: '支援' },
      'ESP32-S2': { status: 'yes', label: '支援' },
      RP2040: { status: 'yes', label: '支援' },
    },
  },
  {
    group: 'fw',
    feature: 'Pico HSM（SmartCard-HSM）',
    note: '需刷入 pico-hsm 韌體',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'yes', label: '支援' },
      'ESP32-S2': { status: 'yes', label: '支援' },
      RP2040: { status: 'yes', label: '支援' },
    },
  },
  {
    group: 'fw',
    feature: 'PIV / OpenPGP',
    note: '依所刷韌體是否包含對應 Applet',
    values: {
      RP2350: { status: 'yes', label: '依韌體' },
      'ESP32-S3': { status: 'yes', label: '依韌體' },
      'ESP32-S2': { status: 'yes', label: '依韌體' },
      RP2040: { status: 'yes', label: '依韌體' },
    },
  },
  {
    group: 'fw',
    feature: 'PHY 硬體配置（VID/PID / LED）',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'yes', label: '支援' },
      'ESP32-S2': { status: 'yes', label: '支援' },
      RP2040: { status: 'yes', label: '支援' },
    },
  },
  {
    group: 'fw',
    feature: 'WebCCID（WinUSB 直連）',
    note: '可繞過 Windows WUDF 異常',
    values: {
      RP2350: { status: 'yes', label: '支援' },
      'ESP32-S3': { status: 'yes', label: '支援' },
      'ESP32-S2': { status: 'yes', label: '支援' },
      RP2040: { status: 'yes', label: '支援' },
    },
  },
  {
    group: 'fw',
    feature: '刷機方式',
    values: {
      RP2350: { status: 'yes', label: 'UF2 拖曳' },
      'ESP32-S3': { status: 'partial', label: 'Web / esptool' },
      'ESP32-S2': { status: 'partial', label: 'Web / esptool' },
      RP2040: { status: 'yes', label: 'UF2 拖曳' },
    },
  },
];

function StatusCell({ cell }: { cell: MatrixCell }) {
  if (cell.status === 'yes') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600">
        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
        {cell.label}
      </span>
    );
  }
  if (cell.status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-600">
        <TriangleAlert className="h-3 w-3 shrink-0" strokeWidth={2.2} />
        {cell.label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] opacity-70">
      <Minus className="h-3.5 w-3.5 shrink-0" />
      {cell.label}
    </span>
  );
}

export function ChipMatrixPanel({ deviceInfo }: ChipMatrixPanelProps) {
  const currentChip = deviceInfo ? getChipProfile(deviceInfo.platform).id : null;
  const secRows = ROWS.filter((r) => r.group === 'sec');
  const fwRows = ROWS.filter((r) => r.group === 'fw');

  const renderTable = (rows: MatrixRow[]) => (
    <Surface className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="border-b border-[var(--divider)] bg-[var(--bg-input)] text-[11px] text-[var(--text-muted)]">
            <tr>
              <th className="w-56 px-4 py-3 font-medium">功能項目</th>
              {MATRIX_CHIPS.map((chipId) => {
                const isCurrent = chipId === currentChip;
                return (
                  <th
                    key={chipId}
                    className={`px-3 py-3 font-semibold ${
                      isCurrent ? 'bg-[var(--bg-pill)] text-[var(--text-primary)]' : ''
                    }`}
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono">{chipId}</span>
                      {isCurrent && (
                        <span className="w-fit rounded bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--btn-primary-text)]">
                          目前裝置
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--divider)]">
            {rows.map((row) => (
              <tr key={row.feature} className="transition hover:bg-[var(--bg-surface-hover)]">
                <td className="px-4 py-3">
                  <div className="font-medium text-[var(--text-primary)]">{row.feature}</div>
                  {row.note && (
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">{row.note}</div>
                  )}
                </td>
                {MATRIX_CHIPS.map((chipId) => {
                  const isCurrent = chipId === currentChip;
                  return (
                    <td
                      key={chipId}
                      className={`px-3 py-3 ${isCurrent ? 'bg-[var(--bg-pill)]/50' : ''}`}
                    >
                      <StatusCell
                        cell={row.values[chipId as 'RP2350' | 'ESP32-S3' | 'ESP32-S2' | 'RP2040']}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Surface>
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
          Pico Key 晶片功能支援總表
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          比較目前所有常見支援晶片在硬體安全、加密加速與韌體模組上的差異。
          {currentChip && currentChip !== 'UNKNOWN' && (
            <>
              {' '}
              目前連接裝置為{' '}
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {currentChip}
              </span>
              ，已以高亮欄位標示。
            </>
          )}
        </p>
      </div>

      {/* Quick chip summary cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MATRIX_CHIPS.map((chipId) => {
          const profile = CHIP_PROFILES[chipId];
          const isCurrent = chipId === currentChip;
          return (
            <Surface
              key={chipId}
              className={`p-4 ${isCurrent ? 'ring-1 ring-[var(--text-primary)]/40' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {profile.label}
                </span>
                {isCurrent ? (
                  <span className="rounded bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--btn-primary-text)]">
                    目前裝置
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {profile.architecture}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {profile.secureBootSummary}
              </p>
            </Surface>
          );
        })}
      </div>

      <section className="space-y-2.5">
        <SectionTitle>硬體安全與加密能力</SectionTitle>
        {renderTable(secRows)}
      </section>

      <section className="space-y-2.5">
        <SectionTitle>韌體模組與系統相容性</SectionTitle>
        {renderTable(fwRows)}
      </section>

      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
        備註：選購或正式長期使用建議優先選擇 <strong className="text-[var(--text-secondary)]">RP2350 (Pico 2)</strong> 或{' '}
        <strong className="text-[var(--text-secondary)]">ESP32-S2 / ESP32-S3</strong>（具備硬體金鑰保護與加密加速）；
        <strong className="text-[var(--text-secondary)]">RP2040</strong> 僅建議用於開發測試。
      </p>
    </div>
  );
}
