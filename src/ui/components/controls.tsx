import type { LucideIcon } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { formatPercent } from '../copy.ts';
import { useDraft } from '../store.ts';

const levelStyle = (level: number) => ({ '--level': level }) as CSSProperties;

interface ButtonProps {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  icon?: LucideIcon;
  /** A fuller name for assistive technology, starting with the visible word. */
  label?: string;
  /** Why the action is unavailable. The button stays focusable so the reason can be read. */
  disabledReason?: string | null;
}

export function Button({ children, onClick, primary, icon: Icon, label, disabledReason }: ButtonProps) {
  return (
    <button
      type="button"
      className={primary ? 'button primary' : 'button'}
      aria-label={label}
      aria-disabled={disabledReason ? true : undefined}
      aria-description={disabledReason ?? undefined}
      title={disabledReason ?? undefined}
      onClick={() => {
        if (!disabledReason) onClick();
      }}
    >
      {Icon && <Icon size={14} strokeWidth={2} aria-hidden />}
      {children}
    </button>
  );
}

interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  /** Why the action is unavailable. The button stays focusable so the reason can be read. */
  disabledReason?: string | null;
  pressed?: boolean;
  /** What being pressed means: something held back, or something chosen. */
  chosen?: boolean;
  /** Leads to a page, and that page is showing. */
  current?: boolean;
  large?: boolean;
  tip?: 'start' | 'end' | 'end up' | 'up' | 'start up';
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  disabledReason,
  pressed,
  chosen,
  current,
  large,
  tip = 'up',
}: IconButtonProps) {
  const tipId = useId();
  return (
    <button
      type="button"
      className={`icon-button${large ? ' large' : ''}${chosen ? ' chosen' : ''}`}
      aria-label={label}
      aria-pressed={pressed}
      aria-current={current ? 'page' : undefined}
      aria-disabled={disabledReason ? true : undefined}
      aria-describedby={disabledReason ? tipId : undefined}
      onClick={() => {
        if (!disabledReason) onClick();
      }}
    >
      <Icon size={large ? 18 : 16} strokeWidth={2} fill={large ? 'currentColor' : 'none'} aria-hidden />
      <span className={`tip ${tip}`} id={tipId} aria-hidden={disabledReason ? undefined : true}>
        {disabledReason ? `${label}. ${disabledReason}.` : label}
      </span>
    </button>
  );
}

interface FaderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  muted?: boolean;
  disabled?: boolean;
}

/** Alloy's volume control. A native range input underneath handles keyboard, pointer and assistive technology. */
export function Fader({ label, value, onChange, muted = false, disabled = false }: FaderProps) {
  const [level, setLevel] = useDraft(value, onChange);
  return (
    <>
      <div className={muted ? 'fader muted' : 'fader'} style={levelStyle(level)}>
        <div className="fader-fill" />
        {level > 0 && level < 1 && <div className="fader-edge" />}
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(level * 100)}
          aria-label={label}
          aria-valuetext={muted ? `${formatPercent(level)}, muted` : formatPercent(level)}
          disabled={disabled}
          onChange={(e) => setLevel(e.target.valueAsNumber / 100)}
        />
      </div>
      <span className="fader-value number quiet" aria-hidden>
        {formatPercent(level)}
      </span>
    </>
  );
}

interface SegmentedProps<T extends string | number> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: SegmentedProps<T>) {
  const name = useId();
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input
            type="radio"
            className="visually-hidden"
            name={name}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function Switch({ label, checked, disabled = false, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

interface CenterFaderProps {
  label: string;
  value: number;
  /** The range reaches this far on both sides of the middle. */
  reach: number;
  step: number;
  describe: (value: number) => string;
  onChange: (value: number) => void;
}

/** For values with a neutral middle: tone and balance. The same body and cut edge as the fader. */
export function CenterFader({ label, value, reach, step, describe, onChange }: CenterFaderProps) {
  const at = (value + reach) / (2 * reach);
  return (
    <div className="center-row">
      <span className="center-label">{label}</span>
      <div
        className="center-fader"
        style={{ '--from': Math.min(at, 0.5), '--to': Math.max(at, 0.5), '--at': at } as CSSProperties}
      >
        <div className="center-fill" />
        <div className="center-mark" />
        <input
          type="range"
          min={-reach}
          max={reach}
          step={step}
          value={value}
          aria-label={label}
          aria-valuetext={describe(value)}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
      </div>
      <button
        type="button"
        className="center-value number"
        aria-label={`${describe(value)}, reset ${label.toLowerCase()}`}
        title={`Reset ${label.toLowerCase()}`}
        onClick={() => onChange(0)}
      >
        {describe(value)}
      </button>
    </div>
  );
}

export { levelStyle };
