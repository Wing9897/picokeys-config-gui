import { AlertCircle, Check, KeyRound, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getFeatureAvailability, type NavId } from './capabilities';
import { useI18n } from './i18n';
import { AboutPanel } from './components/AboutPanel';
import { ApduConsole } from './components/ApduConsole';
import { AuditPanel } from './components/AuditPanel';
import { ChipMatrixPanel } from './components/ChipMatrixPanel';
import { DangerZonePanel } from './components/DangerZonePanel';
import { DeviceOverview } from './components/DeviceOverview';
import { FeatureSidebar } from './components/FeatureSidebar';
import { HsmPanel } from './components/HsmPanel';
import { OathPanel } from './components/OathPanel';
import { OpenPgpPanel } from './components/OpenPgpPanel';
import { PasskeysPanel } from './components/PasskeysPanel';
import { PhyConfigPanel } from './components/PhyConfigPanel';
import { PivPanel } from './components/PivPanel';
import { SecureBootPanel } from './components/SecureBootPanel';
import { TopBar } from './components/TopBar';
import { Button } from './components/ui';
import { useDeviceManager } from './hooks/useDeviceManager';
import {
  getNextThemeId,
  getThemePreset,
  loadSavedTheme,
  saveTheme,
  type ThemeId,
} from './themes';

export function App() {
  const {
    coreVersion,
    pcscRunning,
    devices,
    selectedReader,
    setSelectedReader,
    deviceInfo,
    hsmDetails,
    secureBoot,
    scanning,
    loadingDetail,
    busy,
    toast,
    dismissToast,
    apduLogs,
    clearLogs,
    scanDevices,
    refreshDetails,
    actions,
  } = useDeviceManager();

  const [activeTab, setActiveTab] = useState<NavId>('overview');
  const [showConsole, setShowConsole] = useState(false);
  const [themeId, setThemeId] = useState<ThemeId>(loadSavedTheme);
  const theme = useMemo(() => getThemePreset(themeId), [themeId]);
  const { t } = useI18n();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme.id);
    saveTheme(theme.id);
    window.bokuNoKey?.setTitleBarTheme?.(theme.titleBarColor, theme.symbolColor).catch(() => {});
  }, [theme]);

  // If switching to a device that doesn't support the currently active tab, fall back to overview
  useEffect(() => {
    if (activeTab === 'chips' || activeTab === 'about') return;
    if (!deviceInfo) {
      setActiveTab('overview');
      return;
    }
    if (!getFeatureAvailability(activeTab, deviceInfo).enabled) {
      setActiveTab('overview');
    }
  }, [deviceInfo, activeTab]);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] transition-colors duration-150">
      {/* Unified Top Bar: Brand + Device Switcher + Settings Popover */}
      <TopBar
        devices={devices}
        selectedReader={selectedReader}
        scanning={scanning}
        coreVersion={coreVersion}
        theme={theme}
        showConsole={showConsole}
        onSelectDevice={setSelectedReader}
        onRefresh={() => scanDevices(false)}
        onSelectTheme={setThemeId}
        onCycleTheme={() => setThemeId((prev) => getNextThemeId(prev))}
        onToggleConsole={setShowConsole}
      />

      {/* Body: Categorized Feature Sidebar + Main Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <FeatureSidebar
          deviceInfo={deviceInfo}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
        />

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <main className="flex-1 overflow-y-auto px-8 py-8">
            {activeTab === 'about' ? (
              <div className="mx-auto max-w-2xl">
                <AboutPanel coreVersion={coreVersion} />
              </div>
            ) : activeTab === 'chips' ? (
              <div className="mx-auto max-w-4xl">
                <ChipMatrixPanel deviceInfo={deviceInfo} />
              </div>
            ) : !deviceInfo ? (
              <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_2px_8px_rgba(0,0,0,0.06)]">
                  <KeyRound className="h-6 w-6" strokeWidth={1.7} />
                </div>
                <h2 className="mt-5 text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  {t('home.title')}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {t('home.subtitle')}
                </p>

                {!pcscRunning && (
                  <p className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {t('home.pcscIdle')}
                  </p>
                )}

                <div className="mt-6">
                  <Button onClick={() => scanDevices(false)} disabled={scanning}>
                    {scanning ? t('home.scanning') : t('home.scan')}
                  </Button>
                </div>
              </div>
            ) : (
              <div key={selectedReader ?? 'none'} className="mx-auto max-w-3xl">
                {activeTab === 'overview' && (
                  <DeviceOverview
                    info={deviceInfo}
                    hsmDetails={hsmDetails}
                    onJumpToTab={setActiveTab}
                  />
                )}
                {activeTab === 'passkeys' && (
                  <PasskeysPanel
                    busy={busy}
                    onGetInfo={actions.fidoHidGetInfo}
                    onHidReset={actions.fidoHidReset}
                    onListCredentials={actions.fidoHidListCredentials}
                    onDeleteCredential={actions.fidoHidDeleteCredential}
                    onSetPin={actions.fidoHidSetPin}
                  />
                )}
                {activeTab === 'oath' && selectedReader && (
                  <OathPanel
                    reader={selectedReader}
                    hasOath={deviceInfo.hasOath}
                    busy={busy}
                    onRefresh={actions.oathGetStatus}
                    onValidatePassword={actions.oathValidatePassword}
                    onSetPassword={actions.oathSetPassword}
                    onCalculateOne={actions.oathCalculateOne}
                    onPutAccount={actions.oathPutAccount}
                    onDeleteAccount={actions.oathDeleteAccount}
                    onReset={actions.oathReset}
                  />
                )}
                {activeTab === 'hsm' && selectedReader && (
                  <HsmPanel
                    reader={selectedReader}
                    details={hsmDetails}
                    loading={loadingDetail}
                    busy={busy}
                    onRefresh={refreshDetails}
                    onVerifyPin={actions.hsmVerifyPin}
                    onChangePin={actions.hsmChangePin}
                    onUnblockPin={actions.hsmUnblockPin}
                    onInitialize={actions.hsmInitialize}
                    onSetOptions={actions.hsmSetOptions}
                    onSyncRtc={actions.hsmSyncRtc}
                    onGetRandom={actions.hsmGetRandom}
                    onDeleteObject={actions.hsmDeleteObject}
                    onImportDkekShare={actions.hsmImportDkekShare}
                    onGenerateKeypair={actions.hsmGenerateKeypair}
                    onWrapKey={actions.hsmWrapKey}
                    onUnwrapKey={actions.hsmUnwrapKey}
                  />
                )}
                {activeTab === 'piv' && (
                  <PivPanel
                    hasPiv={deviceInfo.hasPiv}
                    busy={busy}
                    onGetInfo={actions.pivGetInfo}
                    onVerifyPin={actions.pivVerifyPin}
                    onChangePin={actions.pivChangePin}
                    onGenerateKeypair={actions.pivGenerateKeypair}
                    onPutCertificate={actions.pivPutCertificate}
                    onAuthMgmtKey={actions.pivAuthMgmtKey}
                  />
                )}
                {activeTab === 'openpgp' && (
                  <OpenPgpPanel
                    hasOpenpgp={deviceInfo.hasOpenpgp}
                    busy={busy}
                    onGetInfo={actions.openPgpGetInfo}
                    onVerifyPin={actions.openPgpVerifyPin}
                    onChangePin={actions.openPgpChangePin}
                    onGenerateKeypair={actions.openPgpGenerateKeypair}
                    onUpdateMetadata={actions.openPgpUpdateMetadata}
                  />
                )}
                {activeTab === 'phy' && (
                  <PhyConfigPanel
                    hasRescue={deviceInfo.hasRescue}
                    busy={busy}
                    onApply={actions.applyPhyConfig}
                    onRead={actions.readPhyConfig}
                  />
                )}
                {activeTab === 'secureboot' && selectedReader && (
                  <SecureBootPanel
                    platform={deviceInfo.platform}
                    hasRescue={deviceInfo.hasRescue}
                    status={secureBoot}
                    loading={loadingDetail}
                    busy={busy}
                    onRefresh={refreshDetails}
                    onEnable={actions.enableSecureBoot}
                  />
                )}
                {activeTab === 'audit' && (
                  <AuditPanel
                    info={deviceInfo}
                    hsmDetails={hsmDetails}
                    secureBoot={secureBoot}
                  />
                )}
                {activeTab === 'reset' && (
                  <DangerZonePanel
                    hasFido={deviceInfo.hasFido}
                    hasHsm={deviceInfo.hasHsm}
                    busy={busy}
                    onFidoReset={actions.fidoReset}
                    onGoToHsm={() => setActiveTab('hsm')}
                  />
                )}
              </div>
            )}
          </main>

          {/* Optional APDU Console (toggled from Settings icon) */}
          {showConsole && (
            <ApduConsole
              logs={apduLogs}
              onClear={clearLogs}
              onClose={() => setShowConsole(false)}
            />
          )}
        </div>
      </div>

      {/* Floating Minimal Toast */}
      {toast && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2">
          <div
            className={`pointer-events-auto flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs shadow-lg backdrop-blur-xl ${
              toast.type === 'success'
                ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                : 'border-rose-500/35 bg-rose-500/15 text-rose-500'
            }`}
          >
            {toast.type === 'success' ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
            )}
            <span>{toast.message}</span>
            <button
              onClick={dismissToast}
              className="ml-1 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
