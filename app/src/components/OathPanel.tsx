import { Check, ChevronDown, ChevronRight, Copy, Lock, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { OathPutAccountParams, OathStatus } from '../types';
import { Button, HelpTip, SectionTitle, SelectInput, Surface, Switch, TextInput } from './ui';

function getTotpRemaining(period = 30): number {
  const nowSec = Math.floor(Date.now() / 1000);
  return period - (nowSec % period);
}

interface OathPanelProps {
  reader: string;
  hasOath: boolean;
  busy: boolean;
  onRefresh: () => Promise<OathStatus | null>;
  onValidatePassword: (password: string) => Promise<OathStatus | null>;
  onSetPassword: (newPassword: string | null) => Promise<boolean>;
  onCalculateOne: (name: string, period: number) => Promise<string | null>;
  onPutAccount: (params: OathPutAccountParams) => Promise<boolean>;
  onDeleteAccount: (name: string) => Promise<boolean>;
  onReset: () => Promise<boolean>;
}

function parseOtpAuthUri(uri: string): Partial<OathPutAccountParams> | null {
  try {
    const parsed = new URL(uri.trim());
    if (parsed.protocol !== 'otpauth:') return null;
    const oathType = parsed.host.toUpperCase() === 'HOTP' ? 'HOTP' : 'TOTP';
    const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    let issuer = parsed.searchParams.get('issuer') ?? undefined;
    let name = rawLabel;
    if (rawLabel.includes(':')) {
      const [iss, acc] = rawLabel.split(':', 2);
      if (!issuer) issuer = iss.trim();
      name = acc.trim();
    }
    const secretBase32 = parsed.searchParams.get('secret') ?? '';
    const algParam = (parsed.searchParams.get('algorithm') ?? 'SHA1').toUpperCase();
    const algorithm =
      algParam === 'SHA256' ? 'SHA256' : algParam === 'SHA512' ? 'SHA512' : 'SHA1';
    const digits = parsed.searchParams.get('digits') === '8' ? 8 : 6;
    return { oathType, issuer, name, secretBase32, algorithm, digits };
  } catch {
    return null;
  }
}

export function OathPanel({
  reader,
  hasOath,
  busy,
  onRefresh,
  onValidatePassword,
  onSetPassword,
  onCalculateOne,
  onPutAccount,
  onDeleteAccount,
  onReset,
}: OathPanelProps) {
  const { tr } = useI18n();
  const [status, setStatus] = useState<OathStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [remaining, setRemaining] = useState(() => getTotpRemaining(30));
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const lastStepRef = useRef<number>(Math.floor(Date.now() / 30000));

  const [showAdd, setShowAdd] = useState(false);
  const [uriInput, setUriInput] = useState('');
  const [issuer, setIssuer] = useState('');
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const [oathType, setOathType] = useState<'TOTP' | 'HOTP'>('TOTP');
  const [algorithm, setAlgorithm] = useState<'SHA1' | 'SHA256' | 'SHA512'>('SHA1');
  const [digits, setDigits] = useState<6 | 8>(6);
  const [touchRequired, setTouchRequired] = useState(false);

  const [unlockPassword, setUnlockPassword] = useState('');
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');

  const loadStatus = useCallback(async () => {
    if (!hasOath) return;
    setLoading(true);
    try {
      const data = await onRefresh();
      if (data) {
        setStatus(data);
        setRemaining(data.periodRemaining || 30);
      }
    } finally {
      setLoading(false);
    }
  }, [hasOath, onRefresh]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  // Wall-clock synced countdown ticker: never drifts and only reloads when the 30s step rolls over
  const hasAccounts = (status?.accounts.length ?? 0) > 0;
  useEffect(() => {
    if (!hasAccounts) return;
    lastStepRef.current = Math.floor(Date.now() / 30000);
    setRemaining(getTotpRemaining(30));

    const timer = setInterval(() => {
      const currentStep = Math.floor(Date.now() / 30000);
      setRemaining(getTotpRemaining(30));
      if (currentStep !== lastStepRef.current) {
        lastStepRef.current = currentStep;
        loadStatus();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [hasAccounts, loadStatus]);

  if (!hasOath) {
    return (
      <Surface className="p-10 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">此韌體未包含 OATH 模組</p>
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">
          請使用包含 YKOATH 的 Pico FIDO 韌體以管理 TOTP / HOTP 驗證器帳號。
        </p>
      </Surface>
    );
  }

  const handleCopy = (id: string, code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleParseUri = (val: string) => {
    setUriInput(val);
    const parsed = parseOtpAuthUri(val);
    if (parsed) {
      if (parsed.issuer) setIssuer(parsed.issuer);
      if (parsed.name) setName(parsed.name);
      if (parsed.secretBase32) setSecret(parsed.secretBase32);
      if (parsed.oathType) setOathType(parsed.oathType);
      if (parsed.algorithm) setAlgorithm(parsed.algorithm);
      if (parsed.digits) setDigits(parsed.digits);
    }
  };

  const handleAdd = async () => {
    const ok = await onPutAccount({
      reader,
      issuer: issuer.trim() || undefined,
      name: name.trim(),
      secretBase32: secret.trim(),
      oathType,
      algorithm,
      digits,
      touchRequired,
    });
    if (ok) {
      setUriInput('');
      setIssuer('');
      setName('');
      setSecret('');
      setShowAdd(false);
      await loadStatus();
    }
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
            {tr('OATH 動態口令驗證器', 'OATH Authenticator (TOTP / HOTP)')}
            <HelpTip text={tr('把 2FA 驗證碼（TOTP / HOTP）存在硬體金鑰裡，需要時才計算，不怕手機遺失或備份外洩。', 'Store 2FA TOTP/HOTP secrets securely on your hardware key instead of your phone.')} />
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            YKOATH v{status?.version ?? '—'} · 剩餘{' '}
            <span className="font-mono tabular-nums text-[var(--text-primary)]">{remaining}s</span>{' '}
            更新
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadStatus} disabled={loading || busy}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {tr('重新整理', 'Refresh')}
          </Button>
          <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            {tr('新增帳號', 'Add Account')}
          </Button>
        </div>
      </div>

      {/* Add account drawer */}
      {showAdd && (
        <Surface className="space-y-4 p-5">
          <SectionTitle>新增 TOTP / HOTP 帳號</SectionTitle>
          <div>
            <label className="text-[11px] text-[var(--text-muted)]">
              快速貼上 otpauth:// URI（選填）
            </label>
            <TextInput
              mono
              value={uriInput}
              onChange={(e) => handleParseUri(e.target.value)}
              placeholder="otpauth://totp/GitHub:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">服務名稱 / Issuer</label>
              <TextInput
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="例如 GitHub"
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">帳號名稱</label>
              <TextInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如 alice@example.com"
                className="mt-1"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] text-[var(--text-muted)]">Base32 密鑰</label>
            <TextInput
              mono
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="例如 JBSWY3DPEHPK3PXP"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">類型</label>
              <SelectInput
                value={oathType}
                onChange={(e) => setOathType(e.target.value as 'TOTP' | 'HOTP')}
                className="mt-1"
              >
                <option value="TOTP">TOTP (時間型)</option>
                <option value="HOTP">HOTP (計數型)</option>
              </SelectInput>
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">雜湊演算法</label>
              <SelectInput
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value as 'SHA1' | 'SHA256' | 'SHA512')}
                className="mt-1"
              >
                <option value="SHA1">SHA-1</option>
                <option value="SHA256">SHA-256</option>
                <option value="SHA512">SHA-512</option>
              </SelectInput>
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">位數</label>
              <SelectInput
                value={digits}
                onChange={(e) => setDigits(Number(e.target.value) as 6 | 8)}
                className="mt-1"
              >
                <option value={6}>6 碼</option>
                <option value={8}>8 碼</option>
              </SelectInput>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--text-secondary)]">
              <Switch checked={touchRequired} onChange={setTouchRequired} />
              要求實體按鍵確認
            </label>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setShowAdd(false)}>
                取消
              </Button>
              <Button
                size="sm"
                disabled={busy || !name.trim() || !secret.trim()}
                onClick={handleAdd}
              >
                寫入裝置
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {/* TOTP period progress bar */}
      {hasAccounts && !status?.requiresPassword && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-pill)]">
          <div
            className="h-full rounded-full transition-all duration-500 ease-linear"
            style={{
              width: `${Math.max(0, Math.min(100, (remaining / 30) * 100))}%`,
              backgroundColor: remaining <= 5 ? '#f43f5e' : 'var(--btn-primary-bg)',
            }}
          />
        </div>
      )}

      {/* Account list */}
      {status?.requiresPassword ? (
        <Surface className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-badge)] text-[var(--text-primary)]">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                OATH 模組已啟用密碼保護
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                請輸入 OATH 密碼以解鎖動態口令列表，若遺失密碼可重置 OATH 空間。
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <TextInput
              type="password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder="輸入 OATH 密碼"
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && unlockPassword) {
                  const unlocked = await onValidatePassword(unlockPassword);
                  if (unlocked) {
                    setStatus(unlocked);
                    setRemaining(unlocked.periodRemaining || 30);
                    setUnlockPassword('');
                  }
                }
              }}
            />
            <Button
              disabled={busy || !unlockPassword}
              onClick={async () => {
                const unlocked = await onValidatePassword(unlockPassword);
                if (unlocked) {
                  setStatus(unlocked);
                  setRemaining(unlocked.periodRemaining || 30);
                  setUnlockPassword('');
                }
              }}
            >
              解鎖
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                if (await onReset()) await loadStatus();
              }}
            >
              重置 OATH
            </Button>
          </div>
        </Surface>
      ) : (
        <Surface className="divide-y divide-[var(--divider)]">
          {!status || status.accounts.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              目前尚未儲存任何 OATH 帳號，點擊右上角「新增帳號」開始設定。
            </div>
          ) : (
            status.accounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-[var(--bg-surface-hover)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {acc.issuer ?? acc.name}
                    </span>
                    <span className="rounded bg-[var(--bg-badge)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {acc.oathType} · {acc.algorithm}
                    </span>
                  </div>
                  {acc.issuer && (
                    <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                      {acc.name}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  {acc.code ? (
                    <button
                      type="button"
                      onClick={() => handleCopy(acc.id, acc.code!)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-3 py-1 font-mono text-sm font-semibold tracking-widest tabular-nums text-[var(--text-primary)] transition hover:bg-[var(--bg-pill)]"
                      title="點擊複製驗證碼"
                    >
                      {acc.code}
                      {copiedId === acc.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3 opacity-50" />
                      )}
                    </button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        const code = await onCalculateOne(acc.id, acc.period);
                        if (code) {
                          setStatus((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  accounts: prev.accounts.map((item) =>
                                    item.id === acc.id ? { ...item, code } : item,
                                  ),
                                }
                              : prev,
                          );
                        }
                      }}
                    >
                      計算
                    </Button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    title="刪除此帳號"
                    onClick={async () => {
                      if (await onDeleteAccount(acc.id)) {
                        await loadStatus();
                      }
                    }}
                    className="rounded-md p-1.5 text-[var(--text-muted)] transition hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </Surface>
      )}

      {/* Collapsible OATH password protection */}
      {status && !status.requiresPassword && (
        <Surface>
          <button
            type="button"
            onClick={() => setShowPasswordSection((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {tr('OATH 密碼保護', 'OATH Password Protection')}
              </span>
              <HelpTip text={tr('加上密碼後，別人即使撿到你的金鑰，也無法讀取或新增你的 2FA 驗證碼。', 'Protect your OATH accounts with a password derived via PBKDF2-HMAC-SHA1.')} />
              <span className="text-[11px] text-[var(--text-muted)]">
                {status.saltHex ? '可設定或移除存取密碼' : '此韌體不支援密碼保護'}
              </span>
            </div>
            {showPasswordSection ? (
              <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
            )}
          </button>

          {showPasswordSection && (
            <div className="space-y-3 border-t border-[var(--divider)] px-5 py-4">
            <p className="text-[11px] text-[var(--text-muted)]">
              設定後每次讀取或新增帳號皆需輸入密碼驗證。
            </p>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <TextInput
                  type="password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="輸入新的 OATH 密碼"
                />
                <Button
                  size="sm"
                  disabled={busy || !newPasswordInput.trim()}
                  onClick={async () => {
                    if (await onSetPassword(newPasswordInput.trim())) {
                      setNewPasswordInput('');
                      await loadStatus();
                    }
                  }}
                >
                  設定密碼
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    if (await onSetPassword(null)) {
                      setNewPasswordInput('');
                      await loadStatus();
                    }
                  }}
                >
                  移除密碼
                </Button>
              </div>
            </div>
          )}
        </Surface>
      )}

      {/* OATH Reset */}
      {status && status.accounts.length > 0 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-[11px] text-[var(--text-muted)]">
            清空所有動態口令與密碼。
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (await onReset()) await loadStatus();
            }}
          >
            重置 OATH
          </Button>
        </div>
      )}
    </div>
  );
}
