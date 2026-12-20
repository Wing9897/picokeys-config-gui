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
        <h2 className="text-sm font-semibold text-rose-500">Pico FIDO 恢復出廠設定</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          將永久抹除 FIDO2 / Passkeys、U2F、OpenPGP / PIV 私鑰與憑證，以及 OATH 動態口令種子。
        </p>
      </div>

      <Surface className="divide-y divide-[var(--divider)] border-rose-500/30">
        <div className="space-y-2 p-5 text-xs text-[var(--text-secondary)]">
          <div className="font-semibold text-[var(--text-primary)]">操作步驟</div>
          <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
            <li>先重新插拔裝置，確保上電時間在 10 秒以內。</li>
            <li>
              在下方輸入 <span className="font-mono font-semibold text-rose-500">RESET</span>{' '}
              並點擊執行。
            </li>
            <li>系統會自動建立全新 PC/SC 連線；見 LED 閃爍時按下裝置實體確認鍵。</li>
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
