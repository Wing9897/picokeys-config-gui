import { ExternalLink, KeyRound, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { FidoHidInfo, PasskeyListResult } from '../types';
import { Button, CopyButton, HelpTip, SectionTitle, StatusDot, Surface, TextInput } from './ui';

interface PasskeysPanelProps {
  busy: boolean;
  onGetInfo: () => Promise<FidoHidInfo | null>;
  onHidReset: () => Promise<boolean>;
  onListCredentials: (pin: string) => Promise<PasskeyListResult | null>;
  onDeleteCredential: (pin: string, credentialIdHex: string) => Promise<boolean>;
  onSetPin: (currentPin: string | null, newPin: string) => Promise<boolean>;
}

export function PasskeysPanel({
  busy,
  onGetInfo,
  onHidReset,
  onListCredentials,
  onDeleteCredential,
  onSetPin,
}: PasskeysPanelProps) {
  const { tr } = useI18n();
  const [info, setInfo] = useState<FidoHidInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const [pin, setPin] = useState('');
  const [credsResult, setCredsResult] = useState<PasskeyListResult | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [curPinInput, setCurPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');

  const handleOpenWinSettings = () => {
    window.bokuNoKey?.openSecurityKeySettings?.().catch(() => {});
  };

  const handleRelaunchAsAdmin = () => {
    window.bokuNoKey?.relaunchAsAdmin?.().catch(() => {});
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await onGetInfo();
      setInfo(res);
    } finally {
      setLoading(false);
    }
  }, [onGetInfo]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !info) {
    return (
      <div className="flex h-60 items-center justify-center text-xs text-[var(--text-muted)]">
        正在透過 USB HID (CTAP2) 讀取 FIDO2 資訊…
      </div>
    );
  }

  if (!info || !info.connected) {
    const isPermDenied = Boolean(info?.permissionDenied);
    return (
      <Surface className="mx-auto max-w-lg space-y-4 p-8 text-center">
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {isPermDenied
              ? tr('Windows 已阻擋 HID 存取', 'Windows blocked HID access')
              : tr('需要權限才能讀取 HID', 'Administrator privilege required for HID')}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
            {isPermDenied
              ? tr(
                  `已偵測到 ${info?.productName ?? 'FIDO2 Key'} (${info?.vidPid ?? ''})，Windows 一般權限無法開啟 FIDO HID。`,
                  `Detected ${info?.productName ?? 'FIDO2 Key'} (${info?.vidPid ?? ''}), but Windows blocks non-admin FIDO HID access.`,
                )
              : tr(
                  '網頁 Passkey 可正常使用；讀取底層 CTAP2 資訊需系統管理員權限。',
                  'Browser Passkeys work normally; reading CTAP2 info requires Administrator privileges.',
                )}
          </p>
        </div>

        <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4 text-left text-[11px] leading-relaxed text-[var(--text-secondary)]">
          <ul className="list-disc space-y-1 pl-4">
            <li>
              <strong>{tr('查看 / 刪除 Passkey', 'View / Delete Passkeys')}</strong>：
              {tr('點「Windows 安全金鑰設定」或 Chrome 安全金鑰管理。', 'Use Windows Security Key Settings or Chrome Security Key management.')}
            </li>
            <li>
              <strong>{tr('讀取 CTAP2 資訊', 'Read CTAP2 Info')}</strong>：
              {tr('點「以系統管理員重啟」並允許 UAC 提示。', 'Click Relaunch as Admin and accept the UAC prompt.')}
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" onClick={handleRelaunchAsAdmin}>
            <ShieldAlert className="h-3.5 w-3.5" />
            {tr('以系統管理員重啟', 'Relaunch as Admin')}
          </Button>
          <Button variant="secondary" size="sm" onClick={handleOpenWinSettings}>
            <ExternalLink className="h-3.5 w-3.5" />
            {tr('Windows 安全金鑰設定', 'Windows Security Keys')}
          </Button>
          <CopyButton
            text="chrome://settings/securityKeys"
            label={tr('複製 Chrome 網址', 'Copy Chrome URL')}
            copiedLabel={tr('已複製網址', 'Copied')}
            variant="secondary"
          />
          <Button variant="ghost" size="sm" onClick={load} disabled={loading || busy}>
            {tr('重新偵測', 'Retry')}
          </Button>
        </div>
      </Surface>
    );
  }

  const optionsList = [
    {
      label: 'Resident Key / Passkeys (rk)',
      value: info.optionRk,
      help: '可把網站登入憑證（Passkey）直接存在金鑰硬體裡，免輸入帳號密碼即可登入。',
    },
    {
      label: 'User Presence (up)',
      value: info.optionUp,
      help: '每次登入或簽章時要求真人操作（例如輕觸裝置按鍵），防止背景程式偷用。',
    },
    {
      label: 'User Verification (uv)',
      value: info.optionUv,
      help: '支援裝置端驗證使用者本人（例如 FIDO2 PIN 或生物辨識）。',
    },
    {
      label: 'FIDO2 PIN 已設定 (clientPin)',
      value: info.optionClientPin,
      help: '金鑰是否已設定保護 PIN。管理 Passkey 與多數網站登入前都需要這個 PIN。',
    },
    {
      label: 'Credential Management (credMgmt)',
      value: info.optionCredMgmt,
      help: '允許透過 PIN 逐筆列出與刪除儲存在金鑰內的網站 Passkey。',
    },
    {
      label: '強制使用者驗證 (alwaysUv)',
      value: info.optionAlwaysUv,
      help: '開啟後，所有網站登入都會強制要求驗證 PIN。',
    },
  ];

  const handleLoadCreds = async () => {
    const res = await onListCredentials(pin);
    if (res) {
      setCredsResult(res);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
            FIDO2 / Passkeys (USB HID)
            <HelpTip text="透過 USB HID 直接與安全金鑰溝通，讀取通行金鑰（Passkey）容量、PIN 狀態與網站登入資料。" />
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {info.productName} · <span className="font-mono">{info.vidPid}</span>
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={load} disabled={loading || busy}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新讀取
        </Button>
      </div>

      {/* Key metrics */}
      <Surface className="grid grid-cols-2 divide-x divide-[var(--divider)] sm:grid-cols-3">
        <div className="p-4">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            剩餘 Passkey 容量
            <HelpTip text="硬體空間還可新增幾組網站的 Passkey（一般可存 25～100 組不等）。" />
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {info.remainingDiscoverableCreds != null ? `${info.remainingDiscoverableCreds} 組` : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            FIDO2 PIN 狀態
            <HelpTip text="金鑰本身的保護密碼。連續輸錯 8 次會被鎖定，鎖定後需重置整個金鑰。" />
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <StatusDot tone={info.optionClientPin ? 'success' : 'warning'} />
            {info.optionClientPin
              ? info.pinRetries != null
                ? `已設定 · 剩餘 ${info.pinRetries} 次`
                : '已設定'
              : '尚未設定'}
          </div>
        </div>
        <div className="p-4">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            支援協議版本
            <HelpTip text="U2F_V2 為舊版兩步驟驗證；FIDO_2_0 / FIDO_2_1 支援新版 Passkey 無密碼登入。" />
          </div>
          <div className="mt-1.5 truncate font-mono text-xs font-medium text-[var(--text-primary)]">
            {info.versions.length > 0 ? info.versions.join(', ') : '—'}
          </div>
        </div>
      </Surface>

      {/* Discoverable Credentials / Website Passkeys Manager */}
      <section className="space-y-2.5">
        <SectionTitle>
          <span className="inline-flex items-center">
            {tr('已儲存的 Passkeys（網站清單）', 'Stored Passkeys (Websites)')}
            <HelpTip text={tr('輸入 FIDO2 PIN 即可列出這把金鑰內保存了哪些網站的 Passkey，並可單筆刪除。', 'Enter your FIDO2 PIN to list and delete stored website Passkeys.')} />
          </span>
        </SectionTitle>
        <Surface className="space-y-4 p-5">
          {!info.optionClientPin ? (
            <p className="text-xs text-[var(--text-muted)]">
              尚未設定 FIDO2 PIN，無法讀取 Passkey 清單。請先在瀏覽器或「Windows 安全金鑰設定」中建立 PIN。
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <TextInput
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="輸入 FIDO2 PIN 以讀取 Passkey 清單"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && pin && !busy) {
                      handleLoadCreds();
                    }
                  }}
                />
                <Button disabled={busy || !pin} onClick={handleLoadCreds}>
                  {tr('讀取清單', 'Load List')}
                </Button>
              </div>

              {credsResult && (
                <div className="space-y-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    已存 <span className="font-mono text-[var(--text-primary)]">{credsResult.existingCount}</span> 組 · 剩餘{' '}
                    <span className="font-mono text-[var(--text-primary)]">{credsResult.remainingCount}</span> 組空間
                  </div>
                  {credsResult.credentials.length === 0 ? (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] py-6 text-center text-xs text-[var(--text-muted)]">
                      目前金鑰內沒有儲存任何 Discoverable Passkey。
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--divider)] overflow-hidden rounded-xl border border-[var(--border-subtle)]">
                      {credsResult.credentials.map((cred) => {
                        const isConfirming = confirmDeleteId === cred.credentialIdHex;
                        return (
                          <div
                            key={cred.credentialIdHex}
                            className="flex items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-[var(--bg-surface-hover)]"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[var(--text-primary)]">
                                  {cred.rpId}
                                  {cred.rpName && cred.rpName !== cred.rpId ? ` · ${cred.rpName}` : ''}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                                  {cred.userDisplayName ?? cred.userName ?? cred.userIdHex ?? '未知帳號'}
                                </div>
                              </div>
                            </div>

                            {isConfirming ? (
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Button
                                  variant="danger"
                                  size="sm"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (await onDeleteCredential(pin, cred.credentialIdHex)) {
                                      setConfirmDeleteId(null);
                                      await handleLoadCreds();
                                    }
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
                                title="刪除此 Passkey"
                                onClick={() => setConfirmDeleteId(cred.credentialIdHex)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] transition hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </Surface>
      </section>

      {/* FIDO2 PIN Management */}
      <section className="space-y-2.5">
        <SectionTitle>
          <span className="inline-flex items-center">
            {info.optionClientPin ? tr('變更 FIDO2 PIN', 'Change FIDO2 PIN') : tr('設定 FIDO2 PIN', 'Set FIDO2 PIN')}
            <HelpTip text={tr('直接透過 CTAP2.1 在本程式內建立或修改 FIDO2 PIN（長度至少 4 個字元）。', 'Create or update your FIDO2 PIN directly via CTAP2.1 (minimum 4 characters).')} />
          </span>
        </SectionTitle>
        <Surface className="p-5">
          <div
            className={`grid grid-cols-1 gap-2.5 ${
              info.optionClientPin ? 'sm:grid-cols-[1fr_1fr_auto]' : 'sm:grid-cols-[1fr_auto]'
            }`}
          >
            {info.optionClientPin && (
              <TextInput
                type="password"
                value={curPinInput}
                onChange={(e) => setCurPinInput(e.target.value)}
                placeholder="目前 FIDO2 PIN"
              />
            )}
            <TextInput
              type="password"
              value={newPinInput}
              onChange={(e) => setNewPinInput(e.target.value)}
              placeholder="新 FIDO2 PIN (至少 4 碼)"
            />
            <Button
              variant="secondary"
              disabled={
                busy ||
                newPinInput.length < 4 ||
                (Boolean(info.optionClientPin) && !curPinInput)
              }
              onClick={async () => {
                const ok = await onSetPin(
                  info.optionClientPin ? curPinInput : null,
                  newPinInput,
                );
                if (ok) {
                  setCurPinInput('');
                  setNewPinInput('');
                  await load();
                }
              }}
            >
              {info.optionClientPin ? tr('變更 PIN', 'Change PIN') : tr('設定 PIN', 'Set PIN')}
            </Button>
          </div>
        </Surface>
      </section>

      {/* Details */}
      <section className="space-y-2.5">
        <SectionTitle>
          <span className="inline-flex items-center">
            CTAP2 裝置資訊
            <HelpTip text="CTAP2 是電腦與安全金鑰溝通的底層標準協定，這裡顯示硬體回報的規格。" />
          </span>
        </SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="inline-flex items-center text-[var(--text-muted)]">
              AAGUID
              <HelpTip text="金鑰型號的唯一識別碼（類似身分證型號），網站用來判斷你用的是哪一款硬體金鑰。" />
            </span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.aaguid ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="inline-flex items-center text-[var(--text-muted)]">
              最大訊息大小 (maxMsgSize)
              <HelpTip text="單次傳輸允許的最大資料量，數值足夠大才能支援多組金鑰或長帳號名稱。" />
            </span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.maxMsgSize ? `${info.maxMsgSize} bytes` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="inline-flex items-center text-[var(--text-muted)]">
              CTAP 韌體版號
              <HelpTip text="金鑰內建 FIDO2 模組的韌體版本編號。" />
            </span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.firmwareVersion ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="inline-flex items-center text-[var(--text-muted)]">
              支援擴充功能
              <HelpTip text="額外選配功能，例如 credProtect（保護憑證隱私）或 hmac-secret（離線金鑰衍生）。" />
            </span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">
              {info.extensions.length > 0 ? info.extensions.join(', ') : '無'}
            </span>
          </div>
        </Surface>
      </section>

      {/* Options */}
      <section className="space-y-2.5">
        <SectionTitle>
          <span className="inline-flex items-center">
            CTAP2 能力選項
            <HelpTip text="顯示此韌體啟用了哪些 FIDO2 / Passkey 核心功能。" />
          </span>
        </SectionTitle>
        <Surface className="grid grid-cols-1 divide-y divide-[var(--divider)] sm:grid-cols-2 sm:divide-y-0">
          {optionsList.map((opt, idx) => (
            <div
              key={opt.label}
              className={`flex items-center justify-between px-5 py-3 text-xs ${
                idx >= 2 ? 'sm:border-t sm:border-[var(--divider)]' : ''
              } ${idx % 2 === 1 ? 'sm:border-l sm:border-[var(--divider)]' : ''}`}
            >
              <span className="inline-flex items-center text-[var(--text-secondary)]">
                {opt.label}
                <HelpTip text={opt.help} />
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-primary)]">
                <StatusDot tone={opt.value ? 'success' : 'neutral'} />
                {opt.value === true ? '支援' : opt.value === false ? '關閉' : '—'}
              </span>
            </div>
          ))}
        </Surface>
      </section>

      <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-[11px] text-[var(--text-muted)]">
        <span>
          提示：若需在 Chrome / Edge 直接管理或刪除個別站台的 Passkey，可直接前往瀏覽器「設定 → 密碼與自動填入 → 安全金鑰管理」。
        </span>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onHidReset}>
          CTAP2 重置
        </Button>
      </div>
    </div>
  );
}
