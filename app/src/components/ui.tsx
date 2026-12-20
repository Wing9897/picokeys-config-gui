import { Check, Copy } from 'lucide-react';
import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function Switch({ checked, onChange, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        backgroundColor: checked ? 'var(--switch-on)' : 'var(--switch-off)',
      }}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span
        style={{ backgroundColor: 'var(--switch-knob)' }}
        className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

interface SurfaceProps {
  children: ReactNode;
  className?: string;
}

export function Surface({ children, className = '' }: SurfaceProps) {
  return (
    <div
      className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.06)] transition-colors duration-150 ${className}`}
    >
      {children}
    </div>
  );
}

interface StatusDotProps {
  tone: 'success' | 'warning' | 'danger' | 'neutral';
}

export function StatusDot({ tone }: StatusDotProps) {
  const color =
    tone === 'success'
      ? 'bg-emerald-500'
      : tone === 'warning'
        ? 'bg-amber-500'
        : tone === 'danger'
          ? 'bg-rose-500'
          : 'bg-[var(--text-muted)] opacity-45';
  return <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${color}`} />;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
      {children}
    </h2>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'warning' | 'danger' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs hover:bg-[var(--btn-primary-hover)]',
  secondary:
    'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-2xs hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
  warning: 'bg-amber-600 text-white hover:bg-amber-500',
  danger: 'bg-rose-600 text-white hover:bg-rose-500',
  ghost: 'text-[var(--text-muted)] hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]',
};

const BUTTON_SIZES = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-xs',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
      {...props}
    />
  );
}

interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
}

export function TextInput({ mono = false, className = '', ...props }: TextInputProps) {
  return (
    <input
      className={`w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition focus:border-[var(--text-secondary)] focus:bg-[var(--bg-input-focus)] focus:outline-none ${
        mono ? 'font-mono' : ''
      } ${className}`}
      {...props}
    />
  );
}

export function SelectInput({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] transition focus:border-[var(--text-secondary)] focus:bg-[var(--bg-input-focus)] focus:outline-none ${className}`}
      {...props}
    />
  );
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export function TextArea({ mono = false, className = '', ...props }: TextAreaProps) {
  return (
    <textarea
      className={`w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition focus:border-[var(--border-strong)] focus:outline-none ${
        mono ? 'font-mono text-[11px]' : ''
      } ${className}`}
      {...props}
    />
  );
}

interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}

export function CopyButton({
  text,
  label = '複製',
  copiedLabel = '已複製',
  variant = 'ghost',
  size = 'sm',
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      variant={variant}
      size={size}
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-500" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {copied ? copiedLabel : label}
    </Button>
  );
}
