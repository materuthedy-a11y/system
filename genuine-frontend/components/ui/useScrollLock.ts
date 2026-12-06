'use client';

import { useEffect, type RefObject } from 'react';

/**
 * While `active`, the page behind a popup cannot scroll (mouse wheel, trackpad, touch or
 * keyboard). Scrolling inside `allowRef` still works. The scrollbar's width is kept as padding so
 * the page does not jump sideways when the scrollbar disappears.
 */
export function useScrollLock(active: boolean, allowRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const scrollbar = window.innerWidth - html.clientWidth;
    const previous = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPaddingRight: body.style.paddingRight,
    };
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;

    // Inner scroll areas (sidebar, tables) and mobile browsers ignore overflow:hidden on the
    // page, so wheel/touch gestures outside the popup are cancelled directly.
    const outside = (event: Event) => !allowRef.current?.contains(event.target as Node);
    const block = (event: Event) => {
      if (outside(event)) event.preventDefault();
    };
    const scrollKeys = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
    const blockKeys = (event: KeyboardEvent) => {
      if (scrollKeys.has(event.key) && outside(event)) event.preventDefault();
    };
    document.addEventListener('wheel', block, { passive: false });
    document.addEventListener('touchmove', block, { passive: false });
    document.addEventListener('keydown', blockKeys);
    return () => {
      html.style.overflow = previous.htmlOverflow;
      body.style.overflow = previous.bodyOverflow;
      body.style.paddingRight = previous.bodyPaddingRight;
      document.removeEventListener('wheel', block);
      document.removeEventListener('touchmove', block);
      document.removeEventListener('keydown', blockKeys);
    };
  }, [active, allowRef]);
}
