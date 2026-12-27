import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { boundZoom, zoomAround, ZoomView } from '../services/zoomGeometry';

export function useAnchoredZoom(surface: React.RefObject<HTMLElement | null>, content: React.RefObject<HTMLElement | null>, identity: string,
  callbacks: { onTap?: () => void; onSwipe?: (direction: -1 | 1) => void } = {}, enabled = true, wheel = false) {
  const [view, setView] = useState<ZoomView>({ zoom: 1, x: 0, y: 0 });
  const current = useRef(view); current.current = view;
  const cb = useRef(callbacks); cb.current = callbacks;
  const tapTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastTap = useRef<{ time: number; x: number; y: number }>();
  const gesture = useRef({ points: new Map<number, { x: number; y: number }>(), start: view, x: 0, y: 0, anchor: { x: 0, y: 0 }, distance: 0, moved: 0, pinched: false, time: 0 });
  const bounds = () => ({ width: surface.current?.clientWidth || 1, height: surface.current?.clientHeight || 1,
    contentWidth: content.current?.offsetWidth || 1, contentHeight: content.current?.offsetHeight || 1 });
  const commit = (next: ZoomView) => { current.current = next; setView(next); };
  const reset = useCallback(() => { current.current = { zoom: 1, x: 0, y: 0 }; setView(current.current); gesture.current.points.clear(); clearTimeout(tapTimer.current); lastTap.current = undefined; }, []);
  const point = (x: number, y: number) => { const rect = surface.current?.getBoundingClientRect(); return { x: x - (rect?.left || 0), y: y - (rect?.top || 0) }; };
  const setZoom: React.Dispatch<React.SetStateAction<number>> = value => {
    const old = current.current, geometry = bounds();
    const zoom = Math.max(1, Math.min(4, typeof value === 'function' ? value(old.zoom) : value));
    const center = { x: geometry.width / 2, y: geometry.height / 2 };
    commit(zoomAround(old, zoom, center, center, geometry));
  };
  const setPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>> = value => {
    const old = current.current, pan = typeof value === 'function' ? value({ x: old.x, y: old.y }) : value;
    commit(boundZoom({ ...old, ...pan }, bounds()));
  };
  const refresh = () => commit(boundZoom(current.current, bounds()));
  useEffect(() => { reset(); lastTap.current = undefined; clearTimeout(tapTimer.current); return () => clearTimeout(tapTimer.current); }, [identity, reset]);
  useEffect(() => {
    if (!enabled || !surface.current) return;
    const observer = new ResizeObserver(() => {
      const next = boundZoom(current.current, bounds());
      if (next.x !== current.current.x || next.y !== current.current.y) commit(next);
    });
    observer.observe(surface.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [identity, enabled, surface, content]);
  useEffect(() => {
    const element = surface.current;
    if (!enabled || !wheel || !element) return;
    const handler = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest('button,details,summary')) return;
      event.preventDefault(); clearTimeout(tapTimer.current); lastTap.current = undefined;
      const anchor = point(event.clientX, event.clientY), old = current.current;
      commit(zoomAround(old, Math.max(1, Math.min(4, old.zoom + (event.deltaY > 0 ? -.25 : .25))), anchor, anchor, bounds()));
    };
    element.addEventListener('wheel', handler, { passive: false });
    return () => element.removeEventListener('wheel', handler);
  }, [identity, enabled, wheel, surface]);
  const bind = {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!enabled || (event.target as HTMLElement).closest('button,details,summary') || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const g = gesture.current;
      g.points.set(event.pointerId, point(event.clientX, event.clientY)); event.currentTarget.setPointerCapture(event.pointerId);
      if (g.points.size === 1) { g.start = current.current; g.x = event.clientX; g.y = event.clientY; g.moved = 0; g.pinched = false; g.time = event.timeStamp; }
      if (g.points.size === 2) {
        clearTimeout(tapTimer.current); lastTap.current = undefined;
        const [a, b] = [...g.points.values()]; g.start = current.current; g.pinched = true;
        g.distance = Math.hypot(a.x - b.x, a.y - b.y); g.anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      const g = gesture.current; if (!g.points.has(event.pointerId)) return;
      g.points.set(event.pointerId, point(event.clientX, event.clientY));
      g.moved = Math.max(g.moved, Math.hypot(event.clientX - g.x, event.clientY - g.y));
      if (g.points.size === 2 && g.distance > 0) {
        const [a, b] = [...g.points.values()], center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        commit(zoomAround(g.start, Math.max(1, Math.min(4, g.start.zoom * Math.hypot(a.x - b.x, a.y - b.y) / g.distance)), g.anchor, center, bounds()));
      } else if (g.points.size === 1 && g.moved > 8) {
        commit(boundZoom({ ...g.start, x: g.start.x + event.clientX - g.x, y: g.start.y + event.clientY - g.y }, bounds()));
      }
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      const g = gesture.current; if (!g.points.has(event.pointerId)) return;
      const dx = event.clientX - g.x, dy = event.clientY - g.y;
      if (g.points.size === 1 && !g.pinched) {
        const moved = Math.max(g.moved, Math.hypot(dx, dy));
        if (g.start.zoom === 1 && current.current.zoom === 1 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          clearTimeout(tapTimer.current); lastTap.current = undefined; cb.current.onSwipe?.(dx < 0 ? 1 : -1);
        } else if (moved <= 8 && event.timeStamp - g.time < 450) {
          const anchor = point(event.clientX, event.clientY), previous = lastTap.current;
          if (previous && event.timeStamp - previous.time < 300 && Math.hypot(previous.x - anchor.x, previous.y - anchor.y) < 24) {
            clearTimeout(tapTimer.current); lastTap.current = undefined;
            commit(zoomAround(current.current, current.current.zoom > 1 ? 1 : 2, anchor, anchor, bounds()));
          } else {
            lastTap.current = { time: event.timeStamp, ...anchor }; clearTimeout(tapTimer.current);
            tapTimer.current = setTimeout(() => { lastTap.current = undefined; cb.current.onTap?.(); }, 300);
          }
        }
      }
      g.points.delete(event.pointerId);
      if (g.points.size === 1) { const remaining = [...g.points.values()][0], rect = surface.current?.getBoundingClientRect(); g.start = current.current; g.x = remaining.x + (rect?.left || 0); g.y = remaining.y + (rect?.top || 0); g.moved = 0; }
    },
    onPointerCancel: () => { gesture.current.points.clear(); clearTimeout(tapTimer.current); lastTap.current = undefined; },
  };
  return { zoom: view.zoom, pan: { x: view.x, y: view.y }, setZoom, setPan, reset, refresh, bind,
    style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: 'center center' } as React.CSSProperties };
}
