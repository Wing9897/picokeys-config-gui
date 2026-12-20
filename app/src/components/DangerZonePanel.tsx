import { useState } from 'react';
import { Button, Surface, TextInput } from './ui';

interface DangerZonePanelProps {
  hasFido: boolean;
  hasHsm: boolean;
  busy: boolean;
  onFidoReset: () => Promise<boolean>;
  onGoToHsm: () => void;
}

export function DangerZonePanel({
  hasFido,
  hasHsm,
  busy,
  onFidoReset,
  onGoToHsm,
}: DangerZonePanelProps) {
  const [confirmText, setConfirmText] = useState('');

  if (!hasFido) {
    return (
      <Surface className="p-8">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          此裝置未啟用 FIDO 重置介面
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
          {hasHsm
            ? '若需清空並重新初始化 Pico HSM，請前往「HSM → 進階與初始化」。'
            : '目前裝置不支援 FIDO Management 重置指令。'}
        </p>
        {hasHsm && (
          <Button size="sm" onClick={onGoToHsm} className="mt-4">
            前往 HSM 管理
          </Button>
        )}
      </Surface>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-rose-500">FIDO 出廠重置</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          永久抹除 Passkeys、U2F、OpenPGP / PIV 金鑰與 OATH 種子。
        </p>
      </div>

      <Surface className="divide-y divide-[var(--divider)] border-rose-500/30">
        <div className="space-y-2 p-5 text-xs text-[var(--text-secondary)]">
          <div className="font-semibold text-[var(--text-primary)]">操作步驟</div>
          <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
            <li>重插裝置，於通電 10 秒內執行。</li>
            <li>
              輸入 <span className="font-mono font-semibold text-rose-500">RESET</span> 後點擊執行。
            </li>
            <li>LED 閃爍時按下裝置實體確認鍵。</li>
          </ol>
        </div>

        <div className="flex flex-col gap-2.5 p-5 sm:flex-row">
          <TextInput
            mono
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder='輸入 "RESET" 以啟用重置按鈕'
          />
          <Button
            variant="danger"
            disabled={busy || confirmText !== 'RESET'}
            onClick={async () => {
              if (await onFidoReset()) setConfirmText('');
            }}
          >
            執行出廠重置
          </Button>
        </div>
      </Surface>
    </div>
  );
}
