'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface RowAction {
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}

/**
 * "⋯" menu for secondary row actions. Rendered in a portal with fixed positioning so the
 * table's horizontal-scroll wrapper cannot clip it; it opens upward near the bottom of the screen.
 */
export function RowActions({ actions, label }: { actions: RowAction[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const visible = actions.filter(Boolean);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node;
      if (menu.current?.contains(target) || button.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    menu.current?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  if (!visible.length) return null;

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 208;
    const up = rect.bottom + 48 * visible.length + 16 > window.innerHeight;
    setPosition({
      top: up ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8),
      up,
    });
    setOpen(true);
  }

  const itemClass = (action: RowAction) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 ${
      action.tone === 'danger'
        ? 'text-[#a63832] hover:bg-[#fff0ed] dark:text-rose-300 dark:hover:bg-rose-950/30'
        : 'text-[var(--text-1)] hover:bg-[var(--surface-2)] dark:hover:bg-white/[0.06]'
    }`;

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
        className="grid h-9 w-9 place-items-center rounded-lg text-[var(--text-2)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text-1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600] dark:hover:bg-white/[0.06]"
      >
        <MoreHorizontal size={18} />
      </button>
      {open && position && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menu}
              id={menuId}
              role="menu"
              aria-label={label}
              style={{ top: position.top, left: position.left, transform: position.up ? 'translateY(-100%)' : undefined }}
              className="fixed z-[80] w-52 rounded-xl border border-[var(--border-1)] bg-white p-1.5 shadow-xl shadow-black/10 dark:border-white/10 dark:bg-[var(--surface-1)]"
            >
              {visible.map((action) =>
                action.href && !action.disabled ? (
                  <Link key={action.label} href={action.href} role="menuitem" onClick={() => setOpen(false)} className={itemClass(action)}>
                    {action.icon}
                    {action.label}
                  </Link>
                ) : (
                  <button
                    key={action.label}
                    type="button"
                    role="menuitem"
                    disabled={action.disabled}
                    aria-disabled={action.disabled || undefined}
                    onClick={() => {
                      setOpen(false);
                      action.onSelect?.();
                    }}
                    className={itemClass(action)}
                  >
                    {action.icon}
                    {action.label}
                  </button>
                ),
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
