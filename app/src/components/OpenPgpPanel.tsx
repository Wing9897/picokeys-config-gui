import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { OpenPgpInfo } from '../types';
import { Button, HelpTip, SectionTitle, SelectInput, StatusDot, Surface, TextArea, TextInput } from './ui';

interface OpenPgpPanelProps {
  hasOpenpgp: boolean;
  busy: boolean;
  onGetInfo: () => Promise<OpenPgpInfo | null>;
  onVerifyPin: (isAdmin: boolean, pin: string) => Promise<boolean>;
  onChangePin: (isAdmin: boolean, oldPin: string, newPin: string) => Promise<boolean>;
  onGenerateKeypair: (adminPin: string, slot: string) => Promise<string | null>;
  onUpdateMetadata: (
    adminPin: string,
    name: string | null,
    language: string | null,
    url: string | null,
  ) => Promise<boolean>;
}

export function OpenPgpPanel({
  hasOpenpgp,
  busy,
  onGetInfo,
  onVerifyPin,
  onChangePin,
  onGenerateKeypair,
  onUpdateMetadata,
}: OpenPgpPanelProps) {
  const { tr } = useI18n();
  const [info, setInfo] = useState<OpenPgpInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const [pin, setPin] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [slot, setSlot] = useState('Sign');
  const [pubKeyHex, setPubKeyHex] = useState<string | null>(null);
  const [metaName, setMetaName] = useState('');
  const [metaLang, setMetaLang] = useState('');
  const [metaUrl, setMetaUrl] = useState('');

  const load = useCallback(async () => {
    if (!hasOpenpgp) return;
    setLoading(true);
    try {
      setInfo(await onGetInfo());
    } finally {
      setLoading(false);
    }
  }, [hasOpenpgp, onGetInfo]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
            OpenPGP Card
            <HelpTip text={tr('相容 GnuPG 的智慧卡介面，可將私鑰鎖在硬體中用於 Git 簽名、檔案簽章與郵件加密。', 'GnuPG-compatible smart card interface for Git commit signing and email encryption.')} />
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {tr('檢視 OpenPGP 持卡人資訊、金鑰指紋槽位與 PW1 / PW3 管理', 'Inspect cardholder metadata, key fingerprints, and manage PW1 / PW3.')}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={load}
          disabled={loading || busy || !hasOpenpgp}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {tr('重新整理', 'Refresh')}
        </Button>
      </div>

      {!hasOpenpgp ? (
        <Surface className="p-10 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            目前韌體未包含 OpenPGP 模組
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            你目前連接的韌體未啟用 OpenPGP Applet（AID: D27600012401）。
          </p>
        </Surface>
      ) : (
        info && (
          <div className="space-y-6">
            <Surface className="grid grid-cols-3 divide-x divide-[var(--divider)]">
              <div className="p-4">
                <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                  PW1 (User) 剩餘
                  <HelpTip text="一般使用密碼，執行簽章、解密或 SSH 驗證時輸入。" />
                </div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {info.pw1Retries != null ? `${info.pw1Retries} 次` : '—'}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-[var(--text-muted)]">Reset Code 剩餘</div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {info.resetRetries != null ? `${info.resetRetries} 次` : '—'}
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                  PW3 (Admin) 剩餘
                  <HelpTip text="管理者密碼（至少 8 碼），用於產生／匯入金鑰與修改持卡人資料。" />
                </div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {info.pw3Retries != null ? `${info.pw3Retries} 次` : '—'}
                </div>
              </div>
            </Surface>

            <section className="space-y-2.5">
              <SectionTitle>OpenPGP 持卡人與卡片資訊</SectionTitle>
              <Surface className="divide-y divide-[var(--divider)]">
                {[
                  { label: '版本', value: info.version ?? '—' },
                  { label: '序號', value: info.serialHex ?? '—', mono: true },
                  { label: '持卡人姓名', value: info.cardholderName ?? '—' },
                  { label: '公鑰 URL', value: info.url ?? '—' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between px-5 py-3 text-xs"
                  >
                    <span className="text-[var(--text-muted)]">{row.label}</span>
                    <span
                      className={
                        row.mono
                          ? 'font-mono text-[11px] text-[var(--text-primary)]'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </Surface>
            </section>

            <section className="space-y-2.5">
              <SectionTitle>金鑰指紋槽位</SectionTitle>
              <Surface className="divide-y divide-[var(--divider)]">
                {info.slots.map((s) => (
                  <div key={s.slotId} className="px-5 py-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--text-secondary)]">{s.label}</span>
                      <StatusDot tone={s.fingerprint ? 'success' : 'neutral'} />
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      {s.fingerprint ?? '尚未產生或匯入金鑰'}
                    </div>
                  </div>
                ))}
              </Surface>
            </section>

            <Surface className="divide-y divide-[var(--divider)]">
              <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                <TextInput
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="輸入 OpenPGP User PIN (PW1)"
                />
                <Button
                  disabled={busy || pin.length < 6}
                  onClick={async () => {
                    if (await onVerifyPin(false, pin)) {
                      setPin('');
                      await load();
                    }
                  }}
                >
                  驗證 PW1
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 p-5 sm:grid-cols-[1fr_1fr_auto]">
                <TextInput
                  type="password"
                  value={oldPin}
                  onChange={(e) => setOldPin(e.target.value)}
                  placeholder="舊 User PIN"
                />
                <TextInput
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="新 User PIN (至少 6 碼)"
                />
                <Button
                  variant="secondary"
                  disabled={busy || oldPin.length < 6 || newPin.length < 6}
                  onClick={async () => {
                    if (await onChangePin(false, oldPin, newPin)) {
                      setOldPin('');
                      setNewPin('');
                      await load();
                    }
                  }}
                >
                  變更 PW1
                </Button>
              </div>
            </Surface>

            <Surface className="space-y-4 p-5">
              <div>
                <h3 className="text-sm font-medium text-[var(--text-primary)]">
                  Admin 操作（PW3）：產生金鑰與更新持卡人資訊
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  執行前會先驗證 Admin PIN (PW3)。
                </p>
              </div>
              <TextInput
                type="password"
                value={adminPin}
                onChange={(e) => setAdminPin(e.target.value)}
                placeholder="輸入 OpenPGP Admin PIN (PW3，至少 8 碼)"
              />

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
                <SelectInput value={slot} onChange={(e) => setSlot(e.target.value)}>
                  <option value="Sign">Sign (簽章槽位 0xB6)</option>
                  <option value="Decrypt">Decrypt (解密槽位 0xB8)</option>
                  <option value="Auth">Auth (驗證槽位 0xA4)</option>
                </SelectInput>
                <Button
                  size="sm"
                  disabled={busy || adminPin.length < 8}
                  onClick={async () => {
                    const pub = await onGenerateKeypair(adminPin, slot);
                    if (pub) {
                      setPubKeyHex(pub);
                      await load();
                    }
                  }}
                >
                  產生金鑰
                </Button>
              </div>
              {pubKeyHex && <TextArea mono readOnly rows={3} value={pubKeyHex} />}

              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--divider)] pt-4 sm:grid-cols-3">
                <TextInput
                  value={metaName}
                  onChange={(e) => setMetaName(e.target.value)}
                  placeholder="持卡人姓名（例 Alice Chen）"
                />
                <TextInput
                  value={metaLang}
                  onChange={(e) => setMetaLang(e.target.value)}
                  placeholder="語言代碼（例 en / zh）"
                />
                <TextInput
                  value={metaUrl}
                  onChange={(e) => setMetaUrl(e.target.value)}
                  placeholder="公鑰 URL"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    busy ||
                    adminPin.length < 8 ||
                    (!metaName.trim() && !metaLang.trim() && !metaUrl.trim())
                  }
                  onClick={async () => {
                    const ok = await onUpdateMetadata(
                      adminPin,
                      metaName.trim() || null,
                      metaLang.trim() || null,
                      metaUrl.trim() || null,
                    );
                    if (ok) {
                      setMetaName('');
                      setMetaLang('');
                      setMetaUrl('');
                      await load();
                    }
                  }}
                >
                  寫入持卡人資訊
                </Button>
              </div>
            </Surface>
          </div>
        )
      )}
    </div>
  );
}
