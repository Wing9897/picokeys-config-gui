import { Check, Copy, Terminal, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { ApduLogEntry } from '../types';

interface ApduConsoleProps {
  logs: ApduLogEntry[];
  onClear: () => void;
  onClose: () => void;
}

export function ApduConsole({ logs, onClear, onClose }: ApduConsoleProps) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = () => {
    const text = logs
      .map(
        (l) =>
          `${l.timestamp ?? ''} ${l.direction} ${l.hex}${l.sw ? ` SW=${l.sw}` : ''}${
            l.note ? ` (${l.note})` : ''
          }`.trim(),
      )
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-colors duration-150">
      <div className="flex h-8 items-center justify-between px-4">
        <div className="inline-flex items-center gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
          <Terminal className="h-3 w-3 text-[var(--text-muted)]" />
          <span>{tr('APDU 除錯控制台', 'APDU Debug Console')}</span>
          <span className="rounded bg-[var(--bg-badge)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
            {logs.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {logs.length > 0 && (
            <>
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--text-muted)] transition hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                {copied ? tr('已複製', 'Copied') : tr('複製', 'Copy')}
              </button>
              <button
                onClick={onClear}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--text-muted)] transition hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]"
              >
                <Trash2 className="h-3 w-3" />
                {tr('清除', 'Clear')}
              </button>
            </>
          )}
          <button
            onClick={onClose}
            title={tr('隱藏控制台', 'Hide console')}
            className="inline-flex items-center justify-center rounded p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="h-40 overflow-y-auto border-t border-[var(--border-subtle)] bg-[var(--bg-console)] px-4 py-2.5 font-mono text-[11px]">
        {logs.length === 0 ? (
          <div className="py-8 text-center text-[var(--text-muted)] opacity-60">
            {tr('尚無 APDU 通訊紀錄', 'No APDU traffic yet')}
          </div>
        ) : (
          <div className="space-y-1">
            {logs.map((entry, idx) => (
              <div key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                  {entry.timestamp ?? ''}
                </span>
                <span className="shrink-0 font-semibold text-[var(--text-secondary)]">
                  {entry.direction === 'TX' ? '→' : '←'}
                </span>
                <span className="break-all text-[var(--text-primary)]">{entry.hex || '—'}</span>
                {entry.sw && (
                  <span
                    className={`shrink-0 font-medium ${
                      entry.sw === '9000' ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    {entry.sw}
                  </span>
                )}
                {entry.note && (
                  <span className="shrink-0 text-[var(--text-muted)]">{entry.note}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
