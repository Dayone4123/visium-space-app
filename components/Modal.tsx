
import React, { useEffect, useId, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
  zIndexClass?: string;
  animationClass?: string;
  closeOnEscape?: boolean;
  followVisualViewport?: boolean;
  fixedContent?: boolean;
  panelClassName?: string;
  placement?: 'center' | 'bottom';
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';

type ScrollLockSnapshot = {
  scrollY: number;
  htmlOverflow: string;
  body: {
    position: string;
    top: string;
    left: string;
    right: string;
    width: string;
    paddingRight: string;
    overflow: string;
  };
};

let scrollLockCount = 0;
let scrollLockSnapshot: ScrollLockSnapshot | null = null;

function lockPageScroll() {
  if (scrollLockCount === 0) {
    const body = document.body;
    const html = document.documentElement;
    const scrollY = window.scrollY;
    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
    scrollLockSnapshot = {
      scrollY,
      htmlOverflow: html.style.overflow,
      body: {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width,
        paddingRight: body.style.paddingRight,
        overflow: body.style.overflow,
      },
    };
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.paddingRight = scrollbarWidth > 0 ? `${scrollbarWidth}px` : '';
    html.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLockCount = Math.max(0, scrollLockCount - 1);
    if (scrollLockCount > 0 || !scrollLockSnapshot) return;
    const body = document.body;
    const html = document.documentElement;
    const snapshot = scrollLockSnapshot;
    scrollLockSnapshot = null;
    body.style.position = snapshot.body.position;
    body.style.top = snapshot.body.top;
    body.style.left = snapshot.body.left;
    body.style.right = snapshot.body.right;
    body.style.width = snapshot.body.width;
    body.style.paddingRight = snapshot.body.paddingRight;
    body.style.overflow = snapshot.body.overflow;
    html.style.overflow = snapshot.htmlOverflow;
    window.scrollTo({ left: 0, top: snapshot.scrollY, behavior: 'auto' });
  };
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isActivationTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, summary, [role="button"]'));
}

function nearestScrollable(target: HTMLElement, boundary: HTMLElement) {
  let node: HTMLElement | null = target;
  while (node && boundary.contains(node)) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = "max-w-md",
  zIndexClass = "z-[11000]",
  animationClass = "animate-fade-in-up",
  closeOnEscape = true,
  followVisualViewport = false,
  fixedContent = false,
  panelClassName = '',
  placement = 'center',
}) => {
  const [viewport, setViewport] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!isOpen || !followVisualViewport || !visual) { setViewport(null); return; }
    const update = () => setViewport({ height: visual.height, top: visual.offsetTop });
    update(); visual.addEventListener('resize', update); visual.addEventListener('scroll', update);
    return () => { visual.removeEventListener('resize', update); visual.removeEventListener('scroll', update); };
  }, [isOpen, followVisualViewport]);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  if (isOpen && !wasOpenRef.current) {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  wasOpenRef.current = isOpen;

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    return lockPageScroll();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll(FOCUSABLE)).filter(
        (element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null,
      );
      (focusable[0] || root).focus();
    }, 30);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!closeOnEscape) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (
        event.key === ' ' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'PageUp' ||
        event.key === 'PageDown'
      ) {
        if (isEditableTarget(event.target)) return;
        if (event.key === ' ' && isActivationTarget(event.target)) return;
        const scroller = fixedContent ? dialogRef.current?.querySelector<HTMLElement>('[data-modal-scroll]') : scrollRef.current;
        if (!scroller) return;
        event.preventDefault();
        const page = Math.max(48, Math.floor(scroller.clientHeight * 0.9));
        if (event.key === 'ArrowDown') scroller.scrollTop += 48;
        else if (event.key === 'ArrowUp') scroller.scrollTop -= 48;
        else if (event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey)) scroller.scrollTop += page;
        else scroller.scrollTop -= page;
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll(FOCUSABLE)).filter(
        (element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null,
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const wheelUnit = (scroller: HTMLElement, event: WheelEvent) => {
      if (event.deltaMode === 1) return 16;
      if (event.deltaMode === 2) return scroller.clientHeight;
      return 1;
    };
    const handleWheel = (event: WheelEvent) => {
      const scroller = scrollRef.current;
      const dialog = dialogRef.current;
      if (!scroller || !dialog) {
        event.preventDefault();
        return;
      }
      const target = event.target;
      if (!(target instanceof Node) || !dialog.contains(target)) {
        event.preventDefault();
        return;
      }
      const active = target instanceof HTMLElement ? nearestScrollable(target, dialog) : null;
      if (!active) {
        event.preventDefault();
        scroller.scrollTop += event.deltaY * wheelUnit(scroller, event);
        return;
      }
      const max = Math.max(0, active.scrollHeight - active.clientHeight);
      const unit = wheelUnit(active, event);
      const next = active.scrollTop + event.deltaY * unit;
      if (next <= 0 || next >= max) {
        event.preventDefault();
        active.scrollTop = Math.min(max, Math.max(0, next));
      }
    };
    let lastTouchY = 0;
    const handleTouchStart = (event: TouchEvent) => {
      lastTouchY = event.touches[0]?.clientY ?? 0;
    };
    const handleTouchMove = (event: TouchEvent) => {
      const scroller = scrollRef.current;
      const dialog = dialogRef.current;
      const y = event.touches[0]?.clientY ?? lastTouchY;
      const delta = y - lastTouchY;
      lastTouchY = y;
      const target = event.target;
      if (!(target instanceof Node) || !dialog?.contains(target)) {
        event.preventDefault();
        return;
      }
      const nested = target instanceof HTMLElement ? nearestScrollable(target, dialog) : null;
      const active = nested ?? scroller;
      if (!active || active.scrollHeight <= active.clientHeight + 1) {
        event.preventDefault();
        return;
      }
      const atTop = active.scrollTop <= 0;
      const atBottom = active.scrollTop + active.clientHeight >= active.scrollHeight - 1;
      if ((atTop && delta > 0) || (atBottom && delta < 0)) event.preventDefault();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('wheel', handleWheel, { passive: false });
    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('wheel', handleWheel);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      const restore = restoreRef.current;
      if (restore?.isConnected) restore.focus({ preventScroll: true });
    };
  }, [isOpen, closeOnEscape, fixedContent]);

  if (!isOpen) return null;

  const bottomSheet = placement === 'bottom';
  const sheetHeight = `min(620px, ${viewport ? Math.floor(viewport.height * 0.8) + 'px' : '80dvh'}, calc(${viewport ? viewport.height + 'px' : '100dvh'} - max(12px, env(safe-area-inset-top))))`;

  return ReactDOM.createPortal(
    <div
      className={`modal-layer fixed inset-x-0 top-0 ${zIndexClass} flex h-dvh max-h-dvh items-center justify-center overflow-hidden overscroll-none px-3 md:px-5`}
      style={{ ...(viewport ? { top: viewport.top, height: viewport.height, maxHeight: viewport.height } : {}), ...(fixedContent ? {paddingTop:'max(12px, env(safe-area-inset-top))',paddingBottom:'max(12px, var(--vz-safe-bottom))'} : {}), ...(bottomSheet ? {alignItems:'flex-end',padding:'0'} : {}) }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={(e) => { e.stopPropagation(); onClose(); }} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`modal-panel relative flex min-h-0 w-full ${maxWidth} flex-col overflow-hidden rounded-xl bg-white shadow-xl md:rounded-2xl ${animationClass} ${panelClassName}`}
        style={bottomSheet ? {maxHeight:sheetHeight,alignSelf:'flex-end'} : fixedContent ? {height:'100%',maxHeight:'100%'} : viewport ? { maxHeight: Math.max(100, viewport.height - 24) } : undefined}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 md:px-8 md:py-3.5 border-b border-brand-100 flex items-center justify-between bg-brand-50 flex-shrink-0">
          <h3 id={titleId} className="text-xs md:text-sm lg:text-base font-bold text-brand-700 uppercase tracking-wider">{title}</h3>
          <button type="button" aria-label="Закрыть" onClick={onClose} className="text-brand-400 hover:text-brand-600 p-1 transition-colors">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div
          ref={scrollRef}
          tabIndex={0}
          className={fixedContent ? 'min-h-0 flex flex-col flex-1 overflow-hidden' : 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain custom-scrollbar p-5 md:px-8 md:py-6'}
        >
          {children}
        </div>
      </div>
      <style dangerouslySetInnerHTML={{
        __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e0dbd6; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #cbc1b9; }
      `}} />
    </div>,
    document.body
  );
};
