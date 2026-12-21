import {
  Check,
  ChevronDown,
  ExternalLink,
  Globe,
  KeyRound,
  Palette,
  RefreshCw,
  Settings,
  Shield,
  Terminal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { THEMES, type ThemeId, type ThemePreset } from '../themes';
import type { DeviceSummary } from '../types';
import { StatusDot, Switch } from './ui';

interface TopBarProps {
  devices: DeviceSummary[];
  selectedReader: string | null;
  scanning: boolean;
  coreVersion: string | null;
  theme: ThemePreset;
  showConsole: boolean;
  onSelectDevice: (reader: string) => void;
  onRefresh: () => void;
  onSelectTheme: (id: ThemeId) => void;
  onCycleTheme: () => void;
  onToggleConsole: (show: boolean) => void;
}

export function TopBar({
  devices,
  selectedReader,
  scanning,
  coreVersion,
  theme,
  showConsole,
  onSelectDevice,
  onRefresh,
  onSelectTheme,
  onCycleTheme,
  onToggleConsole,
}: TopBarProps) {
  const [devMenuOpen, setDevMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { lang, setLang, t, tr } = useI18n();

  const devMenuRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const activeDevice = devices.find((d) => d.reader === selectedReader) ?? null;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (devMenuRef.current && !devMenuRef.current.contains(e.target as Node)) {
        setDevMenuOpen(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDevMenuOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <header className="app-drag relative z-30 flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 pr-36 transition-colors duration-150">
      {/* Left: Brand + Device Switcher */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2 pr-1">
          <img
            src="./icon.png"
            alt="PicoKeys Config GUI"
            className="h-6 w-6 object-contain"
          />
          <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
            PicoKeys Config GUI
          </span>
        </div>

        <span className="h-4 w-px bg-[var(--border-subtle)]" />

        {/* Device Switcher Dropdown */}
        <div ref={devMenuRef} className="app-no-drag relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDevMenuOpen((v) => !v)}
            className="inline-flex h-8 max-w-xs items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs transition hover:bg-[var(--bg-surface-hover)]"
          >
            <StatusDot tone={activeDevice ? 'success' : 'neutral'} />
            {activeDevice ? (
              <>
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {activeDevice.productType}
                </span>
                {activeDevice.platform && (
                  <span className="shrink-0 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                    {activeDevice.platform}
                  </span>
                )}
                {activeDevice.version && (
                  <span className="hidden shrink-0 font-mono text-[10px] text-[var(--text-muted)] sm:inline">
                    v{activeDevice.version}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[var(--text-muted)]">
                {scanning ? t('home.scanning') : t('top.noDevice')}
              </span>
            )}
            <ChevronDown className="ml-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={scanning}
            title={t('top.refresh')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          </button>

          {devMenuOpen && (
            <div className="absolute top-10 left-0 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-xl">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                {tr(`已連接裝置 (${devices.length})`, `Connected Devices (${devices.length})`)}
              </div>
              {devices.length === 0 ? (
                <div className="px-2.5 py-4 text-center text-xs text-[var(--text-muted)]">
                  {tr('尚未偵測到 Pico Key 裝置', 'No Pico Key detected')}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {devices.map((dev) => {
                    const selected = dev.reader === selectedReader;
                    return (
                      <button
                        key={dev.reader}
                        type="button"
                        onClick={() => {
                          onSelectDevice(dev.reader);
                          setDevMenuOpen(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                          selected
                            ? 'bg-[var(--bg-pill)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--bg-badge)] text-[var(--text-primary)]">
                          {dev.hasHsm ? (
                            <Shield className="h-3.5 w-3.5" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium">{dev.productType}</div>
                          <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                            {dev.platform ?? tr('未知', 'Unknown')}
                            {dev.version ? ` · v${dev.version}` : ''}
                            {dev.serial ? ` · SN ${dev.serial}` : ''}
                          </div>
                        </div>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Settings Icon & Popover */}
      <div ref={settingsRef} className="app-no-drag relative">
        <button
          type="button"
          onClick={() => setSettingsOpen((v) => !v)}
          title={tr('系統設定', 'Settings')}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
            settingsOpen
              ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>

        {settingsOpen && (
          <div className="absolute top-10 right-0 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-xl">
            <div className="flex items-center justify-between pb-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Globe className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                {t('top.language')}
              </span>
              <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  className={`rounded-md px-2 py-0.5 transition ${
                    lang === 'zh'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  繁中
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`rounded-md px-2 py-0.5 transition ${
                    lang === 'en'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--divider)] pb-2.5 pt-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Palette className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                {t('top.theme')}
              </span>
              <button
                type="button"
                onClick={onCycleTheme}
                className="text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
              >
                {t('top.cycleTheme')}
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5 pb-3.5">
              {THEMES.map((preset) => {
                const active = preset.id === theme.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    onClick={() => onSelectTheme(preset.id)}
                    className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition ${
                      active
                        ? 'border-[var(--text-primary)] bg-[var(--bg-pill)]'
                        : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <span
                      className="h-4 w-4 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: preset.swatch }}
                    />
                    <span className="text-[10px] leading-none text-[var(--text-secondary)]">
                      {preset.label.slice(0, 2)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 border-t border-[var(--divider)] pt-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Terminal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  {t('top.console')}
                </span>
                <Switch checked={showConsole} onChange={onToggleConsole} />
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-2">
                  <StatusDot tone={coreVersion ? 'success' : 'warning'} />
                  Rust Core
                </span>
                <span className="font-mono tabular-nums">
                  {coreVersion ? `v${coreVersion}` : 'offline'}
                </span>
              </div>
            </div>

            <div className="mt-3 space-y-1 border-t border-[var(--divider)] pt-2.5">
              <div className="px-1 text-[10px] font-medium text-[var(--text-muted)]">
                {t('top.quickLinks')}
              </div>
              <button
                type="button"
                onClick={() => window.bokuNoKey?.openExternalLink?.('https://webauthn.io/profile')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <span>{t('top.linkWebAuthn')}</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </button>
              <button
                type="button"
                onClick={() => window.bokuNoKey?.openExternalLink?.('https://www.picokeys.com/')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <span>{t('top.linkPicoKeys')}</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
