import { ExternalLink } from 'lucide-react';
import { useI18n } from '../i18n';
import { SectionTitle, StatusDot, Surface } from './ui';

interface AboutPanelProps {
  coreVersion: string | null;
}

export function AboutPanel({ coreVersion }: AboutPanelProps) {
  const { t } = useI18n();
  const links = [
    {
      title: t('top.linkWebAuthn'),
      desc: t('about.linkWebAuthnDesc'),
      url: 'https://webauthn.io/profile',
    },
    {
      title: t('top.linkPicoKeys'),
      desc: t('about.linkPicoKeysDesc'),
      url: 'https://www.picokeys.com/',
    },
  ];

  return (
    <div className="space-y-7">
      <div className="flex items-center gap-4">
        <img
          src="./icon.png"
          alt="PicoKeys Config GUI"
          className="h-12 w-12 shrink-0 object-contain"
        />
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            PicoKeys Config GUI
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{t('about.subtitle')}</p>
        </div>
      </div>

      <section className="space-y-2.5">
        <SectionTitle>{t('about.links')}</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          {links.map((item) => (
            <button
              key={item.url}
              type="button"
              onClick={() => window.bokuNoKey?.openExternalLink?.(item.url)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-[var(--bg-surface-hover)]"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text-primary)]">{item.title}</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{item.desc}</div>
                <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">
                  {item.url}
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            </button>
          ))}
        </Surface>
      </section>

      <section className="space-y-2.5">
        <SectionTitle>{t('about.sysInfo')}</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">{t('about.coreStatus')}</span>
            <span className="inline-flex items-center gap-2 font-mono text-[11px] text-[var(--text-primary)]">
              <StatusDot tone={coreVersion ? 'success' : 'warning'} />
              {coreVersion ? `v${coreVersion}` : 'offline'}
            </span>
          </div>
          <div className="flex items-center justify-between px-5 py-3 text-xs">
            <span className="text-[var(--text-muted)]">{t('about.license')}</span>
            <span className="font-mono text-[11px] text-[var(--text-primary)]">AGPL-3.0</span>
          </div>
        </Surface>
      </section>

      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
        {t('about.disclaimer')}
      </p>
    </div>
  );
}
