import { useState } from 'react';
import { useI18n } from '../i18n';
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
  const { tr } = useI18n();
  const [confirmText, setConfirmText] = useState('');

  if (!hasFido) {
    return (
      <Surface className="p-8">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {tr('此裝置未啟用 FIDO 重置介面', 'FIDO Reset Unavailable')}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
          {hasHsm
            ? tr('若需清空並重新初始化 Pico HSM，請前往「HSM → 進階與初始化」。', 'To wipe and re-initialize Pico HSM, go to HSM → Advanced & Init.')
            : tr('目前裝置不支援 FIDO Management 重置指令。', 'This device does not support FIDO Management reset.')}
        </p>
        {hasHsm && (
          <Button size="sm" onClick={onGoToHsm} className="mt-4">
            {tr('前往 HSM 管理', 'Go to HSM')}
          </Button>
        )}
      </Surface>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-rose-500">
          {tr('FIDO 出廠重置', 'FIDO Factory Reset')}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          {tr(
            '永久抹除 Passkeys、U2F、OpenPGP / PIV 金鑰與 OATH 種子。',
            'Permanently erases Passkeys, U2F, OpenPGP / PIV keys, and OATH secrets.',
          )}
        </p>
      </div>

      <Surface className="divide-y divide-[var(--divider)] border-rose-500/30">
        <div className="space-y-2 p-5 text-xs text-[var(--text-secondary)]">
          <div className="font-semibold text-[var(--text-primary)]">{tr('操作步驟', 'Steps')}</div>
          <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
            <li>{tr('重插裝置，於通電 10 秒內執行。', 'Replug the device and execute within 10 seconds.')}</li>
            <li>
              {tr('輸入 ', 'Type ')}
              <span className="font-mono font-semibold text-rose-500">RESET</span>{' '}
              {tr('後點擊執行。', 'and click Reset.')}
            </li>
            <li>{tr('LED 閃爍時按下裝置實體確認鍵。', 'Press the device button when the LED blinks.')}</li>
          </ol>
        </div>

        <div className="flex flex-col gap-2.5 p-5 sm:flex-row">
          <TextInput
            mono
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={tr('輸入 "RESET" 以啟用重置按鈕', 'Type "RESET" to confirm')}
          />
          <Button
            variant="danger"
            disabled={busy || confirmText !== 'RESET'}
            onClick={async () => {
              if (await onFidoReset()) setConfirmText('');
            }}
          >
            {tr('執行出廠重置', 'Factory Reset')}
          </Button>
        </div>
      </Surface>
    </div>
  );
}
