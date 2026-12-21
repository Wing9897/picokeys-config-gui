import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { PhyConfigPatch } from '../types';
import {
  Button,
  HelpTip,
  SectionTitle,
  SelectInput,
  Surface,
  Switch,
  TextInput,
} from './ui';

interface PhyConfigPanelProps {
  hasRescue: boolean;
  busy: boolean;
  onApply: (patch: PhyConfigPatch) => Promise<boolean>;
  onRead: () => Promise<PhyConfigPatch | null>;
}

const USB_PRESETS = [
  { id: 'custom', label: '自訂 Hex', vid: '', pid: '' },
  { id: 'generic', label: '通用裝置 (0000:0000)', vid: '0000', pid: '0000' },
  { id: 'nitro-hsm', label: 'Nitrokey HSM (20A0:4230)', vid: '20A0', pid: '4230' },
  { id: 'nitro-fido2', label: 'Nitrokey FIDO2 (20A0:42B1)', vid: '20A0', pid: '42B1' },
  { id: 'yubikey', label: 'YubiKey 4/5 (1050:0407)', vid: '1050', pid: '0407' },
];

const LED_DRIVERS = [
  { id: 'gpio-25', label: '標準 GPIO 直驅 (Pin 25)', driver: 1, defaultPin: 25, customPin: false },
  { id: 'ws2812-16', label: 'WS2812 預設 (Pin 16)', driver: 3, defaultPin: 16, customPin: false },
  { id: 'cyw43', label: 'Pico W / CYW43 (Pin 0)', driver: 4, defaultPin: 0, customPin: false },
  { id: 'pimoroni', label: 'Pimoroni (內建腳位)', driver: 2, defaultPin: null, customPin: false },
  { id: 'neopixel', label: 'NeoPixel (自訂腳位)', driver: 5, defaultPin: 16, customPin: true },
  { id: 'gpio-custom', label: '通用 GPIO (自訂腳位)', driver: 1, defaultPin: 25, customPin: true },
  { id: 'ws2812-custom', label: '通用 WS2812 (自訂腳位)', driver: 3, defaultPin: 16, customPin: true },
  { id: 'disabled', label: '停用 LED', driver: 0xff, defaultPin: null, customPin: false },
];

export function PhyConfigPanel({ hasRescue, busy, onApply, onRead }: PhyConfigPanelProps) {
  const { tr } = useI18n();
  const [current, setCurrent] = useState<PhyConfigPatch | null>(null);
  const [reading, setReading] = useState(false);

  const loadCurrent = useCallback(async () => {
    if (!hasRescue) return;
    setReading(true);
    try {
      setCurrent(await onRead());
    } finally {
      setReading(false);
    }
  }, [hasRescue, onRead]);

  useEffect(() => {
    loadCurrent();
  }, [loadCurrent]);

  const [editName, setEditName] = useState(false);
  const [productName, setProductName] = useState('');

  const [editUsb, setEditUsb] = useState(false);
  const [usbPreset, setUsbPreset] = useState('nitro-hsm');
  const [vidHex, setVidHex] = useState('20A0');
  const [pidHex, setPidHex] = useState('4230');

  const [editLedDriver, setEditLedDriver] = useState(false);
  const [ledDriverId, setLedDriverId] = useState('gpio-25');
  const [customGpio, setCustomGpio] = useState(25);

  const [editBrightness, setEditBrightness] = useState(false);
  const [brightness, setBrightness] = useState(128);

  const [editLedOpts, setEditLedOpts] = useState(false);
  const [optSteady, setOptSteady] = useState(false);
  const [optDimmable, setOptDimmable] = useState(false);
  const [optDisablePowerReset, setOptDisablePowerReset] = useState(false);

  const [editTimeout, setEditTimeout] = useState(false);
  const [presenceTimeout, setPresenceTimeout] = useState(15);

  const [editCurves, setEditCurves] = useState(false);
  const [curveP256, setCurveP256] = useState(true);
  const [curveK1, setCurveK1] = useState(false);
  const [curveEd25519, setCurveEd25519] = useState(true);

  const selectedDriver = LED_DRIVERS.find((d) => d.id === ledDriverId) ?? LED_DRIVERS[0];

  const resetAllToggles = () => {
    setEditName(false);
    setEditUsb(false);
    setEditLedDriver(false);
    setEditBrightness(false);
    setEditLedOpts(false);
    setEditTimeout(false);
    setEditCurves(false);
  };

  const { patch, errors } = useMemo(() => {
    const p: PhyConfigPatch = {};
    const errs: string[] = [];

    if (editName) {
      if (!productName.trim()) {
        errs.push('產品名稱不可為空白');
      } else if (!/^[\x20-\x7E]+$/.test(productName)) {
        errs.push('產品名稱僅支援標準 ASCII 字元');
      } else if (productName.length > 14) {
        errs.push('產品名稱長度不可超過 14 字元');
      } else {
        p.productName = productName;
      }
    }

    if (editUsb) {
      const hexRegex = /^[0-9a-fA-F]{1,4}$/;
      if (!hexRegex.test(vidHex.trim()) || !hexRegex.test(pidHex.trim())) {
        errs.push('VID 與 PID 必須為有效的 16 進位數值（最多 4 碼）');
      } else {
        p.vid = parseInt(vidHex.trim(), 16);
        p.pid = parseInt(pidHex.trim(), 16);
      }
    }

    if (editBrightness) p.ledBrightness = Math.max(0, Math.min(255, brightness));

    if (editLedOpts) {
      let opts = 0;
      if (optDimmable) opts |= 0x02;
      if (optDisablePowerReset) opts |= 0x04;
      if (optSteady) opts |= 0x08;
      p.opts = opts;
    }

    if (editTimeout) p.presenceTimeout = Math.max(0, Math.min(255, presenceTimeout));

    if (editLedDriver) {
      p.ledDriver = selectedDriver.driver;
      if (selectedDriver.customPin) {
        p.ledGpio = Math.max(0, Math.min(255, customGpio));
      } else if (selectedDriver.defaultPin !== null) {
        p.ledGpio = selectedDriver.defaultPin;
      }
    }

    if (editCurves) {
      let curves = 0;
      if (curveP256) curves |= 0x01;
      if (curveK1) curves |= 0x08;
      if (curveEd25519) curves |= 0x80;
      if (curves === 0) {
        errs.push('至少須啟用一條 ECC 曲線');
      } else {
        p.curves = curves;
      }
    }

    return { patch: p, errors: errs };
  }, [
    editName,
    productName,
    editUsb,
    vidHex,
    pidHex,
    editBrightness,
    brightness,
    editLedOpts,
    optSteady,
    optDimmable,
    optDisablePowerReset,
    editTimeout,
    presenceTimeout,
    editLedDriver,
    selectedDriver,
    customGpio,
    editCurves,
    curveP256,
    curveK1,
    curveEd25519,
  ]);

  const changeCount = Object.keys(patch).length;
  const anyEnabled =
    editName ||
    editUsb ||
    editLedDriver ||
    editBrightness ||
    editLedOpts ||
    editTimeout ||
    editCurves;

  if (!hasRescue) {
    return (
      <Surface className="p-10 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">此裝置未支援 Rescue PHY 配置</p>
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">
          PHY 硬體配置需要 Pico Rescue Applet（Pico FIDO 與 Pico HSM 皆支援）。
        </p>
      </Surface>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        開啟右側開關以修改指定項目，未開啟的欄位將完整保留裝置原有設定。寫入完成後請重新插拔裝置。
      </p>

      <section className="space-y-2.5">
        <SectionTitle>
          <span className="inline-flex items-center">
            {tr('目前裝置設定', 'Current Device Config')}
            <HelpTip text={tr('直接從裝置讀回的硬體配置（唯讀），修改前可先確認現值。未設定的欄位代表使用韌體預設。', 'Live read-only snapshot from the device. Unset fields use firmware defaults.')} />
          </span>
        </SectionTitle>
        <Surface className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--text-muted)]">
              {tr('由裝置即時讀取', 'Read directly from device')}
            </span>
            <Button variant="secondary" size="sm" onClick={loadCurrent} disabled={reading || busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${reading ? 'animate-spin' : ''}`} />
              {tr('重新讀取', 'Refresh')}
            </Button>
          </div>
          {current ? (
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
              {[
                {
                  label: 'USB VID:PID',
                  value:
                    current.vid != null && current.pid != null
                      ? `${current.vid.toString(16).toUpperCase().padStart(4, '0')}:${current.pid.toString(16).toUpperCase().padStart(4, '0')}`
                      : '韌體預設',
                },
                { label: '產品名稱', value: current.productName ?? '韌體預設' },
                { label: 'LED 驅動', value: current.ledDriver != null ? String(current.ledDriver) : '韌體預設' },
                { label: 'LED GPIO', value: current.ledGpio != null ? String(current.ledGpio) : '韌體預設' },
                { label: 'LED 亮度', value: current.ledBrightness != null ? String(current.ledBrightness) : '韌體預設' },
                { label: '行為旗標', value: current.opts != null ? `0x${current.opts.toString(16).toUpperCase().padStart(4, '0')}` : '韌體預設' },
                { label: '觸摸逾時', value: current.presenceTimeout != null ? `${current.presenceTimeout} 秒` : '韌體預設' },
                { label: '橢圓曲線', value: current.curves != null ? `0x${current.curves.toString(16).toUpperCase()}` : '韌體預設' },
              ].map((row) => (
                <div key={row.label}>
                  <div className="text-[11px] text-[var(--text-muted)]">{row.label}</div>
                  <div className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">{row.value}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)]">
              {reading ? '讀取中…' : '此韌體不支援讀回或讀取失敗。'}
            </div>
          )}
        </Surface>
      </section>

      <section className="space-y-2.5">
        <SectionTitle>USB 身份</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">產品名稱</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  USB 描述符名稱（最多 14 個 ASCII 字元）
                </div>
              </div>
              <Switch checked={editName} onChange={setEditName} />
            </div>
            {editName && (
              <div className="mt-3.5">
                <TextInput
                  mono
                  maxLength={14}
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="例如 PicoHSM 或 MyKey"
                />
              </div>
            )}
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">USB VID / PID</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  自訂或套用相容裝置預設（Nitrokey / YubiKey）
                </div>
              </div>
              <Switch checked={editUsb} onChange={setEditUsb} />
            </div>
            {editUsb && (
              <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1.4fr_1fr_1fr]">
                <SelectInput
                  value={usbPreset}
                  onChange={(e) => {
                    const id = e.target.value;
                    setUsbPreset(id);
                    const found = USB_PRESETS.find((p) => p.id === id);
                    if (found && found.vid && found.pid) {
                      setVidHex(found.vid);
                      setPidHex(found.pid);
                    }
                  }}
                >
                  {USB_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </SelectInput>
                <TextInput
                  mono
                  maxLength={4}
                  value={vidHex}
                  onChange={(e) => {
                    setUsbPreset('custom');
                    setVidHex(e.target.value.toUpperCase());
                  }}
                  placeholder="VID (Hex)"
                />
                <TextInput
                  mono
                  maxLength={4}
                  value={pidHex}
                  onChange={(e) => {
                    setUsbPreset('custom');
                    setPidHex(e.target.value.toUpperCase());
                  }}
                  placeholder="PID (Hex)"
                />
              </div>
            )}
          </div>
        </Surface>
      </section>

      <section className="space-y-2.5">
        <SectionTitle>LED 與觸摸按鍵</SectionTitle>
        <Surface className="divide-y divide-[var(--divider)]">
          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">LED 驅動與腳位</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  選擇開發板對應的 LED 驅動晶片或 GPIO
                </div>
              </div>
              <Switch checked={editLedDriver} onChange={setEditLedDriver} />
            </div>
            {editLedDriver && (
              <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <SelectInput
                  value={ledDriverId}
                  onChange={(e) => setLedDriverId(e.target.value)}
                >
                  {LED_DRIVERS.map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.label}
                    </option>
                  ))}
                </SelectInput>
                {selectedDriver.customPin && (
                  <TextInput
                    type="number"
                    mono
                    min={0}
                    max={255}
                    value={customGpio}
                    onChange={(e) => setCustomGpio(Number(e.target.value))}
                    placeholder="GPIO 編號"
                  />
                )}
              </div>
            )}
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">LED 亮度</div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {editBrightness ? `${brightness} / 255` : '保持原有設定'}
                </div>
              </div>
              <Switch checked={editBrightness} onChange={setEditBrightness} />
            </div>
            {editBrightness && (
              <div className="mt-3.5">
                <input
                  type="range"
                  min={0}
                  max={255}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-[var(--btn-primary-bg)]"
                />
              </div>
            )}
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">LED 行為旗標</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  常亮、可調光或停用斷電重置
                </div>
              </div>
              <Switch checked={editLedOpts} onChange={setEditLedOpts} />
            </div>
            {editLedOpts && (
              <div className="mt-3.5 flex flex-wrap gap-6 text-xs text-[var(--text-secondary)]">
                <label className="flex cursor-pointer items-center gap-2">
                  <Switch checked={optSteady} onChange={setOptSteady} />
                  常亮
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <Switch checked={optDimmable} onChange={setOptDimmable} />
                  可調光
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <Switch checked={optDisablePowerReset} onChange={setOptDisablePowerReset} />
                  停用斷電重置
                </label>
              </div>
            )}
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">觸摸鍵逾時</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  等待實體按鍵確認的秒數上限
                </div>
              </div>
              <Switch checked={editTimeout} onChange={setEditTimeout} />
            </div>
            {editTimeout && (
              <div className="mt-3.5 max-w-xs">
                <TextInput
                  type="number"
                  mono
                  min={1}
                  max={255}
                  value={presenceTimeout}
                  onChange={(e) => setPresenceTimeout(Number(e.target.value))}
                />
              </div>
            )}
          </div>
        </Surface>
      </section>

      <section className="space-y-2.5">
        <SectionTitle>演算法支援 (ECC)</SectionTitle>
        <Surface className="px-5 py-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">啟用的橢圓曲線</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                主要用於 Pico FIDO 韌體的曲線過濾
              </div>
            </div>
            <Switch checked={editCurves} onChange={setEditCurves} />
          </div>
          {editCurves && (
            <div className="mt-3.5 flex flex-wrap gap-6 text-xs text-[var(--text-secondary)]">
              <label className="flex cursor-pointer items-center gap-2">
                <Switch checked={curveP256} onChange={setCurveP256} />
                P-256 (推薦)
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <Switch checked={curveK1} onChange={setCurveK1} />
                secp256k1
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <Switch checked={curveEd25519} onChange={setCurveEd25519} />
                Ed25519
              </label>
            </div>
          )}
        </Surface>
      </section>

      {errors.length > 0 && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-500">
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}

      {anyEnabled && (
        <div className="sticky bottom-2 z-20 flex items-center justify-between rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-3 shadow-lg backdrop-blur-xl">
          <div className="text-xs text-[var(--text-secondary)]">
            {changeCount > 0 ? (
              <>
                待寫入{' '}
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {changeCount}
                </span>{' '}
                項變更
              </>
            ) : (
              <span className="text-rose-500">請修正上方欄位格式</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={resetAllToggles}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={busy || changeCount === 0 || errors.length > 0}
              onClick={async () => {
                if (await onApply(patch)) resetAllToggles();
              }}
            >
              寫入配置
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
