import {
  Clock,
  Cpu,
  CreditCard,
  FileKey2,
  Fingerprint,
  Info,
  LayoutDashboard,
  Lock,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  type LucideIcon,
} from 'lucide-react';
import { getChipProfile, getFeatureAvailability, type NavId } from '../capabilities';
import { useI18n, type MessageKey } from '../i18n';
import type { DeviceInfo } from '../types';

interface NavGroup {
  titleKey: MessageKey;
  items: { id: NavId; labelKey: MessageKey; icon: LucideIcon; danger?: boolean }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    titleKey: 'nav.group.device',
    items: [
      { id: 'overview', labelKey: 'nav.overview', icon: LayoutDashboard },
      { id: 'chips', labelKey: 'nav.chips', icon: Cpu },
    ],
  },
  {
    titleKey: 'nav.group.credentials',
    items: [
      { id: 'passkeys', labelKey: 'nav.passkeys', icon: Fingerprint },
      { id: 'oath', labelKey: 'nav.oath', icon: Clock },
      { id: 'hsm', labelKey: 'nav.hsm', icon: Shield },
      { id: 'piv', labelKey: 'nav.piv', icon: CreditCard },
      { id: 'openpgp', labelKey: 'nav.openpgp', icon: FileKey2 },
    ],
  },
  {
    titleKey: 'nav.group.protection',
    items: [
      { id: 'audit', labelKey: 'nav.audit', icon: ShieldCheck },
      { id: 'secureboot', labelKey: 'nav.secureboot', icon: Lock },
    ],
  },
  {
    titleKey: 'nav.group.system',
    items: [
      { id: 'phy', labelKey: 'nav.phy', icon: Sliders },
      { id: 'reset', labelKey: 'nav.reset', icon: RotateCcw, danger: true },
      { id: 'about', labelKey: 'nav.about', icon: Info },
    ],
  },
];

interface FeatureSidebarProps {
  deviceInfo: DeviceInfo | null;
  activeTab: NavId;
  onSelectTab: (tab: NavId) => void;
}

export function FeatureSidebar({ deviceInfo, activeTab, onSelectTab }: FeatureSidebarProps) {
  const { lang, t } = useI18n();
  const chip = deviceInfo ? getChipProfile(deviceInfo.platform) : null;

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-colors duration-150">
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.titleKey} className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {t(group.titleKey)}
            </div>

            {group.items.map((item) => {
              const Icon = item.icon;
              const avail = getFeatureAvailability(item.id, deviceInfo, lang);
              const active = activeTab === item.id && avail.enabled;
              const label = t(item.labelKey);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!avail.enabled}
                  title={avail.enabled ? label : avail.reason}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    active
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-[var(--border-subtle)]'
                      : avail.enabled
                        ? item.danger
                          ? 'text-rose-500/90 hover:bg-rose-500/10 hover:text-rose-500'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]'
                        : 'cursor-not-allowed text-[var(--text-muted)] opacity-45'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                    <span className="truncate">{label}</span>
                  </span>

                  {!avail.enabled && avail.shortTag && (
                    <span className="shrink-0 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-muted)]">
                      {avail.shortTag}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Subtle Chip Footer */}
      {chip && (
        <div className="border-t border-[var(--border-subtle)] px-4 py-3 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center justify-between">
            <span>{t('nav.chipArch')}</span>
            <span className="font-mono font-medium text-[var(--text-secondary)]">{chip.id}</span>
          </div>
          <div className="mt-0.5 truncate text-[10px] opacity-80">{chip.hwCrypto}</div>
        </div>
      )}
    </aside>
  );
}
