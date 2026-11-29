'use client';

import * as React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input, type InputProps } from './input';

/**
 * Stable eye-icon toggle. Fixed hit area, never shifts layout on hover/focus,
 * and prevents the input from losing focus when tapped (mobile-safe).
 */
export function PasswordToggle({
  show,
  onToggle,
  disabled,
}: {
  show: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      onMouseDown={(event) => event.preventDefault()}
      disabled={disabled}
      aria-label={show ? 'Hide password' : 'Show password'}
      aria-pressed={show}
      className="absolute right-1.5 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 touch-manipulation select-none items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-black/5 hover:text-[var(--text-1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-white"
    >
      {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  );
}

export interface PasswordInputProps extends Omit<InputProps, 'type'> {
  /** Optional external visibility state; when omitted the input manages its own. */
  show?: boolean;
  onShowChange?: (show: boolean) => void;
}

/**
 * Drop-in password field with a built-in, stable visibility toggle.
 * Reserves right padding so text never runs under the icon.
 */
export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ show, onShowChange, className, disabled, ...props }, ref) {
    const [innerShow, setInnerShow] = React.useState(false);
    const visible = show ?? innerShow;
    const setVisible = (next: boolean) => {
      if (onShowChange) onShowChange(next);
      else setInnerShow(next);
    };
    return (
      <span className="relative block w-full">
        <Input
          ref={ref}
          type={visible ? 'text' : 'password'}
          disabled={disabled}
          className={['pr-11', className].filter(Boolean).join(' ')}
          {...props}
        />
        <PasswordToggle
          show={visible}
          disabled={disabled}
          onToggle={() => setVisible(!visible)}
        />
      </span>
    );
  },
);
