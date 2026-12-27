import { useCallback, useLayoutEffect, useRef } from 'react';

/** Keep independent vertical offsets for the current project/user only.
 * Restore after the new section is committed, before the next paint.
 * Do not remount section contents or persist offsets to browser storage. */
export function useProjectTabScroll<T extends string>(scope: string, tab: T, ready: boolean) {
  const scrollRef = useRef<HTMLElement>(null);
  const memory = useRef<{ scope: string; tab: T | null; positions: Map<T, number> }>({
    scope, tab: null, positions: new Map(),
  });

  const rememberScroll = useCallback(() => {
    const node = scrollRef.current;
    const current = memory.current;
    if (!node || current.scope !== scope || current.tab === null) return;
    // Safari can report negative or overscrolled offsets during rubber-banding.
    const max = Math.max(0, node.scrollHeight - node.clientHeight);
    current.positions.set(current.tab, Math.max(0, Math.min(node.scrollTop, max)));
  }, [scope]);

  useLayoutEffect(() => {
    if (memory.current.scope !== scope) {
      memory.current = { scope, tab: null, positions: new Map() };
    }
    const current = memory.current;
    const node = scrollRef.current;
    if (!ready || !node) {
      current.tab = null;
      return;
    }
    current.tab = tab;
    const top = current.positions.get(tab) ?? 0;
    // Ignore CSS scroll-behavior: smooth on the workspace when switching tabs.
    node.scrollTo({ top, behavior: 'instant' });
  }, [scope, tab, ready]);

  return { scrollRef, rememberScroll };
}
