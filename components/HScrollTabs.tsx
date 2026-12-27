import React, { useLayoutEffect, useRef } from 'react';

/** Native horizontal scrolling keeps touch momentum and does not intercept taps.
 * Only reveal the selected tab when the selection changes, not while browsing. */
export const HScrollTabs: React.FC<{
  children: React.ReactNode;
  className?: string;
  activeKey?: string;
}> = ({ children, className = '', activeKey }) => {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const strip = ref.current;
    const active = strip?.querySelector<HTMLElement>('[data-active="true"]');
    if (!strip || !active) return;

    const viewport = strip.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    const inset = 4;
    if (item.left >= viewport.left + inset && item.right <= viewport.right - inset) return;
    const target = strip.scrollLeft + item.left + item.width / 2 - viewport.left - viewport.width / 2;
    const left = Math.max(0, Math.min(target, strip.scrollWidth - strip.clientWidth));
    strip.scrollTo({
      left,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [activeKey]);

  return (
    <div
      ref={ref}
      data-hscroll-tabs
      className={`w-full min-w-0 overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-hide ${className}`}
      style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x', scrollBehavior: 'auto', scrollSnapType: 'none' }}
    >
      <div className="flex flex-nowrap items-end gap-1 w-max min-w-full">
        {children}
      </div>
    </div>
  );
};
