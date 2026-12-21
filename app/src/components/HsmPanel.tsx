import { ChevronDown, ChevronRight, Download, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { HsmDetails, HsmInitializeParams, PinStatus } from '../types';
import {
  Button,
  CopyButton,
  HelpTip,
  SectionTitle,
  SelectInput,
  StatusDot,
  Surface,
  Switch,
  TextArea,
  TextInput,
} from './ui';

interface HsmPanelProps {
  reader: string;
  details: HsmDetails | null;
  loading: boolean;
  busy: boolean;
  onRefresh: () => void;
  onVerifyPin: (pin: string) => Promise<boolean>;
  onChangePin: (oldPin: string, newPin: string) => Promise<boolean>;
  onUnblockPin: (soPinHex: string, newPin: string) => Promise<boolean>;
  onInitialize: (params: HsmInitializeParams) => Promise<boolean>;
  onSetOptions: (pressToConfirm: boolean, keyUsageCounter: boolean) => Promise<boolean>;
  onSyncRtc: () => Promise<boolean>;
  onGetRandom: (length: number) => Promise<string | null>;
  onDeleteObject: (fileIdHex: string) => Promise<boolean>;
  onImportDkekShare: (keyDomain: number, shareHex: string) => Promise<boolean>;
  onGenerateKeypair: (
    userPin: string,
    keyId: number,
    algorithm: string,
  ) => Promise<{ cvcHex: string; publicKeyPem: string | null } | null>;
  onWrapKey: (userPin: string, keyId: number) => Promise<string | null>;
  onUnwrapKey: (userPin: string, keyId: number, wrappedBlobHex: string) => Promise<boolean>;
}

type HsmSection = 'status' | 'keys' | 'pin' | 'advanced';

function pinSummary(pin: PinStatus): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
} {
  switch (pin.state) {
    case 'verified':
      return { label: '已驗證', tone: 'success' };
    case 'ready':
      return { label: `剩餘 ${pin.retriesRemaining ?? '?'} 次`, tone: 'success' };
    case 'blocked':
      return { label: '已鎖定', tone: 'danger' };
    case 'uninitialized':
      return { label: '未初始化', tone: 'warning' };
    default:
      return { label: `SW ${pin.sw}`, tone: 'neutral' };
  }
}

export function HsmPanel({
  reader,
  details,
  loading,
  busy,
  onRefresh,
  onVerifyPin,
  onChangePin,
  onUnblockPin,
  onInitialize,
  onSetOptions,
  onSyncRtc,
  onGetRandom,
  onDeleteObject,
  onImportDkekShare,
  onGenerateKeypair,
  onWrapKey,
  onUnwrapKey,
}: HsmPanelProps) {
  const { tr } = useI18n();
  const [section, setSection] = useState<HsmSection>('status');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [keyUserPin, setKeyUserPin] = useState('');
  const [genKeyId, setGenKeyId] = useState(1);
  const [genAlgorithm, setGenAlgorithm] = useState('ECC-P256');
  const [genCvcHex, setGenCvcHex] = useState<string | null>(null);
  const [genPem, setGenPem] = useState<string | null>(null);

  const [dkekDomain, setDkekDomain] = useState(0);
  const [dkekShareHex, setDkekShareHex] = useState('');

  const [wrapKeyId, setWrapKeyId] = useState(1);
  const [wrappedBlobHex, setWrappedBlobHex] = useState('');

  const [verifyPinInput, setVerifyPinInput] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [unblockSoPin, setUnblockSoPin] = useState('');
  const [unblockNewPin, setUnblockNewPin] = useState('');

  const [pressToConfirm, setPressToConfirm] = useState(false);
  const [keyUsageCounter, setKeyUsageCounter] = useState(false);
  const [randomHex, setRandomHex] = useState<string | null>(null);

  const [showInit, setShowInit] = useState(false);
  const [initSoPin, setInitSoPin] = useState('3537363231383830');
  const [initUserPin, setInitUserPin] = useState('648219');
  const [initRetries, setInitRetries] = useState(3);
  const [initDkekShares, setInitDkekShares] = useState(0);
  const [initKeyDomains, setInitKeyDomains] = useState(1);
  const [initAllowReset, setInitAllowReset] = useState(true);
  const [initTransportPin, setInitTransportPin] = useState(false);
  const [initConfirmText, setInitConfirmText] = useState('');

  useEffect(() => {
    if (details?.options.supported) {
      setPressToConfirm(details.options.pressToConfirm);
      setKeyUsageCounter(details.options.keyUsageCounter);
    }
  }, [details]);

  if (loading && !details) {
    return (
      <div className="flex h-60 items-center justify-center text-xs text-[var(--text-muted)]">
        正在讀取 Pico HSM 資訊…
      </div>
    );
  }

  if (!details) {
    return (
      <Surface className="p-10 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">未偵測到 Pico HSM 介面</p>
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">
          請確認裝置已燒錄 Pico HSM 或相容 SmartCard-HSM 韌體。
        </p>
        <Button size="sm" onClick={onRefresh} className="mt-5">
          重新偵測
        </Button>
      </Surface>
    );
  }

  const userPinInfo = pinSummary(details.userPin);
  const soPinInfo = pinSummary(details.soPin);

  const handleToggleOption = async (nextPress: boolean, nextCounter: boolean) => {
    const prevPress = pressToConfirm;
    const prevCounter = keyUsageCounter;
    setPressToConfirm(nextPress);
    setKeyUsageCounter(nextCounter);
    const ok = await onSetOptions(nextPress, nextCounter);
    if (!ok) {
      setPressToConfirm(prevPress);
      setKeyUsageCounter(prevCounter);
    }
  };

  const handleInitSubmit = async () => {
    const ok = await onInitialize({
      reader,
      soPinHex: initSoPin.trim(),
      userPin: initUserPin,
      retryCounter: initRetries,
      dkekShares: initDkekShares,
      keyDomains: initKeyDomains,
      allowResetRetry: initAllowReset,
      transportPin: initTransportPin,
    });
    if (ok) {
      setInitConfirmText('');
      setShowInit(false);
    }
  };

  return (
    <div className="space-y-7">
      {/* Sub-navigation + Refresh */}
      <div className="flex items-center justify-between">
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-pill)] p-0.5">
          {(
            [
              { id: 'status', label: tr('狀態與物件', 'Status & Objects') },
              { id: 'keys', label: tr('金鑰與備份', 'Keys & Backup') },
              { id: 'pin', label: tr('PIN 管理', 'PIN') },
              { id: 'advanced', label: tr('進階與初始化', 'Advanced & Init') },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setSection(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                section === item.id
                  ? 'bg-[var(--bg-pill-active)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Button variant="secondary" size="sm" onClick={onRefresh} disabled={loading || busy}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {tr('同步狀態', 'Sync')}
        </Button>
      </div>

      {/* Section 1: Status & Objects */}
      {section === 'status' && (
        <div className="space-y-7">
          <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)] sm:grid-cols-4">
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">HSM 韌體</div>
              <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <StatusDot tone={details.initialized ? 'success' : 'warning'} />
                {details.initialized ? `v${details.version}` : '未初始化'}
              </div>
            </div>
            <div className="p-4">
              <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                User PIN
                <HelpTip text="日常使用 HSM 私鑰（簽章／解密／管理物件）時需要的密碼。" />
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <StatusDot tone={userPinInfo.tone} />
                {userPinInfo.label}
              </div>
            </div>
            <div className="p-4">
              <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                SO-PIN
                <HelpTip text="管理者密碼（16 位十六進位），只在 User PIN 鎖定解鎖或重新初始化 HSM 時使用。" />
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <StatusDot tone={soPinInfo.tone} />
                {soPinInfo.label}
              </div>
            </div>
            <div className="p-4">
              <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                DKEK (Domain 0)
                <HelpTip text="裝置金鑰加密金鑰（Device Key Encryption Key），用於安全備份與還原 HSM 內的私鑰。" />
              </div>
              <div className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {details.dkek.available
                  ? `${details.dkek.totalShares - details.dkek.missingShares}/${details.dkek.totalShares}`
                  : '未啟用'}
              </div>
              {details.dkek.kcvHex && (
                <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
                  KCV {details.dkek.kcvHex.slice(0, 10)}
                </div>
              )}
            </div>
          </Surface>

          <section className="space-y-2.5">
            <SectionTitle>金鑰與儲存物件 ({details.objects.length})</SectionTitle>
            <Surface className="overflow-hidden">
              {details.objects.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  裝置內目前沒有儲存任何金鑰或憑證物件
                </div>
              ) : (
                <div className="divide-y divide-[var(--divider)]">
                  {details.objects.map((obj) => {
                    const isProtected = obj.fileId.toUpperCase() === '2F02';
                    const isConfirming = confirmDeleteId === obj.fileId;
                    return (
                      <div
                        key={obj.fileId}
                        className="flex items-center justify-between gap-3 px-5 py-3 text-xs transition hover:bg-[var(--bg-surface-hover)]"
                      >
                        <div className="flex items-center gap-3.5">
                          <span className="rounded bg-[var(--bg-badge)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                            {obj.fileId}
                          </span>
                          <span className="font-medium text-[var(--text-secondary)]">
                            {obj.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                            Slot {obj.slotId}
                          </span>
                          {!isProtected &&
                            (isConfirming ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  variant="danger"
                                  size="sm"
                                  disabled={busy}
                                  onClick={async () => {
                                    const ok = await onDeleteObject(obj.fileId);
                                    if (ok) setConfirmDeleteId(null);
                                  }}
                                >
                                  確認刪除
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  取消
                                </Button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                title={`刪除物件 ${obj.fileId}（需先驗證 User PIN）`}
                                onClick={() => setConfirmDeleteId(obj.fileId)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] transition hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Surface>
          </section>
        </div>
      )}

      {/* Section 2: Key Generation & DKEK Backup */}
      {section === 'keys' && (
        <div className="space-y-6">
          <Surface className="space-y-4 p-5">
            <div>
              <h3 className="text-sm font-medium text-[var(--text-primary)]">產生非對稱金鑰對</h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                支援 ECC 與 RSA（操作前會先驗證 User PIN）。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="text-[11px] text-[var(--text-muted)]">User PIN</label>
                <TextInput
                  type="password"
                  value={keyUserPin}
                  onChange={(e) => setKeyUserPin(e.target.value)}
                  placeholder="輸入 User PIN"
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--text-muted)]">Key ID (1-255)</label>
                <TextInput
                  type="number"
                  mono
                  min={1}
                  max={255}
                  value={genKeyId}
                  onChange={(e) => setGenKeyId(Number(e.target.value))}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--text-muted)]">演算法</label>
                <SelectInput
                  value={genAlgorithm}
                  onChange={(e) => setGenAlgorithm(e.target.value)}
                  className="mt-1"
                >
                  <option value="ECC-P256">ECC P-256 (secp256r1)</option>
                  <option value="ECC-P384">ECC P-384 (secp384r1)</option>
                  <option value="ECC-K256">ECC K-256 (secp256k1)</option>
                  <option value="RSA-2048">RSA 2048</option>
                </SelectInput>
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={busy || !keyUserPin}
                onClick={async () => {
                  const res = await onGenerateKeypair(keyUserPin, genKeyId, genAlgorithm);
                  if (res) {
                    setGenCvcHex(res.cvcHex);
                    setGenPem(res.publicKeyPem);
                  }
                }}
              >
                產生金鑰對
              </Button>
            </div>
            {genPem && (
              <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    公鑰 (SPKI PEM)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <CopyButton text={genPem} label="複製 PEM" copiedLabel="已複製" />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const blob = new Blob([genPem], { type: 'application/x-pem-file' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `pico-hsm-key-${genKeyId}-pub.pem`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      下載
                    </Button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={5}
                  value={genPem}
                  className="w-full resize-none bg-transparent font-mono text-[11px] text-[var(--text-primary)] outline-none"
                />
              </div>
            )}
            {genCvcHex && (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">CVC 公鑰回應 (HEX)</div>
                <textarea
                  readOnly
                  rows={3}
                  value={genCvcHex}
                  className="mt-1.5 w-full resize-none bg-transparent font-mono text-[11px] text-[var(--text-primary)] outline-none"
                />
              </div>
            )}
          </Surface>

          <Surface className="space-y-4 p-5">
            <div>
              <h3 className="text-sm font-medium text-[var(--text-primary)]">DKEK Share 匯入</h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                匯入 32 位元組（64 Hex）份額以啟用金鑰備份與還原。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr_auto]">
              <TextInput
                type="number"
                mono
                min={0}
                max={7}
                value={dkekDomain}
                onChange={(e) => setDkekDomain(Number(e.target.value))}
                placeholder="Domain"
              />
              <TextInput
                mono
                value={dkekShareHex}
                onChange={(e) => setDkekShareHex(e.target.value)}
                placeholder="64 位十六進位 DKEK Share"
              />
              <Button
                variant="secondary"
                disabled={busy || dkekShareHex.trim().length < 64}
                onClick={async () => {
                  if (await onImportDkekShare(dkekDomain, dkekShareHex)) {
                    setDkekShareHex('');
                  }
                }}
              >
                匯入 Share
              </Button>
            </div>
          </Surface>

          <Surface className="space-y-4 p-5">
            <div>
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                金鑰加密備份（Wrap / Unwrap）
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                使用上方 User PIN 透過 DKEK 匯出或還原金鑰 Blob。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_auto_auto]">
              <TextInput
                type="number"
                mono
                min={1}
                max={255}
                value={wrapKeyId}
                onChange={(e) => setWrapKeyId(Number(e.target.value))}
                placeholder="Key ID"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !keyUserPin}
                onClick={async () => {
                  const blob = await onWrapKey(keyUserPin, wrapKeyId);
                  if (blob) setWrappedBlobHex(blob);
                }}
              >
                匯出 (Wrap)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !keyUserPin || !wrappedBlobHex.trim()}
                onClick={async () => {
                  await onUnwrapKey(keyUserPin, wrapKeyId, wrappedBlobHex);
                }}
              >
                還原 (Unwrap)
              </Button>
            </div>
            <TextArea
              mono
              rows={4}
              value={wrappedBlobHex}
              onChange={(e) => setWrappedBlobHex(e.target.value)}
              placeholder="在此檢視匯出的 Wrapped Key Blob (HEX)，或貼上備份 Blob 以執行還原"
            />
          </Surface>
        </div>
      )}

      {/* Section 3: PIN Security */}
      {section === 'pin' && (
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-medium text-[var(--text-primary)]">驗證 User PIN</h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  檢查目前 PIN 是否有效並解鎖當次工作階段。
                </p>
              </div>
              <div className="flex items-center gap-2 sm:w-72">
                <TextInput
                  type="password"
                  value={verifyPinInput}
                  onChange={(e) => setVerifyPinInput(e.target.value)}
                  placeholder="輸入 User PIN"
                />
                <Button
                  disabled={busy || !verifyPinInput}
                  onClick={async () => {
                    if (await onVerifyPin(verifyPinInput)) setVerifyPinInput('');
                  }}
                >
                  驗證
                </Button>
              </div>
            </div>
          </div>

          <div className="p-5">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">變更 User PIN</h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              新 PIN 長度需介於 6 至 16 個字元。
            </p>
            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
              <TextInput
                type="password"
                value={oldPin}
                onChange={(e) => setOldPin(e.target.value)}
                placeholder="目前 PIN"
              />
              <TextInput
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="新 PIN (6-16 字元)"
              />
              <Button
                disabled={busy || !oldPin || newPin.length < 6}
                onClick={async () => {
                  if (await onChangePin(oldPin, newPin)) {
                    setOldPin('');
                    setNewPin('');
                  }
                }}
              >
                更新
              </Button>
            </div>
          </div>

          <div className="p-5">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              以 SO-PIN 解鎖 User PIN
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              User PIN 重試次數歸零鎖定時，使用 16 位十六進位 SO-PIN 重設。
            </p>
            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
              <TextInput
                type="password"
                mono
                value={unblockSoPin}
                onChange={(e) => setUnblockSoPin(e.target.value)}
                placeholder="SO-PIN (16 Hex)"
              />
              <TextInput
                type="password"
                value={unblockNewPin}
                onChange={(e) => setUnblockNewPin(e.target.value)}
                placeholder="新 User PIN (6-16 字元)"
              />
              <Button
                variant="secondary"
                disabled={busy || unblockSoPin.trim().length < 16 || unblockNewPin.length < 6}
                onClick={async () => {
                  if (await onUnblockPin(unblockSoPin.trim(), unblockNewPin)) {
                    setUnblockSoPin('');
                    setUnblockNewPin('');
                  }
                }}
              >
                解鎖重設
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {/* Section 3: Advanced & Initialization */}
      {section === 'advanced' && (
        <div className="space-y-6">
          <Surface className="divide-y divide-[var(--divider)]">
            <div className="flex items-center justify-between px-5 py-4">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  實體按鍵確認 (Press-to-Confirm)
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  執行私鑰簽章或解密前要求按下裝置實體按鍵
                </div>
              </div>
              <Switch
                checked={pressToConfirm}
                disabled={busy}
                onChange={(v) => handleToggleOption(v, keyUsageCounter)}
              />
            </div>

            <div className="flex items-center justify-between px-5 py-4">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">金鑰使用計數器</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  為每組私鑰啟用安全使用次數上限追蹤
                </div>
              </div>
              <Switch
                checked={keyUsageCounter}
                disabled={busy}
                onChange={(v) => handleToggleOption(pressToConfirm, v)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  硬體 RTC 即時時鐘
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  {details.rtc.isoString ?? (details.rtc.supported ? '尚未校時' : '裝置未回報時間')}
                </div>
              </div>
              <Button variant="secondary" size="sm" disabled={busy} onClick={onSyncRtc}>
                同步本機時間
              </Button>
            </div>

            <div className="px-5 py-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    硬體真亂數測試 (TRNG)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    讀取 16 位元組隨機數以驗證硬體熵源與加密引擎
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    const hex = await onGetRandom(16);
                    if (hex) setRandomHex(hex);
                  }}
                >
                  產生亂數
                </Button>
              </div>
              {randomHex && (
                <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] tracking-wider text-[var(--text-primary)]">
                  {randomHex}
                </div>
              )}
            </div>
          </Surface>

          {/* Collapsible Danger Init */}
          <Surface className="border-rose-500/30">
            <button
              type="button"
              onClick={() => setShowInit((v) => !v)}
              className="flex w-full items-center justify-between px-5 py-4 text-left"
            >
              <div>
                <div className="text-xs font-semibold text-rose-500">
                  初始化 / 重新格式化 Pico HSM
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  清除裝置內所有私鑰、憑證與 DKEK，並重新寫入 SO-PIN 與 User PIN
                </div>
              </div>
              {showInit ? (
                <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
              )}
            </button>

            {showInit && (
              <div className="space-y-4 border-t border-[var(--divider)] px-5 py-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] text-[var(--text-muted)]">SO-PIN (16 Hex)</label>
                    <TextInput
                      mono
                      value={initSoPin}
                      onChange={(e) => setInitSoPin(e.target.value)}
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--text-muted)]">
                      初始 User PIN (6-16 字元)
                    </label>
                    <TextInput
                      type="password"
                      value={initUserPin}
                      onChange={(e) => setInitUserPin(e.target.value)}
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--text-muted)]">
                      最大重試次數 (1-15)
                    </label>
                    <TextInput
                      type="number"
                      mono
                      min={1}
                      max={15}
                      value={initRetries}
                      onChange={(e) => setInitRetries(Number(e.target.value))}
                      className="mt-1.5"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] text-[var(--text-muted)]">DKEK 份數</label>
                      <TextInput
                        type="number"
                        mono
                        min={0}
                        max={10}
                        value={initDkekShares}
                        onChange={(e) => setInitDkekShares(Number(e.target.value))}
                        className="mt-1.5"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--text-muted)]">Key Domains</label>
                      <TextInput
                        type="number"
                        mono
                        min={0}
                        max={8}
                        value={initKeyDomains}
                        onChange={(e) => setInitKeyDomains(Number(e.target.value))}
                        className="mt-1.5"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-6 pt-1 text-xs text-[var(--text-secondary)]">
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <Switch checked={initAllowReset} onChange={setInitAllowReset} />
                    允許 SO-PIN 解鎖
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <Switch checked={initTransportPin} onChange={setInitTransportPin} />
                    首次使用強制改 PIN
                  </label>
                </div>

                <div className="flex flex-col gap-2.5 border-t border-[var(--divider)] pt-4 sm:flex-row">
                  <TextInput
                    mono
                    value={initConfirmText}
                    onChange={(e) => setInitConfirmText(e.target.value)}
                    placeholder='輸入 "INIT" 確認永久清空並初始化'
                  />
                  <Button
                    variant="danger"
                    disabled={busy || initConfirmText !== 'INIT'}
                    onClick={handleInitSubmit}
                  >
                    執行初始化
                  </Button>
                </div>
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
}
