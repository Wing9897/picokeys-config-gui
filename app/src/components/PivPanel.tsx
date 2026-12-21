import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { PivInfo } from '../types';
import { Button, HelpTip, SectionTitle, SelectInput, StatusDot, Surface, TextArea, TextInput } from './ui';

interface PivPanelProps {
  hasPiv: boolean;
  busy: boolean;
  onGetInfo: () => Promise<PivInfo | null>;
  onVerifyPin: (pin: string) => Promise<boolean>;
  onChangePin: (oldPin: string, newPin: string) => Promise<boolean>;
  onGenerateKeypair: (
    pin: string | null,
    mgmtKeyHex: string | null,
    slotId: string,
    algorithm: string,
  ) => Promise<string | null>;
  onPutCertificate: (
    pin: string | null,
    mgmtKeyHex: string | null,
    slotId: string,
    certHex: string,
  ) => Promise<boolean>;
  onAuthMgmtKey: (mgmtKeyHex: string) => Promise<boolean>;
}

export function PivPanel({
  hasPiv,
  busy,
  onGetInfo,
  onVerifyPin,
  onChangePin,
  onGenerateKeypair,
  onPutCertificate,
  onAuthMgmtKey,
}: PivPanelProps) {
  const { tr } = useI18n();
  const [info, setInfo] = useState<PivInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const [pin, setPin] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [mgmtKey, setMgmtKey] = useState('');
  const [slot, setSlot] = useState('9A');
  const [alg, setAlg] = useState('ECCP256');
  const [pubKeyHex, setPubKeyHex] = useState<string | null>(null);
  const [certHex, setCertHex] = useState('');

  const load = useCallback(async () => {
    if (!hasPiv) return;
    setLoading(true);
    try {
      setInfo(await onGetInfo());
    } finally {
      setLoading(false);
    }
  }, [hasPiv, onGetInfo]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
            PIV Smart Card
            <HelpTip text={tr('美國聯邦標準智慧卡介面，常搭配 SSH、VPN 或 Windows 憑證登入使用。', 'Smart card standard commonly used for SSH, VPN, and system certificate login.')} />
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {tr('管理 PIV 憑證槽位（9A / 9C / 9D / 9E）、Management Key 與 PIN 驗證狀態', 'Manage PIV certificate slots (9A / 9C / 9D / 9E), Management Key, and PIN.')}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={load} disabled={loading || busy || !hasPiv}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {tr('重新整理', 'Refresh')}
        </Button>
      </div>

      {!hasPiv ? (
        <Surface className="p-10 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">目前韌體未包含 PIV 模組</p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            你目前連接的韌體未啟用 PIV Applet（AID: A000000308）。
          </p>
        </Surface>
      ) : (
        info && (
          <div className="space-y-6">
            <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)] sm:grid-cols-4">
              <div className="p-4">
                <div className="text-[11px] text-[var(--text-muted)]">PIV PIN 剩餘</div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {info.pinRetries != null ? `${info.pinRetries} 次` : '—'}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-[var(--text-muted)]">PUK 剩餘</div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {info.pukRetries != null ? `${info.pukRetries} 次` : '—'}
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                  CHUID 物件
                  <HelpTip text="Card Holder Unique Identifier：卡片持有人唯一識別資料，供系統辨識此張智慧卡。" />
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <StatusDot tone={info.chuidPresent ? 'success' : 'neutral'} />
                  {info.chuidPresent ? '存在' : '未寫入'}
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                  CCC 物件
                  <HelpTip text="Card Capability Container：描述這張 PIV 卡片支援的格式與能力。" />
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <StatusDot tone={info.cccPresent ? 'success' : 'neutral'} />
                  {info.cccPresent ? '存在' : '未寫入'}
                </div>
              </div>
            </Surface>

            <section className="space-y-2.5">
              <SectionTitle>PIV 憑證槽位</SectionTitle>
              <Surface className="divide-y divide-[var(--divider)]">
                {info.slots.map((s) => (
                  <div
                    key={s.slotId}
                    className="flex items-center justify-between px-5 py-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="rounded bg-[var(--bg-badge)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {s.slotId}
                      </span>
                      <span className="text-[var(--text-secondary)]">{s.label}</span>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-right text-[11px] text-[var(--text-muted)]">
                      <StatusDot tone={s.hasCertificate ? 'success' : 'neutral'} />
                      {s.hasCertificate ? (
                        <span>
                          {s.subject ?? `${s.certBytes} bytes`}
                          {s.notAfter ? ` · 到期 ${s.notAfter}` : ''}
                        </span>
                      ) : (
                        '空'
                      )}
                    </span>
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
                  placeholder="輸入 PIV PIN (6-8 碼) 進行驗證"
                />
                <Button
                  disabled={busy || pin.length < 6}
                  onClick={async () => {
                    if (await onVerifyPin(pin)) {
                      setPin('');
                      await load();
                    }
                  }}
                >
                  驗證 PIN
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 p-5 sm:grid-cols-[1fr_1fr_auto]">
                <TextInput
                  type="password"
                  value={oldPin}
                  onChange={(e) => setOldPin(e.target.value)}
                  placeholder="舊 PIV PIN"
                />
                <TextInput
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="新 PIV PIN (6-8 碼)"
                />
                <Button
                  variant="secondary"
                  disabled={busy || oldPin.length < 6 || newPin.length < 6}
                  onClick={async () => {
                    if (await onChangePin(oldPin, newPin)) {
                      setOldPin('');
                      setNewPin('');
                      await load();
                    }
                  }}
                >
                  變更 PIN
                </Button>
              </div>
            </Surface>

            <Surface className="space-y-4 p-5">
              <div>
                <h3 className="text-sm font-medium text-[var(--text-primary)]">
                  Management Key 驗證、產生金鑰與匯入憑證
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  支援 3DES (48 Hex) / AES-128 / AES-256 相互驗證，預設 <span className="font-mono">01020304...08</span>。
                </p>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <TextInput
                  mono
                  type="password"
                  value={mgmtKey}
                  onChange={(e) => setMgmtKey(e.target.value)}
                  placeholder="Management Key (HEX，3DES 48 碼 / AES-256 64 碼)"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !mgmtKey.trim()}
                  onClick={() => onAuthMgmtKey(mgmtKey.trim())}
                >
                  測試驗證
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
                <SelectInput value={slot} onChange={(e) => setSlot(e.target.value)}>
                  <option value="9A">9A - 身份驗證</option>
                  <option value="9C">9C - 數位簽章</option>
                  <option value="9D">9D - 金鑰管理</option>
                  <option value="9E">9E - 卡片驗證</option>
                </SelectInput>
                <SelectInput value={alg} onChange={(e) => setAlg(e.target.value)}>
                  <option value="ECCP256">ECC P-256</option>
                  <option value="ECCP384">ECC P-384</option>
                  <option value="RSA2048">RSA 2048</option>
                </SelectInput>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    const pub = await onGenerateKeypair(
                      pin.trim() || null,
                      mgmtKey.trim() || null,
                      slot,
                      alg,
                    );
                    if (pub) setPubKeyHex(pub);
                  }}
                >
                  產生金鑰
                </Button>
              </div>
              {pubKeyHex && <TextArea mono readOnly rows={3} value={pubKeyHex} />}
              <div className="space-y-2.5 border-t border-[var(--divider)] pt-4">
                <TextArea
                  mono
                  rows={3}
                  value={certHex}
                  onChange={(e) => setCertHex(e.target.value)}
                  placeholder="貼上 X.509 憑證 DER 十六進位資料（HEX）"
                />
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || !certHex.trim()}
                    onClick={async () => {
                      if (
                        await onPutCertificate(
                          pin.trim() || null,
                          mgmtKey.trim() || null,
                          slot,
                          certHex,
                        )
                      ) {
                        setCertHex('');
                        await load();
                      }
                    }}
                  >
                    寫入憑證至 {slot}
                  </Button>
                </div>
              </div>
            </Surface>
          </div>
        )
      )}
    </div>
  );
}
