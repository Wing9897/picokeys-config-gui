import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import type { SecureBootStatus } from '../types';
import { Button, HelpTip, StatusDot, Surface, TextInput } from './ui';

interface SecureBootPanelProps {
  platform: string;
  hasRescue: boolean;
  status: SecureBootStatus | null;
  loading: boolean;
  busy: boolean;
  onRefresh: () => void;
  onEnable: (lock: boolean) => Promise<boolean>;
}

export function SecureBootPanel({
  platform,
  hasRescue,
  status,
  loading,
  busy,
  onRefresh,
  onEnable,
}: SecureBootPanelProps) {
  const { tr } = useI18n();
  const [enableConfirm, setEnableConfirm] = useState('');
  const [lockConfirm, setLockConfirm] = useState('');

  if (!hasRescue) {
    return (
      <Surface className="p-10 text-center text-xs text-[var(--text-muted)]">
        此裝置不支援 Pico Rescue 介面，無法管理安全啟動。
      </Surface>
    );
  }

  const isRp2350 = platform.toUpperCase().includes('RP2350');

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
            {tr('RP2350 安全啟動', 'RP2350 Secure Boot')}
            <HelpTip text={tr('透過晶片內建硬體熔絲強制驗證韌體數位簽名，防止裝置被植入惡意韌體（僅 RP2350 支援一鍵操作）。', 'Enforces firmware signature verification via hardware fuses to prevent unsigned firmware (RP2350 only).')} />
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {tr('僅支援 RP2350 · 目前平台 ', 'RP2350 only · Current platform ')}
            <span className="font-mono font-medium text-[var(--text-secondary)]">{platform}</span>
            {!isRp2350 && <span className="text-amber-500"> · {tr('不支援', 'Unsupported')}</span>}
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={onRefresh} disabled={loading || busy}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {tr('重新查詢', 'Refresh')}
        </Button>
      </div>

      <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)]">
        <div className="p-4">
          <div className="text-[11px] text-[var(--text-muted)]">
            {tr('韌體簽名校驗', 'Signature Verification')}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <StatusDot
              tone={
                !status || status.unknown ? 'warning' : status.enabled ? 'success' : 'neutral'
              }
            />
            {!status || status.unknown
              ? `未知 · 盲操作模式 (SW=${status?.sw ?? 'N/A'})`
              : status.enabled
                ? '已開啟'
                : '未開啟'}
          </div>
        </div>
        <div className="p-4">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            {tr('硬體 OTP 鎖定', 'Hardware OTP Lock')}
            <HelpTip text={tr('One-Time Programmable（單次可程式化記憶體）。一旦永久鎖定，無法再透過除錯介面讀取金鑰或改寫設定。', 'One-Time Programmable memory. Once locked, debug access and OTP writes are permanently disabled.')} />
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <StatusDot
              tone={
                !status || status.unknown ? 'warning' : status.locked ? 'danger' : 'success'
              }
            />
            {!status || status.unknown
              ? '未知'
              : status.locked
                ? '已永久鎖定 (唯讀)'
                : '未鎖定 (可寫入)'}
          </div>
        </div>
      </Surface>

      {status && !status.unknown && status.locked ? (
        <Surface className="p-8 text-center text-xs text-[var(--text-muted)]">
          裝置已處於永久鎖定狀態，無法再修改安全啟動設定。
        </Surface>
      ) : (
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="p-5">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              1. 開啟韌體簽名校驗
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              不可逆熔絲。開機僅允許已簽名韌體，OTP 仍可寫入。
            </p>
            <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
              <TextInput
                mono
                value={enableConfirm}
                onChange={(e) => setEnableConfirm(e.target.value)}
                placeholder='輸入 "ENABLE" 確認'
              />
              <Button
                variant="warning"
                disabled={
                  busy ||
                  enableConfirm !== 'ENABLE' ||
                  (status ? !status.unknown && status.enabled : false)
                }
                onClick={async () => {
                  if (await onEnable(false)) setEnableConfirm('');
                }}
              >
                開啟簽名校驗
              </Button>
            </div>
          </div>

          <div className="p-5">
            <h3 className="text-xs font-semibold text-rose-500">2. 永久鎖定硬體 (LOCK)</h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              不可逆。停用硬體除錯介面並將 OTP 設為永久唯讀。
            </p>
            <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
              <TextInput
                mono
                value={lockConfirm}
                onChange={(e) => setLockConfirm(e.target.value)}
                placeholder='輸入 "LOCK" 確認'
              />
              <Button
                variant="danger"
                disabled={busy || lockConfirm !== 'LOCK'}
                onClick={async () => {
                  if (await onEnable(true)) setLockConfirm('');
                }}
              >
                永久鎖定硬體
              </Button>
            </div>
          </div>
        </Surface>
      )}
    </div>
  );
}
